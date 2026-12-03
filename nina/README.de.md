# N.I.N.A.-Plugin „RC-Kollimation“

[English](README.md) · **Deutsch**

Justiert einen Ritchey-Chrétien (Haupt-, Fangspiegel und Kamera-Tilter) an defokussierten Sternen im Live-Bild der Astrokamera und zeigt die nötigen Schraubendrehungen in Grad – live, während du drehst. Für **N.I.N.A. 3.2** (stabil, .NET 8). Es hat eine eigene Identität (GUID, Plugin-Ordner `RC-Kollimation`, HTTP-Port 1891) und läuft neben dem Newton-Plugin.

> **Stand: Testversion.** Der Messkern ist gegen die JavaScript-Referenz getestet. Das Plugin lief in N.I.N.A. 3.2 unter Windows mit Simulatoren (Kamera im Verzeichnismodus mit simulierten RC-Bildern, ASCOM-Fokussierer): automatischer und manueller Ablauf, Kalibrierung, Schraubenhinweise, Binning-Ersatz, Deutsch und Englisch, mit denselben Zahlen wie der Messkern. An einem echten Teleskop lief es noch nicht.

<p align="center">
  <img src="../docs/images/nina-panel-adjust-de.png" width="640" alt="Das Panel RC-Kollimation in N.I.N.A. in Phase 2: bernsteinfarbenes Banner, Sternfeld mit Koma-Pfeil und Astigmatismus-Zentrum, die drei Urteile und die Schraubendrehungen für Haupt-, Fangspiegel und Tilter">
</p>

## Installation

**Mit automatischen Updates** (empfohlen): in N.I.N.A. unter **Optionen → Allgemein → Plugin-Repositories → +** die Adresse `https://neutralenull.github.io/RC-Star-Collimation-Aid/nina` eintragen, dann **Plugins → Verfügbar → RC-Kollimation → Installieren** und N.I.N.A. neu starten.

**Von Hand:**
1. `RCKollimation-X.Y.Z.zip` aus den [Releases](https://github.com/NeutraleNull/RC-Star-Collimation-Aid/releases) laden (oder das CI-Artefakt „RC-Kollimation-ci-…“).
2. Den Inhalt nach `%LOCALAPPDATA%\NINA\Plugins\3.0.0\RC-Kollimation\` entpacken.
3. N.I.N.A. neu starten. Im Reiter Bildaufnahme zeigt das Symbol links neben „Info“ das Panel **RC-Kollimation**.

Testanleitung für Betatester: [TESTEN.md](TESTEN.md).

## Einrichten (Plugins → RC-Kollimation)

<img src="../docs/images/nina-options-de.png" width="640" alt="Die Optionsseite des Plugins unter Plugins, Installiert: Brennweite, Öffnungsverhältnis und Pixelgröße mit ihrer Quelle, die RC-Daten mit ihren typischen Werten und die Lage der Schrauben mit dem Handtest">

- **Optik aus N.I.N.A.:** Brennweite und Öffnungsverhältnis aus dem Profil, Pixelgröße aus dem Kameratreiber; jeder Wert lässt sich überschreiben (0 = N.I.N.A.). Mit Reducer rechnet der **Reducer-Faktor** (z. B. 0,8) die System-Brennweite auf das RC zurück (Näherung: reiner Maßstab).
- **RC-Daten** (0 = typischer Wert aus der Öffnung): Brennweite des Hauptspiegels (3 × Öffnung), Backfokus vom Hauptspiegel-Scheitel bis zur Bildebene (1,1 × Öffnung), Durchmesser der Fangspiegelblende (46 %), Drehpunkte von Fangspiegel (Spitze der Mittelschraube, 20 mm hinter der Fläche) und Hauptspiegelzelle (25 mm), Bildfeldebner ja/nein. Sie müssen nicht genau sein: 15 mm am Drehpunkt oder 3 % in einer Brennweite kosten wenige Prozent pro Justierrunde.
- **Schrauben, so wie sie im Bild liegen.** Für Hauptspiegel (A, B, C), Fangspiegel (1, 2, 3) und Tilter (I, II, III): Abstand von der Mitte, Gewindesteigung, Winkel der ersten Schraube im Bild (0° = oben, im Uhrzeigersinn) und ob die anderen im Uhrzeigersinn folgen. Ohne Tilter „Kamera-Tilter vorhanden“ abwählen: Dann nehmen die Spiegel den Tilt heraus, soweit Koma und Astigmatismus es erlauben.
  - **Handtest:** nach innen defokussieren (intrafokal), eine Hand an Schraube A vor die Öffnung halten: Der Schatten erscheint in den Donuts in Richtung A. Winkel notieren, für B wiederholen, um die Reihenfolge zu sehen. Das klappt genauso für die Fangspiegel- und die Tilterschrauben (Richtung um die Achse). Ein gespiegeltes Kamerabild ist mit denselben zwei Einstellungen erfasst.
- **Fokussierer:** „steigende Schritte = rausfahren“.
- **Binning für die Messung:** 1×1 bis 4×4 (Standard 2×2, damit wurde die Messung in der Simulation geprüft). 1×1 braucht viermal so viel Speicher und Rechenzeit, 3×3 und 4×4 brauchen mehr Defokus, den der Mess-Assistent vorschlägt. Bietet die Kamera das gewählte Binning nicht an, nimmt das Plugin das nächstkleinere und sagt es. Die Optikzeile im Panel zeigt das verwendete Binning.
- **Seeing** für den Assistenten; **Toleranzen ausgelegt für Seeing** (Standard 2″).
- **HTTP-Schnittstelle** an/aus und Port (Standard **1891**); Änderungen wirken sofort.
- **Sprache:** Panel, Optionen, Statuszeilen und Tipps folgen der Sprache von N.I.N.A. (Deutsch oder Englisch).

## Bedienung

1. Ein sternreiches Feld mit Sternen bis in die Ecken anfahren, scharfstellen, **Start** drücken. Führt die Montierung nicht nach, fragt das Plugin, ob es die Nachführung einschalten soll. Jeder Start beginnt mit leerem Messfenster (die Kalibrierung für eine Seite bleibt): Schrauben, die bei gestopptem Plugin gedreht wurden, hinterlassen keine Spur in alten Bildern.
2. **Automatischer Ablauf** (braucht einen Fokussierer): Der Fokussierer tastet sich an die Donutgröße heran, dann fährt **Phase 1** abwechselnd auf ±Defokus (Standard ±3 mm, der Assistent korrigiert ihn), bis Koma, Astigmatismus-Zentrum und Tilt auf ein Viertel ihrer Toleranz bekannt sind, spätestens wenn das Messfenster voll ist (10 Bilder je Seite), und kalibriert die Referenz für eine Seite. Nach 48 Bildern ohne Messung von beiden Seiten stoppt der Lauf, der Fokussierer fährt in den Fokus zurück, und das Banner nennt den Grund. **Phase 2** lässt den Fokussierer extrafokal stehen, während du drehst; ist das Teleskop 3 Bilder lang ruhig, wird die andere Seite nachgemessen. Sind beide Seiten vollständig, ruht der Fokussierer; alle 30 Bilder und nach einem Wackeln ohne Feldsprung misst er die andere Seite in einem Zug neu. „Neu vermessen“ startet Phase 1 neu.
3. **Manuell / ohne Fokussierer:** Du defokussierst von Hand; nach 3 Bildern fordert dich das Banner auf, durch den Fokus zu drehen. Das Plugin liest die Seite aus dem Bild (Parallaxe des Blendenschattens; ein RC hat keine feldlineare Koma, deshalb klappt das bei jedem Defokus). Vertauschte Seiten werden erkannt und korrigiert.
4. Schrauben nach der Liste drehen. **rein ↻** = Druckschraube rein (Zugschraube vorher lösen): Der Hauptspiegel geht dort zum Fangspiegel, der Fangspiegel zum Hauptspiegel, der Tilter drückt die Kamera weg. Der **Wackelschutz** verwirft Bilder, solange das Teleskop schwingt, und startet das Fenster nach einem Feldsprung neu.
   - Ein langsam wanderndes Feld (ungeführte Montierung, ungenaue Polausrichtung, periodischer Fehler eines Harmonic-Getriebes) verfolgt er bis etwa 0,75″ pro Sekunde, bei 3,5 wie bei 8 s je Bild; nur plötzliche Sprünge gelten als Drehung. Einem schnellen periodischen Fehler (Periode unter etwa 4 min) folgt er bei langem Bildtakt schlechter.
   - Grenzen: Der **Tilter** verschiebt das Feld gar nicht, und eine sehr langsam gedrehte Schraube (einige Grad über eine Minute) sieht wie Drift aus. Danach **„Ich habe gedreht“** drücken: Der Knopf startet ein neues Messfenster; die gelernte Drift der Montierung bleibt und wird an den nächsten Bildern überprüft, so kostet eine driftende Montierung keine Bilder. Nach dem Tilter immer drücken, an den Spiegeln nur nach sehr langsamem Drehen.

<img src="../docs/images/nina-banner-states-de.png" width="626" alt="Die drei Banner-Farben: grau „Nicht anfassen: Der Fokussierer misst beide Fokusseiten.“, bernstein „Schrauben nach der Liste drehen, dann loslassen. Die Messung erkennt die Drehung und startet neu.“, grün „Fertig: Koma, Astigmatismus und Bildfeld-Tilt sind in Toleranz.“">

**Das Panel:** Schrittleiste und ein Banner (bernstein: du bist dran, grau: Finger weg, grün: fertig), die Vorschau (Donut-Fits mit Elliptizitätsstrichen, Astigmatismus-Zentrum mit Toleranzkreis, Koma- und Tilt-Pfeil), die drei Urteile (Koma in Bogensekunden Schweiflänge, Astigmatismus-Zentrum in mm, Tilt in mrad, jeweils mit ✓ oder dem Vielfachen der Toleranz), darunter Haupt-, Fangspiegel und Tilter nebeneinander mit Platte und Schraubenliste, und die Tipps, die etwas verlangen. „Details“ enthält alle Werte: Koma, Zentrum, Tilt mit Toleranzen, konstanter Astigmatismus (verspannter Spiegel?), Astigmatismus des Designs gemessen gegen Modell, Bildfeldwölbung, Messmodus, Optik und alle Tipps.

## HTTP-Schnittstelle (Touch 'N' Stars, Tablet, Browser)

Eigener Server auf Port **1891** (CORS, ohne Abhängigkeiten, abschaltbar).

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/rc-collimation/info` | Name, Plugin- und API-Version (`apiVersion` 1) |
| GET | `/api/rc-collimation/status?lang=de\|en` | letztes Ergebnis (JSON) |
| GET | `/api/rc-collimation/events?lang=de\|en` | Server-Sent Events, ein `result` pro Bild |
| GET | `/api/rc-collimation/preview.png` | Vorschau mit Donut-Fits |
| GET / POST | `/api/rc-collimation/settings` | `defocusMM`, `exposureSeconds`, `workflow` (0 automatisch, 1 manuell), `binning`, `manualDefocusMM`, `focalLengthOverride`, `fRatioOverride`, `pixelSizeOverride` (0 = N.I.N.A.), `reducerFactor` |
| POST | `/api/rc-collimation/start`, `stop`, `reset`, `flip`, `remeasure` | Steuerung; `reset` = „Ich habe gedreht“: neues Messfenster, die gelernte Drift bleibt |
| POST | `/api/rc-collimation/tip/{index}` | Vorschlag des Assistenten übernehmen |

Wichtige Felder in `status`:

| Feld | Inhalt |
|---|---|
| `comaUm {u,v,eu,ev,length}`, `comaToleranceUm`, `comaArcsec`, `comaToleranceArcsec` | feldkonstante Koma als Lochversatz (µm) und als Länge des Komaschweifs (″) |
| `astigmatismCentreMM {…}`, `astigmatismToleranceMM`, `astigmatismNodesMM[]` | Astigmatismus-Zentrum und seine zwei Nullstellen auf dem Sensor |
| `focalPlaneTiltMrad {…}`, `toleranceMrad` | Bildfeld-Tilt |
| `diagnostics {constantAstigmatismUm, constantAstigmatismErrUm, designAstigmatismRatio, radialComaCornerUm, cornerDefocusUm}` | was die Justierung nicht beheben kann, und Kontrollen des Modells |
| `advice {primary[], secondary[], tilter[], target}` | `{label, deg, errDeg, turns, mm, quiet}`; positive Grad = Druckschraube rein; `tilter` ist ohne Tilter `null` |
| `measMode`, `calibrationUsed`, `optics`, `stats`, `stability`, `workflow`, `tips[]` | wie beim Newton-Plugin |

- **Advanced API** (ninaAPI): WebSocket-Ereignis `RC-COLLIMATION-RESULT` pro Bild (`ComaUm`, `AstigmatismCentreMM`, `FieldTiltMrad` mit Längen und Toleranzen, `PrimaryDeg[]`, `SecondaryDeg[]`, `TilterDeg[]`, Beschriftungen, Wackelschutz, Ablauf).
- **Message-Broker:** Thema `RcCollimation_Result`.

## Entwicklung

| Projekt | Inhalt |
|---|---|
| `src/CollimationRC.Core` | Messkern ohne N.I.N.A. (net8.0): RC-Raytracer, Donut-Auswertung, Feldmodelle (Koma, Astigmatismus, Größe), Solver, Wackelschutz, Assistent (DE/EN), Session, Ablauf, HTTP-Server |
| `src/CollimationRC.Plugin` | Plugin (net8.0-windows, WPF): Manifest, Panel mit Messschleife, Texte DE/EN, Einstellungen pro Profil, HTTP-Anbindung, Advanced-API-Brücke |
| `tests/CollimationRC.Core.Tests` | xUnit, 124 Tests |
| `touch-n-stars/` | Touch-'N'-Stars-Seite |

```bash
dotnet build -c Release
```

```bash
node ../experiments/09_export_fixtures.mjs
```

```bash
dotnet test -c Release
```

Die Tests prüfen das RC-Optikmodell gegen JS (Design, Koma, Zentrum, α, γ, T, Bildfeldwölbung, Parallaxe, Jacobi-Matrix, Toleranzen, Schraubenumrechnung), die Messkette für alle drei Messpläne und den kalibrierten einseitigen Weg gegen die JS-Ergebnisse (gleiche Donut-Zahlen, Koma auf 0,1 µm, Zentrum auf 0,05 mm, T auf 0,03 mrad, Fehlerbalken und Schraubendrehungen), die Physik gegen die Wahrheit, den Wackelschutz (auch Drift, langsam gedrehte Schraube, ruhiger periodischer Fehler, Bildtakt, Bild mit zu wenigen Sternen, Neustart mit „Ich habe gedreht“, der die gelernte Drift behält), die wiederverwendeten Bildpuffer (gleiches Ergebnis wie frisch), das Lesen der Fokusseite und das Erkennen vertauschter Seiten, den Ablauf, den Assistenten, Randfälle und den HTTP-Server.

## Offen

- **Lauf an einem echten RC** (bisher nur N.I.N.A. mit Simulatoren: Kamera im Verzeichnismodus, ASCOM-Fokussierer).
- **Prüfung an echten Daten:** intra/extra-FITS-Serien, vor und nach einer verstellten Schraube.
- Echte Ebner und Reducer (eigener Astigmatismus, Maßstab), verspannte Spiegel.
- **Sicherheit:** Die HTTP-Schnittstelle hat keine Anmeldung; abschalten, wenn sie nicht gebraucht wird.
