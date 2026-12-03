# Method and validation

**English** · [Deutsch](methode.md)

How a Ritchey–Chrétien (RC) is collimated from defocused stars, what the workflow in the plugin looks like and how accurate it is. All numbers come from the simulation (`core/`, `experiments/`); the method has not yet been tested on real data.

## Summary

- **What is measured, from many donuts across the whole field (inside and/or outside focus):**
  - **Coma** that is the same everywhere in the field. An aligned RC is aplanatic and has none; tilting the mirrors against each other creates it. It shows up as a hole offset that points the same way inside and outside focus.
  - **Where the astigmatism is centred.** An RC has astigmatism even when aligned, growing quadratically towards the edge. A misalignment shifts the pattern: one corner gets worse, the zero splits into two (binodal). It shows up as an elliptical rim whose orientation turns by 90° between inside and outside focus. Seeing and vignetting do not turn with it.
  - **Focal-plane tilt T**: the donuts grow towards one side of the field.
- **Coma-free is not collimated.** Tilting the secondary about its coma-free pivot (about 18 cm behind it) leaves the field free of coma but moves the astigmatism centre by 4.9 mm per mrad. That is why the astigmatism is measured over the whole field.
- **Which screw does what** (ray tracer, 8″ f/8): per degree of screw turn, primary and secondary cause about the same coma; the secondary moves the astigmatism centre 3.5 times as much as the primary. The camera tilter acts on T only. The solver uses all of this with the Jacobian of the ray tracer; the folk rule "secondary for coma, primary for astigmatism" is only roughly right.
- **Accuracy:** 8″ f/8, APS-C, 2″ seeing, both focus sides, one minute: coma 0.39 µm, astigmatism centre 0.10 mm, T 0.22 mrad (medians). The tolerances are 2.75 µm, 2.08 mm and 2.97 mrad. After one correction the telescope sits at 0.14, 0.05 and 0.08 of the tolerances.
- **Workflow:** as in the Newton sister project. Phase 1 measures both focus sides with the focuser and calibrates the one-side reference; phase 2 keeps the focuser still while you turn, and the shake protection restarts the measurement after each turn. It follows a drifting mount (up to 0.86″/s, also at 5–8 s per frame; Tables 7.4, 7.5).

## 1. Physics

### Ray tracer and design (`core/optics.js`)

Two conic mirrors `r² − 2Rz + (1+K)z² = 0`, a secondary baffle, a primary baffle tube, the hole in the primary, a spider with four vanes, the drawtube, an optional ideal field flattener, the sensor with tilt and decentre. The RC design follows from the focal length F, the primary focal length f₁ and the back focus b:

| | RC 8″ f/8 | RC 10″ f/8 |
|---|---|---|
| D / F / f₁ / b (mm) | 203 / 1624 / 609 / 230 | 254 / 2032 / 762 / 250 |
| magnification m, mirror spacing d | 2.667, 380.2 mm | 2.667, 486.0 mm |
| R₁ / R₂ (mm) | 1218 / 732.2 | 1524 / 883.2 |
| K₁ / K₂ | −1.1693 / −6.6853 | −1.1597 / −6.6462 |
| obstruction (baffle) | 46 % | 45 % |
| astigmatism in the APS-C corner (rim harmonic, r = 14.1 mm) | 8.9 µm | 7.4 µm |
| field curvature, corner defocus | −0.40 mm | −0.33 mm |

The design is checked by tracing: on axis the spot is 0.05 µm rms, and the aligned system shows no coma anywhere in the field.

### Observables (`RCTelescope.truth()`)

The ground truth is computed geometrically, exactly as the image analysis measures it: for a grid of field points a ring of rays through the edge of the aperture (the rim) and a ring grazing the secondary baffle (the hole) are traced at ±2 mm about the local best focus.

- **Coma:** the hole offset relative to the rim at the field centre, the part that is the same inside and outside focus (mm on the sensor).
- **Astigmatism:** the m = 2 harmonic of the rim radius, `r(φ) = R + a₂ cos 2φ + b₂ sin 2φ`, the part that changes sign between the focus sides. As a complex number A = a₂ + i b₂ over the field position q = u + iv it follows `A(q) = α q² + β q + γ`. α (real) is the design astigmatism, β the field-linear astigmatism of a misalignment, γ a constant astigmatism. The **centre** −β/(2α) is where the pattern is centred; its two zeros lie at centre ± √(centre² − γ/α).
- **T:** tilt of the best-focus surface against the sensor.

### Sensitivities (`experiments/sensitivity.mjs`)

8″ f/8, APS-C (6248 × 4176 × 3.76 µm). Per 1 mrad of tilt:

| | coma [µm] | centre [mm] | T [mrad] | coma / tol | centre / tol | T / tol |
|---|---|---|---|---|---|---|
| primary (about its cell, 25 mm behind the vertex) | 27.3 | 1.96 | 0.07 | 9.9 | 0.94 | 0.02 |
| secondary (about the centre screw, 20 mm behind) | 7.5 | 1.89 | 1.51 | 2.7 | 0.91 | 0.51 |
| camera / tilter | 0 | 0 | 1.00 | 0 | 0 | 0.34 |

Per 10° of one screw (primary: pairs on r = 80 mm, 0.8 mm pitch; secondary: r = 14 mm, 0.5 mm pitch; 1 mrad = 36° at the primary, 10° at the secondary):

| one screw by 10° | coma [µm] | centre [mm] | T [mrad] |
|---|---|---|---|
| primary A | 5.0 | 0.36 | 0.01 |
| secondary 1 | 5.0 | 1.25 | 1.00 |

- **Coma-free pivot:** a secondary tilt about a point 182 mm behind its vertex creates no coma. Moving the astigmatism centre without coma takes both mirrors: primary 1 mrad plus secondary 3.6 mrad (about 36° + 37° of screw turn) moves the centre by 4.9 mm (2.4 tolerances) and T by 5.4 mrad.
- **Separation:** the 6 × 6 system (coma, centre, T against primary, secondary, camera) is well conditioned. Correcting one tolerance of each observable alone takes (primary / secondary / camera, mrad): coma −0.14 / −0.15 / +0.21, centre 0.42 / 1.54 / −2.29, T 0 / 0 / 2.97. The camera term keeps T unchanged while the secondary moves.
- **Wrong model:** the solver's Jacobian comes from the model; if the real telescope differs, one round of collimation leaves a remainder. Remainder per round (largest eigenvalue of I − J_model⁻¹ J_true): pivots 15 mm off 5 %, back focus 30 mm off 4 %, primary focal length 3 % off 6 %, mirror spacing 2 mm off 2 %, conic constants 5 % off 3 %. The exact RC data are therefore not critical.

### Tolerances

Designed for 2″ seeing: an aberration may broaden a star by at most ⅓ of the FWHM (blur b = 5.2 µm at 1624 mm).

| | definition | RC 8″ f/8 | RC 10″ f/8 |
|---|---|---|---|
| coma | tangential length 3 C_s ≤ b (hole offset 2(1−ε²) C_s) | 2.75 µm (0.67″) | 3.50 µm (0.67″) |
| astigmatism centre | added astigmatism in the worst corner 2α·\|centre\|·r ≤ b/2 | 2.08 mm | 3.15 mm |
| focal-plane tilt | corner defocus T·r/N ≤ b | 2.97 mrad | 3.72 mrad |

The tolerances depend on the sensor: with a smaller sensor the centre and T may be off by more (r is smaller).

## 2. Measurement per donut (`core/analysis.js`)

The donut analysis of the Newton project, with one change:

1. **Outer rim:** Fourier rim model `r(φ) = R + a₂cos2φ + b₂sin2φ` **from the start**. An RC has a pixel and more of rim ellipticity in the field corners. A circle would call the ends of the minor axis "vignetted" and remove them; the astigmatism measured in the corners then came out at 40 % of the truth.
2. **Vignetting:** clipped rim points lie inside the true rim and are removed iteratively, as before.
3. **Hole (baffle shadow):** robust circle fit.
4. **Result per donut:** position q, radius R, hole offset h, rim ellipticity e₂ = (a₂, b₂) and its error.

## 3. Field models and measurement modes (`core/fieldfit.js`, `core/session.js`)

**Hole offset:** `h = σ·(R/a)·(G q + g₀) + k q + c₀`, σ = ±1 for extra/intra. c₀ is the field-constant coma, the σ-odd part is the parallax of the baffle shadow (G ≈ −0.23 for the 8″), k a radial coma (zero for an aplanatic RC; a flattener at the wrong distance shows up here). Image measurement and geometry agree up to a factor of 0.965 (`COMA_CAL`, residual 0.27 µm over 24 random misalignments).

**Astigmatism:** `e₂ = σ·(α q² + β q + γ) + δ + ε q² + η q`.
- The σ-odd part is the astigmatism.
- The σ-even part (δ: guiding errors, wind; ε q² + η q: vignetting) does not turn with the focus side. The vignetting by the primary baffle flattens the donuts at the field edge radially; what the robust rim fit leaves of the clipped chord is up to half the astigmatism signal in the corners. Without the σ-even terms, α came out 8 % too large and the centre 8 % too small; with them both are within 5 % and 2 %.
- From one side alone σ-odd and σ-even cannot be told apart. The one-side fit therefore uses α and the vignetting pattern from the calibration of phase 1 (same side and distance), or α from the model and an added systematic error of 0.35 mm.

**Donut size:** `σ·R·2N = focus_frame + s·q + κ·|q|²`, T = −s, κ = field curvature, each frame with its own focus offset (as in the Newton project).

**Measurement modes** (detected by the analysis):

| Mode | Frames | Coma | Astigmatism centre | T |
|---|---|---|---|---|
| `both` | both focus sides | direct | direct, vignetting separated | direct |
| `two` | one side, two distances | parallax scales with R, coma does not | α from the model | systematic error |
| `single` | one side, one distance | needs the shadow reference (model or calibration) | α and vignetting from the calibration | systematic error |

Error bars: the ground-layer seeing is the same for all stars of a frame, so the hole offsets of all donuts move together; the coma error falls with the number of frames, not of donuts. The fit error does not see that (fit 0.09 µm, real 0.28 µm). Systematic terms are added in quadrature: coma 0.2 µm (`COMA_SYS`; two distances 0.6 µm), one side T 0.4 mrad and centre 0.35 mm (calibrated 0.2 mm). With them the displayed errors match the real ones.

## 4. From the observables to the screws (`core/solver.js`)

- **Model:** linear in six controls (2 × primary, 2 × secondary, 2 × camera tilt). The Jacobian is computed numerically from the ray tracer and needs only the telescope data.
- **Targets:**
  - "Mirrors and tilter" (default): coma, astigmatism centre and T to zero.
  - "Mirrors only" (no tilter): the mirrors take out T as far as coma and centre allow (T weighted with its tolerance). In the simulation T stays at about 0.8 of its tolerance.
- **Screw positions as they appear in the image.** Camera rotation and image orientation differ from telescope to telescope, so the user gives the angle of screw A in the image (0° = top, clockwise) and whether B and C follow clockwise or anticlockwise. **Hand test:** in the intrafocal image hold a hand in front of the aperture at a screw; the shadow in the donut appears in the direction of that screw (outside focus on the opposite side). A mirrored image is handled by the same two settings.
- **Direction of turn:** positive = push screw in. The primary then moves towards the secondary at that screw, the secondary towards the primary, the tilter pushes the camera away from the telescope. The turns are sum-free, the focus stays.
- **Uncertainty:** each screw gets ±degrees from the covariance; a turn within its own error appears as "≈ 0°".

## 5. Workflow in the plugin

Taken over from the Newton project (`core/workflow.js`, `core/stability.js`):

- **Phase 1** (measure): the focuser alternates between +d and −d until coma, centre and T are known to a quarter of their tolerance (at least 4, at most 12 frames per side, but never more than the measurement window holds: 20 frames, so 10 per side). The one-side reference (shadow, astigmatism scale, vignetting) is calibrated along the way.
  - It always ends: after 48 frames, dropped and unusable ones included, it goes on with what was measured. If there is no measurement from both sides by then, the run stops, the focuser returns to focus, and the plugin says why (too few usable donuts, or the star field did not stand still). Before, the upper limit of 12 per side could not be reached with a 20-frame window, and dropped frames had no limit at all: with 3.5″ seeing, 0.5 s exposures and only 12 stars, or with the telescope shaken in every frame, phase 1 had not ended after 120 frames (3 and 2 runs; `focuser_moves.mjs`).
- **Phase 2** (adjust): the focuser stays on the starting side while you turn; once the telescope has been calm for 3 frames, the other side is taken in again.
  - When both sides are complete (10 frames each) the focuser rests on the starting side. The frames of the other side are kept meanwhile; every 30 frames at rest it is measured anew in one go, because a very slow screw turn is invisible to the shake protection. Before, the focuser changed sides on almost every frame. Simulation, 4 runs of 100 frames with nobody touching the telescope (`focuser_moves.mjs`): 95 → 13 focuser moves, coma off by 0.10–0.17 → 0.12–0.16 tolerances on average, centre 0.05–0.11 → 0.06–0.15, T 0.08–0.14 → 0.09–0.14.
  - After a rest the references of the other side are up to 30 frames old (those of the starting side 10 frames after a renewal). They are compared along the way of the field that was measured from frame to frame meanwhile, not along the present velocity times the elapsed time, and they do not teach the velocity; a focus position counts as left after 6 frames. Synthetic (`rest_references.mjs`, 3.5, 5 and 8 s per frame): the first version simply forgot those references. With periodic error ±20″/288 s at 8 s per frame that gave 1.9 false restarts per 220 frames, now 0.23 (before the rest 0.05). Of 100 turns of the secondary by 1° (10″) at a random time 82–92 were noticed, now 94–97, before the rest 100. Primary 1° (7.8″): 69–81 → 76–92 (before 87–93), because the jump lies close to the 6″ threshold. The three missed turns of the secondary that were traced fell into the frames in which the focuser stands on the other side for a renewal; without a rest nothing changes (`drift_stability.mjs` and `turned_button.mjs` identical).
  - After a shake without a field jump the other side is measured anew as soon as the telescope is calm. A turn of the tilter does not move the star field, so the window does not restart by itself; without this rule, frames from before the turn could stay in the window for up to 30 frames at rest. If “I turned a screw” is not pressed after a tilter turn of 60° (1.74 mrad, 0.58 tolerances), T is off by 0.28–0.58 tolerances on average in the frames 3–10 after the turn and by 0.04–0.22 in frames 20–30 (3 runs; before the change 0.23–0.52 and 0.07–0.16).
  - A tilter turned so gently that nothing shakes shows in the measurement only as the frames are replaced: on the home side within about 10 frames, on the other side with the next renewal at the latest. Press “I turned a screw” after the tilter.
- **Shake protection:** frames taken while the telescope still swings are discarded; a field jump after a turn restarts the measurement window. The rule is the same as in the Newton project (method there, section on the shake protection); here are the RC numbers.
  - Each frame is compared with the last frame at the same focuser position: the shift that most star pairs of the 25 brightest donuts agree on. "Steady" means at most 3" from where the field should be by now, plus 0.5" per frame of age of the reference. After a disturbance and 2 steady frames the window restarts if the field sits more than 6" away from where it was before the disturbance.
  - **Field shift per degree of screw turn** (ray tracer, `experiments/screw_shift.mjs`; the whole field shifts alike):

    | | Primary | Secondary | Tilter |
    |---|---|---|---|
    | RC 8" f/8: field shift per degree | 7.8" | 10.0" | 0 |
    | Coma per degree (tolerances) | 0.18 | 0.18 | 0 |
    | Centre / T per degree (tolerances) | 0.02 / 0 | 0.06 / 0.03 | 0 / 0.01 |
    | RC 10" f/8: field shift per degree | 6.2" | 8.5" | 0 |

    The jump threshold of 6" is 0.8° at the primary or 0.6° at the secondary, i.e. 0.14 or 0.11 tolerances of coma. Smaller turns go unnoticed and hardly change the collimation. The thresholds of the Newton project therefore fit the RC as well.
  - **Tilter:** it tilts the camera about the sensor centre and does not shift the field. A tilter turn therefore never restarts the window, with or without drift tracking. It also changes little: 1° is 0.01 tolerances of T, noticeable only from about 25°. The window (20 frames) then mixes old and new tilt for up to about 70 s. Remedy: after the tilter press “I turned a screw” (see below).
  - **Drift:** an unguided mount, an imprecise polar alignment or the periodic error (PE) of the drive moves the field slowly. Its velocity ("/s) is the median of the last 5 shifts of unsmeared frames, each divided by the time since the reference frame; every comparison subtracts the drift expected since the reference. For this every frame carries its capture time (plugin: stopwatch before the exposure; without times 3.5 s per frame are assumed). At most 0.86"/s counts as drift; after the first 5 estimates it may change only as fast as the field accelerating at 0.0245"/s². A mount stays below that (PE ±20" over 288 s: 0.0095"/s²), a briskly turned screw does not.
  - **“I turned a screw”:** the button in the panel (and `POST /api/rc-collimation/reset`, the button in Touch 'N' Stars) starts a new measurement window and forgets every reference, as after a detected jump. The learnt drift stays as the start value of the prediction, because the mount goes on drifting; it is learnt anew from the next three frames, without the acceleration limit. Until then a shift that fits no drift at all counts as steady too, because the kept drift may be wrong (a slow turn taken for drift, or a periodic error that went on meanwhile). Start forgets everything. The rule is the same as in the Newton project. On the RC the button is needed above all after the tilter, which the shake protection cannot see, and after a very slow turn at the mirrors.
    - Test (`experiments/turned_button.mjs`, synthetic star positions as in 7.4, 10 runs, automatic and manual workflow; frames dropped in the 60 s after the press). "Restart" is the button, "forget" a press that also forgets the drift, "keep" one that keeps the drift without relearning it:

      | | 3.5 s per frame | 5 s | 8 s |
      |---|---|---|---|
      | drift 0.5–0.75"/s, then secondary 1°, primary 1° or tilter 1°: restart / forget | 0 / up to 19 % | 0 / up to 26 % | 0 / up to 38 % |
      | no drift, primary 5° in 60 s or secondary 3° in 40 s: restart / keep | 0 / up to 14 % | 0 / up to 33 % | 0 / up to 36 % |
      | drift 0.5"/s or PE ±20"/288 s, primary 5° in 60 s: restart / forget / keep | 0–13 / 0–13 / 1–5 % | 7–25 / 7–25 / 3–33 % | 0–38 / 36–38 / 0–75 % |
      | PE ±20"/288 s, secondary 1°, 8 s per frame: restart / forget / keep | | | 0–9 / 0–9 / 5–71 % |

    - The restart is at least as good as forgetting in every row. After a slow primary turn with drift or PE, "keep" is sometimes a little better at 3.5 and 5 s per frame (5 instead of 9–13 %, 3 instead of 7 %); in return "keep" costs up to 33 % without drift and up to 75 % at 8 s with PE. After a slow turn with drift at 8 s per frame the manual workflow has 0.2 unneeded restarts per run (forget: 0.1, keep: 0.3).
    - To the shake protection a tilter turn is a short wobble without a field shift. After the press the numbers are therefore the same as after 1° at the secondary; without the press the window does not restart at all.
    - Without a press nothing changes: `drift_stability.mjs` gives the same decisions as before at 3.5, 5 and 8 s per frame (Table 7.4).
  - **Smear** is measured as the common direction of rim broadening (`stats.edgeSmear`). A steady drift hardly smears the RC donuts (rendered frames, binning 2, 2" seeing, 3 mm defocus: at rest median 0.16 px, with 1"/s of drift 0.20 px, with 2"/s 0.49 px; threshold 0.3 px above the own baseline). At 0.5-0.75"/s of drift no frame is therefore dropped for smear.
- **Focus side from the image** (no focuser): the shadow parallax G turns with the focus side, a field-linear coma does not. For an RC, which has no field-linear coma, this works at any defocus, without restricting the comparison to similar donut sizes. Simulator (`experiments/focus_side.mjs`, 2 seeds, 3 reference frames at +3 mm, then single frames at ±1.5…5 mm):

  | | right | undecided | wrong | swapped sides recognised |
  |---|---|---|---|---|
  | RC 8″ f/8 | 20 / 20 | 0 | 0 | 4 / 4 |
  | RC 8″ f/8 with flattener | 18 / 20 | 2 | 0 | 4 / 4 |
  | RC 10″ f/8 | 17 / 20 | 3 | 0 | 4 / 4 |

  Undecided frames (only at ±1.5 mm, small donuts) are skipped, never assigned to the wrong side.

## 6. Simulator (`core/optics.js`, `core/render.js`, `core/turbulence.js`)

- RC tracer as above. Primary baffle tube 52/56 mm, 120 mm long (8″): at the APS-C corner it costs 10 % of the light and clips the outer rim of the donuts.
- **Ideal field flattener:** refocuses every field point of the aligned system onto the design plane (removes the field curvature; astigmatism and all misalignment effects remain). Real flatteners and reducers change the astigmatism as well; the plugin measures α itself and shows the ratio to the model.
- Seeing, camera and star field as in the Newton project (von Kármán phase screens with subharmonics, fine screens, scintillation, mount jitter, touching the telescope; photon and read noise, 16 bit).
- Misalignments in the experiments include fixed errors the model does not know: secondary decentre up to 0.3 mm (spider), sensor decentre up to 0.5 mm.

## 7. Results (8″ f/8, APS-C, 2″ seeing)

Random misalignment up to 0.25 mrad at the primary, 0.8 mrad at the secondary and 1.5 mrad at the camera, plus the fixed errors above. The measuring time includes 1.5 s per frame for download and focuser. Values are median / 90th percentile of the measurement error. Coma as the donut hole offset in µm (tolerance 2.75 µm), centre in mm (2.08 mm), T in mrad (2.97 mrad). "After" = state after one correction, in tolerances (median).

### 7.1 Conditions (`budget_mc.mjs`, both sides, 60 s, 6 runs each)

| Condition | coma [µm] | centre [mm] | T [mrad] | after: coma / centre / T |
|---|---|---|---|---|
| ±2.5 mm, 2 s, wind 3 m/s (radius 21 px) | 0.39 / 0.53 | 0.10 / 0.19 | 0.22 / 0.43 | 0.14 / 0.05 / 0.08 |
| ±2.0 mm (radius 17 px) | 0.42 / 0.67 | 0.12 / 0.29 | 0.20 / 0.34 | 0.16 / 0.06 / 0.07 |
| ±3.5 mm (radius 30 px) | 0.40 / 0.51 | 0.10 / 0.19 | 0.21 / 0.48 | 0.15 / 0.05 / 0.07 |
| 1 s exposures | 0.41 / 0.86 | 0.13 / 0.15 | 0.30 / 0.47 | 0.15 / 0.06 / 0.10 |
| 4 s exposures | 0.25 / 0.56 | 0.08 / 0.29 | 0.35 / 0.40 | 0.09 / 0.04 / 0.12 |
| calm air (0.7 m/s) | 0.30 / 0.59 | 0.15 / 0.22 | 0.23 / 0.28 | 0.11 / 0.07 / 0.08 |
| calm air + tube currents | 0.50 / 0.71 | 0.11 / 0.22 | 0.25 / 0.27 | 0.18 / 0.05 / 0.08 |
| 3.5″ seeing, wind 5 m/s | 0.71 / 1.04 | 0.20 / 0.21 | 0.31 / 0.46 | 0.26 / 0.09 / 0.10 |
| with field flattener | 0.36 / 0.59 | 0.10 / 0.19 | 0.15 / 0.39 | 0.13 / 0.05 / 0.05 |
| RC 10″ f/8, ±3 mm (tol. 3.50 µm / 3.15 mm / 3.72 mrad) | 0.31 / 0.59 | 0.06 / 0.07 | 0.15 / 0.32 | 0.09 / 0.02 / 0.04 |
| small sensor 11.3 × 11.3 mm | 0.30 / 0.40 | 0.11 / 0.17 | 0.16 / 0.28 | 0.11 / 0.03 / 0.03 |
| full frame, bin 3, ±3 mm (tol. centre 1.35 mm, T 1.94 mrad) | 0.52 / 1.01 | 0.63 / 1.09 | 0.65 / 0.83 | 0.19 / 0.46 / 0.34 |
| target "mirrors only" | (as first row) | | | 0.14 / 0.05 / 0.78 |
| model off: pivots +15 mm, b +30 mm, f₁ −3 % | (as first row) | | | 0.47 / 0.04 / 0.06 |

- With both sides the errors are 5–20× below the tolerances, also in calm air, with tube currents and in poor seeing.
- Measuring longer helps: first row at 30 / 60 / 120 s: coma 0.42 / 0.39 / 0.34 µm, centre 0.11 / 0.10 / 0.11 mm, T 0.28 / 0.22 / 0.17 mrad.
- **Full frame** with an 8″ RC is at the limit: beyond the design field the primary baffle clips the corner donuts heavily and the centre error grows to about half its (tighter) tolerance. The correction still lands within tolerance.
- **Wrong model:** the first correction leaves about half a tolerance of coma (the start is 5 tolerances, the remainder per round about 10 %); a second round removes it.

### 7.2 Measurement plan (`budget_mc.mjs plan=…`, 60 s, 6 runs each, without calibration)

| Plan | coma [µm] | centre [mm] | T [mrad] |
|---|---|---|---|
| both sides (±2.5 mm) | 0.39 / 0.53 | 0.10 / 0.19 | 0.22 / 0.43 |
| one side, two distances (+2.0 / +3.5 mm) | 1.15 / 2.25 | 0.26 / 0.43 | 0.76 / 0.95 |
| one side, one distance (+2.5 mm) | 0.52 / 0.58 | 0.33 / 0.55 | 0.64 / 1.06 |
| one side, one distance (−2.5 mm) | 0.50 / 0.68 | 0.25 / 0.81 | 0.58 / 0.77 |
| one side, +2.5 mm, secondary decentre 0 / 0.6 mm | 0.52 / 0.66, 0.42 / 0.56 | 0.25 / 0.52, 0.34 / 0.59 | 0.72 / 1.15, 0.68 / 1.09 |

- One side is 2–3× less accurate than both sides, but still well within the tolerances. Unlike in the Newton, the shadow reference matters little for the coma: an unknown secondary decentre of 0.6 mm does not show.
- Two distances on one side are worse for the coma (separating parallax and coma via the donut size is noisy); one distance with the model reference is better.

### 7.3 Automatic workflow (`two_phase.mjs`, 12 runs each, RMS error)

Per run: phase 1 until the accuracy goal, then "turn as advised" with ±20 % hand error (shaking and field jump), then 3 calm frames on one side (what you see live while turning), then 4 frames on the other side.

| | model exact | model pivots 15 mm off |
|---|---|---|
| start (median, in tolerances): coma / centre / T | 2.6 / 0.5 / 0.7 | 2.6 / 0.5 / 0.7 |
| phase 1, frames until it ends (median) | 8 | 8 |
| phase 1: coma / centre / T | 0.62 µm / 0.30 mm / 0.39 mrad | 0.61 µm / 0.24 mm / 0.53 mrad |
| one side, 3 frames, calibrated: coma / centre | 0.89 µm / 0.68 mm | 1.04 µm / 0.58 mm |
| one side, 3 frames, model reference only: coma / centre | 1.13 µm / 0.66 mm | 1.16 µm / 0.60 mm |
| after re-measuring the other side: coma / centre / T | 0.56 µm / 0.21 mm / 0.34 mrad | 0.54 µm / 0.19 mm / 0.34 mrad |
| after one turn (median, tolerances): coma / centre / T | 0.85 / 0.17 / 0.18 | 0.9 / 0.13 / 0.19 |
| within all tolerances after one turn | 9 of 12 | 9 of 12 |
| turn detected, measurement restarted | 11 of 12 | 12 of 12 |

- Phase 1 needs only the minimum of 4 frames per side: the tolerances of an f/8 RC are generous compared with the measurement errors.
- With only 3 frames on one side, the calibrated reference gains little; the one-side values stay at about a third of the tolerances, enough as live feedback while turning. The calibration pays off with longer one-side windows (offline: centre 0.12 mm against 0.4–0.5 mm uncalibrated).
- After one turn with 20 % hand error, about three quarters of the runs are within all tolerances; the coma, which starts at 2–3 tolerances, sometimes needs a second round.
- Shake protection: each turn cost 3 frames (median).

### 7.4 Shake protection with drift, synthetic (`drift_stability.mjs`, binning 2, 10 runs of 10 min each)

No rendering, only `core/stability.js`: star positions with 0.5″ of seeing motion per frame, smear as measured in rendered RC frames (section 5). Left without drift tracking (0.1.0), right the new rule. "Detected" means a restart during the turn or within the 8 frames after it. Automatic workflow unless stated otherwise.

| | 3.5 s per frame | 5 s per frame | 8 s per frame |
|---|---|---|---|
| Drift 0.5″/s: dropped | 68 → 1 % | 98 → 3 % | 97 → 4 % |
| Drift 0.75″/s: dropped | 99 → 2 % | 98 → 3 % | 97 → 4 % |
| PE ±20″/288 s (+0.1″/s): dropped | 20 → 1 % | 45 → 3 % | 72 → 16 % |
| PE ±20″/200 s: dropped | 48 → 2 % | 68 → 10 % | 81 → 80 % |
| PE ±10″/120 s: dropped | 33 → 3 % | 60 → 30 % | 73 → 80 % |
| PE ±20″/120 s: dropped | 75 → 76 % | 82 → 84 % | 95 → 90 % |
| Drift 0.5″/s + primary 1° (7.8″): detected | 8 → 6 of 10 | 0 → 7 | 0 → 9 |
| Drift 0.5″/s + secondary 1° (10″): detected | 8 → 10 | 0 → 10 | 0 → 10 |
| Secondary 3° evenly in 40 s: detected | 10 → 5 | 10 → 10 | 10 → 10 |
| Primary 5° evenly in 60 s: detected | 10 → 0 | 10 → 6 | 10 → 10 |
| PE ±20″/288 s + primary 5° in 60 s: dropped, detected | 27 → 6 %, 10 → 0 | 51 → 19 %, 0 → 7 | 75 → 41 %, 8 → 0 |
| the same, manual | 8 → 2 %, 10 → 1 | 21 → 5 %, 10 → 4 | 55 → 18 %, 0 → 10 |

- **Drift and slow PE** are tracked at every frame interval. Before, the comparison with the old field position dropped almost every frame from about 0.3–0.5″/s on, and a turn then no longer showed up as a jump.
- **A screw turned evenly without wobble:** the drift tracking takes it for drift. At the primary, 5° in 60 s move the field by 0.65″/s on average and accelerate it by up to 0.065″/s²; at 3.5 s per frame the acceleration limit (0.0245″/s²) does not catch that. In rendered frames with the hand on the tube the telescope wobbles meanwhile, and the turn is detected (Table 7.5).
  - A stricter limit helps here only in the synthetic test: with 0.016 or 0.012″/s² (0.2 or 0.15″ per frame² at 3.5 s), 8 or 10 of 10 are detected. In exchange it drops 14 or 27 % instead of 2.5 % with PE ±10″/120 s, and 3 or 18 % instead of 2 % with ±20″/200 s.
- **Fast PE at a long frame interval** (8 s, ±20″/200 s and ±10″/120 s) is not tracked, as in the Newton project: the median of the last 5 samples lags too far behind. ±20″ in 120 s is above the acceleration limit already at 3.5 s.
- **PE and a slow turn at 8 s:** in the automatic workflow the turn is not detected in time (0 of 10, as in the Newton project); in the manual one 10 of 10.

### 7.5 Shake protection in the stress test (`stability_stress.mjs`, rendered frames, binning 2, 3.5 s per frame)

Rendered frames (ray tracer and phase-screen seeing), evaluated by the whole measurement chain. The hand turns with backlash, creep and wobble; the mount drifts, gives way or has PE. 3 runs per scenario, 6 for the slow turns. Counted from the touch; left without drift tracking (0.1.0), right the new rule.

| Scenario | dropped (automatic / manual) | needless restarts per run | needed restart | max. coma error from 5 frames on (tolerances) |
|---|---|---|---|---|
| At rest | 2 / 2 % → 2 / 2 % | 0 → 0 | – | 0.28 → 0.28 |
| Drift 0.5″/s + PE ±20″/288 s | 41 / 26 % → 5 / 7 % | 5.3 / 3.7 → 0 | – | 0.46 → 0.30 |
| Drift 0.75″/s | 100 / 56 % → 5 / 5 % | 0 / 16 → 0 | – | – / 0.44 → 0.27 |
| Drift + PE + fumbling (secondary ±, primary ±) | 35 / 18 % → 18 / 17 % | 0.7 / 0 → 0 | 6/6 → 6/6 | 0.27 → 0.35 |
| Drift 0.5″/s + secondary 3° in 40 s | 77 / 31 % → 28 / 26 % | 2.7 / 0 → 0 | 6/6 → 6/6 | 0.33 → 0.36 |
| Primary 5° evenly in 60 s | 34 / 31 % → 35 / 34 % | 0 → 0 | 12/12 → 12/12 | 0.60 → 0.67 |
| Secondary 3° evenly in 40 s | 29 / 26 % → 29 / 26 % | 0 → 0 | 12/12 → 12/12 | 0.58 → 0.58 |

- **Without drift** the new rule decides like the old one: primary 3° in 2 s, +20°/−4°, quarter turn of the secondary, fumbling, hand on the tube, wind gusts, seeing burst and cloud frame by frame alike; with secondary 0.3° and with the slipping mirror a few frames fewer are dropped.
- **Limits, the same with and without drift tracking:** a tilter turn (60° in 4 s) does not move the field and restarts nothing; old frames stay in the window for up to 72 s. If the mount gives way exactly against the field shift of a turn, up to 74 s.
- **With “I turned a screw”** (3 runs each, both workflows; press 2–5 s after letting go): after tilter 60° (with and without drift 0.5"/s + PE), secondary 1° with drift + PE, secondary 3° slowly with drift and primary 5° slowly no old frame stays in the window, and there is no further restart. In the 60 s after the press 0–4 % are dropped, 8 % after the slow primary turn. A press that also forgets the drift decides frame by frame the same here: at 3.5 s per frame and 0.5"/s the field mostly moves only 1.75" between two frames of the same focus side, below the steady threshold (while adjusting, the focuser stays on one side). The difference shows at longer frame intervals and alternating sides (section 5). C# and JS decide the same in these 60 runs (4,032 frames).
- **Limit 0.016″/s² instead of 0.0245″/s²:** the same decisions in all rendered runs.
- **C# against JS:** 114 runs with 8,370 frames through both cores, 0 differing decisions (state, acceptance, restart, measurement plan, window); coma, centre and T equal to 0.000 tolerances.
- **With the resting workflow** (section 5; the automatic table values above are from before it): all 24 scenarios repeated, automatic, 3 runs each. Focuser moves per 100 frames after the touch 42–97 → 5–37; dropped frames between 8 points fewer (seeing burst 16 → 8 %) and 4 points more (hand on the tube without a turn 11 → 15 %, at rest 2 → 4 %); no needless restarts; every scenario that restarted before restarts again; old frames after tilter and after the counter-moving mount at most 72 and 74 s (before 71 and 74 s). The mean coma error in the window is the same to 0.04 tolerances; the largest is 0.36 instead of 0.27 with drift 0.75″/s and at most 0.06 higher elsewhere. C# against JS: 72 runs with 5,193 frames, 0 differing decisions. Comparing old references along the measured way instead of forgetting them changes 2 of the 24 scenarios: hand on the tube 11 → 15 % dropped, drift 0.5″/s 4 → 5 %.
- **Simulator:** the mount turns the star directions themselves; once it has moved by 2″ since the last ray trace, the stars are traced again, and the rest is image motion. As pure image motion, the donuts kept the shape of their old field point, and with the RC's field curvature an apparent error of T of several tolerances built up after a few minutes of drift.

**Parameters:** the same as in the Newton project (3″ / 6″ per comparison, 0.5″ per frame of age, at most 0.86″/s of drift, 0.0245″/s² of acceleration). The jump threshold corresponds to 0.8° at the primary and 0.6° at the secondary, i.e. 0.14 and 0.11 tolerances of coma. A stricter acceleration limit would only detect the screw turned evenly and without wobble better, but it costs frames with faster PE and changed nothing in the stress test.

## 8. Integration with N.I.N.A. and Touch 'N' Stars

- **Plugin:** N.I.N.A. 3.2 (.NET 8), own identity: name "RC-Kollimation", GUID `316be206-c376-4da5-b13c-0ef32e2d939a`, plugin folder `RC-Kollimation`. It can be installed next to the Newton plugin.
- **Measurement core in C#** (`nina/src/CollimationRC.Core`): a port of `core/`. The fixture test (`experiments/09_export_fixtures.mjs`) feeds simulated frames to both and compares: donut counts, coma, centre, T, error bars, screw turns and the calibrated one-side path agree to the printed precision.
- **Own HTTP interface on port 1891** (the Newton plugin uses 1890), path `/api/rc-collimation/…`: JSON status, server-sent events, preview image, control commands.
- **Advanced API (ninaAPI):** event `RC-COLLIMATION-RESULT` per frame; message broker topic `RcCollimation_Result`.
- **Touch 'N' Stars:** a page `rc-collimation` in `nina/touch-n-stars/`; the assistant texts are generated from `core/advisor.js` (`experiments/10_tns_locales.mjs`).
- **Test in N.I.N.A. 3.2 on Windows** (VM, simulator camera in directory mode with simulated RC frames of 2082×1392 px at 11.28 µm, ASCOM focuser simulator): the plugin loads next to the Newton plugin, the camera's missing 2×2 binning falls back to 1×1 with a warning, and both workflows run through (automatic: phase 1 in 7 frames, amber with the screw list, green once collimated frames arrive; manual: side change read from the image). With one file per phase, i.e. identical frames, the plugin gives **the same numbers as the C# core outside N.I.N.A.** (coma, centre and T to 0.01). The test found one bug: in the manual workflow a new start kept the old window and shake-protection history, so old and new frames were fitted together and the one-side calibration was wrong. Every start now begins with an empty window; the calibration stays.

## 9. Limits and next steps

1. **Real data:** intra/extra series (FITS) on a real RC, before and after a deliberately detuned screw. This checks the rim ellipticity in practice, the vignetting model of the real baffles and the coma calibration.
2. **Real flatteners and reducers:** they add astigmatism of their own (centred on the camera, not on the telescope) and change the plate scale. The plugin measures α and shows the ratio to the model; a reducer is only modelled as a pure scale.
3. **Pinched mirrors:** a constant astigmatism is measured and reported separately; collimation cannot remove it. Its threshold (a quarter of the blur) is set from the simulation.
4. **Mirror spacing:** spherical aberration and focal length are not adjusted; the field-linear terms tolerate a few mm.
5. **Small sensors:** the astigmatism centre needs stars out to the corners; with less than about 10 mm of field it is measured less accurately (but also needs less accuracy).
6. **Screw positions from a calibration turn** instead of the hand test: one screw turned by e.g. 30°, the field shift gives orientation and direction.

## Reproducing

| Script | Content |
|---|---|
| `experiments/sensitivity.mjs` | design, sensitivities, tolerances, coma-free pivot, robustness against model errors (section 1) |
| `experiments/budget_mc.mjs`, `budget_summary.mjs` | conditions, sensors, model errors, measurement plans (Tables 7.1, 7.2) |
| `experiments/two_phase.mjs` | automatic workflow with shake protection and calibration (Table 7.3) |
| `experiments/focuser_moves.mjs` | focuser moves at rest, end of phase 1, tilter turn without the button (section 5) |
| `experiments/rest_references.mjs` | old references after a rest: false restarts, detected turns, synthetic (section 5) |
| `experiments/focus_side.mjs` | focus side from the image and detection of swapped sides (section 5) |
| `experiments/screw_shift.mjs` | field shift, coma, centre and T per degree of screw turn (section 5) |
| `experiments/drift_stability.mjs` | shake protection with drift, synthetic: dropped frames, detected turns (Table 7.4) |
| `experiments/turned_button.mjs` | what “I turned a screw” does with the learnt drift: forget, keep, or keep and relearn (section 5) |
| `experiments/stability_stress.mjs`, `stability_stress_summary.mjs` | stress test of the shake protection on rendered frames, with the C# core through `experiments/stress_harness` (Table 7.5) |
| `experiments/09_export_fixtures.mjs` | test images and reference results for the C# tests |
| `experiments/10_tns_locales.mjs` | Touch 'N' Stars texts from the assistant |

The scripts write to `results/` (not under version control). Example: `node experiments/budget_mc.mjs trials=3 seed=1 > results/mc/run.jsonl`, then `node experiments/budget_summary.mjs results/mc/*.jsonl`.
