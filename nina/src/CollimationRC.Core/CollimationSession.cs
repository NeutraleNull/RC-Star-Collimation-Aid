// Stateful measurement: collects frames (any focus positions), picks the measurement mode
// (both sides / one side two distances / one side one distance) and produces screw advice.
// Port of core/session.js (measure, calibrate, CollimationSession.addFrame): shake protection on
// every frame, calibration (shadow reference, astigmatism scale, vignetting) whenever both focus
// sides are in the window, calibrated one-side estimate. The advisor (statsAt + advise) is called here as well.
// This is the API used by the NINA plugin, its HTTP interface and the tests.
using CollimationRC.Core.Analysis;
using CollimationRC.Core.Fit;
using CollimationRC.Core.Optics;
using CollimationRC.Core.Solver;
using CollimationRC.Core.Stability;

namespace CollimationRC.Core;

public sealed class DonutOverlay { public double X, Y, R, Ix, Iy, Ir; public double[] E2; }

public sealed class SessionResult {
    public int FrameNo, WindowFrames;
    public double Focus;
    public string MeasMode; // both | two | single | null
    public FrameStats Stats;
    public List<DonutOverlay> Donuts = new();
    /// <summary>Observables with the error floors of the JS meas object (coma 0.05 um, centre 0.02 mm, T 2e-5 rad):
    /// Coma = field-constant coma as the donut hole offset (mm), Centre = astigmatism centre (mm), T = focal-plane tilt
    /// (rad), H = shadow-centred point (mm, null with one side).</summary>
    public double[] Coma, EComa, Centre, ECentre, T, ET, H, EH;
    /// <summary>Diagnostics: design astigmatism (rim harmonic per mm^2) and its ratio to the model, constant astigmatism
    /// (mm, pinched or astigmatic mirror) and its error, the zeros of the astigmatism (mm), radial coma (flattener
    /// spacing) and its error.</summary>
    public double Alpha, KIso, EK;
    public double? AlphaRatio;
    public double[] Gamma, EGamma;
    public double[][] Nodes;
    public double Curv, CornerDefocusMM, SysComa;
    public double? FocusMeasured;
    public Estimate Estimate;
    public Correction Advice;
    /// <summary>Tips in <see cref="CollimationSession.Lang"/>; <see cref="TipsFor"/> for another language.</summary>
    public List<AdvisorTip> Tips = new();
    /// <summary>Tips per language ("de", "en").</summary>
    public Dictionary<string, List<AdvisorTip>> TipsByLang = new();
    public Tolerances Tol;
    public double[] HRef;
    /// <summary>Shake protection verdict for this frame (Accept = false: the frame was not added to the window).</summary>
    public StabilityResult Stability;
    /// <summary>A calibration from both focus sides exists, with this error (mm on the sensor).</summary>
    public bool Calibrated;
    public double? CalErr;
    /// <summary>The one-side estimate of this frame used the calibration.</summary>
    public bool CalibrationUsed;
    /// <summary>ReadSide: this frame lies on the other side of focus than the caller said; it was used with the other
    /// sign (<see cref="Focus"/> carries it). The caller should flip its own idea of the side.</summary>
    public bool SideChanged;
    /// <summary>ReadSide: the side of this frame could not be confirmed (refocusing, too few donuts): not used.</summary>
    public bool SideUnclear;
    public FocusSideReading SideReading;
    /// <summary>Both-side fit: &lt;G_fit, G&gt;/|G|^2, about +1 (or -1 before the sides were turned round).</summary>
    public double? Orientation;
    /// <summary>This frame's both-side fit showed that every frame carried the wrong side: the session turned its
    /// window round (<see cref="CollimationSession.FocusSign"/> is now -1, or +1 again).</summary>
    public bool SidesSwapped;
    /// <summary><see cref="CollimationSession.FocusSign"/> after this frame.</summary>
    public int FocusSign = 1;

    public List<AdvisorTip> TipsFor(string lang) =>
        TipsByLang.TryGetValue(AdvisorTexts.Normalize(lang), out var t) ? t : Tips;
}

/// <summary>Not thread-safe: call AddFrame / Reset / ClearWindow / SetScope / ReleaseBuffers from one thread at a time
/// (ReleaseBuffers only between frames, never while AddFrame runs).</summary>
public sealed class CollimationSession {
    /// <summary>|focus| below this (mm) counts as "in focus": no donuts, only the defocus tip.</summary>
    public const double NearFocusMM = 0.5;
    static readonly string[] Langs = { "de", "en" };

    public ScopeConfig Scope { get; private set; }

    int _window = 20;
    /// <summary>Number of most recent frames used for the estimate (at least 1).</summary>
    public int Window { get => _window; set => _window = Math.Max(1, value); }
    string _target = "tilter";
    /// <summary>"tilter": mirrors and camera tilter; "mirrors": mirrors only. A change drops the calibration (it was
    /// made with the estimate of the other target).</summary>
    public string Target {
        get => _target;
        set { var v = value == "mirrors" ? "mirrors" : "tilter"; if (v == _target) return; _target = v; Calibration = null; }
    }
    public double SeeingFwhmArcsec { get; set; } = 2.5;
    double _designSeeing = 2;
    /// <summary>Seeing (arcsec) the tolerances are designed for; a change recomputes them (the design astigmatism
    /// of the model is kept).</summary>
    public double DesignSeeingArcsec {
        get => _designSeeing;
        set {
            if (!(value > 0) || value == _designSeeing) return;
            _designSeeing = value;
            if (Scope != null) _tol = CollimationSolver.Tolerances(Scope, value, _tol?.Alpha);
        }
    }
    /// <summary>Language of <see cref="SessionResult.Tips"/> ("de" | "en").</summary>
    public string Lang { get; set; } = "de";

    /// <summary>Shake protection (one per session; compares frames taken at the same focus).</summary>
    public StabilityMonitor Stability { get; } = new();
    /// <summary>Shadow reference calibrated from both focus sides (null until then, and after a model change).</summary>
    public ShadowCalibration Calibration { get; private set; }

    /// <summary>Read the focus side of every frame from the frame itself (manual focusing without a focuser): the
    /// side passed to AddFrame is only the assumption, a frame that clearly lies on the other side is used with the
    /// other sign (<see cref="SessionResult.SideChanged"/>), an unclear one is skipped.</summary>
    public bool ReadSide { get; set; }
    /// <summary>+1, or -1 once a both-side window showed that the sides passed to AddFrame are swapped (defocused
    /// inwards first, focuser direction reversed). Applied to every later frame of this session.</summary>
    public int FocusSign { get; private set; } = 1;

    ModelJacobian _j; double[] _g; Tolerances _tol;
    /// <summary>Tolerances of the current model (design seeing <see cref="DesignSeeingArcsec"/>).</summary>
    public Tolerances Tol => _tol;
    /// <summary>Hole slopes of recent used frames with their side (session orientation): references for ReadSide.
    /// They survive a window restart: a turned screw moves the shadow as a whole, not its parallax.</summary>
    readonly List<(HoleSlope Slope, int Sigma)> _sideRefs = new();
    const int SideRefs = 8;
    readonly List<(int Id, double Focus, double Exp, List<DonutSample> Samples, FrameStats Stats)> _frames = new();
    int _frameNo;
    /// <summary>Working memory of the frame analysis, reused from frame to frame (see <see cref="FrameBuffers"/>).</summary>
    readonly FrameBuffers _buffers = new();

    public CollimationSession(ScopeConfig scope) { SetScope(scope); }

    /// <summary>Recomputes the optical model (a few tens of ms). Call when telescope/camera settings change.
    /// Drops the frames and the calibration (the model changed).</summary>
    public void SetScope(ScopeConfig scope) {
        Scope = scope;
        _j = CollimationSolver.Jacobian(scope);
        _g = FieldFit.TheoryG(scope);
        _tol = CollimationSolver.Tolerances(scope, DesignSeeingArcsec);
        Calibration = null;
        FocusSign = 1;
        _sideRefs.Clear();
        Reset();
    }

    /// <summary>New screw positions (they do not change the optics, only the screw turns): keeps the model.</summary>
    public void SetScrews(Screws primary, Screws secondary, Screws tilter) {
        Scope = Scope with { PrimaryScrews = primary, SecondaryScrews = secondary, TilterScrews = tilter };
    }

    /// <summary>Forget all frames and the shake-protection history, the learnt drift too (a new run).
    /// The calibration stays: it describes the model error, which does not change with the screws.</summary>
    public void Reset() { ClearWindow(); Stability.Reset(); }

    /// <summary>The user turned a screw: new measurement window, the shake protection forgets the field but keeps the
    /// learnt drift as its start value (<see cref="StabilityMonitor.Restart"/>). The only restart after a tilter turn,
    /// which does not move the field.</summary>
    public void Restart() { ClearWindow(); Stability.Restart(); }

    /// <summary>Forget the frames only (new measurement window, e.g. phase 1 restarted).</summary>
    public void ClearWindow() => _frames.Clear();

    /// <summary>Automatic workflow at rest on one side (<see cref="CollimationWorkflow.KeepSides"/>): a full window drops
    /// frames of the side with more of them, so that the other side is not pushed out.</summary>
    public bool KeepSides { get; set; }

    /// <summary>Index of the frame that leaves the full window: the oldest one; with <see cref="KeepSides"/> the oldest
    /// one of the side with more frames.</summary>
    int Oldest() {
        if (!KeepSides) return 0;
        int a = _frames.Count(f => Math.Sign(f.Focus) == 1), b = _frames.Count(f => Math.Sign(f.Focus) == -1);
        return a == b ? 0 : Math.Max(0, _frames.FindIndex(f => Math.Sign(f.Focus) == (a > b ? 1 : -1)));
    }

    /// <summary>Hands the frame analysis' working memory back (about three frame-sized float arrays) when no frames are
    /// coming for a while, e.g. after a run stopped. The next frame allocates it again.</summary>
    public void ReleaseBuffers() => _buffers.Release();

    /// <summary>Frames in the window with donut samples on this side of focus (sign +1 or -1).</summary>
    public int AcceptedFrames(int sign) => _frames.Count(f => f.Samples.Count > 0 && Math.Sign(f.Focus) * FocusSign == sign);

    public double PixMM => Scope.Pixel * Scope.Bin * 1e-3;

    /// <param name="focusMM">focus of this frame (mm, + = extrafocal) as the caller sees it; with
    /// <see cref="ReadSide"/> only the starting assumption for the side</param>
    /// <param name="calibrationSide">Focus side (+1 / -1) the shadow calibration is made for, i.e. the side that will
    /// be kept for one-side measurements (automatic workflow: its home side). Null: the side of this frame.</param>
    /// <param name="timeS">start of the exposure (s, any steady clock), for the shake protection's drift limit; null: the
    /// frames are taken as <see cref="StabilityOptions.FrameSeconds"/> apart</param>
    public SessionResult AddFrame(float[] data, int width, int height, double focusMM, double exposureS, int? calibrationSide = null, double? timeS = null) {
        bool nearFocus = Math.Abs(focusMM) < NearFocusMM;
        var an = DonutAnalyzer.AnalyseFrame(data, width, height, buffers: _buffers);
        // ---- which side of focus: the caller's view (fc), corrected from the frame itself with ReadSide ----
        double fc = focusMM;
        bool sideChanged = false, sideUnclear = false;
        FocusSideReading reading = null;
        HoleSlope slope = nearFocus ? null : FieldFit.FitHoleSlope(FieldFit.DonutSamples(an, _frameNo, fc, PixMM), Scope);
        if (ReadSide && !nearFocus && _sideRefs.Count > 0) {
            var refs = _sideRefs.Select(r => (r.Slope, r.Sigma)).ToList();
            // an RC has no field-linear coma (aplanatic): the reading does not depend on the defocus
            reading = slope == null ? null : FieldFit.ReadFocusSide(slope, refs, _g);
            int callerSide = Math.Sign(fc) * FocusSign; // the side in the session's orientation
            if (reading?.Side is int sd && sd != 0) { if (sd != callerSide) { fc = -fc; sideChanged = true; } }
            // undecided means refocusing is in progress (or too few donuts)
            else sideUnclear = true;
        }
        var res = new SessionResult {
            FrameNo = _frameNo + 1, Focus = fc, Stats = an.Stats, HRef = _j.RefH,
            SideChanged = sideChanged, SideUnclear = sideUnclear, SideReading = reading,
        };
        res.Tol = _tol;
        foreach (var d in an.Items) res.Donuts.Add(new DonutOverlay { X = d.Outer.Cx, Y = d.Outer.Cy, R = d.Outer.R, Ix = d.Inner.Cx, Iy = d.Inner.Cy, Ir = d.Inner.R, E2 = d.Outer.M2 ? d.Outer.E2 : null });
        if (sideUnclear) {
            // refocusing in progress (or a frame that fits neither side): not used, the shake protection does not see
            // it either (it compares frames of one focus position)
            res.Stability = new StabilityResult(StabilityState.Settling, 0, Stability.Options.SettleFrames, null, "side", false, false);
        } else {
            // shake protection: drop frames while the telescope moves; restart when the field jumped. Keyed by the
            // caller's focus: it does not change when FocusSign flips.
            var stab = Stability.Update(new StabilityFrame(fc, FieldShift.FramePoints(an), an.Stats.EdgeSmear, 206265 * PixMM / Scope.F) { Time = timeS ?? double.NaN });
            if (stab.Reset) ClearWindow();
            double f = fc * FocusSign;
            var samples = nearFocus || !stab.Accept ? new List<DonutSample>() : FieldFit.DonutSamples(an, _frameNo, f, PixMM);
            if (stab.Accept) {
                _frames.Add((_frameNo, f, exposureS, samples, an.Stats));
                if (slope != null && samples.Count > 0) {
                    _sideRefs.Add((slope, Math.Sign(f)));
                    if (_sideRefs.Count > SideRefs) _sideRefs.RemoveAt(0);
                }
            }
            res.Stability = stab;
        }
        _frameNo++;
        while (_frames.Count > Window) _frames.RemoveAt(Oldest());
        res.WindowFrames = _frames.Count;
        Evaluate(res, calibrationSide);
        // the both-side fit shows that every frame carried the wrong side: turn the window round and fit again
        if (res.Orientation is double o && o < -0.5) {
            FocusSign = -FocusSign;
            for (int i = 0; i < _frames.Count; i++) {
                var fr = _frames[i];
                _frames[i] = (fr.Id, -fr.Focus, fr.Exp, fr.Samples.Select(x => x with { Sigma = -x.Sigma }).ToList(), fr.Stats);
            }
            for (int i = 0; i < _sideRefs.Count; i++) _sideRefs[i] = (_sideRefs[i].Slope, -_sideRefs[i].Sigma);
            Calibration = null; // made with the wrong sides
            Evaluate(res, calibrationSide);
            res.SidesSwapped = true;
        }
        res.FocusSign = FocusSign;
        // tips about the defocus: on the physical side (the user reads "move in / out"); their DefocusMM carries that
        // sign too, callers use its size
        double fPhys = fc * FocusSign;
        var recent = _frames.Where(x => x.Focus == fPhys).TakeLast(4).Select(x => new FrameRecord(x.Stats, x.Focus, x.Exp)).ToList();
        foreach (var lang in Langs) {
            res.TipsByLang[lang] = Advisor.Advise(recent, new AdvisorContext {
                N = Scope.F / Scope.D, PixMM = PixMM, SeeingFwhmPx = SeeingFwhmArcsec / (206265 * PixMM / Scope.F),
                FocusNow = fPhys, MeasMode = res.MeasMode, SysComa = res.SysComa, TolComa = _tol.Coma, NearFocus = nearFocus,
                // like the JS session: the calibrated tip only when this one-side estimate used the calibration
                Calibrated = res.CalibrationUsed, CalErr = res.CalErr, Lang = lang,
                Optics = res.Gamma == null ? null : new OpticsDiag(res.Gamma, res.EGamma, _tol.Blur / 4, res.KIso, res.EK, _tol.RCorner, _tol.Coma),
            });
        }
        res.Tips = res.TipsFor(Lang);
        return res;
    }

    /// <summary>Fits the window (session orientation) and fills the measurement part of <paramref name="res"/>
    /// (port of measure() and calibrate() in core/session.js).</summary>
    static double Hyp(double a, double b) => Math.Sqrt(a * a + b * b);

    void Evaluate(SessionResult res, int? calibrationSide) {
        res.MeasMode = null; res.Coma = res.EComa = res.Centre = res.ECentre = res.H = res.EH = res.T = res.ET = null; res.Estimate = null; res.Advice = null;
        res.Gamma = res.EGamma = null; res.Nodes = null; res.AlphaRatio = null; res.FocusMeasured = null; res.SysComa = 0; res.CalibrationUsed = false; res.Orientation = null;
        var all = _frames.SelectMany(f => f.Samples).ToList();
        var sides = _frames.Where(f => f.Samples.Count > 0).Select(f => Math.Sign(f.Focus)).Distinct().Count();
        res.Calibrated = Calibration != null;
        res.CalErr = Calibration?.Err;
        if (all.Count <= 20) return;
        var sf = FieldFit.FitSizeField(all, Scope);
        if (sf == null) return;
        Estimate est = null; AstigFieldResult af;
        double[] eT = sf.ET;
        if (sides == 2) {
            var hf = FieldFit.FitHoleField(all, Scope);
            af = FieldFit.FitAstigField(all);
            if (hf == null || af == null) return;
            res.MeasMode = "both";
            res.Coma = hf.C0.Select(v => v / CollimationSolver.ComaCal).ToArray();
            res.EComa = hf.EC0.Select(v => Hyp(v / CollimationSolver.ComaCal, CollimationSolver.ComaSys)).ToArray();
            res.H = hf.H; res.EH = hf.EH; res.KIso = hf.KIso; res.EK = hf.EK;
            res.Orientation = FieldFit.FocusOrientation(hf.G, _g);
        } else {
            var hf = FieldFit.FitHoleFieldOneSide(all, Scope, _g);
            if (hf == null) return;
            res.KIso = hf.KIso; res.EK = hf.EK;
            // calibration (shadow reference, astigmatism scale, vignetting) if taken on this side and distance;
            // otherwise the model: astigmatism scale from the ray tracer, no vignetting
            var cal = !hf.Separable && Calibration != null && Math.Abs(hf.Sigma * hf.RhoBar / Calibration.Sr - 1) < 0.15 ? Calibration : null;
            af = cal?.Alpha is double ca ? FieldFit.FitAstigField(all, fixAlpha: ca, even: cal.Even) : FieldFit.FitAstigField(all, fixAlpha: _tol.Alpha);
            if (af == null) return;
            // one side: systematic errors of T and of the centre (see OneSideTSys, OneSideCentreSys)
            eT = eT.Select(e => Hyp(e, CollimationSolver.OneSideTSys)).ToArray();
            var cSys = cal != null || hf.Separable ? CollimationSolver.OneSideCentreSysCal : CollimationSolver.OneSideCentreSys;
            af.ECentre = af.ECentre.Select(e => Hyp(e, cSys)).ToArray();
            if (hf.Separable) {
                res.MeasMode = "two";
                res.Coma = hf.C0.Select(v => v / CollimationSolver.ComaCal).ToArray();
                res.EComa = hf.EC0.Select(v => Hyp(v / CollimationSolver.ComaCal, CollimationSolver.TwoComaSys)).ToArray();
                res.H = hf.H; res.EH = hf.EH;
            } else {
                res.MeasMode = "single";
                var m1 = new Measurement { Centre = af.Centre, ECentre = af.ECentre, T = sf.T, ET = eT };
                est = cal != null
                    ? CollimationSolver.EstimateOneSide(_j, hf, _g, m1, Target, _tol, cal.Err, cal.HRef)
                    : CollimationSolver.EstimateOneSide(_j, hf, _g, m1, Target, _tol);
                res.CalibrationUsed = cal != null;
                res.Coma = est.Coma; res.EComa = est.EComa; res.SysComa = est.SysComa;
            }
        }
        res.T = sf.T; res.ET = eT.Select(e => Math.Max(e, 2e-5)).ToArray(); res.Curv = sf.Curv;
        res.EComa = res.EComa.Select(e => Math.Max(e, 0.05e-3)).ToArray();
        res.Centre = af.Centre; res.ECentre = af.ECentre.Select(e => Math.Max(e, 0.02)).ToArray();
        res.EH = res.EH?.Select(e => Math.Max(e, 0.03)).ToArray();
        res.Alpha = af.Alpha; res.AlphaRatio = _tol.Alpha != 0 ? af.Alpha / _tol.Alpha : null;
        res.Gamma = af.Gamma; res.EGamma = af.EGamma; res.Nodes = af.Nodes;
        res.CornerDefocusMM = -sf.Curv * _tol.RCorner * _tol.RCorner;
        if (sf.Focus.Count > 0) res.FocusMeasured = sf.Focus[^1].Focus * FocusSign;
        var meas = new Measurement { Coma = res.Coma, EComa = res.EComa, Centre = res.Centre, ECentre = res.ECentre, T = res.T, ET = res.ET };
        est ??= CollimationSolver.Estimate(_j, meas, Target, _tol);
        // both focus sides measured: calibrate for later one-side measurements on the side that will be kept
        // (automatic: the home side; manual: the current side). Not at rest: the sides are of different age then, and
        // after an unnoticed slow turn the calibration would mix two states
        if (res.MeasMode == "both" && !KeepSides) {
            int side = calibrationSide is int cs && cs != 0 ? Math.Sign(cs) * FocusSign : res.Focus * FocusSign < 0 ? -1 : 1;
            var one = _frames.Where(f => f.Samples.Count > 0 && Math.Sign(f.Focus) == side).SelectMany(f => f.Samples).ToList();
            var fo = one.Count > 20 ? FieldFit.FitHoleFieldOneSide(one, Scope, _g) : null;
            if (fo != null && !fo.Separable) {
                Calibration = CollimationSolver.CalibrateOneSide(_j, CollimationSolver.Estimate(_j, meas, Target, _tol), fo, _g);
                Calibration.Alpha = af.Alpha; Calibration.Even = af.Even;
            }
        }
        res.Estimate = est;
        res.Advice = CollimationSolver.Correction(Scope, est.Est);
        var errAdv = CollimationSolver.Correction(Scope, est.Err);
        for (int i = 0; i < res.Advice.Primary.Count; i++) res.Advice.Primary[i].ErrDeg = Math.Abs(errAdv.Primary[i].Deg);
        for (int i = 0; i < res.Advice.Secondary.Count; i++) res.Advice.Secondary[i].ErrDeg = Math.Abs(errAdv.Secondary[i].Deg);
        if (res.Advice.Tilter != null) for (int i = 0; i < res.Advice.Tilter.Count; i++) res.Advice.Tilter[i].ErrDeg = Math.Abs(errAdv.Tilter[i].Deg);
        res.Calibrated = Calibration != null;
        res.CalErr = Calibration?.Err;
    }
}
