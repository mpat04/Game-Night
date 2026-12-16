import type { GameDefinition } from "../types";

// Placeholder: replaced by the real game.
type State = { done: boolean };
type Move = { type: "noop" };

export const ticTacTwist: GameDefinition<State, Move> = {
  id: "tic-tac-twist",
  name: "Tic-Tac-Twist",
  tagline: "Coming together…",
  howTo: [],
  accent: "#4DABF7",
  minutes: "5 min",
  settings: [],
  init: () => ({ done: false }),
  apply: () => null,
  outcome: () => null,
  Board: () => <p className="p-6 text-center font-display">Tic-Tac-Twist is being built.</p>,
  Thumbnail: ({ size = 80 }) => <div style={{ width: size, height: size }} />,
};
