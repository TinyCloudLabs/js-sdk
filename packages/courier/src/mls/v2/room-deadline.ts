export interface RoomClock { now: number; uptime: number; boot?: string }
export interface RoomDeadline { expiresAt: number; endsAtUptime?: number; boot?: string }

export function deadlineAfter(clock: RoomClock, ms: number): RoomDeadline {
  return { expiresAt: clock.now + ms, endsAtUptime: clock.uptime + ms, boot: clock.boot };
}

/** A known boot supersedes wall time. Without a boot ID, only wall time is comparable. */
export function timeLeft(deadline: RoomDeadline, clock: RoomClock): number {
  if (clock.boot !== undefined && deadline.boot !== clock.boot) return 0;
  const left = clock.boot === undefined ? deadline.expiresAt - clock.now : (deadline.endsAtUptime ?? 0) - clock.uptime;
  return Number.isFinite(left) && left > 0 ? left : 0;
}
