"use client";

import { useEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import { defaultSettings, GAMES, getGame, playerRange, type AnyGame } from "@/games/registry";
import { BEST_OF_OPTIONS } from "@/games/session";
import type { Seat, Settings } from "@/games/types";
import type { PlayerPresence } from "@/lib/backend";
import { getColor } from "@/lib/colors";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { Segmented } from "./Segmented";

const settingsKey = (id: string) => `gn-settings:${id}`;

function savedSettings(game: AnyGame): { settings: Settings; bestOf: number } {
  const base = { settings: defaultSettings(game), bestOf: 1 };
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey(game.id)) ?? "null");
    if (!saved) return base;
    // Only keep values that are still valid options.
    for (const def of game.settings) {
      const v = saved.settings?.[def.key];
      if (def.many) {
        const on = typeof v === "string" ? v.split(",") : [];
        const valid = def.options.map((o) => String(o.value)).filter((o) => on.includes(o));
        if (valid.length) base.settings[def.key] = valid.join(",");
      } else if (def.options.some((o) => o.value === v)) base.settings[def.key] = v;
    }
    if (BEST_OF_OPTIONS.includes(saved.bestOf)) base.bestOf = saved.bestOf;
  } catch { /* ignore */ }
  return base;
}

function playersLabel(game: AnyGame) {
  const { min, max } = playerRange(game);
  return min === max ? `${min} players` : `${min}–${max} players`;
}

const toSeat = (p: PlayerPresence): Seat => ({ playerId: p.playerId, nickname: p.nickname, color: p.color, sprite: p.sprite });

/** Host-only: browse the catalog, then set up a game and pick who plays. */
export function GamePicker({ players, myId, current, inGame = false, onBrowse, onStart, onClose }: {
  players: PlayerPresence[];
  myId: string;
  /** The game being played right now, if any: marked in the list. */
  current?: string | null;
  /** Opened over a running game: "back" returns to it, not to the lobby. */
  inGame?: boolean;
  onBrowse: (gameId: string | null) => void;
  onStart: (gameId: string, settings: Settings, bestOf: number, seats: Seat[]) => void;
  onClose: () => void;
}) {
  const [gameId, setGameId] = useState<string | null>(null);
  const game = gameId ? getGame(gameId) ?? null : null;
  const scroller = useRef<HTMLDivElement>(null);
  useDocumentTitle(game ? `${game.name} setup` : "Pick a game");

  const heading = useRef<HTMLHeadingElement>(null);
  const lastGame = useRef<string | null>(null);

  // Keyboard and screen-reader users land inside the dialog, and go back to the button
  // that opened it when it closes.
  // (Captured while rendering, before any of the effects below move focus.)
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => () => {
    const at = document.activeElement;
    if (opener?.isConnected && (!at || at === document.body || scroller.current?.contains(at))) opener.focus({ preventScroll: true });
  }, [opener]);

  // Each screen (catalog or a game's setup) starts at the top, with focus on its title;
  // back on the catalog, focus returns to the game you were looking at.
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
    const card = !gameId && lastGame.current ? scroller.current?.querySelector<HTMLElement>(`[data-game="${lastGame.current}"]`) : null;
    (card ?? heading.current)?.focus({ preventScroll: true });
    if (gameId) lastGame.current = gameId;
  }, [gameId]);

  // Tab stays inside the dialog (the lobby or board behind it is covered).
  function trapTab(e: React.KeyboardEvent) {
    if (e.key !== "Tab" || !scroller.current) return;
    const items = [...scroller.current.querySelectorAll<HTMLElement>("button:not(:disabled), [href], input, [tabindex]:not([tabindex='-1'])")];
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === heading.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  }

  useEffect(() => {
    onBrowse(gameId ?? "catalog");
  }, [gameId, onBrowse]);
  useEffect(() => () => onBrowse(null), [onBrowse]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (gameId) setGameId(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gameId, onClose]);

  return (
    <div ref={scroller} className="sheet-in fixed inset-0 z-30 overflow-y-auto overscroll-contain bg-cream" role="dialog" aria-modal="true" aria-label={game ? `Set up ${game.name}` : "Choose a game"} onKeyDown={trapTab}
      style={{ backgroundImage: "radial-gradient(#f1e2cf 1.2px, transparent 1.2px)", backgroundSize: "22px 22px" }}>
      <div className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-5 px-4 pb-32 pt-5 sm:pt-8">
        <div className="flex items-center gap-3">
          <button className="btn btn-secondary btn-small" onClick={() => (gameId ? setGameId(null) : onClose())}>
            ← {gameId ? "All games" : inGame ? "Back to game" : "Lobby"}
          </button>
          <h1 key={gameId ?? "all"} ref={heading} tabIndex={-1} className="screen-in min-w-0 truncate outline-none font-display text-2xl font-bold sm:text-3xl">{game ? game.name : "Pick a game"}</h1>
        </div>
        {game ? (
          <GameSetup key={game.id} game={game} players={players} myId={myId} onStart={onStart} />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {GAMES.map((g, i) => (
              <li key={g.id}>
                <button
                  style={{ animationDelay: `${Math.min(i, 10) * 30}ms`, background: `color-mix(in srgb, ${g.accent} 16%, var(--color-paper))` }}
                  className="card pop-in flex w-full items-center gap-4 p-4 text-left transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
                  onClick={() => setGameId(g.id)}
                  data-game={g.id}
                >
                  <span aria-hidden className="grid shrink-0 place-items-center rounded-2xl border-[3px] border-ink bg-paper p-1.5">
                    <g.Thumbnail size={76} />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-display text-2xl font-bold">{g.name}</span>
                    <span className="text-ink-soft">{g.tagline}</span>
                    <span className="mt-1 flex flex-wrap gap-1.5 text-xs font-extrabold">
                      {g.id === current && <span className="rounded-full border-2 border-ink bg-butter px-2">Playing now</span>}
                      <span className="rounded-full border-2 border-ink bg-paper px-2">{playersLabel(g)}</span>
                      <span className="rounded-full border-2 border-ink bg-paper px-2">{g.minutes}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function GameSetup({ game, players, myId, onStart }: {
  game: AnyGame;
  players: PlayerPresence[];
  myId: string;
  onStart: (gameId: string, settings: Settings, bestOf: number, seats: Seat[]) => void;
}) {
  const [{ settings, bestOf }, setConfig] = useState(() => savedSettings(game));
  const { min, max } = playerRange(game);
  const party = max > 2 || min < 2;
  // Default: me plus the next players to join, as many as fit. It follows people
  // coming and going until the host picks by hand.
  const ids = players.map((p) => p.playerId);
  const auto = (ids.includes(myId) ? [myId, ...ids.filter((i) => i !== myId)] : ids).slice(0, max);
  const [manual, setManual] = useState<string[] | null>(null);
  const present = (manual ?? auto).filter((id) => ids.includes(id));
  const ok = present.length >= min && present.length <= max;

  function toggle(id: string) {
    const cur = present;
    setManual(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-max));
  }
  function update(next: { settings: Settings; bestOf: number }) {
    setConfig(next);
    try { localStorage.setItem(settingsKey(game.id), JSON.stringify(next)); } catch { /* ignore */ }
  }
  function start() {
    const seats = present.map((id) => toSeat(players.find((p) => p.playerId === id)!));
    // A solo run is always a single game.
    onStart(game.id, settings, seats.length === 1 ? 1 : bestOf, seats);
  }

  return (
    <div className="screen-in grid gap-5 md:grid-cols-[1fr_1.2fr]">
      <section className="card flex flex-col gap-3 p-5" style={{ background: `color-mix(in srgb, ${game.accent} 14%, var(--color-paper))` }}>
        <div className="flex items-center gap-3">
          <span className="rounded-2xl border-[3px] border-ink bg-paper p-1.5"><game.Thumbnail size={64} /></span>
          <p className="font-display text-xl">{game.tagline}</p>
        </div>
        {game.howTo.length > 0 && (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-ink">
            {game.howTo.map((line) => <li key={line}>{line}</li>)}
          </ul>
        )}
      </section>

      <section className="card flex flex-col gap-5 p-5">
        <div>
          <h2 className="mb-1.5 font-display text-lg font-semibold">Who&apos;s playing? <span className="text-ink-soft">{min === max ? `pick ${min}` : `pick ${min}–${max}`}</span></h2>
          {players.length < min ? (
            <p className="rounded-xl border-[3px] border-dashed border-line p-3 text-ink-soft">
              You need {min - players.length === 1 ? "one more player" : `${min - players.length} more players`}. Share the lobby code to invite {min - players.length === 1 ? "a friend" : "friends"}.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {players.map((p) => {
                const on = present.includes(p.playerId);
                return (
                  <button
                    key={p.playerId}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(p.playerId)}
                    className={`flex min-h-11 items-center gap-1.5 rounded-full border-[3px] py-0.5 pl-1 pr-3 font-display font-semibold ${on ? "border-ink shadow-[0_3px_0_var(--color-ink)]" : "border-line text-ink-soft"}`}
                    style={{ background: on ? `color-mix(in srgb, ${getColor(p.color).hex} 35%, var(--color-paper))` : "var(--color-paper)" }}
                  >
                    <Sprite sprite={p.sprite} color={p.color} size={30} title="" />
                    {p.nickname}
                    {on && <span aria-hidden>✓</span>}
                  </button>
                );
              })}
            </div>
          )}
          {players.length > present.length && present.length > 0 && (
            <p className="mt-1.5 text-sm text-ink-soft">{party && players.length <= max ? "Tap a name to sit them out. " : ""}Anyone not picked watches live.</p>
          )}
        </div>

        {/* A solo-only setting (the computer opponent's level) only shows when you play solo. */}
        {game.settings.filter((def) => present.length === 1 || !/only when you play solo/i.test(def.help ?? "")).map((def) => (
          <Segmented
            key={def.key}
            label={def.label}
            help={def.help}
            options={def.options}
            many={def.many}
            value={settings[def.key]}
            onChange={(v) => update({ bestOf, settings: { ...settings, [def.key]: v } })}
          />
        ))}
        {present.length !== 1 && <Segmented
          label="Match length"
          options={BEST_OF_OPTIONS.map((n) => ({ value: n, label: n === 1 ? "One game" : `Best of ${n}` }))}
          value={bestOf}
          onChange={(v) => update({ settings, bestOf: Number(v) })}
        />}

        {!ok && players.length >= min && (
          <p className="-mb-2 text-center text-sm font-semibold text-berry-dark">
            {present.length < min ? `Pick ${min - present.length} more ${min - present.length === 1 ? "player" : "players"} to start.` : `Too many players: ${max} at most.`}
          </p>
        )}
        <button className={`btn btn-primary z-10 w-full ${ok ? "sticky bottom-3" : ""}`} disabled={!ok} onClick={start}>
          Start {game.name}{party && ok ? (present.length === 1 ? " · solo" : ` · ${present.length} players`) : ""}
        </button>
      </section>
    </div>
  );
}
