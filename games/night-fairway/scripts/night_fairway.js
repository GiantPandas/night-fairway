// scripts/night_fairway.js — the game's root controller (stub).
// Phase 1 (throw feel) fills this in: input → charge/aim/release → disc flight → scoring.
// The diag object on window is the harness/probe hook (plain serializable — no circular refs).
import { Node3D } from 'draum';

export class NightFairway extends Node3D {
  ready() {
    window.__nf = {
      state: 'scaffold',   // scaffold → greybox → course → atmosphere → horror → done
      hole: 0,
      strokes: 0,
      diag: 'phase 0: repo scaffold; see TASKS.md',
    };
  }

  process(_dt) {
    // stub — no mechanics yet (gated on owner go-ahead per the mission)
  }
}
