import type { Seat, Settings } from "./types";

export type MoveEnvelope = { id: string; by: string; move: unknown };

/** One match between two players. The host owns its lifecycle; players add moves. */
export type GameSession = {
  id: string;
  /** Bumped (Date.now()) on every host lifecycle change; newer wins. */
  stamp: number;
  gameId: string;
  settings: Settings;
  bestOf: number;
  seats: [Seat, Seat];
  round: number;
  seed: number;
  first: 0 | 1;
  /** Winner playerId (or null for a draw) of each finished round. */
  results: (string | null)[];
  moves: MoveEnvelope[];
  status: "playing" | "ended";
};

export type GameMsg =
  | { kind: "session"; from: string; session: GameSession }
  | { kind: "move"; from: string; sessionId: string; round: number; env: MoveEnvelope; count: number }
  | { kind: "sync-req"; from: string }
  | { kind: "sync"; from: string; session: GameSession }
  | { kind: "signal"; from: string; sessionId: string; round: number; data: unknown }
  | { kind: "browsing"; from: string; gameId: string | null };

/** Should `incoming` replace `current`? */
export function isNewer(incoming: GameSession, current: GameSession | null) {
  if (!current) return true;
  if (incoming.stamp !== current.stamp) return incoming.stamp > current.stamp;
  if (incoming.id !== current.id) return false;
  if (incoming.moves.length !== current.moves.length) return incoming.moves.length > current.moves.length;
  // Same length but different moves: two devices applied conflicting moves in a
  // different order. Settle on the copy whose first differing move id sorts
  // lowest, so every device converges on the same history.
  for (let i = 0; i < incoming.moves.length; i++) {
    const a = incoming.moves[i].id;
    const b = current.moves[i].id;
    if (a !== b) return a < b;
  }
  return false;
}

export const BEST_OF_OPTIONS = [1, 3, 5] as const;

export function winsNeeded(bestOf: number) {
  return Math.floor(bestOf / 2) + 1;
}

export function tally(results: (string | null)[], seats: [Seat, Seat]) {
  return seats.map((s) => results.filter((w) => w === s.playerId).length) as [number, number];
}
