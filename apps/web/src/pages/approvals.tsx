import { ApprovalInbox } from '@/components/approvals/approval-inbox';

export function ApprovalsPage() {
  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="border-b border-hearth-border px-4 py-4 sm:px-6">
        <h1 className="font-display text-xl font-medium text-hearth-text">Approvals</h1>
        <p className="mt-0.5 text-sm text-hearth-text-muted">
          What routines and tasks want to do or deliver for you. Nothing here happens until you
          approve.
        </p>
      </div>
      <div className="mx-auto w-full max-w-[920px] flex-1 px-4 py-5 sm:px-6">
        <ApprovalInbox />
      </div>
    </div>
  );
}
