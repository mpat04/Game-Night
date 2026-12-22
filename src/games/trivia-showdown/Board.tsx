"use client";

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor } from "@/lib/colors";
import type { BoardProps, Seat, Seats } from "../types";
import { fmt, isOver, pointsFor, standings, worth, type Move, type Question, type Row, type State } from "./logic";
import { CATEGORIES } from "./questions";

type Props = BoardProps<State, Move, Seats>;

/** The category shows for this long before the question appears. */
const INTRO_MS = 3000;
const REVEAL_MS = 6000;
/** Wait this long past the buzzer, so last-second answers can arrive. */
const GRACE_MS = 1200;
/** If the player who keeps time has gone quiet (a locked phone), the next one steps in after this. */
const BACKUP_MS = 2500;

const LETTERS = ["A", "B", "C", "D"];
const BADGES = ["#ffd0c9", "#cfe6ff", "#ffe8a3", "#e2d6ff"];
const LEVEL_LABEL = { easy: "Easy", medium: "Medium", hard: "Hard" };

const CSS = `
@keyframes ts-in { from{transform:translateY(8px); opacity:0} to{transform:none; opacity:1} }
.ts-in { animation: ts-in .26s ease-out backwards; }
@keyframes ts-slide { from{transform:translateX(48px) rotate(1.5deg); opacity:0} 70%{transform:translateX(-4px) rotate(-.3deg); opacity:1} to{transform:none} }
.ts-slide { animation: ts-slide .42s cubic-bezier(.2,.9,.3,1.1) backwards; }
@keyframes ts-pop { 0%{transform:scale(.4); opacity:0} 70%{transform:scale(1.15); opacity:1} 100%{transform:scale(1)} }
.ts-pop { animation: ts-pop .32s cubic-bezier(.2,.9,.3,1.3) backwards; }
@keyframes ts-lock { 0%{transform:scale(1)} 35%{transform:scale(.95)} 70%{transform:scale(1.025)} 100%{transform:scale(1)} }
.ts-lock { animation: ts-lock .3s ease-out; }
@keyframes ts-right { 0%{transform:scale(1)} 40%{transform:scale(1.04) rotate(-.6deg)} 100%{transform:scale(1)} }
.ts-right { animation: ts-right .45s ease-out; }
@keyframes ts-shake { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-6px)} 50%{transform:translateX(5px)} 75%{transform:translateX(-3px)} }
.ts-shake { animation: ts-shake .32s ease-in-out; }
@keyframes ts-drain { from{transform:scaleX(1)} to{transform:scaleX(0)} }
.ts-drain { transform-origin: left; animation: ts-drain linear both; }
@keyframes ts-hurry { 0%,100%{transform:scale(1)} 50%{transform:scale(1.25)} }
.ts-hurry { display:inline-block; animation: ts-hurry .5s ease-out; }
@keyframes ts-fly { 0%{transform:translate(-50%,6px) scale(.7); opacity:0} 20%{transform:translate(-50%,-6px) scale(1.1); opacity:1} 70%{opacity:1} 100%{transform:translate(-50%,-34px) scale(1); opacity:0} }
.ts-fly { position:absolute; z-index:10; left:50%; top:-4px; pointer-events:none; white-space:nowrap; animation: ts-fly 1.4s ease-out both; }
@keyframes ts-rise { from{transform:scaleY(0)} to{transform:scaleY(1)} }
.ts-rise { transform-origin: bottom; animation: ts-rise .55s cubic-bezier(.2,.9,.3,1.15) backwards; }
@keyframes ts-drop { 0%{transform:translateY(-40px); opacity:0} 60%{transform:translateY(4px); opacity:1} 100%{transform:none} }
.ts-drop { animation: ts-drop .45s cubic-bezier(.2,.9,.3,1.2) backwards; }
@media (prefers-reduced-motion: reduce) { .ts-in,.ts-slide,.ts-pop,.ts-lock,.ts-right,.ts-shake,.ts-hurry,.ts-rise,.ts-drop { animation: none; } .ts-fly { animation-duration: .01s; display:none; } }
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

/** Typing in a field, or a menu or dialog is open (say the host's game picker): keys aren't for the quiz. */
function busyElsewhere(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return true;
  if ((e.key === "Enter" || e.key === " ") && t?.closest("button:not(:disabled), a, [role=menu]")) return true;
  return !!document.querySelector('[role="dialog"], [role="menu"]');
}

function useNow(running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [running]);
  return now;
}

export function Board(props: Props) {
  const { state, roundKey } = props;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
      <style>{CSS}</style>
      {isOver(state) ? <Final {...props} /> : <Round key={`${roundKey}:${state.q}`} {...props} />}
    </div>
  );
}

// ---- one question ---------------------------------------------------------------

function Round({ state, seats, myId, mySeat, online, sendMove, roundKey }: Props) {
  const { q, revealed, timer } = state;
  const question = state.questions[q];
  const playing = mySeat !== null;
  const solo = state.players.length === 1;
  const start = useStart(`gn-trivia:${roundKey}:${q}`);
  const askAt = start + INTRO_MS;
  const endAt = askAt + timer * 1000;
  const now = useNow(true);
  const [revealAt, setRevealAt] = useState<number | null>(null);
  if (revealed && revealAt === null) setRevealAt(now);

  const answers = state.answers[q];
  const mine = answers[myId];
  const intro = !revealed && now < askAt;
  const left = Math.max(0, endAt - now);
  const canAnswer = playing && !intro && !revealed && !mine && left > 0;

  function pick(choice: number) {
    // Read the clock at the tap itself: `now` can be a tick old.
    const ms = Date.now() - askAt;
    if (!canAnswer || ms < 0 || ms > timer * 1000) return;
    sendMove({ type: "answer", q, choice, ms });
    try { navigator.vibrate?.(15); } catch { /* not supported */ }
  }

  // Laptops: 1–4 or A–D to answer; Enter or Space for the next question when playing solo.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (e) => {
      const k = e.key.toLowerCase();
      const i = k.length === 1 ? Math.max("1234".indexOf(k), "abcd".indexOf(k)) : -1;
      if (i >= 0) {
        e.preventDefault();
        pick(i);
      } else if (solo && playing && revealed && (k === "enter" || k === " ")) {
        e.preventDefault();
        sendMove({ type: "next", q });
      }
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || busyElsewhere(e)) return;
      keyRef.current(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Keeping time: the first player still here closes the question and moves on. The others
  // are backups in seat order, each a little later. Repeats are ignored by the rules.
  const rank = playing ? online.indexOf(myId) : -1;
  const allIn = online.length > 0 && online.every((id) => id in answers);
  const backup = rank * BACKUP_MS;
  const [allInAt, setAllInAt] = useState<number | null>(null);
  if (allIn && allInAt === null) setAllInAt(now);
  if (!allIn && allInAt !== null) setAllInAt(null);
  const closeDue = rank >= 0 && !revealed && now >= Math.min(endAt + GRACE_MS, allInAt ?? Infinity) + backup;
  const nextDue = rank >= 0 && revealed && revealAt !== null && now >= revealAt + REVEAL_MS + backup;
  useEffect(() => { if (closeDue) sendMove({ type: "close", q }); }, [closeDue, q, sendMove]);
  useEffect(() => { if (nextDue) sendMove({ type: "next", q }); }, [nextDue, q, sendMove]);

  const cat = CATEGORIES[question.category];
  const secs = Math.ceil(left / 1000);
  const hurry = !intro && !revealed && secs <= 5;
  const gained = pointsFor(state, q, myId);
  const last = q === state.questions.length - 1;
  // After the reveal: where I stand (ties share a place).
  const table = revealed && playing && !solo ? standings(state) : [];
  const myScore = table.find((r) => r.id === myId)?.score;
  const placeN = myScore === undefined ? 0 : table.findIndex((r) => r.score === myScore) + 1;
  const place = placeN ? ordinal(placeN) : "";
  const tied = myScore !== undefined && table.filter((r) => r.score === myScore).length > 1;

  return (
    <>
      <div className="flex items-center justify-between gap-2 font-display font-semibold">
        <span>Question {q + 1} <span className="text-ink-soft">of {state.questions.length}</span></span>
        {solo && <span className="tabular-nums">{fmt(standings(state)[0].score)} points</span>}
      </div>

      <section className="card overflow-hidden" style={{ background: tint(cat.color, 18) }}>
        <div className="flex min-h-[9.5rem] flex-col items-center justify-center gap-2 px-4 py-4 text-center sm:min-h-[11rem] sm:px-8 [@media(max-height:700px)]:min-h-[7rem] [@media(max-height:700px)]:gap-1 [@media(max-height:700px)]:py-2.5">
          {intro ? (
            <div className="ts-slide flex flex-col items-center gap-2">
              <span className="font-display text-4xl font-bold sm:text-5xl">{cat.label}</span>
              <span className="font-display text-xl font-semibold text-ink-soft">{LEVEL_LABEL[question.level]}{last ? ", last question" : ""}</span>
            </div>
          ) : (
            <>
              <span className="text-sm font-bold text-ink-soft">{cat.label} · {LEVEL_LABEL[question.level]}</span>
              <h2 className="ts-slide text-balance font-display text-2xl font-bold leading-tight sm:text-3xl [@media(max-height:700px)]:text-xl">{question.text}</h2>
            </>
          )}
        </div>
        <TimerBar key={revealed ? "reveal" : intro ? "intro" : "ask"} color={revealed || intro ? cat.color : hurry ? "var(--color-berry)" : "#38D9A9"}
          from={revealed ? revealAt ?? now : intro ? start : askAt} ms={revealed ? REVEAL_MS : intro ? INTRO_MS : timer * 1000} />
      </section>

      <div className="flex min-h-9 items-center justify-center gap-2 text-center font-display text-lg font-semibold" aria-live="polite">
        {intro ? (
          <span className="flex items-center gap-2 text-ink-soft">
            Get ready
            <b key={Math.ceil((askAt - now) / 1000)} className="ts-pop grid size-8 place-items-center rounded-full border-[3px] border-ink bg-paper text-ink tabular-nums">
              {Math.max(1, Math.ceil((askAt - now) / 1000))}
            </b>
            {playing && <span className="hidden text-sm [@media(hover:hover)_and_(pointer:fine)]:inline">Keys 1–4 or A–D work too</span>}
          </span>
        ) : revealed ? (
          <span className="flex flex-col items-center leading-tight">
            {playing ? (
              gained ? <span className="ts-pop rounded-full border-[3px] border-ink bg-mintbg px-3 tabular-nums">Correct! +{fmt(gained)}</span>
                : <span>{mine ? "Not this time." : "Time ran out."} {mine ? "No points lost." : ""}</span>
            ) : <span>The answer is {question.choices[question.answer]}.</span>}
            <span className="ts-in text-sm font-bold text-ink-soft tabular-nums" style={{ animationDelay: "500ms" }}>
              {place ? `You're ${place}${tied ? " (tied)" : ""} · ` : ""}
              {solo ? "" : `${last ? "Final scores" : "Next question"} in ${Math.max(1, Math.ceil(((revealAt ?? now) + REVEAL_MS - now) / 1000))}s`}
            </span>
          </span>
        ) : mine ? (
          <span className="text-ink-soft">
            Locked in. Waiting for the others…
            {online.length > 1 && <span className="tabular-nums"> ({online.filter((id) => id in answers).length} of {online.length})</span>}
          </span>
        ) : left <= 0 ? (
          <span>Time&apos;s up!</span>
        ) : (
          <span aria-live="off" className="tabular-nums">
            <b key={hurry ? secs : "calm"} className={hurry ? "ts-hurry text-berry-dark" : ""}>{secs}s</b>
            {playing && <span className="text-ink-soft"> · worth {fmt(worth(timer * 1000 - left, timer))}</span>}
          </span>
        )}
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 [@media(max-height:700px)]:gap-2">
        {question.choices.map((text, i) => intro ? (
          <div key={i} aria-hidden className="min-h-[3.75rem] rounded-2xl border-[3px] border-dashed border-line sm:min-h-[4.5rem] [@media(max-height:700px)]:min-h-[3rem]" />
        ) : (
          <Choice key={i} index={i} text={text} delay={180 + i * 70} disabled={!canAnswer} onPick={() => pick(i)}
            picked={mine?.choice === i} revealed={revealed} right={question.answer === i}
            pickers={revealed && !solo ? seats.filter((s) => answers[s.playerId]?.choice === i) : []} />
        ))}
      </div>

      {solo ? (
        revealed && playing && (
          <button className="btn btn-primary ts-in self-center" onClick={() => sendMove({ type: "next", q })}>
            {last ? "See my score" : "Next question"}
          </button>
        )
      ) : (
        <Scores state={state} seats={seats} myId={myId} online={online} asking={!intro} />
      )}
    </>
  );
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** Drains from full to empty over `ms`, starting at `from` (which may be in the past after a refresh). */
function TimerBar({ from, ms, color }: { from: number; ms: number; color: string }) {
  const [delay] = useState(() => Math.min(0, from - Date.now()));
  return (
    <div className="h-3 border-t-[3px] border-ink bg-paper" aria-hidden>
      <div className="ts-drain h-full transition-colors" style={{ background: color, animationDuration: `${ms}ms`, animationDelay: `${delay}ms` }} />
    </div>
  );
}

function Choice({ index, text, delay, disabled, picked, revealed, right, pickers, onPick }: {
  index: number; text: string; delay: number; disabled: boolean; picked: boolean; revealed: boolean; right: boolean; pickers: Seat[]; onPick: () => void;
}) {
  const look = revealed
    ? right ? "ts-right bg-[#a9ecd0] shadow-[0_4px_0_var(--color-ink)]" : picked ? "ts-shake bg-[#ffd0d8]" : "bg-paper"
    : picked ? "ts-lock translate-y-[3px] bg-butter ring-4 ring-ink/15" : disabled ? "bg-paper opacity-70" : "bg-paper shadow-[0_4px_0_var(--color-ink)] hover:-translate-y-px active:translate-y-[3px] active:shadow-none";
  const faded = revealed && !right && !picked ? "opacity-50" : "";
  return (
    <button type="button" disabled={disabled} aria-pressed={picked} onClick={onPick} style={picked || revealed ? undefined : { animationDelay: `${delay}ms` }}
      aria-keyshortcuts={`${index + 1} ${LETTERS[index]}`}
      className={`ts-in flex min-h-[3.75rem] w-full touch-manipulation select-none items-center gap-3 rounded-2xl border-[3px] border-ink px-3 py-2 text-left font-display text-lg font-semibold leading-tight transition-[transform,box-shadow,background-color] duration-100 sm:min-h-[4.5rem] sm:text-xl [@media(max-height:700px)]:min-h-[3rem] [@media(max-height:700px)]:py-1.5 ${look}`}>
      <span className={`grid size-8 shrink-0 place-items-center rounded-lg border-2 border-ink text-base font-bold ${faded}`} style={{ background: BADGES[index] }} aria-hidden>
        {revealed && right ? "✓" : revealed && picked ? "✕" : LETTERS[index]}
      </span>
      <span className={`min-w-0 flex-1 break-words ${faded}`}>
        {text}
        {revealed && (right || picked) && <span className="sr-only">{right ? " (right answer)" : " (your answer, wrong)"}</span>}
      </span>
      {picked && !revealed && (
        <span className="ts-pop shrink-0 rounded-full border-2 border-ink bg-paper px-2 py-0.5 text-xs font-bold" aria-hidden>Locked in</span>
      )}
      {pickers.length > 0 && (
        <span className="flex max-w-[6.5rem] shrink-0 flex-wrap justify-end" aria-label={`Picked by ${pickers.map((s) => s.nickname).join(", ")}`}>
          {pickers.map((s, i) => (
            <span key={s.playerId} className="ts-pop" style={{ animationDelay: `${i * 70}ms` }} title={s.nickname}>
              <Sprite sprite={s.sprite} color={s.color} size={26} />
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

/** Totals so far. While a question is open it only says who has answered, never what. */
function Scores({ state, seats, myId, online, asking }: { state: State; seats: Seats; myId: string; online: string[]; asking: boolean }) {
  const rows = standings(state);
  const list = useRef<HTMLOListElement>(null);
  useFlip(list, rows.map((r) => r.id).join());
  return (
    <ol ref={list} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" aria-label="Scores">
      {rows.map((r) => {
        const s = seats.find((x) => x.playerId === r.id);
        if (!s) return null;
        const here = online.includes(r.id);
        const locked = r.id in state.answers[state.q];
        const gained = state.revealed ? pointsFor(state, state.q, r.id) : 0;
        const note = state.revealed ? (gained ? `+${fmt(gained)}` : "+0") : locked ? "Locked in" : !here ? "Offline" : asking ? "Thinking…" : "Ready";
        return (
          <li key={r.id} data-id={r.id} className={`relative flex min-w-0 items-center gap-1.5 rounded-xl border-[3px] px-1.5 py-1 transition-colors ${r.id === myId ? "border-ink" : "border-line"}`}
            style={{ background: tint(getColor(s.color).hex, state.revealed ? (gained ? 34 : 8) : locked ? 34 : 8) }}>
            <Sprite sprite={s.sprite} color={s.color} size={30} className={here ? "" : "opacity-40 grayscale"} />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate font-display text-sm font-semibold">{r.id === myId ? "You" : s.nickname}</span>
              <span key={note} className={`ts-in text-xs font-bold tabular-nums ${gained ? "text-ink" : "text-ink-soft"}`}>{note}</span>
            </span>
            <b className="font-display tabular-nums"><CountUp value={r.score} /></b>
            {gained > 0 && <span className="ts-fly rounded-full border-2 border-ink bg-mintbg px-1.5 font-display text-sm font-bold" aria-hidden>+{fmt(gained)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

const calm = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Slides the list's children from where they were to where they are now when their order changes. */
function useFlip(list: RefObject<HTMLElement | null>, order: string) {
  const was = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const now = new Map<string, DOMRect>();
    for (const child of Array.from(el.children) as HTMLElement[]) {
      const id = child.dataset.id;
      if (!id) continue;
      const box = child.getBoundingClientRect();
      now.set(id, box);
      const old = was.current.get(id);
      if (old && !calm() && (old.left !== box.left || old.top !== box.top))
        child.animate([{ transform: `translate(${old.left - box.left}px, ${old.top - box.top}px)` }, { transform: "none" }],
          { duration: 500, delay: 250, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
    }
    was.current = now;
  }, [list, order]);
}

/** A number that counts up to its new value. */
function CountUp({ value, from: first = value }: { value: number; from?: number }) {
  const [shown, setShown] = useState(first);
  const from = useRef(first);
  useEffect(() => {
    if (value === from.current) return;
    const start = from.current;
    from.current = value;
    const span = calm() ? 0 : 700;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = span ? Math.min(1, (t - t0) / span) : 1;
      setShown(Math.round(start + (value - start) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{fmt(shown)}</>;
}

// ---- the end ---------------------------------------------------------------------

function Final({ state, settings, seats, myId, mySeat, roundKey }: Props) {
  const rows = standings(state);
  const solo = state.players.length === 1;
  return (
    <>
      {solo && (
        <section className="card ts-pop flex flex-col items-center gap-0.5 p-4 text-center">
          <b className="font-display text-4xl tabular-nums"><CountUp value={rows[0].score} from={0} /> points</b>
          <span className="font-display text-lg font-semibold text-ink-soft">{rows[0].right} of {state.questions.length} right</span>
        </section>
      )}
      {solo && mySeat !== null && <PersonalBest score={rows[0].score} settings={settings} roundKey={roundKey} />}
      {!solo && <Podium rows={rows} seats={seats} myId={myId} />}
      <section className="card p-3">
        <h2 className="mb-1 px-1 font-display text-lg font-bold">All the answers</h2>
        <ol className="flex flex-col divide-y-2 divide-line">
          {state.questions.map((question, i) => (
            <Recap key={i} question={question} n={i + 1} solo={solo}
              pick={mySeat === null ? undefined : state.answers[i][myId]?.choice ?? null}
              rightBy={seats.filter((s) => pointsFor(state, i, s.playerId) > 0)} />
          ))}
        </ol>
      </section>
    </>
  );
}

/** Top three on a podium (rising 3rd, 2nd, then 1st), everyone else in a list below. */
function Podium({ rows, seats, myId }: { rows: Row[]; seats: Seats; myId: string }) {
  const placed = rows.flatMap((r) => {
    const seat = seats.find((x) => x.playerId === r.id);
    return seat ? [{ ...r, seat, place: rows.findIndex((x) => x.score === r.score) + 1 }] : [];
  });
  const top = placed.slice(0, 3);
  // Left to right: 2nd, 1st, 3rd.
  const stage = [top[1], top[0], top[2]].filter((x): x is (typeof top)[number] => !!x);
  const HEIGHT: Record<number, string> = { 1: "h-28 sm:h-32", 2: "h-20 sm:h-24", 3: "h-14 sm:h-16" };
  const rest = placed.slice(3);
  return (
    <section className="card flex flex-col gap-2 p-3" aria-label="Final scores">
      <ol className="flex items-end justify-center gap-2 pt-2 sm:gap-3">
        {stage.map((r) => {
          const order = top.indexOf(r); // 0 = first
          const wait = (2 - order) * 350;
          return (
            <li key={r.id} className="flex w-[30%] max-w-40 flex-col items-center gap-1" aria-label={`${r.place}. ${r.id === myId ? "You" : r.seat.nickname}, ${fmt(r.score)} points, ${r.right} right`}>
              <span className="ts-drop flex flex-col items-center" style={{ animationDelay: `${wait + 450}ms` }} aria-hidden>
                {r.place === 1 && <span className="font-display text-2xl leading-none">👑</span>}
                <Sprite sprite={r.seat.sprite} color={r.seat.color} size={r.place === 1 ? 52 : 42} bounce={r.place === 1} />
              </span>
              <span className="w-full truncate text-center font-display text-base font-semibold leading-tight" aria-hidden>{r.id === myId ? "You" : r.seat.nickname}</span>
              <span className="font-display text-sm font-bold tabular-nums leading-none" aria-hidden>{fmt(r.score)}</span>
              <div className={`ts-rise flex w-full flex-col items-center justify-start rounded-t-xl border-[3px] border-b-0 border-ink pt-1 ${HEIGHT[r.place] ?? HEIGHT[3]}`}
                style={{ animationDelay: `${wait}ms`, background: tint(getColor(r.seat.color).hex, r.place === 1 ? 55 : 30) }} aria-hidden>
                <b className="font-display text-2xl">{r.place}</b>
                <span className="text-xs font-bold text-ink-soft">{r.right} right</span>
              </div>
            </li>
          );
        })}
      </ol>
      {rest.length > 0 && (
        <ol className="flex flex-col gap-1.5 border-t-[3px] border-ink pt-2" start={4}>
          {rest.map((r, i) => (
            <li key={r.id} className="ts-in flex items-center gap-2 rounded-xl px-2 py-1" style={{ animationDelay: `${1300 + i * 80}ms`, background: tint(getColor(r.seat.color).hex, 14) }}>
              <b className="w-5 text-center font-display">{r.place}</b>
              <Sprite sprite={r.seat.sprite} color={r.seat.color} size={30} />
              <span className="min-w-0 flex-1 truncate font-display text-lg font-semibold">{r.id === myId ? "You" : r.seat.nickname}</span>
              <span className="text-sm font-bold text-ink-soft">{r.right} right</span>
              <b className="w-16 text-right font-display text-lg tabular-nums">{fmt(r.score)}</b>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** `pick` is my choice, null if I didn't answer, undefined if I was only watching. */
function Recap({ question, n, pick, rightBy, solo }: { question: Question; n: number; pick: number | null | undefined; rightBy: Seat[]; solo: boolean }) {
  const gotIt = pick === question.answer;
  return (
    <li className="flex items-start gap-2 px-1 py-2">
      <span className="w-6 shrink-0 text-right font-display font-semibold text-ink-soft">{n}.</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold leading-snug">{question.text}</span>
        <span className="font-display font-bold">{question.choices[question.answer]}</span>
        {pick !== undefined && (
          <span className="text-sm font-semibold text-ink-soft">
            {gotIt ? " · you got it" : pick === null ? " · you didn't answer" : ` · you said ${question.choices[pick]}`}
          </span>
        )}
      </span>
      {!solo && (
        <span className="flex max-w-[5.5rem] shrink-0 flex-wrap justify-end" aria-label={rightBy.length ? `Right: ${rightBy.map((s) => s.nickname).join(", ")}` : "Nobody got it"}>
          {rightBy.map((s) => <Sprite key={s.playerId} sprite={s.sprite} color={s.color} size={22} />)}
        </span>
      )}
    </li>
  );
}

/** Solo runs: best score on this device for the same settings. */
function PersonalBest({ score, settings, roundKey }: { score: number; settings: Props["settings"]; roundKey: string }) {
  const key = `gn-best:trivia-showdown:${settings.categories}:${settings.level}:${settings.count}:${settings.timer}`;
  const [prev] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null") as { best: number; prev: number; round: string } | null;
      if (!saved) return 0;
      // After a refresh this run is already saved; compare it with the one before.
      return saved.round === roundKey ? saved.prev : saved.best;
    } catch { return 0; }
  });
  const fresh = score > prev;
  useEffect(() => {
    if (fresh) try { localStorage.setItem(key, JSON.stringify({ best: score, prev, round: roundKey })); } catch { /* storage full */ }
  }, [fresh, key, score, prev, roundKey]);
  if (!score && !prev) return null;
  return (
    <div className={`card p-3 text-center font-display text-lg font-semibold ${fresh ? "bg-butter" : ""}`}>
      {fresh ? (prev ? `New best score! You beat ${fmt(prev)}.` : "First score with these settings. Beat it next time!") : `Your best with these settings: ${fmt(prev)}`}
    </div>
  );
}
