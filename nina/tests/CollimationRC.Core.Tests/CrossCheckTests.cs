// Cross-check of the C# port against the JavaScript reference implementation.
// Fixtures are produced by experiments/09_export_fixtures.mjs (node) into tests/fixtures/.
using System.Text.Json;
using CollimationRC.Core;
using CollimationRC.Core.Fit;
using CollimationRC.Core.Optics;
using CollimationRC.Core.Solver;
using CollimationRC.Core.Stability;
using Xunit;
using Xunit.Abstractions;

namespace CollimationRC.Core.Tests;

public class CrossCheckTests {
    readonly ITestOutputHelper _out;
    public CrossCheckTests(ITestOutputHelper o) { _out = o; }

    static string FixtureDir() => SessionTests.FixtureDir();
    static JsonElement Load() => JsonDocument.Parse(File.ReadAllText(Path.Combine(FixtureDir(), "fixtures.json"))).RootElement;
    static double[] Arr(JsonElement e) => e.EnumerateArray().Select(x => x.GetDouble()).ToArray();
    static ScopeConfig Scope(JsonElement s) => JsonSerializer.Deserialize<ScopeConfig>(s.GetRawText());
    static MisalignState State(JsonElement s) {
        var st = MisalignState.Zero;
        foreach (var p in s.EnumerateObject()) {
            var v = p.Value.GetDouble();
            st = p.Name switch {
                "sDecX" => st with { SDecX = v }, "sDecY" => st with { SDecY = v }, "camDecX" => st with { CamDecX = v }, "camDecY" => st with { CamDecY = v },
                _ => st.With(p.Name, v),
            };
        }
        return st;
    }
    static void Near(double[] exp, double[] act, double tol, string what) {
        for (int i = 0; i < exp.Length; i++) Assert.True(Math.Abs(exp[i] - act[i]) <= tol, $"{what}[{i}]: expected {exp[i]:G6}, got {act[i]:G6} (tol {tol})");
    }
    static void Near(double exp, double act, double tol, string what) => Near(new[] { exp }, new[] { act }, tol, what);

    [SkippableFact]
    public void OpticalModelMatchesJs() {
        Skip.If(FixtureDir() == null, "fixtures missing: run node experiments/09_export_fixtures.mjs");
        var f = Load(); var o = f.GetProperty("optics");
        var des = o.GetProperty("design"); var d = ScopeConfig.Default.Design;
        Near(des.GetProperty("K1").GetDouble(), d.K1, 1e-12, "K1"); Near(des.GetProperty("K2").GetDouble(), d.K2, 1e-12, "K2");
        Near(des.GetProperty("R2").GetDouble(), d.R2, 1e-9, "R2"); Near(des.GetProperty("d").GetDouble(), d.D, 1e-9, "d");
        foreach (var (key, sc) in new[] { ("default", ScopeConfig.Default), ("rc10", Scope(o.GetProperty("scope10"))), ("flat", Scope(o.GetProperty("scopeFlat"))) }) {
            foreach (var item in o.GetProperty(key).EnumerateArray()) {
                var t = new RCTelescope(sc, State(item.GetProperty("state"))).ComputeTruth();
                var js = item.GetProperty("truth");
                Near(Arr(js.GetProperty("coma")), t.Coma, 1e-8, $"{key} coma");
                Near(Arr(js.GetProperty("centre")), t.Centre, 1e-6, $"{key} centre");
                Near(Arr(js.GetProperty("alpha")), t.Astig.Alpha, 1e-11, $"{key} alpha");
                Near(Arr(js.GetProperty("gamma")), t.Astig.Gamma, 1e-9, $"{key} gamma");
                Near(Arr(js.GetProperty("T")), t.T, 1e-8, $"{key} T");
                Near(js.GetProperty("curv").GetDouble(), t.Curv, 1e-9, $"{key} curv");
                Near(Arr(js.GetProperty("H")), t.H, 1e-5, $"{key} H");
                Near(Arr(js.GetProperty("G")), t.G, 1e-8, $"{key} G");
            }
        }
        var scf = Scope(f.GetProperty("scope"));
        Near(Arr(o.GetProperty("theoryG")), FieldFit.TheoryG(scf), 1e-9, "theoryG");
        var j = CollimationSolver.Jacobian(scf);
        foreach (var col in o.GetProperty("jacobian").EnumerateObject()) {
            Near(Arr(col.Value.GetProperty("coma")), j.Cols[col.Name].Coma, 1e-5, "J coma " + col.Name);
            Near(Arr(col.Value.GetProperty("centre")), j.Cols[col.Name].Centre, 1e-1, "J centre " + col.Name);
            Near(Arr(col.Value.GetProperty("T")), j.Cols[col.Name].T, 1e-5, "J T " + col.Name);
            Near(Arr(col.Value.GetProperty("H")), j.Cols[col.Name].H, 1e-1, "J H " + col.Name);
        }
        var tol = CollimationSolver.Tolerances(scf);
        var jt = o.GetProperty("tolerances");
        Near(jt.GetProperty("coma").GetDouble(), tol.Coma, 1e-12, "tol coma");
        Near(jt.GetProperty("centre").GetDouble(), tol.Centre, 1e-9, "tol centre");
        Near(jt.GetProperty("T").GetDouble(), tol.T, 1e-12, "tol T");
        foreach (var s in o.GetProperty("screwsFromImage").EnumerateArray())
            Near(Arr(s.GetProperty("angles")), CollimationSolver.ScrewsFromImage(s.GetProperty("deg").GetDouble(), s.GetProperty("cw").GetBoolean()), 1e-9, "screwsFromImage");
        var cor = o.GetProperty("correction");
        var est = cor.GetProperty("est").EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetDouble());
        var adv = CollimationSolver.Correction(scf, est);
        foreach (var (part, list) in new[] { ("primary", adv.Primary), ("secondary", adv.Secondary), ("tilter", adv.Tilter) })
            Near(cor.GetProperty("advice").GetProperty(part).EnumerateArray().Select(a => a.GetProperty("deg").GetDouble()).ToArray(), list.Select(a => a.Deg).ToArray(), 1e-9, "correction " + part);
    }

    static SessionResult Run(CollimationSession session, JsonElement sce, ITestOutputHelper log, int? calSide = null) {
        SessionResult r = null;
        foreach (var fr in sce.GetProperty("frames").EnumerateArray()) {
            int w = fr.GetProperty("W").GetInt32(), h = fr.GetProperty("H").GetInt32();
            var raw = File.ReadAllBytes(Path.Combine(FixtureDir(), fr.GetProperty("file").GetString()));
            var data = new float[w * h];
            for (int i = 0; i < w * h; i++) data[i] = BitConverter.ToUInt16(raw, 2 * i);
            r = session.AddFrame(data, w, h, fr.GetProperty("focus").GetDouble(), fr.GetProperty("exp").GetDouble(), calSide);
            var jsN = fr.GetProperty("jsDonuts").GetInt32();
            log.WriteLine($"frame focus {fr.GetProperty("focus").GetDouble()}: donuts C# {r.Stats.Used} / JS {jsN}, with m2 C# {r.Donuts.Count(d => d.E2 != null)} / JS {fr.GetProperty("jsM2").GetInt32()}");
            Assert.InRange(r.Stats.Used, jsN - 2, jsN + 2);
        }
        return r;
    }

    void Compare(JsonElement js, SessionResult r) {
        _out.WriteLine($"mode {r.MeasMode}; coma {r.Coma[0] * 1e3:F3},{r.Coma[1] * 1e3:F3} um (JS {string.Join(",", Arr(js.GetProperty("coma")).Select(v => (v * 1e3).ToString("F3")))}); "
            + $"centre {r.Centre[0]:F3},{r.Centre[1]:F3} mm (JS {string.Join(",", Arr(js.GetProperty("centre")).Select(v => v.ToString("F3")))}); T {r.T[0] * 1e3:F3},{r.T[1] * 1e3:F3} mrad");
        Assert.Equal(js.GetProperty("mode").GetString(), r.MeasMode);
        Near(Arr(js.GetProperty("coma")), r.Coma, 0.1e-3, "coma vs JS");
        Near(Arr(js.GetProperty("centre")), r.Centre, 0.05, "centre vs JS");
        Near(Arr(js.GetProperty("T")), r.T, 3e-5, "T vs JS");
        var eComa = Arr(js.GetProperty("eComa")); Near(eComa, r.EComa, 0.05 * eComa.Max(), "eComa vs JS");
        var eCentre = Arr(js.GetProperty("eCentre")); Near(eCentre, r.ECentre, 0.05 * eCentre.Max(), "eCentre vs JS");
        var eT = Arr(js.GetProperty("eT")); Near(eT, r.ET, 0.05 * eT.Max(), "eT vs JS");
        Near(js.GetProperty("alpha").GetDouble(), r.Alpha, 0.03 * Math.Abs(r.Alpha), "alpha vs JS");
        foreach (var (part, list) in new[] { ("primary", r.Advice.Primary), ("secondary", r.Advice.Secondary), ("tilter", r.Advice.Tilter) }) {
            var jsDeg = js.GetProperty("advice").GetProperty(part).EnumerateArray().Select(a => a.GetProperty("deg").GetDouble()).ToArray();
            Near(jsDeg, list.Select(a => a.Deg).ToArray(), 1.0 + 0.02 * jsDeg.Max(Math.Abs), part + " screw deg");
        }
    }

    [SkippableTheory]
    [InlineData("both")]
    [InlineData("single")]
    [InlineData("two")]
    public void PipelineMatchesJsAndTruth(string scenario) {
        Skip.If(FixtureDir() == null, "fixtures missing: run node experiments/09_export_fixtures.mjs");
        var f = Load();
        var sc = Scope(f.GetProperty("scope"));
        var session = new CollimationSession(sc) { SeeingFwhmArcsec = 2 };
        var sce = f.GetProperty("scenarios").GetProperty(scenario);
        var r = Run(session, sce, _out);
        Compare(sce.GetProperty("js"), r);
        Assert.Equal(StabilityState.Stable, r.Stability.State); // steady simulated frames are all used
        Assert.Equal(sce.GetProperty("frames").GetArrayLength(), r.WindowFrames);
        // and the physics: coma and astigmatism centre within their imaging tolerance of the truth
        var truth = f.GetProperty("truth");
        Near(Arr(truth.GetProperty("coma")), r.Coma, r.Tol.Coma, "coma vs truth");
        Near(Arr(truth.GetProperty("centre")), r.Centre, r.Tol.Centre, "centre vs truth");
        Near(Arr(truth.GetProperty("T")), r.T, r.Tol.T, "T vs truth");
        Assert.NotEmpty(r.Tips);
    }

    [SkippableFact]
    public void CalibratedOneSideMatchesJs() {
        Skip.If(FixtureDir() == null, "fixtures missing: run node experiments/09_export_fixtures.mjs");
        var f = Load();
        var sc = Scope(f.GetProperty("scope"));
        var session = new CollimationSession(sc) { SeeingFwhmArcsec = 2 };
        Run(session, f.GetProperty("scenarios").GetProperty("both"), _out, calSide: 1);
        var jc = f.GetProperty("calibration");
        Near(Arr(jc.GetProperty("hRef")), session.Calibration.HRef, 0.05, "calibration hRef");
        Near(jc.GetProperty("alpha").GetDouble(), session.Calibration.Alpha.Value, 0.03 * Math.Abs(session.Calibration.Alpha.Value), "calibration alpha");
        Near(jc.GetProperty("even").GetProperty("eps").GetDouble(), session.Calibration.Even.Eps, 2e-6, "calibration eps");
        session.ClearWindow();
        var r = Run(session, f.GetProperty("scenarios").GetProperty("single"), _out);
        Assert.True(r.CalibrationUsed);
        Compare(f.GetProperty("scenarios").GetProperty("single").GetProperty("jsCal"), r);
    }
}
