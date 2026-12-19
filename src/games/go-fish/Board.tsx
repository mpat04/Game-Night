"use client";

import { useState } from "react";
import type { BoardProps, Seat } from "../types";
import { rankName, rankOf, RANKS } from "../shared/cards/deck";
import { CardBack, CardFace, CardHole } from "../shared/cards/art";
import { isBot, tableSeats } from "../shared/cards/seats";
import { EventLog, SeatBox, Tag, goneSeats, useAfter } from "../shared/cards/Table";
import { useHiddenHands } from "../shared/cards/useHiddenHands";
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

  // ---- my hand ------------------------------------------------------------------
  const myCards = me !== null ? state.hands[me].map((id) => ({ id, face: faceOf(id) })) : [];
  const groups = RANKS.map((r) => ({ rank: r as string, cards: myCards.filter((c) => c.face && rankOf(c.face) === r) })).filter((g) => g.cards.length);
  const unknown = myCards.filter((c) => !c.face);
  const who = me !== null ? targets(state, me) : [];
  const canAsk = myTurn && !dealerAway && myCards.length > 0 && who.length > 0;
  const chosen = rank && groups.some((g) => g.rank === rank) ? rank : null;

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
    for (const t of who) buttons.push(<button key={`ask-${t}`} className="btn btn-primary" onClick={() => ask(t, chosen)}>Ask {name(t)}</button>);
    buttons.push(<button key="cancel" className="btn btn-secondary btn-small" onClick={() => setRank(null)}>Cancel</button>);
  }
  for (const g of play || state.phase === "setup" ? goneSeats(state.players, state.out, state.dealer, me, online, isBot) : [])
    buttons.push(<button key={`drop-${g}`} className="btn btn-secondary btn-small" onClick={() => sendMove({ t: "drop", seat: g })}>Continue without {name(g)}</button>);

  // ---- layout -----------------------------------------------------------------------
  const order = me === null ? [...Array(n).keys()] : [...Array(n - 1).keys()].map((k) => (me + 1 + k) % n);
  const crowded = n > 4;
  const bookChips = (seat: number) => {
    const mine = state.books.filter((b) => b.seat === seat);
    if (!mine.length) return null;
    return (
      <div className="flex flex-wrap gap-0.5">
        {mine.map((b) => <span key={b.rank} className="rounded-md border-2 border-ink bg-paper px-1 text-[0.65rem] font-extrabold">{b.rank}×4</span>)}
      </div>
    );
  };
  const askable = (seat: number) => !!chosen && canAsk && who.includes(seat);

  return (
    <div className="flex flex-col gap-3">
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
              {state.draw.length > 0 && <span className="absolute -right-1 -top-1 rounded-full border-2 border-ink bg-paper px-1.5 text-xs font-extrabold tabular-nums">{state.draw.length}</span>}
            </div>
            <span className="text-xs font-bold text-ink-soft">Pond</span>
          </div>
          <div className="flex flex-col items-center gap-1 pb-5 font-display text-sm font-bold">
            <span className="rounded-full border-[3px] border-ink bg-paper px-3 py-1 tabular-nums">{state.books.length} / 13 books down</span>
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
          <div className="flex max-w-full flex-wrap justify-center gap-2 sm:gap-3">
            {groups.map((g) => {
              const on = chosen === g.rank;
              return (
                <button
                  key={g.rank}
                  type="button"
                  disabled={!canAsk}
                  onClick={() => pickRank(g.rank)}
                  aria-label={`${g.cards.length} × ${rankName(g.rank, g.cards.length > 1)}`}
                  className={`relative flex transition-transform duration-150 ${canAsk ? "cursor-pointer hover:-translate-y-1.5" : ""} ${on ? "-translate-y-2.5" : ""}`}
                >
                  {g.cards.map((c, i) => <div key={c.id} className={i ? "-ml-12 sm:-ml-16" : ""}><CardFace face={c.face!} size="lg" /></div>)}
                  {(canAsk || on) && <span className={`pointer-events-none absolute -inset-1 rounded-xl border-[3px] ${on ? "border-berry" : "border-dashed border-ink/60"}`} />}
                </button>
              );
            })}
            {unknown.map((c) => <CardBack key={c.id} size="lg" />)}
          </div>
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
    case "give": return `${who} handed over ${e.count} ${rankName(e.rank, e.count > 1)}. ${name(e.to)} ${name(e.to) === "You" ? "go" : "goes"} again!`;
    case "fish": return e.wish ? `Go fish… ${who} fished the ${rankName(e.rank!, false)} they wished for! Again!` : `Go fish! ${who} drew from the pond.`;
    case "book": return `${who} laid down a book of ${rankName(e.rank)}!`;
    case "draw": return `${who} ran out and drew a card.`;
    case "empty": return `${who} is out of cards.`;
    case "drop": return `${name(e.seat)} left the game. Their cards went back in the pond.`;
  }
}
