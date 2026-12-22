import { darken, getColor, lighten } from "@/lib/colors";
import { getSprite } from "@/lib/sprites";

type Props = {
  sprite: string;
  color: string;
  size?: number;
  bounce?: boolean;
  className?: string;
  /** What a screen reader hears. Defaults to the creature's name; "" marks it decorative (next to a name, say). */
  title?: string;
};

/** A 12x12 pixel creature tinted with a player color. */
export function Sprite({ sprite, color, size = 64, bounce = false, className = "", title }: Props) {
  const s = getSprite(sprite);
  const hex = getColor(color).hex;
  const palette: Record<string, string> = {
    c: hex,
    l: lighten(hex, 0.45),
    o: "#3d2c3e",
    w: "#ffffff",
    k: darken("#3d2c3e", 0.3),
    p: "#ff9fb8",
    y: "#ffb238",
  };
  const rects: React.ReactNode[] = [];
  s.rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch !== ".") {
        rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={palette[ch] ?? hex} />);
      }
    });
  });
  return (
    <svg
      viewBox="0 0 12 12"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={`${bounce ? "sprite-bounce" : ""} ${className}`}
      {...(title === "" ? { "aria-hidden": true } : { role: "img", "aria-label": title ?? s.name })}
    >
      {rects}
    </svg>
  );
}
