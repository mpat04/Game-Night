import type { Tiers } from "./prompts/types";

export type Accepted = { name: string; points: number };
/** One prompt's accepted answers, best-known first, and every spelling that leads to them. */
export type AnswerList = { list: Accepted[]; keys: Map<string, number> };

const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** What's left of an answer once capitals, accents, punctuation and a leading "the" are gone. "Two" is the same as "2". */
export function keyOf(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’‘`.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(the|a|an) (?=.)/, "")
    .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) => String(DIGITS.indexOf(w)))
    .replace(/ /g, "");
}

const cache = new WeakMap<Tiers, AnswerList>();

export function answersOf(tiers: Tiers): AnswerList {
  const hit = cache.get(tiers);
  if (hit) return hit;
  const list: Accepted[] = [];
  const keys = new Map<string, number>();
  for (const [points, group] of Object.entries(tiers)) {
    for (const entry of group.split(";")) {
      const names = entry.split("|").map((n) => n.trim()).filter(Boolean);
      if (!names.length) continue;
      for (const n of names) if (!keys.has(keyOf(n))) keys.set(keyOf(n), list.length);
      list.push({ name: names[0], points: Number(points) });
    }
  }
  const out = { list, keys };
  cache.set(tiers, out);
  return out;
}

/** Singular and plural count as the same answer. */
function forms(key: string) {
  const out = [key, `${key}s`, `${key}es`];
  if (key.length > 3) {
    if (key.endsWith("ies")) out.push(`${key.slice(0, -3)}y`);
    if (key.endsWith("es")) out.push(key.slice(0, -2));
    if (key.endsWith("s")) out.push(key.slice(0, -1));
  }
  if (key.endsWith("y")) out.push(`${key.slice(0, -1)}ies`);
  return out;
}

/** The accepted answer this text means, or -1. */
export function findAnswer(text: string, { keys }: AnswerList): number {
  const key = keyOf(text);
  if (!key) return -1;
  for (const f of forms(key)) {
    const at = keys.get(f);
    if (at !== undefined) return at;
  }
  return -1;
}

/** Letters to add, drop, change or swap to turn `a` into `b`, giving up past `max`. */
function distance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

/** Not accepted, but a letter or two away from something that is. */
export function isNearMiss(text: string, { keys }: AnswerList) {
  const key = keyOf(text);
  if (key.length < 4) return false;
  const max = key.length < 8 ? 1 : 2;
  for (const k of keys.keys()) if (k.length >= 4 && distance(key, k, max) <= max) return true;
  return false;
}
