# INTAKE — night-fairway requests & bugs

This repo's intake board — same protocol as the studio repo (GiantPandas/draum-net): tickets are
append-only (`REQ-nnn` / `BUG-nnn`), STATUS-only edits, and the session log is the handoff back to
filing sessions. Studio/engine work files on the studio repo's board; game work files here.

## Tickets

(none yet)

## Session log

### 2026-12-26 — game session (phase 1 throw loop complete + verified)
- Phase 1 built and verified end-to-end headless: throw (hold-to-charge, DOM-timestamp timing —
  frame-rate independent) → disc-cam flight → land → walk/pickup → basket → scored → holeDone →
  roundOver → replay. Gates: 99/99 tests, mp check clean, staleness clean.
- Two headless-environment artifacts root-caused (NOT game bugs — real 60fps hardware is
  real-time): (1) the engine steps a fixed dt=0.0167 once per rendered frame, so under
  swiftshader (~18fps) the sim runs ~0.3x wall-clock — flights/state timers take ~3.3x longer
  headless; (2) pointer lock + playwright synthetic mouse events coalesce, compressing a held
  throw into a sub-MIN_THROW "click" — the e2e releases pointer lock before throws (the game
  tolerates no-lock; real hardware delivers mousedown/mouseup individually).
- ENGINE FINDING (studio lane — file on the studio repo's board): game speed is tied to frame
  rate (fixed dt, no accumulator), so a sub-60fps machine slows the whole game. Relevant to the
  "runs anywhere at 60fps" pillar.
- e2e harness landed + verified: `npm run test:e2e` full phase PASS (all 7 legs — throw→flying→
  landed→pickup→basket→scored→tree→falling→score-integrity→replay-to-tee). Headless quirks are
  shimmed harness-side (requestPointerLock no-op; charge via __nf.power not wall-clock) — game
  code unchanged (git diff games/ empty). SFX (16 files, earshot-rendered) landed at d535998.

### 2026-12-26 — game session (phase 0 complete, phase 1 greenlit)
- Fresh-clone engine build sequence proven in-repo (REQ-047): `npm run check` ends
  `staleness: clean`; re-vendored engine committed at 41f8305 (push pending a user turn —
  unattended turns can't write the remote).
- Owner reviewed the task list out-of-band: **option A on both** — first-person + disc-cam view;
  phase 1 (throw feel) approved. `DESIGN.md` view line updated to confirmed.
- Duplicate `games/night-fairway/INTAKE.md` removed — the repo-root board is the single board
  (rounds3d/turnpike shape).
- SFX render lane (earshot) spooled to a sub-agent; integration gated on the game's own gates.

### 2026-12-26 — game session (repo creation)
- Repo created from the studio mechanics per the studio's `docs/new-game.md` (the 2026-12-26
  studio split: games ship as their own repos carrying engine + net bridge + tooling + gates).
- Game skeleton in `games/night-fairway/` (grey-box scene, stub controller, scaffold HUD) passes
  `mp check`; design note + task list filed for owner review before mechanics start.
