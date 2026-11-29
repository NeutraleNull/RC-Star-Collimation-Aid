// Sensitivities of the RC observables from the exact ray tracer (no images): which screw moves
// what, the tolerances, how well the controls separate, and how robust the solution is against
// a wrong telescope model (pivots, back focus, mirror spacing, conic constants).
// Usage: node experiments/sensitivity.mjs [scope=8|10] [flat=1]
import { DEFAULT_SCOPE, SCOPE_10, RCTelescope } from '../core/optics.js';
import { jacobian, tolerances, estimate, CONTROLS, controlsFor } from '../core/solver.js';
import { solve } from '../core/optics.js';

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const sc = { ...DEFAULT_SCOPE, ...(A.scope === '10' ? SCOPE_10 : {}), flattener: A.flat === '1' };
const scope = new RCTelescope(sc);
const tol = tolerances(sc, 2);
const J = jacobian(sc);
const des = scope.design;
console.log(`# ${sc.name}${sc.flattener ? ' + ideal flattener' : ''}: D ${sc.D}, F ${sc.F}, f1 ${sc.f1}, b ${sc.b} -> m ${des.m.toFixed(3)}, d ${des.d.toFixed(1)} mm, R1 ${des.R1.toFixed(1)}, R2 ${des.R2.toFixed(1)}, K1 ${des.K1.toFixed(4)}, K2 ${des.K2.toFixed(4)}, obstruction ${(scope.obstruction * 100).toFixed(0)} %`);
const t0 = scope.truth();
console.log(`# aligned: astigmatism alpha ${(t0.alpha[0] * 1e6).toFixed(2)} um/mm^2 -> ${(t0.alpha[0] * tol.rCorner ** 2 * 1e3).toFixed(1)} um rim harmonic in the corner (r ${tol.rCorner.toFixed(1)} mm); field curvature ${(t0.curv * tol.rCorner ** 2).toFixed(3)} mm corner defocus`);
console.log(`# tolerances (2" design seeing, blur ${(tol.blur * 1e3).toFixed(1)} um): coma hole offset ${(tol.coma * 1e3).toFixed(2)} um, astigmatism centre ${tol.centre.toFixed(2)} mm, focal-plane tilt ${(tol.T * 1e3).toFixed(2)} mrad`);
const deg = { primary: 360 * sc.primaryScrews.radius * 1e-3 / sc.primaryScrews.pitch, secondary: 360 * sc.secondaryScrews.radius * 1e-3 / sc.secondaryScrews.pitch };
console.log(`# screws: 1 mrad = ${deg.primary.toFixed(0)} deg at the primary (r ${sc.primaryScrews.radius} mm, pitch ${sc.primaryScrews.pitch}), ${deg.secondary.toFixed(1)} deg at the secondary (r ${sc.secondaryScrews.radius} mm, pitch ${sc.secondaryScrews.pitch})`);
console.log('\n| per 1 mrad tilt | coma [um] | centre [mm] | T [mrad] | coma/tol | centre/tol | T/tol |');
console.log('|---|---|---|---|---|---|---|');
const name = { pTiltX: 'Primary (x)', pTiltY: 'Primary (y)', sTiltX: 'Secondary (x)', sTiltY: 'Secondary (y)', camTiltX: 'Camera (x)', camTiltY: 'Camera (y)' };
for (const c of J.controls) {
  const v = J.cols[c], l = (a) => Math.hypot(a[0], a[1]) * 1e-3;
  console.log(`| ${name[c]} | ${(l(v.coma) * 1e3).toFixed(2)} | ${l(v.centre).toFixed(2)} | ${(l(v.T) * 1e3).toFixed(2)} | ${(l(v.coma) / tol.coma).toFixed(2)} | ${(l(v.centre) / tol.centre).toFixed(2)} | ${(l(v.T) / tol.T).toFixed(2)} |`);
}
// per screw degree
console.log('\n| one screw by 10 deg | coma [um] | centre [mm] | T [mrad] |');
console.log('|---|---|---|---|');
for (const [m, scr, cx, cy] of [['primary', sc.primaryScrews, 'pTiltX', 'pTiltY'], ['secondary', sc.secondaryScrews, 'sTiltX', 'sTiltY']]) {
  const sign = m === 'primary' ? 1 : -1;
  const dz = scr.angles.map((_, i) => (i === 0 ? 10 / 360 * scr.pitch * sign : 0));
  const rows = scr.angles.map((a) => { const r = a * Math.PI / 180; return [scr.radius * Math.sin(r), -scr.radius * Math.cos(r), 1]; });
  const [ax, ay] = solve(rows, dz);
  const o = (k) => [J.cols[cx][k][0] * ax + J.cols[cy][k][0] * ay, J.cols[cx][k][1] * ax + J.cols[cy][k][1] * ay];
  const l = (a) => Math.hypot(a[0], a[1]);
  console.log(`| ${m} ${scr.labels[0]} | ${(l(o('coma')) * 1e3).toFixed(2)} | ${l(o('centre')).toFixed(2)} | ${(l(o('T')) * 1e3).toFixed(2)} |`);
}
// separation: per axis 3x3 system (coma, centre, T) x (primary, secondary, camera), normalised by tolerances
const axis = (k, i) => [[J.cols[CONTROLS.primary[k]].coma[i] / tol.coma, J.cols[CONTROLS.secondary[k]].coma[i] / tol.coma, J.cols[CONTROLS.camera[k]].coma[i] / tol.coma],
  [J.cols[CONTROLS.primary[k]].centre[i] / tol.centre, J.cols[CONTROLS.secondary[k]].centre[i] / tol.centre, J.cols[CONTROLS.camera[k]].centre[i] / tol.centre],
  [J.cols[CONTROLS.primary[k]].T[i] / tol.T, J.cols[CONTROLS.secondary[k]].T[i] / tol.T, J.cols[CONTROLS.camera[k]].T[i] / tol.T]].map((r) => r.map((v) => v * 1e-3));
// tilt about x acts on the v components (i = 1)
const M = axis(0, 1);
const inv = [0, 1, 2].map((j) => solve(M, [0, 1, 2].map((i) => (i === j ? 1 : 0))));
console.log('\n# mirror tilt (mrad) needed to correct 1 tolerance of each observable (tilts about x; y is the same by symmetry):');
console.log('| 1 tolerance of | primary | secondary | camera |');
console.log('|---|---|---|---|');
for (const [j, o] of ['coma', 'centre', 'T'].entries()) console.log(`| ${o} | ${inv[j][0].toFixed(3)} | ${inv[j][1].toFixed(3)} | ${inv[j][2].toFixed(3)} |`);
// coma-free combination: secondary tilt per primary tilt that leaves the coma at zero
const k = -J.cols.pTiltX.coma[1] / J.cols.sTiltX.coma[1];
const dC = (J.cols.pTiltX.centre[1] + k * J.cols.sTiltX.centre[1]) * 1e-3, dT = J.cols.pTiltX.T[1] + k * J.cols.sTiltX.T[1];
console.log(`\n# coma-free move: primary 1 mrad + secondary ${k.toFixed(2)} mrad (${(deg.primary).toFixed(0)} deg + ${(k * deg.secondary).toFixed(0)} deg of screw) shifts the astigmatism centre by ${dC.toFixed(2)} mm (${(dC / tol.centre).toFixed(2)} tol) and T by ${dT.toFixed(2)} mrad`);
// coma-free pivot of the secondary: tilt about the vertex plus decentre
{
  const cd = (st) => new RCTelescope(sc, st).truth({ n: 3 }).coma[0];
  // tilt about a point L behind the vertex = tilt about the centre screw + a decentre: find the L
  // where the coma vanishes (bisection)
  let lo = -2000, hi = 2000, f = (Lp) => { const st = { sTiltY: 1e-4, sDecX: -(Lp - sc.secPivot) * 1e-4 }; return cd(st); };
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (Math.sign(f(mid)) === Math.sign(f(lo))) lo = mid; else hi = mid; }
  console.log(`# coma-free pivot of the secondary: ${((lo + hi) / 2).toFixed(0)} mm behind its vertex (centre screw: ${sc.secPivot} mm)`);
}
// robustness: Jacobian from a wrong model, applied iteratively to the true telescope
console.log('\n# iteration with a wrong model (contraction factor per round, max |eig(I - J_model^-1 J_true)|, tilter mode):');
const errs = [
  ['pivots +15 mm', { secPivot: sc.secPivot + 15, priPivot: sc.priPivot + 15 }],
  ['back focus +30 mm', { b: sc.b + 30 }],
  ['primary f1 -3 %', { f1: sc.f1 * 0.97 }],
  ['spacing +2 mm (refocused)', { d: scope.design.d + 2 }],
  ['K1, K2 +5 %', { K1: scope.design.K1 * 1.05, K2: scope.design.K2 * 1.05 }],
  ['pixel 3.76 vs 4.63', { pixel: 4.63 }],
];
const mat = (Jx, ctl) => { const rows = []; for (const o of ['coma', 'centre', 'T']) for (let i = 0; i < 2; i++) rows.push(ctl.map((c) => Jx.cols[c][o][i])); return rows; };
const ctl = controlsFor('tilter');
const Jt = mat(J, ctl);
for (const [label, ov] of errs) {
  const Jm = mat(jacobian({ ...sc, ...ov }), ctl);
  // E = I - Jm^-1 Jt
  const JmInvJt = ctl.map((_, j) => solve(Jm, Jt.map((r) => r[j])));
  const E = ctl.map((_, i) => ctl.map((__, j) => (i === j ? 1 : 0) - JmInvJt[j][i]));
  // power iteration for the spectral radius
  let v = ctl.map(() => 1), lam = 0;
  for (let it = 0; it < 200; it++) { const w = E.map((r) => r.reduce((s, x, j) => s + x * v[j], 0)); const n = Math.hypot(...w) || 1e-30; lam = n / Math.hypot(...v); v = w.map((x) => x / n); }
  console.log(`| ${label} | ${lam.toFixed(3)} |`);
}
