# RC collimation on the stars

**English** · [Deutsch](README.de.md)

Collimates a **Ritchey–Chrétien telescope** (primary, secondary and camera tilt) from the defocused stars in your astro camera's live image, and tells you which screw to turn by how many degrees. It is a plugin for [N.I.N.A.](https://nighttime-imaging.eu/) and can also be used from a tablet via [Touch 'N' Stars](https://github.com/Touch-N-Stars/Touch-N-Stars). Sister project of the [Newton collimation aid](https://github.com/NeutraleNull/Newton-Star-Collimation-Aid); both plugins can be installed side by side.

<p align="center">
  <img src="docs/images/nina-panel-adjust.png" width="640" alt="The RC Collimation panel in N.I.N.A.: an amber banner says to turn the screws, below it the star field with the coma arrow and the astigmatism centre, the verdicts for coma, astigmatism centre and focal-plane tilt, and for primary, secondary and camera tilter the degrees and direction for every screw">
</p>

> **Status: test version.** The physics, the measurement and its accuracy have been studied in simulation. The N.I.N.A. plugin has run in N.I.N.A. 3.2 on Windows with simulators (camera with simulated RC frames, ASCOM focuser): both workflows, the calibration and the screw advice, with the same numbers as the measurement core. It has **not yet run on a real telescope**. That is what we are looking for testers for.

## Why an RC needs its own tool

- An aligned RC is aplanatic: no coma, anywhere in the field. Misaligned mirrors create coma that is the **same all over the field**.
- An RC has astigmatism even when aligned. Misalignment shifts its pattern: one corner gets worse and the single zero splits into two ("binodal astigmatism").
- **Free of coma in the centre does not mean collimated.** A secondary tilted about its coma-free pivot (about 18 cm behind it on an 8″) leaves no coma but shifts the astigmatism. So the astigmatism has to be measured over the whole field, not just in the centre.

## What is measured

From many donuts across the whole field (inside and/or outside focus):

| Quantity | Seen as | Adjusted with |
|---|---|---|
| **coma** (field-constant) | the hole in every donut sits off-centre, the same way inside and outside focus | primary and secondary (about equally per degree of screw turn) |
| **astigmatism centre** | the donuts get elliptical towards the edge; the ellipse turns by 90° between inside and outside focus | mainly the secondary, without coma only both mirrors together |
| **focal-plane tilt T** | the donuts grow towards one side of the field | camera tilter (and secondary) |
| constant astigmatism, radial coma | pinched mirror, flattener at the wrong distance | not by collimation: reported separately |

For an 8″ f/8 RC on APS-C in 2″ seeing, the measurement errors after about one minute are around 0.4 µm (coma), 0.1 mm (centre) and 0.2 mrad (T), 5 to 20 times below the imaging tolerances (2.75 µm, 2.1 mm, 3.0 mrad). The screw turns come from the exact ray tracer of the RC; the RC data need not be exact (a few percent per round).

- **Two phases:** first the focuser measures both sides of focus by itself and calibrates the one-side reference, then it stays on one side while you turn.
- **Shake protection:** frames in which the telescope shakes are discarded; a field jump after a turn restarts the measurement by itself.
- **Measurement assistant:** suggests defocus and exposure, and tells you about what collimation cannot fix.

Method, physics and all simulation results: **[docs/method.md](docs/method.md)**.

## Try it

- **Web demo** (simulator plus the real analysis, in the browser): **https://neutralenull.github.io/RC-Star-Collimation-Aid/** (once published; source: `demo/`). It simulates a miscollimated RC and shows what the plugin would measure and advise. Run it locally from the repository root:

  ```bash
  python3 -m http.server 8000
  ```

  and open `http://localhost:8000/demo/`.

  <img src="docs/images/demo.png" width="800" alt="Web demo: simulated star field with ellipticity strokes on every donut, the astigmatism centre (blue diamond) with its tolerance circle, the coma arrow, and the read-outs coma 2.28″, astigmatism centre 1.63 mm, focal-plane tilt 1.02 mrad">

  <img src="docs/images/demo-mirrors.png" width="800" alt="Web demo: primary, secondary and camera tilter drawn as they appear in the image, with arrows on the screws and the degrees to turn each one (in = push screw in)">

- **N.I.N.A. plugin:** see **[nina/README.md](nina/README.md)** (installation, setup of the screw positions with the hand test, operation, HTTP interface on port 1891).
- **Touch 'N' Stars:** a plugin page to build into Touch 'N' Stars: **[nina/touch-n-stars/README.md](nina/touch-n-stars/README.md)**.

## Repository layout

| Folder | Contents |
|---|---|
| `core/` | Reference implementation in JavaScript (ES modules, no dependencies, Node and browser). **Measurement:** donut analysis, field models (coma, astigmatism, size), solver, measurement session, workflow, shake protection, measurement assistant. **Simulator:** ray tracer of a miscollimated RC with baffles and optional flattener, physical seeing, image rendering |
| `demo/` | Web demo for GitHub Pages: simulator plus the real measurement in the browser (uses `core/`) |
| `experiments/` | Simulation studies behind the numbers in `docs/method.md`, export of the test frames for the C# tests, Touch 'N' Stars texts |
| `nina/` | N.I.N.A. plugin (C#): measurement core (port of `core/`), plugin, tests, Touch 'N' Stars page |
| `docs/` | Method, simulator and results, screenshots |
| `.github/` | CI, automatic releases, Pages deployment |

## Development

Requirements: Node 22, .NET 10 SDK (also builds on Linux). Create the test frames that the C# core has to reproduce from the JavaScript reference:

```bash
node experiments/09_export_fixtures.mjs
```

Build and test:

```bash
cd nina && dotnet build -c Release && dotnet test -c Release
```

Experiments write to `results/` (not versioned), for example:

```bash
node experiments/sensitivity.mjs
```

```bash
node experiments/two_phase.mjs trials=6
```

Which script produces which table is listed at the end of [docs/method.md](docs/method.md).

## Automation (GitHub Actions)

| Workflow | Trigger | Result |
|---|---|---|
| `ci.yml` | every push / pull request | JS checks, test frames, build, tests; the plugin as a build artifact to try out |
| `release.yml` | push a tag `vX.Y.Z` **or** start "Release" with a version in the Actions tab | build with version number, tests, GitHub release with plugin ZIP and `manifest.json`; 0.x versions as pre-release. Then starts `pages.yml` |
| `pages.yml` | changes to `demo/` or `core/` on `main`, every release | web demo and the N.I.N.A. plugin repository `nina/plugins/manifests` on GitHub Pages (once: Settings → Pages → Source "GitHub Actions") |

## Open points

- First test in N.I.N.A. 3.2 on Windows (simulators), then on a real RC with intra/extra FITS series.
- Real flatteners and reducers (their own astigmatism), pinched mirrors, the vignetting of real baffles.
- Listing in the official N.I.N.A. plugin repository once testing looks good.

## Licence

[GNU General Public License v3.0](LICENSE).
