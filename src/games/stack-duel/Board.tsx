"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BoardProps, Seats } from "../types";
import { useCountdown } from "../useCountdown";
import { darken, getColor, lighten } from "@/lib/colors";
import { refereeOf } from "../shared/referee";
import {
  MAX_BLOCKS, craneRange, craneX, cranePeriod, rampOf, currentSeat, levels, roundX, seatAfter, wobble,
  type Block, type Move, type State,
} from "./logic";

const INK = "#3d2c3e";
const FALL = 0.45; // seconds for a dropped block to land
const TEETER = 0.35; // pause before the tower goes
const SETTLE_AFTER = 2.5; // seconds of topple animation before the round ends
const RELOAD = 0.3; // crane picks up the next block
const HANG = 3.4; // gap between tower top and the bottom of the hanging block
const GONE_SKIP = 6; // seconds a dropper can be out of the lobby before the table skips them (3+ players)

type Track = { key: string; turn: number; seat: number; start: number; dropAt: number | null };

const ease = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) * (1 - p) * (1 - p));
const clamp01 = (p: number) => Math.max(0, Math.min(1, p));

/** View top (world y) for a tower of n blocks and a view `hu` units tall. */
function viewTopFor(n: number, hu: number) {
  const wanted = n + 1 + HANG + 1 + 1.4;
  return Math.max(hu - 0.8, wanted);
}

export function Board({ state, settings, seats, myId, mySeat, sendMove, roundKey, online }: BoardProps<State, Move, Seats>) {
  // Solo climb: personal best height per setup, on this device only.
  const solo = seats.length === 1;
  const bestKey = `gn-best:stack-duel:${state.speed}:${settings.blocks === "even" ? "even" : "mixed"}${state.windOn ? ":wind" : ""}`;
  const [best] = useState<number | null>(() => {
    if (!solo || mySeat === null) return null;
    try { const v = Number(localStorage.getItem(bestKey)); return v > 0 ? v : null; } catch { return null; }
  });
  const finalHeight = state.toppled ? state.blocks.length - 1 : state.turn >= MAX_BLOCKS ? MAX_BLOCKS : null;
  const newBest = solo && mySeat !== null && finalHeight !== null && finalHeight > 0 && (best === null || finalHeight > best);
  useEffect(() => {
    if (newBest && finalHeight !== null) try { localStorage.setItem(bestKey, String(finalHeight)); } catch { /* ignore */ }
  }, [newBest, finalHeight, bestKey]);

  const [touchOnly] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(hover: none) and (pointer: coarse)").matches);
  const [reduceMotion] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 360, h: 460 });
  const [now, setNow] = useState(0);
  const [track, setTrack] = useState<Track>({ key: "", turn: -1, seat: -1, start: 0, dropAt: null });
  const prevRef = useRef<{ key: string; turn: number } | null>(null);

  // Animation clock.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setNow(performance.now() / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Play area size.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // When did this screen see the current turn begin (and the last block drop)?
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { key: roundKey, turn: state.turn };
    const at = performance.now() / 1000;
    const dropped = !!prev && prev.key === roundKey && state.turn === prev.turn + 1;
    setTrack((t) => t.key === roundKey && t.turn === state.turn
      ? { ...t, seat: state.seat, start: at } // a skipped player: same block, new dropper
      : { key: roundKey, turn: state.turn, seat: state.seat, start: at, dropAt: dropped ? at : null });
  }, [roundKey, state.turn, state.seat]);

  const fresh = track.key === roundKey && track.turn === state.turn && track.seat === state.seat;
  const elapsed = fresh ? Math.max(0, now - track.start) : 0;
  const dropAt = fresh ? track.dropAt : null;
  const toppled = state.toppled;
  const active = currentSeat(state);
  const myTurn = mySeat !== null && mySeat === active && !toppled && state.turn < MAX_BLOCKS;
  const hex = (seat: number) => getColor(seats[seat].color).hex;

  const drop = useCallback((auto: boolean) => {
    if (!fresh || state.toppled) return;
    const t = performance.now() / 1000 - track.start;
    if (!auto && t < RELOAD) return;
    const move: Move = { type: "drop", x: roundX(craneX(state, t)), turn: state.turn };
    if (auto) move.auto = true;
    sendMove(move);
    if (!auto && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(15);
  }, [fresh, state, track.start, sendMove]);

  // Tapping (or Space) out of turn gives the hint bar a little shake instead of doing nothing.
  const [nudge, setNudge] = useState({ k: 0, at: -9 });
  const poke = useCallback(() => setNudge((n) => ({ k: n.k + 1, at: performance.now() / 1000 })), []);
  const live = mySeat !== null && !state.toppled && state.turn < MAX_BLOCKS;

  // Space to drop.
  useEffect(() => {
    if (!live) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.key !== " " && e.key !== "Enter" && e.key !== "ArrowDown") return;
      const t = e.target as HTMLElement | null;
      if (t && t.closest("button, input, textarea, select, [contenteditable=true]")) return;
      e.preventDefault();
      if (e.repeat) return;
      if (myTurn) drop(false);
      else poke();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, myTurn, drop, poke]);

  // Turn timer: the dropper auto-drops at 0; everyone else backs it up 5s later (duplicates are rejected),
  // or right away if the dropper has left the lobby.
  const timed = state.timer > 0 && !toppled && state.turn < MAX_BLOCKS;
  const secs = useCountdown(timed ? `${roundKey}:${state.turn}:${state.seat}` : null, timed ? state.timer : null);
  const dropperHere = online.includes(seats[active].playerId);
  useEffect(() => {
    if (secs !== 0 || mySeat === null || !fresh) return;
    if (mySeat === active) {
      drop(true);
      return;
    }
    const t = setTimeout(() => drop(true), dropperHere ? 5000 : 400);
    return () => clearTimeout(t);
  }, [secs, mySeat, active, fresh, drop, dropperHere]);

  // 3+ players: if the dropper has left the lobby, the first player still here skips them for good.
  const activeGone = seats.length >= 3 && !toppled && state.turn < MAX_BLOCKS && !online.includes(seats[active].playerId);
  const referee = refereeOf(seats.filter((_, i) => i !== active && !state.out.includes(i)), online);
  useEffect(() => {
    if (!activeGone || referee !== myId) return;
    const t = setTimeout(() => sendMove({ type: "skip", turn: state.turn, seat: active }), GONE_SKIP * 1000);
    return () => clearTimeout(t);
  }, [activeGone, referee, myId, state.turn, active, sendMove]);

  // Once the topple has played, end the round (either player may; duplicates are rejected).
  useEffect(() => {
    if (!toppled || state.settled || mySeat === null) return;
    const wait = (dropAt !== null ? FALL : 0) + SETTLE_AFTER;
    const t = setTimeout(() => sendMove({ type: "settle", turn: state.turn }), wait * 1000);
    return () => clearTimeout(t);
  }, [toppled, state.settled, state.turn, mySeat, dropAt, sendMove]);

  // ---- geometry --------------------------------------------------------------
  const scale = Math.max(18, Math.min(size.w / 10, size.h / 13)); // px per unit
  const wu = size.w / scale;
  const hu = size.h / scale;
  const n = state.blocks.length;
  const lv = levels(state);
  const fallP = dropAt !== null ? clamp01((now - dropAt) / FALL) : 1;
  const landed = fallP >= 1;
  const toppleT = toppled ? (dropAt !== null ? now - dropAt - FALL : elapsed) : -1;

  // Camera: glide up after a block lands.
  const camP = dropAt !== null && !toppled ? ease((now - dropAt - FALL * 0.6) / 0.6) : 1;
  const prevTop = viewTopFor(Math.max(0, n - 1), hu);
  const viewTop = dropAt !== null && !toppled ? prevTop + (viewTopFor(n, hu) - prevTop) * camP : toppled && dropAt !== null ? prevTop : viewTopFor(toppled ? n - 1 : n, hu);
  const shake = toppled && !toppled.miss && toppleT > TEETER && toppleT < TEETER + 1.4
    ? Math.sin(toppleT * 60) * 0.05 * (1 - (toppleT - TEETER) / 1.4) : 0;

  // Wobble / sway (cosmetic).
  const curWind = state.winds[Math.min(state.turn, MAX_BLOCKS - 1)] ?? 0;
  const tension = toppled ? 0 : wobble(lv, curWind);
  const sway = toppled ? 0 : (0.03 + 0.24 * tension * tension) * Math.sin(now * 2.3) + 0.02 * Math.sin(now * 1.37);
  const topY = n + 1;

  // Landing: a quick squash on the new block and a few dust puffs; a badge for a dead-centre drop or a milestone.
  const sinceLand = dropAt !== null && landed && !toppled ? now - dropAt - FALL : -1;
  const squash = sinceLand >= 0 && sinceLand < 0.28 && !reduceMotion ? Math.sin((sinceLand / 0.28) * Math.PI) * 0.18 * (1 - sinceLand / 0.28) : 0;
  const lastBlock = n > 0 ? state.blocks[n - 1] : null;
  const under = n > 0 ? lv[n - 1] : null;
  const perfect = !!lastBlock && !!under && Math.abs(lastBlock.x - under.x) <= 6;
  const milestone = n > 0 && n % 10 === 0;
  // "Your drop!" waits for a landing badge to clear so the two don't pile up.
  const cueFrom = dropAt !== null && (perfect || milestone) ? FALL + 1.1 : 0;
  const badge = sinceLand >= 0 && sinceLand < 1.1 ? (milestone ? `Height ${n}!` : perfect ? "Perfect!" : null) : null;

  // Which blocks are in the falling group?
  const fallGroupFrom = toppled ? (toppled.miss ? n : toppled.level + 1) : Infinity; // level index
  const animIdx = dropAt !== null && !landed ? n : -1; // level of a block still falling from the crane

  // Topple transform for the falling group.
  let toppleTransform = "";
  let toppleOpacity = 1;
  if (toppled && toppleT >= 0 && !toppled.miss) {
    const k = lv[toppled.level];
    const px = (k.x + toppled.dir * k.w / 2) / 100;
    const py = -(toppled.level + 1);
    const t = toppleT;
    let ang: number;
    let dy = 0;
    let dx = 0;
    if (t < TEETER) ang = toppled.dir * 2.5 * Math.sin((t / TEETER) * Math.PI * 2);
    else {
      const u = t - TEETER;
      ang = toppled.dir * (100 * Math.min(1, u / 1.0) ** 2 + Math.max(0, u - 1.0) * 90);
      // once it tips past the edge it slides off outward, clear of the tower, and drops
      dx = toppled.dir * (Math.max(0, u - 0.4) * 3.2 + Math.max(0, u - 0.4) ** 2 * 1.5);
      dy = Math.max(0, u - 0.8) ** 2 * 16;
    }
    toppleTransform = `translate(${dx} ${dy}) rotate(${ang} ${px} ${py})`;
    toppleOpacity = 1 - clamp01((t - 2.0) / 0.5);
  }

  // Crane.
  const cx = toppled || state.turn >= MAX_BLOCKS ? null : craneX(state, elapsed);
  const nextW = state.widths[Math.min(state.turn, MAX_BLOCKS - 1)] / 100;
  const hookBottom = topY + HANG;
  const railY = viewTop - 0.45;
  const reload = clamp01(elapsed / RELOAD);
  const period = cranePeriod(state.speed, state.turn);
  const swingVel = Math.cos(2 * Math.PI * (elapsed / period + (state.phases[state.turn] ?? 0)));
  const hangAngle = -swingVel * 5 * (2.7 / period) * 0.6;

  // Falling block from the crane (in world units).
  const dropStartBottom = n + HANG; // hook height when it was released (tower was n-1 tall)
  const fallingBottom = (() => {
    if (dropAt === null) return n;
    const p = fallP;
    return dropStartBottom - (dropStartBottom - n) * p * p;
  })();

  const nextSeat = seatAfter(state, active);
  const nextNextW = state.turn + 1 < MAX_BLOCKS ? state.widths[state.turn + 1] / 100 : null;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    if (!myTurn) {
      if (live) poke();
      return;
    }
    e.preventDefault();
    drop(false);
  };

  const hint = toppled && solo
    ? `${toppled.miss ? "Missed!" : "Toppled!"} Height ${finalHeight}${newBest ? " · New best!" : best !== null ? ` · Best ${best}` : ""}`
    : toppled
    ? `${seats[toppled.by].nickname} ${toppled.miss ? "missed the tower!" : "toppled the tower!"}`
    : state.turn >= MAX_BLOCKS ? "Sky high!"
      : myTurn && secs !== null && secs <= 3 ? `Hurry! It drops by itself in ${secs}…`
      : myTurn ? touchOnly ? "Tap anywhere to drop!" : "Click or press Space to drop"
        : activeGone ? `${seats[active].nickname} left · skipping their turn…`
        : !dropperHere ? `${seats[active].nickname} left · ${secs !== null ? "their block drops when time runs out" : "waiting for them to come back"}`
        : mySeat === null ? `${seats[active].nickname} is aiming…`
          : `${seats[active].nickname} is aiming… get ready`;

  const vb = `${-wu / 2 + shake} ${-viewTop} ${wu} ${hu}`;
  const firstCloud = Math.max(0, Math.floor((viewTop - hu) / 7));

  return (
    <div className="card overflow-hidden p-0">
      {/* HUD */}
      <div className="flex flex-wrap items-center gap-1.5 border-b-[3px] border-ink bg-paper px-2 py-1.5 text-sm font-extrabold sm:gap-2 sm:px-3">
        <span className="rounded-full border-2 border-ink bg-butter px-2">Height {n - (toppled ? 1 : 0)}</span>
        {solo && best !== null && <span className="rounded-full border-2 border-ink bg-mintbg px-2">Best {best}</span>}
        {!toppled && (
          <span className="rounded-full border-2 border-ink bg-paper px-2" title="Blocks shrink and the crane speeds up as the tower grows">
            {rampLabel(rampOf(state.turn))}
          </span>
        )}
        {state.windOn && !toppled && (
          <span className="flex items-center gap-1 rounded-full border-2 border-ink bg-sky-soft px-2" title="Wind shifts the balance point this turn">
            Wind <WindArrow wind={curWind} /> {Math.abs(curWind) < 12 ? "light" : Math.abs(curWind) < 19 ? "breezy" : "gusty"}
          </span>
        )}
        {secs !== null && (
          <span className={`rounded-full border-2 border-ink px-2 tabular-nums ${secs <= 2 ? "bg-berry text-white" : "bg-mintbg"}`}>⏱ {secs}s</span>
        )}
        <span className="ml-auto flex items-center gap-1" title="How close the tower is to tipping">
          Wobble
          <span className="relative h-3 w-16 overflow-hidden rounded-full border-2 border-ink bg-cream sm:w-24">
            <span className="absolute inset-y-0 left-0 transition-[width] duration-300"
              style={{ width: `${Math.round(tension * 100)}%`, background: tension > 0.75 ? "#f25f7a" : tension > 0.45 ? "#FFA94D" : "#38D9A9" }} />
          </span>
        </span>
        {nextNextW !== null && !toppled && (
          <span className="flex items-center gap-1" title="The block after this one">
            Next
            <svg width={42} height={14} viewBox="-1.6 -0.1 3.2 0.7" aria-hidden>
              <rect x={-nextNextW / 2} y={0} width={nextNextW} height={0.5} rx={0.08} fill={hex(nextSeat)} stroke={INK} strokeWidth={2} vectorEffect="non-scaling-stroke" />
            </svg>
          </span>
        )}
      </div>

      {/* Play area */}
      <div
        ref={boxRef}
        onPointerDown={onPointerDown}
        className={`relative select-none ${myTurn ? "cursor-pointer" : ""}`}
        style={{ height: "clamp(320px, 58dvh, 560px)", touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
        role={myTurn ? "button" : undefined}
        aria-label={myTurn ? "Drop the block" : "Tower"}
      >
        <svg width="100%" height="100%" viewBox={vb} preserveAspectRatio="xMidYMax meet" className="block">
          <defs>
            <linearGradient id="sd-sky" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#bfe0ff" />
              <stop offset="1" stopColor="#fff6ea" />
            </linearGradient>
          </defs>
          {/* sky gets deeper as we climb */}
          <rect x={-wu} y={-viewTop - 1} width={wu * 2} height={hu + 2} fill="url(#sd-sky)" />
          {Array.from({ length: 4 }, (_, i) => {
            const c = firstCloud + i;
            const y = c * 7 + 5;
            const x = ((c * 3.7) % 9) - 4.5 + Math.sin(now * 0.1 + c) * 0.3;
            return <Cloud key={c} x={x} y={-y} />;
          })}
          {/* wind streaks */}
          {state.windOn && curWind !== 0 && !toppled && Array.from({ length: 5 }, (_, i) => {
            const speed = 2 + Math.abs(curWind) / 10;
            const span = wu + 4;
            const raw = (now * speed + i * span / 5) % span;
            const x = curWind > 0 ? -span / 2 + raw : span / 2 - raw;
            const y = viewTop - 1.5 - ((i * 2.3) % (hu - 2.5));
            return <line key={i} x1={x} x2={x - Math.sign(curWind) * 1.1} y1={-y} y2={-y} stroke="#ffffff" strokeWidth={3} strokeLinecap="round" opacity={0.85} vectorEffect="non-scaling-stroke" />;
          })}
          {/* height marks */}
          {Array.from({ length: Math.ceil(hu / 5) + 2 }, (_, i) => {
            const h = (Math.floor((viewTop - hu) / 5) + i) * 5;
            if (h <= 0) return null;
            return (
              <g key={h} opacity={0.6}>
                <line x1={-wu / 2} x2={-wu / 2 + 0.5} y1={-(h + 1)} y2={-(h + 1)} stroke={INK} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                <text x={-wu / 2 + 0.6} y={-(h + 1) + 0.16} fontSize={0.42} fill={INK} fontWeight={700} className="font-display">{h}</text>
              </g>
            );
          })}
          {/* ground */}
          <rect x={-wu} y={0} width={wu * 2} height={4} fill="#c9a27e" />
          <rect x={-wu} y={0} width={wu * 2} height={0.25} fill="#94D82D" stroke={INK} strokeWidth={3} vectorEffect="non-scaling-stroke" />

          {/* the tower */}
          <g transform={`matrix(1 0 ${-sway / topY} 1 0 0)`}>
            <BaseBlock />
            {state.blocks.map((b, i) => {
              const L = i + 1;
              if (L >= fallGroupFrom || L === animIdx) return null;
              if (L === n && squash) {
                // squash from the bottom edge: wider and flatter, then spring back
                const cxu = b.x / 100;
                return (
                  <g key={i} transform={`translate(${cxu} ${-L}) scale(${1 + squash * 0.6} ${1 - squash}) translate(${-cxu} ${L})`}>
                    <BlockRect b={b} bottom={L} color={hex(b.by)} />
                  </g>
                );
              }
              return <BlockRect key={i} b={b} bottom={L} color={hex(b.by)} />;
            })}
            {lastBlock && sinceLand >= 0 && sinceLand < 0.5 && !reduceMotion && [-1, 1].map((side) => {
              const p = sinceLand / 0.5;
              const ex = lastBlock.x / 100 + side * (lastBlock.w / 200 + 0.15 + p * 0.5);
              return (
                <g key={side} opacity={1 - p}>
                  <circle cx={ex} cy={-(n + 0.1 + p * 0.25)} r={0.16 + p * 0.14} fill="#fff" stroke={INK} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                  <circle cx={ex + side * 0.3} cy={-(n + 0.05 + p * 0.1)} r={0.1 + p * 0.1} fill="#fff" stroke={INK} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                </g>
              );
            })}
          </g>

          {/* landing badge, floating up off the new top block */}
          {badge && lastBlock && (() => {
            const p = clamp01(sinceLand / 1.1);
            const pop = Math.min(1, sinceLand / 0.12);
            const bw = badge.length * 0.36 + 0.7;
            return (
              <g transform={`translate(${lastBlock.x / 100} ${-(n + 1.75 + p * 0.9)}) scale(${0.7 + 0.3 * pop})`} opacity={1 - clamp01((p - 0.7) / 0.3)} pointerEvents="none">
                <rect x={-bw / 2} y={-0.42} width={bw} height={0.84} rx={0.42} fill={milestone ? "#FCC419" : "#d8f5e9"} stroke={INK} strokeWidth={3} vectorEffect="non-scaling-stroke" />
                <text x={0} y={0.2} textAnchor="middle" fontSize={0.56} fontWeight={700} fill={INK} className="font-display">{badge}</text>
              </g>
            );
          })()}

          {/* the part that topples */}
          {toppled && !toppled.miss && (
            <g transform={toppleTransform} opacity={toppleOpacity}>
              {state.blocks.map((b, i) => {
                const L = i + 1;
                if (L < fallGroupFrom || L === animIdx) return null;
                return <BlockRect key={i} b={b} bottom={L} color={hex(b.by)} />;
              })}
            </g>
          )}

          {/* drop guide */}
          {cx !== null && reload >= 1 && (
            <line x1={cx} x2={cx} y1={-(hookBottom - 0.1)} y2={-(topY + 0.05)} stroke={INK} strokeWidth={2} strokeDasharray="4 6" opacity={myTurn ? 0.45 : 0.2} vectorEffect="non-scaling-stroke" />
          )}

          {/* falling block (from the crane, or a miss sliding past) */}
          {n > 0 && (animIdx === n || toppled?.miss) && (() => {
            const b = state.blocks[n - 1];
            let bottom = fallingBottom;
            let x = b.x / 100;
            let rot = 0;
            let op = 1;
            if (toppled?.miss && landed) {
              const t = Math.max(0, toppleT);
              bottom = n - 4 * t - 10 * t * t;
              x += toppled.dir * t * 1.4;
              rot = toppled.dir * t * 160;
              op = 1 - clamp01((t - 1.4) / 0.4);
            }
            return (
              <g transform={`rotate(${rot} ${x} ${-(bottom + 0.5)})`} opacity={op}>
                <BlockRect b={{ ...b, x: x * 100 }} bottom={bottom} color={hex(b.by)} />
              </g>
            );
          })()}

          {/* crane */}
          <line x1={-wu} x2={wu} y1={-railY} y2={-railY} stroke={INK} strokeWidth={5} vectorEffect="non-scaling-stroke" />
          <line x1={-wu} x2={wu} y1={-railY} y2={-railY} stroke="#FCC419" strokeWidth={2} strokeDasharray="8 8" vectorEffect="non-scaling-stroke" />
          {cx !== null && (
            <g>
              <rect x={cx - 0.45} y={-railY - 0.22} width={0.9} height={0.44} rx={0.1} fill="#FCC419" stroke={INK} strokeWidth={3} vectorEffect="non-scaling-stroke" />
              <g transform={`rotate(${hangAngle} ${cx} ${-railY})`}>
                <line x1={cx} x2={cx} y1={-railY + 0.22} y2={-(hookBottom + 1.15)} stroke={INK} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                <path d={`M ${cx - 0.35} ${-(hookBottom + 1)} L ${cx} ${-(hookBottom + 1.2)} L ${cx + 0.35} ${-(hookBottom + 1)}`} fill="none" stroke={INK} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                <g opacity={reload} transform={`translate(0 ${(1 - reload) * -0.6})`}>
                  <BlockRect b={{ x: cx * 100, w: nextW * 100, by: active }} bottom={hookBottom} color={hex(active)} />
                </g>
              </g>
            </g>
          )}
          {/* crane range markers on the rail */}
          {[-craneRange(state.turn), craneRange(state.turn)].map((x) => (
            <circle key={x} cx={x} cy={-railY} r={0.12} fill={INK} />
          ))}
        </svg>

        {toppled && toppleT > TEETER && (
          <div className="pointer-events-none absolute inset-x-0 top-[12%] flex justify-center">
            <span className="pop-in rounded-2xl border-[3px] border-ink bg-berry px-5 py-2 font-display text-3xl font-bold text-white shadow-[0_5px_0_#3d2c3e] sm:text-4xl">
              {toppled.miss ? "Missed!" : "TIMBER!"}
            </span>
          </div>
        )}
        {myTurn && !toppled && (!solo || state.turn === 0) && elapsed >= cueFrom && elapsed < cueFrom + 1.4 && (
          <div className="pointer-events-none absolute inset-x-0 top-[22%] flex justify-center">
            <span className="pop-in rounded-full border-[3px] border-ink px-4 py-1 font-display text-xl font-bold" style={{ background: lighten(hex(active), 0.5) }}>
              Your drop!
            </span>
          </div>
        )}
      </div>

      <div className="border-t-[3px] border-ink px-3 py-2 text-center font-display font-semibold"
        style={{ background: toppled ? "#ffe8a3" : lighten(hex(active), 0.7) }}>
        <span key={nudge.k} className={`inline-block ${nudge.k ? "sd-nudge" : ""}`}>{now - nudge.at < 1.6 && !myTurn && live ? `Not your turn yet · ${hint}` : hint}</span>
      </div>
      <style>{SD_CSS}</style>
    </div>
  );
}

const SD_CSS = `
@keyframes sd-nudge { 0%, 100% { transform: none; } 20% { transform: translateX(-6px); } 40% { transform: translateX(6px); } 60% { transform: translateX(-4px); } 80% { transform: translateX(3px); } }
.sd-nudge { animation: sd-nudge 360ms ease-in-out; }
@media (prefers-reduced-motion: reduce) { .sd-nudge { animation: none; } }
`;

function rampLabel(d: number) {
  return d < 0.25 ? "Warm-up" : d < 0.6 ? "Getting tricky" : d < 1 ? "Hard" : "Max difficulty";
}

function BaseBlock() {
  return (
    <g>
      <rect x={-2} y={-1} width={4} height={1} rx={0.12} fill="#B08262" stroke={INK} strokeWidth={3} vectorEffect="non-scaling-stroke" />
      <rect x={-1.8} y={-0.9} width={3.6} height={0.16} rx={0.08} fill={lighten("#B08262", 0.35)} />
      <line x1={-1.3} x2={-1.3} y1={-0.6} y2={-0.1} stroke={darken("#B08262", 0.25)} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      <line x1={0.9} x2={0.9} y1={-0.55} y2={-0.15} stroke={darken("#B08262", 0.25)} strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

function BlockRect({ b, bottom, color }: { b: Block; bottom: number; color: string }) {
  const w = b.w / 100;
  const x = b.x / 100 - w / 2;
  const y = -(bottom + 1);
  return (
    <g>
      <rect x={x} y={y} width={w} height={1} rx={0.12} fill={color} stroke={INK} strokeWidth={3} vectorEffect="non-scaling-stroke" />
      <rect x={x + 0.12} y={y + 0.1} width={Math.max(0, w - 0.24)} height={0.16} rx={0.08} fill={lighten(color, 0.45)} />
      <rect x={x + 0.12} y={y + 0.78} width={Math.max(0, w - 0.24)} height={0.1} rx={0.05} fill={darken(color, 0.15)} opacity={0.6} />
    </g>
  );
}

function Cloud({ x, y }: { x: number; y: number }) {
  return (
    <g opacity={0.9}>
      <ellipse cx={x} cy={y} rx={1.1} ry={0.42} fill="#fff" />
      <ellipse cx={x + 0.55} cy={y - 0.25} rx={0.6} ry={0.4} fill="#fff" />
      <ellipse cx={x - 0.5} cy={y - 0.15} rx={0.5} ry={0.32} fill="#fff" />
    </g>
  );
}

function WindArrow({ wind }: { wind: number }) {
  const dir = wind >= 0 ? 1 : -1;
  return (
    <svg width={30} height={14} viewBox="-15 -7 30 14" aria-label={wind >= 0 ? "blowing right" : "blowing left"}>
      <g transform={`scale(${dir} 1)`}>
        <path d="M -12 0 L 8 0 M 2 -5 L 9 0 L 2 5" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
