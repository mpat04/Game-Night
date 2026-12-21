import { makeRng } from "../rng";
import type { InitContext, Outcome, Seats, Settings } from "../types";
import { CATEGORIES, CATEGORY_IDS, type CategoryId } from "./words";

/** What the imposter is shown: nothing, the category, or a similar word (and no role). */
export type ImposterSees = "nothing" | "category" | "decoy";
export type ClueMode = "typed" | "spoken";
export type Phase = "reveal" | "clues" | "vote" | "guess" | "done";

/** How many words the caught imposter picks from. */
export const GUESS_CHOICES = 8;
export const CLUE_MAX = 24;

export type Clue = { by: string; text: string; skipped?: boolean };

export type State = {
  players: string[];
  /** Clue order: everyone, starting from the round's first player. */
  order: string[];
  imposter: string;
  category: CategoryId;
  word: string;
  /** Decoy mode: the imposter's (different) word. */
  decoy: string | null;
  sees: ImposterSees;
  clueMode: ClueMode;
  clueRounds: number;
  lastGuess: boolean;
  /** Words the caught imposter chooses from (includes the real one). */
  choices: string[];

  phase: Phase;
  seen: string[];
  /** Clue turns taken so far; whose turn = order[clues.length % order.length]. */
  clues: Clue[];
  votes: Record<string, string>;
  /** Who the table voted out, or null on a tie. */
  ejected: string | null;
  guess: string | null;
  winner: "crew" | "imposter" | null;
  /** Short sentence for the result screen. */
  why: string;
};

export type Move =
  | { type: "seen" }
  | { type: "clue"; turn: number; text: string }
  | { type: "vote"; target: string }
  | { type: "guess"; word: string }
  /** Referee only: move past players who dropped out (the board decides when). */
  | { type: "skip"; phase: Phase; turn: number };

export function categoryOf(settings: Settings): CategoryId | "mix" {
  const c = settings.category;
  return typeof c === "string" && (CATEGORY_IDS as string[]).includes(c) ? (c as CategoryId) : "mix";
}
export function seesOf(settings: Settings): ImposterSees {
  const s = settings.imposterSees;
  return s === "nothing" || s === "decoy" ? s : "category";
}

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A typed clue can't give the word away. */
export function clueProblem(text: string, word: string): string | null {
  const t = text.trim();
  if (!t) return "Type a clue";
  if (t.length > CLUE_MAX) return `${CLUE_MAX} letters max`;
  const n = norm(t);
  const w = norm(word);
  if (n && w && (n.includes(w) || (n.length >= 4 && w.includes(n)))) return "Too close to the word!";
  return null;
}

export function init(ctx: InitContext<Seats>): State {
  const rng = makeRng(ctx.seed ^ 0x51a7e);
  const players = [...ctx.players];
  const n = players.length;
  const pick = categoryOf(ctx.settings);
  const category = pick === "mix" ? rng.pick(CATEGORY_IDS) : pick;
  const pool = CATEGORIES[category].words as readonly string[];
  const shuffled = rng.shuffle(pool);
  const word = shuffled[0];
  const sees = seesOf(ctx.settings);
  const imposter = players[rng.int(n)];
  const choices = rng.shuffle(shuffled.slice(0, GUESS_CHOICES));
  const first = Math.max(0, Math.min(n - 1, Number(ctx.first) || 0));
  const order = [...players.slice(first), ...players.slice(0, first)];
  const rounds = Number(ctx.settings.clueRounds);
  return {
    players,
    order,
    imposter,
    category,
    word,
    decoy: sees === "decoy" ? shuffled[1] : null,
    sees,
    clueMode: ctx.settings.clues === "spoken" ? "spoken" : "typed",
    clueRounds: [1, 2, 3].includes(rounds) ? rounds : 2,
    lastGuess: ctx.settings.lastGuess !== false && sees !== "decoy",
    choices,
    phase: "reveal",
    seen: [],
    clues: [],
    votes: {},
    ejected: null,
    guess: null,
    winner: null,
    why: "",
  };
}

export const totalTurns = (s: State) => s.order.length * s.clueRounds;
export const speakerOf = (s: State) => (s.phase === "clues" ? s.order[s.clues.length % s.order.length] : null);
/** What this player sees on their card. */
export function secretFor(s: State, id: string): { word: string | null; imposter: boolean } {
  if (id !== s.imposter) return { word: s.word, imposter: false };
  if (s.sees === "decoy") return { word: s.decoy, imposter: false };
  return { word: null, imposter: true };
}

function afterClue(s: State, clue: Clue): State {
  const clues = [...s.clues, clue];
  return { ...s, clues, phase: clues.length >= totalTurns(s) ? "vote" : "clues" };
}

/** Count votes. Most votes is voted out; a tie for the top saves everyone. */
export function count(votes: Record<string, string>) {
  const tally: Record<string, number> = {};
  for (const t of Object.values(votes)) tally[t] = (tally[t] ?? 0) + 1;
  const top = Math.max(0, ...Object.values(tally));
  const leaders = Object.keys(tally).filter((k) => tally[k] === top);
  return { tally, out: leaders.length === 1 ? leaders[0] : null };
}

function closeVote(s: State): State {
  const { out } = count(s.votes);
  if (out === null) return { ...s, phase: "done", ejected: null, winner: "imposter", why: "The vote was a tie, so the imposter slipped away." };
  if (out !== s.imposter) return { ...s, phase: "done", ejected: out, winner: "imposter", why: "The table voted out an innocent player." };
  if (s.lastGuess) return { ...s, phase: "guess", ejected: out };
  return { ...s, phase: "done", ejected: out, winner: "crew", why: "The imposter was caught!" };
}

export function apply(state: State, move: Move, by: string): State | null {
  if (!move || typeof move !== "object" || !state.players.includes(by) || state.phase === "done") return null;

  switch (move.type) {
    case "seen": {
      if (state.phase !== "reveal" || state.seen.includes(by)) return null;
      const seen = [...state.seen, by];
      return { ...state, seen, phase: seen.length >= state.players.length ? "clues" : "reveal" };
    }
    case "clue": {
      if (state.phase !== "clues" || speakerOf(state) !== by || move.turn !== state.clues.length) return null;
      if (typeof move.text !== "string") return null;
      let text = "";
      if (state.clueMode === "typed") {
        text = move.text.trim().replace(/\s+/g, " ");
        // The real word is off-limits for everyone (in decoy mode the imposter can't know, so they get a pass).
        const own = secretFor(state, by).word ?? "";
        if (clueProblem(text, own) || (by !== state.imposter && clueProblem(text, state.word))) return null;
      }
      return afterClue(state, { by, text });
    }
    case "vote": {
      if (state.phase !== "vote" || typeof move.target !== "string") return null;
      if (move.target === by || !state.players.includes(move.target)) return null;
      const votes = { ...state.votes, [by]: move.target };
      const next = { ...state, votes };
      return Object.keys(votes).length >= state.players.length ? closeVote(next) : next;
    }
    case "guess": {
      if (state.phase !== "guess" || by !== state.imposter || !state.choices.includes(move.word)) return null;
      const right = move.word === state.word;
      return {
        ...state,
        phase: "done",
        guess: move.word,
        winner: right ? "imposter" : "crew",
        why: right ? "Caught, but the imposter guessed the word and stole the win!" : "The imposter was caught and guessed wrong.",
      };
    }
    case "skip": {
      if (move.phase !== state.phase) return null;
      if (state.phase === "reveal") return { ...state, phase: "clues" };
      if (state.phase === "clues") {
        if (move.turn !== state.clues.length) return null;
        return afterClue(state, { by: speakerOf(state)!, text: "", skipped: true });
      }
      if (state.phase === "vote") return Object.keys(state.votes).length > 0 ? closeVote(state) : null;
      if (state.phase === "guess") {
        return { ...state, phase: "done", winner: "crew", why: "The imposter was caught (and left before guessing)." };
      }
      return null;
    }
  }
  return null;
}

export function outcome(state: State): Outcome | null {
  if (state.phase !== "done" || !state.winner) return null;
  if (state.winner === "imposter") {
    return { winner: state.imposter, headline: "The imposter wins!", reason: state.why };
  }
  return {
    winner: null,
    winners: state.players.filter((p) => p !== state.imposter),
    headline: "The crew wins!",
    reason: state.why,
  };
}

export function turnOf(state: State) {
  return speakerOf(state) ?? (state.phase === "guess" ? state.imposter : null);
}
