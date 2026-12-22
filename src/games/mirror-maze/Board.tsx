"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor, lighten } from "@/lib/colors";
import type { BoardProps, Seats } from "../types";
import { DIRS, DX, DY, E, N, OPP, S, W, exits, fmtTime, levelOf, type Dir, type Move, type State } from "./logic";

const COUNTDOWN_MS = 3000;
const RUN_STEP_MS = 75; // runs glide ~13 cells/s
const FORK_PAUSE_MS = 160; // holding an arrow pauses briefly at each fork, then carries on
const TRACE_REACH = 4; // a fast drag may skip this many cells ahead along open paths
const SIGNAL_MS = 100;
const FOG_R = 3.2;

type Pos = { x: number; y: number };
type Saved = { goAt: number; pos: Pos; seen: number[]; trail?: number[] };
type Peer = { x: number; y: number; ms: number; movedAt: number };
type Sig = { mm: 1; x: number; y: number; ms: number };

const KEYS: Record<string, Dir> = {
  ArrowUp: N, ArrowRight: E, ArrowDown: S, ArrowLeft: W,
  w: N, d: E, s: S, a: W, W: N, D: E, S: S, A: W,
};

function load(key: string): Saved | null {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { return null; }
}

export function Board({ state, settings, seats, myId, mySeat, sendMove, sendSignal, onSignal, roundKey, outcome, online, holdResult }: BoardProps<State, Move, Seats>) {
  const { size, cells, exit, dist } = state;
  const playing = mySeat !== null;
  const showOpp = settings.showOpponent === true;
  const fog = settings.fog === true && playing && !outcome;
  const limitMs = (Number(settings.timeLimit) || 0) * 1000;
  const storeKey = `mm:${roundKey}`;
  const me = playing ? seats[mySeat] : null;
  const others = useMemo(() => seats.filter((s) => s.playerId !== myId), [seats, myId]);
  const duel = seats.length === 2;
  const myRec = state.recs[myId];
  const solo = seats.length === 1;
  const firstOut = others.find((s) => state.recs[s.playerId]?.kind === "finish") ?? null;

  // ---- local per-device clock & position (survive a refresh) --------------
  const [saved] = useState<Saved>(() => {
    const s = playing ? load(storeKey) : null;
    return s ?? { goAt: Date.now() + COUNTDOWN_MS, pos: { x: state.start % size, y: Math.floor(state.start / size) }, seen: [state.start] };
  });
  // The route you're on: walking back over it rolls it up, like a ball of string.
  const [trail, setTrail] = useState<number[]>(() => saved.trail ?? [saved.pos.y * size + saved.pos.x]);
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
  const frozen = !playing || !!myRec || !!outcome || !!firstOut || !started || (limitMs > 0 && elapsed >= limitMs);
  const frozenRef = useRef(frozen);
  useEffect(() => { frozenRef.current = frozen; }, [frozen]);

  useEffect(() => {
    if (!playing) return;
    try { sessionStorage.setItem(storeKey, JSON.stringify({ goAt, pos, seen: [...seen], trail })); } catch { /* full */ }
  }, [playing, storeKey, goAt, pos, seen, trail]);

  // ---- peers' positions (ephemeral signals) --------------------------------
  const [peers, setPeers] = useState<Record<string, Peer>>({});
  useEffect(() => onSignal((from, data) => {
    const d = data as Sig;
    if (!d || d.mm !== 1 || typeof d.x !== "number" || typeof d.y !== "number") return;
    setPeers((p) => {
      const old = p[from];
      const moved = !old || old.x !== d.x || old.y !== d.y;
      const next = { ...p, [from]: { x: d.x, y: d.y, ms: d.ms, movedAt: moved ? Date.now() : old.movedAt } };
      peersRef.current = next;
      return next;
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
  const timeUp = limitMs > 0 && elapsed >= limitMs;
  useEffect(() => {
    if (!playing || myRec || outcome || firstOut || sentRef.current) return;
    if (myIdx === exit && started) {
      sentRef.current = true;
      sendMove({ type: "finish", ms: Date.now() - goAt });
    } else if (timeUp) {
      sentRef.current = true;
      sendMove({ type: "stop", dist: dist[posRef.current.y * size + posRef.current.x] });
    }
  }, [playing, myRec, outcome, firstOut, myIdx, exit, started, goAt, timeUp, dist, size, sendMove]);

  // Let the flag burst play and everyone's final spot show for a moment before the result card.
  const over = !!outcome;
  useEffect(() => {
    if (!over || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    holdResult?.(true);
    const t = setTimeout(() => holdResult?.(false), 1500);
    return () => { clearTimeout(t); holdResult?.(false); };
  }, [over, holdResult]);

  const onlineKey = online.join(",");
  // Time's up but someone left the lobby: report their last known spot so the round can end.
  const peersRef = useRef<Record<string, Peer>>({});
  useEffect(() => {
    if (!playing || !timeUp || myRec?.kind !== "stop" || outcome) return;
    const t = setTimeout(() => {
      for (const s of others) {
        if (state.recs[s.playerId] || onlineKey.split(",").includes(s.playerId)) continue;
        const p = peersRef.current[s.playerId];
        sendMove({ type: "stop", for: s.playerId, dist: p ? dist[p.y * size + p.x] : dist[state.start] });
      }
    }, 2500);
    return () => clearTimeout(t);
  }, [playing, timeUp, myRec, outcome, others, state.recs, state.start, onlineKey, dist, size, sendMove]);

  // ---- sizing: the maze must fit the screen --------------------------------
  const wrapRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState(320);
  const [coarse, setCoarse] = useState(false);
  const cell = Math.max(10, Math.floor((box - 8) / size));
  const wall = Math.max(2, Math.round(cell * (size > 15 ? 0.16 : 0.13)));
  const pad = 1;
  const px = cell * size + pad * 2;

  // ---- solo time trial: personal best per difficulty (this device only) ----
  const bestKey = `gn-best:mirror-maze:${levelOf(settings)}${settings.fog === true ? ":fog" : ""}`;
  const [best] = useState<number | null>(() => {
    if (!solo || !playing) return null;
    try { const v = Number(localStorage.getItem(bestKey)); return v > 0 ? v : null; } catch { return null; }
  });
  const newBest = solo && myRec?.kind === "finish" && (best === null || myRec.ms < best);
  useEffect(() => {
    if (newBest && myRec?.kind === "finish") try { localStorage.setItem(bestKey, String(myRec.ms)); } catch { /* ignore */ }
  }, [newBest, myRec, bestKey]);

  // ---- movement engine -----------------------------------------------------
  // Arrows (on-screen or keyboard): a tap runs to the next fork; holding keeps
  // running through forks after a short pause. Tracing: drag your creature
  // along the paths and it follows your finger or mouse.
  const held = useRef<Dir[]>([]); // arrows held, newest last
  const run = useRef<Dir | null>(null);
  const lastDir = useRef<Dir | null>(null);
  const autoTurned = useRef(false);
  const lastStep = useRef(0);

  const moveTo = useCallback((np: Pos) => {
    posRef.current = np;
    const ni = np.y * size + np.x;
    setSeen((v) => (v.has(ni) ? v : new Set(v).add(ni)));
    setTrail((t) => {
      if (t[t.length - 1] === ni) return t;
      const back = t.lastIndexOf(ni);
      return back >= 0 ? t.slice(0, back + 1) : [...t, ni];
    });
    setPos(np);
    lastStep.current = performance.now();
  }, [size]);

  /** One step. `want` is the direction asked for; in a corridor we bend with it. */
  const step = useCallback((want: Dir, stopAtJunction: boolean): boolean => {
    if (frozenRef.current) return false;
    const p = posRef.current;
    const c = cells[p.y * size + p.x];
    const back = lastDir.current ? OPP[lastDir.current] : null;
    let d: Dir | null = null;
    const goingBack = autoTurned.current && want === back;
    if (c & want && !goingBack) d = want;
    else {
      const ahead = DIRS.filter((k) => c & k && k !== back);
      if (back && ahead.length === 1 && exits(c) === 2) d = ahead[0];
    }
    if (d === null) return false;
    autoTurned.current = d !== want;
    lastDir.current = d;
    const np = { x: p.x + DX[d], y: p.y + DY[d] };
    moveTo(np);
    const ni = np.y * size + np.x;
    if (ni === exit) return false;
    if (stopAtJunction && exits(cells[ni]) > 2) return false;
    return true;
  }, [cells, size, exit, moveTo]);

  // Walking into a wall gives a little bump that way, so a wrong arrow isn't silently ignored.
  const [bump, setBump] = useState<{ k: number; d: Dir }>({ k: 0, d: N });
  const startRun = useCallback((d: Dir) => {
    autoTurned.current = false;
    lastDir.current = null;
    const before = posRef.current;
    run.current = step(d, true) ? d : null;
    if (!run.current && posRef.current === before && !frozenRef.current) {
      setBump((b) => ({ k: b.k + 1, d }));
      if (typeof navigator !== "undefined") navigator.vibrate?.(8);
    }
  }, [step]);
  const press = useCallback((d: Dir) => {
    held.current = [...held.current.filter((k) => k !== d), d];
    startRun(d);
  }, [startRun]);
  const release = useCallback((d: Dir) => { held.current = held.current.filter((k) => k !== d); }, []);
  const halt = useCallback(() => { held.current = []; run.current = null; }, []);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const t = performance.now();
      const since = t - lastStep.current;
      if (run.current && since >= RUN_STEP_MS) {
        if (!step(run.current, true)) run.current = null;
      } else if (!run.current && since >= FORK_PAUSE_MS) {
        const h = held.current[held.current.length - 1];
        if (h && step(h, true)) run.current = h;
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
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", halt);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", halt); };
  }, [playing, press, release, halt]);

  // No page scrolling/bouncing on touch while racing.
  const racing = playing && !myRec && !outcome;
  useEffect(() => {
    if (!racing) return;
    const stop = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    document.addEventListener("touchmove", stop, { passive: false });
    return () => document.removeEventListener("touchmove", stop);
  }, [racing]);

  /** Shortest open route of at most TRACE_REACH steps, or null (e.g. the finger is across a wall). */
  const routeTo = useCallback((from: Pos, to: Pos): Dir[] | null => {
    const start = from.y * size + from.x, goal = to.y * size + to.x;
    if (start === goal) return [];
    const prev = new Map<number, [number, Dir]>([[start, [-1, N]]]);
    let frontier = [start];
    for (let depth = 0; depth < TRACE_REACH && frontier.length; depth++) {
      const next: number[] = [];
      for (const i of frontier) for (const d of DIRS) {
        if (!(cells[i] & d)) continue;
        const n = i + DX[d] + DY[d] * size;
        if (prev.has(n)) continue;
        prev.set(n, [i, d]);
        if (n === goal) {
          const path: Dir[] = [];
          for (let k = n; k !== start; k = prev.get(k)![0]) path.unshift(prev.get(k)![1]);
          return path;
        }
        next.push(n);
      }
      frontier = next;
    }
    return null;
  }, [cells, size]);

  // Pointer on the maze: grab your creature to trace, or swipe anywhere else to run.
  const svgRef = useRef<SVGSVGElement>(null);
  const gesture = useRef<{ id: number; mode: "trace" | "swipe"; x: number; y: number } | null>(null);
  const [tracing, setTracing] = useState(false);
  const cellAt = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const k = r.width / px; // CSS px per maze px
    const fx = (e.clientX - r.left) / k - pad, fy = (e.clientY - r.top) / k - pad;
    return { fx: fx / cell - 0.5, fy: fy / cell - 0.5, x: Math.floor(fx / cell), y: Math.floor(fy / cell), k };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (!playing || !svgRef.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const c = cellAt(e);
    const p = posRef.current;
    // Generous grab radius: at least ~30 CSS px, so small cells still work under a thumb.
    const grab = Math.max(1.6, 30 / (cell * c.k));
    const near = Math.hypot(c.fx - p.x, c.fy - p.y) <= grab;
    gesture.current = { id: e.pointerId, mode: near ? "trace" : "swipe", x: e.clientX, y: e.clientY };
    if (near) {
      halt();
      setTracing(true);
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    if (g.mode === "trace") {
      if (frozenRef.current) return;
      const c = cellAt(e);
      if (c.x < 0 || c.y < 0 || c.x >= size || c.y >= size) return;
      const route = routeTo(posRef.current, { x: c.x, y: c.y });
      if (!route) return;
      for (const d of route) {
        const p = posRef.current;
        lastDir.current = d;
        autoTurned.current = false;
        moveTo({ x: p.x + DX[d], y: p.y + DY[d] });
      }
      return;
    }
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (Math.hypot(dx, dy) < 18) return;
    held.current = [];
    startRun(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? E : W) : dy > 0 ? S : N);
    gesture.current = { ...g, x: e.clientX, y: e.clientY };
  };
  const onPointerUp = () => { gesture.current = null; setTracing(false); };

  const measure = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const isCoarse = window.matchMedia("(pointer: coarse)").matches;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const below = playing && isCoarse ? 236 : 44;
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

  const myHex = me ? getColor(me.color).hex : "#f25f7a";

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
    if (rec?.kind === "finish") tokens.push({ seat, x: ex, y: ey, ghost: playing });
    else if (p) tokens.push({ seat, x: p.x, y: p.y, ghost: playing });
    else if (!playing) tokens.push({ seat, x: sx, y: sy, ghost: false });
  }
  if (me) tokens.push({ seat: me, x: pos.x, y: pos.y, ghost: false });

  // ---- status line ----------------------------------------------------------
  const countdown = playing && !started ? Math.ceil((goAt - now) / 1000) : 0;
  const showGo = playing && started && now - goAt < 600 && !myRec;
  let status: React.ReactNode;
  // Steps from the flag, for ordering the spectator view (finishers first).
  const left = (id: string) => {
    const r = state.recs[id];
    if (r?.kind === "finish") return -1e6 + r.ms;
    if (r) return r.dist;
    const p = peers[id];
    return p ? dist[p.y * size + p.x] : dist[state.start];
  };
  if (!playing) {
    status = (
      <div className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1">
        {[...seats].sort((a, b) => left(a.playerId) - left(b.playerId)).map((s) => {
          const rec = state.recs[s.playerId];
          const togo = left(s.playerId);
          return (
            <span key={s.playerId} className="flex items-center gap-1">
              <Sprite sprite={s.sprite} color={s.color} size={22} />
              <b>{s.nickname}</b>
              <span className="text-ink-soft">
                {rec?.kind === "finish" ? `escaped · ${fmtTime(rec.ms)}` : rec ? `stopped · ${rec.dist} to go` : `${togo} steps to go`}
              </span>
            </span>
          );
        })}
      </div>
    );
  } else if (!outcome && (myRec || firstOut)) {
    status = <span>{myRec?.kind === "finish" ? `You made it in ${fmtTime(myRec.ms)}!` : firstOut ? `${firstOut.nickname} escaped first!` : "Time's up!"} Settling the result…</span>;
  } else if (outcome) {
    const winnerSeat = seats.find((x) => x.playerId === outcome.winner);
    const winnerRec = outcome.winner ? state.recs[outcome.winner] : undefined;
    status = (
      <span>
        {myRec?.kind === "finish" ? `You escaped in ${fmtTime(myRec.ms)}`
          : winnerRec?.kind === "finish" && winnerSeat ? `${winnerSeat.nickname} escaped in ${fmtTime(winnerRec.ms)}`
            : limitMs ? "Time's up!" : "Round over"}
        {newBest ? " · New best!" : solo && best !== null ? ` · Best ${fmtTime(best)}` : ""}
      </span>
    );
  } else {
    const movingOf = (id: string) => { const p = peers[id]; return !!p && now - p.movedAt < 700; };
    const movers = others.filter((s) => movingOf(s.playerId)).length;
    const opp = others[0];
    const shown = limitMs ? Math.max(0, limitMs - elapsed) : elapsed;
    const hurry = limitMs > 0 && shown < 15000 && started;
    status = (
      <div className="flex w-full items-center justify-between gap-2">
        <span className={`tabular-nums ${hurry ? "text-berry-dark" : ""}`}>
          {limitMs ? "⏳ " : "⏱ "}{clock(started ? shown : limitMs, !!limitMs)}
        </span>
        {solo ? (
          <span className="truncate text-sm text-ink-soft">{best !== null ? `Best ${fmtTime(best)}` : "Solo time trial"}</span>
        ) : duel ? (
          <span className="flex min-w-0 items-center gap-1 truncate text-sm text-ink-soft">
            <Sprite sprite={opp.sprite} color={opp.color} size={20} className={movingOf(opp.playerId) ? "sprite-bounce" : ""} />
            {!started ? `${opp.nickname} is ready` : movingOf(opp.playerId) ? `${opp.nickname} is on the move` : `${opp.nickname} is thinking…`}
          </span>
        ) : (
          <span className="flex min-w-0 items-center gap-1.5 text-sm text-ink-soft">
            <span className="flex -space-x-1.5">
              {others.map((s) => <Sprite key={s.playerId} sprite={s.sprite} color={s.color} size={20} className={movingOf(s.playerId) ? "sprite-bounce" : ""} />)}
            </span>
            <span className="truncate">{!started ? `${others.length} rivals ready` : `${movers} of ${others.length} on the move`}</span>
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2 select-none">
      <style>{MM_CSS}</style>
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
          <svg ref={svgRef} width={px} height={px} viewBox={`0 0 ${px} ${px}`} className="block rounded-[9px]" role="img" aria-label="Maze">
            <rect width={px} height={px} fill="#fffdf8" />
            {/* start & exit pads */}
            <rect x={pad + sx * cell + 1} y={pad + sy * cell + 1} width={cell - 2} height={cell - 2} rx={cell * 0.2} fill="#d8f5e9" />
            <rect x={pad + ex * cell + 1} y={pad + ey * cell + 1} width={cell - 2} height={cell - 2} rx={cell * 0.2} fill="#ffe8a3" />
            <path d={wallPath} stroke="#3d2c3e" strokeWidth={wall} strokeLinecap="round" fill="none" />
            {fogRects}
            {playing && trail.length > 1 && (
              <polyline
                points={trail.map((i) => `${pad + (i % size + 0.5) * cell},${pad + (Math.floor(i / size) + 0.5) * cell}`).join(" ")}
                fill="none" stroke={lighten(myHex, 0.25)} strokeWidth={Math.max(3, cell * 0.26)} strokeLinecap="round" strokeLinejoin="round" opacity={0.75}
              />
            )}
            <ExitFlag x={pad + ex * cell} y={pad + ey * cell} cell={cell} waving={(myIdx === exit && playing) || Object.values(state.recs).some((r) => r.kind === "finish")} />
            {((myIdx === exit && playing && started) || Object.values(state.recs).some((r) => r.kind === "finish")) && (
              <g className="mm-burst" style={{ transformOrigin: `${pad + (ex + 0.5) * cell}px ${pad + (ey + 0.5) * cell}px` }} pointerEvents="none">
                {Array.from({ length: 10 }, (_, k) => {
                  const a = (k / 10) * Math.PI * 2;
                  const r = cell * 1.6;
                  return <circle key={k} cx={pad + (ex + 0.5) * cell + Math.cos(a) * r} cy={pad + (ey + 0.5) * cell + Math.sin(a) * r} r={Math.max(2, cell * 0.14)}
                    fill={["#f25f7a", "#FCC419", "#38D9A9", "#4DABF7", "#B197FC"][k % 5]} stroke="#3d2c3e" strokeWidth={1} />;
                })}
                <circle cx={pad + (ex + 0.5) * cell} cy={pad + (ey + 0.5) * cell} r={cell * 1.1} fill="none" stroke={myHex} strokeWidth={Math.max(2, cell * 0.12)} />
              </g>
            )}
            {tokens.map((t) => {
              const s = Math.round(cell * (t.ghost ? 0.78 : 0.92));
              const off = (cell - s) / 2;
              const hex = getColor(t.seat.color).hex;
              return (
                <g key={t.seat.playerId} style={{ transform: `translate(${pad + t.x * cell + off}px, ${pad + t.y * cell + off}px)`, transition: "transform 95ms linear" }} opacity={t.ghost ? 0.7 : 1}>
                  {!t.ghost && playing && <circle cx={s / 2} cy={s / 2} r={s * (tracing ? 0.72 : 0.56)} fill={lighten(hex, tracing ? 0.35 : 0.55)} style={{ transition: "r 120ms" }} />}
                  {t.ghost || !playing ? <Sprite sprite={t.seat.sprite} color={t.seat.color} size={s} /> : (
                    <g key={`b${bump.k}`} className={bump.k ? "mm-bump" : undefined}
                      style={{ "--bx": `${DX[bump.d] * cell * 0.2}px`, "--by": `${DY[bump.d] * cell * 0.2}px` } as React.CSSProperties}>
                      <g key={(t.x + t.y) % 2} className="mm-hop" style={{ transformOrigin: `${s / 2}px ${s}px` }}>
                        <Sprite sprite={t.seat.sprite} color={t.seat.color} size={s} />
                      </g>
                    </g>
                  )}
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

      {playing && coarse && (
        <>
          <p className="text-center text-xs font-bold text-ink-soft">Drag your creature, or tap an arrow to run to the next fork</p>
          <DPad color={myHex} onDown={press} onUp={release} disabled={frozen && started} />
        </>
      )}
      {playing && !coarse && (
        <p className="text-center text-sm font-semibold text-ink-soft">
          Drag your creature with the mouse, or tap an arrow key / WASD to run to the next fork (hold to keep going)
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

const MM_CSS = `
@keyframes mm-hop { 0% { transform: scale(1.12, 0.86); } 55% { transform: scale(0.94, 1.08); } 100% { transform: none; } }
.mm-hop { animation: mm-hop 140ms ease-out; }
@keyframes mm-bump { 0%, 100% { transform: none; } 35% { transform: translate(var(--bx), var(--by)); } 65% { transform: translate(calc(var(--bx) * -0.3), calc(var(--by) * -0.3)); } }
.mm-bump { animation: mm-bump 200ms ease-out; }
@keyframes mm-burst { 0% { transform: scale(0.2); opacity: 1; } 70% { opacity: 1; } 100% { transform: scale(1.5); opacity: 0; } }
.mm-burst { animation: mm-burst 900ms cubic-bezier(.2,.7,.3,1) forwards; }
@keyframes mm-wave { 0%, 100% { transform: skewY(0) scaleX(1); } 50% { transform: skewY(-12deg) scaleX(0.85); } }
.mm-wave { animation: mm-wave 450ms ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .mm-hop, .mm-bump, .mm-burst, .mm-wave { animation: none; } .mm-burst { opacity: 0; } }
`;

function ExitFlag({ x, y, cell, waving }: { x: number; y: number; cell: number; waving?: boolean }) {
  const u = cell / 12;
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      <path d={`M${4 * u} ${10 * u}V${2 * u}`} stroke="#3d2c3e" strokeWidth={Math.max(1.2, u * 1.1)} strokeLinecap="round" />
      <path className={waving ? "mm-wave" : undefined} style={{ transformOrigin: `${4 * u}px ${4 * u}px` }} d={`M${4 * u} ${2.2 * u}L${9.5 * u} ${3.9 * u}L${4 * u} ${5.8 * u}Z`} fill="#f25f7a" stroke="#3d2c3e" strokeWidth={Math.max(0.8, u * 0.6)} strokeLinejoin="round" />
    </g>
  );
}

function DPad({ color, onDown, onUp, disabled }: { color: string; onDown: (d: Dir) => void; onUp: (d: Dir) => void; disabled: boolean }) {
  const btn = (d: Dir, label: string, area: string, rot: number) => (
    <button
      key={d}
      aria-label={label}
      disabled={disabled}
      className="grid h-[3.75rem] w-[3.75rem] place-items-center rounded-2xl border-[3px] border-ink active:translate-y-[3px] disabled:opacity-50"
      style={{ gridArea: area, background: lighten(color, 0.6), boxShadow: "0 3px 0 var(--color-ink)", touchAction: "none" }}
      onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); onDown(d); }}
      onPointerUp={() => onUp(d)}
      onPointerCancel={() => onUp(d)}
      onLostPointerCapture={() => onUp(d)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg width="26" height="26" viewBox="0 0 22 22" style={{ transform: `rotate(${rot}deg)` }}>
        <path d="M11 4L18 15H4Z" fill="#3d2c3e" strokeLinejoin="round" stroke="#3d2c3e" strokeWidth="2" />
      </svg>
    </button>
  );
  return (
    <div className="grid gap-1.5" style={{ gridTemplateAreas: `". u ." "l . r" ". d ."`, gridTemplateColumns: "repeat(3, 3.75rem)" }}>
      {btn(N, "Up", "u", 0)}
      {btn(W, "Left", "l", -90)}
      {btn(E, "Right", "r", 90)}
      {btn(S, "Down", "d", 180)}
    </div>
  );
}
