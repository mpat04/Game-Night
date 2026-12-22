"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sprite } from "@/components/Sprite";
import type { GameSessionApi } from "@/games/useGameSession";
import type { Seat } from "@/games/types";
import type { PlayerPresence } from "@/lib/backend";
import { getColor } from "@/lib/colors";

/** The match screen everyone in the lobby sees: the seated players play, the rest watch. */
export function GameStage({ api, players, myId, isHost, hostNote, onChangeGame, onLeave }: {
  api: GameSessionApi;
  players: PlayerPresence[];
  myId: string;
  isHost: boolean;
  /** For non-hosts: who decides what happens next (e.g. "Mit left. Ava picks what's next."). */
  hostNote?: string | null;
  onChangeGame: () => void;
  onLeave?: () => void;
}) {
  const { session, game, state, outcome, score, actions } = api;
  // A board can hold the result card back while it plays its own ending (per round).
  const roundKey = session ? `${session.id}:${session.round}` : "";
  const [held, setHeld] = useState<string | null>(null);
  const holdResult = useCallback((hold: boolean) => setHeld(hold ? roundKey : null), [roundKey]);
  if (!session || !game || state === null || !score) return null;

  const seats = session.seats;
  // The scoreboard also lists any computer players, so their round wins show.
  const table = score.table;
  const found = seats.findIndex((s) => s.playerId === myId);
  const mySeat = found < 0 ? null : found;
  const seated = (id: string) => seats.some((s) => s.playerId === id);
  const online = (id: string) => !seated(id) || players.some((p) => p.playerId === id);
  const onlineIds = seats.filter((s) => online(s.playerId)).map((s) => s.playerId);
  const others = seats.filter((s) => s.playerId !== myId);
  const dropped = mySeat === null ? [] : others.filter((s) => !online(s.playerId) && !game.isOut?.(state, s.playerId));
  // Watchers: every seated player left (e.g. a solo game against the computer), so nothing can move any more.
  const abandoned = mySeat === null && seats.length > 0 && seats.every((s) => !online(s.playerId));
  const duel = seats.length === 2 && table.length === 2;
  const dropNote = game.dropNote ?? (duel ? "Waiting for them to come back…" : "The game goes on without them.");
  const presentIds = players.map((p) => p.playerId);
  const rematch = () => actions.rematch(presentIds);
  const turn = !outcome && game.turnOf ? game.turnOf(state) : null;
  const watchers = players.filter((p) => !seats.some((s) => s.playerId === p.playerId));
  const Board = game.Board;

  return (
    <div key={session.id} className={`screen-in mx-auto flex min-h-dvh max-w-5xl flex-col gap-3 px-3 pt-3 sm:gap-4 sm:px-4 sm:pt-5 ${outcome ? "pb-24" : "pb-8"}`}>
      <header className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <h1 className="min-w-0 truncate font-display text-2xl font-bold leading-tight sm:text-3xl">{game.name}</h1>
          <span className="flex shrink-0 gap-1.5">
            {/* "One game" says little, so on narrow phones it gives its row back to the board. */}
            <span key={session.round} className={`pop-in rounded-full border-2 border-ink bg-paper px-2 text-xs font-extrabold ${session.bestOf === 1 ? "hidden min-[400px]:inline" : ""}`}>
              {session.bestOf === 1 ? "One game" : `Round ${session.round} · best of ${session.bestOf}`}
            </span>
            {mySeat === null && <span className="rounded-full border-2 border-ink bg-sky-soft px-2 text-xs font-extrabold">Watching</span>}
          </span>
        </div>
        <StageMenu
          isHost={isHost}
          onRestart={rematch}
          onChangeGame={onChangeGame}
          onEnd={actions.end}
          onLeave={onLeave}
        />
      </header>

      {table.length === 2 ? (
        <section className="grid grid-cols-2 gap-2 sm:gap-3">
          {table.map((s, i) => (
            <SeatCard key={s.playerId} seat={s} wins={score.wins[i]} showWins={session.bestOf > 1}
              isMe={s.playerId === myId} turn={turn === s.playerId} online={online(s.playerId)} align={i === 0 ? "left" : "right"} />
          ))}
        </section>
      ) : (
        <section className="flex flex-wrap justify-center gap-1.5" aria-label="Players">
          {table.map((s, i) => (
            <SeatChip key={s.playerId} seat={s} wins={score.wins[i]} showWins={session.bestOf > 1}
              isMe={s.playerId === myId} online={online(s.playerId)} turn={turn === s.playerId} />
          ))}
        </section>
      )}

      {dropped.length > 0 && !outcome && (
        <div className="toast-in flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-xl border-[3px] border-ink bg-butter px-3 py-2 text-center font-display font-semibold">
          <span>
            {names(dropped)} dropped out.{dropNote ? ` ${dropNote}` : ""}
          </span>
          {duel && (isHost ? (
            <button className="btn btn-secondary btn-small" onClick={actions.end}>Back to lobby</button>
          ) : (
            <span className="text-sm text-ink-soft">The host can end the game from their menu.</span>
          ))}
        </div>
      )}

      {abandoned && !outcome && (
        <div className="toast-in flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-xl border-[3px] border-ink bg-butter px-3 py-2 text-center font-display font-semibold">
          <span>{names(seats)} left, so this game can&apos;t go on.</span>
          {isHost ? (
            <button className="btn btn-secondary btn-small" onClick={actions.end}>Back to lobby</button>
          ) : (
            <span className="text-sm text-ink-soft">The host can end it from their menu.</span>
          )}
        </div>
      )}

      <section className="relative">
        <Board
          state={state}
          settings={session.settings}
          seats={seats}
          myId={myId}
          mySeat={mySeat}
          seed={session.seed}
          round={session.round}
          moveCount={session.moves.length}
          sendMove={actions.sendMove}
          sendSignal={actions.sendSignal}
          onSignal={actions.onSignal}
          roundKey={roundKey}
          outcome={outcome}
          opponentOnline={others.every((s) => online(s.playerId))}
          online={onlineIds}
          holdResult={holdResult}
        />
      </section>

      {watchers.length > 0 && (
        <footer className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold text-ink-soft">
          Watching:
          {watchers.map((p) => (
            <span key={p.playerId} className="flex items-center gap-1 rounded-full border-2 border-line bg-paper py-0.5 pl-0.5 pr-2">
              <Sprite sprite={p.sprite} color={p.color} size={20} title="" />{p.playerId === myId ? "You" : p.nickname}
            </span>
          ))}
        </footer>
      )}

      {outcome && held !== roundKey && (
        <ResultCard
          key={roundKey}
          seats={table}
          winner={outcome.winner}
          winners={outcome.winners}
          reason={outcome.reason}
          headline={outcome.headline}
          myId={myId}
          matchOver={score.matchOver}
          champion={score.champion}
          wins={score.wins}
          bestOf={session.bestOf}
          isHost={isHost}
          hostNote={hostNote}
          onNext={() => actions.nextRound(presentIds)}
          onRematch={rematch}
          onChangeGame={onChangeGame}
          onEnd={actions.end}
        />
      )}
    </div>
  );
}

type MenuItem = { label: string; run: () => void; confirm?: string; danger?: boolean };

/** Top-right menu: everyone can leave; the host also restarts, swaps or ends the game. */
function StageMenu({ isHost, onRestart, onChangeGame, onEnd, onLeave }: {
  isHost: boolean; onRestart: () => void; onChangeGame: () => void; onEnd: () => void; onLeave?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [arm, setArm] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const armedAt = useRef(0);
  const toggle = useRef<HTMLButtonElement>(null);
  /** Up/Down walk the menu items, wrapping around. */
  function arrows(e: React.KeyboardEvent) {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const list = [...(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + step + list.length) % list.length]?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) { setOpen(false); setArm(null); } };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false); setArm(null);
      // Keyboard users go back to the toggle rather than being dropped on <body>.
      if (box.current?.contains(document.activeElement)) toggle.current?.focus();
    };
    // Opened from the keyboard: land on the first item.
    if (toggle.current?.matches(":focus-visible")) box.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    document.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); window.removeEventListener("keydown", esc); };
  }, [open]);

  const items: MenuItem[] = [
    ...(isHost ? [
      { label: "Restart match", run: onRestart, confirm: "Tap again to restart" },
      { label: "Change game", run: onChangeGame },
      { label: "End, back to lobby", run: onEnd, confirm: "Tap again to end for everyone", danger: true },
    ] : []),
    ...(onLeave ? [{ label: "Leave lobby", run: onLeave, confirm: "Tap again to leave", danger: true }] : []),
  ];
  if (!items.length) return null;

  return (
    <div ref={box} className="relative shrink-0">
      <button
        ref={toggle}
        className="btn btn-secondary btn-small min-h-11"
        onClick={() => { setOpen((o) => !o); setArm(null); }}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        {isHost ? <><span aria-hidden>👑</span> Host</> : "Menu"} <span aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
        <div className="card menu-in absolute right-0 top-14 z-30 flex w-60 flex-col gap-1 p-2" role="menu" onKeyDown={arrows}>
          {items.map((it) => {
            const armed = arm === it.label;
            return (
              <button
                key={it.label}
                role="menuitem"
                className={`min-h-11 rounded-lg px-3 py-2 text-left font-display font-semibold transition-colors ${
                  armed ? "bg-berry-deep text-white" : it.danger ? "text-berry-dark hover:bg-butter" : "hover:bg-butter"
                }`}
                onClick={() => {
                  if (it.confirm && !armed) { setArm(it.label); armedAt.current = performance.now(); return; }
                  // A double-tap shouldn't arm and confirm in one go.
                  if (it.confirm && performance.now() - armedAt.current < 350) return;
                  setOpen(false);
                  setArm(null);
                  it.run();
                }}
              >
                {armed ? it.confirm : it.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const CONFETTI = ["#FF7A6B", "#FCC419", "#38D9A9", "#4DABF7", "#B197FC", "#F783AC", "#94D82D"];

/** A short, one-off burst of paper confetti. */
function Confetti() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
      {Array.from({ length: 28 }, (_, i) => (
        <span
          key={i}
          className="confetti"
          style={{
            left: `${(i * 37 + 7) % 100}%`,
            background: CONFETTI[i % CONFETTI.length],
            animationDelay: `${(i % 7) * 90}ms`,
            animationDuration: `${2.2 + ((i * 13) % 10) / 10}s`,
            ["--drift" as string]: `${((i * 53) % 120) - 60}px`,
            borderRadius: i % 3 === 0 ? "999px" : undefined,
          }}
        />
      ))}
    </div>
  );
}

function names(seats: Seat[]) {
  const n = seats.map((s) => s.nickname);
  return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

function SeatChip({ seat, wins, showWins, isMe, online, turn }: { seat: Seat; wins: number; showWins: boolean; isMe: boolean; online: boolean; turn: boolean }) {
  const hex = getColor(seat.color).hex;
  return (
    <span
      className={`flex items-center gap-1 rounded-full border-[3px] py-0.5 pl-0.5 pr-2.5 font-display text-sm font-semibold transition-transform duration-200 ${isMe || turn ? "border-ink shadow-[0_3px_0_var(--color-ink)]" : "border-line"} ${turn ? "-translate-y-0.5 ring-[3px]" : ""}`}
      style={{ background: `color-mix(in srgb, ${hex} ${isMe || turn ? 34 : 16}%, var(--color-paper))`, ["--tw-ring-color" as string]: hex }}
      title={turn ? `${isMe ? "Your" : `${seat.nickname}'s`} turn` : undefined}
    >
      <Sprite sprite={seat.sprite} color={seat.color} size={26} bounce={turn} className={online ? "" : "opacity-40 grayscale"} title="" />
      <span className="max-w-[7rem] truncate">{isMe ? "You" : seat.nickname}</span>
      {showWins && <b className="ml-0.5 tabular-nums"><span className="sr-only">, wins: </span>{wins}</b>}
      {(turn || !online) && <span className="sr-only">{turn ? (isMe ? ", your turn" : ", their turn") : ""}{online ? "" : ", offline"}</span>}
    </span>
  );
}

function SeatCard({ seat, wins, showWins, isMe, turn, online, align }: {
  seat: Seat; wins: number; showWins: boolean; isMe: boolean; turn: boolean; online: boolean; align: "left" | "right";
}) {
  const hex = getColor(seat.color).hex;
  return (
    <div
      className={`card flex items-center gap-2 p-2 transition-transform sm:p-3 ${align === "right" ? "flex-row-reverse text-right" : ""} ${turn ? "-translate-y-0.5 ring-4" : ""}`}
      style={{ background: `color-mix(in srgb, ${hex} ${turn ? 34 : 14}%, var(--color-paper))`, ["--tw-ring-color" as string]: hex }}
    >
      <Sprite sprite={seat.sprite} color={seat.color} size={44} bounce={turn} className={online ? "" : "opacity-40 grayscale"} title="" />
      <div className="min-w-0 flex-1">
        <div className="truncate font-display text-lg font-semibold leading-tight">{seat.nickname}</div>
        <div className="text-xs font-extrabold text-ink-soft">
          {!online ? "Offline" : turn ? (isMe ? "Your turn!" : "Their turn") : isMe ? "You" : " "}
        </div>
      </div>
      {showWins && <div className="font-display text-3xl font-bold">{wins}</div>}
    </div>
  );
}

function ResultCard({ seats, winner, winners, reason, headline, myId, matchOver, champion, wins, bestOf, isHost, hostNote, onNext, onRematch, onChangeGame, onEnd }: {
  seats: Seat[]; winner: string | null; winners?: string[]; reason?: string; headline?: string; myId: string; matchOver: boolean; champion: Seat | null;
  wins: number[]; bestOf: number; isHost: boolean; hostNote?: string | null;
  onNext: () => void; onRematch: () => void; onChangeGame: () => void; onEnd: () => void;
}) {
  const [hidden, setHidden] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const reopen = useRef<HTMLButtonElement>(null);
  // Focus follows the result: into the card when it shows, onto
  // "Show result" when it's tucked away. Esc tucks it away to look at the board.
  useEffect(() => {
    if (hidden) { reopen.current?.focus({ preventScroll: true }); return; }
    // The card, not its first button: an Enter still on its way from a word game mustn't hit "Rematch".
    card.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Another dialog on top (the game picker after "Change game") handles its own Esc.
      const other = (document.activeElement as HTMLElement | null)?.closest("[role=dialog]");
      if (other && !other.contains(card.current)) return;
      setHidden(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden]);
  const roundWinner = seats.find((s) => s.playerId === winner) ?? null;
  // A tied match has no star, even if someone took the last round.
  const star = matchOver && bestOf > 1 ? champion : roundWinner;
  const iAmIn = seats.some((s) => s.playerId === myId);
  const title = headline && !(matchOver && bestOf > 1) ? headline : matchOver && bestOf > 1
    ? champion ? (champion.playerId === myId ? "You win the match!" : `${champion.nickname} wins the match!`) : "Match tied!"
    : star ? (star.playerId === myId ? "You win!" : `${star.nickname} wins!`) : "It's a draw!";
  const duel = seats.length === 2;
  const who = (s: Seat) => (s.playerId === myId ? "You" : s.nickname);
  const scoreLine = duel
    ? `${who(seats[0])} ${wins[0]} – ${wins[1]} ${who(seats[1])}`
    : seats.map((s, i) => ({ s, w: wins[i] })).sort((a, b) => b.w - a.w).map(({ s, w }) => `${who(s)} ${w}`).join(" · ");
  const last = roundWinner ? `${roundWinner.playerId === myId ? "You" : roundWinner.nickname} took the last round.` : "The last round was a draw.";
  const sub = matchOver && bestOf > 1 ? `${duel ? `Final score ${wins[0]}–${wins[1]}` : `Final score: ${scoreLine}`}${champion ? "" : `. ${last}`}` : reason;

  // Celebrate when I won (the round, or the whole match).
  // A team win (e.g. Imposter's crew) celebrates every member, unless a match champion says otherwise.
  const team = !(matchOver && bestOf > 1) && !roundWinner && winners?.length ? seats.filter((s) => winners.includes(s.playerId)) : null;
  const iWon = (!!star && (star.playerId === myId || (matchOver && champion?.playerId === myId))) || !!team?.some((s) => s.playerId === myId);

  if (hidden) {
    return (
      <button ref={reopen} className="btn btn-primary btn-small pop-in min-h-11 fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-3 z-30" onClick={() => setHidden(false)}>
        {isHost ? "What's next?" : "Show result"}
      </button>
    );
  }
  return (
    <div className="result-backdrop fixed inset-0 z-30 grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-labelledby="result-title">
      {iWon && <Confetti />}
      <div ref={card} tabIndex={-1} className="card pop-in w-full max-w-sm p-6 text-center outline-none">
        <div className="mb-2 flex flex-wrap justify-center gap-2">
          {star ? <Sprite sprite={star.sprite} color={star.color} size={88} bounce /> : (team ?? seats).map((s) => <Sprite key={s.playerId} sprite={s.sprite} color={s.color} size={duel ? 64 : 40} bounce />)}
        </div>
        <h2 id="result-title" className="font-display text-3xl font-bold">{title}</h2>
        {sub && <p className="mt-1 text-ink-soft">{sub}</p>}
        {!matchOver && bestOf > 1 && <p className="mt-1 font-display text-lg">{scoreLine}</p>}
        <div className="mt-5 flex flex-col gap-2">
          {isHost ? (
            <>
              {matchOver ? (
                <button className="btn btn-primary" onClick={onRematch}>{seats.length === 1 ? "Play again" : "Rematch"}</button>
              ) : (
                <button className="btn btn-primary" onClick={onNext}>Next round</button>
              )}
              <div className="flex gap-2">
                <button className="btn btn-secondary flex-1 px-2 text-base sm:px-3" onClick={onChangeGame}>Change game</button>
                <button className="btn btn-secondary flex-1 px-2 text-base sm:px-3" onClick={onEnd}>Back to lobby</button>
              </div>
            </>
          ) : (
            <p className="font-display text-ink-soft">{hostNote ?? (iAmIn ? "Waiting for the host…" : "The host picks what's next.")}</p>
          )}
          <button className="-mb-2 min-h-11 text-sm font-bold text-ink-soft underline" onClick={() => setHidden(true)} aria-keyshortcuts="Escape">See the board</button>
        </div>
      </div>
    </div>
  );
}
