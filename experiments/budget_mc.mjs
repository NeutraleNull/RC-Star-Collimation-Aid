// Monte Carlo for an RC with physical (phase-screen) seeing and a fixed wall-clock budget: how
// accurately are coma, astigmatism centre and focal-plane tilt measured from both focus sides,
// and how far from the tolerances is the telescope after one correction?
// Usage: node experiments/budget_mc.mjs defocus=2.5 exp=2 seeing=2 wind=3 tube=0 flat=0 scope=8 trials=3 seed=1 >> results/mc/run.jsonl
// plan=both (default: alternating +-defocus) | plus | minus (one side, one distance) | two (one
// side at 0.8 and 1.4 x defocus); sdec=0.3: secondary decentre (mm, unknown to the model)
// (one JSON line per trial and time budget; summarise with budget_summary.mjs)
import { RCTelescope, DEFAULT_SCOPE, SCOPE_10 } from '../core/optics.js';
import { Renderer, makeStarField } from '../core/render.js';
import { ScreenAtmosphere } from '../core/turbulence.js';
import { analyseFrame } from '../core/analysis.js';
import { donutSamples } from '../core/fieldfit.js';
import { makeModel, measure } from '../core/session.js';
import { RNG } from '../core/random.js';
import { appendFileSync } from 'node:fs';

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const defocus = +(A.defocus ?? 2.5), exp = +(A.exp ?? 2), seed = +(A.seed ?? 1), trials = +(A.trials ?? 3);
const overhead = 1.5; // s per frame: download + focuser move + settle
const budgets = (A.budgets ?? '30,60,120').split(',').map(Number);
const sensors = { apsc: { pixel: 3.76, nx: 6248, ny: 4176, bin: 2 }, ff: { pixel: 3.76, nx: 9576, ny: 6388, bin: 3 }, small: { pixel: 3.76, nx: 3008, ny: 3008, bin: 2 }, m43: { pixel: 3.76, nx: 4656, ny: 3520, bin: 2 } };
const sensor = sensors[A.sensor ?? 'apsc'];
// the real telescope (truth) may differ from the model the analysis uses: errors in the model
const real = { ...DEFAULT_SCOPE, ...(A.scope === '10' ? SCOPE_10 : {}), ...sensor, flattener: A.flat === '1' };
const modelErr = {};
if (A.pivErr) { modelErr.secPivot = real.secPivot + +A.pivErr; modelErr.priPivot = real.priPivot + +A.pivErr; }
if (A.bErr) modelErr.b = real.b + +A.bErr;
if (A.f1Err) modelErr.f1 = real.f1 * (1 + +A.f1Err);
const model = makeModel({ ...real, ...modelErr });
const rng = new RNG(seed * 104729);
const steps = Math.round(Math.min(40, Math.max(12, 12 * exp)));
const target = A.target ?? 'tilter';
const sign = (v) => v.map((x) => +x.toPrecision(5));
const plan = A.plan ?? 'both', sdec = +(A.sdec ?? 0.3);
// focus of frame number fid (relative to best focus at the sensor centre)
const focusOf = (fid) => (plan === 'plus' ? defocus : plan === 'minus' ? -defocus : plan === 'two' ? (fid % 2 === 0 ? 0.8 : 1.4) * defocus : (fid % 2 === 0 ? defocus : -defocus));

for (let t = 0; t < trials; t++) {
  const u = (a) => rng.uniform(-a, a) * 1e-3;
  const mis = {
    pTiltX: u(0.25), pTiltY: u(0.25), sTiltX: u(0.8), sTiltY: u(0.8), camTiltX: u(1.5), camTiltY: u(1.5),
    // fixed errors the user cannot set: secondary decentre (spider), sensor decentre, spacing
    sDecX: u(1000 * sdec), sDecY: u(1000 * sdec), camDecX: u(500), camDecY: u(500), sDz: +(A.dz ?? 0),
  };
  const base = new RCTelescope(real, mis);
  const truth = base.truth();
  const sep = 2 * defocus / (2 * real.F / real.D) / base.pixMM + 12;
  const stars = makeStarField(base, seed * 100 + t, { n: +(A.stars ?? 90), magMin: 6.5, magMax: 11.5, minSepPx: sep });
  const wind = +(A.wind ?? 3);
  const atm = new ScreenAtmosphere({
    seeing: +(A.seeing ?? 2), expTime: exp, steps, tubeR0: +(A.tube ?? 0) > 0 ? +A.tube : Infinity, tubeV: +(A.tubev ?? 0.25),
    layers: [{ h: 0, frac: 0.6, v: wind, dir: 0.4, delta: 0.02, fine: true }, { h: 8000, frac: 0.4, v: 20, dir: 1.9, delta: 0.04 }],
  }, seed * 1000 + t);
  // the user focuses on the sensor centre, then defocuses by +-defocus
  const rend = new Map();
  const rendAt = (f) => { if (!rend.has(f)) rend.set(f, new Renderer(base.clone({ focus: truth.focus0 + f }), { rays: 4000 })); return rend.get(f); };
  const samples = [], qual = [];
  let time = 0, fid = 0, bi = 0;
  while (bi < budgets.length) {
    const fo = focusOf(fid), r = rendAt(fo);
    atm.next(exp + overhead);
    const fr = r.render(stars, atm, { seed: seed * 1e5 + t * 1000 + fid, scintillation: false });
    const an = analyseFrame(fr);
    qual.push(an.stats);
    samples.push(...donutSamples(an, { id: fid, focus: fo }, r.scope));
    fid++; time += exp + overhead;
    if (fid % 2 === 0 && time >= budgets[bi] - 1e-9) {
      const m = measure(samples, model, { target });
      // dump=file: samples and truth for offline studies of the field models
      if (A.dump) appendFileSync(A.dump, JSON.stringify({ trial: t, seed, budget: budgets[bi], mis, truth: { coma: truth.coma, centre: truth.centre, alpha: truth.alpha, beta: truth.beta, gamma: truth.gamma, T: truth.T, H: truth.H, curv: truth.curv }, samples }) + '\n');
      if (m) {
        const { coma, centre, T } = m.meas, e = m.est.est;
        const st2 = { ...mis };
        for (const c of m.est.controls) st2[c] = (mis[c] ?? 0) - e[c];
        const after = new RCTelescope(real, st2).truth();
        const q = (key) => { const v = qual.map((s) => s[key]).filter(Number.isFinite).sort((a, b) => a - b); return v[v.length >> 1]; };
        const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
        const tol = model.tol;
        console.log(JSON.stringify({
          plan, sdec, measMode: m.measMode, defocus, exp, seeing: +(A.seeing ?? 2), wind, tube: +(A.tube ?? 0), flat: real.flattener, scope: A.scope ?? '8', sensor: A.sensor ?? 'apsc', target, modelErr,
          trial: t, budget: budgets[bi], frames: fid, nSamples: samples.length,
          errComa: d(coma, truth.coma) * 1e3, errCentre: d(centre, truth.centre), errT: d(T, truth.T) * 1e3,
          eComa: Math.hypot(...m.meas.eComa) * 1e3, eCentre: Math.hypot(...m.meas.eCentre), eT: Math.hypot(...m.meas.eT) * 1e3,
          measComa: sign(coma.map((v) => v * 1e3)), trueComa: sign(truth.coma.map((v) => v * 1e3)), measCentre: sign(centre), trueCentre: sign(truth.centre),
          measT: sign(T.map((v) => v * 1e3)), trueT: sign(truth.T.map((v) => v * 1e3)), alphaRatio: +m.meas.alphaRatio.toFixed(4),
          startTol: { coma: Math.hypot(...truth.coma) / tol.coma, centre: Math.hypot(...truth.centre) / tol.centre, T: Math.hypot(...truth.T) / tol.T },
          afterTol: { coma: Math.hypot(...after.coma) / tol.coma, centre: Math.hypot(...after.centre) / tol.centre, T: Math.hypot(...after.T) / tol.T },
          quality: { donuts: q('used'), medR: q('medR'), ringSNR: q('medRingSNR') },
        }));
      }
      bi++;
    }
  }
}
