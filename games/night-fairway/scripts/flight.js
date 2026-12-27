// scripts/flight.js — the disc flight model (T1.2). Pure math: no engine, no THREE, no DOM —
// the grammar lane (tests/flight.test.mjs) proves every feel invariant in milliseconds, and the
// scene layer only renders what this module decides.
//
// CONVENTION
//   Throws travel down -z. +x is the thrower's RIGHT, +y up. Right-handed backhand (RHBH):
//   fade finishes LEFT (-x); an understable disc TURNS RIGHT (+x) while it is still fast.
//   Wind is a world vector [wx, wy, wz] in m/s; +z wind is a headwind (into the thrower).
//
// MODEL (semi-implicit Euler, 4 substeps per call — stable at 1/120 and 1/60 alike)
//   Per step, on the air-relative velocity vrel = v - wind:
//     drag   = -CD · s · vrel            (quadratic in speed, opposing airflow)
//     lift   ≈ 0.95 g at launch for every disc — spin-stabilized discs are not fixed-wing
//     airfoils: lift is normalized to the disc's OWN launch speed, so it rides spin decay
//     and the wind band below, then hands the flight over to fade. That handover IS
//     disc golf: fast = turnable, slow = fadable.
//       speedTerm = clamp(s/s0, 0.85, 1.15)      the wind band the disc tolerates
//       stall     = (1.15·s0/s)³ when s > 1.15·s0  — a headwind stalls the disc over,
//                  it balloons-and-climbs forever; stall makes headwinds shorten holes
//       lift = G · 1.05 · (glide/5)^0.6 · spin · speedTerm^1.5 · stall   (capped 1.3 g)
//       direction: the component of world-up perpendicular to vrel (degenerate → up)
//   turn   = -turn · KT · high-speed-window²   (curvature right, RHBH understable; above 95% of launch speed)
//   fade   = -fade · KF · lateness             (curvature left; linear ramp below 88% of launch speed)
//            turn/fade REDIRECT the velocity vector (ω = a/v) — they never add energy, so a
//            curve cannot feed itself; drag/lift/gravity are the only forces that change speed.
//   gravity = -9.81 y
//   wind carry = the disc weathervanes with the breeze: while airborne it drifts at
//   WIND_CARRY × wind (position-level, arcade coupling — the readable part of wind).
//   The aerodynamic terms above still fight back (a fading driver resists a crosswind),
//   so wind reads as a real line-bending force in every direction, tailwind included.
//
// DISC TABLE — Innova-style ratings, retuned for game feel (see DESIGN.md):
//   speed  4–12   launch velocity scale (putter → driver)
//   glide  1–7    lift efficiency (how long it floats)
//   turn  -2…+1   high-speed bias: negative = understable = turns right early (RHBH)
//   fade   0…+4   late bias: positive = finishes left (RHBH), harder = later gamble
export const G = 9.81;
export const TEE_HEIGHT = 1.5; // release height, metres
const LIFT_BASE = 1.05 * G;    // launch lift for a glide-5 disc ≈ 1.05 g (glide holds it level)
const LIFT_CAP = 1.3 * G;      // stall ceiling — belt-and-braces under the stall falloff
const SPEED_FLOOR = 0.85;      // wind band the lift term tolerates (tailwind side)
const SPEED_CAP = 1.05;        // wind band the lift term tolerates (headwind side)
const KF = 8.0;                // fade strength (linear ramp)
const KT = 6.0;                // turn strength — a narrow early window, hard kick, then straight
const SPIN_DECAY = 0.06;       // spin lost per second
const FADE_SPEED = 0.88;       // fade begins below 88% of launch speed (only fast discs get there)
const TURN_SPEED = 0.95;       // turn window opens above 95% of launch speed — the first seconds
const MAX_TIME = 10;           // safety cap (seconds)
const SUBSTEPS = 4;
const WIND_CARRY = 0.35;       // airborne weathervane coupling: drift = WIND_CARRY × wind

export const DISCS = {
  driver:   { speed: 12, glide: 5, turn: 0,   fade: 3 },   // the gamble: far, flat-ish, hard left finish
  midrange: { speed: 7,  glide: 4, turn: -1,  fade: 1 },   // the workhorse: turns over early, mild finish
  putter:   { speed: 4,  glide: 3, turn: 0,   fade: 0.5 }, // the safe play: goes where you point
};

const launchSpeed = (disc, power) => (7 + disc.speed * 1.9) * (0.35 + 0.65 * Math.min(1, Math.max(0, power)));
const dragCoeff = (disc) => 0.0022 + disc.speed * 0.00008;

/** Create a flight state at the tee. `opts`: { disc, power, pitch, yaw, wind, origin } —
 *  angles in radians, wind m/s; `origin` is the release point [x, y, z] (default: the world
 *  tee at TEE_HEIGHT) so throws from any lie on the course start where the disc actually is. */
export function createFlight(opts) {
  const { disc, power = 1, pitch = 0, yaw = 0 } = opts;
  const v0 = launchSpeed(disc, power);
  const cp = Math.cos(pitch);
  const origin = opts.origin || [0, TEE_HEIGHT, 0];
  return {
    disc,
    wind: opts.wind || [0, 0, 0],
    s0: v0,
    cd: dragCoeff(disc),
    state: {
      x: origin[0], y: origin[1], z: origin[2],
      vx: v0 * Math.sin(yaw) * cp,
      vy: v0 * Math.sin(pitch),
      vz: -v0 * Math.cos(yaw) * cp,
      spin: 1,
      t: 0,
    },
    path: [],
    maxH: origin[1],
    landed: false,
    land: null,
    flightTime: 0,
  };
}

/** Advance one flight by `dt` seconds against `wind` ([wx,wy,wz] m/s). Idempotent once landed. */
export function stepFlight(f, dt, wind) {
  if (f.landed) return f;
  const w = wind || f.wind;
  const h = dt / SUBSTEPS;
  for (let i = 0; i < SUBSTEPS && !f.landed; i++) {
    const s = f.state;
    const rvx = s.vx - w[0], rvy = s.vy - w[1], rvz = s.vz - w[2];
    const sp = Math.hypot(rvx, rvy, rvz) || 1e-9;

    // drag — opposes the airflow, quadratic in airspeed
    let ax = -f.cd * sp * rvx;
    let ay = -f.cd * sp * rvy - G;
    let az = -f.cd * sp * rvz;

    // lift — along up's component perpendicular to the airflow (degenerate: straight up → up)
    const inv = 1 / sp;
    const dot = rvy * inv; // up·v̂
    let lx = -dot * rvx * inv, ly = 1 - dot * dot, lz = -dot * rvz * inv;
    const ll = Math.hypot(lx, ly, lz);
    if (ll < 1e-6) { lx = 0; ly = 1; lz = 0; } else { lx /= ll; ly /= ll; lz /= ll; }
    const ratio = sp / f.s0;
    const speedTerm = Math.min(Math.max(ratio, SPEED_FLOOR), SPEED_CAP);
    const stall = ratio > SPEED_CAP ? Math.pow(SPEED_CAP / ratio, 4) : 1;
    const glideF = Math.pow(f.disc.glide / 5, 0.6);
    const lift = Math.min(LIFT_BASE * glideF * s.spin * Math.pow(speedTerm, 1.5) * stall, LIFT_CAP);
    ax += lift * lx; ay += lift * ly; az += lift * lz;

    // turn — high-speed window only (the disc must be fast to turn over); k clamped:
    // above launch speed the turn does not get stronger (wind must not over-curve it)
    const speedFrac = sp / f.s0;
    let latAccel = 0; // rightward lateral acceleration (RHBH: turn right early, fade left late)
    if (speedFrac > TURN_SPEED) {
      const k = Math.min(1, (speedFrac - TURN_SPEED) / (1 - TURN_SPEED));
      latAccel += -f.disc.turn * KT * k * k;
    }
    // fade — grows as the disc slows (the late left, RHBH); linear ramp
    const lateness = Math.max(0, 1 - speedFrac / FADE_SPEED);
    latAccel -= f.disc.fade * KF * lateness;

    // semi-implicit Euler
    const px = s.x, py = s.y, pz = s.z;
    s.vx += ax * h; s.vy += ay * h; s.vz += az * h;
    // turn/fade CURVE the path: they redirect velocity (ω = a/v), they never add energy.
    // A pure lateral force would feed its own speed back into the high-speed window and
    // run away exponentially — rotation keeps the flight bounded and the curve honest.
    if (latAccel !== 0) {
      const vH = Math.hypot(s.vx, s.vz);
      if (vH > 1e-6) {
        const phi = (latAccel / vH) * h;
        const c = Math.cos(phi), sn = Math.sin(phi);
        const nvx = s.vx * c - s.vz * sn;
        const nvz = s.vx * sn + s.vz * c;
        s.vx = nvx; s.vz = nvz;
      }
    }
    s.x += (s.vx + w[0] * WIND_CARRY) * h;
    s.y += (s.vy + w[1] * WIND_CARRY) * h;
    s.z += (s.vz + w[2] * WIND_CARRY) * h;
    s.spin = Math.max(0, s.spin - SPIN_DECAY * h);
    s.t += h;
    if (s.y > f.maxH) f.maxH = s.y;

    // ground crossing — interpolate the exact landing point; the path never dips below ground
    if (s.y <= 0 && s.vy < 0) {
      const a = py / (py - s.y || 1e-9);
      f.land = { x: px + (s.x - px) * a, y: 0, z: pz + (s.z - pz) * a, t: s.t - h + h * a };
      f.flightTime = f.land.t;
      s.x = f.land.x; s.y = 0; s.z = f.land.z;
      f.path.push({ t: f.land.t, x: f.land.x, y: 0, z: f.land.z });
      f.landed = true;
    } else if (s.t >= MAX_TIME) {
      f.land = { x: s.x, y: s.y, z: s.z, t: s.t };
      f.flightTime = s.t;
      f.path.push({ t: s.t, x: s.x, y: s.y, z: s.z });
      f.landed = true;
    } else {
      f.path.push({ t: s.t, x: s.x, y: s.y, z: s.z });
    }
  }
  return f;
}

/** Full deterministic flight: tee → landing. Returns { path, land, maxH, flightTime }. */
export function simulateThrow(opts) {
  const f = createFlight(opts);
  const wind = opts.wind || [0, 0, 0];
  let guard = 0;
  while (!f.landed && guard++ < MAX_TIME * 240) stepFlight(f, 1 / 120, wind);
  return { path: f.path, land: f.land, maxH: f.maxH, flightTime: f.flightTime };
}

/**
 * Tree check (T1.2): does a flight path pierce any tree cylinder? Pure — scans path
 * segments in the x-z plane against { x, z, radius, height } trunks. Returns the earliest
 * hit { x, y, z, t, tree } (the disc's position at closest approach, below the canopy)
 * or null. The scene layer owns what happens next (drop, thunk, stroke).
 */
export function treeHit(path, trees) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    for (const t of trees) {
      // skip segments that stay above the canopy
      if (a.y > t.height && b.y > t.height) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const len2 = dx * dx + dz * dz;
      let u = len2 > 1e-12 ? ((t.x - a.x) * dx + (t.z - a.z) * dz) / len2 : 0;
      u = Math.max(0, Math.min(1, u));
      const px = a.x + dx * u, pz = a.z + dz * u;
      const dist = Math.hypot(t.x - px, t.z - pz);
      if (dist > t.radius) continue;
      const py = a.y + (b.y - a.y) * u;
      if (py > t.height) continue; // clipped the canopy edge from above — not a trunk hit
      const tt = a.t + (b.t - a.t) * u;
      return { x: px, y: py, z: pz, t: tt, tree: t };
    }
  }
  return null;
}