// Guest identity. The player id + secret live in sessionStorage, so each tab is
// its own player and a refresh keeps you in the same seat. Your last profile
// (name, color, sprite) is remembered in localStorage to prefill next time.
import type { Identity } from "@/lib/backend";
import type { SpriteId } from "@/lib/sprites";

export type Profile = { nickname: string; color: string; sprite: SpriteId };

const ID_KEY = "gn-identity";
const PROFILE_KEY = "gn-profile";
const lobbyKey = (code: string) => `gn-lobby:${code}`;

function randomSecret() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getIdentity(): Identity {
  const saved = sessionStorage.getItem(ID_KEY);
  if (saved) {
    try { return JSON.parse(saved) as Identity; } catch { /* fall through */ }
  }
  const id = { playerId: crypto.randomUUID(), secret: randomSecret() };
  sessionStorage.setItem(ID_KEY, JSON.stringify(id));
  return id;
}

export function getSavedProfile(): Profile | null {
  try { return JSON.parse(localStorage.getItem(PROFILE_KEY) ?? "null"); } catch { return null; }
}
export function saveProfile(p: Profile) { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); }

/** The profile + join time this tab used in a lobby, for auto-rejoin. */
export type Seat = Profile & { joinedAt: number };
export function getSeat(code: string): Seat | null {
  try { return JSON.parse(sessionStorage.getItem(lobbyKey(code)) ?? "null"); } catch { return null; }
}
export function saveSeat(code: string, seat: Seat) {
  sessionStorage.setItem(lobbyKey(code), JSON.stringify(seat));
}
export function clearSeat(code: string) { sessionStorage.removeItem(lobbyKey(code)); }

/** Remember that this tab was removed from a lobby, so a refresh doesn't offer the join form again. */
const kickedKey = (code: string) => `gn-kicked:${code}`;
export function markKicked(code: string) { try { sessionStorage.setItem(kickedKey(code), "1"); } catch { /* ignore */ } }
export function wasKicked(code: string) { try { return sessionStorage.getItem(kickedKey(code)) === "1"; } catch { return false; } }
