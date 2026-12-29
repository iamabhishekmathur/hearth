import { Router } from 'express';
import express from 'express';
import type { TaskStatus } from '@hearth/shared';
import { env } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { runAsSystem } from '../../lib/tenant-context.js';
import * as slackService from '../../services/slack-service.js';
import * as taskService from '../../services/task-service.js';
import { isMemberBehind } from '../../services/slack-intake.js';
import { intakeSlackEvent } from './slack-events.js';

const router: ReturnType<typeof Router> = Router();

// Events arrive as JSON, which the global parser has already read; it leaves the
// exact bytes on req.rawBody. Button clicks arrive form-encoded and are read here.
router.use(express.raw({ type: 'application/x-www-form-urlencoded', limit: '1mb' }));

function rawBodyOf(req: { rawBody?: Buffer; body?: unknown }): string {
  if (req.rawBody) return req.rawBody.toString('utf8');
  return Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
}

/** The JSON in the body: itself for an event, its `payload` field for a click. */
function parsePayload(rawBody: string, isForm: boolean): Record<string, unknown> | null {
  try {
    const json = isForm ? new URLSearchParams(rawBody).get('payload') : rawBody;
    const parsed: unknown = JSON.parse(json ?? '');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const BUTTON_STATUS: Record<string, TaskStatus> = {
  task_approve: 'backlog',
  task_dismiss: 'archived',
};

/** Accepts or dismisses a proposed task. Only its owner may, wherever the button was posted. */
async function handleButton(payload: Record<string, unknown>): Promise<void> {
  const action = (payload.actions as Array<{ action_id?: string; value?: string }> | undefined)?.[0];
  const status = BUTTON_STATUS[action?.action_id ?? ''];
  if (!status || !action?.value) return;

  const task = await prisma.task.findUnique({
    where: { id: action.value },
    select: { id: true, orgId: true, userId: true },
  });
  if (!task) return;
  const slackTeamId = (payload.team as { id?: string } | undefined)?.id;
  const slackUserId = (payload.user as { id?: string } | undefined)?.id;
  if (!(await isMemberBehind(task.userId, task.orgId, slackTeamId, slackUserId))) {
    logger.warn({ taskId: task.id }, 'Slack button ignored: not pressed by the task owner');
    return;
  }
  await taskService.updateTask(task.id, task.userId, { status });
  logger.info({ taskId: task.id, status }, 'Task decided from Slack');
}

/**
 * POST /webhooks/slack — Slack events and button clicks
 */
router.post('/', async (req, res) => {
  const signingSecret = env.SLACK_SIGNING_SECRET;
  if (!signingSecret) {
    res.status(500).json({ error: 'Slack signing secret not configured' });
    return;
  }

  const rawBody = rawBodyOf(req as { rawBody?: Buffer; body?: unknown });
  const timestamp = req.headers['x-slack-request-timestamp'];
  const signature = req.headers['x-slack-signature'];
  if (typeof timestamp !== 'string' || typeof signature !== 'string') {
    res.status(400).json({ error: 'Missing Slack headers' });
    return;
  }
  if (!slackService.verifySlackSignature(signingSecret, timestamp, rawBody, signature)) {
    logger.warn('Slack webhook signature verification failed');
    res.status(401).json({ error: 'Invalid signature' });
    return;
  }

  const payload = parsePayload(rawBody, !!req.is('application/x-www-form-urlencoded'));
  if (!payload) {
    res.status(400).json({ error: 'Invalid payload' });
    return;
  }
  if (payload.type === 'url_verification') {
    res.json({ challenge: payload.challenge });
    return;
  }

  // Slack wants an answer within 3 seconds, so answer first.
  res.status(200).send();

  try {
    if (payload.type === 'event_callback') await intakeSlackEvent(payload);
    // No signed-in tenant here either; the handler checks workspace and owner.
    else await runAsSystem(() => handleButton(payload));
  } catch (err) {
    logger.error({ err, type: payload.type }, 'Failed to handle Slack webhook');
  }
});

export default router;
