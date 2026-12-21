import { rankOf, suitOf, SUITS, type Face } from "../shared/cards/deck";
import { isBot } from "../shared/cards/seats";
import { canPlay, type Move, type State } from "./logic";

/** The suit this hand holds most of (ignoring 8s), for choosing what an 8 calls. */
export function bestSuit(faces: Face[]): string {
  const count: Record<string, number> = {};
  for (const f of faces) if (rankOf(f) !== "8") count[suitOf(f)!] = (count[suitOf(f)!] ?? 0) + 1;
  return [...SUITS].sort((a, b) => (count[b] ?? 0) - (count[a] ?? 0))[0];
}

/**
 * A computer player's turn. It sees only its own hand (the dealer's device looks the faces
 * up for it) and the public table.
 */
export function botTurn(s: State, seat: number, faceOf: (id: number) => Face | null): Move | null {
  const hand = s.hands[seat].map((id) => ({ id, face: faceOf(id) })).filter((c): c is { id: number; face: Face } => !!c.face);
  if (hand.length !== s.hands[seat].length) return null;
  const faces = hand.map((c) => c.face);
  if (s.rules.lastCard && !s.called[seat] && hand.length === 2 && Math.random() < 0.85) return { t: "last" };
  const pool = s.rules.draw === "one" && s.drew !== null ? hand.filter((c) => c.id === s.drew) : hand;
  const legal = pool.filter((c) => canPlay(s, c.face));
  if (legal.length) {
    // Keep 8s for emergencies; otherwise get rid of action cards and big suits first.
    const score = (f: Face) => {
      const r = rankOf(f);
      if (r === "8") return -10;
      const action = s.rules.actions && (r === "2" || r === "J" || r === "A") ? 3 : 0;
      return action + faces.filter((x) => suitOf(x) === suitOf(f)).length;
    };
    const pick = [...legal].sort((a, b) => score(b.face) - score(a.face))[0];
    const suit = rankOf(pick.face) === "8" ? bestSuit(faces.filter((f) => f !== pick.face)) : undefined;
    return { t: "play", id: pick.id, face: pick.face, ...(suit ? { suit } : {}) };
  }
  if (s.owe > 0) return { t: "draw" };
  const canDraw = s.draw.length > 0 || s.discard.length > 1;
  if (s.drew === null || (s.rules.draw === "until" && canDraw)) return { t: "draw" };
  return { t: "pass" };
}

/** A bot that notices someone forgot to say "Last card!". */
export function botCatch(s: State): { seat: number; move: Move } | null {
  if (!s.rules.lastCard) return null;
  const bots = s.players.map((id, i) => ({ id, i })).filter((b) => isBot(b.id) && !s.out[b.i]);
  if (!bots.length) return null;
  const victim = s.players.findIndex((_, i) => !s.out[i] && !s.called[i] && s.hands[i].length === 1);
  if (victim < 0) return null;
  const catcher = bots.find((b) => b.i !== victim);
  return catcher ? { seat: catcher.i, move: { t: "catch", seat: victim } } : null;
}
