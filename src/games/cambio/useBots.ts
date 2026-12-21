"use client";

import { useEffect, useRef } from "react";
import { botGive, botStick, botTurn, type BotMemory } from "./bots";
import { isBot, type Move, type State } from "./logic";
import type { DealerDeck } from "../shared/cards/secret";

/** On the dealer's device only: remember what each bot has been shown, and play their moves. */
export function useBots({ state, deck, roundKey, moveCount, sendMove }: {
  state: State;
  deck: DealerDeck | null;
  roundKey: string;
  moveCount: number;
  sendMove: (m: Move) => void;
}) {
  const memRef = useRef<Record<string, BotMemory> | null>(null);
  // A fresh deal (the dealer's device left) starts the bots' memory over: card ids start over too.
  const storeKey = `cambio:${roundKey}:${state.deal ?? 0}:bots`;
  const memKey = useRef(storeKey);
  const bots = state.players.map((id, seat) => ({ id, seat })).filter((b) => isBot(b.id));

  useEffect(() => {
    if (!deck || !bots.length) return;
    if (memKey.current !== storeKey) { memKey.current = storeKey; memRef.current = null; }
    if (!memRef.current) {
      try { memRef.current = JSON.parse(sessionStorage.getItem(storeKey) ?? "null") ?? {}; } catch { memRef.current = {}; }
    }
    const mem = memRef.current!;
    // Record what each bot is allowed to see right now.
    let changed = false;
    for (const b of bots) {
      const m = (mem[b.id] ??= {});
      for (const id of state.grants[b.id] ?? []) {
        if (m[id]) continue;
        const f = deck.faceOf(id, state);
        if (f) { m[id] = f; changed = true; }
      }
    }
    if (changed) try { sessionStorage.setItem(storeKey, JSON.stringify(mem)); } catch { /* full */ }

    if (state.phase !== "play" || state.pending) return;
    let move: { seat: number; move: Move } | null = null;
    let delay = 900 + Math.random() * 700;
    for (const b of bots) {
      const g = botGive(state, b.seat, mem[b.id] ?? {});
      if (g) { move = { seat: b.seat, move: g }; break; }
    }
    if (!move && isBot(state.players[state.turn]) && !state.out[state.turn]) {
      const m = botTurn(state, state.turn, mem[state.players[state.turn]] ?? {});
      if (m) move = { seat: state.turn, move: m };
    }
    if (!move) {
      // Sticks: a beat slower than a quick human, and bots don't always spot them.
      for (const b of bots) {
        const m = botStick(state, b.seat, mem[b.id] ?? {});
        if (m && Math.random() < 0.8) { move = { seat: b.seat, move: m }; delay = 1400 + Math.random() * 1600; break; }
      }
    }
    if (!move) return;
    const chosen = move;
    const t = setTimeout(() => sendMove({ t: "bot", seat: chosen.seat, move: chosen.move }), delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-plan on every new move
  }, [deck, moveCount, state, storeKey]);
}
