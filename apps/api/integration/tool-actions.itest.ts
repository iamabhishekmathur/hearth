/**
 * Tool approvals for unattended runs.
 *
 * Real routine job, agent loop, policy, Express app and Postgres. Only the model
 * and the outside integration are faked.
 */
import { beforeEach, afterEach, afterAll, describe, it, expect, vi } from 'vitest';

const model = vi.hoisted(() => ({
  /** Tool calls for the next turns; an empty queue means "finish with text". */
  turns: [] as Array<Array<{ name: string; input: Record<string, unknown> }>>,
  /** What the model was sent on each turn. */
  seen: [] as unknown[],
}));

vi.mock('../src/llm/provider-registry.js', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    providerRegistry: {
      chatWithFallback: async function* (params: { messages: unknown }) {
        model.seen.push(JSON.parse(JSON.stringify(params.messages)));
        const calls = model.turns.shift() ?? [];
        for (const c of calls) {
          const id = `call_${Math.random()}`;
          yield { type: 'tool_call_start', id, tool: c.name };
          yield { type: 'tool_call_delta', id, input: JSON.stringify(c.input) };
          yield { type: 'tool_call_end', id };
        }
        if (calls.length === 0) yield { type: 'text_delta', content: 'Finished.' };
        yield { type: 'done', usage: { inputTokens: 1, outputTokens: 1 } };
      },
    },
  };
});
vi.mock('../src/llm/model-catalog.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  resolveModel: (id: string) => ({
    id,
    providerId: 'anthropic',
    contextWindow: 1_000_000,
    caps: { vision: true, tools: true, reasoning: true },
  }),
}));
vi.mock('../src/services/embedding-service.js', () => ({ generateEmbedding: async () => null }));

import {
  prisma,
  seedAuthFixture,
  loginAgent,
  truncateAll,
  disconnect,
  type AuthFixture,
} from './setup.js';
import { mcpGateway } from '../src/mcp/gateway.js';
import { processRoutineJob } from '../src/jobs/routine-scheduler.js';
import { runAsSystem } from '../src/lib/tenant-context.js';

const EMAIL = { to: 'customer@example.com', subject: 'Renewal', body: 'Hello' };
const API = '/api/v1/approvals/actions';

let fx: AuthFixture;
let gmail: string;
let sent: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await truncateAll();
  model.turns = [];
  model.seen = [];
  fx = await seedAuthFixture();
  await setPermissions(true);
  gmail = (
    await prisma.integration.create({
      data: { provider: 'gmail', orgId: fx.primary.orgId, config: {} },
    })
  ).id;
  vi.spyOn(mcpGateway, 'getConnectedIntegrations').mockReturnValue([gmail]);
  vi.spyOn(mcpGateway, 'ensureConnected').mockResolvedValue(true);
  vi.spyOn(mcpGateway, 'listTools').mockResolvedValue([
    { name: 'gmail_send_email', description: 'Send', inputSchema: {} },
    { name: 'gmail_search', description: 'Search', inputSchema: {} },
  ]);
  sent = vi.spyOn(mcpGateway, 'executeTool').mockResolvedValue({ output: { ok: true } });
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await disconnect();
});

const setPermissions = (on: boolean) =>
  prisma.org.update({
    where: { id: fx.primary.orgId },
    data: { settings: { features: { permissions: on } } },
  });

async function runRoutine(
  turns: typeof model.turns,
  over: { scope?: 'personal' | 'org'; id?: string } = {},
) {
  const id =
    over.id ??
    (
      await prisma.routine.create({
        data: {
          userId: fx.users.member.id,
          orgId: fx.primary.orgId,
          name: 'Renewal nudges',
          prompt: 'Email customers due for renewal.',
          schedule: '0 9 * * 1',
          delivery: { channels: ['in_app'] },
          scope: over.scope ?? 'personal',
        },
      })
    ).id;
  model.turns = [...turns];
  await runAsSystem(() =>
    processRoutineJob({ id: 'j', data: { routineId: id, userId: fx.users.member.id } }),
  );
  return id;
}

const sendEmail = [[{ name: 'gmail_send_email', input: EMAIL }]];
const theAction = () => prisma.toolActionRequest.findFirstOrThrow();

describe('unattended runs', () => {
  it('stores a write instead of doing it, tells the agent, and lets reads through', async () => {
    await runRoutine([[{ name: 'gmail_search', input: { query: 'renewal' } }], ...sendEmail]);

    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith(gmail, 'gmail_search', { query: 'renewal' });
    expect(await theAction()).toMatchObject({
      status: 'pending',
      source: 'routine',
      toolName: 'gmail_send_email',
      integrationId: gmail,
      input: EMAIL,
    });
    expect(JSON.stringify(model.seen.at(-1))).toContain('waiting_for_approval');
    const run = await prisma.routineRun.findFirstOrThrow();
    expect(run.status).toBe('success');
    const bell = await prisma.notification.findFirst({ where: { type: 'action_approval' } });
    expect(bell?.userId).toBe(fx.users.member.id);
  });

  it('is unchanged when the permissions flag is off', async () => {
    await setPermissions(false);
    await runRoutine(sendEmail);
    expect(sent).toHaveBeenCalledWith(gmail, 'gmail_send_email', EMAIL);
    expect(await prisma.toolActionRequest.count()).toBe(0);
  });

  it('obeys an org deny rule', async () => {
    await prisma.toolPermissionPolicy.create({
      data: {
        orgId: fx.primary.orgId,
        toolPattern: 'gmail_send_email',
        level: 'deny',
        createdBy: fx.users.admin.id,
      },
    });
    await runRoutine(sendEmail);
    expect(sent).not.toHaveBeenCalled();
    expect(await prisma.toolActionRequest.count()).toBe(0);
  });

  it('does not stack identical requests when a run repeats', async () => {
    const id = await runRoutine(sendEmail);
    await runRoutine(sendEmail, { id });
    expect(await prisma.toolActionRequest.count()).toBe(1);
  });

  it('a sub-agent cannot get around the gate', async () => {
    await runRoutine([[{ name: 'delegate_task', input: { task: 'Send it' } }], ...sendEmail]);
    expect(sent).not.toHaveBeenCalled();
    expect((await theAction()).source).toBe('routine');
  });
});

describe('deciding', () => {
  it('approve runs exactly what was shown, once', async () => {
    await runRoutine(sendEmail);
    const member = await loginAgent('member');
    const list = await member.get(API);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      sourceName: 'Renewal nudges',
      provider: 'gmail',
      input: EMAIL,
    });

    const url = `${API}/${list.body.data[0].id}/resolve`;
    const both = await Promise.all([
      member.post(url, { decision: 'approved' }),
      member.post(url, { decision: 'approved' }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith(gmail, 'gmail_send_email', EMAIL);
    expect((await theAction()).status).toBe('done');
    expect((await member.get(API)).body.data).toEqual([]);
    expect(await prisma.auditLog.count({ where: { action: 'tool_action_resolved' } })).toBe(1);
  });

  it('reject never runs it', async () => {
    await runRoutine(sendEmail);
    const member = await loginAgent('member');
    const url = `${API}/${(await theAction()).id}/resolve`;
    expect((await member.post(url, { decision: 'rejected', comment: 'no' })).status).toBe(200);
    expect((await member.post(url, { decision: 'approved' })).status).toBe(409);
    expect((await member.post(url, { decision: 'maybe' })).status).toBe(400);
    expect(sent).not.toHaveBeenCalled();
  });

  it('a personal routine is private to its owner, even from admins', async () => {
    await runRoutine(sendEmail);
    const url = `${API}/${(await theAction()).id}/resolve`;
    for (const who of ['admin', 'lead', 'rival'] as const) {
      const other = await loginAgent(who);
      expect((await other.get(API)).body.data).toEqual([]);
      expect((await other.post(url, { decision: 'approved' })).status).toBe(404);
    }
    expect(sent).not.toHaveBeenCalled();
  });

  it('an admin may decide for an org routine; another org may not', async () => {
    await runRoutine(sendEmail, { scope: 'org' });
    const url = `${API}/${(await theAction()).id}/resolve`;
    const rival = await loginAgent('rival');
    expect((await rival.post(url, { decision: 'approved' })).status).toBe(404);
    const admin = await loginAgent('admin');
    expect((await admin.post(url, { decision: 'approved' })).status).toBe(200);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('an expired request cannot be approved', async () => {
    await runRoutine(sendEmail);
    const { id } = await theAction();
    await prisma.toolActionRequest.update({ where: { id }, data: { expiresAt: new Date(0) } });
    const member = await loginAgent('member');
    expect((await member.get(API)).body.data).toEqual([]);
    expect((await member.post(`${API}/${id}/resolve`, { decision: 'approved' })).status).toBe(409);
    expect(sent).not.toHaveBeenCalled();
  });

  it('does not run if the tool was denied or disconnected in the meantime', async () => {
    const id = await runRoutine(sendEmail);
    const member = await loginAgent('member');
    await prisma.integration.update({ where: { id: gmail }, data: { enabled: false } });
    const first = await member.post(`${API}/${(await theAction()).id}/resolve`, {
      decision: 'approved',
    });
    expect(first.body.data).toMatchObject({ status: 'failed' });

    await prisma.integration.update({ where: { id: gmail }, data: { enabled: true } });
    await runRoutine(sendEmail, { id });
    await prisma.toolPermissionPolicy.create({
      data: {
        orgId: fx.primary.orgId,
        toolPattern: 'gmail_*',
        level: 'deny',
        createdBy: fx.users.admin.id,
      },
    });
    const next = await prisma.toolActionRequest.findFirstOrThrow({ where: { status: 'pending' } });
    const second = await member.post(`${API}/${next.id}/resolve`, { decision: 'approved' });
    expect(second.body.data).toMatchObject({ status: 'failed' });
    expect(sent).not.toHaveBeenCalled();
  });

  it('reports a failure from the integration', async () => {
    await runRoutine(sendEmail);
    sent.mockResolvedValue({ output: {}, error: 'Mailbox full' });
    const member = await loginAgent('member');
    const res = await member.post(`${API}/${(await theAction()).id}/resolve`, {
      decision: 'approved',
    });
    expect(res.body.data).toMatchObject({ status: 'failed', error: 'Mailbox full' });
  });
});
