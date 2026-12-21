import type { Seat } from "../../types";

/** Computer players have ids like "bot:1". Their moves are played by the dealer's device. */
export const isBot = (id: string) => id.startsWith("bot:");

const BOT_NAMES = ["Pip", "Mochi", "Biscuit", "Juniper", "Waffles", "Clover", "Noodle"];
const BOT_SPRITES = ["robot", "penguin", "mushroom", "octopus", "frog", "ghost", "dino"];
const COLORS = ["mint", "lavender", "tangerine", "sky", "lime", "bubblegum", "teal", "sunflower", "periwinkle", "orchid", "coral", "cocoa"];

/** Display info for a computer player. Colors avoid the humans' where possible. */
export function botSeat(id: string, taken: string[]): Seat {
  const i = Math.max(0, Number(id.slice(4)) - 1) % BOT_NAMES.length;
  const free = COLORS.filter((c) => !taken.includes(c));
  return { playerId: id, nickname: `${BOT_NAMES[i]} (bot)`, color: (free.length ? free : COLORS)[i % (free.length || COLORS.length)], sprite: BOT_SPRITES[i] };
}

/** The humans the framework seated, plus `bots` computer players, capped at `max` and topped up to `min`. */
export function seatPlayers(humans: string[], bots: number, max: number, min = 2): string[] {
  const people = humans.slice(0, max);
  let b = Math.max(0, Math.min(Math.floor(Number(bots) || 0), max - people.length));
  if (people.length + b < min) b = min - people.length;
  return [...people, ...Array.from({ length: b }, (_, i) => `bot:${i + 1}`)];
}

/** Seats in game order: framework seats for humans, generated ones for bots. */
export function tableSeats(players: string[], humanSeats: Seat[]): Seat[] {
  const taken = humanSeats.map((h) => h.color);
  return players.map((id) => humanSeats.find((h) => h.playerId === id) ?? botSeat(id, taken));
}

/** The computer players at the table, for `GameDefinition.extraSeats` (so their wins count in a match). */
export function botSeats(state: { players: string[] }, humanSeats: Seat[]): Seat[] {
  return tableSeats(state.players, humanSeats).filter((s) => isBot(s.playerId));
}

/** For `GameDefinition.isOut`: the table already carried on without this player. */
export function seatOut(state: { players: string[]; out: boolean[] }, playerId: string): boolean {
  return !!state.out[state.players.indexOf(playerId)];
}

/** What the match screen says after "X dropped out." in a card game. */
export const CARD_DROP_NOTE = "They can come back, or you can carry on without them.";
