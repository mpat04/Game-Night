import type { GameDefinition, Seat } from "../types";
import { INK, RED } from "../shared/cards/art";
import { Board } from "./Board";
import { botSeats, CARD_DROP_NOTE, seatOut } from "../shared/cards/seats";
import { apply, init, outcome, type Move, type State } from "./logic";

export const spoons: GameDefinition<State, Move, Seat[]> = {
  id: "spoons",
  name: "Spoons",
  tagline: "Pass cards fast, collect four of a kind, and don't be the one without a spoon.",
  howTo: [
    "Everyone passes at once. A new card arrives from your left: keep it by swapping out one of yours, or pass it on.",
    "Get four of a kind and quietly grab a spoon.",
    "Nobody is told when a spoon goes, so keep an eye on the table. Once one is missing, anyone can grab. There's one spoon fewer than players.",
    "Left without a spoon? Knockout: you're out. Letters: you get a letter of S-P-O-O-N.",
    "Last player standing wins.",
  ],
  accent: "#F2B33D",
  minutes: "5–10 min",
  players: { min: 1, max: 8 },
  settings: [
    {
      key: "bots",
      label: "Computer players",
      help: "Spoons needs three at the table; bots fill in if you're short.",
      options: [0, 1, 2, 3, 4, 5, 6].map((v) => ({ value: v, label: v ? String(v) : "None" })),
      default: 0,
    },
    {
      key: "mode",
      label: "Losing a hand",
      options: [
        { value: "knockout", label: "Knockout: you're out, one spoon fewer next hand" },
        { value: "letters", label: "Letters: spell S-P-O-O-N and you're out" },
        { value: "one", label: "One hand only" },
      ],
      default: "knockout",
    },
    {
      key: "botSpeed",
      label: "Bot speed",
      options: [{ value: 2200, label: "Relaxed" }, { value: 1400, label: "Normal" }, { value: 800, label: "Quick" }],
      default: 1400,
    },
  ],
  init,
  apply,
  outcome,
  extraSeats: botSeats,
  dropNote: CARD_DROP_NOTE,
  isOut: seatOut,
  Board,
  Thumbnail,
};

function Thumbnail({ size = 80 }: { size?: number }) {
  const spoon = (x: number, rot: number, key: string) => (
    <g key={key} transform={`rotate(${rot} ${x} 40)`}>
      <ellipse cx={x} cy="22" rx="7" ry="10" fill="#e9eef5" stroke={INK} strokeWidth="2.5" />
      <rect x={x - 2.5} y="31" width="5" height="32" rx="2.5" fill="#e9eef5" stroke={INK} strokeWidth="2.5" />
    </g>
  );
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden>
      <rect x="3" y="3" width="74" height="74" rx="10" fill="#fff1c9" stroke={INK} strokeWidth="3" />
      {spoon(24, -14, "a")}
      {spoon(40, 0, "b")}
      {spoon(56, 14, "c")}
      <g transform="rotate(8 58 60)">
        <rect x="46" y="46" width="22" height="30" rx="3.5" fill="#fffdf8" stroke={INK} strokeWidth="2.5" />
        <text x="51" y="56" fontSize="8" fontWeight="800" fill={RED} fontFamily="system-ui">Q</text>
        <text x="57" y="69" fontSize="11" textAnchor="middle" fill={RED}>♦</text>
      </g>
    </svg>
  );
}
