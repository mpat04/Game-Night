"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GamePicker } from "@/components/games/GamePicker";
import { GameStage } from "@/components/games/GameStage";
import { Sprite } from "@/components/Sprite";
import { getGame } from "@/games/registry";
import { useGameSession } from "@/games/useGameSession";
import type { PlayerPresence } from "@/lib/backend";
import { getColor } from "@/lib/colors";
import { formatCode, MAX_PLAYERS } from "@/lib/constants";
import type { useLobby } from "@/lib/useLobby";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

type Lobby = ReturnType<typeof useLobby>;
type Toast = { id: number; text: string; color: string; sprite: string; crown?: boolean };
type Shown = { player: PlayerPresence; leaving: boolean };

const TOAST_MS = 2600;
const LEAVE_MS = 320;

/** Typing in a field? Then single-key shortcuts stay out of the way. */
function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
}

export function LobbyView({ code, lobby }: { code: string; lobby: Lobby }) {
  const { players, me, isHost, connected, actions } = lobby;
  const locked = lobby.lobby?.locked ?? false;
  const hostId = lobby.lobby?.host_id ?? null;
  const host = players.find((p) => p.playerId === hostId);
  const readyCount = players.filter((p) => p.ready).length;
  const [showGames, setShowGames] = useState(false);
  const { toasts, shown } = usePresenceChanges(players, me?.playerId ?? null, hostId);
  const game = useGameSession(code, lobby);
  const myId = lobby.myId ?? "";
  const inGame = !!game.session;
  useDocumentTitle(game.session ? getGame(game.session.gameId)?.name ?? "Playing" : `Lobby ${formatCode(code)}`);
  // Only the host who is here now can be "setting up" a game: a host who left with the
  // picker open shouldn't leave "<new host> is setting up …" behind.
  const browsingName = !host || game.browsing === "catalog" ? null : game.browsing ? getGame(game.browsing)?.name : null;
  const setBrowsing = game.setBrowsing;
  useEffect(() => {
    setBrowsing(null);
  }, [hostId, setBrowsing]);
  const toggleReady = actions.toggleReady;

  // The host is gone (closed the tab, say): whoever takes over can act right away
  // instead of waiting out the grace period; everyone else sees who that is.
  const nextHost = lobby.nextHost ? players.find((p) => p.playerId === lobby.nextHost) ?? null : null;
  const actingHost = isHost || nextHost?.playerId === myId;
  const takeHost = actions.takeHost;
  const asHost = useCallback(<A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
    if (isHost) return fn(...a);
    void takeHost().then((ok) => { if (ok) fn(...a); });
  }, [isHost, takeHost]);
  const stageApi = isHost ? game : {
    ...game,
    actions: { ...game.actions, nextRound: asHost(game.actions.nextRound), rematch: asHost(game.actions.rematch), end: asHost(game.actions.end) },
  };
  // Remember the host's name, so "Mit left" still reads right once they're gone (even if they were only watching).
  const [hostName, setHostName] = useState<string | null>(null);
  if (host && host.nickname !== hostName) setHostName(host.nickname);
  const hostNote = !actingHost && nextHost
    ? `${game.session?.seats.find((x) => x.playerId === hostId)?.nickname ?? hostName ?? "The host"} left. ${nextHost.nickname} picks what's next.`
    : !actingHost && host ? `Waiting for ${host.nickname}…` : null;

  // Fresh into the lobby (just joined, or back from a game): focus its heading rather than leaving it on <body>.
  const landing = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!inGame && (document.activeElement === document.body || document.activeElement === null)) landing.current?.focus({ preventScroll: true });
  }, [inGame]);

  // Coming from the (long) setup form on a phone, out of a game, or into a different
  // game (Change game / Rematch): start at the top, not where the last board left off.
  const sessionId = game.session?.id ?? null;
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [inGame, sessionId]);

  // A match starting uses up everyone's "ready", so the lobby is fresh afterwards.
  const setReady = actions.setReady;
  useEffect(() => {
    if (inGame) void setReady(false);
  }, [inGame, setReady]);

  // Someone still typing a word when the game ended (Bomb Pass, Word Grid Rush) shouldn't flip their ready.
  const leftGameAt = useRef(-Infinity);
  useEffect(() => {
    if (!inGame) return;
    return () => { leftGameAt.current = performance.now(); };
  }, [inGame]);

  // Laptop shortcut: R toggles ready while in the lobby.
  const pickerOpen = showGames && isHost;
  useEffect(() => {
    if (inGame || pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e) || performance.now() - leftGameAt.current < 1200) return;
      if (e.key === "r" || e.key === "R") void toggleReady();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inGame, pickerOpen, toggleReady]);

  // Only the host can have the picker open.
  const picker = pickerOpen && (
    <GamePicker
      players={players}
      myId={myId}
      current={game.session?.gameId}
      inGame={inGame}
      onBrowse={game.setBrowsing}
      onClose={() => setShowGames(false)}
      onStart={(...args) => {
        game.actions.start(...args);
        setShowGames(false);
      }}
    />
  );

  const toastLayer = (
    <div className={`pointer-events-none fixed z-40 flex flex-col gap-2 ${
      // Over the game picker: clear of its title (top-right on laptops, above the Start button on phones).
      pickerOpen ? "inset-x-3 bottom-28 items-center sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:items-end"
        : inGame ? "inset-x-0 top-2 items-center sm:top-4" : "inset-x-0 bottom-28 items-center sm:bottom-auto sm:top-5"}`} aria-live="polite">
      {/* Mid-game, one at a time up top, so they don't sit over the board. */}
      {(inGame ? toasts.slice(-1) : toasts).map((t) => (
        <div key={t.id} className="toast-in flex items-center gap-2 rounded-full border-[3px] border-ink bg-paper py-1 pl-1 pr-4 font-display font-semibold shadow-[0_3px_0_var(--color-ink)]">
          <Sprite sprite={t.sprite} color={t.color} size={28} title="" />
          {t.crown && <span aria-hidden>👑</span>}
          {t.text}
        </div>
      ))}
    </div>
  );

  if (inGame) {
    return (
      <>
        <GameStage api={stageApi} players={players} myId={myId} isHost={actingHost} hostNote={hostNote}
          onChangeGame={asHost(() => setShowGames(true))} onLeave={actions.leave} />
        {picker}
        {toastLayer}
        {!isHost && host && game.browsing && (
          <div className="toast-in pointer-events-none fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 flex justify-center px-3" aria-live="polite">
            <span className="rounded-full border-[3px] border-ink bg-butter px-4 py-1 text-center font-display font-semibold shadow-[0_3px_0_var(--color-ink)]">
              <span className="waiting-dots">{host.nickname} is {browsingName ? `setting up ${browsingName}` : "picking the next game"}</span>
            </span>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="screen-in mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 px-4 pb-32 pt-3 sm:gap-5 sm:pb-10 sm:pt-6">
      <header className="flex items-center justify-between gap-3">
        <span className="font-display text-xl font-bold" aria-hidden>
          Game <span className="text-berry-dark">Night</span>
        </span>
        {/* Screen readers land here after joining, so they know where they are. */}
        <h1 ref={landing} tabIndex={-1} className="sr-only outline-none">Game Night lobby {formatCode(code)}</h1>
        <button className="btn btn-secondary btn-small min-h-11" onClick={actions.leave}>
          Leave
        </button>
      </header>

      <ShareCard code={code} locked={locked} isHost={isHost} onToggleLock={() => actions.setLocked(!locked)} />

      <section className="flex items-baseline justify-between gap-3 px-1">
        <h2 className="font-display text-2xl font-semibold">
          Players <span className="text-ink-soft">{players.length}/{MAX_PLAYERS}</span>
        </h2>
        <span className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
          <span className={`size-2.5 rounded-full ${connected ? "bg-emerald-500" : "animate-pulse bg-amber-400"}`} />
          {connected ? `${readyCount} of ${players.length} ready` : "Reconnecting…"}
        </span>
      </section>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {shown.map(({ player: p, leaving }) => (
          <PlayerCard
            key={p.playerId}
            player={p}
            leaving={leaving}
            isMe={p.playerId === me?.playerId}
            isHost={p.playerId === hostId}
            canKick={!leaving && isHost && p.playerId !== me?.playerId}
            onKick={() => actions.kick(p.playerId)}
          />
        ))}
        {Array.from({ length: Math.max(0, MAX_PLAYERS - shown.length) }, (_, i) => (
          <li
            key={`empty-${i}`}
            aria-hidden={i > 0 || undefined}
            className="grid min-h-28 place-items-center rounded-[var(--radius-chunk)] border-[3px] border-dashed border-line px-2 text-center font-display text-sm text-ink-soft sm:min-h-40 sm:text-base"
          >
            {i === 0 ? (locked ? "🔒 Locked" : <span className="waiting-dots whitespace-nowrap">Waiting for a friend</span>) : ""}
          </li>
        ))}
      </ul>

      {/* Bottom action bar, pinned on phones */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t-[3px] border-ink bg-paper/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:static sm:mx-auto sm:mt-2 sm:w-full sm:rounded-[var(--radius-chunk)] sm:border-[3px] sm:p-4">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <button
            className={`btn flex-1 sm:flex-none ${me?.ready ? "btn-mint" : "btn-secondary"}`}
            onClick={toggleReady}
            aria-pressed={me?.ready}
            aria-keyshortcuts="R"
            title="Shortcut: R"
          >
            {me?.ready ? "✓ Ready!" : "Ready up"}
            <kbd aria-hidden className="hidden rounded-md border-2 border-ink/30 px-1.5 font-sans text-xs text-ink-soft sm:inline">R</kbd>
          </button>
          {actingHost ? (
            // The host closed their tab: whoever takes over needn't wait out the grace period.
            <button className="btn btn-primary flex-1 sm:ml-auto sm:flex-none" onClick={asHost(() => setShowGames(true))}>
              Choose a game
            </button>
          ) : (
            <p className="flex-1 text-center font-display leading-tight text-ink-soft sm:text-right">
              {browsingName ? (
                <><b className="text-ink">{host?.nickname ?? "The host"}</b> is setting up <b className="text-ink">{browsingName}</b>…</>
              ) : (
                <>Waiting for <b className="text-ink">{(host ?? nextHost)?.nickname ?? "the host"}</b> to pick a game…</>
              )}
            </p>
          )}
        </div>
      </div>

      {picker}
      {toastLayer}
    </div>
  );
}

function ShareCard({ code, locked, isHost, onToggleLock }: { code: string; locked: boolean; isHost: boolean; onToggleLock: () => void }) {
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const [canShare, setCanShare] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const link = typeof window !== "undefined" ? `${window.location.origin}/${code}` : `/${code}`;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- feature detection after mount
    setCanShare(typeof navigator !== "undefined" && "share" in navigator && window.matchMedia("(pointer: coarse)").matches);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);

  async function copy(what: "link" | "code") {
    try {
      await navigator.clipboard.writeText(what === "link" ? link : formatCode(code));
      setCopied(what);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), 1800);
    } catch { /* clipboard blocked */ }
  }

  return (
    <section className="card flex flex-col items-center gap-3 p-4 sm:flex-row sm:gap-4 sm:p-6">
      <div className="flex flex-1 flex-col items-center sm:items-start">
        <span className="font-display text-ink-soft">Lobby code <span className="text-sm">· tap to copy</span></span>
        <button
          onClick={() => copy("code")}
          className="whitespace-nowrap rounded-xl px-1 font-display text-[2.75rem] font-bold tracking-[0.1em] transition-transform active:scale-95 sm:text-6xl"
          title="Copy code"
          aria-label={`Lobby code ${formatCode(code)}, copy`}
        >
          {formatCode(code)}
        </button>
        {/* The link itself, so it can be read out or typed on another device. */}
        <span className="max-w-full truncate text-sm font-semibold text-ink-soft">{link.replace(/^https?:\/\//, "")}</span>
        <span className="h-5 text-sm font-semibold text-emerald-700" aria-live="polite">
          {copied && <span key={copied} className="toast-in inline-block">{copied === "code" ? "✓ Code copied!" : "✓ Link copied!"}</span>}
        </span>
      </div>
      <div className="flex w-full flex-wrap justify-center gap-2 sm:w-auto sm:flex-col">
        {canShare ? (
          <button className="btn btn-primary flex-1" onClick={() => navigator.share({ title: "Join my Game Night", text: `Come play! Lobby code ${formatCode(code)}`, url: link }).catch(() => {})}>
            Share invite
          </button>
        ) : (
          <button className="btn btn-primary flex-1" onClick={() => copy("link")}>
            {copied === "link" ? "✓ Copied!" : "Copy invite link"}
          </button>
        )}
        {isHost && (
          <button className={`btn flex-1 ${locked ? "bg-butter" : "btn-secondary"}`} onClick={onToggleLock} aria-pressed={locked} title={locked ? "Let new players join again" : "Stop new players from joining"}>
            {locked ? "🔒 Locked" : "Lock lobby"}
          </button>
        )}
        {!isHost && locked && <span className="self-center font-display text-ink-soft">🔒 Lobby locked</span>}
      </div>
    </section>
  );
}

function PlayerCard({ player, leaving, isMe, isHost, canKick, onKick }: {
  player: PlayerPresence; leaving: boolean; isMe: boolean; isHost: boolean; canKick: boolean; onKick: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const hex = getColor(player.color).hex;
  const keepBtn = useRef<HTMLButtonElement>(null);
  const kickBtn = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  // Keyboard: the safe choice ("Keep") gets focus when asked, and focus goes back to × after.
  useEffect(() => {
    if (confirm) keepBtn.current?.focus({ preventScroll: true });
    else if (wasConfirming.current && document.activeElement === document.body) kickBtn.current?.focus({ preventScroll: true });
    wasConfirming.current = confirm;
  }, [confirm]);

  // Back out of "Remove?" after a few seconds if the host doesn't follow through.
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 4000);
    return () => clearTimeout(t);
  }, [confirm]);

  return (
    <li
      className={`card relative flex min-h-36 flex-col items-center justify-center gap-1 px-3 pb-3 pt-8 transition-[background-color,box-shadow] duration-300 sm:min-h-40 ${leaving ? "pop-out" : "pop-in"} ${isMe ? "ring-4 ring-ink/15" : ""}`}
      style={{ background: `color-mix(in srgb, ${hex} ${player.ready ? 34 : 18}%, var(--color-paper))` }}
      aria-hidden={leaving || undefined}
    >
      {isHost && (
        <span key={player.playerId} className="pop-in absolute left-2 top-2 rounded-full border-2 border-ink bg-butter px-2 text-xs font-extrabold" title="Host">
          <span aria-hidden>👑 </span>Host
        </span>
      )}
      {canKick && (
        confirm ? (
          <span className="toast-in absolute inset-x-1.5 top-1.5 z-10 flex justify-end gap-1" onKeyDown={(e) => { if (e.key === "Escape") setConfirm(false); }}>
            <button className="min-h-10 rounded-full border-2 border-ink bg-berry-deep px-3 py-1 text-sm font-extrabold text-white" onClick={onKick} aria-label={`Remove ${player.nickname}`}>Remove</button>
            <button ref={keepBtn} className="min-h-10 rounded-full border-2 border-ink bg-paper px-3 py-1 text-sm font-extrabold" onClick={() => setConfirm(false)} aria-label={`Keep ${player.nickname}`}>Keep</button>
          </span>
        ) : (
          <button
            ref={kickBtn}
            className="absolute right-1.5 top-1.5 grid size-9 place-items-center rounded-full after:absolute after:-inset-1 after:content-[''] border-2 border-ink bg-paper text-lg font-extrabold leading-none transition-colors hover:bg-berry hover:text-white sm:size-8"
            onClick={() => setConfirm(true)}
            aria-label={`Remove ${player.nickname}`}
            title={`Remove ${player.nickname}`}
          >
            ×
          </button>
        )
      )}
      <span key={player.ready ? "r" : "n"} className={player.ready ? "hop" : ""}>
        <Sprite sprite={player.sprite} color={player.color} size={64} bounce={!leaving} className="sm:size-[72px]" title="" />
      </span>
      <span className="max-w-full truncate font-display text-lg font-semibold">{player.nickname}</span>
      <span className="flex gap-1 text-xs font-extrabold">
        {isMe && <span className="rounded-full border-2 border-ink bg-sky-soft px-2">You</span>}
        <span key={String(player.ready)} className={`pop-in rounded-full border-2 border-ink px-2 ${player.ready ? "bg-mintbg" : "bg-paper text-ink-soft"}`}>
          {player.ready ? "✓ Ready" : "Not ready"}
        </span>
      </span>
    </li>
  );
}

/**
 * Little "X joined" / "X left" / "X is the host now" pops when the room changes,
 * plus the player list with just-departed players kept a moment for their exit animation.
 */
function usePresenceChanges(players: PlayerPresence[], myId: string | null, hostId: string | null) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [gone, setGone] = useState<{ player: PlayerPresence; index: number }[]>([]);
  const prev = useRef<PlayerPresence[] | null>(null);
  const prevHost = useRef<string | null>(null);
  const nextId = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const set = timers.current;
    return () => { for (const t of set) clearTimeout(t); set.clear(); };
  }, []);

  useEffect(() => {
    const later = (fn: () => void, ms: number) => {
      const t = setTimeout(() => { timers.current.delete(t); fn(); }, ms);
      timers.current.add(t);
    };
    const before = prev.current;
    prev.current = players;
    const hostBefore = prevHost.current;
    prevHost.current = hostId;
    if (!before) return;

    const nowIds = new Set(players.map((p) => p.playerId));
    const beforeIds = new Set(before.map((p) => p.playerId));
    const fresh: Toast[] = [];
    for (const p of players) if (!beforeIds.has(p.playerId) && p.playerId !== myId) fresh.push({ id: nextId.current++, text: `${p.nickname} joined`, color: p.color, sprite: p.sprite });
    const left = before.map((p, index) => ({ player: p, index })).filter(({ player }) => !nowIds.has(player.playerId));
    for (const { player: p } of left) if (p.playerId !== myId) fresh.push({ id: nextId.current++, text: `${p.nickname} left`, color: p.color, sprite: p.sprite });
    if (hostBefore && hostId && hostBefore !== hostId) {
      const h = players.find((p) => p.playerId === hostId);
      if (h) fresh.push({ id: nextId.current++, text: h.playerId === myId ? "You're the host now" : `${h.nickname} is the host now`, color: h.color, sprite: h.sprite, crown: true });
    }

    if (left.length) {
      const ids = new Set(left.map((l) => l.player.playerId));
      setGone((g) => [...g.filter((x) => !ids.has(x.player.playerId)), ...left]);
      later(() => setGone((g) => g.filter((x) => !ids.has(x.player.playerId))), LEAVE_MS);
    }
    // Someone who came back (e.g. a refresh) shouldn't also be shown leaving.
    setGone((g) => (g.some((x) => nowIds.has(x.player.playerId)) ? g.filter((x) => !nowIds.has(x.player.playerId)) : g));

    if (!fresh.length) return;
    setToasts((t) => [...t, ...fresh].slice(-3));
    const ids = new Set(fresh.map((f) => f.id));
    later(() => setToasts((t) => t.filter((x) => !ids.has(x.id))), TOAST_MS);
  }, [players, myId, hostId]);

  const shown: Shown[] = players.map((player) => ({ player, leaving: false }));
  for (const g of [...gone].sort((a, b) => a.index - b.index)) {
    shown.splice(Math.min(g.index, shown.length), 0, { player: g.player, leaving: true });
  }
  return { toasts, shown };
}
