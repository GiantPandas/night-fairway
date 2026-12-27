# Night Fairway — task list

Small shippable iterations, one mechanic at a time. Gates after every change: `npm test` →
`npm run check` → the game's e2e (once it exists, phase 6). Never let red accumulate; report
honest red as red.

## Phase 0 — design & scaffold
- [x] Design note (`DESIGN.md`) — loop, discs, hazards, horror layer, atmosphere, scope
- [x] Repo scaffold from the studio mechanics (engine + net bridge + tooling + gates), Pages workflow
- [x] Task list filed + shown to owner — **owner go-ahead received 2026-12-26 (option A on both:
      first-person + disc-cam view; phase 1 approved)**
- [x] Fresh-clone engine build proven: skap → engine → root `vendor-engine` → `npm run check`
      ending `staleness: clean` (REQ-047 sequence; landed at 41f8305)

## Phase 1 — core throw feel (grey-box) — COMPLETE, verified end-to-end headless
- [x] T1.1 throw input: hold-to-charge (DOM-timestamp timing — frame-rate independent), aim,
      release; power bar + disc/stroke readout in HUD
- [x] T1.2 disc flight model — pure module + unit tests first: lift/drag/fade, per-disc turn,
      wind vector, tree deflection (**21 grammar-lane tests green**; rotation-based turn/fade,
      headwind stall, wind carry; probes: driver 89.6 m w/ -4.5 m late left, midrange 45.9 m
      turns right early, putter 22.9 m straight, headwind -31 m, crosswind +12.4 m)
- [x] T1.3 basket hit + feedback: chain/basket SFX, score stamp, disc-drop-to-tray animation
      (basket shake + particles → phase-3 juice pass)
- [x] T1.4 disc-cam ride on flight; walk-to-disc; E pick up; roundOver → E replays to the tee
- [x] T1.5 grey-box hole: tee → fairway → basket, par 3, stroke counting (course.js = single
      source of truth for scene geometry + collision)
- **Gate MET:** throw loop verified headless (throw → flight → land → pickup → basket → scored →
      holeDone → roundOver → replay); `npm test` 99/99 + `npm run check` clean

## Phase 2 — course authoring
- [ ] T2.1 hole data format + normalization pass (unit-scale grammar lane, rounds3d arena style;
      placement iteration runs in the unit lane, not mental arithmetic)
- [ ] T2.2 nine holes authored (sub-agent parallel lane: geometry data from the format)
- [ ] T2.3 hazards: water drop zones, OB stakes + penalty, tree collision/deflect
- [ ] T2.4 scoring end-to-end: strokes/par per hole, card interstitial, end-of-round scorecard
- **Gate:** full 9 holes playable with scoring; grammar lane green

## Phase 3 — atmosphere pass
- [ ] T3.1 night woodland: silhouette trees, moon shafts, sky, depth fog
- [ ] T3.2 ground haze particles, fireflies, water reflections
- [ ] T3.3 post: bloom, vignette, grain (ScreenEffect)
- [ ] T3.4 torch light + battery; gameplay signals stay readable in fog
- **Gate:** visual probe proves non-flat lighting; perf headroom for the 60 fps target

## Phase 4 — horror pass
- [ ] T4.1 presence: bounded stalk AI + readable tells (sound-first: wind drop, cracks, fireflies)
- [ ] T4.2 light/sound interaction: basket rings draw it; torch wards it; dark hides the player
- [ ] T4.3 dread escalation per hole; hole-9 crescendo (basket light out)
- [ ] T4.4 caught resolution: drop disc + +1 stroke + retreat — fair, readable, never run-ending
- [ ] T4.5 horror SFX: renders already landed + committed (presence_approach/catch, twig_crack,
      torch_click, splash — earshot, LUFS-normalized, earshot-measured non-silent); wire into the
      horror pass + tune. Note: presence_catch (sting) measures close to basket_hit (reward) in
      integrated loudness (~-16.4 vs -16.8 LUFS) — trim ~1-2 dB in the volume table if the sting
      feels dominant in playtest. wind_loop is 12s (earshot's shortest seamless wind loop).
- **Gate:** the basket-draw beat interacts with disc golf, proven by diag counters / e2e

## Phase 5 — HUD & menus
- [ ] T5.1 menu: title → play; pause
- [ ] T5.2 HUD: hole/par/strokes, disc select, torch battery, dread meter
- [ ] T5.3 scorecard + end screen (score vs par)
- [ ] T5.4 settings cfg-bag (volumes, look sensitivity) — URL param → localStorage → default
- **Gate:** menu → play holes → scorecard → end screen end-to-end

## Phase 6 — e2e, gates, deploy
- [x] T6.1 the game's e2e harness (rounds3d pattern): boot + full phase, all 7 legs green
      (throw→flying→landed→pickup→basket→scored→tree→falling→score-integrity→replay-to-tee).
      Landed during phase-1 integration. Headless quirks shimmed harness-side (requestPointerLock
      no-op; charge via __nf.power not wall-clock) — game code unchanged (git diff games/ empty).
- [x] T6.2 full gates green: `npm test` 99/99, `npm run check` (staleness clean), `npm run test:e2e` PASS
- [ ] T6.3 Pages live + owner playtest pass — blocked on push (remote writes need owner approval)
- [ ] T6.4 INTAKE tickets filed for anything found; playtest notes in `playtests/`
