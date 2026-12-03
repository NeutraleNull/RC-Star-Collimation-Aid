// Stress test of the shake protection and drift tracking with rough, realistic handling, on the real pipeline:
// frames rendered by the demo simulator (ray trace of the misaligned RC + phase-screen seeing), analysed by
// analyseFrame, measured by CollimationSession (shake protection, drift tracking, window, fits), driven by the
// automatic workflow or with the focuser left on one side (manual). With cs=1 the very same pixels also go through
// the C# plugin core (experiments/stress_harness) and its verdicts are compared frame by frame.
// Port of the Newton project's experiments/stability_stress.mjs to the RC (primary, secondary and tilter).
//
// What a hand on a real telescope does, modelled here:
//   turn      a screw turns over 1-60 s: the mirror tilts progressively, the field moves during the exposure
//   backlash  after a reversal the first 0.15 deg (primary) / 0.3 deg (secondary, tilter) of screw turn do nothing
//   creep     15 % (primary) / 10 % (secondary) / 5 % (tilter) of a turn arrives late (tau 15 / 8 / 5 s)
//   slip      the mirror slips a little later on its own, without a hand
//   hand      wobble 2-12" while touched, then a damped ring-down (ScreenAtmosphere.kick)
//   push      the mount gives a little when the hand lets go: pointing step
//   sky       mount drift, periodic error, wind gusts, a seeing burst, a cloud
//   press     the user presses "I turned a screw" (session.restart(), the plugin's button; variant reset: session.reset(),
//             which forgets the learnt drift too)
// Field shift per degree of screw turn (experiments/screw_shift.mjs, 8" f/8): primary 7.8", secondary 10.0",
// tilter 0 (it tilts the sensor about its centre).
// Every frame is rendered with the mirror state at mid-exposure; the field motion during the exposure (mirror
// turning, pointing) is added to the image-motion path, relative to mid-exposure. The mount pointing moves the star
// directions themselves (re-traced once it has moved by 2" since the last trace): the renderer only shifts its cached
// donuts by the image motion, and a donut moved by millimetres would keep the size and shape of its old place in the
// field (with the RC's field curvature an apparent tilt T of several tolerances after a few minutes of drift).
// Truth: what the analysis should report now (field-constant coma, astigmatism centre, focal-plane tilt T of the
// current state), in tolerance units (2" design seeing). "Stale": frames in the window taken before the telescope
// changed by more than a quarter tolerance (coma, centre or T) from where it is now.
//
// Usage: node experiments/stability_stress.mjs [scen=all|a,b] [wf=auto,manual] [seeds=3] [seed0=1] [cs=0|1] [bin=2]
//        [items=name:seed,...] [variant=new|old|accelN|reset] [out=results/stress/runs.json] [check=1]
//        variant old: without drift tracking (maxDriftArcsecPerS 0); accelN: the core with maxDriftAccel = N/10 " per frame
//        per frame at 3.5 s (core: accel3); reset: a press forgets everything (session.reset(true)) instead of
//        session.restart(). check=1: only the field-shift calibration check.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { SimEngine } from '../demo/engine.js';
import { RCTelescope } from '../core/optics.js';
import { tiltFromScrew, SCREW_SIGN } from '../core/solver.js';
import { analyseFrame } from '../core/analysis.js';
import { framePoints, fieldShift, StabilityMonitor } from '../core/stability.js';
import { RNG } from '../core/random.js';

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const ARC = Math.PI / 180 / 3600;
const EXP = 2, OVERHEAD = 1.5, CADENCE = EXP + OVERHEAD; // same timing as demo/engine.js
const FOCUS = 3;  // mm, the plugin's default defocus
const BIN = +(A.bin ?? 2); // the plugin's default binning (the web demo uses 3)
const T0 = 90;    // the touch starts here: phase 1 of the automatic workflow (at most 24 frames, 84 s) is over
const TAIL = 120; // s after the last event
const MECH = { primary: { backlash: 0.15, creep: 0.15, tau: 15 }, secondary: { backlash: 0.3, creep: 0.10, tau: 8 }, tilter: { backlash: 0.3, creep: 0.05, tau: 5 } };
const PARTS = { primary: ['primaryScrews', 'pTiltX', 'pTiltY'], secondary: ['secondaryScrews', 'sTiltX', 'sTiltY'], tilter: ['tilterScrews', 'camTiltX', 'camTiltY'] };
const TILTS = ['pTiltX', 'pTiltY', 'sTiltX', 'sTiltY', 'camTiltX', 'camTiltY'];

// ---------------- scenarios: events relative to the touch (s, screw degrees, arcsec) ----------------
const fumble = [
  { t: 0, dur: 1.5, m: 'secondary', i: 0, deg: 1.5 }, { t: 3, dur: 1, m: 'secondary', i: 0, deg: -0.8 },
  { t: 6, dur: 1, m: 'secondary', i: 0, deg: 1.0 }, { t: 9, dur: 2, m: 'primary', i: 0, deg: 2 },
  { t: 12.5, dur: 0.6, m: 'primary', i: 0, deg: -0.5 },
];
const slowSec = { turns: [{ t: 0, dur: 40, m: 'secondary', i: 1, deg: 3 }], hands: [{ t: 0, dur: 40, amp: 2 }] };
const slowPri = { turns: [{ t: 0, dur: 60, m: 'primary', i: 1, deg: 5 }], hands: [{ t: 0, dur: 60, amp: 2 }] };
const tilterTurn = { turns: [{ t: 0, dur: 4, m: 'tilter', i: 0, deg: 60 }], hands: [{ t: 0, dur: 5, amp: 6 }] };
export const SCENARIOS = {
  ruhe: { label: 'Ruhe (Referenz)', ev: () => ({}) },
  fein: { label: 'Haupt 3° in 2 s', ev: () => ({ turns: [{ t: 0, dur: 2, m: 'primary', i: 0, deg: 3 }], hands: [{ t: 0, dur: 3, amp: 8 }] }) },
  grob_zurueck: { label: 'Haupt +20°, dann −4° zurück', ev: () => ({
    turns: [{ t: 0, dur: 8, m: 'primary', i: 1, deg: 20 }, { t: 14, dur: 2, m: 'primary', i: 1, deg: -4 }],
    hands: [{ t: 0, dur: 9, amp: 10 }, { t: 13, dur: 4, amp: 10 }], pushes: [{ t: 17, amp: 3 }] }) },
  viertel: { label: 'Fang Vierteldrehung (90°) in 12 s', ev: () => ({ turns: [{ t: 0, dur: 12, m: 'secondary', i: 2, deg: 90 }], hands: [{ t: 0, dur: 13, amp: 12 }] }) },
  gefummel: { label: 'Gefummel: Fang ±, Haupt ± in 14 s', ev: () => ({ turns: fumble, hands: [{ t: 0, dur: 14, amp: 12 }], pushes: [{ t: 14, amp: 4 }] }) },
  klein: { label: 'Fang 0,3° (unter Sprungschwelle)', ev: () => ({ turns: [{ t: 0, dur: 1, m: 'secondary', i: 1, deg: 0.3 }], hands: [{ t: 0, dur: 1.5, amp: 3 }] }) },
  nachrutschen: { label: 'Haupt 5°, rutscht nach 25 s 0,5° nach', ev: () => ({
    turns: [{ t: 0, dur: 2, m: 'primary', i: 0, deg: 5 }], hands: [{ t: 0, dur: 3, amp: 8 }], slips: [{ t: 25, m: 'primary', i: 0, deg: 0.5 }] }) },
  langsam_fang: { label: 'Fang 3° ganz langsam (40 s)', ev: () => slowSec },
  langsam_haupt: { label: 'Haupt 5° ganz langsam (60 s)', ev: () => slowPri },
  tilter: { label: 'Tilter 60° in 4 s (Feld bleibt stehen)', ev: () => tilterTurn },
  hand_ohne: { label: 'Hand am Tubus, nichts gedreht', ev: () => ({ hands: [{ t: 0, dur: 8, amp: 12 }], pushes: [{ t: 8, amp: 6 }] }) },
  verdeckt: { label: 'Haupt 2°, Montierung gibt genau dagegen nach', ev: () => ({
    turns: [{ t: 0, dur: 2, m: 'primary', i: 0, deg: 2 }], hands: [{ t: 0, dur: 3, amp: 8 }], pushes: [{ t: 3, cancel: 0.9 }] }) },
  windboeen: { label: 'Windböen, nichts gedreht', ev: (rng) => {
    const hands = []; for (let t = 0; t < 200; t += 15 + 15 * rng.uniform()) hands.push({ t, dur: 1 + rng.uniform(), amp: 3 + 3 * rng.uniform(), tau: 0.8 });
    return { hands, end: 200 };
  } },
  seeing: { label: 'Seeing-Schub ×2 für 40 s', ev: () => ({ seeing: [{ t: 0, dur: 40, f: 2 }] }) },
  wolke: { label: 'Wolke: 12 s nur 10 % Licht', ev: () => ({ clouds: [{ t: 0, dur: 12, flux: 0.1 }] }) },
  drift05: { label: 'Drift 0,5″/s + PE ±20″/288 s, nichts gedreht', ev: () => ({ drift: 0.5, pe: { amp: 20, period: 288 }, end: 200 }) },
  drift075: { label: 'Drift 0,75″/s, nichts gedreht', ev: () => ({ drift: 0.75, end: 200 }) },
  drift_gefummel: { label: 'Drift 0,5″/s + PE ±20″ + Gefummel', ev: () => ({ drift: 0.5, pe: { amp: 20, period: 288 }, turns: fumble, hands: [{ t: 0, dur: 14, amp: 12 }], pushes: [{ t: 14, amp: 4 }] }) },
  drift_langsam: { label: 'Drift 0,5″/s + Fang 3° langsam', ev: () => ({ ...slowSec, drift: 0.5 }) },
  // with the button "I turned a screw" (presses: s after the touch)
  tilter_knopf: { label: 'Tilter 60° in 4 s, dann Knopf', ev: () => ({ ...tilterTurn, presses: [{ t: 7 }] }) },
  drift_tilter_knopf: { label: 'Drift 0,5″/s + PE, Tilter 60°, Knopf', ev: () => ({ ...tilterTurn, drift: 0.5, pe: { amp: 20, period: 288 }, presses: [{ t: 7 }] }) },
  drift_fang_knopf: { label: 'Drift 0,5″/s + PE, Fang 1°, Knopf', ev: () => ({
    turns: [{ t: 0, dur: 1.5, m: 'secondary', i: 0, deg: 1 }], hands: [{ t: 0, dur: 3, amp: 8 }], drift: 0.5, pe: { amp: 20, period: 288 }, presses: [{ t: 8 }] }) },
  langsam_haupt_knopf: { label: 'Haupt 5° langsam (60 s), Knopf', ev: () => ({ ...slowPri, presses: [{ t: 62 }] }) },
  drift_langsam_knopf: { label: 'Drift 0,5″/s + Fang 3° langsam, Knopf', ev: () => ({ ...slowSec, drift: 0.5, presses: [{ t: 42 }] }) },
};

const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const len = (v) => Math.hypot(v[0], v[1]);

/** Everything that moves the mirrors, the camera or the image, on a time line (absolute s). */
class Hands {
  constructor(e, ev, rng) {
    this.e = e; this.ev = ev; this.rng = rng;
    this.base = { ...e.truth };
    const shift = rng.uniform(0, CADENCE); // random phase of the touch relative to the exposures
    const at = (x) => ({ ...x, t: T0 + shift + x.t });
    this.turns = (ev.turns ?? []).map(at); this.slips = (ev.slips ?? []).map(at);
    this.hands = (ev.hands ?? []).map(at); this.seeingEv = (ev.seeing ?? []).map(at); this.clouds = (ev.clouds ?? []).map(at);
    this.presses = (ev.presses ?? []).map(at).map((x) => x.t); // "I turned a screw" (absolute s)
    const ends = [...this.presses, ...this.turns.map((x) => x.t + x.dur), ...this.slips.map((x) => x.t), ...this.hands.map((x) => x.t + x.dur),
      ...this.seeingEv.map((x) => x.t + x.dur), ...this.clouds.map((x) => x.t + x.dur), T0 + shift + (ev.end ?? 0)];
    this.lastEvent = Math.max(T0 + shift, ...ends);
    this.pTraced = [0, 0]; this.gen = 0; // mount pointing already in the traced star directions (rad), re-traces so far
    this.firstEvent = T0 + shift;
    this.tEnd = this.lastEvent + TAIL;
    this._mirrorModel();
    // field shift (mm on the sensor) per rad of tilt, and back to an image-motion angle
    const sc = { ...e.sc, ...e.modelError }, h = 1e-5;
    const q0 = new RCTelescope(sc, this.base).imageOf([0, 0, 1]);
    this.D = TILTS.map((k) => { const q = new RCTelescope(sc, { ...this.base, [k]: (this.base[k] ?? 0) + h }).imageOf([0, 0, 1]); return [(q[0] - q0[0]) / h, (q[1] - q0[1]) / h]; });
    this.Minv = new RCTelescope(sc, this.base).plateScale().Minv;
    // pointing pushes: random direction, or exactly against the field shift of the turns so far (worst case)
    this.pushes = (ev.pushes ?? []).map(at).map((p) => {
      if (p.cancel) { const f = this.fieldAngle(p.t), f0 = this.fieldAngle(this.firstEvent - 1); return { t: p.t, d: [-(f[0] - f0[0]) * p.cancel, -(f[1] - f0[1]) * p.cancel] }; }
      const a = rng.uniform(0, 2 * Math.PI); return { t: p.t, d: [p.amp * ARC * Math.cos(a), p.amp * ARC * Math.sin(a)] };
    });
  }

  // effective rotation (deg) of each screw on a 0.02 s grid: hysteresis (backlash) + first-order creep + slips
  _mirrorModel() {
    const dt = this.dt = 0.02, n = this.n = Math.ceil(this.tEnd / dt) + 2;
    this.eff = {};
    for (const m of Object.keys(PARTS)) {
      const { backlash: b, creep: c, tau } = MECH[m];
      this.eff[m] = [0, 1, 2].map((i) => {
        const turns = this.turns.filter((x) => x.m === m && x.i === i), slips = this.slips.filter((x) => x.m === m && x.i === i);
        const out = new Float64Array(n);
        if (!turns.length && !slips.length) return out;
        let p = 0, pr = 0;
        const k1 = 1 - Math.exp(-dt / tau);
        for (let k = 0; k < n; k++) {
          const t = k * dt;
          let s = b / 2; // engaged in the forward direction at the start
          for (const x of turns) s += x.deg * smooth((t - x.t) / x.dur);
          if (s - p > b / 2) p = s - b / 2; else if (p - s > b / 2) p = s + b / 2;
          pr += (p - pr) * k1;
          let slip = 0;
          for (const x of slips) slip += x.deg * smooth((t - x.t) / 0.2);
          out[k] = (1 - c) * p + c * pr + slip;
        }
        return out;
      });
    }
    // tilt (rad) per degree of each screw: the tilt is linear in the screw turns
    this.perDeg = Object.fromEntries(Object.entries(PARTS).map(([m, [key]]) => [m, [0, 1, 2].map((i) => tiltFromScrew(this.e.sc[key], i, 1, SCREW_SIGN[m]))]));
  }

  /** Mirror and camera tilts (rad) at time t. */
  state(t) {
    const x = Math.min(this.n - 1.001, Math.max(0, t / this.dt)), k = Math.floor(x), f = x - k;
    const st = { ...this.base };
    for (const [m, [, kx, ky]] of Object.entries(PARTS)) {
      const deg = this.eff[m].map((a) => a[k] * (1 - f) + a[k + 1] * f);
      if (deg.every((v) => v === 0)) continue;
      for (let i = 0; i < 3; i++) { st[kx] = (st[kx] ?? 0) + deg[i] * this.perDeg[m][i][0]; st[ky] = (st[ky] ?? 0) + deg[i] * this.perDeg[m][i][1]; }
    }
    return st;
  }

  /** Image motion (rad, as ScreenAtmosphere jitter) equivalent to the field shift of the mirror state at t. */
  fieldAngle(t) {
    const st = this.state(t);
    let u = 0, v = 0;
    TILTS.forEach((key, j) => { const d = (st[key] ?? 0) - (this.base[key] ?? 0); u += this.D[j][0] * d; v += this.D[j][1] * d; });
    return [this.Minv[0] * u + this.Minv[1] * v, this.Minv[2] * u + this.Minv[3] * v];
  }

  /** Mount pointing (rad): drift, periodic error, pushes. */
  pointing(t) {
    const ev = this.ev, dr = (ev.drift ?? 0) * ARC, pe = ev.pe ? ev.pe.amp * ARC * Math.sin(2 * Math.PI * t / ev.pe.period) : 0;
    let x = dr * t * 0.8 + pe, y = dr * t * 0.6;
    for (const p of this.pushes) { const s = smooth((t - p.t) / 0.3); x += p.d[0] * s; y += p.d[1] * s; }
    return [x, y];
  }

  seeingFactor(t) { let f = 1; for (const s of this.seeingEv) if (t >= s.t && t < s.t + s.dur) f *= s.f; return f; }
  flux(t) { let f = 1; for (const c of this.clouds) if (t + EXP > c.t && t < c.t + c.dur) f *= c.flux; return f; }

  /** Hook the hands into the simulated atmosphere: wobble, image motion of turns and pointing. */
  install(atm) {
    for (const h of this.hands) atm.kick({ t0: h.t, dur: h.dur, amp: h.amp, tau: h.tau ?? 1.2, freq: h.freq ?? 2.5 });
    const base = atm._disturbance.bind(atm), next = atm.next.bind(atm);
    atm._disturbance = (t) => {
      const [x, y] = base(t), tm = atm.t + atm.o.expTime / 2;
      const p = this.pointing(t), f = this.fieldAngle(t), fm = this.fieldAngle(tm);
      // mount pointing: the part not yet in the traced star directions; the mirror state at mid-exposure is in the ray trace
      return [x + p[0] - this.pTraced[0] + f[0] - fm[0], y + p[1] - this.pTraced[1] + f[1] - fm[1]];
    };
    atm.next = (dt) => {
      // decide the re-trace before the exposure's image motion is computed: that motion carries only p - pTraced
      const pm = this.pointing(atm.t + dt + atm.o.expTime / 2);
      if (len([pm[0] - this.pTraced[0], pm[1] - this.pTraced[1]]) > 2 * ARC) { this.pTraced = pm; this.gen++; }
      next(dt); atm.strength *= this.seeingFactor(atm.t + atm.o.expTime / 2); return atm;
    };
  }
}

/** C# plugin core in a child process (experiments/stress_harness). */
class CsCore {
  constructor(sc) {
    const dll = new URL('./stress_harness/bin/Release/net8.0/stress_harness.dll', import.meta.url).pathname;
    this.p = spawn('nice', ['-n', '19', 'dotnet', dll], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, DOTNET_PROCESSOR_COUNT: '1' } });
    this.lines = []; this.buf = '';
    this.p.stdout.on('data', (d) => { this.buf += d; let i; while ((i = this.buf.indexOf('\n')) >= 0) { this.lines.push(JSON.parse(this.buf.slice(0, i))); this.buf = this.buf.slice(i + 1); } });
    this.done = new Promise((res) => this.p.on('close', res));
    this._send({ scope: toCs(sc) });
  }
  async _send(h, pixels = null) {
    const head = Buffer.from(JSON.stringify(h)), n = Buffer.alloc(4);
    n.writeInt32LE(head.length);
    let ok = this.p.stdin.write(n) && this.p.stdin.write(head);
    if (pixels) ok = this.p.stdin.write(Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength));
    if (!ok) await new Promise((r) => this.p.stdin.once('drain', r));
  }
  frame(k, fr, focus, cal, time, h = {}) { return this._send({ k, W: fr.W, H: fr.H, focus, exp: EXP, cal: cal ?? null, time, ...h }, fr.data); }
  async close() { this.p.stdin.end(); await this.done; return this.lines; }
}
// same mapping as experiments/09_export_fixtures.mjs
const screws = (s) => ({ Radius: s.radius, Pitch: s.pitch, Angles: s.angles, Labels: s.labels });
const toCs = (s) => ({
  Name: s.name, D: s.D, F: s.F, F1: s.f1, B: s.b, SecD: s.secD, SecBaffleD: s.secBaffleD, SecBaffleLen: s.secBaffleLen, HoleD: s.holeD,
  PriBaffleD: s.priBaffleD, PriBaffleOD: s.priBaffleOD, PriBaffleLen: s.priBaffleLen, SpiderVanes: s.spiderVanes, SpiderWidth: s.spiderWidth,
  SpiderAngle: s.spiderAngle, SpiderZ: s.spiderZ, FocuserRadius: s.focuserRadius, FocuserZ: s.focuserZ, SecPivot: s.secPivot, PriPivot: s.priPivot,
  Pixel: s.pixel, Bin: s.bin, Nx: s.nx, Ny: s.ny, CamRot: s.camRot, Flattener: !!s.flattener, Lambda: s.lambda,
  PrimaryScrews: screws(s.primaryScrews), SecondaryScrews: screws(s.secondaryScrews), TilterScrews: screws(s.tilterScrews),
});

function engine(seed, wf) {
  const e = new SimEngine({ seed, workflow: wf, focus: FOCUS });
  if (e.sc.bin !== BIN) { e.sc = { ...e.sc, bin: BIN }; e._buildOptics(true); }
  return e;
}

/** One run: a scenario, a workflow, a seed. Returns the per-frame trace. */
export async function run(name, wf, seed, { cs = false, variant = 'new' } = {}) {
  const rng = new RNG(1000 * seed + 17);
  const e = engine(seed, wf);
  // variant 'old': the shake protection before the drift tracking (no learnt drift), same frames otherwise
  if (variant === 'old') e.session.stability = new StabilityMonitor({ maxDriftArcsecPerS: 0 });
  const acc = /^accel(\d+)$/.exec(variant); // accel2 = 0.2" per frame per frame at 3.5 s
  if (acc) e.session.stability = new StabilityMonitor({ maxDriftAccel: +acc[1] / 10 / 3.5 ** 2 });
  const H = new Hands(e, SCENARIOS[name].ev(rng), rng);
  H.install(e.atm);
  const tol = e.tolerance();
  const truthCache = new Map(), frameTruth = new Map();
  const truthOf = (st) => {
    const key = TILTS.map((k) => (st[k] ?? 0).toExponential(6)).join(',');
    if (!truthCache.has(key)) { const t = new RCTelescope({ ...e.sc, ...e.modelError }, st).truth(); truthCache.set(key, { coma: t.coma, centre: t.centre, T: t.T }); }
    return truthCache.get(key);
  };
  const dist = (a, b, k) => len([a[k][0] - b[k][0], a[k][1] - b[k][1]]);
  const diff = (a, b) => Math.max(dist(a, b, 'coma') / tol.coma, dist(a, b, 'centre') / tol.centre, dist(a, b, 'T') / tol.T);
  const core = cs ? new CsCore(e.sc) : null;
  const rows = [];
  const stars0 = e.stars;
  let gen = 0;
  let focusPos = FOCUS, tPrev = -Infinity;
  for (let k = 0; ; k++) {
    const focus = wf === 'auto' ? e.workflow.nextFocus(e.session, focusPos) : FOCUS;
    focusPos = focus;
    e.atm.next(CADENCE);
    const tMid = e.atm.t + EXP / 2;
    if (tMid > H.tEnd) break;
    const st = H.state(tMid);
    if (TILTS.some((key) => Math.abs((st[key] ?? 0) - (e.truth[key] ?? 0)) > 1e-9)) { e.truth = st; e._buildRenderers(); }
    // the mount has moved the field (decided in atm.next, see Hands.install): trace the stars at their new directions
    if (H.gen !== gen) {
      gen = H.gen;
      const pm = H.pTraced;
      e.stars = stars0.map((st0) => { const d = st0.dir; const v = [d[0] / d[2] + pm[0], d[1] / d[2] + pm[1], 1], l = Math.hypot(...v); return { ...st0, dir: v.map((c) => c / l) }; });
      for (const rr of e.renderers.values()) rr.cache.clear();
    }
    const r = e._renderer(focus);
    const fr = r.render(e.stars, e.atm, { seed: 1000 + k + 100000 * seed, expTime: EXP, focusMode: false, scintillation: false, fluxScale: H.flux(e.atm.t) });
    // a camera delivers integers: round and clip like a 16-bit sensor
    for (let i = 0; i < fr.data.length; i++) { const v = Math.round(fr.data[i]); fr.data[i] = v < 0 ? 0 : v > 65535 ? 65535 : v; }
    const now = truthOf(st);
    frameTruth.set(k, now);
    const an = analyseFrame(fr);
    const window0 = e.session.frames.map((f) => f.id); // the window before this frame (for judging a restart)
    const cal = wf === 'auto' ? e.workflow.home : undefined;
    // "I turned a screw" pressed since the previous exposure started: the plugin restarts before its next capture
    const press = H.presses.some((tp) => tp > tPrev && tp <= e.atm.t) ? (variant === 'reset' ? 'reset' : 'restart') : null;
    tPrev = e.atm.t;
    if (press === 'restart') e.session.restart(); else if (press === 'reset') e.session.reset(true);
    if (press) e.workflow.turned();
    const keep = e.session.keepSides = e.workflow.keepSides;
    const m = e.session.addFrame(an, { id: k, focus, exp: EXP, pixMM: r.scope.pixMM, calSide: cal, time: e.atm.t });
    e.workflow.update(e.session, m, focus, tol);
    if (core) await core.frame(k, fr, focus, cal, e.atm.t, { press, keep });
    const stale = e.session.frames.filter((f) => diff(frameTruth.get(f.id), now) > 0.25).length;
    const dropped = m.stability.reset ? Math.max(0, ...window0.map((id) => diff(frameTruth.get(id), now))) : null;
    const meas = m.meas;
    const err = (k2, t2) => (meas ? len([meas[k2][0] - now[k2][0], meas[k2][1] - now[k2][1]]) / t2 : null);
    rows.push({
      k, t: +tMid.toFixed(2), focus, phase: e.workflow.phase, refining: e.workflow.refining, press,
      state: m.stability.state, accept: m.accepted, reset: m.stability.reset, reason: m.stability.reason,
      shift: m.stability.shiftArcsec, drift: m.stability.driftArcsecPerFrame, donuts: an.items.length, smear: an.stats.edgeSmear,
      win: e.session.frames.length, stale, resetDiscards: dropped, mode: m.measMode,
      eComa: err('coma', tol.coma), eCentre: err('centre', tol.centre), eT: err('T', tol.T),
      coma: meas?.coma ?? null, centre: meas?.centre ?? null, T: meas?.T ?? null, tComa: now.coma, tCentre: now.centre, tT: now.T,
      moved: k > 0 ? diff(now, frameTruth.get(k - 1)) : 0,
    });
  }
  const csRows = core ? await core.close() : null;
  return { name, wf, seed, variant, bin: BIN, tol: { coma: tol.coma, centre: tol.centre, T: tol.T }, firstEvent: H.firstEvent, lastEvent: H.lastEvent, presses: H.presses, rows, cs: csRows };
}

// field-shift calibration check: a turned screw (ray trace) and the equivalent image motion must move the field alike
async function check() {
  const e = engine(3, 'manual');
  const H = new Hands(e, {}, new RNG(1));
  const frame = (truth, jit) => {
    e.truth = truth; e._buildRenderers();
    e.atm.next(CADENCE);
    if (jit) e.atm.frame.jitter = e.atm.frame.jitter.map((p) => [p[0] + jit[0], p[1] + jit[1]]);
    const fr = e._renderer(FOCUS).render(e.stars, e.atm, { seed: 5, expTime: EXP, focusMode: false, scintillation: false });
    return framePoints(analyseFrame(fr));
  };
  const asp = 206265 * e.sc.pixel * e.sc.bin * 1e-3 / e.sc.F;
  for (const [m, i, deg] of [['primary', 0, 2], ['secondary', 1, 2], ['tilter', 0, 30]]) {
    const T = new Hands(e, { turns: [{ t: -T0 + 1, dur: 0.1, m, i, deg }] }, new RNG(1));
    const st = T.state(10), f = T.fieldAngle(10);
    const p0 = frame(H.base), p1 = frame(st), p2 = frame(H.base, f);
    const s1 = fieldShift(p0, p1, { tolPx: 3 }), s2 = fieldShift(p0, p2, { tolPx: 3 });
    const fmt = (s) => (s ? `(${(s.dx * asp).toFixed(1)}, ${(s.dy * asp).toFixed(1)})"` : 'none');
    console.log(`${m} ${i} ${deg} deg: turned mirror shifts the field by ${fmt(s1)}, equivalent image motion by ${fmt(s2)}`);
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  if (A.check) await check();
  else {
    const names = !A.scen || A.scen === 'all' ? Object.keys(SCENARIOS) : A.scen.split(',');
    const wfs = (A.wf ?? 'auto,manual').split(','), seeds = +(A.seeds ?? 3), seed0 = +(A.seed0 ?? 1), cs = A.cs === '1';
    // items=name:seed,name:seed (parallel batches) instead of scen x seeds
    const items = A.items ? A.items.split(',').map((x) => x.split(':')).map(([n, s]) => [n, +s])
      : names.flatMap((n) => Array.from({ length: seeds }, (_, i) => [n, seed0 + i]));
    const out = A.out ?? new URL('../results/stress/runs.json', import.meta.url).pathname;
    mkdirSync(dirname(out), { recursive: true });
    const runs = [];
    for (const [name, s] of items) for (const wf of wfs) {
      const t0 = Date.now(), r = await run(name, wf, s, { cs, variant: A.variant ?? 'new' });
      runs.push(r);
      const acc = r.rows.filter((x) => x.t >= r.firstEvent);
      console.log(`${name} ${wf} seed ${s} ${r.variant}: ${r.rows.length} frames, ${(Date.now() - t0) / 1000 | 0} s; after the touch dropped ${acc.filter((x) => !x.accept).length}/${acc.length},`
        + ` restarts ${acc.filter((x) => x.reset).length}, stale accepted ${acc.filter((x) => x.stale && x.accept).length}, max eComa ${Math.max(0, ...acc.filter((x) => x.accept).map((x) => x.eComa ?? 0)).toFixed(2)}`);
      writeFileSync(out, JSON.stringify(runs));
    }
  }
}
