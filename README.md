# Desi Dhandha — Chaos Edition

Indian cities, Hinglish cards and chai-fuelled chaos. Buy sets, build havelis, dodge Income Tax and bankrupt your friends.

Play locally on one device with hot-seat players and bots, or online in a multiplayer room.

## Running locally

```sh
npm install
npm run dev      # web app on http://localhost:5173
npm run server   # socket.io server on :3001 (needed for online rooms)
npm run build    # production build in dist/
npm run preview  # serve the production build locally
npm test         # unit tests
npm run typecheck
npm run lint
npm run simulate # headless engine simulator
```

For local play, `npm run dev` is enough. For online rooms, run the server in a second terminal; Vite proxies `/socket.io` to it.

The 3D view is split into lazy production chunks, so the initial 2D experience does not load the three.js vendor bundle.

The server exposes `GET /health` with aggregate JSON counts (`{ ok, rooms, players, spectators }`, no codes or names) for uptime checks. Rooms are cleaned up when everyone leaves and after an idle timeout, room codes are six unambiguous characters, and create/join attempts are rate-limited per network.

## Settings and motion

Settings are available from Home and from the in-game ⚙️ button. Sound and motion preferences are stored per device/browser. Motion defaults to following the operating system; you can explicitly choose **Reduce motion** (tokens, dice, buildings and camera moves settle/snap instead of animating) or **Allow motion**.

## Link preview image

`public/og.png` (1200×630) is the preview shown when the game link is shared. It is rendered from `scripts/og.html` — edit that file, then regenerate:

```sh
npm run og
```

Requires a local Chrome/Chromium install (headless); set `CHROME_BIN` if it is not found automatically.

Note: WhatsApp and other apps cache link previews aggressively. If you change the image, save it under a new name (e.g. `public/og-v2.png`) and update the `og:image` / `twitter:image` tags in `index.html` to match — reusing the same URL usually shows the old cached preview.

## Demo video

The promo videos are recorded from the running app by dev tooling in `scripts/demo/` (nothing there is imported by the app bundle):

```sh
npm run demo          # record both formats, then render captioned videos
npm run demo:record   # only capture clips into demo-out/clips/<format>/
npm run demo:render   # only render captions, end card and final videos
```

Outputs (gitignored, under `demo-out/`):

- `demo-16x9.mp4` — 1920x1080, 20 seconds, silent by default
- `demo-9x16.mp4` — 1080x1920 phone layout of the same storyboard
- `demo-poster.png` — wide end card for thumbnails (includes the Play free CTA and site URL)

Requirements: a local Chrome/Chromium install and `ffmpeg` (on `PATH`, or pass `--ffmpeg <path>` / set `FFMPEG_PATH`); set `CHROME_BIN` or pass `--chrome <path>` if Chrome is not found automatically. Chrome runs headed-capable (`headless=new`) with GPU flags for the 3D board.

Scene order, durations, captions and the end-card site URL live in `scripts/demo/storyboard.json` (0–2s Chaos Edition hook, five 2s beats — roll, buy, Kismat card, auction bid, Thana — then a 5s friends invite clip and the 3s end card). Other options: `--format wide|tall|both`, `--scenes <ids>` with `demo:record` to re-capture only some scenes, `--url <url>` (or `SITE_URL`) for the end-card link, `--music <file>` for optional background audio trimmed and faded to length, `--seed <n>` for the local-game engine seed (default 38, which makes the Kismat beat draw “Monsoon Mein Chhat Tapki”), and `--keep-frames` to keep intermediate JPEG frames under `demo-out/tmp/`. See `npm run demo -- --help`.

The gameplay beats are staged in dev mode with `?fixture=chaos&chaos=double-dhamaka` (glowing chaos hook) and `?fixture=polish` variants (`?panel=buy`, `?panel=auction`, `?panel=thana`), plus a local Quick-rules game with a pinned engine seed (You vs Rohan) for the Kismat card. The friends clip uses a real online room (Asha creates, Guest joins) with the Invite friends modal open to show the invite link and WhatsApp share, followed by Copy link feedback. The invite link uses the local recording origin (`http://localhost:5173/?room=...`).

## Dev flags

- `?dice=3,3` forces the **displayed** 3D dice values (e.g. `?fixture=polish&dice=3,3` settles on double 3s). Dev server only (`npm run dev`): the override is gated behind `import.meta.env.DEV`, so it is absent from production builds and does not work in `vite preview`. It changes only what the 3D dice show — never engine state, token movement, or rent. Invalid values (outside 1–6) are ignored.
- `?fixture=polish` loads the visual-check fixture. It is also dev-only (`import.meta.env.DEV`) and absent from production builds.

## Analytics

The production build sends a small set of privacy-friendly custom events via Vercel Analytics (`src/utils/analytics.ts`). Nothing is sent in dev builds or tests, and no personal data is collected — no names, room codes, or chat text are ever included; only counts and coarse enum values:

- `local_game_started` `{ players, bots }`
- `online_room_created`
- `online_room_joined` `{ via: 'code' | 'link' | 'spectate' }`
- `online_game_started` `{ players, bots }`
- `invite_opened`
- `invite_shared` `{ method: 'share' | 'whatsapp' | 'copy' }`
- `view_mode_changed` `{ mode: '2d' | '3d' }`
- `game_finished` `{ turns, mode: 'local' | 'online' }`

## Author

Made by [Priyam](https://www.instagram.com/priyam_7.exe/) · [GitHub](https://github.com/priyam1234-spec)

## License

Copyright (c) 2026 Priyam. See [LICENSE](LICENSE) for details.
