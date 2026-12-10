# Brunnenwege

![Vorschau des Berliner Trinkbrunnenatlas](preview.png)

Eine eigenständige Karte für Friedrichshain-Kreuzberg. Sie vergleicht Fußwege und Luftlinien zum nächsten berücksichtigten Trinkbrunnen und prüft zwei mögliche neue Standorte.

[Interaktive Karte öffnen](https://brunnenwege.vercel.app/)

## Stand

In Version 0.1.3 lassen sich die 485 Wohnblöcke nach Startstraße und Gebiet durchsuchen. Jeder Treffer zeigt die Entfernung und den Zielbrunnen. Haben mehrere Blöcke im selben Gebiet denselben Straßennamen, unterscheidet die Karte sie zusätzlich durch die Lage ihrer Startpunkte. Gewählte Strecken lassen sich über die Browseradresse erneut öffnen.

Version 0.1.4 hebt bestehende Brunnen als rote Punkte hervor und hellt das Luftbild auf. Beim vorgeschlagenen Standort erklärt das Kartenlabel die Zahl der Menschen, die im Modell neu einen Brunnen in höchstens 500 Metern Fußweg erreichen.

Version 0.1.5 zeigt den Standortgewinn unter der Karte. Die Legende erklärt die 500-Meter-Grenze und die Zählung der neu erreichten Bevölkerung.

Version 0.1.6 unterscheidet bestehende Trinkbrunnen in gedecktem Rot vom kräftig roten Ring des vorgeschlagenen Standorts.

[Route auswählen](https://brunnenwege.vercel.app/#routenwahl) · [Die 15 längsten Wege](https://brunnenwege.vercel.app/#route-ranking) · [Standorte vergleichen](https://brunnenwege.vercel.app/#standortvergleich)

## Schnellstart

Die interaktive Karte verwendet Next.js mit App Router, React und TypeScript. Mit Node.js ab 20.9 im Projektverzeichnis starten.

    npm ci
    npm run dev

Die Entwicklungsansicht öffnet unter http://localhost:3000/. Für die lokal ausgelieferte Produktionsfassung:

    npm run build
    npm run preview

Unter http://127.0.0.1:8743/ liegen dann der statische Export, die Kartenebenen und die Schrift auf demselben lokalen Server. Der Vorschau-Befehl benötigt Python 3.

## Ergebnis des aktuellen Datenstands

- 485 bewohnte Blöcke und Teilblöcke sind im Wegenetz aufgelöst.
- 296 Blockpunkte liegen mehr als 500 m Fußweg vom nächsten berücksichtigten Trinkbrunnen entfernt. Als Luftlinie sind es 161.
- Der Kandidat Hagelberger Straße / Großbeerenstraße im Viktoriapark erreicht bezirksweit 7.205 Menschen neu innerhalb von 500 m Fußweg, davon 5.159 von bisher 10.912 unterversorgten Menschen im Planungsraum (47 %).
- Der Kandidat Krachtstraße nahe Glasbläserallee auf der Stralauer Halbinsel erreicht 4.520 Menschen neu, alle im Planungsraum. Das sind 4.520 von bisher 4.569 unterversorgten Menschen im Planungsraum (99 %).
- Für die 10 neu erreichten Wohnblöcke beim Viktoriapark und die 13 auf Stralau enthält `newWalkMByBlock` in `walking.json` die neuen Weglängen in Metern. `blocks[id].mExact` gibt den bisherigen Weg ab demselben Blockpunkt an.
- Die drei längsten modellierten Wege betragen 1.459 m, 1.441 m und 1.425 m. Sie beginnen auf Stralau.

Die Zahlen sind eine Modellrechnung. Ein Punkt vertritt die gemeldete Bevölkerung eines ganzen Blocks. Zugänge, Grundstücke, Wasseranschlüsse, Barrierefreiheit, temporäre Sperren und aktuelle Brunnenverfügbarkeit müssen vor Ort geprüft werden.

Die großen Messwerte verwenden die lokal mitgelieferte Barlow Condensed. [Schriftlizenz](public/fonts/OFL.txt)

## Daten und Lizenzen

Der eigene Programmcode steht unter der [MIT-Lizenz](LICENSE). Eigene Texte und Gestaltungselemente stehen unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de), mit Namensnennung „Brunnenwege (bpnace)“. Für die eingebundenen Geodaten und die Schrift gelten die jeweils angegebenen Lizenzen.

- **Luftbild** — Geoportal Berlin, digitale Orthophotos 2025, Datenlizenz Deutschland – Zero 2.0. Für die Orientierung auf Karte und Kartenplakat wird ein lokal gespeicherter Ausschnitt in Graustufen dargestellt. [Berlin Open Data](https://daten.berlin.de/datensaetze/digitale-farbige-orthophotos-2025-dop20rgbi-wms-6529de5a)

- **Trinkbrunnen** — Berliner Wasserbetriebe, Datenlizenz Deutschland – Zero 2.0. [Berlin Open Data](https://daten.berlin.de/datensaetze/trinkwasserbrunnen-wfs-47dba2c3)
- **Blöcke und Bevölkerung** — Amt für Statistik Berlin-Brandenburg / Einwohnerdichte 2025 (Umweltatlas), Meldestand 31. Dezember 2025. [Datensatz](https://daten.berlin.de/datensaetze/einwohnerdichte-2025-umweltatlas-wfs-b2654f6b) · [CC BY 3.0 DE](https://creativecommons.org/licenses/by/3.0/de/)
- **Planungsräume** — Amt für Statistik Berlin-Brandenburg / Lebensweltlich orientierte Räume (LOR), 1. Januar 2021. [Datensatz](https://daten.berlin.de/datensaetze/lebensweltlich-orientierte-raume-lor-01-01-2021-wfs-34c86848) · [CC BY 3.0 DE](https://creativecommons.org/licenses/by/3.0/de/)
- **Wegenetz** — © OpenStreetMap-Mitwirkende, ODbL 1.0. Der verwendete Berlin-Auszug stammt von Geofabrik. [Copyright und Lizenz](https://www.openstreetmap.org/copyright) · [Berlin-Download](https://download.geofabrik.de/europe/germany/berlin.html)

Die Hinweise zu den mitgelieferten Dateien stehen unter [Datenlizenzen](DATENLIZENZEN.md).

Der [WMS-Ausschnitt für das Kartenblatt](https://gdi.berlin.de/services/wms/dop_2025_fruehjahr?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=dop_2025&STYLES=&SRS=EPSG:25833&BBOX=388000,5813000,402000,5822000&WIDTH=1960&HEIGHT=1260&FORMAT=image/jpeg&TRANSPARENT=FALSE) hat 1.960 × 1.260 Pixel im Bezugssystem EPSG:25833. Luftbild und Fußwegenetz stammen aus unterschiedlichen Jahren.

## Daten neu berechnen

Die drei JSON-Dateien enthalten den Datenstand der Einreichung. Für die bestehenden Fußwege und Gewässer ist der datierte [Geofabrik-Auszug für Berlin](https://download.geofabrik.de/europe/germany/berlin/berlin-261206.osm.pbf) mit OSM-Zeitstempel 2026-12-06T21:21:20Z erforderlich.

    python3 -m pip install -r requirements-routing.txt
    python3 build_walking.py --pbf /pfad/zu/berlin-261206.osm.pbf
    python3 build_water.py --pbf /pfad/zu/berlin-261206.osm.pbf
    npm run build

Die Aufbereitung vergleicht den OSM-Auszug anhand seiner SHA-256-Prüfsumme. Die mitgelieferten Weg- und Gewässerdateien lassen sich aus `data.json` und dem datierten OSM-Auszug erneut erzeugen. Das Skript `build_data.py` dient der Aktualisierung der Berliner WFS-Daten. Für die Wiederholung der eingereichten Berechnung die mitgelieferte `data.json` verwenden.


## Prüfen

Aus dem Projektverzeichnis:

    python3 -m unittest discover
    python3 test_walking.py
    npm run lint
    npm run typecheck
    npm run build

Nach dem Build prüft der Browsertest die 500-Meter-Grenze beim Wechsel der Messart und den Erhalt der Standortwahl. Dafür einmal `npx playwright install chromium` und anschließend `npm run test:e2e` ausführen.

Die Tests prüfen unter anderem die Datenbindung, die vollständige Routenabdeckung, die gespeicherten Strecken, die 500-Meter-Schwelle und die beiden Standort-Szenarien.

Die kartierten Gewässerflächen und Gewässerlinien in `water.json` verwenden denselben OSM-Auszug wie das Fußwegenetz. Sie dienen der Orientierung. Quelle: [© OpenStreetMap-Mitwirkende, ODbL 1.0](https://www.openstreetmap.org/copyright).
