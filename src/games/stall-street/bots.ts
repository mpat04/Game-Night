import { CARDS, TRADES, type CardDef, type Trade } from "./cards";
import {
  aimOk, autoGive, bestTrade, buyPrice, canTake, cardOf, feeOf, HAND_LIMIT, isLit, lanternsOf, litStalls, live, looseStalls, stallsOf, tradesFor, valueOf, wealthOf,
  type Aim, type Move, type State,
} from "./logic";

/*
 * Computer players. They see what a person in that seat would: their own hand, the window
 * and everyone's streets. A little randomness keeps them from being predictable.
 */

type Held = { id: number; def: CardDef };
type Look = (id: number) => string | null;

const handOf = (s: State, seat: number, faceOf: Look): Held[] | null => {
  const out = s.hands[seat].map((id) => ({ id, def: CARDS[faceOf(id) ?? ""] }));
  return out.every((c) => c.def) ? out : null;
};

/** How much a new stall of this trade would help this street. */
function stallWorth(s: State, seat: number, trade: Trade): number {
  const { size, lanterns } = TRADES[trade];
  const lane = s.lanes[seat].find((l) => l.trade === trade && l.cards.length < size);
  const have = lane?.cards.length ?? 0;
  if (have + 1 === size) return lanternsOf(s, seat) + lanterns >= s.rules.goal ? 1000 : 40 + lanterns * 10;
  return 12 + have * 6 + lanterns;
}
const defWorth = (s: State, seat: number, def: CardDef) => Math.max(0, ...tradesFor(def).map((t) => stallWorth(s, seat, t)));

/** What this card is worth keeping, for tossing down to the hand limit. */
function keepWorth(s: State, seat: number, def: CardDef): number {
  if (def.kind !== "trick") return defWorth(s, seat, def) + (def.kind === "cart" ? 10 : 0);
  return { rush: 14, critic: 18, magpie: 24, swap: 15, cut: 22, owl: 26, delivery: 16, otter: 8, neon: 9 }[def.trick];
}

type Option = { score: number; move: Move };

function trickOptions(s: State, seat: number, c: Held): Option[] {
  if (c.def.kind !== "trick") return [];
  const out: Option[] = [];
  const rivals = live(s).filter((p) => p !== seat);
  const add = (score: number, aim: Aim = {}) => {
    if (aimOk(s, seat, c.def, aim)) out.push({ score, move: { t: "play", id: c.id, aim } });
  };
  const danger = (p: number) => (lanternsOf(s, p) >= s.rules.goal - 3 ? 20 : lanternsOf(s, p) * 2);
  const take = (p: number) => Math.min(wealthOf(s, p), 99);
  switch (c.def.trick) {
    case "rush":
      for (const l of s.lanes[seat]) add(rivals.reduce((n, p) => n + Math.min(feeOf(s, l), take(p)), 0) * 4 + 2, { lane: l.id });
      break;
    case "critic":
      for (const l of s.lanes[seat]) for (const p of rivals) {
        const due = feeOf(s, l) * 2;
        add(Math.min(due, take(p)) * 4 + (due > s.coins[p] ? 6 : 0) + danger(p) / 4 - 4, { lane: l.id, seat: p });
      }
      break;
    case "magpie":
      for (const p of rivals) for (const id of looseStalls(s, p)) {
        const def = cardOf(s, id);
        if (def) add(defWorth(s, seat, def) + (def.kind === "cart" ? 6 : 0) + danger(p) / 2 - 2, { seat: p, stall: id });
      }
      break;
    case "swap":
      for (const p of rivals) for (const id of looseStalls(s, p)) for (const mine of looseStalls(s, seat)) {
        const got = cardOf(s, id), lost = cardOf(s, mine);
        if (!got || !lost) continue;
        const loss = Math.max(...tradesFor(lost).map((t) => 8 + (s.lanes[seat].find((l) => l.trade === t && !isLit(s, l))?.cards.length ?? 0) * 6));
        const helps = defWorth(s, p, lost);
        add(defWorth(s, seat, got) - loss - (helps >= 40 ? helps : 0), { seat: p, stall: id, mine });
      }
      break;
    case "cut":
      for (const p of rivals) for (const id of litStalls(s, p)) {
        const lane = s.lanes[p].find((l) => l.cards.includes(id))!;
        add(8 + TRADES[lane.trade].lanterns * 5 + danger(p) + valueOf(s, id) / 10, { seat: p, stall: id });
      }
      break;
    case "delivery": if (canTake(s)) add(23); break;
    case "otter": add(Math.min(5, stallsOf(s, seat).length) * 4 - 4); break;
    case "neon": for (const l of s.lanes[seat]) add(10 + feeOf(s, l), { lane: l.id }); break;
  }
  return out;
}

/** What a bot does next on its turn. */
export function botTurn(s: State, seat: number, faceOf: Look): Move | null {
  const hand = handOf(s, seat, faceOf);
  if (!hand) return null;

  if (s.toTake > 0) {
    const shown = s.window.map((id) => ({ id, def: cardOf(s, id) })).filter((c): c is Held => !!c.def);
    if (shown.length < s.window.length) return null;
    const best = shown.map((c) => ({ id: c.id, w: keepWorth(s, seat, c.def) })).sort((a, b) => b.w - a.w)[0];
    const deck = s.draw.length + s.discard.length > 0;
    if (best && (best.w >= 20 || !deck)) return { t: "take", from: best.id };
    return deck ? { t: "take", from: "deck", count: s.toTake } : null;
  }

  // Free: slide a cart over if that lights a lane without putting one out.
  for (const lane of s.lanes[seat]) {
    if (isLit(s, lane)) continue;
    for (const id of lane.cards) {
      const def = cardOf(s, id);
      if (def?.kind !== "cart") continue;
      const t = def.trades.find((x) => x !== lane.trade && s.lanes[seat].some((l) => l.trade === x && l.cards.length === TRADES[x].size - 1 && l.cards.some((k) => s.faces[k] !== "cart.any")));
      if (t) return { t: "shift", id, trade: t };
    }
  }

  if (s.actions > 0) {
    const options: Option[] = [];
    for (const c of hand) {
      if (c.def.kind === "trick") options.push(...trickOptions(s, seat, c));
      else {
        const trade = bestTrade(s, seat, tradesFor(c.def));
        const worth = stallWorth(s, seat, trade);
        options.push({ score: c.def.kind === "cart" && worth < 40 ? worth - 4 : worth + 4, move: { t: "play", id: c.id, aim: { trade } } });
      }
      // Selling: worth it when short of coins, or when the hand is overflowing.
      if (c.def.kind === "trick") {
        const spare = hand.length > HAND_LIMIT ? 8 : 0;
        const poor = s.coins[seat] < 5 ? 5 : 0;
        options.push({ score: c.def.value * 2 + spare + poor - keepWorth(s, seat, c.def) / 2, move: { t: "sell", id: c.id } });
      }
    }
    // Spare coins buy a card worth having, if there's still an action to use it.
    if (s.actions > 1) for (const id of s.window) {
      const def = cardOf(s, id);
      if (def && s.coins[seat] >= buyPrice(def) + 2) options.push({ score: keepWorth(s, seat, def) - 8 - buyPrice(def), move: { t: "buy", id } });
    }
    const best = options.map((o) => ({ ...o, score: o.score + Math.random() * 4 })).sort((a, b) => b.score - a.score)[0];
    if (best && best.score > 5) {
      if (best.move.t === "play" || best.move.t === "sell") best.move.face = faceOf(best.move.id) ?? undefined;
      return best.move;
    }
  }

  const over = Math.max(0, hand.length - HAND_LIMIT);
  const toss = [...hand].sort((a, b) => keepWorth(s, seat, a.def) - keepWorth(s, seat, b.def)).slice(0, over).map((c) => c.id);
  return { t: "end", toss };
}

/** How a bot answers a card played on it. */
export function botReply(s: State, seat: number, faceOf: Look): Move | null {
  const w = s.ask?.waiting[seat];
  if (!s.ask || !w || w.owl !== null) return null;
  const owl = s.hands[seat].find((id) => faceOf(id) === "owl");
  if (owl !== undefined) {
    const { trick } = s.ask;
    const worth = trick === "cut" || trick === "magpie" || (trick === "swap" ? Math.random() < 0.6 : w.due >= 4 || w.due > s.coins[seat]);
    if (worth) return { t: "owl", id: owl, face: "owl" };
  }
  return { t: "reply", give: autoGive(s, seat, w.due - s.coins[seat]) };
}
