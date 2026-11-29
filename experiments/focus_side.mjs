// Can the focus side be read from the frames themselves? (manual focusing without a focuser; check of the
// focuser direction). Uses the web demo's simulator with seeing.
//   reading   3 reference frames at +3 mm, then single frames on the same / the other side at 1.5-5 mm:
//             readFocusSide must name the side or stay undecided, never name the wrong one
//   orient.   both-side window with correct and with swapped side labels: focusOrientation ~ +1 / -1
// An RC has no field-linear coma, so the side is read at any defocus (no restriction to similar donut sizes).
// Usage: node experiments/focus_side.mjs seeds=2
import { SimEngine } from '../demo/engine.js';
import { analyseFrame } from '../core/analysis.js';
import { donutSamples, holeSlope, readFocusSide, fitHoleField, focusOrientation } from '../core/fieldfit.js';

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const seeds = +(A.seeds ?? 2);
const TESTS = [1.5, 2.0, 3.0, 4.0, 5.0];
const summary = [];

for (const [scopeKey, flattener] of [['rc8', false], ['rc8', true], ['rc10', false]]) {
  const tally = { right: 0, undecided: 0, wrong: 0, orientOk: 0, orientN: 0, scores: [] };
  for (let seed = 1; seed <= seeds; seed++) {
    const e = new SimEngine({ seed, scopeKey, flattener });
    e._live = () => null;
    const u = (a) => e.rng.uniform(-a, a) * 1e-3;
    e.set({ truth: { pTiltX: u(0.2), pTiltY: u(0.2), sTiltX: u(0.7), sTiltY: u(0.7), camTiltX: u(1.5), camTiltY: u(1.5), sDecX: u(200), sDecY: u(200) } });
    const model = e.session.model;
    const frame = (focus, label = focus) => {
      const r = e._renderer(focus);
      e.atm.next(e.exp + 1.5);
      const fr = r.render(e.stars, e.atm, { seed: 1000 + e.frameNo++, expTime: e.exp, scintillation: false });
      return donutSamples(analyseFrame(fr), { id: e.frameNo, focus: label }, { pixMM: r.scope.pixMM });
    };
    const refs = [3, 3, 3].map((f) => ({ ...holeSlope(frame(f), model), sigma: 1 }));
    for (const sgn of [1, -1]) for (const d of TESTS) {
      const s = holeSlope(frame(sgn * d), model);
      const r = s && readFocusSide(s, refs, model.G);
      const k = !r || r.side === 0 ? 'undecided' : r.side === sgn ? 'right' : 'wrong';
      tally[k]++;
      tally.scores.push(`${(sgn * d).toFixed(1)}:${r ? r.score.toFixed(2) : '-'}±${r ? r.err.toFixed(2) : '-'}`);
    }
    // orientation from a both-side window (3 + 3 frames), labels right and swapped
    const both = [3, -3, 3, -3, 3, -3];
    const S = both.map((f) => ({ f, s: frame(f) }));
    for (const swap of [1, -1]) {
      const samples = S.flatMap(({ s }) => s.map((x) => ({ ...x, sigma: x.sigma * swap })));
      const hf = fitHoleField(samples, model);
      const o = hf ? focusOrientation(hf.G, model.G) : NaN;
      tally.orientN++;
      if (Math.sign(o) === swap && Math.abs(o) > 0.5) tally.orientOk++;
      tally.scores.push(`orient(${swap > 0 ? 'right' : 'swapped'}):${o.toFixed(2)}`);
    }
  }
  const row = { scopeKey, flattener, ...tally };
  summary.push(row);
  console.log(`${scopeKey} flattener=${flattener}: right ${tally.right}, undecided ${tally.undecided}, wrong ${tally.wrong}; orientation ${tally.orientOk}/${tally.orientN}`);
  console.log('  ' + tally.scores.join('  '));
}
const wrong = summary.reduce((t, r) => t + r.wrong, 0);
console.log(wrong ? `WRONG READINGS: ${wrong}` : 'no wrong readings');
