import type { Seat } from "../types";

/**
 * Party games with timers need one device to call time (end a round, blow up a
 * bomb, run the snakes). Every device picks the same one: the first seated
 * player, in seat order, who is still in the lobby. If they drop, the next one
 * takes over automatically.
 */
export function refereeOf(seats: readonly Seat[], online: readonly string[]): string | null {
  return seats.find((s) => online.includes(s.playerId))?.playerId ?? null;
}
