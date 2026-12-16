import { rankOf, valueOf, type Face } from "./cards";
import { cardsIn, targetable, topOf, type Move, type State } from "./logic";

/*
 * Computer players. They only ever use what a real player in their seat would know:
 * public faces plus the cards they were privately shown (their `grants`), which the
 * dealer's device records in `memory` as they happen.
 */

export type BotMemory = Record<number, Face>;

/** What a bot guesses an unseen card is worth (deck average is about 6). */
const UNKNOWN = 6;

const knownFace = (s: State, mem: BotMemory, id: number): Face | null => s.faces[id] ?? mem[id] ?? null;

function worth(s: State, mem: BotMemory, id: number) {
  const f = knownFace(s, mem, id);
  return f ? valueOf(f, s.rules.redKing) : UNKNOWN;
}

/** My slots, worst (highest expected value) first. Unknown cards rank just below known 7+. */
function myWorst(s: State, mem: BotMemory, seat: number) {
  return s.hands[seat]
    .map((id, slot) => ({ id, slot }))
    .filter((x): x is { id: number; slot: number } => x.id !== null)
    .map((x) => ({ ...x, v: worth(s, mem, x.id), known: !!knownFace(s, mem, x.id) }))
    .sort((a, b) => b.v - a.v || Number(a.known) - Number(b.known));
}

function othersCards(s: State, seat: number) {
  const out: { seat: number; slot: number; id: number }[] = [];
  s.hands.forEach((h, p) => {
    if (p === seat || !targetable(s, p)) return;
    h.forEach((id, slot) => { if (id !== null) out.push({ seat: p, slot, id }); });
  });
  return out;
}

const pickRandom = <T,>(arr: T[]): T | undefined => arr[Math.floor(Math.random() * arr.length)];

export function estimate(s: State, mem: BotMemory, seat: number) {
  const ids = cardsIn(s.hands[seat]);
  return { total: ids.reduce((t, id) => t + worth(s, mem, id), 0), unknown: ids.filter((id) => !knownFace(s, mem, id)).length };
}

/** The bot's next move on its own turn, or null if it has nothing to do. */
export function botTurn(s: State, seat: number, mem: BotMemory): Move | null {
  if (s.phase !== "play" || s.turn !== seat || s.pending || s.give) return null;
  const mine = myWorst(s, mem, seat);

  if (s.step === "start") {
    const { total, unknown } = estimate(s, mem, seat);
    const turnsPlayed = s.log.filter((e) => e.k === "draw" && e.by === seat).length;
    if (s.caller === null && turnsPlayed >= 2 && ((unknown === 0 && total <= 9) || total <= 6 || turnsPlayed >= 8)) return { t: "cambio" };
    const top = topOf(s);
    if (s.rules.takeDiscard && top !== null && s.faces[top] && mine.length) {
      const v = valueOf(s.faces[top], s.rules.redKing);
      if (v <= 2 && mine[0].v - v >= 4) return { t: "take" };
    }
    return { t: "draw" };
  }

  if (s.step === "drawn" && s.drawn !== null) {
    const f = knownFace(s, mem, s.drawn);
    const v = f ? valueOf(f, s.rules.redKing) : UNKNOWN;
    const worst = mine[0];
    if (s.drawnFrom === "discard") return worst ? { t: "swap", slot: worst.slot } : { t: "discard" };
    // Keep low cards; otherwise discard (and use a power if it has one).
    if (worst && (v < worst.v - (worst.known ? 0 : 1) || (v <= 2 && !worst.known))) return { t: "swap", slot: worst.slot };
    return { t: "discard" };
  }

  if (s.step === "power" && s.power) {
    const kind = s.power.kind;
    const theirs = othersCards(s, seat);
    if (kind === "peek") {
      const unseen = mine.filter((c) => !c.known);
      const c = pickRandom(unseen);
      return c ? { t: "pick", seat, slot: c.slot } : { t: "skip" };
    }
    if (kind === "spy") {
      const c = pickRandom(theirs.filter((x) => !knownFace(s, mem, x.id)));
      return c ? { t: "pick", seat: c.seat, slot: c.slot } : { t: "skip" };
    }
    // blind / look: one of mine, one of theirs.
    if (!s.power.picks.length) {
      const worst = mine[0];
      if (!worst) return { t: "skip" };
      if (kind === "blind" && (!worst.known || worst.v < 7)) return { t: "skip" };
      return { t: "pick", seat, slot: worst.slot };
    }
    if (s.power.picks[0].seat !== seat) {
      const worst = mine[0];
      return worst ? { t: "pick", seat, slot: worst.slot } : { t: "skip" };
    }
    const knownLow = theirs.filter((x) => knownFace(s, mem, x.id)).sort((a, b) => worth(s, mem, a.id) - worth(s, mem, b.id))[0];
    const target = knownLow && worth(s, mem, knownLow.id) < 5 ? knownLow : pickRandom(theirs);
    return target ? { t: "pick", seat: target.seat, slot: target.slot } : { t: "skip" };
  }

  if (s.step === "decide" && s.power) {
    const [a, b] = s.power.picks;
    const mineP = a.seat === seat ? a : b;
    const theirP = a.seat === seat ? b : a;
    return { t: "decide", swap: worth(s, mem, theirP.id) < worth(s, mem, mineP.id) };
  }
  return null;
}

/** A stick the bot is confident in, if any. */
export function botStick(s: State, seat: number, mem: BotMemory): Move | null {
  if (s.phase !== "play" || s.pending || s.give || s.out[seat] || s.caller === seat) return null;
  const top = topOf(s);
  if (top === null || !s.faces[top]) return null;
  const rank = rankOf(s.faces[top]);
  const mine = s.hands[seat].findIndex((id) => id !== null && rankOf(knownFace(s, mem, id) ?? "") === rank);
  if (mine >= 0) return { t: "stick", seat, slot: mine };
  if (!s.rules.stickOthers || !cardsIn(s.hands[seat]).length) return null;
  const other = othersCards(s, seat).find((x) => rankOf(knownFace(s, mem, x.id) ?? "") === rank);
  return other ? { t: "stick", seat: other.seat, slot: other.slot } : null;
}

/** Which card to hand over after sticking someone else's: the worst one. */
export function botGive(s: State, seat: number, mem: BotMemory): Move | null {
  if (!s.give || s.give.by !== seat) return null;
  const worst = myWorst(s, mem, seat)[0];
  return worst ? { t: "give", slot: worst.slot } : null;
}
