import { darken, lighten } from "@/lib/colors";
import type { Dir } from "./logic";

export const INK = "#3d2c3e";
export const WATER = "#cfe7fa";
export const WATER_ALT = "#c3e0f7";

/** A cute little boat, `len` cells long. Drawn horizontally, rotated for "v". */
export function ShipArt({ len, dir, color, tone = "afloat", w = "100%", h = "100%" }: {
  len: number; dir: Dir; color: string; tone?: "afloat" | "sunk" | "ghost" | "bad"; w?: number | string; h?: number | string;
}) {
  const W = len * 10;
  const fill = tone === "sunk" ? "#b8adb9" : tone === "bad" ? "#f6a3a3" : color;
  const deck = tone === "sunk" ? "#d6cfd7" : lighten(fill, 0.5);
  const cabin = tone === "sunk" ? "#e7e2e8" : lighten(fill, 0.75);
  const stroke = tone === "sunk" ? darken("#b8adb9", 0.45) : INK;
  const hull = `M2.2 2.4 H${W - 4.6} C${W - 1.6} 2.4 ${W - 0.7} 5 ${W - 0.7} 5 C${W - 0.7} 5 ${W - 1.6} 7.6 ${W - 4.6} 7.6 H2.2 Q1 7.6 1 6.4 V3.6 Q1 2.4 2.2 2.4 Z`;
  const body = (
    <g>
      <path d={hull} fill={fill} stroke={stroke} strokeWidth={0.8} strokeLinejoin="round" />
      <path d={`M3 6.4 H${W - 4.5}`} stroke={darken(fill, 0.18)} strokeWidth={0.7} strokeLinecap="round" opacity={0.7} />
      {len >= 3 ? (
        <>
          <rect x={3} y={3.3} width={len >= 4 ? 11 : 7} height={3.4} rx={1.2} fill={cabin} stroke={stroke} strokeWidth={0.6} />
          <rect x={len >= 4 ? 9.5 : 7} y={1.6} width={2.4} height={2.6} rx={0.6} fill={tone === "sunk" ? "#9e93a0" : "#f25f7a"} stroke={stroke} strokeWidth={0.5} />
          {Array.from({ length: len - (len >= 4 ? 2 : 1) }, (_, i) => (
            <circle key={i} cx={(i + (len >= 4 ? 2 : 1)) * 10 + 4} cy={5} r={1} fill="#fff" stroke={stroke} strokeWidth={0.5} />
          ))}
        </>
      ) : (
        <>
          <rect x={4} y={4} width={W - 11} height={2} rx={1} fill={deck} stroke={stroke} strokeWidth={0.5} />
          <circle cx={W - 6} cy={5} r={0.9} fill="#fff" stroke={stroke} strokeWidth={0.5} />
        </>
      )}
    </g>
  );
  return (
    <svg viewBox={dir === "h" ? `0 0 ${W} 10` : `0 0 10 ${W}`} width={w} height={h} aria-hidden
      style={{ overflow: "visible", opacity: tone === "ghost" ? 0.55 : 1 }}>
      {dir === "h" ? body : <g transform="translate(10 0) rotate(90)">{body}</g>}
    </svg>
  );
}

const STAR = Array.from({ length: 16 }, (_, i) => {
  const r = i % 2 === 0 ? 4.6 : 2.3;
  const a = (Math.PI * 2 * i) / 16 - Math.PI / 2;
  return `${(5 + r * Math.cos(a)).toFixed(2)},${(5 + r * Math.sin(a)).toFixed(2)}`;
}).join(" ");

/** A hit: a chunky burst in the shooter's color. */
export function Burst({ color, w = "100%" }: { color: string; w?: number | string }) {
  return (
    <svg viewBox="0 0 10 10" width={w} height={w} aria-hidden style={{ overflow: "visible" }}>
      <polygon points={STAR} fill={color} stroke={INK} strokeWidth={0.6} strokeLinejoin="round" />
      <circle cx={5} cy={5} r={1.5} fill="#fff7d6" stroke={INK} strokeWidth={0.45} />
    </svg>
  );
}

/** A miss: a little splash of rings and droplets. */
export function Splash({ w = "100%" }: { w?: number | string }) {
  return (
    <svg viewBox="0 0 10 10" width={w} height={w} aria-hidden>
      <ellipse cx={5} cy={5.8} rx={3.6} ry={2.1} fill="none" stroke="#5e9fd6" strokeWidth={0.55} opacity={0.8} />
      <ellipse cx={5} cy={5.8} rx={2.5} ry={1.45} fill="#7db6e8" stroke="#fff" strokeWidth={0.75} />
      <ellipse cx={5} cy={5.8} rx={1} ry={0.55} fill="#fff" />
      <path d="M5 4.6 C4.6 3.6 4.7 2.6 5 1.8 C5.3 2.6 5.4 3.6 5 4.6 Z" fill="#fff" stroke="#5e9fd6" strokeWidth={0.35} />
      <circle cx={2.7} cy={3.5} r={0.6} fill="#fff" stroke="#5e9fd6" strokeWidth={0.3} />
      <circle cx={7.4} cy={3.3} r={0.7} fill="#fff" stroke="#5e9fd6" strokeWidth={0.3} />
    </svg>
  );
}

export function Thumbnail({ size = 80 }: { size?: number }) {
  const cells = Array.from({ length: 16 }, (_, i) => [i % 4, Math.floor(i / 4)]);
  return (
    <svg viewBox="0 0 80 80" width={size} height={size} aria-hidden>
      <rect x={4} y={4} width={72} height={72} rx={12} fill={WATER} stroke={INK} strokeWidth={3} />
      {cells.map(([x, y]) => (x + y) % 2 === 1 && (
        <rect key={`${x}${y}`} x={6 + x * 17} y={6 + y * 17} width={17} height={17} fill={WATER_ALT} />
      ))}
      <rect x={4} y={4} width={72} height={72} rx={12} fill="none" stroke={INK} strokeWidth={3} />
      <svg x={8} y={40} width={51} height={17}><ShipArt len={3} dir="h" color="#4DABF7" /></svg>
      <svg x={37} y={39} width={19} height={19}><Burst color="#FF7A6B" /></svg>
      <svg x={44} y={8} width={22} height={22}><Splash /></svg>
      <circle cx={60} cy={60} r={7.5} fill="#fffdf8" stroke="#FF7A6B" strokeWidth={2.5} />
      <text x={60} y={63.6} textAnchor="middle" fontSize={10} fontWeight={800} fill={INK} fontFamily="ui-rounded, system-ui">2</text>
    </svg>
  );
}
