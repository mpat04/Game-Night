import { rankOf, type Face } from "../shared/cards/deck";

/** Which card a bot gives away: anything not in the rank it's collecting. Null = keep passing the front. */
export function botChoice(hand: { id: number; face: Face }[], front: { id: number; face: Face }) {
  const all = [...hand, front];
  const count: Record<string, number> = {};
  for (const c of all) count[rankOf(c.face)] = (count[rankOf(c.face)] ?? 0) + 1;
  // Collect the rank we hold most of in hand; the front only helps if it matches.
  const handCount: Record<string, number> = {};
  for (const c of hand) handCount[rankOf(c.face)] = (handCount[rankOf(c.face)] ?? 0) + 1;
  const target = Object.keys(handCount).sort((a, b) => handCount[b] - handCount[a] || count[b] - count[a])[0];
  if (rankOf(front.face) !== target) return front.id;
  const worst = hand.filter((c) => rankOf(c.face) !== target).sort((a, b) => count[rankOf(a.face)] - count[rankOf(b.face)])[0];
  return worst ? worst.id : front.id;
}
