// Does the shake protection tolerate a field that wanders slowly (unguided mount, poor polar alignment,
// periodic error of a harmonic drive), and does it still notice a turned screw? Synthetic star positions, no
// rendering: only core/stability.js is tested. Per scenario 10 minutes of frames (2 s exposure + 1.5 s overhead,
// see dt= and exp=). Counts dropped frames ("disturbed" / "settling") and restarts of the measurement window.
// Automatic workflow: the focus alternates every frame (the shake protection compares only frames of the same
// focus, so its reference is 2 frames = 7 s old); manual: every frame on the same side.
// RC 8" f/8 (1624 mm), 3.76 µm pixels, binning 2 (the plugin's default; bin=3 as in the web demo). Field shift per
// degree of screw turn (experiments/screw_shift.mjs): primary 7.8", secondary 10.0", tilter 0.
// Assumptions: image motion from seeing 0.5" rms per frame, centroid noise 0.15 px. Smear (stats.edgeSmear): 0.1 px
// in a steady frame, plus 0.015 px x L^2 for a field that moves steadily by L px during the exposure (rendered RC
// frames, 2" seeing, 3 mm defocus: bin 2 at rest 0.16 px, with 2.1 px of motion 0.20 px, with 4.2 px 0.49 px), plus a
// clear 3 px while the telescope wobbles after a touch. A slowly turned screw (ramp) moves the field smoothly; it hardly
// broadens the rims, so its motion is not added to the smear.
// Usage: node experiments/drift_stability.mjs [variant=new|old] [bin=2] [dt=3.5] [exp=2] [seeds=5] [accel=0.3] [json=1]
//        variant=old: without drift tracking (maxDriftArcsecPerS 0: the comparison against where the field was, as in 0.1.0)
import { StabilityMonitor } from '../core/stability.js';
import { RNG } from '../core/random.js';

const ARGS = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const OLD = ARGS.variant === 'old', BIN = +(ARGS.bin ?? 2), DT = +(ARGS.dt ?? 3.5), EXP = +(ARGS.exp ?? 2), SEEDS = +(ARGS.seeds ?? 5);
const ACCEL = ARGS.accel !== undefined ? +ARGS.accel : null; // drift-change limit in " per frame per frame at 3.5 s (core: 0.3)
const ASP = 206265 * 0.00376 * BIN / 1624; // "/px
const W = 6248 / BIN, H = 4176 / BIN, MIN = 10;
const PRIMARY = 7.8, SECONDARY = 10.0; // " of field shift per degree of screw turn
const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
function run({ drift = 0, peAmp = 0, pePeriod = 288, auto = true, touch = null, ramp = null, seed = 1 }) {
  const rng = new RNG(seed);
  const stars = Array.from({ length: 40 }, () => ({ x: 100 + rng.uniform() * (W - 200), y: 100 + rng.uniform() * (H - 200), w: 1 + rng.uniform() * 9 }));
  const mon = new StabilityMonitor(OLD ? { maxDriftArcsecPerS: 0 } : ACCEL !== null ? { maxDriftAccel: ACCEL / 3.5 ** 2 } : {});
  // field offset (arcsec) at time t: linear drift along a fixed direction + sinusoidal periodic error in RA
  const pos = (t) => [drift * t * 0.8 + peAmp * Math.sin(2 * Math.PI * t / pePeriod), drift * t * 0.6];
  const rampAt = (t) => (ramp ? ramp.offset * smooth((t - ramp.t) / ramp.dur) : 0); // slowly turned screw, along -y
  let dropped = 0, resets = 0, frames = 0, rampSeen = false, touchSeen = false;
  for (let t = 0; t < MIN * 60; t += DT) {
    frames++;
    let [ox, oy] = pos(t + EXP / 2);
    const [ax, ay] = pos(t), [bx, by] = pos(t + EXP);
    const motion = Math.hypot(bx - ax, by - ay) / ASP; // px during the exposure
    let smear = 0.1 + 0.015 * motion * motion;
    if (touch && t >= touch.t && t < touch.t + 7 && !touch.gentle) smear += 3; // wobble for 7 s after touching
    if (touch && t >= touch.t) { ox += touch.offset; } // pointing changed by the touch, or the mirror moved
    oy -= rampAt(t + EXP / 2);
    ox += rng.gauss() * 0.5; oy += rng.gauss() * 0.5; // seeing: common image motion
    const points = stars.map((s) => ({ x: s.x + ox / ASP + rng.gauss() * 0.15, y: s.y + oy / ASP + rng.gauss() * 0.15, w: s.w }));
    const focus = auto ? (frames % 2 ? 3 : -3) : 3;
    const r = mon.update({ focus, points, smear, arcsecPerPx: ASP, time: t });
    if (!r.accept) dropped++;
    if (r.reset) resets++;
    if (ramp && t >= ramp.t && t <= ramp.t + ramp.dur + 8 * DT && r.reset) rampSeen = true; // restart during the turn or soon after
    if (touch && t >= touch.t && t <= touch.t + 8 * DT && r.reset) touchSeen = true;
  }
  return { frames, dropped, resets, rampSeen, touchSeen };
}
const rows = [];
const P1 = PRIMARY, S1 = SECONDARY;
const scen = [
  ...[0, 0.1, 0.2, 0.3, 0.5, 0.75, 1.0].map((d) => ({ name: `Drift ${d}"/s`, drift: d })),
  { name: 'PE ±20" / 288 s (+0.1"/s)', drift: 0.1, peAmp: 20, pePeriod: 288 },
  { name: 'PE ±20" / 200 s', peAmp: 20, pePeriod: 200 },
  { name: 'PE ±20" / 120 s', peAmp: 20, pePeriod: 120 },
  { name: 'PE ±10" / 120 s', peAmp: 10, pePeriod: 120 },
  { name: 'Berührt, Wackeln, Versatz 0"', touch: { t: 200, offset: 0 } },
  { name: 'Berührt, Wackeln, Versatz 4"', touch: { t: 200, offset: 4 } },
  { name: 'Berührt, Wackeln, Versatz 10"', touch: { t: 200, offset: 10 } },
  // a turned screw: expected exactly one restart
  { name: `Drift 0.5"/s + Haupt 1° (${P1}")`, drift: 0.5, touch: { t: 200, offset: P1 }, turn: true },
  { name: `Drift 0.5"/s + Fang 1° (${S1}")`, drift: 0.5, touch: { t: 200, offset: S1 }, turn: true },
  { name: `Drift 0.5"/s + Fang 0,7° sanft (${(0.7 * S1).toFixed(0)}")`, drift: 0.5, touch: { t: 200, offset: 0.7 * S1, gentle: true }, turn: true },
  { name: `PE ±20"/288 s + Haupt 1° (${P1}")`, drift: 0.1, peAmp: 20, pePeriod: 288, touch: { t: 200, offset: P1 }, turn: true },
  { name: `ohne Drift, Fang 0,7° sanft (${(0.7 * S1).toFixed(0)}")`, touch: { t: 200, offset: 0.7 * S1, gentle: true }, turn: true },
  // a screw turned slowly and evenly, without wobble: expected exactly one restart (the mirror moved)
  { name: `Fang 3° langsam: ${3 * S1}" in 40 s`, ramp: { t: 200, dur: 40, offset: 3 * S1 } },
  { name: `Haupt 5° langsam: ${(5 * P1).toFixed(0)}" in 60 s`, ramp: { t: 200, dur: 60, offset: 5 * P1 } },
  { name: `Haupt 3° langsam: ${(3 * P1).toFixed(0)}" in 40 s`, ramp: { t: 200, dur: 40, offset: 3 * P1 } },
  { name: 'Drift 0.5"/s + Fang 3° langsam', drift: 0.5, ramp: { t: 200, dur: 40, offset: 3 * S1 } },
  { name: 'PE ±20"/288 s + Haupt 5° langsam', drift: 0.1, peAmp: 20, pePeriod: 288, ramp: { t: 200, dur: 60, offset: 5 * P1 } },
];
for (const s of scen) for (const auto of [true, false]) {
  let d = 0, r = 0, f = 0, seen = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const x = run({ ...s, auto, seed });
    d += x.dropped; r += x.resets; f += x.frames; seen += (s.ramp ? x.rampSeen : x.touchSeen) ? 1 : 0;
  }
  rows.push({ scenario: s.name, workflow: auto ? 'auto' : 'manual', droppedPct: +(100 * d / f).toFixed(1), restartsPer10min: +(r / SEEDS).toFixed(1),
    ...(s.ramp || s.turn ? { turnSeen: `${seen}/${SEEDS}` } : {}) });
}
if (ARGS.json) console.log(JSON.stringify(rows));
else {
  console.log(`variant ${OLD ? 'old' : 'new'}, bin ${BIN} (${ASP.toFixed(3)}"/px), ${DT} s per frame, ${EXP} s exposure, ${SEEDS} seeds`);
  console.table(rows);
}
