// scripts/night_fairway.js — Night Fairway root controller (phase 1: the throw loop).
//
// States:  aim ─hold/release→ flying ─┬→ landed ─walk+E→ aim      (loop until the basket)
//                                      ├→ falling (tree hit) → landed
//                                      └→ scored → holeDone → roundOver ─E→ aim (replay)
//
// Camera: first-person at the lie; the disc-cam rides the flight from behind/above (owner view
// decision, 2026-12-26 option A). The flight math lives in scripts/flight.js (grammar lane —
// 21 tests); this file only reads its state, moves the mesh, and decides events. Hole data:
// scripts/course.js (single source for scene geometry AND collision). SFX: scripts/audio.js
// (earshot takes, ZzFX fallback via tree.playSound). Diag object + __nfTest hooks are the e2e
// contract (plain serializable — no circular refs).
import { Node3D, Input } from 'draum';
import { createFlight, stepFlight, treeHit, DISCS } from './flight.js';
import { HOLE, TRUNKS, BASKET } from './course.js';
import { AudioEngine } from './audio.js';

const EYE = 1.6;               // first-person eye height
const RELEASE_Y = 1.5;         // flight release height (flight.js TEE_HEIGHT convention)
const WALK_SPEED = 5;          // m/s on the flat
const CHARGE_TIME = 1.1;       // seconds of hold to full power (then it holds at max)
const MIN_THROW = 0.06;        // a shorter hold is a click (pointer lock), not a throw
const PICKUP_R = 2.5;          // walk this close, press E
const LOOK_SENS = 0.0026;
const PITCH_MIN = -1.35, PITCH_MAX = 1.35;
const THROW_PITCH_MIN = -0.25, THROW_PITCH_MAX = 0.75; // the throw obeys the arm, not the neck
const CAM_SMOOTH = 9;          // disc-cam follow rate (1/s)
const STEP_INTERVAL = 0.42;
const DROP_TIME = 0.45;        // tree-hit disc fall

export class NightFairway extends Node3D {
  ready() {
    this.audio = new AudioEngine();
    this.camNode = this.tree.getNodesInGroup('camera')[0] ?? null;
    this.discNode = this.tree.getNodesInGroup('disc')[0] ?? null;
    this.basketNode = this.tree.getNodesInGroup('basket')[0] ?? null;

    // --- run state ---
    this.state = 'aim';
    this.hole = HOLE.hole;
    this.par = HOLE.par;
    this.strokes = 0;
    this.disc = 'driver';
    this.charge = 0;
    this.charging = false;
    this.yaw = 0;              // 0 faces -z: straight down the fairway at the basket
    this.pitch = 0;
    this.player = { x: HOLE.tee[0], z: HOLE.tee[1] };
    this.discPos = [HOLE.tee[0], 0.02, HOLE.tee[1]];
    this.flight = null;
    this.basketHits = 0;
    this.treeHits = 0;
    this.lastEvent = 'boot';
    this.fps = 60;
    this.torchOn = false;
    this._nearDisc = false;
    this._moving = false;
    this._stepT = 0;
    this._shakeT = 0;
    this._scoreT = 0;
    this._interT = 0;
    this._fallT = 0;
    this._fallFrom = null;
    this._fallDir = [0, 0];
    this._camPos = [this.player.x, EYE, this.player.z];
    this._camLook = [this.player.x, EYE, this.player.z - 10];
    this._hud = {
      hole: document.getElementById('nf-hole'),
      strokes: document.getElementById('nf-strokes'),
      disc: document.getElementById('nf-disc'),
      power: document.getElementById('nf-power'),
      powerfill: document.getElementById('nf-powerfill'),
      prompt: document.getElementById('nf-prompt'),
      stamp: document.getElementById('nf-stamp'),
    };

    // --- pointer lock + mouse look (rounds3d pattern; headless may refuse — yaw stays 0) ---
    this.locked = false;
    const canvas = document.querySelector('canvas');
    canvas?.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas?.addEventListener('click', () => {
      if (!this.locked) { try { canvas.requestPointerLock?.(); } catch { /* the hint guides a click */ } }
    });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * LOOK_SENS;   // mouse right must turn right
      this.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, this.pitch - e.movementY * LOOK_SENS));
    });

    // throw timing — DOM-level press/release timestamps. The engine's frame-sampled action
    // state loses charge at low/variable frame rates (swiftshader hiccups + my dt clamp), so
    // charge is computed from REAL elapsed hold time instead — throw power must not depend on
    // fps (the #1 pillar is throw feel). Capture phase so the engine's preventDefault on bound
    // action keys can't starve us.
    this._throwPressT = 0;
    this._throwReleaseT = 0;
    this._throwDown = false;
    this._throwResolve = false;
    window.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || this.state !== 'aim') return;
      this._throwPressT = performance.now();
      this._throwDown = true;
    }, true);
    window.addEventListener('mouseup', (e) => {
      if (e.button !== 0 || !this._throwDown) return;
      this._throwReleaseT = performance.now();
      this._throwDown = false;
      this._throwResolve = true;
    }, true);

    // audio needs a user gesture; the first pointerdown/keydown boots the context
    const bootAudio = () => { this.audio.init().catch(() => {}); };
    window.addEventListener('pointerdown', bootAudio, { once: true });
    window.addEventListener('keydown', bootAudio, { once: true });

    // --- diag + test hooks (e2e contract) ---
    window.__nf = {
      state: 'aim', hole: this.hole, par: this.par, strokes: this.strokes,
      disc: this.disc, power: 0, discPos: [...this.discPos],
      playerPos: [this.player.x, EYE, this.player.z],
      basketHits: 0, treeHits: 0, lastEvent: 'boot', fps: 60,
      diag: 'phase 1: throw loop (grey-box)',
    };
    window.__nfTest = {
      teleport: (x, z) => { if (this.state === 'aim' || this.state === 'landed') { this.player.x = x; this.player.z = z; } },
      setYaw: (rad) => { this.yaw = rad; },
    };

    if (this.discNode) this.discNode.visible = false;
    this._syncHud();
  }

  process(rawDt) {
    this._rawDt = rawDt;                       // unclamped, for perf diagnosis
    this._procN = (this._procN ?? 0) + 1;
    const dt = Math.min(0.05, Math.max(0, rawDt));
    this.fps += ((dt > 0 ? 1 / dt : 60) - this.fps) * 0.08;
    this._readInput(dt);
    this._updateState(dt);
    this._updateCamera(dt);
    this._syncHud();
    this._syncDiag();
  }

  // ---- input ---------------------------------------------------------------
  _readInput(dt) {
    if (this.state === 'aim') {
      if (Input.isActionJustPressed('discDriver')) this._setDisc('driver');
      if (Input.isActionJustPressed('discMid')) this._setDisc('midrange');
      if (Input.isActionJustPressed('discPutter')) this._setDisc('putter');
    }
    // torch — light vs dark is the horror axis; the light itself lands in phase 3 (T3.4)
    if (Input.isActionJustPressed('torch')) {
      this.torchOn = !this.torchOn;
      this._sfx('torch', null, 0.5);
    }
    // walk — aim and landed (you fetch your disc on foot; flat grey-box ground, no physics)
    this._moving = false;
    if (this.state === 'aim' || this.state === 'landed') {
      const v = Input.getVector('left', 'right', 'back', 'forward');
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      const mx = cy * v.x - sy * v.y;      // right = (cy, -sy), forward = (-sy, -cy) in x-z
      const mz = -sy * v.x - cy * v.y;
      const len = Math.hypot(mx, mz);
      if (len > 1e-6) {
        const scale = len > 1 ? WALK_SPEED / len : WALK_SPEED; // no diagonal speed cheat
        this.player.x = Math.max(HOLE.bounds.minX, Math.min(HOLE.bounds.maxX, this.player.x + mx * scale * dt));
        this.player.z = Math.max(HOLE.bounds.minZ, Math.min(HOLE.bounds.maxZ, this.player.z + mz * scale * dt));
        this._moving = true;
        this._stepT -= dt;
        if (this._stepT <= 0) { this._stepT = STEP_INTERVAL; this._sfxAny(['step1', 'step2', 'step3'], 'step', 0.22); }
      }
    }
    // charge / release — from DOM timestamps (frame-rate independent; see ready()).
    // A sub-MIN_THROW hold is a click (pointer lock), not a throw.
    if (this.state === 'aim') {
      if (this._throwResolve) {
        const hold = (this._throwReleaseT - this._throwPressT) / 1000;
        this.charge = Math.min(1, hold / CHARGE_TIME);
        if (this.charge >= MIN_THROW) this._doThrow();
        else { this.charge = 0; this.charging = false; this.lastEvent = 'click'; }
        this._throwResolve = false;
      } else if (this._throwDown) {
        this.charging = true;
        this.charge = Math.min(1, (performance.now() - this._throwPressT) / 1000 / CHARGE_TIME);
      }
    }
  }

  _setDisc(id) {
    if (this.disc === id) return;
    this.disc = id;
    this.lastEvent = `disc:${id}`;
  }

  // ---- state machine -------------------------------------------------------
  _updateState(dt) {
    switch (this.state) {
      case 'flying': this._updateFlying(dt); break;
      case 'falling': this._updateFalling(dt); break;
      case 'landed': this._updateLanded(); break;
      case 'scored': this._updateScored(dt); break;
      case 'holeDone': this._updateHoleDone(dt); break;
      case 'roundOver': if (Input.isActionJustPressed('interact')) this._replay(); break;
    }
    // basket shake (visual juice) — decays back to exact position
    if (this._shakeT > 0) {
      this._shakeT -= dt;
      const k = Math.max(0, this._shakeT) / 0.6;
      if (this.basketNode) {
        this.basketNode.position.x = HOLE.basket[0] + Math.sin(this._shakeT * 46) * 0.06 * k;
        this.basketNode.position.z = HOLE.basket[1] + Math.cos(this._shakeT * 38) * 0.05 * k;
      }
      if (this._shakeT <= 0 && this.basketNode) {
        this.basketNode.position.x = HOLE.basket[0];
        this.basketNode.position.z = HOLE.basket[1];
      }
    }
  }

  _doThrow() {
    const pitch = Math.max(THROW_PITCH_MIN, Math.min(THROW_PITCH_MAX, this.pitch));
    this.flight = createFlight({
      disc: DISCS[this.disc],
      power: this.charge,
      pitch,
      yaw: -this.yaw,          // camera yaw+ faces LEFT (-x); flight yaw+ faces RIGHT (+x)
      wind: HOLE.wind,
      origin: [this.player.x, RELEASE_Y, this.player.z],
    });
    this.strokes++;
    this.lastEvent = 'throw';
    this.charge = 0;
    this.charging = false;
    this.state = 'flying';
    this._sfxAny(['throw1', 'throw2', 'throw3'], 'throw', 0.7);
    if (this.discNode) { this.discNode.visible = true; this.discNode.rotation.y = 0; }
  }

  _updateFlying(dt) {
    const f = this.flight;
    stepFlight(f, dt, HOLE.wind);
    const s = f.state;
    this.discPos = [s.x, s.y, s.z];
    if (this.discNode) {
      this.discNode.position.set(s.x, s.y, s.z);
      this.discNode.rotation.y += 18 * dt; // spin reads as flight
    }
    // basket made? — checked BEFORE trees: a disc that finds the tray can't be "stolen"
    // by a trunk a metre away. Window = the tray + chains (course.js BASKET).
    const [bx, bz] = HOLE.basket;
    const hd = Math.hypot(s.x - bx, s.z - bz);
    if (hd < BASKET.hitRadius && s.y > BASKET.yMin && s.y < BASKET.yMax) { this._made(); return; }
    // tree?
    const hit = treeHit(f.path, TRUNKS);
    if (hit) { this._treeHit(hit); return; }
    // landed?
    if (f.landed) {
      this.discPos = [f.land.x, 0.02, f.land.z];
      if (this.discNode) this.discNode.position.set(f.land.x, 0.02, f.land.z);
      this.state = 'landed';
      this.lastEvent = 'land';
      this._sfx('drop', null, 0.5);
    }
  }

  _treeHit(hit) {
    this.treeHits++;
    this.lastEvent = 'tree-hit';
    this._sfx('twig', null, 0.8);
    this.state = 'falling';
    this._fallT = 0;
    this._fallFrom = [hit.x, hit.y, hit.z];
    const dx = hit.x - hit.tree.x, dz = hit.z - hit.tree.z; // drift out of the trunk
    const len = Math.hypot(dx, dz) || 1;
    this._fallDir = [dx / len, dz / len];
  }

  _updateFalling(dt) {
    this._fallT += dt;
    const k = Math.min(1, this._fallT / DROP_TIME);
    const y = this._fallFrom[1] * (1 - k) * (1 - k); // ease-in fall
    const drift = k * 1.2;
    const x = this._fallFrom[0] + this._fallDir[0] * drift;
    const z = this._fallFrom[2] + this._fallDir[1] * drift;
    this.discPos = [x, y, z];
    if (this.discNode) this.discNode.position.set(x, y, z);
    if (k >= 1) {
      this.discPos = [x, 0.02, z];
      if (this.discNode) this.discNode.position.set(x, 0.02, z);
      this.state = 'landed';
      this.lastEvent = 'land';
      this._sfx('drop', null, 0.5);
    }
  }

  _updateLanded() {
    const d = Math.hypot(this.player.x - this.discPos[0], this.player.z - this.discPos[2]);
    this._nearDisc = d < PICKUP_R;
    if (this._nearDisc && Input.isActionJustPressed('interact')) {
      this.player.x = this.discPos[0];
      this.player.z = this.discPos[2];
      if (this.discNode) this.discNode.visible = false;
      this.state = 'aim';
      this.lastEvent = 'pickup';
    }
  }

  _made() {
    this.basketHits++;
    this.lastEvent = 'basket';
    this.state = 'scored';
    this._scoreT = 0;
    this._shakeT = 0.6;
    this._sfx('basket', 'basket', 0.9);
    const d = this.strokes - this.par;
    const stamp = this.strokes === 1 ? 'HOLE IN ONE!'
      : d <= -2 ? 'EAGLE' : d === -1 ? 'BIRDIE' : d === 0 ? 'PAR' : d === 1 ? 'BOGEY' : d === 2 ? 'DOUBLE BOGEY' : `+${d}`;
    if (this._hud.stamp) { this._hud.stamp.textContent = stamp; this._hud.stamp.hidden = false; }
  }

  _updateScored(dt) {
    this._scoreT += dt;
    const [bx, bz] = HOLE.basket;
    const k = Math.min(1, this._scoreT / 0.35);
    if (this.discNode && k < 1) {
      const s = this.flight?.state ?? { x: this.discPos[0], y: this.discPos[1], z: this.discPos[2] };
      const x = s.x + (bx - s.x) * k;
      const y = s.y + (BASKET.trayY - s.y) * k;
      const z = s.z + (bz - s.z) * k;
      this.discNode.position.set(x, y, z);
      this.discPos = [x, y, z];
    }
    if (this._scoreT > 0.4 && this.discNode) this.discNode.visible = false;
    if (this._scoreT > 1.5) {
      this.state = 'holeDone';
      this._interT = 0;
    }
  }

  _updateHoleDone(dt) {
    this._interT += dt;
    if (this._interT > 1.6) {
      this.state = 'roundOver';
      this.lastEvent = 'round-over';
      if (this._hud.stamp) this._hud.stamp.hidden = true;
      this._sfx('stamp', null, 0.7);
    }
  }

  _replay() {
    this.strokes = 0;
    this.player.x = HOLE.tee[0];
    this.player.z = HOLE.tee[1];
    this.discPos = [HOLE.tee[0], 0.02, HOLE.tee[1]];
    if (this.discNode) this.discNode.visible = false;
    this.flight = null;
    this.charge = 0;
    this.charging = false;
    this.yaw = 0;
    this.pitch = 0;
    this.state = 'aim';
    this.lastEvent = 'replay';
  }

  // ---- camera: first-person at the lie, disc-cam on the flight -------------
  _updateCamera(dt) {
    if (!this.camNode) return;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    let tPos, tLook;
    if (this.state === 'flying' || this.state === 'falling') {
      const s = this.state === 'flying' ? this.flight?.state : null;
      const dp = s ? [s.x, s.y, s.z] : this.discPos;
      const v = s ? [s.vx, s.vy, s.vz] : [0, -1, -0.2];
      const vl = Math.hypot(v[0], v[1], v[2]) || 1;
      tPos = [dp[0] - (v[0] / vl) * 5.5, Math.max(0.6, dp[1] - (v[1] / vl) * 2 + 2.3), dp[2] - (v[2] / vl) * 5.5];
      tLook = [dp[0] + (v[0] / vl) * 2, dp[1] + (v[1] / vl) * 2, dp[2] + (v[2] / vl) * 2];
    } else if (this.state === 'scored') {
      const [bx, bz] = HOLE.basket; // a slow look at the make
      tPos = [bx + 4.2, 2.6, bz + 4.2];
      tLook = [bx, 1.2, bz];
    } else {
      tPos = [this.player.x, EYE, this.player.z];
      tLook = [this.player.x - sy * cp * 10, EYE + sp * 10, this.player.z - cy * cp * 10];
    }
    const k = Math.min(1, dt * CAM_SMOOTH);
    for (let i = 0; i < 3; i++) {
      this._camPos[i] += (tPos[i] - this._camPos[i]) * k;
      this._camLook[i] += (tLook[i] - this._camLook[i]) * k;
    }
    this.camNode.position.set(this._camPos[0], this._camPos[1], this._camPos[2]);
    this.camNode.lookAt(this._camLook[0], this._camLook[1], this._camLook[2]);
  }

  // ---- HUD + diag -----------------------------------------------------------
  _syncHud() {
    const h = this._hud;
    if (h.hole) h.hole.textContent = `HOLE ${this.hole} · PAR ${this.par}`;
    if (h.strokes) h.strokes.textContent = `Strokes: ${this.strokes}`;
    if (h.disc) h.disc.textContent = `${this.disc.toUpperCase()} · torch: ${this.torchOn ? 'on' : 'off'} · [1] driver [2] mid [3] putter`;
    const showPower = this.state === 'aim' && this.charge > 0;
    if (h.power) h.power.hidden = !showPower;
    if (h.powerfill && showPower) h.powerfill.style.width = `${Math.round(this.charge * 100)}%`;
    if (h.prompt) {
      let p = '';
      if (this.state === 'aim') {
        p = this.charging ? 'release to throw'
          : this.locked ? 'hold LEFT MOUSE to charge'
          : 'click to look · hold LEFT MOUSE to throw';
      } else if (this.state === 'landed') {
        p = this._nearDisc ? 'E — pick up disc' : 'WASD — walk to your disc';
      } else if (this.state === 'roundOver') {
        p = `round over — ${this.strokes} strokes (par ${this.par}) — E to play again`;
      }
      h.prompt.textContent = p;
      h.prompt.hidden = !p;
    }
  }

  _syncDiag() {
    const d = window.__nf;
    if (!d) return;
    d.state = this.state;
    d.hole = this.hole;
    d.par = this.par;
    d.strokes = this.strokes;
    d.disc = this.disc;
    d.power = this.charge;
    d.discPos[0] = this.discPos[0];
    d.discPos[1] = this.discPos[1];
    d.discPos[2] = this.discPos[2];
    d.playerPos[0] = this.player.x;
    d.playerPos[1] = EYE;
    d.playerPos[2] = this.player.z;
    d.basketHits = this.basketHits;
    d.treeHits = this.treeHits;
    d.lastEvent = this.lastEvent;
    d.fps = Math.round(this.fps);
    d.rawDt = this._rawDt ?? 0;      // unclamped engine dt (perf diagnosis)
    d.procN = this._procN ?? 0;      // process() call count since boot
    d.locked = this.locked;          // pointer lock active?
    d.throwDown = this._throwDown;   // mid-throw-hold?
    d.throwResolve = this._throwResolve;
    d.diag = `${this.state} · ${this.disc} · charge ${this.charge.toFixed(2)} · strokes ${this.strokes}`;
  }

  // ---- sound: earshot take first, ZzFX blip fallback ------------------------
  _sfx(name, fallback, volume = 1) {
    if (this.audio.play(name, { volume })) return;
    if (fallback) this.tree.playSound(fallback, { volume });
  }

  _sfxAny(names, fallback, volume = 1) {
    if (this.audio.playAny(names, { volume })) return;
    if (fallback) this.tree.playSound(fallback, { volume });
  }
}