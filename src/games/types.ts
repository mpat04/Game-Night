import type { ComponentType } from "react";

/** A host setting is always a small set of choices (a toggle is two choices). */
export type SettingValue = string | number | boolean;
export type SettingOption = { value: SettingValue; label: string };
export type SettingDef = {
  key: string;
  label: string;
  help?: string;
  options: SettingOption[];
  default: SettingValue;
};
export type Settings = Record<string, SettingValue>;

/** A player as they were when the match started, so boards still render if they drop. */
export type Seat = { playerId: string; nickname: string; color: string; sprite: string };

export type InitContext = {
  settings: Settings;
  /** Same on every client for this round. Use with `makeRng`. */
  seed: number;
  /** playerIds of seat 0 and seat 1. */
  players: [string, string];
  /** Which seat moves first this round (alternates every round). */
  first: 0 | 1;
  round: number;
};

export type Outcome = { winner: string | null; reason?: string };

export type BoardProps<S, M> = {
  state: S;
  settings: Settings;
  seats: [Seat, Seat];
  myId: string;
  /** 0 or 1 if I'm playing, null if I'm watching. */
  mySeat: 0 | 1 | null;
  seed: number;
  round: number;
  /** Number of moves applied so far (handy as an effect key). */
  moveCount: number;
  /** Broadcast a move. It is validated with `apply` everywhere, including here. */
  sendMove: (move: M) => void;
  /** Ephemeral, unordered messages (e.g. positions). Not stored or replayed. */
  sendSignal: (data: unknown) => void;
  onSignal: (cb: (from: string, data: unknown) => void) => () => void;
  /** Unique per match + round. Use as a sessionStorage key prefix for private data. */
  roundKey: string;
  outcome: Outcome | null;
  /** Is the other player still in the lobby? */
  opponentOnline: boolean;
};

export interface GameDefinition<S, M> {
  id: string;
  name: string;
  tagline: string;
  /** Short rules, one line each, shown on the settings screen. */
  howTo: string[];
  /** Hex accent color for the catalog card. */
  accent: string;
  minutes: string;
  settings: SettingDef[];
  init(ctx: InitContext): S;
  /** Pure. Return the next state, or null if the move is not allowed. Never mutate `state`. */
  apply(state: S, move: M, by: string): S | null;
  /** Non-null once the round is over. Pure. */
  outcome(state: S): Outcome | null;
  /** Whose turn it is (for the header), or null for simultaneous / none. */
  turnOf?(state: S): string | null;
  Board: ComponentType<BoardProps<S, M>>;
  Thumbnail: ComponentType<{ size?: number }>;
}
