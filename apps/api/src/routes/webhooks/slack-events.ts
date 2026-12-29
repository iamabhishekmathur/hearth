import { enqueueSlackMessage } from '../../jobs/work-intake-scheduler.js';
import { runAsSystem } from '../../lib/tenant-context.js';
import { connectionsFor, messageFromEvent } from '../../services/slack-intake.js';

/**
 * Queues a Slack Events API payload for proactive help: one job per connected
 * organization, and none for a message that mentions nobody. Nobody is signed in
 * on a webhook, so the lookup runs as the system and filters by workspace itself.
 */
export async function intakeSlackEvent(
  payload: Record<string, unknown>,
  orgId?: string,
): Promise<void> {
  const message = messageFromEvent(payload);
  if (!message) return;
  const connections = await runAsSystem(() => connectionsFor(payload.team_id, orgId));
  for (const integrationId of connections) {
    await enqueueSlackMessage({ integrationId, ...message });
  }
}
