# Game Night

A website for hosting a game night with friends, right in the browser.

## The idea

One person opens Game Night and creates a **lobby**. They share a **link** or a short **code**, and friends join in seconds by picking a nickname. No accounts, no downloads, no sign-up.

Once everyone is in, the **host** picks a game from a **catalog**. The catalog will cover both two-player games and party games for larger groups, so a lobby can move from one game to the next all night, the way a real game night does.

## Goals

- **Joining is effortless.** Open a link or type a code, choose a nickname, and you're in. Players are guests by default.
- **Playing together feels live.** Moves and lobby updates reach other players with low latency, so games feel responsive rather than turn-delayed.
- **Games are fun and dynamic.** Each game in the catalog should be quick to learn and lively to play in a group.
- **Hosted on Vercel.** The site is deployed on Vercel.

## Roadmap

1. **Lobby system** (done): create a lobby, share a link or code, join with a nickname, color and character, see who's in the room in real time.
2. **Game catalog**: the host picks a game and everyone in the lobby starts playing it together.
3. **Games**: a growing set of two-player and multiplayer games.

## How the lobby works

- **Create** a lobby from the home page and you become the host. You get an 8-character code like `KXRT-7M2P` (no O, I, 0 or 1, so it's easy to read aloud) and a link like `your-site.vercel.app/KXRT7M2P`.
- **Join** by opening the link or typing the code. Pick a nickname (1–16 characters, unique in the lobby), one of 12 colors (one player per color) and one of 10 pixel-art characters.
- Up to **8 players** per lobby. A 9th person sees a "lobby is full" screen.
- **Refreshing** keeps your seat. Each browser tab is its own player.
- The **host** can lock the lobby to new players and remove players. If the host leaves or drops for more than a few seconds, the player who has been there longest becomes host.
- Players can mark themselves **ready**. "Choose a game" shows a "Games coming soon" placeholder until the catalog exists.
- A lobby closes **10 minutes** after the last player leaves.

## Tech

- [Next.js](https://nextjs.org) (App Router, TypeScript, Tailwind CSS), deployed on Vercel.
- [Supabase](https://supabase.com) Realtime for live updates:
  - **Presence** carries who is in the room (name, color, character, ready). When two people grab the same name or color at the same moment, whoever joined first keeps it, decided the same way on every screen.
  - **Broadcast** tells everyone to refresh lobby info (lock, host change) and delivers kicks.
  - **Postgres** keeps only what must be authoritative: which codes exist, the host, the lock, and who was removed. Clients can't touch the tables directly; they call the `gn_*` functions in [`supabase/migrations`](supabase/migrations), which check each guest's secret before host actions.

### Code map

| Path | What it is |
| --- | --- |
| `src/app/page.tsx` | Home: create a lobby or enter a code |
| `src/app/[code]/page.tsx` | A lobby's page (join screen, then the lobby) |
| `src/lib/useLobby.ts` | Lobby state: joining, presence, host hand-off, heartbeats, host actions |
| `src/lib/backend/` | Supabase backend, plus a local single-browser backend for development |
| `src/lib/sprites.ts` | The 15 pixel-art characters |
| `supabase/migrations/` | Database tables and functions |

## Running locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. By default the site talks to the Game Night Supabase project. To work without Supabase, set `NEXT_PUBLIC_GAME_NIGHT_BACKEND=local` in `.env.local`: lobbies then live in your browser and are shared between its tabs, so you can test with several tabs side by side.

## Deploying to Vercel

Import this repository in Vercel and deploy; no settings or environment variables are needed. To point at a different Supabase project, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (see `.env.example`) and run the SQL in `supabase/migrations` on that project.
