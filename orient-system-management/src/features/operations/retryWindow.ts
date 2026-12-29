// Leave a minute for transit before the server's 24-hour retention boundary.
export const retryWindowMs = 24 * 60 * 60 * 1000 - 60_000;

export function readClock() {
  return { wall: Date.now(), ticks: performance.now() };
}

type Clock = ReturnType<typeof readClock>;

export function retryTiming(
  start: Clock,
  last: Clock,
  failed: Clock,
  now: Clock,
  retryAfter?: string,
) {
  const wall = now.wall - start.wall;
  const ticks = now.ticks - start.ticks;
  const remaining = retryWindowMs - Math.max(wall, ticks);
  if (
    !Number.isFinite(remaining) ||
    remaining <= 0 ||
    now.wall < Math.max(last.wall, failed.wall) ||
    now.ticks < Math.max(last.ticks, failed.ticks) ||
    failed.wall < start.wall ||
    failed.ticks < start.ticks ||
    Math.abs(wall - ticks) > 60_000
  )
    return;

  // Use the slower clock for a minimum wait and the faster for expiry.
  const wait = !retryAfter
    ? 0
    : /^\d+$/.test(retryAfter)
      ? Number(retryAfter) * 1000
      : Date.parse(retryAfter) - failed.wall;
  const delay =
    wait - Math.min(now.wall - failed.wall, now.ticks - failed.ticks);
  if (!Number.isFinite(delay) || delay >= remaining) return;
  return {
    canRetry: delay <= 0,
    checkIn: Math.ceil(delay > 0 ? delay : remaining),
  };
}
