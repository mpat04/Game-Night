"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor } from "@/lib/colors";
import type { BoardProps, Seat } from "../types";
import { isBot, tableSeats } from "../shared/cards/seats";
import { Tag, goneSeats, useAfter } from "../shared/cards/Table";
import { useHiddenHands } from "../shared/cards/useHiddenHands";
import { CardMotion, useArrivals, useLater, useNarrow } from "../shared/cards/motion";
import { Back, BigCard, CardIcon, Coin, Lantern, NightIcon, StallTile, TradeIcon, TrickIcon } from "./art";
import { botReply, botTurn } from "./bots";
import { Rules } from "./Rules";
import { CARDS, NIGHTS, TRADES, TRICKS, type CardDef, type Trade } from "./cards";
import {
  aimOk, autoGive, bestTrade, buyPrice, cardOf, deckFaces, feeOf, HAND_LIMIT, isLit, lanternsOf, laneOfStall, litStalls, live, looseStalls, nightOf, sellPrice, stallsOf, toReveal, tradesFor, valueOf,
  type Aim, type Ev, type Lane, type Move, type State,
} from "./logic";

type Props = BoardProps<State, Move, Seat[]>;

const CSS = `
@keyframes ss-glow { 0%,100% { box-shadow: 0 0 0 2px #ffc93c, 0 0 10px 2px #ffc93c99 } 50% { box-shadow: 0 0 0 2px #ffc93c, 0 0 18px 5px #ffc93ccc } }
@keyframes ss-pop { 0% { transform: scale(1) } 35% { transform: scale(1.18) rotate(-2deg) } 65% { transform: scale(.97) rotate(1deg) } 100% { transform: none } }
@keyframes ss-float { 0% { transform: translateY(4px) scale(.7); opacity: 0 } 20% { transform: translateY(-6px) scale(1.15); opacity: 1 } 70% { opacity: 1 } 100% { transform: translateY(-26px); opacity: 0 } }
.ss-float { animation: ss-float 1.6s ease-out both; }
.ss-lit { animation: ss-pop .6s ease-out, ss-glow 2.6s ease-in-out .6s infinite; background: #fff3c4; }
@keyframes ss-pick { 0%,100% { transform: none } 50% { transform: translateY(-3px) } }
.ss-pick { animation: ss-pick .8s ease-in-out infinite; outline: 3px solid #f25f7a; outline-offset: 1px; border-radius: 8px; cursor: pointer; }
@keyframes ss-clock { from { transform: scaleX(1) } to { transform: scaleX(0) } }
.ss-clock { transform-origin: left; animation: ss-clock linear both; }
@keyframes ss-night { from { opacity: 0; transform: translateY(18px) scale(.7) } to { opacity: 1; transform: none } }
.ss-night { animation: ss-night .6s cubic-bezier(.2,.9,.3,1.2) both; }
@media (prefers-reduced-motion: reduce) { .ss-lit, .ss-pick, .ss-night { animation: none } .ss-float { display: none } }
`;

export function Board(props: Props) {
  return <StreetBoard key={props.roundKey} {...props} />;
}

/** One thing you can do next: a button in the tray. */
type Choice = { key: string; label: ReactNode; run: () => void; tone?: "primary" | "mint" };

function StreetBoard({ state, seats: humanSeats, myId, mySeat, roundKey, moveCount, sendMove, sendSignal, onSignal, online }: Props) {
  const { faceOf, deck, broken, ready } = useHiddenHands({
    prefix: "stalls", state, cards: deckFaces(state), myId, mySeat, roundKey,
    sendMove: sendMove as (m: unknown) => void, sendSignal, onSignal,
  });
  const seats = tableSeats(state.players, humanSeats);
  const narrow = useNarrow();
  const me = mySeat;
  const n = state.players.length;
  const { ask, pending } = state;
  const play = state.phase === "play";
  const over = state.phase === "over";
  const isOnline = (seat: number) => online.includes(state.players[isBot(state.players[seat]) ? state.dealer : seat]);
  const plain = (seat: number) => seats[seat]?.nickname.replace(" (bot)", "") ?? "?";
  const name = (seat: number) => (seat === me ? "You" : plain(seat));
  const amOut = me !== null && state.out[me];
  const dealerAway = !isOnline(state.dealer) && !over;
  const myTurn = play && me !== null && state.turn === me && !amOut;
  const free = myTurn && !pending && !ask && !dealerAway;
  const acting = free && state.toTake === 0;
  const night = nightOf(state);
  const defOf = (id: number): CardDef | null => CARDS[faceOf(id) ?? ""] ?? null;

  // ---- dealer device: name cards, play the bots, keep the reply clock -----------------
  const wanted = deck ? toReveal(state) : [];
  const reveal = () => {
    if (!deck) return;
    const faces: Record<number, string> = {};
    for (const id of toReveal(state)) { const f = deck.faceOf(id, state); if (f) faces[id] = f; }
    if (Object.keys(faces).length) sendMove({ t: "reveal", faces });
  };
  const revealKey = wanted.length ? `${state.deal}:${moveCount}` : null;
  useAfter(revealKey, 0, reveal);
  useAfter(revealKey && `again:${revealKey}`, 2500, reveal);

  // With a table full of bots, each one gets on with it.
  const crowdOfBots = state.players.filter(isBot).length > 2;
  const look = (id: number) => deck?.faceOf(id, state) ?? null;
  const botAsked = ask ? Object.keys(ask.waiting).map(Number).find((p) => isBot(state.players[p]) && ask.waiting[p].owl === null) : undefined;
  useAfter(deck && play && botAsked !== undefined ? `answer:${moveCount}` : null, crowdOfBots ? 600 : 900, () => {
    if (botAsked === undefined) return;
    const m = botReply(state, botAsked, look);
    if (m) sendMove({ t: "bot", seat: botAsked, move: m });
  }, 500);
  const botToMove = play && !pending && !ask && !wanted.length && isBot(state.players[state.turn]) && !state.out[state.turn];
  useAfter(deck && botToMove ? `bot:${moveCount}` : null, state.toTake > 0 ? 450 : crowdOfBots ? 850 : 1200, () => {
    const m = botTurn(state, state.turn, look);
    if (m) sendMove({ t: "bot", seat: state.turn, move: m });
  }, 300);
  useAfter(deck && ask && state.rules.reply ? `late:${ask.n}` : null, state.rules.reply * 1000 + 1500, () => {
    if (ask) sendMove({ t: "late", n: ask.n });
  });
  // The dealer's device has been gone a while: anyone still here can deal afresh.
  const longGone = useLater(dealerAway && me !== null && !amOut && me !== state.dealer ? `${state.dealer}:${state.deal}` : null, 8000);

  // ---- what I've picked so far -------------------------------------------------------
  // Tied to the turn, so a new turn or a new question starts clean.
  const pickKey = `${state.deal}:${state.night}:${state.turn}:${state.actions}:${state.toTake > 0}:${ask?.n ?? 0}`;
  const [raw, setRaw] = useState<{ key: string; card: number | null; aim: Aim; cart: number | null; buy: number | null; toss: number[] | null; give: number[] | null }>(
    { key: pickKey, card: null, aim: {}, cart: null, buy: null, toss: null, give: null });
  const none: typeof raw = { key: pickKey, card: null, aim: {}, cart: null, buy: null, toss: null, give: null };
  const picked = raw.key === pickKey ? raw : none;
  const setPicked = (p: Partial<typeof raw>) => setRaw({ ...none, ...p });
  const clear = () => setRaw(none);
  const [rules, setRules] = useState(false);
  const [peek, setPeek] = useState<number | null>(null);

  const order = { stall: 0, cart: 1, trick: 2 };
  const handIds = me === null ? [] : [...state.hands[me]].sort((a, b) => {
    const x = defOf(a), y = defOf(b);
    if (!x || !y) return Number(!x) - Number(!y);
    return order[x.kind] - order[y.kind] || (faceOf(a)! < faceOf(b)! ? -1 : 1) || a - b;
  });
  const arrival = useArrivals(me === null ? [] : state.hands[me], state.deal);
  const card = picked.card !== null && handIds.includes(picked.card) ? picked.card : null;
  const def = card === null ? null : defOf(card);
  const cart = free && picked.cart !== null && me !== null && laneOfStall(state, me, picked.cart) ? picked.cart : null;
  const buying = acting && state.actions > 0 && picked.buy !== null && state.window.includes(picked.buy) ? picked.buy : null;
  const canBuy = (id: number) => { const d = cardOf(state, id); return acting && state.actions > 0 && !picked.toss && !!d && me !== null && state.coins[me] >= buyPrice(d); };
  const mustToss = me === null ? 0 : Math.max(0, state.hands[me].length - HAND_LIMIT);

  const doPlay = (aim: Aim) => {
    if (card === null) return;
    sendMove({ t: "play", id: card, aim, ...(deck ? { face: faceOf(card) ?? undefined } : {}) });
    clear();
  };
  const doSell = () => {
    if (card === null) return;
    sendMove({ t: "sell", id: card, ...(deck ? { face: faceOf(card) ?? undefined } : {}) });
    clear();
  };
  const endTurn = () => {
    if (mustToss && !picked.toss) { setPicked({ toss: [] }); return; }
    sendMove({ t: "end", ...(picked.toss ? { toss: picked.toss } : {}) });
    clear();
  };
  const takeDeck = () => sendMove({ t: "take", from: "deck", count: state.toTake });

  const tapHand = (id: number) => {
    if (picked.toss) {
      const has = picked.toss.includes(id);
      // Full already? The new pick replaces the oldest one, so changing your mind is one tap.
      setPicked({ toss: has ? picked.toss.filter((x) => x !== id) : [...picked.toss.slice(picked.toss.length >= mustToss ? 1 : 0), id] });
      return;
    }
    // Any time: a tap shows what a card does.
    setPicked({ card: card === id ? null : id, give: picked.give });
  };

  // ---- aiming a card: the choices, and what lights up on the table ----------------------
  const rivals = me === null ? [] : live(state).filter((p) => p !== me);
  const stallTargets = new Map<number, () => void>();
  const laneTargets = new Map<number, () => void>();
  const seatTargets = new Map<number, () => void>();
  let title = "";
  let text = "";
  let groups: { label?: string; choices: Choice[] }[] = [];

  const laneLabel = (l: Lane, note?: string) => (
    <><TradeIcon trade={l.trade} size={22} />{TRADES[l.trade].name} <span className="text-sm font-bold opacity-80">{note ?? `${l.cards.length}/${TRADES[l.trade].size}`}</span></>
  );
  // Trades you haven't started shrink to their picture, so eight options still fit on a phone.
  const tradeLabel = (t: Trade, have: number, small: boolean, lead = "") => (small && !have
    ? <><TradeIcon trade={t} size={22} /><span className="sr-only">{TRADES[t].name}</span></>
    : <><TradeIcon trade={t} size={22} />{lead}{TRADES[t].name} <span className="text-sm font-bold opacity-80">{have + 1}/{TRADES[t].size}</span></>);
  const stallLabel = (id: number) => <><StallTile face={state.faces[id]} size={24} />{cardOf(state, id)?.name}</>;
  const stallChoices = (from: number, ids: number[], run: (id: number) => void) => ({
    label: from === me ? "Yours" : plain(from),
    choices: ids.map((id): Choice => { stallTargets.set(id, () => run(id)); return { key: `s${id}`, label: stallLabel(id), run: () => run(id) }; }),
  });

  if (def && card !== null && acting && me !== null && state.actions > 0) {
    title = def.name;
    const aim = picked.aim;
    const mine = state.lanes[me];
    if (def.kind !== "trick") {
      const options = tradesFor(def);
      const best = bestTrade(state, me, options);
      const sorted = [...options].sort((a, b) => Number(b === best) - Number(a === best) || Number(mine.some((l) => l.trade === b && !isLit(state, l))) - Number(mine.some((l) => l.trade === a && !isLit(state, l))));
      text = def.kind === "stall" ? "" : def.any ? "Fits any trade, but can't light a lane alone. You can move it on your turn for free." : "Fits either trade. You can move it on your turn for free.";
      groups = [{
        choices: sorted.map((t, i) => {
          const lane = mine.find((l) => l.trade === t && l.cards.length < TRADES[t].size);
          const have = lane?.cards.length ?? 0;
          return {
            key: t, tone: i === 0 ? "primary" as const : undefined, run: () => doPlay({ trade: t }),
            label: tradeLabel(t, have, i > 0 && options.length > 3, def.kind === "stall" ? "Open it: " : ""),
          };
        }),
      }];
    } else {
      text = TRICKS[def.trick].text;
      const foggy = night === "fog";
      switch (def.trick) {
        case "rush":
        case "neon": {
          const lanes = mine.filter((l) => aimOk(state, me, def, { lane: l.id }));
          if (!lanes.length) text = def.trick === "rush" ? `${text} Open a stall first.` : `${text} You need a lit lane without a sign.`;
          for (const l of lanes) laneTargets.set(l.id, () => doPlay({ lane: l.id }));
          groups = [{ choices: lanes.map((l) => ({ key: `l${l.id}`, tone: "primary", run: () => doPlay({ lane: l.id }), label: laneLabel(l, def.trick === "rush" ? `fee ${feeOf(state, l)}` : `fee ${feeOf(state, l)} → ${feeOf(state, l) + 2}`) })) }];
          break;
        }
        case "critic": {
          const lane = mine.find((l) => l.id === aim.lane) ?? (mine.length === 1 ? mine[0] : null);
          if (!mine.length) text = `${text} Open a stall first.`;
          else if (!lane) {
            const go = (l: Lane) => (rivals.length === 1 ? doPlay({ lane: l.id, seat: rivals[0] }) : setPicked({ card, aim: { lane: l.id } }));
            for (const l of mine) laneTargets.set(l.id, () => go(l));
            groups = [{ choices: mine.map((l) => ({ key: `l${l.id}`, tone: "primary", run: () => go(l), label: laneLabel(l, `pays ${feeOf(state, l) * 2}`) })) }];
          } else {
            text = `Who pays ${feeOf(state, lane) * 2} for your ${TRADES[lane.trade].name} lane?`;
            for (const p of rivals) seatTargets.set(p, () => doPlay({ lane: lane.id, seat: p }));
            groups = [{ choices: rivals.map((p) => ({ key: `p${p}`, tone: "primary", run: () => doPlay({ lane: lane.id, seat: p }), label: <><Sprite sprite={seats[p].sprite} color={seats[p].color} size={22} />{plain(p)} <Coin size={15} />{state.coins[p]}</> })) }];
          }
          break;
        }
        case "magpie":
        case "cut": {
          if (def.trick === "magpie" && foggy) { text = "Thick Fog tonight: Magpies stay home."; break; }
          const from = rivals.map((p) => ({ p, ids: def.trick === "cut" ? litStalls(state, p) : looseStalls(state, p) })).filter((x) => x.ids.length);
          if (!from.length) text = `${text} ${def.trick === "cut" ? "No rival has a lit lane yet." : "Nobody has one right now."}`;
          groups = from.map(({ p, ids }) => stallChoices(p, ids, (id) => doPlay({ seat: p, stall: id })));
          break;
        }
        case "swap": {
          if (foggy) { text = "Thick Fog tonight: the Trading Post is closed."; break; }
          const give = looseStalls(state, me);
          const from = rivals.map((p) => ({ p, ids: looseStalls(state, p) })).filter((x) => x.ids.length);
          if (!give.length) { text = `${text} You have no stall in an unlit lane to offer.`; break; }
          if (!from.length) { text = `${text} Nobody has one to offer right now.`; break; }
          if (aim.stall === undefined || !from.some((f) => f.ids.includes(aim.stall!))) {
            text = `${text} First pick the stall you want, then one of yours to give.`;
            groups = from.map(({ p, ids }) => stallChoices(p, ids, (id) => setPicked({ card, aim: { seat: p, stall: id } })));
          } else {
            text = `Give which stall for ${cardOf(state, aim.stall)?.name}?`;
            groups = [stallChoices(me, give, (id) => doPlay({ ...aim, mine: id }))];
          }
          break;
        }
        case "delivery": groups = [{ choices: [{ key: "go", tone: "primary", label: "Draw 2 cards", run: () => doPlay({}) }] }]; break;
        case "otter": {
          const c = Math.min(5, stallsOf(state, me).length);
          if (c) groups = [{ choices: [{ key: "go", tone: "primary", label: <>Get {c} <Coin size={18} /></>, run: () => doPlay({}) }] }];
          else text = `${text} Open a stall first.`;
          break;
        }
        case "owl": break;
      }
    }
    groups.push({ choices: [{ key: "sell", tone: "mint", label: <>Sell for {sellPrice(state, def)} <Coin size={18} /></>, run: doSell }, { key: "back", label: picked.aim.lane !== undefined || picked.aim.stall !== undefined ? "Back" : "Cancel", run: () => (picked.aim.lane !== undefined || picked.aim.stall !== undefined ? setPicked({ card }) : clear()) }] });
  } else if (def && !picked.toss && !(ask && me !== null && ask.waiting[me])) {
    title = def.name;
    text = def.kind === "trick" ? TRICKS[def.trick].text : def.kind === "stall"
      ? `A ${TRADES[def.trade].name} stall. ${TRADES[def.trade].size} of them light the lane for ${TRADES[def.trade].lanterns} lantern${TRADES[def.trade].lanterns > 1 ? "s" : ""}.`
      : def.any ? "Fits any trade, but can't light a lane alone." : "Fits either trade.";
    // Why there's no Play button right now.
    if (free && state.toTake > 0) text += ` Take your card${state.toTake === 1 ? "" : "s"} first, then you can play it.`;
    else if (acting && !state.actions) text += " You're out of actions this turn.";
    // Just looking (it's not my turn, or I'm out of actions): never hide the way onward.
    groups = [{ choices: [
      ...(free && state.toTake > 0 && (state.draw.length || state.discard.length) ? [{ key: "draw", tone: "primary" as const, label: `Draw ${state.toTake} from the deck`, run: takeDeck }] : []),
      ...(acting ? [{ key: "end", tone: "primary" as const, label: mustToss ? `Toss ${mustToss} and end turn` : "End turn", run: endTurn }] : []),
      { key: "back", label: "Close", run: clear },
    ] }];
  } else if (cart !== null && me !== null) {
    const d = cardOf(state, cart)!;
    const at = laneOfStall(state, me, cart)!;
    title = `Move the ${d.kind === "cart" && d.any ? d.name : "cart"}`;
    text = "Moving a cart is free.";
    groups = [{
      choices: [
        ...tradesFor(d).filter((t) => t !== at.trade).map((t, _, to): Choice => {
          const have = state.lanes[me].find((l) => l.trade === t && l.cards.length < TRADES[t].size)?.cards.length ?? 0;
          return { key: t, tone: have ? "primary" : undefined, label: tradeLabel(t, have, to.length > 3, to.length > 3 ? "" : "Move to "), run: () => { sendMove({ t: "shift", id: cart, trade: t }); clear(); } };
        }),
        { key: "back", label: "Leave it here", run: clear },
      ],
    }];
  }

  if (buying !== null && !title && me !== null) {
    const d = cardOf(state, buying)!;
    title = d.name;
    text = d.kind === "trick" ? TRICKS[d.trick].text : d.kind === "stall" ? `A ${TRADES[d.trade].name} stall.` : d.any ? "Fits any trade, but can't light a lane alone." : "Fits either trade.";
    text = `${text} Buying uses 1 action and puts it in your hand.`;
    groups = [{ choices: [
      { key: "buy", tone: "primary", label: <>Buy for {buyPrice(d)} <Coin size={18} /></>, run: () => { sendMove({ t: "buy", id: buying }); clear(); } },
      { key: "back", label: "Cancel", run: clear },
    ] }];
  }

  // ---- someone played a card on me ---------------------------------------------------
  const asked = ask && me !== null && !amOut ? ask.waiting[me] : undefined;
  const owl = asked && me !== null ? state.hands[me].find((id) => faceOf(id) === "owl") : undefined;
  const need = asked && me !== null ? asked.due - state.coins[me] : 0;
  const all = me === null ? [] : stallsOf(state, me);
  const giving = asked && need > 0 && me !== null ? (picked.give ?? autoGive(state, me, need)).filter((id) => all.includes(id)) : [];
  const given = giving.reduce((sum, id) => sum + valueOf(state, id), 0);
  const covered = need <= 0 || given >= need || giving.length === all.length;
  const pay = () => { if (asked && covered) { sendMove({ t: "reply", ...(giving.length ? { give: giving } : {}) }); clear(); } };
  const useOwl = () => { if (owl !== undefined) { sendMove({ t: "owl", id: owl, ...(deck ? { face: "owl" } : {}) }); clear(); } };
  if (asked && ask && me !== null) {
    const who = plain(ask.by);
    const waitingOwl = asked.owl !== null;
    title = ask.trick === "rush" ? `Rush Hour at ${who}'s ${TRADES[ask.lane!].name} lane!`
      : ask.trick === "critic" ? `${who} sent the Food Critic to you!`
      : ask.trick === "magpie" ? `${who}'s Magpie wants ${cardOf(state, ask.stall!)?.name}!`
      : ask.trick === "swap" ? `${who} offers a swap you can't refuse!`
      : `${who} blew a fuse in your ${TRADES[laneOfStall(state, me, ask.stall!)?.trade ?? "tea"].name} lane!`;
    text = waitingOwl ? "Your Night Owl is on its way…"
      : ask.trick === "swap" ? `They give ${cardOf(state, ask.mine!)?.name} and take ${cardOf(state, ask.stall!)?.name}.`
      : ask.trick === "cut" ? `${cardOf(state, ask.stall!)?.name} goes back to your hand.`
      : ask.trick === "magpie" ? "It leaves your street for theirs."
      : need > 0 ? (all.length ? `You owe ${asked.due} and have ${state.coins[me]}. Cover the other ${need} with stalls (no change given).` : `You owe ${asked.due}, but ${state.coins[me]} is all you have.`)
      : "";
    // Picked more than needed by hand? Say so before it's gone: nobody gives change.
    if (!waitingOwl && need > 0 && giving.some((id) => given - valueOf(state, id) >= need)) text += ` That's ${given - need} more than you owe: tap a stall to keep it.`;
    groups = [];
    if (!waitingOwl) {
      if (need > 0 && all.length) groups.push({
        choices: all.map((id) => ({
          key: `g${id}`, tone: giving.includes(id) ? "mint" as const : undefined,
          run: () => setPicked({ give: giving.includes(id) ? giving.filter((x) => x !== id) : [...giving, id] }),
          label: <>{giving.includes(id) ? "✓" : ""}<StallTile face={state.faces[id]} size={24} /><Coin size={16} />{valueOf(state, id)}</>,
        })),
      });
      const fee = ask.trick === "rush" || ask.trick === "critic";
      groups.push({
        choices: [
          { key: "pay", tone: "primary", run: pay, label: !fee ? (ask.trick === "swap" ? "Swap" : "Let it happen") : need > 0 ? (giving.length ? `Pay ${state.coins[me] ? `${state.coins[me]} coin${state.coins[me] === 1 ? "" : "s"} + ` : ""}${giving.length} stall${giving.length === 1 ? "" : "s"}` : covered ? `Pay ${state.coins[me]}` : `Pick ${need} more`) : <>Pay {asked.due} <Coin size={18} /></> },
          ...(owl !== undefined ? [{ key: "owl", tone: "mint" as const, label: <><TrickIcon trick="owl" size={22} />Night Owl!</>, run: useOwl }] : []),
        ],
      });
    }
  }

  // ---- otherwise: whose turn is it, and what now ------------------------------------------
  const idle = !title;
  if (picked.toss) {
    title = `Too many cards: toss ${mustToss}`;
    text = `You can keep ${HAND_LIMIT}. Tap ${mustToss === 1 ? "the card" : `${mustToss} cards`} to toss (${picked.toss.length}/${mustToss}).`;
    groups = [{ choices: [
      ...(picked.toss.length === mustToss ? [{ key: "toss", tone: "primary" as const, label: "Toss and end turn", run: endTurn }] : []),
      { key: "back", label: "Back", run: clear },
    ] }];
  } else if (idle) {
    if (broken) title = "This browser can't keep cards secret here. Open Game Night over https.";
    else if (over) title = live(state).length > 1 ? `${name(state.winner!)} lit the street!` : "Everyone else left the market.";
    else if (dealerAway) title = `Waiting for ${name(state.dealer)}: their device holds the deck.`;
    else if (state.phase === "setup") title = me !== null && !ready ? "Shuffling and dealing…" : "Dealing…";
    else if (ask) title = `Waiting for ${list(Object.keys(ask.waiting).map((p) => plain(Number(p))))}…`;
    else if (pending) title = `${name(pending.seat)} ${pending.seat === me ? "are" : "is"} playing a card…`;
    else if (!myTurn) { title = `${name(state.turn)}'s turn`; text = state.toTake > 0 ? "Taking cards." : !state.actions ? "Finishing up." : `${state.actions} action${state.actions === 1 ? "" : "s"} left.`; }
    else if (state.toTake > 0) {
      title = `${state.night === 1 && state.turn === state.starter && state.actions === 2 ? "You go first" : "Your turn"}: take ${state.toTake} card${state.toTake === 1 ? "" : "s"}`;
      text = state.draw.length || state.discard.length ? "Tap one in the window, or draw from the deck." : "The deck is empty. Take from the window.";
      if (state.draw.length || state.discard.length) groups = [{ choices: [{ key: "draw", tone: "primary", label: `Draw ${state.toTake} from the deck`, run: takeDeck }] }];
    } else {
      title = state.actions > 0 ? "Tap a card to play it" : "No actions left";
      text = state.actions > 0 ? (!state.lanes[me].length ? "Open stalls of one trade to fill a lane. Full lanes light up." : state.window.some(canBuy) ? "Or buy one from the window with your coins." : "") : mustToss ? `You can keep ${HAND_LIMIT} cards: toss ${mustToss} to end your turn.` : "You can still move your carts.";
      groups = [{ choices: [{ key: "end", tone: state.actions > 0 ? undefined : "primary", label: mustToss ? `Toss ${mustToss} and end turn` : "End turn", run: endTurn }] }];
    }
  }

  const extras: Choice[] = [];
  if (longGone) extras.push({ key: "takeover", tone: "primary", label: `Deal again without ${plain(state.dealer)}`, run: () => sendMove({ t: "takeover", from: state.dealer }) });
  if (!over && !dealerAway) for (const g of goneSeats(state.players, state.out, state.dealer, me, online, isBot))
    extras.push({ key: `drop${g}`, label: `Continue without ${plain(g)}`, run: () => sendMove({ t: "drop", seat: g }) });
  if (extras.length) groups = [...groups, { choices: extras }];

  // ---- laptop keys: 1–9 pick a card, Enter does the first thing, S sells, D draws, E ends ---
  const flat = groups.flatMap((g) => g.choices);
  const keys = useRef({ flat, handIds, tapHand, clear, asked: !!asked, sheet: false });
  useEffect(() => { keys.current = { flat, handIds, tapHand, clear, asked: !!asked, sheet: rules || peek !== null }; });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = keys.current;
      const run = (key: string) => k.flat.find((c) => c.key === key)?.run();
      const key = e.key.toLowerCase();
      // With a sheet open, Esc closes it and nothing behind it reacts.
      if (k.sheet) { if (key === "escape") { setRules(false); setPeek(null); } return; }
      if (/^[1-9]$/.test(key)) { const id = k.handIds[Number(key) - 1]; if (id !== undefined) k.tapHand(id); }
      else if (key === "enter" && !(e.target instanceof HTMLButtonElement)) (k.asked ? k.flat.find((c) => c.key === "pay") : k.flat.find((c) => c.tone === "primary"))?.run();
      else if (key === "s") run("sell");
      else if (key === "d") run("draw");
      else if (key === "e") run("end");
      else if (key === "o") run("owl");
      else if (key === "escape") k.clear();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);

  // A little buzz on phones when the table is waiting for me.
  const nudge = asked ? `ask${ask!.n}` : free && state.toTake > 0 ? `turn${state.night}` : null;
  useEffect(() => { if (nudge && "vibrate" in navigator && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(nudge.startsWith("ask") ? [40, 60, 40] : 40); }, [nudge]);

  // Bring the window into view when it's my turn to take cards.
  const sky = useRef<HTMLDivElement>(null);
  const taking = free && state.toTake > 0;
  useEffect(() => {
    if (taking && sky.current && sky.current.getBoundingClientRect().top < 0) sky.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [taking]);

  // ---- layout ----------------------------------------------------------------------------
  const others = me === null ? [...Array(n).keys()] : [...Array(n - 1).keys()].map((k) => (me + 1 + k) % n);
  const duel = others.length === 1 && me !== null;
  const tile = narrow ? (n > 4 ? 30 : 34) : 38;
  const lanesOf = (seat: number, size: number) => (
    <LaneList state={state} seat={seat} size={size} stallTargets={stallTargets} laneTargets={laneTargets}
      onCart={seat === me && free && card === null && !picked.toss ? (id) => setPicked({ cart: cart === id ? null : id }) : undefined} cart={cart} />
  );
  // Two rows once cards would overlap too much to tell apart.
  const perRow = narrow ? 7 : 10;
  const rowSize = Math.ceil(handIds.length / Math.ceil(handIds.length / perRow || 1)) || 1;
  const handRows = Array.from({ length: Math.ceil(handIds.length / rowSize) }, (_, k) => handIds.slice(k * rowSize, (k + 1) * rowSize));
  const status = (seat: number) => (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 font-display text-sm font-bold tabular-nums">
      <span className="flex items-center gap-0.5" title={`${state.coins[seat]} coins`}><Coin /><Purse coins={state.coins[seat]} /></span>
      <span className="flex items-center gap-0.5" title={`${lanternsOf(state, seat)} of ${state.rules.goal} lanterns`}><Lantern lit={lanternsOf(state, seat) > 0} size={14} />{lanternsOf(state, seat)}/{state.rules.goal}</span>
    </span>
  );

  return (
    <div className="flex flex-col gap-3">
      <CardMotion />
      <style href="gn-stall-street" precedence="default">{CSS}</style>

      <div ref={sky} className="card flex scroll-mt-2 flex-col gap-2 p-3 text-white" style={{ background: "linear-gradient(#43386e, #8d6aa5 75%, #d08fa0)" }}>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:gap-x-4">
          <div key={state.night} className="ss-night flex min-w-0 items-center gap-2 sm:gap-3">
            <NightIcon night={night} size={narrow ? 36 : 56} />
            <div className="min-w-0">
              <div className="font-display text-base font-bold leading-tight sm:text-xl">{state.rules.nights ? NIGHTS[night].name : `Night ${state.night}`}</div>
              <div className="text-xs font-semibold leading-snug sm:text-sm">{state.rules.nights ? NIGHTS[night].text : `First to ${state.rules.goal} lanterns wins.`}</div>
            </div>
          </div>
          <div className="flex shrink-0 justify-center gap-2 sm:col-start-2 sm:row-span-2 sm:row-start-1" role="group" aria-label="The window">
            <button type="button" aria-label={`Draw from the deck, ${state.draw.length} cards`} disabled={!taking || (!state.draw.length && !state.discard.length)} onClick={() => sendMove({ t: "take", from: "deck", count: 1 })}
              className={`relative w-[4.4rem] self-start text-ink disabled:cursor-default sm:w-20 ${taking ? "ss-pick" : ""} ${state.draw.length ? "" : "opacity-40"}`}>
              <Back />
              <span className="absolute -bottom-1 -right-1 rounded-full border-2 border-ink bg-paper px-1 text-[0.65rem] font-extrabold tabular-nums">{state.draw.length}</span>
            </button>
            {state.window.map((id) => {
              const f = state.faces[id];
              const buy = canBuy(id);
              return (
                <button key={id} type="button" disabled={!f || !(taking || buy)} onClick={() => (taking ? sendMove({ t: "take", from: id }) : setPicked({ buy: buying === id ? null : id }))}
                  aria-label={f ? `${taking ? "Take" : buy ? "Buy" : "In the window:"} ${CARDS[f].name}` : "Face-down card"}
                  className={`relative w-[4.4rem] self-start text-ink disabled:cursor-default sm:w-20 ${taking && f ? "ss-pick" : ""} ${buying === id ? "-translate-y-1" : ""}`}>
                  {/* Too dear right now? Still show the price, faded, so it's clear why it can't be bought. */}
                  {f && (buy || (acting && state.actions > 0 && !picked.toss)) && <span title={buy ? undefined : `Costs ${buyPrice(CARDS[f])} coins`} className={`absolute -bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-full border-2 px-1.5 text-[0.65rem] font-extrabold ${buy ? "border-ink bg-butter" : "border-ink/40 bg-paper/80 text-ink-soft"}`}>{buy ? "Buy " : ""}{buyPrice(CARDS[f])}<Coin size={10} /></span>}
                  <div key={f} className="cm-flip">{f ? <BigCard face={f} /> : <Back />}</div>
                </button>
              );
            })}
          </div>
        <div className="self-end rounded-xl bg-paper/90 px-2 py-1 text-ink">{state.log.length > 0 ? (
            <ol className="flex flex-col-reverse gap-0.5 text-sm font-semibold leading-tight text-ink-soft" aria-label="What just happened">
              {state.log.slice(-2).map((e, i, a) => (
                <li key={e.n} className={`flex min-h-6 items-center justify-center gap-1.5 text-center ${i === a.length - 1 ? "toast-in text-ink" : ""}`}><EventIcon e={e} s={state} />{describe(e, name, state)}</li>
              ))}
            </ol>
          ) : <p className="text-center text-sm font-semibold text-ink-soft">The market opens.</p>}</div>
        </div>
      </div>

      <div className={duel ? "grid gap-3 sm:grid-cols-2" : "contents"}>
      {/* My own street sits right under the window, so the tray never hides it behind a crowd. */}
      {me !== null && (
        <div className={`card flex flex-col gap-2 p-3 ${amOut ? "opacity-60" : ""}`}>
          <div className="flex items-center gap-2 font-display font-semibold">Your street <HowTo onClick={() => setRules(true)} /> {status(me)}</div>
          {lanesOf(me, narrow ? 40 : 48)}
        </div>
      )}
      <div className={`grid gap-2 ${others.length === 1 ? "" : others.length === 3 || others.length > 4 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2"}`}>
        {others.map((seat) => {
          const hit = seatTargets.get(seat);
          const hex = getColor(seats[seat].color).hex;
          const turn = play && state.turn === seat;
          return (
            <div key={seat} className={`relative flex min-w-0 flex-col gap-1.5 rounded-2xl border-[3px] p-2 ${turn ? "border-ink shadow-[0_3px_0_var(--color-ink)]" : "border-line"} ${state.out[seat] ? "opacity-50" : ""} ${hit ? "ss-pick" : ""}`}
              style={{ background: `color-mix(in srgb, ${hex} ${turn ? 26 : 12}%, var(--color-paper))` }}>
              <button type="button" className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-left" onClick={hit ?? (() => setPeek(seat))} aria-label={hit ? `Choose ${plain(seat)}` : `Look at ${plain(seat)}'s street`}>
                <Sprite sprite={seats[seat].sprite} color={seats[seat].color} size={22} bounce={turn} className={state.out[seat] ? "grayscale" : ""} />
                <span className="min-w-0 max-w-full truncate font-display text-sm font-semibold">{name(seat)}</span>
                {isBot(state.players[seat]) && !narrow && <Tag>Bot</Tag>}
                {state.out[seat] ? <Tag>Out</Tag> : !isOnline(seat) && <Tag>Offline</Tag>}
                {ask?.waiting[seat] && <Tag tone="berry">Deciding</Tag>}
                {over && state.winner === seat && <Tag tone="mint">Winner</Tag>}
                <span className="flex items-center gap-0.5 text-xs font-extrabold text-ink-soft" title={`${state.hands[seat].length} cards in hand`}><span className="block w-3"><MiniBack /></span>{state.hands[seat].length}</span>
                {status(seat)}
              </button>
              {lanesOf(seat, tile)}
            </div>
          );
        })}
      </div>

      </div>

      {/* Stays in reach at the bottom. On a phone held sideways there is no room for that, so it goes on top and scrolls along. */}
      <div className="card sticky bottom-0 z-20 flex flex-col gap-2 rounded-b-none [@media(max-height:500px)]:static [@media(max-height:500px)]:-order-1 [@media(max-height:500px)]:rounded-b-[var(--radius-chunk)] px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-3" style={asked ? { background: "#ffe3e0" } : undefined}>
        {asked && ask && state.rules.reply > 0 && asked.owl === null && (
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" aria-hidden><div key={ask.n} className="ss-clock h-full bg-berry" style={{ animationDuration: `${state.rules.reply}s` }} /></div>
            <Countdown key={ask.n} secs={state.rules.reply} />
          </div>
        )}
        <div className="flex max-h-[48dvh] bg-inherit [@media(max-height:500px)]:max-h-none flex-col gap-1.5 overflow-y-auto px-1">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 font-display text-base font-semibold leading-tight sm:text-lg" aria-live="polite">{title}</p>
            {myTurn && !asked && state.toTake === 0 && (
              <span className="flex shrink-0 gap-1" title={`${state.actions} actions left`} aria-label={`${state.actions} actions left`}>
                {Array.from({ length: night === "long" ? 4 : 3 }, (_, i) => <i key={i} className={`h-3.5 w-3.5 rounded-full border-2 border-ink transition-colors ${i < state.actions ? "bg-berry" : "bg-line"}`} />)}
              </span>
            )}
          </div>
          {text && <p className="text-sm font-semibold leading-snug text-ink-soft">{text}</p>}
          {groups.map((g, i) => g.choices.length > 0 && (
            <div key={i} className={`flex flex-wrap items-center gap-1.5 pb-1 ${i > 0 && i === groups.length - 1 ? "sticky bottom-0 bg-inherit pt-1" : ""}`}>
              {g.label && <span className="min-w-9 text-xs font-extrabold text-ink-soft">{g.label}</span>}
              {g.choices.map((c) => (
                <button key={c.key} type="button" data-choice={c.key} disabled={c.key === "pay" && !covered} onClick={c.run}
                  className={`btn btn-small min-h-11 gap-1.5 ${c.tone === "primary" ? "btn-primary" : c.tone === "mint" ? "btn-mint" : "btn-secondary"}`}>{c.label}</button>
              ))}
            </div>
          ))}
        </div>
        {me !== null && !amOut && (
          <div className="flex flex-col gap-1" role="group" aria-label="Your hand">
            {handIds.length === 0 && <p className="py-3 text-sm font-semibold text-ink-soft">Your hand is empty. You&apos;ll take 4 next turn.</p>}
            {handRows.map((row, k) => (
              <div key={k} className="flex justify-center px-1 pt-2">
                {row.map((id, i) => {
                  const f = faceOf(id);
                  const a = arrival(id);
                  const up = card === id || picked.toss?.includes(id);
                  return (
                    <div key={id} className={`relative min-w-0 ${i === row.length - 1 ? "shrink-0" : "shrink"} ${i ? "ml-1 sm:ml-2" : ""} ${up ? "z-10" : ""}`}>
                      <div className={a.className} style={a.style}>
                        <button type="button" onClick={() => tapHand(id)} aria-pressed={!!up} aria-label={f ? CARDS[f].name : "Face-down card"}
                          className={`block w-[4.1rem] transition-transform duration-150 sm:w-20 ${up ? "-translate-y-2.5 drop-shadow-[0_4px_0_#3d2c3e66]" : "hover:-translate-y-1"} ${picked.toss?.includes(id) ? "opacity-60" : ""}`}>
                          {f ? <BigCard face={f} /> : <Back />}
                        </button>
                        {picked.toss?.includes(id) && <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/3 -translate-x-1/2 -rotate-12 rounded-md border-2 border-ink bg-berry px-1.5 font-display text-xs font-bold text-white shadow-[0_2px_0_var(--color-ink)]">Toss</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>

      {rules && <Rules state={state} onClose={() => setRules(false)} />}
      {peek !== null && <Peek state={state} seat={peek} title={`${plain(peek)}'s street`} onClose={() => setPeek(null)} />}
    </div>
  );
}

/** Seconds left to answer, counted on this device (the dealer's clock decides, a moment later). */
function Countdown({ secs }: { secs: number }) {
  const [left, setLeft] = useState(secs);
  useEffect(() => {
    const end = Date.now() + secs * 1000;
    const id = setInterval(() => setLeft(Math.max(0, Math.ceil((end - Date.now()) / 1000))), 250);
    return () => clearInterval(id);
  }, [secs]);
  return <span className={`shrink-0 text-xs font-extrabold tabular-nums ${left <= 5 ? "text-berry" : "text-ink-soft"}`}>{left ? `${left}s to answer` : "Time's up…"}</span>;
}

/** Coins, with what just changed floating up from them. */
function Purse({ coins }: { coins: number }) {
  const [seen, setSeen] = useState({ coins, change: 0, k: 0 });
  if (seen.coins !== coins) setSeen({ coins, change: coins - seen.coins, k: seen.k + 1 });
  return (
    <span className="relative">
      <b key={`c${coins}`} className="cm-bump">{coins}</b>
      {seen.change !== 0 && <span key={`d${seen.k}`} aria-hidden className={`ss-float pointer-events-none absolute -top-3 right-0 z-10 rounded-full border-2 border-ink px-1 text-xs ${seen.change > 0 ? "bg-mintbg" : "bg-berry text-white"}`}>{seen.change > 0 ? "+" : "−"}{Math.abs(seen.change)}</span>}
    </span>
  );
}

const HowTo = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className="min-h-9 rounded-full border-2 border-ink bg-butter px-2.5 text-xs font-extrabold active:translate-y-0.5">How to play</button>
);

/** The picture that goes with something that happened. */
function EventIcon({ e, s }: { e: Ev & { n: number }; s: State }) {
  if (e.k === "trick") return <span className="block h-6 w-6 shrink-0"><TrickIcon trick={e.trick} /></span>;
  if (e.k === "owl") return <span className="block h-6 w-6 shrink-0"><TrickIcon trick="owl" /></span>;
  if (e.k === "night") return <NightIcon night={e.night} size={22} />;
  if (e.k === "lit") return <Lantern size={17} />;
  if ((e.k === "paid" && e.coins > 0) || e.k === "sell") return <Coin size={18} />;
  if ("id" in e && e.id !== undefined && s.faces[e.id]) return <CardIcon face={s.faces[e.id]} size={22} />;
  return null;
}

const MiniBack = () => <span className="block aspect-[5/7] w-full rounded-[2px] border-[1.5px] border-ink bg-[#6a5a94]" />;

/** A street: each lane's stalls side by side, glowing once lit. */
function LaneList({ state, seat, size, stallTargets, laneTargets, onCart, cart }: {
  state: State; seat: number; size: number;
  stallTargets: Map<number, () => void>; laneTargets: Map<number, () => void>;
  onCart?: (id: number) => void; cart: number | null;
}) {
  const lanes = state.lanes[seat];
  if (!lanes.length) return <p className="py-1 text-xs font-bold text-ink-soft">No stalls yet</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {lanes.map((l) => {
        const { size: full, hex, name, lanterns } = TRADES[l.trade];
        const lit = isLit(state, l);
        const hitLane = laneTargets.get(l.id);
        return (
          <div key={l.id} role={hitLane ? "button" : undefined} tabIndex={hitLane ? 0 : undefined} onClick={hitLane} title={`${name}: ${l.cards.length} of ${full}, fee ${feeOf(state, l)}`}
            onKeyDown={hitLane ? (e) => { if (e.key === "Enter") { e.stopPropagation(); hitLane(); } } : undefined}
            className={`rounded-lg border-2 border-ink/60 p-1 ${lit ? "ss-lit" : ""} ${hitLane ? "ss-pick" : ""}`} style={lit ? undefined : { background: `color-mix(in srgb, ${hex} 22%, var(--color-paper))` }}>
            <div className="flex">
              {l.cards.map((id, i) => {
                const hit = stallTargets.get(id);
                const isCart = cardOf(state, id)?.kind === "cart";
                const run = hit ?? (isCart && onCart ? () => onCart(id) : undefined);
                const t = <StallTile face={state.faces[id]} size={size} />;
                return (
                  <div key={id} className={`cm-book ${i ? "ml-0.5" : ""}`}>
                    {run ? <button type="button" onClick={(e) => { e.stopPropagation(); run(); }} aria-label={`${hit ? "Choose" : "Move"} ${cardOf(state, id)?.name}`} className={`relative block ${hit ? "ss-pick" : ""} ${cart === id ? "-translate-y-1" : ""}`}>
                      {t}{!hit && <span className="absolute -right-1 -top-1.5 rounded-full border-2 border-ink bg-butter px-0.5 text-[0.55rem] font-black leading-tight">↔</span>}
                    </button> : t}
                  </div>
                );
              })}
              {Array.from({ length: Math.max(0, full - l.cards.length) }, (_, i) => <span key={`e${i}`} className="ml-0.5 rounded-md border-2 border-dashed border-ink/30" style={{ width: size * 0.42, height: size * 1.16 }} />)}
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-1 text-[0.65rem] font-extrabold leading-none">
              <span className="flex items-center gap-0.5"><Coin size={11} />{feeOf(state, l)}{l.neon !== null && <span className="rounded bg-[#4a3a63] px-0.5 text-[#ff9be0]">NEON</span>}</span>
              <span className="flex" title={`${lanterns} lantern${lanterns > 1 ? "s" : ""}`}>{Array.from({ length: lanterns }, (_, i) => <Lantern key={i} lit={lit} size={9} />)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A closer look at someone's street, with names and fees spelled out. */
function Peek({ state, seat, title, onClose }: { state: State; seat: number; title: string; onClose: () => void }) {
  return (
    <div className="result-backdrop fixed inset-0 z-30 grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="card pop-in max-h-[80dvh] w-full max-w-md overflow-y-auto p-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-display text-xl font-bold">{title}</h2>
        <p className="mb-2 flex items-center gap-1 text-sm font-semibold text-ink-soft"><Coin />{state.coins[seat]} · {lanternsOf(state, seat)} of {state.rules.goal} lanterns · {state.hands[seat].length} cards in hand</p>
        {!state.lanes[seat].length && <p className="font-semibold text-ink-soft">No stalls yet.</p>}
        <ul className="flex flex-col gap-2">
          {state.lanes[seat].map((l) => (
            <li key={l.id} className="rounded-xl border-2 border-ink p-2" style={{ background: isLit(state, l) ? "#fff3c4" : `color-mix(in srgb, ${TRADES[l.trade].hex} 18%, var(--color-paper))` }}>
              <div className="flex items-center gap-1.5 font-display font-semibold"><TradeIcon trade={l.trade} size={22} />{TRADES[l.trade].name}<span className="ml-auto text-sm">{isLit(state, l) ? "Lit" : `${l.cards.length}/${TRADES[l.trade].size}`} · fee {feeOf(state, l)}</span></div>
              <p className="text-sm font-semibold text-ink-soft">{l.cards.map((id) => cardOf(state, id)?.name).join(", ")}{l.neon !== null ? " · Neon Sign" : ""}</p>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary btn-small mt-3 min-h-11 w-full" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

function describe(e: Ev, name: (s: number) => string, s: State): string {
  const who = "by" in e ? name(e.by) : "";
  const obj = (p: number) => (name(p) === "You" ? "you" : name(p));
  const poss = (p: number) => (name(p) === "You" ? "your" : `${name(p)}'s`);
  const card = (id: number) => cardOf(s, id)?.name ?? "a card";
  switch (e.k) {
    case "open": return `${who} opened ${card(e.id)} (${TRADES[e.trade].name}).`;
    case "sell": return `${who} sold ${card(e.id)} for ${e.coins}.`;
    case "trick":
      switch (e.trick) {
        case "rush": return `${who} called Rush Hour: ${TRADES[e.trade!].name}, ${e.due} each.`;
        case "critic": return `${who} sent the Food Critic to ${obj(e.seat!)}: ${e.due} coins.`;
        case "magpie": return `${who} sent a Magpie after ${poss(e.seat!)} ${card(e.id!)}.`;
        case "swap": return `${who} went to the Trading Post for ${poss(e.seat!)} ${card(e.id!)}.`;
        case "cut": return `${who} went for ${poss(e.seat!)} fuse box.`;
        case "delivery": return `${who} got a delivery: 2 cards.`;
        case "otter": return `${who} met the Lucky Otter: ${e.coins} coin${e.coins === 1 ? "" : "s"}.`;
        case "neon": return `${who} hung a Neon Sign on ${name(e.by) === "You" ? "your" : "their"} ${TRADES[e.trade!].name} lane.`;
        default: return "";
      }
    case "paid": return `${who} paid ${obj(e.to)} ${[e.coins || !e.stalls.length ? `${e.coins} coin${e.coins === 1 ? "" : "s"}` : "", ...e.stalls.map(card)].filter(Boolean).join(" + ")}.`;
    case "broke": return `${who} had nothing to pay with.`;
    case "owl": return `${who} sent a Night Owl: nothing doing, ${obj(e.to)}!`;
    case "took": return `${who} took ${card(e.id)} from ${obj(e.from)}.`;
    case "swapped": return `${who} swapped ${card(e.mine)} for ${poss(e.from)} ${card(e.id)}.`;
    case "cut": return `${who} put out ${poss(e.from)} lane. ${card(e.id)} went back to hand.`;
    case "window": return `${who} took ${card(e.id)} from the window.`;
    case "buy": return `${who} bought ${card(e.id)} for ${e.coins}.`;
    case "lit": return `${who} lit the ${TRADES[e.trade].name} lane!`;
    case "night": return `Night falls: ${NIGHTS[e.night].name}.`;
    case "drop": return `${name(e.seat)} left the market.`;
    case "redeal": return `${name(e.seat)} dealt a fresh game.`;
  }
}
