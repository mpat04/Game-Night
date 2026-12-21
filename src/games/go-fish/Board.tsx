"use client";

import { useEffect, useRef, useState } from "react";
import type { BoardProps, Seat } from "../types";
import { rankName, rankOf, RANKS, SUITS } from "../shared/cards/deck";
import { CardBack, CardFace, CardHole } from "../shared/cards/art";
import { isBot, tableSeats } from "../shared/cards/seats";
import { EventLog, SeatBox, Tag, goneSeats, useAfter } from "../shared/cards/Table";
import { useHiddenHands } from "../shared/cards/useHiddenHands";
import { CardMotion, HandRow, useArrivals, useLater } from "../shared/cards/motion";
import { botAsk } from "./bots";
import { answerFor, bookCounts, booksIn, deckFaces, live, targets, type Ev, type Move, type State } from "./logic";

type Props = BoardProps<State, Move, Seat[]>;

const CARDS = deckFaces();

export function Board(props: Props) {
  return <FishBoard key={props.roundKey} {...props} />;
}

function FishBoard({ state, seats: humanSeats, myId, mySeat, roundKey, moveCount, sendMove, sendSignal, onSignal, online }: Props) {
  const { faceOf, deck, broken, ready } = useHiddenHands({
    prefix: "gofish", state, cards: CARDS, myId, mySeat, roundKey,
    sendMove: sendMove as (m: unknown) => void, sendSignal, onSignal,
  });
  const seats = tableSeats(state.players, humanSeats);
  const [rank, setRank] = useState<string | null>(null);

  const me = mySeat;
  const n = state.players.length;
  const isOnline = (seat: number) => online.includes(state.players[isBot(state.players[seat]) ? state.dealer : seat]);
  const name = (seat: number) => (seat === me ? "You" : seats[seat]?.nickname.replace(" (bot)", "") ?? "?");
  const play = state.phase === "play";
  const over = state.phase === "over";
  const myTurn = play && me !== null && state.turn === me && !state.pending;
  const amOut = me !== null && state.out[me];
  const dealerAway = !isOnline(state.dealer) && !over;
  const counts = bookCounts(state);

  // ---- dealer device: answer asks, lay down books, play the bots ---------------------
  const dealerFace = (id: number) => (deck ? deck.faceOf(id, state) : null);
  const books = deck && (play || state.phase === "setup") ? booksIn(state, dealerFace) : [];
  useAfter(deck && books.length ? `books:${moveCount}` : null, 400, () => {
    if (books.length) sendMove({ t: "books", sets: books });
  });
  useAfter(deck && books.length ? `books-retry:${moveCount}` : null, 2500, () => {
    if (books.length) sendMove({ t: "books", sets: books });
  });
  const answer = deck && state.pending ? answerFor(state, dealerFace) : null;
  useAfter(answer ? `answer:${moveCount}` : null, 700, () => { if (answer) sendMove(answer); });
  useAfter(answer ? `answer-retry:${moveCount}` : null, 3000, () => { if (answer) sendMove(answer); });
  const botToMove = deck && play && !state.pending && !books.length && isBot(state.players[state.turn]) && !state.out[state.turn];
  useAfter(botToMove ? `bot:${moveCount}` : null, 1100, () => {
    if (!botToMove) return;
    const m = botAsk(state, state.turn, dealerFace);
    if (m) sendMove({ t: "bot", seat: state.turn, move: m });
  }, 900);

  // The dealer's device has been gone a while: anyone still here can deal afresh.
  const longGone = useLater(dealerAway && me !== null && !amOut && me !== state.dealer ? `${state.dealer}:${state.deal}` : null, 8000);

  // ---- my hand ------------------------------------------------------------------
  const myCards = me !== null ? state.hands[me].map((id) => ({ id, face: faceOf(id) })) : [];
  const groups = RANKS.map((r) => ({ rank: r as string, cards: myCards.filter((c) => c.face && rankOf(c.face) === r) })).filter((g) => g.cards.length);
  const unknown = myCards.filter((c) => !c.face);
  const who = me !== null ? targets(state, me) : [];
  const canAsk = myTurn && !dealerAway && myCards.length > 0 && who.length > 0;
  const chosen = rank && groups.some((g) => g.rank === rank) ? rank : null;
  const arrival = useArrivals(myCards.map((c) => c.id), state.deal);

  const ask = (to: number, r: string) => { setRank(null); sendMove({ t: "ask", to, rank: r }); };
  const pickRank = (r: string) => {
    if (!canAsk) return;
    if (who.length === 1) ask(who[0], r);
    else setRank(r === chosen ? null : r);
  };

  // ---- prompt + buttons -------------------------------------------------------------
  const p = state.pending;
  const prompt = (() => {
    if (broken) return "This browser can't keep cards secret here. Open Game Night over https.";
    if (over) return "All done! Most books wins.";
    if (dealerAway) return `Waiting for ${name(state.dealer)}: their device holds the deck.`;
    if (state.phase === "setup") return me !== null && !ready ? "Shuffling and dealing…" : "Dealing…";
    if (p) return `${name(p.by)} ${p.by === me ? "ask" : "asks"} ${p.to === me ? "you" : name(p.to)}: "Got any ${rankName(p.rank)}?"`;
    if (!myTurn) return `${name(state.turn)}'s turn.`;
    if (!myCards.length) return "You're out of cards. Draw one from the pond.";
    if (!who.length) return state.draw.length ? "Nobody else has cards. Draw from the pond." : "Nobody else has cards.";
    if (chosen) return `Who do you ask for ${rankName(chosen)}?`;
    return who.length === 1 ? `Your turn: tap a rank to ask ${name(who[0])} for it.` : "Your turn: tap a rank you hold, then pick who to ask.";
  })();

  const buttons: React.ReactNode[] = [];
  if (myTurn && !dealerAway && (!myCards.length || !who.length) && state.draw.length) buttons.push(<button key="draw" className="btn btn-primary" onClick={() => sendMove({ t: "draw" })}>Draw a card</button>);
  if (chosen && canAsk) {
    for (const t of who) buttons.push(<button key={`ask-${t}`} className="btn btn-primary cm-bubble" onClick={() => ask(t, chosen)}>Ask {name(t)}</button>);
    buttons.push(<button key="cancel" className="btn btn-secondary btn-small" onClick={() => setRank(null)}>Cancel</button>);
  }
  if (longGone) buttons.push(<button key="takeover" className="btn btn-primary btn-small" onClick={() => sendMove({ t: "takeover", from: state.dealer })}>Deal again without {name(state.dealer)}</button>);
  for (const g of play || state.phase === "setup" ? goneSeats(state.players, state.out, state.dealer, me, online, isBot) : [])
    buttons.push(<button key={`drop-${g}`} className="btn btn-secondary btn-small" onClick={() => sendMove({ t: "drop", seat: g })}>Continue without {name(g)}</button>);

  // Laptop: 1–9 pick a rank, then 1–9 pick who to ask (Esc cancels); D draws.
  const keys = useRef({ groups, who, chosen, canAsk, pickRank, ask, drawOk: false });
  const drawOk = myTurn && !dealerAway && (!myCards.length || !who.length) && state.draw.length > 0;
  useEffect(() => { keys.current = { groups, who, chosen, canAsk, pickRank, ask, drawOk }; });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = keys.current;
      if (e.key === "Escape") setRank(null);
      else if (/^[1-9]$/.test(e.key)) {
        const i = Number(e.key) - 1;
        if (k.chosen && k.canAsk) { if (k.who[i] !== undefined) k.ask(k.who[i], k.chosen); }
        else if (k.groups[i]) k.pickRank(k.groups[i].rank);
      } else if (e.key.toLowerCase() === "d" && k.drawOk) sendMove({ t: "draw" });
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [sendMove]);

  const lastBook = state.books[state.books.length - 1];
  const lastBookFaces = lastBook ? Object.values(state.faces).filter((f) => rankOf(f) === lastBook.rank).slice(0, 4) : [];

  // ---- layout -----------------------------------------------------------------------
  const order = me === null ? [...Array(n).keys()] : [...Array(n - 1).keys()].map((k) => (me + 1 + k) % n);
  const crowded = n > 4;
  const bookChips = (seat: number) => {
    const mine = state.books.filter((b) => b.seat === seat);
    if (!mine.length) return null;
    return (
      <div className="flex flex-wrap gap-0.5">
        {mine.map((b) => <span key={b.rank} className="cm-book rounded-md border-2 border-ink bg-paper px-1 text-[0.65rem] font-extrabold">{b.rank}×4</span>)}
      </div>
    );
  };
  const askable = (seat: number) => !!chosen && canAsk && who.includes(seat);

  return (
    <div className="flex flex-col gap-3">
      <CardMotion />
      <div className={`grid gap-1.5 sm:gap-2 ${crowded ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3"}`}>
        {order.map((seat) => (
          <button
            key={seat}
            type="button"
            disabled={!askable(seat)}
            onClick={() => chosen && ask(seat, chosen)}
            className={`text-left ${askable(seat) ? "cursor-pointer rounded-2xl ring-[3px] ring-berry ring-offset-2" : "cursor-default"}`}
          >
            <SeatBox
              seat={seats[seat]}
              name={name(seat)}
              turn={play && state.turn === seat}
              dim={state.out[seat]}
              compact={crowded}
              count={state.hands[seat].length}
              tags={
                <>
                  {seat === state.dealer && <Tag tone="sky">Dealer</Tag>}
                  {isBot(state.players[seat]) && <Tag>Bot</Tag>}
                  {state.out[seat] ? <Tag>Out</Tag> : !isOnline(seat) && <Tag>Offline</Tag>}
                  <b className="ml-auto rounded-full border-2 border-ink bg-mintbg px-1.5 text-xs tabular-nums">{counts[seat]} {counts[seat] === 1 ? "book" : "books"}</b>
                </>
              }
            >
              {p && p.by === seat && (
                <span className="cm-bubble self-start rounded-xl rounded-bl-none border-2 border-ink bg-paper px-2 py-0.5 text-xs font-extrabold">
                  {p.to === me ? "You" : name(p.to)}, got any {rankName(p.rank)}?
                </span>
              )}
              {p && p.to === seat && <span className="cm-bubble self-start rounded-full border-2 border-ink bg-butter px-2 py-0.5 text-xs font-extrabold">Hmm…</span>}
              {bookChips(seat)}
            </SeatBox>
          </button>
        ))}
      </div>

      <div className="card flex flex-col items-center gap-3 bg-sky-soft/50 px-3 py-4">
        <div className="flex items-end justify-center gap-4">
          <div className="flex flex-col items-center gap-1">
            <div className="relative">
              {state.draw.length ? <CardBack size="md" /> : <CardHole size="md" />}
              {state.draw.length > 0 && <span key={state.draw.length} className="cm-bump absolute -right-1 -top-1 rounded-full border-2 border-ink bg-paper px-1.5 text-xs font-extrabold tabular-nums">{state.draw.length}</span>}
            </div>
            <span className="text-xs font-bold text-ink-soft">Pond</span>
          </div>
          <div className="flex flex-col items-center gap-1.5 font-display text-sm font-bold">
            {lastBook && lastBookFaces.length === 4 && (
              <div key={state.books.length} className="flex" title={`${name(lastBook.seat)}: book of ${rankName(lastBook.rank)}`}>
                {lastBookFaces.sort((a, b) => SUITS.indexOf(a.slice(-1) as never) - SUITS.indexOf(b.slice(-1) as never)).map((f, i) => (
                  <div key={f} className={`cm-book ${i ? "-ml-5 sm:-ml-6" : ""}`} style={{ animationDelay: `${i * 90}ms` }}><CardFace face={f} size="sm" /></div>
                ))}
              </div>
            )}
            <span className="rounded-full border-[3px] border-ink bg-paper px-3 py-1 tabular-nums">{state.books.length} / 13 books down</span>
            {lastBook && <span className="text-xs text-ink-soft">Last book: {name(lastBook.seat)}</span>}
          </div>
        </div>
        <p className="min-h-[2.5rem] max-w-xl text-center font-display text-base font-semibold sm:text-lg" aria-live="polite">{prompt}</p>
        {buttons.length > 0 && <div className="flex flex-wrap items-center justify-center gap-2">{buttons}</div>}
      </div>

      {me !== null && (
        <div className={`card flex flex-col items-center gap-2 p-3 ${amOut ? "opacity-60" : ""}`}>
          <div className="flex items-center gap-1.5 font-display font-semibold">
            Your hand <b className="rounded-full border-2 border-ink bg-paper px-1.5 text-xs tabular-nums">{myCards.length}</b>
            <b className="rounded-full border-2 border-ink bg-mintbg px-1.5 text-xs tabular-nums">{counts[me]} {counts[me] === 1 ? "book" : "books"}</b>
          </div>
          <HandRow perRow={7} phoneRow={4}>
            {groups.map((g, gi) => {
              const on = chosen === g.rank;
              return (
                <button
                  key={g.rank}
                  type="button"
                  disabled={!canAsk}
                  onClick={() => pickRank(g.rank)}
                  aria-label={`${g.cards.length} × ${rankName(g.rank, g.cards.length > 1)}`}
                  title={gi < 9 ? `Key ${gi + 1}` : undefined}
                  className={`relative flex touch-manipulation transition-transform duration-150 ${canAsk ? "cursor-pointer hover:-translate-y-1.5" : ""} ${on ? "-translate-y-3" : ""}`}
                >
                  {g.cards.map((c, i) => { const a = arrival(c.id); return <div key={c.id} className={`${i ? "-ml-12 sm:-ml-16" : ""} ${a.className}`} style={a.style}><div className="cm-flip"><CardFace face={c.face!} size="lg" /></div></div>; })}
                  {g.cards.length > 1 && <span className="absolute -right-1.5 -top-1.5 rounded-full border-2 border-ink bg-butter px-1.5 text-xs font-extrabold tabular-nums">×{g.cards.length}</span>}
                  {(canAsk || on) && <span className={`pointer-events-none absolute -inset-1 rounded-xl border-[3px] ${on ? "border-berry" : "border-dashed border-ink/60"}`} />}
                </button>
              );
            })}
            {unknown.map((c) => { const a = arrival(c.id); return <div key={c.id} className={a.className} style={a.style}><CardBack size="lg" /></div>; })}
          </HandRow>
          {canAsk && <p className="hidden text-xs font-semibold text-ink-soft sm:block">Keys: 1–9 pick a rank{who.length > 1 ? ", then 1–9 pick who to ask" : ""}</p>}
          {bookChips(me)}
        </div>
      )}

      {over && (
        <div className="card flex flex-col gap-1 p-3">
          <h3 className="font-display text-lg font-bold">Books</h3>
          {live(state).sort((a, b) => counts[b] - counts[a]).map((seat, i) => (
            <div key={seat} className="flex items-center gap-2 text-sm font-semibold">
              <span className="w-5 text-right tabular-nums">{i + 1}.</span>
              <span className="truncate">{name(seat)}</span>
              <span className="ml-auto text-xs text-ink-soft">{state.books.filter((b) => b.seat === seat).map((b) => rankName(b.rank)).join(" · ")}</span>
              <b className="tabular-nums">{counts[seat]}</b>
            </div>
          ))}
        </div>
      )}

      <EventLog lines={state.log.map((e) => ({ n: e.n, text: describe(e, name) }))} />
    </div>
  );
}

function describe(e: Ev, name: (s: number) => string): string {
  const who = "by" in e ? name(e.by) : "";
  switch (e.k) {
    case "ask": return `${who} asked ${name(e.to) === "You" ? "you" : name(e.to)} for ${rankName(e.rank)}.`;
    case "give": {
      const what = e.count > 1 ? `${["", "", "two", "three"][e.count] ?? e.count} ${rankName(e.rank)}` : `${/^(A|8)/.test(e.rank) ? "an" : "a"} ${rankName(e.rank, false)}`;
      return `${who} handed over ${what}. ${name(e.to)} ${name(e.to) === "You" ? "go" : "goes"} again!`;
    }
    case "fish": return e.wish ? `Go fish… ${who} fished the ${rankName(e.rank!, false)} ${who === "You" ? "you" : "they"} wished for! Again!` : `Go fish! ${who} drew from the pond.`;
    case "book": return `${who} laid down a book of ${rankName(e.rank)}!`;
    case "draw": return `${who} ran out and drew a card.`;
    case "empty": return `${who} is out of cards.`;
    case "drop": return `${name(e.seat)} left the game. Their cards went back in the pond.`;
    case "redeal": return `${name(e.seat)} dealt a fresh game.`;
  }
}
