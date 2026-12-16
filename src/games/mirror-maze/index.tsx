import type { GameDefinition } from "../types";

// Placeholder: replaced by the real game.
type State = { done: boolean };
type Move = { type: "noop" };

export const mirrorMaze: GameDefinition<State, Move> = {
  id: "mirror-maze",
  name: "Mirror Maze",
  tagline: "Coming together…",
  howTo: [],
  accent: "#B197FC",
  minutes: "5 min",
  settings: [],
  init: () => ({ done: false }),
  apply: () => null,
  outcome: () => null,
  Board: () => <p className="p-6 text-center font-display">Mirror Maze is being built.</p>,
  Thumbnail: ({ size = 80 }) => <div style={{ width: size, height: size }} />,
};
