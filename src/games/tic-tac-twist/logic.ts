// Pure rules for Tic-Tac-Twist (ultimate tic-tac-toe). No React, no randomness outside the seed.
import { makeRng } from "../rng";
import { isBot } from "../shared/cards/seats";

export type SeatIdx = 0 | 1;
/** Status of a mini-board: owned by a seat, "dead" (full, nobody won), or still open (null). */
export type BoardStatus = SeatIdx | "dead" | null;
export type WinRule = "line" | "most";

export type Result = { winner: SeatIdx | null; reason: string; line: number[] | null };

export type State = {
  players: [string, string];
  seed: number;
  rule: WinRule;
  /** Seat that plays X (the one who moved first). */
  xSeat: SeatIdx;
  /** 81 cells, index = board * 9 + cell. */
  cells: (SeatIdx | null)[];
  boards: BoardStatus[];
  /** The winning line inside each claimed mini-board (for drawing). */
  boardLines: (number[] | null)[];
  turn: SeatIdx;
  /** Number of moves made so far; moves carry it so stale/duplicate ones are rejected. */
  moveNo: number;
  /** Board the active player must play in, or null for any open board. */
  forced: number | null;
  last: { board: number; cell: number; by: SeatIdx; auto: boolean } | null;
  result: Result | null;
};

export type Move =
  | { t: "play"; turn: number; board: number; cell: number }
  /** Turn timer ran out: a seeded random legal cell is played for the active player. */
  | { t: "timeout"; turn: number }
  /** Solo play: the human's device plays the computer's move. */
  | { t: "bot"; turn: number; board: number; cell: number };

export type BotLevel = "easy" | "sharp";

export const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

export function initState(o: { players: string[]; seed: number; first: SeatIdx; rule: WinRule; center: boolean }): State {
  // Solo: the computer takes the second seat, and the seed decides who opens.
  const solo = o.players.length < 2;
  const players: [string, string] = solo ? [o.players[0], "bot:1"] : [o.players[0], o.players[1]];
  const first: SeatIdx = solo ? (makeRng(o.seed ^ 0x51f0).int(2) as SeatIdx) : o.first;
  return {
    players,
    seed: o.seed,
    rule: o.rule,
    xSeat: first,
    cells: Array(81).fill(null),
    boards: Array(9).fill(null),
    boardLines: Array(9).fill(null),
    turn: first,
    moveNo: 0,
    forced: o.center ? 4 : null,
    last: null,
    result: null,
  };
}

/** Boards the active player may play in right now. */
export function playableBoards(s: State): number[] {
  if (s.result) return [];
  if (s.forced !== null && s.boards[s.forced] === null) return [s.forced];
  return s.boards.map((b, i) => (b === null ? i : -1)).filter((i) => i >= 0);
}

export function legalCells(s: State): { board: number; cell: number }[] {
  const out: { board: number; cell: number }[] = [];
  for (const b of playableBoards(s))
    for (let c = 0; c < 9; c++) if (s.cells[b * 9 + c] === null) out.push({ board: b, cell: c });
  return out;
}

function lineOf(get: (i: number) => unknown, who: unknown): number[] | null {
  for (const l of LINES) if (l.every((i) => get(i) === who)) return l;
  return null;
}

function finish(s: State): Result | null {
  const { boards } = s;
  const counts = [0, 1].map((p) => boards.filter((b) => b === p).length);
  const open = boards.filter((b) => b === null).length;
  if (s.rule === "line") {
    for (const p of [0, 1] as SeatIdx[]) {
      const line = lineOf((i) => boards[i], p);
      if (line) return { winner: p, reason: "Three boards in a row!", line };
    }
    // Draw as soon as neither player can still complete a line.
    const possible = LINES.some((l) =>
      ([0, 1] as SeatIdx[]).some((p) => l.every((i) => boards[i] === null || boards[i] === p)),
    );
    if (!possible || open === 0) return { winner: null, reason: "No line of three is possible any more.", line: null };
    return null;
  }
  // "Most boards": over once every board is decided, or once the lead can't be caught.
  const [a, b] = counts;
  if (open === 0 || a > b + open || b > a + open) {
    const winner: SeatIdx | null = a > b ? 0 : b > a ? 1 : null;
    const hi = Math.max(a, b), lo = Math.min(a, b);
    const reason = winner === null
      ? `Tied on boards, ${a}–${b}.`
      : open === 0 ? `${hi} boards to ${lo}.` : `${hi} boards to ${lo}, the lead can't be caught.`;
    return { winner, reason, line: null };
  }
  return null;
}

function place(s: State, board: number, cell: number, auto: boolean): State | null {
  if (!Number.isInteger(board) || !Number.isInteger(cell) || board < 0 || board > 8 || cell < 0 || cell > 8) return null;
  if (!playableBoards(s).includes(board)) return null;
  const idx = board * 9 + cell;
  if (s.cells[idx] !== null) return null;
  const p = s.turn;
  const cells = s.cells.slice();
  cells[idx] = p;
  const boards = s.boards.slice();
  const boardLines = s.boardLines.slice();
  const won = lineOf((i) => cells[board * 9 + i], p);
  if (won) { boards[board] = p; boardLines[board] = won; }
  else if (cells.slice(board * 9, board * 9 + 9).every((c) => c !== null)) boards[board] = "dead";
  const next: State = {
    ...s,
    cells,
    boards,
    boardLines,
    turn: (1 - p) as SeatIdx,
    moveNo: s.moveNo + 1,
    forced: boards[cell] === null ? cell : null,
    last: { board, cell, by: p, auto },
  };
  next.result = finish(next);
  return next;
}

export function applyMove(s: State, move: Move, by: string): State | null {
  if (s.result || !move || typeof move !== "object") return null;
  const seat = s.players.indexOf(by);
  if (seat < 0 || move.turn !== s.moveNo) return null;
  if (move.t === "play") {
    if (seat !== s.turn) return null;
    return place(s, move.board, move.cell, false);
  }
  if (move.t === "bot") {
    if (isBot(by) || !isBot(s.players[s.turn])) return null;
    return place(s, move.board, move.cell, false);
  }
  if (move.t === "timeout") {
    // Either player may send it (fallback if the active player went offline); the cell is seeded.
    const options = legalCells(s);
    if (!options.length) return null;
    const pick = makeRng((s.seed ^ Math.imul(s.moveNo + 1, 0x9e3779b1)) >>> 0).pick(options);
    return place(s, pick.board, pick.cell, true);
  }
  return null;
}

export function boardCounts(s: State): [number, number] {
  return [s.boards.filter((b) => b === 0).length, s.boards.filter((b) => b === 1).length];
}

// ---- computer opponent -------------------------------------------------------

const CELL_VALUE = [3, 2, 3, 2, 4, 2, 3, 2, 3];

/** Cells where `who` would complete a line on a 3x3 of `get` (empty cells only). */
function winningSpots(get: (i: number) => unknown, who: unknown): number[] {
  const out: number[] = [];
  for (let i = 0; i < 9; i++) {
    if (get(i) !== null) continue;
    if (LINES.some((l) => l.includes(i) && l.every((j) => j === i || get(j) === who))) out.push(i);
  }
  return out;
}

/** How much a mini-board is worth to the big picture (lines it still helps). */
function boardWorth(s: State, b: number, who: SeatIdx): number {
  if (s.rule === "most") return 3;
  let w = 1;
  for (const l of LINES) {
    if (!l.includes(b)) continue;
    const mine = l.filter((i) => s.boards[i] === who).length;
    const open = l.every((i) => s.boards[i] === null || s.boards[i] === who);
    if (open) w += 1 + mine * 3;
  }
  return w;
}

/** Best immediate gain the player to move has on the given state (used to look one reply ahead). */
function threat(s: State): number {
  if (s.result) return 0;
  const p = s.turn;
  let best = 0;
  for (const b of playableBoards(s)) {
    if (winningSpots((i) => s.cells[b * 9 + i], p).length) {
      const after = place(s, b, winningSpots((i) => s.cells[b * 9 + i], p)[0], false);
      if (after?.result?.winner === p) return 1000;
      best = Math.max(best, 40 + boardWorth(s, b, p) * 10);
    }
  }
  return best + (playableBoards(s).length > 1 ? 12 : 0);
}

/** The computer's pick. "easy" makes plenty of slips; "sharp" plays a solid one-move-lookahead game. */
export function botPick(s: State, level: BotLevel, rand: () => number): { board: number; cell: number } | null {
  const options = legalCells(s);
  if (!options.length) return null;
  if (level === "easy" && rand() < 0.35) return options[Math.floor(rand() * options.length)];
  const me = s.turn;
  const them = (1 - me) as SeatIdx;
  let best = options[0];
  let bestScore = -Infinity;
  for (const o of options) {
    const after = place(s, o.board, o.cell, false)!;
    let score = CELL_VALUE[o.cell];
    if (after.result) score += after.result.winner === me ? 5000 : after.result.winner === null ? -50 : 0;
    if (after.boards[o.board] === me) score += 60 + boardWorth(s, o.board, me) * 12;
    else if (winningSpots((i) => s.cells[o.board * 9 + i], them).includes(o.cell)) score += 30 + boardWorth(s, o.board, them) * 8;
    // Lining up a second mark in a mini-board is worth a little.
    if (after.boards[o.board] === null) score += winningSpots((i) => after.cells[o.board * 9 + i], me).length * 4;
    score -= threat(after);
    score += rand() * (level === "easy" ? 40 : 4);
    if (score > bestScore) { bestScore = score; best = o; }
  }
  return best;
}
