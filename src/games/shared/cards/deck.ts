/** A plain standard deck. A face is a short code: rank then suit, e.g. "10H", "KS", "AD", or "JK" for a joker. */
export type Face = string;

export const SUITS = ["S", "H", "D", "C"] as const;
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
export type Rank = (typeof RANKS)[number] | "JK";

export const SUIT_SYMBOL: Record<string, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
export const SUIT_NAME: Record<string, string> = { S: "Spades", H: "Hearts", D: "Diamonds", C: "Clubs" };

/** One or more standard decks, optionally with two jokers per deck. */
export function fullDeck(jokers: boolean, decks = 1): Face[] {
  const out: Face[] = [];
  for (let d = 0; d < decks; d++) {
    for (const s of SUITS) for (const r of RANKS) out.push(r + s);
    if (jokers) out.push("JK", "JK");
  }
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

export function faceLabel(face: Face) {
  if (face === "JK") return "Joker";
  return rankOf(face) + SUIT_SYMBOL[suitOf(face)!];
}

/** Plural rank name for sentences: "Aces", "7s", "Queens". */
export function rankName(rank: string, plural = true) {
  const word: Record<string, string> = { A: "Ace", J: "Jack", Q: "Queen", K: "King", JK: "Joker" };
  const w = word[rank] ?? rank;
  return plural ? `${w}s` : w;
}

/** "a 7", "an 8", "an Ace", "a Joker". */
export function withArticle(face: Face) {
  const r = faceLabel(face).replace(/[♠♥♦♣]/, "");
  return /^(A|8)/.test(r) ? `an ${r}` : `a ${r}`;
}
