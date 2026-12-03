// CollimationSession with real (simulated) frames: shake protection decides what enters the window, a
// both-side window calibrates the shadow reference, a later one-side window uses it.
using System.Text.Json;
using CollimationRC.Core.Optics;
using CollimationRC.Core.Stability;
using Xunit;
using Xunit.Abstractions;

namespace CollimationRC.Core.Tests;

public class SessionTests {
    readonly ITestOutputHelper _out;
    public SessionTests(ITestOutputHelper o) { _out = o; }

    internal static string FixtureDir() {
        var d = AppContext.BaseDirectory;
        while (d != null && !Directory.Exists(Path.Combine(d, "tests", "fixtures"))) d = Path.GetDirectoryName(d);
        return d == null ? null : Path.Combine(d, "tests", "fixtures");
    }

    internal sealed record Frame(float[] Data, int W, int H, double Focus);

    internal static (ScopeConfig Scope, JsonElement Root) Load() {
        var root = JsonDocument.Parse(File.ReadAllText(Path.Combine(FixtureDir(), "fixtures.json"))).RootElement;
        return (JsonSerializer.Deserialize<ScopeConfig>(root.GetProperty("scope").GetRawText()), root);
    }

    internal static List<Frame> Frames(JsonElement root, string scenario) =>
        root.GetProperty("scenarios").GetProperty(scenario).GetProperty("frames").EnumerateArray().Select(fr => {
            int w = fr.GetProperty("W").GetInt32(), h = fr.GetProperty("H").GetInt32();
            var raw = File.ReadAllBytes(Path.Combine(FixtureDir(), fr.GetProperty("file").GetString()));
            var data = new float[w * h];
            for (int i = 0; i < w * h; i++) data[i] = BitConverter.ToUInt16(raw, 2 * i);
            return new Frame(data, w, h, fr.GetProperty("focus").GetDouble());
        }).ToList();

    /// <summary>The whole field moved by dx pixels (what a turned primary screw does), edge filled with sky.</summary>
    static Frame Shifted(Frame f, int dx) {
        var sky = f.Data.OrderBy(v => v).ElementAt(f.Data.Length / 2);
        var d = new float[f.Data.Length];
        for (int y = 0; y < f.H; y++) for (int x = 0; x < f.W; x++) d[y * f.W + x] = x - dx >= 0 && x - dx < f.W ? f.Data[y * f.W + x - dx] : sky;
        return f with { Data = d };
    }

    [SkippableFact]
    public void ShakenFramesAreDroppedAndAFieldJumpRestartsTheWindow() {
        Skip.If(FixtureDir() == null, "fixtures missing: run node experiments/09_export_fixtures.mjs");
        var (sc, root) = Load();
        var s = new CollimationSession(sc) { SeeingFwhmArcsec = 2 };
        var frames = Frames(root, "single");
        SessionResult r = null;
        foreach (var f in frames) r = s.AddFrame(f.Data, f.W, f.H, f.Focus, 2);
        Assert.Equal(4, r.WindowFrames);
        Assert.Equal("single", r.MeasMode);
        // a mirror is moved: the field jumps by ~15" and stays there
        double asp = 206265 * s.PixMM / sc.F;
        int dx = (int)Math.Ceiling(15 / asp);
        var steps = new[] { 1, 2, 3, 0 }.Select(i => s.AddFrame(Shifted(frames[i], dx).Data, frames[i].W, frames[i].H, frames[i].Focus, 2)).ToList();
        foreach (var x in steps) _out.WriteLine($"{x.Stability.State} shift {x.Stability.ShiftArcsec:F1}\" reset {x.Stability.Reset} window {x.WindowFrames}");
        Assert.Equal(StabilityState.Disturbed, steps[0].Stability.State);
        Assert.Equal("shift", steps[0].Stability.Reason);
        Assert.False(steps[0].Stability.Accept);
        Assert.Equal(4, steps[0].WindowFrames); // not added
        Assert.Equal(StabilityState.Settling, steps[1].Stability.State);
        Assert.Equal(4, steps[1].WindowFrames);
        Assert.Equal(StabilityState.Stable, steps[2].Stability.State);
        Assert.True(steps[2].Stability.Reset);
        Assert.Equal(1, steps[2].WindowFrames); // the old frames describe the old mirror position
        Assert.False(steps[3].Stability.Reset);
        Assert.Equal(2, steps[3].WindowFrames);
        // no frames with this focus in the window during the disturbance: the tips still come from the window
        Assert.NotEmpty(steps[0].TipsFor("en"));
    }

    [SkippableFact]
    public void BothSidesCalibrateTheShadowReferenceForTheHomeSide() {
        Skip.If(FixtureDir() == null, "fixtures missing: run node experiments/09_export_fixtures.mjs");
        var (sc, root) = Load();
        var truthC = root.GetProperty("truth").GetProperty("coma").EnumerateArray().Select(v => v.GetDouble()).ToArray();
        var s = new CollimationSession(sc) { SeeingFwhmArcsec = 2 };
        SessionResult r = null;
        foreach (var f in Frames(root, "both")) r = s.AddFrame(f.Data, f.W, f.H, f.Focus, 2, calibrationSide: 1);
        Assert.Equal("both", r.MeasMode);
        Assert.True(r.Calibrated);
        Assert.NotNull(s.Calibration);
        Assert.True(s.Calibration.Sr > 0); // made for the extrafocal (home) side
        Assert.InRange(r.CalErr.Value, 0.05, 1.0);
        _out.WriteLine($"calibration dH {s.Calibration.DH[0]:F3},{s.Calibration.DH[1]:F3} mm, err {s.Calibration.Err:F3}");

        // phase 2: only the home side, new window
        s.ClearWindow();
        foreach (var f in Frames(root, "single")) r = s.AddFrame(f.Data, f.W, f.H, f.Focus, 2);
        Assert.Equal("single", r.MeasMode);
        Assert.True(r.CalibrationUsed);
        Assert.Contains(r.TipsFor("de"), t => t.Id == "meas.singleCal");
        Assert.Contains(r.TipsFor("en"), t => t.Id == "meas.singleCal" && t.Text.StartsWith("One focus side"));
        double dc = Math.Sqrt(Math.Pow(r.Coma[0] - truthC[0], 2) + Math.Pow(r.Coma[1] - truthC[1], 2));
        _out.WriteLine($"one side, calibrated: |coma - truth| = {dc * 1e3:F2} um (tolerance {r.Tol.Coma * 1e3:F2}), sysComa {r.SysComa * 1e3:F2}");
        Assert.True(dc < r.Tol.Coma);
        // the one-side T error includes the systematic floor
        Assert.True(r.ET.Min() >= CollimationRC.Core.Solver.CollimationSolver.OneSideTSys);

        // so does another target (the calibration used the estimate of the old one); the same target keeps it
        foreach (var f in Frames(root, "both")) s.AddFrame(f.Data, f.W, f.H, f.Focus, 2, calibrationSide: 1);
        Assert.NotNull(s.Calibration);
        s.Target = "tilter";
        Assert.NotNull(s.Calibration);
        s.Target = "mirrors";
        Assert.Null(s.Calibration);
        // a model change invalidates the calibration
        foreach (var f in Frames(root, "both")) s.AddFrame(f.Data, f.W, f.H, f.Focus, 2, calibrationSide: 1);
        Assert.NotNull(s.Calibration);
        s.SetScope(sc with { SecBaffleD = sc.SecBaffleD + 2 });
        Assert.Null(s.Calibration);
    }

    /// <summary>Automatic workflow at rest on one side: with KeepSides the frames of the other side stay in the full
    /// window, and nothing is calibrated from sides of different age.</summary>
    [SkippableTheory]
    [InlineData(true, "both")]
    [InlineData(false, "single")]
    public void KeepSidesKeepsTheOtherSideInAFullWindow(bool keep, string mode) {
        Skip.If(FixtureDir() == null, "fixtures missing: run node experiments/09_export_fixtures.mjs");
        var (sc, root) = Load();
        var both = Frames(root, "both");
        var s = new CollimationSession(sc) { Window = both.Count };
        foreach (var f in both) s.AddFrame(f.Data, f.W, f.H, f.Focus, 2);
        s.KeepSides = keep;
        var cal = s.Calibration;
        Assert.NotNull(cal);
        int other = s.AcceptedFrames(-1), home = s.AcceptedFrames(1);
        Assert.True(other > 0 && home > 0);
        SessionResult r = null;
        var homeFrame = both.Last(f => f.Focus > 0);
        for (int i = 0; i < 2 * both.Count; i++) r = s.AddFrame(homeFrame.Data, homeFrame.W, homeFrame.H, homeFrame.Focus, 2);
        Assert.Equal(mode, r.MeasMode);
        Assert.Equal(keep ? other : 0, s.AcceptedFrames(-1));
        Assert.Equal(both.Count, r.WindowFrames);
        Assert.Equal(keep, ReferenceEquals(cal, s.Calibration));
    }

    [SkippableFact]
    public void CalibrationForTheOtherSideIsNotUsed() {
        Skip.If(FixtureDir() == null, "fixtures missing: run node experiments/09_export_fixtures.mjs");
        var (sc, root) = Load();
        var s = new CollimationSession(sc) { SeeingFwhmArcsec = 2 };
        foreach (var f in Frames(root, "both")) s.AddFrame(f.Data, f.W, f.H, f.Focus, 2, calibrationSide: -1);
        Assert.True(s.Calibration.Sr < 0);
        s.ClearWindow();
        SessionResult r = null;
        foreach (var f in Frames(root, "single")) r = s.AddFrame(f.Data, f.W, f.H, f.Focus, 2);
        Assert.Equal("single", r.MeasMode);
        Assert.False(r.CalibrationUsed); // intrafocal calibration, extrafocal frames: bare model
        Assert.True(r.Calibrated);
        Assert.Contains(r.TipsFor("de"), t => t.Id == "meas.single");
    }
}
