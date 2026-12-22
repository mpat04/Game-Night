"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode, type Ref } from "react";
import { useCountdown } from "../useCountdown";
import type { BoardProps } from "../types";
import { getColor, lighten } from "@/lib/colors";
import { isBot, tableSeats } from "../shared/cards/seats";
import { Burst, INK, ShipArt, Splash, WATER, WATER_ALT } from "./art";
import {
  answerFire, botLayout, botShot, COLS, coord, randomLayout, shipCells, shipFits, shipName, sonarCount, validLayout,
  type Cell, type Move, type Pending, type Ping, type Seat, type Ship, type Shot, type State, type Waters,
} from "./logic";

type Props = BoardProps<State, Move>;

const CSS = `
.fh-pop{animation:fh-pop .45s cubic-bezier(.2,.9,.3,1.4) both}
@keyframes fh-pop{0%{transform:scale(.2) rotate(-40deg);opacity:0}60%{transform:scale(1.3) rotate(10deg);opacity:1}100%{transform:scale(1) rotate(0)}}
.fh-splash{animation:fh-splash .55s ease-out both}
@keyframes fh-splash{0%{transform:scale(.2);opacity:0}55%{transform:scale(1.25);opacity:1}100%{transform:scale(1)}}
.fh-sink{animation:fh-sink 1.6s ease-in-out both}
@keyframes fh-sink{0%{transform:translateY(0) rotate(0)}25%{transform:translateY(-6%) rotate(4deg)}100%{transform:translateY(5%) rotate(-3deg)}}
.fh-bob{animation:fh-bob 3.2s ease-in-out infinite}
@keyframes fh-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3%)}}
.fh-ring{animation:fh-ring 1.1s ease-out both}
@keyframes fh-ring{0%{transform:scale(.6);opacity:.9}100%{transform:scale(1.6);opacity:0}}
.fh-aim{animation:fh-aim 1s ease-in-out infinite}
@keyframes fh-aim{0%,100%{transform:scale(1)}50%{transform:scale(.82)}}
.fh-drop{animation:fh-drop .6s ease-in infinite}
@keyframes fh-drop{0%{transform:translateY(-120%) scale(.6);opacity:0}30%{opacity:1}100%{transform:translateY(0) scale(1);opacity:1}}
.fh-banner{animation:fh-banner 2.8s ease-out both;pointer-events:none}
@keyframes fh-banner{0%{transform:translate(-50%,-50%) scale(.3) rotate(-10deg);opacity:0}12%{transform:translate(-50%,-50%) scale(1.15) rotate(3deg);opacity:1}22%{transform:translate(-50%,-50%) scale(1) rotate(-2deg)}82%{opacity:1;transform:translate(-50%,-50%) scale(1) rotate(-2deg)}100%{opacity:0;transform:translate(-50%,-62%) scale(.96) rotate(-2deg)}}
.fh-flash{animation:fh-flash .65s ease-out both}
@keyframes fh-flash{0%{transform:scale(.25);opacity:1}60%{opacity:.85}100%{transform:scale(1.15);opacity:0}}
.fh-ripple{animation:fh-ripple .9s ease-out both}
@keyframes fh-ripple{0%{transform:scale(.2);opacity:.95}100%{transform:scale(1);opacity:0}}
@media (prefers-reduced-motion: reduce){.fh-pop,.fh-splash,.fh-sink,.fh-bob,.fh-ring,.fh-aim,.fh-drop,.fh-flash,.fh-ripple{animation:none}.fh-flash,.fh-ripple{display:none}.fh-banner{animation-duration:2.8s;animation-timing-function:steps(1,end)}}
`;

const hexOf = (color: string) => getColor(color).hex;
const has = (list: { x: number; y: number }[], x: number, y: number) => list.some((c) => c.x === x && c.y === y);

function shipFromCells(cells: Cell[]): Ship {
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  const horiz = ys.every((v) => v === ys[0]);
  return { x: Math.min(...xs), y: Math.min(...ys), len: cells.length, dir: horiz ? "h" : "v" };
}

// ---- grid ---------------------------------------------------------------------

type ShipDraw = { key: string; ship: Ship; color: string; tone?: "afloat" | "sunk" | "ghost" | "bad"; className?: string; selected?: boolean; lifted?: boolean };

function Grid({ size, ships = [], shots = [], shotColor = "#FF7A6B", pings = [], pingColor = "#FF7A6B", labels = false, aim, pending,
  preview, onCell, onHover, canTarget, boardRef, boardHandlers, boardStyle, label, compact = false, gridRef, fx }: {
  size: number; ships?: ShipDraw[]; shots?: Shot[]; shotColor?: string; pings?: Ping[]; pingColor?: string; labels?: boolean;
  aim?: Cell | null; pending?: Pending | null; preview?: { x: number; y: number; kind: "fire" | "sonar" } | null;
  onCell?: (x: number, y: number, pointerType: string) => void; onHover?: (c: Cell | null) => void; canTarget?: (x: number, y: number) => boolean;
  boardRef?: Ref<HTMLDivElement>; boardHandlers?: Record<string, (e: RPointerEvent<HTMLDivElement>) => void>; boardStyle?: CSSProperties;
  label: string; compact?: boolean; gridRef?: Ref<HTMLDivElement>;
  /** One-off effect for the shot that just landed: a fiery flash on a hit, ripples on a miss. */
  fx?: { key: string; x: number; y: number; hit: boolean; color: string } | null;
}) {
  const pct = (n: number) => `${(n / size) * 100}%`;
  const lastPointer = useRef("mouse");
  const box = (x: number, y: number, w = 1, h = 1): CSSProperties => ({ position: "absolute", left: pct(x), top: pct(y), width: pct(w), height: pct(h) });
  return (
    <div ref={gridRef} className={`relative ${labels ? "pl-4 pt-4 sm:pl-5 sm:pt-5" : ""}`}>
      {labels && (
        <div className="pointer-events-none absolute left-4 right-0 top-0 h-4 sm:left-5 sm:h-5">
          {Array.from({ length: size }, (_, i) => (
            <span key={`c${i}`} className="absolute top-0 flex h-full items-center justify-center font-display text-[10px] font-semibold text-ink-soft sm:text-xs"
              style={{ left: `${(i / size) * 100}%`, width: `${100 / size}%` }}>{COLS[i]}</span>
          ))}
        </div>
      )}
      <div
        ref={boardRef}
        role="grid"
        aria-label={label}
        className={`relative aspect-square w-full select-none overflow-hidden border-[3px] border-ink ${compact ? "rounded-lg" : "rounded-xl"}`}
        style={{ background: WATER, boxShadow: compact ? "0 3px 0 #3d2c3e" : "0 4px 0 #3d2c3e", ...boardStyle }}
        onPointerLeave={() => onHover?.(null)}
        {...boardHandlers}
      >
        {Array.from({ length: size * size }, (_, k) => {
          const x = k % size;
          const y = Math.floor(k / size);
          const target = !!onCell && (canTarget ? canTarget(x, y) : true);
          const style: CSSProperties = {
            ...box(x, y),
            background: (x + y) % 2 ? WATER_ALT : WATER,
            borderRight: x < size - 1 ? "1px solid rgba(255,255,255,.55)" : undefined,
            borderBottom: y < size - 1 ? "1px solid rgba(255,255,255,.55)" : undefined,
          };
          const wave = !compact && (x * 7 + y * 3) % 9 === 0;
          const content = wave ? (
            <svg viewBox="0 0 10 10" width="100%" height="100%" aria-hidden className="opacity-50">
              <path d="M2.5 6 q1.25 -1.4 2.5 0 t2.5 0" fill="none" stroke="#fff" strokeWidth={0.7} strokeLinecap="round" />
            </svg>
          ) : null;
          if (!onCell) return <div key={k} style={style}>{content}</div>;
          return (
            <button
              key={k}
              type="button"
              aria-label={coord(x, y)}
              disabled={!target}
              className={`outline-none ${target ? "cursor-crosshair hover:brightness-95 focus-visible:z-10 focus-visible:ring-4 focus-visible:ring-berry/60" : "cursor-default"}`}
              style={style}
              onPointerDown={(e) => { lastPointer.current = e.pointerType; }}
              onPointerEnter={(e) => { if (e.pointerType === "mouse") onHover?.([x, y]); }}
              onClick={() => onCell(x, y, lastPointer.current)}
            >{content}</button>
          );
        })}
        {preview && (
          preview.kind === "sonar" ? (
            <div className="pointer-events-none rounded-lg border-[3px] border-dashed" style={{ ...box(preview.x - 1, preview.y - 1, 3, 3), borderColor: pingColor, background: `${pingColor}22` }} />
          ) : (
            <div className="pointer-events-none rounded-md border-[3px]" style={{ ...box(preview.x, preview.y), borderColor: shotColor, background: `${shotColor}22` }} />
          )
        )}
        {ships.map((d) => (
          <div key={d.key} className={`pointer-events-none ${d.className ?? ""}`}
            style={{ ...box(d.ship.x, d.ship.y, d.ship.dir === "h" ? d.ship.len : 1, d.ship.dir === "v" ? d.ship.len : 1), zIndex: d.lifted ? 5 : 1,
              filter: d.lifted ? "drop-shadow(0 4px 0 rgba(61,44,62,.35))" : undefined }}>
            {d.selected && <div className="absolute -inset-0.5 rounded-lg border-[3px] border-dashed border-berry" />}
            <ShipArt len={d.ship.len} dir={d.ship.dir} color={d.color} tone={d.tone} />
          </div>
        ))}
        {shots.map((s) => (
          <div key={`s${s.x},${s.y}`} className="pointer-events-none grid place-items-center" style={{ ...box(s.x, s.y), zIndex: 2 }}>
            <div className={s.hit ? "fh-pop" : "fh-splash"} style={{ width: s.hit ? "86%" : "78%", height: s.hit ? "86%" : "78%" }}>
              {s.hit ? <Burst color={shotColor} /> : <Splash />}
            </div>
          </div>
        ))}
        {fx && (
          <div key={fx.key} className="pointer-events-none" style={{ ...box(fx.x - 1, fx.y - 1, 3, 3), zIndex: 3 }}>
            {fx.hit ? (
              <div className="fh-flash absolute inset-0 rounded-full"
                style={{ background: `radial-gradient(circle, #fff7d6 0 18%, #ffd43b 30%, ${fx.color} 52%, transparent 70%)` }} />
            ) : (
              <>
                <div className="fh-ripple absolute inset-[8%] rounded-full border-[3px] border-white" />
                <div className="fh-ripple absolute inset-[8%] rounded-full border-2 border-white/80" style={{ animationDelay: ".22s" }} />
              </>
            )}
          </div>
        )}
        {pings.map((p) => (
          <div key={`p${p.x},${p.y}`} className="pointer-events-none" style={{ ...box(p.x - 1, p.y - 1, 3, 3), zIndex: 3 }}>
            <div className="absolute inset-[3%] rounded-lg border-2 border-dashed" style={{ borderColor: pingColor, background: `${pingColor}14` }} />
            <div className="fh-pop absolute left-1/2 top-1/2 grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[3px] bg-paper font-display font-bold leading-none text-ink"
              style={{ borderColor: pingColor, width: "30%", height: "30%", fontSize: compact ? "9px" : "clamp(11px, 2.6vw, 17px)" }}
              title={`Sonar ${coord(p.x, p.y)}: ${p.count}`}>
              {p.count}
            </div>
          </div>
        ))}
        {aim && (
          <div className="pointer-events-none grid place-items-center" style={{ ...box(aim[0], aim[1]), zIndex: 4 }}>
            <svg viewBox="0 0 10 10" width="92%" height="92%" className="fh-aim" aria-hidden>
              <circle cx={5} cy={5} r={3.8} fill="none" stroke={shotColor} strokeWidth={1.1} />
              <path d="M5 0.3V2.6M5 7.4V9.7M0.3 5H2.6M7.4 5H9.7" stroke={INK} strokeWidth={0.9} strokeLinecap="round" />
            </svg>
          </div>
        )}
        {pending && (
          <div className="pointer-events-none grid place-items-center" style={{ ...box(pending.x, pending.y), zIndex: 4 }}>
            {pending.kind === "fire" ? (
              <div className="fh-drop h-1/2 w-1/2 rounded-full border-2 border-ink" style={{ background: shotColor }} />
            ) : (
              <div className="fh-ring h-full w-full rounded-full border-[3px]" style={{ borderColor: pingColor, animationIterationCount: "infinite" }} />
            )}
          </div>
        )}
      </div>
      {labels && (
        <div className="pointer-events-none absolute bottom-0 left-0 top-4 w-4 sm:top-5 sm:w-5">
          {Array.from({ length: size }, (_, i) => (
            <span key={`r${i}`} className="absolute left-0 flex w-full items-center justify-center font-display text-[10px] font-semibold text-ink-soft sm:text-xs"
              style={{ top: `calc(${(i / size) * 100}% + 1px)`, height: `${100 / size}%` }}>{i + 1}</span>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- small pieces ----------------------------------------------------------------

function FleetList({ title, size, fleet, waters }: { title: string; size: number; fleet: number[]; waters: Waters }) {
  const left = fleet.filter((_, i) => !waters.sunk.some((s) => s.idx === i)).length;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 font-display text-sm font-semibold">
        <span>{title}</span><span className="text-xs text-ink-soft">{left} afloat</span>
      </div>
      <ul className="grid gap-1">
        {fleet.map((len, i) => {
          const sunk = waters.sunk.some((s) => s.idx === i);
          return (
            <li key={i} className={`flex items-center gap-2 text-xs font-bold ${sunk ? "text-ink-soft line-through" : ""}`}>
              <span className="inline-block shrink-0" style={{ width: len * 9, height: 10 }}>
                <ShipArt len={len} dir="h" color="#8ec5f0" tone={sunk ? "sunk" : "afloat"} />
              </span>
              <span className="truncate">{shipName(size, i)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TimerChip({ left }: { left: number | null }) {
  if (left === null) return null;
  return (
    <span className={`rounded-full border-2 border-ink px-2 py-0.5 font-display text-sm font-bold tabular-nums ${left <= 5 ? "bg-berry text-white" : "bg-butter"}`}>
      {left}s
    </span>
  );
}

// ---- placement -------------------------------------------------------------------

type Drag = { idx: number; offX: number; offY: number; start: Cell; cand: Ship; moved: boolean };

function rotateShip(size: number, ships: Ship[], i: number): Ship | null {
  const s = ships[i];
  const dir = s.dir === "h" ? "v" : "h";
  for (let k = 0; k < s.len; k++) {
    const c: Ship = { ...s, dir, x: dir === "h" ? s.x - k : s.x, y: dir === "v" ? s.y - k : s.y };
    if (shipFits(size, ships, i, c)) return c;
  }
  return null;
}

function Placement({ size, fleet, ships, setShips, color, onReady, oppName, oppReady }: {
  size: number; fleet: number[]; ships: Ship[]; setShips: (s: Ship[]) => void; color: string;
  onReady: () => void; oppName: string; oppReady: boolean;
}) {
  const [selected, setSelected] = useState<number | null>(0);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  const cellAt = (e: RPointerEvent): Cell => {
    const r = boardRef.current!.getBoundingClientRect();
    const cx = Math.floor(((e.clientX - r.left) / r.width) * size);
    const cy = Math.floor(((e.clientY - r.top) / r.height) * size);
    return [Math.max(0, Math.min(size - 1, cx)), Math.max(0, Math.min(size - 1, cy))];
  };
  const rotate = (i: number) => {
    const r = rotateShip(size, ships, i);
    if (!r) { setNote("No room to turn that one here."); return; }
    setNote(null);
    setShips(ships.map((s, j) => (j === i ? r : s)));
  };

  const handlers = {
    onPointerDown: (e: RPointerEvent<HTMLDivElement>) => {
      const [cx, cy] = cellAt(e);
      const idx = ships.findIndex((s) => shipCells(s).some(([x, y]) => x === cx && y === cy));
      if (idx < 0) {
        if (selected !== null) {
          // Keep the ship on the grid: tapping near an edge slides it in instead of refusing.
          const sel = ships[selected];
          const cand = { ...sel, x: Math.min(cx, size - (sel.dir === "h" ? sel.len : 1)), y: Math.min(cy, size - (sel.dir === "v" ? sel.len : 1)) };
          if (shipFits(size, ships, selected, cand)) { setShips(ships.map((s, j) => (j === selected ? cand : s))); setNote(null); }
          else setNote("Another ship is in the way there.");
        }
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ idx, offX: cx - ships[idx].x, offY: cy - ships[idx].y, start: [cx, cy], cand: ships[idx], moved: false });
    },
    onPointerMove: (e: RPointerEvent<HTMLDivElement>) => {
      if (!drag) return;
      const [cx, cy] = cellAt(e);
      const s = ships[drag.idx];
      const maxX = size - (s.dir === "h" ? s.len : 1);
      const maxY = size - (s.dir === "v" ? s.len : 1);
      const cand = { ...s, x: Math.max(0, Math.min(maxX, cx - drag.offX)), y: Math.max(0, Math.min(maxY, cy - drag.offY)) };
      const moved = drag.moved || cx !== drag.start[0] || cy !== drag.start[1];
      if (cand.x !== drag.cand.x || cand.y !== drag.cand.y || moved !== drag.moved) setDrag({ ...drag, cand, moved });
    },
    onPointerUp: () => {
      if (!drag) return;
      const { idx, cand, moved } = drag;
      setDrag(null);
      if (moved) {
        if (shipFits(size, ships, idx, cand)) { setShips(ships.map((s, j) => (j === idx ? cand : s))); setNote(null); }
        else setNote("Ships can't overlap.");
        setSelected(idx);
      } else if (selected === idx) rotate(idx);
      else setSelected(idx);
    },
    onPointerCancel: () => setDrag(null),
  };

  // Laptop shortcuts: arrows nudge the selected ship, R turns it.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (e: KeyboardEvent) => {
      if (selected === null || drag || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "r" || e.key === "R") { e.preventDefault(); rotate(selected); return; }
      const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      if (!d) return;
      e.preventDefault();
      const cand = { ...ships[selected], x: ships[selected].x + d[0], y: ships[selected].y + d[1] };
      if (shipFits(size, ships, selected, cand)) { setShips(ships.map((s, j) => (j === selected ? cand : s))); setNote(null); }
    };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const draws: ShipDraw[] = ships.map((s, i) => {
    if (drag && drag.idx === i) {
      const ok = shipFits(size, ships, i, drag.cand);
      return { key: `${i}`, ship: drag.cand, color, tone: ok ? "afloat" : "bad", lifted: true };
    }
    return { key: `${i}`, ship: s, color, selected: selected === i };
  });

  return (
    <div className="flex flex-col items-center gap-3 md:flex-row md:items-start md:justify-center md:gap-5">
      <div className="card w-full max-w-[520px] p-3">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="font-display text-xl font-semibold">Hide your fleet</h2>
          <span className="text-xs font-bold text-ink-soft">{size}×{size}</span>
        </div>
        <Grid size={size} labels ships={draws} label="Your fleet placement" boardRef={boardRef} boardHandlers={handlers}
          boardStyle={{ touchAction: "none", cursor: drag ? "grabbing" : "grab" }} />
      </div>
      <div className="card flex w-full max-w-[520px] flex-col gap-2.5 p-3 md:w-72 md:gap-3 md:p-4">
        <p className="text-sm font-semibold leading-snug text-ink-soft">
          <span className="md:hidden">Drag a ship to move it, or pick one and tap where it goes. Tap it again to turn it.</span>
          <span className="hidden md:inline">Drag a ship to move it. Click a ship, then click it again (or press Turn) to rotate. Keys: arrows move, R turns.</span>
        </p>
        <ul className="flex flex-wrap gap-1 md:flex-col md:flex-nowrap">
          {fleet.map((len, i) => (
            <li key={i} className="md:w-full">
              <button type="button" onClick={() => setSelected(i)} aria-pressed={selected === i}
                className={`flex min-h-10 w-full items-center gap-2 rounded-lg border-2 px-2 py-1 text-left text-sm font-bold transition-colors ${selected === i ? "border-ink bg-butter" : "border-line hover:bg-cream md:border-transparent"}`}>
                <span className="inline-block shrink-0" style={{ width: len * 11, height: 12 }}><ShipArt len={len} dir="h" color={color} /></span>
                {shipName(size, i)} <span className="hidden text-ink-soft md:inline">· {len}</span>
              </button>
            </li>
          ))}
        </ul>
        {note && <p className="rounded-lg bg-butter px-2 py-1 text-sm font-bold" role="status">{note}</p>}
        {/* On phones the grid fills the screen, so keep the buttons pinned within thumb reach. */}
        <div className="sticky bottom-2 z-10 -mx-1 grid grid-cols-[1fr_1fr_1.4fr] gap-2 rounded-2xl bg-paper p-1 md:static md:mx-0 md:grid-cols-2 md:p-0">
          <button className="btn btn-secondary btn-small" disabled={selected === null} onClick={() => selected !== null && rotate(selected)}>Turn</button>
          <button className="btn btn-secondary btn-small" onClick={() => { setShips(randomLayout(size, fleet, Math.random)); setNote(null); }}>Shuffle</button>
          <button className="btn btn-primary btn-small md:col-span-2 md:py-3 md:text-lg" onClick={onReady}>Ready!</button>
        </div>
        <p className="text-center text-xs font-bold text-ink-soft">{oppReady ? `${oppName} is ready and waiting.` : `${oppName} is still placing.`}</p>
      </div>
    </div>
  );
}

// ---- main board ------------------------------------------------------------------

type Stored = { ships: Ship[] };

function loadShips(key: string, size: number, fleet: number[]): Ship[] | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(key) ?? "null") as Stored | null;
    return raw && validLayout(size, fleet, raw.ships) ? raw.ships : null;
  } catch { return null; }
}

export function Board(props: Props) {
  return <FleetHuntBoard key={props.roundKey} {...props} />;
}

function FleetHuntBoard({ state, settings, seats: humanSeats, mySeat, seed, sendMove, sendSignal, onSignal, roundKey, outcome, opponentOnline }: Props) {
  const { size, fleet, waters, pending, last } = state;
  // Solo games put the computer in the second seat; it isn't in the lobby, so draw its seat here.
  const seats = tableSeats(state.players, humanSeats);
  const botSeat: Seat | null = isBot(state.players[1]) ? 1 : isBot(state.players[0]) ? 0 : null;
  const [botShips] = useState(() => (botSeat === null ? null : botLayout(state, seed)));
  const storeKey = `fleet-hunt:${roundKey}`;
  const [{ ships, lost }, setLayout] = useState<{ ships: Ship[] | null; lost: boolean }>(() => {
    if (mySeat === null) return { ships: null, lost: false };
    const saved = loadShips(storeKey, size, fleet);
    if (saved) return { ships: saved, lost: false };
    return { ships: randomLayout(size, fleet, Math.random), lost: state.ready[mySeat] };
  });
  const setShips = (s: Ship[]) => setLayout({ ships: s, lost: false });
  useEffect(() => {
    if (ships && !lost) try { sessionStorage.setItem(storeKey, JSON.stringify({ ships } satisfies Stored)); } catch { /* full */ }
  }, [ships, lost, storeKey]);

  const hex = [hexOf(seats[0].color), hexOf(seats[1].color)] as const;
  const opp: Seat | null = mySeat === null ? null : mySeat === 0 ? 1 : 0;
  const name = (s: Seat) => (s === mySeat ? "You" : seats[s].nickname);

  // Defender: answer incoming shots and pings from the private layout.
  useEffect(() => {
    if (!pending || mySeat === null || pending.by === mySeat || !ships || lost || outcome) return;
    const t = setTimeout(() => {
      if (pending.kind === "fire") sendMove(answerFire(ships, waters[mySeat], pending.x, pending.y));
      else sendMove({ type: "sonarReport", count: sonarCount(ships, pending.x, pending.y) });
    }, 600);
    return () => clearTimeout(t);
  }, [pending, mySeat, ships, lost, outcome, waters, sendMove]);

  // Solo: this device plays the computer. It answers your shots from its own fleet and fires back.
  useEffect(() => {
    if (botSeat === null || !botShips || mySeat === null || outcome || state.phase !== "battle") return;
    let move: Move | null = null;
    let delay = 600;
    if (pending && pending.by !== botSeat) {
      move = pending.kind === "fire"
        ? answerFire(botShips, waters[botSeat], pending.x, pending.y)
        : { type: "sonarReport", count: sonarCount(botShips, pending.x, pending.y) };
    } else if (!pending && state.turn === botSeat) {
      const c = botShot(state, waters[botSeat === 0 ? 1 : 0], Math.random);
      if (c) move = { type: "fire", x: c[0], y: c[1] };
      delay = 800 + Math.random() * 700;
    }
    if (!move) return;
    const m = move;
    const t = setTimeout(() => sendMove({ type: "bot", move: m }), delay);
    return () => clearTimeout(t);
  }, [botSeat, botShips, mySeat, outcome, state, pending, waters, sendMove]);

  // After the game: show everyone the fleets that were still hidden.
  const [reveals, setReveals] = useState<[Ship[] | null, Ship[] | null]>([null, null]);
  useEffect(() => onSignal((from, data) => {
    const d = data as { t?: string; seat?: number; ships?: unknown };
    if (d?.t !== "reveal" || (d.seat !== 0 && d.seat !== 1) || state.players[d.seat] !== from) return;
    if (!validLayout(size, fleet, d.ships)) return;
    const seat = d.seat;
    const list = d.ships;
    setReveals((r) => (r[seat] ? r : seat === 0 ? [list, r[1]] : [r[0], list]));
  }), [onSignal, state.players, size, fleet]);
  useEffect(() => {
    if (!outcome || mySeat === null || !ships || lost) return;
    const send = () => sendSignal({ t: "reveal", seat: mySeat, ships });
    send();
    const t = setInterval(send, 3000);
    return () => clearInterval(t);
  }, [outcome, mySeat, ships, lost, sendSignal]);

  // Turn timer.
  const timerSecs = Number(settings.timer) || 0;
  const timerKey = state.phase === "battle" && !pending && state.winner === null && timerSecs && state.turn !== botSeat ? state.turnNo : null;
  const left = useCountdown(timerKey, timerSecs);
  useEffect(() => {
    if (left !== 0 || timerKey === null || mySeat === null) return;
    const mine = state.turn === mySeat;
    const t = setTimeout(() => sendMove({ type: "timeout", turn: timerKey }), mine ? 0 : opponentOnline ? 15000 : 5000);
    return () => clearTimeout(t);
  }, [left, timerKey, mySeat, state.turn, opponentOnline, sendMove]);

  // Shake the grid that just got hit (not on first render / refresh).
  const [mountN] = useState(() => last?.n ?? -1);
  const gridRefs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  useEffect(() => {
    if (!last || last.n === mountN || last.kind !== "shot" || !last.hit) return;
    const el = gridRefs[last.by === 0 ? 1 : 0].current;
    const big = last.sunkIdx !== null;
    el?.animate?.([
      { transform: "translate(0,0)" }, { transform: `translate(${big ? -7 : -4}px,2px)` }, { transform: `translate(${big ? 6 : 4}px,-2px)` },
      { transform: "translate(-3px,1px)" }, { transform: "translate(0,0)" },
    ], { duration: big ? 520 : 360, easing: "ease-in-out" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs are stable
  }, [last, mountN]);

  // ---- interaction (shooter) ----
  const [mode, setMode] = useState<"fire" | "sonar">("fire");
  const [aim, setAim] = useState<{ x: number; y: number; n: number; mode: string } | null>(null);
  const [hover, setHover] = useState<Cell | null>(null);
  const battle = state.phase === "battle" && state.winner === null;
  const myTurn = battle && mySeat !== null && state.turn === mySeat && !pending;
  const sonarLeft = mySeat === null ? 0 : state.sonarLeft[mySeat];
  const effMode: "fire" | "sonar" = mode === "sonar" && sonarLeft > 0 ? "sonar" : "fire";
  const target = opp === null ? null : waters[opp];
  const canTarget = (x: number, y: number) =>
    !!target && myTurn && (effMode === "fire" ? !has(target.shots, x, y) : !has(target.pings, x, y));
  const liveAim = aim && aim.n === state.turnNo && aim.mode === effMode && myTurn ? aim : null;
  const shoot = (x: number, y: number) => {
    sendMove(effMode === "fire" ? { type: "fire", x, y } : { type: "sonar", x, y });
    setAim(null);
    setMode("fire");
  };
  const onTarget = (x: number, y: number, pointerType: string) => {
    if (!canTarget(x, y)) return;
    if (pointerType !== "mouse" && !(liveAim && liveAim.x === x && liveAim.y === y)) {
      setAim({ x, y, n: state.turnNo, mode: effMode });
      return;
    }
    shoot(x, y);
  };

  // ---- derived drawing ----
  const sunkDraws = (s: Seat): ShipDraw[] => waters[s].sunk.map((k) => ({
    key: `sunk${k.idx}`, ship: shipFromCells(k.cells), color: hex[s], tone: "sunk",
    className: last?.kind === "shot" && last.sunkIdx === k.idx && last.by !== s && last.n !== mountN ? "fh-sink" : "",
  }));
  const fxFor = (s: Seat) =>
    last?.kind === "shot" && last.by !== s && last.n !== mountN
      ? { key: `fx${last.n}`, x: last.x, y: last.y, hit: last.hit, color: hex[last.by] }
      : null;
  const revealDraws = (s: Seat): ShipDraw[] => {
    const r = outcome ? reveals[s] ?? (s === botSeat ? botShips : null) : null;
    if (!r) return [];
    const sunkKeys = new Set(waters[s].sunk.map((k) => shipCells(shipFromCells(k.cells)).join("|")));
    return r.filter((sh) => !sunkKeys.has(shipCells(sh).join("|"))).map((sh, i) => ({ key: `rev${i}`, ship: sh, color: hex[s], tone: "ghost" }));
  };

  const status = statusLine();
  function statusLine(): { head: string; sub: string | null } {
    const ev = eventText();
    if (outcome) {
      const w = state.winner!;
      return { head: w === mySeat ? "Victory! Their whole fleet is down." : mySeat === null ? `${seats[w].nickname} sank the whole fleet!` : "Your fleet went down.", sub: ev };
    }
    if (pending) {
      const verb = pending.kind === "fire" ? "Firing at" : "Sonar ping at";
      const defender: Seat = pending.by === 0 ? 1 : 0;
      if (pending.by === mySeat) {
        return { head: `${verb} ${coord(pending.x, pending.y)}…`, sub: opponentOnline ? ev : `Waiting for ${seats[defender].nickname} to come back and report.` };
      }
      if (defender === mySeat) return { head: pending.kind === "fire" ? `Incoming at ${coord(pending.x, pending.y)}!` : `Sonar ping near ${coord(pending.x, pending.y)}…`, sub: ev };
      return { head: `${seats[pending.by].nickname}: ${verb.toLowerCase()} ${coord(pending.x, pending.y)}…`, sub: ev };
    }
    if (myTurn) return { head: effMode === "sonar" ? "Pick a cell to ping." : "Your shot! Pick a cell.", sub: ev };
    return { head: `${seats[state.turn].nickname} is aiming…`, sub: ev };
  }
  function eventText(): string | null {
    const e = last;
    if (!e) return state.again ? "A hit lets you shoot again." : null;
    const who = name(e.by);
    if (e.kind === "skip") return e.by === mySeat ? "Time's up! Your turn was skipped." : `${who} ran out of time.`;
    if (e.kind === "ping") return `${who} pinged ${coord(e.x, e.y)}: ${e.count} ship ${e.count === 1 ? "cell" : "cells"} nearby.`;
    const victim: Seat = e.by === 0 ? 1 : 0;
    const whose = victim === mySeat ? "your" : `${seats[victim].nickname}'s`;
    if (e.sunkIdx !== null) return `${who} sank ${whose} ${shipName(size, e.sunkIdx)}!`;
    const again = e.hit && state.again && state.turn === e.by && !outcome ? " Shoot again!" : "";
    return e.hit ? `${who} hit at ${coord(e.x, e.y)}!${again}` : `${who} missed at ${coord(e.x, e.y)}.`;
  }

  const banner = last && last.kind === "shot" && last.sunkIdx !== null && last.n !== mountN ? (
    <div key={`b${last.n}`} className="fh-banner absolute left-1/2 top-[38%] z-20 w-max max-w-[90%]">
      <div className="card px-6 py-3 text-center" style={{ background: lighten(hex[last.by], 0.55) }}>
        <div className="font-display text-4xl font-bold tracking-wide sm:text-5xl" style={{ color: INK }}>Sunk!</div>
        <div className="font-display text-base font-semibold sm:text-lg">
          {last.by === mySeat ? `You sank ${seats[last.by === 0 ? 1 : 0].nickname}'s ${shipName(size, last.sunkIdx)}`
            : (last.by === 0 ? 1 : 0) === mySeat ? `${seats[last.by].nickname} sank your ${shipName(size, last.sunkIdx)}`
              : `${seats[last.by].nickname} sank the ${shipName(size, last.sunkIdx)}`}
        </div>
      </div>
    </div>
  ) : null;

  const statusBar = (
    <div className="card flex items-center gap-3 px-4 py-2.5" role="status" aria-live="polite">
      <div className="min-w-0 flex-1">
        <div className="font-display text-lg font-semibold leading-tight sm:text-xl">{status.head}</div>
        {status.sub && <div className="text-sm font-semibold text-ink-soft">{status.sub}</div>}
      </div>
      <TimerChip left={timerKey !== null ? left : null} />
    </div>
  );

  // ---- placement phase ----
  if (state.phase === "place") {
    if (mySeat === null) {
      return (
        <div className="card mx-auto max-w-md p-6 text-center">
          <style>{CSS}</style>
          <div className="fh-bob mx-auto mb-3 h-10 w-40"><ShipArt len={4} dir="h" color={hex[0]} /></div>
          <h2 className="font-display text-2xl font-semibold">Fleets are setting sail…</h2>
          <ul className="mt-3 flex justify-center gap-4 font-bold">
            {seats.map((s, i) => <li key={s.playerId}>{s.nickname}: {state.ready[i] ? "ready" : "placing"}</li>)}
          </ul>
        </div>
      );
    }
    if (!state.ready[mySeat]) {
      return (
        <>
          <style>{CSS}</style>
          <Placement size={size} fleet={fleet} ships={ships!} setShips={setShips} color={hex[mySeat]}
            oppName={seats[opp!].nickname} oppReady={state.ready[opp!]}
            onReady={() => {
              try { sessionStorage.setItem(storeKey, JSON.stringify({ ships: ships! } satisfies Stored)); } catch { /* full */ }
              sendMove({ type: "ready" });
            }} />
        </>
      );
    }
    return (
      <div className="mx-auto flex max-w-sm flex-col gap-3">
        <style>{CSS}</style>
        <div className="card p-4 text-center">
          <h2 className="font-display text-xl font-semibold">Fleet hidden!</h2>
          <p className="text-sm font-bold text-ink-soft">Waiting for {seats[opp!].nickname} to finish placing…</p>
        </div>
        <div className="card p-3">
          <Grid size={size} labels label="Your fleet" ships={(ships ?? []).map((s, i) => ({ key: `${i}`, ship: s, color: hex[mySeat], className: "fh-bob" }))} />
        </div>
      </div>
    );
  }

  // ---- battle: spectator ----
  if (mySeat === null) {
    return (
      <div className="relative flex flex-col gap-3">
        <style>{CSS}</style>
        {statusBar}
        <div className="grid gap-3 md:grid-cols-2">
          {([0, 1] as Seat[]).map((s) => {
            const shooter: Seat = s === 0 ? 1 : 0;
            return (
              <div key={s} className="card p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold">{seats[s].nickname}&apos;s waters</h2>
                  <span className="text-xs font-bold text-ink-soft">{state.sonarLeft[shooter] > 0 ? `${seats[shooter].nickname}: ${state.sonarLeft[shooter]} sonar` : ""}</span>
                </div>
                <Grid size={size} labels label={`${seats[s].nickname}'s waters`} gridRef={gridRefs[s]}
                  ships={[...revealDraws(s), ...sunkDraws(s)]} shots={waters[s].shots} shotColor={hex[shooter]} fx={fxFor(s)}
                  pings={waters[s].pings} pingColor={hex[shooter]} pending={pending && pending.by === shooter ? pending : null} />
                <div className="mt-2"><FleetList title="Fleet" size={size} fleet={fleet} waters={waters[s]} /></div>
              </div>
            );
          })}
        </div>
        {banner}
      </div>
    );
  }

  // ---- battle: player ----
  const me = mySeat;
  const o = opp!;
  const myHits = new Set(waters[me].shots.filter((s) => s.hit).map((s) => `${s.x},${s.y}`));
  const myDraws: ShipDraw[] = (ships ?? []).map((s, i) => ({
    key: `m${i}`, ship: s, color: hex[me],
    tone: shipCells(s).every(([x, y]) => myHits.has(`${x},${y}`)) ? "sunk" : "afloat",
  }));
  // Aimed sonar (touch) still shows the 3×3 it will count.
  const preview = myTurn && liveAim && effMode === "sonar" ? { x: liveAim.x, y: liveAim.y, kind: effMode }
    : myTurn && hover && canTarget(hover[0], hover[1]) && !liveAim ? { x: hover[0], y: hover[1], kind: effMode } : null;

  const modeToggle: ReactNode = (
    <div className="flex items-center gap-1 rounded-xl border-2 border-ink bg-cream p-0.5" role="radiogroup" aria-label="Action">
      {(["fire", "sonar"] as const).map((m) => {
        const disabled = m === "sonar" && sonarLeft === 0;
        const on = effMode === m;
        return (
          <button key={m} type="button" role="radio" aria-checked={on} disabled={disabled || !myTurn}
            onClick={() => { setMode(m); setAim(null); }}
            className={`rounded-lg px-2.5 py-1 font-display text-sm font-semibold transition-colors disabled:opacity-40 ${on ? "bg-ink text-paper" : "hover:bg-butter"}`}>
            {m === "fire" ? "Fire" : `Sonar ×${sonarLeft}`}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="relative flex flex-col gap-3">
      <style>{CSS}</style>
      {statusBar}
      {lost && (
        <p className="rounded-xl border-[3px] border-ink bg-butter px-3 py-2 text-center text-sm font-bold">
          This tab lost your secret fleet chart, so it can&apos;t answer shots. Reopen the tab you placed your fleet in.
        </p>
      )}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-center">
        <section className="card w-full p-3 md:max-w-[500px]">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="truncate font-display text-lg font-semibold">{seats[o].nickname}&apos;s waters</h2>
            {battle && state.sonarLeft[me] + waters[o].pings.length > 0 && modeToggle}
          </div>
          <Grid size={size} labels label={`${seats[o].nickname}'s waters`} gridRef={gridRefs[o]}
            ships={[...revealDraws(o), ...sunkDraws(o)]} shots={waters[o].shots} shotColor={hex[me]} fx={fxFor(o)}
            pings={waters[o].pings} pingColor={hex[me]} onCell={onTarget} onHover={setHover} canTarget={canTarget}
            preview={preview} aim={liveAim ? [liveAim.x, liveAim.y] : null} pending={pending && pending.by === me ? pending : null} />
          <div className="mt-2 flex min-h-9 items-center justify-center gap-2 text-center text-sm font-bold text-ink-soft">
            {liveAim ? (
              <button className="btn btn-primary btn-small" onClick={() => shoot(liveAim.x, liveAim.y)}>
                {effMode === "fire" ? `Fire at ${coord(liveAim.x, liveAim.y)}!` : `Ping ${coord(liveAim.x, liveAim.y)}`}
              </button>
            ) : myTurn ? (
              effMode === "sonar" ? "Sonar counts ship cells in the 3×3 around the cell." : "Pick a cell to fire at."
            ) : null}
          </div>
        </section>
        <aside className="flex flex-row gap-3 md:w-64 md:flex-col">
          <div className="card w-[46%] shrink-0 p-2 md:w-full md:p-3">
            <h3 className="mb-1.5 font-display text-sm font-semibold md:text-base">Your fleet</h3>
            <Grid size={size} compact label="Your fleet" gridRef={gridRefs[me]} ships={myDraws}
              shots={waters[me].shots} shotColor={hex[o]} fx={fxFor(me)} pings={waters[me].pings} pingColor={hex[o]}
              pending={pending && pending.by === o ? pending : null} />
          </div>
          <div className="card flex min-w-0 flex-1 flex-col gap-3 p-2.5 md:p-3">
            <FleetList title={`${seats[o].nickname}'s fleet`} size={size} fleet={fleet} waters={waters[o]} />
            <div className="hidden md:block"><FleetList title="Your fleet" size={size} fleet={fleet} waters={waters[me]} /></div>
          </div>
        </aside>
      </div>
      {banner}
    </div>
  );
}
