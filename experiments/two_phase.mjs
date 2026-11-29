// Automatic workflow in practice (8" f/8 RC, APS-C, 2" seeing), using the web demo's simulator:
//   phase 1   both focus sides, adaptive until coma, astigmatism centre and T are known to 1/4
//             of their tolerance
//   turn      the advised screw turns (primary, secondary, tilter) with 20 % hand error: shake +
//             field jump
//   one side  the calm frames on the home side right after the restart (live feedback)
//   refined   after the other side has been taken in again
// One-side results are evaluated with the calibration from phase 1 (shadow reference,
// astigmatism scale and vignetting) and with the bare model.
// Usage: node experiments/two_phase.mjs trials=12 seed=1 refine=4 [pivErr=15]
// Writes results/two_phase_<tag>.json and prints a summary.
import { mkdirSync, writeFileSync } from 'node:fs';
import { SimEngine } from '../demo/engine.js';
import { measure } from '../core/session.js';

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const trials = +(A.trials ?? 12), seed0 = +(A.seed ?? 1), nRefine = +(A.refine ?? 4);
const len = (v) => Math.hypot(v[0], v[1]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const rows = [];
const tag = A.pivErr ? `piv${A.pivErr}` : 'exact';

for (let t = 0; t < trials; t++) {
  const e = new SimEngine({ seed: seed0 * 100 + t, workflow: 'auto' });
  // the real telescope differs from the model: pivots of the mirror cells further back
  if (A.pivErr) { e.modelError = { secPivot: e.sc.secPivot + +A.pivErr, priPivot: e.sc.priPivot + +A.pivErr }; e._buildRenderers(); }
  e._live = () => null; // no magnifier frames needed
  const u = (a) => e.rng.uniform(-a, a) * 1e-3;
  e.set({ truth: { pTiltX: u(0.2), pTiltY: u(0.2), sTiltX: u(0.7), sTiltY: u(0.7), camTiltX: u(1.5), camTiltY: u(1.5), sDecX: u(200), sDecY: u(200), camDecX: u(400), camDecY: u(400) } });
  let r, guard = 0;
  do { r = e.step(); } while (r.workflow.phase !== 'adjust' && ++guard < 40);
  const err = (x) => ({ coma: len(sub(x.meas.coma, x.truth.coma)) * 1e3, centre: len(sub(x.meas.centre, x.truth.centre)), T: len(sub(x.meas.T, x.truth.T)) * 1e3 });
  const phase1 = { ...err(r), frames: r.frameNo };
  const start = { coma: len(r.truth.coma) / r.tol.coma, centre: len(r.truth.centre) / r.tol.centre, T: len(r.truth.T) / r.tol.T };
  e.applyAdvice(0.2);
  let sawReset = false, dropped = 0, oneSide = null;
  guard = 0;
  while (++guard < 40) {
    r = e.step();
    if (r.stability.reset) sawReset = true;
    if (!sawReset) { dropped++; continue; }
    if (!r.workflow.refining && r.measMode === 'single') {
      // one side, as the user sees it while turning; the same frames with the bare model
      const all = e.session.frames.flatMap((f) => f.samples);
      const bare = measure(all, e.session.model, { target: e.target });
      oneSide = { frames: e.session.frames.length, cal: err(r), bare: err({ meas: bare.meas, truth: r.truth }), eT: len(r.meas.eT) * 1e3, eCentre: len(r.meas.eCentre), calibrated: r.meas.calibrated };
    }
    if (r.workflow.refining && e.session.count(-r.workflow.home) >= nRefine) break;
  }
  const refined = { ...err(r), mode: r.measMode, frames: e.session.frames.length };
  const after = { coma: len(r.truth.coma) / r.tol.coma, centre: len(r.truth.centre) / r.tol.centre, T: len(r.truth.T) / r.tol.T };
  rows.push({ t, start, phase1, sawReset, dropped, oneSide, refined, after, tol: r.tol });
  const f = (x, d = 2) => (x === undefined ? '-' : x.toFixed(d));
  console.log(`#${t} start ${f(start.coma, 1)}/${f(start.centre, 1)}/${f(start.T, 1)} tol | phase 1 (${phase1.frames} frames): coma ${f(phase1.coma)} um centre ${f(phase1.centre)} mm T ${f(phase1.T)} mrad | restart ${sawReset} (dropped ${dropped})`
    + ` | one side (${oneSide?.frames}): cal ${f(oneSide?.cal.coma)}/${f(oneSide?.cal.centre)}/${f(oneSide?.cal.T)} bare ${f(oneSide?.bare.coma)}/${f(oneSide?.bare.centre)}`
    + ` | refined (${refined.frames}, ${refined.mode}): ${f(refined.coma)}/${f(refined.centre)}/${f(refined.T)} | after one turn ${f(after.coma)}/${f(after.centre)}/${f(after.T)} tol`);
}
const rms = (k) => { const v = rows.map(k).filter(Number.isFinite); return Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length); };
const med = (k) => { const v = rows.map(k).filter(Number.isFinite).sort((a, b) => a - b); return v[v.length >> 1]; };
const summary = {
  tag, trials, tol: { coma: rows[0].tol.coma * 1e3, centre: rows[0].tol.centre, T: rows[0].tol.T * 1e3 },
  start: { coma: med((r) => r.start.coma), centre: med((r) => r.start.centre), T: med((r) => r.start.T) },
  phase1: { frames: med((r) => r.phase1.frames), coma: rms((r) => r.phase1.coma), centre: rms((r) => r.phase1.centre), T: rms((r) => r.phase1.T) },
  oneSideCal: { coma: rms((r) => r.oneSide?.cal.coma), centre: rms((r) => r.oneSide?.cal.centre), T: rms((r) => r.oneSide?.cal.T), eT: rms((r) => r.oneSide?.eT), eCentre: rms((r) => r.oneSide?.eCentre) },
  oneSideBare: { coma: rms((r) => r.oneSide?.bare.coma), centre: rms((r) => r.oneSide?.bare.centre), T: rms((r) => r.oneSide?.bare.T) },
  refined: { coma: rms((r) => r.refined.coma), centre: rms((r) => r.refined.centre), T: rms((r) => r.refined.T) },
  afterOneTurn: { coma: med((r) => r.after.coma), centre: med((r) => r.after.centre), T: med((r) => r.after.T), inTol: rows.filter((r) => r.after.coma <= 1 && r.after.centre <= 1 && r.after.T <= 1).length },
  restartDetected: rows.filter((r) => r.sawReset).length, droppedMedian: med((r) => r.dropped),
};
console.log(JSON.stringify(summary, null, 1));
mkdirSync(new URL('../results/', import.meta.url), { recursive: true });
writeFileSync(new URL(`../results/two_phase_${tag}_${seed0}.json`, import.meta.url), JSON.stringify({ summary, rows }, null, 1));
