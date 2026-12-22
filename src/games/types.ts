import type { ComponentType } from "react";

/** A host setting is always a small set of choices (a toggle is two choices). */
export type SettingValue = string | number | boolean;
export type SettingOption = { value: SettingValue; label: string };
export type SettingDef = {
  key: string;
  label: string;
  help?: string;
  options: SettingOption[];
  /** Several options can be on at once (at least one). The value is their values joined with commas. */
  many?: boolean;
  default: SettingValue;
};
export type Settings = Record<string, SettingValue>;

/** A player as they were when the match started, so boards still render if they drop. */
export type Seat = { playerId: string; nickname: string; color: string; sprite: string };

/** Two-seat games (the default) see tuples; party games opt into any number of seats. */
export type Seats = Seat[];
type SeatIndex<T extends Seats> = T extends [Seat, Seat] ? 0 | 1 : number;
type PlayerIds<T extends Seats> = T extends [Seat, Seat] ? [string, string] : string[];

export type InitContext<T extends Seats = [Seat, Seat]> = {
  settings: Settings;
  /** Same on every client for this round. Use with `makeRng`. */
  seed: number;
  /** playerIds in seat order. */
  players: PlayerIds<T>;
  /** Which seat moves first this round (rotates every round). */
  first: SeatIndex<T>;
  round: number;
};

/**
 * `headline` replaces the default "X wins!" title, e.g. for solo results like "Height 12!".
 * `winners` lets a team win together (each member scores a round win); `winner` stays the star.
 * `winner` may also be a computer player's id, if the game lists it in `extraSeats`.
 */
export type Outcome = { winner: string | null; winners?: string[]; reason?: string; headline?: string };

export type BoardProps<S, M, T extends Seats = [Seat, Seat]> = {
  state: S;
  settings: Settings;
  seats: T;
  myId: string;
  /** My seat index if I'm playing, null if I'm watching. */
  mySeat: SeatIndex<T> | null;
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
  /** Are all the other players still in the lobby? */
  opponentOnline: boolean;
  /** playerIds of seated players who are still in the lobby. */
  online: string[];
  /**
   * Keep the result card (and its confetti) back while the board plays its own
   * ending, e.g. a vote count. Pass false when done; it also resets every round.
   */
  holdResult?: (hold: boolean) => void;
};

export interface GameDefinition<S, M, T extends Seats = [Seat, Seat]> {
  id: string;
  name: string;
  tagline: string;
  /** Short rules, one line each, shown on the settings screen. */
  howTo: string[];
  /** Hex accent color for the catalog card. */
  accent: string;
  minutes: string;
  /** How many can play at once. Defaults to exactly 2. min 1 allows solo play. */
  players?: { min: number; max: number };
  settings: SettingDef[];
  init(ctx: InitContext<T>): S;
  /** Pure. Return the next state, or null if the move is not allowed. Never mutate `state`. */
  apply(state: S, move: M, by: string): S | null;
  /** Non-null once the round is over. Pure. */
  outcome(state: S): Outcome | null;
  /** Whose turn it is (for the header), or null for simultaneous / none. */
  turnOf?(state: S): string | null;
  /**
   * Computer players at the table (they aren't in the lobby, so the framework can't seat them).
   * Listing them lets their round wins count in a best-of match, with their name on the scoreboard.
   */
  extraSeats?(state: S, seats: T): Seat[];
  /** True once a player is no longer in this round (say, the table carried on without them), so "X dropped out" stops showing. */
  isOut?(state: S, playerId: string): boolean;
  /** Said after "X dropped out." while the round carries on, e.g. "The race goes on without them." */
  dropNote?: string;
  Board: ComponentType<BoardProps<S, M, T>>;
  Thumbnail: ComponentType<{ size?: number }>;
}
