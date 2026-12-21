import { makeRng } from "../rng";
import type { InitContext, Outcome, Seats, Settings } from "../types";
import { CATEGORIES, CATEGORY_IDS, LEVELS, type CategoryId, type Level } from "./questions";

export const COUNTS = [5, 10, 15, 20];
export const TIMERS = [10, 15, 20, 30];
/** A right answer is worth this much the moment the question appears… */
export const MAX_POINTS = 1000;
/** …sliding down to this much at the buzzer. */
export const MIN_POINTS = 500;

export type Question = {
  category: CategoryId;
  level: Level;
  text: string;
  choices: string[];
  /** Index of the right choice. */
  answer: number;
};
export type Answer = { choice: number; ms: number };

export type State = {
  players: string[];
  questions: Question[];
  /** Seconds to answer. */
  timer: number;
  /** The question being played. Equal to questions.length once the game is over. */
  q: number;
  /** The current question is closed and its answer is showing. */
  revealed: boolean;
  /** Everyone's answers, per question. */
  answers: Record<string, Answer>[];
};

export type Move =
  | { type: "answer"; q: number; choice: number; ms: number }
  /** Time's up (or everyone still here has answered): show the answer. */
  | { type: "close"; q: number }
  | { type: "next"; q: number };

// ---- settings ----------------------------------------------------------------

export function categoriesOf(settings: Settings): CategoryId[] {
  const on = String(settings.categories ?? "").split(",");
  const picked = CATEGORY_IDS.filter((c) => on.includes(c));
  return picked.length ? picked : CATEGORY_IDS;
}
export function levelOf(settings: Settings): Level | "mixed" {
  return LEVELS.find((l) => l === settings.level) ?? "mixed";
}
export function countOf(settings: Settings) {
  const n = Number(settings.count);
  return COUNTS.includes(n) ? n : 10;
}
export function timerOf(settings: Settings) {
  const n = Number(settings.timer);
  return TIMERS.includes(n) ? n : 15;
}

// ---- questions ---------------------------------------------------------------

/** Spread evenly over the chosen categories. A mixed game warms up easy and ends hard. */
export function draw(settings: Settings, seed: number): Question[] {
  const rng = makeRng(seed ^ 0x7121a);
  const count = countOf(settings);
  const level = levelOf(settings);
  const cats = rng.shuffle(categoriesOf(settings));
  const decks = new Map<string, number[]>();
  return Array.from({ length: count }, (_, i) => {
    const category = cats[i % cats.length];
    const lv = level === "mixed" ? LEVELS[Math.floor((i * LEVELS.length) / count)] : level;
    const pool = CATEGORIES[category].bank[lv];
    const key = `${category}:${lv}`;
    let deck = decks.get(key);
    if (!deck) decks.set(key, (deck = rng.shuffle(pool.map((_, k) => k))));
    const [text, ...options] = pool[deck.pop()!];
    const choices = rng.shuffle(options);
    return { category, level: lv, text, choices, answer: choices.indexOf(options[0]) };
  });
}

// ---- rules -------------------------------------------------------------------

export function init(ctx: InitContext<Seats>): State {
  const questions = draw(ctx.settings, ctx.seed);
  return {
    players: [...ctx.players],
    questions,
    timer: timerOf(ctx.settings),
    q: 0,
    revealed: false,
    answers: questions.map(() => ({})),
  };
}

export const isOver = (s: State) => s.q >= s.questions.length;

export function apply(state: State, move: Move, by: string): State | null {
  if (!move || typeof move !== "object" || !state.players.includes(by) || isOver(state)) return null;
  switch (move.type) {
    case "answer": {
      const { q, choice, ms } = move;
      // An answer can arrive just after the reveal (or the next question) on a slow
      // connection. It was locked in before its sender saw the answer, so it counts.
      if (!Number.isInteger(q) || q < 0 || q > state.q || by in state.answers[q]) return null;
      if (!Number.isInteger(choice) || choice < 0 || choice >= state.questions[q].choices.length || !Number.isFinite(ms)) return null;
      const mine = { choice, ms: Math.round(Math.max(0, Math.min(state.timer * 1000, ms))) };
      const answers = state.answers.map((a, i) => (i === q ? { ...a, [by]: mine } : a));
      const all = state.players.every((p) => p in answers[state.q]);
      return { ...state, answers, revealed: state.revealed || all };
    }
    case "close":
      return move.q === state.q && !state.revealed ? { ...state, revealed: true } : null;
    case "next":
      return move.q === state.q && state.revealed ? { ...state, q: state.q + 1, revealed: false } : null;
    default:
      return null;
  }
}

/** What a right answer after `ms` is worth. */
export function worth(ms: number, timer: number) {
  const left = 1 - Math.max(0, Math.min(1, ms / (timer * 1000)));
  return Math.round(MIN_POINTS + (MAX_POINTS - MIN_POINTS) * left);
}

export function pointsFor(state: State, q: number, player: string) {
  const a = state.answers[q]?.[player];
  return a && a.choice === state.questions[q].answer ? worth(a.ms, state.timer) : 0;
}

export type Row = { id: string; score: number; right: number };

/** Totals over every question whose answer has been shown, best first (ties keep seat order). */
export function standings(state: State): Row[] {
  const shown = state.q + (state.revealed ? 1 : 0);
  return state.players
    .map((id) => {
      let score = 0, right = 0;
      for (let q = 0; q < shown; q++) {
        const p = pointsFor(state, q, id);
        score += p;
        if (p) right++;
      }
      return { id, score, right };
    })
    .sort((a, b) => b.score - a.score);
}

export const fmt = (n: number) => n.toLocaleString("en-US");

export function outcome(state: State): Outcome | null {
  if (!isOver(state)) return null;
  const rows = standings(state);
  const top = rows[0];
  const right = `${top.right} of ${state.questions.length} right`;
  if (state.players.length === 1)
    return { winner: top.score ? top.id : null, headline: `${fmt(top.score)} points!`, reason: `You got ${right}.` };
  if (!top.score) return { winner: null, reason: "Nobody got one right this time." };
  const tied = rows.filter((r) => r.score === top.score).length;
  if (tied > 1) return { winner: null, reason: `${tied} players tied on ${fmt(top.score)} points.` };
  return { winner: top.id, reason: `${fmt(top.score)} points, with ${right}.` };
}
