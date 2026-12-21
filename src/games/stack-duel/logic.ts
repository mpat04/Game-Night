import { makeRng } from "../rng";
import type { InitContext, Outcome, Seats } from "../types";

// All lengths are integer hundredths of a block unit (a block is 100 tall),
// so stability is decided with exact integer arithmetic on every device.

export type Speed = "slow" | "normal" | "fast";

export type Block = { x: number; w: number; by: number };

export type Topple = {
  /** Seat that dropped the fatal block (the loser). */
  by: number;
  /** Level that gave way: 0 = the stone base, i = i-th dropped block. Everything above it falls. */
  level: number;
  /** -1 falls left, 1 falls right. */
  dir: -1 | 1;
  /** The block missed the top entirely and fell past it. */
  miss: boolean;
};

export type State = {
  /** playerIds in turn order. */
  players: string[];
  first: number;
  /** Seat whose turn it is. */
  seat: number;
  /** Seats skipped for good after leaving mid-game (3+ players only). */
  out: number[];
  speed: Speed;
  timer: number;
  windOn: boolean;
  /** Width of the block for each turn. */
  widths: number[];
  /** Wind for each turn (0 when wind is off). Positive pushes right. */
  winds: number[];
  /** Crane swing phase (0..1) at the start of each turn. Visual only, but same on every screen. */
  phases: number[];
  blocks: Block[];
  /** Number of drops so far. */
  turn: number;
  toppled: Topple | null;
  /** The topple animation has played; the round is over. */
  settled: boolean;
};

export type Move =
  /** auto: sent by a turn timer; the opponent may send it as a fallback if the dropper went quiet. */
  | { type: "drop"; x: number; turn: number; auto?: boolean }
  | { type: "settle"; turn: number }
  /** Someone else skips the dropper's turn for good because they left the lobby (3+ players). */
  | { type: "skip"; turn: number; seat: number };

export const BASE: Block & { by: 0 } = { x: 0, w: 400, by: 0 };
export const MAX_BLOCKS = 60;
/** Turns until the game reaches full difficulty. */
export const RAMP_TURNS = 24;
/** 0 at the first drop, 1 once the tower is RAMP_TURNS tall. */
export const rampOf = (turn: number) => Math.min(1, turn / RAMP_TURNS);
/** Crane swings ±this many units around the middle. */
export const CRANE_RANGE = 3.2;
/** Most extreme x a drop may carry (units). */
export const MAX_X = 6;

export function initState(ctx: InitContext<Seats>): State {
  const rng = makeRng(ctx.seed);
  const mixed = ctx.settings.blocks !== "even";
  const windOn = ctx.settings.wind === true;
  const widths: number[] = [];
  const winds: number[] = [];
  const phases: number[] = [];
  for (let i = 0; i < MAX_BLOCKS; i++) {
    // Starts easy and gets harder as the tower grows: blocks shrink, gusts strengthen.
    const d = rampOf(i);
    // Widths are an even number of hundredths so halves stay integers.
    // Even: every player at the same height gets the same width, 3.00 shrinking to 1.80.
    // Mixed: random widths around that, between 1.40 and 3.20.
    const even = 300 - 120 * d;
    const w = mixed ? even - 40 + rng.int(81) : even;
    widths.push(2 * Math.round(Math.max(140, Math.min(320, w)) / 2));
    const mag = Math.round((5 + rng.int(21)) * (0.25 + 0.75 * d)); // up to 0.05 .. 0.25
    const sign = rng.next() < 0.5 ? -1 : 1;
    winds.push(windOn ? sign * Math.max(1, mag) : 0);
    phases.push(Math.round(rng.next() * 1000) / 1000);
  }
  const speed = (["slow", "normal", "fast"] as const).find((s) => s === ctx.settings.speed) ?? "normal";
  return {
    players: ctx.players,
    first: ctx.first,
    seat: ctx.first,
    out: [],
    speed,
    timer: Number(ctx.settings.timer) || 0,
    windOn,
    widths,
    winds,
    phases,
    blocks: [],
    turn: 0,
    toppled: null,
    settled: false,
  };
}

export function currentSeat(s: State): number {
  return s.seat;
}

/** Seats still taking turns. */
export function activeSeats(s: State): number[] {
  return s.players.map((_, i) => i).filter((i) => !s.out.includes(i));
}

/** The next seat after `seat` that is still in, in turn order. */
export function seatAfter(s: State, seat: number, out = s.out): number {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (seat + k) % n;
    if (!out.includes(i)) return i;
  }
  return seat;
}

/** The seat still in that plays just before `seat` in turn order. */
export function seatBefore(s: State, seat: number): number {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (seat - k + n) % n;
    if (!s.out.includes(i)) return i;
  }
  return seat;
}

export function levels(s: State): Block[] {
  return [BASE, ...s.blocks];
}

/**
 * Find the lowest level whose load (everything above it) has its center of mass,
 * shifted by the wind, outside the level's own extent. null = stable.
 */
export function findFailure(lv: Block[], wind: number): { level: number; dir: -1 | 1 } | null {
  let M = 0;
  let S = 0;
  let fail: { level: number; dir: -1 | 1 } | null = null;
  for (let k = lv.length - 2; k >= 0; k--) {
    const above = lv[k + 1];
    M += above.w;
    S += above.w * above.x;
    const b = lv[k];
    const half = b.w / 2;
    const lo = (b.x - half - wind) * M;
    const hi = (b.x + half - wind) * M;
    if (S < lo) fail = { level: k, dir: -1 };
    else if (S > hi) fail = { level: k, dir: 1 };
  }
  return fail;
}

/** 0 (rock solid) .. 1 (about to tip): worst ratio of COM offset to half-width over all levels. */
export function wobble(lv: Block[], wind: number): number {
  let M = 0;
  let S = 0;
  let worst = 0;
  for (let k = lv.length - 2; k >= 0; k--) {
    const above = lv[k + 1];
    M += above.w;
    S += above.w * above.x;
    const b = lv[k];
    const r = Math.abs(S / M + wind - b.x) / (b.w / 2);
    if (r > worst) worst = r;
  }
  return Math.min(1, worst);
}

export function applyMove(s: State, move: Move, by: string): State | null {
  const seat = s.players.indexOf(by);
  if (seat < 0 || !move || typeof move !== "object") return null;
  if (move.type === "settle") {
    if (!s.toppled || s.settled || move.turn !== s.turn) return null;
    return { ...s, settled: true };
  }
  if (move.type === "skip") {
    if (s.toppled || s.turn >= MAX_BLOCKS || s.players.length < 3) return null;
    if (move.turn !== s.turn || move.seat !== s.seat || seat === s.seat || s.out.includes(seat)) return null;
    const out = [...s.out, s.seat];
    return { ...s, out, seat: seatAfter(s, s.seat, out) };
  }
  if (move.type !== "drop") return null;
  if (s.toppled || s.turn >= MAX_BLOCKS || move.turn !== s.turn) return null;
  if (s.players.length > 1 && activeSeats(s).length < 2) return null;
  if (seat !== currentSeat(s) && !(move.auto === true && s.timer > 0)) return null;
  if (typeof move.x !== "number" || !Number.isFinite(move.x) || Math.abs(move.x) > MAX_X) return null;
  const x = Math.round(move.x * 100);
  const w = s.widths[s.turn];
  const lv = levels(s);
  const top = lv[lv.length - 1];
  const block: Block = { x, w, by: currentSeat(s) };
  const next: State = { ...s, blocks: [...s.blocks, block], turn: s.turn + 1, seat: seatAfter(s, s.seat) };
  if (2 * Math.abs(x - top.x) >= w + top.w) {
    next.toppled = { by: block.by, level: lv.length - 1, dir: x < top.x ? -1 : 1, miss: true };
    return next;
  }
  const fail = findFailure([...lv, block], s.winds[s.turn]);
  if (fail) next.toppled = { by: block.by, level: fail.level, dir: fail.dir, miss: false };
  return next;
}

export function outcomeOf(s: State): Outcome | null {
  if (s.players.length === 1) {
    if (s.toppled && s.settled) {
      const h = s.blocks.length - 1;
      return { winner: null, headline: `Height ${h}!`, reason: s.toppled.miss ? "Then a block missed the top." : "Then the tower toppled." };
    }
    if (!s.toppled && s.turn >= MAX_BLOCKS) return { winner: s.players[0], headline: `Height ${MAX_BLOCKS}!`, reason: "You stacked it to the clouds!" };
    return null;
  }
  const left = activeSeats(s);
  if (!s.toppled && left.length === 1) {
    return { winner: s.players[left[0]], reason: "Everyone else left the table." };
  }
  if (s.toppled && s.settled) {
    // With two players the other one wins; with more, whoever placed the last safe block
    // (or, if nobody has yet, the player before the toppler).
    const prev = s.blocks.length >= 2 ? s.blocks[s.blocks.length - 2].by : -1;
    const winner = s.players[prev >= 0 && prev !== s.toppled.by && !s.out.includes(prev) ? prev : seatBefore(s, s.toppled.by)];
    const n = s.blocks.length - 1;
    const reason = s.toppled.miss
      ? `The block missed the tower at height ${n}.`
      : `The tower toppled at ${s.blocks.length} blocks.`;
    return { winner, reason };
  }
  if (!s.toppled && s.turn >= MAX_BLOCKS) return { winner: null, reason: `${MAX_BLOCKS} blocks: the tower touched the clouds!` };
  return null;
}

export function turnOfState(s: State): string | null {
  if (s.toppled || s.turn >= MAX_BLOCKS || (s.players.length > 1 && activeSeats(s).length < 2)) return null;
  return s.players[currentSeat(s)];
}

/** Seconds for one full left-right-left swing. Same for everyone; starts lazy and speeds up as the tower grows. */
export function cranePeriod(speed: Speed, turn: number): number {
  const base = speed === "slow" ? 3.6 : speed === "fast" ? 1.9 : 2.7;
  return base * (1.3 - 0.75 * rampOf(turn)) * Math.max(0.85, 1 - 0.005 * Math.max(0, turn - RAMP_TURNS));
}

/** How far the crane swings either side of the middle: small at first, full range later. */
export function craneRange(turn: number): number {
  return CRANE_RANGE * (0.4 + 0.6 * rampOf(turn));
}

/** Crane x (units) `elapsed` seconds into a turn. Visual: the client samples it when the player taps. */
export function craneX(s: State, elapsed: number): number {
  const period = cranePeriod(s.speed, s.turn);
  const phase = s.phases[Math.min(s.turn, MAX_BLOCKS - 1)] ?? 0;
  return craneRange(s.turn) * Math.sin(2 * Math.PI * (elapsed / period + phase));
}

export const roundX = (x: number) => Math.round(Math.max(-MAX_X, Math.min(MAX_X, x)) * 100) / 100;

