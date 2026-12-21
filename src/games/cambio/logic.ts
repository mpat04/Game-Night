import type { InitContext, Outcome, Seat, Settings } from "../types";
import { botSeat, isBot } from "../shared/cards/seats";
import { powerOf, rankOf, valueOf, fullDeck, type Face, type PowerKind } from "./cards";

/*
 * Cambio, played over a channel where every device replays the same moves.
 *
 * Nobody's screen may learn a face-down card, so the public state only tracks
 * card *ids* (positions in the dealer's secret shuffle). The dealer's device
 * (seat 0) holds the id → face map and:
 *   - answers `pending` reveals (discards, sticks, the final count) with a public `reveal` move;
 *   - privately tells a player the faces in their `grants` (their peeks and the card they
 *     drew), end-to-end encrypted to that player, so the faces never travel in the clear.
 */

export type Pick = { seat: number; slot: number; id: number };
export type Slot = number | null;

export type Pending =
  | { kind: "discard"; id: number; power: boolean }
  | { kind: "stick"; by: number; seat: number; slot: number; id: number; on: number }
  | { kind: "final"; ids: number[] };

export type Ev =
  | { k: "draw"; by: number; from: "deck" | "discard"; face?: Face }
  | { k: "swap"; by: number; slot: number; face?: Face }
  | { k: "discard"; by: number; face: Face }
  | { k: "power"; by: number; power: PowerKind; picks: { seat: number; slot: number }[]; swapped?: boolean }
  | { k: "skip"; by: number }
  | { k: "stick"; by: number; seat: number; slot: number; face: Face; ok: boolean; penalty: boolean }
  | { k: "give"; by: number; to: number; from?: number; slot?: number }
  | { k: "cambio"; by: number; auto?: boolean }
  | { k: "drop"; seat: number }
  | { k: "redeal"; seat: number }
  | { k: "reshuffle" }
  | { k: "final"; why: "cambio" | "deck" | "alone" };

export type Rules = {
  redKing: number;
  jokers: boolean;
  powers: "classic" | "queen";
  powerOn: "drawn" | "any";
  stickOthers: boolean;
  takeDiscard: boolean;
};

export type State = {
  players: string[];
  /** Seat whose device holds the shuffled deck. */
  dealer: number;
  /** Bumped when someone deals afresh because the dealer's device left (card ids start over). */
  deal: number;
  rules: Rules;
  deckSize: number;
  nextId: number;
  /** Card ids; the top is the last element. */
  draw: number[];
  discard: number[];
  /** Faces everybody has seen (discards, failed sticks, the final count). */
  faces: Record<number, Face>;
  /** Per seat; slots 0,1 are the far row, 2,3 the near row. Penalty cards append. Empty slot = null. */
  hands: Slot[][];
  /** Public ECDH key of each player, base64 raw P-256. */
  keys: Record<string, string>;
  ready: boolean[];
  out: boolean[];
  phase: "setup" | "play" | "final" | "over";
  turn: number;
  step: "start" | "drawn" | "power" | "decide";
  drawn: number | null;
  drawnFrom: "deck" | "discard" | null;
  power: { kind: PowerKind; picks: Pick[] } | null;
  pending: Pending | null;
  /** After sticking someone else's card, the sticker hands them one of their own. */
  give: { by: number; to: number; slot: number } | null;
  caller: number | null;
  /** Once Cambio is called: the seats still owed a turn, in order. */
  finalQueue: number[] | null;
  finalWhy: "cambio" | "deck" | "alone" | null;
  /** Card ids each player may see privately right now (by playerId). */
  grants: Record<string, number[]>;
  reshuffles: { from: number[]; to: number[] }[];
  log: (Ev & { n: number })[];
  n: number;
};

export type Move =
  | { t: "key"; pub: string }
  | { t: "ready" }
  | { t: "drop"; seat: number }
  /** The dealer's device is gone: deal a fresh round without them, from my device. */
  | { t: "takeover"; from: number }
  | { t: "cambio" }
  | { t: "draw" }
  | { t: "take" }
  | { t: "swap"; slot: number }
  | { t: "discard" }
  | { t: "pick"; seat: number; slot: number }
  | { t: "decide"; swap: boolean }
  | { t: "skip" }
  | { t: "stick"; seat: number; slot: number }
  | { t: "give"; slot: number }
  | { t: "reveal"; ids: number[]; faces: Face[] }
  /** The dealer's device plays for a computer player. */
  | { t: "bot"; seat: number; move: Move };

export function rulesOf(settings: Settings): Rules {
  return {
    redKing: Number(settings.redKing ?? -1),
    jokers: settings.jokers !== false,
    powers: settings.powers === "queen" ? "queen" : "classic",
    powerOn: settings.powerOn === "any" ? "any" : "drawn",
    stickOthers: settings.stickOthers === true,
    takeDiscard: settings.takeDiscard === true,
  };
}

export const HAND = 4;
export const MAX_SEATS = 8;
export { isBot, botSeat };

export function init(ctx: InitContext<Seat[]>): State {
  const humans = ctx.players.slice(0, MAX_SEATS);
  let bots = Math.max(0, Math.min(Number(ctx.settings.bots) || 0, MAX_SEATS - humans.length));
  if (humans.length + bots < 2) bots = 2 - humans.length;
  const players = [...humans, ...Array.from({ length: bots }, (_, i) => `bot:${i + 1}`)];
  const n = players.length;
  const rules = rulesOf(ctx.settings);
  const deckSize = fullDeck(rules.jokers).length;
  const out = players.map(() => false);
  const { draw, hands, grants } = dealHands(players, out, deckSize);
  return {
    players,
    dealer: 0,
    deal: 0,
    rules,
    deckSize,
    nextId: deckSize,
    draw,
    discard: [],
    faces: {},
    hands,
    keys: {},
    ready: players.map(isBot),
    out,
    phase: "setup",
    turn: ctx.first % n,
    step: "start",
    drawn: null,
    drawnFrom: null,
    power: null,
    pending: null,
    give: null,
    caller: null,
    finalQueue: null,
    finalWhy: null,
    grants,
    reshuffles: [],
    log: [],
    n: 0,
  };
}

/** Four cards each to everyone still in. Ids are positions in the dealer's secret shuffle; deal from the top (the end). */
function dealHands(players: string[], out: boolean[], deckSize: number) {
  const draw = Array.from({ length: deckSize }, (_, i) => i);
  const hands: Slot[][] = players.map(() => []);
  for (let c = 0; c < HAND; c++) for (let p = 0; p < players.length; p++) if (!out[p]) hands[p].push(draw.pop()!);
  const grants: Record<string, number[]> = {};
  players.forEach((id, p) => { if (!out[p]) grants[id] = [hands[p][2]!, hands[p][3]!]; });
  return { draw, hands, grants };
}

// ---- helpers -----------------------------------------------------------------

const log = (s: State, ev: Ev) => {
  s.log = [...s.log.slice(-11), { ...ev, n: ++s.n }];
};

export const cardsIn = (hand: Slot[]) => hand.filter((c): c is number => c !== null);
export const topOf = (s: State) => (s.discard.length ? s.discard[s.discard.length - 1] : null);
const live = (s: State) => s.players.map((_, i) => i).filter((i) => !s.out[i]);

/** Can this seat's hand be touched by others (swaps, spying, sticking)? */
export const targetable = (s: State, seat: number) => !s.out[seat] && s.caller !== seat;

/** Take the top of the draw pile, reshuffling the discards (all but the top) if it's empty. */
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

/** Put a held card back: under the draw pile (nobody else saw it), or back on the discards. */
function returnDrawn(s: State) {
  if (s.drawn === null) return;
  if (s.drawnFrom === "discard") s.discard = [...s.discard, s.drawn];
  else s.draw = [s.drawn, ...s.draw];
  s.drawn = null;
  s.drawnFrom = null;
}

function startFinal(s: State, why: "cambio" | "deck" | "alone") {
  s.phase = "final";
  s.finalWhy = s.finalWhy ?? why;
  s.step = "start";
  s.power = null;
  returnDrawn(s);
  s.give = null;
  s.grants = {};
  log(s, { k: "final", why: s.finalWhy });
  const ids = s.hands.flatMap((h, i) => (s.out[i] ? [] : cardsIn(h))).filter((id) => !(id in s.faces));
  if (ids.length) s.pending = { kind: "final", ids };
  else { s.pending = null; s.phase = "over"; }
}

function nextSeat(s: State, from: number): number | null {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const p = (from + k) % n;
    if (!s.out[p] && p !== s.caller) return p;
  }
  return null;
}

function endTurn(s: State) {
  s.step = "start";
  s.power = null;
  s.drawn = null;
  s.drawnFrom = null;
  if (live(s).length < 2) return startFinal(s, "alone");
  if (s.finalQueue) {
    const q = s.finalQueue.filter((p) => !s.out[p]);
    if (!q.length) { s.finalQueue = []; return startFinal(s, "cambio"); }
    s.turn = q[0];
    s.finalQueue = q.slice(1);
    return;
  }
  const nxt = nextSeat(s, s.turn);
  if (nxt === null) return startFinal(s, "alone");
  s.turn = nxt;
}

/** Everyone not out (and not the caller, and not `skip`) in seat order after `after`. */
function queueAfter(s: State, after: number, skip: number | null) {
  const n = s.players.length;
  const q: number[] = [];
  for (let k = 1; k <= n; k++) {
    const p = (after + k) % n;
    if (!s.out[p] && p !== s.caller && p !== skip) q.push(p);
  }
  return q;
}

function callCambio(s: State, seat: number, auto: boolean) {
  s.caller = seat;
  log(s, { k: "cambio", by: seat, auto });
  if (auto) {
    // The current turn finishes as that player's last; everyone else gets one more.
    s.finalQueue = queueAfter(s, s.turn, s.turn);
  } else {
    s.finalQueue = queueAfter(s, seat, null);
    endTurn(s);
  }
}

/** A player whose hand empties must call Cambio. */
function checkEmpty(s: State) {
  if (s.caller !== null || s.phase !== "play") return;
  for (const p of live(s)) {
    if (!cardsIn(s.hands[p]).length && !(s.give && s.give.to === p)) { callCambio(s, p, true); return; }
  }
}

function powerUsable(s: State, kind: PowerKind, seat: number) {
  const mine = cardsIn(s.hands[seat]).length > 0;
  const theirs = live(s).some((p) => p !== seat && targetable(s, p) && cardsIn(s.hands[p]).length > 0);
  if (kind === "peek") return mine;
  if (kind === "spy") return theirs;
  return mine && theirs;
}

/** A card just landed face-up on the discard pile (its face is now known). */
function afterDiscard(s: State, id: number, power: boolean) {
  s.pending = null;
  const face = s.faces[id];
  log(s, { k: "discard", by: s.turn, face });
  if (s.phase !== "play") return;
  if (s.out[s.turn]) return endTurn(s);
  const kind = power ? powerOf(face, s.rules.powers) : null;
  if (kind && powerUsable(s, kind, s.turn)) {
    s.step = "power";
    s.power = { kind, picks: [] };
  } else endTurn(s);
}

function putOnDiscard(s: State, id: number, power: boolean) {
  s.discard = [...s.discard, id];
  if (id in s.faces) afterDiscard(s, id, power);
  else s.pending = { kind: "discard", id, power };
}

function afterStick(s: State, p: Extract<Pending, { kind: "stick" }>) {
  s.pending = null;
  const face = s.faces[p.id];
  const ok = rankOf(face) === rankOf(s.faces[p.on]) && topOf(s) === p.on && s.hands[p.seat][p.slot] === p.id;
  let penalty = false;
  if (ok) {
    s.hands[p.seat] = s.hands[p.seat].map((c, i) => (i === p.slot ? null : c));
    s.discard = [...s.discard, p.id];
    if (p.seat !== p.by && cardsIn(s.hands[p.by]).length) s.give = { by: p.by, to: p.seat, slot: p.slot };
  } else {
    const card = takeFromDeck(s);
    if (card !== null) {
      s.hands[p.by] = [...s.hands[p.by], card];
      penalty = true;
    }
  }
  log(s, { k: "stick", by: p.by, seat: p.seat, slot: p.slot, face, ok, penalty });
  if (s.phase === "play" && live(s).length < 2 && !s.give) return startFinal(s, "alone");
  checkEmpty(s);
}

const valid = (s: State, seat: number, slot: number) =>
  Number.isInteger(seat) && seat >= 0 && seat < s.players.length && Number.isInteger(slot) && s.hands[seat][slot] != null;

// ---- apply ---------------------------------------------------------------------

export function apply(prev: State, move: Move, by: string): State | null {
  const me = prev.players.indexOf(by);
  if (me < 0 || !move || typeof move !== "object") return null;
  const s: State = structuredClone(prev);
  const busy = !!s.pending || !!s.give;
  const myTurn = s.phase === "play" && s.turn === me && !s.out[me];

  if (move.t === "bot") {
    const inner = move.move;
    if (me !== prev.dealer || !isBot(prev.players[move.seat] ?? "") || !inner || typeof inner !== "object") return null;
    if (inner.t === "bot" || inner.t === "key" || inner.t === "ready" || inner.t === "reveal" || inner.t === "drop") return null;
    return apply(prev, inner, prev.players[move.seat]);
  }

  switch (move.t) {
    case "key": {
      if (s.keys[by] || typeof move.pub !== "string" || move.pub.length > 200) return null;
      s.keys = { ...s.keys, [by]: move.pub };
      return s;
    }
    case "ready": {
      if (s.phase !== "setup" || s.ready[me] || !s.keys[by] || s.out[me]) return null;
      s.ready[me] = true;
      maybeStart(s);
      return s;
    }
    case "drop": {
      const t = move.seat;
      if (!Number.isInteger(t) || t < 0 || t >= s.players.length || t === s.dealer || s.out[t] || t === me || isBot(s.players[t])) return null;
      if (s.phase === "final" || s.phase === "over") return null;
      s.out[t] = true;
      log(s, { k: "drop", seat: t });
      if (s.give && (s.give.by === t || s.give.to === t)) s.give = null;
      if (s.finalQueue) s.finalQueue = s.finalQueue.filter((p) => p !== t);
      if (s.phase === "setup") { maybeStart(s); return s; }
      if (s.turn === t) {
        returnDrawn(s);
        if (!s.pending) endTurn(s);
        else { s.drawn = null; s.drawnFrom = null; s.power = null; s.step = "start"; }
      } else if (live(s).length < 2 && !s.pending) startFinal(s, "alone");
      return s;
    }
    case "takeover": {
      // Only a seated human who is still in, and only while the dealer is the one missing.
      if (s.phase === "over" || move.from !== s.dealer || me === s.dealer || s.out[me] || isBot(by)) return null;
      s.out[s.dealer] = true;
      log(s, { k: "drop", seat: s.dealer });
      // Nobody else at the table: the round ends with me as the last one standing.
      if (live(s).length < 2) {
        Object.assign(s, { phase: "over", pending: null, give: null, grants: {}, drawn: null, drawnFrom: null, power: null, finalWhy: "alone" } satisfies Partial<State>);
        return s;
      }
      // The old deck left with the dealer: shuffle a fresh one here and deal again.
      const { draw, hands, grants } = dealHands(s.players, s.out, s.deckSize);
      Object.assign(s, {
        dealer: me, deal: s.deal + 1, nextId: s.deckSize, draw, discard: [], faces: {}, reshuffles: [], hands, grants,
        ready: s.players.map(isBot), phase: "setup", step: "start", drawn: null, drawnFrom: null, power: null,
        pending: null, give: null, caller: null, finalQueue: null, finalWhy: null,
      } satisfies Partial<State>);
      if (s.out[s.turn]) s.turn = nextSeat(s, s.turn) ?? me;
      log(s, { k: "redeal", seat: me });
      return s;
    }
    case "cambio": {
      if (!myTurn || s.step !== "start" || busy || s.caller !== null) return null;
      callCambio(s, me, false);
      return s;
    }
    case "draw": {
      if (!myTurn || s.step !== "start" || busy) return null;
      const id = takeFromDeck(s);
      if (id === null) { startFinal(s, "deck"); return s; }
      s.drawn = id;
      s.drawnFrom = "deck";
      s.step = "drawn";
      s.grants = { ...s.grants, [by]: [id] };
      log(s, { k: "draw", by: me, from: "deck" });
      return s;
    }
    case "take": {
      if (!myTurn || s.step !== "start" || busy || !s.rules.takeDiscard) return null;
      if (!cardsIn(s.hands[me]).length) return null;
      const top = topOf(s);
      if (top === null || !(top in s.faces)) return null;
      s.discard = s.discard.slice(0, -1);
      s.drawn = top;
      s.drawnFrom = "discard";
      s.step = "drawn";
      log(s, { k: "draw", by: me, from: "discard", face: s.faces[top] });
      return s;
    }
    case "swap": {
      if (!myTurn || s.step !== "drawn" || busy || s.drawn === null || !valid(s, me, move.slot)) return null;
      const old = s.hands[me][move.slot]!;
      s.hands[me] = s.hands[me].map((c, i) => (i === move.slot ? s.drawn : c));
      log(s, { k: "swap", by: me, slot: move.slot, face: s.drawnFrom === "discard" ? s.faces[s.drawn] : undefined });
      s.drawn = null;
      s.grants = { ...s.grants, [by]: [] };
      putOnDiscard(s, old, s.rules.powerOn === "any");
      return s;
    }
    case "discard": {
      if (!myTurn || s.step !== "drawn" || busy || s.drawn === null) return null;
      // A card taken from the discards must be swapped in, unless there's nothing to swap.
      if (s.drawnFrom === "discard" && cardsIn(s.hands[me]).length) return null;
      const id = s.drawn;
      const power = s.drawnFrom === "deck";
      s.drawn = null;
      s.grants = { ...s.grants, [by]: [] };
      putOnDiscard(s, id, power);
      return s;
    }
    case "pick": {
      if (!myTurn || s.step !== "power" || !s.power || s.give) return null;
      const { seat, slot } = move;
      if (!valid(s, seat, slot) || s.out[seat]) return null;
      if (seat !== me && !targetable(s, seat)) return null;
      const id = s.hands[seat][slot]!;
      const kind = s.power.kind;
      if (kind === "peek") {
        if (seat !== me) return null;
        s.grants = { ...s.grants, [by]: [id] };
        log(s, { k: "power", by: me, power: kind, picks: [{ seat, slot }] });
        endTurn(s);
        return s;
      }
      if (kind === "spy") {
        if (seat === me) return null;
        s.grants = { ...s.grants, [by]: [id] };
        log(s, { k: "power", by: me, power: kind, picks: [{ seat, slot }] });
        endTurn(s);
        return s;
      }
      // blind / look need one of mine and one of someone else's, in either order.
      const first = s.power.picks[0];
      if (first) {
        if ((first.seat === me) === (seat === me)) {
          // Same side again: change the pick instead.
          s.power = { kind, picks: [{ seat, slot, id }] };
          return s;
        }
        const picks = [first, { seat, slot, id }];
        if (s.hands[first.seat][first.slot] !== first.id) { s.power = { kind, picks: [{ seat, slot, id }] }; return s; }
        if (kind === "blind") {
          swapCards(s, picks[0], picks[1]);
          log(s, { k: "power", by: me, power: kind, picks: picks.map(({ seat, slot }) => ({ seat, slot })) });
          endTurn(s);
        } else {
          s.power = { kind, picks };
          s.step = "decide";
          s.grants = { ...s.grants, [by]: [picks[0].id, picks[1].id] };
        }
        return s;
      }
      s.power = { kind, picks: [{ seat, slot, id }] };
      return s;
    }
    case "decide": {
      if (!myTurn || s.step !== "decide" || !s.power || s.give) return null;
      const [a, b] = s.power.picks;
      const still = s.hands[a.seat][a.slot] === a.id && s.hands[b.seat][b.slot] === b.id && targetable(s, a.seat === me ? b.seat : a.seat);
      const swapped = !!move.swap && still;
      if (swapped) swapCards(s, a, b);
      log(s, { k: "power", by: me, power: "look", picks: [a, b].map(({ seat, slot }) => ({ seat, slot })), swapped });
      s.grants = { ...s.grants, [by]: [] };
      endTurn(s);
      return s;
    }
    case "skip": {
      if (!myTurn || (s.step !== "power" && s.step !== "decide") || s.give) return null;
      log(s, { k: "skip", by: me });
      s.grants = { ...s.grants, [by]: [] };
      endTurn(s);
      return s;
    }
    case "stick": {
      if (s.phase !== "play" || busy || s.out[me] || s.caller === me) return null;
      const { seat, slot } = move;
      if (!valid(s, seat, slot) || !targetable(s, seat)) return null;
      if (seat !== me && !s.rules.stickOthers) return null;
      const on = topOf(s);
      if (on === null || !(on in s.faces)) return null;
      const id = s.hands[seat][slot]!;
      const p: Extract<Pending, { kind: "stick" }> = { kind: "stick", by: me, seat, slot, id, on };
      if (id in s.faces) afterStick(s, p);
      else s.pending = p;
      return s;
    }
    case "give": {
      if (!s.give || s.give.by !== me || !valid(s, me, move.slot)) return null;
      const g = s.give;
      const id = s.hands[me][move.slot]!;
      s.hands[me] = s.hands[me].map((c, i) => (i === move.slot ? null : c));
      s.hands[g.to] = s.hands[g.to].map((c, i) => (i === g.slot ? id : c));
      s.give = null;
      log(s, { k: "give", by: me, to: g.to, from: move.slot, slot: g.slot });
      checkEmpty(s);
      return s;
    }
    case "reveal": {
      if (me !== s.dealer || !s.pending) return null;
      const want = s.pending.kind === "final" ? s.pending.ids : [s.pending.id];
      if (!Array.isArray(move.ids) || !Array.isArray(move.faces) || move.ids.length !== want.length || move.faces.length !== want.length) return null;
      if (want.some((id, i) => move.ids[i] !== id)) return null;
      if (move.faces.some((f) => typeof f !== "string" || f.length > 3)) return null;
      const faces = { ...s.faces };
      want.forEach((id, i) => { faces[id] = move.faces[i]; });
      s.faces = faces;
      const p = s.pending;
      if (p.kind === "discard") afterDiscard(s, p.id, p.power);
      else if (p.kind === "stick") afterStick(s, p);
      else { s.pending = null; s.phase = "over"; }
      return s;
    }
  }
  return null;
}

function swapCards(s: State, a: Pick, b: Pick) {
  s.hands[a.seat] = s.hands[a.seat].map((c, i) => (i === a.slot ? b.id : c));
  s.hands[b.seat] = s.hands[b.seat].map((c, i) => (i === b.slot ? a.id : c));
}

function maybeStart(s: State) {
  if (s.phase !== "setup") return;
  const players = live(s);
  if (players.length < 2) { startFinal(s, "alone"); return; }
  if (!players.every((p) => s.ready[p] && (isBot(s.players[p]) || s.keys[s.players[p]]))) return;
  s.phase = "play";
  s.grants = {};
  if (s.out[s.turn]) s.turn = nextSeat(s, s.turn) ?? s.turn;
}

// ---- scoring -------------------------------------------------------------------

export function handTotal(s: State, seat: number): number | null {
  let t = 0;
  for (const id of cardsIn(s.hands[seat])) {
    const f = s.faces[id];
    if (!f) return null;
    t += valueOf(f, s.rules.redKing);
  }
  return t;
}

export function standings(s: State) {
  return live(s)
    .map((seat) => ({ seat, total: handTotal(s, seat) ?? 0, cards: cardsIn(s.hands[seat]).length }))
    .sort((a, b) => a.total - b.total || a.cards - b.cards);
}

export function outcome(s: State): Outcome | null {
  if (s.phase !== "over") return null;
  const rows = standings(s);
  if (!rows.length) return { winner: null, reason: "Everyone left." };
  // Last one at the table after the dealer left (their hands were never counted).
  if (rows.length === 1 && s.finalWhy === "alone" && !s.pending && Object.keys(s.faces).length === 0) {
    const id = s.players[rows[0].seat];
    return { winner: id, reason: "Everyone else left." };
  }
  const best = rows[0].total;
  let tied = rows.filter((r) => r.total === best);
  // Ties go against whoever called Cambio.
  if (tied.length > 1 && s.caller !== null && tied.some((r) => r.seat !== s.caller)) tied = tied.filter((r) => r.seat !== s.caller);
  if (tied.length > 1) {
    const fewest = Math.min(...tied.map((r) => r.cards));
    tied = tied.filter((r) => r.cards === fewest);
  }
  const pts = (n: number) => `${n} point${Math.abs(n) === 1 ? "" : "s"}`;
  if (tied.length > 1) return { winner: null, reason: `Tied on ${pts(best)}.` };
  const w = tied[0];
  const callerNote =
    s.caller === null ? (s.finalWhy === "deck" ? " The deck ran out." : "") : s.caller === w.seat ? " Called Cambio and made it." : " The Cambio call fell short.";
  const id = s.players[w.seat];
  const reason = `Lowest hand: ${pts(w.total)}.${callerNote}`;
  // Bots are listed in `extraSeats`, so their wins count in a match.
  if (isBot(id)) return { winner: id, reason, headline: `${botSeat(id, []).nickname.replace(" (bot)", "")} the bot wins!` };
  return { winner: id, reason };
}

export function turnOf(s: State): string | null {
  return s.phase === "play" ? s.players[s.turn] : null;
}
