import { makeRng } from "../rng";

/*
 * Stall Street's own deck: 32 stalls in eight trades, 8 carts and 40 trick cards.
 * A face is a short code: "tea.1" (a stall), "cart.tea+masks" (a cart that fits either
 * trade), "cart.any" (the Wandering Cart) or "owl" (a trick).
 */

export type Trade = "tea" | "masks" | "noodles" | "plants" | "records" | "kites" | "pottery" | "lamps";
export type Trick = "rush" | "critic" | "magpie" | "swap" | "cut" | "owl" | "delivery" | "otter" | "neon";

export type TradeInfo = {
  name: string;
  hex: string;
  /** Stalls needed to light the lane. */
  size: number;
  /** Lanterns a lit lane is worth. */
  lanterns: number;
  /** Visitor fee with 1, 2, … stalls. */
  fees: number[];
  /** What one stall is worth in coins, for selling or paying. */
  value: number;
  stalls: string[];
};

export const TRADES: Record<Trade, TradeInfo> = {
  tea: { name: "Tea", hex: "#3CC7BE", size: 2, lanterns: 1, fees: [1, 3], value: 2, stalls: ["Steep Corner", "The Loud Kettle", "Second Pour"] },
  masks: { name: "Masks", hex: "#DD8DF0", size: 2, lanterns: 1, fees: [2, 4], value: 2, stalls: ["Two Faces", "Borrowed Grins", "The Quiet Fox"] },
  noodles: { name: "Noodles", hex: "#FF7F6E", size: 3, lanterns: 2, fees: [1, 2, 4], value: 2, stalls: ["Slurp Station", "Long Lunch", "Broth Brothers", "The Tangle"] },
  plants: { name: "Plants", hex: "#8FCB3A", size: 3, lanterns: 2, fees: [1, 2, 4], value: 2, stalls: ["Leaf It Here", "Moss Boss", "Pot Luck", "Fern Hour"] },
  records: { name: "Records", hex: "#7B8FF5", size: 3, lanterns: 2, fees: [1, 3, 5], value: 3, stalls: ["B-Side", "Crackle & Hum", "Needle Drop", "The Long Groove"] },
  kites: { name: "Kites", hex: "#55B4F5", size: 3, lanterns: 2, fees: [1, 2, 5], value: 3, stalls: ["Up & Away", "Tail Winds", "String Theory", "Gusto"] },
  pottery: { name: "Pottery", hex: "#BE8C68", size: 4, lanterns: 3, fees: [1, 2, 3, 6], value: 3, stalls: ["Wobbly Bowls", "Mud Pie", "The Kiln Room", "Chip & Glaze", "Spin Class"] },
  lamps: { name: "Lamps", hex: "#F7BE2B", size: 4, lanterns: 3, fees: [1, 2, 4, 7], value: 4, stalls: ["Glow Getter", "Wick & Wax", "Moth Magnet", "Bright Ideas", "Paper Moons"] },
};
export const TRADE_IDS = Object.keys(TRADES) as Trade[];

export type TrickInfo = { name: string; text: string; value: number; copies: number; hex: string };

export const TRICKS: Record<Trick, TrickInfo> = {
  rush: { name: "Rush Hour", text: "Pick one of your lanes. Every rival pays its visitor fee.", value: 1, copies: 7, hex: "#FFC9A8" },
  critic: { name: "Food Critic", text: "Pick one of your lanes and one rival. They pay double its fee.", value: 3, copies: 4, hex: "#FFD5DF" },
  magpie: { name: "Magpie", text: "Take a stall from a rival's unlit lane.", value: 3, copies: 4, hex: "#C9D6F7" },
  swap: { name: "Trading Post", text: "Swap a stall with a rival. Unlit lanes only.", value: 2, copies: 4, hex: "#CFEFD9" },
  cut: { name: "Blown Fuse", text: "Put out a rival's lit lane: one of its stalls goes back to their hand.", value: 4, copies: 3, hex: "#D8CDEB" },
  owl: { name: "Night Owl", text: "Keep it for when a rival plays a card on you. It cancels that, and you draw a card.", value: 3, copies: 5, hex: "#F3E3C3" },
  delivery: { name: "Delivery", text: "Draw 2 cards.", value: 1, copies: 6, hex: "#F6DDB8" },
  otter: { name: "Lucky Otter", text: "Get 1 coin for each stall on your street, up to 5.", value: 2, copies: 4, hex: "#BFE8EE" },
  neon: { name: "Neon Sign", text: "Hang it on one of your lit lanes. Its fee goes up by 2.", value: 2, copies: 3, hex: "#FBC6EA" },
};

export type CardDef =
  | { kind: "stall"; trade: Trade; name: string; value: number }
  | { kind: "cart"; trades: Trade[]; any: boolean; name: string; value: number }
  | { kind: "trick"; trick: Trick; name: string; value: number };

const CART_PAIRS: [Trade, Trade][] = [["tea", "masks"], ["noodles", "plants"], ["records", "kites"], ["pottery", "lamps"], ["lamps", "noodles"], ["kites", "tea"]];

export const CARDS: Record<string, CardDef> = {};
const ONE_DECK: string[] = [];
for (const t of TRADE_IDS) TRADES[t].stalls.forEach((name, i) => {
  CARDS[`${t}.${i}`] = { kind: "stall", trade: t, name, value: TRADES[t].value };
  ONE_DECK.push(`${t}.${i}`);
});
for (const p of CART_PAIRS) {
  CARDS[`cart.${p.join("+")}`] = { kind: "cart", trades: p, any: false, name: `${TRADES[p[0]].name} or ${TRADES[p[1]].name}`, value: 2 };
  ONE_DECK.push(`cart.${p.join("+")}`);
}
CARDS["cart.any"] = { kind: "cart", trades: TRADE_IDS, any: true, name: "Wandering Cart", value: 3 };
ONE_DECK.push("cart.any", "cart.any");
for (const t of Object.keys(TRICKS) as Trick[]) {
  CARDS[t] = { kind: "trick", trick: t, name: TRICKS[t].name, value: TRICKS[t].value };
  for (let i = 0; i < TRICKS[t].copies; i++) ONE_DECK.push(t);
}

export const isFace = (f: unknown): f is string => typeof f === "string" && Object.hasOwn(CARDS, f);
export const buildDeck = (decks: number): string[] => Array.from({ length: decks }, () => ONE_DECK).flat();

// ---- what the night brings -------------------------------------------------------

export type NightId = "clear" | "drizzle" | "moon" | "fog" | "band" | "long" | "bargain" | "festival";
export const NIGHTS: Record<NightId, { name: string; text: string }> = {
  clear: { name: "Clear Sky", text: "A calm night. Nothing special." },
  drizzle: { name: "Drizzle", text: "Visitor fees are 1 lower (never below 1)." },
  moon: { name: "Full Moon", text: "Visitor fees are 1 higher." },
  fog: { name: "Thick Fog", text: "No Magpies and no Trading Posts." },
  band: { name: "Street Band", text: "Selling a card pays 1 extra coin." },
  long: { name: "Long Night", text: "Everyone gets 4 actions." },
  bargain: { name: "Bargain Hour", text: "Take 3 cards instead of 2." },
  festival: { name: "Festival", text: "Light a lane on your turn and get 3 coins." },
};

/** The nights of this game in order. Night one is always clear; then every kind comes up once before any repeats. */
export function nightList(seed: number, on: boolean): NightId[] {
  if (!on) return ["clear"];
  const rng = makeRng(seed ^ 0x57a11);
  const kinds = (Object.keys(NIGHTS) as NightId[]).filter((k) => k !== "clear");
  return ["clear", ...rng.shuffle(kinds), ...rng.shuffle(kinds), ...rng.shuffle(kinds)];
}
