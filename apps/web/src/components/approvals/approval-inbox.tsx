import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ToolActionRequest } from '@hearth/shared';
import { HBadge, HButton, HEyebrow } from '@/components/ui/primitives';
import { useApprovals, type Decision, type GateApproval } from '@/hooks/use-approvals';

/** "gmail_send_email" → "Gmail send email" */
function toolLabel(name: string): string {
  const words = name.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function daysLeft(expiresAt: string): string {
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000);
  return days <= 1 ? 'Expires within a day' : `Expires in ${days} days`;
}

interface CardProps {
  id: string;
  eyebrow: string;
  title: string;
  note?: string | null;
  badge?: string | null;
  approveLabel: string;
  /** Returns an error message when the decision was saved but the work failed. */
  onDecide: (decision: Decision, comment?: string) => Promise<string | null>;
  onDone: () => void;
  selected: boolean;
  /** Missing for an item that must be decided on its own. */
  onSelect?: () => void;
  children: ReactNode;
}

function ApprovalCard(props: CardProps) {
  const { id, eyebrow, title, note, badge, approveLabel, onDecide, onDone, children } = props;
  const { selected, onSelect } = props;
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The decision can no longer change; only dismissing is left. */
  const [closed, setClosed] = useState(false);

  async function decide(decision: Decision) {
    setBusy(true);
    setError(null);
    try {
      const failure = await onDecide(decision, comment.trim() || undefined);
      if (!failure) return onDone();
      setError(`Approved, but the action failed: ${failure}`);
      setClosed(true);
    } catch (err) {
      const e = err as { status?: number; message?: string };
      setError(e.message ?? 'Something went wrong');
      setClosed(e.status === 404 || e.status === 409);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      aria-labelledby={`approval-${id}`}
      className="animate-fade-in rounded-lg border border-hearth-border bg-hearth-card p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <HEyebrow>{eyebrow}</HEyebrow>
          <h2
            id={`approval-${id}`}
            className="mt-1 break-words text-[15px] font-semibold text-hearth-text"
          >
            {title}
          </h2>
          {note && <p className="mt-0.5 text-xs text-hearth-text-muted">{note}</p>}
        </div>
        <div className="flex items-center gap-3">
          {badge && <HBadge tone="accent">{badge}</HBadge>}
          {onSelect ? (
            <input
              type="checkbox"
              checked={selected}
              onChange={onSelect}
              aria-label={`Select ${title}`}
              className="h-4 w-4 cursor-pointer accent-[var(--hearth-accent)]"
            />
          ) : (
            <span className="text-xs text-hearth-text-muted">Decide on its own</span>
          )}
        </div>
      </header>

      <div className="mt-3 max-h-80 overflow-y-auto rounded-md border border-hearth-border bg-hearth-card-alt p-3">
        {children}
      </div>

      {error && (
        <p role="alert" className="mt-3 text-xs text-hearth-err">
          {error}
        </p>
      )}

      {closed ? (
        <div className="mt-3">
          <HButton variant="secondary" size="sm" onClick={onDone}>
            Dismiss
          </HButton>
        </div>
      ) : (
        <>
          <input
            type="text"
            value={comment}
            maxLength={1000}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Comment (optional)"
            aria-label="Comment"
            className="mt-3 w-full rounded-md border border-hearth-border-strong bg-hearth-card px-2.5 py-1.5 text-[13px] text-hearth-text focus:border-hearth-accent focus:shadow-hearth-focus focus:outline-none"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <HButton
              variant="accent"
              size="sm"
              icon="check"
              disabled={busy}
              onClick={() => decide('approved')}
            >
              {approveLabel}
            </HButton>
            <HButton
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => decide('rejected')}
            >
              Reject
            </HButton>
          </div>
        </>
      )}
    </article>
  );
}

function ActionInput({ input }: { input: ToolActionRequest['input'] }) {
  const entries = Object.entries(input);
  if (entries.length === 0) {
    return <p className="text-xs text-hearth-text-muted">No details were given.</p>;
  }
  return (
    <dl className="space-y-2">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt className="text-[11px] font-semibold text-hearth-text-faint">{toolLabel(key)}</dt>
          <dd className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-hearth-text">
            {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const SOURCE_LABEL: Record<ToolActionRequest['source'], string> = {
  routine: 'Routine',
  task: 'Task',
  chat: 'Chat',
  other: 'Hearth',
};

/** One waiting item, whichever kind it is. */
interface Item {
  id: string;
  /** Items of the same kind can be filtered and picked together. */
  kind: string;
  eyebrow: string;
  title: string;
  note?: string | null;
  badge?: string | null;
  approveLabel: string;
  bulk: boolean;
  decide: (decision: Decision, comment?: string, bulk?: boolean) => Promise<string | null>;
  body: ReactNode;
}

export function ApprovalInbox() {
  const { actions, outputs, state, resolveAction, resolveOutput, remove } = useApprovals();
  const [kind, setKind] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [reviewing, setReviewing] = useState<Item[] | null>(null);

  if (state === 'loading') return <p className="text-sm text-hearth-text-faint">Loading…</p>;
  if (state === 'error') {
    return (
      <p role="alert" className="text-sm text-hearth-err">
        Could not load approvals. Try again in a moment.
      </p>
    );
  }

  if (reviewing) {
    return (
      <BulkReview
        items={reviewing}
        onDecided={remove}
        onClose={() => {
          setReviewing(null);
          setPicked(new Set());
        }}
      />
    );
  }

  const items: Item[] = [
    ...actions.map((a) => ({
      id: a.id,
      kind: toolLabel(a.toolName),
      eyebrow: a.sourceName
        ? `${SOURCE_LABEL[a.source]}: ${a.sourceName}`
        : SOURCE_LABEL[a.source],
      title: toolLabel(a.toolName),
      note: daysLeft(a.expiresAt),
      badge: a.provider,
      approveLabel: 'Approve and run',
      bulk: a.bulkApprovable,
      decide: async (decision: Decision, comment?: string, bulk?: boolean) => {
        const done = await resolveAction(a.id, decision, comment, bulk);
        return done.status === 'failed' ? (done.error ?? 'unknown error') : null;
      },
      body: <ActionInput input={a.input} />,
    })),
    ...outputs.map((o: GateApproval) => ({
      id: o.id,
      kind: 'Routine outputs',
      eyebrow: `Routine: ${o.run?.routine?.name ?? 'Unknown'}`,
      title: o.checkpoint?.name ?? 'Approval gate',
      note: o.checkpoint?.description,
      approveLabel: 'Approve and deliver',
      bulk: true,
      decide: async (decision: Decision, comment?: string) => {
        await resolveOutput(o.id, decision, comment);
        return null;
      },
      body: (
        <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-hearth-text">
          {o.agentOutput || 'This run produced no text.'}
        </p>
      ),
    })),
  ];

  if (items.length === 0) {
    return (
      <div className="animate-fade-in rounded-lg border border-dashed border-hearth-border-strong p-6 text-center">
        <p className="text-sm font-medium text-hearth-text">Nothing needs your approval</p>
        <p className="mt-1 text-xs text-hearth-text-muted">
          When a routine or task wants to act for you, it shows up here first.
        </p>
      </div>
    );
  }

  const kinds = [...new Set(items.map((i) => i.kind))];
  const activeKind = kind && kinds.includes(kind) ? kind : null;
  const shown = activeKind ? items.filter((i) => i.kind === activeKind) : items;
  const selectable = shown.filter((i) => i.bulk);
  // Only what is on screen counts, so a hidden item is never decided.
  const selected = selectable.filter((i) => picked.has(i.id));

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="space-y-4">
      {kinds.length > 1 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by type">
          {[null, ...kinds].map((k) => (
            <button
              key={k ?? ''}
              type="button"
              aria-pressed={activeKind === k}
              onClick={() => setKind(k)}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                activeKind === k
                  ? 'bg-hearth-chip text-hearth-text'
                  : 'text-hearth-text-muted hover:bg-hearth-chip'
              }`}
            >
              {k ?? 'All'}
            </button>
          ))}
        </div>
      )}
      {selectable.length > 1 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hearth-border bg-hearth-card px-4 py-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-hearth-text">
            <input
              type="checkbox"
              checked={selected.length === selectable.length}
              ref={(el) => {
                if (el) {
                  el.indeterminate = selected.length > 0 && selected.length < selectable.length;
                }
              }}
              onChange={(e) =>
                setPicked(new Set(e.target.checked ? selectable.map((i) => i.id) : []))
              }
              className="h-4 w-4 cursor-pointer accent-[var(--hearth-accent)]"
            />
            {selected.length > 0
              ? `${selected.length} selected`
              : `Select all ${selectable.length} shown`}
          </label>
          <HButton
            variant="accent"
            size="sm"
            className="disabled:opacity-50"
            disabled={selected.length === 0}
            onClick={() => setReviewing(selected)}
          >
            Review selected
          </HButton>
        </div>
      )}
      {shown.map((i) => (
        <ApprovalCard
          key={i.id}
          id={i.id}
          eyebrow={i.eyebrow}
          title={i.title}
          note={i.note}
          badge={i.badge}
          approveLabel={i.approveLabel}
          onDecide={i.decide}
          onDone={() => remove(i.id)}
          selected={picked.has(i.id)}
          onSelect={i.bulk ? () => toggle(i.id) : undefined}
        >
          {i.body}
        </ApprovalCard>
      ))}
    </div>
  );
}

type Result = 'done' | { error: string };

/**
 * The last look before deciding several items: every recipient and change, in
 * full. They run one after another, so each succeeds or fails by itself and the
 * rest can be stopped.
 */
function BulkReview({
  items,
  onDecided,
  onClose,
}: {
  items: Item[];
  onDecided: (id: string) => void;
  onClose: () => void;
}) {
  const [results, setResults] = useState<Record<string, Result>>({});
  const [running, setRunning] = useState<Decision | null>(null);
  const [finished, setFinished] = useState<Decision | null>(null);
  const stop = useRef(false);
  useEffect(
    () => () => {
      stop.current = true; // Leaving the page stops what has not run yet.
    },
    [],
  );

  async function run(decision: Decision) {
    stop.current = false;
    setRunning(decision);
    for (const item of items) {
      if (stop.current) break;
      let result: Result = 'done';
      try {
        const failure = await item.decide(decision, undefined, true);
        if (failure) result = { error: failure };
        onDecided(item.id);
      } catch (err) {
        const e = err as { status?: number; message?: string };
        result = { error: e.message ?? 'Something went wrong' };
        if (e.status === 404 || e.status === 409) onDecided(item.id);
      }
      setResults((r) => ({ ...r, [item.id]: result }));
    }
    setRunning(null);
    setFinished(decision);
  }

  const handled = Object.values(results);
  const failed = handled.filter((r) => r !== 'done').length;
  const verb = (running ?? finished) === 'rejected' ? 'Rejected' : 'Approved';
  const count = `${items.length} ${items.length === 1 ? 'item' : 'items'}`;

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hearth-border bg-hearth-card px-4 py-3">
        <p role="status" className="text-sm font-medium text-hearth-text">
          {running || finished
            ? `${verb} ${handled.length - failed} of ${items.length}` +
              (failed ? `, ${failed} failed` : '') +
              (finished && handled.length < items.length ? '. The rest still wait for you.' : '')
            : `Check ${count} before you decide`}
        </p>
        <div className="flex flex-wrap gap-2">
          {running ? (
            <HButton variant="secondary" size="sm" onClick={() => (stop.current = true)}>
              Stop
            </HButton>
          ) : finished ? (
            <HButton variant="secondary" size="sm" onClick={onClose}>
              Back to approvals
            </HButton>
          ) : (
            <>
              <HButton variant="ghost" size="sm" onClick={onClose}>
                Back
              </HButton>
              <HButton variant="secondary" size="sm" onClick={() => void run('rejected')}>
                Reject {items.length}
              </HButton>
              <HButton
                variant="accent"
                size="sm"
                icon="check"
                onClick={() => void run('approved')}
              >
                Approve and run {items.length}
              </HButton>
            </>
          )}
        </div>
      </div>

      <ol className="divide-y divide-hearth-border rounded-lg border border-hearth-border bg-hearth-card">
        {items.map((i) => {
          const result = results[i.id];
          return (
            <li key={i.id} className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-hearth-text">{i.title}</p>
                <p className="text-xs text-hearth-text-muted">
                  {result === 'done' ? verb : i.eyebrow}
                </p>
              </div>
              {result && result !== 'done' && (
                <p role="alert" className="mt-1 text-xs text-hearth-err">
                  {result.error}
                </p>
              )}
              <div className="mt-2">{i.body}</div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
