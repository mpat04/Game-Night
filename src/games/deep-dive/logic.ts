import { makeRng } from "../rng";
import type { InitContext, Outcome, Seats, Settings } from "../types";
import { answersOf, type AnswerList } from "./answers";
import { TOPIC_IDS, TOPICS, type TopicId } from "./prompts";

export const COUNTS = [5, 7, 10];
export const TIMERS = [15, 20, 30];
export const MAX_POINTS = 100;

export type PromptRef = { topic: TopicId; index: number };

export type State = {
  players: string[];
  prompts: PromptRef[];
  /** Seconds to answer. */
  timer: number;
  /** The prompt being played. Equal to prompts.length once the game is over. */
  q: number;
  /** The current prompt is closed and everyone's answers are showing. */
  revealed: boolean;
  /** Per prompt: which accepted answer each player locked in. */
  answers: Record<string, number>[];
};

export type Move =
  | { type: "answer"; q: number; answer: number }
  /** Time's up (or everyone still here has answered): show the answers. */
  | { type: "close"; q: number }
  | { type: "next"; q: number };

// ---- settings ----------------------------------------------------------------

export function topicsOf(settings: Settings): TopicId[] {
  const on = String(settings.topics ?? "").split(",");
  const picked = TOPIC_IDS.filter((t) => on.includes(t));
  return picked.length ? picked : TOPIC_IDS;
}
export function countOf(settings: Settings) {
  const n = Number(settings.count);
  return COUNTS.includes(n) ? n : 7;
}
export function timerOf(settings: Settings) {
  const n = Number(settings.timer);
  return TIMERS.includes(n) ? n : 20;
}

// ---- prompts -----------------------------------------------------------------

/** Spread evenly over the chosen topics, never the same prompt twice in a game. */
export function draw(settings: Settings, seed: number): PromptRef[] {
  const rng = makeRng(seed ^ 0xd1fe);
  const topics = rng.shuffle(topicsOf(settings));
  const decks = new Map(topics.map((t) => [t, rng.shuffle(TOPICS[t].bank.map((_, i) => i))]));
  return Array.from({ length: countOf(settings) }, (_, i) => {
    const topic = topics[i % topics.length];
    return { topic, index: decks.get(topic)!.pop()! };
  });
}

export const textOf = (p: PromptRef) => TOPICS[p.topic].bank[p.index][0];
export const listOf = (p: PromptRef): AnswerList => answersOf(TOPICS[p.topic].bank[p.index][1]);

// ---- rules -------------------------------------------------------------------

export function init(ctx: InitContext<Seats>): State {
  const prompts = draw(ctx.settings, ctx.seed);
  return {
    players: [...ctx.players],
    prompts,
    timer: timerOf(ctx.settings),
    q: 0,
    revealed: false,
    answers: prompts.map(() => ({})),
  };
}

export const isOver = (s: State) => s.q >= s.prompts.length;

export function apply(state: State, move: Move, by: string): State | null {
  if (!move || typeof move !== "object" || !state.players.includes(by) || isOver(state)) return null;
  switch (move.type) {
    case "answer": {
      const { q, answer } = move;
      // An answer can arrive just after the reveal (or the next prompt) on a slow
      // connection. It was locked in before its sender saw the others, so it counts.
      if (!Number.isInteger(q) || q < 0 || q > state.q || by in state.answers[q]) return null;
      if (!Number.isInteger(answer) || answer < 0 || answer >= listOf(state.prompts[q]).list.length) return null;
      const answers = state.answers.map((a, i) => (i === q ? { ...a, [by]: answer } : a));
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

export type Dive = {
  id: string;
  /** What they said, or null if time ran out. */
  answer: string | null;
  /** What the answer is worth on its own. */
  worth: number;
  /** Someone else said it too, so it scored half. */
  matched: boolean;
  points: number;
};

/** What each player said to prompt `q` and what it scored, in seat order. */
export function divesOf(state: State, q: number): Dive[] {
  const given = state.answers[q] ?? {};
  const { list } = listOf(state.prompts[q]);
  const said = Object.values(given);
  return state.players.map((id) => {
    const pick = list[given[id]];
    if (!pick) return { id, answer: null, worth: 0, matched: false, points: 0 };
    const matched = said.filter((a) => a === given[id]).length > 1;
    return { id, answer: pick.name, worth: pick.points, matched, points: matched ? pick.points / 2 : pick.points };
  });
}

export type Row = { id: string; score: number };

/** Totals over every prompt whose answers have been shown, best first (ties keep seat order). */
export function standings(state: State): Row[] {
  const total = new Map(state.players.map((id) => [id, 0]));
  const shown = state.q + (state.revealed ? 1 : 0);
  for (let q = 0; q < shown; q++) for (const d of divesOf(state, q)) total.set(d.id, total.get(d.id)! + d.points);
  return [...total].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
}

export function outcome(state: State): Outcome | null {
  if (!isOver(state)) return null;
  const rows = standings(state);
  const top = rows[0].score;
  if (!top) return { winner: null, reason: "Nobody left the surface this time." };
  const tied = rows.filter((r) => r.score === top).map((r) => r.id);
  if (tied.length > 1)
    return { winner: null, winners: tied, headline: "A shared win!", reason: `${tied.length} players tied at ${top} points.` };
  return { winner: tied[0], reason: `The deepest dive, with ${top} points.` };
}
