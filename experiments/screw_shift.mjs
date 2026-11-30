// How far does the star field move when a collimation screw is turned, and how much does that change the
// collimation? Exact ray trace, per screw and 1 deg of turn (only that screw moves, the others stay).
// Field shift: chief-ray image of a 5 x 5 grid of stars over 80 % of the sensor (arcsec on the sky): the shift of the
// centre star, the mean shift of the grid (what the shake protection measures: the displacement most star pairs agree
// on) and the largest deviation of a single star from that mean. Change of the field-constant coma, of the
// astigmatism centre and of the focal-plane tilt T, relative to the imaging tolerances (2" design seeing).
// The shake protection restarts the measurement at a shift of more than 6" (jumpArcsec) after a disturbance, and
// takes a frame as steady below 3" (steadyArcsec) against the drift it has learnt.
// Usage: node experiments/screw_shift.mjs
import { RCTelescope, DEFAULT_SCOPE, SCOPE_10 } from '../core/optics.js';
import { tiltFromScrew, tolerances, SCREW_SIGN } from '../core/solver.js';

const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const scopes = { 'RC 8" f/8': { ...DEFAULT_SCOPE }, 'RC 10" f/8': { ...DEFAULT_SCOPE, ...SCOPE_10 } };
const KEYS = { primary: ['primaryScrews', 'pTiltX', 'pTiltY'], secondary: ['secondaryScrews', 'sTiltX', 'sTiltY'], tilter: ['tilterScrews', 'camTiltX', 'camTiltY'] };
const rows = [];
for (const [name, sc] of Object.entries(scopes)) {
  const tol = tolerances(sc);
  const ref = new RCTelescope(sc, {});
  const t0 = ref.truth(), focus0 = t0.focus0;
  const at = (st) => new RCTelescope(sc, { ...st, focus: focus0 });
  const W = ref.width * ref.pixMM / 2 * 0.8, H = ref.height * ref.pixMM / 2 * 0.8;
  const grid = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) grid.push([-W + W * i / 2, -H + H * j / 2]);
  const base = at({});
  const dirs = grid.map((q) => base.directionFor(q));
  const q0 = dirs.map((u) => base.imageOf(u));
  for (const [mirror, [key, kx, ky]] of Object.entries(KEYS)) {
    const screws = sc[key];
    screws.labels.forEach((label, i) => {
      const [ax, ay] = tiltFromScrew(screws, i, 1, SCREW_SIGN[mirror]); // 1 deg of turn
      const st = { [kx]: ax, [ky]: ay };
      const tel = at(st), t = new RCTelescope(sc, st).truth();
      const d = dirs.map((u, k) => { const q = tel.imageOf(u); return [q[0] - q0[k][0], q[1] - q0[k][1]]; });
      const mean = [d.reduce((s, v) => s + v[0], 0) / d.length, d.reduce((s, v) => s + v[1], 0) / d.length];
      const toArc = (mm) => mm / sc.F * 206265;
      const spread = Math.max(...d.map((v) => Math.hypot(v[0] - mean[0], v[1] - mean[1])));
      rows.push({
        scope: name, screw: `${mirror} ${label}`, tiltMrad: +(Math.hypot(ax, ay) * 1e3).toFixed(4),
        centreStar: +toArc(Math.hypot(...d[12])).toFixed(2), fieldShift: +toArc(Math.hypot(...mean)).toFixed(2), spread: +toArc(spread).toFixed(2),
        dComa_tol: +(Math.hypot(t.coma[0] - t0.coma[0], t.coma[1] - t0.coma[1]) / tol.coma).toFixed(3),
        dCentre_tol: +(Math.hypot(t.centre[0] - t0.centre[0], t.centre[1] - t0.centre[1]) / tol.centre).toFixed(3),
        dT_tol: +(Math.hypot(t.T[0] - t0.T[0], t.T[1] - t0.T[1]) / tol.T).toFixed(3),
      });
    });
  }
}
console.table(rows);
