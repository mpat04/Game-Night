import type { BoardProps, GameDefinition, Seats } from "../types";
import { Board as DeepDiveBoard } from "./Board";
import { apply, COUNTS, init, outcome, TIMERS, type Move, type State } from "./logic";
import { TOPIC_IDS, TOPICS } from "./prompts";

// A fresh board per round, so clocks start over.
function Board(props: BoardProps<State, Move, Seats>) {
  return <DeepDiveBoard key={props.roundKey} {...props} />;
}

function Thumbnail({ size = 76 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 76 76" aria-hidden>
      <defs>
        <clipPath id="dd-thumb"><rect x="3" y="3" width="70" height="70" rx="12" /></clipPath>
      </defs>
      <g clipPath="url(#dd-thumb)">
        <rect x="3" y="3" width="70" height="70" fill="#fff6ea" />
        <path d="M3 18q6-5 12 0t12 0 12 0 12 0 12 0 12 0v16H3z" fill="#a9defb" />
        <rect x="3" y="32" width="70" height="16" fill="#5fb4ee" />
        <rect x="3" y="48" width="70" height="26" fill="#3f63b8" />
        <path d="M3 68q10-6 22-2t24-1 24 1v10H3z" fill="#ffe0a8" />
      </g>
      <path d="M22 18v14M54 18v28" stroke="#3d2c3e" strokeWidth="2" strokeDasharray="3 3" />
      <g stroke="#3d2c3e" strokeWidth="2.5">
        <circle cx="22" cy="37" r="7" fill="#ff7a6b" />
        <circle cx="54" cy="54" r="9" fill="#ffd43b" />
        <rect x="17.5" y="34" width="9" height="5" rx="2.5" fill="#dbeeff" />
        <rect x="48" y="50" width="12" height="6.5" rx="3" fill="#dbeeff" />
      </g>
      <g fill="none" stroke="#fffdf8" strokeWidth="1.8">
        <circle cx="37" cy="44" r="2.4" /><circle cx="41" cy="36" r="1.6" /><circle cx="36" cy="29" r="1.2" />
      </g>
      <rect x="3" y="3" width="70" height="70" rx="12" fill="none" stroke="#3d2c3e" strokeWidth="3" />
    </svg>
  );
}

export const deepDive: GameDefinition<State, Move, Seats> = {
  id: "deep-dive",
  name: "Deep Dive",
  tagline: "Any right answer counts. The one nobody thinks of takes you deepest.",
  howTo: [
    "Everyone gets the same prompt, like \"Name a planet\", and types one answer.",
    "Rarer right answers score more: 10 points for the obvious one, up to 100 for the rarest.",
    "Same answer as someone else? You each get half.",
    "Not accepted? Try again until time runs out. No answer scores nothing.",
    "Your animal dives with every point. The deepest diver wins, and ties share the win.",
  ],
  accent: "#22B8CF",
  minutes: "3–6 min",
  players: { min: 2, max: 8 },
  settings: [
    {
      key: "topics",
      label: "Topics",
      help: "Tap to turn topics on or off.",
      many: true,
      options: TOPIC_IDS.map((id) => ({ value: id, label: TOPICS[id].label })),
      default: TOPIC_IDS.join(","),
    },
    {
      key: "count",
      label: "Prompts",
      options: COUNTS.map((n) => ({ value: n, label: String(n) })),
      default: 7,
    },
    {
      key: "timer",
      label: "Time to answer",
      options: TIMERS.map((n) => ({ value: n, label: `${n}s` })),
      default: 20,
    },
  ],
  init,
  apply,
  outcome,
  turnOf: () => null,
  dropNote: "The dive goes on without them.",
  Board,
  Thumbnail,
};
