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
const OFFLINE_MS = 5000; // an offline holder can't answer: blow it up after this long
const FINAL_MS = 2400; // the last BOOM, shown over everything before the result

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
@keyframes bp-burst { 0%{transform:rotate(var(--a)) translateY(0) scale(1); opacity:1} 100%{transform:rotate(var(--a)) translateY(var(--d, -110px)) scale(.2); opacity:0} }
.bp-burst > i { position:absolute; left:50%; top:50%; width:14px; height:14px; margin:-7px; border-radius:999px; border:2px solid #3d2c3e; animation: bp-burst .7s cubic-bezier(.1,.7,.3,1) both; }
@keyframes bp-quake { 0%,100%{transform:none} 15%{transform:translate(-6px,3px) rotate(-.6deg)} 30%{transform:translate(6px,-4px) rotate(.6deg)} 45%{transform:translate(-5px,-2px)} 60%{transform:translate(4px,3px)} 80%{transform:translate(-2px,1px)} }
.bp-quake { animation: bp-quake .5s ease-out; }
@keyframes bp-jitter { 0%,100%{transform:translate(0,0)} 25%{transform:translate(-1.5px,1px)} 50%{transform:translate(1.5px,-1px)} 75%{transform:translate(-1px,-1px)} }
.bp-jitter { animation: bp-jitter .14s linear infinite; }
@keyframes bp-hot { 0%,100%{box-shadow:0 5px 0 var(--color-ink), 0 0 0 0 rgba(242,95,122,0)} 50%{box-shadow:0 5px 0 var(--color-ink), 0 0 0 8px rgba(242,95,122,.45)} }
.bp-hot { animation: bp-hot .5s ease-in-out infinite; }
@keyframes bp-chip { 0%{transform:translateY(8px) scale(.8); opacity:0} 100%{transform:none; opacity:1} }
.bp-chip { animation: bp-chip .3s cubic-bezier(.2,.9,.3,1.3) both; }
@keyframes bp-fade { from{opacity:0} to{opacity:1} }
.bp-fade { animation: bp-fade .2s ease-out both; }
@media (prefers-reduced-motion: reduce) { .bp-shake,.bp-tick,.bp-spark,.bp-boom,.bp-burst > i,.bp-quake,.bp-jitter,.bp-hot,.bp-chip,.bp-fade { animation: none; } .bp-burst { display:none; } }
`;

function readArrival(key: string): number | null {
  try { const v = Number(sessionStorage.getItem(key)); return v > 0 ? v : null; } catch { return null; }
}

export function Board({ state, settings, seats, myId, mySeat, sendMove, roundKey, outcome, online, holdResult }: Props) {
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
  const offline = useRef<{ key: string; since: number } | null>(null);
  const referee = refereeOf(seats, online);
  useEffect(() => {
    if (!playing || outcome || arrival?.key !== passKey || boomSent.current === passKey) return;
    const overdue = now - at - state.left;
    const holderOnline = online.includes(state.holder);
    if (holderOnline || now < at) offline.current = null;
    else if (offline.current?.key !== passKey) offline.current = { key: passKey, since: now };
    const goneFor = offline.current ? now - offline.current.since : 0;
    const mine = state.holder === myId && overdue >= 0;
    const forOffline = referee === myId && state.holder !== myId &&
      ((!holderOnline && (overdue >= GRACE_MS || goneFor >= OFFLINE_MS)) || overdue >= STALL_MS);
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

  // The last BOOM ends the game: show it over everything for a moment.
  const [final, setFinal] = useState(false);
  const [wasOver, setWasOver] = useState(!!outcome);
  if (wasOver !== !!outcome) {
    setWasOver(!!outcome);
    if (outcome && state.lastBoom) setFinal(true);
  }
  useEffect(() => {
    if (!final) return;
    const t = setTimeout(() => setFinal(false), FINAL_MS);
    return () => clearTimeout(t);
  }, [final]);
  // The result card waits for the last BOOM.
  useEffect(() => {
    holdResult?.(final);
  }, [final, holdResult]);
  useEffect(() => () => holdResult?.(false), [holdResult]);
  const finalSeat = final && state.lastBoom ? seats.find((s) => s.playerId === state.lastBoom!.player) : null;

  const tension = !paused && (visibleFuse || iHold) ? leftNow : null;
  const speed = tension === null ? 0.9 : tension > 10_000 ? 0.9 : tension > 6_000 ? 0.55 : tension > 3_000 ? 0.32 : 0.18;
  const sparks = tension !== null && tension <= 6_000;

  return (
    <>
    <style>{CSS}</style>
      {finalSeat && (
        <div className="bp-fade fixed inset-0 z-40 grid place-items-center bg-ink/50 p-4" onClick={() => setFinal(false)} role="dialog" aria-label="Boom">
          <div className="relative grid place-items-center">
            <Burst big />
            <div className="card bp-boom relative flex flex-col items-center gap-1 px-7 py-5 text-center" style={{ background: "#ffe8a3" }}>
              <span className="font-display text-6xl font-bold tracking-wide text-berry-dark">BOOM!</span>
              <Sprite sprite={finalSeat.sprite} color={finalSeat.color} size={64} className="grayscale" />
              <span className="font-display text-xl font-semibold">
                {finalSeat.playerId === myId ? "You're out!" : `${finalSeat.nickname} is out!`}
              </span>
            </div>
          </div>
        </div>
      )}
    <div className={`flex flex-col gap-3 md:grid md:grid-cols-[1fr_1fr] md:items-start md:gap-5 ${boom || final ? "bp-quake" : ""}`}>

      <div className="flex flex-col gap-3 md:order-2">
        {outcome ? (
          <div className="card p-4 text-center font-display text-xl">
            {outcome.winner ? `${nameOf(seats, outcome.winner, myId)} survived!` : "Nobody survived!"}
          </div>
        ) : iHold && !paused ? (
          <HolderPanel key={passKey} state={state} prompt={prompt} seats={seats} myId={myId} onPass={pass}
            hot={tension !== null && tension <= 3_000} speed={speed} sparks={sparks} />
        ) : (
          <WatchPanel state={state} prompt={prompt} holder={holder} myId={myId} ready={ready} paused={paused}
            count={paused ? Math.ceil((at - now) / 1000) : 0} playing={playing} />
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
    </>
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

function WatchPanel({ state, prompt, holder, myId, ready, paused, count, playing }: {
  state: State; prompt: Prompt; holder: Seat; myId: string; ready: boolean; paused: boolean; count: number; playing: boolean;
}) {
  const hex = getColor(holder.color).hex;
  const lp = state.lastPass && state.lastPass.bomb === state.bomb ? state.lastPass : null;
  const isMe = holder.playerId === myId;
  // Pass to next: warn whoever gets it after this holder.
  const meNext = playing && !paused && !isMe && state.passMode === "next" && state.lives[myId] > 0 && nextAlive(state, holder.playerId) === myId;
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
      {paused && count > 0 && (
        <b key={count} className="bp-boom grid size-14 place-items-center rounded-full border-[3px] border-ink bg-paper font-display text-3xl tabular-nums" aria-live="polite">
          {count}
        </b>
      )}
      {!paused && <PromptText prompt={prompt} />}
      {meNext && (
        <p className="bp-chip rounded-xl border-2 border-ink bg-butter px-3 py-1 font-display font-semibold">You&apos;re next. Be ready!</p>
      )}
      {lp && !paused && (
        <p key={`${lp.bomb}:${state.passes}`} className="bp-chip text-sm font-semibold text-ink-soft">
          {lp.from === myId ? "You passed with" : "Last pass:"} <b className="rounded-md bg-mintbg px-1.5 text-ink">{lp.answer.toUpperCase()}</b> ✓
        </p>
      )}
    </div>
  );
}

function HolderPanel({ state, prompt, seats, myId, onPass, hot, speed, sparks }: {
  state: State; prompt: Prompt; seats: Seat[]; myId: string; onPass: (to: string, answer: string) => void; hot: boolean;
  speed: number; sparks: boolean;
}) {
  const words = useWords();
  const [text, setText] = useState("");
  const [err, setErr] = useState<{ msg: string; n: number } | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const wrong = (msg: string) => {
    setErr((e) => ({ msg, n: (e?.n ?? 0) + 1 }));
    // Keep the word to fix a typo, but selected, so just typing a new one replaces it.
    // (The form remounts to replay the shake, so look the input up after that render.)
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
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

  // Laptop: press 1, 2, 3… to pick who gets it.
  useEffect(() => {
    if (!picking) return;
    const key = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= targets.length) { e.preventDefault(); onPass(targets[n - 1].playerId, picking); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [picking, targets, onPass]);

  return (
    <div className={`card flex flex-col gap-2.5 p-3 sm:gap-3 sm:p-4 ${hot ? "bp-hot" : ""}`} style={{ background: `color-mix(in srgb, #f25f7a ${hot ? 26 : 14}%, var(--color-paper))` }}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          {/* The ring sits below the fold once a phone keyboard is up: keep the ticking bomb in view. */}
          <BombIcon size={30} speed={speed} sparks={sparks} />
          <span className={`rounded-full border-2 border-ink bg-berry px-2.5 py-0.5 font-display text-sm font-bold text-white ${hot ? "bp-jitter" : ""}`}>You have the bomb!</span>
        </span>
        {prompt.kind === "letters" && <span className="text-xs font-bold text-ink-soft">3+ letters, no repeats</span>}
      </div>
      <div className="text-center"><PromptText prompt={prompt} big /></div>

      {picking ? (
        <div className="flex flex-col gap-2">
          <p className="text-center font-display text-lg font-semibold">Correct! Who gets it?</p>
          <div className="grid grid-cols-2 gap-2">
            {targets.map((s, k) => (
              <button key={s.playerId} className="btn btn-secondary btn-small relative justify-start"
                style={{ background: `color-mix(in srgb, ${getColor(s.color).hex} 25%, var(--color-paper))` }}
                onClick={() => onPass(s.playerId, picking)}>
                <Sprite sprite={s.sprite} color={s.color} size={26} />
                <span className="truncate">{s.nickname}</span>
                {k < 9 && <kbd className="ml-auto hidden rounded border-2 border-line bg-paper px-1 text-xs text-ink-soft [@media(pointer:fine)]:inline">{k + 1}</kbd>}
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
  const bombAt = pos(hi, small ? 19 : 23);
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
            <BombIcon size={small ? 36 : 54} speed={speed} sparks={sparks} />
          </div>
        </div>
      )}

      {boom && (
        <div className="absolute inset-0 z-20 grid place-items-center">
          <div className="bp-flash absolute inset-[8%] rounded-full bg-butter" />
          <Burst />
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

const BURST_COLORS = ["#f25f7a", "#ffb238", "#ffe8a3", "#ff7a6b", "#fffdf8"];
/** Confetti-ish blast: little balls flying out in a ring. */
function Burst({ big }: { big?: boolean }) {
  const n = big ? 16 : 12;
  return (
    <div className="bp-burst pointer-events-none absolute left-1/2 top-1/2" aria-hidden>
      {Array.from({ length: n }, (_, k) => (
        <i key={k} style={{
          ["--a" as string]: `${(360 / n) * k + (k % 2) * 9}deg`,
          ["--d" as string]: `${-(big ? 150 : 95) - (k % 3) * 22}px`,
          background: BURST_COLORS[k % BURST_COLORS.length],
          animationDelay: `${(k % 4) * 25}ms`,
        }} />
      ))}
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
