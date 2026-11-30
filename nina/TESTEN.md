# RC-Kollimation testen (Beta)

[English](TESTING.md) · **Deutsch**

Danke fürs Ausprobieren! Das Plugin ist eine **frühe Testversion**. Die Messung ist in der Simulation geprüft und der Messkern gegen die JavaScript-Referenz. Das Plugin lief in N.I.N.A. 3.2 unter Windows mit Simulatoren (Kamera mit simulierten RC-Bildern, ASCOM-Fokussierer), aber **nie mit echter Kamera, echtem Fokussierer und echter Montierung an einem echten RC**. Genau das sollst du prüfen.

## Voraussetzungen
- N.I.N.A. **3.2** unter Windows
- Ein Ritchey-Chrétien (mit oder ohne Bildfeldebner; ein Reducer ist nur genähert)
- Am besten ein Kamera-Tilter (sonst in den Optionen abwählen) und ein motorisierter Fokussierer. Ohne Fokussierer fokussierst du selbst.
- Es lässt sich neben dem Newton-Kollimations-Plugin installieren (eigener Ordner, eigener Port 1891).

## Installation
Über N.I.N.A. (empfohlen, mit automatischen Updates): **Optionen → Allgemein → Plugin-Repositories → +** mit `https://neutralenull.github.io/RC-Star-Collimation-Aid/nina`, dann **Plugins → Verfügbar → RC-Kollimation → Installieren**, N.I.N.A. neu starten.

Von Hand: N.I.N.A. schließen, den Inhalt von `RCKollimation-…zip` (vier Dateien) nach `%LOCALAPPDATA%\NINA\Plugins\3.0.0\RC-Kollimation\` entpacken (Ordner anlegen), N.I.N.A. starten.

## Schritt 1: Startet alles? (ohne Teleskop, 5 Minuten)
Bitte jeden Punkt kurz mit „ok“ oder „Problem“ melden:

- [ ] N.I.N.A. startet ohne Fehlermeldung, auch mit installiertem Newton-Plugin.
- [ ] Unter **Plugins → Installiert** steht „RC-Kollimation“; seine Optionsseite öffnet sich (Optik, RC-Daten, Schrauben).
- [ ] Im Reiter **Bildaufnahme** zeigt das Symbol links neben „Info“ das Panel „RC-Kollimation“ mit den drei Platten (Haupt-, Fangspiegel, Tilter).
- [ ] Mit der **Simulator-Kamera** von N.I.N.A.: **Start** nimmt Bilder auf, **Stopp** beendet es. N.I.N.A. bleibt bedienbar.
- [ ] Das Panel folgt der Sprache von N.I.N.A.
- [ ] Optional: `http://localhost:1891/api/rc-collimation/status` im Browser liefert JSON.

Stürzt N.I.N.A. ab oder friert ein, ist das der wichtigste Befund. Bitte mit Log melden.

## Schritt 2: Schraubenlage einstellen (5 Minuten, am Teleskop)
1. Einen hellen Stern nach innen defokussieren (intrafokal).
2. Eine Hand an Hauptspiegel-Schraube A vor die Öffnung halten: Der Schatten im Donut zeigt, wo A im Bild liegt. Winkel notieren (0° = oben, im Uhrzeigersinn) und in den Optionen eintragen. Bei B wiederholen: Folgt B im Uhrzeigersinn?
3. Dasselbe für die Fangspiegelschrauben (ihre Lage um die Achse) und die Tilterschrauben.

## Schritt 3: Unter dem Himmel
1. Sternreiches Feld mit Sternen bis in die Ecken, scharfstellen, **Start**.
   - Mit Fokussierer läuft es **automatisch**: Herantasten, dann Phase 1 abwechselnd intra/extra (etwa 1 Minute), danach bleibt der Fokussierer zum Justieren stehen.
   - Ohne Fokussierer etwa 3 mm selbst rausfahren; nach 3 Bildern fordert das Banner auf, durch den Fokus zu drehen.
2. Den Schraubenlisten folgen. **rein ↻** = Druckschraube rein (Zugschraube vorher lösen). Das Plugin verwirft wackelnde Bilder und startet nach jeder Drehung an den Spiegeln selbst neu.
   - Nach dem Tilter (er verschiebt das Sternfeld nicht) und nach sehr langsamem Drehen „Ich habe gedreht“ drücken. Interessant: Gehen danach Bilder verloren, obwohl die Montierung nur driftet?
   - Ziel: Koma, Astigmatismus-Zentrum und Tilt zeigen „✓ In Toleranz“, das Banner wird grün.
   - Nicht nur die Koma in der Mitte jagen: Ein RC, der in der Mitte komafrei ist, kann trotzdem dejustiert sein (das Astigmatismus-Zentrum zeigt es).
3. Uns interessiert:
   - Läuft die Anzeige zusammen, wenn du den Empfehlungen folgst? Wie viele Runden?
   - Stimmen die Richtungen (wird der Wert kleiner, wenn du eine Schraube „rein“ drehst)?
   - Ist der konstante Astigmatismus (Details) ≈ 0, oder meldet er einen verspannten Spiegel?
   - Was zeigt „Astigmatismus des Designs … % des Modells“ (mit deinem Ebner / Reducer)?
   - Wie sehen die Sterne in den Ecken danach aus?

## Was du zurückschicken kannst
- Die Ergebnisse von Schritt 1 und 3
- **N.I.N.A.-Log** der Sitzung: `%LOCALAPPDATA%\NINA\Logs\` (neueste Datei)
- Screenshots des Panels (bei Problemen auch der Optionsseite)
- Teleskop (Öffnung, Brennweite, Ebner/Reducer), Kamera und Binning, Fokussierer, Tilter
- Optional für die Auswertung: ein paar intra- und extrafokale FITS-Bilder (je 2–4 s, ±2–3 mm)

## Bekannte Einschränkungen
- Nur in der Simulation geprüft; echte Daten sind der nächste Schritt.
- Die Schnittstelle auf Port 1891 hat keine Anmeldung; bei Bedarf in den Optionen abschalten.
- Echte Ebner und Reducer bringen eigenen Astigmatismus mit, den das Modell nicht kennt.
