"use client";

import { Sprite } from "@/components/Sprite";
import { getColor } from "@/lib/colors";
import type { BoardProps, Seats } from "../types";
import { divesOf, isOver, MAX_POINTS, standings, type Move, type State } from "./logic";

/** Answers turn over this far apart; the animals dive once the last one is up. */
export const FLIP_MS = 220;

/** Share of the way down for a score. Early points move you more, so the first dives already show. */
const depth = (score: number, total: number) => Math.min(1, score / total) ** 0.6;
/** From the waterline (0) to the sea floor (1), leaving room for the animal and its score. */
const TOP = 38;
const FLOOR = 74;
const at = (d: number) => `calc(${TOP}px + ${d.toFixed(4)} * (100% - ${TOP + FLOOR}px))`;

/** Everyone's animal in the water, as deep as its score. */
export function Sea({ state, seats, myId, online }: BoardProps<State, Move, Seats>) {
  const total = state.prompts.length * MAX_POINTS;
  const scores = new Map(standings(state).map((r) => [r.id, r.score]));
  const over = isOver(state);
  const best = Math.max(...scores.values());
  const dives = state.revealed && !over ? divesOf(state, state.q) : [];
  const wait = dives.length * FLIP_MS;
  const crowded = seats.length > 5;
  const marks = [50, 100, 200, 400, 700].filter((m) => m < total * 0.9);
  return (
    <section className={`card relative h-72 overflow-hidden md:h-[30rem] ${over ? "order-first md:order-none" : ""}`} aria-label="How deep everyone is"
      style={{ background: "linear-gradient(#fff6ea 0 26px, #b5e4fb 26px, #6fbdf0 38%, #4377c9 68%, #2f4a94)" }}>
      <Scenery />
      {marks.map((m) => (
        <div key={m} className="absolute inset-x-0 border-t-2 border-dashed border-white/35" style={{ top: at(depth(m, total)) }} aria-hidden>
          <span className="absolute right-1.5 top-0 font-display text-xs font-semibold text-white" style={{ textShadow: "0 1px 2px #1f2f66" }}>{m}</span>
        </div>
      ))}
      <ul>
        {seats.map((s, i) => {
          const score = scores.get(s.playerId) ?? 0;
          const top = at(depth(score, total));
          const gained = dives.find((d) => d.id === s.playerId)?.points ?? 0;
          const locked = !over && !state.revealed && s.playerId in state.answers[state.q];
          const here = online.includes(s.playerId);
          const name = s.playerId === myId ? "You" : s.nickname;
          return (
            // Marks are labelled along the right edge, so the divers keep clear of it.
            <li key={s.playerId} className="absolute inset-y-0 flex justify-center" style={{ left: `calc(${i} * (100% - 26px) / ${seats.length})`, width: `calc((100% - 26px) / ${seats.length})` }}>
              <span className="dd-dive absolute w-[3px] rounded-full opacity-80" style={{ top: 28, height: `calc(${top} - 28px)`, transitionDelay: `${wait}ms`, background: getColor(s.color).hex }} aria-hidden />
              <span className="dd-dive absolute flex w-full flex-col items-center" style={{ top, transitionDelay: `${wait}ms` }}>
                <span className="relative">
                  {over && score === best && best > 0 && <span className="dd-pop absolute -top-5 left-1/2 -translate-x-1/2 text-lg" aria-hidden>👑</span>}
                  <Sprite sprite={s.sprite} color={s.color} size={crowded ? 32 : 40} className={here ? "" : "opacity-50 grayscale"} title="" />
                  {locked && (
                    <span className="dd-pop absolute -right-2 -top-2 grid size-5 place-items-center rounded-full border-2 border-ink bg-mintbg text-xs font-extrabold">
                      <span aria-hidden>✓</span><span className="sr-only">Locked in</span>
                    </span>
                  )}
                  {gained > 0 && (
                    <span className="dd-pop absolute -top-6 left-1/2 -translate-x-1/2 rounded-full border-2 border-ink bg-butter px-1.5 font-display text-xs font-bold tabular-nums" style={{ animationDelay: `${wait + 900}ms` }} aria-hidden>+{gained}</span>
                  )}
                </span>
                <span className={`flex max-w-full items-center gap-1 rounded-full border-2 border-ink px-1.5 font-display text-xs font-semibold leading-tight ${s.playerId === myId ? "bg-butter" : "bg-paper"}`}>
                  <span className={crowded ? "sr-only" : "min-w-0 truncate"}>{name}</span>
                  <b className="tabular-nums">{score}</b>
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const BUBBLES = [[12, 60], [31, 30], [48, 75], [66, 42], [83, 64]];

/** Waves, bubbles, a passing fish and the sea floor. */
function Scenery() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <svg className="absolute inset-x-0 top-[18px] h-3 w-full" preserveAspectRatio="none" viewBox="0 0 240 12">
        <path d={`M0 6${"q5-7 10 0t10 0".repeat(12)}V12H0z`} fill="#b5e4fb" />
      </svg>
      {BUBBLES.map(([x, y], i) => (
        <span key={x} className="dd-bubble absolute size-2.5 rounded-full border-2 border-white/70" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 1.3}s` }} />
      ))}
      <svg className="dd-swim absolute left-0 top-[46%]" width="34" height="18" viewBox="0 0 34 18">
        <path d="M2 3l8 6-8 6z" fill="#ffd43b" stroke="#3d2c3e" strokeWidth="2" strokeLinejoin="round" />
        <ellipse cx="20" cy="9" rx="12" ry="7" fill="#ffd43b" stroke="#3d2c3e" strokeWidth="2" />
        <circle cx="26" cy="7.5" r="1.6" fill="#3d2c3e" />
      </svg>
      <svg className="absolute inset-x-0 bottom-0 h-7 w-full" preserveAspectRatio="none" viewBox="0 0 240 28">
        <path d="M0 12q30-12 70-4t80-2 90 3V28H0z" fill="#ffe0a8" stroke="#3d2c3e" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <svg className="absolute bottom-3 right-[12%]" width="34" height="28" viewBox="0 0 34 28">
        <path d="M3 12q0-9 14-9t14 9z" fill="#b08262" stroke="#3d2c3e" strokeWidth="2.5" />
        <rect x="3" y="12" width="28" height="13" rx="2" fill="#c79a78" stroke="#3d2c3e" strokeWidth="2.5" />
        <rect x="14" y="10" width="6" height="7" rx="1.5" fill="#ffd43b" stroke="#3d2c3e" strokeWidth="2" />
      </svg>
    </div>
  );
}
