import type { GameDefinition } from "../types";
import { TicTacTwistBoard } from "./Board";
import { botSeats } from "../shared/cards/seats";
import { applyMove, initState, type Move, type SeatIdx, type State } from "./logic";

const INK = "#3d2c3e";

function Thumbnail({ size = 80 }: { size?: number }) {
  // A 3x3 tray of mini-boards: one claimed by coral X, one by sky O, a glowing target board.
  const cell = 22;
  const x = (cx: number, cy: number, r: number, c: string, w = 3) => (
    <g strokeLinecap="round">
      <path d={`M${cx - r} ${cy - r}L${cx + r} ${cy + r}M${cx + r} ${cy - r}L${cx - r} ${cy + r}`} stroke={INK} strokeWidth={w + 2.5} />
      <path d={`M${cx - r} ${cy - r}L${cx + r} ${cy + r}M${cx + r} ${cy - r}L${cx - r} ${cy + r}`} stroke={c} strokeWidth={w} />
    </g>
  );
  const o = (cx: number, cy: number, r: number, c: string, w = 3) => (
    <g fill="none">
      <circle cx={cx} cy={cy} r={r} stroke={INK} strokeWidth={w + 2.5} />
      <circle cx={cx} cy={cy} r={r} stroke={c} strokeWidth={w} />
    </g>
  );
  const fills = ["#ffd0c9", "#fffdf8", "#fffdf8", "#fffdf8", "#ffe8a3", "#fffdf8", "#fffdf8", "#fffdf8", "#cfe7fd"];
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden>
      <rect x="3" y="3" width="74" height="74" rx="10" fill="#e9d3b8" stroke={INK} strokeWidth="3" />
      {fills.map((f, i) => {
        const bx = 7 + (i % 3) * (cell + 1.5);
        const by = 7 + Math.floor(i / 3) * (cell + 1.5);
        return <rect key={i} x={bx} y={by} width={cell - 2} height={cell - 2} rx="4" fill={f} stroke={INK} strokeWidth={i === 4 ? 2.5 : 1.8} />;
      })}
      {x(17, 17, 6, "#FF7A6B", 3.5)}
      {o(63, 63, 6.5, "#4DABF7", 3.5)}
      {x(35.5, 35.5, 3.2, "#FF7A6B", 2.2)}
      {o(44.5, 44.5, 3.4, "#4DABF7", 2.2)}
    </svg>
  );
}

export const ticTacTwist: GameDefinition<State, Move> = {
  id: "tic-tac-twist",
  name: "Tic-Tac-Twist",
  tagline: "Tic-tac-toe of tic-tac-toes. Every move picks your rival's next board.",
  howTo: [
    "Nine little boards make one big board.",
    "Win a little board to claim it. Claim three in a row to win.",
    "The cell you pick sends your opponent to that same board.",
    "Sent to a finished board? They may play in any open one.",
    "Playing alone? You take on the computer.",
  ],
  accent: "#4DABF7",
  minutes: "5–10 min",
  players: { min: 1, max: 2 },
  settings: [
    {
      key: "timer",
      label: "Turn timer",
      help: "When time runs out, a random move is played.",
      options: [
        { value: 0, label: "Off" },
        { value: 15, label: "15s" },
        { value: 30, label: "30s" },
        { value: 60, label: "60s" },
      ],
      default: 0,
    },
    {
      key: "winRule",
      label: "Win by",
      help: "Most boards: play until every board is decided; most claimed boards wins.",
      options: [
        { value: "line", label: "Three in a row" },
        { value: "most", label: "Most boards" },
      ],
      default: "line",
    },
    {
      key: "firstMove",
      label: "First move",
      options: [
        { value: "any", label: "Anywhere" },
        { value: "center", label: "Center board" },
      ],
      default: "any",
    },
    {
      key: "bot",
      label: "Computer",
      help: "Only when you play solo.",
      options: [
        { value: "easy", label: "Easy" },
        { value: "sharp", label: "Sharp" },
      ],
      default: "easy",
    },
  ],
  init: (ctx) =>
    initState({
      players: ctx.players,
      seed: ctx.seed,
      first: ctx.first as SeatIdx,
      rule: ctx.settings.winRule === "most" ? "most" : "line",
      center: ctx.settings.firstMove === "center",
    }),
  apply: applyMove,
  outcome: (s) => (s.result ? { winner: s.result.winner === null ? null : s.players[s.result.winner], reason: s.result.reason } : null),
  turnOf: (s) => (s.result ? null : s.players[s.turn]),
  extraSeats: botSeats,
  Board: TicTacTwistBoard,
  Thumbnail,
};
