# Kazoo

A card game of memory and nerve. One TypeScript codebase → web (installable on phones), Android, iOS, Windows, macOS, Linux.
Rules: [RULES.md](RULES.md).

```
packages/engine   Pure rules engine (no UI, no I/O). Same code on the server, in the app and in tests.
  src/core/         Generic: Match runner, seeded Rng, snapshots, GameDefinition interface, replay
  src/kazoo/        The Kazoo rules
  src/room/         Room lifecycle (lobby → game → results) as pure functions over JSON state
  src/protocol/     App ⇄ server message types (shared so they can't drift)
packages/api      The game server: request handler + Supabase Edge Function glue (edge.ts)
supabase/
  functions/kazoo/  GENERATED bundle of packages/api (what's deployed) — `pnpm build:function`
  migrations/       Database: one row per room, service-role-only SQL functions
apps/client       React + Vite app (the only UI code)
  src/net/          KazooClient: requests to the server, live updates over Supabase Realtime
  src/ui/           Home, Lobby, Table (the game), Results, How to play
  src/dev/          Dev-only fixtures: any game situation offline, e.g. /?fixture=turn
  api/keepalive.ts  Daily Vercel cron so the free Supabase project never pauses
  android/, src-tauri/, capacitor.config.ts   Native wrappers (Android/iOS, desktop)
```

## How it works

- **Rules** are a `GameDefinition` (`setup`, `validate`, `apply`, `view`, `outcome`, `timer`, `legalActions`). `apply` is pure
  and all randomness comes from the seeded `Rng`, so a match can be saved, restored and replayed exactly.
- **Server** (Supabase Edge Function `kazoo`): every change loads the room row, applies it with the pure room functions, and
  commits only if nobody else changed the room meanwhile (optimistic concurrency — this settles simultaneous matches fairly).
  Then each player is sent **their own** view over Realtime, on a private topic derived from their device's secret token.
  Hidden cards never leave the server except to the player allowed to see them.
- **App**: a request per tap; updates arrive live. Every update carries the whole view plus a version number, so missed or
  out-of-order messages fix themselves; the app also re-syncs on wake, on reconnect and every 20 s.
- **Timers** (the 3-second last-chance window) are scheduled by the function in the background; if one is ever lost, the
  app nudges the server (`poke`).

Live: website on Vercel (project `kazoo`), server + database + realtime on Supabase (project `kazoo`, Singapore).

## Develop

Requires Node 20+ and pnpm.

```bash
pnpm install
pnpm dev               # app on http://localhost:5173 (talks to the live Supabase server)
pnpm test              # engine + server tests (incl. randomized full games)
pnpm typecheck
pnpm build:function    # rebuild supabase/functions/kazoo/index.ts after changing packages/api or the engine
```

Testing several players in one browser: add `?seat=a`, `?seat=b`, … to the URL — each gets its own identity.
Design review without a server: `http://localhost:5173/?fixture=turn` (see `src/dev/fixtures.tsx` for all scenarios).

### Deploy
- **Website**: push to `main` → Vercel builds `apps/client` automatically.
- **Server**: `pnpm build:function`, then deploy `supabase/functions/kazoo` (Supabase CLI: `supabase functions deploy kazoo --no-verify-jwt`).
- **Database**: SQL in `supabase/migrations/`.

### Android (Play Store or a shared APK)
Needs Android Studio.
```bash
cd apps/client
pnpm cap:sync        # build web + copy into native project
pnpm cap:android     # opens Android Studio → run / build signed AAB/APK
```

### iOS (App Store)
Needs a Mac with Xcode + CocoaPods.
```bash
cd apps/client
npx cap add ios      # first time only
pnpm cap:sync && pnpm cap:ios
```

### Windows / macOS / Linux
Needs Rust (`rustup`); on Windows the WebView2 runtime (preinstalled on Win 10/11).
```bash
cd apps/client
pnpm desktop:dev     # dev window
pnpm desktop:build   # installers in src-tauri/target/release/bundle
```

## Before publishing to stores
- Change `appId`/`identifier` from `com.kazoo.game` in `capacitor.config.ts` and `src-tauri/tauri.conf.json` to your own.
- Icons: `apps/client/icon-source.png` (1024×1024) → `pnpm tauri icon icon-source.png` for desktop; Android icons via Android Studio.
