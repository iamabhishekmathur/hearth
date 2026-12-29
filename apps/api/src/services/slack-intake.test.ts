import { describe, it, expect, vi } from 'vitest';

vi.mock('../lib/prisma.js', () => ({ prisma: {} }));
vi.mock('./task-detector.js', () => ({ detectAndCreateTask: vi.fn() }));

import { mentionedUsers, messageFromEvent } from './slack-intake.js';

const event = { type: 'message', user: 'U1', channel: 'C1', ts: '1.1', text: 'hi <@U2>' };

describe('mentionedUsers', () => {
  it('keeps the order, drops repeats and the author', () => {
    expect(mentionedUsers('<@U3> <@W2|sam> <@U3> <@U1> <!here> <#C9>', 'U1')).toEqual(['U3', 'W2']);
  });
});

describe('messageFromEvent', () => {
  it('takes a plain message that mentions someone', () => {
    expect(messageFromEvent({ event })).toEqual({
      text: 'hi <@U2>',
      from: 'U1',
      channel: 'C1',
      ts: '1.1',
      threadTs: '1.1',
    });
    expect(messageFromEvent({ event: { ...event, thread_ts: '0.5' } })?.threadTs).toBe('0.5');
  });

  it.each([
    ['no mention', { text: 'hi all' }],
    ['only mentions its author', { text: 'me <@U1>' }],
    ['a bot', { bot_id: 'B1' }],
    ['an edit', { subtype: 'message_changed' }],
    ['a join', { subtype: 'channel_join' }],
    ['another event', { type: 'reaction_added' }],
  ])('ignores %s', (_name, change) => {
    expect(messageFromEvent({ event: { ...event, ...change } })).toBeNull();
  });
});
