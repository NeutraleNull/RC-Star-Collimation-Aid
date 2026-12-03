// Measurement session: frames in, collimation result out. Shared by the web demo, the experiments
// and the fixture export; the C# port (nina/src/CollimationRC.Core/CollimationSession.cs)
// mirrors it.
//   measure()            one window of donut samples -> measurement mode, coma, centre, T, estimate, screw turns
//   CollimationSession   rolling window of frames + shake protection + shadow calibration
import { RCTelescope } from './optics.js';
import { donutSamples, fitHoleField, fitSizeField, fitHoleFieldOneSide, fitAstigField, theoryG } from './fieldfit.js';
import { jacobian, estimate, estimateOneSide, correction, calibrateOneSide, tolerances, COMA_CAL, ONE_SIDE_T_SYS, ONE_SIDE_CENTRE_SYS, ONE_SIDE_CENTRE_SYS_CAL, COMA_SYS, TWO_COMA_SYS } from './solver.js';
import { StabilityMonitor, framePoints } from './stability.js';

/** Model quantities that only depend on the telescope description. */
export function makeModel(sc, designSeeing = 2) {
  const scope = new RCTelescope(sc);
  const J = jacobian(scope.sc);
  const tol = tolerances(scope.sc, designSeeing);
  return { sc: scope.sc, scope, J, G: theoryG(scope.sc), tol, alpha: tol.alpha };
}

/**
 * Collimation result from the donut samples of a window of frames.
 * The measurement mode follows from the samples: 'both' focus sides, one side at 'two'
 * distances, or one side at a 'single' distance (the coma then needs the shadow reference: the
 * model's, or a calibration from an earlier both-side measurement on this side and distance).
 * opts: {target: 'tilter' | 'mirrors', calib}
 * Returns null while there are too few samples.
 */
export function measure(samples, model, opts = {}) {
  const { sc, scope, J, G, tol } = model;
  const target = opts.target ?? 'tilter';
  if (samples.length <= 20) return null;
  const sides = new Set(samples.map((s) => Math.sign(s.sigma)));
  const sf = fitSizeField(samples, scope);
  if (!sf) return null;
  let measMode = null, coma = null, eComa = null, H = null, eH = null, kIso = null, eK = null, sysComa = 0, est = null, calibrated = false, af = null;
  if (sides.size === 2) {
    const hf = fitHoleField(samples, scope, { isoK: true });
    af = fitAstigField(samples);
    if (!hf || !af) return null;
    measMode = 'both';
    coma = hf.c0.map((v) => v / COMA_CAL); eComa = hf.ec0.map((v) => Math.hypot(v / COMA_CAL, COMA_SYS)); // see COMA_SYS
    H = hf.H; eH = hf.eH; kIso = hf.kIso; eK = hf.eK;
  } else {
    const hf = fitHoleFieldOneSide(samples, scope, G);
    if (!hf) return null;
    kIso = hf.kIso; eK = hf.eK;
    // calibration (shadow reference, astigmatism scale and vignetting) if it was taken on this
    // side and distance; otherwise the model: astigmatism scale from the ray tracer, no vignetting
    const cal = !hf.separable && opts.calib && Math.abs(hf.sigma * hf.rhoBar / opts.calib.sr - 1) < 0.15 ? opts.calib : null;
    af = fitAstigField(samples, cal?.astig ? { fixAlpha: cal.astig.alpha, even: cal.astig.even } : { fixAlpha: model.alpha });
    if (!af) return null;
    // one side: systematic errors of T and of the centre (see ONE_SIDE_T_SYS, ONE_SIDE_CENTRE_SYS)
    sf.eT = sf.eT.map((e) => Math.hypot(e, ONE_SIDE_T_SYS));
    af.eCentre = af.eCentre.map((e) => Math.hypot(e, cal || hf.separable ? ONE_SIDE_CENTRE_SYS_CAL : ONE_SIDE_CENTRE_SYS));
    if (hf.separable) {
      measMode = 'two';
      coma = hf.c0.map((v) => v / COMA_CAL); eComa = hf.ec0.map((v) => Math.hypot(v / COMA_CAL, TWO_COMA_SYS));
      H = hf.H; eH = hf.eH;
    } else {
      measMode = 'single';
      const m1 = { centre: af.centre, eCentre: af.eCentre, T: sf.T, eT: sf.eT };
      est = cal ? estimateOneSide(J, hf, G, m1, target, tol, cal.err, cal.hRef) : estimateOneSide(J, hf, G, m1, target, tol);
      coma = est.coma; eComa = est.eComa; sysComa = est.sysComa; calibrated = !!cal;
    }
  }
  const meas = {
    coma, eComa: eComa.map((e) => Math.max(e, 0.05e-3)),
    centre: af.centre, eCentre: af.eCentre.map((e) => Math.max(e, 0.02)),
    T: sf.T, eT: sf.eT.map((e) => Math.max(e, 2e-5)),
    H, eH: eH ? eH.map((e) => Math.max(e, 0.03)) : null,
    // diagnostics: design astigmatism (measured / model), constant astigmatism (pinched or
    // astigmatic mirror, rim harmonic in mm), its zeros on the sensor, radial coma (flattener
    // spacing), field curvature
    alpha: af.alpha, alphaRatio: model.alpha ? af.alpha / model.alpha : null, gamma: af.gamma, eGamma: af.eGamma, nodes: af.nodes,
    kIso, eK, curv: sf.curv, cornerDefocus: -sf.curv * tol.rCorner * tol.rCorner,
    n: samples.length, sysComa, calibrated,
    // actual distance from focus at the sensor centre, from the donut sizes of the latest frame
    focusMeasured: sf.focus.length ? sf.focus[sf.focus.length - 1].focus : null,
  };
  if (!est) est = estimate(J, meas, target, tol);
  const advice = correction(sc, est.est);
  const errAdv = correction(sc, est.err);
  advice.primary.forEach((s, i) => { s.errDeg = Math.abs(errAdv.primary[i].deg); });
  advice.secondary.forEach((s, i) => { s.errDeg = Math.abs(errAdv.secondary[i].deg); });
  if (advice.tilter) advice.tilter.forEach((s, i) => { s.errDeg = Math.abs(errAdv.tilter[i].deg); });
  return { measMode, meas, est, advice, astig: measMode === 'both' ? { alpha: af.alpha, even: af.even } : null };
}

/**
 * Calibration from a both-side window (res = its measure() result), for later one-side
 * measurements on `side` (frames: [{focus, samples}]): the shadow reference for the coma, and the
 * astigmatism scale and vignetting pattern for the astigmatism centre. Null if that side has too
 * few samples.
 */
export function calibrate(frames, res, model, side, target = 'tilter') {
  const one = frames.filter((f) => f.samples.length && Math.sign(f.focus) === side).flatMap((f) => f.samples);
  const fo = one.length > 20 ? fitHoleFieldOneSide(one, model.scope, model.G) : null;
  if (!fo || fo.separable) return null;
  return { ...calibrateOneSide(model.J, estimate(model.J, res.meas, target, model.tol), fo, model.G), astig: res.astig };
}

export class CollimationSession {
  /** sc: telescope description; opts: {window (frames), target, designSeeing, stability (StabilityMonitor options)} */
  constructor(sc, opts = {}) {
    this.o = { window: 20, target: 'tilter', designSeeing: 2, ...opts };
    this.stability = new StabilityMonitor(opts.stability);
    this.keepSides = false; // automatic workflow at rest on one side: see _oldest()
    this.setScope(sc);
  }

  setScope(sc) {
    this.model = makeModel(sc, this.o.designSeeing);
    this.calib = null; // the model changed
    this.reset();
  }

  /** New screw positions (they do not change the optics, only the screw turns). */
  setScrews(sc) {
    this.model = { ...this.model, sc: { ...this.model.sc, primaryScrews: sc.primaryScrews, secondaryScrews: sc.secondaryScrews, tilterScrews: sc.tilterScrews } };
  }

  /** Restart the measurement window (after a screw turn). withStability: forget the field too. */
  reset(withStability = false) {
    this.frames = [];
    if (withStability) this.stability.reset();
  }

  /** The user turned a screw: new window, the shake protection forgets the field but keeps the learnt drift as its
   *  start value (StabilityMonitor.restart). The only restart after a tilter turn, which does not move the field. */
  restart() {
    this.frames = [];
    this.stability.restart();
  }

  /** Index of the frame that leaves the full window: the oldest one; with keepSides the oldest one of the side with
   *  more frames, so that frames taken on one side only (the focuser at rest) do not push the other side out. */
  _oldest() {
    if (!this.keepSides) return 0;
    const n = (s) => this.frames.filter((f) => Math.sign(f.focus) === s).length, a = n(1), b = n(-1);
    return a === b ? 0 : Math.max(0, this.frames.findIndex((f) => Math.sign(f.focus) === (a > b ? 1 : -1)));
  }

  /** Frames of the window on one focus side (sgn = +1 / -1) that carry samples. */
  count(sgn) { return this.frames.filter((f) => f.samples.length && Math.sign(f.focus) === sgn).length; }

  /** Recent frame statistics at one focuser position (for the measurement assistant). */
  statsAt(focus, n = 4) { return this.frames.filter((f) => f.focus === focus).slice(-n).map((f) => f.stats); }

  /**
   * Add one analysed frame. info: {id, focus (mm, + = extrafocal), exp (s), pixMM, calSide, time}
   * calSide: focus side that later one-side measurements will use (default: this frame's side).
   * time: start of the exposure (s, any steady clock), for the shake protection's drift limit; optional.
   */
  addFrame(an, info) {
    const { sc } = this.model;
    const nearFocus = Math.abs(info.focus) < 0.5;
    const stab = this.stability.update({
      focus: info.focus, points: framePoints(an), smear: an.stats.edgeSmear, arcsecPerPx: 206265 * info.pixMM / sc.F, time: info.time,
    });
    if (stab.reset) this.reset();
    const samples = nearFocus || !stab.accept ? [] : donutSamples(an, { id: info.id, focus: info.focus }, { pixMM: info.pixMM });
    if (stab.accept) this.frames.push({ id: info.id, focus: info.focus, samples, stats: { ...an.stats, focus: info.focus, exp: info.exp } });
    while (this.frames.length > this.o.window) this.frames.splice(this._oldest(), 1);
    const res = measure(this.frames.flatMap((f) => f.samples), this.model, { target: this.o.target, calib: this.calib });
    // both focus sides measured: calibrate the shadow reference for later one-side measurements. Not at rest: the sides
    // are of different age then, and after an unnoticed slow turn the calibration would mix two states
    if (res?.measMode === 'both' && !this.keepSides) {
      const cal = calibrate(this.frames, res, this.model, info.calSide ?? (Math.sign(info.focus) || 1), this.o.target);
      if (cal) this.calib = cal;
    }
    return {
      accepted: stab.accept, stability: stab, nearFocus, donuts: an.items.length,
      measMode: res?.measMode ?? null, meas: res?.meas ?? null, est: res?.est ?? null, advice: res?.advice ?? null,
      calibrated: !!this.calib, calErr: this.calib?.err ?? null,
    };
  }
}
