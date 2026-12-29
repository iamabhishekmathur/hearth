import { useCallback, useEffect, useState } from 'react';
import type { ApprovalRequest, ToolActionRequest } from '@hearth/shared';
import { api } from '@/lib/api-client';

/** A routine output held at an approval gate, with what the list endpoint joins in. */
export interface GateApproval extends ApprovalRequest {
  run?: { routine?: { name: string } };
  checkpoint?: { name: string; description?: string | null };
}

export type Decision = 'approved' | 'rejected';

/** Everything waiting for the caller: agent actions and gated routine outputs. */
export function useApprovals() {
  const [actions, setActions] = useState<ToolActionRequest[]>([]);
  const [outputs, setOutputs] = useState<GateApproval[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  const refresh = useCallback(async () => {
    try {
      const [a, o] = await Promise.all([
        api.get<{ data: ToolActionRequest[] }>('/approvals/actions'),
        api.get<{ data: GateApproval[] }>('/approvals'),
      ]);
      setActions(a.data ?? []);
      setOutputs(o.data ?? []);
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const resolveAction = useCallback(
    async (id: string, decision: Decision, comment?: string, bulk?: boolean) =>
      (
        await api.post<{ data: ToolActionRequest }>(`/approvals/actions/${id}/resolve`, {
          decision,
          comment,
          ...(bulk && { bulk }),
        })
      ).data,
    [],
  );

  const resolveOutput = useCallback(
    (id: string, decision: Decision, comment?: string) =>
      api.post(`/approvals/${id}/resolve`, { decision, comment }),
    [],
  );

  const remove = useCallback((id: string) => {
    setActions((list) => list.filter((x) => x.id !== id));
    setOutputs((list) => list.filter((x) => x.id !== id));
  }, []);

  return { actions, outputs, state, refresh, resolveAction, resolveOutput, remove };
}
