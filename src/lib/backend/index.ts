import { createLocalBackend } from "./local";
import { createSupabaseBackend } from "./supabase";
import type { Backend } from "./types";

export type * from "./types";

// The Game Night Supabase project. The publishable key is meant to be public:
// it ships to every browser, and the database only exposes the gn_* functions.
// Override either with environment variables (see .env.example).
const DEFAULT_SUPABASE_URL = "https://jzgwtevlmagjisezfnxq.supabase.co";
const DEFAULT_SUPABASE_KEY = "sb_publishable_dnwdlnyv_KOud2dhu8DwaA_8mLQuma9";

let backend: Backend | null = null;

/**
 * Supabase by default. Set NEXT_PUBLIC_GAME_NIGHT_BACKEND=local to use the
 * single-browser local mode instead (lobbies shared between tabs only).
 */
export function getBackend(): Backend {
  if (!backend) {
    if (process.env.NEXT_PUBLIC_GAME_NIGHT_BACKEND === "local") {
      backend = createLocalBackend();
    } else {
      backend = createSupabaseBackend(
        process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL,
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || DEFAULT_SUPABASE_KEY,
      );
    }
  }
  return backend;
}
