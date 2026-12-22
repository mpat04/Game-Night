"use client";

import { useEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import type { BoardProps, Seat } from "../types";
import { faceLabel, rankName, type Face } from "../shared/cards/deck";
import { CardBack, CardFace, CardHole, INK } from "../shared/cards/art";
import { isBot, tableSeats } from "../shared/cards/seats";
import { EventLog, SeatBox, Tag, goneSeats, useAfter } from "../shared/cards/Table";
import { useHiddenHands } from "../shared/cards/useHiddenHands";
import { CardMotion, useArrivals, useLater } from "../shared/cards/motion";
import { botChoice } from "./bots";
import { CARDS, LETTERS, chain, frontOf, isSet, spoonCount, type Ev, type Move, type State } from "./logic";

type Props = BoardProps<State, Move, Seat[]>;

/** For tap timing in event handlers. */
const clock = () => performance.now();

export function Board(props: Props) {
  return <SpoonsBoard key={props.roundKey} {...props} />;
}

/** On the dealer's device: every bot passes on its own clock and dives for a spoon when it notices. */
function useSpoonBots(state: State, deck: { faceOf: (id: number, s: State) => Face | null } | null, sendMove: (m: Move) => void) {
  const ref = useRef(state);
  useEffect(() => { ref.current = state; });
  const timers = useRef<{ pass: Record<number, number>; react: Record<number, number>; hand: number }>({ pass: {}, react: {}, hand: 0 });
  const has = !!deck && state.players.some(isBot);

  useEffect(() => {
    if (!has || !deck) return;
    const t = setInterval(() => {
      const s = ref.current;
      if (s.phase !== "play" && s.phase !== "settle") return;
      const now = Date.now();
      const tm = timers.current;
      if (tm.hand !== s.hand) { tm.hand = s.hand; tm.pass = {}; tm.react = {}; }
      const speed = s.botSpeed;
      for (const seat of chain(s)) {
        if (!isBot(s.players[seat]) || s.grabbed.includes(seat)) continue;
        // Somebody has a spoon: grab one once it has had time to notice. People get no alert, so bots are slow too.
        if (s.grabbed.length) {
          tm.react[seat] ??= now + speed * (1.2 + Math.random() * 2);
          if (now >= tm.react[seat]) { tm.react[seat] = now + 1500; sendMove({ t: "bot", seat, move: { t: "grab" } }); return; }
          continue;
        }
        const faces = s.hands[seat].map((id) => deck.faceOf(id, s));
        if (faces.some((f) => !f)) continue;
        if (isSet(faces) && s.checking === null) {
          tm.react[seat] ??= now + 300 + Math.random() * 500;
          if (now >= tm.react[seat]) { tm.react[seat] = now + 1500; sendMove({ t: "bot", seat, move: { t: "grab", faces: faces as Face[] } }); return; }
          continue;
        }
        const front = frontOf(s, seat);
        if (front === null) continue;
        // Like people, bots speed up when cards pile up in front of them.
        const pace = speed / (1 + (s.queues[seat]?.length ?? 0) / 3);
        tm.pass[seat] ??= now + pace * (0.6 + Math.random() * 0.8);
        if (now < tm.pass[seat]) continue;
        const ff = deck.faceOf(front, s);
        if (!ff) continue;
        const give = botChoice(s.hands[seat].map((id, i) => ({ id, face: faces[i]! })), { id: front, face: ff });
        tm.pass[seat] = now + pace * (0.6 + Math.random() * 0.8);
        sendMove({ t: "bot", seat, move: { t: "pass", front, give } });
        return; // one bot move per tick keeps the traffic gentle
      }
    }, 150);
    return () => clearInterval(t);
  }, [has, deck, sendMove]);
}

function SpoonsBoard({ state, seats: humanSeats, myId, mySeat, roundKey, moveCount, sendMove, sendSignal, onSignal, online }: Props) {
  const { faceOf, deck, broken, ready } = useHiddenHands({
    prefix: "spoons", state, cards: CARDS, myId, mySeat, roundKey,
    sendMove: sendMove as (m: unknown) => void, sendSignal, onSignal,
  });
  useSpoonBots(state, deck, sendMove);
  const seats = tableSeats(state.players, humanSeats);
  const [note, setNote] = useState<string | null>(null);

  const me = mySeat;
  const n = state.players.length;
  const c = chain(state);
  const isOnline = (seat: number) => online.includes(state.players[isBot(state.players[seat]) ? state.dealer : seat]);
  const name = (seat: number) => (seat === me ? "You" : seats[seat]?.nickname.replace(" (bot)", "") ?? "?");
  const live = state.phase === "play" || state.phase === "settle";
  const inHand = me !== null && c.includes(me);
  const dealerAway = !isOnline(state.dealer) && state.phase !== "over";
  const spoons = spoonCount(state);
  const haveSpoon = me !== null && state.grabbed.includes(me);

  // ---- dealer duties ----------------------------------------------------------------
  const dealerFace = (id: number) => (deck ? deck.faceOf(id, state) : null);
  const verifyMove = (): Move | null => {
    if (!deck || state.checking === null) return null;
    const faces = state.hands[state.checking].map(dealerFace);
    return isSet(faces) ? { t: "verify", seat: state.checking, ok: true, faces: faces as Face[] } : { t: "verify", seat: state.checking, ok: false };
  };
  useAfter(deck && state.checking !== null ? `verify:${moveCount}` : null, 0, () => { const m = verifyMove(); if (m) sendMove(m); });
  useAfter(deck && state.checking !== null ? `verify2:${moveCount}` : null, 2000, () => { const m = verifyMove(); if (m) sendMove(m); });
  const loser = deck && state.phase === "settle" ? c.find((p) => !state.grabbed.includes(p)) : undefined;
  useAfter(loser !== undefined ? `settle:${moveCount}` : null, 600, () => { if (loser !== undefined) sendMove({ t: "settle", loser }); });
  useAfter(loser !== undefined ? `settle2:${moveCount}` : null, 2600, () => { if (loser !== undefined) sendMove({ t: "settle", loser }); });
  useAfter(deck && state.phase === "between" ? `next:${state.hand}:${moveCount}` : null, 4500, () => sendMove({ t: "next" }));
  const dry = deck && state.phase === "play" && !state.draw.length && state.trash.length > 0;
  useAfter(dry ? `refill:${moveCount}` : null, 300, () => { if (dry) sendMove({ t: "refill", ids: state.trash }); });

  // The dealer's device has been gone a while: anyone still playing can deal afresh.
  const longGone = useLater(dealerAway && me !== null && state.alive[me] && me !== state.dealer ? `${state.dealer}:${state.deal}` : null, 8000);

  // ---- my cards ---------------------------------------------------------------------
  const myIds = me !== null ? state.hands[me] : [];
  const myFaces = myIds.map((id) => faceOf(id));
  const front = me !== null ? frontOf(state, me) : null;
  const frontFace = front !== null ? faceOf(front) : null;
  const waiting = me === null ? 0 : c[0] === me ? state.draw.length : state.queues[me]?.length ?? 0;
  const canPass = live && inHand && !haveSpoon && state.checking !== me && front !== null && !!frontFace && !dealerAway;
  const fourKind = isSet(myFaces);
  const arrival = useArrivals(myIds, state.deal);

  // A quick double-tap on a hand card would swap the card that just landed there straight back out.
  const justIn = useRef({ id: -1, at: 0 });
  const pass = (give: number) => {
    if (!canPass || front === null) return;
    if (give === justIn.current.id && clock() - justIn.current.at < 400) return;
    if (give !== front) justIn.current = { id: front, at: clock() };
    sendMove({ t: "pass", front, give });
  };
  const grab = () => {
    if (!inHand || haveSpoon || state.phase !== "play" || dealerAway) return;
    // A false reach costs a moment, so hammering the button doesn't replace watching the table.
    if (note) return;
    if (!state.grabbed.length) {
      if (!fourKind) { setNote("Not yet! You need four of a kind (or a spoon to go missing)."); return; }
      if (state.checking !== null) return;
      sendMove({ t: "grab", ...(deck ? { faces: myFaces as Face[] } : {}) });
      return;
    }
    sendMove({ t: "grab" });
  };
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 2200);
    return () => clearTimeout(t);
  }, [note]);

  // Laptop: Space passes, 1–4 swap, G grabs.
  const keyRef = useRef({ pass, grab, front, myIds });
  useEffect(() => { keyRef.current = { pass, grab, front, myIds }; });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = keyRef.current;
      if (e.key === " " && k.front !== null) { e.preventDefault(); k.pass(k.front); }
      else if (/^[1-4]$/.test(e.key) && k.myIds[+e.key - 1] !== undefined) k.pass(k.myIds[+e.key - 1]);
      else if (e.key === "g" || e.key === "G") k.grab();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);

  // ---- prompt -------------------------------------------------------------------------
  const prompt = (() => {
    if (broken) return "This browser can't keep cards secret here. Open Game Night over https.";
    if (state.phase === "over") return state.winner === me ? "You win Spoons!" : state.winner !== null ? `${name(state.winner)} wins Spoons!` : "Game over.";
    if (dealerAway) return `Waiting for ${name(state.dealer)}: their device holds the deck.`;
    if (state.phase === "setup") return me !== null && !ready ? "Shuffling and dealing…" : "Dealing…";
    if (state.phase === "between" && state.loser !== null) {
      const l = state.loser;
      const knocked = !state.alive[l];
      return `${name(l)} ${l === me ? "were" : "was"} left without a spoon${knocked ? (l === me ? " and are out" : " and is out") : ""}! Next hand coming up…`;
    }
    if (state.phase === "settle") return "All the spoons are gone…";
    if (me === null) return "Everyone is passing cards. Watch the spoons!";
    if (!inHand) return state.alive[me] ? "Waiting…" : "You're out. Watch the spoons!";
    if (haveSpoon) return "You've got a spoon. Phew!";
    if (state.checking === me) return "Grabbing…";
    if (fourKind) return "Four of a kind! Grab a spoon, quietly.";
    if (front === null) return c[0] === me ? "Waiting for the deck…" : "Waiting for a card from your left…";
    return "Keep a card by tapping one to swap it out, or pass the new card on.";
  })();

  // ---- layout -----------------------------------------------------------------------
  const order = me === null ? [...Array(n).keys()] : [...Array(n - 1).keys()].map((k) => (me + 1 + k) % n);
  const crowded = n > 4;
  const lettersOf = (seat: number) => state.mode === "letters" && state.letters[seat] > 0 ? LETTERS.slice(0, state.letters[seat]) : null;
  const tags = (seat: number) => (
    <>
      {seat === state.dealer && <Tag tone="sky">Dealer</Tag>}
      {isBot(state.players[seat]) && <Tag>Bot</Tag>}
      {lettersOf(seat) && <Tag tone="berry">{lettersOf(seat)}</Tag>}
      {state.out[seat] ? <Tag>Left</Tag> : !state.alive[seat] ? <Tag>Out</Tag> : !isOnline(seat) && <Tag>Offline</Tag>}
      {!live && state.grabbed.includes(seat) && <SpoonIcon small />}
    </>
  );
  // Grabs stay out of the log until the hand is over, so nobody is tipped off.
  const dealtAt = state.log.findLast((e) => e.k === "deal")?.n ?? 0;
  const quiet = (e: State["log"][number]) => live && e.n > dealtAt && (e.k === "first" || e.k === "grab" || e.k === "nope");
  // After the hand: who grabbed, in the order they did, then who missed out.
  const recap = live || state.phase === "setup" ? [] : state.log.filter((e) => e.n > dealtAt).flatMap((e) =>
    e.k === "first" ? [{ seat: e.by, rank: e.rank as string | null, lost: false }]
      : e.k === "grab" ? [{ seat: e.by, rank: null, lost: false }]
        : e.k === "lose" ? [{ seat: e.seat, rank: null, lost: true }] : []);
  const gone = live || state.phase === "setup" ? goneSeats(state.players, state.out, state.dealer, me, online, isBot) : [];

  return (
    <div className="flex flex-col gap-3">
      <CardMotion />
      <div className={`grid gap-1.5 sm:gap-2 ${crowded ? "grid-cols-3 sm:grid-cols-4" : order.length >= 3 ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-3"}`}>
        {order.map((seat) => (
          <SeatBox key={seat} seat={seats[seat]} name={name(seat)} turn={false} dim={!state.alive[seat]} tags={tags(seat)} compact={crowded}>
            {c.includes(seat) && live && (
              <div className="flex items-center gap-1 text-xs font-bold text-ink-soft">
                {/* Everyone always holds four, so on a phone the backs are just clutter. */}
                {state.hands[seat].length ? <span className="hidden sm:flex">{state.hands[seat].map((id, i) => <span key={id} className={i ? "-ml-5 sm:-ml-7" : ""}><CardBack size="xs" /></span>)}</span> : null}
                {/* Once a spoon is gone, a pile-up would point at whoever took it, so the counts go quiet. */}
                {!state.grabbed.length && (c[0] === seat ? 0 : state.queues[seat]?.length ?? 0) > 0 && <span>+{state.queues[seat].length} waiting</span>}
              </div>
            )}
          </SeatBox>
        ))}
      </div>

      <div className="card flex flex-col items-center gap-2 bg-butter/60 px-3 py-3 sm:gap-3 sm:py-4">
        <div className="flex flex-wrap items-center justify-center gap-2" aria-label={live ? `${spoons - state.grabbed.length} of ${spoons} spoons left` : "Spoons"}>
          {Array.from({ length: live ? spoons : Math.max(spoons, state.grabbed.length) }, (_, i) => {
            const holder = state.grabbed[i];
            return holder === undefined ? (
              <button
                key={`s${i}`}
                type="button"
                tabIndex={-1}
                aria-label="Grab this spoon"
                disabled={!inHand || !live || haveSpoon || dealerAway}
                onClick={grab}
                className="pop-in touch-manipulation rounded-xl px-1 transition-transform enabled:hover:-translate-y-1 enabled:active:scale-90 disabled:cursor-default"
              >
                <SpoonIcon />
              </button>
            ) : live ? (
              // Taken: just an empty gap. Who has it stays secret until the hand is over.
              <span key={`g${i}`} className="h-[52px] w-6" />
            ) : (
              <span key={`h${i}`} className="relative flex h-[52px] w-9 flex-col items-center justify-end" title={`${name(holder)} has it`}>
                <span className="cm-grab absolute left-1/2 top-0 -translate-x-1/2"><SpoonIcon small /></span>
                <span className="pop-in"><Sprite sprite={seats[holder].sprite} color={seats[holder].color} size={26} /></span>
              </span>
            );
          })}
        </div>
        <p className="min-h-[2.5rem] max-w-xl text-center font-display text-base font-semibold sm:text-lg" aria-live="polite">{note ?? prompt}</p>
        {recap.length > 0 && (
          <ol className="flex max-w-xl flex-wrap justify-center gap-1.5" aria-label="Who grabbed, in order">
            {recap.map((r, i) => (
              <li
                key={`${r.seat}:${i}`}
                className={`pop-in flex items-center gap-1 rounded-full border-2 border-ink py-0.5 pl-0.5 pr-2 text-sm font-bold ${r.lost ? "bg-berry text-white" : "bg-paper"}`}
                style={{ animationDelay: `${i * 140}ms` }}
              >
                <Sprite sprite={seats[r.seat].sprite} color={seats[r.seat].color} size={20} />
                {r.lost ? `${name(r.seat)}: no spoon` : `${i + 1}. ${name(r.seat)}${r.rank ? ` · four ${rankName(r.rank)}` : ""}`}
              </li>
            ))}
          </ol>
        )}
        {inHand && live && (
          <button
            className="btn btn-secondary touch-manipulation px-8 text-lg"
            disabled={haveSpoon || state.checking === me || !!note || dealerAway}
            onClick={grab}
          >
            {haveSpoon ? "Got one!" : "Grab a spoon"}
          </button>
        )}
        {longGone && (
          <button className="btn btn-primary btn-small" onClick={() => sendMove({ t: "takeover", from: state.dealer })}>Deal again without {name(state.dealer)}</button>
        )}
        {gone.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2">
            {gone.map((g) => <button key={g} className="btn btn-secondary btn-small" onClick={() => sendMove({ t: "drop", seat: g })}>Continue without {name(g)}</button>)}
          </div>
        )}
      </div>

      {me !== null && inHand && live && (
        <div className="card flex flex-col items-center gap-2 p-3">
          <div className="flex flex-wrap items-end justify-center gap-3 sm:gap-5">
            <div className="flex flex-col items-center gap-1">
              <span className="text-xs font-bold text-ink-soft">{c[0] === me ? "From the deck" : `From ${name(c[(c.indexOf(me) - 1 + c.length) % c.length])}`}</span>
              <div className="relative">
                {front === null ? <CardHole size="lg" /> : <div key={front} className="cm-from-left" role="img" aria-label={frontFace ? `Next card: ${faceLabel(frontFace)}` : "Next card"}>{frontFace ? <div className="cm-flip"><CardFace face={frontFace} size="lg" /></div> : <CardBack size="lg" />}</div>}
                {waiting > 1 && <span className="absolute -right-2 -top-2 rounded-full border-2 border-ink bg-paper px-1.5 text-xs font-extrabold tabular-nums">{c[0] === me ? waiting : `+${waiting - 1}`}</span>}
              </div>
              <button className="btn btn-primary btn-small touch-manipulation" disabled={!canPass} onClick={() => front !== null && pass(front)}>
                Pass it on →
              </button>
            </div>
            <div className="flex flex-col items-center gap-1">
              <span className="text-xs font-bold text-ink-soft">Your hand · tap one to swap it out</span>
              <div className="flex gap-1.5 sm:gap-2">
                {myIds.map((id, i) => {
                  const face = myFaces[i];
                  const a = arrival(id);
                  return (
                    <button
                      key={id}
                      style={a.style}
                      type="button"
                      disabled={!canPass}
                      onClick={() => pass(id)}
                      aria-label={face ? `Swap out ${faceLabel(face)}` : "Card"}
                      className={`relative touch-manipulation transition-transform duration-150 ${a.className} ${canPass ? "cursor-pointer hover:-translate-y-1.5 active:translate-y-0.5" : ""} ${fourKind ? "-translate-y-1.5" : ""}`}
                    >
                      {face ? <div className="cm-flip"><CardFace face={face} size="lg" /></div> : <CardBack size="lg" />}
                      <span className="absolute bottom-1 right-1.5 hidden text-[0.6rem] font-extrabold text-ink-soft sm:block">{i + 1}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <p className="hidden text-xs font-semibold text-ink-soft sm:block">Keys: Space passes · 1–4 swaps that card · G grabs a spoon</p>
        </div>
      )}

      {state.mode !== "one" && (
        <div className="flex flex-wrap justify-center gap-2 text-xs font-bold text-ink-soft">
          Hand {state.hand} · {state.mode === "knockout" ? "lose a hand and you're out" : `spell ${LETTERS} and you're out`}
          {me !== null && lettersOf(me) && <Tag tone="berry">You: {lettersOf(me)}</Tag>}
        </div>
      )}

      <EventLog lines={state.log.filter((e) => e.k !== "refill" && !quiet(e)).map((e) => ({ n: e.n, text: describe(e, name, state) }))} />
    </div>
  );
}

function SpoonIcon({ small = false }: { small?: boolean }) {
  const h = small ? 18 : 52;
  return (
    <svg viewBox="0 0 16 52" width={(h * 16) / 52} height={h} aria-hidden className="inline-block">
      <ellipse cx="8" cy="10" rx="6.5" ry="9" fill="#e9eef5" stroke={INK} strokeWidth="2" />
      <ellipse cx="6.5" cy="8" rx="2" ry="4" fill="#ffffff" opacity="0.8" />
      <rect x="6" y="18" width="4" height="32" rx="2" fill="#e9eef5" stroke={INK} strokeWidth="2" />
    </svg>
  );
}

function describe(e: Ev, name: (s: number) => string, s: State): string {
  switch (e.k) {
    case "deal": return e.hand === 1 ? "Cards are dealt. Pass!" : `Hand ${e.hand}: cards are dealt.`;
    case "first": return `${name(e.by)} had four ${rankName(e.rank)} and took a spoon!`;
    case "grab": return `${name(e.by)} grabbed a spoon.`;
    case "nope": return `${name(e.by)} reached for a spoon… false alarm.`;
    case "lose":
      if (s.mode === "letters") return `${name(e.seat)} missed out: ${LETTERS.slice(0, e.letters)}${e.out ? ". Out!" : ""}`;
      return `${name(e.seat)} missed out on a spoon${e.out && s.mode === "knockout" ? (name(e.seat) === "You" ? " and are out" : " and is out") : ""}.`;
    case "refill": return "The discards became a new deck.";
    case "drop": return `${name(e.seat)} left the game.`;
    case "redeal": return `${name(e.seat)} dealt the hand again.`;
  }
}
