"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fullDeck, type Face } from "./cards";
import type { State } from "./logic";
import { DealerDeck, cryptoReady, loadKeyPair, open, seal, sweep, type KeyPair, type Sealed } from "../shared/cards/secret";

type Signal = { t: "ask" } | { t: "see"; to: string; box: Sealed };
export type Known = Record<number, { face: Face; at: number }>;

/**
 * Wires up the private side of a round:
 *  - every seated player publishes a public key once;
 *  - the dealer's device answers pending reveals and private "ask"s;
 *  - everyone else asks the dealer for the faces they're allowed to see.
 * Returns the faces this device has privately learned, with when it learned them.
 */
export function useSecrets({ state, myId, mySeat, roundKey, sendMove, sendSignal, onSignal, moveCount }: {
  state: State;
  myId: string;
  mySeat: number | null;
  roundKey: string;
  moveCount: number;
  sendMove: (m: unknown) => void;
  sendSignal: (d: unknown) => void;
  onSignal: (cb: (from: string, data: unknown) => void) => () => void;
}) {
  const seated = mySeat !== null && !state.out[mySeat];
  const isDealer = mySeat === state.dealer;
  const dealerId = state.players[state.dealer];
  const [keys, setKeys] = useState<KeyPair | null>(null);
  const [known, setKnown] = useState<Known>({});
  const [broken, setBroken] = useState(false);
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; });

  const deck = useMemo(
    () => (isDealer && typeof window !== "undefined" ? new DealerDeck(`cambio:${roundKey}:deck`, fullDeck(state.rules.jokers)) : null),
    [isDealer, roundKey, state.rules.jokers],
  );

  // My key pair for this round.
  useEffect(() => {
    if (mySeat === null) return;
    if (!cryptoReady()) { queueMicrotask(() => setBroken(true)); return; }
    sweep("cambio", roundKey);
    let live = true;
    loadKeyPair(`cambio:${roundKey}:key:${myId}`).then((k) => { if (live) setKeys(k); }, () => { if (live) setBroken(true); });
    return () => { live = false; };
  }, [mySeat, roundKey, myId]);

  // Publish it (again, if the first one didn't land).
  const published = !!state.keys[myId];
  useEffect(() => {
    if (!keys || !seated || published) return;
    sendMove({ t: "key", pub: keys.pub });
    const t = setInterval(() => sendMove({ t: "key", pub: keys.pub }), 3000);
    return () => clearInterval(t);
  }, [keys, seated, published, sendMove]);

  // Dealer: answer public reveals.
  const pending = state.pending;
  useEffect(() => {
    if (!deck || !pending) return;
    const ids = pending.kind === "final" ? pending.ids : [pending.id];
    const send = () => {
      const faces = ids.map((id) => deck.faceOf(id, stateRef.current));
      if (faces.some((f) => !f)) return;
      sendMove({ t: "reveal", ids, faces });
    };
    send();
    const t = setInterval(send, 2500);
    return () => clearInterval(t);
  }, [deck, pending, moveCount, sendMove]);

  // Dealer: see my own grants directly.
  const myGrants = state.grants[myId];
  const grantKey = (myGrants ?? []).join(",");
  useEffect(() => {
    if (!deck || !myGrants?.length) return;
    const add: Known = {};
    for (const id of myGrants) {
      const f = deck.faceOf(id, stateRef.current);
      if (f) add[id] = { face: f, at: Date.now() };
    }
    queueMicrotask(() => setKnown((k) => ({ ...k, ...add })));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- grantKey tracks the ids
  }, [deck, grantKey]);

  // A fresh grant (say, peeking the same card again) should show the card afresh.
  useEffect(() => {
    if (deck || !myGrants?.length) return;
    queueMicrotask(() => setKnown((k) => {
      const next = { ...k };
      for (const id of myGrants) delete next[id];
      return next;
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- grantKey tracks the ids
  }, [deck, grantKey]);

  // Signals: the dealer answers asks; everyone else opens answers meant for them.
  useEffect(() => onSignal((from, raw) => {
    const msg = raw as Signal;
    if (!msg || typeof msg !== "object") return;
    const s = stateRef.current;
    if (msg.t === "ask" && deck && keys) {
      const ids = s.grants[from];
      const pub = s.keys[from];
      if (!ids?.length || !pub || from === myId) return;
      const faces: Record<number, Face> = {};
      for (const id of ids) { const f = deck.faceOf(id, s); if (f) faces[id] = f; }
      void seal(keys, pub, faces).then((box) => sendSignal({ t: "see", to: from, box } satisfies Signal));
    } else if (msg.t === "see" && msg.to === myId && from === s.players[s.dealer] && keys) {
      const dealerPub = s.keys[from];
      if (!dealerPub) return;
      void open<Record<number, Face>>(keys, dealerPub, msg.box).then((faces) => {
        if (!faces) return;
        const now = Date.now();
        setKnown((k) => {
          const next = { ...k };
          for (const [id, face] of Object.entries(faces)) if (!next[+id] || next[+id].face !== face) next[+id] = { face, at: now };
          return next;
        });
      });
    }
  }), [onSignal, deck, keys, myId, sendSignal]);

  // Others: ask the dealer for anything I'm allowed to see but haven't seen.
  const missing = !isDealer && !!keys && !!state.keys[dealerId] && published && (myGrants ?? []).some((id) => !known[id]);
  useEffect(() => {
    if (!missing) return;
    sendSignal({ t: "ask" } satisfies Signal);
    const t = setInterval(() => sendSignal({ t: "ask" } satisfies Signal), 1500);
    return () => clearInterval(t);
  }, [missing, grantKey, sendSignal]);

  return { known, broken, ready: !!keys && published, deck };
}
