"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor } from "@/lib/colors";
import type { BoardProps, Seat } from "../types";
import { faceLabel, POWER_TEXT, valueOf, type Face } from "./cards";
import { CardBack, CardFace, CardHole, type CardSize } from "./art";
import { botSeat, cardsIn, handTotal, HAND, isBot, standings, targetable, topOf, type Ev, type Move, type State } from "./logic";
import { useBots } from "./useBots";
import { useLater } from "../shared/cards/motion";
import { useSecrets } from "./useSecrets";

type Props = BoardProps<State, Move, Seat[]>;

/** How long a peeked card stays face-up on your screen. */
const PEEK_MS = 4000;
/** How long the "Call Cambio" button waits for the confirming second tap. */
const CONFIRM_MS = 3500;

export function Board(props: Props) {
  return <CambioBoard key={props.roundKey} {...props} />;
}

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function CambioBoard({ state, seats: humanSeats, myId, mySeat, roundKey, moveCount, sendMove, sendSignal, onSignal, online }: Props) {
  const { known, broken, ready: keyReady, deck } = useSecrets({ state, myId, mySeat, roundKey, moveCount, sendMove: sendMove as (m: unknown) => void, sendSignal, onSignal });
  useBots({ state, deck, roundKey, moveCount, sendMove });
  // Seats in game order: the humans the framework seated, then any computer players.
  const taken = humanSeats.map((h) => h.color);
  const seats = state.players.map((id) => humanSeats.find((h) => h.playerId === id) ?? botSeat(id, taken));
  const [stickMode, setStickMode] = useState(false);
  const [armed, setArmed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [flashN, setFlashN] = useState(0);
  /** The card I just swapped in stays face-up while it slides into place (I saw it anyway). */
  const [placed, setPlaced] = useState<{ id: number; face: Face } | null>(null);
  useEffect(() => {
    if (!placed) return;
    const t = setTimeout(() => setPlaced(null), 1100);
    return () => clearTimeout(t);
  }, [placed]);
  const rootRef = useRef<HTMLDivElement>(null);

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
  // The dealer's device has been gone a while: anyone still in can shuffle a fresh deck and deal again.
  const longGone = useLater(dealerAway && me !== null && !amOut && me !== dealerSeat ? `${dealerSeat}:${state.deal ?? 0}` : null, 8000);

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

  // "Call Cambio" needs a second tap; the first one only arms it for a moment.
  const cambioOk = myTurn && state.step === "start" && !busy && !dealerAway && state.caller === null;
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), CONFIRM_MS);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => { if (!cambioOk && armed) queueMicrotask(() => setArmed(false)); }, [cambioOk, armed]);
  // A quick double-tap shouldn't sail through the confirmation.
  const armedAt = useRef(0);
  const tapCambio = () => {
    if (!armed) { armedAt.current = Date.now(); setArmed(true); }
    else if (Date.now() - armedAt.current > 450) { setArmed(false); sendMove({ t: "cambio" }); }
  };

  /** The face this device may show for a card, if any. */
  const faceFor = (id: number, seat: number | null): Face | null => {
    if (over && state.faces[id]) return state.faces[id];
    if (placed?.id === id && seat === me && !over) return placed.face;
    const k = known[id];
    if (!k || !(state.grants[myId] ?? []).includes(id)) return null;
    if (state.phase === "setup") return k.face;
    if (id === state.drawn && myTurn) return k.face;
    if (myTurn && state.step === "decide") return k.face;
    if (seat !== null && now - k.at < PEEK_MS) return k.face;
    return null;
  };
  /** When a timed peek of this card ends (for the little countdown bar), or null. */
  const peekEnds = (id: number): number | null => {
    if (over || state.phase === "setup" || (myTurn && state.step === "decide")) return null;
    const k = known[id];
    if (!k || !(state.grants[myId] ?? []).includes(id) || id === state.drawn) return null;
    return now - k.at < PEEK_MS ? k.at + PEEK_MS : null;
  };

  // ---- what tapping a card does ----------------------------------------------
  const action = (seat: number, slot: number): (() => void) | null => {
    const id = state.hands[seat][slot];
    if (id == null || me === null || amOut || dealerAway) return null;
    if (giving) return seat === me ? () => sendMove({ t: "give", slot }) : null;
    if (stickMode && canStick) {
      if (!targetable(state, seat) || (seat !== me && !state.rules.stickOthers)) return null;
      return () => { setStickMode(false); sendMove({ t: "stick", seat, slot }); };
    }
    if (busy || !myTurn) return null;
    if (state.step === "drawn" && seat === me) return () => {
      if (state.drawn !== null && drawnFace) setPlaced({ id: state.drawn, face: drawnFace });
      sendMove({ t: "swap", slot });
    };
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
  const pickWant = myTurn && state.step === "power" ? state.power?.kind : null;

  const cardButton = (seat: number, slot: number, id: number, size: CardSize, order: number) => {
    const face = faceFor(id, seat);
    const act = action(seat, slot);
    const isPicked = picked.has(`${seat}:${slot}`);
    const flash = flashed.has(`${seat}:${slot}`);
    const ends = face ? peekEnds(id) : null;
    const mine = seat === me;
    return (
      <button
        key={slot}
        type="button"
        disabled={!act}
        onClick={act ?? undefined}
        data-cid={id}
        data-cslot={`${seat}:${slot}`}
        aria-label={`${name(seat)}: card ${slot + 1}${face ? `, ${faceLabel(face)}` : ""}`}
        style={state.phase === "setup" ? { animationDelay: `${(slot * n + seat) * 45}ms` } : undefined}
        className={`relative block rounded-xl transition-[translate] duration-150 ${state.phase === "setup" ? "cb-deal" : ""} ${act ? "cb-tappable cursor-pointer hover:-translate-y-1 focus-visible:-translate-y-1" : "cursor-default"} ${isPicked ? "-translate-y-1.5" : ""}`}
      >
        <FlipCard face={face} size={size} delay={over ? Math.min(order * 45, 1600) : 0} />
        {ends !== null && <span key={ends} className="cb-peekbar pointer-events-none absolute inset-x-1 bottom-1 h-1 rounded-full bg-berry" style={{ animationDuration: `${Math.max(0, ends - now)}ms` }} />}
        {(act || isPicked || flash) && (
          <span
            className={`pointer-events-none absolute -inset-1 rounded-xl border-[3px] ${isPicked ? "border-berry" : flash ? "border-sky-500" : stickMode ? "border-berry/70 border-dashed" : "border-ink/60 border-dashed"}`}
          />
        )}
        {act && mine && size === "lg" && slot < 9 && (
          <kbd aria-hidden className="cb-kbd pointer-events-none absolute -left-1.5 -top-1.5 rounded-md border-2 border-ink bg-paper px-1 text-[0.65rem] font-extrabold leading-tight">{slot + 1}</kbd>
        )}
        {isPicked && pickWant && pickWant !== "peek" && pickWant !== "spy" && (
          <span className="pointer-events-none absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border-2 border-ink bg-berry px-1 text-[0.6rem] font-extrabold text-white">picked</span>
        )}
      </button>
    );
  };

  /**
   * The starting four sit in a 2×2 block (far row on top, near row below).
   * Penalty cards line up beside it (wrapping underneath when there's no room); empty penalty spots are dropped.
   */
  const renderHand = (seat: number, base: CardSize) => {
    const hand = state.hands[seat];
    const count = cardsIn(hand).length;
    const size: CardSize = base === "lg" ? (count > 8 ? "sm" : count > 5 ? "md" : "lg") : base === "sm" && count > 6 ? "xs" : base;
    const gap = size === "sm" || size === "xs" ? "gap-1" : "gap-2 sm:gap-3";
    const extras = hand.map((id, slot) => ({ id, slot })).slice(HAND).filter((c): c is { id: number; slot: number } => c.id !== null);
    let order = seat * 6;
    return (
      <div className={`flex min-w-0 max-w-full flex-wrap items-start justify-center ${gap}`}>
        <div className={`grid grid-cols-2 ${gap}`}>
          {hand.slice(0, HAND).map((id, slot) => (id === null ? <CardHole key={slot} size={size} /> : cardButton(seat, slot, id, size, order++)))}
        </div>
        {extras.length > 0 && (
          <div className={`flex max-w-full flex-wrap justify-center ${gap}`} aria-label="Penalty cards">
            {extras.map(({ id, slot }) => cardButton(seat, slot, id, size, order++))}
          </div>
        )}
      </div>
    );
  };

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

  const best = over ? Math.min(...standings(state).map((r) => r.total)) : null;
  const isTurn = (seat: number) => (play && state.turn === seat && !state.give) || state.give?.by === seat;

  const seatHeader = (seat: number, big = false) => {
    const s = seats[seat];
    const turn = isTurn(seat);
    const total = over ? handTotal(state, seat) : null;
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Sprite sprite={s.sprite} color={s.color} size={big ? 30 : 22} bounce={turn} className={state.out[seat] || !isOnline(seat) ? "opacity-40 grayscale" : ""} />
        <span className={`truncate font-display font-semibold ${big ? "text-base" : "text-sm"}`}>{name(seat)}</span>
        {seatBadge(seat).map((t) => (
          <span key={t} className={`rounded-full border-2 border-ink px-1.5 text-[0.65rem] font-extrabold ${t === "Cambio!" ? "bg-berry text-white" : t === "Dealer" ? "bg-sky-soft" : "bg-butter"}`}>{t}</span>
        ))}
        {big && turn && !over && <span className="cb-turnchip rounded-full border-2 border-ink bg-mintbg px-1.5 text-[0.65rem] font-extrabold">{giving ? "Give a card" : "Your turn"}</span>}
        {total !== null && !state.out[seat] && <b className={`cb-score ml-auto rounded-full border-2 border-ink px-1.5 text-xs tabular-nums ${total === best ? "bg-butter" : "bg-mintbg"}`}>{total === best ? "★ " : ""}{total} pt{Math.abs(total) === 1 ? "" : "s"}</b>}
      </div>
    );
  };

  const seatBox = (seat: number) => {
    const hex = getColor(seats[seat].color).hex;
    const turn = isTurn(seat);
    return (
      <div
        key={seat}
        className={`flex min-w-0 flex-col gap-1.5 rounded-2xl border-[3px] transition-[background-color,border-color] duration-300 ${crowded ? "p-1.5" : "p-2"} ${turn ? "border-ink shadow-[0_3px_0_var(--color-ink)]" : "border-line"} ${state.out[seat] ? "opacity-50" : ""}`}
        style={{ background: `color-mix(in srgb, ${hex} ${turn ? 26 : 12}%, var(--color-paper))` }}
      >
        {seatHeader(seat)}
        <div className="flex min-w-0 justify-center">{renderHand(seat, crowded ? "xs" : "sm")}</div>
      </div>
    );
  };

  // ---- the middle of the table ----------------------------------------------
  const holder = play && state.drawn !== null ? state.turn : null;
  const drawnFace = state.drawn !== null ? (state.drawnFrom === "discard" ? state.faces[state.drawn] : faceFor(state.drawn, null)) : null;

  const canDraw = myTurn && state.step === "start" && !busy && !dealerAway;
  const takeAllowed = canDraw && state.rules.takeDiscard && !!topFace && cardsIn(state.hands[me!]).length > 0;
  const canDiscard = myTurn && !busy && !dealerAway && state.step === "drawn" && (state.drawnFrom === "deck" || cardsIn(state.hands[me!]).length === 0);
  const deckTop = state.draw.length ? state.draw[state.draw.length - 1] : null;
  const pile = (
    <div className="flex items-end justify-center gap-3 sm:gap-5">
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          disabled={!canDraw}
          onClick={() => sendMove({ t: "draw" })}
          className={`relative rounded-lg disabled:cursor-default ${canDraw ? "cb-tappable cursor-pointer transition-[translate] hover:-translate-y-1" : ""}`}
          aria-label="Draw pile"
        >
          {state.draw.length > 1 && <span className="absolute left-1 top-1"><CardBack size="md" /></span>}
          {deckTop !== null ? <div data-cid={deckTop} data-cpile="deck" className="relative"><CardBack size="md" /></div> : <CardHole size="md" />}
          {state.draw.length > 1 && <span className="absolute -right-1 -top-1 z-10 rounded-full border-2 border-ink bg-paper px-1.5 text-xs font-extrabold tabular-nums">{state.draw.length}</span>}
        </button>
        <span className="text-xs font-bold text-ink-soft">Deck</span>
      </div>
      <div className="flex flex-col items-center gap-1">
        <button type="button" disabled={!takeAllowed} onClick={() => sendMove({ t: "take" })} aria-label="Discard pile" className={`relative rounded-lg disabled:cursor-default ${takeAllowed ? "cb-tappable cursor-pointer transition-[translate] hover:-translate-y-1" : ""}`}>
          {top === null ? <CardHole size="md" /> : <div key={top} data-cid={top} data-cpile="discard"><FlipCard face={topFace ?? null} size="md" /></div>}
        </button>
        <span className="text-xs font-bold text-ink-soft">Discard</span>
      </div>
      {holder !== null && state.drawn !== null && (
        <div className="flex flex-col items-center gap-1">
          <div key={state.drawn} className="-rotate-3" data-cid={state.drawn} data-cpile="held"><FlipCard face={drawnFace ?? null} size="md" /></div>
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
    if (dealerAway) return `Waiting for ${name(dealerSeat)}: their device holds the deck.${longGone ? " Or deal again without them." : ""}`;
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
      if (state.step === "power" && state.power) return `${who} ${THEIR_POWER[state.power.kind]}…`;
      if (state.step === "decide") return `${who} is deciding whether to swap…`;
      if (state.step === "drawn") return `${who} drew a card…`;
      return `${who}'s turn.`;
    }
    if (state.step === "start") return armed ? "Sure? Everyone else gets one last turn, then hands are counted." : `Your turn: draw a card${state.caller === null ? " or call Cambio" : ""}.`;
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

  /** Seats still owed a turn once Cambio is called, counting the one playing now. */
  const turnsLeft = state.caller !== null && play ? (state.finalQueue?.length ?? 0) + (state.turn !== state.caller ? 1 : 0) : null;

  const keyHint = (k: string) => <kbd aria-hidden className="cb-kbd ml-1.5 rounded border-2 border-current px-1 text-[0.65rem] leading-tight opacity-70">{k}</kbd>;
  const buttons: React.ReactNode[] = [];
  if (state.phase === "setup" && me !== null && !amOut && !state.ready[me]) {
    buttons.push(<button key="ready" className="btn btn-primary" disabled={!keyReady || dealerAway} onClick={() => sendMove({ t: "ready" })}>Ready</button>);
  }
  if (myTurn && !busy && !dealerAway) {
    if (state.step === "start") {
      buttons.push(<button key="draw" className="btn btn-primary" onClick={() => sendMove({ t: "draw" })}>Draw{keyHint("D")}</button>);
      if (takeAllowed) buttons.push(<button key="take" className="btn btn-secondary" onClick={() => sendMove({ t: "take" })}>Take {faceLabel(topFace!)}{keyHint("T")}</button>);
      if (state.caller === null) {
        buttons.push(
          <button key="cambio" className={`btn ${armed ? "btn-primary cb-armed" : "btn-mint"}`} onClick={tapCambio} aria-pressed={armed}>
            {armed ? "Yes, call Cambio!" : "Call Cambio"}{keyHint("C")}
          </button>,
        );
        if (armed) buttons.push(<button key="nocambio" className="btn btn-secondary btn-small" onClick={() => setArmed(false)}>Not yet</button>);
      }
    }
    if (canDiscard) {
      buttons.push(<button key="discard" className="btn btn-secondary" onClick={() => sendMove({ t: "discard" })}>Discard it{keyHint("X")}</button>);
    }
    if (state.step === "decide") {
      buttons.push(<button key="yes" className="btn btn-primary" onClick={() => sendMove({ t: "decide", swap: true })}>Swap them{keyHint("Y")}</button>);
      buttons.push(<button key="no" className="btn btn-secondary" onClick={() => sendMove({ t: "decide", swap: false })}>Keep as is{keyHint("N")}</button>);
    }
    if (state.step === "power") buttons.push(<button key="skip" className="btn btn-secondary btn-small" onClick={() => sendMove({ t: "skip" })}>Skip power{keyHint("K")}</button>);
  }
  if (canStick && !dealerAway) {
    buttons.push(
      <button key="stick" className={`btn btn-small ${stickMode ? "btn-primary" : "btn-secondary"}`} onClick={() => setStickMode((m) => !m)} aria-pressed={stickMode}>
        {stickMode ? "Cancel stick" : `Stick ${withArticle(topFace!)}`}{keyHint(stickMode ? "Esc" : "S")}
      </button>,
    );
  }
  // Someone vanished: anyone still here can carry on without them (not the dealer: they hold the deck).
  const gone = (state.phase === "setup" || play) && me !== null && !amOut
    ? state.players.map((_, i) => i).filter((i) => i !== me && i !== dealerSeat && !state.out[i] && !isOnline(i) && !isBot(state.players[i]))
    : [];
  if (longGone) buttons.push(<button key="takeover" className="btn btn-primary btn-small" onClick={() => sendMove({ t: "takeover", from: dealerSeat })}>Deal again without {name(dealerSeat)}</button>);
  for (const g of gone) buttons.push(<button key={`drop-${g}`} className="btn btn-secondary btn-small" onClick={() => sendMove({ t: "drop", seat: g })}>Continue without {name(g)}</button>);

  // ---- keyboard (laptops) ---------------------------------------------------------
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyRef.current = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "escape") { setStickMode(false); setArmed(false); return; }
      if (/^[1-9]$/.test(k) && me !== null) { const act = action(me, Number(k) - 1); if (act) { e.preventDefault(); act(); } return; }
      const busyTurn = !(myTurn && !busy && !dealerAway);
      if ((k === "d" || k === " ") && canDraw) { e.preventDefault(); sendMove({ t: "draw" }); }
      else if (k === "t" && takeAllowed) sendMove({ t: "take" });
      else if (k === "x" && canDiscard) sendMove({ t: "discard" });
      else if (k === "c" && cambioOk) tapCambio();
      else if (k === "y" && !busyTurn && state.step === "decide") sendMove({ t: "decide", swap: true });
      else if (k === "n" && !busyTurn && state.step === "decide") sendMove({ t: "decide", swap: false });
      else if (k === "k" && !busyTurn && state.step === "power") sendMove({ t: "skip" });
      else if (k === "s" && canStick && !dealerAway) setStickMode((m) => !m);
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      keyRef.current(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Bring my hand into view when I need it: memorising, my turn, or handing over a card.
  const handRef = useRef<HTMLDivElement>(null);
  const needHand = !amOut && me !== null && ((state.phase === "setup" && !state.ready[me]) || myTurn || !!giving);
  useEffect(() => {
    if (!needHand) return;
    const t = setTimeout(() => {
      const el = handRef.current;
      if (!el) return;
      // Leave the page alone when the hand is already in view (give or take its footnote).
      const r = el.getBoundingClientRect();
      if (r.top >= 0 && r.bottom <= window.innerHeight + 32) return;
      el.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    }, 350);
    return () => clearTimeout(t);
  }, [needHand]);

  useCardMotion(rootRef, state, moveCount);
  const banner = useCambioBanner(state, name);

  const ranked = over ? standings(state) : [];
  // A short "what just happened" line on the table, so nobody has to scroll down to the log.
  const prompted = last?.k === "draw" && last.from === "deck" && state.step === "drawn" && last.by === state.turn;
  const recapLine = last && !prompted && state.phase !== "setup" ? recap(state.log, name) : null;
  // Whose move we're waiting on, shown as their sprite beside the prompt.
  const waitingOn = !play || dealerAway ? null : state.give ? (state.give.by === me ? null : state.give.by) : state.pending?.kind === "stick" ? state.pending.by : myTurn || stickMode ? null : state.turn;

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      <style>{CSS}</style>
      {banner}

      {/* Other players */}
      <div className={`grid gap-1.5 sm:gap-2 ${crowded ? "grid-cols-3 sm:grid-cols-4" : order.length >= 3 ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"}`}>{order.map(seatBox)}</div>

      <div className={`grid gap-3 ${me !== null ? "lg:grid-cols-2" : ""}`}>
      {/* Table */}
      <div className="card relative flex flex-col items-center justify-center gap-2 bg-mintbg/60 px-3 py-3 sm:gap-3 sm:py-4">
        {turnsLeft !== null && state.caller !== null && (
          <div className="pop-in rounded-full border-2 border-ink bg-berry px-3 py-0.5 text-xs font-extrabold text-white sm:absolute sm:left-3 sm:top-3">
            Final round · {turnsLeft} turn{turnsLeft === 1 ? "" : "s"} left
          </div>
        )}
        {pile}
        {recapLine && (
          <p key={last!.n} className="toast-in max-w-xl rounded-full bg-paper/80 px-3 py-0.5 text-center text-sm font-semibold text-ink-soft">{recapLine}</p>
        )}
        <p className="flex min-h-[2.5rem] max-w-xl items-center justify-center gap-1.5 text-center font-display text-base font-semibold sm:text-lg" aria-live="polite">
          {waitingOn !== null && <Sprite sprite={seats[waitingOn].sprite} color={seats[waitingOn].color} size={24} bounce className="shrink-0" />}
          <span>{prompt}</span>
        </p>
        {buttons.length > 0 && <div className="flex flex-wrap items-center justify-center gap-2">{buttons}</div>}
      </div>

      {/* Me */}
      {me !== null && (
        <div ref={handRef} className={`card flex scroll-mb-3 flex-col items-center gap-2 p-3 transition-shadow duration-300 ${amOut ? "opacity-60" : ""} ${(myTurn || giving) && !over ? "cb-myturn" : ""}`}>
          <div className="w-full max-w-sm">{seatHeader(me, true)}</div>
          {renderHand(me, "lg")}
          {!over && <p className="text-center text-xs font-semibold text-ink-soft">Top row: far cards · Bottom row: the two you peeked at the start{state.hands[me].length > HAND ? " · Extras: penalty cards" : ""}</p>}
        </div>
      )}
      </div>

      {over && ranked.length > 0 && (
        <div className="card flex flex-col gap-1.5 p-3">
          <h3 className="font-display text-lg font-bold">Final count</h3>
          {ranked.map((r, i) => (
            <div key={r.seat} className="cb-row flex flex-wrap items-center gap-x-2 text-sm font-semibold" style={{ animationDelay: `${i * 90}ms` }}>
              <span className="w-5 text-right tabular-nums">{i + 1}.</span>
              <span className="min-w-0 truncate">{name(r.seat)}</span>
              {state.caller === r.seat && <span className="rounded-full border-2 border-ink bg-berry px-1.5 text-[0.65rem] font-extrabold text-white">Called</span>}
              <b className="ml-auto tabular-nums sm:order-last sm:ml-2">{r.total}</b>
              <span className="w-full pl-7 text-xs text-ink-soft sm:ml-auto sm:w-auto sm:pl-0 sm:text-right">{cardsIn(state.hands[r.seat]).map((id) => `${faceLabel(state.faces[id])} (${valueOf(state.faces[id], state.rules.redKing)})`).join(" · ")}</span>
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

/** A card that turns over in 3D when its face becomes known (or hidden again). */
function FlipCard({ face, size, delay = 0 }: { face: Face | null; size: CardSize; delay?: number }) {
  // Keep the last face on the front while the card turns back over, then forget it.
  const [shown, setShown] = useState<Face | null>(face);
  if (face && face !== shown) setShown(face);
  useEffect(() => {
    if (face) return;
    const t = setTimeout(() => setShown(null), 600);
    return () => clearTimeout(t);
  }, [face]);
  const front = face ?? shown;
  return (
    <div className="cb-flip" data-up={face ? "1" : "0"}>
      <div className="cb-flip-inner" style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
        <div className="cb-side"><CardBack size={size} /></div>
        <div className="cb-side cb-front">{front ? <CardFace face={front} size={size} /> : <CardBack size={size} />}</div>
      </div>
    </div>
  );
}

type Spot = { x: number; y: number; width: number; place: string };
function spotOf(el: HTMLElement, sx: number, sy: number): Spot {
  const r = el.getBoundingClientRect();
  return { x: r.x + sx, y: r.y + sy, width: r.width, place: el.dataset.cslot ?? el.dataset.cpile ?? "" };
}

/**
 * Slide cards to where they went. Every card on the table carries its id (`data-cid`),
 * so after each move a card found somewhere new glides over from where it was last
 * drawn: deck → hand, hand → discard (a stick snaps on), hand ↔ hand for swaps.
 */
function useCardMotion(rootRef: React.RefObject<HTMLDivElement | null>, state: State, moveCount: number) {
  const rects = useRef(new Map<string, Spot>());
  const seenLog = useRef(state.log.length ? state.log[state.log.length - 1].n : 0);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const sx = window.scrollX, sy = window.scrollY;
    const cur = new Map<string, Spot>();
    root.querySelectorAll<HTMLElement>("[data-cid]").forEach((el) => cur.set(el.dataset.cid!, spotOf(el, sx, sy)));
    const calm = reducedMotion();
    if (!calm) {
      const discardTop = topOf(state);
      root.querySelectorAll<HTMLElement>("[data-cid]").forEach((el) => {
        const id = el.dataset.cid!;
        const was = rects.current.get(id);
        const now = cur.get(id)!;
        // Only cards that changed place move; a page reflow alone doesn't animate.
        if (!was || was.place === now.place || (Math.abs(was.x - now.x) < 4 && Math.abs(was.y - now.y) < 4)) return;
        const dx = was.x - now.x, dy = was.y - now.y;
        const s = now.width ? was.width / now.width : 1;
        const toPile = Number(id) === discardTop && now.place === "discard";
        const frames: Keyframe[] = toPile
          ? [
              { transform: `translate(${dx}px, ${dy}px) scale(${s})`, transformOrigin: "top left", zIndex: 20 },
              { transform: "translate(0, 0) scale(1.12)", transformOrigin: "top left", offset: 0.75, zIndex: 20 },
              { transform: "none", transformOrigin: "top left", zIndex: 20 },
            ]
          : [
              { transform: `translate(${dx}px, ${dy}px) scale(${s})`, transformOrigin: "top left", zIndex: 20 },
              { transform: "none", transformOrigin: "top left", zIndex: 20 },
            ];
        el.style.position ||= "relative";
        el.animate(frames, { duration: toPile ? 420 : 380, easing: "cubic-bezier(0.25, 0.8, 0.3, 1)" });
      });
      // A wrong stick gives the card a shake.
      for (const e of state.log) {
        if (e.n <= seenLog.current || e.k !== "stick" || e.ok) continue;
        const el = root.querySelector<HTMLElement>(`[data-cslot="${e.seat}:${e.slot}"]`);
        el?.animate(
          [{ transform: "rotate(0)" }, { transform: "rotate(-9deg)" }, { transform: "rotate(8deg)" }, { transform: "rotate(-5deg)" }, { transform: "rotate(0)" }],
          { duration: 420, easing: "ease-in-out" },
        );
      }
    }
    if (state.log.length) seenLog.current = Math.max(seenLog.current, state.log[state.log.length - 1].n);
    for (const [k, r] of cur) rects.current.set(k, r);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- measure after every applied move
  }, [moveCount, state]);

  // Window resizes and scrolling move everything: just re-measure, don't animate.
  const remeasure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>("[data-cid]").forEach((el) => rects.current.set(el.dataset.cid!, spotOf(el, window.scrollX, window.scrollY)));
  }, [rootRef]);
  useEffect(() => {
    window.addEventListener("resize", remeasure);
    return () => window.removeEventListener("resize", remeasure);
  }, [remeasure]);
}

/** A big banner when someone calls Cambio (not replayed after a refresh). */
function useCambioBanner(state: State, name: (s: number) => string) {
  const [startN] = useState(() => (state.log.length ? state.log[state.log.length - 1].n : 0));
  const call = [...state.log].reverse().find((e): e is Extract<Ev, { k: "cambio" }> & { n: number } => e.k === "cambio" && e.n > startN);
  const [hidden, setHidden] = useState<number | null>(null);
  useEffect(() => {
    if (!call) return;
    const t = setTimeout(() => setHidden(call.n), 2600);
    return () => clearTimeout(t);
  }, [call]);
  if (!call || hidden === call.n) return null;
  const who = name(call.by);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-1/3 z-40 flex justify-center px-4" role="status">
      <div className="cb-banner rounded-3xl border-[3px] border-ink bg-berry px-6 py-3 text-center text-white shadow-[0_5px_0_var(--color-ink)]">
        <div className="font-display text-3xl font-bold sm:text-5xl">Cambio!</div>
        <div className="font-display text-sm font-semibold sm:text-base">
          {call.auto ? `${who === "You" ? "You're" : `${who} is`} out of cards.` : `${who} called it.`} {call.by === state.caller ? "Everyone else gets one last turn." : ""}
        </div>
      </div>
    </div>
  );
}

const CSS = `
.cb-flip { perspective: 700px; }
.cb-flip-inner { display: grid; transform-style: preserve-3d; transition: transform 0.45s cubic-bezier(0.3, 0.7, 0.3, 1.15); }
.cb-flip[data-up="1"] .cb-flip-inner { transform: rotateY(180deg); }
.cb-side { grid-area: 1 / 1; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
.cb-front { transform: rotateY(180deg); }
@keyframes cb-glow { 0%, 100% { box-shadow: 0 0 0 0 rgba(242, 95, 122, 0); } 50% { box-shadow: 0 0 0 5px rgba(242, 95, 122, 0.35); } }
.cb-tappable:not(:disabled) { animation: cb-glow 1.6s ease-in-out infinite; }
.cb-myturn { box-shadow: 0 4px 0 var(--color-ink), 0 0 0 4px #7fd6b0; }
@keyframes cb-peek { from { transform: scaleX(1); } to { transform: scaleX(0); } }
.cb-peekbar { transform-origin: left; animation-name: cb-peek; animation-timing-function: linear; animation-fill-mode: both; }
@keyframes cb-banner { 0% { transform: scale(0.4) rotate(-8deg); opacity: 0; } 15% { transform: scale(1.1) rotate(2deg); opacity: 1; } 25% { transform: scale(1) rotate(0); } 85% { transform: scale(1); opacity: 1; } 100% { transform: scale(0.9) translateY(-20px); opacity: 0; } }
.cb-banner { animation: cb-banner 2.6s cubic-bezier(0.2, 0.9, 0.3, 1.2) both; }
@keyframes cb-wobble { 0%, 100% { transform: rotate(0); } 25% { transform: rotate(-3deg) scale(1.04); } 75% { transform: rotate(3deg) scale(1.04); } }
.cb-armed { animation: cb-wobble 0.5s ease-in-out 2; }
@keyframes cb-row { from { transform: translateX(-12px); opacity: 0; } to { transform: none; opacity: 1; } }
.cb-row { animation: cb-row 0.35s ease-out both; }
.cb-score { animation: pop-in 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.3) both; animation-delay: 0.5s; }
@keyframes cb-deal { from { transform: translateY(-36px) scale(0.6) rotate(-10deg); opacity: 0; } to { transform: none; opacity: 1; } }
.cb-deal { animation: cb-deal 0.4s cubic-bezier(0.2, 0.9, 0.3, 1.2) both; }
.cb-kbd { display: none; }
@media (hover: hover) and (pointer: fine) { .cb-kbd { display: inline-block; } }
@media (prefers-reduced-motion: reduce) {
  .cb-flip-inner { transition: none; }
  .cb-tappable:not(:disabled), .cb-banner, .cb-armed, .cb-row, .cb-score, .cb-deal { animation: none; }
  .cb-peekbar { animation: none; display: none; }
}
`;

/** Which [seat, slot]s an event touched, to flash them. */
function touched(e: Ev): [number, number][] {
  switch (e.k) {
    case "swap": return [[e.by, e.slot]];
    case "power": return e.picks.map((p) => [p.seat, p.slot]);
    case "stick": return [[e.seat, e.slot]];
    case "give": return e.slot !== undefined ? [[e.to, e.slot]] : [];
    default: return [];
  }
}

function describe(e: Ev, name: (s: number) => string): string {
  const who = "by" in e ? name(e.by) : "";
  const their = (seat: number) => (name(seat) === "You" ? "your" : `${name(seat)}'s`);
  switch (e.k) {
    case "draw": return e.from === "deck" ? `${who} drew a card.` : `${who} took ${faceLabel(e.face!)} from the discards.`;
    case "swap": return `${who} swapped ${e.face ? faceLabel(e.face) : "a card"} into ${SPOTS[e.slot] ? `the ${SPOTS[e.slot]} spot` : "a penalty spot"}.`;
    case "discard": return `${faceLabel(e.face)} hit the discard pile.`;
    case "power":
      if (e.power === "peek") return `${who} peeked at one of ${who === "You" ? "your" : "their"} own cards.`;
      if (e.power === "spy") return `${who} spied on one of ${their(e.picks[0].seat)} cards.`;
      if (e.power === "blind") return `${who} blind-swapped cards with ${name(e.picks.find((p) => p.seat !== e.by)?.seat ?? e.by)}.`;
      return `${who} looked at two cards and ${e.swapped ? "swapped them" : "kept them"}.`;
    case "skip": return `${who} skipped the power.`;
    case "stick": {
      const from = e.seat === e.by ? (who === "You" ? "your hand" : "their hand") : `${their(e.seat)} hand`;
      return e.ok
        ? `${who} stuck ${faceLabel(e.face)} from ${from}. Match!`
        : `${who} tried ${faceLabel(e.face)} from ${from}. No match${e.penalty ? ", +1 penalty card" : ""}.`;
    }
    case "give": return `${who} gave ${name(e.to)} a card.`;
    case "cambio": return e.auto ? `${who} ran out of cards: Cambio!` : `${who} called Cambio! Everyone else gets one last turn.`;
    case "drop": return `${name(e.seat)} left the round.`;
    case "redeal": return `${name(e.seat)} shuffled a fresh deck and dealt again.`;
    case "reshuffle": return "The discards were shuffled into a new deck.";
    case "final": return e.why === "deck" ? "The deck ran out. Count them up!" : e.why === "alone" ? "Not enough players left. Count them up!" : "Final turns done. Count them up!";
  }
}

/** Another player's power, as it reads while they use it. */
const THEIR_POWER: Record<keyof typeof POWER_TEXT, string> = {
  peek: "is peeking at one of their own cards",
  spy: "is spying on someone's card",
  blind: "is blind-swapping a card with someone",
  look: "is looking at two cards, maybe to swap them",
};

const SPOTS = ["top-left", "top-right", "bottom-left", "bottom-right"];

/** The latest event, folding "drew/swapped" + "discarded" into one line. */
function recap(log: State["log"], name: (s: number) => string): string {
  const e = log[log.length - 1];
  const prev = log[log.length - 2];
  if (e.k === "discard" && prev && prev.n === e.n - 1 && "by" in prev && prev.by === e.by) {
    const who = name(e.by);
    if (prev.k === "swap") {
      const spot = SPOTS[prev.slot] ? `${who === "You" ? "your" : "their"} ${SPOTS[prev.slot]} card` : "a penalty spot";
      return `${who} put ${prev.face ? faceLabel(prev.face) : "the drawn card"} in ${spot} and threw out ${faceLabel(e.face)}.`;
    }
    if (prev.k === "draw" && prev.from === "deck") return `${who} drew ${faceLabel(e.face)} and threw it away.`;
  }
  return describe(e, name);
}

/** "a 7", "an 8", "an A", "a Joker". */
function withArticle(face: Face) {
  const r = faceLabel(face).replace(/[♠♥♦♣]/, "");
  return /^(A|8)/.test(r) ? `an ${r}` : `a ${r}`;
}
