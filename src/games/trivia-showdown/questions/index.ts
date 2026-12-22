import { animals } from "./animals";
import { food } from "./food";
import { geography } from "./geography";
import { history } from "./history";
import { music } from "./music";
import { science } from "./science";
import { screen } from "./screen";
import { sports } from "./sports";
import type { Bank } from "./types";

export type { Q } from "./types";
export type Level = keyof Bank;
export const LEVELS: Level[] = ["easy", "medium", "hard"];

/** Every category needs at least 20 questions per level, so the longest game never repeats one. */
export const CATEGORIES = {
  science: { label: "Science & space", color: "#4DABF7", bank: science },
  animals: { label: "Animals", color: "#94D82D", bank: animals },
  history: { label: "History", color: "#B08262", bank: history },
  geography: { label: "Geography", color: "#38D9A9", bank: geography },
  screen: { label: "Movies & TV", color: "#B197FC", bank: screen },
  music: { label: "Music", color: "#F783AC", bank: music },
  sports: { label: "Sports & games", color: "#FFA94D", bank: sports },
  food: { label: "Food & drink", color: "#FF7A6B", bank: food },
} satisfies Record<string, { label: string; color: string; bank: Bank }>;

export type CategoryId = keyof typeof CATEGORIES;
export const CATEGORY_IDS = Object.keys(CATEGORIES) as CategoryId[];
