import { animals } from "./animals";
import { food } from "./food";
import { geography } from "./geography";
import { grabBag } from "./grab-bag";
import { movies } from "./movies";
import { science } from "./science";
import { sports } from "./sports";
import type { Bank } from "./types";

export type TopicId = "geography" | "movies" | "food" | "animals" | "sports" | "science" | "grab-bag";

export const TOPICS: Record<TopicId, { label: string; color: string; bank: Bank }> = {
  geography: { label: "Geography", color: "#4DABF7", bank: geography },
  movies: { label: "Movies", color: "#F783AC", bank: movies },
  food: { label: "Food", color: "#FFA94D", bank: food },
  animals: { label: "Animals", color: "#94D82D", bank: animals },
  sports: { label: "Sports", color: "#FF7A6B", bank: sports },
  science: { label: "Science", color: "#38D9A9", bank: science },
  "grab-bag": { label: "Grab bag", color: "#B197FC", bank: grabBag },
};
export const TOPIC_IDS = Object.keys(TOPICS) as TopicId[];
