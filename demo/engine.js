// Live engine for the web demo: a simulated RC telescope and camera (core/render.js,
// core/turbulence.js) feeding the real measurement (core/session.js) and the automatic
// workflow (core/workflow.js). Runs in a Web Worker (worker.js) or on the main thread.
import { RCTelescope, DEFAULT_SCOPE, SCOPE_10 } from './core/optics.js';
import { Renderer, makeStarField } from './core/render.js';
import { ScreenAtmosphere } from './core/turbulence.js';
import { advise } from './core/advisor.js';
import { analyseFrame } from './core/analysis.js';
import { CollimationSession } from './core/session.js';
import { Workflow } from './core/workflow.js';
import { screwsFromImage, tiltFromScrew, SCREW_SIGN } from './core/solver.js';
import { RNG } from './core/random.js';

// Default misalignment for the demo (8" f/8, APS-C): coma about 4x its tolerance, the
// astigmatism centre about 1 tolerance off, the focal plane tilted by about half a tolerance
const TRUTH_START = { pTiltX: 0.1e-3, pTiltY: -0.06e-3, sTiltX: 0.35e-3, sTiltY: 0.5e-3, camTiltX: 0.9e-3, camTiltY: -0.6e-3, sDecX: 0.08, sDecY: -0.05, camDecX: 0.2, camDecY: 0.1 };

export const SCOPES = {
  rc8: { ...DEFAULT_SCOPE, bin: 3 },
  rc10: { ...DEFAULT_SCOPE, ...SCOPE_10, bin: 3 },
};
// physical seeing presets (phase screens): seeing ["], ground wind [m/s], tube seeing r0 [m]
export const SEEING = {
  wind: { seeing: 2.0, wind: 3, tubeR0: Infinity },
  calm: { seeing: 2.0, wind: 0.7, tubeR0: Infinity },
  tube: { seeing: 2.0, wind: 0.7, tubeR0: 0.35 },
  good: { seeing: 1.5, wind: 3, tubeR0: Infinity },
  poor: { seeing: 3.5, wind: 5, tubeR0: Infinity },
};
const OVERHEAD = 1.5; // s per frame: download + focuser move
// live view in the magnifier: short exposures at the camera's native resolution (bin 1); the
// measurement frames are binned 3x for speed
const LIVE = { exp: 0.1, steps: 2, dtMs: 100, rays: 14000, min: 8, max: 16 };
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const KEYS = { primary: 'primaryScrews', secondary: 'secondaryScrews', tilter: 'tilterScrews' };
const withAngle = (scr, deg, cw) => ({ ...scr, angles: screwsFromImage(deg, cw) });

export class SimEngine {
  constructor(opts = {}) {
    this.scopeKey = opts.scopeKey ?? 'rc8';
    this.sc = { ...SCOPES[this.scopeKey], flattener: opts.flattener ?? false };
    this.focusPos = opts.focus ?? 3.0; // simulated focuser: mm from best focus, + = extrafocal (outwards)
    this.exp = opts.exp ?? 2;
    this.seeing = opts.seeing ?? 'wind';
    this.target = opts.target ?? 'tilter';
    this.truth = { ...TRUTH_START, ...(opts.truth ?? {}) };
    this.lang = opts.lang ?? 'de';
    // screw positions as seen in the image: angle of the first screw (0 = top, clockwise) and order
    this.screwView = { primary: { deg: 0, cw: true }, secondary: { deg: 0, cw: true }, tilter: { deg: 0, cw: true } };
    this._applyScrewView();
    // 'auto': phase 1 alternates intra/extra with the focuser, phase 2 stays at one position
    this.workflow = new Workflow(opts.workflow ?? 'auto');
    // simulation only: the real telescope differs from the model the analysis uses
    // (e.g. { secPivot: 40 }); seed: other sky/air
    this.modelError = opts.modelError ?? {};
    this.seed = opts.seed ?? 0;
    this.rng = new RNG(4242 + this.seed);
    this.frameNo = 0;
    this.turnNo = 0; // counts changes of the mirrors (screw turns, new misalignment) for the UI history
    this.session = new CollimationSession(this.sc, { window: opts.window ?? 20, target: this.target });
    this._buildOptics();
    this._buildAtmosphere();
    this.workflow.start(this.focusPos);
  }

  _applyScrewView() {
    for (const [m, key] of Object.entries(KEYS)) this.sc = { ...this.sc, [key]: withAngle(this.sc[key], this.screwView[m].deg, this.screwView[m].cw) };
  }

  _buildOptics(newStars = false) {
    this.session.setScope(this.sc); // new model: window and calibration start over
    const ref = new RCTelescope(this.sc);
    if (!this.stars || newStars) this.stars = makeStarField(ref, 17 + this.seed, { n: 80, magMin: 6.5, magMax: 11.5, minSepPx: 34 });
    this._buildRenderers();
  }

  _buildRenderers() {
    this.real = new RCTelescope({ ...this.sc, ...this.modelError }, this.truth); // the simulated telescope
    this.renderers = new Map(); // one per focuser position (ray traces are cached inside)
    this.liveRenderers = new Map();
    this.truthObs = this.real.truth();
    // the focuser zero is the best focus of the aligned telescope at the sensor centre
    this.focus0 = this.truthObs.focus0;
  }

  _renderer(focus) {
    const key = focus.toFixed(2);
    if (!this.renderers.has(key)) {
      if (this.renderers.size > 12) this.renderers.delete(this.renderers.keys().next().value);
      this.renderers.set(key, new Renderer(this.real.clone({ focus: this.focus0 + focus }), { rays: 4000, raysFocus: 1500 }));
    }
    return this.renderers.get(key);
  }

  // same telescope, sensor read out at native resolution (for the magnifier)
  _liveRenderer(focus) {
    const key = focus.toFixed(2);
    if (!this.liveRenderers.has(key)) {
      if (this.liveRenderers.size > 4) this.liveRenderers.delete(this.liveRenderers.keys().next().value);
      const sc = { ...this.sc, ...this.modelError, bin: 1 };
      this.liveRenderers.set(key, new Renderer(new RCTelescope(sc, { ...this.truth, focus: this.focus0 + focus }), { rays: LIVE.rays, raysFocus: 1500 }));
    }
    return this.liveRenderers.get(key);
  }

  _buildAtmosphere() {
    const p = SEEING[this.seeing];
    this.atm = new ScreenAtmosphere({
      seeing: p.seeing, expTime: this.exp, tubeR0: p.tubeR0, steps: Math.round(Math.min(32, Math.max(10, 8 * this.exp))),
      layers: [{ h: 0, frac: 0.6, v: p.wind, dir: 0.4, delta: 0.02, fine: true }, { h: 8000, frac: 0.4, v: 20, dir: 1.9, delta: 0.04 }],
    }, 99 + this.frameNo + 7919 * this.seed);
  }

  reset(withStability = false) { this.session.reset(withStability); this.workflow.turned(); }

  /** Imaging tolerances (core/solver.js tolerances(), 2" design seeing). */
  tolerance() { return this.session.model.tol; }

  set(cfg) {
    let optics = false, atmo = false;
    if (cfg.seeing && cfg.seeing !== this.seeing) { this.seeing = cfg.seeing; atmo = true; }
    if (cfg.exp && cfg.exp !== this.exp) { this.exp = cfg.exp; atmo = true; }
    if (cfg.flattener !== undefined && cfg.flattener !== this.sc.flattener) { this.sc = { ...this.sc, flattener: cfg.flattener }; optics = true; }
    if (cfg.scopeKey && cfg.scopeKey !== this.scopeKey && SCOPES[cfg.scopeKey]) {
      this.scopeKey = cfg.scopeKey;
      this.sc = { ...SCOPES[cfg.scopeKey], flattener: this.sc.flattener };
      this._applyScrewView();
      this._buildOptics(true); this.reset(true);
    }
    // focuser: absolute position or relative move; earlier frames stay valid (the model knows R per donut)
    if (cfg.focus !== undefined) this.focusPos = Math.round(cfg.focus * 100) / 100;
    if (cfg.focusMove) this.focusPos = Math.round((this.focusPos + cfg.focusMove) * 100) / 100;
    if (cfg.defocusMM) {
      this.focusPos = Math.round((this.focusPos < 0 ? -1 : 1) * cfg.defocusMM * 100) / 100;
      // automatic workflow: a new distance means a new measurement (phase 1 again)
      if (this.workflow.mode === 'auto') { this.workflow.start(this.workflow.home * cfg.defocusMM); this.reset(); }
    }
    if (cfg.target && cfg.target !== this.target) { this.target = cfg.target; this.session.o.target = cfg.target; this.session.calib = null; }
    if (cfg.lang) this.lang = cfg.lang === 'en' ? 'en' : 'de';
    if (cfg.workflow && cfg.workflow !== this.workflow.mode) { this.workflow.setMode(cfg.workflow, this.focusPos); this.reset(); }
    if (cfg.remeasure) { this.workflow.restart(); this.reset(); }
    for (const m of Object.keys(KEYS)) {
      const v = cfg[m + 'Screws'];
      if (!v) continue;
      const cur = this.screwView[m];
      const deg = Number.isFinite(+v.deg) ? +v.deg : cur.deg, cw = v.cw ?? cur.cw;
      if (deg === cur.deg && cw === cur.cw) continue;
      this.screwView[m] = { deg, cw };
      this.sc = { ...this.sc, [KEYS[m]]: withAngle(this.sc[KEYS[m]], deg, cw) };
      this.session.setScrews(this.sc);
      this.lastAdvice = null; // screw labels and turns refer to the old positions
    }
    // simulator changes (not a hand on the telescope): restart without the shake protection
    if (cfg.truth) { this.truth = { ...this.truth, ...cfg.truth }; this.turnNo++; this._buildRenderers(); this.reset(true); }
    if (cfg.randomize) {
      const u = (a) => this.rng.uniform(-a, a) * 1e-3;
      this.truth = {
        pTiltX: u(0.2), pTiltY: u(0.2), sTiltX: u(0.7), sTiltY: u(0.7), camTiltX: u(1.5), camTiltY: u(1.5),
        sDecX: u(150), sDecY: u(150), camDecX: u(400), camDecY: u(400),
      };
      this.turnNo++;
      this._buildRenderers(); this.reset(true);
    }
    if (atmo) { this._buildAtmosphere(); this.reset(); }
    if (optics) { this._buildOptics(); this.reset(); }
    if (cfg.resetMeasurement) this.reset(true);
  }

  // Turn one screw by `deg` degrees (positive = push screw in: the mirror moves towards the other
  // mirror at that screw, the tilter pushes the camera away). The hand on the telescope shakes the
  // image; the measurement is NOT reset here: like with a real telescope, the shake protection has
  // to notice the moved field by itself.
  turnScrew(part, idx, deg, kick = true) {
    const scr = this.sc[KEYS[part]];
    if (!scr) return;
    const [ax, ay] = tiltFromScrew(scr, idx, deg, SCREW_SIGN[part]);
    const k = part === 'primary' ? ['pTiltX', 'pTiltY'] : part === 'secondary' ? ['sTiltX', 'sTiltY'] : ['camTiltX', 'camTiltY'];
    this.truth[k[0]] += ax; this.truth[k[1]] += ay;
    this.turnNo++;
    this._buildRenderers();
    if (kick) this.atm.kick();
  }

  // Apply the current recommendation, with a human error of `err` (fraction)
  applyAdvice(err = 0.2) {
    const adv = this.lastAdvice;
    if (!adv) return;
    for (const m of Object.keys(KEYS)) (adv[m] ?? []).forEach((s, i) => this.turnScrew(m, i, s.deg * (1 + err * this.rng.gauss()), false));
    this.atm.kick({ dur: 6 }); // nine screws take a while
  }

  step() {
    const t0 = now();
    const cycleMs = this._lastStep ? t0 - this._lastStep : 1000;
    this._lastStep = t0;
    const focus = this.focusPos = this.workflow.nextFocus(this.session, this.focusPos);
    const r = this._renderer(focus);
    this.atm.next(this.exp + OVERHEAD);
    // scintillation averages to ~2 % in 2 s: left out of the measurement frames for speed
    const fr = r.render(this.stars, this.atm, { seed: 1000 + this.frameNo, expTime: this.exp, focusMode: Math.abs(focus) < 0.1, scintillation: false });
    const an = analyseFrame(fr);
    const m = this.session.addFrame(an, {
      id: this.frameNo, focus, exp: this.exp, pixMM: r.scope.pixMM, time: this.atm.t,
      calSide: this.workflow.mode === 'auto' ? this.workflow.home : undefined,
    });
    const tol = this.tolerance();
    this.workflow.update(this.session, m, focus, tol);
    this.session.keepSides = this.workflow.keepSides;
    this.frameNo++;
    const { measMode, meas, est, advice, nearFocus, stability: stab } = m;
    if (advice) this.lastAdvice = advice;
    // downsampled preview
    const F = Math.max(1, Math.ceil(fr.W / 760));
    const pw = Math.floor(fr.W / F), ph = Math.floor(fr.H / F);
    const prev = new Float32Array(pw * ph);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
      let s = 0;
      for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) s += fr.data[(y * F + j) * fr.W + x * F + i];
      prev[y * pw + x] = s / (F * F);
    }
    const sorted = Array.from(prev.filter((_, i) => i % 7 === 0)).sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.4)], hi = sorted[Math.floor(sorted.length * 0.998)];
    const img = new Uint8ClampedArray(pw * ph);
    for (let i = 0; i < pw * ph; i++) img[i] = 255 * Math.pow(Math.max(0, Math.min(1, (prev[i] - lo) / (hi - lo))), 0.6);
    // magnifier stamps: donuts closest to the centre and the four corners
    // keys: c = centre, tl/tr/bl/br = corners (the UI translates them)
    const targets = [[0.5, 0.5, 'c'], [0.15, 0.17, 'tl'], [0.85, 0.17, 'tr'], [0.15, 0.83, 'bl'], [0.85, 0.83, 'br']];
    const S = 76, used = new Set();
    const stamps = targets.map(([tx, ty, name]) => {
      let best = null, bd = Infinity;
      for (const d of an.items) {
        if (used.has(d)) continue;
        const dd = Math.hypot(d.outer.cx - tx * fr.W, d.outer.cy - ty * fr.H);
        if (dd < bd) { bd = dd; best = d; }
      }
      if (!best) return null;
      used.add(best);
      const x0 = Math.round(best.outer.cx - S / 2), y0 = Math.round(best.outer.cy - S / 2);
      const buf = new Float32Array(S * S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const X = x0 + x, Y = y0 + y;
        buf[y * S + x] = X >= 0 && Y >= 0 && X < fr.W && Y < fr.H ? fr.data[Y * fr.W + X] : 0;
      }
      const srt = Array.from(buf).sort((a, b) => a - b);
      const lo2 = srt[Math.floor(S * S * 0.1)], hi2 = srt[Math.floor(S * S * 0.995)];
      const data = new Uint8ClampedArray(S * S);
      for (let i = 0; i < S * S; i++) data[i] = 255 * Math.max(0, Math.min(1, (buf[i] - lo2) / (hi2 - lo2)));
      return {
        name, fx: best.outer.cx / fr.W, fy: best.outer.cy / fr.H, S, x0, y0, data, ox: best.outer.cx - x0, oy: best.outer.cy - y0, R: best.outer.R,
        e2: best.outer.m2 ? best.outer.e2 : [0, 0], ix: best.inner.cx - x0, iy: best.inner.cy - y0, r: best.inner.R,
      };
    }).filter(Boolean);
    const donuts = an.items.map((d) => ({
      x: d.outer.cx / F, y: d.outer.cy / F, R: d.outer.R / F, ix: d.inner.cx / F, iy: d.inner.cy / F, r: d.inner.R / F,
      e2: d.outer.m2 ? [d.outer.e2[0] / F, d.outer.e2[1] / F] : null,
    }));
    const live = nearFocus || !stamps.length ? null : this._live(focus, stamps, fr, cycleMs);
    const res = {
      frameNo: this.frameNo, turnNo: this.turnNo, focus, pairs: this.session.frames.length, nDonuts: an.items.length, measMode,
      preview: { w: pw, h: ph, data: img, scale: F, W: fr.W, H: fr.H, pixMM: r.scope.pixMM },
      donuts, stamps, meas, est, advice, target: this.target,
      live,
      stability: { state: stab.state, settled: stab.settled, needed: stab.needed, shiftArcsec: stab.shiftArcsec, reason: stab.reason, reset: stab.reset },
      workflow: this.workflow.state(this.session),
      tips: advise(this.session.statsAt(focus), {
        N: this.sc.F / this.sc.D, pixMM: r.scope.pixMM, seeingFwhmPx: SEEING[this.seeing].seeing / (206265 * r.scope.pixMM / this.sc.F),
        focusNow: focus, measMode, sysComa: meas?.sysComa ?? 0, tolComa: tol.coma, nearFocus, lang: this.lang,
        calibrated: !!meas?.calibrated,
        optics: meas ? { gamma: meas.gamma, eGamma: meas.eGamma, tolAstig: tol.blur / 4, kIso: meas.kIso, eK: meas.eK, rCorner: tol.rCorner, tolComa: tol.coma } : null,
      }),
      settings: {
        scopeKey: this.scopeKey, focus, exp: this.exp, seeing: this.seeing, flattener: this.sc.flattener, N: this.sc.F / this.sc.D, bin: this.sc.bin,
        pixelUm: this.sc.pixel * this.sc.bin, lang: this.lang, screwView: JSON.parse(JSON.stringify(this.screwView)), target: this.target,
      },
      truth: { ...this.truthObs, mis: { ...this.truth } },
      sc: { flattener: this.sc.flattener, primaryScrews: this.sc.primaryScrews, secondaryScrews: this.sc.secondaryScrews, tilterScrews: this.sc.tilterScrews, D: this.sc.D, F: this.sc.F, obstruction: this.real.obstruction },
      tol,
    };
    return res;
  }

  // Live view for the magnifier: a series of short exposures (LIVE.exp) at native resolution
  // around each magnifier star, covering the same field as its 2 s stamp. They show what the
  // camera's live view would show: the donuts dance and boil, and they shake when touched.
  _live(focus, stamps, fr, cycleMs) {
    const lr = this._liveRenderer(focus), z = this.sc.bin;
    const n = Math.max(LIVE.min, Math.min(LIVE.max, Math.round(cycleMs / LIVE.dtMs)));
    const S = stamps[0].S * z, WL = lr.scope.width, HL = lr.scope.height;
    // brighter than a real 0.1 s exposure (about the 2 s frame's level per pixel): the eye should
    // judge the motion, not the photon noise
    const fluxScale = 0.75 * this.exp / LIVE.exp * z * z;
    const windows = Array.from({ length: n }, (_, k) => this.atm.window(this.atm.t + k * LIVE.dtMs / 1000, LIVE.exp, LIVE.steps));
    const out = stamps.map((st, si) => {
      const x0 = Math.round((st.x0 - fr.W / 2) * z + WL / 2), y0 = Math.round((st.y0 - fr.H / 2) * z + HL / 2);
      const raw = windows.map((w, k) => lr.renderWindow(this.stars, w, { x0, y0, w: S, h: S }, { seed: 7 + 131 * this.frameNo + 17 * k + si, expTime: LIVE.exp, fluxScale, convolve: false, fastNoise: true }).data);
      // one stretch for the whole series, so brightness changes stay visible
      const smp = [];
      for (const d of raw) for (let i = 0; i < d.length; i += 11) smp.push(d[i]);
      smp.sort((a, b) => a - b);
      const lo = smp[Math.floor(smp.length * 0.1)], hi = smp[Math.floor(smp.length * 0.998)];
      const k = 255 / Math.max(1, hi - lo);
      const frames = raw.map((d) => { const u = new Uint8ClampedArray(S * S); for (let i = 0; i < S * S; i++) u[i] = (d[i] - lo) * k; return u; });
      return { key: st.name, frames };
    });
    return { S, zoom: z, dtMs: LIVE.dtMs, expMs: LIVE.exp * 1000, stamps: out };
  }
}
