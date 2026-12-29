/**
 * Proactive help: the two switches, the Slack path, and deciding many at once.
 *
 * Real webhook route, signature check, queue, Express app and Postgres. Only
 * Slack's web API and the model are faked.
 */
import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const model = vi.hoisted(() => ({ prompts: [] as string[], actionable: true }));
vi.mock('../src/llm/provider-registry.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  providerRegistry: {
    chatWithFallback: async function* (p: { messages: Array<{ content: string }> }) {
      model.prompts.push(p.messages[0].content);
      yield {
        type: 'text_delta',
        content: JSON.stringify({
          actionable: model.actionable,
          confidence: 0.9,
          title: 'Send the renewal quote',
          description: 'Asked in Slack',
        }),
      };
    },
  },
}));
vi.mock('../src/services/embedding-service.js', () => ({ generateEmbedding: async () => null }));

import { env } from '../src/config.js';
import { workIntakeQueue } from '../src/jobs/work-intake-scheduler.js';
import { gateUnattendedRun } from '../src/services/tool-action-service.js';
import { processSlackMessage, type SlackMessage } from '../src/services/slack-intake.js';
import type { AgentContext } from '../src/agent/types.js';
import { encrypt } from '../src/mcp/token-store.js';
import { runAsSystem } from '../src/lib/tenant-context.js';
import {
  app,
  disconnect,
  loginAgent,
  prisma,
  seedAuthFixture,
  truncateAll,
  type AuthFixture,
} from './setup.js';

const SECRET = 'slack-secret';
const MINE = '/api/v1/proactivity';
const ADMIN = '/api/v1/admin/proactivity';
const ON = { enabled: true, sources: ['slack'], teamIds: null };

let fx: AuthFixture;
/** What the fake Slack workspace holds. */
let slack: { emails: Record<string, string>; members: string[]; error?: string };

beforeEach(async () => {
  await truncateAll();
  await workIntakeQueue.obliterate({ force: true });
  model.prompts = [];
  model.actionable = true;
  fx = await seedAuthFixture();
  (env as { SLACK_SIGNING_SECRET?: string }).SLACK_SIGNING_SECRET = SECRET;
  await prisma.integration.create({
    data: {
      provider: 'slack',
      orgId: fx.primary.orgId,
      config: { team_id: 'T1', bot_token: 'xoxb-test' },
    },
  });
  slack = {
    emails: {
      UADMIN: fx.users.admin.email,
      ULEAD: fx.users.lead.email.toUpperCase(),
      UMEMBER: fx.users.member.email,
      UGUEST: 'someone@elsewhere.example',
    },
    members: ['UADMIN', 'ULEAD', 'UMEMBER'],
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input));
    expect(url.hostname).toBe('slack.com');
    const reply = (body: object) => new Response(JSON.stringify(body));
    if (slack.error) return reply({ ok: false, error: slack.error });
    if (url.pathname.endsWith('users.info')) {
      const email = slack.emails[url.searchParams.get('user')!];
      return reply({ ok: true, user: { profile: { email } } });
    }
    // Two pages, so a member on the second one must still be found.
    return url.searchParams.get('cursor')
      ? reply({ ok: true, members: slack.members })
      : reply({ ok: true, members: ['UOTHER'], response_metadata: { next_cursor: 'p2' } });
  });
});

afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await workIntakeQueue.obliterate({ force: true });
  await workIntakeQueue.close();
  await disconnect();
});

async function turnOn(...people: Array<'admin' | 'lead' | 'member'>) {
  expect((await (await loginAgent('admin')).put(ADMIN, ON)).status).toBe(200);
  for (const p of people) {
    expect((await (await loginAgent(p)).put(MINE, { enabled: true })).status).toBe(200);
  }
}

function sign(body: string, secret = SECRET) {
  const ts = String(Math.floor(Date.now() / 1000));
  const mac = crypto.createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex');
  return { 'x-slack-request-timestamp': ts, 'x-slack-signature': `v0=${mac}` };
}

const message = (text: string, over: object = {}) =>
  JSON.stringify({
    type: 'event_callback',
    team_id: 'T1',
    event: { type: 'message', user: 'USENDER', channel: 'C1', ts: '100.1', text, ...over },
  });

const post = (body: string, headers: object = sign(body)) =>
  request(app)
    .post('/api/v1/webhooks/slack')
    .set({ 'content-type': 'application/json', ...headers })
    .send(body);

/** The route answers Slack before it queues, so wait for the queue to settle. */
async function queued(): Promise<SlackMessage[]> {
  await new Promise((r) => setTimeout(r, 150));
  return (await workIntakeQueue.getJobs(['waiting'])).map((j) => j.data.slack);
}

async function deliver(text: string, over: object = {}) {
  expect((await post(message(text, over))).status).toBe(200);
  const outcomes = [];
  for (const m of await queued()) outcomes.push(await runAsSystem(() => processSlackMessage(m)));
  await workIntakeQueue.obliterate({ force: true });
  return outcomes;
}

const ASK = 'Can you send the renewal quote today, <@UMEMBER>?';

describe('switches', () => {
  it('is off until the admin and then the person turn it on', async () => {
    const member = await loginAgent('member');
    expect((await member.get(MINE)).body.data).toMatchObject({ available: false, enabled: false });
    expect((await member.put(MINE, { enabled: true })).status).toBe(409);

    await turnOn();
    expect((await member.get(MINE)).body.data).toMatchObject({ available: true, enabled: false });
    expect((await member.put(MINE, { enabled: true })).body.data.enabled).toBe(true);

    const admin = await loginAgent('admin');
    expect((await admin.get(ADMIN)).body.data.people.enabled).toBe(1);
    await admin.put(ADMIN, { ...ON, enabled: false });
    expect((await member.get(MINE)).body.data).toMatchObject({ available: false, enabled: false });
  });

  it('only an admin sets the org switch, for its own teams, and other settings survive', async () => {
    for (const who of ['lead', 'member', 'viewer'] as const) {
      const other = await loginAgent(who);
      expect((await other.get(ADMIN)).status).toBe(403);
      expect((await other.put(ADMIN, ON)).status).toBe(403);
    }
    await prisma.org.update({
      where: { id: fx.primary.orgId },
      data: { settings: { llm: { x: 1 }, features: { planMode: true } } },
    });
    const admin = await loginAgent('admin');
    expect((await admin.put(ADMIN, { ...ON, teamIds: [fx.rival.teamId] })).status).toBe(400);
    expect((await admin.put(ADMIN, { ...ON, sources: ['email'] })).status).toBe(400);
    await turnOn();
    const org = await prisma.org.findUniqueOrThrow({ where: { id: fx.primary.orgId } });
    expect(org.settings).toMatchObject({
      llm: { x: 1 },
      features: { planMode: true, proactivity: true },
    });
  });

  it('a team that was not chosen cannot use it', async () => {
    await turnOn('member');
    const other = await prisma.team.create({ data: { name: 'Pilot', orgId: fx.primary.orgId } });
    const admin = await loginAgent('admin');
    await admin.put(ADMIN, { ...ON, teamIds: [other.id] });
    const member = await loginAgent('member');
    expect((await member.get(MINE)).body.data.available).toBe(false);
    expect(await deliver(ASK)).toEqual(['owner_off']);
  });

  it('unattended runs need approval while it is on, even without the permissions flag', async () => {
    const context = () =>
      ({ orgId: fx.primary.orgId, userId: fx.users.member.id }) as unknown as AgentContext;
    const before = context();
    await gateUnattendedRun(before, { source: 'routine' });
    expect(before.permissionsEnabled).toBeUndefined();
    await turnOn();
    const after = context();
    await gateUnattendedRun(after, { source: 'routine' });
    expect(after.permissionsEnabled).toBe(true);
  });
});

describe('a Slack message', () => {
  it('becomes one task, for the person mentioned, once', async () => {
    await turnOn('admin', 'lead', 'member');
    expect(await deliver(ASK)).toEqual(['task_created']);
    expect(await deliver(ASK)).toEqual(['skipped']); // Slack sends the same event again

    const tasks = await prisma.task.findMany();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ userId: fx.users.member.id, status: 'auto_detected' });
    expect(model.prompts).toHaveLength(1);

    const member = await loginAgent('member');
    expect((await member.get(`${MINE}/events`)).body.data).toEqual([
      expect.objectContaining({
        outcome: 'task_created',
        task: { id: tasks[0].id, title: 'Send the renewal quote' },
      }),
    ]);
    const admin = await loginAgent('admin');
    expect((await admin.get(`${MINE}/events`)).body.data).toEqual([]);
    expect((await admin.get(ADMIN)).body.data.recent).toEqual({ task_created: 1 });
  });

  it('matches the email whatever its case, and does not ask Slack twice', async () => {
    await turnOn('lead');
    await deliver('Please review the contract <@ULEAD>');
    await deliver('Please review it again <@ULEAD>', { ts: '100.2' });
    const lookups = vi
      .mocked(fetch)
      .mock.calls.filter(([url]) => String(url).includes('users.info'));
    expect(lookups).toHaveLength(1);
    expect((await prisma.task.findFirstOrThrow()).userId).toBe(fx.users.lead.id);
  });

  it('is not read by the model, and goes to nobody else, when its owner has it off', async () => {
    await turnOn('admin');
    expect(await deliver(`${ASK} cc <@UADMIN>`)).toEqual(['owner_off']);
    expect(model.prompts).toEqual([]);
    expect(await prisma.task.count()).toBe(0);
    expect((await prisma.proactiveEvent.findFirstOrThrow()).userId).toBeNull();
  });

  it('never reaches someone outside the channel', async () => {
    await turnOn('member');
    slack.members = ['UADMIN'];
    expect(await deliver(ASK, { channel_type: 'group' })).toEqual(['no_access']);
    expect(model.prompts).toEqual([]);
    expect(await prisma.task.count()).toBe(0);
  });

  it('has no owner when it mentions only people outside Hearth', async () => {
    await turnOn('member');
    expect(await deliver('Can you do this please <@UGUEST>?')).toEqual(['no_owner']);
    expect(model.prompts).toEqual([]);
  });

  it('is not even queued while the org has it off, or when it mentions nobody', async () => {
    expect(await deliver(ASK)).toEqual([]);
    await turnOn('member');
    expect(await deliver('Can someone send the renewal quote?')).toEqual([]);
    expect(await prisma.proactiveEvent.count()).toBe(0);
  });

  it('retries a Slack error, and logs it only when it gives up', async () => {
    await turnOn('member');
    await post(message(ASK));
    const [m] = await queued();
    slack.error = 'missing_scope';
    const run = (last: boolean) => runAsSystem(() => processSlackMessage(m, last));
    await expect(run(false)).rejects.toThrow('missing_scope');
    expect(await prisma.proactiveEvent.count()).toBe(0);
    await expect(run(true)).rejects.toThrow('missing_scope');
    expect((await prisma.proactiveEvent.findFirstOrThrow()).outcome).toBe('failed');
  });

  it('follows the same rules through a routine webhook endpoint', async () => {
    await turnOn('member');
    const endpoint = await prisma.webhookEndpoint.create({
      data: { orgId: fx.primary.orgId, provider: 'slack', secret: encrypt(SECRET), urlToken: 'tok' },
    });
    const body = message(ASK);
    const res = await request(app)
      .post(`/api/v1/webhooks/ingest/${endpoint.urlToken}`)
      .set({ 'content-type': 'application/json', ...sign(body) })
      .send(body);
    expect(res.status).toBe(200);
    expect(await queued()).toHaveLength(1);
    expect(await prisma.task.count()).toBe(0); // not handed to an admin
  });
});

describe('the Slack webhook', () => {
  it('accepts a real signature and refuses anything else', async () => {
    const body = JSON.stringify({ type: 'url_verification', challenge: 'abc' });
    const ok = await post(body);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ challenge: 'abc' });
    expect((await post(body, sign(body, 'wrong'))).status).toBe(401);
    expect((await post(body, { ...sign(body), 'x-slack-signature': 'v0=short' })).status).toBe(401);
  });

  it('lets only the owner decide a task with its button', async () => {
    await turnOn('member');
    await deliver(ASK);
    const { id } = await prisma.task.findFirstOrThrow();
    const press = async (user: string) => {
      const payload = JSON.stringify({
        type: 'block_actions',
        team: { id: 'T1' },
        user: { id: user },
        actions: [{ action_id: 'task_approve', value: id }],
      });
      const body = new URLSearchParams({ payload }).toString();
      const res = await post(body, {
        'content-type': 'application/x-www-form-urlencoded',
        ...sign(body),
      });
      expect(res.status).toBe(200);
      await new Promise((r) => setTimeout(r, 200));
      return (await prisma.task.findUniqueOrThrow({ where: { id } })).status;
    };
    expect(await press('UADMIN')).toBe('auto_detected');
    expect(await press('UMEMBER')).toBe('backlog');
  });
});

describe('deciding many at once', () => {
  const TRIAGE = '/api/v1/tasks/triage';
  const addTask = async (who: 'member' | 'lead', status = 'auto_detected') =>
    (
      await prisma.task.create({
        data: {
          orgId: fx.primary.orgId,
          userId: fx.users[who].id,
          title: 'T',
          source: 'slack',
          status: status as 'auto_detected',
        },
      })
    ).id;
  const statusOf = async (id: string) =>
    (await prisma.task.findUniqueOrThrow({ where: { id } })).status;

  it('accepts or dismisses only my proposed tasks, and can undo it', async () => {
    const mine = [await addTask('member'), await addTask('member')];
    const running = await addTask('member', 'executing');
    const theirs = await addTask('lead');
    const member = await loginAgent('member');

    const res = await member.post(TRIAGE, { ids: [...mine, running, theirs], action: 'accept' });
    expect(res.body.data.ids.sort()).toEqual([...mine].sort());
    expect(await statusOf(mine[0])).toBe('backlog');
    expect(await statusOf(running)).toBe('executing');
    expect(await statusOf(theirs)).toBe('auto_detected');

    await member.post(TRIAGE, { ids: mine, action: 'undo_accept' });
    await member.post(TRIAGE, { ids: mine, action: 'dismiss' });
    expect(await statusOf(mine[1])).toBe('archived');
    await member.post(TRIAGE, { ids: mine, action: 'undo_dismiss' });
    expect(await statusOf(mine[1])).toBe('auto_detected');

    expect((await member.post(TRIAGE, { ids: [], action: 'accept' })).status).toBe(400);
    expect((await member.post(TRIAGE, { ids: mine, action: 'done' })).status).toBe(400);
  });

  it('refuses to approve a deletion together with others, but allows it alone', async () => {
    const add = (toolName: string) =>
      prisma.toolActionRequest.create({
        data: {
          orgId: fx.primary.orgId,
          userId: fx.users.member.id,
          source: 'task',
          toolName,
          input: {},
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
    const del = await add('jira_remove_issue');
    const send = await add('gmail_send_email');
    const member = await loginAgent('member');
    const url = (id: string) => `/api/v1/approvals/actions/${id}/resolve`;

    const list = (await member.get('/api/v1/approvals/actions')).body.data;
    expect(
      Object.fromEntries(
        list.map((a: { toolName: string; bulkApprovable: boolean }) => [
          a.toolName,
          a.bulkApprovable,
        ]),
      ),
    ).toEqual({ jira_remove_issue: false, gmail_send_email: true });

    const together = { decision: 'approved', bulk: true };
    expect((await member.post(url(del.id), together)).status).toBe(422);
    expect(
      (await prisma.toolActionRequest.findUniqueOrThrow({ where: { id: del.id } })).status,
    ).toBe('pending');
    expect((await member.post(url(send.id), together)).status).toBe(200);
    expect((await member.post(url(del.id), { decision: 'approved' })).status).toBe(200);

    const audits = await prisma.auditLog.findMany({ where: { action: 'tool_action_resolved' } });
    const bulk = Object.fromEntries(
      audits.map((a) => [a.entityId, (a.details as { bulk: boolean }).bulk]),
    );
    expect(bulk).toEqual({ [send.id]: true, [del.id]: false });
  });
});
