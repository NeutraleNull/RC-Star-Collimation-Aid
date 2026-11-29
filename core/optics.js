// Exact 3D ray tracer for a Ritchey–Chrétien (or any two-mirror Cassegrain) telescope with
// misalignments. Dependency-free ES module (runs in Node and in the browser).
//
// Telescope frame (mm):
//   z = optical axis, primary vertex at the origin, sky towards +z
//   x, y transverse. Seen from behind the telescope (looking towards the sky) with +y up,
//   +x points to the left (right-handed frame).
// Light enters going -z, hits the concave primary, goes up to the convex secondary at z = d,
// comes back down through the hole of the primary and focuses at z = -b (back focus).
//
// Sensor frame: e_u = +x, e_v = +y for camRot = 0 (rotated by camRot about the axis).
// Pixel coordinates: col = W/2 + u/pix, row = H/2 - v/pix.
// The sensor normal n points away from the secondary (-z): moving the sensor by +focus along n
// goes extrafocal.
//
// Both mirrors are conic sections  r^2 - 2 R z + (1 + K) z^2 = 0  (z from the vertex, R > 0:
// centre of curvature on the +z side). The concave primary and the convex secondary both have
// their centre of curvature towards the sky in this frame.

// Ritchey–Chrétien design from focal length F, primary focal length f1 and back focus b
// (primary vertex to focal plane, behind the primary). m = secondary magnification,
// d = mirror separation, q = secondary to focus. Conics: aplanatic (no spherical aberration,
// no coma) to third order.
export function rcDesign({ F, f1, b }) {
  const m = F / f1;
  const d = (F - b) / (m + 1);
  const p = f1 - d, q = d + b;
  const R1 = 2 * f1, R2 = 2 * q / (m - 1);
  const K1 = -1 - 2 / m ** 3 * q / d;
  const K2 = -1 - 2 / (m - 1) ** 3 * (m * (2 * m - 1) + q / d);
  return { m, d, p, q, R1, R2, K1, K2 };
}

// 8" f/8 RC (typical of the common 203/1624 truss and tube RCs): primary f/3, back focus 230 mm
export const DEFAULT_SCOPE = {
  name: 'RC 8" f/8',
  D: 203,              // primary diameter (aperture stop)
  F: 1624,             // system focal length
  f1: 609,             // primary focal length
  b: 230,              // back focus: primary vertex to focal plane
  // design overrides (null = Ritchey–Chrétien from F, f1, b)
  R1: null, R2: null, K1: null, K2: null, d: null,
  secD: 84,            // secondary mirror diameter
  secBaffleD: 94,      // secondary baffle (central obstruction) diameter
  secBaffleLen: 15,    // the baffle tube reaches this far from the secondary towards the primary
  holeD: 56,           // hole of the primary
  priBaffleD: 52,      // primary baffle tube, inner (clear) diameter
  priBaffleOD: 56,     // ... outer diameter
  priBaffleLen: 120,   // ... reaches this far in front of the primary vertex
  spiderVanes: 4,
  spiderWidth: 2.0,
  spiderAngle: 45,     // deg
  spiderZ: 30,         // spider plane above the secondary vertex
  focuserRadius: 24,   // clear radius of the drawtube (2")
  focuserZ: [-60, -140], // drawtube apertures along z (behind the primary)
  secPivot: 20,        // the secondary tilts about the centre screw tip, this far behind its vertex
  priPivot: 25,        // the primary cell tilts about this depth behind the vertex
  pixel: 3.76, bin: 2, nx: 6248, ny: 4176,
  camRot: 0,           // deg, rotation of the camera about the optical axis
  flattener: false,    // ideal field flattener attached to the camera (removes the field curvature)
  lambda: 550e-6,
  // Collimation screws, telescope-frame azimuth (deg, from +x towards +y). Primary: three
  // push-pull pairs; secondary: three push-pull screws around a centre screw.
  // Angles: as they appear in the image, see screwsFromImage() in solver.js (here: A, 1 and I at
  // the top of the image, B, 2, II clockwise after them). The tilter is a tilt adapter between
  // focuser and camera with three push-pull screws.
  primaryScrews: { radius: 80, pitch: 0.8, angles: [90, -30, -150], labels: ['A', 'B', 'C'] },
  secondaryScrews: { radius: 14, pitch: 0.5, angles: [90, -30, -150], labels: ['1', '2', '3'] },
  tilterScrews: { radius: 32, pitch: 0.5, angles: [90, -30, -150], labels: ['I', 'II', 'III'] },
};

// 10" f/8 RC
export const SCOPE_10 = {
  name: 'RC 10" f/8', D: 254, F: 2032, f1: 762, b: 250,
  secD: 104, secBaffleD: 114, holeD: 66, priBaffleD: 62, priBaffleOD: 66, priBaffleLen: 150,
  primaryScrews: { radius: 100, pitch: 0.8, angles: [90, -30, -150], labels: ['A', 'B', 'C'] },
  secondaryScrews: { radius: 16, pitch: 0.5, angles: [90, -30, -150], labels: ['1', '2', '3'] },
};

export const ZERO_STATE = {
  pTiltX: 0, pTiltY: 0,     // primary rotation about x / y (rad), about the cell pivot
  pDecX: 0, pDecY: 0,       // primary decentre (mm)
  sTiltX: 0, sTiltY: 0,     // secondary rotation about x / y (rad), about the centre screw
  sDecX: 0, sDecY: 0,       // secondary decentre (mm), e.g. spider not centred
  sDz: 0,                   // secondary axial error (mm, + = further from the primary)
  camTiltX: 0, camTiltY: 0, // camera / tilter rotation about x / y (rad), about the sensor centre
  camDecX: 0, camDecY: 0,   // sensor decentre (mm)
  focus: 0,                 // sensor displacement from the design focus (mm), + = extrafocal
};

// R = Ry(ay) * Rx(ax), row major
function rotYX(ax, ay) {
  const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay);
  return [cy, sy * sx, sy * cx, 0, cx, -sx, -sy, cy * sx, cy * cx];
}
const mul = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };

// A rigidly misaligned conic mirror: local (aligned) frame -> world by R about the pivot C.
function makeMirror(R, K, vertex, Rot, C) {
  return { R, K, V: vertex, Rot, C };
}

// Intersect the ray (o, d) with a mirror and reflect it in place. Returns the local hit point
// [x, y] relative to the mirror axis (for the aperture test), or null if it misses.
function hitMirror(m, ray) {
  const Rm = m.Rot, C = m.C;
  // world -> local: l = Rm^T (w - C) + C
  const w0 = ray[0] - C[0], w1 = ray[1] - C[1], w2 = ray[2] - C[2];
  const lx = Rm[0] * w0 + Rm[3] * w1 + Rm[6] * w2 + C[0] - m.V[0];
  const ly = Rm[1] * w0 + Rm[4] * w1 + Rm[7] * w2 + C[1] - m.V[1];
  const lz = Rm[2] * w0 + Rm[5] * w1 + Rm[8] * w2 + C[2] - m.V[2];
  const dx = Rm[0] * ray[3] + Rm[3] * ray[4] + Rm[6] * ray[5];
  const dy = Rm[1] * ray[3] + Rm[4] * ray[4] + Rm[7] * ray[5];
  const dz = Rm[2] * ray[3] + Rm[5] * ray[4] + Rm[8] * ray[5];
  const k1 = 1 + m.K, R = m.R;
  const A = dx * dx + dy * dy + k1 * dz * dz;
  const B = 2 * (lx * dx + ly * dy + k1 * lz * dz) - 2 * R * dz;
  const Cq = lx * lx + ly * ly + k1 * lz * lz - 2 * R * lz;
  let t;
  if (Math.abs(A) < 1e-14) t = -Cq / B;
  else {
    const disc = B * B - 4 * A * Cq;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    const q = -0.5 * (B + (B >= 0 ? sq : -sq));
    const t1 = q / A, t2 = Cq / q;
    // the branch through the vertex: smallest |z| at the hit point
    const z1 = lz + t1 * dz, z2 = lz + t2 * dz;
    const ok1 = t1 > 1e-9, ok2 = t2 > 1e-9;
    if (ok1 && ok2) t = Math.abs(z1) < Math.abs(z2) ? t1 : t2;
    else if (ok1) t = t1; else if (ok2) t = t2; else return null;
  }
  if (!(t > 1e-9) || !Number.isFinite(t)) return null;
  const hx = lx + t * dx, hy = ly + t * dy, hz = lz + t * dz;
  let nx = hx, ny = hy, nz = k1 * hz - R;
  const nl = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
  const dd = dx * nx + dy * ny + dz * nz;
  const rx = dx - 2 * dd * nx, ry = dy - 2 * dd * ny, rz = dz - 2 * dd * nz;
  // back to world
  const px = hx + m.V[0] - C[0], py = hy + m.V[1] - C[1], pz = hz + m.V[2] - C[2];
  ray[0] = Rm[0] * px + Rm[1] * py + Rm[2] * pz + C[0];
  ray[1] = Rm[3] * px + Rm[4] * py + Rm[5] * pz + C[1];
  ray[2] = Rm[6] * px + Rm[7] * py + Rm[8] * pz + C[2];
  ray[3] = Rm[0] * rx + Rm[1] * ry + Rm[2] * rz;
  ray[4] = Rm[3] * rx + Rm[4] * ry + Rm[5] * rz;
  ray[5] = Rm[6] * rx + Rm[7] * ry + Rm[8] * rz;
  return [hx, hy];
}

export class RCTelescope {
  constructor(scope = {}, state = {}) {
    this.sc = { ...DEFAULT_SCOPE, ...scope };
    const des = rcDesign(this.sc);
    this.design = {
      ...des, R1: this.sc.R1 ?? des.R1, R2: this.sc.R2 ?? des.R2, K1: this.sc.K1 ?? des.K1, K2: this.sc.K2 ?? des.K2, d: this.sc.d ?? des.d,
    };
    this.setState(state);
  }

  clone(stateOverride = {}) {
    return new RCTelescope(this.sc, { ...this.st, ...stateOverride });
  }

  setState(state) {
    this.st = { ...ZERO_STATE, ...state };
    this._prepare();
    this._ref = null; // aligned reference system (ideal flattener, plate scale)
    this._M = null;
  }

  get pixMM() { return this.sc.pixel * this.sc.bin * 1e-3; }
  get width() { return Math.floor(this.sc.nx / this.sc.bin); }
  get height() { return Math.floor(this.sc.ny / this.sc.bin); }
  /** Linear central obstruction (secondary baffle / aperture). */
  get obstruction() { return this.sc.secBaffleD / this.sc.D; }

  _prepare() {
    const sc = this.sc, st = this.st, des = this.design;
    const d = des.d + st.sDz;
    // primary: tilts about a pivot behind the vertex
    const Rp = rotYX(st.pTiltX, st.pTiltY);
    this.prim = makeMirror(des.R1, des.K1, [st.pDecX, st.pDecY, 0], Rp, [st.pDecX, st.pDecY, -sc.priPivot]);
    // secondary: tilts about the centre screw tip behind it; its baffle and the spider hub move with it
    const Rs = rotYX(st.sTiltX, st.sTiltY);
    const sPiv = [st.sDecX, st.sDecY, d + sc.secPivot];
    this.sec = makeMirror(des.R2, des.K2, [st.sDecX, st.sDecY, d], Rs, sPiv);
    const tr = (p) => add(mul(Rs, sub(p, sPiv)), sPiv);
    // obstruction: secondary baffle = cylinder from the mirror plane down to d - secBaffleLen
    this.baffle = [tr([st.sDecX, st.sDecY, d]), tr([st.sDecX, st.sDecY, d - sc.secBaffleLen])];
    this.spiderZ = d + sc.spiderZ;
    this.hub = [st.sDecX, st.sDecY];
    // camera: sensor centre, normal (away from the secondary), in-plane axes
    const Rc = rotYX(st.camTiltX, st.camTiltY);
    const r = sc.camRot * Math.PI / 180, cr = Math.cos(r), sr = Math.sin(r);
    this.cP = [st.camDecX, st.camDecY, -sc.b - st.focus];
    this.cN = mul(Rc, [0, 0, -1]);
    this.cU = mul(Rc, [cr, sr, 0]);
    this.cV = mul(Rc, [-sr, cr, 0]);
    this.cRot = Rc;
    this.vanes = [];
    for (let k = 0; k < sc.spiderVanes; k++) {
      const a = (sc.spiderAngle + k * 360 / sc.spiderVanes) * Math.PI / 180;
      this.vanes.push([Math.cos(a), Math.sin(a)]);
    }
    this._ray = new Float64Array(6);
  }

  // Trace one ray. P = start point, d = unit direction (travelling down, -z).
  // flags: 1 = apply obstruction (baffles, spider, primary hole), 2 = apply vignetting (mirror
  // edges, primary baffle tube, drawtube).
  // out: [u, v, du/dn, dv/dn] on the sensor (position in mm, in-plane slopes);
  // returns 0 ok, else where the ray was lost: 1 obstruction, 2 primary, 3 secondary, 4 baffle/drawtube
  traceFrom(P, d, flags, out) {
    const sc = this.sc;
    const ray = this._ray;
    ray[0] = P[0]; ray[1] = P[1]; ray[2] = P[2]; ray[3] = d[0]; ray[4] = d[1]; ray[5] = d[2];
    if (flags & 1) {
      // spider vanes (fixed to the tube, hub at the secondary decentre)
      const t0 = (this.spiderZ - ray[2]) / ray[5];
      const x0 = ray[0] + t0 * ray[3] - this.hub[0], y0 = ray[1] + t0 * ray[4] - this.hub[1];
      const hw = sc.spiderWidth / 2;
      for (const [cv, sv] of this.vanes) {
        const along = x0 * cv + y0 * sv, perp = -x0 * sv + y0 * cv;
        if (along > 0 && Math.abs(perp) < hw && along < sc.D) return 1;
      }
      // secondary baffle (two end discs of the cylinder)
      const rb2 = (sc.secBaffleD / 2) ** 2;
      for (const c of this.baffle) {
        const t = (c[2] - ray[2]) / ray[5];
        const x = ray[0] + t * ray[3] - c[0], y = ray[1] + t * ray[4] - c[1];
        if (x * x + y * y < rb2) return 1;
      }
      // primary baffle tube from the outside (incoming light)
      {
        const t = (sc.priBaffleLen - ray[2]) / ray[5];
        const x = ray[0] + t * ray[3], y = ray[1] + t * ray[4];
        if (x * x + y * y < (sc.priBaffleOD / 2) ** 2) return 1;
      }
    }
    // --- primary ---
    const hp = hitMirror(this.prim, ray);
    if (!hp) return 2;
    {
      const r2 = hp[0] * hp[0] + hp[1] * hp[1];
      if ((flags & 2) && r2 > (sc.D / 2) ** 2) return 2;
      if ((flags & 1) && r2 < (sc.holeD / 2) ** 2) return 1;
    }
    // --- secondary ---
    const hs = hitMirror(this.sec, ray);
    if (!hs) return 3;
    if ((flags & 2) && hs[0] * hs[0] + hs[1] * hs[1] > (sc.secD / 2) ** 2) return 3;
    if (!(ray[5] < 0)) return 3;
    // --- primary baffle tube (inside) and drawtube ---
    if (flags & 2) {
      const rb2 = (sc.priBaffleD / 2) ** 2;
      for (const z of [sc.priBaffleLen, 0]) {
        const t = (z - ray[2]) / ray[5];
        const x = ray[0] + t * ray[3], y = ray[1] + t * ray[4];
        if (x * x + y * y > rb2) return 4;
      }
      const rf2 = sc.focuserRadius ** 2;
      for (const z of sc.focuserZ) {
        const t = (z - ray[2]) / ray[5];
        const x = ray[0] + t * ray[3] - this.st.camDecX, y = ray[1] + t * ray[4] - this.st.camDecY;
        if (x * x + y * y > rf2) return 4;
      }
    }
    // --- sensor ---
    const cn = this.cN, cp = this.cP;
    const dn = ray[3] * cn[0] + ray[4] * cn[1] + ray[5] * cn[2];
    const t2 = ((cp[0] - ray[0]) * cn[0] + (cp[1] - ray[1]) * cn[1] + (cp[2] - ray[2]) * cn[2]) / dn;
    const hx = ray[0] + t2 * ray[3] - cp[0], hy = ray[1] + t2 * ray[4] - cp[1], hz = ray[2] + t2 * ray[5] - cp[2];
    out[0] = hx * this.cU[0] + hy * this.cU[1] + hz * this.cU[2];
    out[1] = hx * this.cV[0] + hy * this.cV[1] + hz * this.cV[2];
    const du = ray[3] * this.cU[0] + ray[4] * this.cU[1] + ray[5] * this.cU[2];
    const dv = ray[3] * this.cV[0] + ray[4] * this.cV[1] + ray[5] * this.cV[2];
    out[2] = du / dn; out[3] = dv / dn;
    return 0;
  }

  // Ray from a star in direction u (unit vector pointing to the star) that would cross z = 0 at
  // (px, py) if it were not deflected. (px, py) are entrance-pupil coordinates in mm.
  tracePupil(px, py, u, flags, out) {
    const L = (this.design.d + this.sc.spiderZ + 100) / u[2];
    const P = [px + u[0] * L, py + u[1] * L, u[2] * L];
    return this.traceFrom(P, [-u[0], -u[1], -u[2]], flags, out);
  }

  // Chief ray through the pupil centre, no obstruction / vignetting -> [u, v]
  imageOf(u) {
    const out = [0, 0, 0, 0];
    this.tracePupil(0, 0, u, 0, out);
    return [out[0], out[1]];
  }

  // Plate-scale matrix (mm on sensor per rad of star direction) of the aligned system
  plateScale() {
    if (this._M) return this._M;
    const ref = this.refSystem();
    const h = 1e-4;
    const q0 = ref.imageOf([0, 0, 1]);
    const qx = ref.imageOf(norm([h, 0, 1]));
    const qy = ref.imageOf(norm([0, h, 1]));
    const M = [(qx[0] - q0[0]) / h, (qy[0] - q0[0]) / h, (qx[1] - q0[1]) / h, (qy[1] - q0[1]) / h];
    const det = M[0] * M[3] - M[1] * M[2];
    this._M = { M, Minv: [M[3] / det, -M[1] / det, -M[2] / det, M[0] / det] };
    return this._M;
  }

  // Direction of the star whose chief ray lands at sensor position q = [u, v] (mm)
  directionFor(q) {
    const { Minv } = this.plateScale();
    let ax = Minv[0] * q[0] + Minv[1] * q[1], ay = Minv[2] * q[0] + Minv[3] * q[1];
    for (let i = 0; i < 6; i++) {
      const qq = this.imageOf(norm([ax, ay, 1]));
      const eu = q[0] - qq[0], ev = q[1] - qq[1];
      ax += Minv[0] * eu + Minv[1] * ev; ay += Minv[2] * eu + Minv[3] * ev;
      if (Math.abs(eu) + Math.abs(ev) < 1e-9) break;
    }
    return norm([ax, ay, 1]);
  }

  // Perfectly aligned reference system with the same optics, design focus
  refSystem() {
    if (!this._ref) {
      const allZero = Object.keys(ZERO_STATE).every((k) => this.st[k] === 0);
      this._ref = allZero ? this : new RCTelescope(this.sc, {});
    }
    return this._ref;
  }

  // Trace a bundle of rays for one star.
  // pupil: {x: Float64Array, y: Float64Array, n} in mm (entrance pupil)
  // Returns {u, v, su, sv, ok, n, chief}: positions on the sensor (mm) and in-plane slopes.
  traceStar(u, pupil, opts = {}) {
    const flags = opts.flags ?? 3;
    const n = pupil.n;
    const U = new Float64Array(n), V = new Float64Array(n), SU = new Float64Array(n), SV = new Float64Array(n);
    const ok = new Uint8Array(n);
    const out = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const code = this.tracePupil(pupil.x[i], pupil.y[i], u, flags, out);
      if (code === 0) { U[i] = out[0]; V[i] = out[1]; SU[i] = out[2]; SV[i] = out[3]; ok[i] = 1; }
    }
    const chief = this.imageOf(u);
    if (this.sc.flattener && opts.flattener !== false) {
      // ideal flattener fixed to the camera: refocuses every field point of the aligned system onto
      // the design focal plane (removes the field curvature; astigmatism and all misalignment
      // effects remain)
      const dz = this.refSystem()._flatCurve(chief);
      for (let i = 0; i < n; i++) if (ok[i]) { U[i] += dz * SU[i]; V[i] += dz * SV[i]; }
    }
    return { u: U, v: V, su: SU, sv: SV, ok, n, chief };
  }

  // Best-focus offset of the aligned system at sensor position q relative to the axis (mm), for
  // the ideal flattener. Cached on a coarse grid with bilinear interpolation.
  _flatCurve(q) {
    if (!this._flat) {
      // the field curvature of the aligned RC is rotationally symmetric: tabulate over the radius
      const rMax = Math.hypot(this.width, this.height) * this.pixMM * 0.75 + 5, n = 24;
      const ring = makeRing(this.sc.D / 2 * 0.75, 24);
      const f0 = this.bestFocusAt([0, 0], ring, false);
      const tab = new Float64Array(n + 1);
      for (let i = 0; i <= n; i++) tab[i] = this.bestFocusAt([rMax * i / n, 0], ring, false) - f0;
      this._flat = { tab, rMax, n };
    }
    const { tab, rMax, n } = this._flat;
    const x = Math.min(n - 1e-9, Math.hypot(q[0], q[1]) / rMax * n), i = Math.floor(x), f = x - i;
    return tab[i] * (1 - f) + tab[i + 1] * f;
  }

  // Best-focus offset (mm, focus coordinate) at sensor position q: the medial focus, where the
  // rms spot of a pupil ring is smallest
  bestFocusAt(q, ring = null, flattener = true) {
    const u = this.directionFor(q);
    const r = ring ?? makeRing(this.sc.D / 2 * 0.75, 24);
    const tr = this.traceStar(u, r, { flags: 0, flattener });
    let mu = 0, mv = 0, msu = 0, msv = 0, n = 0;
    for (let i = 0; i < tr.n; i++) if (tr.ok[i]) { mu += tr.u[i]; mv += tr.v[i]; msu += tr.su[i]; msv += tr.sv[i]; n++; }
    mu /= n; mv /= n; msu /= n; msv /= n;
    let num = 0, den = 0;
    for (let i = 0; i < tr.n; i++) if (tr.ok[i]) {
      const a = tr.u[i] - mu, b = tr.v[i] - mv, c = tr.su[i] - msu, d = tr.sv[i] - msv;
      num += a * c + b * d; den += c * c + d * d;
    }
    // positions move by slope * dn when the sensor moves by dn along its normal
    return this.st.focus - num / den;
  }

  // Plane fit of best focus over the sensor: returns {tilt:[Tu,Tv] (rad), curv, piston}
  focalSurface(frac = 0.8, n = 5) {
    const W = this.width * this.pixMM / 2 * frac, H = this.height * this.pixMM / 2 * frac;
    const ring = makeRing(this.sc.D / 2 * 0.75, 24);
    const rows = [], rhs = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const q = [-W + 2 * W * i / (n - 1), -H + 2 * H * j / (n - 1)];
      rows.push([1, q[0], q[1], q[0] * q[0] + q[1] * q[1]]);
      rhs.push(this.bestFocusAt(q, ring));
    }
    const sol = lstsq(rows, rhs);
    return { piston: sol[0], tilt: [sol[1], sol[2]], curv: sol[3] };
  }

  // Geometric donut of the star imaged at q: outer rim (aperture edge) and inner edge (baffle
  // shadow) traced as pupil rings, sensor moved by +-dz about the local best focus. Returns per
  // focus side the rim centre, the m = 2 Fourier part of the rim radius and the hole centre,
  // exactly as the image analysis measures them (sensor frame, mm).
  geoDonut(q, dz = 2, nRing = 48, f0 = null) {
    const u = this.directionFor(q);
    const a = this.sc.D / 2;
    const outer = makeRing(a * 0.9995, nRing), inner = makeRing(this.sc.secBaffleD / 2 * 1.0005, nRing);
    // the inner edge is the shadow of the baffle: rays that graze it (mid-plane of the baffle
    // tube), projected along the star direction into the entrance pupil (z = 0)
    const bc = [(this.baffle[0][0] + this.baffle[1][0]) / 2, (this.baffle[0][1] + this.baffle[1][1]) / 2, (this.baffle[0][2] + this.baffle[1][2]) / 2];
    for (let i = 0; i < nRing; i++) { inner.x[i] += bc[0] - u[0] / u[2] * bc[2]; inner.y[i] += bc[1] - u[1] / u[2] * bc[2]; }
    const fb = f0 ?? this.bestFocusAt(q);
    const res = {};
    for (const s of [1, -1]) {
      const t = this.clone({ focus: fb + s * dz });
      const ro = t.traceStar(u, outer, { flags: 0 }), ri = t.traceStar(u, inner, { flags: 0 });
      const co = ringFit(ro), ci = ringFit(ri);
      res[s > 0 ? 'extra' : 'intra'] = { c: [co.cx, co.cy], R: co.R, e2: co.e2, hole: [ci.cx - co.cx, ci.cy - co.cy], r: ci.R };
    }
    return res;
  }

  // Ground-truth observables of the misaligned system (sensor frame):
  //   coma:  field-constant coma, as the sigma-even hole offset of a donut at the sensor centre (mm)
  //   astig: sigma-odd m = 2 rim deformation A(q) = alpha q^2 + beta q + gamma (complex, mm),
  //          fitted over the field; beta = field-linear astigmatism (dimensionless),
  //          centre = -beta / (2 alpha) (mm): where the astigmatism pattern is centred
  //   T:     focal-plane tilt (rad), focus0: best-focus piston (mm), curv: field curvature (1/mm)
  //   H:     field point where the baffle shadow sits centred in the donut (mm)
  truth(opts = {}) {
    const o = { frac: 0.8, n: 5, dz: 2, ...opts };
    const fs = this.focalSurface(o.frac, o.n);
    const W = this.width * this.pixMM / 2 * o.frac, H = this.height * this.pixMM / 2 * o.frac;
    const samples = [];
    for (let i = 0; i < o.n; i++) for (let j = 0; j < o.n; j++) {
      const q = [-W + 2 * W * i / (o.n - 1), -H + 2 * H * j / (o.n - 1)];
      const f0 = fs.piston + fs.tilt[0] * q[0] + fs.tilt[1] * q[1] + fs.curv * (q[0] ** 2 + q[1] ** 2);
      samples.push({ q, g: this.geoDonut(q, o.dz, 48, f0) });
    }
    const ast = fitAstig(samples.map((s) => ({ q: s.q, A: [(s.g.extra.e2[0] - s.g.intra.e2[0]) / 2, (s.g.extra.e2[1] - s.g.intra.e2[1]) / 2] })));
    const c = samples[Math.floor(samples.length / 2)].g; // centre of the grid
    const coma = [(c.extra.hole[0] + c.intra.hole[0]) / 2, (c.extra.hole[1] + c.intra.hole[1]) / 2];
    // shadow parallax: sigma-odd hole offset per unit R/a, linear over the field -> H
    const a = this.sc.D / 2;
    const rows = [], ru = [], rv = [];
    for (const s of samples) {
      const rho = (s.g.extra.R + s.g.intra.R) / 2 / a;
      rows.push([s.q[0], s.q[1], 1]);
      ru.push((s.g.extra.hole[0] - s.g.intra.hole[0]) / 2 / rho);
      rv.push((s.g.extra.hole[1] - s.g.intra.hole[1]) / 2 / rho);
    }
    const pu = lstsq(rows, ru), pv = lstsq(rows, rv);
    const G = [pu[0], pu[1], pv[0], pv[1]], g0 = [pu[2], pv[2]];
    const det = G[0] * G[3] - G[1] * G[2];
    const Hs = [-(G[3] * g0[0] - G[1] * g0[1]) / det, -(-G[2] * g0[0] + G[0] * g0[1]) / det];
    return { coma, astig: ast, beta: ast.beta, gamma: ast.gamma, alpha: ast.alpha, centre: ast.centre, T: fs.tilt, focus0: fs.piston, curv: fs.curv, H: Hs, G };
  }
}

// complex helpers [re, im]
const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };

// Least-squares fit of the astigmatism field A(q) = alpha q^2 + beta q + gamma, all complex,
// q = u + i v, A = a2 + i b2 (the m = 2 rim coefficients). samples [{q, A, w?}]
export function fitAstig(samples, opts = {}) {
  const rows = [], rhs = [], w = [];
  for (const s of samples) {
    const q = s.q, q2 = cmul(q, q);
    // real and imaginary equations, unknowns [aR, aI, bR, bI, gR, gI]
    rows.push([q2[0], -q2[1], q[0], -q[1], 1, 0]); rhs.push(s.A[0]); w.push(s.w ?? 1);
    rows.push([q2[1], q2[0], q[1], q[0], 0, 1]); rhs.push(s.A[1]); w.push(s.w ?? 1);
  }
  const p = lstsq(rows, rhs, w);
  const alpha = [p[0], p[1]], beta = [p[2], p[3]], gamma = [p[4], p[5]];
  const centre = cdiv(beta, cmul([-2, 0], alpha));
  return { alpha, beta, gamma, centre, cov: opts.cov ? lstsqCov(rows, w) : null };
}

// Circle centre, radius and m = 2 radius harmonic of traced ring points (as the rim model of the
// image analysis: r(phi) = R + a2 cos 2phi + b2 sin 2phi, centre absorbs the first harmonic)
function ringFit(tr) {
  let cx = 0, cy = 0, n = 0;
  for (let i = 0; i < tr.n; i++) if (tr.ok[i]) { cx += tr.u[i]; cy += tr.v[i]; n++; }
  cx /= n; cy /= n;
  let p = null;
  for (let it = 0; it < 6; it++) {
    const rows = [], rhs = [];
    for (let i = 0; i < tr.n; i++) {
      if (!tr.ok[i]) continue;
      const dx = tr.u[i] - cx, dy = tr.v[i] - cy, ph = Math.atan2(dy, dx);
      rows.push([1, Math.cos(ph), Math.sin(ph), Math.cos(2 * ph), Math.sin(2 * ph)]);
      rhs.push(Math.hypot(dx, dy));
    }
    p = lstsq(rows, rhs);
    cx += p[1]; cy += p[2];
    if (Math.abs(p[1]) + Math.abs(p[2]) < 1e-10) break;
  }
  return { cx, cy, R: p[0], e2: [p[3], p[4]] };
}

export function makeRing(r, n) {
  const x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; x[i] = r * Math.cos(a); y[i] = r * Math.sin(a); }
  return { x, y, n };
}

// Uniform "sunflower" sampling of an annulus r0..R with n points
export function makePupil(R, n, r0 = 0) {
  const x = new Float64Array(n), y = new Float64Array(n);
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt(r0 * r0 + (R * R - r0 * r0) * (i + 0.5) / n), a = i * ga;
    x[i] = r * Math.cos(a); y[i] = r * Math.sin(a);
  }
  return { x, y, n, R, r0 };
}

// Small dense least squares (normal equations with partial pivoting), rows: array of arrays
export function lstsq(rows, rhs, weights = null) {
  const m = rows[0].length;
  const A = Array.from({ length: m }, () => new Float64Array(m));
  const b = new Float64Array(m);
  for (let k = 0; k < rows.length; k++) {
    const w = weights ? weights[k] : 1, r = rows[k];
    for (let i = 0; i < m; i++) {
      b[i] += w * r[i] * rhs[k];
      for (let j = 0; j < m; j++) A[i][j] += w * r[i] * r[j];
    }
  }
  return solve(A, b);
}

// Gaussian elimination with partial pivoting. A (numerically) singular system does not throw:
// the affected unknowns come out as +-Infinity / NaN, so callers must check for finite results.
export function solve(A, b) {
  const n = b.length;
  const M = A.map((r) => Float64Array.from(r)), x = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; [x[c], x[p]] = [x[p], x[c]];
    const piv = M[c][c];
    if (Math.abs(piv) < 1e-300) continue;
    for (let r = c + 1; r < n; r++) {
      const fct = M[r][c] / piv;
      if (fct === 0) continue;
      for (let k = c; k < n; k++) M[r][k] -= fct * M[c][k];
      x[r] -= fct * x[c];
    }
  }
  for (let c = n - 1; c >= 0; c--) {
    let s = x[c];
    for (let k = c + 1; k < n; k++) s -= M[c][k] * x[k];
    x[c] = s / M[c][c];
  }
  return Array.from(x);
}

// Covariance (inverse of the normal matrix) for error estimates
export function lstsqCov(rows, weights = null) {
  const m = rows[0].length;
  const A = Array.from({ length: m }, () => new Float64Array(m));
  for (let k = 0; k < rows.length; k++) {
    const w = weights ? weights[k] : 1, r = rows[k];
    for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) A[i][j] += w * r[i] * r[j];
  }
  const inv = [];
  for (let i = 0; i < m; i++) { const e = new Array(m).fill(0); e[i] = 1; inv.push(solve(A, e)); }
  return inv; // symmetric, column i = row i
}
