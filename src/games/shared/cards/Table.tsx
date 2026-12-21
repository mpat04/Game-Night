"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Sprite } from "@/components/Sprite";
import { getColor } from "@/lib/colors";
import type { Seat } from "../../types";
import { CardBack } from "./art";

/** A small tag on a seat ("Dealer", "Bot", "Last card!"). */
export function Tag({ children, tone = "butter" }: { children: ReactNode; tone?: "butter" | "berry" | "sky" | "mint" }) {
  const bg = tone === "berry" ? "bg-berry text-white" : tone === "sky" ? "bg-sky-soft" : tone === "mint" ? "bg-mintbg" : "bg-butter";
  return <span className={`rounded-full border-2 border-ink px-1.5 text-[0.65rem] font-extrabold ${bg}`}>{children}</span>;
}

/** Another player at the table: who they are, what's going on with them, and their face-down cards. */
export function SeatBox({ seat, name, turn, dim, tags, count, children, compact }: {
  seat: Seat;
  name: string;
  turn: boolean;
  dim?: boolean;
  tags?: ReactNode;
  /** Face-down cards to fan out. */
  count?: number;
  children?: ReactNode;
  compact?: boolean;
}) {
  const hex = getColor(seat.color).hex;
  return (
    <div
      className={`flex min-w-0 flex-col gap-1 rounded-2xl border-[3px] ${compact ? "p-1.5" : "p-2"} ${turn ? "border-ink shadow-[0_3px_0_var(--color-ink)]" : "border-line"} ${dim ? "opacity-50" : ""}`}
      style={{ background: `color-mix(in srgb, ${hex} ${turn ? 26 : 12}%, var(--color-paper))` }}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Sprite sprite={seat.sprite} color={seat.color} size={22} bounce={turn} className={dim ? "opacity-40 grayscale" : ""} />
        <span className="truncate font-display text-sm font-semibold">{name}</span>
        {tags}
      </div>
      {count !== undefined && <Fan count={count} />}
      {children}
    </div>
  );
}

/** A little overlapping fan of card backs with the count on it. */
export function Fan({ count, max = 9 }: { count: number; max?: number }) {
  const shown = Math.min(count, max);
  return (
    <div className="flex h-[2.6rem] items-center sm:h-[3.4rem]">
      {count === 0 ? (
        <span className="text-xs font-bold text-ink-soft">No cards</span>
      ) : (
        <>
          <div className="flex">
            {Array.from({ length: shown }, (_, i) => (
              <div key={i} className={i ? "-ml-5 sm:-ml-7" : ""}><CardBack size="xs" /></div>
            ))}
          </div>
          <b key={count} className="cm-bump ml-1.5 rounded-full border-2 border-ink bg-paper px-1.5 text-xs tabular-nums">{count}</b>
        </>
      )}
    </div>
  );
}

/** The last few things that happened, newest at the top. */
export function EventLog({ lines }: { lines: { n: number; text: string }[] }) {
  if (!lines.length) return null;
  return (
    <ol className="flex flex-col-reverse gap-0.5 text-center text-sm font-semibold text-ink-soft">
      {lines.slice(-4).map((e, i, arr) => (
        <li key={e.n} className={i === arr.length - 1 ? "toast-in text-ink" : ""}>{e.text}</li>
      ))}
    </ol>
  );
}

/**
 * Run `fn` once, `ms` (plus up to `jitter`) after `key` last changed. A null key means "don't".
 * For dealer-side bot moves and retries.
 */
export function useAfter(key: string | null, ms: number, fn: () => void, jitter = 0) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    if (key === null) return;
    const t = setTimeout(() => ref.current(), ms + Math.random() * jitter);
    return () => clearTimeout(t);
  }, [key, ms, jitter]);
}

/** Who can be dropped by "Continue without …": seated humans who left, except the dealer (their device holds the deck). */
export function goneSeats(players: string[], out: boolean[], dealer: number, me: number | null, online: string[], isBot: (id: string) => boolean) {
  if (me === null || out[me]) return [];
  return players.map((_, i) => i).filter((i) => i !== me && i !== dealer && !out[i] && !isBot(players[i]) && !online.includes(players[i]));
}
