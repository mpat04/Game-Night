"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getBackend, type Identity, type LobbyInfo, type LobbyResult, type PlayerPresence, type RoomChannel } from "@/lib/backend";
import { HEARTBEAT_MS, HOST_GRACE_MS, MAX_PLAYERS } from "@/lib/constants";
import { clearSeat, getIdentity, getSeat, markKicked, saveProfile, saveSeat, wasKicked, type Profile } from "@/lib/identity";

export type Phase =
  | "loading"
  | "not_found"
  | "locked"
  | "kicked"
  | "setup"
  | "joining"
  | "lobby"
  | "left"
  | "error";

export type Conflict = "nickname" | "color" | "full" | null;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Everyone present, in seniority order, with clashes resolved the same way on
 * every client: if two players share a nickname or color (or the room is over
 * capacity), whoever joined first keeps their seat.
 */
export function resolvePlayers(raw: PlayerPresence[]) {
  const sorted = [...raw].sort((a, b) => a.joinedAt - b.joinedAt || a.playerId.localeCompare(b.playerId));
  const accepted: PlayerPresence[] = [];
  const rejected = new Map<string, Conflict>();
  for (const p of sorted) {
    if (accepted.some((q) => sameName(q.nickname, p.nickname))) rejected.set(p.playerId, "nickname");
    else if (accepted.some((q) => q.color === p.color)) rejected.set(p.playerId, "color");
    else if (accepted.length >= MAX_PLAYERS) rejected.set(p.playerId, "full");
    else accepted.push(p);
  }
  return { accepted, rejected };
}

export function useLobby(code: string) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [lobby, setLobby] = useState<LobbyInfo | null>(null);
  const [raw, setRaw] = useState<PlayerPresence[]>([]);
  const [presenceReady, setPresenceReady] = useState(false);
  const [connected, setConnected] = useState(false);
  const [conflict, setConflict] = useState<Conflict>(null);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<PlayerPresence | null>(null);
  const [myId, setMyId] = useState<string | null>(null);

  const idRef = useRef<Identity | null>(null);
  const roomRef = useRef<RoomChannel | null>(null);
  const gameListeners = useRef(new Set<(msg: unknown) => void>());
  const meRef = useRef<PlayerPresence | null>(null);
  const backend = getBackend();

  const applyResult = useCallback((r: LobbyResult) => {
    if (r.status === "ok") setLobby(r);
    return r;
  }, []);

  const refresh = useCallback(async () => {
    applyResult(await backend.getLobby(code));
  }, [applyResult, backend, code]);

  const goTo = useCallback(async (next: Phase) => {
    if (meRef.current) {
      meRef.current = null;
      setMe(null);
      await roomRef.current?.untrack();
    }
    clearSeat(code);
    setPhase(next);
  }, [code]);

  const join = useCallback(async (profile: Profile, joinedAt?: number) => {
    const id = idRef.current;
    const room = roomRef.current;
    if (!id || !room) return;
    setPhase("joining");
    setConflict(null);
    try {
      const r = applyResult(await backend.joinLobby(code, id));
      if (r.status !== "ok") {
        clearSeat(code);
        if (r.status === "kicked") markKicked(code);
        setPhase(r.status === "kicked" ? "kicked" : r.status === "locked" ? "locked" : r.status === "not_found" ? "not_found" : "error");
        if (r.status === "bad_secret") setError("Your session for this lobby expired. Please rejoin.");
        return;
      }
      const presence: PlayerPresence = {
        playerId: id.playerId,
        nickname: profile.nickname,
        color: profile.color,
        sprite: profile.sprite,
        ready: false,
        joinedAt: joinedAt ?? Date.now(),
      };
      saveProfile(profile);
      saveSeat(code, { ...profile, joinedAt: presence.joinedAt });
      meRef.current = presence;
      setMe(presence);
      await room.track(presence);
      setPhase("lobby");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase("error");
    }
  }, [applyResult, backend, code]);

  // Connect to the room and look the lobby up.
  useEffect(() => {
    const id = getIdentity();
    idRef.current = id;
    const room = backend.room(code, id.playerId);
    roomRef.current = room;
    let cancelled = false;

    room.onPresence((players) => {
      setRaw(players);
      setPresenceReady(true);
    });
    room.onStatus(setConnected);
    room.onEvent(async (ev) => {
      if (ev.type === "game") {
        for (const fn of gameListeners.current) fn(ev.msg);
      } else if (ev.type === "refresh") {
        applyResult(await backend.getLobby(code));
      } else if (ev.type === "kick" && ev.target === id.playerId) {
        // Confirm with the server so a fake message can't kick anyone.
        const r = await backend.joinLobby(code, id);
        if (r.status === "kicked") {
          meRef.current = null;
          setMe(null);
          await room.untrack();
          clearSeat(code);
          markKicked(code);
          setPhase("kicked");
        }
      }
    });

    (async () => {
      try {
        const [r] = await Promise.all([backend.getLobby(code), room.connect()]);
        if (cancelled) return;
        setMyId(id.playerId);
        if (r.status !== "ok") {
          setPhase("not_found");
          return;
        }
        setLobby(r);
        const seat = getSeat(code);
        if (wasKicked(code)) {
          setPhase("kicked");
        } else if (seat) {
          await join(seat, seat.joinedAt);
        } else if (r.locked && r.host_id !== id.playerId) {
          // Locked, but someone who was already in (e.g. left and came back) may return.
          // For a stranger this only answers "locked" and adds nothing.
          const j = await backend.joinLobby(code, id);
          if (cancelled) return;
          if (j.status === "kicked") { markKicked(code); setPhase("kicked"); }
          else setPhase(j.status === "ok" ? "setup" : "locked");
        } else {
          setPhase("setup");
        }
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setPhase("error");
      }
    })();

    return () => {
      cancelled = true;
      roomRef.current = null;
      meRef.current = null;
      room.close();
    };
  }, [applyResult, backend, code, join]);

  const { accepted, rejected } = useMemo(() => resolvePlayers(raw), [raw]);
  const isHost = !!lobby && !!myId && lobby.host_id === myId;

  // If my seat lost a clash (someone else got there first), send me back.
  useEffect(() => {
    if (phase !== "lobby" || !me) return;
    const reason = rejected.get(me.playerId);
    if (!reason) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to a presence clash
    setConflict(reason);
    void goTo("setup");
  }, [phase, me, rejected, goTo]);

  // Keep the lobby alive and its info fresh.
  useEffect(() => {
    if (phase !== "lobby") return;
    const id = idRef.current!;
    const beat = async () => {
      try {
        const r = await backend.heartbeat(code, id);
        if (r.status === "ok") setLobby(r);
        else if (r.status === "not_member") {
          const j = await backend.joinLobby(code, id);
          if (j.status === "kicked") { markKicked(code); void goTo("kicked"); }
          else if (j.status === "not_found") void goTo("not_found");
        } else if (r.status === "not_found") void goTo("not_found");
      } catch { /* try again next beat */ }
    };
    void beat();
    const t = setInterval(beat, HEARTBEAT_MS);
    return () => clearInterval(t);
  }, [phase, backend, code, goTo]);

  // Host migration: if the host is gone, the longest-present player takes over.
  const hostId = lobby?.host_id ?? null;
  const hostPresent = !!hostId && accepted.some((p) => p.playerId === hostId);
  const senior = accepted[0]?.playerId ?? null;
  useEffect(() => {
    if (phase !== "lobby" || !presenceReady || hostPresent || !me || senior !== me.playerId) return;
    const id = idRef.current!;
    const claim = async () => {
      const r = applyResult(await backend.claimHost(code, id, hostId));
      if (r.status === "ok") await roomRef.current?.send({ type: "refresh" });
    };
    const t = setTimeout(claim, hostId ? HOST_GRACE_MS : 0);
    return () => clearTimeout(t);
  }, [phase, presenceReady, hostPresent, hostId, senior, me, backend, code, applyResult]);

  /** Take over right away (no grace period) from a host who is gone, e.g. to start the next round. */
  const takeHost = useCallback(async () => {
    const id = idRef.current;
    if (!id) return false;
    const r = applyResult(await backend.claimHost(code, id, hostId));
    if (r.status !== "ok" || r.host_id !== id.playerId) return false;
    await roomRef.current?.send({ type: "refresh" });
    return true;
  }, [applyResult, backend, code, hostId]);

  const updateMe = useCallback(async (patch: Partial<PlayerPresence>) => {
    if (!meRef.current) return;
    const next = { ...meRef.current, ...patch };
    meRef.current = next;
    setMe(next);
    await roomRef.current?.track(next);
  }, []);

  const hostAction = useCallback(async (fn: (id: Identity) => Promise<LobbyResult>) => {
    const r = applyResult(await fn(idRef.current!));
    if (r.status === "ok") await roomRef.current?.send({ type: "refresh" });
    return r;
  }, [applyResult]);

  const actions = {
    join: (p: Profile) => join(p),
    toggleReady: () => updateMe({ ready: !meRef.current?.ready }),
    setReady: (ready: boolean) => (meRef.current && meRef.current.ready !== ready ? updateMe({ ready }) : undefined),
    setLocked: (locked: boolean) => hostAction((id) => backend.setLocked(code, id, locked)),
    kick: async (target: string) => {
      const r = await hostAction((id) => backend.kick(code, id, target));
      if (r.status === "ok") await roomRef.current?.send({ type: "kick", target });
    },
    leave: async () => {
      const id = idRef.current!;
      await goTo("left");
      try {
        const r = await backend.leave(code, id);
        if (r.status === "ok") await roomRef.current?.send({ type: "refresh" });
      } catch { /* leaving anyway */ }
    },
    refresh,
    takeHost,
    sendGame: (msg: unknown) => roomRef.current?.send({ type: "game", msg }),
  };

  const subscribeGame = useCallback((fn: (msg: unknown) => void) => {
    const set = gameListeners.current;
    set.add(fn);
    return () => { set.delete(fn); };
  }, []);

  const othersFull = accepted.filter((p) => p.playerId !== myId).length >= MAX_PLAYERS;

  // While the host is missing: who takes over (the longest-present player).
  const nextHost = phase === "lobby" && presenceReady && !hostPresent ? senior : null;

  return { phase, lobby, players: accepted, nextHost, me, isHost, connected, conflict, error, presenceReady, othersFull, backendKind: backend.kind, actions, subscribeGame, myId };
}
