/**
 * The MCP gateway is one per process and holds every org's connections. An
 * agent must only get tools from its own org's shared integrations and its
 * user's personal ones.
 */
import { beforeEach, afterEach, afterAll, describe, it, expect, vi } from 'vitest';
import {
  prisma,
  seedAuthFixture,
  loginAgent,
  truncateAll,
  disconnect,
  type AuthFixture,
} from './setup.js';
import { mcpGateway } from '../src/mcp/gateway.js';
import { createToolRouter } from '../src/agent/tool-router.js';

let fx: AuthFixture;
let ids: Record<'shared' | 'mine' | 'teammate' | 'rival' | 'disabled', string>;

beforeEach(async () => {
  await truncateAll();
  fx = await seedAuthFixture();
  const mk = (provider: string, orgId: string, userId: string | null, enabled = true) =>
    prisma.integration
      .create({ data: { provider, orgId, userId, enabled, config: {} } })
      .then((r) => r.id);
  ids = {
    shared: await mk('shared', fx.primary.orgId, null),
    mine: await mk('mine', fx.primary.orgId, fx.users.member.id),
    teammate: await mk('teammate', fx.primary.orgId, fx.users.lead.id),
    rival: await mk('rival', fx.rival.orgId, null),
    disabled: await mk('disabled', fx.primary.orgId, null, false),
  };
  // Connection order puts the foreign ones last, where they used to win.
  const all = [ids.mine, ids.shared, ids.disabled, ids.teammate, ids.rival];
  vi.spyOn(mcpGateway, 'getConnectedIntegrations').mockReturnValue(all);
  vi.spyOn(mcpGateway, 'listTools').mockImplementation(async (id) => [
    { name: 'slack_post_message', description: id, inputSchema: {} },
    { name: `only_${id}`, description: id, inputSchema: {} },
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await disconnect();
});

describe('integration isolation', () => {
  it('gives an agent only shared and own integrations', async () => {
    const tools = await createToolRouter({
      userId: fx.users.member.id,
      orgId: fx.primary.orgId,
      teamId: fx.primary.teamId,
      sessionId: 's',
    });
    const seen = [...tools.keys()].filter((n) => n.startsWith('only_')).sort();
    expect(seen).toEqual([`only_${ids.mine}`, `only_${ids.shared}`].sort());
  });

  it('a shared tool name resolves to the personal connection, never a foreign one', async () => {
    const run = vi.spyOn(mcpGateway, 'executeTool').mockResolvedValue({ output: {} });
    const tools = await createToolRouter({
      userId: fx.users.member.id,
      orgId: fx.primary.orgId,
      teamId: fx.primary.teamId,
      sessionId: 's',
    });
    await tools.get('slack_post_message')!.handler({ text: 'hi' });
    expect(run).toHaveBeenCalledWith(ids.mine, 'slack_post_message', { text: 'hi' });
  });

  it('GET /chat/integrations/active lists only usable integrations', async () => {
    const member = await loginAgent('member');
    const res = await member.get('/api/v1/chat/integrations/active');
    expect(res.status).toBe(200);
    expect([...res.body.data].sort()).toEqual([ids.mine, ids.shared].sort());
  });
});
