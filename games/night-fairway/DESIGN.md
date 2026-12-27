# Night Fairway — design note (step 0)

Frisbee golf horror, single-player v1, on draum. Static GitHub Pages deploy, zero servers,
runs anywhere (60 fps target on a mid-range laptop browser).

## Core loop

- **Core verb: throw the disc at the basket.** Charge/aim/release, watch it fly, walk to it,
  throw again. The throw is the game — everything else serves it.
- **Round structure:** 9 holes, stroke scoring, par per hole (a 3/4/5 mix), scorecard after the
  round. Win state = finish the card; score-vs-par is the bragging number, not a fail gate —
  a horror game that wipes the run on death teaches nothing.
- Between holes: walk to the next tee with a short card interstitial (score so far).

## Discs & flight

- **Three discs, chosen per throw** (1/2/3): **driver** (fast, flat, hard fade late — the
  gamble), **midrange** (balanced, reliable turn — the workhorse), **putter** (short, stable —
  the safe play). Wind and hole shape decide which disc is right.
- **Flight model** (pure module, unit-tested before it touches the scene): launch speed + spin →
  lift, drag, fade; per-disc turn/fade ratings curve the line left/right; a per-hole **wind**
  vector pushes the flight; terrain interaction — trunks block/deflect, water and OB are
  penalty zones.
- **Feel pillars:** charge meter with a sweet spot, visible disc with a trail, a wind flag/sock
  that reads the hole, and a satisfying basket hit — chain sound, basket shake, disc-drop
  clatter, particle burst, score stamp. If the throw isn't fun in a grey-box, nothing else
  matters (mission pillar 1).

## Hazards

- **Water:** rethrow from the drop zone behind, +1 stroke.
- **Out of bounds** (marked stakes): +1 stroke, rethrow from the nearest drop point.
- **Trees:** block and deflect — usually recoverable, occasionally a miracle.

## Horror layer — interacts with play, not decorative

- The course is haunted at night by a **presence** that stalks the fairways. It is drawn to
  **sound and light**, hides in **dark and fog**, and its approach is always **readable**:
  the wind drops, branches crack, fireflies die, a silhouette waits at the fog edge, the torch
  gutters. Failure must be fair and readable (mission pillar 3) — no unwinnable states.
- **Signature beat — the basket rings for it:** making a putt is loud. From hole 4 on, chain
  hits draw the presence toward you: the reward moment is also the danger moment. Counterplay
  is a real choice — burn torch battery to ward it off (but light marks YOU in the dark), or
  play the hole from the dark and run it in.
- **Light vs dark is the run's economy:** torch battery wards the presence but reveals the
  player; darkness hides the player but feeds the presence.
- **Escalation:** dread rises per hole completed and per loud action; the presence gets faster,
  bolder, closer to the fairway. Hole 9 is the crescendo — the basket light goes out.
- **Caught resolution:** drop your disc, +1 stroke, the presence retreats. Never a run-ender.
- v1 ships ONE full interacting beat (the basket draw) + the tell system; a second beat (the
  water carries it silently) is a candidate for the post-v1 pass.

## Atmosphere — a pillar, not a polish phase

- Night fogged woodland: silhouette trees, moonlight shafts, volumetric-style fog (depth fog +
  ground haze particles), fireflies, still-water reflections, faint star field.
- Post: bloom (basket light, fireflies, torch), vignette, film grain.
- Dark-but-readable: gameplay signals (tee marker, basket, OB stakes, wind flag) carry their own
  faint light, so fog never hides the course. A flat default-lit scene is a failed build.
- Perf budget: capped particle counts, no real-time GI, fog does the heavy lifting.

## Scope

- **v1: single-player.** The net bridge rides in `vendor/` (the repo carries it per the studio
  split) but v1 opens no room; co-op / ghost rounds is a later phase. (Mission default, agreed.)
- **View — owner-confirmed (2026-12-26, option A):** first-person from the tee with a **disc-cam**
  ride on flight — aim and charge in first person, then the camera follows the disc to land and
  cuts back. Disc-cam is what makes flight readable and satisfying; first person is what makes the
  horror land.
- Controls: WASD move, mouse look, hold LMB charge / release throw, 1/2/3 disc select, F torch,
  E pick up / tee off, Tab card.

## Repo shape

Own repo `GiantPandas/night-fairway` carrying the studio mechanics (engine, `packages/net`
bridge, build/serve tooling, gates) per the studio's `docs/new-game.md` fresh-clone flow;
`games/night-fairway/` is the game; the repo's own Pages workflow deploys the static build.
Engine updates flow from `GiantPandas/draum-net` by re-vendoring (`npm run vendor-engine`,
`npm run sync`); the bridge is refreshed with `npm run sync`, never hand-copied.
