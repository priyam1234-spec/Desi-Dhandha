# Desi Dhandha — Chaos Edition

Indian cities, Hinglish cards and chai-fuelled chaos. Buy sets, build havelis, dodge Income Tax and bankrupt your friends.

Play locally on one device with hot-seat players and bots, or online in a multiplayer room.

## Link preview image

`public/og.png` (1200×630) is the preview shown when the game link is shared. It is rendered from `scripts/og.html` — edit that file, then regenerate:

```sh
npm run og
```

Requires a local Chrome/Chromium install (headless); set `CHROME_BIN` if it is not found automatically.

Note: WhatsApp and other apps cache link previews aggressively. If you change the image, save it under a new name (e.g. `public/og-v2.png`) and update the `og:image` / `twitter:image` tags in `index.html` to match — reusing the same URL usually shows the old cached preview.

## Dev flags

- `?dice=3,3` forces the **displayed** 3D dice values (e.g. `?fixture=polish&dice=3,3` settles on double 3s). Dev/preview only: it works in `npm run dev` and in a localhost `vite preview`, and is ignored on deployed production hosts. It changes only what the 3D dice show — never engine state, token movement, or rent. Invalid values (outside 1–6) are ignored.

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
