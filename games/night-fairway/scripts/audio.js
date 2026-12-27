// scripts/audio.js — WebAudio SFX from the earshot-rendered takes in sfx/ (turnpike's proven
// pattern: one file per game sound, a table wiring names to files, fetch anchored to THIS file so
// paths resolve both headless (game folder at the web root) and deployed (under game/ on Pages —
// a page-relative fetch would 404 there and stay invisible until the live site).
//
// A sound whose file failed to load decodes to null and `play()` returns false — the controller
// then falls back to the ZzFX blips in game.js via tree.playSound, so audio degrades, never breaks.
const GAME_ROOT = new URL('../', import.meta.url);
const gameUrl = (p) => new URL(p, GAME_ROOT).href;

export const SFX_FILES = {
  throw1: 'sfx/throw_1.mp3',
  throw2: 'sfx/throw_2.mp3',
  throw3: 'sfx/throw_3.mp3',
  basket: 'sfx/basket_hit.mp3',     // chains — the made-basket ring
  rim: 'sfx/rim_clank.mp3',        // tray/rim clank
  drop: 'sfx/disc_drop.mp3',       // disc hitting turf
  stamp: 'sfx/card_stamp.mp3',     // score stamp
  step1: 'sfx/step_1.mp3',
  step2: 'sfx/step_2.mp3',
  step3: 'sfx/step_3.mp3',
  torch: 'sfx/torch_click.mp3',
  twig: 'sfx/twig_crack.mp3',      // tree hit
  approach: 'sfx/presence_approach.mp3', // horror pass (phase 4)
  catch: 'sfx/presence_catch.mp3',       // horror pass (phase 4)
  splash: 'sfx/splash.mp3',        // water hazard (phase 2)
  wind: 'sfx/wind_loop.webm',      // ambience (phase 3)
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffers = {};      // name -> AudioBuffer | null (null = file missing → ZzFX fallback)
    this.muted = false;
    this.volume = 0.55;     // master; per-call volume multiplies this
    this._loading = null;
  }

  /** Lazy init on the first user gesture (browsers require one). Safe to call repeatedly. */
  async init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {}); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this._loading = Promise.all(Object.entries(SFX_FILES).map(async ([name, file]) => {
      try {
        const res = await fetch(gameUrl(file));
        if (!res.ok) throw new Error(`sfx ${file}: HTTP ${res.status}`);
        this.buffers[name] = await this.ctx.decodeAudioData(await res.arrayBuffer());
      } catch (err) {
        console.warn(`[nf-audio] ${err.message} — falling back to ZzFX`);
        this.buffers[name] = null;
      }
    }));
  }

  /** Play one SFX. Returns false when the file is missing (caller falls back) or muted. */
  play(name, { volume = 1, rate = 1 } = {}) {
    if (this.muted || !this.ctx) return false;
    const buf = this.buffers[name];
    if (!buf) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume * this.volume;
    src.connect(gain).connect(this.ctx.destination);
    src.start();
    return true;
  }

  /** Pick one of several takes (whoosh/footstep variety), with an optional fallback name. */
  playAny(names, opts = {}) {
    const live = names.filter((n) => this.buffers[n]);
    if (!live.length) return false;
    return this.play(live[Math.floor(Math.random() * live.length)], opts);
  }
}