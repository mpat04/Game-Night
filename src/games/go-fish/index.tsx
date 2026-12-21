import type { GameDefinition, Seat } from "../types";
import { INK, RED } from "../shared/cards/art";
import { Board } from "./Board";
import { botSeats, CARD_DROP_NOTE, seatOut } from "../shared/cards/seats";
import { apply, init, outcome, turnOf, type Move, type State } from "./logic";

export const goFish: GameDefinition<State, Move, Seat[]> = {
  id: "go-fish",
  name: "Go Fish",
  tagline: "\"Got any 7s?\" Ask, fish, and collect the most sets of four.",
  howTo: [
    "On your turn, pick a rank you hold and ask another player for it.",
    "If they have any, they hand them all over and you go again.",
    "If not: Go fish! Draw from the pond. Fish the rank you asked for and you go again.",
    "Four of a kind is a book and goes down on the table.",
    "When all 13 books are down, most books wins.",
  ],
  accent: "#4FB3BF",
  minutes: "5–10 min",
  players: { min: 1, max: 8 },
  settings: [
    {
      key: "bots",
      label: "Computer players",
      help: "Bots fill extra seats. Playing alone? One joins automatically.",
      options: [0, 1, 2, 3, 4, 5].map((v) => ({ value: v, label: v ? String(v) : "None" })),
      default: 0,
    },
    {
      key: "handSize",
      label: "Starting hand",
      options: [{ value: "auto", label: "Auto (7 for 2–3 players, else 5)" }, { value: 5, label: "5 cards" }, { value: 7, label: "7 cards" }],
      default: "auto",
    },
    {
      key: "wish",
      label: "Fish your wish",
      help: "Drawing the rank you just asked for earns another turn.",
      options: [{ value: true, label: "On" }, { value: false, label: "Off" }],
      default: true,
    },
  ],
  init,
  apply,
  outcome,
  extraSeats: botSeats,
  dropNote: CARD_DROP_NOTE,
  isOut: seatOut,
  turnOf,
  Board,
  Thumbnail,
};

function Thumbnail({ size = 80 }: { size?: number }) {
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden>
      <rect x="3" y="3" width="74" height="74" rx="10" fill="#d4f1ef" stroke={INK} strokeWidth="3" />
      <path d="M8 60 q8 -6 16 0 t16 0 t16 0 t16 0" fill="none" stroke="#4fb3bf" strokeWidth="3" strokeLinecap="round" />
      <g transform="rotate(-10 26 30)">
        <rect x="12" y="10" width="28" height="40" rx="4" fill="#fffdf8" stroke={INK} strokeWidth="2.5" />
        <text x="16" y="21" fontSize="9" fontWeight="800" fill={RED} fontFamily="system-ui">7</text>
        <text x="26" y="38" fontSize="15" textAnchor="middle" fill={RED}>♥</text>
      </g>
      <g>
        <ellipse cx="54" cy="42" rx="14" ry="9" fill="#f9a03f" stroke={INK} strokeWidth="2.5" />
        <path d="M66 42 l9 -7 v14 z" fill="#f9a03f" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
        <circle cx="47" cy="40" r="2" fill={INK} />
      </g>
    </svg>
  );
}
