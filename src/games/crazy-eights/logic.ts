import type { InitContext, Outcome, Seat, Settings } from "../types";
import { fullDeck, rankOf, suitOf, SUITS, type Face } from "../shared/cards/deck";
import { botSeat, isBot, seatPlayers } from "../shared/cards/seats";
import { acceptKey, type HiddenTable } from "../shared/cards/useHiddenHands";

/*
 * Crazy Eights, with an optional set of action cards that makes it play like the
 * well-known colour-matching party game, on a standard deck.
 *
 * Every hand is private: the public state only holds card ids. The dealer's device
 * (seat 0) knows every face; it reveals a card when it's played (a `reveal` move) and
 * privately pushes each player the faces in their hand.
 */

export type Rules = {
  /** 2 = next player draws two, J = skip, A = reverse, 8 = wild. Off: only 8s are special. */
  actions: boolean;
  /** A 2 can be answered with another 2, passing on the whole pile. */
  stack: boolean;
  /** "one": draw one, then play it or pass. "until": keep drawing until you can play. */
  draw: "one" | "until";
  /** One card left? Say "Last card!" before someone catches you (+2 cards). */
  lastCard: boolean;
  handSize: number;
  decks: number;
};

export type Pending =
  | { kind: "start"; id: number }
  | { kind: "play"; seat: number; id: number; suit: string | null };

export type Ev =
  | { k: "play"; by: number; face: Face; suit?: string }
  | { k: "nope"; by: number; face: Face }
  | { k: "draw"; by: number; count: number; forced?: boolean }
  | { k: "pass"; by: number }
  | { k: "skip"; seat: number }
  | { k: "reverse" }
  | { k: "last"; by: number }
  | { k: "caught"; by: number; seat: number }
  | { k: "drop"; seat: number }
  | { k: "reshuffle" }
  | { k: "start"; face: Face }
  | { k: "redeal"; seat: number };

export type State = HiddenTable & {
  rules: Rules;
  nextId: number;
  draw: number[];
  discard: number[];
  hands: number[][];
  out: boolean[];
  phase: "setup" | "play" | "over";
  turn: number;
  dir: 1 | -1;
  /** The suit to follow (an 8 changes it). */
  suit: string | null;
  /** Cards the player to move owes from 2s. */
  owe: number;
  /** The card drawn this turn, if any (in "one" mode it's the only card you may then play). */
  drew: number | null;
  drawnThisTurn: number;
  pending: Pending | null;
  called: boolean[];
  winner: number | null;
  log: (Ev & { n: number })[];
  n: number;
};

export type Move =
  | { t: "key"; pub: string }
  | { t: "play"; id: number; suit?: string; face?: Face }
  | { t: "draw" }
  | { t: "pass" }
  | { t: "last" }
  | { t: "catch"; seat: number }
  | { t: "drop"; seat: number }
  | { t: "reveal"; id: number; face: Face }
  /** The dealer's device is gone for good: a fresh deal with me holding the deck. */
  | { t: "takeover"; from: number }
  | { t: "bot"; seat: number; move: Move };

export const MAX_SEATS = 8;

export function rulesOf(settings: Settings, players: number): Rules {
  const hs = settings.handSize === "auto" || settings.handSize == null ? (players === 2 ? 7 : 5) : Number(settings.handSize);
  return {
    actions: settings.actions !== "classic",
    stack: settings.stack !== false,
    draw: settings.draw === "until" ? "until" : "one",
    lastCard: settings.lastCard !== false,
    handSize: hs === 7 ? 7 : 5,
    decks: players >= 6 ? 2 : 1,
  };
}

export const deckFaces = (s: { rules: Rules }) => fullDeck(false, s.rules.decks);

export function init(ctx: InitContext<Seat[]>): State {
  const players = seatPlayers(ctx.players, Number(ctx.settings.bots) || 0, MAX_SEATS);
  const n = players.length;
  const rules = rulesOf(ctx.settings, n);
  const { size, draw, hands, start } = dealCards(rules, players.map(() => false));
  const s: State = {
    players,
    dealer: 0,
    keys: {},
    grants: {},
    faces: {},
    reshuffles: [],
    deal: 0,
    rules,
    nextId: size,
    draw,
    discard: [start],
    hands,
    out: players.map(() => false),
    phase: "setup",
    turn: ctx.first % n,
    dir: 1,
    suit: null,
    owe: 0,
    drew: null,
    drawnThisTurn: 0,
    pending: { kind: "start", id: start },
    called: players.map(() => false),
    winner: null,
    log: [],
    n: 0,
  };
  syncGrants(s);
  return s;
}

// ---- helpers -----------------------------------------------------------------

/** A fresh deal: card ids in the (secret) shuffled order, hands for everyone still in. */
function dealCards(rules: Rules, out: boolean[]) {
  const size = fullDeck(false, rules.decks).length;
  const draw = Array.from({ length: size }, (_, i) => i);
  const hands: number[][] = out.map(() => []);
  for (let c = 0; c < rules.handSize; c++) out.forEach((o, p) => { if (!o) hands[p].push(draw.pop()!); });
  const start = draw.pop()!;
  return { size, draw, hands, start };
}

const log = (s: State, ev: Ev) => {
  s.log = [...s.log.slice(-11), { ...ev, n: ++s.n }];
};

export const topOf = (s: State) => s.discard[s.discard.length - 1];
export const live = (s: State) => s.players.map((_, i) => i).filter((i) => !s.out[i]);

function syncGrants(s: State) {
  const g: Record<string, number[]> = {};
  s.players.forEach((id, p) => { g[id] = s.out[p] ? [] : [...s.hands[p]]; });
  s.grants = g;
}

/** Is `face` playable on the current table? Pure, also used by the board and bots. */
export function canPlay(s: State, face: Face): boolean {
  const top = s.faces[topOf(s)];
  if (!top) return false;
  const r = rankOf(face);
  if (s.owe > 0) return s.rules.stack && r === "2";
  if (r === "8") return true;
  return suitOf(face) === s.suit || r === rankOf(top);
}

function nextSeat(s: State, from: number, steps = 1): number {
  const n = s.players.length;
  let p = from;
  for (let k = 0; k < steps; k++) {
    for (let i = 0; i < n; i++) {
      p = (p + s.dir + n) % n;
      if (!s.out[p]) break;
    }
  }
  return p;
}

function takeFromDeck(s: State): number | null {
  if (!s.draw.length && s.discard.length > 1) {
    const from = s.discard.slice(0, -1);
    const to = from.map(() => s.nextId++);
    s.discard = s.discard.slice(-1);
    s.draw = [...to];
    s.reshuffles = [...s.reshuffles, { from, to }];
    log(s, { k: "reshuffle" });
  }
  return s.draw.length ? s.draw.pop()! : null;
}

function giveCards(s: State, seat: number, count: number) {
  let got = 0;
  for (let i = 0; i < count; i++) {
    const id = takeFromDeck(s);
    if (id === null) break;
    s.hands[seat] = [...s.hands[seat], id];
    got++;
  }
  if (s.hands[seat].length > 1) s.called = s.called.map((c, i) => (i === seat ? false : c));
  return got;
}

function endTurn(s: State, steps = 1) {
  s.drew = null;
  s.drawnThisTurn = 0;
  s.turn = nextSeat(s, s.turn, steps);
}

function finish(s: State, winner: number) {
  s.phase = "over";
  s.winner = winner;
  s.pending = null;
}

/** A played card's face is known: check it and apply it. */
function resolvePlay(s: State, p: Extract<Pending, { kind: "play" }>, face: Face) {
  s.pending = null;
  const seat = p.seat;
  if (s.turn !== seat || !s.hands[seat].includes(p.id) || !canPlay(s, face) || (s.rules.draw === "one" && s.drew !== null && s.drew !== p.id)) {
    // Not playable after all (a stale tap): it stays in the hand. Its face is not revealed.
    delete s.faces[p.id];
    return;
  }
  s.hands[seat] = s.hands[seat].filter((c) => c !== p.id);
  s.discard = [...s.discard, p.id];
  const r = rankOf(face);
  const wild = r === "8";
  s.suit = wild && p.suit && (SUITS as readonly string[]).includes(p.suit) ? p.suit : suitOf(face);
  log(s, { k: "play", by: seat, face, suit: wild ? s.suit ?? undefined : undefined });
  syncGrants(s);
  if (!s.hands[seat].length) return finish(s, seat);
  if (s.hands[seat].length > 1) s.called = s.called.map((c, i) => (i === seat ? false : c));
  let steps = 1;
  if (s.rules.actions) {
    if (r === "2") s.owe += 2;
    if (r === "J") { steps = 2; log(s, { k: "skip", seat: nextSeat(s, seat) }); }
    if (r === "A") {
      if (live(s).length === 2) { steps = 2; log(s, { k: "skip", seat: nextSeat(s, seat) }); }
      else { s.dir = s.dir === 1 ? -1 : 1; log(s, { k: "reverse" }); }
    }
  }
  endTurn(s, steps);
}

function maybeStart(s: State) {
  if (s.phase !== "setup" || s.pending) return;
  const ready = live(s).every((p) => isBot(s.players[p]) || s.keys[s.players[p]]);
  if (!ready) return;
  s.phase = "play";
  if (s.out[s.turn]) s.turn = nextSeat(s, s.turn);
}

// ---- apply ---------------------------------------------------------------------

export function apply(prev: State, move: Move, by: string): State | null {
  return step(prev, move, by, false);
}

function step(prev: State, move: Move, by: string, fromDealer: boolean): State | null {
  const me = prev.players.indexOf(by);
  if (me < 0 || !move || typeof move !== "object") return null;
  const s: State = structuredClone(prev);
  const myTurn = s.phase === "play" && s.turn === me && !s.out[me] && !s.pending;
  const trusted = fromDealer || me === s.dealer;

  switch (move.t) {
    case "bot": {
      const inner = move.move;
      if (me !== prev.dealer || !isBot(prev.players[move.seat] ?? "") || !inner || typeof inner !== "object") return null;
      if (inner.t === "bot" || inner.t === "key" || inner.t === "reveal" || inner.t === "drop") return null;
      return step(prev, inner, prev.players[move.seat], true);
    }
    case "key": {
      if (!acceptKey(s, by, move.pub)) return null;
      maybeStart(s);
      return s;
    }
    case "reveal": {
      if (me !== s.dealer || !s.pending || move.id !== s.pending.id || typeof move.face !== "string" || move.face.length > 3) return null;
      s.faces = { ...s.faces, [move.id]: move.face };
      const p = s.pending;
      if (p.kind === "start") {
        s.pending = null;
        s.suit = suitOf(move.face);
        log(s, { k: "start", face: move.face });
        maybeStart(s);
      } else resolvePlay(s, p, move.face);
      return s;
    }
    case "play": {
      if (!myTurn || !Number.isInteger(move.id) || !s.hands[me].includes(move.id)) return null;
      if (s.rules.draw === "one" && s.drew !== null && move.id !== s.drew) return null;
      const p: Extract<Pending, { kind: "play" }> = { kind: "play", seat: me, id: move.id, suit: typeof move.suit === "string" ? move.suit : null };
      // The dealer's device knows its own (and its bots') faces, so it skips the round trip.
      if (trusted && typeof move.face === "string" && move.face.length <= 3) {
        s.faces = { ...s.faces, [move.id]: move.face };
        resolvePlay(s, p, move.face);
        return s;
      }
      s.pending = p;
      return s;
    }
    case "draw": {
      if (!myTurn) return null;
      if (s.owe > 0) {
        const got = giveCards(s, me, s.owe);
        log(s, { k: "draw", by: me, count: got, forced: true });
        s.owe = 0;
        syncGrants(s);
        endTurn(s);
        return s;
      }
      if (s.rules.draw === "one" && s.drew !== null) return null;
      const id = takeFromDeck(s);
      if (id === null) {
        // Nothing left to draw anywhere: pass instead.
        log(s, { k: "pass", by: me });
        endTurn(s);
        return s;
      }
      s.hands[me] = [...s.hands[me], id];
      s.drew = id;
      s.drawnThisTurn++;
      s.called = s.called.map((c, i) => (i === me ? false : c));
      log(s, { k: "draw", by: me, count: 1 });
      syncGrants(s);
      return s;
    }
    case "pass": {
      if (!myTurn || s.owe > 0) return null;
      // You pass only after drawing (or when there's nothing left to draw).
      if (s.drew === null && (s.draw.length || s.discard.length > 1)) return null;
      log(s, { k: "pass", by: me });
      endTurn(s);
      return s;
    }
    case "last": {
      if (!s.rules.lastCard || s.phase !== "play" || s.out[me] || s.called[me]) return null;
      const n = s.hands[me].length;
      if (n > 2 || (n === 2 && s.turn !== me)) return null;
      s.called = s.called.map((c, i) => (i === me ? true : c));
      log(s, { k: "last", by: me });
      return s;
    }
    case "catch": {
      const t = move.seat;
      if (!s.rules.lastCard || s.phase !== "play" || s.out[me] || t === me || !Number.isInteger(t) || t < 0 || t >= s.players.length) return null;
      if (s.out[t] || s.called[t] || s.hands[t].length !== 1) return null;
      const got = giveCards(s, t, 2);
      log(s, { k: "caught", by: me, seat: t });
      s.called = s.called.map((c, i) => (i === t ? false : c));
      if (!got) return null;
      syncGrants(s);
      return s;
    }
    case "takeover": {
      if (s.phase === "over" || move.from !== s.dealer || me === s.dealer || s.out[me] || isBot(by)) return null;
      s.out[s.dealer] = true;
      log(s, { k: "drop", seat: s.dealer });
      if (live(s).length < 2) { finish(s, me); syncGrants(s); return s; }
      const { size, draw, hands, start } = dealCards(s.rules, s.out);
      Object.assign(s, {
        dealer: me, deal: s.deal + 1, faces: {}, reshuffles: [], nextId: size, draw, hands, discard: [start],
        phase: "setup", dir: 1, suit: null, owe: 0, drew: null, drawnThisTurn: 0,
        pending: { kind: "start", id: start }, called: s.players.map(() => false),
      } satisfies Partial<State>);
      if (s.out[s.turn]) s.turn = nextSeat(s, s.turn);
      log(s, { k: "redeal", seat: me });
      syncGrants(s);
      return s;
    }
    case "drop": {
      const t = move.seat;
      if (!Number.isInteger(t) || t < 0 || t >= s.players.length || t === s.dealer || s.out[t] || t === me || isBot(s.players[t])) return null;
      if (s.phase === "over") return null;
      s.out[t] = true;
      log(s, { k: "drop", seat: t });
      if (s.pending?.kind === "play" && s.pending.seat === t) s.pending = null;
      syncGrants(s);
      const left = live(s);
      if (left.length === 1) { finish(s, left[0]); return s; }
      if (s.turn === t) { s.owe = 0; endTurn(s); }
      maybeStart(s);
      return s;
    }
  }
  return null;
}

// ---- results -------------------------------------------------------------------

export function outcome(s: State): Outcome | null {
  if (s.phase !== "over" || s.winner === null) return null;
  const id = s.players[s.winner];
  const reason = live(s).length === 1 ? "Everyone else left." : "First to play their last card.";
  if (isBot(id)) return { winner: null, reason, headline: `${botSeat(id, []).nickname.replace(" (bot)", "")} the bot wins!` };
  return { winner: id, reason };
}

export function turnOf(s: State): string | null {
  return s.phase === "play" ? s.players[s.turn] : null;
}
