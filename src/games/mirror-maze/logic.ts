import { makeRng } from "../rng";
import type { InitContext, Outcome, Seats, Settings } from "../types";

// Passage bits: a set bit means "open towards that side".
export const N = 1, E = 2, S = 4, W = 8;
export type Dir = typeof N | typeof E | typeof S | typeof W;
export const DIRS: Dir[] = [N, E, S, W];
export const DX: Record<Dir, number> = { 1: 0, 2: 1, 4: 0, 8: -1 };
export const DY: Record<Dir, number> = { 1: -1, 2: 0, 4: 1, 8: 0 };
export const OPP: Record<Dir, Dir> = { 1: S, 2: W, 4: N, 8: E };

export type Difficulty = "easy" | "medium" | "hard";

/** `gone`: reported by someone else because this racer had left the lobby; they rank behind everyone still racing. */
export type Rec = { kind: "finish"; ms: number } | { kind: "stop"; dist: number; gone?: true };

export type State = {
  size: number;
  /** Passage bitmask per cell, index = y * size + x. */
  cells: number[];
  start: number;
  exit: number;
  /** Path distance (in steps) from each cell to the exit. */
  dist: number[];
  players: string[];
  /** One record per player once they finished (or were stopped by the clock). */
  recs: Record<string, Rec>;
};

/** `for` lets a timed-out racer report for someone who dropped out, so the round can end. */
export type Move = { type: "finish"; ms: number } | { type: "stop"; dist: number; for?: string };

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

export function init(ctx: InitContext<Seats>): State {
  const lv = LEVELS[levelOf(ctx.settings)];
  const size = lv.size;
  const cells = generate(size, ctx.seed, lv.branchy, lv.braid);
  const exit = size * size - 1;
  return { size, cells, start: 0, exit, dist: distances(cells, size, exit), players: ctx.players, recs: {} };
}

export function apply(state: State, move: Move, by: string): State | null {
  if (!state.players.includes(by) || !move || typeof move !== "object") return null;
  let who = by;
  let rec: Rec;
  if (move.type === "finish") {
    if (typeof move.ms !== "number" || !Number.isFinite(move.ms) || move.ms < 0) return null;
    rec = { kind: "finish", ms: Math.round(move.ms) };
  } else if (move.type === "stop") {
    if (!Number.isInteger(move.dist) || move.dist < 0) return null;
    rec = { kind: "stop", dist: move.dist };
    if (move.for !== undefined && move.for !== by) {
      // Only someone whose own clock already ran out may speak for an absent racer.
      if (!state.players.includes(move.for) || state.recs[by]?.kind !== "stop") return null;
      who = move.for;
      rec = { kind: "stop", dist: move.dist, gone: true };
    }
  } else return null;
  if (state.recs[who]) return null;
  return { ...state, recs: { ...state.recs, [who]: rec } };
}

export const fmtTime = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** Finishers by time, then everyone else by steps left. */
export function standings(state: State) {
  const rows = state.players.map((id) => ({ id, rec: state.recs[id] as Rec | undefined }));
  const key = (r: Rec | undefined) => (!r ? [3, 0] : r.kind === "finish" ? [0, r.ms] : [r.gone ? 2 : 1, r.dist]);
  return rows.sort((a, b) => { const x = key(a.rec), y = key(b.rec); return x[0] - y[0] || x[1] - y[1]; });
}

/** The first one to reach the flag wins on the spot; with a time limit, closest to the flag wins. */
export function outcome(state: State): Outcome | null {
  const recs = state.players.map((id) => state.recs[id]);
  const finishes = recs.filter((r): r is Extract<Rec, { kind: "finish" }> => r?.kind === "finish");
  const duel = state.players.length === 2;
  if (state.players.length === 1) {
    const r = recs[0];
    if (!r) return null;
    return r.kind === "finish"
      ? { winner: state.players[0], headline: `Escaped in ${fmtTime(r.ms)}!`, reason: "Solo time trial" }
      : { winner: null, headline: "Time's up!", reason: `You were ${steps(r.dist)} from the flag.` };
  }
  if (finishes.length) {
    const best = Math.min(...finishes.map((r) => r.ms));
    const winners = state.players.filter((id) => { const r = state.recs[id]; return r?.kind === "finish" && r.ms === best; });
    if (winners.length > 1) return { winner: null, reason: `Dead heat at ${fmtTime(best)}` };
    const others = finishes.filter((r) => r.ms !== best).map((r) => r.ms);
    const reason = others.length && duel
      ? `Escaped in ${fmtTime(best)}, just ahead of ${fmtTime(Math.min(...others))}`
      : `Escaped the maze in ${fmtTime(best)}`;
    return { winner: winners[0], reason };
  }
  if (recs.some((r) => !r)) return null;
  // Racers who left the lobby only count if nobody who stayed is left to rank.
  const stops = recs as Extract<Rec, { kind: "stop" }>[];
  const stayed = stops.some((r) => !r.gone);
  const ranked = state.players.map((id, i) => ({ id, dist: stops[i].dist })).filter((_, i) => !stayed || !stops[i].gone);
  const dists = ranked.map((r) => r.dist);
  const near = Math.min(...dists);
  const closest = ranked.filter((r) => r.dist === near).map((r) => r.id);
  if (closest.length > 1) return { winner: null, reason: `Time's up! ${duel ? "Both" : `${closest.length} racers tied`} ${steps(near)} from the exit` };
  if (ranked.length === 1) return { winner: closest[0], reason: `Time's up! ${steps(near)} from the exit, and ${duel ? "the other racer" : "everyone else"} left` };
  if (duel) return { winner: closest[0], reason: `Time's up! Closer to the exit: ${near} vs ${Math.max(...dists)} steps` };
  const next = Math.min(...dists.filter((d) => d !== near));
  return { winner: closest[0], reason: `Time's up! Closest to the exit: ${near} steps (next best ${next})` };
}

const steps = (n: number) => `${n} step${n === 1 ? "" : "s"}`;
