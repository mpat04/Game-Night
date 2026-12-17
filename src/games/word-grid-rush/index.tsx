import type { BoardProps, GameDefinition, Seats } from "../types";
import { Board as GridBoard } from "./Board";
import { apply, init, outcome, type Move, type State } from "./logic";

// A fresh board per round, so the local clock and found words start over.
function Board(props: BoardProps<State, Move, Seats>) {
  return <GridBoard key={props.roundKey} {...props} />;
}

function Thumbnail({ size = 76 }: { size?: number }) {
  const letters = ["W", "O", "R", "D", "G", "R", "I", "D", "R", "U", "S", "H", "F", "U", "N", "!"];
  const lit = new Set([0, 5, 10, 15]);
  return (
    <svg width={size} height={size} viewBox="0 0 76 76" aria-hidden>
      <rect x="3" y="3" width="70" height="70" rx="12" fill="#e9d3b8" stroke="#3d2c3e" strokeWidth="3" />
      {letters.map((l, i) => {
        const x = 8 + (i % 4) * 15.5, y = 8 + Math.floor(i / 4) * 15.5;
        return (
          <g key={i}>
            <rect x={x} y={y} width="13" height="13" rx="3.5" fill={lit.has(i) ? "#ffe8a3" : "#fffdf8"} stroke="#3d2c3e" strokeWidth="1.8" />
            <text x={x + 6.5} y={y + 10} textAnchor="middle" fontSize="9" fontWeight="800" fontFamily="ui-rounded, system-ui, sans-serif" fill="#3d2c3e">{l}</text>
          </g>
        );
      })}
      <path d="M14.5 14.5L61 61" stroke="#f25f7a" strokeOpacity="0.6" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export const wordGridRush: GameDefinition<State, Move, Seats> = {
  id: "word-grid-rush",
  name: "Word Grid Rush",
  tagline: "Same letters for everyone. Find the most words before time runs out!",
  howTo: [
    "Everyone gets the same grid of letters and the same amount of time.",
    "Drag across touching tiles (sideways and diagonals too) to spell a word, then let go. Each tile once per word.",
    "You can also tap letters and press Submit, or just type on a keyboard and press Enter.",
    "Longer words score more: 3–4 letters 1 point, 5 = 2, 6 = 3, 7 = 5, 8 or more = 11.",
    "Your words stay secret until time is up. Then everyone's lists are compared.",
    "Playing solo? Chase your personal best for each grid size and time.",
  ],
  accent: "#FFA94D",
  minutes: "2–4 min",
  players: { min: 1, max: 8 },
  settings: [
    {
      key: "size",
      label: "Grid size",
      help: "Bigger grids hide more (and longer) words.",
      options: [{ value: 4, label: "4×4" }, { value: 5, label: "5×5" }, { value: 6, label: "6×6" }],
      default: 5,
    },
    {
      key: "time",
      label: "Time",
      options: [{ value: 60, label: "60s" }, { value: 90, label: "90s" }, { value: 120, label: "2 min" }, { value: 180, label: "3 min" }],
      default: 90,
    },
    {
      key: "minLen",
      label: "Shortest word",
      options: [{ value: 3, label: "3 letters" }, { value: 4, label: "4 letters" }],
      default: 3,
    },
    {
      key: "shared",
      label: "Shared words",
      help: "Score zero: a word two or more players found scores nothing, so hunt for the unusual ones.",
      options: [{ value: "count", label: "Count" }, { value: "zero", label: "Score zero" }],
      default: "zero",
    },
  ],
  init,
  apply,
  outcome,
  turnOf: () => null,
  Board,
  Thumbnail,
};
