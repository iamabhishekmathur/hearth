import { useState, type ReactNode } from 'react';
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
  children: ReactNode;
}

function ApprovalCard(props: CardProps) {
  const { id, eyebrow, title, note, badge, approveLabel, onDecide, onDone, children } = props;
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
        {badge && <HBadge tone="accent">{badge}</HBadge>}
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

export function ApprovalInbox() {
  const { actions, outputs, state, resolveAction, resolveOutput, remove } = useApprovals();

  if (state === 'loading') return <p className="text-sm text-hearth-text-faint">Loading…</p>;
  if (state === 'error') {
    return (
      <p role="alert" className="text-sm text-hearth-err">
        Could not load approvals. Try again in a moment.
      </p>
    );
  }
  if (actions.length + outputs.length === 0) {
    return (
      <div className="animate-fade-in rounded-lg border border-dashed border-hearth-border-strong p-6 text-center">
        <p className="text-sm font-medium text-hearth-text">Nothing needs your approval</p>
        <p className="mt-1 text-xs text-hearth-text-muted">
          When a routine or task wants to act for you, it shows up here first.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {actions.map((a) => (
        <ApprovalCard
          key={a.id}
          id={a.id}
          eyebrow={
            a.sourceName ? `${SOURCE_LABEL[a.source]}: ${a.sourceName}` : SOURCE_LABEL[a.source]
          }
          title={toolLabel(a.toolName)}
          note={daysLeft(a.expiresAt)}
          badge={a.provider}
          approveLabel="Approve and run"
          onDecide={async (decision, comment) => {
            const done = await resolveAction(a.id, decision, comment);
            return done.status === 'failed' ? (done.error ?? 'unknown error') : null;
          }}
          onDone={() => remove(a.id)}
        >
          <ActionInput input={a.input} />
        </ApprovalCard>
      ))}
      {outputs.map((o: GateApproval) => (
        <ApprovalCard
          key={o.id}
          id={o.id}
          eyebrow={`Routine: ${o.run?.routine?.name ?? 'Unknown'}`}
          title={o.checkpoint?.name ?? 'Approval gate'}
          note={o.checkpoint?.description}
          approveLabel="Approve and deliver"
          onDecide={async (decision, comment) => {
            await resolveOutput(o.id, decision, comment);
            return null;
          }}
          onDone={() => remove(o.id)}
        >
          <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-hearth-text">
            {o.agentOutput || 'This run produced no text.'}
          </p>
        </ApprovalCard>
      ))}
    </div>
  );
}
