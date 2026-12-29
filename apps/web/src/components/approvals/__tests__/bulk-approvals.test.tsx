import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-client', () => ({ api: { get: apiGet, post: apiPost } }));

import { ApprovalInbox } from '../approval-inbox';

const action = (id: string, toolName: string, to: string, bulkApprovable = true) => ({
  id,
  source: 'routine',
  sourceName: 'Nudges',
  toolName,
  provider: 'gmail',
  input: { to },
  status: 'pending',
  error: null,
  bulkApprovable,
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 86_400_000 * 5).toISOString(),
});

let container: HTMLDivElement;
let root: Root;
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const button = (label: string) =>
  Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(label))!;
const click = async (el: HTMLElement) => {
  act(() => el.click());
  await flush();
};
const selectAll = () => container.querySelector<HTMLInputElement>('label input[type=checkbox]')!;

beforeEach(async () => {
  apiPost.mockReset();
  apiGet.mockImplementation(async (url: string) => ({
    data: url.endsWith('/actions')
      ? [
          action('a', 'gmail_send_email', 'ann@x.example'),
          action('b', 'gmail_send_email', 'bob@x.example'),
          action('c', 'jira_create_issue', 'OPS'),
          action('d', 'jira_delete_issue', 'OPS-1', false),
        ]
      : [],
  }));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<ApprovalInbox />));
  await flush();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('deciding many approvals', () => {
  it('leaves deletions out, and shows every item again before anything runs', async () => {
    expect(container.textContent).toContain('Select all 3 shown');
    expect(container.querySelector('[aria-label="Select Jira delete issue"]')).toBeNull();
    await click(selectAll());
    await click(button('Review selected'));
    for (const t of ['ann@x.example', 'bob@x.example', 'Check 3 items']) {
      expect(container.textContent).toContain(t);
    }
    expect(container.textContent).not.toContain('OPS-1');
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('decides only what the filter shows', async () => {
    await click(selectAll());
    await click(button('Gmail send email'));
    expect(container.textContent).toContain('2 selected');
    await click(button('Review selected'));
    expect(container.textContent).not.toContain('Jira create issue');
  });

  it('runs each by itself and says which one failed', async () => {
    apiPost.mockImplementation(async (url: string) => ({
      data: url.includes('/b/') ? { status: 'failed', error: 'Mailbox full' } : { status: 'done' },
    }));
    await click(selectAll());
    await click(button('Review selected'));
    await click(button('Approve and run 3'));
    expect(apiPost.mock.calls.map((c) => c[0])).toEqual([
      '/approvals/actions/a/resolve',
      '/approvals/actions/b/resolve',
      '/approvals/actions/c/resolve',
    ]);
    expect(apiPost.mock.calls[0][1]).toEqual({ decision: 'approved', bulk: true });
    expect(container.querySelector('[role=status]')!.textContent).toBe('Approved 2 of 3, 1 failed');
    expect(container.querySelector('[role=alert]')!.textContent).toBe('Mailbox full');
    await click(button('Back to approvals'));
    expect(container.textContent).toContain('Jira delete issue');
    expect(container.textContent).not.toContain('ann@x.example');
  });

  it('stops on request and leaves the rest waiting', async () => {
    let finish!: (v: unknown) => void;
    apiPost.mockImplementation(() => new Promise((r) => (finish = r)));
    await click(selectAll());
    await click(button('Review selected'));
    await click(button('Approve and run 3'));
    await click(button('Stop'));
    finish({ data: { status: 'done' } });
    await flush();
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role=status]')!.textContent).toContain(
      'Approved 1 of 3. The rest still wait for you.',
    );
    await click(button('Back to approvals'));
    expect(container.textContent).toContain('bob@x.example');
  });
});
