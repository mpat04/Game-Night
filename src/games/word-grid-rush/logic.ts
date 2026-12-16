import { makeRng } from "../rng";
import type { InitContext, Outcome, Seats, Settings } from "../types";

export type SharedRule = "count" | "zero";

export type State = {
  size: number;
  /** Lowercase tile faces, row by row. "qu" is one tile worth two letters. */
  tiles: string[];
  time: number;
  minLen: number;
  shared: SharedRule;
  players: string[];
  /** Each player's checked word list, once they've handed it in. */
  subs: Record<string, string[]>;
  /** Nicknames sent along with the word lists (for the result line). */
  names: Record<string, string>;
  /** The referee called time: anyone who hasn't handed in gets nothing. */
  closed: boolean;
};

export type Move =
  | { type: "words"; words: string[]; name?: string }
  | { type: "close" };

export const GRACE_MS = 8000;
const MAX_WORDS = 600;

// ---- settings ----------------------------------------------------------------

export function sizeOf(settings: Settings) {
  const n = Number(settings.size);
  return n === 4 || n === 6 ? n : 5;
}
export function timeOf(settings: Settings) {
  const t = Number(settings.time);
  return [60, 90, 120, 180].includes(t) ? t : 90;
}
export function minLenOf(settings: Settings) {
  return Number(settings.minLen) === 4 ? 4 : 3;
}
export function sharedOf(settings: Settings): SharedRule {
  return settings.shared === "count" ? "count" : "zero";
}

// ---- letters -------------------------------------------------------------------

const VOWELS = new Set(["a", "e", "i", "o", "u"]);
const RARE = new Set(["j", "k", "qu", "v", "w", "x", "z"]);
const WEIGHTS: [string, number][] = [
  ["e", 12], ["a", 9], ["i", 8], ["o", 8], ["u", 4],
  ["n", 6], ["r", 6], ["t", 6], ["s", 5], ["l", 4], ["d", 4], ["g", 3], ["h", 3],
  ["c", 3], ["m", 3], ["p", 2], ["b", 2], ["f", 2], ["y", 2], ["w", 1.5], ["k", 1.2],
  ["v", 1.2], ["j", 0.5], ["x", 0.5], ["qu", 0.6], ["z", 0.5],
];
const VOWEL_W = WEIGHTS.filter(([l]) => VOWELS.has(l));
const COMMON_CONS: [string, number][] = [["n", 6], ["r", 6], ["t", 6], ["s", 5], ["l", 4], ["d", 4]];

function weighted(rng: ReturnType<typeof makeRng>, table: [string, number][]) {
  const total = table.reduce((s, [, w]) => s + w, 0);
  let r = rng.next() * total;
  for (const [l, w] of table) {
    r -= w;
    if (r < 0) return l;
  }
  return table[table.length - 1][0];
}

/** A seeded, playable grid: letter frequencies like English, a healthy share of vowels, few awkward letters. */
export function makeGrid(size: number, seed: number): string[] {
  const rng = makeRng(seed);
  const n = size * size;
  const maxSame = Math.max(2, Math.ceil(n / 7));
  const maxRare = 1 + Math.floor(n / 20);
  const tiles: string[] = [];
  const count = (l: string) => tiles.filter((t) => t === l).length;
  const rare = () => tiles.filter((t) => RARE.has(t)).length;
  const ok = (l: string) => count(l) < maxSame && (!RARE.has(l) || rare() < maxRare) && (l !== "qu" || count("qu") === 0);

  const draw = (table: [string, number][]) => {
    for (let k = 0; k < 40; k++) {
      const l = weighted(rng, table);
      if (ok(l)) return l;
    }
    return "e";
  };
  for (let i = 0; i < n; i++) tiles.push(draw(WEIGHTS));

  // Keep vowels between ~35% and ~45% of the tiles.
  const minV = Math.ceil(n * 0.35), maxV = Math.floor(n * 0.45);
  const vowels = () => tiles.filter((t) => VOWELS.has(t)).length;
  for (let guard = 0; vowels() < minV && guard < 100; guard++) {
    const idx = tiles.map((t, i) => (VOWELS.has(t) ? -1 : i)).filter((i) => i >= 0);
    const at = idx[rng.int(idx.length)];
    tiles[at] = "";
    tiles[at] = draw(VOWEL_W);
  }
  for (let guard = 0; vowels() > maxV && guard < 100; guard++) {
    const idx = tiles.map((t, i) => (VOWELS.has(t) ? i : -1)).filter((i) => i >= 0);
    const at = idx[rng.int(idx.length)];
    tiles[at] = "";
    tiles[at] = draw(COMMON_CONS);
  }
  return tiles;
}

// ---- tracing -------------------------------------------------------------------

export function adjacent(a: number, b: number, size: number) {
  if (a === b) return false;
  const ax = a % size, ay = Math.floor(a / size), bx = b % size, by = Math.floor(b / size);
  return Math.abs(ax - bx) <= 1 && Math.abs(ay - by) <= 1;
}

export function wordOf(path: number[], tiles: string[]) {
  return path.map((i) => tiles[i]).join("");
}

/** A path of tiles that spells `word` (each tile once, 8-way neighbours), or null. */
export function trace(word: string, tiles: string[], size: number): number[] | null {
  const used = new Array<boolean>(tiles.length).fill(false);
  const path: number[] = [];
  const go = (pos: number, at: number): boolean => {
    const t = tiles[at];
    if (used[at] || !word.startsWith(t, pos)) return false;
    used[at] = true;
    path.push(at);
    const next = pos + t.length;
    if (next === word.length) return true;
    const x = at % size, y = Math.floor(at / size);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((dx || dy) && nx >= 0 && ny >= 0 && nx < size && ny < size && go(next, ny * size + nx)) return true;
    }
    used[at] = false;
    path.pop();
    return false;
  };
  for (let i = 0; i < tiles.length; i++) if (go(0, i)) return path;
  return null;
}

/** Points for a word of this many letters. */
export function pointsFor(word: string) {
  const n = word.length;
  return n <= 4 ? 1 : n === 5 ? 2 : n === 6 ? 3 : n === 7 ? 5 : 11;
}

/** Can this word count on this grid (ignoring the dictionary)? */
export function fits(word: string, state: Pick<State, "tiles" | "size" | "minLen">) {
  return /^[a-z]+$/.test(word) && word.length >= state.minLen && word.length <= state.tiles.length * 2 && trace(word, state.tiles, state.size) !== null;
}

/** Every dictionary word on the grid, longest first. */
export function solve(dict: Iterable<string>, state: Pick<State, "tiles" | "size" | "minLen">) {
  const have = new Map<string, number>();
  for (const t of state.tiles) for (const ch of t === "qu" ? "q" : t) have.set(ch, (have.get(ch) ?? 0) + 1);
  const out: string[] = [];
  outer: for (const w of dict) {
    if (w.length < state.minLen) continue;
    const need = new Map<string, number>();
    for (let i = 0; i < w.length; i++) {
      const ch = w[i];
      if (ch === "q") {
        if (w[i + 1] !== "u") continue outer;
        i++;
      }
      const c = (need.get(ch) ?? 0) + 1;
      if (c > (have.get(ch) ?? 0)) continue outer;
      need.set(ch, c);
    }
    if (trace(w, state.tiles, state.size)) out.push(w);
  }
  return out.sort((a, b) => b.length - a.length || a.localeCompare(b));
}

// ---- rules ---------------------------------------------------------------------

export function init(ctx: InitContext<Seats>): State {
  const size = sizeOf(ctx.settings);
  return {
    size,
    tiles: makeGrid(size, ctx.seed),
    time: timeOf(ctx.settings),
    minLen: minLenOf(ctx.settings),
    shared: sharedOf(ctx.settings),
    players: [...ctx.players],
    subs: {},
    names: {},
    closed: false,
  };
}

export function apply(state: State, move: Move, by: string): State | null {
  if (!state.players.includes(by) || state.closed || !move || typeof move !== "object") return null;
  if (move.type === "close") return { ...state, closed: true };
  if (move.type !== "words" || !Array.isArray(move.words) || state.subs[by]) return null;
  const seen = new Set<string>();
  for (const raw of move.words.slice(0, MAX_WORDS)) {
    if (typeof raw !== "string") continue;
    const w = raw.toLowerCase();
    if (!seen.has(w) && fits(w, state)) seen.add(w);
  }
  const name = typeof move.name === "string" ? move.name.slice(0, 40) : "";
  return {
    ...state,
    subs: { ...state.subs, [by]: [...seen] },
    names: name ? { ...state.names, [by]: name } : state.names,
  };
}

export function isOver(state: State) {
  return state.closed || state.players.every((p) => state.subs[p]);
}

export type PlayerResult = { id: string; words: { word: string; points: number; shared: boolean }[]; score: number; handedIn: boolean };

/** Everyone's words with points, best score first (ties keep seat order). */
export function results(state: State): PlayerResult[] {
  const finders = new Map<string, number>();
  for (const p of state.players) for (const w of state.subs[p] ?? []) finders.set(w, (finders.get(w) ?? 0) + 1);
  return state.players
    .map((id) => {
      const words = (state.subs[id] ?? []).map((word) => {
        const shared = (finders.get(word) ?? 0) > 1;
        return { word, shared, points: shared && state.shared === "zero" ? 0 : pointsFor(word) };
      }).sort((a, b) => b.points - a.points || b.word.length - a.word.length || a.word.localeCompare(b.word));
      return { id, words, score: words.reduce((s, w) => s + w.points, 0), handedIn: !!state.subs[id] };
    })
    .sort((a, b) => b.score - a.score);
}

function list(names: string[]) {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function outcome(state: State): Outcome | null {
  if (!isOver(state)) return null;
  const res = results(state);
  const top = res[0]?.score ?? 0;
  if (state.players.length === 1) {
    const n = res[0]?.words.length ?? 0;
    return {
      winner: top > 0 ? state.players[0] : null,
      headline: `${top} point${top === 1 ? "" : "s"}!`,
      reason: n ? `You found ${n} word${n === 1 ? "" : "s"}.` : "No words this time. Give it another go!",
    };
  }
  if (top <= 0) return { winner: null, reason: "Nobody scored a point this time." };
  const leaders = res.filter((r) => r.score === top);
  const name = (id: string) => state.names[id] || "A player";
  const pts = `${top} point${top === 1 ? "" : "s"}`;
  if (leaders.length > 1) return { winner: null, reason: `${list(leaders.map((r) => name(r.id)))} tied on ${pts}.` };
  const w = leaders[0];
  return { winner: w.id, reason: `${name(w.id)} wins with ${pts} from ${w.words.length} word${w.words.length === 1 ? "" : "s"}.` };
}

export function fmtClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
