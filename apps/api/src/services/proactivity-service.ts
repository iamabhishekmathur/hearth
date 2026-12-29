/**
 * Proactive help: who has it on, and the log of what it checked.
 *
 * Two switches, both off by default. An admin turns it on for the organization
 * and picks the teams and sources. Then each person turns it on for themselves;
 * nobody else can do that for them. It works for a person only while both are on.
 *
 *   org.settings.features.proactivity   the admin's switch
 *   org.settings.proactivity            { sources, teamIds }
 *   user.preferences.proactivity        { enabled }
 */
import type { Prisma } from '@prisma/client';
import {
  PROACTIVE_SOURCES,
  type OrgProactivityOverview,
  type OrgProactivitySettings,
  type ProactiveEvent,
  type ProactiveOutcome,
  type ProactiveSource,
  type UserProactivityStatus,
} from '@hearth/shared';
import { getOrgFeatureFlags } from '../lib/feature-flags.js';
import { prisma } from '../lib/prisma.js';
import { logAudit } from './audit-service.js';

export const EVENT_RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;

const asObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Pure: the admin's choice, from `org.settings`. */
export function readOrgProactivity(settings: unknown): OrgProactivitySettings {
  const raw = asObject(asObject(settings).proactivity);
  return {
    enabled: getOrgFeatureFlags(settings).proactivity === true,
    sources: Array.isArray(raw.sources)
      ? PROACTIVE_SOURCES.filter((s) => (raw.sources as unknown[]).includes(s))
      : [...PROACTIVE_SOURCES],
    teamIds: Array.isArray(raw.teamIds) ? (raw.teamIds as string[]) : null,
  };
}

interface Person {
  teamId: string | null;
  preferences: unknown;
}

const isAvailable = (org: OrgProactivitySettings, person: Person) =>
  org.enabled &&
  (org.teamIds === null || (!!person.teamId && org.teamIds.includes(person.teamId)));

const hasOptedIn = (person: Person) =>
  asObject(asObject(person.preferences).proactivity).enabled === true;

/** Pure: whether Hearth may use `source` in the background for this person. */
export function isActiveFor(
  org: OrgProactivitySettings,
  source: ProactiveSource,
  person: Person,
): boolean {
  return isAvailable(org, person) && org.sources.includes(source) && hasOptedIn(person);
}

async function loadOrgSettings(orgId: string): Promise<Record<string, unknown>> {
  const org = await prisma.org.findUnique({ where: { id: orgId }, select: { settings: true } });
  return asObject(org?.settings);
}

export async function getOverview(orgId: string): Promise<OrgProactivityOverview> {
  const org = readOrgProactivity(await loadOrgSettings(orgId));
  const [people, recent] = await Promise.all([
    prisma.user.findMany({
      where: { team: { orgId } },
      select: { teamId: true, preferences: true },
    }),
    prisma.proactiveEvent.groupBy({
      by: ['outcome'],
      where: { orgId, createdAt: { gte: new Date(Date.now() - 7 * DAY_MS) } },
      _count: true,
    }),
  ]);
  const eligible = people.filter((p) => isAvailable({ ...org, enabled: true }, p));
  return {
    ...org,
    people: { enabled: eligible.filter(hasOptedIn).length, eligible: eligible.length },
    recent: Object.fromEntries(recent.map((r) => [r.outcome, r._count])),
  };
}

/** Returns false when a team is not in the organization. */
export async function updateOrgProactivity(
  orgId: string,
  adminId: string,
  next: OrgProactivitySettings,
): Promise<boolean> {
  if (next.teamIds) {
    const known = await prisma.team.count({ where: { orgId, id: { in: next.teamIds } } });
    if (known !== new Set(next.teamIds).size) return false;
  }
  const settings = await loadOrgSettings(orgId);
  await prisma.org.update({
    where: { id: orgId },
    data: {
      settings: {
        ...settings,
        features: { ...asObject(settings.features), proactivity: next.enabled },
        proactivity: { sources: next.sources, teamIds: next.teamIds },
      } as Prisma.InputJsonValue,
    },
  });
  await logAudit({
    orgId,
    userId: adminId,
    action: 'proactivity_settings_changed',
    details: { ...next },
  });
  return true;
}

export async function getUserStatus(userId: string, orgId: string): Promise<UserProactivityStatus> {
  const [settings, user] = await Promise.all([
    loadOrgSettings(orgId),
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { teamId: true, preferences: true },
    }),
  ]);
  const org = readOrgProactivity(settings);
  const available = isAvailable(org, user);
  return { available, enabled: available && hasOptedIn(user), sources: org.sources };
}

/**
 * A person's own switch. Turning it off always works; turning it on returns null
 * while the organization does not offer it.
 */
export async function setUserEnabled(
  userId: string,
  orgId: string,
  enabled: boolean,
): Promise<UserProactivityStatus | null> {
  const status = await getUserStatus(userId, orgId);
  if (enabled && !status.available) return null;
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { preferences: true },
  });
  await prisma.user.update({
    where: { id: userId },
    data: {
      preferences: {
        ...asObject(user.preferences),
        proactivity: { enabled },
      } as Prisma.InputJsonValue,
    },
  });
  return { ...status, enabled };
}

// ── The log ───────────────────────────────────────────────────────────────

export async function wasHandled(orgId: string, eventKey: string): Promise<boolean> {
  const row = await prisma.proactiveEvent.findUnique({
    where: { orgId_eventKey: { orgId, eventKey } },
    select: { id: true },
  });
  return !!row;
}

export async function recordEvent(event: {
  orgId: string;
  source: ProactiveSource;
  eventKey: string;
  outcome: ProactiveOutcome;
  userId?: string;
  taskId?: string;
}): Promise<void> {
  await prisma.proactiveEvent.createMany({ data: [event], skipDuplicates: true });
}

export async function listEventsFor(userId: string): Promise<ProactiveEvent[]> {
  const rows = await prisma.proactiveEvent.findMany({
    where: { userId },
    include: { task: { select: { id: true, title: true } } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return rows.map((r) => ({
    id: r.id,
    source: r.source as ProactiveSource,
    outcome: r.outcome as ProactiveOutcome,
    task: r.task,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function cleanupOldEvents(): Promise<number> {
  const { count } = await prisma.proactiveEvent.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - EVENT_RETENTION_DAYS * DAY_MS) } },
  });
  return count;
}
