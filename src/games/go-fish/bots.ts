import { rankOf, type Face } from "../shared/cards/deck";
import { targets, type Move, type State } from "./logic";

/** A bot's ask: chase a rank someone is known to hold, else its biggest group. */
export function botAsk(s: State, seat: number, faceOf: (id: number) => Face | null): Move | null {
  if (!s.hands[seat].length) return s.draw.length ? { t: "draw" } : null;
  const mine: Record<string, number> = {};
  for (const id of s.hands[seat]) {
    const f = faceOf(id);
    if (!f) return null;
    mine[rankOf(f)] = (mine[rankOf(f)] ?? 0) + 1;
  }
  const who = targets(s, seat);
  if (!who.length) return s.draw.length ? { t: "draw" } : null;
  const leads = who.flatMap((p) => s.shown[p].filter((r) => mine[r]).map((r) => ({ to: p, rank: r })));
  if (leads.length && Math.random() < 0.85) {
    const pick = leads.sort((a, b) => mine[b.rank] - mine[a.rank])[0];
    return { t: "ask", to: pick.to, rank: pick.rank };
  }
  const ranks = Object.keys(mine).sort((a, b) => mine[b] - mine[a] || Math.random() - 0.5);
  const rank = Math.random() < 0.7 ? ranks[0] : ranks[Math.floor(Math.random() * ranks.length)];
  return { t: "ask", to: who[Math.floor(Math.random() * who.length)], rank };
}
