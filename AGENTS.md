# Desi Chaos Edition — notes for coding agents

Full project rules live in `CLAUDE.md` (and `RULES.md` for game rules). Key architecture points:

- **Engine is pure and DOM-free:** game logic in `src/engine/`, all board/economy data in `src/data/boardData.ts` (single source of truth — never copy numbers elsewhere). The engine runs headless (Node/server, Vitest `node` env, CLI simulator) as well as in the browser.
- **3D code lives in `src/render3d/`** (optional lazy-loaded view; the 2D UI in `src/ui/` is the default). `Board3D` is read-only: it takes engine `GameState` as a prop and never changes rules. Its camera is fixed-elevation pan/zoom only (pure math in `src/render3d/cameraControl.ts`, wired in `Board3D.tsx`): no rotation/tilt, `frameloop="demand"` rests at idle.
- **Version pins (do not upgrade casually):** React is 18.x, so three.js stack is pinned to the React-18-compatible lines — `three` **0.170.0 exact** (no caret), `@types/three` **0.170.0 exact**, `@react-three/fiber` **^8.18.0**, `@react-three/drei` **^9.122.0**. Fiber 9 / drei 10 require React 19; upgrading the three stack means a separate, deliberate React 19 upgrade.
- Visual checks use fixtures, never long bot games, and max 4 screenshots per step.
