"use client";

import { useEffect, useRef, useState } from "react";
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
@media (prefers-reduced-motion: reduce) { .ip-shake,.ip-in { animation: none; } }
`;

const seatOf = (seats: Seat[], id: string) => seats.find((s) => s.playerId === id);
const nameOf = (seats: Seat[], id: string, myId: string) => (id === myId ? "You" : seatOf(seats, id)?.nickname ?? "Someone");
const tint = (seat: Seat | undefined, pct: number) =>
  seat ? `color-mix(in srgb, ${getColor(seat.color).hex} ${pct}%, var(--color-paper))` : undefined;

export function Board({ state, seats, myId, mySeat, sendMove, online, roundKey }: Props) {
  const playing = mySeat !== null;
  const speaker = speakerOf(state);
  const referee = refereeOf(seats, online);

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
        {state.phase === "done" ? (
          <Reveal state={state} seats={seats} myId={myId} />
        ) : playing ? (
          <SecretCard key={roundKey} state={state} myId={myId} />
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
        {state.phase === "guess" && (
          <GuessPanel state={state} seats={seats} myId={myId} online={online}
            onGuess={(word) => sendMove({ type: "guess", word })} />
        )}
      </div>

      <div className="flex flex-col gap-3">
        <Table state={state} seats={seats} myId={myId} online={online} />
        {(state.clueMode === "typed" || state.clues.some((c) => c.skipped)) && state.clues.length > 0 && (
          <ClueList state={state} seats={seats} myId={myId} />
        )}
      </div>
    </div>
  );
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

function SecretCard({ state, myId }: { state: State; myId: string }) {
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

  return (
    <button
      type="button"
      {...hold}
      aria-label="Hold to see your secret"
      className="card relative flex min-h-[150px] w-full touch-none select-none flex-col items-center justify-center gap-1 p-4 text-center sm:min-h-[180px]"
      style={{ background: open ? (secret.imposter ? "#ffd6dc" : "#d8f5e9") : "#efe3f7", WebkitTouchCallout: "none" }}
    >
      {open ? (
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
      ) : (
        <>
          <span className="text-4xl" aria-hidden>🤫</span>
          <span className="font-display text-xl font-bold">Hold to see your secret</span>
          <span className="text-sm font-semibold text-ink-soft">Keep your screen hidden from the others</span>
        </>
      )}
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
  const [text, setText] = useState("");
  const [err, setErr] = useState<{ msg: string; n: number } | null>(null);
  const own = secretFor(state, myId).word ?? "";

  const submit = () => {
    const problem = clueProblem(text, own);
    if (problem) return setErr((e) => ({ msg: problem, n: (e?.n ?? 0) + 1 }));
    onClue(text.trim());
  };

  return (
    <div className="card flex flex-col gap-2.5 p-4" style={{ background: tint(seat, mine ? 30 : 16) }}>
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
        <p className="flex items-center gap-2 font-display text-lg font-semibold">
          {seat && <Sprite sprite={seat.sprite} color={seat.color} size={34} bounce />}
          {seat?.nickname ?? "Someone"} is {state.clueMode === "typed" ? "typing" : "saying"} a clue…
          {!online.includes(speaker) && <span className="text-sm text-ink-soft">(left, skipping soon)</span>}
        </p>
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
  return (
    <div className="card flex flex-col gap-2.5 p-4" style={{ background: "color-mix(in srgb, #ffb238 16%, var(--color-paper))" }}>
      <p className="font-display text-lg font-semibold">
        {playing ? (mine ? "Vote in. You can still change it." : "Who's the imposter? Talk it over, then vote.") : "Everyone is voting…"}
      </p>
      {playing && (
        <div className="grid grid-cols-2 gap-2">
          {seats.filter((s) => s.playerId !== myId).map((s) => (
            <button key={s.playerId}
              className={`btn btn-small justify-start ${mine === s.playerId ? "btn-primary" : "btn-secondary"}`}
              style={mine === s.playerId ? undefined : { background: tint(s, 22) }}
              aria-pressed={mine === s.playerId}
              onClick={() => onVote(s.playerId)}>
              <Sprite sprite={s.sprite} color={s.color} size={26} />
              <span className="truncate">{s.nickname}</span>
            </button>
          ))}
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
            <span key={id} className="rounded-full border-2 border-ink px-2 py-0.5" style={{ background: tint(seatOf(seats, id), 30) }}>
              {nameOf(seats, id, myId)}: {n} vote{n === 1 ? "" : "s"}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- table + clue list ------------------------------------------------------

function Table({ state, seats, myId, online }: { state: State; seats: Seat[]; myId: string; online: string[] }) {
  const speaker = speakerOf(state);
  const done = state.phase === "done";
  return (
    <div className="card grid grid-cols-2 gap-1.5 p-2.5 sm:grid-cols-4 md:grid-cols-2 lg:grid-cols-4">
      {state.order.map((id) => {
        const s = seatOf(seats, id);
        if (!s) return null;
        const status =
          state.phase === "reveal" ? (state.seen.includes(id) ? "Ready" : "Peeking…")
          : state.phase === "vote" ? (id in state.votes ? "Voted" : "Thinking…")
          : state.phase === "clues" ? (id === speaker ? "Clue turn" : "")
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
