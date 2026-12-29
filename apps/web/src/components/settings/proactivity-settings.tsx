import { useEffect, useState } from 'react';
import type { ProactiveEvent, ProactiveOutcome, UserProactivityStatus } from '@hearth/shared';
import { api } from '@/lib/api-client';
import { HCard, HEyebrow } from '@/components/ui/primitives';
import { HSwitch } from '@/components/ui/switch';

const OUTCOME: Record<ProactiveOutcome, string> = {
  task_created: 'Proposed a task',
  not_actionable: 'Nothing to do',
  duplicate: 'You already have this task',
  no_access: 'Skipped: you are not in that channel',
  owner_off: 'Skipped: turned off',
  no_owner: 'Skipped: nobody to help',
  failed: 'Could not be checked',
};

/** The caller's own switch, and what Hearth checked for them. Hidden until an admin offers it. */
export function ProactivitySettings() {
  const [status, setStatus] = useState<UserProactivityStatus | null>(null);
  const [events, setEvents] = useState<ProactiveEvent[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.get<{ data: UserProactivityStatus }>('/proactivity'),
      api.get<{ data: ProactiveEvent[] }>('/proactivity/events'),
    ])
      .then(([s, e]) => {
        if (!alive) return;
        setStatus(s.data ?? null);
        setEvents(e.data ?? []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!status || (!status.available && events.length === 0)) return null;

  async function toggle(enabled: boolean) {
    setSaving(true);
    setError(null);
    try {
      const res = await api.put<{ data: UserProactivityStatus }>('/proactivity', { enabled });
      setStatus(res.data);
    } catch (err) {
      setError((err as { message?: string }).message ?? 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <HCard padding="p-6">
      <HEyebrow>Proactive help</HEyebrow>
      <h2 className="mt-1 text-base font-semibold text-hearth-text">Let Hearth find work for me</h2>
      <p className="mt-1 text-sm text-hearth-text-muted">
        When someone mentions you in Slack and asks for something, Hearth proposes a task. Only you
        see it, and nothing starts until you accept.
      </p>
      {status.available ? (
        <div className="mt-4 flex items-center justify-between gap-4 rounded-lg border border-hearth-border bg-hearth-card-alt p-3">
          <div>
            <p className="text-sm font-medium text-hearth-text">Proactive help for my account</p>
            <p className="text-xs text-hearth-text-muted">
              Only channels you are in, and only messages that mention you.
            </p>
          </div>
          <HSwitch
            on={status.enabled}
            label="Proactive help for my account"
            disabled={saving}
            onChange={(on) => void toggle(on)}
          />
        </div>
      ) : (
        <p className="mt-3 text-sm text-hearth-text-muted">
          Your organization has turned this off. Nothing is being checked.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-hearth-err">
          {error}
        </p>
      )}
      {(status.enabled || events.length > 0) && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-medium text-hearth-text">
            What Hearth checked for me
          </summary>
          {events.length === 0 ? (
            <p className="mt-2 text-xs text-hearth-text-muted">Nothing yet.</p>
          ) : (
            <ul className="mt-2 max-h-72 divide-y divide-hearth-border overflow-y-auto">
              {events.map((e) => (
                <li key={e.id} className="flex items-baseline justify-between gap-4 py-2 text-xs">
                  <span className="min-w-0 text-hearth-text">
                    {OUTCOME[e.outcome]}
                    {e.task && (
                      <>
                        {': '}
                        <a
                          href={`?taskId=${encodeURIComponent(e.task.id)}#/tasks`}
                          className="text-hearth-accent hover:underline"
                        >
                          {e.task.title}
                        </a>
                      </>
                    )}
                  </span>
                  <time dateTime={e.createdAt} className="shrink-0 text-hearth-text-muted">
                    Slack, {new Date(e.createdAt).toLocaleString()}
                  </time>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-hearth-text-muted">
            Kept for 30 days. The log never holds the message.
          </p>
        </details>
      )}
    </HCard>
  );
}
