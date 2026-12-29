import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import type { Task } from '@hearth/shared';
import { KanbanColumn } from '../kanban-column';

const task = (id: string) =>
  ({ id, title: `Task ${id}`, source: 'slack', status: 'auto_detected', priority: 0 }) as Task;

let container: HTMLDivElement;
let root: Root;
const onTriage = vi.fn(async () => {});
const render = (tasks: Task[]) =>
  act(() =>
    root.render(
      <KanbanColumn
        status="auto_detected"
        tasks={tasks}
        onTaskClick={() => {}}
        onDrop={() => {}}
        onTriage={onTriage}
      />,
    ),
  );
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const button = (label: string) =>
  Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(label))!;

beforeEach(() => {
  onTriage.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('deciding many tasks', () => {
  it('accepts the picked ones only', async () => {
    render([task('1'), task('2'), task('3')]);
    await click(container.querySelector('[aria-label="Select Task 1"]')!);
    await click(container.querySelector('[aria-label="Select Task 3"]')!);
    await click(button('Accept 2'));
    expect(onTriage).toHaveBeenCalledWith(['1', '3'], 'accept');
  });

  it('never includes a task that arrived after "select all"', async () => {
    render([task('1'), task('2')]);
    await click(container.querySelector('label input')!);
    render([task('2'), task('new')]);
    await click(button('Dismiss 1'));
    expect(onTriage).toHaveBeenCalledWith(['2'], 'dismiss');
  });
});
