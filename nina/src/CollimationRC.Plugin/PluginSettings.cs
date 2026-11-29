using System.ComponentModel;
using System.Runtime.CompilerServices;
using CollimationRC.Core;
using CollimationRC.Core.Optics;
using NINA.Profile;
using NINA.Profile.Interfaces;

namespace CollimationRC.Plugin;

/// <summary>Per-profile plugin settings (stored in the active NINA profile under the plugin GUID).
/// The plugin manifest (options page) and the dock panel each hold an instance; a change made through one
/// is announced by all of them, so both views and the capture loop see it.</summary>
public sealed class PluginSettings : INotifyPropertyChanged {
    public static readonly Guid PluginGuid = Guid.Parse("316be206-c376-4da5-b13c-0ef32e2d939a");
    // Both instances live as long as N.I.N.A. (MEF singletons), so the static subscription does not leak.
    static event Action<string> SettingChanged;
    readonly IProfileService _profile;
    readonly PluginOptionsAccessor _acc;

    public PluginSettings(IProfileService profile) {
        _profile = profile;
        _acc = new PluginOptionsAccessor(profile, PluginGuid);
        profile.ProfileChanged += (_, _) => { UpdateLanguage(); Raise(null); };
        // N.I.N.A. raises LocaleChanged when the UI language is changed in the options
        profile.LocaleChanged += (_, _) => UpdateLanguage();
        SettingChanged += Raise;
        Strings.Instance.LanguageChanged += () => Raise(nameof(NinaOpticsText));
        UpdateLanguage();
    }

    /// <summary>Plugin language = N.I.N.A.'s UI language (German if "de", else English).</summary>
    void UpdateLanguage() {
        try {
            Strings.Instance.SetLanguage(_profile.ActiveProfile?.ApplicationSettings?.Language);
        } catch (Exception ex) {
            NINA.Core.Utility.Logger.Warning($"RC-Kollimation: Sprache nicht lesbar: {ex.Message}");
        }
    }

    /// <summary>UI texts for XAML bindings ({Binding S[key]}).</summary>
    public Strings S => Strings.Instance;

    public event PropertyChangedEventHandler PropertyChanged;
    void Raise(string name) => PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
    static void Changed(string name) => SettingChanged?.Invoke(name);
    double D(double def, [CallerMemberName] string n = null) => _acc.GetValueDouble(n, def);
    void SetD(double v, [CallerMemberName] string n = null) { _acc.SetValueDouble(n, v); Changed(n); }
    int I(int def, [CallerMemberName] string n = null) => _acc.GetValueInt32(n, def);
    void SetI(int v, [CallerMemberName] string n = null) { _acc.SetValueInt32(n, v); Changed(n); }
    bool B(bool def, [CallerMemberName] string n = null) => _acc.GetValueBoolean(n, def);
    void SetB(bool v, [CallerMemberName] string n = null) { _acc.SetValueBoolean(n, v); Changed(n); }

    // ---- optics: taken from N.I.N.A. (profile / camera driver), each value can be overridden (0 = N.I.N.A.) ----
    /// <summary>Focal length of the RC itself in mm; 0 = from the NINA profile (divided by the reducer factor).</summary>
    public double FocalLengthOverride { get => D(0); set => SetD(value); }
    /// <summary>f-ratio of the RC itself; 0 = from the NINA profile.</summary>
    public double FocalRatioOverride { get => D(0); set => SetD(value); }
    /// <summary>Camera pixel size in µm (unbinned); 0 = from the camera driver.</summary>
    public double PixelSizeOverride { get => D(0); set => SetD(value); }
    /// <summary>Focal length factor of a reducer (1.0 = none or flattener, e.g. 0.8 or 0.67). NINA's profile normally
    /// holds the system focal length. Approximation: the reducer is a pure scale (its own aberrations are not modelled).</summary>
    public double ReducerFactor { get => D(1.0); set => SetD(value); }
    /// <summary>For display on the options page.</summary>
    public string NinaOpticsText {
        get {
            var S = Strings.Instance;
            var tel = _profile.ActiveProfile?.TelescopeSettings;
            if (tel == null) return S["noProfile"];
            var c = S.Culture;
            return S.F("ninaOptics", tel.Name,
                tel.FocalLength > 0 ? tel.FocalLength.ToString("0", c) + " mm" : S["notSet"],
                tel.FocalRatio > 0 ? "f/" + tel.FocalRatio.ToString("0.0#", c) : S["notSet"]);
        }
    }

    /// <summary>Values actually used: NINA unless overridden.</summary>
    public OpticsValues ResolveOptics(double cameraPixelUm) {
        var tel = _profile.ActiveProfile.TelescopeSettings;
        return OpticsValues.Resolve(tel.FocalLength, tel.FocalRatio, cameraPixelUm,
            FocalLengthOverride, FocalRatioOverride, PixelSizeOverride, ReducerFactor);
    }

    // ---- RC design (0 = typical value from the aperture) ----
    /// <summary>Focal length of the primary mirror in mm; 0 = 3 x aperture (primary f/3, as in most RCs).</summary>
    public double PrimaryFocalLength { get => D(0); set => SetD(value); }
    /// <summary>Back focus: primary vertex to the focal plane, mm; 0 = 1.1 x aperture.</summary>
    public double BackFocus { get => D(0); set => SetD(value); }
    /// <summary>Diameter of the secondary baffle (central obstruction), mm; 0 = 46 % of the aperture.</summary>
    public double SecondaryBaffleDiameter { get => D(0); set => SetD(value); }
    /// <summary>The secondary tilts about the tip of its centre screw, this far behind the mirror surface (mm).</summary>
    public double SecondaryPivot { get => D(20); set => SetD(value); }
    /// <summary>The primary cell tilts about this depth behind the mirror surface (mm).</summary>
    public double PrimaryPivot { get => D(25); set => SetD(value); }
    /// <summary>A field flattener (not a reducer) sits in front of the camera.</summary>
    public bool HasFlattener { get => B(false); set => SetB(value); }

    // ---- collimation screws, positions as they appear in the image (0 = top, clockwise) ----
    public double PrimaryScrewRadius { get => D(80); set => SetD(value); }
    public double PrimaryScrewPitch { get => D(0.8); set => SetD(value); }
    public double PrimaryScrewAngleA { get => D(0); set => SetD(value); }
    /// <summary>B and C follow A clockwise in the image (false: anticlockwise).</summary>
    public bool PrimaryScrewsClockwise { get => B(true); set => SetB(value); }
    public double SecondaryScrewRadius { get => D(14); set => SetD(value); }
    public double SecondaryScrewPitch { get => D(0.5); set => SetD(value); }
    public double SecondaryScrewAngle1 { get => D(0); set => SetD(value); }
    public bool SecondaryScrewsClockwise { get => B(true); set => SetB(value); }
    /// <summary>A camera tilter (tilt adapter with three push-pull screws) is fitted: the solver uses it for the
    /// focal-plane tilt; without one, the mirrors take out the tilt as far as coma and astigmatism allow.</summary>
    public bool HasTilter { get => B(true); set => SetB(value); }
    public double TilterScrewRadius { get => D(32); set => SetD(value); }
    public double TilterScrewPitch { get => D(0.5); set => SetD(value); }
    public double TilterScrewAngleI { get => D(0); set => SetD(value); }
    public bool TilterScrewsClockwise { get => B(true); set => SetB(value); }

    // ---- measurement ----
    public double DefocusMM { get => D(3.0); set => SetD(value); }
    public double ExposureSeconds { get => D(2); set => SetD(value); }
    /// <summary>Largest binning offered (the camera may allow less: the capture then uses its maximum).</summary>
    public const int MaxBinning = 4;
    /// <summary>Binning of the measurement frames, 1..4. 2×2 is the setting the measurement was studied with in simulation.</summary>
    public int Binning {
        get => Math.Clamp(I(2), 1, MaxBinning);
        set { SetI(Math.Clamp(value, 1, MaxBinning)); Raise(nameof(Binning)); Raise(nameof(BinningIndex)); }
    }
    /// <summary>For the options page: 0 = 1×1 … 3 = 4×4.</summary>
    public int BinningIndex { get => Binning - 1; set => Binning = value + 1; }
    /// <summary>0 = automatic two-phase workflow (the plugin drives the focuser: phase 1 alternates intra/extra around the
    /// focus position, phase 2 stays on one side); 1 = manual (the user moves the focuser).</summary>
    public int Workflow { get => I(0); set => SetI(value); }
    /// <summary>Focuser position of best focus (steps); set from the current position when starting.</summary>
    public int FocusZeroPosition { get => I(0); set => SetI(value); }
    /// <summary>Focuser step size (µm of defocus per step) learned from the donut sizes in the last run; 0 = unknown.</summary>
    public double LearnedStepUm { get => D(0); set => SetD(value); }
    /// <summary>Increasing focuser steps move the camera outwards (extrafocal).</summary>
    public bool StepsIncreaseOutwards { get => B(true); set => SetB(value); }
    /// <summary>Without focuser: the defocus the user has set by hand (mm, + = extrafocal).</summary>
    public double ManualDefocusMM { get => D(3.0); set => SetD(value); }
    public double SeeingArcsec { get => D(2.5); set => SetD(value); }
    public double DesignSeeingArcsec { get => D(2); set => SetD(value); }
    public bool ShowFramesInNina { get => B(true); set => SetB(value); }
    public int WindowFrames { get => I(20); set => SetI(value); }

    // ---- remote interface (Touch 'N' Stars, browsers); the Newton plugin uses 1890 ----
    public bool ApiEnabled { get => B(true); set => SetB(value); }
    public int ApiPort { get => I(1891); set => SetI(value); }

    /// <summary>"tilter" or "mirrors" (see <see cref="HasTilter"/>).</summary>
    public string Target => HasTilter ? "tilter" : "mirrors";

    static Screws ScrewSet(double radius, double pitch, double angle, bool cw, string[] labels) =>
        new(radius, pitch, CollimationRC.Core.Solver.CollimationSolver.ScrewsFromImage(angle, cw), labels);
    public Screws PrimaryScrews => ScrewSet(PrimaryScrewRadius, PrimaryScrewPitch, PrimaryScrewAngleA, PrimaryScrewsClockwise, new[] { "A", "B", "C" });
    public Screws SecondaryScrews => ScrewSet(SecondaryScrewRadius, SecondaryScrewPitch, SecondaryScrewAngle1, SecondaryScrewsClockwise, new[] { "1", "2", "3" });
    public Screws TilterScrews => ScrewSet(TilterScrewRadius, TilterScrewPitch, TilterScrewAngleI, TilterScrewsClockwise, new[] { "I", "II", "III" });

    /// <summary>Builds the optical model from N.I.N.A. values (or overrides), the camera and these settings. A reducer is
    /// modelled as a pure scale: the sensor is mapped into the RC's own focal plane (pixel / factor).</summary>
    public ScopeConfig ToScope(OpticsValues optics, int bin, int width, int height) {
        double d = optics.ApertureMM, f = optics.FocalLengthMM;
        double f1 = PrimaryFocalLength > 0 ? PrimaryFocalLength : 3 * d;
        if (f1 >= f) f1 = f / 2.5; // the secondary must magnify
        double b = BackFocus > 0 ? BackFocus : 1.1 * d;
        double baffle = SecondaryBaffleDiameter > 0 ? SecondaryBaffleDiameter : 0.46 * d;
        var factor = optics.ReducerFactor > 0 ? optics.ReducerFactor : 1;
        return new ScopeConfig {
            Name = _profile.ActiveProfile.TelescopeSettings.Name, D = d, F = f, F1 = f1, B = b,
            SecBaffleD = baffle, SecD = baffle * 0.9, HoleD = 0.28 * d, PriBaffleD = 0.256 * d, PriBaffleOD = 0.28 * d, PriBaffleLen = 0.6 * d,
            SpiderWidth = Math.Max(1, d / 100), SecPivot = SecondaryPivot, PriPivot = PrimaryPivot, Flattener = HasFlattener,
            Pixel = optics.PixelSizeUm / factor, Bin = bin, Nx = width * bin, Ny = height * bin,
            PrimaryScrews = PrimaryScrews, SecondaryScrews = SecondaryScrews, TilterScrews = TilterScrews,
        };
    }
}
