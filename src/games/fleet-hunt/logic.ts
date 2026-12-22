// Fleet Hunt rules. Pure and deterministic: every client replays the same moves.
// Ship positions never enter the shared state; each defender answers shots from
// its own private layout (sessionStorage) and only the results are recorded.

import { makeRng } from "../rng";
import { isBot } from "../shared/cards/seats";
import type { InitContext, Outcome, Settings } from "../types";

export type Seat = 0 | 1;
export type Cell = [number, number];
export type Dir = "h" | "v";
export type Ship = { x: number; y: number; len: number; dir: Dir };

export type Shot = { x: number; y: number; hit: boolean };
export type Ping = { x: number; y: number; count: number };
export type Sunk = { idx: number; cells: Cell[] };
/** What everyone knows about one seat's waters. */
export type Waters = { shots: Shot[]; pings: Ping[]; sunk: Sunk[] };

export type LastEvent =
  | { kind: "shot"; by: Seat; x: number; y: number; hit: boolean; sunkIdx: number | null; n: number }
  | { kind: "ping"; by: Seat; x: number; y: number; count: number; n: number }
  | { kind: "skip"; by: Seat; n: number };

export type Pending = { kind: "fire" | "sonar"; by: Seat; x: number; y: number };

export type State = {
  players: [string, string];
  size: number;
  fleet: number[];
  again: boolean;
  phase: "place" | "battle";
  ready: [boolean, boolean];
  first: Seat;
  turn: Seat;
  /** Bumps every time a turn starts (also after a bonus shot), for timers. */
  turnNo: number;
  pending: Pending | null;
  /** waters[s] = what has been learned about seat s's grid. */
  waters: [Waters, Waters];
  sonarLeft: [number, number];
  winner: Seat | null;
  last: LastEvent | null;
};

export type Move =
  | { type: "ready" }
  | { type: "fire"; x: number; y: number }
  | { type: "sonar"; x: number; y: number }
  | { type: "report"; x: number; y: number; hit: boolean; sunk?: { cells: Cell[] }; allSunk?: boolean }
  | { type: "sonarReport"; count: number }
  | { type: "timeout"; turn: number }
  /** Solo play: the human's device plays the computer's move (`move` is applied as the computer's). */
  | { type: "bot"; move: Move };

export const FLEETS: Record<number, number[]> = { 8: [4, 3, 3, 2], 10: [5, 4, 3, 3, 2] };
const NAMES: Record<number, string[]> = {
  8: ["Steamer", "Ferry", "Tugboat", "Dinghy"],
  10: ["Liner", "Steamer", "Ferry", "Tugboat", "Dinghy"],
};
export const shipName = (size: number, idx: number) => NAMES[size]?.[idx] ?? `Ship ${idx + 1}`;

export const COLS = "ABCDEFGHIJ";
export const coord = (x: number, y: number) => `${COLS[x]}${y + 1}`;

export function gridSize(settings: Settings) {
  return settings.grid === 8 ? 8 : 10;
}

export function init(ctx: InitContext): State {
  // Solo: the computer takes the second seat, has its fleet out already, and the seed picks who shoots first.
  const solo = ctx.players.length < 2;
  const players: [string, string] = solo ? [ctx.players[0], "bot:1"] : [ctx.players[0], ctx.players[1]];
  const first: Seat = solo ? (makeRng(ctx.seed ^ 0x5eaf).int(2) as Seat) : ctx.first;
  const size = gridSize(ctx.settings);
  const sonar = Math.max(0, Math.min(3, Number(ctx.settings.sonar ?? 1) || 0));
  const empty = (): Waters => ({ shots: [], pings: [], sunk: [] });
  return {
    players,
    size,
    fleet: FLEETS[size],
    again: ctx.settings.again === true,
    phase: "place",
    ready: [false, solo],
    first,
    turn: first,
    turnNo: 0,
    pending: null,
    waters: [empty(), empty()],
    sonarLeft: [sonar, sonar],
    winner: null,
    last: null,
  };
}

// ---- geometry ---------------------------------------------------------------

export function shipCells(s: Ship): Cell[] {
  return Array.from({ length: s.len }, (_, i) => (s.dir === "h" ? [s.x + i, s.y] : [s.x, s.y + i]) as Cell);
}

const inBounds = (size: number, x: number, y: number) =>
  Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < size && y < size;

export function shipFits(size: number, ships: Ship[], idx: number, cand: Ship) {
  const taken = new Set<string>();
  ships.forEach((s, i) => { if (i !== idx) for (const [x, y] of shipCells(s)) taken.add(`${x},${y}`); });
  return shipCells(cand).every(([x, y]) => inBounds(size, x, y) && !taken.has(`${x},${y}`));
}

export function validLayout(size: number, fleet: number[], ships: unknown): ships is Ship[] {
  if (!Array.isArray(ships) || ships.length !== fleet.length) return false;
  const seen = new Set<string>();
  for (let i = 0; i < ships.length; i++) {
    const s = ships[i] as Ship;
    if (!s || s.len !== fleet[i] || (s.dir !== "h" && s.dir !== "v")) return false;
    for (const [x, y] of shipCells(s)) {
      if (!inBounds(size, x, y) || seen.has(`${x},${y}`)) return false;
      seen.add(`${x},${y}`);
    }
  }
  return true;
}

/** Random fleet; ships don't touch (not even corners) when that's possible. */
export function randomLayout(size: number, fleet: number[], rand: () => number): Ship[] {
  for (let attempt = 0; attempt < 200; attempt++) {
    const strict = attempt < 150;
    const ships: Ship[] = [];
    const blocked = new Set<string>();
    let ok = true;
    for (const len of fleet) {
      let placed = false;
      for (let t = 0; t < 100 && !placed; t++) {
        const dir: Dir = rand() < 0.5 ? "h" : "v";
        const x = Math.floor(rand() * (dir === "h" ? size - len + 1 : size));
        const y = Math.floor(rand() * (dir === "v" ? size - len + 1 : size));
        const s = { x, y, len, dir };
        const cells = shipCells(s);
        if (cells.some(([cx, cy]) => blocked.has(`${cx},${cy}`))) continue;
        ships.push(s);
        for (const [cx, cy] of cells) {
          if (strict) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) blocked.add(`${cx + dx},${cy + dy}`);
          else blocked.add(`${cx},${cy}`);
        }
        placed = true;
      }
      if (!placed) { ok = false; break; }
    }
    if (ok) return ships;
  }
  // Unreachable for our fleets; keep the types happy.
  return fleet.map((len, i) => ({ x: 0, y: i * 2, len, dir: "h" }));
}

// ---- defender answers (run on the defender's own client) ---------------------

export function answerFire(ships: Ship[], waters: Waters, x: number, y: number): Extract<Move, { type: "report" }> {
  const hitBefore = new Set(waters.shots.filter((s) => s.hit).map((s) => `${s.x},${s.y}`));
  hitBefore.add(`${x},${y}`);
  const ship = ships.find((s) => shipCells(s).some(([cx, cy]) => cx === x && cy === y));
  if (!ship) return { type: "report", x, y, hit: false, allSunk: false };
  const cells = shipCells(ship);
  const sunkNow = cells.every(([cx, cy]) => hitBefore.has(`${cx},${cy}`));
  const allSunk = sunkNow && ships.every((s) => shipCells(s).every(([cx, cy]) => hitBefore.has(`${cx},${cy}`)));
  return sunkNow ? { type: "report", x, y, hit: true, sunk: { cells }, allSunk } : { type: "report", x, y, hit: true, allSunk: false };
}

export function sonarCount(ships: Ship[], x: number, y: number) {
  let n = 0;
  for (const s of ships) for (const [cx, cy] of shipCells(s)) if (Math.abs(cx - x) <= 1 && Math.abs(cy - y) <= 1) n++;
  return n;
}

// ---- reducer ----------------------------------------------------------------

export function seatOf(state: State, by: string): Seat | null {
  return state.players[0] === by ? 0 : state.players[1] === by ? 1 : null;
}

/** Index in the fleet that a newly sunk ship of this length takes (first unsunk one). */
export function sunkIndexFor(state: State, w: Waters, len: number) {
  return state.fleet.findIndex((l, i) => l === len && !w.sunk.some((s) => s.idx === i));
}

function validSunk(state: State, w: Waters, x: number, y: number, cells: unknown): number | null {
  if (!Array.isArray(cells) || cells.length < 2) return null;
  const cs = cells as Cell[];
  if (!cs.every((c) => Array.isArray(c) && c.length === 2 && inBounds(state.size, c[0], c[1]))) return null;
  const xs = cs.map((c) => c[0]);
  const ys = cs.map((c) => c[1]);
  const horiz = ys.every((v) => v === ys[0]);
  const vert = xs.every((v) => v === xs[0]);
  if (!horiz && !vert) return null;
  const line = (horiz ? xs : ys).slice().sort((a, b) => a - b);
  if (line.some((v, i) => i > 0 && v !== line[i - 1] + 1)) return null;
  if (!cs.some(([cx, cy]) => cx === x && cy === y)) return null;
  const sunkCells = new Set(w.sunk.flatMap((s) => s.cells.map(([a, b]) => `${a},${b}`)));
  const hits = new Set(w.shots.filter((s) => s.hit).map((s) => `${s.x},${s.y}`));
  for (const [cx, cy] of cs) {
    const k = `${cx},${cy}`;
    if (sunkCells.has(k)) return null;
    if (!(cx === x && cy === y) && !hits.has(k)) return null;
  }
  const idx = sunkIndexFor(state, w, cs.length);
  return idx < 0 ? null : idx;
}

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const setPair = <T,>(pair: [T, T], i: Seat, v: T): [T, T] => (i === 0 ? [v, pair[1]] : [pair[0], v]);

export function apply(state: State, move: Move, by: string): State | null {
  const seat = seatOf(state, by);
  if (seat === null || !move || typeof move !== "object") return null;
  const battle = state.phase === "battle" && state.winner === null;

  switch (move.type) {
    case "bot": {
      // Any seated human may play the computer's moves; the computer itself never sends.
      const bot = state.players.find(isBot);
      const inner = move.move;
      if (!bot || isBot(by) || !inner || typeof inner !== "object" || inner.type === "bot" || inner.type === "ready") return null;
      return apply(state, inner, bot);
    }
    case "ready": {
      if (state.phase !== "place" || state.ready[seat]) return null;
      const ready = setPair(state.ready, seat, true);
      if (ready[0] && ready[1]) return { ...state, ready, phase: "battle", turn: state.first, turnNo: 1 };
      return { ...state, ready };
    }
    case "fire":
    case "sonar": {
      if (!battle || state.pending || seat !== state.turn) return null;
      if (!inBounds(state.size, move.x, move.y)) return null;
      const w = state.waters[other(seat)];
      if (move.type === "fire") {
        if (w.shots.some((s) => s.x === move.x && s.y === move.y)) return null;
        return { ...state, pending: { kind: "fire", by: seat, x: move.x, y: move.y } };
      }
      if (state.sonarLeft[seat] <= 0 || w.pings.some((p) => p.x === move.x && p.y === move.y)) return null;
      return {
        ...state,
        pending: { kind: "sonar", by: seat, x: move.x, y: move.y },
        sonarLeft: setPair(state.sonarLeft, seat, state.sonarLeft[seat] - 1),
      };
    }
    case "report": {
      const p = state.pending;
      if (!battle || !p || p.kind !== "fire" || seat !== other(p.by)) return null;
      if (move.x !== p.x || move.y !== p.y || typeof move.hit !== "boolean") return null;
      const w = state.waters[seat];
      let sunkIdx: number | null = null;
      if (move.sunk) {
        if (!move.hit) return null;
        sunkIdx = validSunk(state, w, p.x, p.y, move.sunk.cells);
        if (sunkIdx === null) return null;
      }
      const nw: Waters = {
        ...w,
        shots: [...w.shots, { x: p.x, y: p.y, hit: move.hit }],
        sunk: sunkIdx === null ? w.sunk : [...w.sunk, { idx: sunkIdx, cells: move.sunk!.cells.map(([a, b]) => [a, b] as Cell) }],
      };
      const allSunk = nw.sunk.length === state.fleet.length;
      const keep = allSunk || (move.hit && state.again);
      return {
        ...state,
        waters: setPair(state.waters, seat, nw),
        pending: null,
        winner: allSunk ? p.by : null,
        turn: keep ? p.by : seat,
        turnNo: state.turnNo + 1,
        last: { kind: "shot", by: p.by, x: p.x, y: p.y, hit: move.hit, sunkIdx, n: state.turnNo },
      };
    }
    case "sonarReport": {
      const p = state.pending;
      if (!battle || !p || p.kind !== "sonar" || seat !== other(p.by)) return null;
      const area = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [p.x + dx, p.y + dy])).filter(([a, b]) => inBounds(state.size, a, b)).length;
      if (!Number.isInteger(move.count) || move.count < 0 || move.count > area) return null;
      const w = state.waters[seat];
      return {
        ...state,
        waters: setPair(state.waters, seat, { ...w, pings: [...w.pings, { x: p.x, y: p.y, count: move.count }] }),
        pending: null,
        turn: seat,
        turnNo: state.turnNo + 1,
        last: { kind: "ping", by: p.by, x: p.x, y: p.y, count: move.count, n: state.turnNo },
      };
    }
    case "timeout": {
      if (!battle || state.pending || move.turn !== state.turnNo) return null;
      return { ...state, turn: other(state.turn), turnNo: state.turnNo + 1, last: { kind: "skip", by: state.turn, n: state.turnNo } };
    }
    default:
      return null;
  }
}

export function outcome(state: State): Outcome | null {
  if (state.winner === null) return null;
  return { winner: state.players[state.winner], reason: `Sank all ${state.fleet.length} ships` };
}

export function turnOf(state: State): string | null {
  return state.phase === "battle" && state.winner === null ? state.players[state.turn] : null;
}

// ---- computer opponent -------------------------------------------------------

/** The computer's hidden fleet: fixed by the round's seed, so a refresh can't lose it. */
export function botLayout(state: State, seed: number): Ship[] {
  return randomLayout(state.size, state.fleet, makeRng((seed ^ 0xb07f1ee7) >>> 0).next);
}

/** Hunt then target: chase open hits along their line, otherwise search a checkerboard. */
export function botShot(state: State, w: Waters, rand: () => number): Cell | null {
  const n = state.size;
  const shot = new Set(w.shots.map((s) => `${s.x},${s.y}`));
  const sunkCells = new Set(w.sunk.flatMap((k) => k.cells.map(([x, y]) => `${x},${y}`)));
  const free = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && !shot.has(`${x},${y}`);
  const open = w.shots.filter((s) => s.hit && !sunkCells.has(`${s.x},${s.y}`));
  const pickOf = (cells: Cell[]) => (cells.length ? cells[Math.floor(rand() * cells.length)] : null);
  if (open.length) {
    const isOpen = (x: number, y: number) => open.some((h) => h.x === x && h.y === y);
    // Two hits side by side: keep going along that line.
    const ends: Cell[] = [];
    for (const h of open) {
      for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
        if (!isOpen(h.x + dx, h.y + dy)) continue;
        let a = 0; while (isOpen(h.x - dx * (a + 1), h.y - dy * (a + 1))) a++;
        let b = 1; while (isOpen(h.x + dx * (b + 1), h.y + dy * (b + 1))) b++;
        const lo: Cell = [h.x - dx * (a + 1), h.y - dy * (a + 1)];
        const hi: Cell = [h.x + dx * (b + 1), h.y + dy * (b + 1)];
        if (free(...lo)) ends.push(lo);
        if (free(...hi)) ends.push(hi);
      }
    }
    const e = pickOf(ends);
    if (e) return e;
    const around: Cell[] = [];
    for (const h of open) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (free(h.x + dx, h.y + dy)) around.push([h.x + dx, h.y + dy]);
    const a = pickOf(around);
    if (a) return a;
  }
  const all: Cell[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (free(x, y)) all.push([x, y]);
  // Ships rarely touch, so cells next to a sunk ship are poor bets; a checkerboard finds every ship of 2+.
  const nearSunk = (x: number, y: number) => [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => sunkCells.has(`${x + dx},${y + dy}`)));
  const good = all.filter(([x, y]) => (x + y) % 2 === 0 && !nearSunk(x, y));
  return pickOf(rand() < 0.15 || !good.length ? all : good);
}
