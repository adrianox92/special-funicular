import { shouldPollUnread, UNREAD_POLL_MS } from '../../utils/unreadPoll';

describe('shouldPollUnread', () => {
  test('no sondea con la pestaña oculta', () => {
    expect(shouldPollUnread({
      visibilityState: 'hidden',
      lastFetchAt: 0,
      now: UNREAD_POLL_MS * 3,
    })).toBe(false);
  });

  test('respeta el intervalo de 45 min', () => {
    const now = 10_000_000;
    expect(shouldPollUnread({
      visibilityState: 'visible',
      lastFetchAt: now - 5 * 60 * 1000,
      now,
    })).toBe(false);
    expect(shouldPollUnread({
      visibilityState: 'visible',
      lastFetchAt: now - UNREAD_POLL_MS,
      now,
    })).toBe(true);
  });
});
