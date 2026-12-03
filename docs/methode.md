# Methode und Validierung

[English](method.md) · **Deutsch**

Wie ein Ritchey-Chrétien (RC) aus defokussierten Sternen kollimiert wird, wie der Ablauf im Plugin aussieht und wie genau das ist. Alle Zahlen stammen aus der Simulation (`core/`, `experiments/`); an echten Daten ist die Methode noch nicht geprüft.

## Zusammenfassung

- **Was gemessen wird, aus vielen Donuts über das ganze Feld (intra- und/oder extrafokal):**
  - **Koma**, die überall im Feld gleich ist. Ein justierter RC ist aplanatisch und hat keine; stehen die Spiegel schief zueinander, entsteht sie. Sie zeigt sich als Lochversatz, der intra- und extrafokal in dieselbe Richtung zeigt.
  - **Wo der Astigmatismus zentriert ist.** Ein RC hat auch justiert Astigmatismus, der quadratisch zum Rand wächst. Eine Dejustage verschiebt das Muster: Eine Ecke wird schlechter, die Nullstelle teilt sich in zwei (binodal). Er zeigt sich als elliptischer Rand, dessen Ausrichtung sich zwischen intra- und extrafokal um 90° dreht. Seeing und Vignettierung drehen nicht mit.
  - **Bildfeld-Tilt T**: Die Donuts wachsen zu einer Feldseite hin.
- **Komafrei ist nicht justiert.** Kippt man den Fangspiegel um seinen komafreien Drehpunkt (rund 18 cm hinter ihm), bleibt das Feld komafrei, aber das Astigmatismus-Zentrum wandert um 4,9 mm pro mrad. Deshalb wird der Astigmatismus über das ganze Feld gemessen.
- **Welche Schraube was bewirkt** (Raytracer, 8″ f/8): Pro Grad Schraubendrehung erzeugen Haupt- und Fangspiegel etwa gleich viel Koma; das Astigmatismus-Zentrum verschiebt der Fangspiegel 3,5-mal stärker als der Hauptspiegel. Der Kamera-Tilter wirkt nur auf T. Der Solver nutzt das alles über die Jacobi-Matrix des Raytracers; die Faustregel „Fangspiegel für Koma, Hauptspiegel für Astigmatismus“ stimmt nur grob.
- **Genauigkeit:** 8″ f/8, APS-C, 2″ Seeing, beide Fokusseiten, eine Minute: Koma 0,39 µm, Astigmatismus-Zentrum 0,10 mm, T 0,22 mrad (Mediane). Die Toleranzen sind 2,75 µm, 2,08 mm und 2,97 mrad. Nach einer Korrektur steht das Teleskop bei 0,14, 0,05 und 0,08 der Toleranzen.
- **Ablauf:** wie im Newton-Schwesterprojekt. Phase 1 vermisst mit dem Fokussierer beide Fokusseiten und kalibriert die Referenz für eine Seite; Phase 2 lässt den Fokussierer stehen, während du drehst, und der Wackelschutz startet die Messung nach jeder Drehung neu. Er folgt einer driftenden Montierung (bis 0,86″/s, auch bei 5–8 s je Bild; Tabellen 7.4, 7.5).

## 1. Physik

### Raytracer und Design (`core/optics.js`)

Zwei Kegelschnitt-Spiegel `r² − 2Rz + (1+K)z² = 0`, eine Fangspiegelblende, ein Baffle-Rohr am Hauptspiegel, das Loch im Hauptspiegel, eine Spinne mit vier Streben, der Auszug, wahlweise ein idealer Bildfeldebner, der Sensor mit Kippung und Dezentrierung. Das RC-Design folgt aus Brennweite F, Brennweite des Hauptspiegels f₁ und Backfokus b:

| | RC 8″ f/8 | RC 10″ f/8 |
|---|---|---|
| D / F / f₁ / b (mm) | 203 / 1624 / 609 / 230 | 254 / 2032 / 762 / 250 |
| Vergrößerung m, Spiegelabstand d | 2,667, 380,2 mm | 2,667, 486,0 mm |
| R₁ / R₂ (mm) | 1218 / 732,2 | 1524 / 883,2 |
| K₁ / K₂ | −1,1693 / −6,6853 | −1,1597 / −6,6462 |
| Obstruktion (Blende) | 46 % | 45 % |
| Astigmatismus in der APS-C-Ecke (Rand-Harmonische, r = 14,1 mm) | 8,9 µm | 7,4 µm |
| Bildfeldwölbung, Defokus in der Ecke | −0,40 mm | −0,33 mm |

Das Design ist per Strahlverfolgung geprüft: Auf der Achse ist der Spot 0,05 µm rms, und das justierte System zeigt nirgends im Feld Koma.

### Messgrößen (`RCTelescope.truth()`)

Die Wahrheit wird geometrisch so berechnet, wie die Bildauswertung misst: Für ein Raster von Feldpunkten werden ein Strahlenring durch den Rand der Öffnung (der Donut-Rand) und ein Ring, der die Fangspiegelblende streift (das Loch), bei ±2 mm um den lokalen besten Fokus verfolgt.

- **Koma:** der Lochversatz gegen den Rand in der Feldmitte, der Anteil, der intra und extra gleich ist (mm auf dem Sensor).
- **Astigmatismus:** die m = 2-Harmonische des Randradius, `r(φ) = R + a₂ cos 2φ + b₂ sin 2φ`, der Anteil, der zwischen den Fokusseiten das Vorzeichen wechselt. Als komplexe Zahl A = a₂ + i b₂ über der Feldposition q = u + iv gilt `A(q) = α q² + β q + γ`. α (reell) ist der Astigmatismus des Designs, β der feldlineare Astigmatismus einer Dejustage, γ ein konstanter Astigmatismus. Das **Zentrum** −β/(2α) ist der Punkt, um den das Muster liegt; seine zwei Nullstellen liegen bei Zentrum ± √(Zentrum² − γ/α).
- **T:** Kippung der Fläche besten Fokus gegen den Sensor.

### Empfindlichkeiten (`experiments/sensitivity.mjs`)

8″ f/8, APS-C (6248 × 4176 × 3,76 µm). Pro 1 mrad Kippung:

| | Koma [µm] | Zentrum [mm] | T [mrad] | Koma / Tol | Zentrum / Tol | T / Tol |
|---|---|---|---|---|---|---|
| Hauptspiegel (um seine Zelle, 25 mm hinter dem Scheitel) | 27,3 | 1,96 | 0,07 | 9,9 | 0,94 | 0,02 |
| Fangspiegel (um die Mittelschraube, 20 mm dahinter) | 7,5 | 1,89 | 1,51 | 2,7 | 0,91 | 0,51 |
| Kamera / Tilter | 0 | 0 | 1,00 | 0 | 0 | 0,34 |

Pro 10° an einer Schraube (Hauptspiegel: Paare auf r = 80 mm, 0,8 mm Steigung; Fangspiegel: r = 14 mm, 0,5 mm Steigung; 1 mrad = 36° am Hauptspiegel, 10° am Fangspiegel):

| eine Schraube um 10° | Koma [µm] | Zentrum [mm] | T [mrad] |
|---|---|---|---|
| Hauptspiegel A | 5,0 | 0,36 | 0,01 |
| Fangspiegel 1 | 5,0 | 1,25 | 1,00 |

- **Komafreier Drehpunkt:** Eine Kippung des Fangspiegels um einen Punkt 182 mm hinter seinem Scheitel erzeugt keine Koma. Das Astigmatismus-Zentrum ohne Koma zu verschieben, braucht beide Spiegel: Hauptspiegel 1 mrad plus Fangspiegel 3,6 mrad (etwa 36° + 37° Schraubendrehung) verschieben das Zentrum um 4,9 mm (2,4 Toleranzen) und T um 5,4 mrad.
- **Trennung:** Das 6 × 6-System (Koma, Zentrum, T gegen Haupt-, Fangspiegel, Kamera) ist gut konditioniert. Eine Toleranz jeder Messgröße allein zu korrigieren, braucht (Haupt / Fang / Kamera, mrad): Koma −0,14 / −0,15 / +0,21, Zentrum 0,42 / 1,54 / −2,29, T 0 / 0 / 2,97. Der Kamera-Anteil hält T fest, während sich der Fangspiegel bewegt.
- **Falsches Modell:** Die Jacobi-Matrix des Solvers kommt aus dem Modell; weicht das echte Teleskop ab, bleibt nach einer Justierrunde ein Rest. Rest pro Runde (größter Eigenwert von I − J_Modell⁻¹ J_echt): Drehpunkte 15 mm falsch 5 %, Backfokus 30 mm falsch 4 %, Hauptspiegel-Brennweite 3 % falsch 6 %, Spiegelabstand 2 mm falsch 2 %, Konuskonstanten 5 % falsch 3 %. Die genauen RC-Daten sind also unkritisch.

### Toleranzen

Ausgelegt für 2″ Seeing: Eine Aberration darf einen Stern um höchstens ⅓ der FWHM verbreitern (Unschärfe b = 5,2 µm bei 1624 mm).

| | Definition | RC 8″ f/8 | RC 10″ f/8 |
|---|---|---|---|
| Koma | tangentiale Länge 3 C_s ≤ b (Lochversatz 2(1−ε²) C_s) | 2,75 µm (0,67″) | 3,50 µm (0,67″) |
| Astigmatismus-Zentrum | zusätzlicher Astigmatismus in der schlechtesten Ecke 2α·\|Zentrum\|·r ≤ b/2 | 2,08 mm | 3,15 mm |
| Bildfeld-Tilt | Defokus in der Ecke T·r/N ≤ b | 2,97 mrad | 3,72 mrad |

Die Toleranzen hängen vom Sensor ab: Bei einem kleineren Sensor dürfen Zentrum und T weiter daneben liegen (r ist kleiner).

## 2. Messung pro Donut (`core/analysis.js`)

Die Donut-Auswertung des Newton-Projekts, mit einer Änderung:

1. **Außenrand:** Fourier-Randmodell `r(φ) = R + a₂cos2φ + b₂sin2φ` **von Anfang an**. Ein RC hat in den Feldecken ein Pixel und mehr Rand-Elliptizität. Ein Kreis hielte die Enden der kleinen Achse für „vignettiert“ und schnitte sie weg; der in den Ecken gemessene Astigmatismus kam dann nur auf 40 % der Wahrheit.
2. **Vignettierung:** Beschnittene Randpunkte liegen innerhalb des wahren Randes und werden wie bisher iterativ entfernt.
3. **Loch (Schatten der Blende):** robuster Kreisfit.
4. **Ergebnis pro Donut:** Position q, Radius R, Lochversatz h, Rand-Elliptizität e₂ = (a₂, b₂) und ihr Fehler.

## 3. Feldmodelle und Messmodi (`core/fieldfit.js`, `core/session.js`)

**Lochversatz:** `h = σ·(R/a)·(G q + g₀) + k q + c₀`, σ = ±1 für extra/intra. c₀ ist die feldkonstante Koma, der σ-ungerade Teil die Parallaxe des Blendenschattens (G ≈ −0,23 beim 8″), k eine radiale Koma (null bei einem aplanatischen RC; ein Ebner im falschen Abstand zeigt sich hier). Bildmessung und Geometrie stimmen bis auf den Faktor 0,965 überein (`COMA_CAL`, Rest 0,27 µm über 24 zufällige Dejustagen).

**Astigmatismus:** `e₂ = σ·(α q² + β q + γ) + δ + ε q² + η q`.
- Der σ-ungerade Teil ist der Astigmatismus.
- Der σ-gerade Teil (δ: Nachführfehler, Wind; ε q² + η q: Vignettierung) dreht nicht mit der Fokusseite. Die Vignettierung durch das Baffle-Rohr staucht die Donuts am Feldrand radial; was die robuste Randanpassung von der beschnittenen Sehne übrig lässt, ist in den Ecken bis zur Hälfte des Astigmatismus-Signals. Ohne die σ-geraden Terme kam α 8 % zu groß und das Zentrum 8 % zu klein heraus, mit ihnen liegen beide innerhalb 5 % und 2 %.
- Von einer Seite allein lassen sich σ-ungerade und σ-gerade Anteile nicht trennen. Der einseitige Fit nimmt deshalb α und das Vignettierungsmuster aus der Kalibrierung in Phase 1 (gleiche Seite und gleicher Abstand), sonst α aus dem Modell und einen zusätzlichen systematischen Fehler von 0,35 mm.

**Donut-Größe:** `σ·R·2N = Fokus_Bild + s·q + κ·|q|²`, T = −s, κ = Bildfeldwölbung, jedes Bild mit eigenem Fokusversatz (wie im Newton-Projekt).

**Messmodi** (erkennt die Auswertung selbst):

| Modus | Bilder | Koma | Astigmatismus-Zentrum | T |
|---|---|---|---|---|
| `both` | beide Fokusseiten | direkt | direkt, Vignettierung getrennt | direkt |
| `two` | eine Seite, zwei Abstände | Parallaxe skaliert mit R, Koma nicht | α aus dem Modell | systematischer Fehler |
| `single` | eine Seite, ein Abstand | braucht die Schattenreferenz (Modell oder Kalibrierung) | α und Vignettierung aus der Kalibrierung | systematischer Fehler |

Fehlerbalken: Das bodennahe Seeing ist für alle Sterne eines Bildes gleich, also bewegen sich die Lochversätze aller Donuts gemeinsam; der Koma-Fehler fällt mit der Zahl der Bilder, nicht der Donuts. Der Fit-Fehler sieht das nicht (Fit 0,09 µm, echt 0,28 µm). Systematische Anteile werden quadratisch addiert: Koma 0,2 µm (`COMA_SYS`; zwei Abstände 0,6 µm), eine Seite T 0,4 mrad und Zentrum 0,35 mm (kalibriert 0,2 mm). Damit passen die angezeigten zu den echten Fehlern.

## 4. Von den Messgrößen zu den Schrauben (`core/solver.js`)

- **Modell:** linear in sechs Stellgrößen (2 × Hauptspiegel, 2 × Fangspiegel, 2 × Kamera-Tilt). Die Jacobi-Matrix wird numerisch aus dem Raytracer berechnet und braucht nur die Teleskopdaten.
- **Ziele:**
  - „Spiegel und Tilter“ (Standard): Koma, Astigmatismus-Zentrum und T auf null.
  - „Nur Spiegel“ (ohne Tilter): Die Spiegel nehmen T nur so weit heraus, wie Koma und Zentrum es erlauben (T mit seiner Toleranz gewichtet). In der Simulation bleibt T bei etwa 0,8 seiner Toleranz.
- **Schraubenlage so, wie sie im Bild erscheint.** Kameradrehung und Bildorientierung sind von Teleskop zu Teleskop verschieden. Deshalb gibt man den Winkel von Schraube A im Bild an (0° = oben, im Uhrzeigersinn) und ob B und C im oder gegen den Uhrzeigersinn folgen. **Handtest:** Im intrafokalen Bild eine Hand an einer Schraube vor die Öffnung halten; der Schatten im Donut erscheint in Richtung dieser Schraube (extrafokal auf der Gegenseite). Ein gespiegeltes Bild ist mit denselben zwei Einstellungen erfasst.
- **Drehrichtung:** positiv = Druckschraube rein. Der Hauptspiegel geht an der Schraube dann zum Fangspiegel, der Fangspiegel zum Hauptspiegel, der Tilter drückt die Kamera vom Teleskop weg. Die Drehungen sind summenfrei, der Fokus bleibt.
- **Unsicherheit:** Jede Schraube bekommt ±Grad aus der Kovarianz; eine Drehung innerhalb ihres eigenen Fehlers erscheint als „≈ 0°“.

## 5. Ablauf im Plugin

Aus dem Newton-Projekt übernommen (`core/workflow.js`, `core/stability.js`):

- **Phase 1** (Vermessen): Der Fokussierer fährt abwechselnd auf +d und −d, bis Koma, Zentrum und T auf ein Viertel ihrer Toleranz bekannt sind (mindestens 4, höchstens 12 Bilder pro Seite, aber nie mehr, als das Messfenster fasst: 20 Bilder, also 10 pro Seite). Nebenbei wird die Referenz für eine Seite kalibriert (Schatten, Astigmatismus-Stärke, Vignettierung).
  - Sie endet immer: Nach 48 Bildern, verworfene und unbrauchbare eingeschlossen, geht es mit dem weiter, was gemessen ist. Gibt es bis dahin keine Messung von beiden Seiten, stoppt der Lauf, der Fokussierer fährt in den Fokus zurück, und das Plugin nennt den Grund (zu wenige auswertbare Donuts, oder das Sternfeld stand nicht ruhig). Vorher war die Obergrenze von 12 pro Seite mit einem 20-Bilder-Fenster nicht erreichbar, und für verworfene Bilder gab es gar keine Grenze: Bei 3,5″ Seeing, 0,5-s-Belichtungen und nur 12 Sternen, oder wenn in jedem Bild gerüttelt wurde, war Phase 1 nach 120 Bildern nicht zu Ende (3 bzw. 2 Läufe; `focuser_moves.mjs`).
- **Phase 2** (Justieren): Der Fokussierer bleibt auf der Startseite, während du drehst; sobald das Teleskop 3 Bilder lang ruhig war, kommt die andere Seite wieder dazu.
  - Sind beide Seiten vollständig (je 10 Bilder), ruht der Fokussierer auf der Startseite. Die Bilder der anderen Seite bleiben so lange erhalten; alle 30 Bilder in Ruhe wird sie in einem Zug neu gemessen, denn eine sehr langsame Schraubendrehung sieht der Wackelschutz nicht. Vorher wechselte der Fokussierer bei fast jedem Bild die Seite. Simulation, 4 Läufe zu je 100 Bildern ohne Berührung (`focuser_moves.mjs`): 95 → 13 Fokussierer-Fahrten, Koma im Mittel 0,10–0,17 → 0,12–0,16 Toleranzen daneben, Zentrum 0,05–0,11 → 0,06–0,15, T 0,08–0,14 → 0,09–0,14.
  - Nach einer Ruhe sind die Referenzen der anderen Seite bis zu 30 Bilder alt (die der Startseite nach einer Erneuerung 10 Bilder). Sie werden entlang des Weges verglichen, den das Feld inzwischen von Bild zu Bild gemessen zurückgelegt hat, nicht entlang der jetzigen Geschwindigkeit mal Zeit, und sie lehren die Geschwindigkeit nicht; eine Fokusposition gilt nach 6 Bildern als verlassen. Synthetisch (`rest_references.mjs`, 3,5, 5 und 8 s je Bild): Die erste Fassung vergaß diese Referenzen einfach. Bei periodischem Fehler ±20″/288 s und 8 s je Bild gab das 1,9 falsche Neustarts je 220 Bilder, jetzt 0,23 (vor der Ruhe 0,05). Von 100 Drehungen des Fangspiegels um 1° (10″) zu einem zufälligen Zeitpunkt wurden 82–92 bemerkt, jetzt 94–97, vor der Ruhe 100. Hauptspiegel 1° (7,8″): 69–81 → 76–92 (vorher 87–93), weil der Sprung dicht an der Schwelle von 6″ liegt. Die drei verpassten Drehungen des Fangspiegels, die nachverfolgt wurden, fielen in die Bilder, in denen der Fokussierer für eine Erneuerung auf der anderen Seite steht; ohne Ruhe ändert sich nichts (`drift_stability.mjs` und `turned_button.mjs` identisch).
  - Nach einem Wackeln ohne Feldsprung wird die andere Seite neu gemessen, sobald das Teleskop ruhig ist. Eine Drehung am Tilter verschiebt das Sternfeld nicht, das Fenster startet dann nicht von selbst neu; ohne diese Regel könnten Bilder von vor der Drehung bis zu 30 Bilder Ruhe lang im Fenster bleiben. Wird nach einer Tilter-Drehung von 60° (1,74 mrad, 0,58 Toleranzen) „Ich habe gedreht“ nicht gedrückt, liegt T in den Bildern 3–10 nach der Drehung im Mittel 0,28–0,58 Toleranzen daneben und in den Bildern 20–30 noch 0,04–0,22 (3 Läufe; vorher 0,23–0,52 und 0,07–0,16).
  - Eine Tilter-Drehung, die nichts erschüttert, zeigt sich erst, wenn die Bilder ersetzt sind: auf der Startseite nach etwa 10 Bildern, auf der anderen Seite spätestens mit der nächsten Erneuerung. Nach dem Tilter also „Ich habe gedreht“ drücken.
- **Wackelschutz:** Bilder, während das Teleskop noch schwingt, werden verworfen; ein Feldsprung nach einer Drehung startet das Messfenster neu. Die Regel ist dieselbe wie im Newton-Projekt (Methode dort, Abschnitt Wackelschutz); hier die RC-Zahlen.
  - Jedes Bild wird mit dem letzten Bild derselben Fokusposition verglichen: Versatz, auf den sich die meisten Sternpaare der 25 hellsten Donuts einigen. „Ruhig“ heißt höchstens 3″ neben der Stelle, an der das Feld jetzt sein sollte, plus 0,5″ je Bild Alter der Referenz. Nach einer Störung und 2 ruhigen Bildern startet das Fenster neu, wenn das Feld mehr als 6″ neben der Lage vor der Störung steht.
  - **Feldversatz je Grad Schraube** (Raytracer, `experiments/screw_shift.mjs`; das ganze Feld verschiebt sich gleich):

    | | Hauptspiegel | Fangspiegel | Tilter |
    |---|---|---|---|
    | RC 8″ f/8: Feldversatz je Grad | 7,8″ | 10,0″ | 0 |
    | Koma je Grad (Toleranzen) | 0,18 | 0,18 | 0 |
    | Zentrum / T je Grad (Toleranzen) | 0,02 / 0 | 0,06 / 0,03 | 0 / 0,01 |
    | RC 10″ f/8: Feldversatz je Grad | 6,2″ | 8,5″ | 0 |

    Die Sprungschwelle von 6″ entspricht 0,8° am Haupt- bzw. 0,6° am Fangspiegel, also 0,14 bzw. 0,11 Toleranzen Koma. Kleinere Drehungen bleiben unbemerkt und ändern die Justage kaum. Die Schwellen aus dem Newton-Projekt passen damit auch für das RC.
  - **Tilter:** Er kippt die Kamera um die Sensormitte und verschiebt das Feld nicht. Eine Tilter-Drehung startet das Fenster deshalb nie neu, mit und ohne Driftverfolgung. Sie ändert aber auch wenig: 1° sind 0,01 Toleranzen T, merklich wird es erst ab etwa 25°. Das Fenster (20 Bilder) mischt danach bis zu etwa 70 s lang alten und neuen Tilt. Abhilfe: nach dem Tilter „Ich habe gedreht“ drücken (siehe unten).
  - **Drift:** Eine ungeführte Montierung, eine ungenaue Polausrichtung oder der periodische Fehler (PE) des Antriebs verschiebt das Feld langsam. Die Geschwindigkeit (″/s) ist der Median der letzten 5 Verschiebungen unverschmierter Bilder, jeweils geteilt durch die Zeit seit dem Vergleichsbild; jeder Vergleich zieht die seit dem Vergleichsbild erwartete Drift ab. Dafür bekommt jedes Bild seine Aufnahmezeit mit (Plugin: Stoppuhr vor der Aufnahme; ohne Zeit gelten 3,5 s je Bild). Als Drift gelten höchstens 0,86″/s; nach den ersten 5 Schätzungen darf sie sich nur so schnell ändern, wie das Feld mit 0,0245″/s² beschleunigt. Eine Montierung bleibt darunter (PE ±20″ über 288 s: 0,0095″/s²), eine zügig gedrehte Schraube nicht.
  - **„Ich habe gedreht“:** Der Knopf im Panel (und `POST /api/rc-collimation/reset`, der Knopf in Touch 'N' Stars) startet ein neues Messfenster und vergisst alle Referenzen, wie nach einem erkannten Sprung. Die gelernte Drift bleibt als Startwert der Vorhersage, denn die Montierung driftet weiter; aus den nächsten drei Bildern wird sie ohne Beschleunigungsgrenze neu gelernt. Bis dahin gilt auch ein Versatz als ruhig, der zu gar keiner Drift passt, denn die behaltene Drift kann falsch sein (eine langsame Drehung, die als Drift gelernt wurde, oder ein periodischer Fehler, der inzwischen weitergelaufen ist). Start vergisst alles. Die Regel ist dieselbe wie im Newton-Projekt. Beim RC braucht man den Knopf vor allem nach dem Tilter, den der Wackelschutz nicht sehen kann, und nach sehr langsamem Drehen an den Spiegeln.
    - Test (`experiments/turned_button.mjs`, synthetische Sternpositionen wie in 7.4, 10 Läufe, automatischer und manueller Ablauf; verworfene Bilder in den 60 s nach dem Druck). „Neustart“ ist der Knopf, „vergessen“ ein Druck, der auch die Drift vergisst, „behalten“ einer, der die Drift behält, ohne sie neu zu lernen:

      | | 3,5 s je Bild | 5 s | 8 s |
      |---|---|---|---|
      | Drift 0,5–0,75″/s, dann Fang 1°, Haupt 1° oder Tilter 1°: Neustart / vergessen | 0 / bis 19 % | 0 / bis 26 % | 0 / bis 38 % |
      | ohne Drift, Haupt 5° in 60 s oder Fang 3° in 40 s: Neustart / behalten | 0 / bis 14 % | 0 / bis 33 % | 0 / bis 36 % |
      | Drift 0,5″/s oder PE ±20″/288 s, Haupt 5° in 60 s: Neustart / vergessen / behalten | 0–13 / 0–13 / 1–5 % | 7–25 / 7–25 / 3–33 % | 0–38 / 36–38 / 0–75 % |
      | PE ±20″/288 s, Fang 1°, 8 s je Bild: Neustart / vergessen / behalten | | | 0–9 / 0–9 / 5–71 % |

    - Der Neustart ist in jeder Zeile mindestens so gut wie das Vergessen. Nach einer langsamen Hauptspiegeldrehung mit Drift oder PE ist „behalten“ bei 3,5 und 5 s je Bild manchmal etwas besser (5 statt 9–13 %, 3 statt 7 %); dafür kostet „behalten“ ohne Drift bis 33 % und bei 8 s mit PE bis 75 %. Nach einer langsamen Drehung bei Drift und 8 s je Bild gibt es im manuellen Ablauf 0,2 unnötige Neustarts je Lauf (vergessen: 0,1, behalten: 0,3).
    - Für den Wackelschutz ist eine Tilter-Drehung ein kurzes Wackeln ohne Feldversatz. Nach dem Knopfdruck sind die Zahlen deshalb dieselben wie nach 1° am Fangspiegel; ohne Knopfdruck startet das Fenster gar nicht neu.
    - Ohne Knopfdruck ändert sich nichts: `drift_stability.mjs` gibt bei 3,5, 5 und 8 s je Bild dieselben Entscheidungen wie vorher (Tabelle 7.4).
  - **Verschmieren** wird über die gemeinsame Richtung der Kantenverbreiterung gemessen (`stats.edgeSmear`). Eine gleichmäßige Drift verschmiert die RC-Donuts kaum (gerenderte Bilder, Binning 2, 2″ Seeing, 3 mm Defokus: in Ruhe im Median 0,16 px, bei 1″/s Drift 0,20 px, bei 2″/s 0,49 px; Schwelle 0,3 px über der eigenen Grundlinie). Bei 0,5–0,75″/s Drift wird deshalb kein Bild wegen Verschmierung verworfen.
- **Fokusseite aus dem Bild** (ohne Fokussierer): Die Schattenparallaxe G dreht mit der Fokusseite, eine feldlineare Koma nicht. Beim RC, der keine feldlineare Koma hat, klappt das bei jedem Defokus, ohne den Vergleich auf ähnlich große Donuts zu beschränken. Simulator (`experiments/focus_side.mjs`, 2 Seeds, 3 Referenzbilder bei +3 mm, dann Einzelbilder bei ±1,5…5 mm):

  | | richtig | unentschieden | falsch | vertauschte Seiten erkannt |
  |---|---|---|---|---|
  | RC 8″ f/8 | 20 / 20 | 0 | 0 | 4 / 4 |
  | RC 8″ f/8 mit Ebner | 18 / 20 | 2 | 0 | 4 / 4 |
  | RC 10″ f/8 | 17 / 20 | 3 | 0 | 4 / 4 |

  Unentschiedene Bilder (nur bei ±1,5 mm, kleine Donuts) werden übersprungen, nie der falschen Seite zugeordnet.

## 6. Simulator (`core/optics.js`, `core/render.js`, `core/turbulence.js`)

- RC-Raytracer wie oben. Baffle-Rohr am Hauptspiegel 52/56 mm, 120 mm lang (8″): In der APS-C-Ecke kostet es 10 % Licht und beschneidet den Außenrand der Donuts.
- **Idealer Bildfeldebner:** fokussiert jeden Feldpunkt des justierten Systems auf die Designebene (nimmt die Bildfeldwölbung weg; Astigmatismus und alle Justierfehler bleiben). Echte Ebner und Reducer ändern auch den Astigmatismus; das Plugin misst α selbst und zeigt das Verhältnis zum Modell.
- Seeing, Kamera und Sternfeld wie im Newton-Projekt (von-Kármán-Phasenschirme mit Subharmonischen, Feinschirme, Szintillation, Montierungszittern, Anfassen des Teleskops; Photonen- und Ausleserauschen, 16 bit).
- Die Dejustagen in den Experimenten enthalten feste Fehler, die das Modell nicht kennt: Fangspiegel-Dezentrierung bis 0,3 mm (Spinne), Sensor-Dezentrierung bis 0,5 mm.

## 7. Ergebnisse (8″ f/8, APS-C, 2″ Seeing)

Zufällige Dejustage bis 0,25 mrad am Hauptspiegel, 0,8 mrad am Fangspiegel und 1,5 mrad an der Kamera, dazu die festen Fehler von oben. Die Messzeit enthält 1,5 s pro Bild für Download und Fokussierer. Werte sind Median / 90-%-Quantil des Messfehlers. Koma als Lochversatz in µm (Toleranz 2,75 µm), Zentrum in mm (2,08 mm), T in mrad (2,97 mrad). „Danach“ = Zustand nach einer Korrektur, in Toleranzen (Median).

### 7.1 Bedingungen (`budget_mc.mjs`, beide Seiten, 60 s, je 6 Läufe)

| Bedingung | Koma [µm] | Zentrum [mm] | T [mrad] | danach: Koma / Zentrum / T |
|---|---|---|---|---|
| ±2,5 mm, 2 s, Wind 3 m/s (Radius 21 px) | 0,39 / 0,53 | 0,10 / 0,19 | 0,22 / 0,43 | 0,14 / 0,05 / 0,08 |
| ±2,0 mm (Radius 17 px) | 0,42 / 0,67 | 0,12 / 0,29 | 0,20 / 0,34 | 0,16 / 0,06 / 0,07 |
| ±3,5 mm (Radius 30 px) | 0,40 / 0,51 | 0,10 / 0,19 | 0,21 / 0,48 | 0,15 / 0,05 / 0,07 |
| 1-s-Belichtungen | 0,41 / 0,86 | 0,13 / 0,15 | 0,30 / 0,47 | 0,15 / 0,06 / 0,10 |
| 4-s-Belichtungen | 0,25 / 0,56 | 0,08 / 0,29 | 0,35 / 0,40 | 0,09 / 0,04 / 0,12 |
| windstill (0,7 m/s) | 0,30 / 0,59 | 0,15 / 0,22 | 0,23 / 0,28 | 0,11 / 0,07 / 0,08 |
| windstill und Tubusseeing | 0,50 / 0,71 | 0,11 / 0,22 | 0,25 / 0,27 | 0,18 / 0,05 / 0,08 |
| 3,5″ Seeing, Wind 5 m/s | 0,71 / 1,04 | 0,20 / 0,21 | 0,31 / 0,46 | 0,26 / 0,09 / 0,10 |
| mit Bildfeldebner | 0,36 / 0,59 | 0,10 / 0,19 | 0,15 / 0,39 | 0,13 / 0,05 / 0,05 |
| RC 10″ f/8, ±3 mm (Tol. 3,50 µm / 3,15 mm / 3,72 mrad) | 0,31 / 0,59 | 0,06 / 0,07 | 0,15 / 0,32 | 0,09 / 0,02 / 0,04 |
| kleiner Sensor 11,3 × 11,3 mm | 0,30 / 0,40 | 0,11 / 0,17 | 0,16 / 0,28 | 0,11 / 0,03 / 0,03 |
| Vollformat, Bin 3, ±3 mm (Tol. Zentrum 1,35 mm, T 1,94 mrad) | 0,52 / 1,01 | 0,63 / 1,09 | 0,65 / 0,83 | 0,19 / 0,46 / 0,34 |
| Ziel „Nur Spiegel“ | (wie erste Zeile) | | | 0,14 / 0,05 / 0,78 |
| Modell falsch: Drehpunkte +15 mm, b +30 mm, f₁ −3 % | (wie erste Zeile) | | | 0,47 / 0,04 / 0,06 |

- Mit beiden Seiten liegen die Fehler 5–20× unter den Toleranzen, auch bei Windstille, mit Tubusseeing und bei schlechtem Seeing.
- Länger messen hilft: erste Zeile bei 30 / 60 / 120 s: Koma 0,42 / 0,39 / 0,34 µm, Zentrum 0,11 / 0,10 / 0,11 mm, T 0,28 / 0,22 / 0,17 mrad.
- **Vollformat** an einem 8″-RC ist an der Grenze: Jenseits des Designfelds beschneidet das Baffle-Rohr die Eck-Donuts stark, und der Fehler des Zentrums wächst auf etwa die Hälfte seiner (engeren) Toleranz. Die Korrektur landet trotzdem in der Toleranz.
- **Falsches Modell:** Die erste Korrektur lässt etwa eine halbe Toleranz Koma übrig (Start bei 5 Toleranzen, Rest pro Runde etwa 10 %); eine zweite Runde nimmt sie weg.

### 7.2 Messplan (`budget_mc.mjs plan=…`, 60 s, je 6 Läufe, ohne Kalibrierung)

| Messplan | Koma [µm] | Zentrum [mm] | T [mrad] |
|---|---|---|---|
| beide Seiten (±2,5 mm) | 0,39 / 0,53 | 0,10 / 0,19 | 0,22 / 0,43 |
| eine Seite, zwei Abstände (+2,0 / +3,5 mm) | 1,15 / 2,25 | 0,26 / 0,43 | 0,76 / 0,95 |
| eine Seite, ein Abstand (+2,5 mm) | 0,52 / 0,58 | 0,33 / 0,55 | 0,64 / 1,06 |
| eine Seite, ein Abstand (−2,5 mm) | 0,50 / 0,68 | 0,25 / 0,81 | 0,58 / 0,77 |
| eine Seite, +2,5 mm, Fangspiegel-Dezentrierung 0 / 0,6 mm | 0,52 / 0,66, 0,42 / 0,56 | 0,25 / 0,52, 0,34 / 0,59 | 0,72 / 1,15, 0,68 / 1,09 |

- Eine Seite ist 2–3× ungenauer als beide Seiten, aber noch deutlich innerhalb der Toleranzen. Anders als beim Newton spielt die Schattenreferenz für die Koma kaum eine Rolle: Eine unbekannte Fangspiegel-Dezentrierung von 0,6 mm zeigt sich nicht.
- Zwei Abstände auf einer Seite sind für die Koma schlechter (Parallaxe und Koma über die Donutgröße zu trennen, rauscht); ein Abstand mit Modellreferenz ist besser.

### 7.3 Automatischer Ablauf (`two_phase.mjs`, je 12 Läufe, RMS-Fehler)

Pro Lauf: Phase 1 bis zum Genauigkeitsziel, dann „Empfehlung drehen“ mit ±20 % Handfehler (Wackeln und Feldsprung), danach 3 ruhige Bilder auf einer Seite (was du live beim Drehen siehst), dann 4 Bilder auf der anderen Seite.

| | Modell exakt | Drehpunkte im Modell 15 mm falsch |
|---|---|---|
| Start (Median, in Toleranzen): Koma / Zentrum / T | 2,6 / 0,5 / 0,7 | 2,6 / 0,5 / 0,7 |
| Phase 1, Bilder bis zum Ende (Median) | 8 | 8 |
| Phase 1: Koma / Zentrum / T | 0,62 µm / 0,30 mm / 0,39 mrad | 0,61 µm / 0,24 mm / 0,53 mrad |
| eine Seite, 3 Bilder, kalibriert: Koma / Zentrum | 0,89 µm / 0,68 mm | 1,04 µm / 0,58 mm |
| eine Seite, 3 Bilder, nur Modellreferenz: Koma / Zentrum | 1,13 µm / 0,66 mm | 1,16 µm / 0,60 mm |
| nach dem Nachmessen der anderen Seite: Koma / Zentrum / T | 0,56 µm / 0,21 mm / 0,34 mrad | 0,54 µm / 0,19 mm / 0,34 mrad |
| nach einer Drehung (Median, Toleranzen): Koma / Zentrum / T | 0,85 / 0,17 / 0,18 | 0,9 / 0,13 / 0,19 |
| in allen Toleranzen nach einer Drehung | 9 von 12 | 9 von 12 |
| Drehung erkannt, Messung neu gestartet | 11 von 12 | 12 von 12 |

- Phase 1 braucht nur das Minimum von 4 Bildern pro Seite: Die Toleranzen eines f/8-RC sind großzügig im Vergleich zu den Messfehlern.
- Mit nur 3 Bildern auf einer Seite bringt die kalibrierte Referenz wenig; die einseitigen Werte liegen bei etwa einem Drittel der Toleranzen, genug als Live-Rückmeldung beim Drehen. Die Kalibrierung lohnt sich bei längeren einseitigen Fenstern (offline: Zentrum 0,12 mm statt 0,4–0,5 mm unkalibriert).
- Nach einer Drehung mit 20 % Handfehler sind etwa drei Viertel der Läufe in allen Toleranzen; die Koma, die bei 2–3 Toleranzen startet, braucht manchmal eine zweite Runde.
- Wackelschutz: Jede Drehung kostete 3 Bilder (Median).

### 7.4 Wackelschutz mit Drift, synthetisch (`drift_stability.mjs`, Binning 2, je 10 Läufe à 10 min)

Ohne Rendern, nur `core/stability.js`: Sternpositionen mit 0,5″ Seeing-Zittern je Bild, Verschmieren wie in gerenderten RC-Bildern gemessen (Abschnitt 5). Links ohne Driftverfolgung (0.1.0), rechts die neue Regel. „Erkannt“ heißt: Neustart während der Drehung oder in den 8 Bildern danach. Automatischer Ablauf, wenn nicht anders angegeben.

| | 3,5 s je Bild | 5 s je Bild | 8 s je Bild |
|---|---|---|---|
| Drift 0,5″/s: verworfen | 68 → 1 % | 98 → 3 % | 97 → 4 % |
| Drift 0,75″/s: verworfen | 99 → 2 % | 98 → 3 % | 97 → 4 % |
| PE ±20″/288 s (+0,1″/s): verworfen | 20 → 1 % | 45 → 3 % | 72 → 16 % |
| PE ±20″/200 s: verworfen | 48 → 2 % | 68 → 10 % | 81 → 80 % |
| PE ±10″/120 s: verworfen | 33 → 3 % | 60 → 30 % | 73 → 80 % |
| PE ±20″/120 s: verworfen | 75 → 76 % | 82 → 84 % | 95 → 90 % |
| Drift 0,5″/s + Haupt 1° (7,8″): erkannt | 8 → 6 von 10 | 0 → 7 | 0 → 9 |
| Drift 0,5″/s + Fang 1° (10″): erkannt | 8 → 10 | 0 → 10 | 0 → 10 |
| Fang 3° gleichmäßig in 40 s: erkannt | 10 → 5 | 10 → 10 | 10 → 10 |
| Haupt 5° gleichmäßig in 60 s: erkannt | 10 → 0 | 10 → 6 | 10 → 10 |
| PE ±20″/288 s + Haupt 5° in 60 s: verworfen, erkannt | 27 → 6 %, 10 → 0 | 51 → 19 %, 0 → 7 | 75 → 41 %, 8 → 0 |
| dasselbe, manuell | 8 → 2 %, 10 → 1 | 21 → 5 %, 10 → 4 | 55 → 18 %, 0 → 10 |

- **Drift und langsamer PE** werden bei jedem Bildtakt verfolgt. Vorher verwarf der Vergleich mit der alten Feldlage ab etwa 0,3–0,5″/s fast alle Bilder, und eine Drehung fiel dann nicht mehr als Sprung auf.
- **Gleichmäßig gedrehte Schraube ohne Wackeln:** Die Driftverfolgung hält sie für Drift. Am Hauptspiegel verschieben 5° in 60 s das Feld im Mittel um 0,65″/s und beschleunigen es mit bis zu 0,065″/s²; die Beschleunigungsgrenze (0,0245″/s²) fängt das bei 3,5 s je Bild nicht. In gerenderten Bildern mit der Hand am Tubus wackelt das Teleskop dabei, und die Drehung wird erkannt (Tabelle 7.5).
  - Eine strengere Grenze hilft hier nur synthetisch: Bei 0,016 bzw. 0,012″/s² (0,2 bzw. 0,15″ je Bild² bei 3,5 s) werden 8 bzw. 10 von 10 erkannt. Dafür verwirft sie bei PE ±10″/120 s 14 bzw. 27 % statt 2,5 % und bei ±20″/200 s 3 bzw. 18 % statt 2 %.
- **Schneller PE bei langem Takt** (8 s, ±20″/200 s und ±10″/120 s) wird wie im Newton-Projekt nicht verfolgt: Der Median der letzten 5 Proben hinkt zu weit hinterher. ±20″ in 120 s liegt schon bei 3,5 s über der Beschleunigungsgrenze.
- **PE und langsame Drehung bei 8 s:** Im automatischen Ablauf wird die Drehung nicht rechtzeitig erkannt (0 von 10, wie im Newton-Projekt), im manuellen 10 von 10.

### 7.5 Wackelschutz im Stresstest (`stability_stress.mjs`, gerenderte Bilder, Binning 2, 3,5 s je Bild)

Gerenderte Bilder (Raytracer und Phasenschirm-Seeing), ausgewertet von der ganzen Messkette. Die Hand dreht mit Spiel, Nachkriechen und Wackeln, die Montierung driftet, gibt nach oder hat PE. Je Szenario 3 Läufe, die langsamen Drehungen 6. Gezählt ab der Berührung; links ohne Driftverfolgung (0.1.0), rechts die neue Regel.

| Szenario | verworfen (automatisch / manuell) | unnötige Neustarts je Lauf | nötiger Neustart | max. Koma-Fehler ab 5 Bildern (Toleranzen) |
|---|---|---|---|---|
| Ruhe | 2 / 2 % → 2 / 2 % | 0 → 0 | – | 0,28 → 0,28 |
| Drift 0,5″/s + PE ±20″/288 s | 41 / 26 % → 5 / 7 % | 5,3 / 3,7 → 0 | – | 0,46 → 0,30 |
| Drift 0,75″/s | 100 / 56 % → 5 / 5 % | 0 / 16 → 0 | – | – / 0,44 → 0,27 |
| Drift + PE + Gefummel (Fang ±, Haupt ±) | 35 / 18 % → 18 / 17 % | 0,7 / 0 → 0 | 6/6 → 6/6 | 0,27 → 0,35 |
| Drift 0,5″/s + Fang 3° in 40 s | 77 / 31 % → 28 / 26 % | 2,7 / 0 → 0 | 6/6 → 6/6 | 0,33 → 0,36 |
| Haupt 5° gleichmäßig in 60 s | 34 / 31 % → 35 / 34 % | 0 → 0 | 12/12 → 12/12 | 0,60 → 0,67 |
| Fang 3° gleichmäßig in 40 s | 29 / 26 % → 29 / 26 % | 0 → 0 | 12/12 → 12/12 | 0,58 → 0,58 |

- **Ohne Drift** entscheidet die neue Regel wie die alte: Haupt 3° in 2 s, +20°/−4°, Fang-Vierteldrehung, Gefummel, Hand am Tubus, Windböen, Seeing-Schub und Wolke Bild für Bild gleich; bei Fang 0,3° und beim Nachrutschen werden einige Bilder weniger verworfen.
- **Grenzen, mit und ohne Driftverfolgung gleich:** Ein Tilter-Dreh (60° in 4 s) verschiebt das Feld nicht und startet nichts neu; alte Bilder bleiben bis zu 72 s im Fenster. Gibt die Montierung genau gegen den Feldversatz einer Drehung nach, sind es bis zu 74 s.
- **Mit „Ich habe gedreht“** (je 3 Läufe, beide Abläufe; Druck 2–5 s nach dem Loslassen): Nach Tilter 60° (mit und ohne Drift 0,5″/s + PE), Fang 1° mit Drift + PE, Fang 3° langsam mit Drift und Haupt 5° langsam bleibt kein altes Bild im Fenster, und es gibt keinen weiteren Neustart. In den 60 s nach dem Druck werden 0–4 % verworfen, nach der langsamen Hauptspiegeldrehung 8 %. Ein Druck, der auch die Drift vergisst, entscheidet hier Bild für Bild gleich: Bei 3,5 s je Bild wandert das Feld bei 0,5″/s zwischen zwei Bildern derselben Fokusseite meist nur 1,75″, unter der Ruheschwelle (im Justieren bleibt der Fokussierer auf einer Seite). Der Unterschied zeigt sich bei längerem Bildtakt und wechselnder Seite (Abschnitt 5). C# und JS entscheiden in diesen 60 Läufen (4.032 Bilder) gleich.
- **Grenze 0,016″/s² statt 0,0245″/s²:** in allen gerenderten Läufen dieselben Entscheidungen.
- **C# gegen JS:** 114 Läufe mit 8.370 Bildern durch beide Kerne, 0 abweichende Entscheidungen (Zustand, Annahme, Neustart, Messplan, Fenster); Koma, Zentrum und T auf 0,000 Toleranzen gleich.
- **Mit dem ruhenden Ablauf** (Abschnitt 5; die automatischen Tabellenwerte oben stammen von davor): alle 24 Szenarien wiederholt, automatisch, je 3 Läufe. Fokussierer-Fahrten je 100 Bilder nach der Berührung 42–97 → 5–37; verworfene Bilder zwischen 8 Punkten weniger (Seeing-Schub 16 → 8 %) und 4 Punkten mehr (Hand am Tubus ohne Drehung 11 → 15 %, Ruhe 2 → 4 %); keine unnötigen Neustarts; jedes Szenario, das vorher neu startete, startet wieder neu; alte Bilder nach Tilter und nach der gegenläufigen Montierung höchstens 72 und 74 s (vorher 71 und 74 s). Der mittlere Koma-Fehler im Fenster ist auf 0,04 Toleranzen gleich; der größte liegt bei Drift 0,75″/s bei 0,36 statt 0,27 und sonst höchstens 0,06 höher. C# gegen JS: 72 Läufe mit 5.193 Bildern, 0 abweichende Entscheidungen. Dass alte Referenzen entlang des gemessenen Weges verglichen statt vergessen werden, ändert 2 der 24 Szenarien: Hand am Tubus 11 → 15 % verworfen, Drift 0,5″/s 4 → 5 %.
- **Simulator:** Die Montierung dreht die Sternrichtungen selbst; sobald sie seit dem letzten Raytrace um 2″ weitergewandert ist, werden die Sterne neu verfolgt, der Rest ist Bildbewegung. Als reine Bildbewegung behielten die Donuts die Gestalt ihres alten Feldpunkts, und mit der Bildfeldwölbung des RC entstand nach einigen Minuten Drift ein scheinbarer Fehler von T um mehrere Toleranzen.

**Parameter:** dieselben wie im Newton-Projekt (3″ / 6″ je Vergleich, 0,5″ je Bild Alter, höchstens 0,86″/s Drift, 0,0245″/s² Beschleunigung). Die Sprungschwelle entspricht 0,8° am Haupt- und 0,6° am Fangspiegel, also 0,14 bzw. 0,11 Toleranzen Koma. Eine strengere Beschleunigungsgrenze würde nur die gleichmäßig und ohne Wackeln gedrehte Schraube besser erkennen, kostet aber bei schnellerem PE Bilder und änderte im Stresstest nichts.

## 8. Einbindung in N.I.N.A. und Touch 'N' Stars

- **Plugin:** N.I.N.A. 3.2 (.NET 8), eigene Identität: Name „RC-Kollimation“, GUID `316be206-c376-4da5-b13c-0ef32e2d939a`, Plugin-Ordner `RC-Kollimation`. Es lässt sich neben dem Newton-Plugin installieren.
- **Messkern in C#** (`nina/src/CollimationRC.Core`): ein Port von `core/`. Der Fixture-Test (`experiments/09_export_fixtures.mjs`) füttert beide mit simulierten Bildern und vergleicht: Donut-Zahlen, Koma, Zentrum, T, Fehlerbalken, Schraubendrehungen und der kalibrierte einseitige Weg stimmen auf die ausgegebenen Stellen überein.
- **Eigene HTTP-Schnittstelle auf Port 1891** (das Newton-Plugin nutzt 1890), Pfad `/api/rc-collimation/…`: JSON-Status, Server-Sent Events, Vorschaubild, Steuerbefehle.
- **Advanced API (ninaAPI):** Ereignis `RC-COLLIMATION-RESULT` pro Bild; Message-Broker-Thema `RcCollimation_Result`.
- **Touch 'N' Stars:** eine Seite `rc-collimation` in `nina/touch-n-stars/`; die Assistententexte werden aus `core/advisor.js` erzeugt (`experiments/10_tns_locales.mjs`).
- **Test in N.I.N.A. 3.2 unter Windows** (VM, Simulator-Kamera im Verzeichnismodus mit simulierten RC-Bildern, 2082×1392 px zu 11,28 µm, ASCOM-Fokussierer-Simulator): Das Plugin lädt neben dem Newton-Plugin, das fehlende 2×2-Binning der Kamera fällt mit Warnung auf 1×1 zurück, und beide Abläufe laufen durch (automatisch: Phase 1 in 7 Bildern, Bernstein mit Schraubenliste, Grün, sobald kollimierte Bilder kommen; manuell: Seitenwechsel aus dem Bild gelesen). Mit einer Datei pro Phase, also gleichen Bildern, liefert das Plugin **dieselben Zahlen wie der C#-Kern außerhalb von N.I.N.A.** (Koma, Zentrum und T auf 0,01). Der Test fand einen Fehler: Im manuellen Ablauf behielt ein neuer Start das alte Fenster und den Verlauf des Wackelschutzes, sodass alte und neue Bilder zusammen gefittet wurden und die Kalibrierung für eine Seite falsch war. Jeder Start beginnt jetzt mit leerem Fenster; die Kalibrierung bleibt.

## 9. Grenzen und nächste Schritte

1. **Echte Daten:** Intra/extra-Serien (FITS) an einem echten RC, vor und nach einer bewusst verstellten Schraube. Damit prüfen sich die Rand-Elliptizität in der Praxis, das Vignettierungsmodell der echten Blenden und die Koma-Kalibrierung.
2. **Echte Ebner und Reducer:** Sie bringen eigenen Astigmatismus mit (um die Kamera zentriert, nicht um das Teleskop) und ändern den Abbildungsmaßstab. Das Plugin misst α und zeigt das Verhältnis zum Modell; ein Reducer ist nur als reiner Maßstab modelliert.
3. **Verspannte Spiegel:** Ein konstanter Astigmatismus wird gemessen und getrennt gemeldet; die Justierung kann ihn nicht beheben. Seine Schwelle (ein Viertel der Unschärfe) ist aus der Simulation gesetzt.
4. **Spiegelabstand:** Sphärische Aberration und Brennweite werden nicht justiert; die feldlinearen Terme vertragen einige mm.
5. **Kleine Sensoren:** Das Astigmatismus-Zentrum braucht Sterne bis in die Ecken; mit weniger als etwa 10 mm Feld wird es ungenauer gemessen (braucht aber auch weniger Genauigkeit).
6. **Schraubenlage aus einer Kalibrierdrehung** statt aus dem Handtest: eine Schraube z. B. um 30° gedreht, der Feldversatz liefert Orientierung und Richtung.

## Nachrechnen

| Skript | Inhalt |
|---|---|
| `experiments/sensitivity.mjs` | Design, Empfindlichkeiten, Toleranzen, komafreier Drehpunkt, Robustheit gegen Modellfehler (Abschnitt 1) |
| `experiments/budget_mc.mjs`, `budget_summary.mjs` | Bedingungen, Sensoren, Modellfehler, Messpläne (Tabellen 7.1, 7.2) |
| `experiments/two_phase.mjs` | automatischer Ablauf mit Wackelschutz und Kalibrierung (Tabelle 7.3) |
| `experiments/focuser_moves.mjs` | Fokussierer-Fahrten in Ruhe, Ende von Phase 1, Tilter-Drehung ohne Knopf (Abschnitt 5) |
| `experiments/rest_references.mjs` | alte Referenzen nach einer Ruhe: falsche Neustarts, bemerkte Drehungen, synthetisch (Abschnitt 5) |
| `experiments/focus_side.mjs` | Fokusseite aus dem Bild und Erkennen vertauschter Seiten (Abschnitt 5) |
| `experiments/screw_shift.mjs` | Feldversatz, Koma, Zentrum und T je Grad Schraube (Abschnitt 5) |
| `experiments/drift_stability.mjs` | Wackelschutz mit Drift, synthetisch: verworfene Bilder, erkannte Drehungen (Tabelle 7.4) |
| `experiments/turned_button.mjs` | was „Ich habe gedreht“ mit der gelernten Drift macht: vergessen, behalten oder behalten und neu lernen (Abschnitt 5) |
| `experiments/stability_stress.mjs`, `stability_stress_summary.mjs` | Stresstest des Wackelschutzes auf gerenderten Bildern, mit dem C#-Kern über `experiments/stress_harness` (Tabelle 7.5) |
| `experiments/09_export_fixtures.mjs` | Testbilder und Referenzergebnisse für die C#-Tests |
| `experiments/10_tns_locales.mjs` | Touch-'N'-Stars-Texte aus dem Assistenten |

Die Skripte schreiben nach `results/` (nicht versioniert). Beispiel: `node experiments/budget_mc.mjs trials=3 seed=1 > results/mc/run.jsonl`, dann `node experiments/budget_summary.mjs results/mc/*.jsonl`.
