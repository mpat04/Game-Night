import type { InitContext, Outcome, Seat } from "../types";
import { fullDeck, rankOf, type Face } from "../shared/cards/deck";
import { botSeat, isBot, seatPlayers } from "../shared/cards/seats";
import { acceptKey, type HiddenTable } from "../shared/cards/useHiddenHands";

/*
 * Spoons: everyone passes cards around the table at once, racing to hold four of a
 * kind. Whoever gets there quietly takes a spoon; then everyone grabs one. There's
 * one spoon fewer than players, and whoever is left without one loses the hand.
 *
 * Hands are private (card ids only in public). The dealer's device (seat 0) knows
 * every face: it pushes each player their hand plus the card waiting for them,
 * checks the first grab really is four of a kind, and settles who missed out.
 *
 * Passing commutes: a pass names the exact card it takes from the front of your
 * queue and only appends to the back of the next player's, so devices that see
 * passes in a different order still agree.
 */

export type Mode = "knockout" | "letters" | "one";
export const LETTERS = "SPOON";

export type Ev =
  | { k: "deal"; hand: number }
  | { k: "first"; by: number; rank: string }
  | { k: "grab"; by: number }
  | { k: "nope"; by: number }
  | { k: "lose"; seat: number; letters: number; out: boolean }
  | { k: "refill" }
  | { k: "drop"; seat: number }
  | { k: "redeal"; seat: number };

export type State = HiddenTable & {
  mode: Mode;
  botSpeed: number;
  /** Still in the game (not knocked out, not dropped). */
  alive: boolean[];
  out: boolean[];
  letters: number[];
  /** Hands played so far, including this one (1-based). */
  hand: number;
  /** Seat that picks up from the deck this hand; it rotates. */
  starter: number;
  nextId: number;
  draw: number[];
  trash: number[];
  hands: number[][];
  /** Cards passed to each seat, waiting to be looked at. Front is index 0. */
  queues: number[][];
  /** Seats holding a spoon, in the order they grabbed. */
  grabbed: number[];
  /** The first grab, waiting for the dealer to confirm four of a kind. */
  checking: number | null;
  phase: "setup" | "play" | "settle" | "between" | "over";
  loser: number | null;
  winner: number | null;
  log: (Ev & { n: number })[];
  n: number;
};

export type Move =
  | { t: "key"; pub: string }
  | { t: "pass"; front: number; give: number }
  | { t: "grab"; faces?: Face[] }
  | { t: "verify"; seat: number; ok: boolean; faces?: Face[] }
  | { t: "settle"; loser: number }
  | { t: "next" }
  | { t: "refill"; ids: number[] }
  | { t: "drop"; seat: number }
  /** The dealer's device is gone for good: deal a fresh hand with me holding the deck. */
  | { t: "takeover"; from: number }
  | { t: "bot"; seat: number; move: Move };

export const MAX_SEATS = 8;
export const HAND = 4;
export const CARDS = fullDeck(false);

export function init(ctx: InitContext<Seat[]>): State {
  const players = seatPlayers(ctx.players, Number(ctx.settings.bots) || 0, MAX_SEATS, 3);
  const mode: Mode = ctx.settings.mode === "letters" ? "letters" : ctx.settings.mode === "one" ? "one" : "knockout";
  const s: State = {
    players,
    dealer: 0,
    keys: {},
    grants: {},
    faces: {},
    reshuffles: [],
    deal: 0,
    mode,
    botSpeed: Number(ctx.settings.botSpeed) || 1400,
    alive: players.map(() => true),
    out: players.map(() => false),
    letters: players.map(() => 0),
    hand: 0,
    starter: ctx.first % players.length,
    nextId: 0,
    draw: [],
    trash: [],
    hands: [],
    queues: [],
    grabbed: [],
    checking: null,
    phase: "setup",
    loser: null,
    winner: null,
    log: [],
    n: 0,
  };
  dealHand(s);
  s.phase = "setup";
  return s;
}

// ---- helpers -----------------------------------------------------------------

const log = (s: State, ev: Ev) => {
  s.log = [...s.log.slice(-11), { ...ev, n: ++s.n }];
};

/** Seats playing this hand, in passing order, starting with the one who picks up from the deck. */
export function chain(s: State): number[] {
  const n = s.players.length;
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    const p = (s.starter + k) % n;
    if (s.alive[p]) out.push(p);
  }
  return out;
}

export const spoonCount = (s: State) => Math.max(0, chain(s).length - 1);

/** The card waiting for this seat: the deck's top for the starter, else the front of their queue. */
export function frontOf(s: State, seat: number): number | null {
  const c = chain(s);
  if (!c.includes(seat)) return null;
  if (c[0] === seat) return s.draw.length ? s.draw[s.draw.length - 1] : null;
  return s.queues[seat]?.[0] ?? null;
}

function syncGrants(s: State) {
  const g: Record<string, number[]> = {};
  s.players.forEach((id, p) => {
    if (!s.alive[p] || s.phase === "over") { g[id] = []; return; }
    const f = frontOf(s, p);
    g[id] = f === null ? [...s.hands[p]] : [...s.hands[p], f];
  });
  s.grants = g;
}

function dealHand(s: State) {
  s.deal += 1;
  s.hand += 1;
  s.faces = {};
  s.reshuffles = [];
  s.nextId = CARDS.length;
  const draw = Array.from({ length: CARDS.length }, (_, i) => i);
  s.hands = s.players.map(() => []);
  s.queues = s.players.map(() => []);
  const c = chain(s);
  for (let k = 0; k < HAND; k++) for (const p of c) s.hands[p].push(draw.pop()!);
  s.draw = draw;
  s.trash = [];
  s.grabbed = [];
  s.checking = null;
  s.loser = null;
  s.phase = "play";
  log(s, { k: "deal", hand: s.hand });
  syncGrants(s);
}

/** Is this a four of a kind? */
export const isSet = (faces: (Face | null)[]) => faces.length === HAND && faces.every((f) => f && rankOf(f) === rankOf(faces[0]!));

function maybeStart(s: State) {
  if (s.phase !== "setup") return;
  if (!s.players.every((id, p) => s.out[p] || isBot(id) || s.keys[id])) return;
  s.phase = "play";
}

function spoonsGone(s: State) {
  if (s.phase === "play" && s.grabbed.length >= spoonCount(s)) s.phase = "settle";
}

function finishHand(s: State, loser: number) {
  s.loser = loser;
  s.grabbed = chain(s).filter((p) => p !== loser);
  s.checking = null;
  const letters = s.letters[loser] + 1;
  s.letters = s.letters.map((l, i) => (i === loser ? letters : l));
  const knocked = s.mode === "knockout" || (s.mode === "letters" && letters >= LETTERS.length);
  if (knocked) s.alive = s.alive.map((a, i) => (i === loser ? false : a));
  log(s, { k: "lose", seat: loser, letters, out: knocked });
  const left = s.alive.map((a, i) => (a ? i : -1)).filter((i) => i >= 0);
  if (s.mode === "one") { s.phase = "over"; s.winner = s.grabbed[0] ?? null; }
  else if (left.length <= 1) { s.phase = "over"; s.winner = left[0] ?? null; }
  else s.phase = "between";
  syncGrants(s);
}

// ---- apply ---------------------------------------------------------------------

export function apply(prev: State, move: Move, by: string): State | null {
  return step(prev, move, by, false);
}

function step(prev: State, move: Move, by: string, fromDealer: boolean): State | null {
  const me = prev.players.indexOf(by);
  if (me < 0 || !move || typeof move !== "object") return null;
  const s: State = structuredClone(prev);
  const trusted = fromDealer || me === s.dealer;
  const inHand = chain(s).includes(me);

  switch (move.t) {
    case "bot": {
      const inner = move.move;
      if (me !== prev.dealer || !isBot(prev.players[move.seat] ?? "") || !inner || typeof inner !== "object") return null;
      if (inner.t !== "pass" && inner.t !== "grab") return null;
      return step(prev, inner, prev.players[move.seat], true);
    }
    case "key": {
      if (!acceptKey(s, by, move.pub)) return null;
      maybeStart(s);
      return s;
    }
    case "pass": {
      if ((s.phase !== "play" && s.phase !== "settle") || !inHand || s.grabbed.includes(me) || s.checking === me) return null;
      const front = frontOf(s, me);
      if (front === null || front !== move.front) return null;
      const c = chain(s);
      const at = c.indexOf(me);
      // Take the front card off its pile.
      if (at === 0) s.draw = s.draw.slice(0, -1);
      else s.queues[me] = s.queues[me].slice(1);
      let give = front;
      if (move.give !== front) {
        const slot = s.hands[me].indexOf(move.give);
        if (slot < 0) return null;
        s.hands[me] = s.hands[me].map((id, i) => (i === slot ? front : id));
        give = move.give;
      }
      if (at === c.length - 1) s.trash = [...s.trash, give];
      else s.queues[c[at + 1]] = [...s.queues[c[at + 1]], give];
      syncGrants(s);
      return s;
    }
    case "refill": {
      // The deck ran dry: the discards (named exactly, so the order of passes can't matter) become a fresh deck.
      if (me !== s.dealer || s.phase !== "play" || s.draw.length || !Array.isArray(move.ids) || !move.ids.length) return null;
      if (move.ids.some((id, i) => s.trash[i] !== id)) return null;
      const from = s.trash.slice(0, move.ids.length);
      const to = from.map(() => s.nextId++);
      s.trash = s.trash.slice(move.ids.length);
      s.draw = [...to];
      s.reshuffles = [...s.reshuffles, { from, to }];
      log(s, { k: "refill" });
      syncGrants(s);
      return s;
    }
    case "grab": {
      if (s.phase !== "play" || !inHand || s.grabbed.includes(me)) return null;
      if (s.grabbed.length === 0) {
        if (s.checking !== null) return null;
        // The dealer's device knows its own and its bots' faces; anyone else waits for a check.
        if (trusted && Array.isArray(move.faces)) {
          if (!isSet(move.faces) || move.faces.length !== HAND) return null;
          return firstGrab(s, me, move.faces);
        }
        s.checking = me;
        return s;
      }
      s.grabbed = [...s.grabbed, me];
      log(s, { k: "grab", by: me });
      spoonsGone(s);
      return s;
    }
    case "verify": {
      if (me !== s.dealer || s.checking === null || move.seat !== s.checking) return null;
      if (!move.ok || !Array.isArray(move.faces) || !isSet(move.faces)) {
        s.checking = null;
        log(s, { k: "nope", by: move.seat });
        return s;
      }
      s.checking = null;
      return firstGrab(s, move.seat, move.faces);
    }
    case "settle": {
      if (me !== s.dealer || (s.phase !== "settle" && s.phase !== "play") || !s.grabbed.length) return null;
      if (!chain(s).includes(move.loser)) return null;
      finishHand(s, move.loser);
      return s;
    }
    case "next": {
      if (me !== s.dealer || s.phase !== "between") return null;
      s.starter = nextAlive(s, s.starter);
      dealHand(s);
      return s;
    }
    case "takeover": {
      if (s.phase === "over" || move.from !== s.dealer || me === s.dealer || s.out[me] || !s.alive[me] || isBot(by)) return null;
      const old = s.dealer;
      s.out = s.out.map((o, i) => (i === old ? true : o));
      s.alive = s.alive.map((a, i) => (i === old ? false : a));
      log(s, { k: "drop", seat: old });
      s.dealer = me;
      const left = s.alive.map((a, i) => (a ? i : -1)).filter((i) => i >= 0);
      if (left.length <= 1) { s.phase = "over"; s.winner = left[0] ?? null; s.loser = null; syncGrants(s); return s; }
      if (!s.alive[s.starter]) s.starter = nextAlive(s, s.starter);
      log(s, { k: "redeal", seat: me });
      s.hand -= 1; // the same hand, dealt again
      dealHand(s);
      return s;
    }
    case "drop": {
      const t = move.seat;
      if (!Number.isInteger(t) || t < 0 || t >= s.players.length || t === s.dealer || s.out[t] || t === me || isBot(s.players[t])) return null;
      if (s.phase === "over") return null;
      const c = chain(s);
      const playing = c.includes(t);
      s.out = s.out.map((o, i) => (i === t ? true : o));
      s.alive = s.alive.map((a, i) => (i === t ? false : a));
      log(s, { k: "drop", seat: t });
      if (playing && (s.phase === "play" || s.phase === "settle")) {
        // Their cards leave the table; anything waiting for them moves on to whoever is next.
        s.trash = [...s.trash, ...s.hands[t]];
        const after = chain(s);
        const next = c[c.indexOf(t) + 1];
        if (next !== undefined && after[0] !== next) s.queues[next] = [...s.queues[t], ...s.queues[next]];
        else s.trash = [...s.trash, ...s.queues[t]];
        if (after[0] !== c[0]) { s.trash = [...s.trash, ...s.queues[after[0]]]; s.queues[after[0]] = []; }
        s.hands[t] = [];
        s.queues[t] = [];
        s.grabbed = s.grabbed.filter((p) => p !== t);
        if (s.checking === t) s.checking = null;
        if (s.starter === t) s.starter = after[0] ?? s.starter;
      }
      const left = s.alive.map((a, i) => (a ? i : -1)).filter((i) => i >= 0);
      if (left.length <= 1) { s.phase = "over"; s.winner = left[0] ?? null; }
      else spoonsGone(s);
      maybeStart(s);
      syncGrants(s);
      return s;
    }
  }
  return null;
}

function firstGrab(s: State, seat: number, faces: Face[]) {
  s.faces = { ...s.faces, ...Object.fromEntries(s.hands[seat].map((id, i) => [id, faces[i]])) };
  s.grabbed = [seat];
  log(s, { k: "first", by: seat, rank: rankOf(faces[0]) });
  spoonsGone(s);
  return s;
}

function nextAlive(s: State, from: number) {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) if (s.alive[(from + k) % n]) return (from + k) % n;
  return from;
}

// ---- results -------------------------------------------------------------------

export function outcome(s: State): Outcome | null {
  if (s.phase !== "over") return null;
  const nick = (seat: number) => botSeat(s.players[seat], []).nickname.replace(" (bot)", "");
  if (s.winner === null) return { winner: null, reason: "Everyone left." };
  const id = s.players[s.winner];
  const reason = s.mode === "one"
    ? s.loser !== null ? "First to four of a kind." : "Everyone else left."
    : "Last one holding a spoon.";
  if (isBot(id)) return { winner: null, reason, headline: `${nick(s.winner)} the bot wins!` };
  return { winner: id, reason };
}

