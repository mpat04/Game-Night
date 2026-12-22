import type { Seat, Settings } from "./types";

export type RoundResult = string | string[] | null;

/**
 * `seq` is a Lamport-style clock: one more than the highest `seq` the sender had
 * seen. Moves made at the same moment on two devices share a `seq`; every device
 * orders moves by (seq, id), so they all replay the same history whatever order
 * the messages arrived in. Old clients send no `seq`; their moves just append.
 */
export type MoveEnvelope = { id: string; by: string; move: unknown; seq?: number };

/** Does `a` come before `b` in the agreed move order? */
export function movesBefore(a: MoveEnvelope, b: MoveEnvelope) {
  if (a.seq === undefined || b.seq === undefined) return false;
  return a.seq !== b.seq ? a.seq < b.seq : a.id < b.id;
}

/** Where `env` belongs in `moves` (kept in agreed order). */
export function insertAt(moves: MoveEnvelope[], env: MoveEnvelope) {
  let i = moves.length;
  while (i > 0 && movesBefore(env, moves[i - 1])) i--;
  return i;
}

/** Every move either copy has, in agreed order. Returns `mine` itself if it already has them all. */
export function mergeMoves(mine: MoveEnvelope[], theirs: MoveEnvelope[]) {
  const have = new Set(mine.map((m) => m.id));
  let out = mine;
  for (const env of theirs) {
    if (have.has(env.id)) continue;
    have.add(env.id);
    const at = insertAt(out, env);
    out = [...out.slice(0, at), env, ...out.slice(at)];
  }
  return out;
}

/** The seq for a new move made on top of `moves`. */
export function nextSeq(moves: MoveEnvelope[]) {
  let max = -1;
  for (const m of moves) if (m.seq !== undefined && m.seq > max) max = m.seq;
  return max + 1;
}

/** One match between two players. The host owns its lifecycle; players add moves. */
export type GameSession = {
  id: string;
  /** Bumped (Date.now()) on every host lifecycle change; newer wins. */
  stamp: number;
  gameId: string;
  settings: Settings;
  bestOf: number;
  seats: Seat[];
  round: number;
  seed: number;
  /** Seat index that goes first this round. */
  first: number;
  /** Winner playerId, a winning team's playerIds, or null for a draw, of each finished round. */
  results: RoundResult[];
  moves: MoveEnvelope[];
  status: "playing" | "ended";
};

/**
 * A few dozen bytes that stand for a whole session: players send this every few
 * seconds instead of the full move history, and anyone whose own digest differs
 * asks for the full session (`sync-req`).
 */
export type SessionDigest = {
  id: string;
  stamp: number;
  round: number;
  status: GameSession["status"];
  /** Number of moves. */
  count: number;
  /** Hash over every move id in agreed order, so equal-length histories with different moves differ. */
  hash: string;
};

export type GameMsg =
  | { kind: "session"; from: string; session: GameSession }
  | { kind: "move"; from: string; sessionId: string; round: number; env: MoveEnvelope; count: number }
  /** Ask for the full session. With `to`, only that player answers; without, the host answers first and others back off. */
  | { kind: "sync-req"; from: string; to?: string }
  | { kind: "digest"; from: string; digest: SessionDigest }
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

const digestCache = new WeakMap<GameSession, SessionDigest>();

/** The session's digest (cached per session object). */
export function digestOf(s: GameSession): SessionDigest {
  const hit = digestCache.get(s);
  if (hit) return hit;
  // FNV-1a (32-bit) over the move ids, comma-separated, in agreed order.
  let h = 0x811c9dc5;
  for (const m of s.moves) {
    for (let i = 0; i < m.id.length; i++) h = Math.imul(h ^ m.id.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ 44, 0x01000193);
  }
  const d: SessionDigest = { id: s.id, stamp: s.stamp, round: s.round, status: s.status, count: s.moves.length, hash: (h >>> 0).toString(36) };
  digestCache.set(s, d);
  return d;
}

export function sameDigest(a: SessionDigest, b: SessionDigest) {
  return a.id === b.id && a.stamp === b.stamp && a.status === b.status && a.count === b.count && a.hash === b.hash;
}

/**
 * Should a device holding `mine` fetch the full session behind `theirs`?
 * Yes when theirs would win `isNewer`, or when both hold the same number of
 * different moves (merging gives both sides the union). No when ours is ahead:
 * they will ask us when they see our digest.
 */
export function digestWants(theirs: SessionDigest, mine: SessionDigest | null) {
  if (!mine) return true;
  if (theirs.stamp !== mine.stamp) return theirs.stamp > mine.stamp;
  if (theirs.id !== mine.id) return false;
  if (theirs.count !== mine.count) return theirs.count > mine.count;
  return theirs.hash !== mine.hash;
}

export const BEST_OF_OPTIONS = [1, 3, 5] as const;

export function tally(results: RoundResult[], seats: Seat[]) {
  return seats.map((s) => results.filter((w) => (Array.isArray(w) ? w.includes(s.playerId) : w === s.playerId)).length);
}

/** The match winner: someone nobody can catch any more, or the sole leader once all rounds are played. */
export function champion(wins: number[], seats: Seat[], roundsLeft: number): Seat | null {
  let best = -1, second = -1, at = -1;
  wins.forEach((w, i) => {
    if (w > best) { second = best; best = w; at = i; }
    else if (w > second) second = w;
  });
  if (at < 0 || best <= 0) return null;
  if (best > second + Math.max(0, roundsLeft)) return seats[at];
  return null;
}
