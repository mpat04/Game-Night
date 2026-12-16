import { isRed, rankOf, suitOf, SUIT_SYMBOL, type Face } from "./cards";

const INK = "#3d2c3e";
const RED = "#d9435f";

export type CardSize = "xs" | "sm" | "md" | "lg";

const SIZE: Record<CardSize, string> = {
  xs: "w-7 sm:w-10 rounded-md border-2",
  sm: "w-9 sm:w-11 rounded-md border-2",
  md: "w-14 sm:w-[4.5rem] rounded-lg border-[3px]",
  lg: "w-[4.4rem] sm:w-24 rounded-xl border-[3px]",
};

/** Face of a plain standard card, drawn in the café style. */
export function CardFace({ face, size }: { face: Face; size: CardSize }) {
  const red = isRed(face);
  const color = face === "JK" ? "#9b59b6" : red ? RED : INK;
  const rank = rankOf(face);
  const suit = suitOf(face);
  const sym = suit ? SUIT_SYMBOL[suit] : "★";
  const tiny = size === "sm" || size === "xs";
  const corner = tiny ? "text-[0.62rem] sm:text-xs" : size === "md" ? "text-sm sm:text-base" : "text-base sm:text-lg";
  const center = size === "xs" ? "text-xs sm:text-lg" : size === "sm" ? "text-base sm:text-xl" : size === "md" ? "text-2xl sm:text-3xl" : "text-3xl sm:text-4xl";
  return (
    <div className={`relative aspect-[5/7] ${SIZE[size]} border-ink bg-paper font-display font-bold leading-none`} style={{ color }}>
      {!tiny && <span className={`absolute left-[8%] top-[6%] flex flex-col items-center ${corner}`}>
        {rank !== "JK" && <span>{rank}</span>}
        <span>{sym}</span>
      </span>}
      <span className={`absolute inset-0 flex items-center justify-center ${center}`}>
        {tiny && rank !== "JK" ? <span className="flex flex-col items-center leading-[0.95]"><span>{rank}</span><span className="text-[0.8em]">{sym}</span></span> : rank === "JK" ? <span className="flex flex-col items-center"><span>★</span><span className="text-[0.32em] tracking-wide">JOKER</span></span> : rank === "J" || rank === "Q" || rank === "K" ? <span className="flex flex-col items-center"><span>{rank}</span><span className="text-[0.55em]">{sym}</span></span> : sym}
      </span>
    </div>
  );
}

/** Back of every card: butter with berry dots and a little diamond. */
export function CardBack({ size, tint }: { size: CardSize; tint?: string }) {
  return (
    <div
      className={`relative aspect-[5/7] ${SIZE[size]} overflow-hidden border-ink`}
      style={{
        background: `radial-gradient(circle, ${tint ?? "#f7a1b0"} 18%, transparent 20%) 0 0 / 9px 9px, #ffe8a3`,
      }}
    >
      <div className="absolute inset-[14%] rounded-[30%] border-2 border-ink/70 bg-paper/70" />
      <div className="absolute left-1/2 top-1/2 h-[22%] w-[22%] -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[3px] border-2 border-ink" style={{ background: tint ?? "#f25f7a" }} />
    </div>
  );
}

/** An empty spot where a card used to be. */
export function CardHole({ size }: { size: CardSize }) {
  return <div className={`aspect-[5/7] ${SIZE[size]} border-dashed border-line bg-transparent`} />;
}

export function Thumbnail({ size = 80 }: { size?: number }) {
  const card = (x: number, y: number, rot: number, back: boolean, key: string) => (
    <g key={key} transform={`rotate(${rot} ${x + 13} ${y + 18})`}>
      <rect x={x} y={y} width="26" height="36" rx="4" fill={back ? "#ffe8a3" : "#fffdf8"} stroke={INK} strokeWidth="2.5" />
      {back ? (
        <>
          <rect x={x + 5} y={y + 6} width="16" height="24" rx="4" fill="#fffdf8" stroke={INK} strokeWidth="1.5" opacity="0.8" />
          <rect x={x + 9.5} y={y + 14} width="7" height="7" transform={`rotate(45 ${x + 13} ${y + 17.5})`} fill="#f25f7a" stroke={INK} strokeWidth="1.5" />
        </>
      ) : (
        <>
          <text x={x + 4} y={y + 11} fontSize="9" fontWeight="800" fill={RED} fontFamily="system-ui">K</text>
          <text x={x + 13} y={y + 27} fontSize="14" textAnchor="middle" fill={RED}>♥</text>
        </>
      )}
    </g>
  );
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden>
      <rect x="3" y="3" width="74" height="74" rx="10" fill="#d8f5e9" stroke={INK} strokeWidth="3" />
      {card(10, 4, -4, true, "a")}
      {card(42, 4, 3, true, "b")}
      {card(10, 40, 3, true, "c")}
      {card(44, 38, -6, false, "d")}
    </svg>
  );
}
