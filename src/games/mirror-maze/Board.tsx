"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor, lighten } from "@/lib/colors";
import type { BoardProps } from "../types";
import { DIRS, DX, DY, E, N, OPP, S, W, exits, fmtTime, type Dir, type Move, type State } from "./logic";

const COUNTDOWN_MS = 3000;
const HOLD_STEP_MS = 110; // ~9 cells/s while a key or d-pad button is held
const RUN_STEP_MS = 75; // swipe runs glide a bit faster
const SIGNAL_MS = 100;
const FOG_R = 3.2;

type Pos = { x: number; y: number };
type Saved = { goAt: number; pos: Pos; seen: number[] };
type Peer = { x: number; y: number; ms: number; movedAt: number };
type Sig = { mm: 1; x: number; y: number; ms: number };

const KEYS: Record<string, Dir> = {
  ArrowUp: N, ArrowRight: E, ArrowDown: S, ArrowLeft: W,
  w: N, d: E, s: S, a: W, W: N, D: E, S: S, A: W,
};

function load(key: string): Saved | null {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { return null; }
}

export function Board({ state, settings, seats, myId, mySeat, sendMove, sendSignal, onSignal, roundKey, outcome }: BoardProps<State, Move>) {
  const { size, cells, exit, dist } = state;
  const playing = mySeat !== null;
  const showOpp = settings.showOpponent === true;
  const fog = settings.fog === true && playing && !outcome;
  const limitMs = (Number(settings.timeLimit) || 0) * 1000;
  const storeKey = `mm:${roundKey}`;
  const me = playing ? seats[mySeat] : null;
  const opp = playing ? seats[1 - mySeat] : null;
  const myRec = state.recs[myId];
  const oppRec = opp ? state.recs[opp.playerId] : undefined;

  // ---- local per-device clock & position (survive a refresh) --------------
  const [saved] = useState<Saved>(() => {
    const s = playing ? load(storeKey) : null;
    return s ?? { goAt: Date.now() + COUNTDOWN_MS, pos: { x: state.start % size, y: Math.floor(state.start / size) }, seen: [state.start] };
  });
  const goAt = saved.goAt;
  const [pos, setPos] = useState<Pos>(saved.pos);
  const posRef = useRef(pos);
  const [seen, setSeen] = useState(() => new Set(saved.seen));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);

  const started = now >= goAt;
  const elapsed = Math.max(0, now - goAt);
  const frozen = !playing || !!myRec || !!outcome || !started || (limitMs > 0 && elapsed >= limitMs);
  const frozenRef = useRef(frozen);
  useEffect(() => { frozenRef.current = frozen; }, [frozen]);

  useEffect(() => {
    if (!playing) return;
    try { sessionStorage.setItem(storeKey, JSON.stringify({ goAt, pos, seen: [...seen] })); } catch { /* full */ }
  }, [playing, storeKey, goAt, pos, seen]);

  // ---- peers' positions (ephemeral signals) --------------------------------
  const [peers, setPeers] = useState<Record<string, Peer>>({});
  useEffect(() => onSignal((from, data) => {
    const d = data as Sig;
    if (!d || d.mm !== 1 || typeof d.x !== "number" || typeof d.y !== "number") return;
    setPeers((p) => {
      const old = p[from];
      const moved = !old || old.x !== d.x || old.y !== d.y;
      return { ...p, [from]: { x: d.x, y: d.y, ms: d.ms, movedAt: moved ? Date.now() : old.movedAt } };
    });
  }), [onSignal]);

  // Throttled position broadcast + a slow heartbeat for late joiners.
  const lastSent = useRef(0);
  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const broadcast = useCallback(() => {
    const p = posRef.current;
    lastSent.current = Date.now();
    sendSignal({ mm: 1, x: p.x, y: p.y, ms: Math.max(0, Date.now() - goAt) } satisfies Sig);
  }, [sendSignal, goAt]);
  useEffect(() => {
    if (!playing) return;
    const wait = SIGNAL_MS - (Date.now() - lastSent.current);
    if (wait <= 0) broadcast();
    else if (!trailing.current) trailing.current = setTimeout(() => { trailing.current = null; broadcast(); }, wait);
  }, [pos, playing, broadcast]);
  useEffect(() => {
    if (!playing || outcome) return;
    const t = setInterval(() => { if (Date.now() - lastSent.current > 900) broadcast(); }, 1000);
    return () => { clearInterval(t); if (trailing.current) clearTimeout(trailing.current); trailing.current = null; };
  }, [playing, outcome, broadcast]);

  // ---- finishing ------------------------------------------------------------
  const sentRef = useRef(false);
  const myIdx = pos.y * size + pos.x;
  useEffect(() => {
    if (!playing || myRec || outcome || sentRef.current) return;
    if (myIdx === exit && started) {
      sentRef.current = true;
      sendMove({ type: "finish", ms: Date.now() - goAt });
    } else if (oppRec?.kind === "finish" || (limitMs > 0 && elapsed >= limitMs)) {
      sentRef.current = true;
      sendMove({ type: "stop", dist: dist[posRef.current.y * size + posRef.current.x] });
    }
  }, [playing, myRec, outcome, myIdx, exit, started, goAt, oppRec, limitMs, elapsed, dist, size, sendMove]);

  // ---- movement engine -----------------------------------------------------
  const held = useRef<Dir[]>([]); // keys/d-pad buttons held, newest last
  const run = useRef<Dir | null>(null); // swipe run direction
  const lastDir = useRef<Dir | null>(null);
  const autoTurned = useRef(false);
  const lastStep = useRef(0);

  /** One step. `want` is the direction the player asks for; in a corridor we bend with it. */
  const step = useCallback((want: Dir, stopAtJunction: boolean): boolean => {
    if (frozenRef.current) return false;
    const p = posRef.current;
    const i = p.y * size + p.x;
    const c = cells[i];
    const back = lastDir.current ? OPP[lastDir.current] : null;
    let d: Dir | null = null;
    const goingBack = autoTurned.current && want === back;
    if (c & want && !goingBack) d = want;
    else {
      const ahead = DIRS.filter((k) => c & k && k !== back);
      if (back && ahead.length === 1 && exits(c) === 2) d = ahead[0];
    }
    if (d === null) return false;
    const np = { x: p.x + DX[d], y: p.y + DY[d] };
    autoTurned.current = d !== want;
    lastDir.current = d;
    posRef.current = np;
    const ni = np.y * size + np.x;
    setSeen((v) => (v.has(ni) ? v : new Set(v).add(ni)));
    setPos(np);
    lastStep.current = performance.now();
    if (ni === exit) return false;
    if (stopAtJunction && exits(cells[ni]) > 2) return false;
    return true;
  }, [cells, size, exit]);

  const press = useCallback((d: Dir) => {
    run.current = null;
    held.current = [...held.current.filter((k) => k !== d), d];
    autoTurned.current = false;
    lastDir.current = null;
    step(d, false);
  }, [step]);
  const release = useCallback((d: Dir) => { held.current = held.current.filter((k) => k !== d); }, []);
  const swipe = useCallback((d: Dir) => {
    held.current = [];
    autoTurned.current = false;
    lastDir.current = null;
    run.current = step(d, true) ? d : null;
  }, [step]);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const t = performance.now();
      const h = held.current[held.current.length - 1];
      if (h && t - lastStep.current >= HOLD_STEP_MS) step(h, false);
      else if (!h && run.current && t - lastStep.current >= RUN_STEP_MS) {
        if (!step(run.current, true)) run.current = null;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  useEffect(() => {
    if (!playing) return;
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const d = KEYS[e.key];
      if (!d) return;
      e.preventDefault();
      if (!e.repeat) press(d);
    };
    const up = (e: KeyboardEvent) => { const d = KEYS[e.key]; if (d) release(d); };
    const blur = () => { held.current = []; run.current = null; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [playing, press, release]);

  // No page scrolling/bouncing on touch while racing.
  const racing = playing && !myRec && !outcome;
  useEffect(() => {
    if (!racing) return;
    const stop = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    document.addEventListener("touchmove", stop, { passive: false });
    return () => document.removeEventListener("touchmove", stop);
  }, [racing]);

  // Swipes on the maze.
  const swipeFrom = useRef<{ x: number; y: number; id: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (!playing || e.pointerType === "mouse") return;
    swipeFrom.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = swipeFrom.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.hypot(dx, dy) < 18) return;
    swipe(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? E : W) : dy > 0 ? S : N);
    swipeFrom.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = () => { swipeFrom.current = null; };

  // ---- sizing: the maze must fit the screen --------------------------------
  const wrapRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState(320);
  const [coarse, setCoarse] = useState(false);
  const measure = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const isCoarse = window.matchMedia("(pointer: coarse)").matches;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const below = playing && isCoarse ? 172 : 44;
    const h = window.innerHeight - top - below;
    setCoarse(isCoarse);
    setBox(Math.max(220, Math.floor(Math.min(el.clientWidth, h, 720))));
  }, [playing]);
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(document.body); // banners above the board move it down
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [measure]);

  // ---- drawing --------------------------------------------------------------
  const cell = Math.max(10, Math.floor((box - 8) / size));
  const wall = Math.max(2, Math.round(cell * (size > 15 ? 0.16 : 0.13)));
  const pad = 1;
  const px = cell * size + pad * 2;

  const wallPath = useMemo(() => {
    let d = "";
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const c = cells[y * size + x];
      const X = pad + x * cell, Y = pad + y * cell;
      // The frame around the maze is the outer wall, so only inner walls are drawn.
      if (y > 0 && !(c & N)) d += `M${X} ${Y}h${cell}`;
      if (x > 0 && !(c & W)) d += `M${X} ${Y}v${cell}`;
    }
    return d;
  }, [cells, size, cell, pad]);

  const fogRects = useMemo(() => {
    if (!fog) return null;
    const out: React.ReactNode[] = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (i === exit) continue;
      const r = Math.hypot(x - pos.x, y - pos.y);
      let o = r <= FOG_R - 1 ? 0 : r <= FOG_R ? 0.5 : 1;
      if (o === 1 && seen.has(i)) o = 0.62;
      const g = o === 1 ? wall / 2 + 1 : 0.5; // solid fog also swallows wall caps
      if (o > 0) out.push(<rect key={i} x={pad + x * cell - g} y={pad + y * cell - g} width={cell + 2 * g} height={cell + 2 * g} fill="#e9dccb" opacity={o} />);
    }
    return out;
  }, [fog, size, pos, cell, pad, exit, seen, wall]);

  const ex = exit % size, ey = Math.floor(exit / size);
  const sx = state.start % size, sy = Math.floor(state.start / size);

  // Who is drawn where.
  type Token = { seat: (typeof seats)[number]; x: number; y: number; ghost: boolean };
  const tokens: Token[] = [];
  const revealAll = !playing || !!outcome;
  for (const seat of seats) {
    if (seat.playerId === myId) continue;
    const p = peers[seat.playerId];
    const visible = revealAll || showOpp;
    if (!visible) continue;
    if (fog && p && Math.hypot(p.x - pos.x, p.y - pos.y) > FOG_R) continue;
    const rec = state.recs[seat.playerId];
    if (p) tokens.push({ seat, x: p.x, y: p.y, ghost: playing });
    else if (rec?.kind === "finish") tokens.push({ seat, x: ex, y: ey, ghost: playing });
    else if (!playing) tokens.push({ seat, x: sx, y: sy, ghost: false });
  }
  if (me) tokens.push({ seat: me, x: pos.x, y: pos.y, ghost: false });

  // ---- status line ----------------------------------------------------------
  const countdown = playing && !started ? Math.ceil((goAt - now) / 1000) : 0;
  const showGo = playing && started && now - goAt < 600 && !myRec;
  let status: React.ReactNode;
  if (!playing) {
    status = (
      <div className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1">
        {seats.map((s) => {
          const rec = state.recs[s.playerId];
          const p = peers[s.playerId];
          const left = p ? dist[p.y * size + p.x] : dist[state.start];
          return (
            <span key={s.playerId} className="flex items-center gap-1">
              <Sprite sprite={s.sprite} color={s.color} size={22} />
              <b>{s.nickname}</b>
              <span className="text-ink-soft">
                {rec?.kind === "finish" ? `escaped · ${fmtTime(rec.ms)}` : rec ? `stopped · ${rec.dist} to go` : `${left} steps to go`}
              </span>
            </span>
          );
        })}
      </div>
    );
  } else if (myRec?.kind === "finish" && !outcome) {
    status = <span>You made it in {fmtTime(myRec.ms)}! Waiting for {opp!.nickname}…</span>;
  } else if (myRec?.kind === "stop" && !outcome) {
    status = <span>{oppRec?.kind === "finish" ? `${opp!.nickname} escaped!` : "Time's up!"} Settling the result…</span>;
  } else if (outcome) {
    status = <span>{myRec?.kind === "finish" ? `You escaped in ${fmtTime(myRec.ms)}` : "Round over"}</span>;
  } else {
    const p = opp ? peers[opp.playerId] : undefined;
    const moving = p && now - p.movedAt < 700;
    const shown = limitMs ? Math.max(0, limitMs - elapsed) : elapsed;
    const hurry = limitMs > 0 && shown < 15000 && started;
    status = (
      <div className="flex w-full items-center justify-between gap-2">
        <span className={`tabular-nums ${hurry ? "text-berry-dark" : ""}`}>
          {limitMs ? "⏳ " : "⏱ "}{started ? clock(shown, !!limitMs) : clock(limitMs, true)}
        </span>
        <span className="flex min-w-0 items-center gap-1 truncate text-sm text-ink-soft">
          {opp && <Sprite sprite={opp.sprite} color={opp.color} size={20} className={moving ? "sprite-bounce" : ""} />}
          {opp && (!started ? `${opp.nickname} is ready` : moving ? `${opp.nickname} is on the move` : `${opp.nickname} is thinking…`)}
        </span>
      </div>
    );
  }

  const myHex = me ? getColor(me.color).hex : "#f25f7a";

  return (
    <div className="flex flex-col items-center gap-2 select-none">
      <div className="card flex min-h-11 w-full max-w-[720px] items-center justify-center px-3 py-1.5 text-center font-display font-semibold">
        {status}
      </div>

      <div ref={wrapRef} className="flex w-full justify-center">
        <div
          className="relative rounded-xl border-[3px] border-ink bg-paper"
          style={{ boxShadow: "0 5px 0 var(--color-ink)", touchAction: playing ? "none" : undefined, width: px + 6, height: px + 6 }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <svg width={px} height={px} viewBox={`0 0 ${px} ${px}`} className="block rounded-[9px]" role="img" aria-label="Maze">
            <rect width={px} height={px} fill="#fffdf8" />
            {/* start & exit pads */}
            <rect x={pad + sx * cell + 1} y={pad + sy * cell + 1} width={cell - 2} height={cell - 2} rx={cell * 0.2} fill="#d8f5e9" />
            <rect x={pad + ex * cell + 1} y={pad + ey * cell + 1} width={cell - 2} height={cell - 2} rx={cell * 0.2} fill="#ffe8a3" />
            <path d={wallPath} stroke="#3d2c3e" strokeWidth={wall} strokeLinecap="round" fill="none" />
            {fogRects}
            <ExitFlag x={pad + ex * cell} y={pad + ey * cell} cell={cell} />
            {tokens.map((t) => {
              const s = Math.round(cell * (t.ghost ? 0.78 : 0.92));
              const off = (cell - s) / 2;
              const hex = getColor(t.seat.color).hex;
              return (
                <g key={t.seat.playerId} style={{ transform: `translate(${pad + t.x * cell + off}px, ${pad + t.y * cell + off}px)`, transition: "transform 95ms linear" }} opacity={t.ghost ? 0.7 : 1}>
                  {!t.ghost && playing && <circle cx={s / 2} cy={s / 2} r={s * 0.56} fill={lighten(hex, 0.55)} />}
                  <Sprite sprite={t.seat.sprite} color={t.seat.color} size={s} />
                </g>
              );
            })}
          </svg>

          {(countdown > 0 || showGo) && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <div key={countdown} className="pop-in grid h-28 w-28 place-items-center rounded-full border-[3px] border-ink font-display text-6xl font-bold"
                style={{ background: countdown ? "#ffe8a3" : "#d8f5e9", boxShadow: "0 5px 0 var(--color-ink)" }}>
                {countdown || "Go!"}
              </div>
            </div>
          )}
        </div>
      </div>

      {playing && coarse && <DPad color={myHex} onDown={press} onUp={release} disabled={frozen && started} />}
      {playing && !coarse && (
        <p className="text-sm font-semibold text-ink-soft">
          Arrow keys or WASD · hold to keep running, corridors bend with you
        </p>
      )}
    </div>
  );
}

function clock(ms: number, ceil: boolean) {
  if (!ceil) return fmtTime(ms);
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function ExitFlag({ x, y, cell }: { x: number; y: number; cell: number }) {
  const u = cell / 12;
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      <path d={`M${4 * u} ${10 * u}V${2 * u}`} stroke="#3d2c3e" strokeWidth={Math.max(1.2, u * 1.1)} strokeLinecap="round" />
      <path d={`M${4 * u} ${2.2 * u}L${9.5 * u} ${3.9 * u}L${4 * u} ${5.8 * u}Z`} fill="#f25f7a" stroke="#3d2c3e" strokeWidth={Math.max(0.8, u * 0.6)} strokeLinejoin="round" />
    </g>
  );
}

function DPad({ color, onDown, onUp, disabled }: { color: string; onDown: (d: Dir) => void; onUp: (d: Dir) => void; disabled: boolean }) {
  const btn = (d: Dir, label: string, area: string, rot: number) => (
    <button
      key={d}
      aria-label={label}
      disabled={disabled}
      className="grid h-14 w-14 place-items-center rounded-2xl border-[3px] border-ink active:translate-y-[3px] disabled:opacity-50"
      style={{ gridArea: area, background: lighten(color, 0.6), boxShadow: "0 3px 0 var(--color-ink)", touchAction: "none" }}
      onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); onDown(d); }}
      onPointerUp={() => onUp(d)}
      onPointerCancel={() => onUp(d)}
      onLostPointerCapture={() => onUp(d)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg width="22" height="22" viewBox="0 0 22 22" style={{ transform: `rotate(${rot}deg)` }}>
        <path d="M11 4L18 15H4Z" fill="#3d2c3e" strokeLinejoin="round" stroke="#3d2c3e" strokeWidth="2" />
      </svg>
    </button>
  );
  return (
    <div className="grid gap-1.5" style={{ gridTemplateAreas: `". u ." "l . r" ". d ."`, gridTemplateColumns: "repeat(3, 3.5rem)" }}>
      {btn(N, "Up", "u", 0)}
      {btn(W, "Left", "l", -90)}
      {btn(E, "Right", "r", 90)}
      {btn(S, "Down", "d", 180)}
    </div>
  );
}
