// Web demo UI: talks to the simulation engine (module worker, main-thread fallback)
// and draws the plugin view. Strings live in i18n.js.
import { STRINGS } from './i18n.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const cssVar = (n) => getComputedStyle(root).getPropertyValue(n).trim();
const COL = {
  prim: cssVar('--prim') || '#dc9440', sec: cssVar('--sec') || '#3fa2d6', cam: cssVar('--cam') || '#d46fb4',
  ink: cssVar('--ink') || '#e7e2d6', ink2: cssVar('--ink-2') || '#c9c6bd', mute: cssVar('--mute') || '#9aa1b3',
  line: cssVar('--line') || '#283149', well: cssVar('--well') || '#05070b', deck: cssVar('--deck') || '#151b29',
  night: cssVar('--night') || '#0f1420', ok: cssVar('--ok') || '#7cc495', warn: cssVar('--warn') || '#ef6b5b',
};
const INK_RGB = '231,226,214';
const FONT = '"Atkinson Hyperlegible Next", system-ui, sans-serif';
const PARTS = ['primary', 'secondary', 'tilter'];
const PART_COL = { primary: COL.prim, secondary: COL.sec, tilter: COL.cam };

const st = {
  lang: 'de', running: true, inView: true, pageVisible: !document.hidden, inFlight: false, booted: false,
  last: null, hist: [], histScope: null, turnNo: undefined, turnMark: false, resetMark: false, resetNoteUntil: 0, reveal: false,
  pendingFocus: null, tips: [], tipsKey: '', stamps: [],
  frameVisible: true, lupeVisible: true, wfPending: null, screwPending: {},
};
const reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
const phoneMQ = window.matchMedia('(max-width: 759px)');
const ss = { get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
let send = null;

// floating mini view; its elements are kept as references because they may move into a PiP window
const mini = { el: $('mini'), closed: ss.get('rc-mini-closed') === '1', collapsed: ss.get('rc-mini-fold') ? ss.get('rc-mini-fold') === '1' : phoneMQ.matches, pip: null, shown: false };
const M = {
  frame: $('miniFrame'), donut: $('miniDonut'), stab: $('miniStab'), phase: $('miniPhase'),
  c: $('miniC'), t: $('miniT'), screws: $('miniScrews'), fold: $('miniFold'), close: $('miniClose'), pipBtn: $('miniPip'), jump: $('miniJump'),
};

// ---------- language ----------
function t(key, vars) {
  let s = STRINGS[st.lang]?.[key];
  if (s === undefined) s = STRINGS.de[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')) : s;
}
const dec = (s) => (st.lang === 'de' ? s.replace('.', ',') : s);
function num(v, d) {
  const s = Math.abs(v).toFixed(d);
  return (v < 0 && Number(s) !== 0 ? '−' : '') + dec(s);
}
function signed(v, d) {
  const s = Math.abs(v).toFixed(d);
  return (Number(s) === 0 ? '±' : v > 0 ? '+' : '−') + dec(s);
}
const len = (v) => Math.hypot(v[0], v[1]);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// coma as the length of the coma flare in arcsec (tangential length 3 C_s; the donut hole offset
// is 2 (1 - eps^2) C_s), so that it compares directly with the seeing
const comaArc = (c, r) => 3 * len(c) / (2 * (1 - r.sc.obstruction ** 2)) / r.sc.F * 206265;

// Language precedence: ?lang= in the URL, then the visitor's earlier explicit choice, then the browser.
function initialLang() {
  try { const q = new URLSearchParams(location.search).get('lang'); if (q && STRINGS[q]) return q; } catch (e) { /* no URL API */ }
  try { const s = localStorage.getItem('rc-lang'); if (s && STRINGS[s]) return s; } catch (e) { /* storage unavailable */ }
  const nav = String((navigator.languages && navigator.languages[0]) || navigator.language || '').toLowerCase();
  return nav.startsWith('de') ? 'de' : 'en';
}
function applyLang(lang, persist = false) {
  st.lang = STRINGS[lang] ? lang : 'en';
  root.lang = st.lang;
  document.title = t('pageTitle');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('metaDesc'));
  applyStatic(document);
  if (mini.pip) { applyStatic(mini.el); mini.pip.document.documentElement.lang = st.lang; }
  document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === st.lang)));
  if (persist) { try { localStorage.setItem('rc-lang', st.lang); } catch (e) { /* private mode */ } }
  buildManual(); buildDiagrams(); buildBarTables(); buildTolTable(); updateRunState();
  st.tipsKey = '';
  $('phText').dataset.html = '';
  miniLabels();
  setCfg({ lang: st.lang });
  paint();
}
function applyStatic(node) {
  node.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  node.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  node.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  node.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(';')) { const [a, k] = pair.split(':'); el.setAttribute(a, t(k)); }
  });
}

// ---------- engine connection (module worker, main-thread fallback) ----------
let fellBack = false;
function boot() {
  let w;
  try { w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); }
  catch (e) { fallback(true); return; }
  w.onmessage = (e) => onMsg(e.data);
  w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); w.terminate(); fallback(true); };
  send = (m) => w.postMessage(m);
  send({ type: 'init', opts: {} });
}
async function fallback(note) {
  if (fellBack) return;
  fellBack = true; st.inFlight = false;
  if (note) showErr(t('errWorker'));
  try {
    const { SimEngine } = await import('./engine.js');
    const eng = new SimEngine({});
    send = (m) => setTimeout(() => {
      try {
        if (m.type === 'set') eng.set(m.cfg);
        if (m.type === 'screw') eng.turnScrew(m.mirror, m.idx, m.deg);
        if (m.type === 'apply') eng.applyAdvice(m.err ?? 0.2);
        if (m.type === 'step') onMsg({ type: 'frame', r: eng.step() });
      } catch (err) { onMsg({ type: 'error', msg: String(err && err.stack || err) }); }
    }, m.type === 'step' ? 40 : 0);
    onMsg({ type: 'ready' });
  } catch (err) { showErr(t('errEngine', { m: String(err && err.message || err) })); }
}
function showErr(text) { const e = $('err'); e.textContent = text; e.hidden = false; }

function onMsg(m) {
  if (m.type === 'ready') { st.booted = true; syncControls(); requestStep(); return; }
  if (m.type === 'error') {
    st.inFlight = false; st.running = false; updateRunState();
    showErr(t('errEngine', { m: m.msg.split('\n')[0] }));
    return;
  }
  if (m.type === 'frame') {
    st.inFlight = false;
    ingest(m.r);
    paint();
    setTimeout(requestStep, 60);
  }
}
function requestStep() {
  updateRunState();
  if (!send || !st.booted || st.inFlight) return;
  if (!st.running || !simVisible()) return;
  st.inFlight = true;
  updateRunState();
  send({ type: 'step' });
}
const simVisible = () => !!mini.pip || (st.inView && st.pageVisible);
function updateRunState() {
  const busy = st.inFlight;
  $('frame').classList.toggle('busy', busy);
  $('runState').textContent = !st.running ? t('paused') : !simVisible() && !busy ? t('held') : t('busy');
  $('run').setAttribute('aria-pressed', String(!st.running));
  $('runLabel').textContent = st.running ? t('pause') : t('resume');
}
const setCfg = (cfg) => send && send({ type: 'set', cfg });
// browsers may restore form state on reload: hand the visible settings to the fresh engine
function syncControls() {
  st.reveal = $('reveal').checked;
  $('tool').classList.toggle('reveal', st.reveal);
  const scopeKey = document.querySelector('input[name="scope"]:checked')?.value ?? 'rc8';
  const workflow = document.querySelector('input[name="wf"]:checked')?.value ?? 'auto';
  const cfg = { scopeKey, seeing: $('seeing').value, exp: +$('exp').value, flattener: $('flat').checked, target: $('target').value, workflow, lang: st.lang };
  for (const p of PARTS) cfg[p + 'Screws'] = screwSetup(p);
  setCfg(cfg);
}

// ---------- incoming frame ----------
const off = document.createElement('canvas');
function ingest(r) {
  st.last = r;
  $('boot').hidden = true;
  if (st.histScope !== r.settings.scopeKey) { st.hist = []; st.histScope = r.settings.scopeKey; }
  if (r.turnNo !== st.turnNo) { if (st.turnNo !== undefined) st.turnMark = true; st.turnNo = r.turnNo; }
  if (st.pendingFocus !== null && Math.abs(r.settings.focus - st.pendingFocus) < 1e-6) st.pendingFocus = null;
  if (r.stability?.reset) {
    st.resetMark = true;
    st.resetNoteUntil = performance.now() + 6000;
    setTimeout(() => { paintStability(st.last); paintMini(); }, 6100);
  }
  const ms = r.meas;
  if (ms || st.turnMark || st.resetMark) {
    st.hist.push({
      c: ms ? comaArc(ms.coma, r) : null, z: ms ? len(ms.centre) : null, t: ms ? len(ms.T) * 1e3 : null,
      tc: comaArc(r.truth.coma, r), tz: len(r.truth.centre), tt: len(r.truth.T) * 1e3, turn: st.turnMark, reset: st.resetMark,
    });
    st.turnMark = false; st.resetMark = false;
    if (st.hist.length > 160) st.hist.shift();
  }
  // preview image into an offscreen canvas
  const p = r.preview;
  if (off.width !== p.w || off.height !== p.h) { off.width = p.w; off.height = p.h; }
  const oc = off.getContext('2d'), id = oc.createImageData(p.w, p.h);
  for (let i = 0; i < p.w * p.h; i++) { const v = p.data[i]; id.data[4 * i] = v; id.data[4 * i + 1] = v; id.data[4 * i + 2] = v; id.data[4 * i + 3] = 255; }
  oc.putImageData(id, 0, 0);
  // magnifier stamps
  st.stamps = r.stamps.map((s) => {
    const c = document.createElement('canvas'); c.width = s.S; c.height = s.S;
    const g = c.getContext('2d'), im = g.createImageData(s.S, s.S);
    for (let k = 0; k < s.S * s.S; k++) { const v = s.data[k]; im.data[4 * k] = v; im.data[4 * k + 1] = v; im.data[4 * k + 2] = v; im.data[4 * k + 3] = 255; }
    g.putImageData(im, 0, 0);
    return { ...s, canvas: c };
  });
  buildSheets(r);
}

// ---------- live short exposures: the donuts dance and boil ----------
const anim = { sheets: new Map(), dt: 100, t0: 0, raf: 0, rafWin: null, last: -1 };
function buildSheets(r) {
  anim.sheets = new Map();
  const L = r.live;
  if (L && L.S > 0 && Array.isArray(L.stamps)) {
    for (const ls of L.stamps) {
      const fr = (ls.frames || []).filter((f) => f && f.length >= L.S * L.S);
      if (!fr.length) continue;
      const c = document.createElement('canvas'); c.width = L.S * fr.length; c.height = L.S;
      const g = c.getContext('2d'), im = g.createImageData(L.S, L.S);
      fr.forEach((f, i) => {
        for (let k = 0; k < L.S * L.S; k++) { const v = f[k]; im.data[4 * k] = v; im.data[4 * k + 1] = v; im.data[4 * k + 2] = v; im.data[4 * k + 3] = 255; }
        g.putImageData(im, i * L.S, 0);
      });
      anim.sheets.set(ls.key, { canvas: c, n: fr.length, S: L.S });
    }
    anim.dt = Math.max(30, +L.dtMs || 100);
  }
  anim.t0 = performance.now(); anim.last = -1;
}
const animating = () => anim.sheets.size > 0 && st.running && !reduceMQ.matches;
function tick(now) {
  anim.raf = 0;
  if (!animating()) { drawStamps(null); drawMiniDonut(null); return; }
  const idx = Math.floor((now - anim.t0) / anim.dt);
  if (idx !== anim.last) { anim.last = idx; if (st.lupeVisible) drawStamps(idx); drawMiniDonut(idx); }
  anim.rafWin = mini.pip || window;
  anim.raf = anim.rafWin.requestAnimationFrame(tick);
}
function kick() {
  if (anim.raf) { anim.rafWin.cancelAnimationFrame(anim.raf); anim.raf = 0; }
  anim.last = -1;
  anim.rafWin = mini.pip || window;
  anim.raf = anim.rafWin.requestAnimationFrame(tick);
}
// draw one magnifier stamp: a live short exposure (idx) or the 2 s frame (idx = null), with the
// fitted rim (including its ellipticity) and the hole of the 2 s frame
function drawStamp(c, s, idx) {
  const g = c.getContext('2d'), W = c.width;
  const sheet = idx !== null && idx !== undefined ? anim.sheets.get(s.name) : null;
  g.imageSmoothingEnabled = false;
  if (sheet) g.drawImage(sheet.canvas, (idx % sheet.n) * sheet.S, 0, sheet.S, sheet.S, 0, 0, W, W);
  else g.drawImage(s.canvas, 0, 0, W, W);
  const z = W / s.S;
  const X = (v) => W / 2 + (v - s.S / 2) * z;
  g.globalAlpha = sheet ? 0.45 : 1; g.lineWidth = sheet ? 1.5 : 2;
  g.strokeStyle = COL.prim; g.beginPath();
  for (let k = 0; k <= 72; k++) {
    const a = 2 * Math.PI * k / 72, rr = (s.R + s.e2[0] * Math.cos(2 * a) + s.e2[1] * Math.sin(2 * a)) * z;
    const x = X(s.ox) + rr * Math.cos(a), y = X(s.oy) + rr * Math.sin(a);
    if (k) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.stroke();
  g.strokeStyle = COL.sec; g.beginPath(); g.arc(X(s.ix), X(s.iy), s.r * z, 0, 2 * Math.PI); g.stroke();
  g.globalAlpha = 1;
}
function drawStamps(idx) {
  const box = $('lupe');
  st.stamps.forEach((s, i) => { const c = box.children[i]?.querySelector('canvas'); if (c) { fitCanvas(c); drawStamp(c, s, idx); } });
}

// ---------- paint everything from st.last ----------
function paint() {
  drawLive(); drawRail(); drawHist(); paintLupe();
  const r = st.last;
  if (!r) { paintPlates(null); updateMini(); return; }
  paintStability(r);
  paintWorkflow(r);
  $('cFrame').textContent = r.frameNo;
  $('cDonuts').textContent = r.nDonuts;
  $('cPairs').textContent = t('windowVal', { n: r.pairs });
  $('camInfo').textContent = t('camInfo', { bin: r.settings.bin });
  paintReadouts(r);
  paintTips(r);
  paintFocuser(r);
  paintPlates(r);
  syncScrews(r);
  paintTruth(r);
  updateMini();
  paintMini();
  kick();
}

// ---------- stability: frames taken while the telescope still shakes are discarded ----------
function stabInfo(r) {
  const s = r?.stability;
  if (!s) return null;
  if (s.state === 'disturbed') {
    const detail = s.reason === 'shift' ? t('stShift', { a: num(s.shiftArcsec ?? 0, 1) }) : s.reason === 'smear' ? t('stSmear') : '';
    return { cls: 'warn', icon: ICON.warn, text: t('stDisturbed'), detail };
  }
  if (s.state === 'settling') return { cls: 'info', icon: ICON.info, text: t('stSettling', { n: s.settled ?? 0, m: s.needed ?? 0 }), detail: '' };
  return { cls: 'ok', icon: ICON.ok, text: t('stStable'), detail: '' };
}
function setBadge(el, info, withDetail) {
  if (!info) { el.hidden = true; return; }
  const html = `${info.icon}<span>${esc(info.text)}${withDetail && info.detail ? `<small>${esc(info.detail)}</small>` : ''}</span>`;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  el.className = 'badge ' + info.cls;
  el.title = info.detail || '';
  el.hidden = false;
}
function paintStability(r) {
  const info = stabInfo(r);
  $('tool').classList.toggle('has-stab', !!info);
  $('frameState').hidden = !info;
  setBadge($('stab'), info, true);
  const note = performance.now() < st.resetNoteUntil;
  const rn = $('stabReset');
  if (note) setBadge(rn, { cls: 'warn', icon: ICON.warn, text: t('stReset'), detail: '' }, false); else rn.hidden = true;
}

// ---------- workflow: automatic (measure, then adjust) or manual focuser ----------
function phaseText(wf, r, short) {
  if (!wf) return '';
  if (wf.mode !== 'auto') return short ? t('phManual') : `<b>${esc(t('phManual'))}</b> <span>${esc(t('phManualSub'))}</span>`;
  if (wf.failure) return short ? t('phFailed') : `<b>${esc(t('phFailed'))}</b> <span>${esc(t(wf.failure === 'shake' ? 'phFailShake' : 'phFailDonuts'))}</span>`;
  if (wf.phase === 'measure') {
    const p = wf.progress || { done: 0, total: 0 };
    const head = t('phMeasure', { d: p.done ?? 0, n: p.total ?? 0 });
    return short ? head : `<b>${esc(head)}</b> <span>${esc(t('phMeasureSub'))}</span>`;
  }
  if (wf.phase === 'adjust') {
    const sub = wf.refining ? t('phRefineSub') : t('phAdjustSub', { v: signed((wf.home ?? 1) * (wf.distance ?? Math.abs(r.settings.focus)), 2) + ' mm' });
    return short ? t('phAdjust') : `<b>${esc(t('phAdjust'))}</b> <span>${esc(sub)}</span>`;
  }
  return '';
}
function lockFocuser(on) {
  document.querySelectorAll('[data-fm], #fFlip, #fZero').forEach((b) => { b.disabled = on; });
  $('fAutoHint').hidden = !on;
}
function paintWorkflow(r) {
  const wf = r.workflow;
  $('workflow').hidden = !wf;
  if (!wf) { lockFocuser(false); $('restart').hidden = false; return; }
  if (st.wfPending && wf.mode === st.wfPending) st.wfPending = null;
  const mode = st.wfPending || wf.mode;
  const radio = document.querySelector(`input[name="wf"][value="${mode}"]`);
  if (radio && !radio.checked) radio.checked = true;
  const auto = mode === 'auto';
  $('phases').hidden = !auto;
  const p = wf.progress, frac = p && p.total ? Math.min(1, (p.done ?? 0) / p.total) : 0;
  const measuring = auto && wf.phase === 'measure', adjusting = auto && wf.phase === 'adjust';
  $('ph1').toggleAttribute('aria-current', false); $('ph2').toggleAttribute('aria-current', false);
  if (measuring) $('ph1').setAttribute('aria-current', 'step');
  if (adjusting) $('ph2').setAttribute('aria-current', 'step');
  $('ph1').classList.toggle('done', adjusting);
  $('ph1Fill').style.width = (adjusting ? 100 : measuring ? frac * 100 : 0) + '%';
  $('ph2Fill').style.width = adjusting ? '100%' : '0%';
  $('ph1Bar').setAttribute('aria-valuenow', String(adjusting ? 1 : frac));
  const txt = phaseText({ ...wf, mode }, r, false) + (wf.calibrated && auto ? ` <span class="cal">${ICON.ok}${esc(t('phCalibrated'))}</span>` : '');
  if ($('phText').dataset.html !== txt) { $('phText').innerHTML = txt; $('phText').dataset.html = txt; }
  $('remeasure').hidden = !auto;
  $('restart').hidden = auto;
  lockFocuser(auto);
}

function paintReadouts(r) {
  const ms = r.meas, tol = r.tol;
  const gauge = (el, v, tl) => { el.style.width = (v == null ? 0 : Math.min(1, v / (3 * tl)) * 100) + '%'; };
  const tolNote = (v, tl, txt) => {
    if (v == null) return `<span>${esc(t('tolerance', { v: txt }))}</span>`;
    return v <= tl
      ? `${ICON.ok}<span>${esc(t('inTol', { v: txt }))}</span>`
      : `<span>${esc(t('overTol', { x: num(v / tl, 1), v: txt }))}</span>`;
  };
  const tolComa = tol.seeing / 3;
  const c = ms ? comaArc(ms.coma, r) : null, z = ms ? len(ms.centre) : null, tt = ms ? len(ms.T) * 1e3 : null;
  const wait = esc(t('measuring'));
  $('vComa').innerHTML = c == null ? wait : `${num(c, 2)}<small>″</small>`;
  $('vCentre').innerHTML = z == null ? wait : `${num(z, 2)}<small>mm</small>`;
  $('vT').innerHTML = tt == null ? wait : `${num(tt, 2)}<small>mrad</small>`;
  for (const [id, v] of [['vComa', c], ['vCentre', z], ['vT', tt]]) $(id).classList.toggle('wait', v == null);
  gauge($('gComa'), c, tolComa); gauge($('gCentre'), z, tol.centre); gauge($('gT'), tt, tol.T * 1e3);
  $('nComa').innerHTML = tolNote(c, tolComa, num(tolComa, 2) + '″');
  $('nCentre').innerHTML = tolNote(z, tol.centre, num(tol.centre, 1) + ' mm');
  $('nT').innerHTML = tolNote(tt, tol.T * 1e3, num(tol.T * 1e3, 1) + ' mrad');
  if (ms) {
    // constant astigmatism: rim harmonic gamma -> blur diameter 2 gamma, in arcsec
    const g = len(ms.gamma), eg = len(ms.eGamma), arc = 2 * g / r.sc.F * 206265;
    const sig = g > Math.max(4 * eg, tol.blur / 4); // below that: seeing and vignetting leftovers (simulation)
    $('vAst').innerHTML = sig ? `${num(arc, 2)}<small>″</small>` : '≈ 0';
    $('nAst').textContent = !sig ? t('astZero') : t('astWarn');
    $('vF').innerHTML = `${signed(ms.cornerDefocus * 1e3, 0)}<small>µm</small>`;
    $('nF').textContent = r.settings.flattener ? t('curvFlat') : t('curvNote');
    const ac = ms.alpha * tol.rCorner ** 2 * 1e3;
    $('vAlpha').innerHTML = `${num(ac, 1)}<small>µm</small> <small>(${num((ms.alphaRatio ?? 1) * 100, 0)} %)</small>`;
  } else { $('vAst').textContent = '–'; $('vF').textContent = '–'; $('vAlpha').textContent = '–'; }
}

const ICON = {
  ok: '<svg class="ico" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="8.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6.2 10.3 8.9 13l5-5.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  info: '<svg class="ico" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="8.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 9v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="6.3" r="1.1" fill="currentColor"/></svg>',
  warn: '<svg class="ico" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M10 2.4 18.2 17H1.8Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 7.8v4.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="14.6" r="1.05" fill="currentColor"/></svg>',
};

function paintTips(r) {
  const tips = r.tips || [];
  const auto = r.workflow?.mode === 'auto';
  const key = st.lang + auto + JSON.stringify(tips);
  if (key === st.tipsKey) return;
  st.tipsKey = key; st.tips = tips;
  const ul = $('tips');
  const focused = document.activeElement && ul.contains(document.activeElement) ? document.activeElement.dataset.tip : null;
  if (!tips.length) { ul.innerHTML = `<li class="tip-empty">${esc(t('tipsWaiting'))}</li>`; return; }
  ul.innerHTML = tips.map((tip, i) => {
    const a = tip.action;
    const actionable = a && (a.defocusMM || a.expFactor || a.exp || (a.flip && !auto));
    const label = a && a.flip ? t('otherSide') : t('apply');
    const area = STRINGS[st.lang]['area_' + tip.area] ?? tip.area;
    const lvl = STRINGS[st.lang]['lvl_' + tip.level] ?? '';
    return `<li class="${esc(tip.level)}">${ICON[tip.level] || ICON.info}<span><span class="vh">${esc(lvl)}: </span><span class="area">${esc(area)}</span><span lang="${st.lang}">${esc(tip.text)}</span></span>${actionable ? `<button type="button" class="btn act" data-tip="${i}">${esc(label)}</button>` : ''}</li>`;
  }).join('');
  if (focused !== null && focused !== undefined) ul.querySelector(`[data-tip="${focused}"]`)?.focus();
}

function paintFocuser(r) {
  const f = r.settings.focus;
  const pos = signed(f, 2) + ' mm';
  if ($('fPos').textContent !== pos) $('fPos').textContent = pos; // live region: announce changes only
  $('fSide').textContent = st.pendingFocus !== null ? t('focMoving', { v: signed(st.pendingFocus, 2) + ' mm' })
    : Math.abs(f) < 0.5 ? t('focAt') : f > 0 ? t('focExtra') : t('focIntra');
  const fm = r.meas?.focusMeasured;
  $('fMeas').textContent = fm != null && Math.abs(f) >= 0.5 ? t('focFromSize', { v: signed(fm, 2) + ' mm' }) : '';
  const plan = Math.abs(f) < 0.5 && !r.measMode ? 'plan_focus' : r.measMode === 'single' && r.meas?.calibrated ? 'plan_singleCal' : r.measMode ? 'plan_' + r.measMode : 'plan_none';
  $('fMode').textContent = t(plan);
}

// focuser rail: position between -6 and +6 mm, recommended band 15-30 px donut radius
function drawRail() {
  const svg = $('rail'), W = Math.max(200, svg.clientWidth || 300), H = 60;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const r = st.last, lim = 6, pad = 10;
  const X = (v) => pad + (Math.max(-lim, Math.min(lim, v)) + lim) / (2 * lim) * (W - 2 * pad);
  const y = 36;
  let s = '';
  if (r) {
    const N = r.settings.N, pix = r.preview.pixMM;
    const lo = 2 * N * 15 * pix, hi = 2 * N * 30 * pix;
    for (const sg of [-1, 1]) {
      const a = X(sg * lo), b = X(sg * hi);
      s += `<rect x="${Math.min(a, b).toFixed(1)}" y="${y - 7}" width="${Math.abs(b - a).toFixed(1)}" height="14" rx="2" style="fill:rgba(${INK_RGB},.09)"/>`;
    }
    s += `<text x="${X((lo + hi) / 2).toFixed(1)}" y="11" text-anchor="middle" style="fill:${COL.mute};font:12px ${FONT}">${esc(t('railBand'))}</text>`;
  }
  s += `<line x1="${pad}" x2="${W - pad}" y1="${y}" y2="${y}" style="stroke:${COL.mute};stroke-width:1"/>`;
  for (let m = -lim; m <= lim; m++) {
    const L = m === 0 ? 9 : 4;
    s += `<line x1="${X(m).toFixed(1)}" x2="${X(m).toFixed(1)}" y1="${y - L}" y2="${y + L}" style="stroke:${m === 0 ? COL.ink : COL.mute};stroke-width:${m === 0 ? 1.5 : 1}"/>`;
  }
  const lab = (x, txt, anchor) => `<text x="${x}" y="${H - 2}" text-anchor="${anchor}" style="fill:${COL.mute};font:12px ${FONT}">${esc(txt)}</text>`;
  s += lab(pad, '← ' + t('railIn'), 'start') + lab(X(0), t('railFocus'), 'middle') + lab(W - pad, t('railOut') + ' →', 'end');
  if (r) {
    const fm = r.meas?.focusMeasured;
    if (fm != null && Math.abs(r.settings.focus) >= 0.5) s += `<circle cx="${X(fm).toFixed(1)}" cy="${y}" r="4" style="fill:none;stroke:${COL.ink2};stroke-width:1.4"/>`;
    if (st.pendingFocus !== null) {
      const px = X(st.pendingFocus);
      s += `<path d="M${(px - 6).toFixed(1)} ${y - 16}h12l-6 9z" style="fill:none;stroke:${COL.ink};stroke-width:1.4;stroke-linejoin:round"/>`;
    }
    const fx = X(r.settings.focus);
    s += `<path d="M${(fx - 7).toFixed(1)} ${y - 17}h14l-7 10z" style="fill:${COL.ink}"/><line x1="${fx.toFixed(1)}" x2="${fx.toFixed(1)}" y1="${y - 7}" y2="${y + 7}" style="stroke:${COL.ink};stroke-width:2"/>`;
  }
  svg.innerHTML = s;
}

// ---------- live frame ----------
const cv = $('live'), ctx = cv.getContext('2d');
function arrow(x0, y0, x1, y1, col) {
  const an = Math.atan2(y1 - y0, x1 - x0);
  ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - 6 * Math.cos(an), y1 - 6 * Math.sin(an)); ctx.stroke(); ctx.lineCap = 'butt';
  ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x1 + 3 * Math.cos(an), y1 + 3 * Math.sin(an));
  ctx.lineTo(x1 - 11 * Math.cos(an - .45), y1 - 11 * Math.sin(an - .45)); ctx.lineTo(x1 - 11 * Math.cos(an + .45), y1 - 11 * Math.sin(an + .45)); ctx.closePath(); ctx.fill();
}
function drawLive() {
  const dpr = window.devicePixelRatio || 1, Wc = cv.clientWidth, Hc = cv.clientHeight;
  if (!Wc || !Hc) return;
  const bw = Math.round(Wc * dpr), bh = Math.round(Hc * dpr);
  if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COL.well; ctx.fillRect(0, 0, Wc, Hc);
  const r = st.last; if (!r) return;
  const p = r.preview;
  const k = Math.min(Wc / p.w, Hc / p.h), ox = (Wc - p.w * k) / 2, oy = (Hc - p.h * k) / 2;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, ox, oy, p.w * k, p.h * k);
  const P = (x, y) => [ox + x * k, oy + y * k];
  const Q = (q) => P((p.W / 2 + q[0] / p.pixMM) / p.scale, (p.H / 2 - q[1] / p.pixMM) / p.scale);
  const pxPerMM = k / p.scale / p.pixMM;
  const [cx, cy] = P(p.w / 2, p.h / 2);
  const iw = p.w * k, ih = p.h * k;

  // engraved sensor ruler, 1 mm ticks
  ctx.strokeStyle = `rgba(${INK_RGB},.42)`; ctx.lineWidth = 1; ctx.beginPath();
  const nX = Math.floor(iw / 2 / pxPerMM), nY = Math.floor(ih / 2 / pxPerMM);
  for (let m = -nX; m <= nX; m++) {
    const x = Math.round(cx + m * pxPerMM) + 0.5, L = m === 0 ? 12 : m % 5 === 0 ? 8 : 4;
    ctx.moveTo(x, oy); ctx.lineTo(x, oy + L); ctx.moveTo(x, oy + ih); ctx.lineTo(x, oy + ih - L);
  }
  for (let m = -nY; m <= nY; m++) {
    const y = Math.round(cy - m * pxPerMM) + 0.5, L = m === 0 ? 12 : m % 5 === 0 ? 8 : 4;
    ctx.moveTo(ox, y); ctx.lineTo(ox + L, y); ctx.moveTo(ox + iw, y); ctx.lineTo(ox + iw - L, y);
  }
  ctx.stroke();

  // per donut: rim, ellipticity stroke (long axis of the rim, 25x) and hole offset (25x)
  const EX = 25;
  for (const d of r.donuts) {
    const [x, y] = P(d.x, d.y);
    ctx.strokeStyle = `rgba(${INK_RGB},.18)`; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, d.R * k, 0, 2 * Math.PI); ctx.stroke();
    if (d.e2) {
      const m = Math.hypot(d.e2[0], d.e2[1]), a = Math.atan2(d.e2[1], d.e2[0]) / 2, L = Math.min(d.R * 1.6, m * EX) * k;
      ctx.strokeStyle = `rgba(${INK_RGB},.9)`; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x - L * Math.cos(a), y - L * Math.sin(a)); ctx.lineTo(x + L * Math.cos(a), y + L * Math.sin(a)); ctx.stroke();
    }
    const [hx, hy] = P(d.x + EX * (d.ix - d.x), d.y + EX * (d.iy - d.y));
    ctx.strokeStyle = COL.prim; ctx.globalAlpha = .7; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(hx, hy); ctx.stroke(); ctx.globalAlpha = 1;
  }
  // sensor centre and the tolerance circle of the astigmatism centre
  ctx.strokeStyle = `rgba(${INK_RGB},.85)`; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - 12, cy + .5); ctx.lineTo(cx + 12, cy + .5); ctx.moveTo(cx + .5, cy - 12); ctx.lineTo(cx + .5, cy + 12); ctx.stroke();
  ctx.setLineDash([3, 3]); ctx.strokeStyle = COL.sec; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(cx, cy, Math.max(3, r.tol.centre * pxPerMM), 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]);

  const diamond = (q, col, dashed, s = 7) => {
    const [x, y] = Q(q);
    ctx.setLineDash(dashed ? [3, 2] : []); ctx.strokeStyle = col; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
  };
  const ring = (q, col, dashed) => {
    const [x, y] = Q(q);
    ctx.setLineDash(dashed ? [3, 2] : []); ctx.strokeStyle = col; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(x, y, 5, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]);
  };
  const ms = r.meas;
  const comaLen = (c) => Math.min(Wc, Hc) * 0.2 * Math.min(1, len(c) / (3 * r.tol.coma));
  if (ms) {
    // focal-plane tilt arrow (direction in which best focus moves outwards)
    const T = ms.T, lt = len(T);
    if (lt > 1e-7) { const L = Math.min(Wc, Hc) * 0.2 * Math.min(1, lt / (2 * r.tol.T)) / lt; arrow(cx, cy, cx + T[0] * L, cy - T[1] * L, COL.cam); }
    // coma arrow (direction of the hole offset), length scaled to 3 tolerances
    const lc = len(ms.coma);
    if (lc > 1e-7) { const L = comaLen(ms.coma) / lc; arrow(cx, cy, cx + ms.coma[0] * L, cy - ms.coma[1] * L, COL.prim); }
    // astigmatism: its zeros (nodes) and centre
    // the zeros split by sqrt(gamma / alpha): only meaningful when the constant astigmatism is real
    const nodes = len(ms.gamma) > Math.max(4 * len(ms.eGamma), r.tol.blur / 4) ? ms.nodes || [] : [];
    for (const nq of nodes) if (Math.abs(nq[0]) < p.W * p.pixMM && Math.abs(nq[1]) < p.H * p.pixMM) ring(nq, COL.sec, false);
    if (nodes.length === 2) {
      const [a, b] = nodes.map(Q);
      ctx.strokeStyle = COL.sec; ctx.globalAlpha = .5; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.globalAlpha = 1;
    }
    const [qx, qy] = Q(ms.centre);
    ctx.globalAlpha = .28; ctx.fillStyle = COL.sec; ctx.beginPath();
    ctx.ellipse(qx, qy, Math.max(3, ms.eCentre[0] * pxPerMM), Math.max(3, ms.eCentre[1] * pxPerMM), 0, 0, 2 * Math.PI); ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = COL.sec; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(qx, qy); ctx.stroke();
    diamond(ms.centre, COL.sec, false);
  }
  if (st.reveal) {
    diamond(r.truth.centre, COL.sec, true);
    const lc = len(r.truth.coma);
    if (lc > 1e-7) {
      const L = comaLen(r.truth.coma) / lc, x1 = cx + r.truth.coma[0] * L, y1 = cy - r.truth.coma[1] * L;
      ctx.setLineDash([3, 2]); ctx.strokeStyle = COL.prim; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x1, y1, 6, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  drawInset(r, Wc, Hc);
}

// magnified view of the sensor centre: the astigmatism centre, its uncertainty and the tolerance circle
function drawInset(r, Wc, Hc) {
  const S = Math.round(Math.max(92, Math.min(156, Math.min(Wc, Hc) * 0.34)));
  const x0 = 10, y0 = Hc - S - 10, head = 18;
  const ms = r.meas, tol = r.tol.centre;
  const need = Math.max(2 * tol, ms ? len(ms.centre) * 1.3 : 0, st.reveal ? len(r.truth.centre) * 1.3 : 0);
  const steps = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20];
  const Rf = steps.find((v) => v >= need) ?? 20;
  const pcx = x0 + S / 2, pcy = y0 + head + (S - head) / 2, rad = (S - head) / 2 - 8, s = rad / Rf;
  ctx.fillStyle = 'rgba(5,7,11,.86)'; ctx.fillRect(x0, y0, S, S);
  ctx.strokeStyle = `rgba(${INK_RGB},.28)`; ctx.lineWidth = 1; ctx.strokeRect(x0 + .5, y0 + .5, S - 1, S - 1);
  ctx.fillStyle = COL.ink2; ctx.font = `12px ${FONT}`; ctx.textBaseline = 'top';
  ctx.fillText(t('insetLabel', { v: num(Rf, 0) }), x0 + 7, y0 + 6);
  ctx.textBaseline = 'alphabetic';
  ctx.save(); ctx.beginPath(); ctx.rect(x0 + 1, y0 + head, S - 2, S - head - 1); ctx.clip();
  ctx.strokeStyle = `rgba(${INK_RGB},.35)`; ctx.beginPath();
  ctx.moveTo(pcx - rad, pcy + .5); ctx.lineTo(pcx + rad, pcy + .5); ctx.moveTo(pcx + .5, pcy - rad); ctx.lineTo(pcx + .5, pcy + rad); ctx.stroke();
  ctx.setLineDash([3, 3]); ctx.strokeStyle = COL.sec; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(pcx, pcy, tol * s, 0, 2 * Math.PI); ctx.stroke(); ctx.setLineDash([]);
  const at = (q) => [pcx + q[0] * s, pcy - q[1] * s];
  const dia = (x, y, dashed) => { ctx.setLineDash(dashed ? [3, 2] : []); ctx.strokeStyle = COL.sec; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]); };
  if (ms) {
    const [x, y] = at(ms.centre);
    ctx.globalAlpha = .28; ctx.fillStyle = COL.sec; ctx.beginPath();
    ctx.ellipse(x, y, Math.max(2.5, ms.eCentre[0] * s), Math.max(2.5, ms.eCentre[1] * s), 0, 0, 2 * Math.PI); ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = COL.sec; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(pcx, pcy); ctx.lineTo(x, y); ctx.stroke();
    dia(x, y, false);
  }
  if (st.reveal) { const [x, y] = at(r.truth.centre); dia(x, y, true); }
  ctx.restore();
}

// ---------- magnifier ----------
const POS_GLYPH = (fx, fy) => `<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true"><rect x=".75" y=".75" width="16.5" height="10.5" rx="1.5" style="fill:none;stroke:${COL.mute};stroke-width:1.2"/><circle cx="${(1.5 + fx * 15).toFixed(1)}" cy="${(1.5 + fy * 9).toFixed(1)}" r="1.9" style="fill:${COL.ink}"/></svg>`;
function paintLupe() {
  const box = $('lupe'), stamps = st.stamps;
  if (box.children.length !== stamps.length) {
    box.innerHTML = stamps.map(() => '<figure><canvas width="152" height="152" role="img"></canvas><figcaption></figcaption></figure>').join('');
  }
  stamps.forEach((s, i) => {
    const fig = box.children[i], c = fig.querySelector('canvas');
    const pos = t('pos_' + s.name);
    fig.querySelector('figcaption').innerHTML = `${POS_GLYPH(s.fx ?? .5, s.fy ?? .5)}<span>${esc(pos)}</span>`;
    c.setAttribute('aria-label', t('lupeAria', { pos }));
    drawStamp(c, s, animating() ? Math.max(0, anim.last) : null);
  });
}

// ---------- tilt plates and screw lists (screws drawn where they appear in the image) ----------
function plate(svg, tiltX, tiltY, screws, advice, col, sign) {
  const cx = 150, cy = 100, R = 104, sq = 0.42;
  const mag = Math.hypot(tiltX, tiltY);
  const E = mag > 0 ? Math.min(44, 44 * mag / 1.5e-3) / (mag * R) : 0; // 1.5 mrad -> 44 px
  const pr = (u, v, z) => [cx + u * R, cy - v * R * sq - z];
  const Z = (u, v) => (tiltX * v - tiltY * u) * R * E; // up on the drawing = towards the sky
  let ref = '', til = '';
  for (let i = 0; i <= 72; i++) {
    const a = 2 * Math.PI * i / 72, u = Math.cos(a), v = Math.sin(a);
    const [rx, ry] = pr(u, v, 0), [tx, ty] = pr(u, v, Z(u, v));
    ref += (i ? 'L' : 'M') + rx.toFixed(1) + ' ' + ry.toFixed(1);
    til += (i ? 'L' : 'M') + tx.toFixed(1) + ' ' + ty.toFixed(1);
  }
  let s = `<path d="${ref}" style="fill:none;stroke:${COL.mute};stroke-dasharray:4 4;stroke-width:1"/>`;
  s += `<path d="${til}" style="fill:${col};fill-opacity:.16;stroke:${col};stroke-width:2"/>`;
  if (screws) screws.angles.forEach((deg, i) => {
    const a = deg * Math.PI / 180, u = 0.82 * Math.cos(a), v = 0.82 * Math.sin(a);
    const [bx, by] = pr(u, v, 0), [tx, ty] = pr(u, v, Z(u, v));
    const adv = advice ? advice[i] : null;
    s += `<line x1="${bx.toFixed(1)}" y1="${by.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" style="stroke:${COL.ink2};stroke-width:2"/>`;
    s += `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="12" style="fill:${COL.night};stroke:${COL.ink2};stroke-width:1.5"/>`;
    s += `<text x="${tx.toFixed(1)}" y="${(ty + 5).toFixed(1)}" text-anchor="middle" style="fill:${COL.ink};font:600 ${screws.labels[i].length > 2 ? 12 : 15}px 'Barlow Condensed',sans-serif">${esc(screws.labels[i])}</text>`;
    if (adv && Math.abs(adv.deg) > Math.max(adv.errDeg ?? 0, 0.5)) {
      // arrow: where that point of the plate moves (up on the drawing = towards the sky)
      const up = adv.deg * sign > 0, ay2 = ty + (up ? -19 : 19), d = up ? 6 : -6;
      s += `<path d="M${tx + 18} ${ty} L${tx + 18} ${ay2} M${tx + 13} ${ay2 + d} L${tx + 18} ${ay2} L${tx + 23} ${ay2 + d}" style="fill:none;stroke:${col};stroke-width:2;stroke-linecap:round;stroke-linejoin:round"/>`;
    }
  });
  // orientation: the far side of the drawing is the top of the image
  s += `<text x="6" y="16" style="fill:${COL.mute};font:500 13px ${FONT}">↑ ${esc(t('plateTop'))}</text>`;
  svg.innerHTML = s;
}
const ROT = (cw) => `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="${cw ? 'M12 4a8 8 0 1 1-8 8M1 15.5 4 12l3.5 3' : 'M12 4a8 8 0 1 0 8 8M16.5 15l3.5-3 3 3.5'}" style="fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round"/></svg>`;
function fracTurn(deg) {
  const tr = Math.abs(deg) / 360; if (tr < 1 / 200) return '';
  const n = Math.round(1 / tr);
  return t('turnFrac', { f: n <= 1 ? num(tr, 1) : '1/' + n });
}
// positive = push screw in (clockwise, right-hand thread)
function screwList(el, adv, col) {
  if (!adv) { el.innerHTML = `<li class="wait">${esc(t('screwWait'))}</li>`; return; }
  el.innerHTML = adv.map((s) => {
    const quiet = Math.abs(s.deg) <= Math.max(s.errDeg ?? 0, 0.5);
    const inw = s.deg > 0;
    const v = Math.abs(s.deg) < 10 ? num(Math.abs(s.deg), 1) : String(Math.round(Math.abs(s.deg)));
    const err = num(s.errDeg ?? 0, 1);
    const fr = fracTurn(s.deg);
    const dir = inw ? t('in') : t('out');
    const sub = quiet ? `± ${err}°, ${t('noise')}` : `± ${err}°${fr ? ', ' + fr : ''}`;
    const aria = t('screwAria', { s: s.label, v: quiet ? '≈ 0°' : v + '°', dir: quiet ? t('noise') : dir }) + `, ± ${err}°`;
    return `<li class="${quiet ? 'quiet' : ''}" aria-label="${esc(aria)}"><span class="knob" style="border-color:${quiet ? COL.mute : col}" aria-hidden="true">${esc(s.label)}</span><span class="rot" style="color:${col}" aria-hidden="true">${quiet ? '' : ROT(inw)}</span><span class="val" aria-hidden="true">${quiet ? '≈ 0°' : v + '°'}${quiet ? '' : `<span class="dir">${esc(dir)}</span>`}<span class="sub">${esc(sub)}</span></span></li>`;
  }).join('');
}
const SIGN = { primary: 1, secondary: -1, tilter: -1 };
function paintPlates(r) {
  const est = r?.est, e = est?.est;
  const sc = r?.sc;
  const err2 = (a, b) => (est && est.err[a] !== undefined ? Math.hypot(est.err[a], est.err[b]) : 0);
  const meta = (tx, ty, ea, eb) => t('tiltErr', { v: num(Math.hypot(tx, ty) * 1e3, 2), e: num(err2(ea, eb) * 1e3, 2) });
  const def = { angles: [90, -30, -150] };
  const rows = [['pPlate', 'pErr', 'pList', 'primary', 'pTiltX', 'pTiltY', 'primaryScrews', ['A', 'B', 'C']],
    ['sPlate', 'sErr', 'sList', 'secondary', 'sTiltX', 'sTiltY', 'secondaryScrews', ['1', '2', '3']],
    ['cPlate', 'cErr', 'cList', 'tilter', 'camTiltX', 'camTiltY', 'tilterScrews', ['I', 'II', 'III']]];
  for (const [pl, er, li, part, kx, ky, sk, labels] of rows) {
    const screws = sc?.[sk] ?? { ...def, labels };
    const has = e && e[kx] !== undefined;
    plate($(pl), has ? e[kx] : 0, has ? e[ky] : 0, screws, has ? r.advice?.[part] : null, PART_COL[part], SIGN[part]);
    $(er).textContent = has ? meta(e[kx], e[ky], kx, ky) : e && part === 'tilter' ? t('camOff') : t('measuring');
    if (part === 'tilter' && e && !has) $(li).innerHTML = '';
    else screwList($(li), has ? r.advice?.[part] : null, PART_COL[part]);
  }
}

function paintTruth(r) {
  $('truth').hidden = !st.reveal;
  if (!st.reveal) return;
  const m = r.truth.mis;
  const rows = [
    ['truthComa', num(comaArc(r.truth.coma, r), 2) + '″'],
    ['truthCentre', num(len(r.truth.centre), 2) + ' mm'],
    ['truthT', num(len(r.truth.T) * 1e3, 2) + ' mrad'],
    ['truthP', num(Math.hypot(m.pTiltX, m.pTiltY) * 1e3, 2) + ' mrad'],
    ['truthS', num(Math.hypot(m.sTiltX, m.sTiltY) * 1e3, 2) + ' mrad'],
    ['truthCam', num(Math.hypot(m.camTiltX ?? 0, m.camTiltY ?? 0) * 1e3, 2) + ' mrad'],
    ['truthDec', num(Math.hypot(m.sDecX ?? 0, m.sDecY ?? 0), 2) + ' mm'],
  ];
  $('truthList').innerHTML = rows.map(([k, v]) => `<dt>${esc(t(k))}</dt><dd>${esc(v)}</dd>`).join('');
}

// ---------- history chart ----------
let histGeom = null;
function drawHist() {
  const svg = $('hist'), W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !H) return;
  const h = st.hist, n = h.length;
  const m = { l: 44, r: 14, t: 24, b: 22 }, gap = 30;
  const pw = W - m.l - m.r, ph = (H - m.t - m.b - 2 * gap) / 3;
  const tol = st.last?.tol;
  const panels = [
    { key: 'c', tkey: 'tc', unit: '″', col: COL.prim, name: t('histComa'), y0: m.t, tol: tol ? tol.seeing / 3 : null },
    { key: 'z', tkey: 'tz', unit: 'mm', col: COL.sec, name: t('histCentre'), y0: m.t + ph + gap, tol: tol ? tol.centre : null },
    { key: 't', tkey: 'tt', unit: 'mrad', col: COL.cam, name: t('histT'), y0: m.t + 2 * (ph + gap), tol: tol ? tol.T * 1e3 : null },
  ];
  const X = (i) => m.l + (n > 1 ? i / (n - 1) : 0.5) * pw;
  let out = '';
  for (const P of panels) {
    const vals = h.flatMap((d) => [d[P.key], st.reveal ? d[P.tkey] : null]).filter((v) => v != null);
    const top = Math.max((P.tol ?? 0.2) * 1.6, ...vals) * 1.08;
    const tick = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10].find((v) => top / v <= 3.5) ?? 10;
    const ymax = Math.ceil(top / tick) * tick;
    const Y = (v) => P.y0 + ph - v / ymax * ph;
    for (let v = 0; v <= ymax + 1e-9; v += tick) {
      out += `<line x1="${m.l}" x2="${m.l + pw}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" style="stroke:${COL.line};stroke-width:1"/>`;
      out += `<text x="${m.l - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${esc(num(v, tick < 0.1 ? 2 : tick < 1 ? (tick === 0.25 ? 2 : 1) : 0))}</text>`;
    }
    if (P.tol) {
      out += `<rect x="${m.l}" y="${Y(P.tol).toFixed(1)}" width="${pw}" height="${(Y(0) - Y(P.tol)).toFixed(1)}" style="fill:rgba(${INK_RGB},.08)"/>`;
      out += `<line x1="${m.l}" x2="${m.l + pw}" y1="${Y(P.tol).toFixed(1)}" y2="${Y(P.tol).toFixed(1)}" style="stroke:rgba(${INK_RGB},.55);stroke-width:1"/>`;
    }
    h.forEach((p, i) => { if (p.turn) out += `<line x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${P.y0}" y2="${P.y0 + ph}" style="stroke:${COL.mute};stroke-dasharray:2 3;stroke-width:1"/>`; });
    h.forEach((p, i) => {
      if (!p.reset) return;
      const x = X(i);
      out += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${P.y0}" y2="${P.y0 + ph}" style="stroke:${COL.warn};stroke-width:1.5;opacity:.75"/>`;
      out += `<path d="M${(x - 4).toFixed(1)} ${P.y0}h8l-4 5z" style="fill:${COL.warn}"/>`;
    });
    const line = (key, dash) => {
      let d = '', pen = false;
      h.forEach((p, i) => { if (p[key] == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p[key]).toFixed(1); pen = true; });
      return d ? `<path d="${d}" style="fill:none;stroke:${dash ? COL.ink2 : P.col};stroke-width:2;stroke-linejoin:round;stroke-linecap:round${dash ? ';stroke-dasharray:5 4;opacity:.75' : ''}"/>` : '';
    };
    if (st.reveal) out += line(P.tkey, true);
    out += line(P.key, false);
    out += `<line x1="${m.l}" x2="${m.l + 14}" y1="${P.y0 - 11}" y2="${P.y0 - 11}" style="stroke:${P.col};stroke-width:2.5"/>`;
    out += `<text x="${m.l + 20}" y="${P.y0 - 6}" style="fill:${COL.ink2}">${esc(P.name)} [${P.unit}]</text>`;
    let lastIdx = -1; for (let i = n - 1; i >= 0; i--) if (h[i][P.key] != null) { lastIdx = i; break; }
    if (lastIdx >= 0) {
      const v = h[lastIdx][P.key];
      out += `<circle cx="${X(lastIdx).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="4" style="fill:${P.col};stroke:${COL.deck};stroke-width:2"/>`;
      out += `<text x="${m.l + pw}" y="${P.y0 - 6}" text-anchor="end" style="fill:${COL.ink};font:600 16px 'Barlow Condensed',sans-serif">${esc(num(v, 2))} ${P.unit}</text>`;
    }
  }
  out += `<text x="${m.l + pw}" y="${H - 4}" text-anchor="end">${esc(t('histFrames'))}</text>`;
  if (!n) out += `<text x="${m.l + pw / 2}" y="${m.t + 1.5 * ph + gap + 4}" text-anchor="middle">${esc(t('histEmpty'))}</text>`;
  out += `<line id="hx" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" style="stroke:${COL.ink2};stroke-width:1;opacity:0"/>`;
  svg.innerHTML = out;
  histGeom = { X, n, m, pw, panels };
  const last = [...h].reverse().find((p) => p.c != null);
  $('histSummary').textContent = last ? t('histNow', { c: num(last.c, 2) + '″', z: num(last.z, 2) + ' mm', t: num(last.t, 2) + ' mrad' }) : t('histEmpty');
}
function histHover(ev) {
  const g = histGeom, tip = $('histTip'), svg = $('hist');
  if (!g || g.n < 1) return;
  const rect = svg.getBoundingClientRect(), x = ev.clientX - rect.left;
  const i = Math.max(0, Math.min(g.n - 1, Math.round(((x - g.m.l) / g.pw) * (g.n - 1))));
  const p = st.hist[i]; if (!p) return;
  const xi = g.X(i);
  const hx = svg.querySelector('#hx'); if (hx) { hx.setAttribute('x1', xi); hx.setAttribute('x2', xi); hx.style.opacity = .6; }
  const row = (col, name, v, tv, unit) => `<div><i style="background:${col}"></i>${esc(name)}: <b>${v == null ? '–' : esc(num(v, 2)) + ' ' + unit}</b>${st.reveal && tv != null ? `, ${esc(t('truthWord'))} ${esc(num(tv, 2))} ${unit}` : ''}</div>`;
  tip.innerHTML = `<div>${esc(t('tipFrame', { n: i + 1 }))}${p.turn ? ', ' + esc(t('histTurn')) : ''}${p.reset ? ', ' + esc(t('histReset')) : ''}</div>`
    + row(COL.prim, t('histComa'), p.c, p.tc, '″') + row(COL.sec, t('histCentre'), p.z, p.tz, 'mm') + row(COL.cam, 'T', p.t, p.tt, 'mrad');
  tip.hidden = false;
  const tw = tip.offsetWidth, left = xi + 12 + tw > rect.width ? xi - 12 - tw : xi + 12;
  tip.style.left = Math.max(0, left) + 'px';
}
function histLeave() {
  $('histTip').hidden = true;
  const hx = $('hist').querySelector('#hx'); if (hx) hx.style.opacity = 0;
}

// ---------- static pieces that depend on the language ----------
function buildManual() {
  const rows = [['primary', 'manualPrim', ['A', 'B', 'C'], 5], ['secondary', 'manualSec', ['1', '2', '3'], 2], ['tilter', 'manualCam', ['I', 'II', 'III'], 10]];
  $('turns').innerHTML = rows.map(([part, key, labs, step]) => `<div class="manual-row"><p>${esc(t(key))}</p><div class="set">${labs.map((l, i) => {
    return `<div class="screwpad"><button type="button" data-m="${part}" data-i="${i}" data-d="${-step}" aria-label="${esc(t('manualAria', { s: l, d: step, dir: t('out') }))}">${ROT(false)}</button><span class="lbl" aria-hidden="true">${l}</span><button type="button" data-m="${part}" data-i="${i}" data-d="${step}" aria-label="${esc(t('manualAria', { s: l, d: step, dir: t('in') }))}">${ROT(true)}</button></div>`;
  }).join('')}</div></div>`).join('');
}

// schematic donut fields for the explanation: rim with ellipticity (e cos2(phi - th)), hole offset
function donut(x, y, R, hx, hy, e = 0, th = 0, r = R * 0.46) {
  let d = '';
  for (let k = 0; k <= 48; k++) {
    const a = 2 * Math.PI * k / 48, rr = R + e * Math.cos(2 * (a - th));
    d += (k ? 'L' : 'M') + (x + rr * Math.cos(a)).toFixed(1) + ' ' + (y + rr * Math.sin(a)).toFixed(1);
  }
  return `<path d="${d}Z" style="fill:#bfb9ad"/><circle cx="${(x + hx).toFixed(1)}" cy="${(y + hy).toFixed(1)}" r="${r.toFixed(1)}" style="fill:${COL.well}"/>`
    + `<path d="${d}Z" style="fill:none;stroke:${COL.prim};stroke-width:1.6"/><circle cx="${(x + hx).toFixed(1)}" cy="${(y + hy).toFixed(1)}" r="${r.toFixed(1)}" style="fill:none;stroke:${COL.sec};stroke-width:1.6"/>`;
}
function field(fn) {
  let s = '<svg viewBox="0 0 320 180" aria-hidden="true">';
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) s += fn(70 + i * 90, 38 + j * 52, i - 1, j - 1);
  return s + '</svg>';
}
function buildDiagrams() {
  $('figComa').innerHTML = field((x, y) => donut(x, y, 19, 4.4, -2.6));
  // astigmatism centred left of the middle: radial elongation alpha (q - c)^2
  $('figAst').innerHTML = field((x, y, i, j) => {
    const u = i + 0.6, v = -j, q2 = [u * u - v * v, 2 * u * v], m = Math.hypot(q2[0], q2[1]);
    return donut(x, y, 19, 0, 0, Math.min(4.5, 1.1 * m), Math.atan2(-q2[1], q2[0]) / 2);
  });
  $('figTilt').innerHTML = field((x, y, i) => donut(x, y, 15 + (i + 1) * 4.5, 0, 0));
  const lbl = (x, y, txt) => `<text x="${x}" y="${y}" text-anchor="middle" style="fill:${COL.mute};font:13px ${FONT}">${esc(txt)}</text>`;
  const head = (x, y, txt) => `<text x="${x}" y="${y}" text-anchor="middle" style="fill:${COL.ink2};font:600 16px 'Barlow Condensed',sans-serif">${esc(txt)}</text>`;
  let s = '<svg viewBox="0 0 480 200" aria-hidden="true">';
  s += head(120, 24, t('sidesAst')) + head(360, 24, t('sidesVig')) + lbl(120, 42, t('sidesAstSub')) + lbl(360, 42, t('sidesVigSub'));
  s += `<line x1="240" x2="240" y1="12" y2="188" style="stroke:${COL.line};stroke-width:1"/>`;
  s += donut(75, 104, 30, 0, 0, 5, 0) + donut(165, 104, 30, 0, 0, 5, Math.PI / 2);
  s += donut(315, 104, 30, 0, 0, 5, 0) + donut(405, 104, 30, 0, 0, 5, 0);
  for (const [x, w] of [[75, 'dIntra'], [165, 'dExtra'], [315, 'dIntra'], [405, 'dExtra']]) s += lbl(x, 160, t(w));
  $('figSides').innerHTML = s + '</svg>';
}

// error bars relative to the tolerance (numbers from docs/method.md, Tables 7.1 and 7.2)
// [label, coma median, coma p90 (um hole offset), centre median, p90 (mm), T median, p90 (mrad)]
const TOL8 = { coma: 2.75, centre: 2.08, T: 2.97 };
const SIDES = [
  ['plan1', 0.39, 0.53, 0.10, 0.19, 0.22, 0.43],
  ['plan2', 1.15, 2.25, 0.26, 0.43, 0.76, 0.95],
  ['plan3', 0.52, 0.58, 0.33, 0.55, 0.64, 1.06],
  ['plan4', 0.50, 0.68, 0.25, 0.81, 0.58, 0.77],
];
const ACC = [
  ['cond1', 0.39, 0.53, 0.10, 0.19, 0.22, 0.43],
  ['cond2', 0.30, 0.59, 0.15, 0.22, 0.23, 0.28],
  ['cond3', 0.50, 0.71, 0.11, 0.22, 0.25, 0.27],
  ['cond4', 0.71, 1.04, 0.20, 0.21, 0.31, 0.46],
  ['cond5', 0.36, 0.59, 0.10, 0.19, 0.15, 0.39],
];
function barTable(rows, capKey, noteKey, headKey) {
  const AX = 1.3; // axis end = 130 % of the tolerance
  const cell = (cls, med, q, tl, unit, d) => {
    const wm = Math.min(1, med / tl / AX) * 100, wq = Math.min(1, q / tl / AX) * 100, over = q / tl > AX;
    const fmt = (v) => num(v, d);
    const aria = t('barAria', { m: fmt(med) + ' ' + unit, q: fmt(q) + ' ' + unit, t: num(tl, d) + ' ' + unit });
    return `<div class="bar ${cls}" role="img" aria-label="${esc(aria)}"><span class="axis"></span><span class="q90" style="left:0;width:${wq.toFixed(1)}%"></span><span class="med" style="width:${wm.toFixed(1)}%"></span><span class="tol" style="left:${(100 / AX).toFixed(1)}%"></span>${over ? '<span class="over"></span>' : ''}</div>`
      + `<span class="bar-val" aria-hidden="true">${fmt(med)} / ${fmt(q)} <small>${unit}</small></span>`;
  };
  const keys = `<ul class="bar-keys" aria-hidden="true"><li><span class="km"></span>${esc(t('keyMed'))}</li><li><span class="kq"></span>${esc(t('keyQ90'))}</li><li><span class="kt"></span>${esc(t('keyTol'))}</li></ul>`;
  return `<div><h3 class="h-small">${esc(t(capKey))}</h3><p class="bars-cap">${esc(t(noteKey))}</p></div>${keys}`
    + `<table class="bars three"><caption class="vh">${esc(t(capKey))}</caption><thead><tr><th scope="col">${esc(t(headKey))}</th><th scope="col">${esc(t('thComa'))}</th><th scope="col">${esc(t('thCentre'))}</th><th scope="col">${esc(t('thT'))}</th></tr></thead><tbody>`
    + rows.map(([k, cm, cq, zm, zq, tm, tq]) => `<tr><th scope="row">${esc(t(k))}</th><td data-label="${esc(t('thComa'))}">${cell('c', cm, cq, TOL8.coma, 'µm', 2)}</td><td data-label="${esc(t('thCentre'))}">${cell('z', zm, zq, TOL8.centre, 'mm', 2)}</td><td data-label="${esc(t('thT'))}">${cell('t', tm, tq, TOL8.T, 'mrad', 2)}</td></tr>`).join('')
    + '</tbody></table>';
}
function buildBarTables() {
  $('sidesTable').innerHTML = barTable(SIDES, 'sidesCap', 'sidesCapNote', 'thPlan');
  $('accTable').innerHTML = barTable(ACC, 'errCap', 'errCapNote', 'thCond');
}
// tolerances (experiments/sensitivity.mjs): coma as the length of the coma flare
const TOLS = { rc8: { comaArc: 0.67, coma: 2.75, centre: 2.08, T: 2.97 }, rc10: { comaArc: 0.67, coma: 3.50, centre: 3.15, T: 3.72 } };
function buildTolTable() {
  const c = (k) => `<td>${num(TOLS.rc8[k], k === 'comaArc' ? 2 : 1)}${k === 'comaArc' ? '″' : k === 'centre' ? ' mm' : ' mrad'}</td><td>${num(TOLS.rc10[k], k === 'comaArc' ? 2 : 1)}${k === 'comaArc' ? '″' : k === 'centre' ? ' mm' : ' mrad'}</td>`;
  $('tolBody').innerHTML = `<tr><th scope="row">${esc(t('tolComaRow'))}</th>${c('comaArc')}</tr><tr><th scope="row">${esc(t('tolCentreRow'))}</th>${c('centre')}</tr><tr><th scope="row">${esc(t('tolTRow'))}</th>${c('T')}</tr>`;
}

// ---------- screw positions as they appear in the image ----------
const wrap360 = (a) => ((Math.round(+a || 0) % 360) + 360) % 360;
function screwSetup(part) {
  const d = document.querySelector(`details[data-part="${part}"]`);
  return { deg: wrap360(d.querySelector('.ang-num').value), cw: d.querySelector('.ang-order').value === 'cw' };
}
function wireScrews() {
  for (const part of PARTS) {
    const d = document.querySelector(`details[data-part="${part}"]`);
    const rg = d.querySelector('.ang-range'), nb = d.querySelector('.ang-num'), od = d.querySelector('.ang-order');
    const commit = () => { const v = screwSetup(part); st.screwPending[part] = v; setCfg({ [part + 'Screws']: v }); };
    rg.oninput = () => { nb.value = rg.value; };
    rg.onchange = () => { nb.value = rg.value; commit(); };
    nb.onchange = () => { nb.value = wrap360(nb.value); rg.value = Math.round(+nb.value / 15) * 15 % 360; commit(); };
    od.onchange = commit;
  }
}
// follow the engine unless the visitor has a change in flight or is editing the field
function syncScrews(r) {
  const view = r.settings.screwView;
  if (!view) return;
  for (const part of PARTS) {
    const v = view[part], pend = st.screwPending[part];
    if (pend) { if (pend.deg === v.deg && pend.cw === v.cw) delete st.screwPending[part]; else continue; }
    const d = document.querySelector(`details[data-part="${part}"]`);
    if (d.contains(document.activeElement)) continue;
    const nb = d.querySelector('.ang-num');
    if (+nb.value !== v.deg) { nb.value = v.deg; d.querySelector('.ang-range').value = Math.round(v.deg / 15) * 15 % 360; }
    d.querySelector('.ang-order').value = v.cw ? 'cw' : 'ccw';
  }
}

// ---------- mini view ----------
function updateMini() {
  const show = !!st.last && !mini.closed && (!!mini.pip || (!st.frameVisible && st.inView));
  if (show !== mini.shown) {
    mini.shown = show;
    mini.el.classList.toggle('show', show);
    if (show) { paintMini(); kick(); }
  }
  $('miniOpt').setAttribute('aria-pressed', String(!mini.closed));
}
function fitCanvas(c) {
  const w = c.clientWidth, h = c.clientHeight;
  if (!w || !h) return null;
  const dpr = (c.ownerDocument.defaultView || window).devicePixelRatio || 1;
  const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
  if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
  return c.getContext('2d');
}
function drawMiniFrame() {
  if (mini.collapsed && !mini.pip) return;
  const g = fitCanvas(M.frame);
  if (!g || !cv.width) return;
  g.drawImage(cv, 0, 0, cv.width, cv.height, 0, 0, M.frame.width, M.frame.height);
}
function drawMiniDonut(idx) {
  if (!mini.shown && !mini.pip) return;
  const s = st.stamps.find((x) => x.name === 'tr') || st.stamps[0];
  if (!s || !fitCanvas(M.donut)) return;
  drawStamp(M.donut, s, idx);
}
const biggest = (arr) => (arr && arr.length ? arr.reduce((a, b) => (Math.abs(b.deg) > Math.abs(a.deg) ? b : a)) : null);
function screwShort(s) {
  if (!s) return t('mpWait');
  if (Math.abs(s.deg) <= Math.max(s.errDeg ?? 0, 0.5)) return '≈ 0°';
  const v = Math.abs(s.deg) < 10 ? num(Math.abs(s.deg), 1) : String(Math.round(Math.abs(s.deg)));
  return `${s.label} ${v}° ${s.deg > 0 ? t('in') : t('out')}`;
}
function paintMini() {
  const r = st.last;
  if (!r || (!mini.shown && !mini.pip)) return;
  drawMiniFrame();
  drawMiniDonut(animating() ? Math.max(0, anim.last) : null);
  const note = performance.now() < st.resetNoteUntil;
  setBadge(M.stab, note ? { cls: 'warn', icon: ICON.warn, text: t('stReset'), detail: '' } : stabInfo(r), false);
  M.phase.textContent = phaseText(r.workflow, r, true);
  const ms = r.meas;
  const val = (name, v, unit, tl, d) => (v == null ? `<i>${name}</i>${esc(t('mpWait'))}`
    : `<i>${name}</i>${esc(num(v, d))}<small>${unit}</small>${v <= tl ? `<span class="tolok">${ICON.ok}<span class="vh">${esc(t('inTol', { v: num(tl, d) + ' ' + unit }))}</span></span>` : ''}`);
  M.c.innerHTML = val(t('roComa'), ms ? comaArc(ms.coma, r) : null, '″', r.tol.seeing / 3, 2);
  M.t.innerHTML = val(t('roCentre'), ms ? len(ms.centre) : null, 'mm', r.tol.centre, 1);
  M.screws.innerHTML = `<b>${esc(t('mpPrim'))}</b> ${esc(screwShort(biggest(r.advice?.primary)))}&emsp;<b>${esc(t('mpSec'))}</b> ${esc(screwShort(biggest(r.advice?.secondary)))}`
    + (r.advice?.tilter ? `&emsp;<b>${esc(t('mpCam'))}</b> ${esc(screwShort(biggest(r.advice.tilter)))}` : '');
}
function miniLabels() {
  M.fold.setAttribute('aria-label', t(mini.collapsed ? 'miniExpand' : 'miniCollapse'));
  M.fold.setAttribute('aria-expanded', String(!mini.collapsed));
  M.close.setAttribute('aria-label', t(mini.pip ? 'miniBack' : 'miniClose'));
  M.close.title = M.close.getAttribute('aria-label');
}
function setFold(collapsed, persist = false) {
  mini.collapsed = collapsed;
  mini.el.classList.toggle('collapsed', collapsed && !mini.pip);
  if (persist) ss.set('rc-mini-fold', collapsed ? '1' : '0');
  miniLabels();
  paintMini();
}
// Document Picture-in-Picture: move the mini view into its own always-on-top window
async function openPip() {
  const dpip = window.documentPictureInPicture;
  if (!dpip || mini.pip) return;
  let pw;
  try { pw = await dpip.requestWindow({ width: 400, height: 430 }); } catch (e) { return; }
  const d = pw.document;
  for (const l of document.querySelectorAll('link[rel="stylesheet"]')) { const n = d.createElement('link'); n.rel = 'stylesheet'; n.href = l.href; d.head.append(n); }
  d.title = t('pageTitle');
  d.documentElement.lang = st.lang;
  d.documentElement.className = root.className;
  d.body.className = 'pip-body';
  d.body.append(document.querySelector('.defs').cloneNode(true));
  mini.pip = pw;
  mini.el.classList.add('in-pip'); mini.el.classList.remove('collapsed');
  d.body.append(mini.el);
  M.pipBtn.hidden = true;
  pw.addEventListener('pagehide', pipClosed, { once: true });
  pw.addEventListener('resize', () => paintMini());
  miniLabels(); updateMini(); paintMini(); kick(); requestStep();
}
function pipClosed() {
  mini.pip = null;
  mini.el.classList.remove('in-pip');
  document.body.append(mini.el);
  M.pipBtn.hidden = !('documentPictureInPicture' in window);
  setFold(mini.collapsed); updateMini(); kick(); requestStep();
}

// ---------- controls ----------
const baseFocus = () => (st.pendingFocus !== null ? st.pendingFocus : st.last ? st.last.settings.focus : 3);
const round2 = (v) => Math.round(v * 100) / 100;
function moveFocus(cfg, target) {
  setCfg(cfg);
  st.pendingFocus = round2(target);
  if (st.last && Math.abs(st.last.settings.focus - st.pendingFocus) < 1e-6) st.pendingFocus = null;
  if (st.last) { paintFocuser(st.last); drawRail(); }
}
const nearest = (sel, v) => { let best = sel.options[0]; for (const o of sel.options) if (Math.abs(+o.value - v) < Math.abs(+best.value - v)) best = o; return best.value; };

function wire() {
  $('run').onclick = () => { st.running = !st.running; requestStep(); updateRunState(); };
  $('target').onchange = (ev) => setCfg({ target: ev.target.value });
  $('exp').onchange = (ev) => setCfg({ exp: +ev.target.value });
  $('restart').onclick = () => setCfg({ resetMeasurement: true });
  document.querySelectorAll('[data-fm]').forEach((b) => { b.onclick = () => { const d = +b.dataset.fm; moveFocus({ focusMove: d }, baseFocus() + d); }; });
  $('fFlip').onclick = () => { const f = -baseFocus(); moveFocus({ focus: f }, f); };
  $('fZero').onclick = () => moveFocus({ focus: 0 }, 0);
  $('tips').onclick = (ev) => {
    const b = ev.target.closest('button[data-tip]'); if (!b) return;
    const tip = st.tips[+b.dataset.tip]; if (!tip || !tip.action) return;
    const a = tip.action;
    if (a.defocusMM) { const v = Math.round(a.defocusMM * 10) / 10; moveFocus({ defocusMM: v }, (baseFocus() < 0 ? -1 : 1) * v); }
    if (a.flip) { const f = -baseFocus(); moveFocus({ focus: f }, f); }
    if (a.expFactor || a.exp) {
      const v = nearest($('exp'), a.exp ?? +$('exp').value * a.expFactor);
      $('exp').value = v; setCfg({ exp: +v });
    }
  };
  document.querySelectorAll('input[name="scope"]').forEach((el) => { el.onchange = () => { if (el.checked) { st.hist = []; setCfg({ scopeKey: el.value }); drawHist(); } }; });
  $('seeing').onchange = (ev) => setCfg({ seeing: ev.target.value });
  $('flat').onchange = (ev) => setCfg({ flattener: ev.target.checked });
  $('reveal').onchange = (ev) => { st.reveal = ev.target.checked; $('tool').classList.toggle('reveal', st.reveal); paint(); };
  document.querySelectorAll('input[name="wf"]').forEach((el) => {
    el.onchange = () => { if (!el.checked) return; st.wfPending = el.value; setCfg({ workflow: el.value }); if (st.last) { paintWorkflow(st.last); st.tipsKey = ''; paintTips(st.last); } };
  });
  $('remeasure').onclick = () => setCfg({ remeasure: true });
  wireScrews();
  // mini view
  M.pipBtn.hidden = !('documentPictureInPicture' in window);
  M.pipBtn.onclick = openPip;
  M.fold.onclick = () => setFold(!mini.collapsed, true);
  M.close.onclick = () => {
    if (mini.pip) { mini.pip.close(); return; }
    mini.closed = true; ss.set('rc-mini-closed', '1'); updateMini();
  };
  M.jump.onclick = () => {
    if (mini.pip) window.focus();
    $('frame').scrollIntoView({ behavior: reduceMQ.matches ? 'auto' : 'smooth', block: 'center' });
  };
  $('miniOpt').onclick = () => {
    mini.closed = !mini.closed; ss.set('rc-mini-closed', mini.closed ? '1' : '0');
    if (mini.closed && mini.pip) mini.pip.close();
    updateMini();
  };
  setFold(mini.collapsed);
  reduceMQ.addEventListener?.('change', () => { paintLupe(); kick(); });
  $('apply').onclick = () => send && send({ type: 'apply', err: 0.2 });
  $('rand').onclick = () => setCfg({ randomize: true });
  $('turns').onclick = (ev) => {
    const b = ev.target.closest('button[data-m]'); if (!b || !send) return;
    send({ type: 'screw', mirror: b.dataset.m, idx: +b.dataset.i, deg: +b.dataset.d });
  };
  document.querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => applyLang(b.dataset.lang, true); });
  $('redBtn').onclick = () => setRed(!root.classList.contains('red'));
  const plot = $('histPlot');
  plot.addEventListener('pointermove', histHover);
  plot.addEventListener('pointerdown', histHover);
  plot.addEventListener('pointerleave', histLeave);

  // only simulate while the demo can be seen
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((ents) => { st.inView = ents[ents.length - 1].isIntersecting; requestStep(); updateMini(); }, { rootMargin: '120px' }).observe($('tool'));
    new IntersectionObserver((ents) => {
      const e = ents[ents.length - 1];
      st.frameVisible = e.isIntersecting && e.intersectionRatio >= 0.2;
      updateMini();
    }, { threshold: [0, 0.2, 0.6] }).observe($('frame'));
    new IntersectionObserver((ents) => { st.lupeVisible = ents[ents.length - 1].isIntersecting; }).observe($('lupe'));
  }
  document.addEventListener('visibilitychange', () => { st.pageVisible = !document.hidden; requestStep(); });
  let raf = 0;
  new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { drawLive(); drawHist(); drawRail(); paintMini(); }); }).observe(document.body);
}
function setRed(on) {
  root.classList.toggle('red', on);
  if (mini.pip) mini.pip.document.documentElement.classList.toggle('red', on);
  $('redBtn').setAttribute('aria-pressed', String(on));
  try { localStorage.setItem('rc-red', on ? '1' : '0'); } catch (e) { /* private mode */ }
}

// ---------- start ----------
function start() {
  try { if (localStorage.getItem('rc-red') === '1') setRed(true); } catch (e) { /* storage unavailable */ }
  wire();
  applyLang(initialLang());
  root.classList.remove('i18n-pending');
  boot();
}
start();
