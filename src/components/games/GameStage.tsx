"use client";

import { useState } from "react";
import { Sprite } from "@/components/Sprite";
import type { GameSessionApi } from "@/games/useGameSession";
import type { Seat } from "@/games/types";
import type { PlayerPresence } from "@/lib/backend";
import { getColor } from "@/lib/colors";

/** The match screen everyone in the lobby sees: the seated players play, the rest watch. */
export function GameStage({ api, players, myId, isHost, onChangeGame }: {
  api: GameSessionApi;
  players: PlayerPresence[];
  myId: string;
  isHost: boolean;
  onChangeGame: () => void;
}) {
  const { session, game, state, outcome, score, actions } = api;
  const [menu, setMenu] = useState(false);
  if (!session || !game || state === null || !score) return null;

  const seats = session.seats;
  const found = seats.findIndex((s) => s.playerId === myId);
  const mySeat = found < 0 ? null : found;
  const online = (id: string) => players.some((p) => p.playerId === id);
  const onlineIds = seats.filter((s) => online(s.playerId)).map((s) => s.playerId);
  const others = seats.filter((s) => s.playerId !== myId);
  const dropped = mySeat === null ? [] : others.filter((s) => !online(s.playerId));
  const duel = seats.length === 2;
  const turn = !outcome && game.turnOf ? game.turnOf(state) : null;
  const watchers = players.filter((p) => !seats.some((s) => s.playerId === p.playerId));
  const Board = game.Board;

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-3 px-3 pb-8 pt-3 sm:gap-4 sm:px-4 sm:pt-5">
      <header className="flex items-center gap-2">
        <h1 className="font-display text-2xl font-bold sm:text-3xl">{game.name}</h1>
        <span className="rounded-full border-2 border-ink bg-paper px-2 text-xs font-extrabold">
          {session.bestOf === 1 ? "One game" : `Round ${session.round} · best of ${session.bestOf}`}
        </span>
        {mySeat === null && <span className="rounded-full border-2 border-ink bg-sky-soft px-2 text-xs font-extrabold">Watching</span>}
        {isHost && (
          <div className="relative ml-auto">
            <button className="btn btn-secondary btn-small" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>Host ▾</button>
            {menu && (
              <div className="card absolute right-0 top-12 z-20 flex w-48 flex-col gap-1 p-2">
                <button className="rounded-lg px-3 py-2 text-left font-display font-semibold hover:bg-butter" onClick={() => { setMenu(false); actions.rematch(); }}>Restart match</button>
                <button className="rounded-lg px-3 py-2 text-left font-display font-semibold hover:bg-butter" onClick={() => { setMenu(false); onChangeGame(); }}>Change game</button>
                <button className="rounded-lg px-3 py-2 text-left font-display font-semibold text-berry-dark hover:bg-butter" onClick={() => { setMenu(false); actions.end(); }}>End, back to lobby</button>
              </div>
            )}
          </div>
        )}
      </header>

      {duel ? (
        <section className="grid grid-cols-2 gap-2 sm:gap-3">
          {seats.map((s, i) => (
            <SeatCard key={s.playerId} seat={s} wins={score.wins[i]} showWins={session.bestOf > 1}
              isMe={s.playerId === myId} turn={turn === s.playerId} online={online(s.playerId)} align={i === 0 ? "left" : "right"} />
          ))}
        </section>
      ) : (
        <section className="flex flex-wrap justify-center gap-1.5" aria-label="Players">
          {seats.map((s, i) => (
            <SeatChip key={s.playerId} seat={s} wins={score.wins[i]} showWins={session.bestOf > 1}
              isMe={s.playerId === myId} online={online(s.playerId)} />
          ))}
        </section>
      )}

      {dropped.length > 0 && !outcome && (
        <p className="rounded-xl border-[3px] border-ink bg-butter px-3 py-2 text-center font-display font-semibold">
          {names(dropped)} dropped out.{" "}
          {duel ? "Waiting for them to come back…" : "The race goes on without them."}
        </p>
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
          roundKey={`${session.id}:${session.round}`}
          outcome={outcome}
          opponentOnline={others.every((s) => online(s.playerId))}
          online={onlineIds}
        />
      </section>

      {watchers.length > 0 && (
        <footer className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold text-ink-soft">
          Watching:
          {watchers.map((p) => (
            <span key={p.playerId} className="flex items-center gap-1 rounded-full border-2 border-line bg-paper py-0.5 pl-0.5 pr-2">
              <Sprite sprite={p.sprite} color={p.color} size={20} />{p.nickname}
            </span>
          ))}
        </footer>
      )}

      {outcome && (
        <ResultCard
          key={`${session.id}:${session.round}`}
          seats={seats}
          winner={outcome.winner}
          reason={outcome.reason}
          headline={outcome.headline}
          myId={myId}
          matchOver={score.matchOver}
          champion={score.champion}
          wins={score.wins}
          bestOf={session.bestOf}
          isHost={isHost}
          onNext={actions.nextRound}
          onRematch={actions.rematch}
          onChangeGame={onChangeGame}
          onEnd={actions.end}
        />
      )}
    </main>
  );
}

function names(seats: Seat[]) {
  const n = seats.map((s) => s.nickname);
  return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

function SeatChip({ seat, wins, showWins, isMe, online }: { seat: Seat; wins: number; showWins: boolean; isMe: boolean; online: boolean }) {
  const hex = getColor(seat.color).hex;
  return (
    <span
      className={`flex items-center gap-1 rounded-full border-[3px] py-0.5 pl-0.5 pr-2.5 font-display text-sm font-semibold ${isMe ? "border-ink shadow-[0_3px_0_var(--color-ink)]" : "border-line"}`}
      style={{ background: `color-mix(in srgb, ${hex} ${isMe ? 34 : 16}%, var(--color-paper))` }}
    >
      <Sprite sprite={seat.sprite} color={seat.color} size={26} className={online ? "" : "opacity-40 grayscale"} />
      <span className="max-w-[7rem] truncate">{isMe ? "You" : seat.nickname}</span>
      {showWins && <b className="ml-0.5 tabular-nums">{wins}</b>}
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
      <Sprite sprite={seat.sprite} color={seat.color} size={44} bounce={turn} className={online ? "" : "opacity-40 grayscale"} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-display text-lg font-semibold leading-tight">{seat.nickname}</div>
        <div className="text-xs font-extrabold text-ink-soft">
          {turn ? (isMe ? "Your turn!" : "Their turn") : isMe ? "You" : online ? " " : "Offline"}
        </div>
      </div>
      {showWins && <div className="font-display text-3xl font-bold">{wins}</div>}
    </div>
  );
}

function ResultCard({ seats, winner, reason, headline, myId, matchOver, champion, wins, bestOf, isHost, onNext, onRematch, onChangeGame, onEnd }: {
  seats: Seat[]; winner: string | null; reason?: string; headline?: string; myId: string; matchOver: boolean; champion: Seat | null;
  wins: number[]; bestOf: number; isHost: boolean;
  onNext: () => void; onRematch: () => void; onChangeGame: () => void; onEnd: () => void;
}) {
  const [hidden, setHidden] = useState(false);
  const roundWinner = seats.find((s) => s.playerId === winner) ?? null;
  const star = matchOver ? champion ?? roundWinner : roundWinner;
  const iAmIn = seats.some((s) => s.playerId === myId);
  const title = headline && !(matchOver && bestOf > 1) ? headline : matchOver && bestOf > 1
    ? champion ? (champion.playerId === myId ? "You win the match!" : `${champion.nickname} wins the match!`) : "Match tied!"
    : star ? (star.playerId === myId ? "You win!" : `${star.nickname} wins!`) : "It's a draw!";
  const duel = seats.length === 2;
  const scoreLine = duel
    ? `${seats[0].nickname} ${wins[0]} – ${wins[1]} ${seats[1].nickname}`
    : seats.map((s, i) => ({ s, w: wins[i] })).sort((a, b) => b.w - a.w).map(({ s, w }) => `${s.nickname} ${w}`).join(" · ");
  const sub = matchOver && bestOf > 1 ? (duel ? `Final score ${wins[0]}–${wins[1]}` : `Final score: ${scoreLine}`) : reason;

  if (hidden) {
    return (
      <button className="btn btn-primary btn-small fixed bottom-3 right-3 z-30" onClick={() => setHidden(false)}>
        Show result
      </button>
    );
  }
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-labelledby="result-title">
      <div className="card pop-in w-full max-w-sm p-6 text-center">
        <div className="mb-2 flex flex-wrap justify-center gap-2">
          {star ? <Sprite sprite={star.sprite} color={star.color} size={88} bounce /> : seats.map((s) => <Sprite key={s.playerId} sprite={s.sprite} color={s.color} size={duel ? 64 : 40} bounce />)}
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
                <button className="btn btn-secondary flex-1" onClick={onChangeGame}>Change game</button>
                <button className="btn btn-secondary flex-1" onClick={onEnd}>Lobby</button>
              </div>
            </>
          ) : (
            <p className="font-display text-ink-soft">{iAmIn ? "Waiting for the host…" : "The host picks what's next."}</p>
          )}
          <button className="text-sm font-bold text-ink-soft underline" onClick={() => setHidden(true)}>See the board</button>
        </div>
      </div>
    </div>
  );
}
