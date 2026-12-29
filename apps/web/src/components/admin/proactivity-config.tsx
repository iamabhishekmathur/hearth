import { useEffect, useState } from 'react';
import type {
  OrgProactivityOverview,
  OrgProactivitySettings,
  ProactiveOutcome,
  ProactiveSource,
} from '@hearth/shared';
import { api } from '@/lib/api-client';
import { HSwitch } from '@/components/ui/switch';

const SOURCES: { value: ProactiveSource; label: string; help: string }[] = [
  {
    value: 'slack',
    label: 'Slack',
    help: 'Channel messages that mention someone. Needs the organization’s Slack connection.',
  },
];

const OUTCOME: Record<ProactiveOutcome, string> = {
  task_created: 'Tasks proposed',
  not_actionable: 'Nothing to do',
  duplicate: 'Already a task',
  no_access: 'Person not in the channel',
  owner_off: 'Person has it turned off',
  no_owner: 'Nobody in Hearth was mentioned',
  failed: 'Failed',
};

/** The organization's switch. Turning it on offers proactive help; it does not enroll anyone. */
export function ProactivityConfig() {
  const [data, setData] = useState<OrgProactivityOverview | null>(null);
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<{ data: OrgProactivityOverview }>('/admin/proactivity'),
      api.get<{ data: { id: string; name: string }[] }>('/admin/teams'),
    ])
      .then(([p, t]) => {
        setData(p.data);
        setTeams(t.data ?? []);
      })
      .catch(() => setError('Could not load these settings.'));
  }, []);

  async function save(change: Partial<OrgProactivitySettings>) {
    if (!data) return;
    const { enabled, sources, teamIds } = { ...data, ...change };
    setSaving(true);
    setError(null);
    try {
      const res = await api.put<{ data: OrgProactivityOverview }>('/admin/proactivity', {
        enabled,
        sources,
        teamIds,
      });
      setData(res.data);
    } catch (err) {
      setError((err as { message?: string }).message ?? 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  const alert = error && (
    <p role="alert" className="text-sm text-hearth-err">
      {error}
    </p>
  );
  if (!data) return alert || <p className="text-sm text-hearth-text-faint">Loading…</p>;

  const allowed = data.teamIds ?? teams.map((t) => t.id);
  const toggleTeam = (id: string) => {
    const next = allowed.includes(id) ? allowed.filter((x) => x !== id) : [...allowed, id];
    // Every team ticked means "every team", so a new team is included too.
    void save({ teamIds: next.length === teams.length ? null : next });
  };
  const outcomes = (Object.keys(OUTCOME) as ProactiveOutcome[]).filter((o) => data.recent[o]);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="mb-1 text-base font-semibold text-hearth-text">Proactive help</h3>
        <p className="text-sm text-hearth-text-muted">
          Hearth notices requests in connected tools and proposes tasks to the person who was asked.
        </p>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-lg border border-hearth-border bg-hearth-card p-4">
        <div>
          <p className="text-sm font-medium text-hearth-text">Offer it in this organization</p>
          <p className="mt-0.5 text-xs text-hearth-text-muted">
            Each person then turns it on in their own profile. While it is on, routines and tasks
            must ask before they send or change anything in a connected tool.
          </p>
        </div>
        <HSwitch
          on={data.enabled}
          label="Offer proactive help in this organization"
          disabled={saving}
          onChange={(enabled) => void save({ enabled })}
        />
      </div>

      {data.enabled && (
        <>
          <fieldset disabled={saving} className="space-y-2">
            <legend className="mb-2 text-sm font-medium text-hearth-text">Sources</legend>
            {SOURCES.map((s) => (
              <label key={s.value} className="flex items-start gap-2 text-sm text-hearth-text">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-[var(--hearth-accent)]"
                  checked={data.sources.includes(s.value)}
                  onChange={(e) =>
                    void save({
                      sources: e.target.checked
                        ? [...data.sources, s.value]
                        : data.sources.filter((x) => x !== s.value),
                    })
                  }
                />
                <span>
                  {s.label}
                  <span className="block text-xs text-hearth-text-muted">{s.help}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <fieldset disabled={saving} className="space-y-2">
            <legend className="mb-2 text-sm font-medium text-hearth-text">Teams</legend>
            {teams.map((t) => (
              <label key={t.id} className="flex items-center gap-2 text-sm text-hearth-text">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--hearth-accent)]"
                  checked={allowed.includes(t.id)}
                  onChange={() => toggleTeam(t.id)}
                />
                {t.name}
              </label>
            ))}
          </fieldset>

          <section>
            <h4 className="text-sm font-medium text-hearth-text">Use</h4>
            <p className="mt-1 text-sm text-hearth-text-muted">
              {data.people.enabled} of {data.people.eligible} people have turned it on.
            </p>
            <h4 className="mt-4 text-sm font-medium text-hearth-text">
              Messages checked in the last 7 days
            </h4>
            {outcomes.length === 0 ? (
              <p className="mt-1 text-sm text-hearth-text-muted">None yet.</p>
            ) : (
              <dl className="mt-1 max-w-sm divide-y divide-hearth-border text-sm">
                {outcomes.map((o) => (
                  <div key={o} className="flex justify-between py-1.5">
                    <dt className="text-hearth-text-muted">{OUTCOME[o]}</dt>
                    <dd className="tabular-nums text-hearth-text">{data.recent[o]}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        </>
      )}
      {alert}
    </div>
  );
}
