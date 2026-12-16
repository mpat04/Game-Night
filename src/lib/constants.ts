export const MAX_PLAYERS = 8;
export const NICKNAME_MAX = 16;
export const CODE_LENGTH = 8;
/** Letters and digits without lookalikes (no I, O, 0, 1). */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** How long the host can be missing (e.g. a refresh) before someone takes over. */
export const HOST_GRACE_MS = 8_000;
export const HEARTBEAT_MS = 60_000;

/** Uppercase, drop separators/spaces. Returns null if it can't be a code. */
export function normalizeCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== CODE_LENGTH) return null;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return null;
  return code;
}

/** KXRT7M2P -> KXRT-7M2P */
export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function cleanNickname(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, NICKNAME_MAX);
}
