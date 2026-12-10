export const UNREAD_POLL_MS = 45 * 60 * 1000;

export function shouldPollUnread({
  visibilityState,
  lastFetchAt,
  now = Date.now(),
  intervalMs = UNREAD_POLL_MS,
} = {}) {
  if (visibilityState && visibilityState !== 'visible') return false;
  if (lastFetchAt && now - lastFetchAt < intervalMs) return false;
  return true;
}
