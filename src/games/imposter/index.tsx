import type { BoardProps, GameDefinition, Seats } from "../types";
import { Board as ImposterBoard } from "./Board";
import { apply, init, outcome, turnOf, type Move, type State } from "./logic";
import { CATEGORIES, CATEGORY_IDS } from "./words";

// A fresh board per round, so inputs and peeks start over.
function Board(props: BoardProps<State, Move, Seats>) {
  return <ImposterBoard key={props.roundKey} {...props} />;
}

function Thumbnail({ size = 76 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 76 76" aria-hidden>
      <rect x="4" y="4" width="68" height="68" rx="12" fill="#fffdf8" stroke="#3d2c3e" strokeWidth="3" />
      <rect x="10" y="40" width="16" height="22" rx="4" fill="#7bd88f" stroke="#3d2c3e" strokeWidth="2" />
      <rect x="50" y="40" width="16" height="22" rx="4" fill="#4DABF7" stroke="#3d2c3e" strokeWidth="2" />
      <rect x="29" y="34" width="18" height="28" rx="5" fill="#f25f7a" stroke="#3d2c3e" strokeWidth="2.5" />
      <circle cx="18" cy="34" r="7" fill="#7bd88f" stroke="#3d2c3e" strokeWidth="2" />
      <circle cx="58" cy="34" r="7" fill="#4DABF7" stroke="#3d2c3e" strokeWidth="2" />
      <circle cx="38" cy="26" r="9" fill="#f25f7a" stroke="#3d2c3e" strokeWidth="2.5" />
      <path d="M31 25c2-2 5-2 6 0-1 2-4 2-6 0zM39 25c2-2 5-2 6 0-1 2-4 2-6 0z" fill="#3d2c3e" />
      <rect x="27" y="6" width="22" height="13" rx="6" fill="#ffe8a3" stroke="#3d2c3e" strokeWidth="2" />
      <text x="38" y="16.5" textAnchor="middle" fontSize="11" fontWeight="800" fill="#3d2c3e" fontFamily="sans-serif">?</text>
    </svg>
  );
}

export const imposter: GameDefinition<State, Move, Seats> = {
  id: "imposter",
  name: "Imposter",
  tagline: "Everyone knows the secret word… except one of you.",
  howTo: [
    "Everyone holds to peek at the secret word. One player is the imposter and doesn't get it.",
    "Take turns giving a short clue that proves you know the word, without giving it away.",
    "Then vote on who's faking it. A tie lets the imposter escape.",
    "Catch the imposter and they get one guess at the word to steal the win.",
  ],
  accent: "#B08CFF",
  minutes: "5–10 min",
  players: { min: 3, max: 8 },
  settings: [
    {
      key: "clues",
      label: "Clues",
      help: "Typed: clues go on screen for everyone (good for video calls). Out loud: say it at the table, then tap done.",
      options: [{ value: "typed", label: "Typed" }, { value: "spoken", label: "Out loud" }],
      default: "typed",
    },
    {
      key: "category",
      label: "Words",
      options: [
        { value: "mix", label: "Mix" },
        ...CATEGORY_IDS.map((id) => ({ value: id, label: CATEGORIES[id].label })),
      ],
      default: "mix",
    },
    {
      key: "imposterSees",
      label: "Imposter sees",
      help: "Similar word: the imposter gets a different word from the same category and doesn't know they're the imposter.",
      options: [
        { value: "nothing", label: "Nothing" },
        { value: "category", label: "The category" },
        { value: "decoy", label: "Similar word" },
      ],
      default: "category",
    },
    {
      key: "clueRounds",
      label: "Clues each",
      options: [{ value: 1, label: "1" }, { value: 2, label: "2" }, { value: 3, label: "3" }],
      default: 2,
    },
    {
      key: "lastGuess",
      label: "Caught imposter guesses",
      help: "When caught, the imposter picks the word from 8 options. Right guess steals the win. (Off in Similar word mode.)",
      options: [{ value: true, label: "On" }, { value: false, label: "Off" }],
      default: true,
    },
  ],
  init,
  apply,
  outcome,
  turnOf,
  Board,
  Thumbnail,
};
