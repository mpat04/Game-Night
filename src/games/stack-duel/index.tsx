import type { GameDefinition, Seats } from "../types";
import { Board } from "./Board";
import { applyMove, initState, outcomeOf, turnOfState, type Move, type State } from "./logic";

function Thumbnail({ size = 80 }: { size?: number }) {
  const ink = "#3d2c3e";
  const blk = (x: number, y: number, w: number, fill: string) => (
    <g>
      <rect x={x} y={y} width={w} height={10} rx={2.5} fill={fill} stroke={ink} strokeWidth={2.5} />
      <rect x={x + 2.5} y={y + 2} width={w - 5} height={2} rx={1} fill="#fff" opacity={0.5} />
    </g>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 80 80" aria-hidden>
      <rect x={1.5} y={1.5} width={77} height={77} rx={14} fill="#dbeeff" />
      <line x1={4} x2={76} y1={9} y2={9} stroke={ink} strokeWidth={3} />
      <rect x={45} y={5.5} width={10} height={7} rx={2} fill="#FCC419" stroke={ink} strokeWidth={2.5} />
      <line x1={50} x2={50} y1={12} y2={18} stroke={ink} strokeWidth={2} />
      {blk(40, 18, 20, "#4DABF7")}
      <rect x={4} y={70} width={72} height={7} fill="#94D82D" stroke={ink} strokeWidth={2.5} />
      <rect x={22} y={61} width={32} height={9} rx={2.5} fill="#B08262" stroke={ink} strokeWidth={2.5} />
      {blk(24, 51, 26, "#FF7A6B")}
      {blk(30, 41, 22, "#4DABF7")}
      {blk(26, 31, 24, "#FF7A6B")}
    </svg>
  );
}

export const stackDuel: GameDefinition<State, Move, Seats> = {
  id: "stack-duel",
  name: "Stack Duel",
  tagline: "Take turns stacking. Don't be the one who topples it. Or climb solo.",
  howTo: [
    "A crane swings the next block over the shared tower.",
    "On your turn, tap (or press Space, Enter or ↓) to drop it.",
    "Every block's load must balance on the block below it.",
    "Turns go around the table. Miss the top or tip the tower and you lose.",
    "With 3 or more players, whoever placed the last safe block wins.",
    "Alone, it's a climb: see how high you can build before it falls.",
    "It starts easy: wide blocks and a slow, short swing. As the tower grows, blocks shrink and the crane speeds up.",
  ],
  accent: "#FFA94D",
  minutes: "3 min",
  players: { min: 1, max: 8 },
  settings: [
    {
      key: "speed", label: "Crane speed", default: "normal",
      help: "Every speed starts slower and speeds up as the tower grows.",
      options: [{ value: "slow", label: "Slow" }, { value: "normal", label: "Normal" }, { value: "fast", label: "Fast" }],
    },
    {
      key: "blocks", label: "Blocks", default: "mixed",
      help: "Even: same width for everyone, shrinking steadily. Mixed: random widths that also shrink as you go.",
      options: [{ value: "even", label: "Even" }, { value: "mixed", label: "Mixed" }],
    },
    {
      key: "wind", label: "Wind", default: false,
      help: "A new gust each turn nudges the balance point. Gusts start gentle and grow stronger.",
      options: [{ value: false, label: "Off" }, { value: true, label: "On" }],
    },
    {
      key: "timer", label: "Turn timer", default: 0,
      help: "When time runs out the block drops wherever the crane is.",
      options: [{ value: 0, label: "Off" }, { value: 5, label: "5s" }, { value: 10, label: "10s" }],
    },
  ],
  init: initState,
  apply: applyMove,
  outcome: outcomeOf,
  turnOf: turnOfState,
  Board,
  Thumbnail,
};
