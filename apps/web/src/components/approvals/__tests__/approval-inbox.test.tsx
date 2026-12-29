import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-client', () => ({ api: { get: apiGet, post: apiPost } }));

import { ApprovalInbox } from '../approval-inbox';

const action = {
  id: 'a1',
  source: 'routine',
  sourceName: 'Renewal nudges',
  toolName: 'gmail_send_email',
  provider: 'gmail',
  input: { to: 'customer@example.com', body: 'Hello there' },
  status: 'pending',
  error: null,
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
};
const output = {
  id: 'o1',
  agentOutput: 'Weekly report text',
  run: { routine: { name: 'Weekly report' } },
  checkpoint: { name: 'Before sending' },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  apiPost.mockReset();
  apiGet.mockImplementation(async (url: string) => ({
    data: url.endsWith('/actions') ? [action] : [output],
  }));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const render = async () => {
  act(() => root.render(<ApprovalInbox />));
  await flush();
};
const click = async (label: string) => {
  const b = Array.from(container.querySelectorAll('button')).find((x) =>
    x.textContent?.includes(label),
  )!;
  act(() => b.click());
  await flush();
};

describe('ApprovalInbox', () => {
  it('shows exactly what each action will send, and gated outputs', async () => {
    await render();
    for (const text of [
      'Renewal nudges',
      'Gmail send email',
      'customer@example.com',
      'Hello there',
      'Weekly report text',
    ]) {
      expect(container.textContent).toContain(text);
    }
  });

  it('approves with a comment and removes the card', async () => {
    apiPost.mockResolvedValue({ data: { ...action, status: 'done' } });
    await render();
    const input = container.querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'ok');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('Approve and run');
    expect(apiPost).toHaveBeenCalledWith('/approvals/actions/a1/resolve', {
      decision: 'approved',
      comment: 'ok',
    });
    expect(container.textContent).not.toContain('Gmail send email');
  });

  it('says so when an approved action fails, and does not offer it again', async () => {
    apiPost.mockResolvedValue({ data: { ...action, status: 'failed', error: 'Mailbox full' } });
    await render();
    await click('Approve and run');
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Mailbox full');
    expect(container.textContent).not.toContain('Approve and run');
  });

  it('shows an empty state', async () => {
    apiGet.mockResolvedValue({ data: [] });
    await render();
    expect(container.textContent).toContain('Nothing needs your approval');
  });
});
