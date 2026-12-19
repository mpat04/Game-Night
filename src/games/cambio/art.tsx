import { INK, RED } from "../shared/cards/art";

export { CardBack, CardFace, CardHole, type CardSize } from "../shared/cards/art";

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
