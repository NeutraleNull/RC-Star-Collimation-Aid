// Summary of budget_mc.mjs runs: median / 90th percentile of the measurement errors per
// condition and time budget, the state after one correction (in tolerances), and the scale
// factors measured / true (calibration of the coma, check of centre and tilt).
// Usage: node experiments/budget_summary.mjs results/mc/*.jsonl
import { readFileSync } from 'node:fs';

const rows = process.argv.slice(2).flatMap((f) => readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const key = (r) => `${r.plan && r.plan !== 'both' ? r.plan + (r.sdec !== undefined ? ` sdec ${r.sdec}` : '') + ' ' : ''}${r.scope}" ${r.sensor} ${r.flat ? 'flat' : '-'} ±${r.defocus} mm ${r.exp} s seeing ${r.seeing} wind ${r.wind}${r.tube ? ` tube ${r.tube}` : ''}${r.target !== 'tilter' ? ` ${r.target}` : ''}${Object.keys(r.modelErr ?? {}).length ? ' model ' + JSON.stringify(r.modelErr) : ''}`;
const groups = new Map();
for (const r of rows) { const k = key(r) + ` | ${r.budget} s`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
const q = (a, p) => { const v = a.filter(Number.isFinite).sort((x, y) => x - y); return v.length ? v[Math.min(v.length - 1, Math.floor(p * v.length))] : NaN; };
const f = (a, d) => `${q(a, 0.5).toFixed(d)} / ${q(a, 0.9).toFixed(d)}`;
console.log('| condition | budget | n | coma [um] | centre [mm] | T [mrad] | after: coma / centre / T [tol] (median) | donuts | radius [px] |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const [k, g] of [...groups].sort()) {
  const [cond, b] = k.split(' | ');
  console.log(`| ${cond} | ${b} | ${g.length} | ${f(g.map((r) => r.errComa), 2)} | ${f(g.map((r) => r.errCentre), 2)} | ${f(g.map((r) => r.errT), 2)} | ${q(g.map((r) => r.afterTol.coma), 0.5).toFixed(2)} / ${q(g.map((r) => r.afterTol.centre), 0.5).toFixed(2)} / ${q(g.map((r) => r.afterTol.T), 0.5).toFixed(2)} | ${q(g.map((r) => r.quality.donuts), 0.5).toFixed(0)} | ${q(g.map((r) => r.quality.medR), 0.5).toFixed(0)} |`);
}
// scale factors measured / true, over all rows (pooled components)
const scale = (m, t) => { let a = 0, b = 0; for (const r of rows) for (let i = 0; i < 2; i++) { a += r[m][i] * r[t][i]; b += r[t][i] ** 2; } return a / b; };
if (rows.length) console.log(`\nscale measured/true over ${rows.length} rows: coma ${scale('measComa', 'trueComa').toFixed(3)} (after COMA_CAL), centre ${scale('measCentre', 'trueCentre').toFixed(3)}, T ${scale('measT', 'trueT').toFixed(3)}; alpha measured/model ${q(rows.map((r) => r.alphaRatio), 0.5).toFixed(3)}`);
