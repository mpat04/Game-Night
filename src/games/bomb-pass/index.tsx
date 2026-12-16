import type { BoardProps, GameDefinition, Seats } from "../types";
import { Board as BombBoard } from "./Board";
import { apply, init, outcome, turnOf, type Move, type State } from "./logic";

// A fresh board per round, so local clocks and inputs start over.
function Board(props: BoardProps<State, Move, Seats>) {
  return <BombBoard key={props.roundKey} {...props} />;
}

function Thumbnail({ size = 76 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 76 76" aria-hidden>
      <rect x="4" y="4" width="68" height="68" rx="12" fill="#fffdf8" stroke="#3d2c3e" strokeWidth="3" />
      <circle cx="38" cy="40" r="24" fill="none" stroke="#ead9c6" strokeWidth="3" strokeDasharray="5 5" />
      <circle cx="38" cy="14" r="6" fill="#FF7A6B" stroke="#3d2c3e" strokeWidth="2" />
      <circle cx="16" cy="54" r="6" fill="#4DABF7" stroke="#3d2c3e" strokeWidth="2" />
      <circle cx="60" cy="54" r="6" fill="#7bd88f" stroke="#3d2c3e" strokeWidth="2" />
      <path d="M44 32c2-5 6-6 9-3" stroke="#3d2c3e" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <rect x="40" y="30" width="7" height="5" rx="1.5" transform="rotate(35 43 32)" fill="#7a6676" stroke="#3d2c3e" strokeWidth="2" />
      <circle cx="37" cy="43" r="11" fill="#3d2c3e" />
      <circle cx="33" cy="39" r="3" fill="#fffdf8" opacity=".55" />
      <path d="M55 25l1.3-3.4.9 3.5 2.9-.9-2.2 2.6 2.6 2-3.4.2-.5 3.4-1.6-3-3 1.3 1.7-2.9-2.7-2z" fill="#ffb238" stroke="#3d2c3e" strokeWidth="1" strokeLinejoin="round" />
    </svg>
  );
}

export const bombPass: GameDefinition<State, Move, Seats> = {
  id: "bomb-pass",
  name: "Bomb Pass",
  tagline: "Answer fast and pass the ticking bomb along!",
  howTo: [
    "One player holds a ticking bomb. Answer the prompt to pass it on.",
    "Prompts are a quick sum, or a word that contains some letters (like ER in water).",
    "The fuse is secret and keeps burning between passes. Wrong answers only cost time.",
    "If it blows up in your hands you lose a life. Last one standing wins!",
  ],
  accent: "#FF9F68",
  minutes: "3–8 min",
  players: { min: 3, max: 8 },
  settings: [
    {
      key: "fuse",
      label: "Fuse",
      help: "Each bomb gets a random fuse in this range: Short 8–18s, Medium 14–30s, Long 22–45s.",
      options: [
        { value: "short", label: "Short" },
        { value: "medium", label: "Medium" },
        { value: "long", label: "Long" },
      ],
      default: "medium",
    },
    {
      key: "prompts",
      label: "Prompts",
      help: "Letters: type a word with the letters shown. Math: solve a quick sum.",
      options: [
        { value: "letters", label: "Letters" },
        { value: "math", label: "Math" },
        { value: "mix", label: "Mix" },
      ],
      default: "mix",
    },
    {
      key: "lives",
      label: "Lives",
      options: [{ value: 1, label: "1" }, { value: 2, label: "2" }, { value: 3, label: "3" }],
      default: 2,
    },
    {
      key: "passMode",
      label: "Pass to",
      help: "Holder picks: after a right answer, tap who gets it. The fuse keeps burning while you choose!",
      options: [{ value: "next", label: "Next player" }, { value: "pick", label: "Holder picks" }],
      default: "next",
    },
    {
      key: "showFuse",
      label: "Show fuse",
      help: "Hidden: nobody knows when it blows, the bomb just ticks faster. Visible: everyone sees a fuse bar.",
      options: [{ value: false, label: "Hidden" }, { value: true, label: "Visible" }],
      default: false,
    },
  ],
  init,
  apply,
  outcome,
  turnOf,
  Board,
  Thumbnail,
};
