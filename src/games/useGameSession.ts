"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PlayerPresence } from "@/lib/backend";
import { getGame } from "./registry";
import { randomSeed } from "./rng";
import { champion, digestOf, digestWants, insertAt, isNewer, mergeMoves, nextSeq, sameDigest, tally, type GameMsg, type GameSession, type MoveEnvelope } from "./session";
import type { Outcome, Seat, Settings } from "./types";

type LobbyLike = {
  myId: string | null;
  isHost: boolean;
  connected: boolean;
  phase: string;
  lobby: { host_id: string | null } | null;
  players: PlayerPresence[];
  subscribeGame: (fn: (msg: unknown) => void) => () => void;
  actions: { sendGame: (msg: unknown) => unknown };
};

const storeKey = (code: string) => `gn-game:${code}`;
const SYNC_EVERY_MS = 8_000;
/** Don't ask for the full session more often than this (the next digest heals anything missed). */
const REQ_GAP_MS = 1_500;
/** How long to wait for an out-of-order message to turn up before fetching the full session. */
const SETTLE_MS = 600;

// Replaying moves is cheap, but cache per session object so renders don't redo it.
const stateCache = new WeakMap<GameSession, unknown>();
export function stateOf(session: GameSession): unknown {
  if (stateCache.has(session)) return stateCache.get(session);
  const game = getGame(session.gameId);
  if (!game) return null;
  let state = game.init({
    settings: session.settings,
    seed: session.seed,
    players: session.seats.map((s) => s.playerId),
    first: session.first,
    round: session.round,
  });
  for (const env of session.moves) {
    // Moves that landed after the round was decided (possible once late moves are
    // slotted into place) don't count, just like when they arrive live.
    if (game.outcome(state)) break;
    state = game.apply(state, env.move, env.by) ?? state;
  }
  stateCache.set(session, state);
  return state;
}

function loadSession(code: string): GameSession | null {
  try { return JSON.parse(sessionStorage.getItem(storeKey(code)) ?? "null"); } catch { return null; }
}

export function useGameSession(code: string, lobby: LobbyLike) {
  const { myId, isHost, connected, phase, subscribeGame } = lobby;
  const [session, setSession] = useState<GameSession | null>(null);
  const [browsing, setBrowsingState] = useState<string | null>(null);
  const sessionRef = useRef<GameSession | null>(null);
  const sendRef = useRef(lobby.actions.sendGame);
  const myIdRef = useRef(myId);
  const hostIdRef = useRef(lobby.lobby?.host_id ?? null);
  const browsingRef = useRef<string | null>(null);
  /** Every match this tab has held, so stragglers from an old one aren't mistaken for a newer one. */
  const seenIds = useRef(new Set<string>());
  const signalListeners = useRef(new Set<(from: string, data: unknown) => void>());

  useEffect(() => {
    sendRef.current = lobby.actions.sendGame;
    myIdRef.current = myId;
    hostIdRef.current = lobby.lobby?.host_id ?? null;
    browsingRef.current = browsing;
  });

  const send = useCallback((msg: GameMsg) => { void sendRef.current(msg); }, []);

  const commit = useCallback((next: GameSession) => {
    sessionRef.current = next;
    seenIds.current.add(next.id);
    setSession(next);
    try { sessionStorage.setItem(storeKey(code), JSON.stringify(next)); } catch { /* storage full */ }
  }, [code]);

  // Pick up where this tab left off after a refresh.
  useEffect(() => {
    const saved = loadSession(code);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring from sessionStorage after mount
    if (saved) commit(saved);
  }, [code, commit]);

  /**
   * `cur` plus `env`, or null if it doesn't belong. Our own moves must be legal now. Someone
   * else's (with a `seq`) was legal on their device, which keeps it, so we keep it too even if a
   * move that crossed it on the wire makes it a no-op here: replay skips it on every device alike,
   * and the histories stay equal instead of needing a full-session fetch to agree again.
   */
  const tryApply = useCallback((cur: GameSession, env: MoveEnvelope, remote = false): GameSession | null => {
    if (cur.status !== "playing" || cur.moves.some((m) => m.id === env.id)) return null;
    const game = getGame(cur.gameId);
    if (!game) return null;
    const at = insertAt(cur.moves, env);
    if (at < cur.moves.length) {
      // Someone moved at the same moment as a move we already have, and theirs
      // comes first in the agreed order: slot it in and replay, so every device
      // ends up with the same history instead of silently dropping one move.
      return { ...cur, moves: [...cur.moves.slice(0, at), env, ...cur.moves.slice(at)] };
    }
    const state = stateOf(cur);
    const keep = remote && env.seq !== undefined;
    const next = game.outcome(state) ? null : game.apply(state, env.move, env.by);
    if (next === null && !keep) return null;
    const out = { ...cur, moves: [...cur.moves, env] };
    stateCache.set(out, next ?? state);
    return out;
  }, []);

  // Incoming game traffic.
  useEffect(() => {
    const me = () => myIdRef.current ?? "";
    let jitter: ReturnType<typeof setTimeout> | null = null;
    let lastReq = 0;
    let lastNudge = 0;
    // Short waits before deciding we really missed something (see below).
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const soon = (fn: () => void) => {
      const t = setTimeout(() => { timers.delete(t); fn(); }, SETTLE_MS);
      timers.add(t);
    };
    // Ask one player (`to`) for the full session, at most once per REQ_GAP_MS.
    const request = (to: string) => {
      const now = Date.now();
      if (now - lastReq < REQ_GAP_MS) return;
      lastReq = now;
      send({ kind: "sync-req", from: me(), to });
    };
    const unsub = subscribeGame((raw) => {
      const msg = raw as GameMsg;
      const cur = sessionRef.current;
      switch (msg.kind) {
        case "session":
        case "sync": {
          const inc = msg.session;
          if (cur && inc.id === cur.id && inc.stamp === cur.stamp) {
            // Same round: keep every move either of us has (nothing gets lost).
            const moves = mergeMoves(cur.moves, inc.moves);
            if (moves !== cur.moves) commit({ ...cur, moves });
            else if (isNewer(inc, cur)) commit(inc);
            // We hold moves the sender lacks (say, made while our connection was down):
            // say so now rather than at our next 8 s digest, so they ask for them.
            const now = Date.now();
            if (moves.length > inc.moves.length && msg.from !== me() && now - lastNudge >= REQ_GAP_MS) {
              lastNudge = now;
              send({ kind: "digest", from: me(), digest: digestOf(sessionRef.current!) });
            }
          } else if (isNewer(inc, cur)) commit(inc);
          // Someone already sent the room what we were about to send: stay quiet.
          const after = sessionRef.current;
          if (jitter && after && sameDigest(digestOf(after), digestOf(inc))) {
            clearTimeout(jitter);
            jitter = null;
          }
          break;
        }
        case "digest": {
          if (msg.from === me()) break;
          // A player's periodic summary. Only fetch the full session if theirs is ahead of ours.
          const mine = cur ? digestOf(cur) : null;
          // (After a beat: a move they've seen may still be on its way to us.)
          if (digestWants(msg.digest, mine)) soon(() => {
            const now = sessionRef.current;
            if (digestWants(msg.digest, now ? digestOf(now) : null)) request(msg.from);
          });
          // They're still on a match the host has since moved past (say they missed "End, back to
          // lobby", after which nobody sends digests any more): the host tells them, and they ask.
          else if (mine && mine.stamp > msg.digest.stamp && hostIdRef.current === me()) {
            const now = Date.now();
            if (now - lastNudge >= REQ_GAP_MS) {
              lastNudge = now;
              send({ kind: "digest", from: me(), digest: mine });
            }
          }
          break;
        }
        case "move": {
          if (!cur || cur.id !== msg.sessionId || cur.round !== msg.round) {
            // A straggler from a round or match we've already moved past: nothing to fetch.
            if (cur && cur.id === msg.sessionId && msg.round < cur.round) break;
            if (cur && cur.id !== msg.sessionId && seenIds.current.has(msg.sessionId)) break;
            // Usually the host's new session is just a moment behind this move: give it
            // a beat to land before asking for the whole thing.
            soon(() => {
              const now = sessionRef.current;
              if (now && now.id === msg.sessionId && now.round === msg.round) {
                const next = tryApply(now, msg.env, true);
                if (next) commit(next);
              } else if (!now || now.id !== msg.sessionId || now.round < msg.round) request(msg.from);
            });
            break;
          }
          const next = tryApply(cur, msg.env, true);
          if (next) commit(next);
          // Missed a move in between? Ask the mover, who has the full history.
          const gap = msg.env.seq !== undefined ? msg.env.seq > nextSeq(cur.moves) : msg.count > cur.moves.length + 1;
          // Moves from different players can arrive out of order: give the missing one a
          // beat to show up before fetching the whole session.
          if (gap) soon(() => {
            const now = sessionRef.current;
            if (!now || now.id !== msg.sessionId || now.round !== msg.round) return;
            const still = msg.env.seq !== undefined
              ? msg.env.seq > nextSeq(now.moves.filter((m) => m.id !== msg.env.id))
              : msg.count > now.moves.length;
            if (still) request(msg.from);
          });
          break;
        }
        case "sync-req": {
          if (msg.from === me()) break;
          // Someone just (re)joined: tell them if the host is busy setting up a game.
          if (!msg.to && hostIdRef.current === me() && browsingRef.current)
            send({ kind: "browsing", from: me(), gameId: browsingRef.current });
          if (msg.to && msg.to !== me()) break;
          if (cur && !jitter) {
            // Asked by name: answer right away. Asked the room: the host answers first and
            // everyone else waits longer, dropping out if someone sends the same session.
            const delay = msg.to ? 20 + Math.random() * 80
              : hostIdRef.current === me() ? 30 + Math.random() * 100
              : 500 + Math.random() * 700;
            jitter = setTimeout(() => {
              jitter = null;
              if (sessionRef.current) send({ kind: "sync", from: me(), session: sessionRef.current });
            }, delay);
          }
          break;
        }
        case "signal":
          if (cur && cur.id === msg.sessionId && cur.round === msg.round)
            for (const fn of signalListeners.current) fn(msg.from, msg.data);
          break;
        case "browsing":
          if (msg.from === hostIdRef.current) setBrowsingState(msg.gameId);
          break;
      }
    });
    return () => {
      unsub();
      if (jitter) clearTimeout(jitter);
      for (const t of timers) clearTimeout(t);
    };
  }, [subscribeGame, commit, send, tryApply]);

  // Ask the room for the current match whenever we (re)connect.
  useEffect(() => {
    if (phase === "lobby" && connected && myId) send({ kind: "sync-req", from: myId });
  }, [phase, connected, myId, send]);

  // A match of a game this build no longer has (say, Go Fish) counts as no match, so nobody is stuck on a blank page.
  const active = session && session.status === "playing" && getGame(session.gameId) ? session : null;
  const amPlaying = !!active && !!myId && active.seats.some((s) => s.playerId === myId);

  // Players re-announce a short digest of the match now and then, so anyone who
  // missed a message notices and asks for the full session.
  useEffect(() => {
    if (!amPlaying || !myId) return;
    const t = setInterval(() => {
      if (sessionRef.current) send({ kind: "digest", from: myId, digest: digestOf(sessionRef.current) });
    }, SYNC_EVERY_MS);
    return () => clearInterval(t);
  }, [amPlaying, myId, send]);

  // Host announces which game they're looking at, so others see "setting up…".
  useEffect(() => {
    if (isHost && myId && phase === "lobby" && connected) send({ kind: "browsing", from: myId, gameId: browsing });
  }, [isHost, myId, phase, connected, browsing, send]);

  const game = active ? getGame(active.gameId) ?? null : null;
  const state = active ? stateOf(active) : null;
  const outcome: Outcome | null = game && state ? game.outcome(state) : null;

  const score = useMemo(() => {
    if (!active) return null;
    // Everyone who can win a round: the seated players, then any computer players.
    const extras = game?.extraSeats && state ? game.extraSeats(state, active.seats) : [];
    const table: Seat[] = [...active.seats, ...extras.filter((e) => !active.seats.some((s) => s.playerId === e.playerId))];
    const results = outcome ? [...active.results, outcome.winners ?? outcome.winner] : active.results;
    const wins = tally(results, table);
    const roundsLeft = active.bestOf - results.length;
    const champ = champion(wins, table, roundsLeft);
    return { wins, table, matchOver: !!champ || roundsLeft <= 0, champion: champ };
  }, [active, game, state, outcome]);

  // ---- actions -------------------------------------------------------------

  const hostSend = useCallback((next: GameSession) => {
    commit(next);
    send({ kind: "session", from: myIdRef.current ?? "", session: next });
  }, [commit, send]);

  const start = useCallback((gameId: string, settings: Settings, bestOf: number, seats: Seat[]) => {
    hostSend({
      id: crypto.randomUUID(),
      stamp: Date.now(),
      gameId,
      settings,
      bestOf,
      seats,
      round: 1,
      seed: randomSeed(),
      first: Math.floor(Math.random() * seats.length),
      results: [],
      moves: [],
      status: "playing",
    });
    setBrowsingState(null);
  }, [hostSend]);

  /** Next round of the match. `present` drops seats whose players have left the lobby (if enough stay). */
  const nextRound = useCallback((present?: string[]) => {
    const cur = sessionRef.current;
    if (!cur || cur.status !== "playing") return;
    const g = getGame(cur.gameId);
    const out = g ? g.outcome(stateOf(cur)) : null;
    if (!out) return;
    const here = present ? cur.seats.filter((s) => present.includes(s.playerId)) : cur.seats;
    const seats = here.length >= (g?.players?.min ?? 2) ? here : cur.seats;
    hostSend({
      ...cur,
      seats,
      stamp: Date.now(),
      round: cur.round + 1,
      seed: randomSeed(),
      first: (cur.first + 1) % seats.length,
      results: [...cur.results, out.winners ?? out.winner],
      moves: [],
    });
  }, [hostSend]);

  /** Same game and settings, fresh match. `present` drops seats whose players have left the lobby. */
  const rematch = useCallback((present?: string[]) => {
    const cur = sessionRef.current;
    if (!cur) return;
    const g = getGame(cur.gameId);
    const min = g?.players?.min ?? 2;
    const here = present ? cur.seats.filter((s) => present.includes(s.playerId)) : cur.seats;
    const seats = here.length >= min ? here : cur.seats;
    start(cur.gameId, cur.settings, seats.length === 1 ? 1 : cur.bestOf, seats);
  }, [start]);

  const end = useCallback(() => {
    const cur = sessionRef.current;
    if (!cur) return;
    hostSend({ ...cur, stamp: Date.now(), status: "ended" });
  }, [hostSend]);

  const sendMove = useCallback((move: unknown) => {
    const cur = sessionRef.current;
    const id = myIdRef.current;
    if (!cur || !id) return;
    const env: MoveEnvelope = { id: crypto.randomUUID(), by: id, move, seq: nextSeq(cur.moves) };
    const next = tryApply(cur, env);
    if (!next) return;
    commit(next);
    send({ kind: "move", from: id, sessionId: cur.id, round: cur.round, env, count: next.moves.length });
  }, [commit, send, tryApply]);

  const sendSignal = useCallback((data: unknown) => {
    const cur = sessionRef.current;
    if (!cur) return;
    send({ kind: "signal", from: myIdRef.current ?? "", sessionId: cur.id, round: cur.round, data });
  }, [send]);

  const onSignal = useCallback((fn: (from: string, data: unknown) => void) => {
    const set = signalListeners.current;
    set.add(fn);
    return () => { set.delete(fn); };
  }, []);

  return {
    session: active,
    game,
    state,
    outcome,
    score,
    browsing,
    setBrowsing: setBrowsingState,
    actions: { start, nextRound, rematch, end, sendMove, sendSignal, onSignal },
  };
}

export type GameSessionApi = ReturnType<typeof useGameSession>;
