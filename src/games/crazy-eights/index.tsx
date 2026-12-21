import type { GameDefinition, Seat } from "../types";
import { INK, RED } from "../shared/cards/art";
import { Board } from "./Board";
import { botSeats, CARD_DROP_NOTE, seatOut } from "../shared/cards/seats";
import { apply, init, outcome, turnOf, type Move, type State } from "./logic";

const BOT_OPTIONS = [0, 1, 2, 3, 4, 5].map((v) => ({ value: v, label: v ? String(v) : "None" }));

export const crazyEights: GameDefinition<State, Move, Seat[]> = {
  id: "crazy-eights",
  name: "Crazy Eights",
  tagline: "Match the suit or the number. Eights are wild. First to empty their hand wins.",
  howTo: [
    "Play a card that matches the pile's suit or number. Can't? Draw.",
    "8s are wild: play one any time and pick the suit everyone must follow.",
    "Action cards (if on): 2 makes the next player draw two, J skips them, A reverses the direction.",
    "Down to one card? Hit \"Last card!\" before someone catches you, or draw two.",
    "First player with no cards left wins.",
  ],
  accent: "#5FB7F2",
  minutes: "5–10 min",
  players: { min: 1, max: 8 },
  settings: [
    {
      key: "bots",
      label: "Computer players",
      help: "Bots fill extra seats. Playing alone? One joins automatically.",
      options: BOT_OPTIONS,
      default: 0,
    },
    {
      key: "actions",
      label: "Rules",
      options: [
        { value: "party", label: "Party: 2 draw two · J skip · A reverse · 8 wild" },
        { value: "classic", label: "Classic: only 8s are special" },
      ],
      default: "party",
    },
    {
      key: "stack",
      label: "Stack 2s",
      help: "Answer a 2 with a 2 and the next player draws four, and so on.",
      options: [{ value: true, label: "On" }, { value: false, label: "Off" }],
      default: true,
    },
    {
      key: "draw",
      label: "When you can't play",
      options: [
        { value: "one", label: "Draw one, then play it or pass" },
        { value: "until", label: "Keep drawing until you can play" },
      ],
      default: "one",
    },
    {
      key: "lastCard",
      label: "\"Last card!\" call",
      help: "Forget to say it and anyone can catch you for two cards.",
      options: [{ value: true, label: "On" }, { value: false, label: "Off" }],
      default: true,
    },
    {
      key: "handSize",
      label: "Starting hand",
      options: [{ value: "auto", label: "Auto (7 for two players, else 5)" }, { value: 5, label: "5 cards" }, { value: 7, label: "7 cards" }],
      default: "auto",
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
  const card = (x: number, y: number, rot: number, rank: string, sym: string, red: boolean) => (
    <g transform={`rotate(${rot} ${x + 14} ${y + 20})`}>
      <rect x={x} y={y} width="28" height="40" rx="4" fill="#fffdf8" stroke={INK} strokeWidth="2.5" />
      <text x={x + 4} y={y + 11} fontSize="9" fontWeight="800" fill={red ? RED : INK} fontFamily="system-ui">{rank}</text>
      <text x={x + 14} y={y + 29} fontSize="15" textAnchor="middle" fill={red ? RED : INK}>{sym}</text>
    </g>
  );
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden>
      <rect x="3" y="3" width="74" height="74" rx="10" fill="#dceefc" stroke={INK} strokeWidth="3" />
      {card(8, 22, -14, "7", "♣", false)}
      {card(26, 16, 0, "8", "♥", true)}
      {card(44, 22, 14, "8", "♠", false)}
      <circle cx="61" cy="15" r="9" fill="#ffe8a3" stroke={INK} strokeWidth="2.5" />
      <text x="61" y="19.5" fontSize="12" fontWeight="900" textAnchor="middle" fill={INK} fontFamily="system-ui">8</text>
    </svg>
  );
}
