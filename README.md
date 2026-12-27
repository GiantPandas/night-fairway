# Night Fairway 🥏🌲

A frisbee golf horror game for the browser — throw discs through fogged night woodland while
something stalks the fairways. Built on **draum**, the AI-first game engine on three.js.

**This repo is the canonical home of Night Fairway** — created 2026-12-26 from the studio
mechanics of [GiantPandas/draum-net](https://github.com/GiantPandas/draum-net) (the engine/studio
source of truth stays there). It carries the engine, the net bridge, the build/serve tooling and
the gates, so `npm run play` works from a fresh clone with zero npm dependencies. Engine updates
reach this repo by re-vendoring (`npm run vendor-engine`, `npm run sync` — never hand-copy).

## Run it

Node.js 20.19+ and nothing else:

```bash
npm run play       # builds dist-site/ and serves it; open the printed URL
npm run dev        # draum studio hot-dev for this game
```

## Gates

```bash
npm test           # unit tests (protocol + studio feature lane + the game's pure modules)
npm run check      # mp check + staleness gate
npm run test:e2e   # the game's browser acceptance gate (lands with the e2e harness, phase 6)
```

Building the engine/skap (for e2e-style gates or studio work) is a one-time sequence — **skap
builds BEFORE engine; `vendor-engine` is a ROOT script**: `cd skap && npm install && npm run
build` → `cd ../engine && npm install && npm run build` → root `npm run vendor-engine` →
`npm run check` (ends `staleness: clean`).

Game docs: `games/night-fairway/DESIGN.md` (the loop), `games/night-fairway/TASKS.md` (the plan),
`games/night-fairway/game.feedback.md` (the feedback channel); playtest notes in
`games/night-fairway/playtests/`. Maintainers: `AGENTS.md` (the multiplayer invariants carry over
unchanged — v1 is single-player, but the bridge rides in `vendor/`).
