// Port of core/optics.js: exact 3D ray tracer of a Ritchey–Chrétien (two-mirror Cassegrain) with misalignments.
// Used in the plugin for the model Jacobian, the shadow parallax matrix, the design astigmatism and the tolerances.
//
// How it works: a star is a bundle of parallel rays. Each ray is followed through the telescope:
//   1. past the spider, the secondary baffle and the primary baffle tube (these block it: the "obstruction"),
//   2. to the concave hyperbolic primary and reflected there,
//   3. to the convex hyperbolic secondary and reflected there,
//   4. back down through the primary baffle tube and the drawtube (which can clip it: "vignetting"),
//   5. to the sensor plane, where its position (mm) and slope are recorded.
//
// Telescope frame (mm): z = optical axis (primary vertex at origin, sky +z). The focus lies behind the primary at
// z = -b. Sensor frame: e_u = +x, e_v = +y for camRot = 0. Pixel: col = W/2 + u/pix, row = H/2 - v/pix.
// Mirrors: conics r^2 - 2 R z + (1 + K) z^2 = 0 (z from the vertex, centre of curvature towards the sky).
namespace CollimationRC.Core.Optics;

public sealed record Screws(double Radius, double Pitch, double[] Angles, string[] Labels);

/// <summary>Ritchey–Chrétien design: magnification M, mirror separation D, secondary to primary focus P,
/// secondary to focus Q, vertex radii R1, R2, conic constants K1, K2.</summary>
public sealed record RcDesign(double M, double D, double P, double Q, double R1, double R2, double K1, double K2) {
    /// <summary>Aplanatic two-mirror design from focal length F, primary focal length f1 and back focus b (primary
    /// vertex to focal plane).</summary>
    public static RcDesign From(double F, double f1, double b) {
        double m = F / f1, d = (F - b) / (m + 1), p = f1 - d, q = d + b;
        return new RcDesign(m, d, p, q, 2 * f1, 2 * q / (m - 1),
            -1 - 2 / (m * m * m) * q / d, -1 - 2 / Math.Pow(m - 1, 3) * (m * (2 * m - 1) + q / d));
    }
}

public sealed record ScopeConfig {
    public string Name { get; init; } = "RC 8\" f/8";
    /// <summary>Primary diameter (aperture stop), mm.</summary>
    public double D { get; init; } = 203;
    /// <summary>System focal length, mm.</summary>
    public double F { get; init; } = 1624;
    /// <summary>Primary focal length, mm.</summary>
    public double F1 { get; init; } = 609;
    /// <summary>Back focus: primary vertex to focal plane, mm.</summary>
    public double B { get; init; } = 230;
    /// <summary>Design overrides (null: Ritchey–Chrétien from F, F1, B).</summary>
    public double? R1 { get; init; }
    public double? R2 { get; init; }
    public double? K1 { get; init; }
    public double? K2 { get; init; }
    public double? Separation { get; init; }
    public double SecD { get; init; } = 84;
    /// <summary>Secondary baffle (central obstruction) diameter and how far its tube reaches towards the primary.</summary>
    public double SecBaffleD { get; init; } = 94;
    public double SecBaffleLen { get; init; } = 15;
    public double HoleD { get; init; } = 56;
    /// <summary>Primary baffle tube: inner and outer diameter, how far it reaches in front of the primary.</summary>
    public double PriBaffleD { get; init; } = 52;
    public double PriBaffleOD { get; init; } = 56;
    public double PriBaffleLen { get; init; } = 120;
    public int SpiderVanes { get; init; } = 4;
    public double SpiderWidth { get; init; } = 2.0;
    public double SpiderAngle { get; init; } = 45;
    public double SpiderZ { get; init; } = 30;
    public double FocuserRadius { get; init; } = 24;
    public double[] FocuserZ { get; init; } = { -60, -140 };
    /// <summary>The secondary tilts about the centre screw tip this far behind its vertex; the primary cell about this
    /// depth behind the primary vertex (mm).</summary>
    public double SecPivot { get; init; } = 20;
    public double PriPivot { get; init; } = 25;
    public double Pixel { get; init; } = 3.76;
    public int Bin { get; init; } = 2;
    public int Nx { get; init; } = 6248;
    public int Ny { get; init; } = 4176;
    public double CamRot { get; init; } = 0;
    /// <summary>Ideal field flattener fixed to the camera (removes the field curvature of the aligned system).</summary>
    public bool Flattener { get; init; }
    public double Lambda { get; init; } = 550e-6;
    /// <summary>Screw azimuths in the sensor frame (deg from +u towards +v), see CollimationSolver.ScrewsFromImage.</summary>
    public Screws PrimaryScrews { get; init; } = new(80, 0.8, new[] { 90.0, -30, -150 }, new[] { "A", "B", "C" });
    public Screws SecondaryScrews { get; init; } = new(14, 0.5, new[] { 90.0, -30, -150 }, new[] { "1", "2", "3" });
    public Screws TilterScrews { get; init; } = new(32, 0.5, new[] { 90.0, -30, -150 }, new[] { "I", "II", "III" });

    public static ScopeConfig Default => new();
    public static ScopeConfig Rc10 => new() {
        Name = "RC 10\" f/8", D = 254, F = 2032, F1 = 762, B = 250, SecD = 104, SecBaffleD = 114, HoleD = 66, PriBaffleD = 62, PriBaffleOD = 66, PriBaffleLen = 150,
        PrimaryScrews = new(100, 0.8, new[] { 90.0, -30, -150 }, new[] { "A", "B", "C" }),
        SecondaryScrews = new(16, 0.5, new[] { 90.0, -30, -150 }, new[] { "1", "2", "3" }),
    };
    public double FRatio => F / D;
    /// <summary>Linear central obstruction (secondary baffle / aperture).</summary>
    public double Obstruction => SecBaffleD / D;
    public RcDesign Design {
        get {
            var d = RcDesign.From(F, F1, B);
            return d with { R1 = R1 ?? d.R1, R2 = R2 ?? d.R2, K1 = K1 ?? d.K1, K2 = K2 ?? d.K2, D = Separation ?? d.D };
        }
    }
}

public sealed record MisalignState {
    public double PTiltX { get; init; }
    public double PTiltY { get; init; }
    public double PDecX { get; init; }
    public double PDecY { get; init; }
    public double STiltX { get; init; }
    public double STiltY { get; init; }
    public double SDecX { get; init; }
    public double SDecY { get; init; }
    public double SDz { get; init; }
    public double CamTiltX { get; init; }
    public double CamTiltY { get; init; }
    public double CamDecX { get; init; }
    public double CamDecY { get; init; }
    public double Focus { get; init; }
    public static MisalignState Zero => new();
    public bool IsZero => this == Zero;

    public double Get(string name) => name switch {
        "pTiltX" => PTiltX, "pTiltY" => PTiltY, "sTiltX" => STiltX, "sTiltY" => STiltY,
        "camTiltX" => CamTiltX, "camTiltY" => CamTiltY, _ => throw new ArgumentException(name),
    };
    public MisalignState With(string name, double v) => name switch {
        "pTiltX" => this with { PTiltX = v }, "pTiltY" => this with { PTiltY = v },
        "sTiltX" => this with { STiltX = v }, "sTiltY" => this with { STiltY = v },
        "camTiltX" => this with { CamTiltX = v }, "camTiltY" => this with { CamTiltY = v },
        _ => throw new ArgumentException(name),
    };
}

public sealed record Pupil(double[] X, double[] Y) { public int N => X.Length; }

public sealed record StarTrace(double[] U, double[] V, double[] SU, double[] SV, bool[] Ok, double[] Chief);

/// <summary>Astigmatism field A(q) = alpha q^2 + beta q + gamma (complex, q = u + iv, A = rim harmonic a2 + i b2, mm);
/// centre = -beta / (2 alpha).</summary>
public sealed record AstigField(double[] Alpha, double[] Beta, double[] Gamma, double[] Centre);

/// <summary>What the misalignment does to the image, from the exact ray trace (sensor frame):
/// Coma = field-constant coma as the hole offset of a donut (mm), Astig = astigmatism field, T = focal-plane tilt
/// (rad), Focus0 = best focus at the centre (mm), Curv = field curvature (mm per mm^2), H = shadow-centred point
/// (mm), G = shadow parallax matrix (2x2 row major).</summary>
public sealed record Truth(double[] Coma, AstigField Astig, double[] T, double Focus0, double Curv, double[] H, double[] G) {
    public double[] Centre => Astig.Centre;
    public double Alpha => Astig.Alpha[0];
}

/// <summary>Geometric donut on one focus side: rim centre, radius, m = 2 rim harmonic, hole offset (sensor mm).</summary>
public sealed record GeoSide(double[] C, double R, double[] E2, double[] Hole, double HoleR);

public sealed class RCTelescope {
    public ScopeConfig Sc { get; }
    public MisalignState St { get; }
    public RcDesign Design { get; }

    sealed class Mirror { public double R, K; public double[] V, Rot, C; }
    Mirror _prim, _sec;
    /// <summary>End discs of the secondary baffle tube (centres, mm).</summary>
    public double[][] Baffle { get; private set; }
    double _spiderZ; double[] _hub;
    double[] _cP, _cN, _cU, _cV;
    readonly List<double[]> _vanes = new();
    RCTelescope _ref;
    double[] _m, _minv;
    double[] _flatTab; double _flatRMax;
    readonly double[] _ray = new double[6];

    public RCTelescope(ScopeConfig sc, MisalignState st = null) {
        Sc = sc;
        St = st ?? MisalignState.Zero;
        Design = sc.Design;
        Prepare();
    }

    public RCTelescope With(MisalignState st) => new(Sc, st);
    public double PixMM => Sc.Pixel * Sc.Bin * 1e-3;
    public int Width => Sc.Nx / Sc.Bin;
    public int Height => Sc.Ny / Sc.Bin;
    public double Obstruction => Sc.Obstruction;

    // ---------- small vector helpers ----------
    static double[] RotYX(double ax, double ay) {
        double cx = Math.Cos(ax), sx = Math.Sin(ax), cy = Math.Cos(ay), sy = Math.Sin(ay);
        return new[] { cy, sy * sx, sy * cx, 0, cx, -sx, -sy, cy * sx, cy * cx };
    }
    static double[] Mul(double[] r, double[] v) => new[] { r[0] * v[0] + r[1] * v[1] + r[2] * v[2], r[3] * v[0] + r[4] * v[1] + r[5] * v[2], r[6] * v[0] + r[7] * v[1] + r[8] * v[2] };
    static double[] Sub(double[] a, double[] b) => new[] { a[0] - b[0], a[1] - b[1], a[2] - b[2] };
    static double[] Add(double[] a, double[] b) => new[] { a[0] + b[0], a[1] + b[1], a[2] + b[2] };
    static double Dot(double[] a, double[] b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    public static double[] Norm(double[] a) { var l = Math.Sqrt(Dot(a, a)); return new[] { a[0] / l, a[1] / l, a[2] / l }; }

    void Prepare() {
        var sc = Sc; var st = St; var des = Design;
        var d = des.D + st.SDz;
        var rp = RotYX(st.PTiltX, st.PTiltY);
        _prim = new Mirror { R = des.R1, K = des.K1, V = new[] { st.PDecX, st.PDecY, 0 }, Rot = rp, C = new[] { st.PDecX, st.PDecY, -sc.PriPivot } };
        var rs = RotYX(st.STiltX, st.STiltY);
        var sPiv = new[] { st.SDecX, st.SDecY, d + sc.SecPivot };
        _sec = new Mirror { R = des.R2, K = des.K2, V = new[] { st.SDecX, st.SDecY, d }, Rot = rs, C = sPiv };
        double[] Tr(double[] p) => Add(Mul(rs, Sub(p, sPiv)), sPiv);
        Baffle = new[] { Tr(new[] { st.SDecX, st.SDecY, d }), Tr(new[] { st.SDecX, st.SDecY, d - sc.SecBaffleLen }) };
        _spiderZ = d + sc.SpiderZ;
        _hub = new[] { st.SDecX, st.SDecY };
        var rc = RotYX(st.CamTiltX, st.CamTiltY);
        var r = sc.CamRot * Math.PI / 180; double cr = Math.Cos(r), sr = Math.Sin(r);
        _cP = new[] { st.CamDecX, st.CamDecY, -sc.B - st.Focus };
        _cN = Mul(rc, new[] { 0.0, 0, -1 });
        _cU = Mul(rc, new[] { cr, sr, 0 });
        _cV = Mul(rc, new[] { -sr, cr, 0 });
        _vanes.Clear();
        for (int k = 0; k < sc.SpiderVanes; k++) {
            var a = (sc.SpiderAngle + k * 360.0 / sc.SpiderVanes) * Math.PI / 180;
            _vanes.Add(new[] { Math.Cos(a), Math.Sin(a) });
        }
    }

    /// <summary>Intersect the ray (_ray: position, direction) with a mirror and reflect it in place. Returns false if
    /// it misses; hx, hy = hit point relative to the mirror axis (for the aperture test).</summary>
    bool HitMirror(Mirror m, out double hxOut, out double hyOut) {
        hxOut = hyOut = 0;
        var Rm = m.Rot; var C = m.C; var ray = _ray;
        double w0 = ray[0] - C[0], w1 = ray[1] - C[1], w2 = ray[2] - C[2];
        double lx = Rm[0] * w0 + Rm[3] * w1 + Rm[6] * w2 + C[0] - m.V[0];
        double ly = Rm[1] * w0 + Rm[4] * w1 + Rm[7] * w2 + C[1] - m.V[1];
        double lz = Rm[2] * w0 + Rm[5] * w1 + Rm[8] * w2 + C[2] - m.V[2];
        double dx = Rm[0] * ray[3] + Rm[3] * ray[4] + Rm[6] * ray[5];
        double dy = Rm[1] * ray[3] + Rm[4] * ray[4] + Rm[7] * ray[5];
        double dz = Rm[2] * ray[3] + Rm[5] * ray[4] + Rm[8] * ray[5];
        double k1 = 1 + m.K, R = m.R;
        double A = dx * dx + dy * dy + k1 * dz * dz;
        double B = 2 * (lx * dx + ly * dy + k1 * lz * dz) - 2 * R * dz;
        double Cq = lx * lx + ly * ly + k1 * lz * lz - 2 * R * lz;
        double t;
        if (Math.Abs(A) < 1e-14) t = -Cq / B;
        else {
            var disc = B * B - 4 * A * Cq;
            if (disc < 0) return false;
            var sq = Math.Sqrt(disc);
            var q = -0.5 * (B + (B >= 0 ? sq : -sq));
            double t1 = q / A, t2 = Cq / q;
            // the branch through the vertex: smallest |z| at the hit point
            double z1 = lz + t1 * dz, z2 = lz + t2 * dz;
            bool ok1 = t1 > 1e-9, ok2 = t2 > 1e-9;
            if (ok1 && ok2) t = Math.Abs(z1) < Math.Abs(z2) ? t1 : t2;
            else if (ok1) t = t1; else if (ok2) t = t2; else return false;
        }
        if (!(t > 1e-9) || !double.IsFinite(t)) return false;
        double hx = lx + t * dx, hy = ly + t * dy, hz = lz + t * dz;
        double nx = hx, ny = hy, nz = k1 * hz - R;
        var nl = Math.Sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
        var dd = dx * nx + dy * ny + dz * nz;
        double rx = dx - 2 * dd * nx, ry = dy - 2 * dd * ny, rz = dz - 2 * dd * nz;
        double px = hx + m.V[0] - C[0], py = hy + m.V[1] - C[1], pz = hz + m.V[2] - C[2];
        ray[0] = Rm[0] * px + Rm[1] * py + Rm[2] * pz + C[0];
        ray[1] = Rm[3] * px + Rm[4] * py + Rm[5] * pz + C[1];
        ray[2] = Rm[6] * px + Rm[7] * py + Rm[8] * pz + C[2];
        ray[3] = Rm[0] * rx + Rm[1] * ry + Rm[2] * rz;
        ray[4] = Rm[3] * rx + Rm[4] * ry + Rm[5] * rz;
        ray[5] = Rm[6] * rx + Rm[7] * ry + Rm[8] * rz;
        hxOut = hx; hyOut = hy;
        return true;
    }

    /// <summary>Trace one ray. flags: 1 = obstruction (baffles, spider, primary hole), 2 = vignetting (mirror edges,
    /// baffle tube, drawtube). outv: [u, v, du/dn, dv/dn]. Returns 0 ok, 1 obstructed, 2 primary, 3 secondary, 4 tube.</summary>
    public int TraceFrom(double[] p, double[] d, int flags, double[] outv) {
        var sc = Sc; var ray = _ray;
        ray[0] = p[0]; ray[1] = p[1]; ray[2] = p[2]; ray[3] = d[0]; ray[4] = d[1]; ray[5] = d[2];
        if ((flags & 1) != 0) {
            var t0 = (_spiderZ - ray[2]) / ray[5];
            double x0 = ray[0] + t0 * ray[3] - _hub[0], y0 = ray[1] + t0 * ray[4] - _hub[1];
            var hw = sc.SpiderWidth / 2;
            foreach (var v in _vanes) {
                double along = x0 * v[0] + y0 * v[1], perp = -x0 * v[1] + y0 * v[0];
                if (along > 0 && Math.Abs(perp) < hw && along < sc.D) return 1;
            }
            var rb2 = sc.SecBaffleD / 2 * (sc.SecBaffleD / 2);
            foreach (var c in Baffle) {
                var t = (c[2] - ray[2]) / ray[5];
                double x = ray[0] + t * ray[3] - c[0], y = ray[1] + t * ray[4] - c[1];
                if (x * x + y * y < rb2) return 1;
            }
            {
                var t = (sc.PriBaffleLen - ray[2]) / ray[5];
                double x = ray[0] + t * ray[3], y = ray[1] + t * ray[4];
                if (x * x + y * y < sc.PriBaffleOD / 2 * (sc.PriBaffleOD / 2)) return 1;
            }
        }
        if (!HitMirror(_prim, out var phx, out var phy)) return 2;
        {
            var r2 = phx * phx + phy * phy;
            if ((flags & 2) != 0 && r2 > sc.D / 2 * (sc.D / 2)) return 2;
            if ((flags & 1) != 0 && r2 < sc.HoleD / 2 * (sc.HoleD / 2)) return 1;
        }
        if (!HitMirror(_sec, out var shx, out var shy)) return 3;
        if ((flags & 2) != 0 && shx * shx + shy * shy > sc.SecD / 2 * (sc.SecD / 2)) return 3;
        if (!(ray[5] < 0)) return 3;
        if ((flags & 2) != 0) {
            var rb2 = sc.PriBaffleD / 2 * (sc.PriBaffleD / 2);
            foreach (var z in new[] { sc.PriBaffleLen, 0 }) {
                var t = (z - ray[2]) / ray[5];
                double x = ray[0] + t * ray[3], y = ray[1] + t * ray[4];
                if (x * x + y * y > rb2) return 4;
            }
            var rf2 = sc.FocuserRadius * sc.FocuserRadius;
            foreach (var z in sc.FocuserZ) {
                var t = (z - ray[2]) / ray[5];
                double x = ray[0] + t * ray[3] - St.CamDecX, y = ray[1] + t * ray[4] - St.CamDecY;
                if (x * x + y * y > rf2) return 4;
            }
        }
        var cn = _cN; var cp = _cP;
        var dn = ray[3] * cn[0] + ray[4] * cn[1] + ray[5] * cn[2];
        var t2 = ((cp[0] - ray[0]) * cn[0] + (cp[1] - ray[1]) * cn[1] + (cp[2] - ray[2]) * cn[2]) / dn;
        double hx2 = ray[0] + t2 * ray[3] - cp[0], hy2 = ray[1] + t2 * ray[4] - cp[1], hz2 = ray[2] + t2 * ray[5] - cp[2];
        outv[0] = hx2 * _cU[0] + hy2 * _cU[1] + hz2 * _cU[2];
        outv[1] = hx2 * _cV[0] + hy2 * _cV[1] + hz2 * _cV[2];
        var du = ray[3] * _cU[0] + ray[4] * _cU[1] + ray[5] * _cU[2];
        var dv = ray[3] * _cV[0] + ray[4] * _cV[1] + ray[5] * _cV[2];
        outv[2] = du / dn; outv[3] = dv / dn;
        return 0;
    }

    /// <summary>Ray from a star in direction u (unit vector to the star) crossing z = 0 at (px, py) if undeflected.</summary>
    public int TracePupil(double px, double py, double[] u, int flags, double[] outv) {
        var L = (Design.D + Sc.SpiderZ + 100) / u[2];
        var p = new[] { px + u[0] * L, py + u[1] * L, u[2] * L };
        return TraceFrom(p, new[] { -u[0], -u[1], -u[2] }, flags, outv);
    }

    public double[] ImageOf(double[] u) {
        var o = new double[4];
        TracePupil(0, 0, u, 0, o);
        return new[] { o[0], o[1] };
    }

    public RCTelescope RefSystem() => _ref ??= St.IsZero ? this : new RCTelescope(Sc, MisalignState.Zero);

    /// <summary>Plate scale of the aligned system: mm per rad of star direction (2x2 row major) and inverse.</summary>
    public (double[] M, double[] Minv) PlateScale() {
        if (_m != null) return (_m, _minv);
        var rf = RefSystem();
        const double h = 1e-4;
        var q0 = rf.ImageOf(new[] { 0.0, 0, 1 });
        var qx = rf.ImageOf(Norm(new[] { h, 0, 1 }));
        var qy = rf.ImageOf(Norm(new[] { 0, h, 1 }));
        var m = new[] { (qx[0] - q0[0]) / h, (qy[0] - q0[0]) / h, (qx[1] - q0[1]) / h, (qy[1] - q0[1]) / h };
        var det = m[0] * m[3] - m[1] * m[2];
        _m = m; _minv = new[] { m[3] / det, -m[1] / det, -m[2] / det, m[0] / det };
        return (_m, _minv);
    }

    public double[] DirectionFor(double[] q) {
        var (_, mi) = PlateScale();
        double ax = mi[0] * q[0] + mi[1] * q[1], ay = mi[2] * q[0] + mi[3] * q[1];
        for (int i = 0; i < 6; i++) {
            var qq = ImageOf(Norm(new[] { ax, ay, 1 }));
            double eu = q[0] - qq[0], ev = q[1] - qq[1];
            ax += mi[0] * eu + mi[1] * ev; ay += mi[2] * eu + mi[3] * ev;
            if (Math.Abs(eu) + Math.Abs(ev) < 1e-9) break;
        }
        return Norm(new[] { ax, ay, 1 });
    }

    public StarTrace TraceStar(double[] u, Pupil pupil, int flags = 3, bool flattener = true) {
        int n = pupil.N;
        var U = new double[n]; var V = new double[n]; var SU = new double[n]; var SV = new double[n]; var ok = new bool[n];
        var o = new double[4];
        for (int i = 0; i < n; i++) {
            if (TracePupil(pupil.X[i], pupil.Y[i], u, flags, o) == 0) { U[i] = o[0]; V[i] = o[1]; SU[i] = o[2]; SV[i] = o[3]; ok[i] = true; }
        }
        var chief = ImageOf(u);
        if (Sc.Flattener && flattener) {
            // ideal flattener fixed to the camera: refocuses every field point of the aligned system onto the design plane
            var dz = RefSystem().FlatCurve(chief);
            for (int i = 0; i < n; i++) if (ok[i]) { U[i] += dz * SU[i]; V[i] += dz * SV[i]; }
        }
        return new StarTrace(U, V, SU, SV, ok, chief);
    }

    /// <summary>Best-focus offset of the aligned system at sensor position q relative to the axis (mm), tabulated over the radius.</summary>
    double FlatCurve(double[] q) {
        const int n = 24;
        if (_flatTab == null) {
            _flatRMax = Math.Sqrt((double)Width * Width + (double)Height * Height) * PixMM * 0.75 + 5;
            var ring = MakeRing(Sc.D / 2 * 0.75, 24);
            var f0 = BestFocusAt(new[] { 0.0, 0 }, ring, false);
            var tab = new double[n + 1];
            for (int i = 0; i <= n; i++) tab[i] = BestFocusAt(new[] { _flatRMax * i / n, 0 }, ring, false) - f0;
            _flatTab = tab;
        }
        var x = Math.Min(n - 1e-9, Math.Sqrt(q[0] * q[0] + q[1] * q[1]) / _flatRMax * n);
        int k = (int)Math.Floor(x); var f = x - k;
        return _flatTab[k] * (1 - f) + _flatTab[k + 1] * f;
    }

    /// <summary>Best-focus offset (focus coordinate, mm) at sensor position q: where the rms spot of a pupil ring is smallest.</summary>
    public double BestFocusAt(double[] q, Pupil ring = null, bool flattener = true) {
        var u = DirectionFor(q);
        ring ??= MakeRing(Sc.D / 2 * 0.75, 24);
        var tr = TraceStar(u, ring, 0, flattener);
        double mu = 0, mv = 0, msu = 0, msv = 0; int n = 0;
        for (int i = 0; i < ring.N; i++) if (tr.Ok[i]) { mu += tr.U[i]; mv += tr.V[i]; msu += tr.SU[i]; msv += tr.SV[i]; n++; }
        mu /= n; mv /= n; msu /= n; msv /= n;
        double num = 0, den = 0;
        for (int i = 0; i < ring.N; i++) if (tr.Ok[i]) {
            double a = tr.U[i] - mu, b = tr.V[i] - mv, c = tr.SU[i] - msu, d = tr.SV[i] - msv;
            num += a * c + b * d; den += c * c + d * d;
        }
        return St.Focus - num / den;
    }

    public (double Piston, double[] Tilt, double Curv) FocalSurface(double frac = 0.8, int n = 5) {
        double W = Width * PixMM / 2 * frac, H = Height * PixMM / 2 * frac;
        var ring = MakeRing(Sc.D / 2 * 0.75, 24);
        var rows = new List<double[]>(); var rhs = new List<double>();
        for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) {
            var q = new[] { -W + 2 * W * i / (n - 1), -H + 2 * H * j / (n - 1) };
            rows.Add(new[] { 1, q[0], q[1], q[0] * q[0] + q[1] * q[1] });
            rhs.Add(BestFocusAt(q, ring));
        }
        var s = LinAlg.Lstsq(rows, rhs);
        return (s[0], new[] { s[1], s[2] }, s[3]);
    }

    /// <summary>Geometric donut of the star imaged at q: outer rim (aperture edge) and inner edge (baffle shadow) traced
    /// as pupil rings, sensor at f0 +- dz (f0: local best focus).</summary>
    public (GeoSide Extra, GeoSide Intra) GeoDonut(double[] q, double dz, int nRing, double f0) {
        var u = DirectionFor(q);
        double a = Sc.D / 2;
        var outer = MakeRing(a * 0.9995, nRing); var inner = MakeRing(Sc.SecBaffleD / 2 * 1.0005, nRing);
        // the inner edge is the shadow of the baffle: rays grazing its mid-plane, projected into the entrance pupil
        var bc = new[] { (Baffle[0][0] + Baffle[1][0]) / 2, (Baffle[0][1] + Baffle[1][1]) / 2, (Baffle[0][2] + Baffle[1][2]) / 2 };
        for (int i = 0; i < nRing; i++) { inner.X[i] += bc[0] - u[0] / u[2] * bc[2]; inner.Y[i] += bc[1] - u[1] / u[2] * bc[2]; }
        GeoSide Side(int s) {
            var t = With(St with { Focus = f0 + s * dz });
            var ro = RingFit(t.TraceStar(u, outer, 0)); var ri = RingFit(t.TraceStar(u, inner, 0));
            return new GeoSide(new[] { ro.Cx, ro.Cy }, ro.R, ro.E2, new[] { ri.Cx - ro.Cx, ri.Cy - ro.Cy }, ri.R);
        }
        return (Side(1), Side(-1));
    }

    /// <summary>Ground-truth observables of the misaligned system (see <see cref="Truth"/>).</summary>
    public Truth ComputeTruth(double frac = 0.8, int n = 5, double dz = 2) {
        var fs = FocalSurface(frac, n);
        double W = Width * PixMM / 2 * frac, H = Height * PixMM / 2 * frac;
        var qs = new List<double[]>(); var gs = new List<(GeoSide Extra, GeoSide Intra)>();
        for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) {
            var q = new[] { -W + 2 * W * i / (n - 1), -H + 2 * H * j / (n - 1) };
            var f0 = fs.Piston + fs.Tilt[0] * q[0] + fs.Tilt[1] * q[1] + fs.Curv * (q[0] * q[0] + q[1] * q[1]);
            qs.Add(q); gs.Add(GeoDonut(q, dz, 48, f0));
        }
        var ast = FitAstig(qs.Select((q, k) => (q, new[] { (gs[k].Extra.E2[0] - gs[k].Intra.E2[0]) / 2, (gs[k].Extra.E2[1] - gs[k].Intra.E2[1]) / 2 }, 1.0)).ToList());
        var c = gs[qs.Count / 2];
        var coma = new[] { (c.Extra.Hole[0] + c.Intra.Hole[0]) / 2, (c.Extra.Hole[1] + c.Intra.Hole[1]) / 2 };
        double a = Sc.D / 2;
        var rows = new List<double[]>(); var ru = new List<double>(); var rv = new List<double>();
        for (int k = 0; k < qs.Count; k++) {
            var g = gs[k]; var rho = (g.Extra.R + g.Intra.R) / 2 / a;
            rows.Add(new[] { qs[k][0], qs[k][1], 1 });
            ru.Add((g.Extra.Hole[0] - g.Intra.Hole[0]) / 2 / rho);
            rv.Add((g.Extra.Hole[1] - g.Intra.Hole[1]) / 2 / rho);
        }
        var pu = LinAlg.Lstsq(rows, ru); var pv = LinAlg.Lstsq(rows, rv);
        var G = new[] { pu[0], pu[1], pv[0], pv[1] }; var g0 = new[] { pu[2], pv[2] };
        var det = G[0] * G[3] - G[1] * G[2];
        var hs = new[] { -(G[3] * g0[0] - G[1] * g0[1]) / det, -(-G[2] * g0[0] + G[0] * g0[1]) / det };
        return new Truth(coma, ast, fs.Tilt, fs.Piston, fs.Curv, hs, G);
    }

    /// <summary>Least-squares fit of A(q) = alpha q^2 + beta q + gamma (all complex) to (q, A, weight) samples.</summary>
    public static AstigField FitAstig(IList<(double[] Q, double[] A, double W)> samples) {
        var rows = new List<double[]>(); var rhs = new List<double>(); var w = new List<double>();
        foreach (var (q, A, ww) in samples) {
            double q2r = q[0] * q[0] - q[1] * q[1], q2i = 2 * q[0] * q[1];
            rows.Add(new[] { q2r, -q2i, q[0], -q[1], 1, 0 }); rhs.Add(A[0]); w.Add(ww);
            rows.Add(new[] { q2i, q2r, q[1], q[0], 0, 1 }); rhs.Add(A[1]); w.Add(ww);
        }
        var p = LinAlg.Lstsq(rows, rhs, w);
        double[] alpha = { p[0], p[1] }, beta = { p[2], p[3] }, gamma = { p[4], p[5] };
        // centre = beta / (-2 alpha), complex division
        double dr = -2 * alpha[0], di = -2 * alpha[1], dd = dr * dr + di * di;
        var centre = new[] { (beta[0] * dr + beta[1] * di) / dd, (beta[1] * dr - beta[0] * di) / dd };
        return new AstigField(alpha, beta, gamma, centre);
    }

    /// <summary>Circle centre, radius and m = 2 radius harmonic of traced ring points (rim model of the image analysis).</summary>
    static (double Cx, double Cy, double R, double[] E2) RingFit(StarTrace tr) {
        double cx = 0, cy = 0; int n = 0;
        for (int i = 0; i < tr.U.Length; i++) if (tr.Ok[i]) { cx += tr.U[i]; cy += tr.V[i]; n++; }
        cx /= n; cy /= n;
        double[] p = null;
        for (int it = 0; it < 6; it++) {
            var rows = new List<double[]>(); var rhs = new List<double>();
            for (int i = 0; i < tr.U.Length; i++) {
                if (!tr.Ok[i]) continue;
                double dx = tr.U[i] - cx, dy = tr.V[i] - cy, ph = Math.Atan2(dy, dx);
                rows.Add(new[] { 1, Math.Cos(ph), Math.Sin(ph), Math.Cos(2 * ph), Math.Sin(2 * ph) });
                rhs.Add(Math.Sqrt(dx * dx + dy * dy));
            }
            p = LinAlg.Lstsq(rows, rhs);
            cx += p[1]; cy += p[2];
            if (Math.Abs(p[1]) + Math.Abs(p[2]) < 1e-10) break;
        }
        return (cx, cy, p[0], new[] { p[3], p[4] });
    }

    public static Pupil MakeRing(double r, int n) {
        var x = new double[n]; var y = new double[n];
        for (int i = 0; i < n; i++) { var a = 2 * Math.PI * i / n; x[i] = r * Math.Cos(a); y[i] = r * Math.Sin(a); }
        return new Pupil(x, y);
    }
}
