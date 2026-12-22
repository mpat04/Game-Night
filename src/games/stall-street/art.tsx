import type { ReactNode } from "react";
import { CARDS, TRADES, TRICKS, type NightId, type Trade, type Trick } from "./cards";

export const INK = "#3d2c3e";
const PAPER = "#fffdf8";
const S = { stroke: INK, strokeWidth: 2.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

/* Every picture is drawn on a 40 × 40 grid with the site's ink outline. */

const TRADE_ART: Record<Trade, ReactNode> = {
  tea: (
    <g {...S}>
      <path d="M9 17h19v8a8 8 0 0 1-8 8h-3a8 8 0 0 1-8-8z" fill="#3CC7BE" />
      <path d="M28 19h3a4 4 0 0 1 0 8h-3" fill="none" />
      <path d="M14 12c-2-3 2-4 0-7M21 12c-2-3 2-4 0-7" fill="none" />
      <path d="M7 35h23" fill="none" />
    </g>
  ),
  masks: (
    <g {...S}>
      <path d="M7 10l6 4h14l6-4v12c0 7-6 12-13 12S7 29 7 22z" fill="#DD8DF0" />
      <path d="M13 21c2-2 4-2 5 0M22 21c1-2 3-2 5 0" fill="none" />
      <path d="M17 28c2 1.6 4 1.6 6 0" fill="none" />
      <circle cx="20" cy="15.5" r="1.6" fill={PAPER} strokeWidth="1.8" />
    </g>
  ),
  noodles: (
    <g {...S}>
      <path d="M12 20V8M17 20V6M22 20V8" stroke="#F0B84A" strokeWidth="3" />
      <path d="M26 20L35 5M29.5 20L38 8" fill="none" />
      <path d="M5 20h30c0 8-5 13-11 14h-8C10 33 5 28 5 20z" fill="#FF7F6E" />
      <path d="M10 26c4 2 8-2 12 0s6 0 8-1" fill="none" stroke={PAPER} strokeWidth="2" />
    </g>
  ),
  plants: (
    <g {...S}>
      <path d="M20 24V12" fill="none" />
      <path d="M20 17C12 18 8 13 8 7c7 0 12 3 12 10z" fill="#8FCB3A" />
      <path d="M20 14c0-6 5-9 12-9 0 7-5 10-12 9z" fill="#B7E36B" />
      <path d="M11 24h18l-2.5 11h-13z" fill="#E89A66" />
    </g>
  ),
  records: (
    <g {...S}>
      <circle cx="20" cy="20" r="15" fill="#4a3a63" />
      <circle cx="20" cy="20" r="10" fill="none" stroke="#7a68a0" strokeWidth="1.4" />
      <circle cx="20" cy="20" r="6" fill="#7B8FF5" />
      <circle cx="20" cy="20" r="1.3" fill={PAPER} strokeWidth="1.4" />
    </g>
  ),
  kites: (
    <g {...S}>
      <path d="M23 3l11 12-14 12L9 14z" fill="#55B4F5" />
      <path d="M23 3l-3 24M9 14l25 1" fill="none" strokeWidth="1.8" />
      <path d="M20 27c-1 4-5 2-6 5s-4 2-6 5" fill="none" />
      <path d="M12 30l4 3M13 35l-4-3" fill="none" stroke="#FF7F6E" strokeWidth="2.6" />
    </g>
  ),
  pottery: (
    <g {...S}>
      <path d="M15 6h10v5c6 3 8 7 8 12 0 6-4 11-9 11h-8c-5 0-9-5-9-11 0-5 2-9 8-12z" fill="#BE8C68" />
      <path d="M13 6h14" fill="none" />
      <path d="M8.5 20l4 4 4-4 4 4 4-4 4 4 3-4" fill="none" stroke={PAPER} strokeWidth="2.2" />
    </g>
  ),
  lamps: (
    <g {...S}>
      <path d="M20 3v4M14 7h12" fill="none" />
      <ellipse cx="20" cy="19" rx="13" ry="11" fill="#F7BE2B" />
      <path d="M20 8c-6 5-6 17 0 22M20 8c6 5 6 17 0 22" fill="none" strokeWidth="1.6" />
      <path d="M14 31h12M20 31v6" fill="none" />
    </g>
  ),
};

const TRICK_ART: Record<Trick, ReactNode> = {
  // A crowd of visitors.
  rush: (
    <g {...S}>
      <path d="M2 36c0-7 3-10 7-10s7 3 7 10zM24 36c0-7 3-10 7-10s7 3 7 10z" fill="#FFA94D" />
      <circle cx="9" cy="20" r="4.5" fill="#FFE1C9" /><circle cx="31" cy="20" r="4.5" fill="#C98F6B" />
      <path d="M11 37c0-9 4-13 9-13s9 4 9 13z" fill="#FF7F6E" />
      <circle cx="20" cy="16" r="6" fill="#F3C19B" />
      <path d="M14 14c1-6 11-6 12 0z" fill="#55B4F5" />
    </g>
  ),
  // A fork, a raised eyebrow and a notebook.
  critic: (
    <g {...S}>
      <circle cx="17" cy="18" r="12" fill="#F3C19B" />
      <path d="M7 12c2-9 18-9 20 0z" fill="#8a5a8f" />
      <circle cx="13" cy="19" r="3.6" fill={PAPER} /><circle cx="22" cy="19" r="3.6" fill={PAPER} />
      <path d="M14 26c3-2 5-1 7 0" fill="none" />
      <path d="M34 37V22M30 12v6c0 5 8 5 8 0v-6M34 12v8" fill="none" />
    </g>
  ),
  magpie: (
    <g {...S}>
      <path d="M4 34l12-12" fill="none" strokeWidth="5" />
      <path d="M12 26c-2-10 5-18 13-18 5 0 8 3 8 7 0 9-8 16-17 15z" fill="#3f3554" />
      <path d="M17 28c1-6 6-9 12-8-2 6-6 9-12 8z" fill={PAPER} />
      <path d="M33 13l6 2-6 3z" fill="#F7BE2B" />
      <circle cx="27" cy="13" r="1.6" fill={PAPER} stroke="none" />
      <circle cx="35" cy="24" r="3.2" fill="#FFD75E" />
    </g>
  ),
  swap: (
    <g {...S}>
      <path d="M7 15h20l-5-6M33 25H13l5 6" fill="none" strokeWidth="3.6" />
      <rect x="29" y="8" width="8" height="8" rx="2" fill="#3CC7BE" /><rect x="3" y="24" width="8" height="8" rx="2" fill="#FF7F6E" />
    </g>
  ),
  cut: (
    <g {...S}>
      <path d="M20 3v5" fill="none" />
      <path d="M9 19a11 11 0 1 1 22 0c0 5-4 7-5 11H14c-1-4-5-6-5-11z" fill="#A79BC2" />
      <path d="M14 34h12" fill="none" />
      <path d="M22 11l-6 9h7l-5 8" fill="none" stroke="#FFD75E" strokeWidth="3" />
      <path d="M4 6l3 3M36 6l-3 3M3 24h3M34 24h3" fill="none" />
    </g>
  ),
  owl: (
    <g {...S}>
      <path d="M8 8l6 3h12l6-3v16c0 7-5 12-12 12S8 31 8 24z" fill="#A9784F" />
      <path d="M14 27c2-3 10-3 12 0 0 5-3 7-6 7s-6-2-6-7z" fill="#F3DDB8" />
      <circle cx="14.5" cy="18" r="5" fill={PAPER} /><circle cx="25.5" cy="18" r="5" fill={PAPER} />
      <circle cx="15" cy="18.5" r="1.8" fill={INK} stroke="none" /><circle cx="25" cy="18.5" r="1.8" fill={INK} stroke="none" />
      <path d="M18.5 22h3L20 25z" fill="#F7BE2B" strokeWidth="1.8" />
    </g>
  ),
  delivery: (
    <g {...S}>
      <path d="M5 14l15-7 15 7v15l-15 8-15-8z" fill="#E2A868" />
      <path d="M5 14l15 7 15-7M20 21v16" fill="none" />
      <path d="M12 10.5l15 7v6" fill="none" stroke="#FF7F6E" strokeWidth="3" />
    </g>
  ),
  otter: (
    <g {...S}>
      <circle cx="9" cy="10" r="4" fill="#9A6B4B" /><circle cx="31" cy="10" r="4" fill="#9A6B4B" />
      <path d="M20 4c9 0 13 6 13 13s-5 12-13 12S7 24 7 17 11 4 20 4z" fill="#9A6B4B" />
      <ellipse cx="20" cy="20" rx="8" ry="6" fill="#F3DDB8" />
      <circle cx="14" cy="13" r="1.5" fill={INK} /><circle cx="26" cy="13" r="1.5" fill={INK} />
      <path d="M18 17h4l-2 2.5z" fill={INK} strokeWidth="1.4" />
      <path d="M9 21l-6-1M9 24l-5 2M31 21l6-1M31 24l5 2" fill="none" strokeWidth="1.5" />
      <circle cx="20" cy="33" r="5.5" fill="#FFD75E" /><path d="M20 30.5v5" fill="none" strokeWidth="1.8" />
    </g>
  ),
  neon: (
    <g {...S}>
      <rect x="4" y="9" width="32" height="20" rx="6" fill="#4a3a63" />
      <path d="M10 24V14l6 10V14" fill="none" stroke="#FF8AD8" strokeWidth="2.6" />
      <path d="M30 14h-6v10h6M24 19h5" fill="none" stroke="#7DF0E4" strokeWidth="2.6" />
      <path d="M12 9V4M28 9V4M12 29v5M28 29v5" fill="none" />
    </g>
  ),
};

const CART_ANY = (
  <g {...S}>
    <path d="M6 14l4-8h20l4 8z" fill="#FFD75E" />
    <path d="M14 14l1.5-8M26 14l-1.5-8" fill="none" />
    <rect x="8" y="14" width="24" height="14" rx="2" fill={PAPER} />
    <path d="M20 17l1.5 3 3.3.4-2.4 2.2.6 3.2-3-1.6-3 1.6.6-3.2-2.4-2.2 3.3-.4z" fill="#FF7F6E" strokeWidth="1.4" />
    <circle cx="14" cy="31" r="4.5" fill="#A79BC2" /><circle cx="27" cy="31" r="4.5" fill="#A79BC2" />
  </g>
);

const svg = (size: number | string | undefined, children: ReactNode) => (
  <svg viewBox="0 0 40 40" {...(size === undefined ? { className: "h-full w-full" } : { width: size, height: size })} aria-hidden>{children}</svg>
);
export const TradeIcon = ({ trade, size }: { trade: Trade; size?: number | string }) => svg(size, TRADE_ART[trade]);
export const TrickIcon = ({ trick, size }: { trick: Trick; size?: number | string }) => svg(size, TRICK_ART[trick]);
export const CartIcon = ({ size }: { size?: number | string }) => svg(size, CART_ANY);

/** A paper lantern: glowing when lit. */
export function Lantern({ lit = true, size = 16 }: { lit?: boolean; size?: number }) {
  return (
    <svg viewBox="0 0 20 24" width={size} height={size * 1.2} aria-hidden className="shrink-0">
      <path d="M10 1v3M7 4h6M7 19h6M10 19v4" stroke={INK} strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="10" cy="11.5" rx="8" ry="7" fill={lit ? "#FFC93C" : "#d9cfda"} stroke={INK} strokeWidth="2" />
      <path d="M10 4.5c-4 3-4 11 0 14M10 4.5c4 3 4 11 0 14" fill="none" stroke={INK} strokeOpacity={lit ? 0.55 : 0.3} strokeWidth="1.2" />
    </svg>
  );
}

export function Coin({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden className="shrink-0">
      <circle cx="10" cy="10" r="8.5" fill="#FFD75E" stroke={INK} strokeWidth="2" />
<circle cx="10" cy="10" r="4" fill="#FFF0B8" stroke={INK} strokeWidth="1.4" />
    </svg>
  );
}

const NIGHT_ART: Record<NightId, ReactNode> = {
  clear: <path d="M26 6a14 14 0 1 0 8 20A12 12 0 0 1 26 6z" fill="#FFE9A8" {...S} />,
  drizzle: <g {...S}><path d="M10 22a7 7 0 0 1 1-13 9 9 0 0 1 17 1 6 6 0 0 1 2 12z" fill="#CFE3F5" /><path d="M12 28l-2 5M20 28l-2 5M28 28l-2 5" stroke="#55B4F5" strokeWidth="3" /></g>,
  moon: <g {...S}><circle cx="20" cy="20" r="14" fill="#FFE9A8" /><circle cx="15" cy="16" r="3" fill="#F5CF6B" strokeWidth="1.5" /><circle cx="25" cy="25" r="4" fill="#F5CF6B" strokeWidth="1.5" /></g>,
  fog: <path d="M5 12h22M13 19h22M4 26h20M15 33h18" stroke="#E6DFF0" strokeWidth="4.5" strokeLinecap="round" />,
  band: <g {...S}><path d="M14 29V9l18-4v20" fill="none" stroke="#FFE9A8" strokeWidth="3.5" /><circle cx="10" cy="30" r="5" fill="#FF7F6E" /><circle cx="28" cy="26" r="5" fill="#FF7F6E" /></g>,
  long: <g {...S}><path d="M10 5h20M10 35h20" stroke="#FFE9A8" strokeWidth="4" /><path d="M12 6c0 8 5 10 7 14-2 4-7 6-7 14h16c0-8-5-10-7-14 2-4 7-6 7-14z" fill="#CFE3F5" /><path d="M15 32c1-4 4-5 5-6 1 1 4 2 5 6z" fill="#F7BE2B" strokeWidth="1.5" /></g>,
  bargain: <g {...S}><path d="M20 5h14v14L18 35 4 21z" fill="#8FCB3A" /><circle cx="28" cy="11" r="2.5" fill={PAPER} /><path d="M14 20l7 7" stroke={PAPER} strokeWidth="3" /></g>,
  festival: <g {...S}><path d="M3 9c10 8 24 8 34 0" fill="none" stroke="#FFE9A8" /><path d="M7 12l6 3-5 6zM17 15h7l-3 7zM28 14l6-3v8z" fill="#FF7F6E" /><path d="M20 27l1.5 3 3.5.5-2.5 2.5.5 3.5-3-1.5-3 1.5.5-3.5-2.5-2.5 3.5-.5z" fill="#FFC93C" strokeWidth="1.5" /></g>,
};
export const NightIcon = ({ night, size = 40 }: { night: NightId; size?: number }) => svg(size, NIGHT_ART[night]);

// ---- cards -------------------------------------------------------------------------

/** Striped awning in one color, or two for a cart. */
function Awning({ colors, h }: { colors: string[]; h: number }) {
  const n = 6;
  return (
    <svg viewBox="0 0 60 16" preserveAspectRatio="none" className="block w-full shrink-0" style={{ height: h }} aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={`M${i * 10} 0h10v10a5 5 0 0 1-10 0z`} fill={i % 2 ? PAPER : colors[Math.floor((i / n) * colors.length)]} stroke={INK} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

const RAINBOW = ["#FF7F6E", "#F7BE2B", "#55B4F5"];
export const cardColors = (face: string): string[] => {
  const d = CARDS[face];
  return !d ? [PAPER] : d.kind === "trick" ? [TRICKS[d.trick].hex] : d.kind === "stall" ? [TRADES[d.trade].hex] : d.any ? RAINBOW : d.trades.map((t) => TRADES[t].hex);
};

function Picture({ face }: { face: string }) {
  const d = CARDS[face];
  if (!d) return null;
  if (d.kind === "trick") return <TrickIcon trick={d.trick} />;
  if (d.kind === "stall") return <TradeIcon trade={d.trade} />;
  if (d.any) return <CartIcon />;
  return (
    <span className="relative block h-full w-full">
      <span className="absolute left-0 top-0 h-[64%] w-[64%]"><TradeIcon trade={d.trades[0]} /></span>
      <span className="absolute bottom-0 right-0 h-[64%] w-[64%]"><TradeIcon trade={d.trades[1]} /></span>
    </span>
  );
}

/** Just the picture on a card, for the event line. */
export const CardIcon = ({ face, size }: { face: string; size: number }) => <span className="block shrink-0" style={{ width: size, height: size }}><Picture face={face} /></span>;

/** What it says across the bottom of a card. */
export const cardKind = (face: string) => {
  const d = CARDS[face];
  return !d ? "" : d.kind === "stall" ? TRADES[d.trade].name : d.kind === "cart" ? (d.any ? "Any trade" : "Cart") : "Trick";
};

/** A full card, for the hand and the window. */
export function BigCard({ face }: { face: string }) {
  const d = CARDS[face];
  if (!d) return <Back />;
  const trick = d.kind === "trick";
  return (
    <div className="relative flex aspect-[5/7] w-full flex-col overflow-hidden rounded-xl border-[3px] border-ink" style={{ background: trick ? TRICKS[d.trick].hex : PAPER }}>
      {!trick && <Awning colors={cardColors(face)} h={14} />}
      <span className="absolute right-0.5 top-0.5 flex items-center gap-px rounded-full border-2 border-ink bg-paper pl-0.5 pr-1 text-[0.65rem] font-extrabold leading-[1.1] tabular-nums"><Coin size={10} />{d.value}</span>
      <span className={`mx-auto min-h-0 w-[62%] flex-1 ${trick ? "mt-[18%]" : "mt-1"}`}><Picture face={face} /></span>
      <span className="px-0.5 pb-0.5 text-center font-display text-[0.68rem] font-semibold leading-[1.05] sm:text-[0.78rem]">{d.name}</span>
      <span className="border-t-2 border-ink text-center text-[0.58rem] font-extrabold leading-[1.35] sm:text-[0.65rem]" style={{ background: trick ? PAPER : cardColors(face).length > 1 ? `linear-gradient(90deg, ${cardColors(face).join(",")})` : cardColors(face)[0] }}>{cardKind(face)}</span>
    </div>
  );
}

/** Card back: a paper lantern on a dusk sky. */
export function Back() {
  return (
    <div className="grid aspect-[5/7] w-full place-items-center overflow-hidden rounded-xl border-[3px] border-ink" style={{ background: "radial-gradient(circle, #ffe9a855 12%, transparent 14%) 0 0 / 12px 12px, #6a5a94" }}>
      <span className="w-[46%]">
        <svg viewBox="0 0 20 24" className="w-full" aria-hidden>
          <path d="M10 1v3M7 4h6M7 19h6M10 19v4" stroke={INK} strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="10" cy="11.5" rx="8" ry="7" fill="#FFC93C" stroke={INK} strokeWidth="2" />
        </svg>
      </span>
    </div>
  );
}

/** A stall as it stands on a street: just the awning and the picture. */
export function StallTile({ face, size = 34 }: { face: string; size?: number }) {
  return (
    <span className="flex flex-col overflow-hidden rounded-md border-2 border-ink bg-paper" style={{ width: size, height: size * 1.16 }}>
      <Awning colors={cardColors(face)} h={Math.round(size * 0.24)} />
      <span className="min-h-0 flex-1 p-[1px]"><Picture face={face} /></span>
    </span>
  );
}

export function Thumbnail({ size = 80 }: { size?: number }) {
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden>
      <rect x="3" y="3" width="74" height="74" rx="10" fill="#5b4c86" stroke={INK} strokeWidth="3" />
      <circle cx="62" cy="17" r="6" fill="#FFE9A8" />
      <path d="M5 20c14 9 34 9 50 2" fill="none" stroke={INK} strokeWidth="2" />
      {[14, 28, 42].map((x, i) => <ellipse key={x} cx={x} cy={[29, 31, 30][i]} rx="5" ry="4.5" fill="#FFC93C" stroke={INK} strokeWidth="2" />)}
      {["#FF7F6E", "#3CC7BE"].map((c, k) => (
        <g key={c} transform={`translate(${9 + k * 33} 42)`}>
          <rect x="2" y="8" width="25" height="21" fill="#fffdf8" stroke={INK} strokeWidth="2.5" />
          {[0, 1, 2, 3].map((i) => <path key={i} d={`M${i * 7.25} 0h7.25v8a3.6 3.6 0 0 1-7.25 0z`} fill={i % 2 ? "#fffdf8" : c} stroke={INK} strokeWidth="2" />)}
          <g transform="translate(6.5 12) scale(.4)">{k ? TRADE_ART.tea : TRADE_ART.noodles}</g>
        </g>
      ))}
    </svg>
  );
}
