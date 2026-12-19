"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Face } from "./deck";
import { DealerDeck, cryptoReady, loadKeyPair, open, seal, sweep, type DeckView, type KeyPair, type Sealed } from "./secret";

/**
 * The public side of a card game where each player holds a private hand.
 * Cards are ids (positions in the dealer's secret shuffle); only the dealer's
 * device knows which face each id is.
 */
export type HiddenTable = DeckView & {
  players: string[];
  /** Seat whose device holds the shuffled deck (and plays the bots). */
  dealer: number;
  /** Public ECDH key of each human player, base64 raw P-256. */
  keys: Record<string, string>;
  /** Card ids each player may see privately right now (by playerId), e.g. their hand. */
  grants: Record<string, number[]>;
  /** Bumped whenever a fresh deck is shuffled (a new hand in the same round). */
  deal: number;
};

type Signal = { t: "ask"; deal: number } | { t: "see"; deal: number; boxes: Record<string, Sealed> };

/** A key move every hidden-hand game accepts: `{ t: "key", pub }`. Returns false if it isn't allowed. */
export function acceptKey(s: { keys: Record<string, string> }, by: string, pub: unknown): boolean {
  if (s.keys[by] || typeof pub !== "string" || pub.length > 200) return false;
  s.keys = { ...s.keys, [by]: pub };
  return true;
}

/**
 * Wires up the private side of a round:
 *  - every seated human publishes a public key once (a `{ t: "key", pub }` move);
 *  - the dealer's device pushes each player the faces of their grants, end-to-end
 *    encrypted, whenever their grants change (batched into one message);
 *  - anyone missing a face asks again until it arrives.
 * Returns `faceOf`, which gives the face this device may show for a card id (public faces
 * plus my private ones), and the dealer's `deck` (null elsewhere) for resolving game events.
 */
export function useHiddenHands({ prefix, state, cards, myId, mySeat, roundKey, sendMove, sendSignal, onSignal }: {
  /** Storage key prefix, unique per game. */
  prefix: string;
  state: HiddenTable;
  /** Every face in this game's deck. */
  cards: Face[];
  myId: string;
  mySeat: number | null;
  roundKey: string;
  sendMove: (m: unknown) => void;
  sendSignal: (d: unknown) => void;
  onSignal: (cb: (from: string, data: unknown) => void) => () => void;
}) {
  const isDealer = mySeat === state.dealer;
  const deal = state.deal;
  const [keys, setKeys] = useState<KeyPair | null>(null);
  const [known, setKnown] = useState<{ deal: number; faces: Record<number, Face> }>({ deal, faces: {} });
  const [broken, setBroken] = useState(false);
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; });

  const cardsKey = cards.length;
  const deck = useMemo(
    () => (isDealer && typeof window !== "undefined" ? new DealerDeck(`${prefix}:${roundKey}:${deal}:deck`, cards) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the deck's contents only change with its size
    [isDealer, prefix, roundKey, deal, cardsKey],
  );

  // My key pair for this round.
  useEffect(() => {
    if (mySeat === null) return;
    if (!cryptoReady()) { queueMicrotask(() => setBroken(true)); return; }
    sweep(prefix, roundKey);
    let live = true;
    loadKeyPair(`${prefix}:${roundKey}:key:${myId}`).then((k) => { if (live) setKeys(k); }, () => { if (live) setBroken(true); });
    return () => { live = false; };
  }, [mySeat, prefix, roundKey, myId]);

  // Publish it (again, if the first one didn't land).
  const published = !!state.keys[myId];
  useEffect(() => {
    if (!keys || mySeat === null || published) return;
    sendMove({ t: "key", pub: keys.pub });
    const t = setInterval(() => sendMove({ t: "key", pub: keys.pub }), 3000);
    return () => clearInterval(t);
  }, [keys, mySeat, published, sendMove]);

  // ---- dealer: push everyone their faces ------------------------------------------
  const sent = useRef<Record<string, string>>({});
  const flush = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePush = useRef<() => void>(() => {});
  useEffect(() => {
    schedulePush.current = () => {
      if (!deck || !keys || flush.current) return;
      flush.current = setTimeout(async () => {
        flush.current = null;
        const s = stateRef.current;
        const boxes: Record<string, Sealed> = {};
        for (const pid of s.players) {
          const pub = s.keys[pid];
          if (pid === myId || !pub) continue;
          const ids = [...(s.grants[pid] ?? [])].sort((a, b) => a - b);
          const sig = `${s.deal}|${ids.join(",")}`;
          if (sent.current[pid] === sig || !ids.length) continue;
          const faces: Record<number, Face> = {};
          for (const id of ids) { const f = deck.faceOf(id, s); if (f) faces[id] = f; }
          boxes[pid] = await seal(keys, pub, faces);
          sent.current[pid] = sig;
        }
        if (Object.keys(boxes).length) sendSignal({ t: "see", deal: s.deal, boxes } satisfies Signal);
      }, 60);
    };
  }, [deck, keys, myId, sendSignal]);
  useEffect(() => () => { if (flush.current) clearTimeout(flush.current); }, []);

  const grantSig = JSON.stringify(state.grants) + Object.keys(state.keys).join(",");
  useEffect(() => { schedulePush.current(); }, [grantSig, deck, keys]);

  // ---- signals ------------------------------------------------------------------------
  useEffect(() => onSignal((from, raw) => {
    const msg = raw as Signal;
    if (!msg || typeof msg !== "object") return;
    const s = stateRef.current;
    if (msg.t === "ask" && deck) {
      if (msg.deal !== s.deal || from === myId) return;
      delete sent.current[from];
      schedulePush.current();
    } else if (msg.t === "see" && !deck && keys && msg.deal === s.deal && from === s.players[s.dealer]) {
      const box = msg.boxes?.[myId];
      const dealerPub = s.keys[from];
      if (!box || !dealerPub) return;
      void open<Record<number, Face>>(keys, dealerPub, box).then((faces) => {
        if (!faces) return;
        setKnown((k) => {
          const base = k.deal === msg.deal ? k.faces : {};
          const next = { ...base };
          for (const [id, face] of Object.entries(faces)) next[+id] = face;
          return { deal: msg.deal, faces: next };
        });
      });
    }
  }), [onSignal, deck, keys, myId]);

  const myGrants = state.grants[myId];
  const mine = known.deal === deal ? known.faces : {};
  const dealerId = state.players[state.dealer];
  const missing = !deck && !!keys && published && !!state.keys[dealerId] && (myGrants ?? []).some((id) => !mine[id] && !(id in state.faces));
  const grantKey = (myGrants ?? []).join(",");
  useEffect(() => {
    if (!missing) return;
    // Give the dealer's push a moment before asking.
    const ask = () => sendSignal({ t: "ask", deal } satisfies Signal);
    const first = setTimeout(ask, 700);
    const t = setInterval(ask, 1800);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [missing, grantKey, deal, sendSignal]);

  /** The face this device may show for a card: public, or privately granted to me. */
  const faceOf = (id: number): Face | null => {
    if (id in state.faces) return state.faces[id];
    if (!(myGrants ?? []).includes(id)) return null;
    if (deck) return deck.faceOf(id, state);
    return mine[id] ?? null;
  };

  return { faceOf, deck, broken, ready: !!keys && published };
}
