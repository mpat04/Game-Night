import { makeRng } from "../rng";
import type { InitContext, Outcome, Seats, Settings } from "../types";

export type FuseLen = "short" | "medium" | "long";
export type PromptMode = "letters" | "math" | "mix";
export type PassMode = "next" | "pick";

/** Fuse range in ms for each setting. A new bomb picks a seeded length in this range. */
export const FUSES: Record<FuseLen, [number, number]> = {
  short: [8_000, 18_000],
  medium: [14_000, 30_000],
  long: [22_000, 45_000],
};

/** Common letter chunks. A word containing the chunk passes the bomb. */
export const CHUNKS = [
  "ER", "IN", "ST", "ING", "OU", "ACK", "AN", "ON", "RE", "AT", "EN", "ED", "ND", "TH", "HE",
  "OR", "AR", "AL", "LE", "IT", "ES", "TE", "NT", "CH", "SH", "LL", "EA", "OO", "EE", "IGH",
  "OW", "AI", "UR", "IR", "OP", "UN", "UM", "AM", "OCK", "ICK", "ENT", "ION", "ATE", "ART",
  "EST", "ALL", "ANT", "OLD", "IND", "OST", "IL", "AB", "AC", "AP", "ID", "OT", "UT", "ET",
  "RA", "RO", "LI", "LO", "MA", "PA", "TR", "BR", "CR", "GR", "PR", "PL", "BL", "CL", "FL",
  "SL", "SP", "SN", "SW", "OUN", "AKE", "INK", "AY", "EAR",
] as const;

export type Prompt =
  | { kind: "letters"; chunk: string }
  | { kind: "math"; text: string; answer: number };

export type Boom = { player: string; bomb: number; out: boolean };
export type LastPass = { from: string; to: string; answer: string; bomb: number };

export type State = {
  seed: number;
  players: string[];
  lives: Record<string, number>;
  maxLives: number;
  fuse: FuseLen;
  prompts: PromptMode;
  passMode: PassMode;
  /** Bomb number, from 1. */
  bomb: number;
  /** The fuse this bomb started with (ms). */
  fuseMs: number;
  /** Fuse left when the current holder got the bomb (ms). */
  left: number;
  holder: string;
  /** Passes made with the current bomb (part of the prompt seed). */
  passes: number;
  /** Words used this round. */
  used: string[];
  lastBoom: Boom | null;
  lastPass: LastPass | null;
};

export type Move =
  | { type: "pass"; to: string; leftMs: number; answer: string }
  | { type: "boom"; bomb: number; passes: number };

export function fuseOf(settings: Settings): FuseLen {
  const f = settings.fuse;
  return f === "short" || f === "long" ? f : "medium";
}
export function promptModeOf(settings: Settings): PromptMode {
  const p = settings.prompts;
  return p === "letters" || p === "math" ? p : "mix";
}

function mix(seed: number, a: number, b: number) {
  return (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0;
}

export function fuseLength(seed: number, bomb: number, fuse: FuseLen) {
  const [lo, hi] = FUSES[fuse];
  const rng = makeRng(mix(seed, bomb, 99_991));
  return Math.round(lo + rng.next() * (hi - lo));
}

const between = (rng: ReturnType<typeof makeRng>, lo: number, hi: number) => lo + rng.int(hi - lo + 1);

/** The same prompt on every device: seed + bomb number + pass count. */
export function promptFor(state: Pick<State, "seed" | "bomb" | "passes" | "prompts">): Prompt {
  const rng = makeRng(mix(state.seed, state.bomb, state.passes));
  const kind = state.prompts === "mix" ? (rng.next() < 0.5 ? "letters" : "math") : state.prompts;
  if (kind === "letters") return { kind, chunk: rng.pick(CHUNKS) };
  const level = Math.min(2, Math.floor(state.passes / 3));
  const op = rng.pick(["+", "−", "×"] as const);
  let a: number, b: number, answer: number;
  if (op === "+") {
    [a, b] = level === 0 ? [between(rng, 2, 9), between(rng, 2, 9)]
      : level === 1 ? [between(rng, 6, 19), between(rng, 3, 9)]
      : [between(rng, 12, 39), between(rng, 6, 19)];
    answer = a + b;
  } else if (op === "−") {
    b = level === 0 ? between(rng, 2, 8) : level === 1 ? between(rng, 3, 9) : between(rng, 6, 19);
    answer = level === 0 ? between(rng, 1, 9) : level === 1 ? between(rng, 3, 15) : between(rng, 5, 30);
    a = answer + b;
  } else {
    [a, b] = level === 0 ? [between(rng, 2, 5), between(rng, 2, 5)]
      : level === 1 ? [between(rng, 2, 9), between(rng, 3, 6)]
      : [between(rng, 3, 9), between(rng, 4, 9)];
    answer = a * b;
  }
  return { kind: "math", text: `${a} ${op} ${b}`, answer };
}

export const alive = (s: State) => s.players.filter((p) => s.lives[p] > 0);

/** Next alive player clockwise after `from` (never `from` itself), or null. */
export function nextAlive(s: Pick<State, "players" | "lives">, from: string): string | null {
  const n = s.players.length;
  const at = s.players.indexOf(from);
  for (let k = 1; k < n; k++) {
    const p = s.players[(at + k) % n];
    if (s.lives[p] > 0) return p;
  }
  return null;
}

/** Shape check for a letters answer (the dictionary check happens on the sender's device). */
export function lettersOk(word: string, chunk: string, used: readonly string[]) {
  return /^[a-z]{3,12}$/.test(word) && word.includes(chunk.toLowerCase()) && !used.includes(word);
}

export function init(ctx: InitContext<Seats>): State {
  const maxLives = [1, 2, 3].includes(Number(ctx.settings.lives)) ? Number(ctx.settings.lives) : 2;
  const fuse = fuseOf(ctx.settings);
  const players = [...ctx.players];
  const fuseMs = fuseLength(ctx.seed, 1, fuse);
  return {
    seed: ctx.seed,
    players,
    lives: Object.fromEntries(players.map((p) => [p, maxLives])),
    maxLives,
    fuse,
    prompts: promptModeOf(ctx.settings),
    passMode: ctx.settings.passMode === "pick" ? "pick" : "next",
    bomb: 1,
    fuseMs,
    left: fuseMs,
    holder: players[ctx.first] ?? players[0],
    passes: 0,
    used: [],
    lastBoom: null,
    lastPass: null,
  };
}

export function apply(state: State, move: Move, by: string): State | null {
  if (!move || typeof move !== "object" || !state.players.includes(by)) return null;
  if (alive(state).length <= 1) return null;

  if (move.type === "pass") {
    if (by !== state.holder) return null;
    const { to, leftMs, answer } = move;
    if (typeof to !== "string" || to === by || !(state.lives[to] > 0)) return null;
    if (state.passMode === "next" && to !== nextAlive(state, by)) return null;
    if (typeof leftMs !== "number" || !Number.isFinite(leftMs) || leftMs <= 0 || leftMs > state.left) return null;
    if (typeof answer !== "string") return null;
    const prompt = promptFor(state);
    let used = state.used;
    if (prompt.kind === "math") {
      if (answer.trim() === "" || Number(answer) !== prompt.answer) return null;
    } else {
      const w = answer.toLowerCase();
      if (!lettersOk(w, prompt.chunk, state.used)) return null;
      used = [...state.used, w];
    }
    return {
      ...state,
      holder: to,
      left: Math.round(leftMs),
      passes: state.passes + 1,
      used,
      lastPass: { from: by, to, answer: prompt.kind === "math" ? String(prompt.answer) : answer.toLowerCase(), bomb: state.bomb },
    };
  }

  if (move.type === "boom") {
    // The holder's device calls it; anyone seated may call it for an offline holder
    // (the board only lets the referee do that). Must name the current bomb + pass.
    if (move.bomb !== state.bomb || move.passes !== state.passes) return null;
    const lost = state.holder;
    const lives = { ...state.lives, [lost]: state.lives[lost] - 1 };
    const next = { ...state, lives };
    const out = lives[lost] <= 0;
    const bomb = state.bomb + 1;
    const fuseMs = fuseLength(state.seed, bomb, state.fuse);
    return {
      ...next,
      bomb,
      fuseMs,
      left: fuseMs,
      holder: nextAlive(next, lost) ?? lost,
      passes: 0,
      lastBoom: { player: lost, bomb: state.bomb, out },
    };
  }
  return null;
}

export function outcome(state: State): Outcome | null {
  const a = alive(state);
  if (a.length > 1) return null;
  const booms = state.bomb - 1;
  return {
    winner: a[0] ?? null,
    reason: `Last one standing after ${booms} boom${booms === 1 ? "" : "s"}`,
  };
}

export function turnOf(state: State) {
  return outcome(state) ? null : state.holder;
}
