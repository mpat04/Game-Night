"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { PLAYER_COLORS, getColor, lighten } from "@/lib/colors";
import { refereeOf } from "../shared/referee";
import type { BoardProps, Seats } from "../types";
import {
  BOT_COLOR_ORDER, BOT_NAMES, DX, DY, SNAPSHOT_EVERY, configOf, decodeSim, encodeSim, finished, initSim, result, snakeIds, step,
  type Dir, type Move, type Sim, type Snap, type State, type Turn,
} from "./logic";

const MAX_PREDICT = 6; // ticks we run ahead of the last snapshot before waiting
const FADE_MS = 700;
const RESEND_TICKS = 4;
const LEFT_MS = 5000;
const END_PAUSE_MS = 650;
const INK = "#3d2c3e";
/** The touch pad's size in px (three 4rem rows/columns with 0.375rem gaps). */
const PAD_H = 204, PAD_W = 204;

type TurnSig = { k: "t"; q: [number, number][] };
type Saved = { sim: Snap; seq: number };


/** Name, color and sprite info for every snake in sim order (seats, then bots). */
type Who = { id: string; name: string; hex: string; bot: boolean; seat: Seats[number] | null };
function whoList(seats: Seats, bots: number): Who[] {
  const used = new Set(seats.map((s) => s.color));
  const free = BOT_COLOR_ORDER.filter((c) => !used.has(c));
  const ids = snakeIds(seats.map((s) => s.playerId), bots);
  return ids.map((id, i) => i < seats.length
    ? { id, name: seats[i].nickname, hex: getColor(seats[i].color).hex, bot: false, seat: seats[i] }
    : { id, name: BOT_NAMES[i - seats.length], hex: (PLAYER_COLORS.find((c) => c.id === free[i - seats.length]) ?? PLAYER_COLORS[i]).hex, bot: true, seat: null });
}

const KEYS: Record<string, Dir> = {
  ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3,
  w: 0, d: 1, s: 2, a: 3, W: 0, D: 1, S: 2, A: 3,
};

function load(key: string): Saved | null {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { return null; }
}

type Hud = { tick: number; lengths: number[]; alive: boolean[] };
const hudOf = (sim: Sim): Hud => ({ tick: sim.tick, lengths: sim.snakes.map((s) => s.body.length), alive: sim.snakes.map((s) => s.alive) });

export function Board({ state, settings, seats, myId, mySeat, sendMove, sendSignal, onSignal, roundKey, seed, outcome, online }: BoardProps<State, Move, Seats>) {
  const cfg = useMemo(() => configOf(settings, seats.length), [settings, seats.length]);
  const tickMs = 1000 / cfg.tps;
  const playing = mySeat !== null;
  const pids = useMemo(() => seats.map((s) => s.playerId), [seats]);
  const who = useMemo(() => whoList(seats, cfg.bots), [seats, cfg.bots]);
  const referee = refereeOf(seats, online);
  const amRef = referee === myId;
  const storeKey = `sa:${roundKey}`;

  // ---- simulation state (refs; the canvas draws from them every frame) ------
  const [boot] = useState(() => {
    const saved = load(storeKey);
    const restored = saved ? decodeSim(cfg, saved.sim) : null;
    return { sim: restored ?? initSim(cfg, seed), seq: saved?.seq ?? 0, restored: !!restored };
  });
  const simRef = useRef<Sim>(boot.sim);
  const prevRef = useRef<Sim | null>(null);
  /** The clock: tick `tick` happened at time `time`. */
  const anchor = useRef({ tick: boot.sim.tick, time: 0 });
  const lastSnap = useRef<{ snap: Snap; sim: Sim } | null>(null);
  const inputs = useRef<Record<string, Turn[]>>({});
  const mySeq = useRef(boot.seq);
  const outbox = useRef<Turn[]>([]);
  const lastTurnSend = useRef(-1e9);
  const endSent = useRef(false);
  const endAt = useRef(0);
  const warmUntil = useRef(0);
  const lastCorrection = useRef(0);
  const amRefRef = useRef(amRef);
  const outcomeRef = useRef(outcome);
  const onlineRef = useRef(online);
  /** When each seated player was last seen gone (referee only). */
  const goneSince = useRef<Record<string, number>>({});
  const [hud, setHud] = useState<Hud>(() => hudOf(boot.sim));

  useEffect(() => { outcomeRef.current = outcome; }, [outcome]);
  useEffect(() => { onlineRef.current = online; }, [online]);

  useEffect(() => {
    anchor.current.time = performance.now();
    // After a refresh, listen for a moment before running the show again.
    if (boot.restored) warmUntil.current = performance.now() + 700;
  }, [boot]);

  const save = useCallback((sim: Sim) => {
    try { sessionStorage.setItem(storeKey, JSON.stringify({ sim: encodeSim(cfg, sim), seq: mySeq.current } satisfies Saved)); } catch { /* full */ }
  }, [storeKey, cfg]);

  const turnsFor = useCallback((sim: Sim) => sim.snakes.map((s, i) => (i < pids.length ? (inputs.current[pids[i]] ?? []).find((t) => t.seq > s.ack) ?? null : null)), [pids]);

  const broadcastSnap = useCallback((sim: Sim) => {
    const snap = encodeSim(cfg, sim);
    lastSnap.current = { snap, sim };
    sendSignal(snap);
    save(sim);
  }, [cfg, sendSignal, save]);

  const flushTurns = useCallback((now: number) => {
    const pending = outbox.current;
    if (!pending.length || now - lastTurnSend.current < tickMs * 0.95) return;
    outbox.current = [];
    lastTurnSend.current = now;
    sendSignal({ k: "t", q: pending.map((t) => [t.seq, t.dir]) } satisfies TurnSig);
  }, [sendSignal, tickMs]);

  // Losing the referee job: hand the latest state to whoever takes over.
  useEffect(() => {
    const was = amRefRef.current;
    amRefRef.current = amRef;
    if (amRef && !was) anchor.current = { tick: simRef.current.tick, time: performance.now() };
    if (!amRef && was && !outcomeRef.current) broadcastSnap(simRef.current);
  }, [amRef, broadcastSnap]);

  // Dev-only peek for automated tests: the current sim as a snapshot.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    const w = window as unknown as { __snakeArena?: () => Snap };
    w.__snakeArena = () => encodeSim(cfg, simRef.current);
    return () => { delete w.__snakeArena; };
  }, [cfg]);

  // ---- incoming signals ------------------------------------------------------
  useEffect(() => onSignal((from, data) => {
    if (from === myId || !data || typeof data !== "object") return;
    const d = data as { k?: string };
    if (d.k === "t") {
      const idx = pids.indexOf(from);
      const q = (d as TurnSig).q;
      if (idx < 0 || !Array.isArray(q)) return;
      const list = inputs.current[from] ?? (inputs.current[from] = []);
      for (const item of q.slice(0, 4)) {
        if (!Array.isArray(item)) continue;
        const [seq, dir] = item;
        if (!Number.isInteger(seq) || !Number.isInteger(dir) || dir < 0 || dir > 3) continue;
        if (list.some((t) => t.seq === seq)) continue;
        list.push({ seq, dir: dir as Dir });
      }
      list.sort((a, b) => a.seq - b.seq);
      const ack = simRef.current.snakes[idx]?.ack ?? 0;
      const ackSnap = lastSnap.current?.sim.snakes[idx]?.ack ?? 0;
      inputs.current[from] = list.filter((t) => t.seq > Math.min(ack, ackSnap)).slice(-6);
    } else if (d.k === "s") {
      if (outcomeRef.current) return;
      const snapSim = decodeSim(cfg, data);
      if (!snapSim) return;
      const best = Math.max(lastSnap.current?.sim.tick ?? -1, amRefRef.current ? simRef.current.tick : -1);
      if (snapSim.tick < best) {
        // Someone is behind (say, a referee back from a refresh): tell them where we are.
        const now = performance.now();
        if (snapSim.tick < best - 3 && now - lastCorrection.current > 1000 && lastSnap.current) {
          lastCorrection.current = now;
          sendSignal(amRefRef.current ? encodeSim(cfg, simRef.current) : lastSnap.current.snap);
        }
        return;
      }
      lastSnap.current = { snap: data as Snap, sim: snapSim };
      // My own inputs may have been applied already by the referee.
      if (mySeat !== null) mySeq.current = Math.max(mySeq.current, snapSim.snakes[mySeat].ack);
      const now = performance.now();
      const local = simRef.current.tick;
      if (amRefRef.current || local < snapSim.tick || local > snapSim.tick + 2) {
        anchor.current = { tick: snapSim.tick, time: now };
        prevRef.current = simRef.current.tick === snapSim.tick - 1 ? simRef.current : prevRef.current;
        simRef.current = snapSim;
      } else {
        // Replace, then fast-forward to where this device already is.
        let s = snapSim, prev = prevRef.current;
        while (s.tick < local) { prev = s; s = step(s, cfg, turnsFor(s)); }
        prevRef.current = prev;
        simRef.current = s;
      }
      save(snapSim);
      setHud(hudOf(simRef.current));
    }
  }), [onSignal, myId, pids, cfg, mySeat, sendSignal, save, turnsFor]);

  // ---- the tick loop -----------------------------------------------------------
  useEffect(() => {
    const loop = () => {
      const now = performance.now();
      flushTurns(now);
      if (outcomeRef.current || now < warmUntil.current) return;
      let sim = simRef.current;
      const ref = amRefRef.current;
      if (ref && finished(sim, cfg)) {
        // Let the last crash burst play for a moment before the results pop up.
        if (!endAt.current) { endAt.current = now + END_PAUSE_MS; broadcastSnap(sim); }
        if (!endSent.current && now >= endAt.current) {
          endSent.current = true;
          broadcastSnap(sim);
          sendMove(result(sim, who.map((w) => w.id), cfg.bots));
        }
        return;
      }
      let due = anchor.current.tick + Math.floor((now - anchor.current.time) / tickMs);
      if (!ref) due = Math.min(due, (lastSnap.current?.sim.tick ?? 0) + MAX_PREDICT);
      if (due - sim.tick > 40) { // tab was asleep; don't replay forever
        anchor.current = { tick: sim.tick, time: now };
        due = sim.tick + 1;
      }
      let snapDue = false;
      let stepped = false;
      while (sim.tick < due && !finished(sim, cfg)) {
        prevRef.current = sim;
        sim = step(sim, cfg, turnsFor(sim));
        stepped = true;
        if (sim.tick % SNAPSHOT_EVERY === 0) snapDue = true;
      }
      if (!stepped) return;
      // A player who left (gone a few seconds, longer than a refresh takes) drops out, so their
      // snake can't steer on forever, or win, with nobody at the controls.
      if (ref && sim.tick > cfg.startTick) {
        let dropped = false;
        const snakes = sim.snakes.map((s, i) => {
          if (i >= pids.length) return s;
          const pid = pids[i];
          if (onlineRef.current.includes(pid)) { delete goneSince.current[pid]; return s; }
          const since = goneSince.current[pid] ?? (goneSince.current[pid] = now);
          if (!s.alive || now - since < LEFT_MS) return s;
          dropped = true;
          return { ...s, alive: false, died: sim.tick };
        });
        if (dropped) { sim = { ...sim, snakes }; snapDue = true; }
      }
      simRef.current = sim;
      setHud(hudOf(sim));
      if (ref && (snapDue || finished(sim, cfg))) broadcastSnap(sim);
      // Not the referee: resend turns the referee hasn't confirmed after a while.
      if (!ref && mySeat !== null && !outbox.current.length) {
        const ack = lastSnap.current?.sim.snakes[mySeat].ack ?? 0;
        const mine = (inputs.current[myId] ?? []).filter((t) => t.seq > ack);
        if (mine.length && now - lastTurnSend.current > RESEND_TICKS * tickMs) {
          outbox.current = mine.slice(-2);
          flushTurns(now);
        }
      }
    };
    const t = setInterval(loop, 8);
    return () => clearInterval(t);
  }, [cfg, tickMs, who, myId, mySeat, pids, sendMove, broadcastSnap, flushTurns, turnsFor]);

  // ---- my input ----------------------------------------------------------------
  const turn = useCallback((dir: Dir) => {
    if (mySeat === null || outcomeRef.current) return;
    const sim = simRef.current;
    const me = sim.snakes[mySeat];
    if (!me?.alive) return;
    const list = inputs.current[myId] ?? (inputs.current[myId] = []);
    const queued = list.filter((t) => t.seq > me.ack);
    // Buffer up to 3 quick turns (say, a U-turn as up-then-left), applied one per step.
    if (queued.length >= 3) return;
    const last = queued.length ? queued[queued.length - 1].dir : me.dir;
    if (dir === last || dir === (last + 2) % 4) return;
    const t: Turn = { seq: ++mySeq.current, dir };
    list.push(t);
    const confirmed = Math.min(me.ack, lastSnap.current?.sim.snakes[mySeat].ack ?? 0);
    inputs.current[myId] = list.filter((x) => x.seq > confirmed).slice(-6);
    outbox.current.push(t);
    flushTurns(performance.now());
  }, [mySeat, myId, flushTurns]);

  // On a tall phone screen the arena may be drawn turned a quarter clockwise (see sizing below),
  // so arrows, swipes and the pad are read as screen directions and turned back here.
  const rotRef = useRef(false);
  const steer = useCallback((screen: Dir) => turn(rotRef.current ? (((screen + 3) % 4) as Dir) : screen), [turn]);

  useEffect(() => {
    if (!playing) return;
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const d = KEYS[e.key];
      if (d === undefined) return;
      e.preventDefault();
      if (!e.repeat) steer(d);
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [playing, steer]);

  const myAlive = mySeat !== null && hud.alive[mySeat];

  // Solo: personal best length per arena setup, on this device only.
  const solo = seats.length === 1 && mySeat !== null;
  const bestKey = `gn-best:snake-arena:${settings.arena ?? "medium"}:${settings.speed ?? "normal"}:${settings.walls ?? "solid"}:${cfg.bots}`;
  const [best] = useState<number | null>(() => {
    if (!solo) return null;
    try { const v = Number(localStorage.getItem(bestKey)); return v > 0 ? v : null; } catch { return null; }
  });
  const finalLen = state.end ? state.end.lengths[0] : null;
  const newBest = solo && finalLen !== null && (best === null || finalLen > best);
  useEffect(() => {
    if (newBest && finalLen !== null) try { localStorage.setItem(bestKey, String(finalLen)); } catch { /* ignore */ }
  }, [newBest, finalLen, bestKey]);
  const racing = playing && myAlive && !outcome;
  useEffect(() => {
    if (!racing) return;
    const stop = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    document.addEventListener("touchmove", stop, { passive: false });
    return () => document.removeEventListener("touchmove", stop);
  }, [racing]);

  const swipeFrom = useRef<{ x: number; y: number; id: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (!playing || e.pointerType === "mouse") return;
    swipeFrom.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = swipeFrom.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.hypot(dx, dy) < 16) return;
    steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
    swipeFrom.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = () => { swipeFrom.current = null; };

  // ---- sizing ------------------------------------------------------------------
  const rootRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [cell, setCell] = useState(12);
  const [rot, setRot] = useState(false);
  /** The touch pad: under the arena, beside it (phone on its side), or none. */
  const [pad, setPad] = useState<"below" | "side" | null>(null);
  const measure = useCallback(() => {
    const el = wrapRef.current, root = rootRef.current;
    if (!el || !root) return;
    const phone = window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 640;
    const where = !playing || !phone ? null : window.innerWidth > window.innerHeight * 1.2 ? "side" : "below";
    // On a phone the page scrolls so the board sits at the top (see below), so measure from there.
    const top = phone ? el.getBoundingClientRect().top - root.getBoundingClientRect().top + 8 : el.getBoundingClientRect().top + window.scrollY;
    const below = where === "below" ? PAD_H + 20 : phone ? 16 : 56;
    const h = Math.max(160, window.innerHeight - top - below);
    const w = el.clientWidth - 6 - (where === "side" ? PAD_W + 16 : 0);
    const fit = (c: number, r: number) => Math.max(6, Math.min(36, Math.floor(Math.min(w / c, h / r))));
    // A wide arena on a tall screen gets tiny cells: turn it a quarter if that makes them bigger.
    const flat = fit(cfg.cols, cfg.rows), turned = phone ? fit(cfg.rows, cfg.cols) : 0;
    setPad(where);
    setRot(turned > flat);
    rotRef.current = turned > flat;
    setCell(Math.max(flat, turned));
  }, [playing, cfg]);
  // Phones: bring the board to the top of the screen for the round (the lobby header can wait).
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !(window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 640)) return;
    const t = setTimeout(() => root.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
    return () => clearTimeout(t);
  }, []);
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(document.body);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [measure]);

  // ---- drawing -------------------------------------------------------------------
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const vc = rot ? cfg.rows : cfg.cols, vr = rot ? cfg.cols : cfg.rows;
  const W = vc * cell, H = vr * cell;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const font = getComputedStyle(canvas).fontFamily || "sans-serif";
    const colors = who.map((w) => w.hex);
    const grid = gridCanvas(vc, vr, cell, dpr);
    // Game cell (x, y) → where it's drawn, and game direction → drawn direction.
    const view = (x: number, y: number): [number, number] => (rot ? [cfg.rows - 1 - y, x] : [x, y]);
    const vdir = (d: number) => (rot ? (d + 1) % 4 : d);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    // Little effects: berries popping in, a sparkle when one is eaten, a burst when a snake crashes.
    const born = new Map<number, number>();
    const fx: { x: number; y: number; t: number; color: string; kind: "eat" | "crash" }[] = [];
    let seen: Sim | null = null;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const now = performance.now();
      const sim = simRef.current;
      if (sim !== seen) {
        const last = seen;
        seen = sim;
        const fresh = !last || Math.abs(sim.tick - last.tick) > 8;
        for (const f of sim.food) if (!born.has(f)) born.set(f, fresh ? 0 : now);
        for (const f of [...born.keys()]) {
          if (sim.food.includes(f)) continue;
          born.delete(f);
          if (calm || fresh) continue;
          const eater = sim.snakes.findIndex((s) => s.alive && s.body[0] === f);
          if (eater >= 0) { const [x, y] = view(f % cfg.cols, Math.floor(f / cfg.cols)); fx.push({ x, y, t: now, color: colors[eater], kind: "eat" }); }
        }
        if (last && !fresh && !calm) {
          sim.snakes.forEach((s, i) => {
            if (s.alive || !last.snakes[i]?.alive) return;
            const h = s.body[0];
            // Right where it bonked: half a cell ahead of the head.
            const [x, y] = view((h % cfg.cols) + DX[s.dir] * 0.5, Math.floor(h / cfg.cols) + DY[s.dir] * 0.5);
            fx.push({ x, y, t: now, color: colors[i], kind: "crash" });
          });
        }
      }
      const prev = prevRef.current && prevRef.current.tick === sim.tick - 1 ? prevRef.current : null;
      const a = anchor.current;
      const stepAt = a.time + (sim.tick - a.tick) * tickMs;
      const moving = sim.tick > cfg.startTick && !outcomeRef.current;
      const alpha = moving ? Math.max(0, Math.min(1, (now - stepAt) / tickMs)) : 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(grid, 0, 0, W, H);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.clip();
      // Food: berries that bob a little.
      for (const f of sim.food) {
        const [fxc, fyc] = view(f % cfg.cols, Math.floor(f / cfg.cols));
        const x = (fxc + 0.5) * cell, y = (fyc + 0.5) * cell;
        const bob = calm ? 0 : Math.sin(now / 260 + f) * cell * 0.04;
        const age = calm ? 1 : Math.min(1, (now - (born.get(f) ?? 0)) / 320);
        // Overshoot a little, then settle.
        const sc = age >= 1 ? 1 : 1 + 2.7 * (age - 1) ** 3 + 1.7 * (age - 1) ** 2;
        if (sc <= 0.02) continue;
        ctx.save();
        ctx.translate(x, y + bob);
        ctx.scale(sc, sc);
        drawBerry(ctx, 0, 0, cell);
        ctx.restore();
      }
      // Snakes: dead ones first (fading), then the living, mine on top.
      const order = sim.snakes.map((_, i) => i).sort((i, j) => rank(i) - rank(j));
      function rank(i: number) { return sim.snakes[i].alive ? (i === mySeat ? 2 : 1) : 0; }
      const tags: { x: number; y: number; side: boolean; name: string; color: string; me: boolean }[] = [];
      for (const i of order) {
        const s = sim.snakes[i];
        let op = 1;
        if (!s.alive) {
          const since = (sim.tick - s.died) * tickMs + Math.max(0, now - stepAt);
          op = 1 - since / FADE_MS;
          if (op <= 0) continue;
        }
        const p = prev?.snakes[i];
        const pts = s.body.map((c, k) => {
          const x1 = c % cfg.cols, y1 = Math.floor(c / cfg.cols);
          if (!s.alive || !p || !p.alive) return view(x1, y1);
          const pc = p.body[Math.min(k, p.body.length - 1)];
          const x0 = pc % cfg.cols, y0 = Math.floor(pc / cfg.cols);
          return view(x0 + wrapDelta(x1 - x0, cfg.cols) * alpha, y0 + wrapDelta(y1 - y0, cfg.rows) * alpha);
        });
        ctx.globalAlpha = Math.max(0, op);
        drawSnake(ctx, pts, vdir(s.dir), colors[i], cell, i === mySeat, !s.alive, who[i].bot);
        ctx.globalAlpha = 1;
        if (s.alive) tags.push({ x: (pts[0][0] + 0.5) * cell, y: (pts[0][1] + 0.5) * cell, side: vdir(s.dir) % 2 === 0, name: i === mySeat ? "You" : who[i].name, color: colors[i], me: i === mySeat });
      }
      // Effects on top of the snakes.
      for (let k = fx.length - 1; k >= 0; k--) {
        const e = fx[k];
        const life = e.kind === "eat" ? 420 : 650;
        const t = (now - e.t) / life;
        if (t >= 1) { fx.splice(k, 1); continue; }
        const cx = (e.x + 0.5) * cell, cy = (e.y + 0.5) * cell;
        const ease = 1 - (1 - t) * (1 - t);
        ctx.globalAlpha = 1 - t;
        if (e.kind === "eat") {
          ctx.strokeStyle = e.color;
          ctx.lineWidth = Math.max(1.5, cell * 0.12);
          ctx.beginPath();
          ctx.arc(cx, cy, cell * (0.35 + ease * 0.9), 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "#f25f7a";
          for (let j = 0; j < 6; j++) {
            const a = (j / 6) * Math.PI * 2 + 0.4;
            const r = cell * (0.4 + ease * 1.1);
            ctx.beginPath();
            ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, Math.max(1, cell * 0.11 * (1 - t)), 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          ctx.fillStyle = e.color;
          ctx.strokeStyle = INK;
          ctx.lineWidth = Math.max(1, cell * 0.06);
          for (let j = 0; j < 10; j++) {
            const a = (j / 10) * Math.PI * 2 + (j % 2) * 0.3;
            const r = cell * (0.3 + ease * (j % 2 ? 1.4 : 2.1));
            const sz = Math.max(1.5, cell * (j % 2 ? 0.16 : 0.22) * (1 - t * 0.6));
            ctx.beginPath();
            ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, sz, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          // A star-shaped "bonk" flash.
          ctx.fillStyle = "#ffe066";
          ctx.beginPath();
          const R = cell * (0.5 + ease * 0.6), r2 = R * 0.45;
          for (let j = 0; j < 16; j++) {
            const a = (j / 16) * Math.PI * 2;
            const rr = j % 2 ? r2 : R;
            ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      ctx.font = `600 ${Math.max(10, Math.min(14, cell * 0.55))}px ${font}`;
      // Mine first, so it keeps its spot; the rest step aside instead of piling up.
      // Heads count as taken too, so a pill never covers someone's face.
      const placed: Box[] = tags.map((t): Box => [t.x - cell * 0.5, t.y - cell * 0.5, cell, cell]);
      for (const t of [...tags].sort((a, b) => Number(b.me) - Number(a.me))) drawTag(ctx, t, cell, W, H, placed);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [W, H, vc, vr, rot, cell, cfg, who, mySeat, tickMs]);

  // ---- HUD ------------------------------------------------------------------------
  const countdown = hud.tick < cfg.startTick ? Math.ceil((cfg.startTick - hud.tick) / cfg.tps) : 0;
  const showGo = !outcome && hud.tick >= cfg.startTick && hud.tick - cfg.startTick < cfg.tps * 0.7;
  const left = cfg.endTick ? Math.max(0, cfg.endTick - Math.max(hud.tick, cfg.startTick)) / cfg.tps : null;
  const aliveN = hud.alive.filter(Boolean).length;
  const myHex = mySeat !== null ? getColor(seats[mySeat].color).hex : "#f25f7a";
  let status: string;
  if (outcome) status = "Round over";
  else if (countdown) status = playing ? "Get ready… eat berries, dodge everyone" : "Get ready…";
  else if (playing && !myAlive) status = "You're out! Watch the rest";
  else if (cfg.n === 1) status = "Grow as long as you can!";
  else status = `${aliveN} snake${aliveN === 1 ? "" : "s"} left`;

  const ranked = who.map((s, i) => ({ s, i })).sort((a, b) => Number(hud.alive[b.i]) - Number(hud.alive[a.i]) || hud.lengths[b.i] - hud.lengths[a.i]);

  return (
    // Swipes work anywhere on the board (arena, scoreboard, around the pad), not just on the grid.
    <div ref={rootRef} className="flex scroll-mt-2 flex-col items-center gap-2 select-none"
      style={{ touchAction: racing ? "none" : undefined }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}>
      <div className="card flex min-h-11 w-full max-w-[1000px] items-center justify-between gap-2 px-3 py-1.5 font-display font-semibold">
        <span className={`tabular-nums ${left !== null && left < 15 && !countdown ? "text-berry-dark" : ""}`}>
          {left === null ? "No time limit" : `⏳ ${fmtClock(left)}`}
        </span>
        {solo && (best !== null || newBest) && (
          <span key={newBest ? "new" : "old"}
            className={`shrink-0 rounded-full border-2 border-ink px-2 text-xs sm:text-sm ${newBest ? "pop-in" : "bg-paper"}`}
            style={newBest ? { background: "#ffe066" } : undefined}
            data-testid="snake-best">
            {newBest ? `New best: ${finalLen}!` : `Best ${best}`}
          </span>
        )}
        <span className="truncate text-sm text-ink-soft sm:text-base">{status}</span>
      </div>

      <div className="flex w-full max-w-[1000px] flex-wrap justify-center gap-1.5" aria-label="Scoreboard">
        {ranked.map(({ s, i }) => {
          const alive = hud.alive[i];
          const hex = s.hex;
          return (
            <span key={s.id}
              className={`flex items-center gap-1 rounded-full border-2 py-0.5 pl-1 pr-2 text-xs font-extrabold sm:text-sm ${i === mySeat ? "border-ink" : "border-line"} ${alive ? "" : "opacity-50"}`}
              style={{ background: `color-mix(in srgb, ${hex} ${alive ? 22 : 8}%, var(--color-paper))` }}
              data-testid={`score-${i}`}>
              <span className={`inline-block h-3 w-3 border-2 border-ink ${s.bot ? "rounded-[3px]" : "rounded-full"}`} style={{ background: hex }} />
              <span className="max-w-[6rem] truncate">{i === mySeat ? "You" : s.name}</span>
              <span className="tabular-nums">{hud.lengths[i]}</span>
              {!alive && <span className="font-bold text-ink-soft">out</span>}
            </span>
          );
        })}
      </div>

      <div ref={wrapRef} className="flex w-full items-center justify-center gap-4">
        <div
          className="relative rounded-xl border-[3px] border-ink bg-paper"
          style={{
            boxShadow: "0 5px 0 var(--color-ink)",
            borderStyle: cfg.wrap ? "dashed" : "solid",
            touchAction: playing ? "none" : undefined,
            width: W + 6, height: H + 6,
          }}
        >
          <canvas ref={canvasRef} className="block rounded-[9px] font-display" style={{ width: W, height: H }}
            role="img" aria-label="Snake arena" data-referee={amRef ? "1" : "0"} />
          {(countdown > 0 || showGo) && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <div key={countdown} className="pop-in grid h-24 w-24 place-items-center rounded-full border-[3px] border-ink font-display text-5xl font-bold sm:h-28 sm:w-28 sm:text-6xl"
                style={{ background: countdown ? "#ffe8a3" : "#d8f5e9", boxShadow: "0 5px 0 var(--color-ink)" }}>
                {countdown || "Go!"}
              </div>
            </div>
          )}
          {outcome && state.end && <Podium who={who} ranking={state.end.ranking} lengths={state.end.lengths} myId={myId} />}
        </div>
        {pad === "side" && <DPad color={myHex} onPress={steer} disabled={!racing} />}
      </div>

      {pad === "below" && <DPad color={myHex} onPress={steer} disabled={!racing} />}
      {playing && !pad && (
        <p className="text-sm font-semibold text-ink-soft">
          Arrow keys or WASD to turn{cfg.wrap ? " · the edges wrap around" : " · the walls are solid"}
        </p>
      )}
      {!playing && <p className="text-sm font-semibold text-ink-soft">You&apos;re watching live</p>}
    </div>
  );
}

function Podium({ who, ranking, lengths, myId }: { who: Who[]; ranking: string[]; lengths: number[]; myId: string }) {
  return (
    <div className="pointer-events-none absolute right-2 top-2 flex flex-col gap-0.5 rounded-xl border-2 border-ink bg-paper/90 px-2 py-1 text-xs font-bold">
      {ranking.slice(0, 4).map((id, k) => {
        const i = who.findIndex((w) => w.id === id);
        const w = who[i];
        if (!w) return null;
        return (
          <span key={id} className="flex items-center gap-1">
            <span className="w-3 text-ink-soft">{k + 1}</span>
            {w.seat ? <Sprite sprite={w.seat.sprite} color={w.seat.color} size={16} /> : <BotFace color={w.hex} />}
            <span className="max-w-[5rem] truncate">{w.id === myId ? "You" : w.name}</span>
            <span className="tabular-nums text-ink-soft">{lengths[i]}</span>
          </span>
        );
      })}
    </div>
  );
}

/** A tiny robot face for lists (bots have no sprite). */
function BotFace({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
      <path d="M8 4V1.8" stroke={INK} strokeWidth="1.4" />
      <circle cx="8" cy="1.8" r="1.4" fill="#f25f7a" stroke={INK} strokeWidth="1" />
      <rect x="1.5" y="4" width="13" height="11" rx="2.5" fill={color} stroke={INK} strokeWidth="1.5" />
      <rect x="4" y="7" width="3" height="3" fill="#fff" stroke={INK} strokeWidth="1" />
      <rect x="9" y="7" width="3" height="3" fill="#fff" stroke={INK} strokeWidth="1" />
      <path d="M5.5 12.5h5" stroke={INK} strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function fmtClock(sec: number) {
  const s = Math.ceil(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function wrapDelta(d: number, size: number) {
  if (d > size / 2) return d - size;
  if (d < -size / 2) return d + size;
  return d;
}

function gridCanvas(cols: number, rows: number, cell: number, dpr: number) {
  const c = document.createElement("canvas");
  c.width = Math.round(cols * cell * dpr);
  c.height = Math.round(rows * cell * dpr);
  const g = c.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = "#fffdf8";
  g.fillRect(0, 0, cols * cell, rows * cell);
  g.fillStyle = "#fbf1e3";
  for (let y = 0; y < rows; y++) for (let x = (y & 1); x < cols; x += 2) g.fillRect(x * cell, y * cell, cell, cell);
  g.strokeStyle = "#f1e2cf";
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 1; x < cols; x++) { g.moveTo(x * cell + 0.5, 0); g.lineTo(x * cell + 0.5, rows * cell); }
  for (let y = 1; y < rows; y++) { g.moveTo(0, y * cell + 0.5); g.lineTo(cols * cell, y * cell + 0.5); }
  g.stroke();
  return c;
}

function drawBerry(ctx: CanvasRenderingContext2D, x: number, y: number, cell: number) {
  const r = cell * 0.3;
  ctx.fillStyle = "#94D82D";
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1, cell * 0.07);
  ctx.beginPath();
  ctx.ellipse(x + r * 0.45, y - r * 0.95, r * 0.45, r * 0.24, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#f25f7a";
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.beginPath();
  ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.22, 0, Math.PI * 2);
  ctx.fill();
}

/** Body as an outlined tube; segments that jump across a wrapped edge aren't joined. */
function drawSnake(ctx: CanvasRenderingContext2D, pts: number[][], dir: number, color: string, cell: number, me: boolean, dead: boolean, bot = false) {
  const P = pts.map(([x, y]) => [(x + 0.5) * cell, (y + 0.5) * cell]);
  const runs: number[][][] = [];
  let run: number[][] = [];
  P.forEach((p, k) => {
    if (k > 0) {
      const q = P[k - 1];
      if (Math.abs(p[0] - q[0]) > cell * 1.5 || Math.abs(p[1] - q[1]) > cell * 1.5) { runs.push(run); run = []; }
    }
    run.push(p);
  });
  runs.push(run);
  const w = cell * 0.74;
  const outline = Math.max(1.5, cell * 0.1);
  const stroke = (style: string, width: number) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const r of runs) {
      ctx.beginPath();
      ctx.moveTo(r[0][0], r[0][1]);
      if (r.length === 1) ctx.lineTo(r[0][0] + 0.01, r[0][1]);
      for (let k = 1; k < r.length; k++) ctx.lineTo(r[k][0], r[k][1]);
      ctx.stroke();
    }
  };
  if (me && !dead) stroke(lighten(color, 0.55), w + outline * 2 + cell * 0.34);
  stroke(INK, w + outline * 2);
  stroke(color, w);
  // Belly stripe.
  stroke(lighten(color, 0.35), w * 0.28);
  // Head.
  const [hx, hy] = P[0];
  const fx = [0, 1, 0, -1][dir], fy = [-1, 0, 1, 0][dir];
  const sx = -fy, sy = fx; // sideways
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = outline;
  if (bot) {
    // Robot: a boxy head, an antenna with a red bulb and square eyes.
    ctx.beginPath();
    ctx.roundRect(hx - cell * 0.46, hy - cell * 0.46, cell * 0.92, cell * 0.92, cell * 0.16);
    ctx.fill();
    ctx.stroke();
    const bx = hx + sx * cell * 0.46 - fx * cell * 0.12, by = hy + sy * cell * 0.46 - fy * cell * 0.12;
    const tx = hx + sx * cell * 0.86 - fx * cell * 0.32, ty = hy + sy * cell * 0.86 - fy * cell * 0.32;
    ctx.lineWidth = Math.max(1.5, cell * 0.09);
    ctx.beginPath();
    ctx.moveTo(bx, by); ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.fillStyle = "#f25f7a";
    ctx.lineWidth = Math.max(1, cell * 0.06);
    ctx.beginPath();
    ctx.arc(tx, ty, Math.max(2, cell * 0.15), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    for (const side of [-1, 1]) {
      const ex = hx + fx * cell * 0.12 + sx * side * cell * 0.2;
      const ey = hy + fy * cell * 0.12 + sy * side * cell * 0.2;
      const r = cell * 0.12;
      ctx.lineWidth = Math.max(1, cell * 0.05);
      if (dead) {
        ctx.beginPath();
        ctx.moveTo(ex - r * 0.8, ey - r * 0.8); ctx.lineTo(ex + r * 0.8, ey + r * 0.8);
        ctx.moveTo(ex + r * 0.8, ey - r * 0.8); ctx.lineTo(ex - r * 0.8, ey + r * 0.8);
        ctx.stroke();
        continue;
      }
      ctx.fillStyle = "#fff";
      ctx.fillRect(ex - r, ey - r, r * 2, r * 2);
      ctx.strokeRect(ex - r, ey - r, r * 2, r * 2);
      ctx.fillStyle = INK;
      const p = r * 0.55;
      ctx.fillRect(ex + fx * r * 0.35 - p / 2, ey + fy * r * 0.35 - p / 2, p, p);
    }
    return;
  }
  ctx.beginPath();
  ctx.arc(hx, hy, cell * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  for (const side of [-1, 1]) {
    const ex = hx + fx * cell * 0.14 + sx * side * cell * 0.2;
    const ey = hy + fy * cell * 0.14 + sy * side * cell * 0.2;
    if (dead) {
      const r = cell * 0.09;
      ctx.lineWidth = Math.max(1, cell * 0.06);
      ctx.beginPath();
      ctx.moveTo(ex - r, ey - r); ctx.lineTo(ex + r, ey + r);
      ctx.moveTo(ex + r, ey - r); ctx.lineTo(ex - r, ey + r);
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(ex, ey, cell * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1, cell * 0.04);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(ex + fx * cell * 0.05, ey + fy * cell * 0.05, cell * 0.07, 0, Math.PI * 2);
    ctx.fill();
  }
}

type Box = [number, number, number, number];
const hits = (a: Box, b: Box) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** Name pill next to a head: above it when moving sideways, beside it when moving up or down (so it never
 *  sits on the body). When that spot is taken by another pill (snakes bunched up), it tries the other spots. */
function drawTag(ctx: CanvasRenderingContext2D, t: { x: number; y: number; side: boolean; name: string; color: string; me: boolean }, cell: number, W: number, H: number, placed: Box[]) {
  const name = t.name.length > 10 ? `${t.name.slice(0, 9)}…` : t.name;
  const tw = ctx.measureText(name).width + 10;
  const th = Math.max(14, Math.min(19, cell * 0.8));
  const gap = cell * 0.6 + 2;
  const right: Box = [t.x + gap, t.y - th / 2, tw, th];
  const left: Box = [t.x - gap - tw, t.y - th / 2, tw, th];
  const above: Box = [t.x - tw / 2, t.y - gap - th, tw, th];
  const under: Box = [t.x - tw / 2, t.y + gap, tw, th];
  const order = t.side ? [right, left, above, under] : [above, under, right, left];
  const inside = (b: Box): Box => [Math.max(2, Math.min(W - b[2] - 2, b[0])), Math.max(2, Math.min(H - b[3] - 2, b[1])), b[2], b[3]];
  const spots = order.map(inside);
  let box = spots.find((b) => !placed.some((o) => hits(b, o)));
  if (!box) {
    // Everything's crowded: stack it just under whatever it bumps into.
    box = spots[0];
    for (let k = 0; k < 8 && placed.some((o) => hits(box!, o)); k++) {
      const o = placed.find((q) => hits(box!, q))!;
      box = inside([box[0], o[1] + o[3] + 1, tw, th]);
    }
  }
  placed.push(box);
  const [x, y] = box;
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = t.me ? lighten(t.color, 0.6) : "#fffdf8";
  ctx.strokeStyle = t.me ? INK : t.color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, tw, th, th / 2);
  ctx.fill();
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name, x + tw / 2, y + th / 2 + 0.5);
}

function DPad({ color, onPress, disabled }: { color: string; onPress: (d: Dir) => void; disabled: boolean }) {
  const btn = (d: Dir, label: string, area: string, rot: number) => (
    <button
      key={d}
      aria-label={label}
      disabled={disabled}
      className="grid h-16 w-16 place-items-center rounded-2xl border-[3px] border-ink active:translate-y-[3px] disabled:opacity-50"
      style={{ gridArea: area, background: lighten(color, 0.6), boxShadow: "0 3px 0 var(--color-ink)", touchAction: "none" }}
      onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onPress(d); }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg width="28" height="28" viewBox="0 0 22 22" style={{ transform: `rotate(${rot}deg)` }}>
        <path d="M11 4L18 15H4Z" fill={INK} strokeLinejoin="round" stroke={INK} strokeWidth="2" />
      </svg>
    </button>
  );
  return (
    <div className="grid gap-1.5" style={{ gridTemplateAreas: `". u ." "l . r" ". d ."`, gridTemplateColumns: "repeat(3, 4rem)" }}>
      {btn(0, "Up", "u", 0)}
      {btn(3, "Left", "l", -90)}
      {btn(1, "Right", "r", 90)}
      {btn(2, "Down", "d", 180)}
    </div>
  );
}
