"use client";

import { useEffect, useRef, useState } from "react";
import type { BoardProps } from "../types";
import { useCountdown } from "../useCountdown";
import { darken, getColor } from "@/lib/colors";
import { isBot, tableSeats } from "../shared/cards/seats";
import { boardCounts, botPick, playableBoards, type BotLevel, type Move, type SeatIdx, type State } from "./logic";

const INK = "#3d2c3e";

/** X or O, drawn as a chunky colored stroke with an ink outline. */
export function Mark({ kind, hex, className = "", thin = false }: { kind: "x" | "o"; hex: string; className?: string; thin?: boolean }) {
  const outer = thin ? 20 : 24;
  const inner = thin ? 11 : 14;
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      {kind === "x" ? (
        <g strokeLinecap="round">
          <path d="M24 24 L76 76 M76 24 L24 76" stroke={INK} strokeWidth={outer} />
          <path d="M24 24 L76 76 M76 24 L24 76" stroke={hex} strokeWidth={inner} />
        </g>
      ) : (
        <g fill="none">
          <circle cx="50" cy="50" r="27" stroke={INK} strokeWidth={outer} />
          <circle cx="50" cy="50" r="27" stroke={hex} strokeWidth={inner} />
        </g>
      )}
    </svg>
  );
}

const STYLE = `
@keyframes ttt-glow { 0%,100% { box-shadow: 0 0 0 3px var(--ttt-c), 0 3px 0 ${INK}; } 50% { box-shadow: 0 0 0 6px var(--ttt-c), 0 3px 0 ${INK}; } }
.ttt-glow { animation: ttt-glow 1.4s ease-in-out infinite; }
@keyframes ttt-pop { 0% { transform: scale(0.2) rotate(-25deg); opacity: 0; } 65% { transform: scale(1.25) rotate(6deg); opacity: 1; } 100% { transform: scale(1) rotate(0); } }
.ttt-pop { animation: ttt-pop 0.38s cubic-bezier(0.2, 0.9, 0.3, 1.3) both; }
@keyframes ttt-stamp { 0% { transform: scale(1.8); opacity: 0; } 60% { transform: scale(0.92); opacity: 1; } 100% { transform: scale(1); } }
.ttt-stamp { animation: ttt-stamp 0.45s 0.15s cubic-bezier(0.2, 0.9, 0.3, 1.2) both; }
.ttt-claim .ttt-stamp { animation-delay: 0.5s; }
@keyframes ttt-fade { from { opacity: 0; } to { opacity: 1; } }
.ttt-claim { animation: ttt-fade 0.3s 0.38s ease-out both; }
@keyframes ttt-sweep { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
.ttt-sweep { stroke-dasharray: 1; animation: ttt-sweep 0.38s ease-out both; }
@keyframes ttt-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
.ttt-draw { stroke-dasharray: 1; animation: ttt-draw 0.5s 0.4s ease-out both; }
@media (prefers-reduced-motion: reduce) { .ttt-glow, .ttt-pop, .ttt-stamp, .ttt-draw, .ttt-claim, .ttt-sweep { animation: none; } }
`;

export function TicTacTwistBoard({ state, settings, seats: humanSeats, mySeat, sendMove, roundKey, outcome }: BoardProps<State, Move>) {
  // Solo games put the computer in the second seat; it isn't in the lobby, so draw its seat here.
  const seats = tableSeats(state.players, humanSeats);
  const hex = seats.map((s) => getColor(s.color).hex) as [string, string];
  const kind = (p: SeatIdx): "x" | "o" => (p === state.xSeat ? "x" : "o");
  const over = !!state.result || !!outcome;
  const active = state.turn;
  const myTurn = !over && mySeat === active;
  const playable = new Set(playableBoards(state));
  const anywhere = playable.size > 1;
  const [hover, setHover] = useState<number | null>(null);

  // ---- computer opponent (solo) ----------------------------------------------
  const botTurn = !over && isBot(state.players[active]);
  useEffect(() => {
    if (!botTurn || mySeat === null) return;
    const level: BotLevel = settings.bot === "sharp" ? "sharp" : "easy";
    const t = setTimeout(() => {
      const pick = botPick(state, level, Math.random);
      if (pick) sendMove({ t: "bot", turn: state.moveNo, ...pick });
    }, 550 + Math.random() * 650);
    return () => clearTimeout(t);
  }, [botTurn, mySeat, state, settings.bot, sendMove]);

  // ---- turn timer ----------------------------------------------------------
  const timer = Number(settings.timer) || 0;
  const left = useCountdown(over || botTurn ? null : `${roundKey}:${state.moveNo}`, timer);
  const sentFor = useRef<string | null>(null);
  useEffect(() => {
    if (left !== 0 || over || botTurn || mySeat === null) return;
    const key = `${roundKey}:${state.moveNo}`;
    const fire = () => {
      if (sentFor.current === key) return;
      sentFor.current = key;
      sendMove({ t: "timeout", turn: state.moveNo });
    };
    if (mySeat === active) { fire(); return; }
    // Fallback in case the active player went offline.
    const t = setTimeout(fire, 5000);
    return () => clearTimeout(t);
  }, [left, over, botTurn, mySeat, active, roundKey, state.moveNo, sendMove]);

  const counts = boardCounts(state);

  let status: React.ReactNode;
  if (state.result) {
    const w = state.result.winner;
    status = w === null ? <><b>Draw!</b> {state.result.reason}</> : <><b>{mySeat === w ? "You win" : `${seats[w].nickname} wins`}</b>: {state.result.reason}</>;
  } else if (myTurn) {
    status = anywhere ? <><b>Your turn</b>: play in any open board</> : <><b>Your turn</b>: play in the glowing board</>;
  } else {
    status = <><b>{seats[active].nickname}</b> {mySeat === null && !botTurn ? "to play" : "is thinking…"}{anywhere ? " (any board)" : ""}</>;
  }
  // Remember when time ran out on me: against the computer its reply comes at once and would hide the note.
  const [myAutoAt, setMyAutoAt] = useState<string | null>(null);
  const autoKey = state.last?.auto && state.last.by === mySeat ? `${roundKey}:${state.moveNo}` : null;
  if (autoKey && autoKey !== myAutoAt) setMyAutoAt(autoKey);
  const mineAutoRecent = !!myAutoAt && (myAutoAt === `${roundKey}:${state.moveNo}` || (botTurn ? false : myAutoAt === `${roundKey}:${state.moveNo - 1}`));
  const autoNote = over ? null
    : state.last?.auto ? `Time ran out, so a random move was played for ${mySeat === state.last.by ? "you" : seats[state.last.by].nickname}.`
    : mineAutoRecent ? "Time ran out on your last turn, so a random move was played for you." : null;

  const line = state.result?.line;
  const center = (b: number) => [((b % 3) + 0.5) * (100 / 3), (Math.floor(b / 3) + 0.5) * (100 / 3)];

  return (
    <div className="flex flex-col items-center gap-2 sm:gap-3">
      <style>{STYLE}</style>

      {/* Status bar */}
      <div
        className="card flex w-full items-center gap-2 px-3 py-2"
        style={{ width: "min(100%, max(330px, calc(100dvh - 300px)), 620px)", background: over ? undefined : `color-mix(in srgb, ${hex[active]} 16%, var(--color-paper))` }}
      >
        {!state.result && <Mark kind={kind(active)} hex={hex[active]} className="h-7 w-7 shrink-0" />}
        <p className="min-w-0 flex-1 font-display text-base leading-tight sm:text-lg" aria-live="polite">{status}</p>
        {left !== null && !over && (
          <span
            className={`shrink-0 rounded-full border-2 border-ink px-2 py-0.5 font-display text-base font-bold tabular-nums ${left <= 5 ? "bg-berry text-white" : "bg-paper"}`}
            aria-label={`${left} seconds left`}
          >
            {left}s
          </span>
        )}
        <div className="flex shrink-0 items-center gap-1 rounded-full border-2 border-ink bg-paper px-2 py-0.5 font-display font-bold" title="Boards claimed">
          {[0, 1].map((p) => (
            <span key={p} className="flex items-center">
              <Mark kind={kind(p as SeatIdx)} hex={hex[p]} thin className="h-4 w-4" />
              <span className="tabular-nums">{counts[p]}</span>
            </span>
          ))}
        </div>
      </div>

      {/* The 3x3 of 3x3s */}
      <div
        className="relative aspect-square rounded-[1.1rem] border-[3px] border-ink bg-[#e9d3b8] p-[5px] sm:rounded-[1.4rem] sm:p-2"
        style={{ width: "min(100%, max(330px, calc(100dvh - 300px)), 620px)", boxShadow: `0 5px 0 ${INK}` }}
      >
        <div className="grid h-full w-full grid-cols-3 grid-rows-3 gap-[7px] sm:gap-[10px]">
          {state.boards.map((status, b) => {
            const isPlayable = !over && playable.has(b);
            const glow = isPlayable && !anywhere;
            const dim = !over && !isPlayable && status === null;
            const inLine = line?.includes(b);
            const target = myTurn && hover === b;
            const justClaimed = state.last?.board === b && status !== null;
            return (
              <div
                key={b}
                className={`relative rounded-xl border-[2.5px] border-ink p-[3px] transition-[opacity,background-color] duration-300 sm:p-1 ${glow ? "ttt-glow" : ""}`}
                style={{
                  ["--ttt-c" as string]: hex[active],
                  background: isPlayable ? `color-mix(in srgb, ${hex[active]} ${anywhere ? 14 : 30}%, var(--color-paper))` : "var(--color-paper)",
                  opacity: dim ? 0.6 : 1,
                  boxShadow: glow ? undefined : inLine ? `0 0 0 4px #ffd43b, 0 3px 0 ${INK}` : `0 3px 0 ${INK}`,
                  outline: target ? `3px dashed ${darken(hex[1 - active], 0.15)}` : undefined,
                  outlineOffset: 2,
                }}
              >
                <div className="grid h-full w-full grid-cols-3 grid-rows-3 gap-[2px] sm:gap-[3px]">
                  {Array.from({ length: 9 }, (_, c) => {
                    const v = state.cells[b * 9 + c];
                    const isLast = state.last?.board === b && state.last.cell === c;
                    const can = myTurn && isPlayable && v === null;
                    const won = state.boardLines[b]?.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        disabled={!can}
                        onClick={() => can && sendMove({ t: "play", turn: state.moveNo, board: b, cell: c })}
                        onPointerEnter={(e) => { if (can && e.pointerType === "mouse") setHover(c); }}
                        onPointerDown={(e) => { if (can && e.pointerType !== "mouse") setHover(c); }}
                        onPointerUp={(e) => { if (e.pointerType !== "mouse") setHover(null); }}
                        onPointerCancel={() => setHover(null)}
                        onPointerLeave={() => setHover(null)}
                        aria-label={`Board ${b + 1}, cell ${c + 1}${v !== null ? `, ${seats[v].nickname}` : ""}`}
                        className={`group relative grid place-items-center rounded-[6px] border-2 transition-colors ${
                          can ? "cursor-pointer border-ink/35 bg-white hover:bg-butter" : "border-line"
                        } ${v === null && !can ? "bg-white/70" : ""}`}
                        style={{
                          background: v !== null ? `color-mix(in srgb, ${hex[v]} ${won ? 38 : 18}%, white)` : undefined,
                          borderColor: isLast ? INK : undefined,
                          boxShadow: isLast ? `inset 0 0 0 2.5px #ffd43b, 0 0 0 1.5px ${INK}` : undefined,
                        }}
                      >
                        {v !== null && <Mark kind={kind(v)} hex={hex[v]} thin className={`h-[92%] w-[92%] ${isLast ? "ttt-pop" : ""}`} />}
                        {can && (
                          <Mark kind={kind(active)} hex={hex[active]} thin className="h-[80%] w-[80%] opacity-0 transition-opacity group-hover:opacity-35" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {state.boardLines[b] && (() => {
                  const l = state.boardLines[b]!;
                  const at = (c: number) => [((c % 3) + 0.5) * (100 / 3), (Math.floor(c / 3) + 0.5) * (100 / 3)];
                  const [x1, y1] = at(l[0]);
                  const [x2, y2] = at(l[2]);
                  return (
                    <svg className="pointer-events-none absolute inset-[3px] sm:inset-1" viewBox="0 0 100 100" aria-hidden>
                      <g strokeLinecap="round">
                        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={INK} strokeWidth={13} pathLength={1} className={justClaimed ? "ttt-sweep" : ""} />
                        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ffd43b" strokeWidth={7} pathLength={1} className={justClaimed ? "ttt-sweep" : ""} />
                      </g>
                    </svg>
                  );
                })()}
                {status !== null && (
                  <div
                    className={`pointer-events-none absolute inset-0 grid place-items-center rounded-[9px] ${justClaimed && status !== "dead" ? "ttt-claim" : ""}`}
                    style={{
                      background: status === "dead"
                        ? "repeating-linear-gradient(45deg, rgba(234,217,198,.85) 0 8px, rgba(255,253,248,.85) 8px 16px)"
                        : `color-mix(in srgb, ${hex[status]} 55%, transparent)`,
                    }}
                  >
                    {status === "dead" ? (
                      <span className="rounded-full border-2 border-ink bg-paper px-2 font-display text-sm font-bold">Tie</span>
                    ) : (
                      <Mark kind={kind(status)} hex={hex[status]} className={`h-[95%] w-[95%] drop-shadow-[0_3px_0_rgba(61,44,62,.5)] ${justClaimed ? "ttt-stamp" : ""}`} />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {line && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" aria-hidden>
            {(() => {
              const [x1, y1] = center(line[0]);
              const [x2, y2] = center(line[2]);
              return (
                <g strokeLinecap="round">
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={INK} strokeWidth={5.5} pathLength={1} className="ttt-draw" />
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ffd43b" strokeWidth={3} pathLength={1} className="ttt-draw" />
                </g>
              );
            })()}
          </svg>
        )}
      </div>

      <p className={`max-w-md px-2 text-center text-sm font-semibold text-ink-soft ${over ? "pb-16" : ""}`}>
        {over ? "" : autoNote ?? (mySeat === null
          ? "You're watching. The glowing board is where the next mark must go."
          : "Where you play inside a board picks the board your opponent plays next.")}
      </p>
    </div>
  );
}
