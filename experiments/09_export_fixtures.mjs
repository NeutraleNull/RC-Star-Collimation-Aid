// Export test fixtures for the C# port: simulated frames (uint16 raw) + truth + results of the
// JS pipeline, plus optical-model reference values. Output: nina/tests/fixtures/
import { RCTelescope, DEFAULT_SCOPE, SCOPE_10 } from '../core/optics.js';
import { Renderer, makeStarField } from '../core/render.js';
import { ScreenAtmosphere } from '../core/turbulence.js';
import { analyseFrame } from '../core/analysis.js';
import { donutSamples } from '../core/fieldfit.js';
import { makeModel, measure, calibrate } from '../core/session.js';
import { tolerances, screwsFromImage, correction } from '../core/solver.js';
import { mkdirSync, writeFileSync } from 'node:fs';

const outDir = new URL('../nina/tests/fixtures/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const sc = { ...DEFAULT_SCOPE, bin: 3 };
const screws = (s) => ({ Radius: s.radius, Pitch: s.pitch, Angles: s.angles, Labels: s.labels });
const toCs = (s) => ({
  Name: s.name, D: s.D, F: s.F, F1: s.f1, B: s.b, SecD: s.secD, SecBaffleD: s.secBaffleD, SecBaffleLen: s.secBaffleLen, HoleD: s.holeD,
  PriBaffleD: s.priBaffleD, PriBaffleOD: s.priBaffleOD, PriBaffleLen: s.priBaffleLen, SpiderVanes: s.spiderVanes, SpiderWidth: s.spiderWidth,
  SpiderAngle: s.spiderAngle, SpiderZ: s.spiderZ, FocuserRadius: s.focuserRadius, FocuserZ: s.focuserZ, SecPivot: s.secPivot, PriPivot: s.priPivot,
  Pixel: s.pixel, Bin: s.bin, Nx: s.nx, Ny: s.ny, CamRot: s.camRot, Flattener: !!s.flattener, Lambda: s.lambda,
  PrimaryScrews: screws(s.primaryScrews), SecondaryScrews: screws(s.secondaryScrews), TilterScrews: screws(s.tilterScrews),
});
const mod = makeModel(sc);
const { J, G } = mod;
// misalignment, including fixed errors the model does not know (secondary and sensor decentre)
const mis = { pTiltX: 0.12e-3, pTiltY: -0.08e-3, sTiltX: 0.45e-3, sTiltY: -0.35e-3, camTiltX: 0.8e-3, camTiltY: -0.5e-3, sDecX: 0.1, sDecY: -0.05, camDecX: 0.2, camDecY: 0.1 };
const base = new RCTelescope(sc, mis);
const truth = base.truth();
const stars = makeStarField(base, 21, { n: 90, magMin: 6.5, magMax: 11, minSepPx: 34 });

const D = 3.0;
const scenarios = { both: [D, -D, D, -D, D, -D], single: [D, D, D, D], two: [0.8 * D, 1.4 * D, 0.8 * D, 1.4 * D] };
const fixtures = { scope: toCs(sc), truth: { coma: truth.coma, centre: truth.centre, alpha: truth.alpha[0], T: truth.T, H: truth.H, focus0: truth.focus0, mis }, scenarios: {} };
const pick = (m) => ({
  mode: m.measMode, coma: m.meas.coma, eComa: m.meas.eComa, centre: m.meas.centre, eCentre: m.meas.eCentre, T: m.meas.T, eT: m.meas.eT,
  alpha: m.meas.alpha, gamma: m.meas.gamma, kIso: m.meas.kIso, curv: m.meas.curv, sysComa: m.meas.sysComa, calibrated: m.meas.calibrated,
  est: m.est.est, advice: m.advice,
});
let bothFrames = null;
const samplesBy = {};
for (const [name, plan] of Object.entries(scenarios)) {
  const atm = new ScreenAtmosphere({ seeing: 2, expTime: 2, steps: 24 }, 77);
  const rend = new Map();
  const samples = [], frames = [], perFrame = [];
  plan.forEach((f, i) => {
    if (!rend.has(f)) rend.set(f, new Renderer(base.clone({ focus: truth.focus0 + f }), { rays: 5000 }));
    atm.next(3.5);
    const fr = rend.get(f).render(stars, atm, { seed: 500 + i, expTime: 2, scintillation: false });
    const file = `${name}_${i}.u16`;
    const buf = Buffer.alloc(fr.W * fr.H * 2);
    for (let k = 0; k < fr.W * fr.H; k++) buf.writeUInt16LE(Math.round(fr.data[k]), 2 * k);
    writeFileSync(outDir + file, buf);
    const an = analyseFrame(fr);
    const s = donutSamples(an, { id: i, focus: f }, rend.get(f).scope);
    samples.push(...s); perFrame.push({ focus: f, samples: s });
    frames.push({ file, W: fr.W, H: fr.H, focus: f, exp: 2, jsDonuts: an.items.length, jsM2: an.items.filter((d) => d.outer.m2).length });
  });
  const m = measure(samples, mod);
  samplesBy[name] = samples;
  const res = { ...pick(m), nSamples: samples.length };
  if (name === 'both') bothFrames = { perFrame, m };
  fixtures.scenarios[name] = { frames, js: res };
  console.log(name, res.mode, 'coma um', res.coma.map((v) => (v * 1e3).toFixed(2)), 'truth', truth.coma.map((v) => (v * 1e3).toFixed(2)),
    'centre', res.centre.map((v) => v.toFixed(2)), 'truth', truth.centre.map((v) => v.toFixed(2)), 'T', res.T.map((v) => (v * 1e3).toFixed(2)), 'samples', samples.length);
}
// calibrated one-side measurement: calibration from the both-side window for the extrafocal side, applied to the
// frames of the 'single' scenario (same side and distance)
{
  const cal = calibrate(bothFrames.perFrame, bothFrames.m, mod, 1);
  fixtures.calibration = { hRef: cal.hRef, dH: cal.dH, sr: cal.sr, err: cal.err, alpha: cal.astig.alpha, even: cal.astig.even };
  const mc = measure(samplesBy.single, mod, { calib: cal });
  fixtures.scenarios.single.jsCal = pick(mc);
  console.log('single, calibrated: coma um', mc.meas.coma.map((v) => (v * 1e3).toFixed(2)), 'centre', mc.meas.centre.map((v) => v.toFixed(2)));
}
// optical model reference values
const states = [{}, { pTiltX: 1e-3 }, { sTiltY: 1e-3 }, { pTiltY: -0.3e-3, sTiltX: 0.6e-3, camTiltX: 0.8e-3, sDecY: 0.2 }];
const tr = (s) => { const t = s.truth(); return { coma: t.coma, centre: t.centre, alpha: t.alpha, beta: t.beta, gamma: t.gamma, T: t.T, curv: t.curv, focus0: t.focus0, H: t.H, G: t.G }; };
const sc10 = { ...DEFAULT_SCOPE, ...SCOPE_10 };
fixtures.optics = {
  scope10: toCs(sc10), scopeFlat: toCs({ ...DEFAULT_SCOPE, flattener: true }),
  default: states.map((st) => ({ state: st, truth: tr(new RCTelescope(DEFAULT_SCOPE, st)) })),
  rc10: states.map((st) => ({ state: st, truth: tr(new RCTelescope(sc10, st)) })),
  flat: states.slice(0, 2).map((st) => ({ state: st, truth: tr(new RCTelescope({ ...DEFAULT_SCOPE, flattener: true }, st)) })),
  design: new RCTelescope(DEFAULT_SCOPE).design,
  theoryG: G, jacobian: J.cols, jacobianRef: J.ref, tolerances: tolerances(sc), tolerances10: tolerances(sc10),
  screwsFromImage: [[0, true], [0, false], [37, true], [250, false]].map(([d, cw]) => ({ deg: d, cw, angles: screwsFromImage(d, cw) })),
  correction: { est: { pTiltX: 0.2e-3, pTiltY: -0.1e-3, sTiltX: 0.5e-3, sTiltY: 0.3e-3, camTiltX: 1e-3, camTiltY: -0.4e-3 }, advice: correction(sc, { pTiltX: 0.2e-3, pTiltY: -0.1e-3, sTiltX: 0.5e-3, sTiltY: 0.3e-3, camTiltX: 1e-3, camTiltY: -0.4e-3 }) },
};
writeFileSync(outDir + 'fixtures.json', JSON.stringify(fixtures, null, 1));
console.log('written', outDir);
