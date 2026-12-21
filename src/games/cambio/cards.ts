import { isRed, rankOf, type Face } from "../shared/cards/deck";

export { SUITS, RANKS, SUIT_SYMBOL, fullDeck, rankOf, suitOf, isRed, faceLabel, type Face, type Rank } from "../shared/cards/deck";

/** Points a card is worth at the end of the round. Lower is better. */
export function valueOf(face: Face, redKing: number): number {
  const r = rankOf(face);
  if (r === "JK") return 0;
  if (r === "A") return 1;
  if (r === "J" || r === "Q") return 10;
  if (r === "K") return isRed(face) ? redKing : 10;
  return Number(r);
}

export type PowerKind = "peek" | "spy" | "blind" | "look";

/** Variant "classic": J & Q blind-swap, black K looks then may swap. "queen": J blind-swap, Q looks then may swap, K plain. */
export function powerOf(face: Face, variant: string): PowerKind | null {
  const r = rankOf(face);
  if (r === "7" || r === "8") return "peek";
  if (r === "9" || r === "10") return "spy";
  if (r === "J") return "blind";
  if (r === "Q") return variant === "queen" ? "look" : "blind";
  if (r === "K") return variant === "classic" && !isRed(face) ? "look" : null;
  return null;
}

export const POWER_TEXT: Record<PowerKind, string> = {
  peek: "Peek at one of your own cards",
  spy: "Spy on one card of another player",
  blind: "Blind-swap one of your cards with another player's",
  look: "Look at one of yours and one of theirs, then choose to swap",
};
