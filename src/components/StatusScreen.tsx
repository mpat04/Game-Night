"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getBackend } from "@/lib/backend";
import { getIdentity } from "@/lib/identity";
import { useDocumentTitle } from "@/lib/useDocumentTitle";

type Kind = "not_found" | "locked" | "kicked" | "full" | "left" | "error" | "loading";

const COPY: Record<Kind, { title: string; body: string; sprite: string; color: string }> = {
  loading: { title: "Finding your table…", body: "Connecting to the lobby.", sprite: "robot", color: "sky" },
  not_found: { title: "Lobby not found", body: "That code doesn't match an open lobby. It may have closed after everyone left.", sprite: "ghost", color: "lavender" },
  locked: { title: "This lobby is locked", body: "The host has closed the doors for now. Ask them to unlock it, or start your own.", sprite: "robot", color: "sunflower" },
  kicked: { title: "You were removed", body: "The host removed you from this lobby.", sprite: "cat", color: "coral" },
  full: { title: "This lobby is full", body: "All 8 seats are taken. Start your own lobby and invite more friends!", sprite: "octopus", color: "teal" },
  left: { title: "You left the lobby", body: "Thanks for playing! Want to host the next round?", sprite: "penguin", color: "periwinkle" },
  error: { title: "Something went wrong", body: "We couldn't reach the game server. Check your connection and try again.", sprite: "alien", color: "lime" },
};

export function StatusScreen({ kind, detail, onRetry, retryLabel = "Try again" }: { kind: Kind; detail?: string | null; onRetry?: () => void; retryLabel?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const c = COPY[kind];
  useDocumentTitle(c.title.replace("…", ""));

  async function host() {
    setBusy(true);
    try {
      const r = await getBackend().createLobby(getIdentity());
      if (r.status === "ok") router.push(`/${r.code}`);
      else setBusy(false);
    } catch {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-5 text-center">
      <div className="card pop-in flex w-full flex-col items-center gap-3 p-8">
        <Sprite sprite={c.sprite} color={c.color} size={96} bounce title="" />
        <h1 className="font-display text-3xl font-semibold">{c.title}</h1>
        <p className="text-ink-soft">{c.body}</p>
        {detail && <p className="text-sm text-ink-soft">{detail}</p>}
        {kind !== "loading" && (
          <div className="mt-3 flex w-full flex-col gap-3">
            {onRetry && (
              <button className="btn btn-mint w-full" onClick={onRetry}>
                {retryLabel}
              </button>
            )}
            {kind !== "error" && (
              <button className="btn btn-primary w-full" onClick={host} disabled={busy}>
                {busy ? "Setting the table…" : "Create my own lobby"}
              </button>
            )}
            <Link href="/" className="btn btn-secondary w-full">
              Back home
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
