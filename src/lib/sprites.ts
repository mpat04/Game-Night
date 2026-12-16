// Pixel-art creature sprites, 12x12. Rows of 6 characters are mirrored to
// make symmetric 12-wide rows; rows of 12 are used as-is.
//
// Legend:
//   .  transparent        c  player color       l  light tint of player color
//   o  outline            w  white              k  eye / dark detail
//   p  blush pink         y  beak / feet yellow

export type SpriteId =
  | "cat"
  | "frog"
  | "robot"
  | "ghost"
  | "dino"
  | "fox"
  | "octopus"
  | "alien"
  | "penguin"
  | "mushroom";

type SpriteDef = { id: SpriteId; name: string; rows: string[] };

const RAW: SpriteDef[] = [
  {
    id: "cat",
    name: "Cat",
    rows: [
      "......",
      ".o....",
      ".oco..",
      ".occoo",
      "occccc",
      "ocwkcc",
      "ockkcc",
      "opcccc",
      "occccc",
      ".occco",
      "..oooo",
      "......",
    ],
  },
  {
    id: "frog",
    name: "Frog",
    rows: [
      "......",
      ".ooo..",
      "owwko.",
      "owkkoo",
      "occccc",
      "occccc",
      "opcccc",
      "occooo",
      "olllll",
      ".ollll",
      "..oooo",
      "......",
    ],
  },
  {
    id: "robot",
    name: "Robot",
    rows: [
      ".....o",
      ".....o",
      "..oooo",
      ".olllc",
      "oocwwc",
      "oockkc",
      ".occcc",
      ".ocwkw",
      ".occcc",
      ".ooooo",
      "..o...",
      "......",
    ],
  },
  {
    id: "ghost",
    name: "Ghost",
    rows: [
      "......",
      "...ooo",
      "..olll",
      ".olccc",
      ".ocwwc",
      ".ockwc",
      ".opccc",
      ".occco",
      ".occcc",
      ".occcc",
      ".occoc",
      ".oo.o.",
    ],
  },
  {
    id: "dino",
    name: "Dino",
    rows: [
      "....o.",
      "...oco",
      "..oooo",
      ".occcc",
      "ocwkcc",
      "ockkcc",
      "olllll",
      "olklll",
      "olllll",
      "oowooo",
      ".ooooo",
      "......",
    ],
  },
  {
    id: "fox",
    name: "Fox",
    rows: [
      "o.....",
      "oo....",
      "oco...",
      "occooo",
      "occccc",
      "ocwkcc",
      "owwccc",
      ".owwwc",
      "..owwk",
      "...oww",
      "....oo",
      "......",
    ],
  },
  {
    id: "octopus",
    name: "Octopus",
    rows: [
      "......",
      "...ooo",
      "..olll",
      ".olccc",
      ".ocwkc",
      ".ockkc",
      ".opccc",
      ".occcc",
      "occcco",
      "ococcc",
      "oco.oc",
      ".o..o.",
    ],
  },
  {
    id: "alien",
    name: "Alien",
    rows: [
      ".o....",
      "..o...",
      "...ooo",
      "..olll",
      ".occcc",
      "ockkkc",
      "ocwkkc",
      ".occcc",
      "..occo",
      "...occ",
      "....oo",
      "......",
    ],
  },
  {
    id: "penguin",
    name: "Penguin",
    rows: [
      "......",
      "...ooo",
      "..occc",
      ".occcc",
      ".ocwkw",
      ".ocwwy",
      ".ocwww",
      "occwww",
      "occwww",
      ".ocwww",
      "..oooo",
      "..yy..",
    ],
  },
  {
    id: "mushroom",
    name: "Mushroom",
    rows: [
      "......",
      "...ooo",
      "..occw",
      ".owccc",
      "occcwc",
      "oooooo",
      "..owww",
      "..owkw",
      "..opww",
      "..owww",
      "...ooo",
      "......",
    ],
  },
];

export const SPRITE_SIZE = 12;

function expand(rows: string[]): string[] {
  return rows.map((r) => {
    const row = r.length === 6 ? r + [...r].reverse().join("") : r;
    return row.padEnd(SPRITE_SIZE, ".").slice(0, SPRITE_SIZE);
  });
}

export const SPRITES = RAW.map((s) => ({ ...s, rows: expand(s.rows) }));
export const SPRITE_IDS = SPRITES.map((s) => s.id);

export function getSprite(id: string) {
  return SPRITES.find((s) => s.id === id) ?? SPRITES[0];
}
