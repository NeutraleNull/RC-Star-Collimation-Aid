// Port of core/solver.js: observables -> mirror and camera tilts -> screw turns (RC).
//   coma:   field-constant coma, as the hole offset c0 of a donut (sensor mm)
//   centre: centre of the astigmatism pattern on the sensor (mm)
//   T:      focal-plane tilt against the sensor (rad)
//   H:      shadow-centred field point (sensor mm, only for the one-side measurement)
// Frame: the sensor frame (u right, v up in the image); the screws are given where they appear in the image.
using CollimationRC.Core.Fit;
using CollimationRC.Core.Optics;

namespace CollimationRC.Core.Solver;

public sealed class JacobianColumn { public double[] Coma, Centre, T, H; }

public sealed class ModelJacobian {
    public Dictionary<string, JacobianColumn> Cols = new();
    public double[] RefComa, RefCentre, RefT, RefH;
    public string[] Controls;
    public double[] Col(string c, string obs) => obs switch { "coma" => Cols[c].Coma, "centre" => Cols[c].Centre, "T" => Cols[c].T, _ => Cols[c].H };
    public double[] Ref(string obs) => obs switch { "coma" => RefComa, "centre" => RefCentre, "T" => RefT, _ => RefH };
}

public sealed class Measurement {
    public double[] Coma, Centre, T, EComa, ECentre, ET;
    public double[] Get(string o) => o switch { "coma" => Coma, "centre" => Centre, _ => T };
    public double[] Err(string o) => o switch { "coma" => EComa, "centre" => ECentre, _ => ET };
}

public sealed class Estimate {
    public Dictionary<string, double> Est = new(), Err = new();
    public string[] Controls;
    /// <summary>Covariance of the controls (rad^2), same order as <see cref="Controls"/>.</summary>
    public double[][] Cov;
    /// <summary>Implied coma and its error (one-side estimate), mm.</summary>
    public double[] Coma, EComa;
    public double SysComa;
}

public sealed record ScrewAdvice(string Label, double AngleDeg, double MM, double Turns, double Deg) {
    public double ErrDeg { get; set; }
    /// <summary>Turns below this (deg) are not worth doing even with a tiny error bar.</summary>
    public const double MinUsefulTurnDeg = 0.5;
    /// <summary>A turn within its own error (or below <see cref="MinUsefulTurnDeg"/>): "leave it".</summary>
    public bool IsQuiet => Math.Abs(Deg) <= Math.Max(ErrDeg, MinUsefulTurnDeg);
}

/// <summary>Calibration from a measurement on both focus sides, for later one-side measurements on the side (and
/// distance) with Sr = sigma * rhoBar: shadow reference for the coma, astigmatism scale and vignetting.</summary>
public sealed class ShadowCalibration {
    public double[] HRef, DH;
    public double Sr, Err;
    public double? Alpha;
    public EvenEllipticity Even;
}

/// <summary>Screw turns; Tilter is null unless the target includes the camera tilt.</summary>
public sealed class Correction { public List<ScrewAdvice> Primary = new(), Secondary = new(), Tilter; }

/// <summary>Imaging tolerances (see <see cref="CollimationSolver.Tolerances"/>).</summary>
public sealed record Tolerances(double Coma, double Centre, double T, double Blur, double RCorner, double Seeing, double Alpha) {
    /// <summary>Coma tolerance as the length of the coma flare in arcsec (a third of the seeing).</summary>
    public double ComaArcsec => Seeing / 3;
}

public static class CollimationSolver {
    public static readonly string[] Primary = { "pTiltX", "pTiltY" };
    public static readonly string[] Secondary = { "sTiltX", "sTiltY" };
    public static readonly string[] Camera = { "camTiltX", "camTiltY" };
    public static readonly string[] Obs = { "coma", "centre", "T" };

    /// <summary>Image measurement / geometric hole offset of the coma (simulator calibration over 24 random
    /// misalignments, both sides, 2" seeing: 0.965, residual 0.27 um rms).</summary>
    public const double ComaCal = 0.965;

    /// <summary>Which way a positive displacement moves the part at a screw (+1 = towards the sky): every positive
    /// turn is "push screw in" (primary towards the secondary, secondary towards the primary, tilter pushes the camera
    /// away from the telescope).</summary>
    public static double ScrewSign(string part) => part == "primary" ? 1 : -1;

    /// <summary>Screw azimuths in the sensor frame (deg from +u towards +v) from the angle of the first screw as it appears
    /// in the image (0 = top, clockwise) and the order of the others (clockwise or anticlockwise in the image).
    /// Hand test: a hand in front of the aperture at a screw shadows the intrafocal donut in the direction of that screw.</summary>
    public static double[] ScrewsFromImage(double deg, bool cw = true) =>
        Enumerable.Range(0, 3).Select(k => { var a = 90 - (deg + (cw ? 1 : -1) * 120 * k); return ((a % 360) + 540) % 360 - 180; }).ToArray();

    static (double[] Coma, double[] Centre, double[] T, double[] H) Observe(ScopeConfig sc, MisalignState st) {
        var t = new RCTelescope(sc, st).ComputeTruth(n: 5);
        return (t.Coma, t.Centre, t.T, t.H);
    }

    public static string[] ControlsFor(string target) => target == "tilter" ? Primary.Concat(Secondary).Concat(Camera).ToArray() : Primary.Concat(Secondary).ToArray();

    /// <summary>Jacobian d(obs)/d(controls) by central differences of the exact optical model.</summary>
    public static ModelJacobian Jacobian(ScopeConfig sc, MisalignState state = null, string[] controls = null, double h = 2e-4) {
        state ??= MisalignState.Zero;
        controls ??= Primary.Concat(Secondary).Concat(Camera).ToArray();
        var j = new ModelJacobian { Controls = controls };
        // the columns are independent ray traces: compute them in parallel (results identical to the serial run)
        var cols = new JacobianColumn[controls.Length];
        Parallel.For(0, controls.Length, new ParallelOptions { MaxDegreeOfParallelism = Math.Clamp(Environment.ProcessorCount - 1, 1, 6) }, i => {
            var c = controls[i];
            var p = Observe(sc, state.With(c, state.Get(c) + h));
            var m = Observe(sc, state.With(c, state.Get(c) - h));
            double[] D(double[] a, double[] b) => new[] { (a[0] - b[0]) / (2 * h), (a[1] - b[1]) / (2 * h) };
            cols[i] = new JacobianColumn { Coma = D(p.Coma, m.Coma), Centre = D(p.Centre, m.Centre), T = D(p.T, m.T), H = D(p.H, m.H) };
        });
        for (int i = 0; i < controls.Length; i++) j.Cols[controls[i]] = cols[i];
        var r = Observe(sc, state);
        j.RefComa = r.Coma; j.RefCentre = r.Centre; j.RefT = r.T; j.RefH = r.H;
        return j;
    }

    static Estimate SolveWeighted(string[] controls, List<double[]> rows, List<double> rhs, List<double> w) {
        int m = controls.Length;
        var a = new double[m][]; for (int i = 0; i < m; i++) a[i] = new double[m];
        var b = new double[m];
        for (int k = 0; k < rows.Count; k++) for (int i = 0; i < m; i++) { b[i] += w[k] * rows[k][i] * rhs[k]; for (int jj = 0; jj < m; jj++) a[i][jj] += w[k] * rows[k][i] * rows[k][jj]; }
        var x = LinAlg.Solve(a, b);
        var cov = Enumerable.Range(0, m).Select(i => LinAlg.Solve(a, Enumerable.Range(0, m).Select(jj => i == jj ? 1.0 : 0).ToArray())).ToArray();
        var e = new Estimate { Controls = controls, Cov = cov };
        for (int i = 0; i < m; i++) { e.Est[controls[i]] = x[i]; e.Err[controls[i]] = Math.Sqrt(Math.Max(0, cov[i][i])); }
        return e;
    }

    /// <summary>Weighted least-squares estimate of the misalignment from coma, centre and T. target "tilter": both
    /// mirrors and the camera tilt; "mirrors": both mirrors, the tilt as well as they can (its weight limited to its
    /// tolerance so that the mirrors do not trade coma or centre for it).</summary>
    public static Estimate Estimate(ModelJacobian j, Measurement meas, string target = "tilter", Tolerances tol = null) {
        var controls = ControlsFor(target);
        var rows = new List<double[]>(); var rhs = new List<double>(); var w = new List<double>();
        foreach (var o in Obs) {
            var val = meas.Get(o);
            if (val == null) continue;
            for (int k = 0; k < 2; k++) {
                rows.Add(controls.Select(c => j.Col(c, o)[k]).ToArray());
                rhs.Add(val[k] - j.Ref(o)[k]);
                var e = meas.Err(o)?[k] ?? (o == "T" ? 1e-4 : o == "coma" ? 1e-4 : 0.1);
                if (target != "tilter" && o == "T" && tol != null) e = Math.Max(e, tol.T);
                w.Add(1 / (e * e));
            }
        }
        return SolveWeighted(controls, rows, rhs, w);
    }

    /// <summary>One focus side: the field tilt from the donut-size gradient carries a systematic error (size changes
    /// that do not flip sign with the focus side cancel only between intra and extra; simulation 8" f/8, 60 s:
    /// 0.5-0.6 mrad against a fit error of 0.2 mrad). Added in quadrature to each component of eT (rad).</summary>
    public const double OneSideTSys = 0.4e-3;

    /// <summary>The ground-layer seeing is the same for every star of a frame: the coma error falls with the number of
    /// frames, not of donuts, which the fit error does not see. Added in quadrature to each component of eComa (mm);
    /// one side at two distances: <see cref="TwoComaSys"/>.</summary>
    public const double ComaSys = 0.2e-3, TwoComaSys = 0.6e-3;

    /// <summary>One focus side without calibration: vignetting at the field edge flattens the donuts radially on both
    /// sides alike and shifts the astigmatism centre (simulation 8" f/8, APS-C: 0.4-0.5 mm rms). Added in quadrature
    /// to each component of eCentre (mm).</summary>
    public const double OneSideCentreSys = 0.35;
    /// <summary>With the calibration from a both-side window (or two distances): a few one-side frames still scatter.</summary>
    public const double OneSideCentreSysCal = 0.2;

    /// <summary>One focus side, one distance: observable d0 = sigma rhoBar g0 + c0 = -sigma rhoBar G H + k coma
    /// (needs the model's shadow reference, or a calibrated one: <paramref name="hRef"/>, error <paramref name="hSys"/>).
    /// centre and T come from the one-side astigmatism and size fits.</summary>
    public static Estimate EstimateOneSide(ModelJacobian j, OneSideResult fit, double[] G, Measurement meas, string target = "tilter", Tolerances tol = null, double hSys = 1.0, double[] hRef = null) {
        var controls = ControlsFor(target);
        var sr = fit.Sigma * fit.RhoBar; const double kc = ComaCal;
        double[] GH(double[] h) => new[] { G[0] * h[0] + G[1] * h[1], G[2] * h[0] + G[3] * h[1] };
        var dRef = GH(hRef ?? j.RefH).Select((v, i) => -sr * v + kc * j.RefComa[i]).ToArray();
        var sysD = Math.Abs(sr) * Math.Sqrt(G[0] * G[0] + G[1] * G[1]) * hSys;
        var rows = new List<double[]>(); var rhs = new List<double>(); var w = new List<double>();
        for (int i = 0; i < 2; i++) {
            rows.Add(controls.Select(c => -sr * GH(j.Cols[c].H)[i] + kc * j.Cols[c].Coma[i]).ToArray());
            rhs.Add(fit.D0[i] - dRef[i]);
            w.Add(1 / (fit.ED0[i] * fit.ED0[i] + sysD * sysD));
        }
        foreach (var o in new[] { "centre", "T" }) {
            var val = meas.Get(o); var err = meas.Err(o);
            if (val == null) continue;
            for (int i = 0; i < 2; i++) {
                rows.Add(controls.Select(c => j.Col(c, o)[i]).ToArray());
                rhs.Add(val[i] - j.Ref(o)[i]);
                var e = Math.Max(err[i], o == "T" ? 2e-5 : 0.01);
                if (target != "tilter" && o == "T" && tol != null) e = Math.Max(e, tol.T);
                w.Add(1 / (e * e));
            }
        }
        var est = SolveWeighted(controls, rows, rhs, w);
        est.Coma = new[] { 0, 1 }.Select(i => j.RefComa[i] + controls.Sum(c => j.Cols[c].Coma[i] * est.Est[c])).ToArray();
        est.EComa = new[] { 0, 1 }.Select(i => {
            double v = 0;
            for (int a = 0; a < controls.Length; a++)
                for (int b = 0; b < controls.Length; b++) v += j.Cols[controls[a]].Coma[i] * est.Cov[a][b] * j.Cols[controls[b]].Coma[i];
            return Math.Sqrt(Math.Max(0, v));
        }).ToArray();
        est.SysComa = sysD / kc;
        return est;
    }

    /// <summary>Calibration of the shadow reference for later one-side measurements, from a window that has both focus
    /// sides (see <see cref="EstimateOneSide"/>). The difference between the measured d0 and the one the model predicts
    /// for the both-side estimate is the model error (baffle decentre, spider, camera decentre); it stays constant to
    /// first order while the screws are turned. Valid for this focus side and distance.</summary>
    public static ShadowCalibration CalibrateOneSide(ModelJacobian j, Estimate est, OneSideResult fitOne, double[] G) {
        const double kc = ComaCal;
        var sr = fitOne.Sigma * fitOne.RhoBar;
        double[] GH(double[] h) => new[] { G[0] * h[0] + G[1] * h[1], G[2] * h[0] + G[3] * h[1] };
        var pred = new double[2];
        for (int i = 0; i < 2; i++) {
            double t = 0;
            foreach (var c in est.Controls) t += (-sr * GH(j.Cols[c].H)[i] + kc * j.Cols[c].Coma[i]) * est.Est[c];
            pred[i] = -sr * GH(j.RefH)[i] + kc * j.RefComa[i] + t;
        }
        double dd0 = fitOne.D0[0] - pred[0], dd1 = fitOne.D0[1] - pred[1];
        var det = G[0] * G[3] - G[1] * G[2];
        double gi0 = G[3] / det, gi1 = -G[1] / det, gi2 = -G[2] / det, gi3 = G[0] / det;
        var dh = new[] { -(gi0 * dd0 + gi1 * dd1) / sr, -(gi2 * dd0 + gi3 * dd1) / sr };
        var ed = Math.Sqrt(fitOne.ED0[0] * fitOne.ED0[0] + fitOne.ED0[1] * fitOne.ED0[1]) / Math.Abs(sr) / Math.Sqrt(G[0] * G[0] + G[1] * G[1]);
        return new ShadowCalibration { HRef = new[] { j.RefH[0] + dh[0], j.RefH[1] + dh[1] }, DH = dh, Sr = sr, Err = Math.Max(0.05, 1.5 * ed) };
    }

    /// <summary>Plate tilt -> axial displacement at each screw (rotation Ry(ay)Rx(ax): dz = ax*y - ay*x), times
    /// <paramref name="sign"/> (see <see cref="ScrewSign"/>). Piston-free unless a screw is fixed.</summary>
    public static double[] ScrewDisplacements(Screws s, double ax, double ay, double sign = 1, int? fixedScrew = null) {
        var d = s.Angles.Select(deg => { var a = deg * Math.PI / 180; return sign * (ax * s.Radius * Math.Sin(a) - ay * s.Radius * Math.Cos(a)); }).ToArray();
        var p = fixedScrew is int f ? d[f] : d.Average();
        return d.Select(v => v - p).ToArray();
    }

    /// <summary>Correction (undo the estimated tilts) as screw turns. Positive = push screw in. The tilter only when the
    /// estimate contains the camera tilt.</summary>
    public static Correction Correction(ScopeConfig sc, IReadOnlyDictionary<string, double> est, int? fixPrimary = null, int? fixSecondary = null) {
        double G(string k) => est.TryGetValue(k, out var v) ? v : 0;
        var dp = ScrewDisplacements(sc.PrimaryScrews, -G("pTiltX"), -G("pTiltY"), ScrewSign("primary"), fixPrimary);
        var ds = ScrewDisplacements(sc.SecondaryScrews, -G("sTiltX"), -G("sTiltY"), ScrewSign("secondary"), fixSecondary);
        List<ScrewAdvice> Mk(Screws s, double[] d) => d.Select((mm, i) => new ScrewAdvice(s.Labels[i], s.Angles[i], mm, mm / s.Pitch, 360 * mm / s.Pitch)).ToList();
        var c = new Correction { Primary = Mk(sc.PrimaryScrews, dp), Secondary = Mk(sc.SecondaryScrews, ds) };
        if (est.ContainsKey("camTiltX") && sc.TilterScrews != null)
            c.Tilter = Mk(sc.TilterScrews, ScrewDisplacements(sc.TilterScrews, -G("camTiltX"), -G("camTiltY"), ScrewSign("tilter")));
        return c;
    }

    /// <summary>Plane tilt caused by turning one screw by deg (positive = push screw in), inverse of ScrewDisplacements.</summary>
    public static (double Ax, double Ay) TiltFromScrew(Screws s, int idx, double deg, double sign = 1) {
        var dz = s.Angles.Select((_, i) => i == idx ? deg / 360 * s.Pitch : 0).ToArray();
        var rows = s.Angles.Select(a => { var r = a * Math.PI / 180; return new[] { sign * s.Radius * Math.Sin(r), -sign * s.Radius * Math.Cos(r), 1 }; }).ToArray();
        var x = LinAlg.Solve(rows, dz);
        return (x[0], x[1]);
    }

    /// <summary>Imaging tolerances for a design seeing (arcsec): an aberration may blur a star by at most a third of the
    /// seeing FWHM (blur b, mm). Coma: tangential length 3 C_s &lt;= b, the hole offset is 2 (1 - eps^2) C_s.
    /// Centre: astigmatism added in the worst corner, 2 alpha |centre| r_corner &lt;= b / 2. T: T r_corner / N &lt;= b.</summary>
    public static Tolerances Tolerances(ScopeConfig sc, double designSeeing = 2, double? alpha = null) {
        var n = sc.F / sc.D; var eps = sc.Obstruction;
        var blur = designSeeing / 206265 * sc.F / 3;
        var rc = Math.Sqrt(sc.Nx * (double)sc.Nx + sc.Ny * (double)sc.Ny) / 2 * sc.Pixel * 1e-3;
        var a = alpha ?? new RCTelescope(sc).ComputeTruth(n: 3).Alpha;
        return new Tolerances(2 * (1 - eps * eps) * blur / 3, blur / 2 / (2 * Math.Abs(a) * rc), blur * n / rc, blur, rc, designSeeing, a);
    }
}
