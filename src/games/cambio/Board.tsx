"use client";

import { useEffect, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor } from "@/lib/colors";
import type { BoardProps, Seat } from "../types";
import { faceLabel, POWER_TEXT, valueOf, type Face } from "./cards";
import { CardBack, CardFace, CardHole, type CardSize } from "./art";
import { botSeat, cardsIn, handTotal, isBot, standings, targetable, topOf, type Ev, type Move, type State } from "./logic";
import { useBots } from "./useBots";
import { useSecrets } from "./useSecrets";

type Props = BoardProps<State, Move, Seat[]>;

/** How long a peeked card stays face-up on your screen. */
const PEEK_MS = 4000;

export function Board(props: Props) {
  return <CambioBoard key={props.roundKey} {...props} />;
}

function CambioBoard({ state, seats: humanSeats, myId, mySeat, roundKey, moveCount, sendMove, sendSignal, onSignal, online }: Props) {
  const { known, broken, ready: keyReady, deck } = useSecrets({ state, myId, mySeat, roundKey, moveCount, sendMove: sendMove as (m: unknown) => void, sendSignal, onSignal });
  useBots({ state, deck, roundKey, moveCount, sendMove });
  // Seats in game order: the humans the framework seated, then any computer players.
  const taken = humanSeats.map((h) => h.color);
  const seats = state.players.map((id) => humanSeats.find((h) => h.playerId === id) ?? botSeat(id, taken));
  const [stickMode, setStickMode] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [flashN, setFlashN] = useState(0);

  const me = mySeat;
  const n = state.players.length;
  const isOnline = (seat: number) => online.includes(state.players[isBot(state.players[seat]) ? state.dealer : seat]);
  const name = (seat: number) => (seat === me ? "You" : seats[seat]?.nickname.replace(" (bot)", "") ?? "?");
  const top = topOf(state);
  const topFace = top !== null ? state.faces[top] : undefined;
  const play = state.phase === "play";
  const myTurn = play && me !== null && state.turn === me;
  const amOut = me !== null && state.out[me];
  const busy = !!state.pending || !!state.give;
  const canStick = play && me !== null && !amOut && state.caller !== me && !busy && !!topFace;
  const giving = state.give && state.give.by === me ? state.give : null;
  const dealerSeat = state.dealer;
  const dealerAway = !isOnline(dealerSeat) && state.phase !== "over";
  const over = state.phase === "over";

  // Re-render while a private peek is showing, so it flips back on time.
  const latestPeek = Math.max(0, ...Object.values(known).map((k) => k.at));
  useEffect(() => {
    const left = latestPeek + PEEK_MS - Date.now();
    if (left <= 0) return;
    const t = setTimeout(() => setNow(Date.now()), left + 30);
    return () => clearTimeout(t);
  }, [latestPeek]);
  useEffect(() => { queueMicrotask(() => setNow(Date.now())); }, [latestPeek, moveCount]);

  // Briefly highlight the cards the latest event touched.
  const last = state.log[state.log.length - 1];
  useEffect(() => {
    if (!last) return;
    queueMicrotask(() => setFlashN(last.n));
    const t = setTimeout(() => setFlashN(0), 2200);
    return () => clearTimeout(t);
  }, [last]);
  const flashed = new Set<string>();
  if (last && flashN === last.n) for (const [seat, slot] of touched(last)) flashed.add(`${seat}:${slot}`);

  // Leave stick mode when it no longer makes sense.
  useEffect(() => { if (!canStick && stickMode) queueMicrotask(() => setStickMode(false)); }, [canStick, stickMode]);

  /** The face this device may show for a card, if any. */
  const faceFor = (id: number, seat: number | null): Face | null => {
    if (over && state.faces[id]) return state.faces[id];
    const k = known[id];
    if (!k || !(state.grants[myId] ?? []).includes(id)) return null;
    if (state.phase === "setup") return k.face;
    if (id === state.drawn && myTurn) return k.face;
    if (myTurn && state.step === "decide") return k.face;
    if (seat !== null && now - k.at < PEEK_MS) return k.face;
    return null;
  };

  // ---- what tapping a card does ----------------------------------------------
  const action = (seat: number, slot: number): (() => void) | null => {
    const id = state.hands[seat][slot];
    if (id == null || me === null || amOut) return null;
    if (giving) return seat === me ? () => sendMove({ t: "give", slot }) : null;
    if (stickMode && canStick) {
      if (!targetable(state, seat) || (seat !== me && !state.rules.stickOthers)) return null;
      return () => { setStickMode(false); sendMove({ t: "stick", seat, slot }); };
    }
    if (busy || !myTurn) return null;
    if (state.step === "drawn" && seat === me) return () => sendMove({ t: "swap", slot });
    if (state.step === "power" && state.power) {
      const k = state.power.kind;
      if (seat !== me && !targetable(state, seat)) return null;
      if (k === "peek" && seat !== me) return null;
      if (k === "spy" && seat === me) return null;
      return () => sendMove({ t: "pick", seat, slot });
    }
    return null;
  };

  const picked = new Set((state.power?.picks ?? []).map((p) => `${p.seat}:${p.slot}`));

  const renderHand = (seat: number, size: CardSize) => (
    <div className={`grid grid-cols-2 ${size === "sm" || size === "xs" ? "gap-1" : "gap-2 sm:gap-3"}`}>
      {state.hands[seat].map((id, slot) => {
        if (id === null) return <CardHole key={slot} size={size} />;
        const face = faceFor(id, seat);
        const act = action(seat, slot);
        const isPicked = picked.has(`${seat}:${slot}`);
        const flash = flashed.has(`${seat}:${slot}`);
        return (
          <button
            key={slot}
            type="button"
            disabled={!act}
            onClick={act ?? undefined}
            aria-label={`${name(seat)}: card ${slot + 1}${face ? `, ${faceLabel(face)}` : ""}`}
            className={`relative block transition-transform duration-150 ${act ? "cursor-pointer hover:-translate-y-1" : "cursor-default"} ${isPicked ? "-translate-y-1.5" : ""}`}
          >
            {face ? <div className="pop-in"><CardFace face={face} size={size} /></div> : <CardBack size={size} />}
            {(act || isPicked || flash) && (
              <span
                className={`pointer-events-none absolute -inset-1 rounded-xl border-[3px] ${isPicked ? "border-berry" : flash ? "border-sky-500" : stickMode ? "border-berry/70 border-dashed" : "border-ink/60 border-dashed"}`}
              />
            )}
          </button>
        );
      })}
    </div>
  );

  // ---- seats -------------------------------------------------------------------
  const crowded = n > 4;
  const order = me === null ? [...Array(n).keys()] : [...Array(n - 1).keys()].map((k) => (me + 1 + k) % n);

  const seatBadge = (seat: number) => {
    const tags: string[] = [];
    if (seat === dealerSeat) tags.push("Dealer");
    if (isBot(state.players[seat])) tags.push("Bot");
    if (state.caller === seat) tags.push("Cambio!");
    if (state.out[seat]) tags.push("Out");
    else if (!isOnline(seat)) tags.push("Offline");
    if (state.phase === "setup" && state.ready[seat]) tags.push("Ready");
    return tags;
  };

  const seatHeader = (seat: number, big = false) => {
    const s = seats[seat];
    const turn = (play && state.turn === seat) || (state.give?.by === seat);
    const total = over ? handTotal(state, seat) : null;
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Sprite sprite={s.sprite} color={s.color} size={big ? 30 : 22} bounce={turn} className={state.out[seat] || !isOnline(seat) ? "opacity-40 grayscale" : ""} />
        <span className={`truncate font-display font-semibold ${big ? "text-base" : "text-sm"}`}>{name(seat)}</span>
        {seatBadge(seat).map((t) => (
          <span key={t} className={`rounded-full border-2 border-ink px-1.5 text-[0.65rem] font-extrabold ${t === "Cambio!" ? "bg-berry text-white" : t === "Dealer" ? "bg-sky-soft" : "bg-butter"}`}>{t}</span>
        ))}
        {total !== null && !state.out[seat] && <b className="ml-auto rounded-full border-2 border-ink bg-mintbg px-1.5 text-xs tabular-nums">{total} pts</b>}
      </div>
    );
  };

  const seatBox = (seat: number) => {
    const hex = getColor(seats[seat].color).hex;
    const turn = (play && state.turn === seat) || state.give?.by === seat;
    return (
      <div
        key={seat}
        className={`flex min-w-0 flex-col gap-1.5 rounded-2xl border-[3px] ${crowded ? "p-1.5" : "p-2"} ${turn ? "border-ink shadow-[0_3px_0_var(--color-ink)]" : "border-line"} ${state.out[seat] ? "opacity-50" : ""}`}
        style={{ background: `color-mix(in srgb, ${hex} ${turn ? 26 : 12}%, var(--color-paper))` }}
      >
        {seatHeader(seat)}
        <div className="flex justify-center">{renderHand(seat, crowded ? "xs" : "sm")}</div>
      </div>
    );
  };

  // ---- the middle of the table ----------------------------------------------
  const holder = play && state.drawn !== null ? state.turn : null;
  const drawnFace = state.drawn !== null ? (state.drawnFrom === "discard" ? state.faces[state.drawn] : faceFor(state.drawn, null)) : null;

  const takeAllowed = myTurn && state.step === "start" && !busy && state.rules.takeDiscard && !!topFace && cardsIn(state.hands[me!]).length > 0;
  const pile = (
    <div className="flex items-end justify-center gap-3 sm:gap-5">
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          disabled={!(myTurn && state.step === "start" && !busy)}
          onClick={() => sendMove({ t: "draw" })}
          className="relative disabled:cursor-default"
          aria-label="Draw pile"
        >
          {state.draw.length ? <CardBack size="md" /> : <CardHole size="md" />}
          {state.draw.length > 1 && <span className="absolute -right-1 -top-1 rounded-full border-2 border-ink bg-paper px-1.5 text-xs font-extrabold tabular-nums">{state.draw.length}</span>}
        </button>
        <span className="text-xs font-bold text-ink-soft">Deck</span>
      </div>
      <div className="flex flex-col items-center gap-1">
        <button type="button" disabled={!takeAllowed} onClick={() => sendMove({ t: "take" })} aria-label="Discard pile" className="relative disabled:cursor-default">
          {top === null ? <CardHole size="md" /> : topFace ? <div key={top} className="pop-in"><CardFace face={topFace} size="md" /></div> : <CardBack size="md" />}
        </button>
        <span className="text-xs font-bold text-ink-soft">Discard</span>
      </div>
      {holder !== null && (
        <div className="flex flex-col items-center gap-1">
          <div className="-rotate-3">{drawnFace ? <div className="pop-in"><CardFace face={drawnFace} size="md" /></div> : <CardBack size="md" />}</div>
          <span className="max-w-[6rem] truncate text-xs font-bold text-ink-soft">{holder === me ? "Your card" : `${name(holder)}'s card`}</span>
        </div>
      )}
    </div>
  );

  // ---- prompt + buttons -----------------------------------------------------------
  const prompt = (() => {
    if (broken) return "This browser can't keep cards secret here. Open Game Night over https.";
    if (over) return "Round over. Every card is face up.";
    if (state.phase === "final") return "Revealing every hand…";
    if (dealerAway) return `Waiting for ${name(dealerSeat)}: their device holds the deck.`;
    if (state.phase === "setup") {
      if (me === null || amOut) return "Everyone is memorising their two near cards…";
      if (!keyReady) return "Shuffling and dealing…";
      if (state.ready[me]) return "Waiting for everyone to memorise their cards…";
      return "Memorise your two near cards, then press Ready. They'll flip face-down.";
    }
    if (giving) return `Match! Now give ${name(giving.to)} one of your cards: tap it.`;
    if (state.give) return `${name(state.give.by)} is choosing a card to give ${name(state.give.to)}…`;
    if (state.pending?.kind === "stick") return `${name(state.pending.by)} is sticking a card…`;
    if (stickMode) return `Tap a card you think is ${topFace ? withArticle(topFace) : "a match"}. Wrong guess = penalty card.`;
    if (!myTurn) {
      const who = name(state.turn);
      const finalNote = state.caller !== null ? ` Last turns: ${name(state.caller)} called Cambio.` : "";
      if (state.step === "power" && state.power) return `${who}: ${POWER_TEXT[state.power.kind].toLowerCase()}.${finalNote}`;
      return `${who}'s turn.${finalNote}`;
    }
    const finalNote = state.caller !== null ? ` (Your last turn: ${name(state.caller)} called Cambio.)` : "";
    if (state.step === "start") return `Your turn: draw a card${state.caller === null ? " or call Cambio" : ""}.${finalNote}`;
    if (state.step === "drawn") {
      if (state.drawnFrom === "discard") return "Tap one of your cards to swap it for this one.";
      return "Tap one of your cards to swap it in, or discard the drawn card.";
    }
    if (state.step === "power" && state.power) {
      const k = state.power.kind;
      if (k === "peek") return "Power: tap one of your cards to peek at it.";
      if (k === "spy") return "Power: tap someone else's card to spy on it.";
      const half = state.power.picks.length === 1;
      if (k === "blind") return half ? "Now tap a card on the other side to swap them, unseen." : "Power: blind swap. Tap one of your cards and one of theirs.";
      return half ? "Now tap a card on the other side to look at both." : "Power: tap one of your cards and one of theirs to look at both.";
    }
    if (state.step === "decide") return "You've seen both. Swap them?";
    return "";
  })();

  const buttons: React.ReactNode[] = [];
  if (state.phase === "setup" && me !== null && !amOut && !state.ready[me]) {
    buttons.push(<button key="ready" className="btn btn-primary" disabled={!keyReady || dealerAway} onClick={() => sendMove({ t: "ready" })}>Ready</button>);
  }
  if (myTurn && !busy && !dealerAway) {
    if (state.step === "start") {
      buttons.push(<button key="draw" className="btn btn-primary" onClick={() => sendMove({ t: "draw" })}>Draw</button>);
      if (takeAllowed) buttons.push(<button key="take" className="btn btn-secondary" onClick={() => sendMove({ t: "take" })}>Take {faceLabel(topFace!)}</button>);
      if (state.caller === null) buttons.push(<button key="cambio" className="btn btn-mint" onClick={() => sendMove({ t: "cambio" })}>Call Cambio!</button>);
    }
    if (state.step === "drawn" && (state.drawnFrom === "deck" || cardsIn(state.hands[me!]).length === 0)) {
      buttons.push(<button key="discard" className="btn btn-secondary" onClick={() => sendMove({ t: "discard" })}>Discard it</button>);
    }
    if (state.step === "decide") {
      buttons.push(<button key="yes" className="btn btn-primary" onClick={() => sendMove({ t: "decide", swap: true })}>Swap them</button>);
      buttons.push(<button key="no" className="btn btn-secondary" onClick={() => sendMove({ t: "decide", swap: false })}>Keep as is</button>);
    }
    if (state.step === "power") buttons.push(<button key="skip" className="btn btn-secondary btn-small" onClick={() => sendMove({ t: "skip" })}>Skip power</button>);
  }
  if (canStick && !dealerAway) {
    buttons.push(
      <button key="stick" className={`btn btn-small ${stickMode ? "btn-primary" : "btn-secondary"}`} onClick={() => setStickMode((m) => !m)} aria-pressed={stickMode}>
        {stickMode ? "Cancel stick" : `Stick ${withArticle(topFace!)}`}
      </button>,
    );
  }
  // Someone vanished: anyone still here can carry on without them (not the dealer: they hold the deck).
  const gone = (state.phase === "setup" || play) && me !== null && !amOut
    ? state.players.map((_, i) => i).filter((i) => i !== me && i !== dealerSeat && !state.out[i] && !isOnline(i))
    : [];
  for (const g of gone) buttons.push(<button key={`drop-${g}`} className="btn btn-secondary btn-small" onClick={() => sendMove({ t: "drop", seat: g })}>Continue without {name(g)}</button>);

  const ranked = over ? standings(state) : [];

  return (
    <div className="flex flex-col gap-3">
      {/* Other players */}
      <div className={`grid gap-1.5 sm:gap-2 ${crowded ? "grid-cols-3 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"}`}>{order.map(seatBox)}</div>

      {/* Table */}
      <div className="card flex flex-col items-center gap-3 bg-mintbg/60 px-3 py-4">
        {pile}
        <p className="min-h-[2.5rem] max-w-xl text-center font-display text-base font-semibold sm:text-lg" aria-live="polite">{prompt}</p>
        {buttons.length > 0 && <div className="flex flex-wrap items-center justify-center gap-2">{buttons}</div>}
      </div>

      {/* Me */}
      {me !== null && (
        <div className={`card flex flex-col items-center gap-2 p-3 ${amOut ? "opacity-60" : ""}`}>
          <div className="w-full max-w-xs">{seatHeader(me, true)}</div>
          {renderHand(me, "lg")}
          {!over && <p className="text-xs font-semibold text-ink-soft">Top row: far cards · Bottom row: the two you peeked at the start</p>}
        </div>
      )}

      {over && ranked.length > 0 && (
        <div className="card flex flex-col gap-1 p-3">
          <h3 className="font-display text-lg font-bold">Final count</h3>
          {ranked.map((r, i) => (
            <div key={r.seat} className="flex items-center gap-2 text-sm font-semibold">
              <span className="w-5 text-right tabular-nums">{i + 1}.</span>
              <span className="truncate">{name(r.seat)}</span>
              {state.caller === r.seat && <span className="rounded-full border-2 border-ink bg-berry px-1.5 text-[0.65rem] font-extrabold text-white">Called</span>}
              <span className="ml-auto text-xs text-ink-soft">{cardsIn(state.hands[r.seat]).map((id) => `${faceLabel(state.faces[id])} (${valueOf(state.faces[id], state.rules.redKing)})`).join(" · ")}</span>
              <b className="tabular-nums">{r.total}</b>
            </div>
          ))}
        </div>
      )}

      {/* What happened */}
      {state.log.length > 0 && (
        <ol className="flex flex-col-reverse gap-0.5 text-center text-sm font-semibold text-ink-soft">
          {state.log.slice(-4).map((e, i, arr) => (
            <li key={e.n} className={i === arr.length - 1 ? "toast-in text-ink" : ""}>{describe(e, name)}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Which [seat, slot]s an event touched, to flash them. */
function touched(e: Ev): [number, number][] {
  switch (e.k) {
    case "swap": return [[e.by, e.slot]];
    case "power": return e.picks.map((p) => [p.seat, p.slot]);
    case "stick": return [[e.seat, e.slot]];
    default: return [];
  }
}

function describe(e: Ev, name: (s: number) => string): string {
  const who = "by" in e ? name(e.by) : "";
  const their = (seat: number) => (name(seat) === "You" ? "your" : `${name(seat)}'s`);
  switch (e.k) {
    case "draw": return e.from === "deck" ? `${who} drew a card.` : `${who} took ${faceLabel(e.face!)} from the discards.`;
    case "swap": return `${who} swapped a card into slot ${e.slot + 1}.`;
    case "discard": return `${faceLabel(e.face)} hit the discard pile.`;
    case "power":
      if (e.power === "peek") return `${who} peeked at one of ${their(e.by)} cards.`;
      if (e.power === "spy") return `${who} spied on one of ${their(e.picks[0].seat)} cards.`;
      if (e.power === "blind") return `${who} blind-swapped cards with ${name(e.picks.find((p) => p.seat !== e.by)?.seat ?? e.by)}.`;
      return `${who} looked at two cards and ${e.swapped ? "swapped them" : "kept them"}.`;
    case "skip": return `${who} skipped the power.`;
    case "stick":
      return e.ok
        ? `${who} stuck ${faceLabel(e.face)} from ${their(e.seat)} hand. Match!`
        : `${who} tried ${faceLabel(e.face)} from ${their(e.seat)} hand. No match${e.penalty ? ", +1 penalty card" : ""}.`;
    case "give": return `${who} gave ${name(e.to)} a card.`;
    case "cambio": return e.auto ? `${who} ran out of cards: Cambio!` : `${who} called Cambio! Everyone else gets one last turn.`;
    case "drop": return `${name(e.seat)} left the round.`;
    case "reshuffle": return "The discards were shuffled into a new deck.";
    case "final": return e.why === "deck" ? "The deck ran out. Count them up!" : e.why === "alone" ? "Not enough players left. Count them up!" : "Final turns done. Count them up!";
  }
}

/** "a 7", "an 8", "an A", "a Joker". */
function withArticle(face: Face) {
  const r = faceLabel(face).replace(/[♠♥♦♣]/, "");
  return /^(A|8)/.test(r) ? `an ${r}` : `a ${r}`;
}
