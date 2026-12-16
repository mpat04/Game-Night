export type PlayerColor = { id: string; name: string; hex: string };

// 12 bright, friendly colors. Each color can be taken by one player per lobby.
export const PLAYER_COLORS: PlayerColor[] = [
  { id: "coral", name: "Coral", hex: "#FF7A6B" },
  { id: "tangerine", name: "Tangerine", hex: "#FFA94D" },
  { id: "sunflower", name: "Sunflower", hex: "#FCC419" },
  { id: "lime", name: "Lime", hex: "#94D82D" },
  { id: "mint", name: "Mint", hex: "#38D9A9" },
  { id: "teal", name: "Teal", hex: "#22B8CF" },
  { id: "sky", name: "Sky", hex: "#4DABF7" },
  { id: "periwinkle", name: "Periwinkle", hex: "#748FFC" },
  { id: "lavender", name: "Lavender", hex: "#B197FC" },
  { id: "orchid", name: "Orchid", hex: "#E599F7" },
  { id: "bubblegum", name: "Bubblegum", hex: "#F783AC" },
  { id: "cocoa", name: "Cocoa", hex: "#B08262" },
];

export function getColor(id: string): PlayerColor {
  return PLAYER_COLORS.find((c) => c.id === id) ?? PLAYER_COLORS[0];
}

/** Mix a hex color toward white (amount 0..1). */
export function lighten(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (v: number) => Math.round(v + (255 - v) * amount);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Mix a hex color toward black (amount 0..1). */
export function darken(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (v: number) => Math.round(v * (1 - amount));
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
