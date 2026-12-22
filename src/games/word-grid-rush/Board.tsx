"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor, lighten } from "@/lib/colors";
import { refereeOf } from "../shared/referee";
import { useWords } from "../shared/words";
import type { BoardProps, Seat, Seats } from "../types";
import {
  GRACE_MS, adjacent, fmtClock, pointsFor, results, solve, trace, wordOf,
  type Move, type State,
} from "./logic";

const SIGNAL_MS = 3000;
const INNER = 0.42; // drag hit radius, as a share of a cell: diagonals slip between circles

type Saved = { endAt: number; found: string[] };
type Peer = { count: number; score: number; endAt?: number };
type Sig = { wgr: 1; count?: number; score?: number; left?: number; hello?: 1 };
type Feedback = { text: string; kind: "good" | "dup" | "bad"; id: number };
type Drag = { id: number; down: number; moved: boolean; x: number; y: number };

const CSS = `
@keyframes wgr-tile { 0%{transform:translateY(2px) scale(1)} 45%{transform:translateY(1px) scale(1.12)} 100%{transform:translateY(2px) scale(1)} }
.wgr-on { animation: wgr-tile .18s ease-out; }
@keyframes wgr-good { 0%{transform:scale(1)} 40%{transform:scale(1.14) rotate(-3deg)} 100%{transform:scale(1)} }
.wgr-good { animation: wgr-good .35s ease-out; }
@keyframes wgr-bad { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-5px)} 50%{transform:translateX(5px)} 75%{transform:translateX(-3px)} }
.wgr-bad { animation: wgr-bad .3s ease-in-out; }
@keyframes wgr-tick { 0%,100%{transform:scale(1)} 50%{transform:scale(1.18)} }
.wgr-hurry { animation: wgr-tick 1s ease-in-out infinite; display:inline-block; }
@keyframes wgr-count { 0%{transform:scale(1.6); opacity:0} 25%{transform:scale(1); opacity:.5} 100%{transform:scale(.9); opacity:.25} }
.wgr-count { animation: wgr-count 1s ease-out both; opacity:.35; -webkit-text-stroke: .02em var(--color-paper); }
@keyframes wgr-stamp { 0%{transform:scale(2) rotate(-10deg); opacity:0} 60%{transform:scale(.94) rotate(-4deg); opacity:1} 100%{transform:scale(1) rotate(-4deg)} }
.wgr-stamp { animation: wgr-stamp .4s cubic-bezier(.2,.9,.3,1.2) both; transform: rotate(-4deg); }
@media (prefers-reduced-motion: reduce) { .wgr-on,.wgr-good,.wgr-bad,.wgr-hurry,.wgr-count,.wgr-stamp { animation: none; } }
`;

function load(key: string): Saved | null {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { return null; }
}

const face = (t: string) => (t === "qu" ? "Qu" : t.toUpperCase());
const scoreOf = (words: string[]) => words.reduce((s, w) => s + pointsFor(w), 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function Board({ state, seats, myId, mySeat, sendMove, sendSignal, onSignal, roundKey, outcome, online, holdResult }: BoardProps<State, Move, Seats>) {
  const { size, tiles, minLen } = state;
  // (Two players get the taller seat cards above the board, so the grid leaves room for them.)
  const playing = mySeat !== null;
  const me: Seat | null = playing ? seats[mySeat] : null;
  const myHex = me ? getColor(me.color).hex : "#4DABF7";
  const dict = useWords();
  const storeKey = `wgr:${roundKey}`;

  // ---- local clock + found words (survive a refresh) ---------------------------
  const [saved] = useState<Saved>(() => load(storeKey) ?? { endAt: Date.now() + state.time * 1000, found: [] });
  const endAt = saved.endAt;
  const [found, setFound] = useState<string[]>(saved.found);
  const foundRef = useRef(found);
  useEffect(() => {
    foundRef.current = found;
    try { sessionStorage.setItem(storeKey, JSON.stringify({ endAt, found })); } catch { /* full */ }
  }, [storeKey, endAt, found]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (outcome) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [outcome]);

  const mySub = state.subs[myId];
  const timeUp = now >= endAt;
  const canPlay = playing && !timeUp && !mySub && !outcome;
  const canPlayRef = useRef(canPlay);
  useEffect(() => { canPlayRef.current = canPlay; }, [canPlay]);

  // ---- hand in at zero; the referee calls time after a grace period -------------
  const sentRef = useRef(false);
  const handIn = useCallback(() => {
    if (sentRef.current) return;
    sentRef.current = true;
    sendMove({ type: "words", words: foundRef.current, name: me?.nickname });
  }, [sendMove, me]);
  useEffect(() => {
    if (!playing || mySub || outcome || !timeUp) return;
    handIn();
  }, [playing, mySub, outcome, timeUp, handIn]);
  // "Done" asks once more before handing in early.
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 3000);
    return () => clearTimeout(t);
  }, [sure]);

  // "Time's up!" gets a moment on screen before the result card covers the grid.
  const [stamp, setStamp] = useState(false);
  const [wasUp, setWasUp] = useState(timeUp);
  if (wasUp !== timeUp) {
    setWasUp(timeUp);
    if (timeUp && playing) setStamp(true);
  }
  useEffect(() => {
    if (!stamp) return;
    const t = setTimeout(() => setStamp(false), 1400);
    return () => clearTimeout(t);
  }, [stamp]);
  useEffect(() => { holdResult?.(stamp); }, [stamp, holdResult]);
  useEffect(() => () => holdResult?.(false), [holdResult]);

  const referee = refereeOf(seats, online);
  const closeRef = useRef(false);
  useEffect(() => {
    if (referee !== myId || outcome || state.closed || closeRef.current || now < endAt + GRACE_MS) return;
    closeRef.current = true;
    sendMove({ type: "close" });
  }, [referee, myId, outcome, state.closed, now, endAt, sendMove]);

  // ---- live standings (throttled signals, no words) -----------------------------
  const [peers, setPeers] = useState<Record<string, Peer>>({});
  const myScore = useMemo(() => scoreOf(found), [found]);
  const lastSent = useRef({ at: 0, count: -1 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback((force = false) => {
    if (!playing) return;
    const f = foundRef.current;
    if (!force && f.length === lastSent.current.count) return;
    lastSent.current = { at: Date.now(), count: f.length };
    sendSignal({ wgr: 1, count: f.length, score: scoreOf(f), left: Math.max(0, endAt - Date.now()) } satisfies Sig);
  }, [playing, sendSignal, endAt]);
  const schedule = useCallback((force = false, delay = 0) => {
    if (timer.current) return;
    const wait = Math.max(delay, SIGNAL_MS - (Date.now() - lastSent.current.at));
    timer.current = setTimeout(() => { timer.current = null; flush(force); }, wait);
  }, [flush]);
  useEffect(() => {
    if (playing && !outcome && found.length !== lastSent.current.count && found.length > 0) schedule();
  }, [found, playing, outcome, schedule]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  useEffect(() => onSignal((from, data) => {
    const d = data as Sig;
    if (!d || d.wgr !== 1) return;
    if (d.hello) {
      // Someone just arrived (or refreshed): tell them where we stand.
      if (foundRef.current.length) schedule(true, Math.random() * 800);
      return;
    }
    if (typeof d.count !== "number" || typeof d.score !== "number") return;
    const p: Peer = { count: d.count, score: d.score, endAt: typeof d.left === "number" ? Date.now() + d.left : undefined };
    setPeers((old) => ({ ...old, [from]: p }));
  }), [onSignal, schedule]);
  useEffect(() => {
    if (!outcome) sendSignal({ wgr: 1, hello: 1 } satisfies Sig);
  }, [sendSignal, outcome]);

  // Spectators borrow a player's clock when they have one.
  const shownEnd = playing ? endAt : Object.values(peers).find((p) => p.endAt)?.endAt ?? endAt;
  const left = Math.max(0, shownEnd - now);

  // ---- feedback ----------------------------------------------------------------
  const [fb, setFb] = useState<Feedback | null>(null);
  const [flash, setFlash] = useState<{ path: number[]; kind: Feedback["kind"] } | null>(null);
  const fbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((text: string, kind: Feedback["kind"], path: number[]) => {
    setFb({ text, kind, id: Date.now() });
    setFlash({ path, kind });
    if (fbTimer.current) clearTimeout(fbTimer.current);
    fbTimer.current = setTimeout(() => { setFb(null); setFlash(null); }, 1300);
  }, []);
  useEffect(() => () => { if (fbTimer.current) clearTimeout(fbTimer.current); }, []);

  const submitWord = useCallback((word: string, path: number[]) => {
    if (!canPlayRef.current || !word) return;
    const shown = word.toUpperCase();
    if (word.length < minLen) return say(`Too short (${minLen}+)`, "bad", path);
    if (foundRef.current.includes(word)) return say(`${shown}: already found`, "dup", path);
    if (!dict) return say("Words still loading…", "dup", path);
    if (!dict.has(word)) return say(`${shown}: not a word`, "bad", path);
    const next = [word, ...foundRef.current];
    foundRef.current = next;
    setFound(next);
    say(`+${pointsFor(word)} ${shown}`, "good", path);
  }, [dict, minLen, say]);

  // ---- building a word: drag, tap, or type --------------------------------------
  const [path, setPathState] = useState<number[]>([]);
  const pathRef = useRef<number[]>([]);
  const setPath = useCallback((p: number[]) => { pathRef.current = p; setPathState(p); }, []);
  const [typed, setTyped] = useState("");
  const gridRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  const cellAt = (x: number, y: number, inner: boolean) => {
    const el = gridRef.current;
    if (!el) return -1;
    const r = el.getBoundingClientRect();
    const cw = r.width / size, ch = r.height / size;
    const cx = Math.floor((x - r.left) / cw), cy = Math.floor((y - r.top) / ch);
    if (cx < 0 || cy < 0 || cx >= size || cy >= size) return -1;
    if (inner) {
      const dx = (x - r.left) / cw - (cx + 0.5), dy = (y - r.top) / ch - (cy + 0.5);
      if (Math.hypot(dx, dy) > INNER) return -1;
    }
    return cy * size + cx;
  };

  const enter = (c: number) => {
    const d = drag.current!;
    let p = pathRef.current;
    if (!d.moved) {
      if (c === d.down) return;
      d.moved = true;
      p = p[p.length - 1] === d.down ? p : [d.down];
    }
    const last = p[p.length - 1];
    if (c === last) { if (p !== pathRef.current) setPath(p); return; }
    if (p.length >= 2 && c === p[p.length - 2]) p = p.slice(0, -1);
    else if (!p.includes(c) && adjacent(last, c, size)) p = [...p, c];
    if (p !== pathRef.current) setPath(p);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!canPlay || drag.current) return;
    const c = cellAt(e.clientX, e.clientY, false);
    if (c < 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, down: c, moved: false, x: e.clientX, y: e.clientY };
    if (typed) setTyped("");
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    // Walk the segment in small steps so fast swipes don't skip a tile.
    const el = gridRef.current!;
    const step = el.getBoundingClientRect().width / size / 5;
    const dist = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    const n = Math.max(1, Math.ceil(dist / step));
    for (let i = 1; i <= n; i++) {
      const c = cellAt(d.x + ((e.clientX - d.x) * i) / n, d.y + ((e.clientY - d.y) * i) / n, true);
      if (c >= 0) enter(c);
    }
    d.x = e.clientX;
    d.y = e.clientY;
  };
  const tap = (c: number) => {
    const p = pathRef.current;
    const last = p[p.length - 1];
    if (!p.length) setPath([c]);
    else if (c === last) setPath(p.slice(0, -1));
    else if (p.includes(c)) setPath(p.slice(0, p.indexOf(c) + 1));
    else if (adjacent(last, c, size)) setPath([...p, c]);
    else setPath([c]);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.moved) {
      const p = pathRef.current;
      setPath([]);
      if (p.length > 1) submitWord(wordOf(p, tiles), p);
    } else tap(d.down);
  };
  const onPointerCancel = () => {
    if (drag.current?.moved) setPath([]);
    drag.current = null;
  };

  const typedPath = useMemo(() => {
    if (!typed) return [];
    return trace(typed, tiles, size) ?? (typed.endsWith("q") ? trace(`${typed}u`, tiles, size) : null) ?? [];
  }, [typed, tiles, size]);
  const submitTyped = () => {
    const w = typed;
    if (!w) return;
    setTyped("");
    const p = trace(w, tiles, size);
    if (!p) return say(`${w.toUpperCase()}: not on the grid`, "bad", []);
    submitWord(w, p);
  };
  const submitTapped = () => {
    const p = pathRef.current;
    setPath([]);
    if (p.length) submitWord(wordOf(p, tiles), p);
  };

  // Laptop: just start typing, Enter to submit.
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!canPlay) return;
    const down = (e: KeyboardEvent) => {
      if (e.target === inputRef.current || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (/^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        setPath([]);
        setTyped((s) => (s + e.key.toLowerCase()).slice(0, 20));
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [canPlay, setPath]);

  // ---- end of round ------------------------------------------------------------
  const res = useMemo(() => (outcome ? results(state) : null), [outcome, state]);
  const final = res?.find((r) => r.id === myId);
  const missed = useMemo(() => {
    if (!outcome || !dict) return null;
    const all = solve(dict, state);
    const got = new Set(Object.values(state.subs).flat());
    return { total: all.length, got: all.filter((w) => got.has(w)).length, best: all.filter((w) => !got.has(w)).slice(0, 8) };
  }, [outcome, dict, state]);
  const [pick, setPick] = useState<string | null>(null);
  const pickPath = useMemo(() => (pick ? trace(pick, tiles, size) ?? [] : []), [pick, tiles, size]);

  // ---- drawing -----------------------------------------------------------------
  const lit = outcome ? pickPath : path.length ? path : typedPath;
  const litSet = new Set(lit);
  const flashSet = new Set(flash?.path ?? []);
  const flashBg = flash?.kind === "good" ? "#b9f0d6" : flash?.kind === "dup" ? "#ffe8a3" : "#ffc2cc";
  const current = path.length ? wordOf(path, tiles) : typed;
  const hurry = !outcome && left < 10_000 && left > 0;

  let headline: React.ReactNode;
  if (outcome) headline = <span>Round over · tap a word to see it on the grid</span>;
  else if (canPlay && current) headline = <span className="text-2xl tracking-wide">{current.toUpperCase()}</span>;
  else if (fb) headline = null;
  else if (playing && (timeUp || mySub)) headline = <span>{timeUp ? "Time's up!" : "Handed in!"} Waiting for everyone&hellip;</span>;
  else if (!playing) headline = <span className="text-ink-soft">Watching the race</span>;
  else headline = <span className="text-ink-soft">{dict ? "Drag across letters to make words" : "Loading words…"}</span>;

  return (
    <div className="flex flex-col gap-2 select-none">
      <style>{CSS}</style>
      {seats.length > 1 && <Standings seats={seats} myId={myId} state={state} peers={peers} mine={playing ? { count: found.length, score: myScore } : null} over={!!outcome} />}

      <div className="flex flex-col items-center gap-3 lg:flex-row lg:items-start lg:justify-center">
        <div className="flex w-full flex-col items-center gap-2" style={{ maxWidth: outcome ? "min(100%, 420px)" : `min(100%, 560px, max(280px, calc(100dvh - ${seats.length === 2 ? 390 : 330}px)))` }}>
          <div className="card flex min-h-14 w-full items-center gap-2 px-3 py-1.5 font-display font-semibold">
            <span className={`min-w-14 tabular-nums text-xl ${hurry ? "text-berry-dark" : ""}`} aria-label="Time left">
              <span className={hurry ? "wgr-hurry" : ""}>{outcome ? "0:00" : fmtClock(left)}</span>
            </span>
            <div className="relative flex min-w-0 flex-1 items-center justify-center text-center" aria-live="polite">
              {headline}
              {fb && !(canPlay && current) && (
                <span key={fb.id} className={`${fb.kind === "good" ? "pop-in" : "wgr-bad"} max-w-full truncate whitespace-nowrap rounded-full border-2 border-ink px-3 py-0.5 text-base sm:text-lg ${fb.kind === "good" ? "bg-mintbg" : fb.kind === "dup" ? "bg-butter" : "bg-[#ffd6dd]"}`}>
                  {fb.text}
                </span>
              )}
            </div>
            {playing && (
              <span className="min-w-14 text-right text-sm leading-tight">
                <b key={final ? "final" : myScore} className={`inline-block text-xl tabular-nums ${!final && myScore ? "wgr-good" : ""}`}>{final ? final.score : myScore}</b> pts<br />
                <span className="text-ink-soft">{plural(final ? final.words.length : found.length, "word")}</span>
              </span>
            )}
          </div>

          <div className="w-full rounded-2xl border-[3px] border-ink bg-[#e9d3b8] p-1.5" style={{ boxShadow: "0 5px 0 var(--color-ink)" }}>
            <div
              ref={gridRef}
              className="relative grid aspect-square w-full"
              style={{ gridTemplateColumns: `repeat(${size}, 1fr)`, touchAction: "none", containerType: "inline-size", cursor: canPlay ? "pointer" : "default" }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              onContextMenu={(e) => e.preventDefault()}
              role="grid"
              aria-label="Letter grid"
            >
              {tiles.map((t, i) => {
                const on = litSet.has(i);
                const fl = !on && flashSet.has(i);
                return (
                  <div key={i} className="p-[5%]" role="gridcell" aria-label={face(t)} aria-selected={on}>
                    <div
                      className={`grid h-full w-full place-items-center rounded-[22%] border-[3px] border-ink font-display font-bold transition-transform duration-75 ${on ? "wgr-on" : fl && flash?.kind === "good" ? "wgr-good" : fl ? "wgr-bad" : ""}`}
                      style={{
                        fontSize: `${(t === "qu" ? 34 : 46) / size}cqw`,
                        background: on ? lighten(myHex, 0.35) : fl ? flashBg : "#fffdf8",
                        boxShadow: on ? "0 1px 0 var(--color-ink)" : "0 3px 0 var(--color-ink)",
                        transform: on ? "translateY(2px)" : undefined,
                      }}
                    >
                      {face(t)}
                    </div>
                  </div>
                );
              })}
              {!outcome && left > 0 && left <= 5000 && (
                <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
                  <span key={Math.ceil(left / 1000)} className="wgr-count font-display font-bold tabular-nums text-berry-dark" style={{ fontSize: "48cqw" }}>
                    {Math.ceil(left / 1000)}
                  </span>
                </div>
              )}
              {(stamp || (!outcome && playing && timeUp)) && (
                <div className="pointer-events-none absolute inset-0 grid place-items-center bg-ink/15" aria-hidden>
                  <span className="wgr-stamp rounded-2xl border-[3px] border-ink bg-butter px-5 py-2 font-display font-bold" style={{ fontSize: "13cqw", boxShadow: "0 5px 0 var(--color-ink)" }}>
                    Time&apos;s up!
                  </span>
                </div>
              )}
              {lit.length > 1 && (
                <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${size} ${size}`} aria-hidden>
                  <polyline
                    points={lit.map((i) => `${(i % size) + 0.5},${Math.floor(i / size) + 0.5}`).join(" ")}
                    fill="none" stroke={myHex} strokeOpacity={0.55} strokeWidth={0.16} strokeLinecap="round" strokeLinejoin="round"
                  />
                </svg>
              )}
            </div>
          </div>

          {canPlay && (
            <div className="flex w-full items-center gap-2">
              <input
                ref={inputRef}
                className="input hidden min-w-0 flex-1 !py-1.5 !text-lg uppercase [@media(pointer:fine)]:block"
                placeholder="Or type a word + Enter"
                value={typed}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                onChange={(e) => { setPath([]); setTyped(e.target.value.toLowerCase().replace(/[^a-z]/g, "").slice(0, 20)); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); submitTyped(); }
                  if (e.key === "Escape") setTyped("");
                }}
              />
              <span className="flex-1 text-sm font-semibold text-ink-soft [@media(pointer:fine)]:hidden">
                Swipe a word, or tap letters then Submit
              </span>
              {!path.length && !typed ? (
                <button className={`btn btn-small ${sure ? "btn-primary" : "btn-secondary"}`} onClick={() => (sure ? handIn() : setSure(true))}
                  title="Hand in your words now">
                  {sure ? "Hand in?" : "Done"}
                </button>
              ) : (
                <button className="btn btn-secondary btn-small" onClick={() => { setPath([]); setTyped(""); }}>Clear</button>
              )}
              <button className="btn btn-primary btn-small" disabled={!path.length && !typed} onClick={() => (typed ? submitTyped() : submitTapped())}>Submit</button>
            </div>
          )}
        </div>

        {!outcome && (
          <aside className="card w-full p-3 lg:sticky lg:top-3 lg:w-72">
            {playing ? (
              <>
                <h2 className="mb-2 flex items-baseline justify-between font-display text-lg font-semibold">
                  Your words <span className="text-sm text-ink-soft">{minLen}+ letters</span>
                </h2>
                {found.length === 0 ? (
                  <p className="text-sm text-ink-soft">Nothing yet. Longer words score more: 5 letters = 2, 6 = 3, 7 = 5, 8+ = 11.</p>
                ) : (
                  <ul className="flex max-h-[50vh] flex-wrap gap-1.5 overflow-y-auto lg:max-h-[60vh]">
                    {found.map((w, i) => (
                      <li key={w} className={`${i === 0 ? "pop-in bg-mintbg" : "bg-cream"} rounded-full border-2 border-line px-2 py-0.5 font-display text-sm font-semibold uppercase transition-colors duration-700`}>
                        {w} <span className="text-ink-soft">+{pointsFor(w)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="text-sm text-ink-soft">
                Everyone has the same letters. Words stay secret until time runs out, then you&apos;ll see who found what.
              </p>
            )}
          </aside>
        )}
      </div>

      {outcome && res && (
        <>
          {state.players.length === 1 && mySeat !== null && <PersonalBest state={state} score={res[0]?.score ?? 0} roundKey={roundKey} />}
          <Results seats={seats} myId={myId} res={res} state={state} missed={missed} pick={pick} onPick={setPick} loading={!dict} />
        </>
      )}
    </div>
  );
}

function Standings({ seats, myId, state, peers, mine, over }: {
  seats: Seats; myId: string; state: State; peers: Record<string, Peer>; mine: { count: number; score: number } | null; over: boolean;
}) {
  if (over) return null;
  const rows = seats.map((s) => {
    const isMe = s.playerId === myId && !!mine;
    const p = isMe ? mine : peers[s.playerId];
    const sub = state.subs[s.playerId];
    return { s, isMe, done: !!sub, count: p?.count ?? sub?.length ?? 0, score: p?.score ?? (sub ? scoreOf(sub) : 0) };
  }).sort((a, b) => b.score - a.score);
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 self-center rounded-full border-2 border-line bg-paper px-3 py-1 text-sm font-bold" aria-label="Live standings">
      {rows.map(({ s, isMe, done, count, score }) => (
        <span key={s.playerId} className="flex items-center gap-1 whitespace-nowrap">
          <span className="size-2.5 rounded-full border border-ink" style={{ background: getColor(s.color).hex }} aria-hidden />
          <span className="max-w-[5.5rem] truncate">{isMe ? "You" : s.nickname}</span>
          <span className="tabular-nums">{score}</span>
          <span className="tabular-nums font-semibold text-ink-soft">({count}w)</span>
          {done && <span title="Handed in" aria-label="handed in">✓</span>}
        </span>
      ))}
    </div>
  );
}

/** Solo runs: best score on this device for the same grid size, time and shortest word. */
function PersonalBest({ state, score, roundKey }: { state: State; score: number; roundKey: string }) {
  const key = `wgr-best:${state.size}:${state.time}:${state.minLen}`;
  // Read the previous best once per round (before this round's score is saved).
  const [prev] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null") as { best: number; prev?: number; round: string } | null;
      if (!saved) return 0;
      // After a refresh this round's score is already saved; don't call it a new best twice.
      return saved.round === roundKey ? saved.prev ?? 0 : saved.best;
    } catch { return 0; }
  });
  useEffect(() => {
    if (score <= prev) return;
    try { localStorage.setItem(key, JSON.stringify({ best: score, prev, round: roundKey })); } catch { /* storage full */ }
  }, [key, score, prev, roundKey]);
  const fresh = score > prev;
  return (
    <div className={`card flex items-center justify-center gap-2 p-3 text-center font-display text-lg font-semibold ${fresh ? "bg-butter" : ""}`}>
      {fresh
        ? prev > 0 ? `New personal best! You beat ${prev}.` : "First score on this grid size. Beat it next time!"
        : `Your best on ${state.size}×${state.size} in ${state.time}s: ${prev} points`}
    </div>
  );
}

function Results({ seats, myId, res, state, missed, pick, onPick, loading }: {
  seats: Seats; myId: string; res: ReturnType<typeof results>; state: State;
  missed: { total: number; got: number; best: string[] } | null; pick: string | null; onPick: (w: string | null) => void; loading: boolean;
}) {
  const seatOf = (id: string) => seats.find((s) => s.playerId === id)!;
  const toggle = (w: string) => onPick(pick === w ? null : w);
  return (
    <section className="flex flex-col gap-3" aria-label="Results">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {res.map((r, rank) => {
          const s = seatOf(r.id);
          const hex = getColor(s.color).hex;
          return (
            <div key={r.id} className="card pop-in flex min-w-0 flex-col p-2.5" style={{ background: `color-mix(in srgb, ${hex} 12%, var(--color-paper))`, animationDelay: `${rank * 120}ms` }}>
              <div className="mb-1.5 flex items-center gap-1.5">
                <Sprite sprite={s.sprite} color={s.color} size={30} bounce={rank === 0 && r.score > 0 && r.score > (res[1]?.score ?? -1)} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display font-semibold leading-tight">{r.id === myId ? "You" : s.nickname}</div>
                  <div className="text-xs font-bold text-ink-soft">{r.handedIn ? plural(r.words.length, "word") : "Didn't hand in"}</div>
                </div>
                <b className="font-display text-2xl tabular-nums">{r.score}</b>
              </div>
              <ul className="flex max-h-64 flex-col overflow-y-auto text-sm">
                {r.words.map((w) => (
                  <li key={w.word}>
                    <button
                      className={`flex w-full items-center justify-between gap-1 rounded-md px-1 text-left font-semibold uppercase hover:bg-butter ${pick === w.word ? "bg-butter" : ""}`}
                      onClick={() => toggle(w.word)}
                    >
                      <span className={`truncate ${w.shared && w.points === 0 ? "text-ink-soft line-through" : ""}`}>{w.word}</span>
                      <span className="shrink-0 text-xs normal-case text-ink-soft">
                        {w.shared && <span className="mr-1 rounded bg-sky-soft px-1">shared</span>}
                        {w.points}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <div className="card p-3">
        <h3 className="font-display text-lg font-semibold">{state.players.length === 1 ? "Best words you missed" : "Best words nobody found"}</h3>
        {missed ? (
          <>
            <p className="text-sm text-ink-soft">
              The grid hid {plural(missed.total, "word")}; {state.players.length === 1 ? "you" : "together you"} found {missed.got}.
              {state.players.length === 1 ? "" : state.shared === "zero" ? " Shared words scored zero." : " Shared words counted for everyone."}
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {missed.best.map((w) => (
                <li key={w}>
                  <button className={`rounded-full border-2 border-ink px-2 py-0.5 font-display text-sm font-semibold uppercase ${pick === w ? "bg-butter" : "bg-paper"}`} onClick={() => toggle(w)}>
                    {w} <span className="text-ink-soft">+{pointsFor(w)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm text-ink-soft">{loading ? "Looking through the word list…" : "Word list unavailable."}</p>
        )}
      </div>
    </section>
  );
}
