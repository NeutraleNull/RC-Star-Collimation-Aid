# Testing RC-Kollimation (beta)

**English** · [Deutsch](TESTEN.md)

Thanks for trying it out! The plugin is an **early test build**. The measurement is checked by simulation and the measurement core against the JavaScript reference. The plugin has run in N.I.N.A. 3.2 on Windows with simulators (camera with simulated RC frames, ASCOM focuser), but **never with a real camera, focuser and mount on a real RC**. That is exactly what you should check.

## Requirements
- N.I.N.A. **3.2** on Windows
- A Ritchey–Chrétien (with or without flattener; a reducer is only approximated)
- Ideally a camera tilter (otherwise untick it in the options) and a motorised focuser. Without a focuser, you focus yourself.
- It can be installed next to the Newton collimation plugin (own folder, own port 1891).

## Installation
Via N.I.N.A. (recommended, with automatic updates): **Options → General → Plugin Repositories → +** with `https://neutralenull.github.io/RC-Star-Collimation-Aid/nina`, then **Plugins → Available → RC-Kollimation → Install**, restart N.I.N.A.

By hand: close N.I.N.A., extract the contents of `RCKollimation-…zip` (four files) to `%LOCALAPPDATA%\NINA\Plugins\3.0.0\RC-Kollimation\` (create the folder), start N.I.N.A.

## Step 1: Does everything start? (without a telescope, 5 minutes)
Please report each item briefly with “ok” or “problem”:

- [ ] N.I.N.A. starts without an error message, also with the Newton plugin installed.
- [ ] Under **Plugins → Installed** you see “RC-Kollimation”; its options page opens (optics, RC data, screws).
- [ ] In the **Imaging** tab, the icon to the left of “Info” shows the dock panel “RC Collimation” with the three plates (primary, secondary, tilter).
- [ ] With N.I.N.A.'s **simulator camera**: **Start** captures frames, **Stop** ends it. N.I.N.A. stays usable.
- [ ] The panel follows N.I.N.A.'s language.
- [ ] Optional: `http://localhost:1891/api/rc-collimation/status` in a browser returns JSON.

If N.I.N.A. crashes or freezes, that is the most important finding. Please report it with the log.

## Step 2: Set the screw positions (5 minutes, at the telescope)
1. Defocus inwards (intrafocal) on a bright star.
2. Hold a hand in front of the aperture at primary screw A: the shadow in the donut points to where A is in the image. Note the angle (0° = top, clockwise) and enter it in the options. Repeat at B: does B follow clockwise?
3. The same for the secondary screws (their position around the axis) and the tilter screws.

## Step 3: Under the sky
1. Rich star field with stars out to the corners, focus, **Start**.
   - With a focuser it runs **automatically**: probing, then phase 1 alternates intra/extra (about 1 minute), then the focuser stays put for adjusting.
   - Without a focuser, move out about 3 mm yourself; after 3 frames the banner asks you to turn through focus.
2. Follow the screw lists. **In ↻** = push screw in (loosen the pull screw first). The plugin discards shaking frames and restarts after each turn of the mirrors by itself.
   - After the tilter (it does not move the star field) and after a very slow turn, press “I turned a screw”. Of interest: are frames lost afterwards although the mount only drifts?
   - Goal: coma, astigmatism centre and tilt show “✓ Within tolerance”, the banner turns green.
   - Do not chase coma in the centre alone: an RC free of coma in the centre can still be miscollimated (the astigmatism centre shows it).
3. Of interest to us:
   - Does the display converge when you follow the recommendations? How many rounds?
   - Are the directions right (does a screw turned “in” make the value smaller)?
   - Is the constant astigmatism (Details) ≈ 0, or does it report a pinched mirror?
   - What does “design astigmatism … % of the model” say (with your flattener / reducer)?
   - What do stars in the corners look like afterwards?

## What to send back
- The results of steps 1 and 3
- **N.I.N.A. log** of the session: `%LOCALAPPDATA%\NINA\Logs\` (newest file)
- Screenshots of the panel (and of the options page for problems)
- Telescope (aperture, focal length, flattener/reducer), camera and binning, focuser, tilter
- Optional, for the analysis: a few intrafocal and extrafocal FITS images (2–4 s each, ±2–3 mm)

## Known limitations
- Only checked in simulation; real data are the next step.
- The interface on port 1891 has no login; switch it off in the options if needed.
- Real flatteners and reducers bring their own astigmatism, which the model does not know.
