import type { BoardProps, GameDefinition, Seats } from "../types";
import { Board as TriviaBoard } from "./Board";
import { apply, COUNTS, init, outcome, TIMERS, type Move, type State } from "./logic";
import { CATEGORIES, CATEGORY_IDS } from "./questions";

// A fresh board per round, so clocks start over.
function Board(props: BoardProps<State, Move, Seats>) {
  return <TriviaBoard key={props.roundKey} {...props} />;
}

function Thumbnail({ size = 76 }: { size?: number }) {
  const rows = [
    { y: 37, fill: "#fffdf8", w: 30 },
    { y: 49, fill: "#7be0b8", w: 36 },
    { y: 61, fill: "#fffdf8", w: 24 },
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 76 76" aria-hidden>
      <rect x="3" y="3" width="70" height="70" rx="12" fill="#dbeeff" stroke="#3d2c3e" strokeWidth="3" />
      <rect x="10" y="9" width="56" height="23" rx="6" fill="#ffe8a3" stroke="#3d2c3e" strokeWidth="2.5" />
      <path d="M33 17.5c0-6 10-6 10-.5 0 3.5-5 3.5-5 7" fill="none" stroke="#3d2c3e" strokeWidth="3" strokeLinecap="round" />
      <circle cx="38" cy="28" r="1.9" fill="#3d2c3e" />
      {rows.map((r) => (
        <g key={r.y}>
          <rect x="10" y={r.y} width="56" height="9" rx="4" fill={r.fill} stroke="#3d2c3e" strokeWidth="2" />
          <circle cx="16" cy={r.y + 4.5} r="2" fill="#f25f7a" />
          <path d={`M22 ${r.y + 4.5}h${r.w}`} stroke="#3d2c3e" strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      ))}
    </svg>
  );
}

export const triviaShowdown: GameDefinition<State, Move, Seats> = {
  id: "trivia-showdown",
  name: "Trivia Showdown",
  tagline: "Know it? Tap it fast. Quicker right answers score more.",
  howTo: [
    "First you see the category and how hard it is. Then the question pops up with four choices.",
    "Everyone answers at once. You get one pick, and nobody sees it until the reveal.",
    "A right answer scores 1,000 points if you're instant, sliding down to 500 at the buzzer.",
    "Wrong or no answer scores nothing, so a guess never costs you.",
    "Most points at the end wins. Playing solo? Chase your best score.",
  ],
  accent: "#4DABF7",
  minutes: "3–6 min",
  players: { min: 1, max: 8 },
  settings: [
    {
      key: "categories",
      label: "Categories",
      help: "Tap to turn categories on or off.",
      many: true,
      options: CATEGORY_IDS.map((id) => ({ value: id, label: CATEGORIES[id].label })),
      default: CATEGORY_IDS.join(","),
    },
    {
      key: "level",
      label: "Difficulty",
      help: "Mixed starts easy and gets harder.",
      options: [
        { value: "mixed", label: "Mixed" },
        { value: "easy", label: "Easy" },
        { value: "medium", label: "Medium" },
        { value: "hard", label: "Hard" },
      ],
      default: "mixed",
    },
    {
      key: "count",
      label: "Questions",
      options: COUNTS.map((n) => ({ value: n, label: String(n) })),
      default: 10,
    },
    {
      key: "timer",
      label: "Time to answer",
      options: TIMERS.map((n) => ({ value: n, label: `${n}s` })),
      default: 15,
    },
  ],
  init,
  apply,
  outcome,
  turnOf: () => null,
  dropNote: "The quiz goes on without them.",
  Board,
  Thumbnail,
};
