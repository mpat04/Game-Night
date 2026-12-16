import { makeRng } from "../rng";
import type { InitContext, Outcome, Settings } from "../types";

// Passage bits: a set bit means "open towards that side".
export const N = 1, E = 2, S = 4, W = 8;
export type Dir = typeof N | typeof E | typeof S | typeof W;
export const DIRS: Dir[] = [N, E, S, W];
export const DX: Record<Dir, number> = { 1: 0, 2: 1, 4: 0, 8: -1 };
export const DY: Record<Dir, number> = { 1: -1, 2: 0, 4: 1, 8: 0 };
export const OPP: Record<Dir, Dir> = { 1: S, 2: W, 4: N, 8: E };

export type Difficulty = "easy" | "medium" | "hard";

export type Rec = { kind: "finish"; ms: number } | { kind: "stop"; dist: number };

export type State = {
  size: number;
  /** Passage bitmask per cell, index = y * size + x. */
  cells: number[];
  start: number;
  exit: number;
  /** Path distance (in steps) from each cell to the exit. */
  dist: number[];
  players: [string, string];
  /** One record per player once they finished (or were stopped). */
  recs: Record<string, Rec>;
};

export type Move = { type: "finish"; ms: number } | { type: "stop"; dist: number };

/** Size (cells per side), how often the generator branches from a random cell
 *  instead of the newest one, and how many dead ends get knocked open into loops. */
export const LEVELS: Record<Difficulty, { size: number; branchy: number; braid: number }> = {
  easy: { size: 9, branchy: 0.5, braid: 0.6 },
  medium: { size: 15, branchy: 0.2, braid: 0.15 },
  hard: { size: 21, branchy: 0, braid: 0 },
};

export function levelOf(settings: Settings): Difficulty {
  const d = settings.difficulty;
  return d === "easy" || d === "hard" ? d : "medium";
}

export function exits(cell: number) {
  return (cell & 1) + ((cell >> 1) & 1) + ((cell >> 2) & 1) + ((cell >> 3) & 1);
}

/** Growing-tree maze (newest-cell = long winding DFS corridors), then optional braiding. */
export function generate(size: number, seed: number, branchy: number, braid: number) {
  const rng = makeRng(seed);
  const cells = new Array<number>(size * size).fill(0);
  const seen = new Array<boolean>(size * size).fill(false);
  const nb = (i: number, d: Dir) => {
    const x = (i % size) + DX[d], y = Math.floor(i / size) + DY[d];
    return x < 0 || y < 0 || x >= size || y >= size ? -1 : y * size + x;
  };
  const first = rng.int(size * size);
  const active = [first];
  seen[first] = true;
  while (active.length) {
    const k = rng.next() < branchy ? rng.int(active.length) : active.length - 1;
    const cur = active[k];
    const options = DIRS.filter((d) => { const n = nb(cur, d); return n >= 0 && !seen[n]; });
    if (!options.length) { active.splice(k, 1); continue; }
    const d = rng.pick(options);
    const n = nb(cur, d);
    cells[cur] |= d;
    cells[n] |= OPP[d];
    seen[n] = true;
    active.push(n);
  }
  if (braid > 0) {
    for (const i of rng.shuffle(cells.map((_, i) => i))) {
      if (exits(cells[i]) !== 1 || rng.next() >= braid) continue;
      const closed = DIRS.filter((d) => !(cells[i] & d) && nb(i, d) >= 0);
      // Prefer joining another dead end, so loops replace two dead ends at once.
      const best = closed.filter((d) => exits(cells[nb(i, d)]) === 1);
      const d = rng.pick(best.length ? best : closed);
      cells[i] |= d;
      cells[nb(i, d)] |= OPP[d];
    }
  }
  return cells;
}

export function distances(cells: number[], size: number, from: number) {
  const dist = new Array<number>(cells.length).fill(-1);
  dist[from] = 0;
  const q = [from];
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    for (const d of DIRS) {
      if (!(cells[i] & d)) continue;
      const n = i + DX[d] + DY[d] * size;
      if (dist[n] < 0) { dist[n] = dist[i] + 1; q.push(n); }
    }
  }
  return dist;
}

export function init(ctx: InitContext): State {
  const lv = LEVELS[levelOf(ctx.settings)];
  const size = lv.size;
  const cells = generate(size, ctx.seed, lv.branchy, lv.braid);
  const exit = size * size - 1;
  return { size, cells, start: 0, exit, dist: distances(cells, size, exit), players: ctx.players, recs: {} };
}

export function apply(state: State, move: Move, by: string): State | null {
  if (!state.players.includes(by) || state.recs[by] || !move || typeof move !== "object") return null;
  let rec: Rec;
  if (move.type === "finish") {
    if (typeof move.ms !== "number" || !Number.isFinite(move.ms) || move.ms < 0) return null;
    rec = { kind: "finish", ms: Math.round(move.ms) };
  } else if (move.type === "stop") {
    if (!Number.isInteger(move.dist) || move.dist < 0) return null;
    rec = { kind: "stop", dist: move.dist };
  } else return null;
  return { ...state, recs: { ...state.recs, [by]: rec } };
}

export const fmtTime = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

export function outcome(state: State): Outcome | null {
  const [a, b] = state.players;
  const ra = state.recs[a], rb = state.recs[b];
  if (!ra || !rb) return null;
  if (ra.kind === "finish" && rb.kind === "finish") {
    if (ra.ms === rb.ms) return { winner: null, reason: `Both escaped in ${fmtTime(ra.ms)}` };
    const [w, l] = ra.ms < rb.ms ? [ra, rb] : [rb, ra];
    return { winner: ra.ms < rb.ms ? a : b, reason: `Escaped in ${fmtTime(w.ms)}, just ahead of ${fmtTime(l.ms)}` };
  }
  if (ra.kind === "finish") return { winner: a, reason: `Escaped the maze in ${fmtTime(ra.ms)}` };
  if (rb.kind === "finish") return { winner: b, reason: `Escaped the maze in ${fmtTime(rb.ms)}` };
  if (ra.dist === rb.dist) return { winner: null, reason: `Time's up! Both ${steps(ra.dist)} from the exit` };
  const near = Math.min(ra.dist, rb.dist), far = Math.max(ra.dist, rb.dist);
  return { winner: ra.dist < rb.dist ? a : b, reason: `Time's up! Closer to the exit: ${near} vs ${far} steps` };
}

const steps = (n: number) => `${n} step${n === 1 ? "" : "s"}`;
