"use client";

import { useEffect, useState } from "react";

/**
 * English word list shared by the word games (public/words.txt, ~150k words,
 * 3–12 letters, lowercase). Built from the public-domain ENABLE list with
 * offensive words removed. Loaded once per tab, on first use.
 */
let cache: Set<string> | null = null;
let loading: Promise<Set<string>> | null = null;

export function loadWords(): Promise<Set<string>> {
  if (cache) return Promise.resolve(cache);
  loading ??= fetch("/words.txt")
    .then((r) => {
      if (!r.ok) throw new Error(`words.txt ${r.status}`);
      return r.text();
    })
    .then((text) => (cache = new Set(text.split("\n").filter(Boolean))))
    .catch((err) => {
      loading = null;
      throw err;
    });
  return loading;
}

/** The word set, or null while it loads. */
export function useWords(): Set<string> | null {
  const [words, setWords] = useState<Set<string> | null>(cache);
  useEffect(() => {
    if (words) return;
    let alive = true;
    loadWords().then((w) => alive && setWords(w)).catch(() => {});
    return () => { alive = false; };
  }, [words]);
  return words;
}
