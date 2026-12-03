// JSON-ready status object of the HTTP interface (GET /status, SSE "result" events). Built from plain
// inputs so that it can be tested without N.I.N.A.; the plugin fills ApiStatusInput on its UI thread.
using CollimationRC.Core.Solver;
using CollimationRC.Core.Stability;

namespace CollimationRC.Core.Http;

public sealed class ApiStatusInput {
    public bool Running;
    /// <summary>Status line in the requested language.</summary>
    public string StatusText;
    public double FocusMM;
    public SessionResult Result;
    public OpticsValues Optics;
    /// <summary>Target of the estimate: "tilter" (mirrors and camera tilter) or "mirrors".</summary>
    public string Target = "tilter";
    public WorkflowStatus Workflow;
    /// <summary>The measurement window restarted recently because the shake protection saw the field jump.</summary>
    public bool RecentReset;
    /// <summary>"Other focus side" can be applied (not in the automatic workflow, which drives the focuser itself).</summary>
    public bool FlipAllowed = true;
    /// <summary>System focal length (mm) and linear obstruction of the model, for the coma in arcsec.</summary>
    public double ScopeFocalLengthMM = 1624, Obstruction = 0.46;
}

public static class TipLabels {
    /// <summary>Generic button text for an advisor tip with an action.</summary>
    public static string Apply(string lang) => AdvisorTexts.Normalize(lang) == "en" ? "Apply" : "Übernehmen";

    /// <summary>Button text for a tip, null if it has no action (or only a flip that is not allowed).</summary>
    public static string ActionLabel(AdvisorTip t, string lang, bool flipAllowed = true) {
        var a = t.Action;
        if (a == null) return null;
        bool other = a.DefocusMM.HasValue || a.ExpFactor.HasValue || a.Exposure.HasValue;
        if (a.Flip && !other && !flipAllowed) return null;
        return a.Flip ? a.Label ?? Apply(lang) : Apply(lang);
    }
}

public static class ApiStatus {
    /// <summary>Length of the coma flare (tangential coma 3 C_s) in arcsec from the donut hole offset 2 (1 - eps^2) C_s (mm).</summary>
    public static double ComaArcsec(double[] coma, double focalLengthMM, double obstruction) =>
        3 * Math.Sqrt(coma[0] * coma[0] + coma[1] * coma[1]) / (2 * (1 - obstruction * obstruction)) / focalLengthMM * 206265;

    static object Vec(double[] v, double[] e, double scale = 1) => v == null ? null : new {
        u = v[0] * scale, v = v[1] * scale, eu = e?[0] * scale, ev = e?[1] * scale, length = Math.Sqrt(v[0] * v[0] + v[1] * v[1]) * scale,
    };

    static object Screws(IEnumerable<ScrewAdvice> a) => a?.Select(s => new {
        label = s.Label, deg = s.Deg, errDeg = s.ErrDeg, turns = s.Turns, mm = s.MM, quiet = s.IsQuiet,
    }).ToList();

    static string Src(ValueSource s) => s.ToString().ToLowerInvariant();

    public static object Stability(StabilityResult s, bool recentReset) => s == null ? null : new {
        state = s.State, settled = s.Settled, needed = s.Needed, shiftArcsec = s.ShiftArcsec, reason = s.Reason,
        reset = s.Reset, accepted = s.Accept, recentReset,
    };

    public static object Workflow(WorkflowStatus w) => w == null ? null : new {
        mode = w.ModeName, phase = w.PhaseName,
        progress = w.Phase == WorkflowPhase.Measure && w.Done.HasValue ? new { done = w.Done.Value, total = w.Total ?? 0 } : null,
        refining = w.Refining, calibrated = w.Calibrated, calErr = w.CalErr, distanceMM = w.Distance, home = w.Home, failure = w.Failure,
    };

    public static object Tips(IEnumerable<AdvisorTip> tips, string lang, bool flipAllowed) =>
        tips?.Select((t, i) => new {
            index = i, id = t.Id, area = t.Area, level = t.Level, @params = t.Params, text = t.Text,
            actionLabel = TipLabels.ActionLabel(t, lang, flipAllowed),
        }).ToList();

    /// <summary>Latest measurement as a JSON-ready object (fully materialised), texts in <paramref name="lang"/>.</summary>
    public static object Build(ApiStatusInput i, string lang) {
        var r = i.Result;
        var optics = i.Optics;
        return new {
            apiVersion = CollimationHttpServer.ApiVersion, lang = AdvisorTexts.Normalize(lang),
            running = i.Running, status = i.StatusText, focusMM = i.FocusMM,
            frameNo = r?.FrameNo ?? 0, windowFrames = r?.WindowFrames ?? 0, measMode = r?.MeasMode,
            calibrationUsed = r?.CalibrationUsed ?? false, // one-side estimate with the calibrated shadow reference
            // field-constant coma as the donut hole offset (um) and as the length of the coma flare (arcsec)
            comaUm = Vec(r?.Coma, r?.EComa, 1e3), comaToleranceUm = r?.Tol?.Coma * 1e3,
            comaArcsec = r?.Coma == null || r.Tol == null ? null : (double?)ComaArcsec(r.Coma, i.ScopeFocalLengthMM, i.Obstruction),
            comaToleranceArcsec = r?.Tol?.ComaArcsec,
            astigmatismCentreMM = Vec(r?.Centre, r?.ECentre), astigmatismToleranceMM = r?.Tol?.Centre,
            astigmatismNodesMM = r?.Nodes?.Select(n => new { u = n[0], v = n[1] }).ToList(),
            focalPlaneTiltMrad = Vec(r?.T, r?.ET, 1e3), toleranceMrad = r?.Tol?.T * 1e3,
            diagnostics = r?.Gamma == null ? null : new {
                constantAstigmatismUm = Math.Sqrt(r.Gamma[0] * r.Gamma[0] + r.Gamma[1] * r.Gamma[1]) * 1e3,
                constantAstigmatismErrUm = Math.Sqrt(r.EGamma[0] * r.EGamma[0] + r.EGamma[1] * r.EGamma[1]) * 1e3,
                designAstigmatismRatio = r.AlphaRatio,
                radialComaCornerUm = Math.Abs(r.KIso) * (r.Tol?.RCorner ?? 0) * 1e3,
                cornerDefocusUm = r.CornerDefocusMM * 1000,
            },
            focusMeasuredMM = r?.FocusMeasured,
            optics = optics == null ? null : new {
                focalLengthMM = optics.FocalLengthMM, focalLengthSource = Src(optics.FocalLengthSource),
                fRatio = optics.FRatio, fRatioSource = Src(optics.FRatioSource),
                apertureMM = optics.ApertureMM,
                pixelSizeUm = optics.PixelSizeUm, pixelSizeSource = Src(optics.PixelSizeSource),
                reducerFactor = optics.ReducerFactor, usesDefaults = optics.UsesDefaults,
            },
            stats = r == null ? null : new {
                donuts = r.Stats.Used, blobs = r.Stats.Blobs, saturated = r.Stats.Saturated, medianRadiusPx = r.Stats.MedR, ringSNR = r.Stats.P75RingSNR,
                edgeWidthPx = r.Stats.MedEdgeWidth, edgeSmearPx = r.Stats.EdgeSmear,
            },
            stability = Stability(r?.Stability, i.RecentReset),
            workflow = Workflow(i.Workflow),
            // positive deg = push screw in (the mirror moves towards the other mirror, the tilter pushes the camera away)
            advice = r?.Advice == null ? null : new {
                primary = Screws(r.Advice.Primary), secondary = Screws(r.Advice.Secondary), tilter = Screws(r.Advice.Tilter),
                target = i.Target,
            },
            tilts = r?.Estimate?.Est.ToDictionary(k => k.Key, k => k.Value * 1e3),
            tips = Tips(r?.TipsFor(lang), lang, i.FlipAllowed),
        };
    }
}
