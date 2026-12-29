import { useState } from 'react';
import { HButton } from '@/components/ui/primitives';

interface TriageBarProps {
  total: number;
  selected: number;
  onSelectAll: (all: boolean) => void;
  onDecide: (action: 'accept' | 'dismiss') => Promise<void>;
}

/** Select all, then accept or dismiss, above a column of proposed tasks. */
export function TriageBar({ total, selected, onSelectAll, onDecide }: TriageBarProps) {
  const [busy, setBusy] = useState(false);

  async function decide(action: 'accept' | 'dismiss') {
    setBusy(true);
    try {
      await onDecide(action);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="px-3 pb-2">
      <label className="flex cursor-pointer items-center gap-2 text-xs text-hearth-text-muted">
        <input
          type="checkbox"
          checked={selected === total}
          ref={(el) => {
            if (el) el.indeterminate = selected > 0 && selected < total;
          }}
          onChange={(e) => onSelectAll(e.target.checked)}
          className="h-4 w-4 cursor-pointer accent-[var(--hearth-accent)]"
        />
        {selected > 0 ? `${selected} selected` : `Select all ${total} shown`}
      </label>
      {selected > 0 && (
        <div className="mt-2 flex gap-2">
          <HButton variant="accent" size="sm" disabled={busy} onClick={() => void decide('accept')}>
            Accept {selected}
          </HButton>
          <HButton variant="ghost" size="sm" disabled={busy} onClick={() => void decide('dismiss')}>
            Dismiss {selected}
          </HButton>
        </div>
      )}
    </div>
  );
}
