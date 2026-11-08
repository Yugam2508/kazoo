# Kazoo

One TypeScript codebase → web/PWA, iOS, Android, Windows, macOS, Linux.

```
packages/engine   Pure rules engine (no UI, no I/O). Runs identically on server, clients, tests, bots.
  src/core/         Generic: Match runner, seeded Rng, GameDefinition interface, replay
  src/kazoo/        The Kazoo rules (spec: RULES.md)
  src/protocol/     Client⇄server message types (shared so they can't drift)
packages/server   Authoritative WebSocket server: rooms, join codes, reconnects, per-player hidden views
apps/client       React + Vite app (the only UI code)
  src/net/          OnlineClient: WebSocket connection, auto-reconnect, seat resume
  src/ui/           Home, Lobby (host settings), Table (the game), RoundResults
  android/          Capacitor Android project (generated, open in Android Studio)
  capacitor.config.ts  iOS/Android wrapper config
  src-tauri/        Tauri desktop wrapper (Windows .msi/.exe, macOS .dmg, Linux)
```

## How the pieces fit

- Rules are a `GameDefinition` (`setup`, `activePlayers`, `validate`, `apply`, `outcome`, `view`, optional `legalActions`).
  `apply` is pure and all randomness goes through the seeded `Rng`, so any match can be replayed from `(seed, action log)`.
- `view(state, player)` decides what each player can see. The server only ever sends a player their own view,
  so hidden information can't be read by inspecting network traffic.
- Matching is out-of-turn, so `validate` (not turn order) decides who may act. Races are settled by the order the server receives actions.
- Timed things (the last-chance match window) are `timer()` requests from the rules; the server fires them as SYSTEM actions, so the rules stay pure and replayable.

## Run it

Requires Node 20+ and pnpm (`corepack enable`).

```bash
pnpm install
pnpm dev            # server on :8787 + web client on :5173
pnpm test           # engine + server tests
pnpm typecheck
```

### Web / PWA
`pnpm --filter @kazoo/client build` → static files in `apps/client/dist`, host anywhere (Vercel, Netlify, Cloudflare Pages).
Set `VITE_SERVER_URL=wss://your-server` at build time for production.

### Android (Play Store)
Needs Android Studio.
```bash
cd apps/client
pnpm cap:sync        # build web + copy into native project
pnpm cap:android     # opens Android Studio → run / build signed AAB
```

### iOS (App Store)
Needs a Mac with Xcode + CocoaPods.
```bash
cd apps/client
npx cap add ios      # first time only
pnpm cap:sync && pnpm cap:ios
```

### Windows / macOS / Linux (Microsoft Store, Steam, direct download)
Needs Rust (`rustup`) and, on Windows, the WebView2 runtime (preinstalled on Win 10/11).
```bash
cd apps/client
pnpm desktop:dev     # dev window
pnpm desktop:build   # installers in src-tauri/target/release/bundle
```
Build Windows installers on Windows (or in CI on a `windows-latest` runner).

### Server
`pnpm --filter @kazoo/server start` (`PORT` env var, default 8787). `GET /health` for health checks.
Rooms live in memory for now; anything that runs a long-lived Node process works (Fly.io, Railway, Render, a VPS).

## Before publishing
- Change `appId`/`identifier` from `com.kazoo.game` in `capacitor.config.ts` and `src-tauri/tauri.conf.json` to your own.
- Replace the icon: drop a 1024×1024 PNG at `apps/client/icon-source.png` and run `pnpm tauri icon icon-source.png`.
- Mobile devices can't reach `localhost` — point `VITE_SERVER_URL` at your machine's LAN IP or a deployed server.
