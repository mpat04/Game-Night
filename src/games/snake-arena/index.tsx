import type { BoardProps, GameDefinition, Seats } from "../types";
import { Board as ArenaBoard } from "./Board";
import { apply, botSeatsOf, init, outcome, type Move, type State } from "./logic";

// A fresh board per round, so the simulation and clocks start over.
function Board(props: BoardProps<State, Move, Seats>) {
  return <ArenaBoard key={props.roundKey} {...props} />;
}

function Thumbnail({ size = 76 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 76 76" aria-hidden>
      <rect x="4" y="4" width="68" height="68" rx="12" fill="#fffdf8" stroke="#3d2c3e" strokeWidth="3" />
      <path d="M16 58V40h18V22h26" fill="none" stroke="#3d2c3e" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16 58V40h18V22h26" fill="none" stroke="#38D9A9" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="60" cy="22" r="6.5" fill="#38D9A9" stroke="#3d2c3e" strokeWidth="2.5" />
      <circle cx="62" cy="19.5" r="1.8" fill="#3d2c3e" />
      <circle cx="62" cy="24.5" r="1.8" fill="#3d2c3e" />
      <path d="M60 58h-8" fill="none" stroke="#3d2c3e" strokeWidth="9" strokeLinecap="round" />
      <path d="M60 58h-8" fill="none" stroke="#FFA94D" strokeWidth="5" strokeLinecap="round" />
      <circle cx="47" cy="58" r="5" fill="#FFA94D" stroke="#3d2c3e" strokeWidth="2.5" />
      <circle cx="52" cy="42" r="4.5" fill="#f25f7a" stroke="#3d2c3e" strokeWidth="2" />
      <ellipse cx="55" cy="37" rx="2.6" ry="1.4" fill="#94D82D" stroke="#3d2c3e" strokeWidth="1.2" />
    </svg>
  );
}

export const snakeArena: GameDefinition<State, Move, Seats> = {
  id: "snake-arena",
  name: "Snake Arena",
  tagline: "Everyone's a snake. Eat berries, grow long, don't crash!",
  howTo: [
    "Steer your snake around the shared arena. It never stops moving.",
    "Eat berries to grow one longer.",
    "Bump into a wall, any snake (even yourself) or another head and you're out.",
    "Last snake slithering wins. If time runs out, the longest snake wins.",
    "Bots (square eyes, little antenna) can join in. Playing alone? Grow as long as you can, or try to outlast the bots.",
    "Keys: arrows or WASD. Phone: swipe on the arena or use the big pad.",
  ],
  accent: "#38D9A9",
  minutes: "2–3 min",
  players: { min: 1, max: 8 },
  settings: [
    {
      key: "speed",
      label: "Speed",
      help: "How many steps the snakes take each second.",
      options: [{ value: "slow", label: "Slow" }, { value: "normal", label: "Normal" }, { value: "fast", label: "Fast" }],
      default: "normal",
    },
    {
      key: "arena",
      label: "Arena",
      help: "Small is cozy (and crowded), Large leaves room to roam.",
      options: [{ value: "small", label: "Small" }, { value: "medium", label: "Medium" }, { value: "large", label: "Large" }],
      default: "medium",
    },
    {
      key: "walls",
      label: "Walls",
      help: "Wrap around: leave one side, come back on the other.",
      options: [{ value: "solid", label: "Solid" }, { value: "wrap", label: "Wrap around" }],
      default: "solid",
    },
    {
      key: "food",
      label: "Berries",
      options: [{ value: "some", label: "Some" }, { value: "lots", label: "Lots" }],
      default: "some",
    },
    {
      key: "timeLimit",
      label: "Time limit",
      help: "When time runs out, the longest snake still going wins.",
      options: [{ value: 120, label: "2 min" }, { value: 180, label: "3 min" }, { value: 0, label: "None" }],
      default: 180,
    },
    {
      key: "bots",
      label: "Bots",
      help: "Computer snakes that join the round. Never more than 8 snakes in all.",
      options: [{ value: 0, label: "None" }, { value: 1, label: "1" }, { value: 2, label: "2" }, { value: 3, label: "3" }],
      default: 0,
    },
  ],
  init,
  apply,
  outcome,
  extraSeats: botSeatsOf,
  turnOf: () => null,
  Board,
  Thumbnail,
};
