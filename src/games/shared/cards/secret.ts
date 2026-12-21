"use client";

import type { Face } from "./deck";

/** The parts of a card game's public state the dealer's deck needs to name every card. */
export type DeckView = { faces: Record<number, Face>; reshuffles: { from: number[]; to: number[] }[] };

/*
 * Everything that must stay on one device: the dealer's shuffled deck and each
 * player's private key. Faces only ever leave the dealer's device encrypted to
 * the one player allowed to see them (ECDH P-256 → AES-GCM via WebCrypto).
 */

const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function randomInt(n: number) {
  // Unbiased crypto-random integer in [0, n).
  const buf = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / n) * n;
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}

function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function read<T>(key: string): T | null {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { return null; }
}
function write(key: string, value: unknown) {
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full */ }
}

/** Drop secrets from earlier rounds so sessionStorage doesn't fill up. `prefix` is the game's key prefix, e.g. "cambio". */
export function sweep(prefix: string, roundKey: string) {
  try {
    const stale: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(`${prefix}:`) && !k.startsWith(`${prefix}:${roundKey}:`)) stale.push(k);
    }
    stale.forEach((k) => sessionStorage.removeItem(k));
  } catch { /* ignore */ }
}

// ---- the dealer's deck ---------------------------------------------------------

type Deck = { faces: Face[]; extra: Record<number, Face> };

export class DealerDeck {
  private deck: Deck;
  /** `cards` is every face in the game's deck, in any order; it is shuffled once and kept for the round. */
  constructor(private key: string, cards: Face[]) {
    const saved = read<Deck>(key);
    if (saved && saved.faces?.length === cards.length) this.deck = saved;
    else {
      this.deck = { faces: shuffle(cards), extra: {} };
      write(key, this.deck);
    }
  }

  faceOf(id: number, state: DeckView): Face | null {
    if (id < this.deck.faces.length) return this.deck.faces[id];
    if (this.deck.extra[id]) return this.deck.extra[id];
    // A reshuffled card: deal out that whole reshuffle's faces in a fresh secret order.
    const r = state.reshuffles.find((x) => x.to.includes(id));
    if (!r) return null;
    const pool = r.from.map((f) => state.faces[f] ?? this.faceOf(f, state));
    if (pool.some((f) => !f)) return null;
    const order = shuffle(pool as Face[]);
    r.to.forEach((t, i) => { this.deck.extra[t] = order[i]; });
    write(this.key, this.deck);
    return this.deck.extra[id];
  }
}

// ---- keys ---------------------------------------------------------------------

export type KeyPair = { priv: CryptoKey; pub: string };

export async function loadKeyPair(storeKey: string): Promise<KeyPair> {
  const saved = read<{ priv: JsonWebKey; pub: string }>(storeKey);
  if (saved) {
    const priv = await crypto.subtle.importKey("jwk", saved.priv, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveKey"]);
    return { priv, pub: saved.pub };
  }
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
  const pub = b64(await crypto.subtle.exportKey("raw", kp.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  write(storeKey, { priv: jwk, pub });
  return { priv: kp.privateKey, pub };
}

const shared = new Map<string, Promise<CryptoKey>>();
function sharedKey(mine: KeyPair, theirPub: string) {
  const k = `${mine.pub}|${theirPub}`;
  let p = shared.get(k);
  if (!p) {
    p = crypto.subtle
      .importKey("raw", unb64(theirPub), { name: "ECDH", namedCurve: "P-256" }, false, [])
      .then((pub) => crypto.subtle.deriveKey({ name: "ECDH", public: pub }, mine.priv, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    shared.set(k, p);
  }
  return p;
}

export type Sealed = { iv: string; ct: string };

export async function seal(mine: KeyPair, theirPub: string, data: unknown): Promise<Sealed> {
  const key = await sharedKey(mine, theirPub);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(data)));
  return { iv: b64(iv), ct: b64(ct) };
}

export async function open<T>(mine: KeyPair, theirPub: string, box: Sealed): Promise<T | null> {
  try {
    const key = await sharedKey(mine, theirPub);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, key, unb64(box.ct));
    return JSON.parse(new TextDecoder().decode(pt)) as T;
  } catch {
    return null;
  }
}

export const cryptoReady = () => typeof crypto !== "undefined" && !!crypto.subtle;
