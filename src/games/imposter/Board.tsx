"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor } from "@/lib/colors";
import { refereeOf } from "../shared/referee";
import type { BoardProps, Seat, Seats } from "../types";
import {
  CLUE_MAX, clueProblem, count, secretFor, speakerOf, totalTurns, type Clue, type Move, type State,
} from "./logic";
import { CATEGORIES } from "./words";

type Props = BoardProps<State, Move, Seats>;

/** The referee waits this long before moving past someone who dropped out. */
const SKIP_MS = 4000;

const CSS = `
@keyframes ip-shake { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-8px)} 50%{transform:translateX(7px)} 75%{transform:translateX(-4px)} }
.ip-shake { animation: ip-shake .35s ease-in-out; }
@keyframes ip-in { 0%{transform:translateY(6px); opacity:0} 100%{transform:none; opacity:1} }
.ip-in { animation: ip-in .25s ease-out both; }
@keyframes ip-flip { 0%{transform:perspective(700px) rotateY(80deg); opacity:.2} 100%{transform:perspective(700px) rotateY(0); opacity:1} }
.ip-flip { animation: ip-flip .22s cubic-bezier(.2,.8,.3,1) both; }
@keyframes ip-pop { 0%{transform:scale(.4); opacity:0} 70%{transform:scale(1.15); opacity:1} 100%{transform:scale(1)} }
.ip-pop { animation: ip-pop .32s cubic-bezier(.2,.9,.3,1.3) both; }
@keyframes ip-fade { from{opacity:0} to{opacity:1} }
.ip-fade { animation: ip-fade .25s ease-out both; }
@keyframes ip-bar { from{transform:scaleX(0)} to{transform:scaleX(1)} }
.ip-bar { transform-origin: left; animation: ip-bar .4s ease-out both; }
@keyframes ip-glow { 0%,100%{box-shadow:0 5px 0 var(--color-ink), 0 0 0 0 rgba(242,95,122,0)} 50%{box-shadow:0 5px 0 var(--color-ink), 0 0 0 7px rgba(242,95,122,.35)} }
.ip-glow { animation: ip-glow 1.2s ease-in-out infinite; }
@keyframes ip-stamp { 0%{transform:scale(2.2) rotate(-14deg); opacity:0} 60%{transform:scale(.92) rotate(-6deg); opacity:1} 100%{transform:scale(1) rotate(-6deg)} }
.ip-stamp { animation: ip-stamp .4s cubic-bezier(.2,.9,.3,1.2) both; }
@media (prefers-reduced-motion: reduce) { .ip-shake,.ip-in,.ip-flip,.ip-pop,.ip-fade,.ip-bar,.ip-glow,.ip-stamp { animation: none; } }
`;

const seatOf = (seats: Seat[], id: string) => seats.find((s) => s.playerId === id);
const nameOf = (seats: Seat[], id: string, myId: string) => (id === myId ? "You" : seatOf(seats, id)?.nickname ?? "Someone");
const tint = (seat: Seat | undefined, pct: number) =>
  seat ? `color-mix(in srgb, ${getColor(seat.color).hex} ${pct}%, var(--color-paper))` : undefined;

export function Board({ state, seats, myId, mySeat, sendMove, online, roundKey, holdResult }: Props) {
  const playing = mySeat !== null;
  const speaker = speakerOf(state);
  const referee = refereeOf(seats, online);

  // ---- vote reveal: play it once when the vote closes in front of us ----------
  const [drama, setDrama] = useState(false);
  const closeDrama = useCallback(() => setDrama(false), []);
  // The result card (and the winners' confetti) waits for the vote count to finish.
  useEffect(() => {
    holdResult?.(drama);
  }, [drama, holdResult]);
  useEffect(() => () => holdResult?.(false), [holdResult]);
  const [seenPhase, setSeenPhase] = useState(state.phase);
  if (seenPhase !== state.phase) {
    setSeenPhase(state.phase);
    if (seenPhase === "vote" && (state.phase === "guess" || state.phase === "done")) setDrama(true);
    if (seenPhase === "guess") setDrama(false);
  }

  // ---- referee moves past players who dropped out -------------------------
  const stuck = blockedBy(state).filter((id) => !online.includes(id));
  const everyoneElseDone = blockedBy(state).every((id) => !online.includes(id));
  const skipKey = `${state.phase}:${state.clues.length}`;
  const skipSent = useRef<string | null>(null);
  useEffect(() => {
    if (referee !== myId || !playing || state.phase === "done" || stuck.length === 0 || !everyoneElseDone) return;
    if (skipSent.current === skipKey) return;
    if (state.phase === "vote" && Object.keys(state.votes).length === 0) return;
    const t = setTimeout(() => {
      skipSent.current = skipKey;
      sendMove({ type: "skip", phase: state.phase, turn: state.clues.length });
    }, SKIP_MS);
    return () => clearTimeout(t);
  }, [referee, myId, playing, state.phase, state.clues.length, state.votes, stuck.length, everyoneElseDone, skipKey, sendMove]);

  return (
    <div className="flex flex-col gap-3 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start md:gap-5">
      <style>{CSS}</style>

      <div className="flex flex-col gap-3">
        {state.phase === "done" && !drama ? (
          <Reveal state={state} seats={seats} myId={myId} />
        ) : playing ? (
          <SecretCard key={roundKey} state={state} myId={myId} compact={state.phase !== "reveal"} />
        ) : (
          <div className="card p-4 text-center font-display text-lg font-semibold text-ink-soft">
            You&apos;re watching. The word stays secret until the end.
          </div>
        )}

        {state.phase === "reveal" && (
          <RevealPanel state={state} seats={seats} myId={myId} playing={playing} onSeen={() => sendMove({ type: "seen" })} />
        )}
        {state.phase === "clues" && speaker && (
          <CluePanel
            key={`${roundKey}:${state.clues.length}`}
            state={state}
            seats={seats}
            myId={myId}
            speaker={speaker}
            online={online}
            onClue={(text) => sendMove({ type: "clue", turn: state.clues.length, text })}
          />
        )}
        {state.phase === "vote" && (
          <VotePanel state={state} seats={seats} myId={myId} playing={playing} online={online}
            onVote={(target) => sendMove({ type: "vote", target })} />
        )}
        {state.phase === "guess" && !drama && (
          <GuessPanel state={state} seats={seats} myId={myId} online={online}
            onGuess={(word) => sendMove({ type: "guess", word })} />
        )}
      </div>

      {drama && <VoteDrama state={state} seats={seats} myId={myId} onClose={closeDrama} />}

      <div className="flex flex-col gap-3">
        <Table state={state} seats={seats} myId={myId} online={online} hideTruth={drama} />
        {(state.clueMode === "typed" || state.clues.some((c) => c.skipped)) && state.clues.length > 0 && (
          <ClueList state={state} seats={seats} myId={myId} />
        )}
      </div>
    </div>
  );
}

/** Who gives the clue after the current one (null after the last turn). */
function upNext(state: State): string | null {
  const n = state.clues.length + 1;
  return state.phase === "clues" && n < totalTurns(state) ? state.order[n % state.order.length] : null;
}

/** Seated players the current phase is waiting on. */
function blockedBy(state: State): string[] {
  switch (state.phase) {
    case "reveal": return state.players.filter((p) => !state.seen.includes(p));
    case "clues": return [speakerOf(state)!];
    case "vote": return state.players.filter((p) => !(p in state.votes));
    case "guess": return [state.imposter];
    default: return [];
  }
}

// ---- secret card ------------------------------------------------------------

/** After everyone has peeked, the card shrinks so the clue and vote controls sit higher up on phones. */
function SecretCard({ state, myId, compact }: { state: State; myId: string; compact: boolean }) {
  const [open, setOpen] = useState(false);
  const secret = secretFor(state, myId);
  const cat = CATEGORIES[state.category].label;
  const showCat = !secret.imposter || state.sees === "category";

  const hold = {
    onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); setOpen(true); },
    onPointerUp: () => setOpen(false),
    onPointerLeave: () => setOpen(false),
    onPointerCancel: () => setOpen(false),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); setOpen(true); } },
    onKeyUp: () => setOpen(false),
    onBlur: () => setOpen(false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };

  // Laptop: hold Space anywhere (outside a text box or button) to peek.
  useEffect(() => {
    const busy = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea, button, select, [contenteditable]");
    const down = (e: KeyboardEvent) => { if (e.code === "Space" && !busy(e.target)) { e.preventDefault(); setOpen(true); } };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setOpen(false); };
    const away = () => setOpen(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", away);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", away); };
  }, []);

  return (
    <button
      type="button"
      {...hold}
      aria-label="Hold to see your secret"
      className={`card relative flex w-full touch-none select-none flex-col items-center justify-center gap-1 p-4 text-center transition-[min-height] duration-300 ${compact ? "min-h-[64px] py-2" : "min-h-[150px] sm:min-h-[180px]"}`}
      style={{ background: open ? (secret.imposter ? "#ffd6dc" : "#d8f5e9") : "#efe3f7", WebkitTouchCallout: "none" }}
    >
      <span key={open ? "open" : "shut"} className="ip-flip flex flex-col items-center gap-1">
      {open && compact ? (
        secret.imposter ? (
          <span className="flex items-center gap-2 font-display text-xl font-bold text-berry-dark">
            <ImposterMask size={32} /> Imposter{showCat ? <span className="text-base text-ink-soft">· {cat}</span> : null}
          </span>
        ) : (
          <span className="flex items-baseline gap-2">
            {showCat && <span className="text-xs font-extrabold uppercase text-ink-soft">{cat}</span>}
            <span className="break-words font-display text-3xl font-bold">{secret.word}</span>
          </span>
        )
      ) : open ? (
        secret.imposter ? (
          <>
            <ImposterMask size={56} />
            <span className="font-display text-3xl font-bold text-berry-dark">You&apos;re the imposter!</span>
            <span className="text-sm font-semibold text-ink-soft">
              {showCat ? <>The category is <b className="text-ink">{cat}</b>. </> : null}Blend in and guess the word.
            </span>
          </>
        ) : (
          <>
            {showCat && <span className="text-xs font-extrabold uppercase text-ink-soft">{cat}</span>}
            <span className="break-words font-display text-4xl font-bold sm:text-5xl">{secret.word}</span>
            <span className="text-sm font-semibold text-ink-soft">
              {state.sees === "decoy" ? "Someone has a slightly different word…" : "One player doesn't know this word."}
            </span>
          </>
        )
      ) : compact ? (
        <span className="flex items-center gap-2 font-display text-lg font-bold">
          <span className="text-2xl" aria-hidden>🤫</span> Hold to peek again
          <span className="hidden text-sm font-semibold text-ink-soft [@media(pointer:fine)]:inline">· or hold Space</span>
        </span>
      ) : (
        <>
          <span className="text-4xl" aria-hidden>🤫</span>
          <span className="font-display text-xl font-bold">Hold to see your secret</span>
          <span className="text-sm font-semibold text-ink-soft">
            Keep your screen hidden from the others<span className="hidden [@media(pointer:fine)]:inline"> · or hold Space</span>
          </span>
        </>
      )}
      </span>
    </button>
  );
}

// ---- phases -----------------------------------------------------------------

function RevealPanel({ state, seats, myId, playing, onSeen }: {
  state: State; seats: Seat[]; myId: string; playing: boolean; onSeen: () => void;
}) {
  const done = state.seen.includes(myId);
  const waiting = state.players.filter((p) => !state.seen.includes(p));
  return (
    <div className="card flex flex-col items-center gap-2 p-4 text-center">
      {playing && !done ? (
        <>
          <p className="font-display text-lg font-semibold">Peek at your secret, then tap ready.</p>
          <button className="btn btn-primary w-full" onClick={onSeen}>Got it, I&apos;m ready</button>
        </>
      ) : (
        <p className="font-display text-lg font-semibold">
          Waiting for {waiting.map((p) => nameOf(seats, p, myId)).join(", ")}…
        </p>
      )}
    </div>
  );
}

function CluePanel({ state, seats, myId, speaker, online, onClue }: {
  state: State; seats: Seat[]; myId: string; speaker: string; online: string[]; onClue: (text: string) => void;
}) {
  const seat = seatOf(seats, speaker);
  const mine = speaker === myId;
  const round = Math.floor(state.clues.length / state.order.length) + 1;
  const nextUp = upNext(state);
  const [text, setText] = useState("");
  const [err, setErr] = useState<{ msg: string; n: number } | null>(null);
  const own = secretFor(state, myId).word ?? "";

  const submit = () => {
    const problem = clueProblem(text, own);
    if (problem) return setErr((e) => ({ msg: problem, n: (e?.n ?? 0) + 1 }));
    onClue(text.trim());
  };

  return (
    <div className={`card flex flex-col gap-2.5 p-4 ${mine ? "ip-glow" : ""}`} style={{ background: tint(seat, mine ? 30 : 16) }}>
      <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-ink-soft">
        <span>Clue round {round} of {state.clueRounds}</span>
        <span>Turn {state.clues.length + 1} of {totalTurns(state)}</span>
      </div>
      {mine ? (
        state.clueMode === "typed" ? (
          <>
            <p className="font-display text-lg font-semibold">Your turn! Give a short clue.</p>
            <form key={err?.n ?? 0} className={`flex gap-2 ${err ? "ip-shake" : ""}`} onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <input
                className="input min-w-0 flex-1 text-lg font-bold"
                value={text}
                onChange={(e) => { setText(e.target.value.slice(0, CLUE_MAX)); setErr(null); }}
                autoFocus
                autoComplete="off"
                enterKeyHint="send"
                maxLength={CLUE_MAX}
                placeholder="one word or a few"
                aria-label="Your clue"
              />
              <button className="btn btn-primary" type="submit" disabled={!text.trim()}>Send</button>
            </form>
            <p className="-my-1 h-5 text-center text-sm font-bold text-berry-dark" aria-live="polite">{err?.msg ?? ""}</p>
          </>
        ) : (
          <>
            <p className="font-display text-lg font-semibold">Your turn! Say your clue out loud.</p>
            <button className="btn btn-primary w-full" onClick={() => onClue("")}>I said my clue</button>
          </>
        )
      ) : (
        <>
          <p className="flex items-center gap-2 font-display text-lg font-semibold">
            {seat && <Sprite sprite={seat.sprite} color={seat.color} size={34} bounce />}
            {online.includes(speaker)
              ? <>{seat?.nickname ?? "Someone"} is {state.clueMode === "typed" ? "typing" : "saying"} a clue…</>
              : <>{seat?.nickname ?? "Someone"} left. Skipping their turn…</>}
          </p>
          {nextUp === myId ? (
            <p className="ip-in rounded-xl border-2 border-ink bg-butter px-3 py-1.5 text-center font-display font-semibold">
              You&apos;re up next. Get a clue ready!
            </p>
          ) : nextUp && (
            <p className="text-sm font-bold text-ink-soft">Up next: {nameOf(seats, nextUp, myId)}</p>
          )}
        </>
      )}
    </div>
  );
}

function VotePanel({ state, seats, myId, playing, online, onVote }: {
  state: State; seats: Seat[]; myId: string; playing: boolean; online: string[]; onVote: (target: string) => void;
}) {
  const mine = state.votes[myId];
  const voted = Object.keys(state.votes).length;
  const missing = state.players.filter((p) => !(p in state.votes));
  const choices = seats.filter((s) => s.playerId !== myId);
  const typed = state.clueMode === "typed";

  // Laptop: press 1, 2, 3… to vote.
  useEffect(() => {
    if (!playing) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select")) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= choices.length) { e.preventDefault(); onVote(choices[n - 1].playerId); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [playing, choices, onVote]);

  return (
    <div className={`card flex flex-col gap-2.5 p-4 ${playing && !mine ? "ip-glow" : ""}`} style={{ background: "color-mix(in srgb, #ffb238 16%, var(--color-paper))" }}>
      <p className="font-display text-lg font-semibold">
        {playing ? (mine ? "Vote in. You can still change it." : "Who's the imposter? Talk it over, then vote.") : "Everyone is voting…"}
      </p>
      {playing && (
        <div className={`grid gap-2 ${typed ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2"}`}>
          {choices.map((s, k) => {
            const said = typed ? state.clues.filter((c) => c.by === s.playerId && !c.skipped).map((c) => c.text) : [];
            return (
              <button key={s.playerId}
                className={`btn btn-small justify-start text-left ${mine === s.playerId ? "btn-primary" : "btn-secondary"}`}
                style={mine === s.playerId ? undefined : { background: tint(s, 22) }}
                aria-pressed={mine === s.playerId}
                aria-keyshortcuts={k < 9 ? String(k + 1) : undefined}
                onClick={() => onVote(s.playerId)}>
                <Sprite sprite={s.sprite} color={s.color} size={26} />
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate">{s.nickname}</span>
                  {typed && (
                    <span className={`truncate text-sm font-semibold ${mine === s.playerId ? "text-white/85" : "text-ink-soft"}`}>
                      {said.length ? said.map((t) => `“${t}”`).join(" · ") : "no clues"}
                    </span>
                  )}
                </span>
                {k < 9 && <kbd className="ml-auto hidden shrink-0 rounded border-2 border-line bg-paper px-1 text-xs text-ink-soft [@media(pointer:fine)]:inline">{k + 1}</kbd>}
              </button>
            );
          })}
        </div>
      )}
      <p className="text-center text-sm font-bold text-ink-soft">
        {voted} of {state.players.length} voted
        {missing.length > 0 && voted > 0 && ` · waiting on ${missing.map((p) => nameOf(seats, p, myId)).join(", ")}`}
        {missing.some((p) => !online.includes(p)) && " (some left)"}
      </p>
    </div>
  );
}

function GuessPanel({ state, seats, myId, online, onGuess }: {
  state: State; seats: Seat[]; myId: string; online: string[]; onGuess: (word: string) => void;
}) {
  const imp = seatOf(seats, state.imposter);
  if (myId === state.imposter) {
    return (
      <div className="card flex flex-col gap-2.5 p-4" style={{ background: "#ffd6dc" }}>
        <p className="font-display text-lg font-semibold">You were caught! Guess the word to steal the win.</p>
        <div className="grid grid-cols-2 gap-2">
          {state.choices.map((w) => (
            <button key={w} className="btn btn-secondary btn-small" onClick={() => onGuess(w)}>{w}</button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="card flex flex-col items-center gap-2 p-4 text-center" style={{ background: "#ffd6dc" }}>
      {imp && <Sprite sprite={imp.sprite} color={imp.color} size={56} bounce />}
      <p className="font-display text-xl font-bold">{imp?.nickname ?? "Someone"} was the imposter!</p>
      <p className="font-semibold text-ink-soft">
        {online.includes(state.imposter) ? "They get one guess at the word to steal the win…" : "They left, so the crew wins in a moment."}
      </p>
    </div>
  );
}

function Reveal({ state, seats, myId }: { state: State; seats: Seat[]; myId: string }) {
  const imp = seatOf(seats, state.imposter);
  const ej = state.ejected ? seatOf(seats, state.ejected) : null;
  const { tally } = count(state.votes);
  return (
    <div className="card ip-in flex flex-col items-center gap-2 p-4 text-center"
      style={{ background: state.winner === "crew" ? "#d8f5e9" : "#ffd6dc" }}>
      <span className="text-xs font-extrabold uppercase text-ink-soft">The imposter was</span>
      <span className="flex items-center gap-2 font-display text-2xl font-bold">
        {imp && <Sprite sprite={imp.sprite} color={imp.color} size={44} bounce />}
        {nameOf(seats, state.imposter, myId)}
      </span>
      <p className="font-semibold">
        The word was <b className="font-display text-xl">{state.word}</b>
        {state.decoy && <> (the imposter had <b>{state.decoy}</b>)</>}
      </p>
      <p className="text-sm font-semibold text-ink-soft">
        {ej ? <>Voted out: <b className="text-ink">{nameOf(seats, ej.playerId, myId)}</b></> : "Nobody was voted out (tie)."}
        {state.guess && <> · Imposter guessed <b className="text-ink">{state.guess}</b></>}
      </p>
      {Object.keys(tally).length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5 text-xs font-bold">
          {Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([id, n]) => (
            <span key={id} className="flex items-center gap-1 rounded-full border-2 border-ink py-0.5 pl-2 pr-1" style={{ background: tint(seatOf(seats, id), 30) }}
              title={`Voted by ${votersOf(state, id).map((v) => nameOf(seats, v, myId)).join(", ")}`}>
              {nameOf(seats, id, myId)}: {n} vote{n === 1 ? "" : "s"}
              <span className="flex -space-x-1.5">
                {votersOf(state, id).map((v) => {
                  const vs = seatOf(seats, v);
                  return vs ? <Sprite key={v} sprite={vs.sprite} color={vs.color} size={16} /> : null;
                })}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Who voted for `target`, in table order. */
function votersOf(state: State, target: string) {
  return state.order.filter((p) => state.votes[p] === target);
}

/** Full-screen, skippable vote count: votes pop in one by one, then the verdict, then the truth. */
function VoteDrama({ state, seats, myId, onClose }: { state: State; seats: Seat[]; myId: string; onClose: () => void }) {
  const { tally } = count(state.votes);
  const targets = Object.keys(tally).sort((a, b) => tally[b] - tally[a] || state.order.indexOf(a) - state.order.indexOf(b));
  const STEP = 320;
  // Votes land in table order, whichever row they belong to.
  const landing = new Map(state.order.filter((p) => p in state.votes).map((p, i) => [p, 500 + i * STEP]));
  const votesDone = 500 + landing.size * STEP + 300;
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const ts = [
      setTimeout(() => setStage(1), votesDone),
      setTimeout(() => setStage(2), votesDone + 1300),
      setTimeout(onClose, votesDone + 3600),
    ];
    return () => ts.forEach(clearTimeout);
  }, [votesDone, onClose]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === "Enter" || e.key === " ") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const ej = state.ejected;
  const caught = ej !== null && ej === state.imposter;
  const imp = seatOf(seats, state.imposter);
  const max = Math.max(1, ...Object.values(tally));
  return (
    <div className="ip-fade fixed inset-0 z-40 grid place-items-center bg-ink/70 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Vote results" onClick={onClose}>
      <div className="card ip-pop flex w-full max-w-sm flex-col gap-3 p-5 text-center" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-display text-2xl font-bold">The votes are in…</h2>
        <div className="flex flex-col gap-2">
          {targets.map((id) => {
            const s = seatOf(seats, id);
            const out = stage >= 1 && id === ej;
            return (
              <div key={id} className={`relative flex items-center gap-2 overflow-hidden rounded-xl border-[3px] px-2 py-1 transition-colors ${out ? "border-ink" : "border-transparent"}`}
                style={{ background: tint(s, out ? 40 : 14) }}>
                <span className="ip-bar absolute inset-y-0 left-0 -z-0 opacity-30" aria-hidden
                  style={{ width: `${(tally[id] / max) * 100}%`, background: s ? getColor(s.color).hex : "#ccc", animationDelay: `${Math.max(...votersOf(state, id).map((v) => landing.get(v) ?? 0))}ms` }} />
                {s && <Sprite sprite={s.sprite} color={s.color} size={30} bounce={out} className="relative" />}
                <span className="relative w-16 truncate text-left font-display font-semibold">{nameOf(seats, id, myId)}</span>
                <span className="relative flex flex-1 flex-wrap gap-0.5">
                  {votersOf(state, id).map((v) => {
                    const vs = seatOf(seats, v);
                    return vs ? (
                      <span key={v} className="ip-pop" style={{ animationDelay: `${landing.get(v)}ms` }} title={nameOf(seats, v, myId)}>
                        <Sprite sprite={vs.sprite} color={vs.color} size={22} />
                      </span>
                    ) : null;
                  })}
                </span>
                {out && <span className="ip-stamp relative rounded-md border-2 border-ink bg-paper px-1.5 text-xs font-extrabold uppercase">Out</span>}
              </div>
            );
          })}
        </div>
        <div className="flex min-h-[84px] flex-col items-center justify-center gap-1" aria-live="polite">
          {stage >= 1 && (
            <p className="ip-in font-display text-xl font-bold">
              {ej ? <>{nameOf(seats, ej, myId)} {ej === myId ? "are" : "is"} voted out…</> : "It's a tie! Nobody is voted out."}
            </p>
          )}
          {stage >= 2 && (ej ? (
            <span className={`ip-stamp rounded-xl border-[3px] border-ink px-3 py-1 font-display text-2xl font-bold ${caught ? "bg-berry text-white" : "bg-mintbg"}`}>
              {caught ? "The imposter!" : "Innocent!"}
            </span>
          ) : null)}
          {stage >= 2 && !caught && imp && (
            <p className="ip-in flex items-center gap-1.5 font-semibold text-ink-soft">
              The imposter was <Sprite sprite={imp.sprite} color={imp.color} size={22} /> <b className="text-ink">{nameOf(seats, imp.playerId, myId)}</b>
            </p>
          )}
          {stage >= 2 && caught && state.phase === "guess" && (
            <p className="ip-in font-semibold text-ink-soft">One last guess at the word…</p>
          )}
        </div>
        <button className="text-sm font-bold text-ink-soft underline" onClick={onClose}>Skip</button>
      </div>
    </div>
  );
}

// ---- table + clue list ------------------------------------------------------

function Table({ state, seats, myId, online, hideTruth }: { state: State; seats: Seat[]; myId: string; online: string[]; hideTruth: boolean }) {
  const speaker = speakerOf(state);
  // Behind the vote count, don't give the imposter away.
  const done = (state.phase === "done" || state.phase === "guess") && !hideTruth;
  return (
    <div className="card grid grid-cols-2 gap-1.5 p-2.5 sm:grid-cols-4 md:grid-cols-2 lg:grid-cols-3">
      {state.order.map((id) => {
        const s = seatOf(seats, id);
        if (!s) return null;
        const status =
          state.phase === "reveal" ? (state.seen.includes(id) ? "Ready" : "Peeking…")
          : state.phase === "vote" ? (id in state.votes ? "Voted" : "Thinking…")
          : state.phase === "clues" ? (id === speaker ? "Clue turn" : id === upNext(state) ? "Up next" : "")
          : done && id === state.imposter ? "Imposter" : "";
        const hot = id === speaker || (done && id === state.imposter);
        return (
          <div key={id}
            className={`flex items-center gap-1.5 rounded-xl border-[3px] px-1.5 py-1 ${hot ? "border-ink" : "border-transparent"}`}
            style={{ background: tint(s, hot ? 34 : 14) }}>
            <Sprite sprite={s.sprite} color={s.color} size={30} bounce={id === speaker}
              className={online.includes(id) ? "" : "opacity-40 grayscale"} />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate font-display text-sm font-semibold">{nameOf(seats, id, myId)}</span>
              <span className="h-4 truncate text-xs font-bold text-ink-soft">{status}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ClueList({ state, seats, myId }: { state: State; seats: Seat[]; myId: string }) {
  const rounds: Clue[][] = [];
  state.clues.forEach((c, i) => {
    const r = Math.floor(i / state.order.length);
    (rounds[r] ??= []).push(c);
  });
  return (
    <div className="card flex flex-col gap-2 p-3">
      <h3 className="font-display text-base font-bold">Clues</h3>
      {rounds.map((list, r) => (
        <div key={r} className="flex flex-col gap-1">
          {state.clueRounds > 1 && <span className="text-xs font-extrabold uppercase text-ink-soft">Round {r + 1}</span>}
          {list.map((c, i) => {
            const s = seatOf(seats, c.by);
            return (
              <div key={i} className="ip-in flex items-center gap-2 rounded-lg px-2 py-1" style={{ background: tint(s, 16) }}>
                {s && <Sprite sprite={s.sprite} color={s.color} size={22} />}
                <span className="w-20 shrink-0 truncate text-sm font-bold text-ink-soft">{nameOf(seats, c.by, myId)}</span>
                <span className="min-w-0 break-words font-display text-base font-semibold">
                  {c.skipped ? <i className="text-ink-soft">skipped</i> : c.text || <i className="text-ink-soft">said it out loud</i>}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function ImposterMask({ size = 48 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <path d="M6 18c0-6 8-9 18-9s18 3 18 9c0 10-6 20-18 20S6 28 6 18z" fill="#3d2c3e" />
      <path d="M12 20c2-3 7-3 9 0-2 3-7 3-9 0zM27 20c2-3 7-3 9 0-2 3-7 3-9 0z" fill="#fffdf8" />
      <path d="M18 30c4 2 8 2 12 0" stroke="#f25f7a" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}
