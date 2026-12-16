import type { GameDefinition } from "../types";

// Placeholder: replaced by the real game.
type State = { done: boolean };
type Move = { type: "noop" };

export const fleetHunt: GameDefinition<State, Move> = {
  id: "fleet-hunt",
  name: "Fleet Hunt",
  tagline: "Coming together…",
  howTo: [],
  accent: "#22B8CF",
  minutes: "5 min",
  settings: [],
  init: () => ({ done: false }),
  apply: () => null,
  outcome: () => null,
  Board: () => <p className="p-6 text-center font-display">Fleet Hunt is being built.</p>,
  Thumbnail: ({ size = 80 }) => <div style={{ width: size, height: size }} />,
};
