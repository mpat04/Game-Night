import type { GameDefinition } from "../types";

// Placeholder: replaced by the real game.
type State = { done: boolean };
type Move = { type: "noop" };

export const stackDuel: GameDefinition<State, Move> = {
  id: "stack-duel",
  name: "Stack Duel",
  tagline: "Coming together…",
  howTo: [],
  accent: "#FFA94D",
  minutes: "5 min",
  settings: [],
  init: () => ({ done: false }),
  apply: () => null,
  outcome: () => null,
  Board: () => <p className="p-6 text-center font-display">Stack Duel is being built.</p>,
  Thumbnail: ({ size = 80 }) => <div style={{ width: size, height: size }} />,
};
