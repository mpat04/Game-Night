"use client";

import { useEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor } from "@/lib/colors";
import { refereeOf } from "../shared/referee";
import { useWords } from "../shared/words";
import type { BoardProps, Seat, Seats } from "../types";
import { alive, lettersOk, nextAlive, promptFor, type Move, type Prompt, type State } from "./logic";

const READY_MS = 3000; // before the very first bomb
const BOOM_MS = 2500; // the BOOM card between bombs
const GRACE_MS = 1000; // referee waits this long past an offline holder's fuse
const STALL_MS = 6000; // ...and this long past anyone's fuse, just in case

type Props = BoardProps<State, Move, Seats>;

const CSS = `
@keyframes bp-shake { 0%,100%{transform:translateX(0)} 20%{transform:translateX(-10px)} 40%{transform:translateX(9px)} 60%{transform:translateX(-6px)} 80%{transform:translateX(4px)} }
.bp-shake { animation: bp-shake .38s ease-in-out; }
@keyframes bp-tick { 0%,100%{transform:scale(1) rotate(-4deg)} 50%{transform:scale(1.12) rotate(4deg)} }
.bp-tick { animation: bp-tick var(--bp-speed, .9s) ease-in-out infinite; }
@keyframes bp-spark { 0%,100%{opacity:1; transform:scale(1)} 50%{opacity:.55; transform:scale(1.35)} }
.bp-spark { animation: bp-spark .18s linear infinite; transform-origin: center; transform-box: fill-box; }
@keyframes bp-fly { 0%{transform:scale(1)} 50%{transform:scale(1.5)} 100%{transform:scale(1)} }
@keyframes bp-boom { 0%{transform:scale(.3) rotate(-8deg); opacity:0} 60%{transform:scale(1.12) rotate(2deg); opacity:1} 100%{transform:scale(1) rotate(0)} }
.bp-boom { animation: bp-boom .4s cubic-bezier(.2,.9,.3,1.3) both; }
@keyframes bp-flash { 0%{opacity:.9} 100%{opacity:0} }
.bp-flash { animation: bp-flash .6s ease-out both; }
@media (prefers-reduced-motion: reduce) { .bp-shake,.bp-tick,.bp-spark,.bp-boom { animation: none; } }
`;

function readArrival(key: string): number | null {
  try { const v = Number(sessionStorage.getItem(key)); return v > 0 ? v : null; } catch { return null; }
}

export function Board({ state, settings, seats, myId, mySeat, sendMove, roundKey, outcome, online }: Props) {
  const playing = mySeat !== null;
  const visibleFuse = settings.showFuse === true;
  const passKey = `${state.bomb}:${state.passes}`;
  const holder = seats.find((s) => s.playerId === state.holder) ?? seats[0];
  const iHold = playing && state.holder === myId && !outcome;
  const prompt = promptFor(state);

  // ---- local fuse clock ---------------------------------------------------
  // Each device starts counting the holder's fuse when it first shows the bomb.
  const [arrival, setArrival] = useState<{ key: string; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const store = `bp:${roundKey}:${passKey}`;
    const pause = state.passes > 0 ? 0 : state.bomb === 1 ? READY_MS : state.lastBoom?.bomb === state.bomb - 1 ? BOOM_MS : 0;
    const at = readArrival(store) ?? Date.now() + pause;
    if (state.holder === myId) {
      try { sessionStorage.setItem(store, String(at)); } catch { /* full */ }
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new holder starts the local clock
    setArrival({ key: passKey, at });
    setNow(Date.now());
  }, [roundKey, passKey, state.passes, state.bomb, state.lastBoom, state.holder, myId]);
  useEffect(() => {
    if (outcome) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [outcome]);

  const at = arrival?.key === passKey ? arrival.at : now;
  const paused = now < at;
  const leftNow = Math.max(0, state.left - Math.max(0, now - at));
  const leftRef = useRef(leftNow);
  useEffect(() => { leftRef.current = leftNow; }, [leftNow]);

  // ---- calling BOOM -------------------------------------------------------
  const boomSent = useRef<string | null>(null);
  const referee = refereeOf(seats, online);
  useEffect(() => {
    if (!playing || outcome || arrival?.key !== passKey || boomSent.current === passKey) return;
    const overdue = now - at - state.left;
    const mine = state.holder === myId && overdue >= 0;
    const forOffline = referee === myId && state.holder !== myId &&
      ((!online.includes(state.holder) && overdue >= GRACE_MS) || overdue >= STALL_MS);
    if (mine || forOffline) {
      boomSent.current = passKey;
      sendMove({ type: "boom", bomb: state.bomb, passes: state.passes });
    }
  }, [playing, outcome, arrival, passKey, now, at, state.left, state.holder, state.bomb, state.passes, myId, referee, online, sendMove]);

  const pass = (to: string, answer: string) => {
    const leftMs = Math.round(leftRef.current);
    if (leftMs <= 0) return;
    sendMove({ type: "pass", to, leftMs, answer });
  };

  // ---- the BOOM card ------------------------------------------------------
  const boom = state.lastBoom && state.lastBoom.bomb === state.bomb - 1 && state.passes === 0 && paused && !outcome
    ? state.lastBoom : null;
  const boomSeat = boom ? seats.find((s) => s.playerId === boom.player) : null;
  const ready = state.bomb === 1 && state.passes === 0 && paused && !outcome;

  const tension = !paused && (visibleFuse || iHold) ? leftNow : null;
  const speed = tension === null ? 0.9 : tension > 10_000 ? 0.9 : tension > 6_000 ? 0.55 : tension > 3_000 ? 0.32 : 0.18;
  const sparks = tension !== null && tension <= 6_000;

  return (
    <div className="flex flex-col gap-3 md:grid md:grid-cols-[1fr_1fr] md:items-start md:gap-5">
      <style>{CSS}</style>

      <div className="flex flex-col gap-3 md:order-2">
        {outcome ? (
          <div className="card p-4 text-center font-display text-xl">
            {outcome.winner ? `${nameOf(seats, outcome.winner, myId)} survived!` : "Nobody survived!"}
          </div>
        ) : iHold && !paused ? (
          <HolderPanel key={passKey} state={state} prompt={prompt} seats={seats} myId={myId} onPass={pass} />
        ) : (
          <WatchPanel state={state} prompt={prompt} holder={holder} myId={myId} ready={ready} paused={paused} />
        )}
        {visibleFuse && !outcome && (
          <FuseBar frac={paused ? state.left / state.fuseMs : leftNow / state.fuseMs} />
        )}
      </div>

      <Ring
        state={state}
        seats={seats}
        myId={myId}
        holder={holder}
        small={iHold && !paused}
        speed={speed}
        sparks={sparks}
        online={online}
        boom={boomSeat ? { seat: boomSeat, out: boom!.out } : null}
        outcome={!!outcome}
      />
    </div>
  );
}

const nameOf = (seats: Seat[], id: string, myId: string) =>
  id === myId ? "You" : seats.find((s) => s.playerId === id)?.nickname ?? "Someone";

function PromptText({ prompt, big }: { prompt: Prompt; big?: boolean }) {
  if (prompt.kind === "math") {
    return <span className={`font-display font-bold tabular-nums ${big ? "text-4xl sm:text-5xl" : "text-3xl"}`}>{prompt.text} = ?</span>;
  }
  return (
    <span className={`font-display font-semibold ${big ? "text-2xl" : "text-xl"}`}>
      A word with{" "}
      <b className={`inline-block rounded-xl border-[3px] border-ink bg-butter px-2 align-middle font-bold tracking-wider ${big ? "text-4xl" : "text-2xl"}`}>
        {prompt.chunk}
      </b>
    </span>
  );
}

function WatchPanel({ state, prompt, holder, myId, ready, paused }: {
  state: State; prompt: Prompt; holder: Seat; myId: string; ready: boolean; paused: boolean;
}) {
  const hex = getColor(holder.color).hex;
  const lp = state.lastPass && state.lastPass.bomb === state.bomb ? state.lastPass : null;
  const isMe = holder.playerId === myId;
  return (
    <div className="card flex flex-col items-center gap-2 p-4 text-center" style={{ background: `color-mix(in srgb, ${hex} 18%, var(--color-paper))` }}>
      <div className="flex items-center gap-2 font-display text-lg font-semibold">
        <Sprite sprite={holder.sprite} color={holder.color} size={32} />
        {ready
          ? <>{isMe ? "You start" : `${holder.nickname} starts`} with the bomb. Get ready…</>
          : paused
            ? <>Next bomb goes to {isMe ? "you" : holder.nickname}…</>
            : <>{holder.nickname} has the bomb!</>}
      </div>
      {!paused && <PromptText prompt={prompt} />}
      {lp && !paused && (
        <p className="text-sm font-semibold text-ink-soft">
          Last pass: <b className="text-ink">{lp.answer.toUpperCase()}</b>
        </p>
      )}
    </div>
  );
}

function HolderPanel({ state, prompt, seats, myId, onPass }: {
  state: State; prompt: Prompt; seats: Seat[]; myId: string; onPass: (to: string, answer: string) => void;
}) {
  const words = useWords();
  const [text, setText] = useState("");
  const [err, setErr] = useState<{ msg: string; n: number } | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const wrong = (msg: string) => {
    setErr((e) => ({ msg, n: (e?.n ?? 0) + 1 }));
    inputRef.current?.focus();
  };

  const submit = (raw = text) => {
    const v = raw.trim().toLowerCase();
    if (!v) return;
    if (prompt.kind === "math") {
      if (Number(v) !== prompt.answer) { setText(""); return wrong("Not quite!"); }
    } else {
      const chunk = prompt.chunk.toLowerCase();
      if (!/^[a-z]+$/.test(v)) return wrong("Letters only");
      if (v.length < 3) return wrong("At least 3 letters");
      if (!v.includes(chunk)) return wrong(`Needs ${prompt.chunk}`);
      if (state.used.includes(v)) return wrong("Already used this round");
      if (v.length > 12 || (words && !words.has(v))) return wrong("Not in our word list");
      if (!lettersOk(v, chunk, state.used)) return wrong("Try another word");
    }
    if (state.passMode === "pick") setPicking(v);
    else {
      const to = nextAlive(state, myId);
      if (to) onPass(to, v);
    }
  };

  const targets = seats.filter((s) => s.playerId !== myId && state.lives[s.playerId] > 0);

  return (
    <div className="card flex flex-col gap-2.5 p-3 sm:gap-3 sm:p-4" style={{ background: "color-mix(in srgb, #f25f7a 14%, var(--color-paper))" }}>
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full border-2 border-ink bg-berry px-2.5 py-0.5 font-display text-sm font-bold text-white">You have the bomb!</span>
        {prompt.kind === "letters" && <span className="text-xs font-bold text-ink-soft">3+ letters, no repeats</span>}
      </div>
      <div className="text-center"><PromptText prompt={prompt} big /></div>

      {picking ? (
        <div className="flex flex-col gap-2">
          <p className="text-center font-display text-lg font-semibold">Correct! Who gets it?</p>
          <div className="grid grid-cols-2 gap-2">
            {targets.map((s) => (
              <button key={s.playerId} className="btn btn-secondary btn-small justify-start"
                style={{ background: `color-mix(in srgb, ${getColor(s.color).hex} 25%, var(--color-paper))` }}
                onClick={() => onPass(s.playerId, picking)}>
                <Sprite sprite={s.sprite} color={s.color} size={26} />
                <span className="truncate">{s.nickname}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <form
            key={err?.n ?? 0}
            className={`flex gap-2 ${err ? "bp-shake" : ""}`}
            onSubmit={(e) => { e.preventDefault(); submit(); }}
          >
            <input
              ref={inputRef}
              className="input min-w-0 flex-1 py-2 text-center text-2xl font-bold uppercase tracking-wider sm:py-3"
              value={text}
              onChange={(e) => { setText(prompt.kind === "math" ? e.target.value.replace(/\D/g, "").slice(0, 4) : e.target.value.slice(0, 14)); }}
              autoFocus
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              inputMode={prompt.kind === "math" ? "none" : "text"}
              aria-label={prompt.kind === "math" ? "Your answer" : "Your word"}
              placeholder={prompt.kind === "math" ? "?" : "type a word"}
            />
            <button className="btn btn-primary" type="submit" disabled={!text.trim()}>Pass</button>
          </form>
          <p className="-my-1 h-5 text-center text-sm font-bold text-berry-dark" aria-live="polite">{err?.msg ?? ""}</p>
          {prompt.kind === "math" && (
            <Keypad
              onKey={(k) => {
                if (k === "back") setText((t) => t.slice(0, -1));
                else if (k === "go") submit();
                else setText((t) => (t + k).slice(0, 4));
                inputRef.current?.focus();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

function Keypad({ onKey }: { onKey: (k: string) => void }) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "go"];
  return (
    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => onKey(k)}
          className={`h-10 rounded-xl border-[3px] border-ink font-display text-2xl font-bold shadow-[0_3px_0_var(--color-ink)] active:translate-y-0.5 active:shadow-none sm:h-12 ${
            k === "go" ? "bg-mintbg" : k === "back" ? "bg-butter" : "bg-paper"
          }`}
          aria-label={k === "back" ? "Delete" : k === "go" ? "Pass" : k}
        >
          {k === "back" ? "⌫" : k === "go" ? "✓" : k}
        </button>
      ))}
    </div>
  );
}

function FuseBar({ frac }: { frac: number }) {
  const f = Math.max(0, Math.min(1, frac));
  const color = f > 0.5 ? "#7bd88f" : f > 0.25 ? "#ffb238" : "#f25f7a";
  return (
    <div className="h-4 w-full overflow-hidden rounded-full border-[3px] border-ink bg-paper" aria-label="Fuse left">
      <div className="h-full transition-[width] duration-100 ease-linear" style={{ width: `${f * 100}%`, background: color }} />
    </div>
  );
}

function Ring({ state, seats, myId, holder, small, speed, sparks, online, boom, outcome }: {
  state: State; seats: Seat[]; myId: string; holder: Seat; small: boolean; speed: number; sparks: boolean;
  online: string[]; boom: { seat: Seat; out: boolean } | null; outcome: boolean;
}) {
  const n = seats.length;
  const pos = (i: number, r: number) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    return { x: 50 + Math.cos(a) * r, y: 50 + Math.sin(a) * r };
  };
  const hi = Math.max(0, seats.findIndex((s) => s.playerId === holder.playerId));
  const bombAt = pos(hi, 23);
  const living = alive(state).length;

  return (
    <div className={`relative mx-auto aspect-square w-full md:order-1 ${small ? "max-w-[220px] md:max-w-[440px]" : "max-w-[360px] md:max-w-[440px]"}`}>
      <div className="absolute inset-[16%] rounded-full border-[3px] border-dashed border-line bg-paper/60" />
      <div className="absolute inset-0 grid place-items-center">
        <span className="text-center font-display text-xs font-bold leading-tight text-ink-soft sm:text-sm">
          Bomb #{state.bomb}<br />{living} left
        </span>
      </div>

      {seats.map((s, i) => {
        const p = pos(i, 38);
        const lives = state.lives[s.playerId] ?? 0;
        const out = lives <= 0;
        const has = s.playerId === holder.playerId && !outcome;
        const hex = getColor(s.color).hex;
        return (
          <div key={s.playerId} className="absolute flex w-[30%] flex-col items-center"
            style={{ left: `${p.x}%`, top: `${p.y}%`, transform: "translate(-50%, -50%)" }}>
            <div className={`rounded-full border-[3px] p-0.5 ${has ? "border-ink" : "border-transparent"}`}
              style={{ background: has ? `color-mix(in srgb, ${hex} 40%, var(--color-paper))` : undefined }}>
              <Sprite sprite={s.sprite} color={s.color} size={small ? 34 : 46} bounce={has}
                className={out || !online.includes(s.playerId) ? "opacity-40 grayscale" : ""} />
            </div>
            <span className={`max-w-full truncate rounded-full px-1.5 font-display text-xs font-semibold sm:text-sm ${s.playerId === myId ? "bg-ink text-paper" : ""}`}>
              {s.playerId === myId ? "You" : s.nickname}
            </span>
            <span className="text-xs leading-none" aria-label={out ? "Out" : `${lives} lives`}>
              {out ? <b className="font-display text-ink-soft">OUT</b>
                : Array.from({ length: state.maxLives }, (_, k) => (
                  <span key={k} className={k < lives ? "text-berry" : "text-line"}>♥</span>
                ))}
            </span>
          </div>
        );
      })}

      {!outcome && (
        <div
          className="absolute z-10"
          style={{
            left: `${bombAt.x}%`, top: `${bombAt.y}%`, transform: "translate(-50%, -50%)",
            transition: "left .5s cubic-bezier(.3,.7,.4,1), top .5s cubic-bezier(.3,.7,.4,1)",
          }}
        >
          <div key={`${state.holder}-${state.bomb}`} style={{ animation: "bp-fly .5s ease-out" }}>
            <BombIcon size={small ? 42 : 54} speed={speed} sparks={sparks} />
          </div>
        </div>
      )}

      {boom && (
        <div className="absolute inset-0 z-20 grid place-items-center">
          <div className="bp-flash absolute inset-[8%] rounded-full bg-butter" />
          <div className="card bp-boom relative flex flex-col items-center gap-1 px-5 py-3 text-center" style={{ background: "#ffe8a3" }}>
            <span className="font-display text-4xl font-bold tracking-wide text-berry-dark">BOOM!</span>
            <Sprite sprite={boom.seat.sprite} color={boom.seat.color} size={48} />
            <span className="font-display text-base font-semibold">
              {boom.seat.playerId === myId ? "You" : boom.seat.nickname}{" "}
              {boom.out ? (boom.seat.playerId === myId ? "are out!" : "is out!") : "lost a life"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function BombIcon({ size = 54, speed = 0.9, sparks = false }: { size?: number; speed?: number; sparks?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" className="bp-tick" style={{ ["--bp-speed" as string]: `${speed}s` }} aria-label="Bomb">
      <path d="M30 13c3-6 8-7 11-4" stroke="#3d2c3e" strokeWidth="3" fill="none" strokeLinecap="round" />
      <rect x="25" y="11" width="9" height="7" rx="2" transform="rotate(35 29 14)" fill="#7a6676" stroke="#3d2c3e" strokeWidth="2.5" />
      <circle cx="22" cy="29" r="15" fill="#3d2c3e" />
      <circle cx="16" cy="23" r="4" fill="#fffdf8" opacity=".55" />
      <g className="bp-spark">
        <path d="M42 8l1.6-4 1 4.2 3.4-1-2.6 3 3 2.4-4 .2-.6 4-1.9-3.6-3.6 1.6 2-3.4-3.2-2.4z" fill={sparks ? "#f25f7a" : "#ffb238"} stroke="#3d2c3e" strokeWidth="1" strokeLinejoin="round" />
      </g>
      {sparks && (
        <g className="bp-spark" fill="#ffb238">
          <circle cx="36" cy="4" r="1.6" />
          <circle cx="47" cy="15" r="1.4" />
          <circle cx="38" cy="14" r="1.2" />
        </g>
      )}
    </svg>
  );
}
