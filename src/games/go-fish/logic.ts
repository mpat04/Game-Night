import type { InitContext, Outcome, Seat, Settings } from "../types";
import { fullDeck, rankOf, RANKS, type Face } from "../shared/cards/deck";
import { botSeat, isBot, seatPlayers } from "../shared/cards/seats";
import { acceptKey, type HiddenTable } from "../shared/cards/useHiddenHands";

/*
 * Go Fish over a channel where every device replays the same moves.
 *
 * Hands are private: the public state only holds card ids. The dealer's device
 * (seat 0) knows every face and acts as the honest go-between: it answers each ask
 * (which cards the other player must hand over), says whether a fished card was the
 * one wished for, and lays down completed books. Faces become public only when cards
 * change hands on an ask, a wish comes true, or a book goes down.
 */

export type Rules = { handSize: number; wish: boolean };

export type Ev =
  | { k: "ask"; by: number; to: number; rank: string }
  | { k: "give"; by: number; to: number; rank: string; count: number }
  | { k: "fish"; by: number; wish: boolean; rank?: string }
  | { k: "book"; by: number; rank: string }
  | { k: "draw"; by: number }
  | { k: "empty"; by: number }
  | { k: "drop"; seat: number }
  | { k: "redeal"; seat: number };

export type State = HiddenTable & {
  rules: Rules;
  draw: number[];
  hands: number[][];
  books: { seat: number; rank: string }[];
  out: boolean[];
  phase: "setup" | "play" | "over";
  turn: number;
  /** An ask waiting on the dealer's answer. */
  pending: { by: number; to: number; rank: string } | null;
  /** Ranks each seat has shown it holds (by asking for them or receiving them). Public knowledge, used by bots. */
  shown: string[][];
  log: (Ev & { n: number })[];
  n: number;
};

export type Answer = {
  t: "answer";
  /** The cards the asked player hands over, with their faces. */
  give: number[];
  faces: Face[];
  /** If nothing was handed over: the face of the fished card, only when it is the rank wished for. */
  wish?: Face;
};

export type Move =
  | { t: "key"; pub: string }
  | { t: "ask"; to: number; rank: string }
  | { t: "draw" }
  | { t: "drop"; seat: number }
  /** The dealer's device is gone for good: a fresh deal with me holding the deck. */
  | { t: "takeover"; from: number }
  | Answer
  | { t: "books"; sets: { seat: number; ids: number[]; faces: Face[] }[] }
  | { t: "bot"; seat: number; move: Move };

export const MAX_SEATS = 8;
export const deckFaces = () => fullDeck(false);

export function rulesOf(settings: Settings, players: number): Rules {
  const hs = settings.handSize === "auto" || settings.handSize == null ? (players <= 3 ? 7 : 5) : Number(settings.handSize);
  return { handSize: hs === 7 ? 7 : 5, wish: settings.wish !== false };
}

function dealCards(rules: Rules, out: boolean[]) {
  const draw = Array.from({ length: 52 }, (_, i) => i);
  const hands: number[][] = out.map(() => []);
  for (let c = 0; c < rules.handSize; c++) out.forEach((o, p) => { if (!o) hands[p].push(draw.pop()!); });
  return { draw, hands };
}

export function init(ctx: InitContext<Seat[]>): State {
  const players = seatPlayers(ctx.players, Number(ctx.settings.bots) || 0, MAX_SEATS);
  const n = players.length;
  const rules = rulesOf(ctx.settings, n);
  const { draw, hands } = dealCards(rules, players.map(() => false));
  const s: State = {
    players,
    dealer: 0,
    keys: {},
    grants: {},
    faces: {},
    reshuffles: [],
    deal: 0,
    rules,
    draw,
    hands,
    books: [],
    out: players.map(() => false),
    phase: "setup",
    turn: ctx.first % n,
    pending: null,
    shown: players.map(() => []),
    log: [],
    n: 0,
  };
  syncGrants(s);
  return s;
}

// ---- helpers -----------------------------------------------------------------

const log = (s: State, ev: Ev) => {
  s.log = [...s.log.slice(-11), { ...ev, n: ++s.n }];
};

export const live = (s: State) => s.players.map((_, i) => i).filter((i) => !s.out[i]);

function syncGrants(s: State) {
  const g: Record<string, number[]> = {};
  s.players.forEach((id, p) => { g[id] = s.out[p] ? [] : [...s.hands[p]]; });
  s.grants = g;
}

const show = (s: State, seat: number, rank: string) => {
  if (!s.shown[seat].includes(rank)) s.shown = s.shown.map((r, i) => (i === seat ? [...r, rank] : r));
};
const unshow = (s: State, seat: number, rank: string) => {
  s.shown = s.shown.map((r, i) => (i === seat ? r.filter((x) => x !== rank) : r));
};

/** All books made, or nobody can do anything any more. */
function checkOver(s: State) {
  if (s.phase !== "play") return;
  const players = live(s);
  const done = s.books.length >= RANKS.length || players.length < 2 || (!s.draw.length && players.every((p) => !s.hands[p].length));
  if (done) { s.phase = "over"; s.pending = null; }
}

/** Pass the turn to the next seat that can do something (has cards, or can draw). */
function nextTurn(s: State, from: number) {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const p = (from + k) % n;
    if (!s.out[p] && (s.hands[p].length || s.draw.length)) { s.turn = p; return; }
  }
  checkOver(s);
}

/** Someone whose turn it is but who holds nothing and can't draw is passed over. */
function settleTurn(s: State) {
  if (s.phase !== "play") return;
  checkOver(s);
  if (s.phase !== "play") return;
  if (s.out[s.turn] || (!s.hands[s.turn].length && !s.draw.length)) nextTurn(s, s.turn);
}

function maybeStart(s: State) {
  if (s.phase !== "setup") return;
  if (!live(s).every((p) => isBot(s.players[p]) || s.keys[s.players[p]])) return;
  s.phase = "play";
  settleTurn(s);
}

export const targets = (s: State, me: number) => live(s).filter((p) => p !== me && s.hands[p].length > 0);

// ---- apply ---------------------------------------------------------------------

export function apply(prev: State, move: Move, by: string): State | null {
  const me = prev.players.indexOf(by);
  if (me < 0 || !move || typeof move !== "object") return null;
  const s: State = structuredClone(prev);
  const myTurn = s.phase === "play" && s.turn === me && !s.out[me] && !s.pending;

  switch (move.t) {
    case "bot": {
      const inner = move.move;
      if (me !== prev.dealer || !isBot(prev.players[move.seat] ?? "") || !inner || typeof inner !== "object") return null;
      if (inner.t !== "ask" && inner.t !== "draw") return null;
      return apply(prev, inner, prev.players[move.seat]);
    }
    case "key": {
      if (!acceptKey(s, by, move.pub)) return null;
      maybeStart(s);
      return s;
    }
    case "ask": {
      if (!myTurn || !s.hands[me].length || !(RANKS as readonly string[]).includes(move.rank)) return null;
      if (!targets(s, me).includes(move.to)) return null;
      s.pending = { by: me, to: move.to, rank: move.rank };
      show(s, me, move.rank);
      log(s, { k: "ask", by: me, to: move.to, rank: move.rank });
      return s;
    }
    case "answer": {
      const p = s.pending;
      if (me !== s.dealer || !p || !Array.isArray(move.give) || !Array.isArray(move.faces) || move.give.length !== move.faces.length) return null;
      if (move.give.some((id, i) => !s.hands[p.to].includes(id) || typeof move.faces[i] !== "string" || rankOf(move.faces[i]) !== p.rank)) return null;
      s.pending = null;
      if (move.give.length) {
        const faces = { ...s.faces };
        move.give.forEach((id, i) => { faces[id] = move.faces[i]; });
        s.faces = faces;
        s.hands[p.to] = s.hands[p.to].filter((id) => !move.give.includes(id));
        s.hands[p.by] = [...s.hands[p.by], ...move.give];
        unshow(s, p.to, p.rank);
        log(s, { k: "give", by: p.to, to: p.by, rank: p.rank, count: move.give.length });
        // Got what you asked for: go again.
      } else {
        const id = s.draw.pop();
        if (id === undefined) {
          log(s, { k: "fish", by: p.by, wish: false });
          nextTurn(s, p.by);
        } else {
          s.hands[p.by] = [...s.hands[p.by], id];
          // The fished card is only shown when it earns another turn.
          const hit = s.rules.wish && typeof move.wish === "string" && rankOf(move.wish) === p.rank;
          if (hit) s.faces = { ...s.faces, [id]: move.wish! };
          log(s, { k: "fish", by: p.by, wish: hit, rank: hit ? p.rank : undefined });
          if (!hit) nextTurn(s, p.by);
        }
      }
      syncGrants(s);
      settleTurn(s);
      return s;
    }
    case "books": {
      if (me !== s.dealer || !Array.isArray(move.sets) || !move.sets.length) return null;
      for (const set of move.sets) {
        const { seat, ids, faces } = set ?? {};
        if (!Number.isInteger(seat) || !s.hands[seat] || !Array.isArray(ids) || ids.length !== 4 || !Array.isArray(faces) || faces.length !== 4) return null;
        const rank = rankOf(faces[0]);
        if (faces.some((f) => typeof f !== "string" || rankOf(f) !== rank) || ids.some((id) => !s.hands[seat].includes(id))) return null;
        s.faces = { ...s.faces, ...Object.fromEntries(ids.map((id, i) => [id, faces[i]])) };
        s.hands[seat] = s.hands[seat].filter((id) => !ids.includes(id));
        s.books = [...s.books, { seat, rank }];
        unshow(s, seat, rank);
        log(s, { k: "book", by: seat, rank });
      }
      syncGrants(s);
      settleTurn(s);
      return s;
    }
    case "draw": {
      // With an empty hand (or nobody left to ask), you draw a card and carry on.
      if (!myTurn || !s.draw.length || (s.hands[me].length && targets(s, me).length)) return null;
      s.hands[me] = [...s.hands[me], s.draw.pop()!];
      log(s, { k: "draw", by: me });
      syncGrants(s);
      return s;
    }
    case "takeover": {
      if (s.phase === "over" || move.from !== s.dealer || me === s.dealer || s.out[me] || isBot(by)) return null;
      s.out[s.dealer] = true;
      log(s, { k: "drop", seat: s.dealer });
      const { draw, hands } = dealCards(s.rules, s.out);
      Object.assign(s, {
        dealer: me, deal: s.deal + 1, faces: {}, reshuffles: [], draw, hands, books: [],
        pending: null, shown: s.players.map(() => []), phase: "setup",
      } satisfies Partial<State>);
      log(s, { k: "redeal", seat: me });
      syncGrants(s);
      maybeStart(s);
      if (s.phase === "play" && s.out[s.turn]) nextTurn(s, s.turn);
      return s;
    }
    case "drop": {
      const t = move.seat;
      if (!Number.isInteger(t) || t < 0 || t >= s.players.length || t === s.dealer || s.out[t] || t === me || isBot(s.players[t])) return null;
      if (s.phase === "over") return null;
      s.out[t] = true;
      // Their cards go back to the bottom of the pond.
      s.draw = [...s.hands[t], ...s.draw];
      s.hands[t] = [];
      log(s, { k: "drop", seat: t });
      if (s.pending && (s.pending.by === t || s.pending.to === t)) s.pending = null;
      syncGrants(s);
      if (s.phase === "setup") maybeStart(s);
      else {
        if (s.turn === t) nextTurn(s, t);
        settleTurn(s);
      }
      return s;
    }
  }
  return null;
}

// ---- dealer side -----------------------------------------------------------------

/** The dealer's answer to the pending ask. */
export function answerFor(s: State, faceOf: (id: number) => Face | null): Answer | null {
  const p = s.pending;
  if (!p) return null;
  const give: number[] = [];
  const faces: Face[] = [];
  for (const id of s.hands[p.to]) {
    const f = faceOf(id);
    if (!f) return null;
    if (rankOf(f) === p.rank) { give.push(id); faces.push(f); }
  }
  if (give.length) return { t: "answer", give, faces };
  const top = s.draw[s.draw.length - 1];
  const f = top === undefined ? null : faceOf(top);
  if (top !== undefined && !f) return null;
  return s.rules.wish && f && rankOf(f) === p.rank ? { t: "answer", give, faces, wish: f } : { t: "answer", give, faces };
}

/** Any four-of-a-kinds sitting in hands, ready to lay down. */
export function booksIn(s: State, faceOf: (id: number) => Face | null) {
  const sets: { seat: number; ids: number[]; faces: Face[] }[] = [];
  s.hands.forEach((hand, seat) => {
    if (s.out[seat]) return;
    const by: Record<string, { ids: number[]; faces: Face[] }> = {};
    for (const id of hand) {
      const f = faceOf(id);
      if (!f) continue;
      const r = rankOf(f);
      (by[r] ??= { ids: [], faces: [] });
      by[r].ids.push(id);
      by[r].faces.push(f);
    }
    for (const g of Object.values(by)) if (g.ids.length === 4) sets.push({ seat, ...g });
  });
  return sets;
}

// ---- results -------------------------------------------------------------------

export function bookCounts(s: State) {
  return s.players.map((_, seat) => s.books.filter((b) => b.seat === seat).length);
}

export function outcome(s: State): Outcome | null {
  if (s.phase !== "over") return null;
  const counts = bookCounts(s);
  const players = live(s);
  if (!players.length) return { winner: null, reason: "Everyone left." };
  const best = Math.max(...players.map((p) => counts[p]));
  const top = players.filter((p) => counts[p] === best);
  const books = (n: number) => `${n} book${n === 1 ? "" : "s"}`;
  if (top.length > 1) return { winner: null, reason: `Tied on ${books(best)}.` };
  const id = s.players[top[0]];
  const reason = players.length < 2 ? "Everyone else left." : `Most books: ${books(best)}.`;
  if (isBot(id)) return { winner: null, reason, headline: `${botSeat(id, []).nickname.replace(" (bot)", "")} the bot wins!` };
  return { winner: id, reason };
}

export function turnOf(s: State): string | null {
  return s.phase === "play" ? s.players[s.turn] : null;
}
