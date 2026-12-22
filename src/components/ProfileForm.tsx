"use client";

import { useEffect, useState } from "react";
import { Sprite } from "@/components/Sprite";
import type { PlayerPresence } from "@/lib/backend";
import { getColor, PLAYER_COLORS } from "@/lib/colors";
import { cleanNickname, formatCode, NICKNAME_MAX } from "@/lib/constants";
import { getSavedProfile, type Profile } from "@/lib/identity";
import { getSprite, SPRITES, type SpriteId } from "@/lib/sprites";
import type { Conflict } from "@/lib/useLobby";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

type Props = {
  code: string;
  players: PlayerPresence[];
  isHost: boolean;
  conflict: Conflict;
  busy: boolean;
  onSubmit: (p: Profile) => void;
};

const CONFLICT_TEXT: Record<NonNullable<Conflict>, string> = {
  nickname: "Someone grabbed that name a moment before you. Pick another!",
  color: "Someone grabbed that color a moment before you. Pick another!",
  full: "The lobby filled up just before you got in.",
};

/**
 * Arrow keys move through a grid of radio buttons (and pick as they go), so the form is
 * three Tab stops instead of thirty. Disabled (taken) options are skipped.
 */
function gridKeys(e: React.KeyboardEvent<HTMLElement>, cols: number, onPick: (el: HTMLButtonElement) => void) {
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols, Home: -Infinity, End: Infinity }[e.key];
  if (step === undefined) return;
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]")];
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  const usable = (i: number) => items[i] && !items[i].disabled;
  let i = at;
  if (step === -Infinity) { i = items.findIndex((_, k) => usable(k)); }
  else if (step === Infinity) { i = items.length - 1; while (i > 0 && !usable(i)) i--; }
  else {
    for (let n = 0; n < items.length; n++) {
      i = (i + step + items.length) % items.length;
      if (usable(i)) break;
    }
  }
  if (i >= 0 && usable(i)) { items[i].focus(); onPick(items[i]); }
}

export function ProfileForm({ code, players, isHost, conflict, busy, onSubmit }: Props) {
  const takenNames = new Set(players.map((p) => p.nickname.trim().toLowerCase()));
  const takenColors = new Set(players.map((p) => p.color));

  const [nickname, setNickname] = useState("");
  const [color, setColor] = useState<string>("");
  const [sprite, setSprite] = useState<SpriteId>("cat");
  useDocumentTitle(`Join lobby ${formatCode(code)}`);

  // Prefill from last time (once, on the client).
  useEffect(() => {
    const saved = getSavedProfile();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser storage after mount
    if (saved) { setNickname(saved.nickname); setColor(saved.color); setSprite(saved.sprite); }
    else setSprite(SPRITES[Math.floor(Math.random() * SPRITES.length)].id);
  }, []);

  // Pick a free color if ours is taken or unset.
  const freeColor = PLAYER_COLORS.find((c) => !takenColors.has(c.id))?.id ?? PLAYER_COLORS[0].id;
  const activeColor = color && !takenColors.has(color) ? color : freeColor;

  const name = cleanNickname(nickname);
  const nameTaken = takenNames.has(name.toLowerCase());
  const canSubmit = name.length > 0 && !nameTaken && !busy;

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 py-6 sm:py-10">
      <header className="mb-5 text-center">
        <p className="font-display text-ink-soft">
          Lobby <span className="font-semibold tracking-widest text-ink">{formatCode(code)}</span>
          {" · "}
          {players.length === 0 ? "you're first here" : `${players.length} ${players.length === 1 ? "player" : "players"} here`}
        </p>
        <h1 className="font-display text-4xl font-bold sm:text-5xl">
          {isHost ? "Set up your player" : "Grab a seat"}
        </h1>
      </header>

      <form
        className="card flex flex-col gap-6 p-5 sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) onSubmit({ nickname: name, color: activeColor, sprite });
        }}
      >
        {conflict && (
          <p className="rounded-xl border-2 border-berry bg-berry/10 px-4 py-2 font-semibold text-berry-dark">
            {CONFLICT_TEXT[conflict]}
          </p>
        )}

        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
          <div className="flex shrink-0 flex-col items-center gap-2">
            <div className="grid size-36 place-items-center rounded-3xl border-[3px] border-ink bg-cream">
              <Sprite sprite={sprite} color={activeColor} size={104} bounce title={`Your character: ${getColor(activeColor).name} ${getSprite(sprite).name}`} />
            </div>
            <span className="max-w-36 truncate font-display text-lg font-semibold">{name || "You"}</span>
          </div>

          <label className="flex w-full flex-col gap-2">
            <span className="font-display text-xl font-semibold">Nickname</span>
            <input
              className="input"
              value={nickname}
              maxLength={NICKNAME_MAX}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="What should we call you?"
              autoFocus
              autoComplete="nickname"
              enterKeyHint="go"
            />
            <span className={`text-sm ${nameTaken ? "font-semibold text-berry-dark" : "text-ink-soft"}`}>
              {nameTaken ? "Someone in this lobby already has that name." : `${name.length}/${NICKNAME_MAX} characters`}
            </span>
          </label>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-display text-xl font-semibold">Color</legend>
          <div className="grid grid-cols-6 gap-2 sm:gap-3" role="radiogroup" aria-label="Color"
            onKeyDown={(e) => gridKeys(e, 6, (el) => setColor(el.dataset.value!))}>
            {PLAYER_COLORS.map((c) => {
              const taken = takenColors.has(c.id);
              const selected = activeColor === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={taken}
                  onClick={() => setColor(c.id)}
                  aria-label={`${c.name}${taken ? " (taken)" : ""}`}
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  data-value={c.id}
                  title={taken ? `${c.name} is taken` : c.name}
                  className={`relative aspect-square rounded-2xl border-[3px] border-ink transition-transform ${
                    selected ? "scale-105 ring-4 ring-ink/80 ring-offset-2 ring-offset-paper" : "hover:-translate-y-0.5"
                  } ${taken ? "cursor-not-allowed opacity-35" : ""}`}
                  style={{ background: c.hex }}
                >
                  {taken && <span aria-hidden className="absolute inset-0 grid place-items-center font-display text-2xl text-ink">×</span>}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-display text-xl font-semibold">Character</legend>
          <div className="grid grid-cols-5 gap-1.5 sm:gap-3" role="radiogroup" aria-label="Character"
            onKeyDown={(e) => gridKeys(e, 5, (el) => setSprite(el.dataset.value as SpriteId))}>
            {SPRITES.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSprite(s.id)}
                role="radio"
                aria-checked={sprite === s.id}
                aria-label={s.name}
                tabIndex={sprite === s.id ? 0 : -1}
                data-value={s.id}
                className={`flex min-w-0 flex-col items-center rounded-2xl border-[3px] border-ink px-0 py-2 transition-transform sm:px-1 ${
                  sprite === s.id ? "bg-butter" : "bg-paper hover:-translate-y-0.5"
                }`}
              >
                <Sprite sprite={s.id} color={activeColor} size={44} bounce={sprite === s.id} className="pointer-events-none" title="" />
                <span aria-hidden className="max-w-full truncate text-[10px] font-bold tracking-tighter min-[400px]:text-xs sm:text-sm sm:tracking-normal">{s.name}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <button className={`btn btn-primary z-10 w-full text-xl ${canSubmit ? "sticky bottom-3" : ""}`} type="submit" disabled={!canSubmit}>
          {busy ? "Joining…" : isHost ? "Open the lobby" : "Join the lobby"}
        </button>
      </form>

      {players.length > 0 && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <span className="font-display text-ink-soft">Already here:</span>
          {players.map((p) => (
            <span key={p.playerId} className="flex items-center gap-1 rounded-full border-2 border-ink bg-paper py-0.5 pl-1 pr-3 text-sm font-bold">
              <Sprite sprite={p.sprite} color={p.color} size={24} title="" />
              {p.nickname}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
