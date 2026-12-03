// How often does the automatic workflow (core/workflow.js) move the focuser, and does it always come to an end?
// The web demo's simulator (8" f/8 RC, APS-C, rendered frames) with the real measurement:
//   rest      nobody touches the telescope: focuser moves and errors in the 100 frames after phase 1
//   tilter    at rest a tilter screw is turned (shakes the telescope, does not move the field), the button "I turned a
//             screw" is not pressed: how long does the old state stay in the measurement?
//   gentle    the same without any shaking
//   pressed   the same as tilter, with the button
//   secondary a secondary screw is turned (shakes, the field jumps, the shake protection restarts by itself)
//   poor      3.5" seeing, 0.5 s exposures
//   sparse    the same with 12 stars: the accuracy goal of phase 1 is out of reach
//   blind     five stars only
//   gusts     the telescope is shaken in every third frame of phase 1
//   storm     ... in every frame
// Usage: node experiments/focuser_moves.mjs [scen=rest,tilter,...] [seeds=4] [seed=0] [out=results/focuser_moves.json]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { SimEngine } from '../demo/engine.js';

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const SCEN = (A.scen ?? 'rest,tilter,gentle,pressed,secondary,poor,sparse,blind,gusts,storm').split(','), SEEDS = +(A.seeds ?? 4), SEED0 = +(A.seed ?? 0);
const CAP = 120, AFTER = 100;
const len = (v) => Math.hypot(v[0], v[1]), sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const mean = (v) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN);

function run(scen, seed) {
  const e = new SimEngine({ seed: 50 + seed, workflow: 'auto', ...(scen === 'poor' || scen === 'sparse' ? { seeing: 'poor', exp: 0.5 } : {}) });
  e._live = () => null; // no magnifier frames needed
  if (scen === 'blind') e.stars = e.stars.slice(0, 5);
  if (scen === 'sparse') e.stars = e.stars.slice(0, 12);
  const rows = [];
  const step = () => {
    const before = e.focusPos, r = e.step();
    const err = r.meas ? { coma: len(sub(r.meas.coma, r.truth.coma)) / r.tol.coma, centre: len(sub(r.meas.centre, r.truth.centre)) / r.tol.centre, T: len(sub(r.meas.T, r.truth.T)) / r.tol.T } : null;
    const row = { n: rows.length, focus: e.focusPos, moved: e.focusPos !== before, phase: r.workflow.phase, mode: r.measMode, state: r.stability.state, reset: r.stability.reset, failure: r.workflow.failure ?? null, refining: r.workflow.refining, donuts: r.nDonuts, a: e.session.count(1), b: e.session.count(-1), err };
    rows.push(row);
    return row;
  };
  let r;
  do {
    if ((scen === 'gusts' && rows.length % 3 === 0) || scen === 'storm') e.atm.kick();
    r = step();
  } while (r.phase === 'measure' && !r.failure && rows.length < CAP);
  const phase1 = { frames: rows.length, ended: r.phase === 'adjust' ? 'adjust' : r.failure ?? 'never', moves: rows.filter((x) => x.moved).length, donuts: rows.map((x) => x.donuts).sort((p, q) => p - q)[rows.length >> 1] };
  if (phase1.ended !== 'adjust' || ['blind', 'gusts', 'storm'].includes(scen)) return { scen, seed, phase1 };
  const part = (k0, k1, from) => {
    const v = rows.slice(from + k0, from + k1), m = v.filter((x) => x.err);
    return { moves: v.filter((x) => x.moved).length, both: v.filter((x) => x.mode === 'both').length, n: v.length, coma: mean(m.map((x) => x.err.coma)), centre: mean(m.map((x) => x.err.centre)), T: mean(m.map((x) => x.err.T)), Tmax: Math.max(...m.map((x) => x.err.T)) };
  };
  const i0 = rows.length;
  if (['rest', 'poor', 'sparse'].includes(scen)) { while (rows.length < i0 + AFTER) step(); return { scen, seed, phase1, after: part(0, AFTER, i0), rows }; }
  while (rows.length < i0 + 40) step();
  const i1 = rows.length, part3 = scen === 'secondary' ? 'secondary' : 'tilter';
  e.turnScrew(part3, 0, scen === 'secondary' ? 1 : 60, scen !== 'gentle'); // tilter 60 deg: 1.74 mrad, 0.58 of the T tolerance
  if (scen === 'pressed') { for (let i = 0; i < 2; i++) step(); e.session.restart(); e.workflow.turned?.(); }
  while (rows.length < i1 + 60) step();
  return { scen, seed, phase1, turnAt: i1, after: { f3_10: part(3, 10, i1), f10_20: part(10, 20, i1), f20_30: part(20, 30, i1), f30_45: part(30, 45, i1), f45_60: part(45, 60, i1) }, rows };
}

const all = [];
for (const s of SCEN) for (let k = SEED0; k < SEED0 + SEEDS; k++) {
  const x = run(s, k);
  all.push(x);
  const f = (o) => `moves ${o.moves}/${o.n} both ${o.both} | coma ${o.coma.toFixed(2)} centre ${o.centre.toFixed(2)} T ${o.T.toFixed(2)} (max ${o.Tmax.toFixed(2)}) tol`;
  console.log(`${s} #${k}: phase 1 ${x.phase1.frames} frames, ${x.phase1.moves} moves -> ${x.phase1.ended} (${x.phase1.donuts} donuts)`);
  if (x.after?.moves !== undefined) console.log('   after: ' + f(x.after));
  else if (x.after) for (const [k2, o] of Object.entries(x.after)) console.log(`   ${k2.padEnd(7)} ${f(o)}`);
}
const out = A.out ?? 'results/focuser_moves.json';
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(all));
