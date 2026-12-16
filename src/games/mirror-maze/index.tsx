import type { BoardProps, GameDefinition, Seats } from "../types";
import { Board as MazeBoard } from "./Board";
import { apply, init, outcome, type Move, type State } from "./logic";

// A fresh board per round, so the local clock and position start over.
function Board(props: BoardProps<State, Move, Seats>) {
  return <MazeBoard key={props.roundKey} {...props} />;
}

function Thumbnail({ size = 76 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 76 76" aria-hidden>
      <rect x="4" y="4" width="68" height="68" rx="12" fill="#fffdf8" stroke="#3d2c3e" strokeWidth="3" />
      <rect x="52" y="52" width="14" height="14" rx="4" fill="#ffe8a3" />
      <rect x="10" y="10" width="14" height="14" rx="4" fill="#d8f5e9" />
      <path
        d="M26 10v28M10 40h16M40 24v28M26 52h14M40 24h14M54 10v28M54 38h12M26 66V54M54 52v14"
        stroke="#3d2c3e" strokeWidth="3.5" strokeLinecap="round" fill="none"
      />
      <path d="M55 64V54" stroke="#3d2c3e" strokeWidth="2" strokeLinecap="round" />
      <path d="M55 54.5l8 2.5-8 3z" fill="#f25f7a" stroke="#3d2c3e" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="17" cy="17" r="5" fill="#FF7A6B" stroke="#3d2c3e" strokeWidth="2" />
      <circle cx="33" cy="45" r="5" fill="#4DABF7" stroke="#3d2c3e" strokeWidth="2" />
    </svg>
  );
}

export const mirrorMaze: GameDefinition<State, Move, Seats> = {
  id: "mirror-maze",
  name: "Mirror Maze",
  tagline: "Same maze, same start. Race up to 8 friends to the flag!",
  howTo: [
    "Up to 8 racers get the very same maze and start in the green corner. Alone, it's a time trial against your best.",
    "First one to reach the flag wins.",
    "Drag your creature along the paths with a finger or the mouse.",
    "Or tap an arrow (or arrow key / WASD) to run to the next fork. Hold it to keep going.",
    "By default you can't see each other, so trust your own route.",
  ],
  accent: "#B197FC",
  minutes: "1–4 min",
  players: { min: 1, max: 8 },
  settings: [
    {
      key: "difficulty",
      label: "Difficulty",
      help: "Easy is a small maze with loops. Hard is big, winding and full of dead ends.",
      options: [
        { value: "easy", label: "Easy" },
        { value: "medium", label: "Medium" },
        { value: "hard", label: "Hard" },
      ],
      default: "medium",
    },
    {
      key: "showOpponent",
      label: "Show other racers",
      help: "Off: you only see yourself. Spectators always see everyone.",
      options: [{ value: false, label: "Off" }, { value: true, label: "On" }],
      default: false,
    },
    {
      key: "fog",
      label: "Fog",
      help: "Only see a few cells around you. The flag always shines through.",
      options: [{ value: false, label: "Off" }, { value: true, label: "On" }],
      default: false,
    },
    {
      key: "timeLimit",
      label: "Time limit",
      help: "When time runs out, whoever is fewest steps from the flag wins.",
      options: [{ value: 0, label: "None" }, { value: 120, label: "2 min" }, { value: 240, label: "4 min" }],
      default: 0,
    },
  ],
  init,
  apply,
  outcome,
  turnOf: () => null,
  Board,
  Thumbnail,
};
