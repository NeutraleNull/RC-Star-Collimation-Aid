// The automatic workflow rests on one focus side for a while (core/workflow.js): its references on the other side, and on
// the starting side after a renewal, are old when they are used again. Synthetic star positions as in drift_stability.mjs
// (no rendering; core/stability.js and core/workflow.js are driven by a stub of the session's window), 220 frames after
// phase 1 begins:
//   calm      nobody touches the telescope, the mount drifts or has a periodic error: window restarts (all false), dropped
//   turn      a screw is turned by 1 deg at a random frame (wobble or gentle, the field jumps): is it noticed within 12 frames?
// RC 8" f/8 (1624 mm), 3.76 um pixels, binning 2, focus +-3 mm. Field shift per degree of screw turn
// (experiments/screw_shift.mjs): primary 7.8", secondary 10.0", tilter 0 (never noticed by the shake protection).
// Usage: node experiments/rest_references.mjs [root=<project folder with core/>] [dt=3.5,5,8] [seeds=100] [mode=calm,turn]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const root = pathToFileURL(resolve(A.root ?? new URL('..', import.meta.url).pathname) + '/').href;
const { StabilityMonitor } = await import(root + 'core/stability.js');
const { Workflow } = await import(root + 'core/workflow.js');
const { RNG } = await import(root + 'core/random.js');
const BIN = 2, ASP = 206265 * 0.00376 * BIN / 1624, W = 6248 / BIN, H = 4176 / BIN, EXP = 2, FRAMES = 220, WIN = 20;
const PRIMARY = 7.8, SECONDARY = 10.0, SEEDS = +(A.seeds ?? 100), DTS = (A.dt ?? '3.5,5,8').split(',').map(Number), MODES = (A.mode ?? 'calm,turn').split(',');
const tol = { coma: 0.18, centre: 2, T: 0.6e-3 };

function run({ drift = 0, peAmp = 0, pePeriod = 288, dt, seed, turn = null }) {
  const rng = new RNG(seed);
  const stars = Array.from({ length: 40 }, () => ({ x: 100 + rng.uniform() * (W - 200), y: 100 + rng.uniform() * (H - 200), w: 1 + rng.uniform() * 9 }));
  const mon = new StabilityMonitor(), wf = new Workflow('auto');
  wf.start(3);
  const ses = { o: { window: WIN }, frames: [], calib: null, keepSides: false, stability: mon, count(s) { return this.frames.filter((f) => Math.sign(f) === s).length; } };
  const kTurn = turn ? 30 + Math.floor(rng.uniform() * 120) : Infinity;
  const pos = (t) => [drift * t * 0.8 + peAmp * Math.sin(2 * Math.PI * t / pePeriod), drift * t * 0.6];
  let focus = 3, dropped = 0, resets = 0, detected = false, frames = 0, prevFocus = null, moves = 0;
  for (let k = 0; k < FRAMES; k++) {
    const t = k * dt;
    focus = wf.nextFocus(ses, focus);
    if (focus !== prevFocus && k > 30) moves++;
    prevFocus = focus;
    let [ox, oy] = pos(t + EXP / 2);
    const [ax, ay] = pos(t), [bx, by] = pos(t + EXP), motion = Math.hypot(bx - ax, by - ay) / ASP;
    let smear = 0.1 + 0.015 * motion * motion;
    const tTurn = kTurn * dt + 0.5 * dt;
    if (turn && t + EXP / 2 >= tTurn) {
      oy -= turn.offset;
      if (!turn.gentle && t < tTurn + 7) smear += 3; // wobble for 7 s
    }
    ox += rng.gauss() * 0.5; oy += rng.gauss() * 0.5;
    const points = stars.map((s) => ({ x: s.x + ox / ASP + rng.gauss() * 0.15, y: s.y + oy / ASP + rng.gauss() * 0.15, w: s.w }));
    const r = mon.update({ focus, points, smear, arcsecPerPx: ASP, time: t });
    if (r.reset) ses.frames = [];
    if (r.accept) ses.frames.push(focus);
    while (ses.frames.length > WIN) {
      const a = ses.count(1), b = ses.count(-1);
      ses.frames.splice(!ses.keepSides || a === b ? 0 : Math.max(0, ses.frames.findIndex((f) => Math.sign(f) === (a > b ? 1 : -1))), 1);
    }
    const a = ses.count(1), b = ses.count(-1), n = Math.max(1, a + b), both = a > 0 && b > 0;
    const e = 0.06 / Math.sqrt(n), meas = both ? { eComa: [e, 0], eCentre: [0.5, 0], eT: [2e-4 / Math.sqrt(n) * 2, 0] } : null;
    wf.update(ses, { accepted: r.accept, donuts: 40, stability: r, measMode: both ? 'both' : 'single', meas }, focus, tol);
    ses.keepSides = !!wf.keepSides;
    if (k > 30) { frames++; if (!r.accept) dropped++; }
    if (r.reset) { resets++; if (k >= kTurn && k <= kTurn + 12) detected = true; }
  }
  return { frames, dropped, resets, detected, moves };
}

const CALM = [{ n: 'no drift' }, { n: 'drift 0.25', drift: 0.25 }, { n: 'drift 0.5', drift: 0.5 }, { n: 'drift 0.75', drift: 0.75 },
  { n: 'PE +-20"/288 s + 0.1', drift: 0.1, peAmp: 20, pePeriod: 288 }, { n: 'PE +-10"/288 s + 0.1', drift: 0.1, peAmp: 10, pePeriod: 288 }, { n: 'PE +-20"/480 s + 0.1', drift: 0.1, peAmp: 20, pePeriod: 480 }];
const sc = { none: {}, drift: { drift: 0.5 }, pe: { drift: 0.1, peAmp: 20, pePeriod: 288 } };
const out = [];
for (const dt of DTS) {
  if (MODES.includes('calm')) for (const s of CALM) {
    let d = 0, r = 0, f = 0, m = 0;
    for (let seed = 1; seed <= Math.min(SEEDS, 40); seed++) { const x = run({ ...s, dt, seed }); d += x.dropped; r += x.resets; f += x.frames; m += x.moves; }
    const N = Math.min(SEEDS, 40);
    out.push({ mode: 'calm', dt, name: s.n, resetsPerRun: +(r / N).toFixed(2), dropped: +(100 * d / f).toFixed(1), moves100: +(100 * m / f).toFixed(0) });
  }
  if (MODES.includes('turn')) for (const [dn, d] of Object.entries(sc)) for (const [name, offset] of [['secondary 1 deg', SECONDARY], ['primary 1 deg', PRIMARY]]) for (const gentle of [false, true]) {
    let hit = 0, extra = 0;
    for (let seed = 1; seed <= SEEDS; seed++) { const x = run({ ...d, dt, seed: 500 + seed, turn: { offset, gentle } }); if (x.detected) hit++; extra += x.resets; }
    out.push({ mode: 'turn', dt, name: `${name}${gentle ? ' gentle' : ''}, ${dn}`, detected: hit, of: SEEDS, resetsPerRun: +(extra / SEEDS).toFixed(2) });
  }
}
console.log(JSON.stringify(out));
