import type { InitContext, Outcome, Seat, Settings } from "../types";
import { botSeat, isBot, seatPlayers } from "../shared/cards/seats";
import { acceptKey, type HiddenTable } from "../shared/cards/useHiddenHands";
import { buildDeck, CARDS, isFace, nightList, TRADES, type CardDef, type NightId, type Trade, type Trick } from "./cards";

/*
 * Stall Street: build a night-market street, light its lanes, and be first to enough lanterns.
 *
 * Hands are private (see shared/cards/useHiddenHands): the public state only holds card
 * ids, and the dealer's device reveals a card's face when it's played or turned up in the
 * window. Everything on the streets, and everyone's coins, is public.
 */

export const MAX_SEATS = 8;
export const HAND_LIMIT = 7;
export const WINDOW = 3;

export type Rules = {
  /** Lanterns needed to win. */
  goal: number;
  nights: boolean;
  /** Seconds a player has to answer a card played on them. 0 = no limit. */
  reply: number;
  decks: number;
};

export type Lane = { id: number; trade: Trade; cards: number[]; neon: number | null };

/** What a played card is aimed at. */
export type Aim = { trade?: Trade; lane?: number; seat?: number; stall?: number; mine?: number };

export type Pending = { kind: "play"; seat: number; id: number; aim: Aim } | { kind: "sell"; seat: number; id: number };

/** A card that other players have to answer: pay up, hand it over, or show a Night Owl. */
export type Ask = {
  n: number;
  trick: "rush" | "critic" | "magpie" | "swap" | "cut";
  by: number;
  lane: Trade | null;
  stall: number | null;
  mine: number | null;
  /** Seats still to answer. `owl` is a card they say is a Night Owl, waiting for the dealer to confirm. */
  waiting: Record<number, { due: number; owl: number | null }>;
  /**
   * Several people can answer at the same moment, and each device may hear them in a different
   * order. Anything where the order would matter (who draws which card, how stalls land on the
   * new street) waits here and happens in seat order once everyone has answered.
   */
  paid: Record<number, number[]>;
  owls: number[];
};

export type Ev =
  | { k: "open"; by: number; id: number; trade: Trade }
  | { k: "sell"; by: number; id: number; coins: number }
  | { k: "trick"; by: number; trick: Trick; seat?: number; trade?: Trade; due?: number; coins?: number; id?: number }
  | { k: "paid"; by: number; to: number; coins: number; stalls: number[] }
  | { k: "broke"; by: number }
  | { k: "owl"; by: number; to: number }
  | { k: "took"; by: number; from: number; id: number }
  | { k: "swapped"; by: number; from: number; id: number; mine: number }
  | { k: "cut"; by: number; from: number; id: number }
  | { k: "window"; by: number; id: number }
  | { k: "buy"; by: number; id: number; coins: number }
  | { k: "lit"; by: number; trade: Trade }
  | { k: "night"; night: NightId }
  | { k: "drop"; seat: number }
  | { k: "redeal"; seat: number };

export type State = HiddenTable & {
  rules: Rules;
  nextId: number;
  nextLane: number;
  draw: number[];
  discard: number[];
  /** Cards anyone can take on their turn (turned up as soon as the dealer's device names them). */
  window: number[];
  hands: number[][];
  lanes: Lane[][];
  coins: number[];
  out: boolean[];
  phase: "setup" | "play" | "over";
  turn: number;
  /** Cards still to take before acting. */
  toTake: number;
  actions: number;
  /** Nights so far (from 1). A night is over when it's the first player's turn again. */
  night: number;
  starter: number;
  nights: NightId[];
  pending: Pending | null;
  ask: Ask | null;
  winner: number | null;
  log: (Ev & { n: number })[];
  n: number;
};

export type Move =
  | { t: "key"; pub: string }
  | { t: "take"; from: "deck" | number; count?: number }
  /** Spend an action and coins on a card in the window. */
  | { t: "buy"; id: number }
  | { t: "play"; id: number; aim?: Aim; face?: string }
  | { t: "sell"; id: number; face?: string }
  | { t: "shift"; id: number; trade: Trade }
  | { t: "end"; toss?: number[] }
  | { t: "reply"; give?: number[] }
  | { t: "owl"; id: number; face?: string }
  /** Dealer only: time's up, answer for everyone who hasn't. */
  | { t: "late"; n: number }
  | { t: "reveal"; faces: Record<number, string> }
  | { t: "drop"; seat: number }
  /** The dealer's device is gone for good: a fresh deal with me holding the deck. */
  | { t: "takeover"; from: number }
  | { t: "bot"; seat: number; move: Move };

export function rulesOf(settings: Settings, players: number): Rules {
  const goal = Number(settings.goal);
  const reply = Number(settings.reply);
  return {
    goal: goal === 4 || goal === 8 ? goal : 6,
    nights: settings.nights !== false,
    reply: reply === 0 || reply === 15 ? reply : 30,
    decks: players >= 5 ? 2 : 1,
  };
}

export const deckFaces = (s: { rules: Rules }) => buildDeck(s.rules.decks);

export function init(ctx: InitContext<Seat[]>): State {
  const players = seatPlayers(ctx.players, Number(ctx.settings.bots) || 0, MAX_SEATS);
  const rules = rulesOf(ctx.settings, players.length);
  const first = ctx.first % players.length;
  return {
    players,
    dealer: 0,
    keys: {},
    faces: {},
    reshuffles: [],
    deal: 0,
    rules,
    nights: nightList(ctx.seed, rules.nights),
    winner: null,
    log: [],
    n: 0,
    out: players.map(() => false),
    ...freshTable(players, rules, players.map(() => false), first),
  };
}

function freshTable(players: string[], rules: Rules, out: boolean[], first: number) {
  const size = buildDeck(rules.decks).length;
  const draw = Array.from({ length: size }, (_, i) => i);
  const hands: number[][] = out.map(() => []);
  for (let c = 0; c < 5; c++) out.forEach((o, p) => { if (!o) hands[p].push(draw.pop()!); });
  const window = Array.from({ length: WINDOW }, () => draw.pop()!);
  return {
    nextId: size,
    nextLane: 1,
    draw,
    discard: [] as number[],
    window,
    hands,
    grants: Object.fromEntries(players.map((id, p) => [id, [...hands[p]]])),
    lanes: out.map(() => [] as Lane[]),
    // Going first is a real edge (65% wins between two bots), so that turn is an action
    // short (and a card short, up to four players), and everyone after gets a coin more than the player before.
    coins: out.map((o, p) => (o ? 0 : 4 + out.filter((x, q) => !x && (q - first + out.length) % out.length < (p - first + out.length) % out.length).length)),
    phase: "setup" as const,
    turn: first,
    starter: first,
    toTake: out.filter((o) => !o).length > 4 ? 2 : 1,
    actions: 2,
    night: 1,
    pending: null,
    ask: null,
  };
}

// ---- reading the table (also used by the board and the bots) ------------------------

export const live = (s: State) => s.players.map((_, i) => i).filter((i) => !s.out[i]);
export const nightOf = (s: State): NightId => s.nights[(s.night - 1) % s.nights.length];
export const cardOf = (s: State, id: number): CardDef | null => CARDS[s.faces[id]] ?? null;

/** Lit = full, with at least one card that isn't a Wandering Cart. */
export function isLit(s: State, lane: Lane) {
  return lane.cards.length === TRADES[lane.trade].size && lane.cards.some((id) => s.faces[id] !== "cart.any");
}
export const lanternsOf = (s: State, seat: number) =>
  s.lanes[seat].reduce((sum, l) => sum + (isLit(s, l) ? TRADES[l.trade].lanterns : 0), 0);

export function feeOf(s: State, lane: Lane) {
  if (!lane.cards.length) return 0;
  const base = TRADES[lane.trade].fees[lane.cards.length - 1] + (lane.neon !== null ? 2 : 0);
  const night = nightOf(s);
  return night === "moon" ? base + 1 : night === "drizzle" ? Math.max(1, base - 1) : base;
}

export const laneOfStall = (s: State, seat: number, id: number) => s.lanes[seat]?.find((l) => l.cards.includes(id)) ?? null;
export const stallsOf = (s: State, seat: number) => s.lanes[seat].flatMap((l) => l.cards);
/** Stalls a Magpie or Trading Post can reach: everything in unlit lanes. */
export const looseStalls = (s: State, seat: number) => s.lanes[seat].filter((l) => !isLit(s, l)).flatMap((l) => l.cards);
export const litStalls = (s: State, seat: number) => s.lanes[seat].filter((l) => isLit(s, l)).flatMap((l) => l.cards);
export const valueOf = (s: State, id: number) => cardOf(s, id)?.value ?? 0;
export const sellPrice = (s: State, def: CardDef) => def.value + (nightOf(s) === "band" ? 1 : 0);
export const buyPrice = (def: CardDef) => def.value + 2;
export const wealthOf = (s: State, seat: number) => s.coins[seat] + stallsOf(s, seat).reduce((n, id) => n + valueOf(s, id), 0);
export const canTake = (s: State) => s.draw.length > 0 || s.discard.length > 0 || s.window.length > 0;

/** Where a stall can go on a street. */
export const tradesFor = (def: CardDef): Trade[] => (def.kind === "stall" ? [def.trade] : def.kind === "cart" ? def.trades : []);

/** The most useful trade for a cart on this street: closest to being lit, then worth more. */
export function bestTrade(s: State, seat: number, options: Trade[]): Trade {
  const score = (t: Trade) => {
    const lane = s.lanes[seat].find((l) => l.trade === t && l.cards.length < TRADES[t].size);
    const have = lane?.cards.length ?? 0;
    return (have ? 10 : 0) + ((have + 1) / TRADES[t].size) * 5 + TRADES[t].lanterns * 0.5;
  };
  return [...options].sort((a, b) => score(b) - score(a))[0];
}

/** Can `seat` play this card at this aim right now? (Whose turn it is is checked separately.) */
export function aimOk(s: State, seat: number, def: CardDef, aim: Aim): boolean {
  if (def.kind !== "trick") {
    const t = def.kind === "stall" ? def.trade : aim.trade;
    return !!t && tradesFor(def).includes(t);
  }
  const rival = aim.seat !== undefined && Number.isInteger(aim.seat) && aim.seat >= 0 && aim.seat < s.players.length && aim.seat !== seat && !s.out[aim.seat] ? aim.seat : null;
  const lane = s.lanes[seat].find((l) => l.id === aim.lane);
  switch (def.trick) {
    case "rush": return !!lane;
    case "critic": return !!lane && rival !== null;
    case "magpie": return nightOf(s) !== "fog" && rival !== null && looseStalls(s, rival).includes(aim.stall!);
    case "swap": return nightOf(s) !== "fog" && rival !== null && looseStalls(s, rival).includes(aim.stall!) && looseStalls(s, seat).includes(aim.mine!);
    case "cut": return rival !== null && litStalls(s, rival).includes(aim.stall!);
    case "delivery": return true;
    case "otter": return stallsOf(s, seat).length > 0;
    case "neon": return !!lane && isLit(s, lane) && lane.neon === null;
    case "owl": return false;
  }
}

/** The cheapest way to cover `need` in stalls: unlit lanes first, nothing that isn't needed. */
export function autoGive(s: State, seat: number, need: number): number[] {
  if (need <= 0) return [];
  const loose = new Set(looseStalls(s, seat));
  const all = stallsOf(s, seat).sort((a, b) => Number(loose.has(b)) - Number(loose.has(a)) || valueOf(s, a) - valueOf(s, b));
  const picked: number[] = [];
  let sum = 0;
  for (const id of all) {
    if (sum >= need) break;
    picked.push(id);
    sum += valueOf(s, id);
  }
  return picked.filter((id) => {
    if (sum - valueOf(s, id) < need) return true;
    sum -= valueOf(s, id);
    return false;
  });
}

// ---- changing the table (on a private copy) --------------------------------------------

const log = (s: State, ev: Ev) => {
  s.log = [...s.log.slice(-19), { ...ev, n: ++s.n }];
};

function syncGrants(s: State) {
  s.grants = Object.fromEntries(s.players.map((id, p) => [id, s.out[p] ? [] : [...s.hands[p]]]));
}

function pull(s: State): number | null {
  if (!s.draw.length && s.discard.length) {
    // Sorted, so every device lists the same cards the same way.
    const from = [...s.discard].sort((a, b) => a - b);
    const to = from.map(() => s.nextId++);
    s.discard = [];
    s.draw = [...to];
    s.reshuffles = [...s.reshuffles, { from, to }];
  }
  return s.draw.pop() ?? null;
}

function give(s: State, seat: number, count: number) {
  for (let i = 0; i < count; i++) {
    const id = pull(s);
    if (id === null) return;
    s.hands[seat].push(id);
  }
}

/** Move a card from the window to a hand. The next one slides into the same spot, so nothing jumps under your finger. */
function fromWindow(s: State, seat: number, id: number) {
  const at = s.window.indexOf(id);
  s.hands[seat].push(id);
  const next = pull(s);
  if (next === null) s.window.splice(at, 1);
  else s.window[at] = next;
}

function refill(s: State) {
  while (s.window.length < WINDOW) {
    const id = pull(s);
    if (id === null) return;
    s.window.push(id);
  }
}

/** Put a stall on a street. Received carts pick the most useful lane themselves. */
function place(s: State, seat: number, id: number, trade?: Trade) {
  const def = cardOf(s, id);
  if (!def) return;
  const options = tradesFor(def);
  const t = trade && options.includes(trade) ? trade : bestTrade(s, seat, options);
  const lane = s.lanes[seat].find((l) => l.trade === t && l.cards.length < TRADES[t].size);
  if (lane) lane.cards.push(id);
  else s.lanes[seat].push({ id: s.nextLane++, trade: t, cards: [id], neon: null });
}

/** Take a stall off a street. A lane that goes dark loses its Neon Sign; half-lanes of one trade close up. */
function lift(s: State, seat: number, id: number) {
  const lane = laneOfStall(s, seat, id);
  if (!lane) return;
  lane.cards = lane.cards.filter((c) => c !== id);
  if (lane.neon !== null) { s.discard.push(lane.neon); lane.neon = null; }
  const open = s.lanes[seat].filter((l) => l.trade === lane.trade && l.cards.length < TRADES[lane.trade].size);
  if (open.length > 1) {
    const [to, from] = open;
    while (from.cards.length && to.cards.length < TRADES[lane.trade].size) to.cards.push(from.cards.shift()!);
  }
  s.lanes[seat] = s.lanes[seat].filter((l) => l.cards.length);
}

function finish(s: State, winner: number) {
  s.phase = "over";
  s.winner = winner;
  s.pending = null;
  s.ask = null;
}

/** Anyone at the goal wins; if two get there at once, whoever's turn it is comes first. */
function checkWin(s: State) {
  const n = s.players.length;
  for (let i = 0; i < n; i++) {
    const p = (s.turn + i) % n;
    if (!s.out[p] && lanternsOf(s, p) >= s.rules.goal) { finish(s, p); return true; }
  }
  return false;
}

function startTurn(s: State) {
  refill(s);
  const night = nightOf(s);
  s.toTake = !s.hands[s.turn].length ? 4 : 2;
  if (night === "bargain") s.toTake++;
  s.actions = night === "long" ? 4 : 3;
  if (!canTake(s)) s.toTake = 0;
}

function endTurn(s: State) {
  const n = s.players.length;
  for (let i = 0; i < n; i++) {
    s.turn = (s.turn + 1) % n;
    if (s.turn === s.starter) {
      s.night++;
      if (s.nights.length > 1) log(s, { k: "night", night: nightOf(s) });
    }
    if (!s.out[s.turn]) break;
  }
  startTurn(s);
}

const hasCart = (s: State, seat: number) => stallsOf(s, seat).some((id) => cardOf(s, id)?.kind === "cart");

/** After anything happens: has someone won, and is the turn plainly over? */
function settle(s: State, litBefore: number[]) {
  s.lanes.forEach((lanes, p) => lanes.forEach((l) => {
    if (!isLit(s, l) || litBefore.includes(l.id)) return;
    log(s, { k: "lit", by: p, trade: l.trade });
    if (p === s.turn && nightOf(s) === "festival") s.coins[p] += 3;
  }));
  syncGrants(s);
  if (checkWin(s)) return;
  if (s.phase !== "play" || s.pending || s.ask || s.toTake > 0 || s.actions > 0) return;
  // A cart can still be moved for free, and a full hand needs a choice: those turns end by hand.
  if (s.hands[s.turn].length <= HAND_LIMIT && !hasCart(s, s.turn)) endTurn(s);
}

const litLanes = (s: State) => s.lanes.flat().filter((l) => isLit(s, l)).map((l) => l.id);

/** Aim a trick at `seats`. Anyone with nothing to lose is skipped. */
function askSeats(s: State, ask: Omit<Ask, "n" | "waiting" | "paid" | "owls">, dues: [number, number][]) {
  const waiting: Ask["waiting"] = {};
  for (const [seat, due] of dues) {
    if ((ask.trick === "rush" || ask.trick === "critic") && wealthOf(s, seat) === 0) log(s, { k: "broke", by: seat });
    else waiting[seat] = { due, owl: null };
  }
  s.ask = Object.keys(waiting).length ? { ...ask, n: ++s.n, waiting, paid: {}, owls: [] } : null;
}

/** A played card's face is known: check it and apply it. False if it can't be played after all. */
function resolvePlay(s: State, seat: number, id: number, aim: Aim): boolean {
  const def = cardOf(s, id);
  if (!def || !s.hands[seat].includes(id) || s.actions < 1 || !aimOk(s, seat, def, aim)) return false;
  s.hands[seat] = s.hands[seat].filter((c) => c !== id);
  s.actions--;
  if (def.kind !== "trick") {
    const trade = def.kind === "stall" ? def.trade : aim.trade!;
    place(s, seat, id, trade);
    log(s, { k: "open", by: seat, id, trade });
    return true;
  }
  if (def.trick !== "neon") s.discard.push(id);
  const lane = s.lanes[seat].find((l) => l.id === aim.lane) ?? null;
  const fee = lane ? feeOf(s, lane) : 0;
  const base = { by: seat, lane: lane?.trade ?? null, stall: aim.stall ?? null, mine: aim.mine ?? null };
  switch (def.trick) {
    case "rush":
      log(s, { k: "trick", by: seat, trick: "rush", trade: lane!.trade, due: fee });
      askSeats(s, { ...base, trick: "rush" }, live(s).filter((p) => p !== seat).map((p) => [p, fee]));
      break;
    case "critic":
      log(s, { k: "trick", by: seat, trick: "critic", seat: aim.seat, trade: lane!.trade, due: fee * 2 });
      askSeats(s, { ...base, trick: "critic" }, [[aim.seat!, fee * 2]]);
      break;
    case "magpie":
    case "swap":
    case "cut":
      log(s, { k: "trick", by: seat, trick: def.trick, seat: aim.seat, id: aim.stall });
      askSeats(s, { ...base, trick: def.trick }, [[aim.seat!, 0]]);
      break;
    case "delivery":
      give(s, seat, 2);
      log(s, { k: "trick", by: seat, trick: "delivery" });
      break;
    case "otter": {
      const coins = Math.min(5, stallsOf(s, seat).length);
      s.coins[seat] += coins;
      log(s, { k: "trick", by: seat, trick: "otter", coins });
      break;
    }
    case "neon":
      lane!.neon = id;
      log(s, { k: "trick", by: seat, trick: "neon", trade: lane!.trade });
      break;
  }
  return true;
}

function resolveSell(s: State, seat: number, id: number): boolean {
  const def = cardOf(s, id);
  if (!def || !s.hands[seat].includes(id) || s.actions < 1) return false;
  s.hands[seat] = s.hands[seat].filter((c) => c !== id);
  s.discard.push(id);
  s.actions--;
  const coins = sellPrice(s, def);
  s.coins[seat] += coins;
  log(s, { k: "sell", by: seat, id, coins });
  return true;
}

/** `seat` accepts what's aimed at them (paying with `given` stalls if coins don't cover it). */
function accept(s: State, seat: number, given: number[]) {
  const ask = s.ask!;
  const { due } = ask.waiting[seat];
  const by = ask.by;
  if (ask.trick === "rush" || ask.trick === "critic") {
    const coins = Math.min(due, s.coins[seat]);
    s.coins[seat] -= coins;
    s.coins[by] += coins;
    for (const id of given) lift(s, seat, id);
    if (given.length) ask.paid[seat] = given;
    log(s, { k: "paid", by: seat, to: by, coins, stalls: given });
  } else if (ask.stall !== null && laneOfStall(s, seat, ask.stall)) {
    lift(s, seat, ask.stall);
    if (ask.trick === "cut") {
      s.hands[seat].push(ask.stall);
      log(s, { k: "cut", by, from: seat, id: ask.stall });
    } else if (ask.trick === "swap" && ask.mine !== null) {
      lift(s, by, ask.mine);
      place(s, by, ask.stall);
      place(s, seat, ask.mine);
      log(s, { k: "swapped", by, from: seat, id: ask.stall, mine: ask.mine });
    } else {
      place(s, by, ask.stall);
      log(s, { k: "took", by, from: seat, id: ask.stall });
    }
  }
  answered(s, seat);
}

function answered(s: State, seat: number) {
  if (!s.ask) return;
  delete s.ask.waiting[seat];
  if (Object.keys(s.ask.waiting).length) return;
  const { by, paid, owls } = s.ask;
  s.ask = null;
  for (let p = 0; p < s.players.length; p++) {
    for (const id of [...(paid[p] ?? [])].sort((a, b) => a - b)) place(s, by, id);
    if (owls.includes(p) && !s.out[p]) give(s, p, 1);
  }
}

/** The dealer named the card someone says is a Night Owl. */
function resolveOwl(s: State, seat: number, id: number): boolean {
  const w = s.ask?.waiting[seat];
  if (!w || !s.hands[seat].includes(id)) return false;
  if (s.faces[id] !== "owl") { w.owl = null; return false; }
  s.hands[seat] = s.hands[seat].filter((c) => c !== id);
  s.discard.push(id);
  log(s, { k: "owl", by: seat, to: s.ask!.by });
  s.ask!.owls.push(seat);
  answered(s, seat);
  return true;
}

function maybeStart(s: State) {
  if (s.phase !== "setup" || !live(s).every((p) => isBot(s.players[p]) || s.keys[s.players[p]])) return;
  if (s.window.some((id) => !(id in s.faces))) return;
  s.phase = "play";
}

/** Cards the dealer's device should name for everyone right now. */
export function toReveal(s: State): number[] {
  if (s.phase === "over") return [];
  const ids = [...s.window];
  if (s.pending) ids.push(s.pending.id);
  if (s.ask) for (const w of Object.values(s.ask.waiting)) if (w.owl !== null) ids.push(w.owl);
  return ids.filter((id) => !(id in s.faces) || id === s.pending?.id);
}

// ---- apply -----------------------------------------------------------------------

export function apply(prev: State, move: Move, by: string): State | null {
  return step(prev, move, by, false);
}

const isInt = (v: unknown): v is number => Number.isInteger(v);
const cleanAim = (a: unknown): Aim => {
  const x = (a && typeof a === "object" ? a : {}) as Aim;
  const out: Aim = {};
  if (typeof x.trade === "string" && Object.hasOwn(TRADES, x.trade)) out.trade = x.trade;
  for (const k of ["lane", "seat", "stall", "mine"] as const) if (isInt(x[k])) out[k] = x[k];
  return out;
};

function step(prev: State, move: Move, by: string, fromDealer: boolean): State | null {
  const me = prev.players.indexOf(by);
  if (me < 0 || !move || typeof move !== "object" || prev.phase === "over") return null;
  const s: State = structuredClone(prev);
  const before = litLanes(prev);
  const myTurn = s.phase === "play" && s.turn === me && !s.out[me] && !s.pending && !s.ask;
  // The dealer's device knows its own (and its bots') faces, so those skip the round trip.
  const trusted = fromDealer || me === s.dealer;

  switch (move.t) {
    case "bot": {
      const inner = move.move;
      if (me !== prev.dealer || !isBot(prev.players[move.seat] ?? "") || !inner || typeof inner !== "object") return null;
      if (!["take", "buy", "play", "sell", "shift", "end", "reply", "owl"].includes(inner.t)) return null;
      return step(prev, inner, prev.players[move.seat], true);
    }
    case "key": {
      if (!acceptKey(s, by, move.pub)) return null;
      maybeStart(s);
      return s;
    }
    case "reveal": {
      if (me !== s.dealer || !move.faces || typeof move.faces !== "object") return null;
      const want = toReveal(s).filter((id) => isFace(move.faces[id]));
      if (!want.length) return null;
      for (const id of want) s.faces[id] = move.faces[id];
      const p = s.pending;
      if (p && want.includes(p.id)) {
        s.pending = null;
        const ok = p.kind === "sell" ? resolveSell(s, p.seat, p.id) : resolvePlay(s, p.seat, p.id, p.aim);
        // Not playable after all (a stale tap): it stays in the hand, and its face stays private.
        if (!ok && !(p.id in prev.faces)) delete s.faces[p.id];
      }
      if (s.ask) for (const [seat, w] of Object.entries(s.ask.waiting)) {
        if (w.owl !== null && want.includes(w.owl)) {
          const id = w.owl;
          if (!resolveOwl(s, Number(seat), id) && !(id in prev.faces)) delete s.faces[id];
        }
      }
      maybeStart(s);
      settle(s, before);
      return s;
    }
    case "take": {
      if (!myTurn || s.toTake < 1) return null;
      if (move.from === "deck") {
        const count = Math.min(isInt(move.count) ? Math.max(1, move.count) : 1, s.toTake);
        if (!s.draw.length && !s.discard.length) return null;
        give(s, me, count);
        s.toTake -= count;
      } else {
        if (!s.window.includes(move.from) || !(move.from in s.faces)) return null;
        fromWindow(s, me, move.from);
        s.toTake--;
        log(s, { k: "window", by: me, id: move.from });
      }
      if (!canTake(s)) s.toTake = 0;
      settle(s, before);
      return s;
    }
    case "buy": {
      const def = s.window.includes(move.id) ? cardOf(s, move.id) : null;
      if (!myTurn || s.toTake > 0 || s.actions < 1 || !def || s.coins[me] < buyPrice(def)) return null;
      s.coins[me] -= buyPrice(def);
      s.actions--;
      fromWindow(s, me, move.id);
      log(s, { k: "buy", by: me, id: move.id, coins: buyPrice(def) });
      settle(s, before);
      return s;
    }
    case "play":
    case "sell": {
      if (!myTurn || s.toTake > 0 || s.actions < 1 || !isInt(move.id) || !s.hands[me].includes(move.id)) return null;
      const aim = move.t === "play" ? cleanAim(move.aim) : {};
      const known = s.faces[move.id] ?? (trusted && isFace(move.face) ? move.face : null);
      if (known) {
        s.faces[move.id] = known;
        if (!(move.t === "sell" ? resolveSell(s, me, move.id) : resolvePlay(s, me, move.id, aim))) return null;
        settle(s, before);
        return s;
      }
      s.pending = move.t === "sell" ? { kind: "sell", seat: me, id: move.id } : { kind: "play", seat: me, id: move.id, aim };
      return s;
    }
    case "shift": {
      const def = cardOf(s, move.id);
      const lane = laneOfStall(s, me, move.id);
      if (!myTurn || !lane || def?.kind !== "cart" || !def.trades.includes(move.trade) || lane.trade === move.trade) return null;
      lift(s, me, move.id);
      place(s, me, move.id, move.trade);
      settle(s, before);
      return s;
    }
    case "end": {
      if (!myTurn || s.toTake > 0) return null;
      const over = Math.max(0, s.hands[me].length - HAND_LIMIT);
      const toss = [...new Set(Array.isArray(move.toss) ? move.toss : [])];
      if (toss.length !== over || toss.some((id) => !s.hands[me].includes(id))) return null;
      s.hands[me] = s.hands[me].filter((id) => !toss.includes(id));
      s.discard.push(...toss);
      endTurn(s);
      syncGrants(s);
      return s;
    }
    case "reply": {
      const w = s.ask?.waiting[me];
      if (!w || w.owl !== null || s.out[me]) return null;
      const given = [...new Set(Array.isArray(move.give) ? move.give : [])];
      const mine = stallsOf(s, me);
      if (given.some((id) => !mine.includes(id))) return null;
      const need = w.due - s.coins[me];
      if (need <= 0 ? given.length > 0 : given.length < mine.length && given.reduce((n, id) => n + valueOf(s, id), 0) < need) return null;
      accept(s, me, given);
      settle(s, before);
      return s;
    }
    case "owl": {
      const w = s.ask?.waiting[me];
      if (!w || w.owl !== null || s.out[me] || !isInt(move.id) || !s.hands[me].includes(move.id)) return null;
      const known = s.faces[move.id] ?? (trusted && isFace(move.face) ? move.face : null);
      if (known) {
        if (known !== "owl") return null;
        s.faces[move.id] = known;
        resolveOwl(s, me, move.id);
        settle(s, before);
        return s;
      }
      w.owl = move.id;
      return s;
    }
    case "late": {
      if (me !== s.dealer || !s.ask || s.ask.n !== move.n || !s.rules.reply) return null;
      const slow = Object.entries(s.ask.waiting).filter(([, w]) => w.owl === null).map(([p]) => Number(p));
      if (!slow.length) return null;
      for (const p of slow) if (s.ask) accept(s, p, autoGive(s, p, s.ask.waiting[p].due - s.coins[p]));
      settle(s, before);
      return s;
    }
    case "drop": {
      const t = move.seat;
      if (!isInt(t) || t < 0 || t >= s.players.length || t === s.dealer || s.out[t] || t === me || s.out[me] || isBot(s.players[t])) return null;
      s.out[t] = true;
      s.discard.push(...s.hands[t], ...s.lanes[t].flatMap((l) => (l.neon === null ? l.cards : [...l.cards, l.neon])));
      s.hands[t] = [];
      s.lanes[t] = [];
      s.coins[t] = 0;
      log(s, { k: "drop", seat: t });
      if (s.pending?.seat === t) s.pending = null;
      if (s.ask?.by === t) {
        // What people already handed over has nowhere to go, and Night Owls still earn their card.
        const { paid, owls } = s.ask;
        s.ask = null;
        s.discard.push(...Object.values(paid).flat());
        for (let p = 0; p < s.players.length; p++) if (owls.includes(p)) give(s, p, 1);
      }
      else if (s.ask?.waiting[t]) answered(s, t);
      const left = live(s);
      if (left.length === 1) { finish(s, left[0]); syncGrants(s); return s; }
      if (s.turn === t) endTurn(s);
      maybeStart(s);
      settle(s, before);
      return s;
    }
    case "takeover": {
      if (move.from !== s.dealer || me === s.dealer || s.out[me] || isBot(by)) return null;
      s.out[s.dealer] = true;
      log(s, { k: "drop", seat: s.dealer });
      if (live(s).length < 2) { finish(s, me); syncGrants(s); return s; }
      let first = s.turn;
      while (s.out[first]) first = (first + 1) % s.players.length;
      Object.assign(s, { dealer: me, deal: s.deal + 1, faces: {}, reshuffles: [], ...freshTable(s.players, s.rules, s.out, first) } satisfies Partial<State>);
      log(s, { k: "redeal", seat: me });
      return s;
    }
  }
  return null;
}

// ---- results ---------------------------------------------------------------------

export function outcome(s: State): Outcome | null {
  if (s.phase !== "over" || s.winner === null) return null;
  const id = s.players[s.winner];
  const reason = live(s).length === 1 ? "Everyone else left." : `${lanternsOf(s, s.winner)} lanterns lit on night ${s.night}.`;
  if (isBot(id)) return { winner: id, reason, headline: `${botSeat(id, []).nickname.replace(" (bot)", "")} the bot wins!` };
  return { winner: id, reason };
}

export function turnOf(s: State): string | null {
  return s.phase === "play" ? s.players[s.turn] : null;
}
