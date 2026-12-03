# N.I.N.A. plugin “RC-Kollimation”

**English** · [Deutsch](README.de.md)

Collimates a Ritchey–Chrétien (primary, secondary and camera tilter) from defocused stars in the live image of the astro camera and shows the required screw turns in degrees – live, while you turn. For **N.I.N.A. 3.2** (stable, .NET 8). It has its own identity (GUID, plugin folder `RC-Kollimation`, HTTP port 1891) and runs next to the Newton plugin.

> **Status: test version.** The measurement core is tested against the JavaScript reference. The plugin has run in N.I.N.A. 3.2 on Windows with simulators (camera in directory mode with simulated RC frames, ASCOM focuser): automatic and manual workflow, calibration, screw advice, binning fallback, German and English, with the same numbers as the measurement core. It has not yet run on a real telescope.

<p align="center">
  <img src="../docs/images/nina-panel-adjust.png" width="640" alt="The RC Collimation panel in N.I.N.A. in phase 2: amber banner, star field with coma arrow and astigmatism centre, the three verdicts, and the screw turns for primary, secondary and tilter">
</p>

## Installation

**With automatic updates** (recommended): in N.I.N.A., enter `https://neutralenull.github.io/RC-Star-Collimation-Aid/nina` under **Options → General → Plugin Repositories → +**, then **Plugins → Available → RC-Kollimation → Install** and restart N.I.N.A.

**By hand:**
1. Download `RCKollimation-X.Y.Z.zip` from the [Releases](https://github.com/NeutraleNull/RC-Star-Collimation-Aid/releases) (or the CI artifact “RC-Kollimation-ci-…”).
2. Extract the contents to `%LOCALAPPDATA%\NINA\Plugins\3.0.0\RC-Kollimation\`.
3. Restart N.I.N.A. In the Imaging tab, the icon to the left of “Info” shows the dock panel **RC Collimation**.

Test guide for beta testers: [TESTING.md](TESTING.md).

## Setup (Plugins → RC-Kollimation)

<img src="../docs/images/nina-options.png" width="640" alt="The plugin's options page under Plugins, Installed: focal length, f-ratio and pixel size with their source, the RC data with their typical values, and the screw positions with the hand test">

- **Optics from N.I.N.A.:** focal length and f-ratio from the profile, pixel size from the camera driver; each can be overridden (0 = N.I.N.A.). With a reducer, the **reducer factor** (e.g. 0.8) converts the system focal length back to the RC (approximation: pure scale).
- **RC data** (0 = typical value from the aperture): primary focal length (3 × aperture), back focus from the primary vertex to the focal plane (1.1 × aperture), secondary baffle diameter (46 %), pivots of secondary (centre screw tip, 20 mm behind the surface) and primary cell (25 mm), field flattener yes/no. They need not be exact: 15 mm at a pivot or 3 % in a focal length cost a few percent per round of collimation.
- **Screws, as they appear in the image.** For primary (A, B, C), secondary (1, 2, 3) and tilter (I, II, III): distance from the centre, thread pitch, the angle of the first screw in the image (0° = top, clockwise) and whether the others follow clockwise. Without a tilter, untick “camera tilter fitted”: the mirrors then take out the tilt as far as coma and astigmatism allow.
  - **Hand test:** defocus inwards (intrafocal), hold a hand in front of the aperture at screw A: the shadow appears in the donuts in the direction of A. Note the angle, repeat for B to see the order. The same works for the secondary screws and the tilter screws (azimuth around the axis). A mirrored camera image is covered by the same two settings.
- **Focuser:** “increasing steps = move out”.
- **Binning for the measurement:** 1×1 to 4×4 (default 2×2, the setting the measurement was studied with in simulation). 1×1 needs four times the memory and computing time; 3×3 and 4×4 need more defocus, which the measurement assistant suggests. If the camera does not offer the chosen binning, the plugin uses the next smaller one and says so. The optics line in the panel shows the binning in use.
- **Seeing** for the assistant; **design seeing** for the tolerances (default 2″).
- **HTTP interface** on/off and port (default **1891**); changes apply immediately.
- **Language:** panel, options, status lines and tips follow N.I.N.A.'s language (German or English).

## Usage

1. Slew to a rich star field with stars out to the corners, focus, press **Start**. If the mount is not tracking, the plugin asks to switch tracking on. Every start begins with an empty measurement window (the one-side calibration is kept): screws turned while the plugin was stopped leave no trace in old frames.
2. **Automatic workflow** (needs a focuser): the focuser probes the donut size, then **phase 1** alternates between ±defocus (default ±3 mm, the assistant corrects it) until coma, astigmatism centre and tilt are known to a quarter of their tolerance, at the latest when the measurement window is full (10 frames per side), and calibrates the one-side reference. After 48 frames without a measurement from both sides the run stops, the focuser returns to focus, and the banner says why. **Phase 2** keeps the focuser on the extrafocal side while you turn; once the telescope is calm for 3 frames, the other side is measured again. When both sides are complete the focuser rests; every 30 frames, and after a shake without a field jump, it measures the other side anew in one go. “Measure again” restarts phase 1.
3. **Manual / without a focuser:** you defocus by hand; after 3 frames the banner asks you to turn through focus. The plugin reads the side from the image (parallax of the baffle shadow; an RC has no field-linear coma, so this works at any defocus). Swapped sides are detected and corrected.
4. Turn the screws as listed. **In ↻** = push screw in (loosen the pull screw first): the primary moves towards the secondary there, the secondary towards the primary, the tilter pushes the camera away. The **shake protection** discards frames while the telescope swings and restarts the window after a field jump.
   - It follows a slowly wandering field (unguided mount, imprecise polar alignment, periodic error of a harmonic drive) up to about 0.75" per second, at 3.5 as at 8 s per frame; only sudden jumps count as a turn. It follows a fast periodic error (period under about 4 min) less well at long frame intervals.
   - Limits: the **tilter** does not shift the field at all, and a screw turned very slowly (a few degrees over a minute) looks like drift. Afterwards press **“I turned a screw”**: the button starts a new measurement window; the learnt drift of the mount is kept and checked against the next frames, so a drifting mount costs no frames. Always press it after the tilter, at the mirrors only after a very slow turn.

<img src="../docs/images/nina-banner-states.png" width="626" alt="The three banner colours: grey 'Don't touch: the focuser measures both sides of focus.', amber 'Turn the screws as listed, then let go. The measurement notices the turn and restarts.', green 'Done: coma, astigmatism and focal-plane tilt are within tolerance.'">

**The panel:** step bar and a banner (amber: your turn, grey: hands off, green: done), the preview (donut fits with ellipticity strokes, astigmatism centre with its tolerance circle, coma and tilt arrows), the three verdicts (coma in arcsec of flare length, astigmatism centre in mm, tilt in mrad, each with ✓ or the multiple of the tolerance), then primary, secondary and tilter side by side with plate and screw list, and the tips that need action. “Details” holds all values: coma, centre, tilt with tolerances, constant astigmatism (pinched mirror?), design astigmatism measured vs. model, field curvature, measurement mode, optics and all tips.

## HTTP interface (Touch 'N' Stars, tablet, browser)

Own server on port **1891** (CORS, no dependencies, can be switched off).

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/rc-collimation/info` | Name, plugin and API version (`apiVersion` 1) |
| GET | `/api/rc-collimation/status?lang=de\|en` | last result (JSON) |
| GET | `/api/rc-collimation/events?lang=de\|en` | Server-Sent Events, a `result` per frame |
| GET | `/api/rc-collimation/preview.png` | preview with donut fits |
| GET / POST | `/api/rc-collimation/settings` | `defocusMM`, `exposureSeconds`, `workflow` (0 automatic, 1 manual), `binning`, `manualDefocusMM`, `focalLengthOverride`, `fRatioOverride`, `pixelSizeOverride` (0 = N.I.N.A.), `reducerFactor` |
| POST | `/api/rc-collimation/start`, `stop`, `reset`, `flip`, `remeasure` | control; `reset` = “I turned a screw”: new measurement window, the learnt drift stays |
| POST | `/api/rc-collimation/tip/{index}` | apply the assistant's suggestion |

Important fields in `status`:

| Field | Content |
|---|---|
| `comaUm {u,v,eu,ev,length}`, `comaToleranceUm`, `comaArcsec`, `comaToleranceArcsec` | field-constant coma as donut hole offset (µm) and as length of the coma flare (″) |
| `astigmatismCentreMM {…}`, `astigmatismToleranceMM`, `astigmatismNodesMM[]` | astigmatism centre and its two zeros on the sensor |
| `focalPlaneTiltMrad {…}`, `toleranceMrad` | focal-plane tilt |
| `diagnostics {constantAstigmatismUm, constantAstigmatismErrUm, designAstigmatismRatio, radialComaCornerUm, cornerDefocusUm}` | what collimation cannot fix, and checks of the model |
| `advice {primary[], secondary[], tilter[], target}` | `{label, deg, errDeg, turns, mm, quiet}`; positive deg = push screw in; `tilter` is `null` without a tilter |
| `measMode`, `calibrationUsed`, `optics`, `stats`, `stability`, `workflow`, `tips[]` | as in the Newton plugin |

- **Advanced API** (ninaAPI): WebSocket event `RC-COLLIMATION-RESULT` per frame (`ComaUm`, `AstigmatismCentreMM`, `FieldTiltMrad` with lengths and tolerances, `PrimaryDeg[]`, `SecondaryDeg[]`, `TilterDeg[]`, labels, stability, workflow).
- **Message broker:** topic `RcCollimation_Result`.

## Development

| Project | Contents |
|---|---|
| `src/CollimationRC.Core` | measurement core without N.I.N.A. (net8.0): RC ray tracer, donut analysis, field models (coma, astigmatism, size), solver, shake protection, assistant (DE/EN), session, workflow, HTTP server |
| `src/CollimationRC.Plugin` | plugin (net8.0-windows, WPF): manifest, dock panel with the measurement loop, texts DE/EN, settings per profile, HTTP binding, Advanced API bridge |
| `tests/CollimationRC.Core.Tests` | xUnit, 124 tests |
| `touch-n-stars/` | Touch 'N' Stars page |

```bash
dotnet build -c Release
```

```bash
node ../experiments/09_export_fixtures.mjs
```

```bash
dotnet test -c Release
```

The tests check the RC optics model against JS (design, coma, centre, α, γ, T, field curvature, parallax, Jacobian, tolerances, screw conversion), the measurement pipeline for all three measurement plans and the calibrated one-side path against the JS results (identical donut counts, coma to 0.1 µm, centre to 0.05 mm, T to 0.03 mrad, error bars and screw turns), the physics against the truth, the shake protection (including drift, a slowly turned screw, a calm periodic error, the frame interval, a frame with too few stars, the restart with “I turned a screw” that keeps the learnt drift), the reused frame buffers (same result as fresh ones), focus-side reading and swap detection, the workflow, the assistant, edge cases and the HTTP server.

## Open items

- **Run on a real RC** (so far only N.I.N.A. with simulators: camera in directory mode, ASCOM focuser).
- **Validation on real data:** intra/extra FITS series, before and after a detuned screw.
- Real flatteners and reducers (own astigmatism, scale), pinched mirrors.
- **Security:** the HTTP interface has no authentication; switch it off when not needed.
