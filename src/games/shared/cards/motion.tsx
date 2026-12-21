"use client";

import { Children, useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

/*
 * Card motion for the hidden-hand games: deal, draw, play to the pile, flip, books,
 * spoon grabs. Plain CSS keyframes, hoisted once by React (style precedence). Elements
 * animate when they mount, so wrap each card in an element keyed by its card id.
 * Everything is switched off under prefers-reduced-motion.
 */
const CSS = `
@keyframes cm-deal { from { transform: translateY(-90px) rotate(-14deg) scale(.55); opacity: 0 } 70% { opacity: 1 } to { transform: none; opacity: 1 } }
.cm-deal { animation: cm-deal .45s cubic-bezier(.2,.9,.3,1.15) both; }
@keyframes cm-draw { from { transform: translateY(-80px) rotate(10deg) scale(.7); opacity: 0 } 60% { opacity: 1 } to { transform: none; opacity: 1 } }
.cm-draw { animation: cm-draw .4s cubic-bezier(.2,.9,.3,1.2) both; }
@keyframes cm-from-me { from { transform: translateY(150px) rotate(16deg) scale(1.08); opacity: .3 } to { transform: none; opacity: 1 } }
.cm-from-me { animation: cm-from-me .38s cubic-bezier(.2,.9,.3,1.1) both; }
@keyframes cm-from-them { from { transform: translateY(-130px) rotate(-16deg) scale(.6); opacity: .2 } to { transform: none; opacity: 1 } }
.cm-from-them { animation: cm-from-them .42s cubic-bezier(.2,.9,.3,1.1) both; }
@keyframes cm-from-left { from { transform: translateX(-90px) rotate(-10deg) scale(.8); opacity: 0 } to { transform: none; opacity: 1 } }
.cm-from-left { animation: cm-from-left .28s cubic-bezier(.2,.9,.3,1.15) both; }
@keyframes cm-flip { from { transform: perspective(500px) rotateY(90deg) } to { transform: perspective(500px) rotateY(0) } }
.cm-flip { animation: cm-flip .32s ease-out both; backface-visibility: hidden; }
@keyframes cm-book { from { transform: translateX(-36px) scale(.5) rotate(-8deg); opacity: 0 } 70% { transform: scale(1.15) } to { transform: none; opacity: 1 } }
.cm-book { animation: cm-book .45s cubic-bezier(.2,.9,.3,1.2) both; }
@keyframes cm-bump { 0% { transform: scale(1) } 35% { transform: scale(1.4) } 100% { transform: scale(1) } }
.cm-bump { animation: cm-bump .35s ease-out; display: inline-block; }
@keyframes cm-shake { 0%,100% { transform: none } 20% { transform: translateX(-5px) rotate(-1deg) } 40% { transform: translateX(5px) rotate(1deg) } 60% { transform: translateX(-3px) } 80% { transform: translateX(3px) } }
.cm-shake { animation: cm-shake .45s ease-in-out; }
@keyframes cm-grab { 0% { transform: translateY(-26px) rotate(-30deg) scale(1.4); opacity: 0 } 50% { opacity: 1 } 100% { transform: none; opacity: 1 } }
.cm-grab { animation: cm-grab .4s cubic-bezier(.2,.9,.3,1.3) both; }
@keyframes cm-nudge { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-4px) } }
.cm-nudge { animation: cm-nudge .6s ease-in-out 3; }
@keyframes cm-bubble { from { transform: translateY(6px) scale(.7); opacity: 0 } to { transform: none; opacity: 1 } }
.cm-bubble { animation: cm-bubble .25s cubic-bezier(.2,.9,.3,1.3) both; transform-origin: bottom left; }
@media (prefers-reduced-motion: reduce) {
  .cm-deal, .cm-draw, .cm-from-me, .cm-from-them, .cm-from-left, .cm-flip, .cm-book, .cm-bump, .cm-shake, .cm-grab, .cm-nudge, .cm-bubble { animation: none !important; }
}
`;

/** Render once anywhere in a board; React hoists and dedupes it. */
export function CardMotion() {
  return <style href="gn-card-motion" precedence="default">{CSS}</style>;
}

/** Stagger for the n-th card of a fresh deal. */
export const dealDelay = (i: number): CSSProperties => ({ animationDelay: `${Math.min(i, 12) * 70}ms` });

/**
 * Which ids are new since the last render (and whether this is a fresh deal, where every
 * card is new). Cards present on first mount count as dealt.
 */
export function useArrivals(ids: number[], deal: number) {
  const sig = `${deal}|${ids.join(",")}`;
  const [st, setSt] = useState(() => ({ sig, deal, known: new Set(ids), fresh: new Map(ids.map((id, i) => [id, i])), dealt: true }));
  if (st.sig !== sig) {
    const newDeal = st.deal !== deal;
    const fresh = new Map<number, number>();
    let k = 0;
    for (const id of ids) if (newDeal || !st.known.has(id)) fresh.set(id, k++);
    setSt({ sig, deal, known: new Set(newDeal ? ids : [...st.known, ...ids]), fresh, dealt: newDeal });
  }
  /** Class + style for a card wrapper: deal-in with stagger, or draw-in, or nothing. */
  return (id: number): { className: string; style?: CSSProperties } => {
    const i = st.fresh.get(id);
    if (i === undefined) return { className: "" };
    return st.dealt ? { className: "cm-deal", style: dealDelay(i) } : { className: "cm-draw" };
  };
}

/** True once `key` has stayed the same (and non-null) for `ms`. */
export function useLater(key: string | null, ms: number) {
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (key === null) return;
    const t = setTimeout(() => setDone(key), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return key !== null && done === key;
}

/**
 * A hand of cards in rows that overlap to fit the width instead of wrapping one by one,
 * so on a phone every card stays in reach (at least ~40px of each shows). Up to `perRow`
 * cards per row; the last card of each row shows in full.
 */
export function HandRow({ children, perRow = 10, phoneRow = 6, className = "" }: { children: ReactNode; perRow?: number; phoneRow?: number; className?: string }) {
  const narrow = useNarrow();
  const max = narrow ? phoneRow : perRow;
  const items = Children.toArray(children);
  const rows: ReactNode[][] = [];
  const per = items.length > max ? Math.ceil(items.length / Math.ceil(items.length / max)) : max;
  for (let i = 0; i < items.length; i += per) rows.push(items.slice(i, i + per));
  return (
    <div className={`flex w-full flex-col items-center gap-2 ${className}`}>
      {rows.map((row, r) => (
        <div key={r} className="flex max-w-full justify-center px-1 pt-3">
          {row.map((child, i) => (
            <div key={i} className={`relative min-w-0 ${i === row.length - 1 ? "shrink-0" : "shrink"} ${i ? "ml-1 sm:ml-2" : ""} hover:z-10 focus-within:z-10`} style={{ flexBasis: "auto" }}>
              {child}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

const NARROW = "(max-width: 639px)";
/** Phone-sized screen (below Tailwind's sm breakpoint). */
export function useNarrow() {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(NARROW); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}
