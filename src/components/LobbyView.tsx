"use client";

import { useEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import type { PlayerPresence } from "@/lib/backend";
import { getColor } from "@/lib/colors";
import { formatCode, MAX_PLAYERS } from "@/lib/constants";
import type { useLobby } from "@/lib/useLobby";

type Lobby = ReturnType<typeof useLobby>;
type Toast = { id: number; text: string; color: string; sprite: string };

export function LobbyView({ code, lobby }: { code: string; lobby: Lobby }) {
  const { players, me, isHost, connected, actions } = lobby;
  const locked = lobby.lobby?.locked ?? false;
  const hostId = lobby.lobby?.host_id ?? null;
  const host = players.find((p) => p.playerId === hostId);
  const readyCount = players.filter((p) => p.ready).length;
  const [showGames, setShowGames] = useState(false);
  const toasts = usePresenceToasts(players, me?.playerId ?? null);

  // Coming from the (long) setup form on a phone: start at the top.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-5 px-4 pb-36 pt-5 sm:pt-8">
      <ShareCard code={code} locked={locked} isHost={isHost} onToggleLock={() => actions.setLocked(!locked)} />

      <section className="flex items-baseline justify-between gap-3 px-1">
        <h2 className="font-display text-2xl font-semibold">
          Players <span className="text-ink-soft">{players.length}/{MAX_PLAYERS}</span>
        </h2>
        <span className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
          <span className={`size-2.5 rounded-full ${connected ? "bg-emerald-500" : "animate-pulse bg-amber-400"}`} />
          {connected ? `${readyCount} ready` : "Reconnecting…"}
        </span>
      </section>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {players.map((p) => (
          <PlayerCard
            key={p.playerId}
            player={p}
            isMe={p.playerId === me?.playerId}
            isHost={p.playerId === hostId}
            canKick={isHost && p.playerId !== me?.playerId}
            onKick={() => actions.kick(p.playerId)}
          />
        ))}
        {Array.from({ length: Math.max(0, MAX_PLAYERS - players.length) }, (_, i) => (
          <li
            key={`empty-${i}`}
            className="grid min-h-24 sm:min-h-40 place-items-center rounded-[var(--radius-chunk)] border-[3px] border-dashed border-line text-center font-display text-ink-soft/70"
          >
            {i === 0 ? (locked ? "Locked" : "Waiting for a friend…") : ""}
          </li>
        ))}
      </ul>

      {/* Bottom action bar, pinned on phones */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t-[3px] border-ink bg-paper/95 px-4 py-3 backdrop-blur sm:static sm:mx-auto sm:mt-2 sm:w-full sm:rounded-[var(--radius-chunk)] sm:border-[3px] sm:p-4">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
          <button
            className={`btn flex-1 sm:flex-none ${me?.ready ? "btn-mint" : "btn-secondary"}`}
            onClick={actions.toggleReady}
            aria-pressed={me?.ready}
          >
            {me?.ready ? "✓ Ready!" : "Ready up"}
          </button>
          {isHost ? (
            <button className="btn btn-primary flex-1 sm:flex-none" onClick={() => setShowGames(true)}>
              Choose a game
            </button>
          ) : (
            <p className="flex-1 text-center font-display text-ink-soft sm:text-left">
              Waiting for <b className="text-ink">{host?.nickname ?? "the host"}</b> to pick a game…
            </p>
          )}
          <button className="btn btn-secondary btn-small ml-auto" onClick={actions.leave}>
            Leave
          </button>
        </div>
      </div>

      {showGames && <GamesComingSoon onClose={() => setShowGames(false)} />}

      <div className="pointer-events-none fixed inset-x-0 bottom-28 z-20 flex flex-col items-center gap-2 sm:bottom-6">
        {toasts.map((t) => (
          <div key={t.id} className="toast-in flex items-center gap-2 rounded-full border-[3px] border-ink bg-paper py-1 pl-1 pr-4 font-display font-semibold shadow-[0_3px_0_var(--color-ink)]">
            <Sprite sprite={t.sprite} color={t.color} size={28} />
            {t.text}
          </div>
        ))}
      </div>
    </main>
  );
}

function ShareCard({ code, locked, isHost, onToggleLock }: { code: string; locked: boolean; isHost: boolean; onToggleLock: () => void }) {
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const [canShare, setCanShare] = useState(false);
  const link = typeof window !== "undefined" ? `${window.location.origin}/${code}` : `/${code}`;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- feature detection after mount
    setCanShare(typeof navigator !== "undefined" && "share" in navigator && window.matchMedia("(pointer: coarse)").matches);
  }, []);

  async function copy(what: "link" | "code") {
    try {
      await navigator.clipboard.writeText(what === "link" ? link : formatCode(code));
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* clipboard blocked */ }
  }

  return (
    <section className="card flex flex-col items-center gap-4 p-5 sm:flex-row sm:p-6">
      <div className="flex flex-1 flex-col items-center sm:items-start">
        <span className="font-display text-ink-soft">Lobby code</span>
        <button
          onClick={() => copy("code")}
          className="font-display text-5xl font-bold tracking-[0.12em] sm:text-6xl"
          title="Copy code"
        >
          {formatCode(code)}
        </button>
        <span className="h-5 text-sm font-semibold text-emerald-600">
          {copied === "code" ? "Code copied!" : copied === "link" ? "Link copied!" : ""}
        </span>
      </div>
      <div className="flex w-full flex-wrap justify-center gap-2 sm:w-auto sm:flex-col">
        {canShare ? (
          <button className="btn btn-primary flex-1" onClick={() => navigator.share({ title: "Join my Game Night", url: link }).catch(() => {})}>
            Share invite
          </button>
        ) : (
          <button className="btn btn-primary flex-1" onClick={() => copy("link")}>
            Copy invite link
          </button>
        )}
        {isHost && (
          <button className={`btn flex-1 ${locked ? "bg-butter" : "btn-secondary"}`} onClick={onToggleLock} aria-pressed={locked}>
            {locked ? "🔒 Locked" : "Lock lobby"}
          </button>
        )}
        {!isHost && locked && <span className="self-center font-display text-ink-soft">🔒 Lobby locked</span>}
      </div>
    </section>
  );
}

function PlayerCard({ player, isMe, isHost, canKick, onKick }: { player: PlayerPresence; isMe: boolean; isHost: boolean; canKick: boolean; onKick: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const hex = getColor(player.color).hex;
  return (
    <li
      className="card pop-in relative flex min-h-40 flex-col items-center justify-center gap-1 p-3"
      style={{ background: `color-mix(in srgb, ${hex} 18%, var(--color-paper))` }}
    >
      {isHost && (
        <span className="absolute left-2 top-2 rounded-full border-2 border-ink bg-butter px-2 text-xs font-extrabold" title="Host">
          👑 Host
        </span>
      )}
      {canKick && (
        confirm ? (
          <span className="absolute right-2 top-2 flex gap-1">
            <button className="rounded-full border-2 border-ink bg-berry px-2 text-xs font-extrabold text-white" onClick={onKick}>Remove</button>
            <button className="rounded-full border-2 border-ink bg-paper px-2 text-xs font-extrabold" onClick={() => setConfirm(false)}>No</button>
          </span>
        ) : (
          <button
            className="absolute right-2 top-2 grid size-7 place-items-center rounded-full border-2 border-ink bg-paper text-sm font-extrabold hover:bg-berry hover:text-white"
            onClick={() => setConfirm(true)}
            aria-label={`Remove ${player.nickname}`}
            title={`Remove ${player.nickname}`}
          >
            ×
          </button>
        )
      )}
      <Sprite sprite={player.sprite} color={player.color} size={72} bounce className="mt-3" />
      <span className="max-w-full truncate font-display text-lg font-semibold">{player.nickname}</span>
      <span className="flex gap-1 text-xs font-extrabold">
        {isMe && <span className="rounded-full border-2 border-ink bg-sky-soft px-2">You</span>}
        <span className={`rounded-full border-2 border-ink px-2 ${player.ready ? "bg-mintbg" : "bg-paper text-ink-soft"}`}>
          {player.ready ? "Ready" : "Not ready"}
        </span>
      </span>
    </li>
  );
}

function GamesComingSoon({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-ink/40 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="games-title">
      <div className="card pop-in w-full max-w-md p-6 text-center" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex justify-center gap-2">
          <Sprite sprite="robot" color="sunflower" size={48} bounce />
          <Sprite sprite="dino" color="mint" size={48} bounce />
          <Sprite sprite="alien" color="orchid" size={48} bounce />
        </div>
        <h2 id="games-title" className="font-display text-3xl font-bold">Games coming soon</h2>
        <p className="mt-2 text-ink-soft">
          The game catalog is on its way: two-player duels and party games for the whole table. For now, the lobby is ready and waiting.
        </p>
        <button className="btn btn-primary mt-5 w-full" onClick={onClose} autoFocus>
          Sounds good
        </button>
      </div>
    </div>
  );
}

/** Little "X joined" / "X left" pops when the player list changes. */
function usePresenceToasts(players: PlayerPresence[], myId: string | null) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const prev = useRef<Map<string, PlayerPresence> | null>(null);
  const nextId = useRef(0);

  useEffect(() => {
    const now = new Map(players.map((p) => [p.playerId, p]));
    const before = prev.current;
    prev.current = now;
    if (!before) return;
    const fresh: Toast[] = [];
    for (const [id, p] of now) if (!before.has(id) && id !== myId) fresh.push({ id: nextId.current++, text: `${p.nickname} joined`, color: p.color, sprite: p.sprite });
    for (const [id, p] of before) if (!now.has(id) && id !== myId) fresh.push({ id: nextId.current++, text: `${p.nickname} left`, color: p.color, sprite: p.sprite });
    if (!fresh.length) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to presence changes
    setToasts((t) => [...t, ...fresh].slice(-3));
    const ids = new Set(fresh.map((f) => f.id));
    const timer = setTimeout(() => setToasts((t) => t.filter((x) => !ids.has(x.id))), 2600);
    return () => clearTimeout(timer);
  }, [players, myId]);

  return toasts;
}
