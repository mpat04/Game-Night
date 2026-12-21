"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Sprite } from "@/components/Sprite";
import { getBackend } from "@/lib/backend";
import { PLAYER_COLORS } from "@/lib/colors";
import { formatCode, normalizeCode } from "@/lib/constants";
import { getIdentity } from "@/lib/identity";
import { SPRITE_IDS } from "@/lib/sprites";

export default function Home() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalized = normalizeCode(code);

  async function host() {
    setBusy(true);
    setError(null);
    try {
      const r = await getBackend().createLobby(getIdentity());
      if (r.status !== "ok") throw new Error("Couldn't create a lobby.");
      router.push(`/${r.code}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create a lobby.");
      setBusy(false);
    }
  }

  function onCodeChange(value: string) {
    // A pasted invite link: keep just the code at the end of it.
    const fromLink = /[/=]([A-Za-z0-9]{4}-?[A-Za-z0-9]{4})\/?(?:[?#].*)?$/.exec(value.trim());
    const clean = (fromLink ? fromLink[1] : value).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    setCode(clean.length > 4 ? formatCode(clean) : clean);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col items-center justify-center px-5 py-10">
      <div className="mb-6 flex flex-wrap justify-center gap-1 sm:gap-2" aria-hidden>
        {SPRITE_IDS.map((id, i) => (
          <div key={id} className="pop-in wiggle" style={{ animationDelay: `${i * 60}ms` }}>
            <Sprite sprite={id} color={PLAYER_COLORS[i].id} size={44} bounce />
          </div>
        ))}
      </div>

      <h1 className="font-display text-6xl font-bold tracking-tight sm:text-7xl">
        Game <span className="text-berry">Night</span>
      </h1>
      <p className="mt-3 max-w-md text-center text-lg text-ink-soft">
        Start a lobby, share the code, and play together. No accounts, just pick a name.
      </p>

      <div className="mt-10 grid w-full max-w-3xl gap-6 md:grid-cols-2">
        <section className="card flex flex-col gap-4 p-6">
          <div>
            <h2 className="font-display text-2xl font-semibold">Host a game night</h2>
            <p className="text-ink-soft">Get a lobby code to share with friends.</p>
          </div>
          <button className="btn btn-primary mt-auto w-full" onClick={host} disabled={busy}>
            {busy ? "Setting the table…" : "Create a lobby"}
          </button>
        </section>

        <form
          className="card flex flex-col gap-4 p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (normalized) router.push(`/${normalized}`);
          }}
        >
          <div>
            <h2 className="font-display text-2xl font-semibold">Join with a code</h2>
            <p className="text-ink-soft">Got a code from a friend? Type it here.</p>
          </div>
          <input
            className="input text-center uppercase tracking-[0.2em]"
            placeholder="KXRT-7M2P"
            value={code}
            onChange={(e) => onCodeChange(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            inputMode="text"
            aria-label="Lobby code"
          />
          <button className="btn btn-mint w-full" type="submit" disabled={!normalized}>
            Join lobby
          </button>
          {code.replace("-", "").length === 8 && !normalized && (
            <p className="text-sm text-berry-dark">That code doesn&apos;t look right. Codes never use O, I, 0 or 1.</p>
          )}
        </form>
      </div>

      {error && <p className="mt-6 font-semibold text-berry-dark">{error}</p>}
    </main>
  );
}
