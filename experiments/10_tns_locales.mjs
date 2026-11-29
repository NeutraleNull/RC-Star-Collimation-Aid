// Writes the Touch 'N' Stars locale files (nina/touch-n-stars/locales/{en,de}.rcCollimation.json).
// The assistant tips are generated from ADVISOR_TEXTS (core/advisor.js), so the page shows the same words as
// the plugin; texts with a condition become variants (.out/.in by params.outwards; meas.single: .sysTol/.sys/.plain).
// Usage: node experiments/10_tns_locales.mjs
import { writeFileSync } from 'node:fs';
import { ADVISOR_TEXTS } from '../core/advisor.js';

const UI = {
  en: {
    title: 'RC Collimation', start: 'Start', stop: 'Stop',
    notReachable: 'The N.I.N.A. plugin "RC-Kollimation" is not reachable. Is it installed and is its HTTP interface enabled (default port 1891)?',
    port: 'Plugin port', retry: 'Connect', error: 'Error', focus: 'Focuser', fromDonuts: 'from donut size', mode: 'Measurement',
    modes: { both: 'both sides of focus (most accurate)', two: 'one side, two distances', single: 'one side, one distance (model reference)', singleCal: 'one side, one distance (calibrated)' },
    frames: 'frames', turned: 'I turned a screw', otherSide: 'Other side of focus', preview: 'Live frame with donut fits, astigmatism centre, coma and tilt',
    coma: 'Coma (length of the flare)', centre: 'Astigmatism centre', tilt: 'Focal-plane tilt', constantAstig: 'Constant astigmatism (pinched mirror?)',
    assistant: 'Measurement assistant',
    primary: 'Primary', primaryHint: 'Push-pull pairs, drawn as they appear in the image. In = push screw in (loosen the pull screw first): the mirror moves forward there.',
    secondary: 'Secondary', secondaryHint: 'Push-pull screws around the centre screw. In = the secondary moves down there, towards the primary.',
    tilter: 'Camera tilter', tilterHint: 'In = the tilter pushes the camera away from the telescope there.',
    measuring: 'Measuring …', screwIn: '↻ in', screwOut: '↺ out',
    capture: 'Capture', defocus: 'Defocus ± mm', exposure: 'Exposure s', save: 'Save', optics: 'Optics',
    sources: { nina: 'N.I.N.A.', camera: 'camera driver', override: 'overridden', default: 'default – please set' },
    overrideTitle: 'Override optics values',
    overrideHint: 'Values come from N.I.N.A. (profile, camera driver). 0 = use the N.I.N.A. value. The reducer factor converts the system focal length of the profile back to the RC.',
    focalLength: 'RC focal length mm', fRatio: 'RC f-ratio', pixelSize: 'Pixel size µm', reducerFactor: 'Reducer factor',
    remeasure: 'Measure again', workflow: 'Workflow', wfAuto: 'Automatic (measure → adjust)', wfManual: 'Manual (I move the focuser)',
    measureProgress: 'Measuring progress', calibrated: 'Calibrated for one focus side', apply: 'Apply',
    phase: {
      measure: 'Phase 1: measuring {done}/{total}', measureSub: 'focuser alternates inside and outside focus – please do not touch the telescope',
      adjust: 'Phase 2: adjusting', adjustSub: 'focuser stays at {focus} – turn the screws as shown', refining: 'telescope calm: measuring the other focus side again',
      manual: 'Manual', manualSub: 'You drive the focuser yourself.',
    },
    stability: {
      stable: 'Telescope steady', disturbed: 'Telescope shaking – frame discarded', settling: 'Telescope shaking – waiting to settle ({n}/{m})',
      shift: 'star field shifted by {a}″', smear: 'stars smeared', reset: 'Movement detected – measurement restarted',
    },
    areas: { Fokus: 'Focus', Messung: 'Measurement', Belichtung: 'Exposure', Sternfeld: 'Star field', Seeing: 'Seeing', Optik: 'Optics' },
  },
  de: {
    title: 'RC-Kollimation', start: 'Start', stop: 'Stopp',
    notReachable: 'Das N.I.N.A.-Plugin „RC-Kollimation“ ist nicht erreichbar. Ist es installiert und seine HTTP-Schnittstelle aktiv (Standard-Port 1891)?',
    port: 'Plugin-Port', retry: 'Verbinden', error: 'Fehler', focus: 'Fokussierer', fromDonuts: 'aus Donutgröße', mode: 'Messung',
    modes: { both: 'beide Fokusseiten (am genauesten)', two: 'eine Seite, zwei Abstände', single: 'eine Seite, ein Abstand (Modellreferenz)', singleCal: 'eine Seite, ein Abstand (kalibriert)' },
    frames: 'Bilder', turned: 'Ich habe gedreht', otherSide: 'Andere Fokusseite', preview: 'Live-Bild mit Donut-Fits, Astigmatismus-Zentrum, Koma und Tilt',
    coma: 'Koma (Länge des Schweifs)', centre: 'Astigmatismus-Zentrum', tilt: 'Bildfeld-Tilt', constantAstig: 'Konstanter Astigmatismus (verspannter Spiegel?)',
    assistant: 'Mess-Assistent',
    primary: 'Hauptspiegel', primaryHint: 'Druck-/Zugschrauben-Paare, so gezeichnet, wie sie im Bild liegen. Rein = Druckschraube rein (Zugschraube vorher lösen): Der Spiegel geht dort nach vorn.',
    secondary: 'Fangspiegel', secondaryHint: 'Druck-/Zugschrauben um die Mittelschraube. Rein = der Fangspiegel geht dort nach unten, zum Hauptspiegel.',
    tilter: 'Kamera-Tilter', tilterHint: 'Rein = der Tilter drückt die Kamera dort vom Teleskop weg.',
    measuring: 'Misst …', screwIn: '↻ rein', screwOut: '↺ raus',
    capture: 'Aufnahme', defocus: 'Defokus ± mm', exposure: 'Belichtung s', save: 'Speichern', optics: 'Optik',
    sources: { nina: 'N.I.N.A.', camera: 'Kameratreiber', override: 'überschrieben', default: 'Standardwert – bitte setzen' },
    overrideTitle: 'Optik-Werte überschreiben',
    overrideHint: 'Die Werte kommen aus N.I.N.A. (Profil, Kameratreiber). 0 = N.I.N.A.-Wert verwenden. Der Reducer-Faktor rechnet die System-Brennweite des Profils auf das RC zurück.',
    focalLength: 'Brennweite RC mm', fRatio: 'Öffnungsverhältnis RC', pixelSize: 'Pixelgröße µm', reducerFactor: 'Reducer-Faktor',
    remeasure: 'Neu vermessen', workflow: 'Ablauf', wfAuto: 'Automatisch (Vermessen → Justieren)', wfManual: 'Manuell (ich fahre selbst)',
    measureProgress: 'Fortschritt beim Vermessen', calibrated: 'Für eine Fokusseite kalibriert', apply: 'Übernehmen',
    phase: {
      measure: 'Phase 1: Vermessen {done}/{total}', measureSub: 'Fokussierer fährt intra/extra – bitte nicht am Teleskop drehen',
      adjust: 'Phase 2: Justieren', adjustSub: 'Fokussierer bleibt bei {focus} – Schrauben nach Anzeige drehen', refining: 'Teleskop ruhig: andere Fokusseite wird nachgemessen',
      manual: 'Manuell', manualSub: 'Du fährst den Fokussierer selbst.',
    },
    stability: {
      stable: 'Teleskop ruhig', disturbed: 'Teleskop wackelt – Bild verworfen', settling: 'Teleskop wackelt – warte auf Ruhe ({n}/{m})',
      shift: 'Sternfeld um {a}″ versetzt', smear: 'Sterne verschmiert', reset: 'Bewegung erkannt – Messung neu gestartet',
    },
    areas: { Fokus: 'Fokus', Messung: 'Messung', Belichtung: 'Belichtung', Sternfeld: 'Sternfeld', Seeing: 'Seeing', Optik: 'Optik' },
  },
};

// placeholders as vue-i18n named parameters; `over` sets single parameters (a spread would lose the proxy)
const P = (over = {}) => new Proxy({}, { get: (_, k) => (k in over ? over[k] : `{${String(k)}}`) });
function tips(lang) {
  const T = ADVISOR_TEXTS[lang], out = {};
  const put = (id, v) => { const [a, b] = id.split('.'); (out[a] ??= {})[b] = v; };
  for (const [id, fn] of Object.entries(T)) {
    if (id.startsWith('label.')) continue;
    const src = fn.toString();
    if (src.includes('p.outwards')) put(id, { out: fn(P({ outwards: true })), in: fn(P({ outwards: false })) });
    else if (id === 'meas.single') put(id, { sysTol: fn(P()), sys: fn(P({ tol: '' })), plain: fn(P({ sys: '', tol: '' })) });
    else put(id, fn(P()));
  }
  return out;
}
for (const lang of ['en', 'de']) {
  const data = { ...UI[lang], tips: tips(lang) };
  writeFileSync(new URL(`../nina/touch-n-stars/locales/${lang}.rcCollimation.json`, import.meta.url), JSON.stringify(data, null, 2) + '\n');
}
console.log('written nina/touch-n-stars/locales/{en,de}.rcCollimation.json');
