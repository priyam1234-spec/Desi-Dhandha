# Sounds

Every sound in the game is synthesized in code with the Web Audio API in
`src/utils/soundEffects.ts`. No audio files are shipped: `public/` contains
only `favicon.svg`.

Two former audio files were removed because their content had no clear
license (a meme "vine boom" recording and a payment-app chime recording).
They were replaced by the original synthesized sounds `pay` (low thump) and
`COIN_CHIME` (two-note rising chime) below. `pay` and `COIN_CHIME` are
synth-only: the sound loader never fetches files for them.

## Card sound cues

Played when a card with that `soundCue` is drawn.

| Sound | Source |
| --- | --- |
| `COIN_CHIME` | Synthesized in code (original) |
| `CID_JAIL` | Synthesized in code (original) |
| `PAISA_HI_PAISA` | Synthesized in code (original) |
| `KHATAM_TATA` | Synthesized in code (original) |

## Game sounds

Played for game events and UI feedback.

| Sound | Source |
| --- | --- |
| `dice` | Synthesized in code (original) |
| `step` | Synthesized in code (original) |
| `click` | Synthesized in code (original) |
| `coin` | Synthesized in code (original) |
| `pay` | Synthesized in code (original) — low thump: sine drop 120Hz → 40Hz over 250ms plus a soft noise burst |
| `buy` | Synthesized in code (original) |
| `build` | Synthesized in code (original) |
| `card` | Synthesized in code (original) |
| `jail` | Synthesized in code (original) |
| `free` | Synthesized in code (original) |
| `go` | Synthesized in code (original) |
| `bid` | Synthesized in code (original) |
| `auction` | Synthesized in code (original) |
| `debt` | Synthesized in code (original) |
| `bankrupt` | Synthesized in code (original) |
| `win` | Synthesized in code (original) |
| `turn` | Synthesized in code (original) |
| `error` | Synthesized in code (original) |
| `sell` | Synthesized in code (original) |
| `mortgage` | Synthesized in code (original) |
| `trade` | Synthesized in code (original) |
| `decline` | Synthesized in code (original) |
| `react` | Synthesized in code (original) |

## Audio files

None. Any audio file added under `public/` in the future must be listed here
with its file name, author and license; a file with no documented source must
be marked "UNKNOWN: remove or replace".
