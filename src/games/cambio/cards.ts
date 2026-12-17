/** A plain standard deck. A face is a short code: rank then suit, e.g. "10H", "KS", "AD", or "JK" for a joker. */
export type Face = string;

export const SUITS = ["S", "H", "D", "C"] as const;
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
export type Rank = (typeof RANKS)[number] | "JK";

export const SUIT_SYMBOL: Record<string, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };

export function fullDeck(jokers: boolean): Face[] {
  const out: Face[] = [];
  for (const s of SUITS) for (const r of RANKS) out.push(r + s);
  if (jokers) out.push("JK", "JK");
  return out;
}

export function rankOf(face: Face): Rank {
  return face === "JK" ? "JK" : (face.slice(0, -1) as Rank);
}

export function suitOf(face: Face): string | null {
  return face === "JK" ? null : face.slice(-1);
}

export function isRed(face: Face) {
  const s = suitOf(face);
  return s === "H" || s === "D";
}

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

export function faceLabel(face: Face) {
  if (face === "JK") return "Joker";
  return rankOf(face) + SUIT_SYMBOL[suitOf(face)!];
}

export const POWER_TEXT: Record<PowerKind, string> = {
  peek: "Peek at one of your own cards",
  spy: "Spy on one card of another player",
  blind: "Blind-swap one of your cards with another player's",
  look: "Look at one of yours and one of theirs, then choose to swap",
};
