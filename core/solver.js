// From the observables to mirror tilts and screw turns (RC).
//   coma:   field-constant coma, as the hole offset c0 of a donut (sensor mm)
//   centre: centre of the astigmatism pattern on the sensor (mm)
//   T:      focal-plane tilt against the sensor (rad)
//   H:      shadow-centred field point (sensor mm, only for the one-side measurement)
// All of them are computed from the exact optical model (ray tracer), so the Jacobian needs
// only the telescope data. Frame: the sensor frame (u right, v up in the image); the screws
// are given in that frame (where they appear in the image).
import { RCTelescope, solve } from './optics.js';

export const CONTROLS = {
  primary: ['pTiltX', 'pTiltY'],
  secondary: ['sTiltX', 'sTiltY'],
  camera: ['camTiltX', 'camTiltY'],
};
export const OBS = ['coma', 'centre', 'T'];

// Image measurement / geometric hole offset of the coma (simulator calibration over 24 random
// misalignments, both sides, 2" seeing: 0.965, residual 0.27 um rms; experiments/budget_summary.mjs)
export const COMA_CAL = 0.965;

function observe(sc, state) {
  const t = new RCTelescope(sc, state).truth({ n: 5 });
  return { coma: t.coma, centre: t.centre, T: t.T, H: t.H };
}

// Jacobian d(obs)/d(controls), by central differences of the exact optical model
export function jacobian(sc, state = {}, controls = [...CONTROLS.primary, ...CONTROLS.secondary, ...CONTROLS.camera], h = 2e-4) {
  const cols = {};
  for (const c of controls) {
    const p = observe(sc, { ...state, [c]: (state[c] ?? 0) + h });
    const m = observe(sc, { ...state, [c]: (state[c] ?? 0) - h });
    cols[c] = Object.fromEntries(['coma', 'centre', 'T', 'H'].map((k) => [k, [(p[k][0] - m[k][0]) / (2 * h), (p[k][1] - m[k][1]) / (2 * h)]]));
  }
  const ref = observe(sc, state);
  return { cols, ref, controls };
}

// Weighted linear least squares for the control vector: normal equations, solution and covariance
function solveWeighted(controls, rows, rhs, w) {
  const m = controls.length;
  const A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0);
  rows.forEach((r, k) => { for (let i = 0; i < m; i++) { b[i] += w[k] * r[i] * rhs[k]; for (let j = 0; j < m; j++) A[i][j] += w[k] * r[i] * r[j]; } });
  const x = solve(A, b);
  const cov = controls.map((_, i) => solve(A, controls.map((__, j) => (i === j ? 1 : 0))));
  const est = Object.fromEntries(controls.map((c, i) => [c, x[i]]));
  const err = Object.fromEntries(controls.map((c, i) => [c, Math.sqrt(Math.max(0, cov[i][i]))]));
  return { est, err, cov };
}

/** Controls for a target: 'tilter' = both mirrors and the camera tilt (all observables to zero);
 *  'mirrors' = both mirrors only, the focal-plane tilt as well as they can (no tilter). */
export function controlsFor(mode) {
  return mode === 'tilter' ? [...CONTROLS.primary, ...CONTROLS.secondary, ...CONTROLS.camera] : [...CONTROLS.primary, ...CONTROLS.secondary];
}

// Weighted least-squares estimate of the misalignment state from measured observables.
// meas: {coma, eComa, centre, eCentre, T, eT}; target = the perfectly aligned model.
// tol: {coma, centre, T}: in 'mirrors' mode the focal-plane tilt cannot be zeroed together with
// coma and centre; its weight is then limited to its tolerance so that the mirrors do not trade
// coma or centre for it.
export function estimate(J, meas, mode = 'tilter', tol = null) {
  const controls = controlsFor(mode);
  const rows = [], rhs = [], w = [];
  for (const o of OBS) {
    if (!meas[o]) continue;
    for (let k = 0; k < 2; k++) {
      rows.push(controls.map((c) => J.cols[c][o][k]));
      rhs.push(meas[o][k] - J.ref[o][k]);
      let e = meas['e' + o[0].toUpperCase() + o.slice(1)]?.[k] ?? (o === 'T' ? 1e-4 : o === 'coma' ? 1e-4 : 0.1);
      if (mode !== 'tilter' && o === 'T' && tol) e = Math.max(e, tol.T);
      w.push(1 / (e * e));
    }
  }
  const { est, err, cov } = solveWeighted(controls, rows, rhs, w);
  return { est, err, cov, controls };
}

// Observables predicted after applying a correction (undoing est), for the display
export function predictAfter(J, meas, est) {
  const out = {};
  for (const o of OBS) out[o] = [0, 1].map((k) => meas[o][k] - est.controls.reduce((t, c) => t + J.cols[c][o][k] * est.est[c], 0));
  return out;
}

// Tilt of a plate supported by screws -> axial displacement at each screw (mm).
// Rotation R = Ry(ay) Rx(ax): a point (x, y) moves along z by  ax*y - ay*x.
// `sign`: +1 for the primary (moves towards the secondary = +z), -1 for the secondary (moves
// towards the primary = -z): positive displacement = the mirror moves towards the other mirror
// at that screw (push screw in).
export function screwDisplacements(screws, ax, ay, sign = 1, fixed = null) {
  const d = screws.angles.map((deg) => {
    const a = deg * Math.PI / 180, x = screws.radius * Math.cos(a), y = screws.radius * Math.sin(a);
    return sign * (ax * y - ay * x);
  });
  const p = fixed === null ? d.reduce((s, v) => s + v, 0) / d.length : d[fixed];
  return d.map((v) => v - p);
}

// Which way a positive displacement moves the part at a screw (+1 = +z, towards the sky): every
// positive turn is "push screw in": the primary moves towards the secondary, the secondary towards
// the primary, the tilter pushes the camera away from the telescope.
export const SCREW_SIGN = { primary: 1, secondary: -1, tilter: -1 };

// Screw positions as they appear in the image: `deg` = angle of the first screw, 0 = top of the
// image, counted clockwise; the others follow every 120 deg, clockwise (cw = true) or
// anticlockwise in the image. Returns the azimuths in the sensor frame (deg from +u towards +v).
// How to read them off the telescope: hold a hand in front of the aperture at the screw; in the
// intrafocal donut the shadow appears in the direction of that screw (extrafocal: opposite).
export function screwsFromImage(deg, cw = true) {
  return [0, 1, 2].map((k) => { const a = 90 - (deg + (cw ? 1 : -1) * 120 * k); return ((a % 360) + 540) % 360 - 180; });
}

// Correction (undo the estimated tilts) as screw turns; the tilter only in 'tilter' mode
export function correction(sc, est, opts = {}) {
  const fixP = opts.fixPrimary ?? null, fixS = opts.fixSecondary ?? null;
  const dp = screwDisplacements(sc.primaryScrews, -(est.pTiltX ?? 0), -(est.pTiltY ?? 0), SCREW_SIGN.primary, fixP);
  const ds = screwDisplacements(sc.secondaryScrews, -(est.sTiltX ?? 0), -(est.sTiltY ?? 0), SCREW_SIGN.secondary, fixS);
  const mk = (scr, d) => d.map((mm, i) => ({ label: scr.labels[i], angle: scr.angles[i], mm, turns: mm / scr.pitch, deg: 360 * mm / scr.pitch }));
  const out = { primary: mk(sc.primaryScrews, dp), secondary: mk(sc.secondaryScrews, ds), tilter: null };
  if (est.camTiltX !== undefined && sc.tilterScrews) {
    out.tilter = mk(sc.tilterScrews, screwDisplacements(sc.tilterScrews, -est.camTiltX, -est.camTiltY, SCREW_SIGN.tilter));
  }
  return out;
}

/** Tilt (ax, ay) of a part when one of its screws is turned by `deg` (positive = push screw in). */
export function tiltFromScrew(screws, idx, deg, sign) {
  const dz = screws.angles.map((_, i) => (i === idx ? deg / 360 * screws.pitch : 0));
  const rows = screws.angles.map((a) => { const r = a * Math.PI / 180; return [sign * screws.radius * Math.sin(r), -sign * screws.radius * Math.cos(r), 1]; });
  const [ax, ay] = solve(rows, dz);
  return [ax, ay];
}

// One focus side: the field tilt T from the donut-size gradient carries a systematic error that
// depends on the misalignment (size changes that do not flip sign with the focus side cancel only
// between intra and extra). Simulation 8" f/8, APS-C, 60 s: 0.5-0.6 mrad against a fit error of
// 0.2 mrad (experiments/budget_mc.mjs plan=plus|minus|two). Added in quadrature to each component of eT.
export const ONE_SIDE_T_SYS = 0.4e-3;

// The ground-layer seeing is the same for every star of a frame, so it shifts the holes of all donuts
// alike: the coma error falls with the number of frames, not of donuts. The fit error does not see
// that (both sides, 60 s: fit 0.09 um, actual 0.28 um rms). Added in quadrature to each component of
// eComa (mm); with one side at two distances (g0 and c0 separated by the donut size) TWO_COMA_SYS.
export const COMA_SYS = 0.2e-3;
export const TWO_COMA_SYS = 0.6e-3;

// One focus side without calibration: the vignetting at the field edge flattens the donuts
// radially on both sides alike; from one side this cannot be told apart from astigmatism and
// shifts the astigmatism centre (simulation 8" f/8, APS-C: 0.4-0.5 mm rms). Added in quadrature to
// each component of eCentre. With the calibration from a both-side window (or two distances) the smaller
// ONE_SIDE_CENTRE_SYS_CAL remains: a few frames on one side still scatter by ~0.5 mm (experiments/two_phase.mjs).
export const ONE_SIDE_CENTRE_SYS = 0.35;
export const ONE_SIDE_CENTRE_SYS_CAL = 0.2;

// One focus side, one defocus distance: the constant hole offset d0 = sigma*rhoBar*g0 + c0 mixes
// the shadow parallax (-G H) and the coma. Both depend linearly on the mirror tilts, so d0 itself
// is used as observable. It needs the model's shadow reference: a wrong secondary baffle
// position / decentre (hSys, mm on the sensor) becomes a systematic error.
// hRef: calibrated shadow reference of the aligned state (J.ref.H + measured model error, from a
// measurement on both focus sides, see calibrateOneSide); hSys is then that calibration's error.
// centre and T come from the one-side astigmatism and size fits.
export function estimateOneSide(J, fit, G, meas, mode = 'tilter', tol = null, hSys = 1.0, hRef = null) {
  const controls = controlsFor(mode);
  const sr = fit.sigma * fit.rhoBar, kc = COMA_CAL;
  const GH = (h) => [G[0] * h[0] + G[1] * h[1], G[2] * h[0] + G[3] * h[1]];
  const dRef = GH(hRef ?? J.ref.H).map((v, i) => -sr * v + kc * J.ref.coma[i]);
  const sysD = Math.abs(sr) * Math.hypot(G[0], G[1]) * hSys; // systematic part of d0 (mm)
  const rows = [], rhs = [], w = [];
  for (let i = 0; i < 2; i++) {
    rows.push(controls.map((c) => -sr * GH(J.cols[c].H)[i] + kc * J.cols[c].coma[i]));
    rhs.push(fit.d0[i] - dRef[i]);
    w.push(1 / (fit.ed0[i] ** 2 + sysD ** 2));
  }
  for (const o of ['centre', 'T']) {
    if (!meas[o]) continue;
    const eo = meas['e' + o[0].toUpperCase() + o.slice(1)];
    for (let i = 0; i < 2; i++) {
      rows.push(controls.map((c) => J.cols[c][o][i]));
      rhs.push(meas[o][i] - J.ref[o][i]);
      let e = Math.max(eo[i], o === 'T' ? 2e-5 : 0.01);
      if (mode !== 'tilter' && o === 'T' && tol) e = Math.max(e, tol.T);
      w.push(1 / e ** 2);
    }
  }
  const { est, err, cov } = solveWeighted(controls, rows, rhs, w);
  // implied coma for display, error with the full control covariance
  const coma = [0, 1].map((i) => J.ref.coma[i] + controls.reduce((t, c) => t + J.cols[c].coma[i] * est[c], 0));
  const eComa = [0, 1].map((i) => Math.sqrt(Math.max(0, controls.reduce((t, c, a) => t + controls.reduce((t2, c2, bb) => t2 + J.cols[c].coma[i] * cov[a][bb] * J.cols[c2].coma[i], 0), 0))));
  return { est, err, cov, controls, coma, eComa, sysComa: sysD / kc };
}

// Calibration of the shadow reference for later one-side measurements, from a window that has
// both focus sides. fitOne: fitHoleFieldOneSide() on the frames of the side (and distance) that
// will be used later; est: estimate() from the both-side measurement.
// The one-side observable d0 = sigma*rho*g0 + c0 is predicted from est with the model (as in
// estimateOneSide); the difference to the measured d0 is the model error (baffle decentre,
// spider, camera decentre). It stays constant to first order while the screws are turned.
export function calibrateOneSide(J, est, fitOne, G) {
  const kc = COMA_CAL, sr = fitOne.sigma * fitOne.rhoBar;
  const GH = (h) => [G[0] * h[0] + G[1] * h[1], G[2] * h[0] + G[3] * h[1]];
  const pred = [0, 1].map((i) => -sr * GH(J.ref.H)[i] + kc * J.ref.coma[i]
    + est.controls.reduce((t, c) => t + (-sr * GH(J.cols[c].H)[i] + kc * J.cols[c].coma[i]) * est.est[c], 0));
  const dd = [fitOne.d0[0] - pred[0], fitOne.d0[1] - pred[1]];
  // hRef with -sr*G*(hRef - J.ref.H) = dd
  const det = G[0] * G[3] - G[1] * G[2];
  const Gi = [G[3] / det, -G[1] / det, -G[2] / det, G[0] / det];
  const dh = [-(Gi[0] * dd[0] + Gi[1] * dd[1]) / sr, -(Gi[2] * dd[0] + Gi[3] * dd[1]) / sr];
  const ed = Math.hypot(fitOne.ed0[0], fitOne.ed0[1]) / Math.abs(sr) / Math.hypot(G[0], G[1]);
  return { hRef: [J.ref.H[0] + dh[0], J.ref.H[1] + dh[1]], dH: dh, sr, err: Math.max(0.05, 1.5 * ed) };
}

// Imaging tolerances for a design seeing (arcsec): an aberration may blur a star by at most a
// third of the seeing FWHM (blur b, mm on the sensor).
//   coma:   tangential length 3 C_s <= b; the hole offset of a donut is 2 (1 - eps^2) C_s
//   centre: the astigmatism added in the worst corner, 2 alpha |centre| r_corner (rim harmonic,
//           blur diameter twice that) <= b / 2
//   T:      corner defocus T r_corner gives a blur of T r_corner / N <= b
export function tolerances(sc, designSeeing = 2, alpha = null) {
  const scope = new RCTelescope(sc);
  const N = sc.F / sc.D, eps = scope.obstruction;
  const blur = designSeeing / 206265 * sc.F / 3;
  const rCorner = Math.hypot(sc.nx, sc.ny) / 2 * sc.pixel * 1e-3;
  const a = alpha ?? scope.truth({ n: 3 }).alpha[0];
  return {
    coma: 2 * (1 - eps * eps) * blur / 3, centre: blur / 2 / (2 * Math.abs(a) * rCorner), T: blur * N / rCorner,
    blur, rCorner, seeing: designSeeing, alpha: a,
  };
}
