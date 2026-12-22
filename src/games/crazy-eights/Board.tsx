"use client";

import { useEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import type { BoardProps, Seat } from "../types";
import { faceLabel, rankOf, SUIT_NAME, SUIT_SYMBOL, SUITS, type Face } from "../shared/cards/deck";
import { CardBack, CardFace, CardHole } from "../shared/cards/art";
import { isBot, tableSeats } from "../shared/cards/seats";
import { EventLog, SeatBox, Tag, goneSeats, useAfter } from "../shared/cards/Table";
import { useHiddenHands } from "../shared/cards/useHiddenHands";
import { CardMotion, HandRow, useArrivals, useLater } from "../shared/cards/motion";
import { botCatch, botTurn } from "./bots";
import { canPlay, deckFaces, topOf, type Ev, type Move, type State } from "./logic";

type Props = BoardProps<State, Move, Seat[]>;

export function Board(props: Props) {
  return <EightsBoard key={props.roundKey} {...props} />;
}

function EightsBoard({ state, seats: humanSeats, myId, mySeat, roundKey, moveCount, sendMove, sendSignal, onSignal, online }: Props) {
  const { faceOf, deck, broken, ready } = useHiddenHands({
    prefix: "eights", state, cards: deckFaces(state), myId, mySeat, roundKey,
    sendMove: sendMove as (m: unknown) => void, sendSignal, onSignal,
  });
  const seats = tableSeats(state.players, humanSeats);
  const [choosing, setChoosing] = useState<number | null>(null);

  const me = mySeat;
  const n = state.players.length;
  const isOnline = (seat: number) => online.includes(state.players[isBot(state.players[seat]) ? state.dealer : seat]);
  const name = (seat: number) => (seat === me ? "You" : seats[seat]?.nickname.replace(" (bot)", "") ?? "?");
  const play = state.phase === "play";
  const over = state.phase === "over";
  const myTurn = play && me !== null && state.turn === me && !state.pending;
  const amOut = me !== null && state.out[me];
  const dealerAway = !isOnline(state.dealer) && !over;
  const top = topOf(state);
  const topFace = state.faces[top];
  const canDraw = state.draw.length > 0 || state.discard.length > 1;

  // ---- dealer device: reveal played cards, play for the bots ------------------------
  const pending = state.pending;
  useAfter(deck && pending ? `${moveCount}` : null, 0, () => {
    if (!deck || !state.pending) return;
    const f = deck.faceOf(state.pending.id, state);
    if (f) sendMove({ t: "reveal", id: state.pending.id, face: f });
  });
  // Retry a reveal that didn't land.
  useAfter(deck && pending ? `retry:${moveCount}` : null, 2500, () => {
    if (!deck || !state.pending) return;
    const f = deck.faceOf(state.pending.id, state);
    if (f) sendMove({ t: "reveal", id: state.pending.id, face: f });
  });

  // After the game the dealer shows everyone what was left in each hand (moves are closed by then, so it's a signal).
  const [endFaces, setEndFaces] = useState<Record<number, Face>>({});
  const live = useRef({ state, deck });
  useEffect(() => { live.current = { state, deck }; });
  const dealerId = state.players[state.dealer];
  useEffect(() => {
    if (!over) return;
    const off = onSignal((from, raw) => {
      const m = raw as { t?: string; deal?: number; faces?: Record<number, Face> };
      if (from === dealerId && m?.t === "end" && m.deal === live.current.state.deal && m.faces && typeof m.faces === "object") setEndFaces(m.faces);
    });
    if (!deck) return off;
    const faces: Record<number, Face> = {};
    const tell = () => {
      const { state: s, deck: d } = live.current;
      if (!d) return;
      for (const id of s.hands.flat()) { const f = d.faceOf(id, s); if (f) faces[id] = f; }
      setEndFaces({ ...faces });
      sendSignal({ t: "end", deal: s.deal, faces });
    };
    let k = 0;
    const first = setTimeout(tell, 250);
    const again = setInterval(() => { if (++k <= 8) tell(); }, 3000);
    return () => { off(); clearTimeout(first); clearInterval(again); };
  }, [over, deck, dealerId, onSignal, sendSignal]);

  const botToMove = play && !state.pending && isBot(state.players[state.turn]) && !state.out[state.turn];
  useAfter(deck && botToMove ? `bot:${moveCount}` : null, 1100, () => {
    if (!deck || !botToMove) return;
    const seat = state.turn;
    const m = botTurn(state, seat, (id) => deck.faceOf(id, state));
    if (m) sendMove({ t: "bot", seat, move: m });
  }, 700);
  // Bots catch a forgotten "Last card!", and say it themselves if they forgot on their turn.
  const catchable = deck && play ? botCatch(state) : null;
  const botForgot = deck && play && state.rules.lastCard ? state.players.findIndex((id, i) => isBot(id) && !state.out[i] && !state.called[i] && state.hands[i].length === 1) : -1;
  useAfter(catchable ? `catch:${moveCount}` : null, 2200, () => {
    if (catchable && Math.random() < 0.7) sendMove({ t: "bot", seat: catchable.seat, move: catchable.move });
  }, 2000);
  useAfter(botForgot >= 0 ? `say:${moveCount}` : null, 1500, () => {
    if (botForgot >= 0) sendMove({ t: "bot", seat: botForgot, move: { t: "last" } });
  }, 1500);

  // The dealer's device has been gone a while: anyone still here can deal afresh.
  const longGone = useLater(dealerAway && me !== null && !amOut && me !== state.dealer ? `${state.dealer}:${state.deal}` : null, 8000);

  // ---- my hand ------------------------------------------------------------------
  const myHand = me !== null ? state.hands[me].map((id) => ({ id, face: faceOf(id) })) : [];
  const sorted = [...myHand].sort((a, b) => sortKey(a.face) - sortKey(b.face));
  const restricted = state.rules.draw === "one" && state.drew !== null;
  const playable = (id: number, face: Face | null) =>
    myTurn && !dealerAway && !!face && !!topFace && canPlay(state, face) && (!restricted || id === state.drew);
  const anyPlayable = myHand.some((c) => playable(c.id, c.face));
  const arrival = useArrivals(myHand.map((c) => c.id), state.deal);

  const tapCard = (id: number, face: Face | null) => {
    if (!playable(id, face)) return;
    if (rankOf(face!) === "8") { setChoosing(id); return; }
    sendMove({ t: "play", id, ...(deck ? { face: face! } : {}) });
  };
  const chooseSuit = (suit: string) => {
    if (choosing === null) return;
    const face = faceOf(choosing);
    sendMove({ t: "play", id: choosing, suit, ...(deck && face ? { face } : {}) });
    setChoosing(null);
  };

  // ---- prompt + buttons ----------------------------------------------------------------
  const prompt = (() => {
    if (broken) return "This browser can't keep cards secret here. Open Game Night over https.";
    if (over) return state.winner === me ? "You played your last card!" : `${name(state.winner!)} played their last card.`;
    if (dealerAway) return `Waiting for ${name(state.dealer)}: their device holds the deck.`;
    if (state.phase === "setup") return me !== null && !ready ? "Shuffling and dealing…" : "Dealing…";
    if (state.pending?.kind === "play") return `${name(state.pending.seat)} is playing a card…`;
    if (!myTurn) {
      if (amOut) return `${name(state.turn)}'s turn.`;
      return `${name(state.turn)}'s turn.${state.owe && state.turn !== me ? ` They owe ${state.owe} cards unless they ${state.rules.stack ? "stack a 2" : "can't"}.` : ""}`;
    }
    if (choosing !== null) return "Crazy eight! Pick the suit everyone must follow.";
    if (state.owe > 0) return state.rules.stack && anyPlayable ? `Draw ${state.owe}, or stack a 2 to pass it on.` : `You have to draw ${state.owe}.`;
    if (restricted) return anyPlayable ? "You drew a playable card. Play it, or pass." : "No luck. Pass.";
    if (state.drew !== null && state.rules.draw === "until") return anyPlayable ? "Now you can play." : canDraw ? "Still nothing. Keep drawing." : "The deck is empty. Pass.";
    if (!anyPlayable) return "Nothing to play. Draw a card.";
    const rank = topFace ? rankOf(topFace) : null;
    const suitText = state.suit ? SUIT_NAME[state.suit].toLowerCase() : "";
    if (!rank || rank === "8") return `Your turn: play ${suitText || "a card"} or an 8.`;
    return `Your turn: play ${suitText} or ${rank === "A" ? "an" : "a"} ${rank}, or an 8.`;
  })();

  const buttons: React.ReactNode[] = [];
  const drawOk = myTurn && !dealerAway && choosing === null && (state.owe > 0 || (canDraw && (state.drew === null || state.rules.draw === "until")));
  if (myTurn && !dealerAway && choosing === null) {
    if (state.owe > 0) buttons.push(<button key="owe" className="btn btn-primary" onClick={() => sendMove({ t: "draw" })}>Draw {state.owe}</button>);
    else {
      if (drawOk) buttons.push(<button key="draw" className={`btn ${anyPlayable ? "btn-secondary" : "btn-primary"}`} onClick={() => sendMove({ t: "draw" })}>Draw</button>);
      const passOk = (state.drew !== null && (state.rules.draw === "one" || !canDraw)) || !canDraw;
      if (passOk) buttons.push(<button key="pass" className="btn btn-secondary" onClick={() => sendMove({ t: "pass" })}>Pass</button>);
    }
  }
  if (choosing !== null) buttons.push(<button key="cancel" className="btn btn-secondary btn-small" onClick={() => setChoosing(null)}>Cancel</button>);
  const myCount = me !== null ? state.hands[me].length : 0;
  if (play && state.rules.lastCard && me !== null && !amOut && !state.called[me] && (myCount === 1 || (myCount === 2 && myTurn))) {
    buttons.push(<button key="last" className="btn btn-mint cm-nudge" onClick={() => sendMove({ t: "last" })}>Last card!</button>);
  }
  if (play && state.rules.lastCard && me !== null && !amOut) {
    state.players.forEach((_, i) => {
      if (i !== me && !state.out[i] && !state.called[i] && state.hands[i].length === 1)
        buttons.push(<button key={`catch-${i}`} className="btn btn-primary btn-small cm-nudge" onClick={() => sendMove({ t: "catch", seat: i })}>Catch {name(i)}! (+2)</button>);
    });
  }
  if (longGone) buttons.push(<button key="takeover" className="btn btn-primary btn-small" onClick={() => sendMove({ t: "takeover", from: state.dealer })}>Deal again without {name(state.dealer)}</button>);
  for (const g of play || state.phase === "setup" ? goneSeats(state.players, state.out, state.dealer, me, online, isBot) : [])
    buttons.push(<button key={`drop-${g}`} className="btn btn-secondary btn-small" onClick={() => sendMove({ t: "drop", seat: g })}>Continue without {name(g)}</button>);

  // Laptop: 1–9 / 0 play the n-th card, D draws, P passes, L says "Last card!"; S/H/D/C pick a suit.
  const keys = useRef({ sorted, tapCard, chooseSuit, choosing, drawOk, buttons: { pass: false, last: false } });
  const passOk = myTurn && !dealerAway && choosing === null && state.owe === 0 && ((state.drew !== null && (state.rules.draw === "one" || !canDraw)) || !canDraw);
  const lastOk = play && state.rules.lastCard && me !== null && !amOut && !state.called[me] && (myCount === 1 || (myCount === 2 && myTurn));
  useEffect(() => { keys.current = { sorted, tapCard, chooseSuit, choosing, drawOk, buttons: { pass: passOk, last: lastOk } }; });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = keys.current;
      const key = e.key.toLowerCase();
      if (k.choosing !== null) {
        const suit = { s: "S", h: "H", d: "D", c: "C", "1": "S", "2": "H", "3": "D", "4": "C" }[key];
        if (suit) k.chooseSuit(suit);
        return;
      }
      if (/^[0-9]$/.test(key)) {
        const c = k.sorted[key === "0" ? 9 : Number(key) - 1];
        if (c) k.tapCard(c.id, c.face);
      } else if (key === "d" && k.drawOk) sendMove({ t: "draw" });
      else if (key === "p" && k.buttons.pass) sendMove({ t: "pass" });
      else if (key === "l" && k.buttons.last) sendMove({ t: "last" });
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [sendMove]);

  // ---- layout ---------------------------------------------------------------------
  const lastPlay = [...state.log].reverse().find((e) => e.k === "play" || e.k === "start");
  const pileAnim = !lastPlay || lastPlay.k === "start" ? "cm-flip" : lastPlay.by === me ? "cm-from-me" : "cm-from-them";
  const order = me === null ? [...Array(n).keys()] : [...Array(n - 1).keys()].map((k) => (me + 1 + k) % n);
  const crowded = n > 4;
  const tags = (seat: number) => (
    <>
      {seat === state.dealer && <Tag tone="sky">Dealer</Tag>}
      {isBot(state.players[seat]) && <Tag>Bot</Tag>}
      {state.called[seat] && state.hands[seat].length === 1 && <Tag tone="berry">Last card!</Tag>}
      {state.out[seat] ? <Tag>Out</Tag> : !isOnline(seat) && <Tag>Offline</Tag>}
      {over && state.winner === seat && <Tag tone="mint">Winner</Tag>}
    </>
  );

  // A short "what just happened" line on the table (the full log sits below the hand).
  const recapKey = state.log.length ? state.log[state.log.length - 1].n : 0;
  const recapLine = play && state.log.length ? recap(state.log, name, state) : null;
  const waitingOn = play && !dealerAway && state.turn !== me ? state.turn : null;

  return (
    <div className="flex flex-col gap-3">
      <CardMotion />
      <div className={`grid gap-1.5 sm:gap-2 ${crowded ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3"}`}>
        {order.map((seat) => (
          <SeatBox key={seat} seat={seats[seat]} name={name(seat)} turn={play && state.turn === seat} dim={state.out[seat]} tags={tags(seat)} count={state.hands[seat].length} compact={crowded}>
            {over && state.hands[seat].length > 0 && (
              <div className="flex flex-wrap gap-0.5">{state.hands[seat].map((id) => { const f = state.faces[id] ?? endFaces[id]; return f ? <div key={id} className="cm-flip"><CardFace face={f} size="xs" /></div> : null; })}</div>
            )}
          </SeatBox>
        ))}
      </div>

      <div className="card flex flex-col items-center gap-3 bg-mintbg/60 px-3 py-4">
        <div className="flex items-end justify-center gap-4 sm:gap-6">
          <div className="flex flex-col items-center gap-1">
            <button type="button" aria-label="Draw pile" disabled={!drawOk} onClick={() => sendMove({ t: "draw" })} className="relative disabled:cursor-default">
              {state.draw.length ? <CardBack size="md" /> : <CardHole size="md" />}
              {state.draw.length > 1 && <span className="absolute -right-1 -top-1 rounded-full border-2 border-ink bg-paper px-1.5 text-xs font-extrabold tabular-nums">{state.draw.length}</span>}
            </button>
            <span className="text-xs font-bold text-ink-soft">Deck</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            {topFace ? <div key={top} className={pileAnim}><CardFace face={topFace} size="md" /></div> : <CardBack size="md" />}
            <span className="text-xs font-bold text-ink-soft">Pile</span>
          </div>
          <div className="flex flex-col items-center gap-1.5 pb-5">
            {state.suit && (
              <span className={`grid h-11 w-11 place-items-center rounded-full border-[3px] border-ink bg-paper text-2xl ${state.suit === "H" || state.suit === "D" ? "text-berry" : ""}`} title={`Follow ${SUIT_NAME[state.suit]}`}>
                {SUIT_SYMBOL[state.suit]}
              </span>
            )}
            {n > 2 && <span className="text-xs font-extrabold text-ink-soft">{state.dir === 1 ? "↻ clockwise" : "↺ reversed"}</span>}
            {state.owe > 0 && <Tag tone="berry">+{state.owe} waiting</Tag>}
          </div>
        </div>
        {recapLine && (
          <p key={recapKey} className="toast-in max-w-xl rounded-full bg-paper/80 px-3 py-0.5 text-center text-sm font-semibold text-ink-soft">{recapLine}</p>
        )}
        <p className="flex min-h-[2.5rem] max-w-xl items-center justify-center gap-1.5 text-center font-display text-base font-semibold sm:text-lg" aria-live="polite">
          {waitingOn !== null && <Sprite sprite={seats[waitingOn].sprite} color={seats[waitingOn].color} size={24} bounce className="shrink-0" />}
          <span>{prompt}</span>
        </p>
        {choosing !== null && (
          <div className="flex gap-2">
            {SUITS.map((s) => (
              <button key={s} className={`btn btn-secondary text-2xl ${s === "H" || s === "D" ? "text-berry" : ""}`} onClick={() => chooseSuit(s)} aria-label={SUIT_NAME[s]}>{SUIT_SYMBOL[s]}</button>
            ))}
          </div>
        )}
        {buttons.length > 0 && <div className="flex flex-wrap items-center justify-center gap-2">{buttons}</div>}
      </div>

      {me !== null && (
        <div className={`card flex flex-col items-center gap-2 p-3 ${amOut ? "opacity-60" : ""}`}>
          <div className="flex items-center gap-1.5 font-display font-semibold">
            Your hand <b className="rounded-full border-2 border-ink bg-paper px-1.5 text-xs tabular-nums">{myCount}</b>
            {state.called[me] && myCount === 1 && <Tag tone="berry">Last card!</Tag>}
          </div>
          <HandRow>
            {sorted.map(({ id, face }, i) => {
              const ok = playable(id, face);
              const isNew = id === state.drew;
              const a = arrival(id);
              const size = sorted.length > 7 ? "md" : "lg";
              return (
                <div key={id} className={a.className} style={a.style}>
                  <button
                    type="button"
                    disabled={!ok}
                    onClick={() => tapCard(id, face)}
                    aria-label={face ? faceLabel(face) : "Card"}
                    title={i < 10 ? `Key ${(i + 1) % 10}` : undefined}
                    className={`relative block touch-manipulation transition-transform duration-150 ${ok ? "cursor-pointer -translate-y-2 hover:-translate-y-3.5 active:-translate-y-1" : myTurn && face ? "opacity-60" : ""} ${choosing === id ? "-translate-y-4" : ""}`}
                  >
                    {face ? <div key="f" className="cm-flip"><CardFace face={face} size={size} /></div> : <CardBack size={size} />}
                    {ok && <span className="pointer-events-none absolute -inset-1 rounded-xl border-[3px] border-dashed border-ink/60" />}
                    {isNew && <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full border-2 border-ink bg-butter px-1.5 text-[0.6rem] font-extrabold">NEW</span>}
                  </button>
                </div>
              );
            })}
          </HandRow>
          {myTurn && <p className="hidden text-xs font-semibold text-ink-soft sm:block">Keys: 1–9 play a card · D draws · P passes · L says &quot;Last card!&quot;</p>}
        </div>
      )}

      <EventLog lines={state.log.map((e) => ({ n: e.n, text: describe(e, name, state) }))} />
    </div>
  );
}

function sortKey(face: Face | null) {
  if (!face) return 999;
  const order = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const suit = SUITS.indexOf(face.slice(-1) as (typeof SUITS)[number]);
  return suit * 20 + order.indexOf(rankOf(face));
}

/** The latest event, joined with the one before it when they belong together ("Pip drew, then played 5♥"). */
function recap(log: State["log"], name: (s: number) => string, s: State): string | null {
  const e = log[log.length - 1];
  const prev = log[log.length - 2];
  if (e.k === "start") return null;
  const linked = prev && prev.n === e.n - 1;
  if (linked && (e.k === "skip" || e.k === "reverse") && prev.k === "play") return `${describe(prev, name, s)} ${describe(e, name, s)}`;
  if (linked && e.k === "play" && prev.k === "draw" && !prev.forced && prev.by === e.by) return `${name(e.by)} drew, then ${describe(e, name, s).slice(name(e.by).length + 1)}`;
  return describe(e, name, s);
}

function describe(e: Ev, name: (s: number) => string, s: State): string {
  const who = "by" in e ? name(e.by) : "";
  switch (e.k) {
    case "start": return `First card: ${faceLabel(e.face)}.`;
    case "play": {
      const r = rankOf(e.face);
      const extra = e.suit ? ` and called ${SUIT_NAME[e.suit]}` : s.rules.actions && r === "2" ? `. Next player draws ${s.owe || 2} or stacks` : "";
      return `${who} played ${faceLabel(e.face)}${extra}.`;
    }
    case "nope": return `${who} couldn't play ${faceLabel(e.face)}.`;
    case "draw": return e.forced ? `${who} drew ${e.count} card${e.count === 1 ? "" : "s"} from the 2s.` : `${who} drew a card.`;
    case "pass": return `${who} passed.`;
    case "skip": return `${name(e.seat)} ${name(e.seat) === "You" ? "are" : "is"} skipped!`;
    case "reverse": return "Direction reversed!";
    case "last": return `${who}: "Last card!"`;
    case "caught": return `${who} caught ${name(e.seat)} without saying "Last card!" (+2).`;
    case "drop": return `${name(e.seat)} left the game.`;
    case "reshuffle": return "The pile was shuffled into a new deck.";
    case "redeal": return `${name(e.seat)} dealt a fresh game.`;
  }
}
