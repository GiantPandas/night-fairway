/**
 * End-to-end gate for Night Fairway: one headless tab against the real game (single-player).
 *
 * PHASES (NIGHT_FAIRWAY_E2E_PHASE=boot|full, default full):
 *   boot — the game must load clean TODAY against the scaffold tree:
 *          zero unfiltered console/page errors, a non-zero <canvas>, window.__nf exists and is
 *          JSON-serializable (no circular refs), and __nf.state is a contract state.
 *   full — boots clean (same checks as a leg), then drives the real throw loop with playwright
 *          input: charge+throw (mouse hold/release), walk+pickup (test-hook teleport + KeyE),
 *          basket wiring (teleport in front of the basket, putter, basketHits >= 1), tree wiring
 *          (yaw ~35° left at the tree at (-8,-15), treeHits >= 1 through 'falling'), and score
 *          integrity + replay (strokes/hole/par recorded; KeyE returns to 'aim' at the tee).
 *          Legs whose prerequisites are missing (loop not landed, no window.__nfTest, prior leg
 *          failed) report SKIP honestly — the full phase is expected RED until the throw loop
 *          (scripts/night_fairway.js rewrite) lands. Never fake green.
 *
 * How to run:
 *   npm run test:e2e                                  # full phase (default)
 *   NIGHT_FAIRWAY_E2E_PHASE=boot npm run test:e2e    # boot phase only
 *   E2E_BASE=https://… npm run test:e2e              # test an already-served site instead
 *
 * Runs through the in-tree engine (DRAUM_DIR, default engine/) for its server + playwright.
 * Exit 0 only if every leg in the selected phase passes. Machine-readable verdict lands in
 * scripts/e2e-night-fairway-result.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const draumDir = process.env.DRAUM_DIR ?? path.join(root, 'engine');
const phase = process.env.NIGHT_FAIRWAY_E2E_PHASE ?? 'full';
if (!['boot', 'full'].includes(phase)) {
  console.error(`NIGHT_FAIRWAY_E2E_PHASE must be 'boot' or 'full' (got '${phase}')`);
  process.exit(2);
}
const NOISE = /THREE\.WebGLRenderer|GPU stall|GroupMarkerNotSet|Automatic fallback to software WebGL|\[\.WebGL-|^Failed to load resource: /;

// Course facts (games/night-fairway/scenes/main.scene.js) — the legs place against these.
const TEE = [0, 2];
const BASKET = [0, -60];
// Leg-4 stance: the tree at (-8,-15) sits 25.2° left of the tee at 18.8m — beyond the putter's
// ~13m full-charge range, and not at 35°. From (-4,-9.3) the trunk is dead ahead at 35.0° left,
// 7.0m out — well inside putter range. (Tree/trunk data: games/night-fairway/scripts/course.js.)
const TREE_STAND = [-4, -9.3];
const STATES = new Set(['aim', 'flying', 'falling', 'landed', 'scored', 'holeDone', 'roundOver']);
// 'scaffold' is the phase-0 stub state (scripts/night_fairway.js today) — accepted by the boot
// leg so the gate is green against the pre-loop tree; the full phase never accepts it.
const BOOT_STATES = new Set([...STATES, 'scaffold']);

// Windows absolute paths are not importable as-is: every dynamic import needs a file:// URL
const { chromium } = await import(pathToFileURL(path.join(draumDir, 'node_modules', 'playwright', 'index.mjs')).href);
const { startServer } = await import(pathToFileURL(path.join(draumDir, 'src', 'node', 'server.ts')).href);

// E2E_BASE points the run at an already-served site (static Pages build) instead of booting one
const baseUrl = process.env.E2E_BASE ?? null;
const server = baseUrl ? null : await startServer({ root: path.join(root, 'games', 'night-fairway') });
const origin = baseUrl ?? server.url;

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
log(baseUrl ? `testing the served site at ${origin}` : `game server up at ${origin}`);
log(`phase: ${phase}`);

const browser = await chromium.launch({
  headless: true,
  args: [
    '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  ],
});

function watch(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    errors.push(`console: ${m.text()}`);
  });
  return errors;
}

// In-page state-transition log: every observed state change is recorded at the moment it happens.
// Node-side polling (and even a setInterval sampler) can miss short-lived states ('falling',
// 'roundOver') when swiftshader frame pacing stalls the main thread, so instead of polling we
// intercept writes to __nf.state with a property setter — the game mutates a persistent diag
// object, so every transition is captured exactly once, at write time. A slow interval poll
// remains as a backstop (e.g. if the parent swaps the whole object in a way we re-attach to).
const NF_LOG = () => {
  window.__nfLog = [];
  let target = null;
  let last = null;
  const record = (s) => { if (s && s !== last) { window.__nfLog.push({ t: performance.now(), s }); last = s; } };
  const attach = (obj) => {
    if (!obj || obj === target) return;
    target = obj;
    let v;
    try {
      v = obj.state;
      Object.defineProperty(obj, 'state', {
        get() { return v; },
        set(nv) { v = nv; record(nv); },
        enumerable: true,
        configurable: true,
      });
    } catch { v = obj.state; } // exotic object (frozen/proxied) — fall back to polling below
    record(v);
  };
  try {
    Object.defineProperty(window, '__nf', {
      get() { return target; },
      set(obj) { attach(obj); },
      configurable: true,
    });
  } catch { /* already a plain property — polling below still works */ }
  setInterval(() => attach(window.__nf), 250); // re-attach if the game recreates the object
  setInterval(() => record(window.__nf?.state), 50); // backstop poll
};

// Headless synthetic mouse input under pointer lock emits phantom movementX/Y deltas (viewport-sized
// jumps, measured ±640/±360 here) that corrupt the game's mouse-look and every throw's aim. The
// game's contract explicitly tolerates NO lock (yaw stays 0 = facing -z = down the fairway), so the
// harness stubs requestPointerLock to a no-op: the canvas click still exercises the lock-attempt
// path (handler runs, nothing breaks), and synthetic mouse input stays aim-clean. An environment
// shim, not a game hack — same category as rounds3d's synth mic.
const NO_POINTER_LOCK = () => { Element.prototype.requestPointerLock = function () {}; };

const readDiag = (page) => page.evaluate(() => {
  const d = window.__nf ?? {};
  return {
    state: d.state, hole: d.hole, par: d.par, strokes: d.strokes, disc: d.disc, power: d.power,
    discPos: d.discPos ?? null, playerPos: d.playerPos ?? null,
    basketHits: d.basketHits ?? 0, treeHits: d.treeHits ?? 0,
    lastEvent: d.lastEvent ?? null, fps: d.fps ?? null,
    diag: typeof d.diag === 'string' ? d.diag.slice(0, 160) : d.diag,
  };
});

const hasTestHook = (page) => page.evaluate(() => !!window.__nfTest?.teleport && !!window.__nfTest.setYaw);
const nfLog = (page) => page.evaluate(() => window.__nfLog ?? []);

// Charge+release against the REAL input path. The game measures the hold from DOM event
// timestamps, and a busy main thread (pointer lock, audio boot, first frames) delays those
// handlers — a wall-clock hold can compress into a sub-MIN_THROW "click" or a weaker throw
// than intended. So instead of trusting wall-clock time, press and WAIT until the page's own
// charge (__nf.power = hold/CHARGE_TIME, capped at 1) reaches the target, then release:
// the throw's strength is whatever the game measured, guaranteed. targetPower 1 = full charge.
async function chargeThrow(pg, targetPower, label) {
  await pg.mouse.down();
  try {
    await pg.waitForFunction((t) => (window.__nf?.power ?? 0) >= t, targetPower, { timeout: 8000, polling: 25 });
  } catch {
    await pg.mouse.up().catch(() => {});
    const stuck = await readDiag(pg);
    throw new Error(`${label}: charge never reached ${targetPower} (stuck at ${stuck.power?.toFixed?.(2) ?? '?'}, state '${stuck.state}')`);
  }
  await pg.mouse.up();
  // the release is processed on the next frame; the throw must register (state leaves 'aim')
  try {
    await pg.waitForFunction(() => window.__nf?.state !== 'aim' || window.__nf?.lastEvent === 'throw', { timeout: 2500, polling: 50 });
  } catch { /* fall through: report below */ }
  const d = await readDiag(pg);
  if (d.state === 'aim' && d.lastEvent !== 'throw') {
    throw new Error(`${label}: release never produced a throw (lastEvent '${d.lastEvent}')`);
  }
  return d;
}

async function waitNf(page, fn, timeout, what) {
  try {
    await page.waitForFunction(fn, { timeout, polling: 100 });
  } catch {
    throw new Error(`timeout after ${timeout}ms waiting for ${what}`);
  }
}

class Skip extends Error {} // prerequisite missing → leg reports SKIP, not FAIL
const skip = (why) => { const e = new Skip(why); e.skip = true; return e; };

// The legs: each returns a detail string on pass, throws on fail, throws Skip(...) when the
// prerequisite (loop landed, test hooks, prior leg) is not there yet.
const legs = [];
async function leg(name, fn) {
  const t0 = Date.now();
  log(`leg start: ${name}`);
  try {
    const detail = (await fn()) ?? 'ok';
    legs.push({ name, status: 'pass', detail });
    log(`PASS ${name} (${Date.now() - t0}ms) — ${detail}`);
  } catch (e) {
    const status = e?.skip ? 'skip' : 'fail';
    const detail = String(e?.message ?? e).slice(0, 400);
    legs.push({ name, status, detail });
    log(`${status.toUpperCase()} ${name} (${Date.now() - t0}ms) — ${detail}`);
  }
}

const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(NF_LOG);
await page.addInitScript(NO_POINTER_LOCK);
const errors = watch(page);

try {
  await page.goto(`${origin}/play.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.draumReady !== undefined, { timeout: 60000 });
  const boot = await page.evaluate(() => window.draumReady);
  if (!boot?.ok) throw new Error(`page did not boot: ${JSON.stringify(boot?.error ?? boot).slice(0, 400)}`);
  log('page booted (draumReady ok)');

  // ---- shared boot checks (a leg in 'full', inline in 'boot') ----
  const bootChecks = async () => {
    // canvas: exists, non-zero size
    const cv = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      return c ? { w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight } : null;
    });
    if (!cv || (cv.w === 0 && cv.cw === 0) || (cv.h === 0 && cv.ch === 0)) {
      throw new Error(`no non-zero <canvas> (got ${JSON.stringify(cv)})`);
    }
    // __nf: exists, JSON-serializable (round-trips; a circular ref would throw)
    await page.waitForFunction(() => window.__nf !== undefined, { timeout: 20000 });
    const ser = await page.evaluate(() => {
      try {
        const s = JSON.stringify(window.__nf);
        if (typeof s !== 'string') throw new Error('stringify returned non-string');
        JSON.parse(s);
        return { ok: true, state: window.__nf?.state, len: s.length };
      } catch (e) { return { ok: false, err: String(e?.message ?? e) }; }
    });
    if (!ser.ok) throw new Error(`window.__nf is not JSON-serializable: ${ser.err}`);
    const valid = phase === 'boot' ? BOOT_STATES : STATES;
    if (!valid.has(ser.state)) throw new Error(`__nf.state '${ser.state}' is not a contract state (${[...valid].join('|')})`);
    return `canvas ${cv.w}x${cv.h}, __nf serializable (${ser.len}B), state '${ser.state}'`;
  };

  if (phase === 'boot') {
    await leg('boot: clean load + canvas + __nf contract', bootChecks);
  } else {
    await leg('boot: clean load + canvas + __nf contract', bootChecks);

    // ---- leg 1: charge + throw (REAL mouse input only) ----
    await leg('leg 1: charge + throw (mouse hold/release → flying → landed)', async () => {
      if (!STATES.has((await readDiag(page)).state)) throw skip('game state is not a contract state (throw loop not landed?)');
      // attempt pointer lock on the canvas; headless may refuse — the game must tolerate no-lock
      const box = await page.evaluate(() => {
        const c = document.querySelector('canvas');
        const r = c.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      await page.mouse.click(box.x, box.y);
      await sleep(400);
      const before = await readDiag(page);
      if (before.state !== 'aim') throw skip(`state '${before.state}' at throw time, expected 'aim'`);
      // ~450ms of hold ≈ power 0.41 (CHARGE_TIME 1.1s); charge until the page confirms that much
      await chargeThrow(page, 0.4, 'leg 1');
      await waitNf(page, () => (window.__nfLog ?? []).some((e) => e.s === 'flying'), 4000, "state 'flying' (observed in-page log)");
      await sleep(250);
      const mid = await readDiag(page);
      await waitNf(page, () => window.__nf?.state === 'landed', 8000, "state 'landed'");
      const after = await readDiag(page);
      if (!Array.isArray(after.discPos) || after.discPos.length !== 3) throw new Error(`landed discPos is not [x,y,z]: ${JSON.stringify(after.discPos)}`);
      const moved = Math.hypot(after.discPos[0] - (before.discPos?.[0] ?? 0), after.discPos[2] - (before.discPos?.[2] ?? 0));
      if (Math.abs(after.discPos[1]) > 0.35) throw new Error(`disc did not land on the ground: discPos=${JSON.stringify(after.discPos)}`);
      if (moved < 0.5) throw new Error(`disc never moved (landed ${moved.toFixed(2)}m from start ${JSON.stringify(after.discPos)}); mid-flight ${JSON.stringify(mid.discPos)}`);
      return `flying observed, disc moved ${moved.toFixed(1)}m, landed at y=${after.discPos[1].toFixed(2)}`;
    });

    // ---- leg 2: walk + pickup (test-hook teleport + real KeyE) ----
    await leg('leg 2: walk to landed disc + KeyE pickup → aim, strokes 1', async () => {
      const d0 = await readDiag(page);
      if (d0.state !== 'landed') throw skip(`state '${d0.state}', expected 'landed' from leg 1`);
      if (!(await hasTestHook(page))) throw skip('window.__nfTest {teleport,setYaw} missing (test hooks not landed)');
      if (!Array.isArray(d0.discPos)) throw new Error(`no discPos in diag while landed: ${JSON.stringify(d0.discPos)}`);
      await page.evaluate(([x, z]) => window.__nfTest.teleport(x, z), [d0.discPos[0], d0.discPos[2] + 0.8]);
      await sleep(300);
      await page.keyboard.press('KeyE');
      await waitNf(page, () => window.__nf?.state === 'aim' && window.__nf?.strokes === 1, 6000, "state 'aim' with strokes === 1");
      const d = await readDiag(page);
      return `picked up; state 'aim', strokes=${d.strokes}, lastEvent='${d.lastEvent}'`;
    });

    // helper: get back to a throwable 'aim' state. Contract: KeyE replays only from 'roundOver';
    // 'scored'→'holeDone'→'roundOver' are timed juice transitions, so wait them out first.
    const ensureAim = async () => {
      let d = await readDiag(page);
      if (d.state === 'aim') return d;
      if (['flying', 'falling'].includes(d.state)) {
        // disc is still in the air / dropping to the ground — let it settle, then pick up
        await waitNf(page, () => ['landed', 'aim'].includes(window.__nf?.state), 10000, "state 'landed' (disc settling)");
        d = await readDiag(page);
        if (d.state === 'aim') return d;
      }
      if (['scored', 'holeDone'].includes(d.state)) {
        await waitNf(page, () => window.__nf?.state === 'roundOver', 10000, "state 'roundOver' (juice transitions)");
        d = await readDiag(page);
      }
      if (d.state === 'roundOver') {
        await page.keyboard.press('KeyE'); // contract: KeyE replays from the end interstitial
        await waitNf(page, () => window.__nf?.state === 'aim', 10000, "state 'aim' after KeyE replay");
        return readDiag(page);
      }
      if (d.state === 'landed' && (await hasTestHook(page)) && Array.isArray(d.discPos)) {
        // walk to the disc and pick it up (same path as leg 2)
        await page.evaluate(([x, z]) => window.__nfTest.teleport(x, z), [d.discPos[0], d.discPos[2] + 0.8]);
        await sleep(300);
        await page.keyboard.press('KeyE');
        await waitNf(page, () => window.__nf?.state === 'aim', 8000, "state 'aim' after pickup");
        return readDiag(page);
      }
      throw skip(`cannot reach 'aim' from state '${d.state}'`);
    };
    const throwPutter = async (targetPower) => {
      await page.keyboard.press('Digit3'); // putter
      await sleep(200);
      const d = await readDiag(page);
      if (d.disc !== 'putter') throw new Error(`Digit3 did not select the putter (disc='${d.disc}')`);
      await chargeThrow(page, targetPower, 'putter throw');
    };

    // ---- leg 3: basket wiring ----
    await leg('leg 3: basket — 3m in front, putter charge → basketHits >= 1', async () => {
      if (!(await hasTestHook(page))) throw skip('window.__nfTest missing (test hooks not landed)');
      await ensureAim();
      await page.evaluate(([x, z]) => window.__nfTest.teleport(x, z), [BASKET[0], BASKET[1] + 3]);
      await page.evaluate(() => window.__nfTest.setYaw(0)); // yaw 0 = facing -z = at the basket
      await sleep(300);
      await throwPutter(0.25); // ~250ms of hold ≈ power 0.23 (CHARGE_TIME 1.1s)
      await waitNf(page, () => (window.__nf?.basketHits ?? 0) >= 1 && ['scored', 'holeDone'].includes(window.__nf?.state), 8000,
        "basketHits >= 1 with state 'scored'/'holeDone'");
      const d = await readDiag(page);
      return `basketHits=${d.basketHits}, state '${d.state}', strokes=${d.strokes}`;
    });

    // ---- leg 4: tree wiring ----
    await leg('leg 4: tree — yaw ~35° left, putter → treeHits >= 1 via falling', async () => {
      if (!(await hasTestHook(page))) throw skip('window.__nfTest missing (test hooks not landed)');
      await ensureAim();
      // The task's "~35° left from the tee" misses: from the tee the (-8,-15) trunk is 25.2° left
      // at 18.8m — outside the putter's ~13m range. Stand where 35° left IS the trunk (see
      // TREE_STAND): same yaw, same disc, same wiring proof, geometry that can actually connect.
      await page.evaluate(([x, z]) => window.__nfTest.teleport(x, z), TREE_STAND);
      // ~35° left of -z. Three.js yaw about +Y: forward = (-sin θ, 0, -cos θ), so POSITIVE θ
      // turns toward -x (the player's left).
      await page.evaluate(() => window.__nfTest.setYaw(35 * Math.PI / 180));
      await sleep(300);
      await throwPutter(1); // full charge: the trunk is 7m out, the putter tops out near 13m
      await waitNf(page, () => (window.__nf?.treeHits ?? 0) >= 1, 8000, 'treeHits >= 1');
      // treeHits increments on the hit frame; the 'falling' transition lands on/after it — wait
      // for the state to actually leave 'flying' before reading the trace, or we race the sampler.
      await waitNf(page, () => ['falling', 'landed'].includes(window.__nf?.state), 8000, "state 'falling'/'landed' after the tree hit");
      const trace = (await nfLog(page)).map((e) => e.s).join('→');
      if (!trace.includes('falling')) throw new Error(`tree hit registered but no 'falling' state in trace: ${trace}`);
      const d = await readDiag(page);
      return `treeHits=${d.treeHits}, trace ${trace}`;
    });

    // ---- leg 5: score integrity + replay ----
    // NOTE: leg 4 (tree) ends in 'landed', so the round-over interstitial from leg 3's make is
    // already consumed. To prove replayability we audit the score now, then finish the hole with
    // the same proven basket recipe (leg 3), wait for 'roundOver', KeyE, and verify we're back
    // at 'aim' ON THE TEE.
    await leg('leg 5: score integrity — strokes/hole/par recorded, KeyE replays to tee aim', async () => {
      const scored = legs.find((l) => l.name.startsWith('leg 3'));
      if (scored?.status !== 'pass') throw skip('leg 3 (basket) did not pass — nothing to audit');
      if (!(await hasTestHook(page))) throw skip('window.__nfTest missing (test hooks not landed)');
      const d0 = await readDiag(page);
      if (!(d0.strokes >= 1)) throw new Error(`strokes not recorded on a made basket: strokes=${d0.strokes}`);
      if (!(d0.hole >= 1)) throw new Error(`hole missing/zero after a made basket: hole=${d0.hole}`);
      if (typeof d0.par !== 'number' || !(d0.par >= 1)) throw new Error(`par missing/invalid: par=${d0.par}`);
      // finish the hole: make the basket again (up to 3 putter attempts from 3m, leg 3's recipe)
      let made = d0.state === 'scored' || d0.state === 'holeDone' || d0.state === 'roundOver';
      for (let attempt = 0; attempt < 3 && !made; attempt++) {
        await ensureAim();
        await page.evaluate(([x, z]) => window.__nfTest.teleport(x, z), [BASKET[0], BASKET[1] + 3]);
        await page.evaluate(() => window.__nfTest.setYaw(0));
        await sleep(300);
        await page.keyboard.press('Digit3');
        await sleep(200);
        await chargeThrow(page, 0.25, `leg 5 make attempt ${attempt + 1}`);
        try {
          await page.waitForFunction(() => ['scored', 'holeDone', 'roundOver'].includes(window.__nf?.state), { timeout: 8000, polling: 100 });
          made = true;
        } catch { /* missed — retry from the lie */ }
      }
      if (!made) throw new Error('could not complete the hole for the replay proof (3 missed putter attempts)');
      await waitNf(page, () => window.__nf?.state === 'roundOver', 10000, "state 'roundOver'");
      const dScored = await readDiag(page);
      if (!(dScored.strokes >= 1)) throw new Error(`strokes lost by roundOver: strokes=${dScored.strokes}`);
      // replayable: KeyE on the interstitial must return to 'aim' at the tee
      await page.keyboard.press('KeyE');
      await waitNf(page, () => window.__nf?.state === 'aim', 12000, "state 'aim' after KeyE on the interstitial");
      const after = await readDiag(page);
      const atTee = Array.isArray(after.playerPos)
        ? Math.hypot(after.playerPos[0] - TEE[0], after.playerPos[2] - TEE[1]) : null;
      if (atTee === null) throw new Error('no playerPos in diag after replay');
      if (atTee > 3) throw new Error(`replay did not return to the tee: playerPos=${JSON.stringify(after.playerPos)} (${atTee.toFixed(1)}m from ${TEE})`);
      return `strokes=${dScored.strokes} at round-over (hole=${dScored.hole}, par=${dScored.par}), replayed to tee (${atTee.toFixed(1)}m), state 'aim', lastEvent='${after.lastEvent}'`;
    });
  }

  // ---- final: no unfiltered errors anywhere in the run ----
  await sleep(1000);
  const real = errors.filter((e) => !NOISE.test(e));
  await leg('gate: zero unfiltered console/page errors', async () => {
    if (real.length) throw new Error(`${real.length} error(s): ${real.slice(0, 5).join(' | ')}`);
    return `clean (${errors.length} raw, ${errors.length - real.length} noise-filtered)`;
  });
} catch (e) {
  legs.push({ name: 'harness', status: 'fail', detail: String(e?.stack ?? e?.message ?? e).slice(0, 800) });
  log('HARNESS FAILED:', String(e?.message ?? e).slice(0, 600));
}

const ok = legs.length > 0 && legs.every((l) => l.status === 'pass');
log(`E2E NIGHT FAIRWAY VERDICT (${phase}): ${ok ? 'PASS' : 'FAIL'}`);
for (const l of legs) log(`  ${l.status === 'pass' ? '✓' : l.status === 'skip' ? '○' : '✗'} [${l.status.toUpperCase()}] ${l.name} — ${l.detail}`);

fs.writeFileSync(path.join(here, 'e2e-night-fairway-result.json'),
  JSON.stringify({ phase, ok, legs, errors: errors.filter((e) => !NOISE.test(e)).slice(0, 20) }, null, 2) + '\n');
try { await page.screenshot({ path: path.join(root, 'scripts', 'e2e-night-fairway.png') }); } catch { /* best effort */ }
await browser.close();
await server?.close();
process.exit(ok ? 0 : 1);