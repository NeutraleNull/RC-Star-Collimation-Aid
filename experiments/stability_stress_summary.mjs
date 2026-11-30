// Tables for the RC stress test of the shake protection (experiments/stability_stress.mjs): per scenario and workflow
// the variants side by side, and the frame-by-frame comparison of the C# core with JS.
// Judged after the touch (first event): restarts that were needed (the window held frames more than a quarter
// tolerance away from the current state) or not, stale frames still accepted after the hands let go (and for how
// long), the largest error of coma and focal-plane tilt T once the window holds 5 frames (in tolerances), and the
// share of dropped frames.
// Usage: node experiments/stability_stress_summary.mjs [dir=results/stress/rc] [variants=old,new,accel2] [md=out.md]
// The runs come from shell queues in results/stress/rc/ (not versioned): variants new (every frame also through C#), old, accel2;
// for the button scenarios (*_knopf) new and reset, both with C#.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { SCENARIOS } from './stability_stress.mjs';

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const dir = A.dir ?? new URL('../results/stress/rc/', import.meta.url).pathname;
const VARS = (A.variants ?? 'old,new,accel2').split(',');
const LABEL = { old: 'ohne Driftverfolgung (0.1.0)', new: 'neue Regel', accel2: 'neue Regel, Grenze 0,2″/Bild²' };
const runs = readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => { try { return JSON.parse(readFileSync(dir + '/' + f)); } catch { return []; } });
const STALE = 0.25, EXP_HALF = 1; // rows carry the mid-exposure time (2 s exposures)
function judge(r) {
  const after = r.rows.filter((x) => x.t >= r.firstEvent);
  const resets = after.filter((x) => x.reset);
  const shown = (x) => x.accept && x.eComa !== null && x.win >= 5;
  const staleAfter = r.rows.filter((x) => x.t > r.lastEvent && x.accept && x.stale > 0);
  let cs = null;
  if (r.cs) {
    const byK = new Map(r.cs.map((x) => [x.k, x]));
    const mism = r.rows.filter((x) => { const c = byK.get(x.k); return !c || c.state !== x.state || c.accept !== x.accept || c.reset !== x.reset || (c.mode ?? null) !== x.mode || c.win !== x.win; }).length;
    const d = (key, tol) => Math.max(0, ...r.rows.map((x) => { const c = byK.get(x.k); return c?.[key] && x[key] ? Math.hypot(c[key][0] - x[key][0], c[key][1] - x[key][1]) / tol : 0; }));
    cs = { frames: r.cs.length, mism, dComa: d('coma', r.tol.coma), dT: d('T', r.tol.T), dCentre: d('centre', r.tol.centre) };
  }
  return {
    needed: resets.filter((x) => x.resetDiscards > STALE).length, unneeded: resets.filter((x) => !(x.resetDiscards > STALE)).length,
    stale: staleAfter.length > 0, staleSec: staleAfter.length ? staleAfter[staleAfter.length - 1].t - r.lastEvent : 0,
    maxComa: Math.max(0, ...after.filter(shown).map((x) => x.eComa)), maxT: Math.max(0, ...after.filter(shown).map((x) => x.eT ?? 0)),
    dropped: after.filter((x) => !x.accept).length, frames: after.length, cs,
  };
}
const de = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toFixed(d).replace('.', ','));
const med = (a) => { const v = [...a].sort((p, q) => p - q); return v[v.length >> 1]; };
const out = [];
const P = (s) => { out.push(s); console.log(s); };
const wfName = (wf) => (wf === 'auto' ? 'automatisch' : 'manuell');
const group = (name, wf, v, seeds = null) => runs.filter((r) => r.name === name && r.wf === wf && r.variant === v && (!seeds || seeds.includes(r.seed))).map(judge);

P('## Alle Szenarien, Seeds 1-3\n');
P('Je Variante: Neustarts nötig/unnötig (Mittel je Lauf) · Altbilder nach dem Loslassen (Läufe, längste Dauer) · max. Fehler Koma / T ab 5 Bildern (schlechtester Lauf, Toleranzen) · verworfen ab Berührung\n');
P(`| Szenario | Ablauf | ${VARS.map((v) => LABEL[v] ?? v).join(' | ')} |`);
P(`|---|---|${VARS.map(() => '---').join('|')}|`);
for (const name of Object.keys(SCENARIOS)) for (const wf of ['auto', 'manual']) {
  const cells = VARS.map((v) => {
    const g = group(name, wf, v, [1, 2, 3]);
    if (!g.length) return '–';
    const n = g.length, st = g.filter((j) => j.stale);
    const drop = 100 * g.reduce((s, j) => s + j.dropped, 0) / g.reduce((s, j) => s + j.frames, 0);
    return `${de(g.reduce((s, j) => s + j.needed, 0) / n, 1)}/${de(g.reduce((s, j) => s + j.unneeded, 0) / n, 1)} · ${st.length ? `${st.length}× bis ${de(Math.max(...st.map((j) => j.staleSec)), 0)} s` : '–'} · ${de(Math.max(...g.map((j) => j.maxComa)))} / ${de(Math.max(...g.map((j) => j.maxT)))} · ${de(drop, 0)} %`;
  });
  if (cells.some((c) => c !== '–')) P(`| ${SCENARIOS[name].label} | ${wfName(wf)} | ${cells.join(' | ')} |`);
}

P('\n## Kritische Szenarien, alle Seeds\n');
P('Je Variante: Läufe mit nötigem Neustart · Läufe mit Altbildern nach dem Loslassen (längste Dauer) · max. Fehler Koma ab 5 Bildern: Median / schlechtester (Toleranzen)\n');
P(`| Szenario | Ablauf | ${VARS.map((v) => LABEL[v] ?? v).join(' | ')} |`);
P(`|---|---|${VARS.map(() => '---').join('|')}|`);
for (const name of ['langsam_haupt', 'langsam_fang', 'drift_langsam', 'drift_gefummel']) for (const wf of ['auto', 'manual']) {
  const cells = VARS.map((v) => {
    const g = group(name, wf, v);
    if (!g.length) return '–';
    const st = g.filter((j) => j.stale);
    return `${g.filter((j) => j.needed > 0).length}/${g.length} · ${st.length}/${g.length}${st.length ? ` (${de(Math.max(...st.map((j) => j.staleSec)), 0)} s)` : ''} · ${de(med(g.map((j) => j.maxComa)))} / ${de(Math.max(...g.map((j) => j.maxComa)))}`;
  });
  if (cells.some((c) => c !== '–')) P(`| ${SCENARIOS[name].label} | ${wfName(wf)} | ${cells.join(' | ')} |`);
}

// the button "I turned a screw": the 60 s after the press (first frame taken after it)
const pressRuns = runs.filter((r) => r.presses?.length);
if (pressRuns.length) {
  const judgePress = (r) => {
    const tp = r.presses[0], i0 = r.rows.findIndex((x) => x.press);
    const after = r.rows.slice(i0).filter((x) => x.t - EXP_HALF <= tp + 60);
    const stale = r.rows.slice(i0).filter((x) => x.accept && x.stale > 0);
    return {
      dropped: after.filter((x) => !x.accept).length, frames: after.length, restarts: r.rows.slice(i0 + 1).filter((x) => x.reset).length,
      stale: stale.length, staleSec: stale.length ? stale[stale.length - 1].t - tp : 0,
      maxComa: Math.max(0, ...r.rows.slice(i0).filter((x) => x.accept && x.eComa !== null && x.win >= 5).map((x) => x.eComa)),
    };
  };
  P('\n## Knopf „Ich habe gedreht“, Seeds 1-3\n');
  P('Je Variante: verworfen in den 60 s nach dem Druck · Neustarts danach (Mittel je Lauf) · Läufe mit Altbildern nach dem Druck · max. Fehler Koma ab 5 Bildern (Toleranzen)\n');
  const PV = [['new', 'Neustart, behält die Drift (Plugin)'], ['reset', 'vergisst alles']];
  P(`| Szenario | Ablauf | ${PV.map(([, l]) => l).join(' | ')} |`);
  P(`|---|---|${PV.map(() => '---').join('|')}|`);
  for (const name of [...new Set(pressRuns.map((r) => r.name))]) for (const wf of ['auto', 'manual']) {
    const cells = PV.map(([v]) => {
      const g = pressRuns.filter((r) => r.name === name && r.wf === wf && r.variant === v).map(judgePress);
      if (!g.length) return '–';
      const drop = 100 * g.reduce((t, j) => t + j.dropped, 0) / g.reduce((t, j) => t + j.frames, 0), st = g.filter((j) => j.stale);
      return `${de(drop, 0)} % · ${de(g.reduce((t, j) => t + j.restarts, 0) / g.length, 1)} · ${st.length ? `${st.length}/${g.length} (bis ${de(Math.max(...st.map((j) => j.staleSec)), 0)} s)` : `0/${g.length}`} · ${de(Math.max(...g.map((j) => j.maxComa)))}`;
    });
    P(`| ${SCENARIOS[name].label} | ${wfName(wf)} | ${cells.join(' | ')} |`);
  }
}

const withCs = runs.map(judge).filter((j) => j.cs);
if (withCs.length) {
  const fr = withCs.reduce((s, j) => s + j.cs.frames, 0), mm = withCs.reduce((s, j) => s + j.cs.mism, 0);
  const mx = (k) => Math.max(...withCs.map((j) => j.cs[k]));
  P(`\nC# gegen JS: ${withCs.length} Läufe, ${fr} Bilder, ${mm} abweichende Entscheidungen (Zustand, Annahme, Neustart, Messplan, Fenster); Koma bis auf ${de(mx('dComa'), 3)}, Zentrum ${de(mx('dCentre'), 3)}, T ${de(mx('dT'), 3)} Toleranzen gleich.`);
}
if (A.md) writeFileSync(A.md, out.join('\n') + '\n');
