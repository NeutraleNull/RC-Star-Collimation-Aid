# RC-Kollimation am Stern

[English](README.md) · **Deutsch**

Justiert ein **Ritchey-Chrétien-Teleskop** (Haupt-, Fangspiegel und Kamera-Tilt) an den defokussierten Sternen im Live-Bild deiner Astrokamera und sagt dir, welche Schraube du um wie viel Grad drehen musst. Es ist ein Plugin für [N.I.N.A.](https://nighttime-imaging.eu/) und lässt sich über [Touch 'N' Stars](https://github.com/Touch-N-Stars/Touch-N-Stars) auch vom Tablet bedienen. Schwesterprojekt der [Newton-Kollimationshilfe](https://github.com/NeutraleNull/Newton-Star-Collimation-Aid); beide Plugins lassen sich nebeneinander installieren.

<p align="center">
  <img src="docs/images/nina-panel-adjust-de.png" width="640" alt="Das Panel RC-Kollimation in N.I.N.A.: ein bernsteinfarbenes Banner sagt, die Schrauben zu drehen, darunter das Sternfeld mit Koma-Pfeil und Astigmatismus-Zentrum, die Urteile für Koma, Astigmatismus-Zentrum und Bildfeld-Tilt und für Hauptspiegel, Fangspiegel und Kamera-Tilter die Grad und die Richtung jeder Schraube">
</p>

> **Stand: Testversion.** Physik, Messung und Genauigkeit sind in der Simulation untersucht. Das N.I.N.A.-Plugin lief in N.I.N.A. 3.2 unter Windows mit Simulatoren (Kamera mit simulierten RC-Bildern, ASCOM-Fokussierer): beide Abläufe, die Kalibrierung und die Schraubenhinweise, mit denselben Zahlen wie der Messkern. **An einem echten Teleskop lief es noch nicht.** Dafür suchen wir Tester.

## Warum ein RC ein eigenes Werkzeug braucht

- Ein justierter RC ist aplanatisch: keine Koma, nirgends im Feld. Stehen die Spiegel schief, entsteht Koma, die **im ganzen Feld gleich** ist.
- Ein RC hat auch justiert Astigmatismus. Eine Dejustage verschiebt sein Muster: Eine Ecke wird schlechter, und die eine Nullstelle teilt sich in zwei („binodaler Astigmatismus“).
- **In der Mitte komafrei heißt nicht justiert.** Ein Fangspiegel, der um seinen komafreien Drehpunkt gekippt ist (beim 8″ rund 18 cm hinter ihm), hinterlässt keine Koma, verschiebt aber den Astigmatismus. Der Astigmatismus muss also über das ganze Feld gemessen werden, nicht nur in der Mitte.

## Was gemessen wird

Aus vielen Donuts über das ganze Feld (intra- und/oder extrafokal):

| Größe | Zu sehen als | Justiert mit |
|---|---|---|
| **Koma** (feldkonstant) | das Loch sitzt in jedem Donut neben der Mitte, intra und extra in dieselbe Richtung | Haupt- und Fangspiegel (pro Grad Schraubendrehung etwa gleich viel) |
| **Astigmatismus-Zentrum** | die Donuts werden zum Rand hin elliptisch; die Ellipse dreht sich zwischen intra und extra um 90° | vor allem Fangspiegel, komafrei nur beide Spiegel zusammen |
| **Bildfeld-Tilt T** | die Donuts wachsen zu einer Feldseite hin | Kamera-Tilter (und Fangspiegel) |
| konstanter Astigmatismus, radiale Koma | verspannter Spiegel, Ebner im falschen Abstand | nicht per Justierung: wird getrennt gemeldet |

Bei einem 8″ f/8 RC an APS-C und 2″ Seeing liegen die Messfehler nach etwa einer Minute bei 0,4 µm (Koma), 0,1 mm (Zentrum) und 0,2 mrad (T), 5- bis 20-mal unter den Toleranzen für die Abbildung (2,75 µm, 2,1 mm, 3,0 mrad). Die Schraubendrehungen kommen aus dem exakten Raytracer des RC; die RC-Daten müssen nicht genau sein (wenige Prozent pro Runde).

- **Zwei Phasen:** Erst vermisst der Fokussierer selbst beide Fokusseiten und kalibriert die Referenz für eine Seite, dann bleibt er auf einer Seite, während du drehst.
- **Wackelschutz:** Bilder, in denen das Teleskop wackelt, werden verworfen; ein Feldsprung nach einer Drehung startet die Messung von selbst neu.
- **Mess-Assistent:** schlägt Defokus und Belichtung vor und meldet, was die Justierung nicht beheben kann.

Methode, Physik und alle Simulationsergebnisse: **[docs/methode.md](docs/methode.md)**.

## Ausprobieren

- **Web-Demo** (Simulator plus echte Auswertung, im Browser): **https://neutralenull.github.io/RC-Star-Collimation-Aid/** (sobald veröffentlicht; Quelle: `demo/`). Sie simuliert einen dejustierten RC und zeigt, was das Plugin messen und empfehlen würde. Lokal im Repository-Wurzelordner starten:

  ```bash
  python3 -m http.server 8000
  ```

  und `http://localhost:8000/demo/?lang=de` öffnen.

  <img src="docs/images/demo-de.png" width="800" alt="Web-Demo: simuliertes Sternfeld mit Elliptizitätsstrichen auf jedem Donut, dem Astigmatismus-Zentrum (blaue Raute) mit Toleranzkreis, dem Koma-Pfeil und den Anzeigen Koma 2,28″, Astigmatismus-Zentrum 1,63 mm, Bildfeld-Tilt 1,02 mrad">

  <img src="docs/images/demo-mirrors-de.png" width="800" alt="Web-Demo: Hauptspiegel, Fangspiegel und Kamera-Tilter so gezeichnet, wie sie im Bild liegen, mit Pfeilen an den Schrauben und den Grad pro Schraube (rein = Druckschraube rein)">

- **N.I.N.A.-Plugin:** siehe **[nina/README.de.md](nina/README.de.md)** (Installation, Einrichten der Schraubenlage mit dem Handtest, Bedienung, HTTP-Schnittstelle auf Port 1891).
- **Touch 'N' Stars:** eine Plugin-Seite zum Einbauen in Touch 'N' Stars: **[nina/touch-n-stars/README.de.md](nina/touch-n-stars/README.de.md)**.

## Aufbau des Repositorys

| Ordner | Inhalt |
|---|---|
| `core/` | Referenzimplementierung in JavaScript (ES-Module, ohne Abhängigkeiten, Node und Browser). **Messung:** Donut-Auswertung, Feldmodelle (Koma, Astigmatismus, Größe), Solver, Mess-Session, Ablauf, Wackelschutz, Mess-Assistent. **Simulator:** Raytracer eines dejustierten RC mit Blenden und optionalem Ebner, physikalisches Seeing, Bildberechnung |
| `demo/` | Web-Demo für GitHub Pages: Simulator plus echte Messung im Browser (nutzt `core/`) |
| `experiments/` | Simulationsstudien hinter den Zahlen in `docs/methode.md`, Export der Testbilder für die C#-Tests, Touch-'N'-Stars-Texte |
| `nina/` | N.I.N.A.-Plugin (C#): Messkern (Port von `core/`), Plugin, Tests, Touch-'N'-Stars-Seite |
| `docs/` | Methode, Simulator und Ergebnisse, Screenshots |
| `.github/` | CI, automatische Releases, Pages-Bereitstellung |

## Entwicklung

Voraussetzungen: Node 22, .NET 10 SDK (baut auch unter Linux). Die Testbilder, die der C#-Kern nachrechnen muss, aus der JavaScript-Referenz erzeugen:

```bash
node experiments/09_export_fixtures.mjs
```

Bauen und testen:

```bash
cd nina && dotnet build -c Release && dotnet test -c Release
```

Experimente schreiben nach `results/` (nicht versioniert), zum Beispiel:

```bash
node experiments/sensitivity.mjs
```

```bash
node experiments/two_phase.mjs trials=6
```

Welches Skript welche Tabelle erzeugt, steht am Ende von [docs/methode.md](docs/methode.md).

## Automatisierung (GitHub Actions)

| Workflow | Auslöser | Ergebnis |
|---|---|---|
| `ci.yml` | jeder Push / Pull Request | JS-Prüfungen, Testbilder, Build, Tests; das Plugin als Build-Artefakt zum Ausprobieren |
| `release.yml` | Tag `vX.Y.Z` pushen **oder** „Release“ mit Version im Actions-Tab starten | Build mit Versionsnummer, Tests, GitHub-Release mit Plugin-ZIP und `manifest.json`; 0.x-Versionen als Pre-Release. Startet danach `pages.yml` |
| `pages.yml` | Änderungen an `demo/` oder `core/` auf `main`, jedes Release | Web-Demo und das N.I.N.A.-Plugin-Repository `nina/plugins/manifests` auf GitHub Pages (einmalig: Settings → Pages → Source „GitHub Actions“) |

## Offene Punkte

- Erster Test in N.I.N.A. 3.2 unter Windows (Simulatoren), dann an einem echten RC mit intra/extra-FITS-Serien.
- Echte Ebner und Reducer (eigener Astigmatismus), verspannte Spiegel, die Vignettierung echter Blenden.
- Aufnahme ins offizielle N.I.N.A.-Plugin-Verzeichnis, sobald die Tests gut aussehen.

## Lizenz

[GNU General Public License v3.0](LICENSE).
