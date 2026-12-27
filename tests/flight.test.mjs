// tests/flight.test.mjs — the disc flight model's grammar lane (T1.2).
// Pure-module math, no browser, no engine: the flight model is a plain module
// (games/night-fairway/scripts/flight.js) and every feel invariant that can be
// checked in milliseconds is checked here. The e2e lane never carries this math alone.
//
// Convention (documented in flight.js): throws go down -z; +x is the thrower's
// RIGHT; RHBH fade finishes LEFT (-x); understable turn goes RIGHT (+x) early.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DISCS, simulateThrow, stepFlight, createFlight, treeHit } from '../games/night-fairway/scripts/flight.js';

const NO_WIND = [0, 0, 0];
const FLAT = 0.09; // ~5° up — the flat driver throw

// --- helpers ---------------------------------------------------------------
const dist = (land) => Math.hypot(land.x, land.z);
const atFrac = (path, frac) => path[Math.min(path.length - 1, Math.floor(path.length * frac))];

// --- disc table ------------------------------------------------------------
test('disc table: three discs with distinct, ordered personalities', () => {
  assert.deepEqual(Object.keys(DISCS).sort(), ['driver', 'midrange', 'putter']);
  assert.ok(DISCS.driver.speed > DISCS.midrange.speed && DISCS.midrange.speed > DISCS.putter.speed);
  // driver = the gamble: hard late fade, neutral early turn
  assert.ok(DISCS.driver.fade >= 2 && DISCS.driver.turn >= -0.5);
  // midrange = the workhorse: a little early turn, mild finish
  assert.ok(DISCS.midrange.turn <= -0.5 && DISCS.midrange.fade <= 1.5);
  // putter = the safe play: stable both ends
  assert.ok(Math.abs(DISCS.putter.turn) <= 0.5 && DISCS.putter.fade <= 1);
});

// --- basic flight health ----------------------------------------------------
test('every disc: full-power flat throw is finite, lands, and bounded in time', () => {
  for (const id of Object.keys(DISCS)) {
    const f = simulateThrow({ disc: DISCS[id], power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
    assert.ok(f.path.length > 10, `${id}: path too short`);
    for (const p of f.path) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${id}: NaN in path`);
      assert.ok(p.y >= -0.01, `${id}: path dips below ground`);
    }
    assert.ok(f.flightTime > 0.3 && f.flightTime < 10, `${id}: flightTime ${f.flightTime} out of band`);
    assert.ok(Math.abs(f.land.y) < 0.01, `${id}: landing not at ground`);
  }
});

test('distance ordering: driver > midrange > putter at full power', () => {
  const d = Object.keys(DISCS).map((id) => ({ id, d: dist(simulateThrow({ disc: DISCS[id], power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND }).land) }));
  const byId = Object.fromEntries(d.map((r) => [r.id, r.d]));
  assert.ok(byId.driver > byId.midrange * 1.5, `driver ${byId.driver} vs midrange ${byId.midrange}`);
  assert.ok(byId.midrange > byId.putter * 1.5, `midrange ${byId.midrange} vs putter ${byId.putter}`);
});

test('distance bands: putter 20–60 m, driver 80–180 m at full power', () => {
  const putter = dist(simulateThrow({ disc: DISCS.putter, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND }).land);
  const driver = dist(simulateThrow({ disc: DISCS.driver, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND }).land);
  assert.ok(putter >= 20 && putter <= 60, `putter ${putter} m`);
  assert.ok(driver >= 80 && driver <= 180, `driver ${driver} m`);
});

test('charge is monotonic: more power never throws shorter (per disc)', () => {
  for (const id of Object.keys(DISCS)) {
    let prev = -1;
    for (const power of [0.2, 0.4, 0.6, 0.8, 1.0]) {
      const d = dist(simulateThrow({ disc: DISCS[id], power, pitch: FLAT, yaw: 0, wind: NO_WIND }).land);
      assert.ok(d >= prev - 0.01, `${id}: distance inverted at power ${power} (${d} < ${prev})`);
      prev = d;
    }
  }
});

test('charge floor: minimum toss still travels a few metres', () => {
  const d = dist(simulateThrow({ disc: DISCS.putter, power: 0.05, pitch: FLAT, yaw: 0, wind: NO_WIND }).land);
  assert.ok(d > 2 && d < 25, `min toss ${d} m`);
});

// --- fade / turn personalities ---------------------------------------------
test('driver fades LEFT late: straight-ish early, measurable left finish, no wind', () => {
  const f = simulateThrow({ disc: DISCS.driver, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
  const mid = atFrac(f.path, 0.5);
  const end = f.land;
  assert.ok(mid.x > -1.5, `driver too left early: x=${mid.x}`);
  assert.ok(end.x < -1.5, `driver finish not left enough: x=${end.x}`);
  assert.ok(end.x < mid.x - 1, 'driver late curve missing');
});

test('midrange turns RIGHT early (understable workhorse)', () => {
  const f = simulateThrow({ disc: DISCS.midrange, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
  const early = atFrac(f.path, 0.3);
  assert.ok(early.x > 0.5, `midrange early turn missing: x=${early.x}`);
});

test('putter goes where you point: |x| stays small all flight', () => {
  const f = simulateThrow({ disc: DISCS.putter, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
  for (const p of f.path) assert.ok(Math.abs(p.x) < 2.5, `putter drifts: x=${p.x}`);
});

// --- wind --------------------------------------------------------------------
test('headwind shortens the driver; crosswind pushes the landing right', () => {
  const still = dist(simulateThrow({ disc: DISCS.driver, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND }).land);
  const head = simulateThrow({ disc: DISCS.driver, power: 1, pitch: FLAT, yaw: 0, wind: [0, 0, 8] }); // +z = into the thrower's face
  const cross = simulateThrow({ disc: DISCS.driver, power: 1, pitch: FLAT, yaw: 0, wind: [8, 0, 0] }); // +x = right
  assert.ok(dist(head.land) < still - 5, `headwind ${dist(head.land)} vs still ${still}`);
  assert.ok(cross.land.x > 3, `crosswind push missing: x=${cross.land.x}`);
});

// --- glide / pitch / yaw ------------------------------------------------------
test('glide floats: driver stays aloft longer than putter and peaks under 30 m', () => {
  const drv = simulateThrow({ disc: DISCS.driver, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
  const put = simulateThrow({ disc: DISCS.putter, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
  assert.ok(drv.flightTime > put.flightTime, `driver ${drv.flightTime}s vs putter ${put.flightTime}s`);
  assert.ok(drv.maxH < 30, `driver peaks at ${drv.maxH} m`);
});

test('pitch: a 30° lob peaks higher than a 5° flat throw (same disc)', () => {
  const flat = simulateThrow({ disc: DISCS.driver, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
  const lob = simulateThrow({ disc: DISCS.driver, power: 1, pitch: 0.52, yaw: 0, wind: NO_WIND });
  assert.ok(lob.maxH > flat.maxH + 2, `lob ${lob.maxH} vs flat ${flat.maxH}`);
});

test('yaw aims: a right yaw lands right, roughly proportional', () => {
  const f = simulateThrow({ disc: DISCS.driver, power: 1, pitch: FLAT, yaw: 0.35, wind: NO_WIND });
  assert.ok(f.land.x > 5, `yaw right missing: x=${f.land.x}`);
});

// --- determinism + stepping API ----------------------------------------------
test('simulateThrow is deterministic: same inputs, identical path', () => {
  const a = simulateThrow({ disc: DISCS.midrange, power: 0.7, pitch: 0.2, yaw: -0.1, wind: [2, 0, -1] });
  const b = simulateThrow({ disc: DISCS.midrange, power: 0.7, pitch: 0.2, yaw: -0.1, wind: [2, 0, -1] });
  assert.equal(JSON.stringify(a.path), JSON.stringify(b.path));
});

test('createFlight/stepFlight: incremental stepping matches simulateThrow landing', () => {
  const opts = { disc: DISCS.midrange, power: 0.8, pitch: 0.15, yaw: 0, wind: [1, 0, 0] };
  const f = createFlight(opts);
  let guard = 0;
  while (!f.landed && guard++ < 4000) stepFlight(f, 1 / 120, [1, 0, 0]);
  assert.ok(f.landed, 'flight never landed');
  const ref = simulateThrow(opts);
  assert.ok(Math.abs(f.land.x - ref.land.x) < 0.5 && Math.abs(f.land.z - ref.land.z) < 0.5,
    `step mismatch: (${f.land.x},${f.land.z}) vs (${ref.land.x},${ref.land.z})`);
});

test('stepFlight stops cleanly once landed (no ghost flight)', () => {
  const f = createFlight({ disc: DISCS.putter, power: 0.5, pitch: FLAT, yaw: 0, wind: NO_WIND });
  let guard = 0;
  while (!f.landed && guard++ < 4000) stepFlight(f, 1 / 120, NO_WIND);
  const before = { ...f.state };
  stepFlight(f, 1 / 120, NO_WIND);
  assert.deepEqual(f.state, before, 'landed flight kept integrating');
});

// --- tree collision (T1.2) --------------------------------------------------
// putter at full power flies ~23 m dead straight down -z; trees sit inside that lane.
const TRUNK = { x: 0, z: -18, radius: 0.6, height: 8 };

test('treeHit: a flat throw down the fairway pierces a tree straight ahead', () => {
  const { path } = simulateThrow({ disc: DISCS.putter, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
  const hit = treeHit(path, [TRUNK]);
  assert.ok(hit, 'tree directly in the path was not hit');
  assert.ok(Math.abs(hit.x - TRUNK.x) <= TRUNK.radius + 0.01, 'hit x off the trunk');
  assert.ok(hit.y >= 0 && hit.y <= TRUNK.height, `hit y ${hit.y} outside the trunk`);
  assert.ok(hit.t > 0 && hit.t < 3, 'hit time outside the flight');
});

test('treeHit: a lob that clears the canopy passes over the tree', () => {
  const { path } = simulateThrow({ disc: DISCS.driver, power: 1, pitch: 0.52, yaw: 0, wind: NO_WIND });
  // find where the lob crosses z = -30 and prove it is genuinely above an 8 m trunk there
  let at = null;
  for (let i = 1; i < path.length; i++) {
    if (path[i - 1].z >= -30 && path[i].z <= -30) { at = path[i]; break; }
  }
  assert.ok(at, 'lob never reached z=-30');
  assert.ok(at.y > 8, `lob was only ${at.y} m up at z=-30 — not a flyover`);
  assert.equal(treeHit(path, [{ x: at.x, z: -30, radius: 0.6, height: 8 }]), null,
    'a trunk under the flyover registered a hit anyway');
});

test('treeHit: a tree off to the side is never hit', () => {
  const { path } = simulateThrow({ disc: DISCS.putter, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
  const side = { x: 25, z: -18, radius: 1, height: 8 };
  assert.equal(treeHit(path, [side]), null);
});

test('treeHit: earliest tree along the path wins', () => {
  const { path } = simulateThrow({ disc: DISCS.putter, power: 1, pitch: FLAT, yaw: 0, wind: NO_WIND });
  const near = { x: 0, z: -10, radius: 0.6, height: 8 };
  const far = { x: 0, z: -18, radius: 0.6, height: 8 };
  const hit = treeHit(path, [far, near]); // order in the array must not matter
  assert.equal(hit.tree, near, 'the farther tree was reported first');
  assert.ok(Math.abs(hit.z - near.z) < 1.5, 'hit not at the near tree');
});

test('origin: a throw from an offset lie starts there and lands offset by the same amount', () => {
  const f = createFlight({ disc: DISCS.midrange, power: 0.8, pitch: FLAT, yaw: 0, wind: NO_WIND, origin: [12, 1.5, -30] });
  assert.equal(f.state.x, 12); assert.equal(f.state.y, 1.5); assert.equal(f.state.z, -30);
  const base = simulateThrow({ disc: DISCS.midrange, power: 0.8, pitch: FLAT, yaw: 0, wind: NO_WIND });
  // same lie height (TEE_HEIGHT), so the trajectory is a pure translation of the origin throw
  const from = simulateThrow({ disc: DISCS.midrange, power: 0.8, pitch: FLAT, yaw: 0, wind: NO_WIND, origin: [12, 1.5, -30] });
  assert.ok(Math.abs((from.land.x - base.land.x) - 12) < 0.01, 'landing x not shifted by origin');
  assert.ok(Math.abs((from.land.z - base.land.z) + 30) < 0.01, 'landing z not shifted by origin');
});