"use client";

import { useEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor } from "@/lib/colors";
import type { BoardProps, Seats } from "../types";
import { findAnswer, isNearMiss } from "./answers";
import { divesOf, isOver, listOf, standings, textOf, type Dive, type Move, type PromptRef, type State } from "./logic";
import { TOPICS } from "./prompts";
import { FLIP_MS, Sea } from "./Sea";

type Props = BoardProps<State, Move, Seats>;

/** The topic shows for this long before the prompt appears. */
const INTRO_MS = 2500;
/** Time to read the answers: a little more for every player. */
const revealMs = (players: number) => 6000 + players * 400;
/** Wait this long past the buzzer, so last-second answers can arrive. */
const GRACE_MS = 1200;
/** If the player who keeps time has gone quiet (a locked phone), the next one steps in after this. */
const BACKUP_MS = 2500;

const CSS = `
@keyframes dd-in { from{transform:translateY(8px); opacity:0} to{transform:none; opacity:1} }
.dd-in { animation: dd-in .28s ease-out backwards; }
@keyframes dd-pop { 0%{transform:scale(.4); opacity:0} 70%{transform:scale(1.15); opacity:1} 100%{transform:scale(1)} }
.dd-pop { animation: dd-pop .32s cubic-bezier(.2,.9,.3,1.3) backwards; }
@keyframes dd-drain { from{transform:scaleX(1)} to{transform:scaleX(0)} }
.dd-drain { transform-origin: left; animation: dd-drain linear both; }
@keyframes dd-hurry { 0%,100%{transform:scale(1)} 50%{transform:scale(1.25)} }
.dd-hurry { display:inline-block; animation: dd-hurry .5s ease-out; }
@keyframes dd-bubble { 0%{transform:translateY(0) scale(.6); opacity:0} 15%{opacity:.8} 100%{transform:translateY(-150px) scale(1.1); opacity:0} }
.dd-bubble { animation: dd-bubble 6s ease-in infinite; }
@keyframes dd-swim { 0%{transform:translateX(-40px)} 100%{transform:translateX(calc(var(--sea-w, 640px) + 40px))} }
.dd-swim { animation: dd-swim 26s linear infinite; }
.dd-dive { transition: top 1.3s cubic-bezier(.5,.05,.2,1), height 1.3s cubic-bezier(.5,.05,.2,1); }
@media (prefers-reduced-motion: reduce) { .dd-in,.dd-pop,.dd-hurry { animation: none; } .dd-bubble,.dd-swim { display: none; } .dd-dive { transition: none; } }
`;

const tint = (hex: string, pct: number) => `color-mix(in srgb, ${hex} ${pct}%, var(--color-paper))`;

/** When this device first showed something. Kept through a refresh, so refreshing never buys time. */
function useStart(key: string) {
  const [start] = useState(() => {
    try {
      const saved = Number(sessionStorage.getItem(key));
      if (saved > 0) return saved;
    } catch { /* ignore */ }
    return Date.now();
  });
  useEffect(() => {
    try { sessionStorage.setItem(key, String(start)); } catch { /* storage full */ }
  }, [key, start]);
  return start;
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function Board(props: Props) {
  const { state, roundKey } = props;
  return (
    <div className="mx-auto w-full max-w-4xl">
      <style>{CSS}</style>
      {/* The sea stays put from prompt to prompt, so the animals glide instead of jumping. */}
      <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:gap-4">
        {isOver(state) ? <Recap {...props} /> : <Round key={`${roundKey}:${state.q}`} {...props} />}
        <Sea {...props} />
      </div>
    </div>
  );
}

// ---- one prompt -----------------------------------------------------------------

function Round({ state, seats, myId, mySeat, online, sendMove, roundKey }: Props) {
  const { q, revealed, timer } = state;
  const prompt = state.prompts[q];
  const topic = TOPICS[prompt.topic];
  const playing = mySeat !== null;
  const start = useStart(`gn-dive:${roundKey}:${q}`);
  const askAt = start + INTRO_MS;
  const endAt = askAt + timer * 1000;
  const now = useNow();
  const [revealAt, setRevealAt] = useState<number | null>(null);
  if (revealed && revealAt === null) setRevealAt(now);

  const answers = state.answers[q];
  const mine = myId in answers ? listOf(prompt).list[answers[myId]].name : null;
  const intro = !revealed && now < askAt;
  const left = Math.max(0, endAt - now);
  const canAnswer = playing && !intro && !revealed && mine === null && left > 0;

  // Keeping time: the first player still here closes the prompt and moves on. The others
  // are backups in seat order, each a little later. Repeats are ignored by the rules.
  const readFor = revealMs(state.players.length);
  const rank = playing ? online.indexOf(myId) : -1;
  const allIn = online.length > 0 && online.every((id) => id in answers);
  const backup = rank * BACKUP_MS;
  const [allInAt, setAllInAt] = useState<number | null>(null);
  if (allIn && allInAt === null) setAllInAt(now);
  if (!allIn && allInAt !== null) setAllInAt(null);
  const closeDue = rank >= 0 && !revealed && now >= Math.min(endAt + GRACE_MS, allInAt ?? Infinity) + backup;
  const nextDue = rank >= 0 && revealed && revealAt !== null && now >= revealAt + readFor + backup;
  useEffect(() => { if (closeDue) sendMove({ type: "close", q }); }, [closeDue, q, sendMove]);
  useEffect(() => { if (nextDue) sendMove({ type: "next", q }); }, [nextDue, q, sendMove]);

  const secs = Math.ceil(left / 1000);
  const hurry = !intro && !revealed && secs <= 5;
  const last = q === state.prompts.length - 1;
  const locked = online.filter((id) => id in answers).length;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <section className="card overflow-hidden" style={{ background: tint(topic.color, 18) }}>
        <div className="flex items-center justify-between gap-2 px-4 pt-2.5 text-sm font-bold text-ink-soft">
          <span>{topic.label}</span>
          <span>Prompt {q + 1} of {state.prompts.length}</span>
        </div>
        <div className="flex min-h-24 flex-col items-center justify-center px-4 pb-4 pt-1 text-center sm:min-h-32 sm:px-6">
          {intro ? (
            <span className="dd-in font-display text-3xl font-bold sm:text-4xl">{last ? "Last dive!" : "Get ready…"}</span>
          ) : (
            <h2 className="dd-in text-balance font-display text-2xl font-bold leading-tight sm:text-3xl">{textOf(prompt)}</h2>
          )}
        </div>
        <TimerBar key={revealed ? "reveal" : intro ? "intro" : "ask"} color={revealed || intro ? topic.color : hurry ? "var(--color-berry)" : "#38D9A9"}
          from={revealed ? revealAt ?? now : intro ? start : askAt} ms={revealed ? readFor : intro ? INTRO_MS : timer * 1000} />
      </section>

      {revealed ? (
        <Answers state={state} seats={seats} myId={myId} secs={Math.max(1, Math.ceil(((revealAt ?? now) + readFor - now) / 1000))} />
      ) : (
        <>
          {playing && (mine === null ? (
            <AnswerBox prompt={prompt} open={canAnswer} timeUp={!intro && left <= 0} onAnswer={(answer) => sendMove({ type: "answer", q, answer })} />
          ) : (
            <div className="dd-pop flex min-h-14 items-center justify-center gap-2 rounded-2xl border-[3px] border-ink bg-mintbg px-4 py-2 text-center font-display text-xl font-semibold">
              <span aria-hidden>✓</span><span className="min-w-0 break-words">{mine}</span>
            </div>
          ))}
          <p className="flex min-h-7 items-center justify-center gap-1.5 text-center font-display text-lg font-semibold">
            {intro ? (
              <span className="text-ink-soft">Any right answer counts. Rare ones score more.</span>
            ) : left <= 0 ? (
              <span>Time&apos;s up!</span>
            ) : (
              <>
                <b key={hurry ? secs : "calm"} className={`tabular-nums ${hurry ? "dd-hurry text-berry-dark" : ""}`}>{secs}s</b>
                <span className="text-ink-soft tabular-nums">· {locked} of {online.length} locked in</span>
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
}

/** Type an answer, get told right away if it isn't accepted, try again until it is. */
function AnswerBox({ prompt, open, timeUp, onAnswer }: { prompt: PromptRef; open: boolean; timeUp: boolean; onAnswer: (answer: number) => void }) {
  const [text, setText] = useState("");
  const [miss, setMiss] = useState<{ said: string; near: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const list = listOf(prompt);

  useEffect(() => { if (open) input.current?.focus({ preventScroll: true }); }, [open]);

  // Typed but not sent when time runs out: it still counts if it's right.
  const typed = useRef("");
  useEffect(() => { typed.current = text; });
  useEffect(() => {
    if (!timeUp) return;
    const at = findAnswer(typed.current, list);
    if (at >= 0) onAnswer(at);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at the buzzer
  }, [timeUp]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const said = text.trim();
    if (!open || !said) return;
    const at = findAnswer(said, list);
    if (at >= 0) {
      input.current?.blur(); // Puts the phone keyboard away, so the sea is in view.
      try { navigator.vibrate?.(15); } catch { /* not supported */ }
      onAnswer(at);
      return;
    }
    setMiss({ said, near: isNearMiss(said, list) });
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      row.current?.animate({ transform: ["none", "translateX(-6px)", "translateX(5px)", "translateX(-3px)", "none"] }, { duration: 320, easing: "ease-in-out" });
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <div ref={row} className="flex gap-2">
        <input ref={input} className="input min-w-0 flex-1" value={text} onChange={(e) => setText(e.target.value)} readOnly={!open} maxLength={60}
          placeholder="Your answer" aria-label="Your answer" autoComplete="off" autoCorrect="off" autoCapitalize="words" spellCheck={false} enterKeyHint="send" />
        <button className="btn btn-primary shrink-0" disabled={!open || !text.trim()}>Lock in</button>
      </div>
      <p className="min-h-6 px-1 text-center font-semibold text-berry-dark" role="status">
        {miss && (miss.near ? <>So close! Check the spelling of &ldquo;{miss.said}&rdquo;.</> : <>&ldquo;{miss.said}&rdquo; isn&apos;t accepted. Try another!</>)}
      </p>
    </form>
  );
}

/** Drains from full to empty over `ms`, starting at `from` (which may be in the past after a refresh). */
function TimerBar({ from, ms, color }: { from: number; ms: number; color: string }) {
  const [delay] = useState(() => Math.min(0, from - Date.now()));
  return (
    <div className="h-3 border-t-[3px] border-ink bg-paper" aria-hidden>
      <div className="dd-drain h-full" style={{ background: color, animationDuration: `${ms}ms`, animationDelay: `${delay}ms` }} />
    </div>
  );
}

// ---- the reveal -------------------------------------------------------------------

/** Accepted answers nobody gave, rarest first. */
function unsaid(state: State, q: number, n: number) {
  const said = new Set(Object.values(state.answers[q]));
  return listOf(state.prompts[q]).list.filter((_, i) => !said.has(i)).slice(-n).reverse();
}

function Answers({ state, seats, myId, secs }: { state: State; seats: Seats; myId: string; secs: number }) {
  const dives = divesOf(state, state.q).sort((a, b) => b.points - a.points);
  const missed = unsaid(state, state.q, 1)[0];
  const last = state.q === state.prompts.length - 1;
  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      {/* Turned over from the shallowest up, so the best dive comes last. */}
      <ol className={`flex flex-col ${dives.length > 4 ? "gap-1 md:gap-1.5" : "gap-1.5"}`} aria-label="Everyone's answers">
        {dives.map((d, i) => <AnswerRow key={d.id} dive={d} seats={seats} mine={d.id === myId} slim={dives.length > 4} delay={(dives.length - 1 - i) * FLIP_MS} />)}
      </ol>
      <p className="dd-in text-center text-sm font-semibold text-ink-soft" style={{ animationDelay: `${dives.length * FLIP_MS + 200}ms` }}>
        {missed && <>Nobody said <b className="text-ink">{missed.name}</b> ({missed.points}). </>}
        <span className="tabular-nums" aria-live="off">{last ? "Final depths" : "Next prompt"} in {secs}s</span>
      </p>
    </div>
  );
}

/** `slim` puts everything on one line on phones, so a big party still leaves the sea in view. */
function AnswerRow({ dive, seats, mine, slim, delay }: { dive: Dive; seats: Seats; mine: boolean; slim: boolean; delay: number }) {
  const seat = seats.find((s) => s.playerId === dive.id);
  if (!seat) return null;
  return (
    <li className={`dd-in flex items-center gap-2 rounded-xl border-[3px] pl-1.5 pr-2.5 ${slim ? "py-px md:py-1" : "py-1"} ${mine ? "border-ink" : "border-line"}`}
      style={{ animationDelay: `${delay}ms`, background: tint(getColor(seat.color).hex, dive.points ? 26 : 8) }}>
      <Sprite sprite={seat.sprite} color={seat.color} size={slim ? 26 : 30} title="" />
      <span className={`flex min-w-0 flex-1 leading-tight ${slim ? "flex-row-reverse items-baseline justify-end gap-2 md:flex-col md:items-stretch md:justify-start md:gap-0" : "flex-col"}`}>
        <span className={`truncate text-xs font-bold text-ink-soft ${slim ? "min-w-8" : ""}`}>{mine ? "You" : seat.nickname}</span>
        <span className={`min-w-0 break-words font-display font-semibold ${dive.answer ? "text-lg" : "text-ink-soft"}`}>{dive.answer ?? "No answer"}</span>
      </span>
      <span className={`flex shrink-0 leading-tight ${slim ? "flex-row-reverse items-baseline gap-1.5 md:flex-col md:items-end md:gap-0" : "flex-col items-end"}`}>
        <b className="font-display text-xl leading-none tabular-nums">+{dive.points}</b>
        {dive.matched && <span className="text-xs font-extrabold text-berry-dark"><span className="sr-only">Matched, </span>half of {dive.worth}</span>}
      </span>
    </li>
  );
}

// ---- the end ------------------------------------------------------------------------

function Recap({ state, seats, myId }: Props) {
  const rows = standings(state);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <section className="card p-3" aria-label="Final scores">
        <ol className="flex flex-col gap-1.5">
          {rows.map((r, i) => {
            const seat = seats.find((s) => s.playerId === r.id);
            if (!seat) return null;
            return (
              <li key={r.id} className="dd-in flex items-center gap-2 rounded-xl px-2 py-1" style={{ animationDelay: `${i * 70}ms`, background: tint(getColor(seat.color).hex, 22) }}>
                <b className="w-5 text-center font-display">{rows.findIndex((x) => x.score === r.score) + 1}</b>
                <Sprite sprite={seat.sprite} color={seat.color} size={30} title="" />
                <span className="min-w-0 flex-1 truncate font-display text-lg font-semibold">{r.id === myId ? "You" : seat.nickname}</span>
                <b className="font-display text-xl tabular-nums">{r.score}</b>
              </li>
            );
          })}
        </ol>
      </section>
      <section className="card p-3">
        <h2 className="mb-1 px-1 font-display text-lg font-bold">What you could have said</h2>
        <ol className="flex flex-col divide-y-2 divide-line">
          {state.prompts.map((p, q) => {
            const best = divesOf(state, q).reduce((a, b) => (b.points > a.points ? b : a));
            const by = seats.find((s) => s.playerId === best.id);
            return (
              <li key={q} className="px-1 py-2 text-sm leading-snug">
                <span className="block text-base font-semibold">{textOf(p)}</span>
                {best.answer && by && (
                  <span className="mr-1 inline-flex items-center gap-1 font-bold">
                    <Sprite sprite={by.sprite} color={by.color} size={18} title={by.nickname} /> {best.answer} (+{best.points}).
                  </span>
                )}
                <span className="text-ink-soft">Also: {unsaid(state, q, 3).map((a) => `${a.name} (${a.points})`).join(", ")}</span>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
