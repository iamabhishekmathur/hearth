/**
 * Approvals for tool calls made while nobody is watching.
 *
 * In chat, a tool that needs permission shows a prompt and the run waits. A
 * routine, task or sub-agent has nobody to prompt. Its call is stored here
 * instead, exactly as the agent wrote it, and is NOT executed. The agent is told
 * so and carries on. When a person approves, the stored call runs once.
 *
 * Guarantees:
 *   - What runs is what the reviewer saw; the agent is not run again.
 *   - At most once: approval claims the row (pending → executing) before the
 *     call. If the process dies in between, the row stays `executing` and is
 *     never retried, because the message may already have gone out.
 *   - The policy is checked again at approval, so a tool an admin has denied in
 *     the meantime does not run.
 *   - Requests expire: a week-old email should not go out by accident.
 *
 * Used when the org's `permissions` or `proactivity` feature flag is on.
 */
import type { Prisma } from '@prisma/client';
import type { ToolActionRequest } from '@hearth/shared';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { isFeatureEnabled } from '../lib/feature-flags.js';
import { isBulkApprovable } from '../agent/tool-verbs.js';
import { evaluateToolCall, loadPolicyRules } from '../agent/permission-policy.js';
import type { AgentContext, ToolResult } from '../agent/types.js';
import { mcpGateway } from '../mcp/gateway.js';
import { logAudit } from './audit-service.js';
import { notify } from './notification-service.js';

export const TOOL_ACTION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface RunOrigin {
  source: ToolActionRequest['source'];
  routineId?: string;
  routineRunId?: string;
  taskId?: string;
  sessionId?: string;
}

/**
 * Applies the org's tool permissions to a run nobody is watching. Call it on the
 * context before `agentLoop`. A failed flag lookup throws, so the run fails
 * rather than going ahead without its permissions.
 */
export async function gateUnattendedRun(context: AgentContext, origin: RunOrigin): Promise<void> {
  if (!context.orgId) return;
  const org = await prisma.org.findUnique({
    where: { id: context.orgId },
    select: { settings: true },
  });
  // Proactive help never runs without approvals, whatever the `permissions` flag says.
  if (
    !isFeatureEnabled(org?.settings, 'permissions') &&
    !isFeatureEnabled(org?.settings, 'proactivity')
  ) {
    return;
  }
  context.permissionsEnabled = true;
  context.queueToolAction = queueActionsFor({
    ...origin,
    orgId: context.orgId,
    userId: context.userId,
  });
}

/** Builds the `queueToolAction` callback for one run. */
export function queueActionsFor(
  run: RunOrigin & { orgId: string; userId: string },
): NonNullable<AgentContext['queueToolAction']> {
  return async ({ toolName, input, integrationId }) => {
    // A failed job is retried from the start, and a scheduled routine may ask
    // for the same thing again. One open request per identical call is enough.
    const existing = await prisma.toolActionRequest.findFirst({
      where: {
        orgId: run.orgId,
        userId: run.userId,
        source: run.source,
        routineId: run.routineId ?? null,
        taskId: run.taskId ?? null,
        sessionId: run.sessionId ?? null,
        toolName,
        integrationId: integrationId ?? null,
        input: { equals: input as Prisma.InputJsonValue },
        status: 'pending',
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (existing) return existing.id;

    const row = await prisma.toolActionRequest.create({
      data: {
        ...run,
        toolName,
        integrationId,
        input: input as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + TOOL_ACTION_TTL_MS),
      },
    });
    await notify({
      orgId: run.orgId,
      userId: run.userId,
      type: 'action_approval',
      title: 'An action needs your approval',
      body: toolName.replace(/_/g, ' '),
      entityType: 'approval',
      entityId: row.id,
    });
    return row.id;
  };
}

interface Reviewer {
  id: string;
  role: string;
  orgId?: string | null;
}

/**
 * Who may see and decide an action: the person it acts for. Admins may also
 * decide those of team and org routines, but not of a person's own work, whose
 * drafts are private.
 */
function reviewableBy(reviewer: Reviewer): Prisma.ToolActionRequestWhereInput {
  return {
    orgId: reviewer.orgId ?? '',
    OR: [
      { userId: reviewer.id },
      ...(reviewer.role === 'admin'
        ? [{ routine: { scope: { in: ['team' as const, 'org' as const] } } }]
        : []),
    ],
  };
}

const WITH_SOURCE = {
  routine: { select: { name: true } },
  task: { select: { title: true } },
} satisfies Prisma.ToolActionRequestInclude;

type Row = Prisma.ToolActionRequestGetPayload<{ include: typeof WITH_SOURCE }>;

function serialize(row: Row, provider: string | null): ToolActionRequest {
  return {
    id: row.id,
    source: row.source as ToolActionRequest['source'],
    sourceName: row.routine?.name ?? row.task?.title ?? null,
    toolName: row.toolName,
    provider,
    input: row.input as Record<string, unknown>,
    status: row.status as ToolActionRequest['status'],
    error: row.error,
    bulkApprovable: isBulkApprovable(row.toolName),
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

async function serializeAll(rows: Row[]): Promise<ToolActionRequest[]> {
  const ids = rows.flatMap((r) => (r.integrationId ? [r.integrationId] : []));
  const integrations = ids.length
    ? await prisma.integration.findMany({
        where: { id: { in: ids } },
        select: { id: true, provider: true },
      })
    : [];
  const providers = new Map(integrations.map((i) => [i.id, i.provider]));
  return rows.map((r) => serialize(r, providers.get(r.integrationId ?? '') ?? null));
}

export async function listPendingToolActions(reviewer: Reviewer): Promise<ToolActionRequest[]> {
  const rows = await prisma.toolActionRequest.findMany({
    where: { ...reviewableBy(reviewer), status: 'pending', expiresAt: { gt: new Date() } },
    include: WITH_SOURCE,
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return serializeAll(rows);
}

export type ResolveResult =
  | { status: 'not_found' }
  | { status: 'not_pending' }
  | { status: 'needs_individual' }
  | { status: 'ok'; action: ToolActionRequest };

export async function resolveToolAction(
  id: string,
  reviewer: Reviewer,
  decision: 'approved' | 'rejected',
  comment?: string,
  /** The person decided this together with others, so it gets the stricter rule. */
  bulk = false,
): Promise<ResolveResult> {
  const row = await prisma.toolActionRequest.findFirst({
    where: { id, ...reviewableBy(reviewer) },
  });
  if (!row) return { status: 'not_found' };
  if (bulk && decision === 'approved' && !isBulkApprovable(row.toolName)) {
    return { status: 'needs_individual' };
  }

  // Claim it. Of two reviewers, or a double click, only one gets past here.
  const claimed = await prisma.toolActionRequest.updateMany({
    where: { id, status: 'pending', expiresAt: { gt: new Date() } },
    data: {
      status: decision === 'approved' ? 'executing' : 'rejected',
      reviewerId: reviewer.id,
      reviewerComment: comment ?? null,
      resolvedAt: new Date(),
    },
  });
  if (claimed.count === 0) return { status: 'not_pending' };

  let error: string | null = null;
  if (decision === 'approved') {
    try {
      error = (await executeStoredCall(row)).error ?? null;
    } catch (err) {
      logger.error({ err, actionId: id, tool: row.toolName }, 'Approved tool action failed');
      error = err instanceof Error ? err.message : 'The action failed';
    }
  }

  const updated = await prisma.toolActionRequest.update({
    where: { id },
    data: decision === 'approved' ? { status: error ? 'failed' : 'done', error } : {},
    include: WITH_SOURCE,
  });
  await logAudit({
    orgId: row.orgId,
    userId: reviewer.id,
    action: 'tool_action_resolved',
    entityType: 'tool_action_request',
    entityId: id,
    details: { tool: row.toolName, decision, bulk, onBehalfOf: row.userId, result: updated.status },
  });
  return { status: 'ok', action: (await serializeAll([updated]))[0] };
}

async function executeStoredCall(row: {
  orgId: string;
  userId: string;
  source: string;
  sessionId: string | null;
  routineId: string | null;
  taskId: string | null;
  toolName: string;
  integrationId: string | null;
  input: Prisma.JsonValue;
}): Promise<ToolResult> {
  const { orgId, userId, toolName, integrationId } = row;
  const input = row.input as Record<string, unknown>;

  const rules = await loadPolicyRules({ orgId, userId });
  const policy = evaluateToolCall({ toolName, input, external: !!integrationId, ...rules });
  if (policy.level === 'deny') {
    return { output: {}, error: 'This tool is now blocked by your organization’s policy' };
  }

  if (integrationId) {
    // The connection may have been removed or changed hands since.
    const usable = await prisma.integration.findFirst({
      where: { id: integrationId, orgId, enabled: true, OR: [{ userId: null }, { userId }] },
      select: { id: true },
    });
    if (!usable || !(await mcpGateway.ensureConnected(integrationId))) {
      return { output: {}, error: 'The integration is no longer connected' };
    }
    return mcpGateway.executeTool(integrationId, toolName, input);
  }

  // A built-in tool that an org rule set to `ask`.
  const { createToolRouter } = await import('../agent/tool-router.js');
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { teamId: true } });
  const sessionId = row.sessionId ?? row.taskId ?? row.routineId ?? '';
  const tools = await createToolRouter({
    userId,
    orgId,
    teamId: user?.teamId ?? null,
    sessionId,
    routineId: row.routineId ?? undefined,
  });
  const tool = tools.get(toolName);
  if (!tool) return { output: {}, error: `The tool "${toolName}" is no longer available` };
  // If the tool starts a sub-agent, its own writes still need approval.
  return tool.handler(input, {
    permissionsEnabled: true,
    queueToolAction: queueActionsFor({
      orgId,
      userId,
      source: row.source as RunOrigin['source'],
      routineId: row.routineId ?? undefined,
      taskId: row.taskId ?? undefined,
      sessionId: row.sessionId ?? undefined,
    }),
  } as AgentContext);
}
