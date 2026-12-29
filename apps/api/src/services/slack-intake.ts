/**
 * Turns a Slack message into at most one proposed task, for one person.
 *
 *   - The person is the first Hearth member the message mentions. A message that
 *     mentions nobody has no owner and is not looked at.
 *   - They must have proactive help on. If not, it stops there. It does not go to
 *     a colleague instead.
 *   - They must be in the channel, so a private channel never reaches someone
 *     outside it.
 *
 * All three are checked before any model sees the text.
 */
import type { ProactiveOutcome } from '@hearth/shared';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { decrypt } from '../mcp/token-store.js';
import { linkPersonToUser, upsertPersonFromHandle } from './person-service.js';
import { isActiveFor, readOrgProactivity, recordEvent, wasHandled } from './proactivity-service.js';
import { getUserEmail, isChannelMember } from './slack-service.js';
import { detectAndCreateTask } from './task-detector.js';

export interface SlackMessage {
  integrationId: string;
  text: string;
  from: string;
  channel: string;
  ts: string;
  threadTs: string;
}

const MENTION = /<@([UW][A-Z0-9]+)(?:\|[^>]*)?>/g;

/** Slack ids mentioned in a message, in order, without its author. */
export function mentionedUsers(text: string, author: string): string[] {
  const ids = Array.from(text.matchAll(MENTION), (m) => m[1]);
  return [...new Set(ids)].filter((id) => id !== author);
}

/** New messages from a person only: no bots, edits, deletions or joins. */
const PLAIN_SUBTYPES = new Set([undefined, 'thread_broadcast', 'file_share']);

/** Pure: a message worth queueing from a Slack Events API payload, or null. */
export function messageFromEvent(
  payload: Record<string, unknown>,
): Omit<SlackMessage, 'integrationId'> | null {
  const event = payload.event as Record<string, unknown> | undefined;
  if (event?.type !== 'message' || event.bot_id) return null;
  if (!PLAIN_SUBTYPES.has(event.subtype as string | undefined)) return null;
  const { text, user, channel, ts, thread_ts: threadTs } = event;
  if (
    typeof text !== 'string' ||
    typeof user !== 'string' ||
    typeof channel !== 'string' ||
    typeof ts !== 'string'
  ) {
    return null;
  }
  if (mentionedUsers(text, user).length === 0) return null;
  return {
    text,
    from: user,
    channel,
    ts,
    threadTs: typeof threadTs === 'string' ? threadTs : ts,
  };
}

/**
 * The shared Slack connections of a workspace whose organization has proactive
 * help on for Slack.
 */
export async function connectionsFor(slackTeamId: unknown, orgId?: string): Promise<string[]> {
  if (typeof slackTeamId !== 'string' || !slackTeamId) return [];
  const rows = await prisma.integration.findMany({
    where: {
      provider: 'slack',
      userId: null,
      enabled: true,
      orgId,
      config: { path: ['team_id'], equals: slackTeamId },
    },
    select: { id: true, org: { select: { settings: true } } },
  });
  return rows
    .filter((r) => {
      const org = readOrgProactivity(r.org.settings);
      return org.enabled && org.sources.includes('slack');
    })
    .map((r) => r.id);
}

function botTokenOf(config: unknown): string {
  const c = (config ?? {}) as { bot_token?: string; bot_token_encrypted?: boolean };
  if (!c.bot_token) throw new Error('The Slack connection has no bot token');
  return c.bot_token_encrypted ? decrypt(c.bot_token) : c.bot_token;
}

const MEMBER = { id: true, name: true, teamId: true, preferences: true } as const;

/** The Hearth member behind a Slack user, matched by their confirmed email. */
export async function findMember(orgId: string, botToken: string, slackUserId: string) {
  const known = await prisma.person.findFirst({
    where: { orgId, slackUserId, userId: { not: null } },
    select: { userId: true },
  });
  if (known?.userId) {
    return prisma.user.findFirst({ where: { id: known.userId, team: { orgId } }, select: MEMBER });
  }
  const email = await getUserEmail(botToken, slackUserId);
  if (!email) return null;
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' }, team: { orgId } },
    select: MEMBER,
  });
  if (user) {
    try {
      const person = await upsertPersonFromHandle(orgId, { slackUserId, email });
      if (person.slackUserId === slackUserId) await linkPersonToUser(person.id, user.id);
    } catch (err) {
      // Only saves a lookup next time.
      logger.warn({ err, userId: user.id }, 'Could not remember a Slack user');
    }
  }
  return user;
}

/** Whether a Slack user, in a workspace connected to the org, is this Hearth member. */
export async function isMemberBehind(
  userId: string,
  orgId: string,
  slackTeamId: string | undefined,
  slackUserId: string | undefined,
): Promise<boolean> {
  if (!slackTeamId || !slackUserId) return false;
  const integration = await prisma.integration.findFirst({
    where: {
      provider: 'slack',
      userId: null,
      enabled: true,
      orgId,
      config: { path: ['team_id'], equals: slackTeamId },
    },
    select: { config: true },
  });
  if (!integration) return false;
  return (await findMember(orgId, botTokenOf(integration.config), slackUserId))?.id === userId;
}

/**
 * Handles one queued message and logs how it ended. A failure is thrown so the
 * queue retries it; only the last one is logged.
 */
export async function processSlackMessage(
  msg: SlackMessage,
  lastAttempt = true,
): Promise<ProactiveOutcome | 'skipped'> {
  const integration = await prisma.integration.findFirst({
    where: { id: msg.integrationId, enabled: true },
    select: { orgId: true, config: true, org: { select: { settings: true } } },
  });
  if (!integration) return 'skipped';
  const { orgId } = integration;
  const settings = readOrgProactivity(integration.org.settings);
  if (!settings.enabled || !settings.sources.includes('slack')) return 'skipped';

  const eventKey = `slack:${msg.channel}:${msg.ts}`;
  if (await wasHandled(orgId, eventKey)) return 'skipped';

  const done = async (outcome: ProactiveOutcome, who: { userId?: string; taskId?: string } = {}) => {
    await recordEvent({ orgId, source: 'slack', eventKey, outcome, ...who });
    return outcome;
  };

  let userId: string | undefined;
  try {
    const botToken = botTokenOf(integration.config);
    for (const slackUserId of mentionedUsers(msg.text, msg.from)) {
      const member = await findMember(orgId, botToken, slackUserId);
      if (!member) continue;
      // The log does not name a person who has it off.
      if (!isActiveFor(settings, 'slack', member)) return await done('owner_off');
      userId = member.id;
      if (!(await isChannelMember(botToken, msg.channel, slackUserId))) {
        return await done('no_access', { userId });
      }
      const result = await detectAndCreateTask({
        source: 'slack',
        text: msg.text.replaceAll(`<@${slackUserId}>`, `@${member.name}`),
        from: msg.from,
        messageId: msg.ts,
        channel: msg.channel,
        userId,
        orgId,
        fromHandle: { provider: 'slack', externalId: msg.from },
        threadRef: { provider: 'slack', externalId: msg.threadTs },
      });
      return await done(result.outcome, { userId, taskId: result.taskId });
    }
    return await done('no_owner');
  } catch (err) {
    if (lastAttempt) await done('failed', { userId });
    throw err;
  }
}
