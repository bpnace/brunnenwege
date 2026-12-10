"use client";

import { useEffect, useRef, useState } from "react";
import district from "../data.json";
import walking from "../walking.json";
import MapView from "./MapView";
import { csvDownload } from "./csv";
import { buildStartPositions } from "./route-starts";
import RoutePicker from "./RoutePicker";
import { readRouteLocation, writeRouteLocation } from "./route-location";
import ScenarioWalks from "./ScenarioWalks";
import { useTeaserScroll } from "./useTeaserScroll";
import type { ReactNode } from "react";
import "./atlas-ui.css";

type Mode = "walk" | "air";
type View = "sites" | "routes";
type Walk = { mExact: number; fountain: string; originStreet: string };

const number = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
const walkById: Record<string, Walk> = walking.blocks;
const blocks = district.blocks.map(block => ({ ...block, walk: walkById[block.id] }));
const startPositions = buildStartPositions(blocks);
const blockIds = new Set(blocks.map(block => block.id));
const rankings = {
  walk: blocks.slice().sort((a, b) => b.walk.mExact - a.walk.mExact),
  air: blocks.slice().sort((a, b) => b.distance - a.distance),
};
const rankedBlockIds = {
  walk: rankings.walk.map(block => block.id),
  air: rankings.air.map(block => block.id),
};
const threshold = walking.meta.thresholdM;
const gaps = {
  walk: blocks.filter(block => block.walk.mExact > threshold).length,
  air: blocks.filter(block => block.distance > threshold).length,
};
const locations: Record<string, string> = {
  Viktoriapark: "Hagelberger Straße / Großbeerenstraße",
  "Stralauer Halbinsel": "Krachtstraße nahe Glasbläserallee",
};
const scenarios = walking.scenarios.map(site => {
  const localGap = blocks.reduce((sum, block) =>
    block.name === site.name && block.walk.mExact > threshold ? sum + block.pop : sum, 0);
  return { ...site, localGap, localShare: localGap ? Math.round(100 * site.localGainResidents / localGap) : 0 };
});
const [districtLeader, districtRunnerUp] = [...scenarios].sort((a, b) => b.gainResidents - a.gainResidents);
const [localLeader, localRunnerUp] = [...scenarios].sort((a, b) => b.localShare - a.localShare);
const comparisonMetrics = [
  { field: "gainResidents", label: "Neu erreicht im ganzen Bezirk" },
  { field: "localGainResidents", label: "Davon im eigenen Gebiet" },
  { field: "localGap", label: `Bisher mehr als ${threshold} m Fußweg im eigenen Gebiet` },
  { field: "localShare", label: "Anteil der bisherigen Lücke, den der Brunnen schließt" },
] as const;
const comparisonRows = [
  ["Standort", "Modellschwelle_Fussweg_m", "Neu_erreichte_Menschen_Bezirk", "Davon_im_Planungsraum", "Menschen_im_Planungsraum_bisher_ueber_Schwelle", "Geschlossener_Anteil_Prozent_gerundet"],
  ...scenarios.map(site => [site.name, walking.meta.thresholdM, site.gainResidents, site.localGainResidents, site.localGap, site.localShare]),
];
const comparisonHref = csvDownload(comparisonRows);

const sourceDescriptions = [
  ["Trinkwasserbrunnen", "Berliner Wasserbetriebe mit Unterstützung des Landes Berlin. Abruf am 7. Dezember 2026.", "Datenlizenz Deutschland – Zero 2.0", "https://www.govdata.de/dl-de/zero-2-0"],
  ["Einwohnerdichte 2025 (Umweltatlas)", "Amt für Statistik Berlin-Brandenburg. Meldestand 31. Dezember 2025.", "CC BY 3.0 DE", "https://creativecommons.org/licenses/by/3.0/de/"],
  ["Lebensweltlich orientierte Räume", "Amt für Statistik Berlin-Brandenburg. Grenzen der Planungsräume vom 1. Januar 2021.", "CC BY 3.0 DE", "https://creativecommons.org/licenses/by/3.0/de/"],
];
function routeDistance(block: typeof blocks[number], mode: Mode) {
  return mode === "walk" ? block.walk.mExact : block.distance;
}

export default function Atlas({ children }: { children: ReactNode }) {
  const mapRegion = useRef<HTMLDivElement>(null);
  useTeaserScroll(mapRegion);
  const [mode, setMode] = useState<Mode>("walk");
  const [view, setView] = useState<View>("sites");
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const ranking = rankings[mode];
  const selectedIndex = Math.max(0, ranking.findIndex(block => block.id === selectedId));
  const selected = ranking[selectedIndex];
  const site = scenarios[scenarioIndex];
  const distanceType = mode === "walk" ? "Fußweg" : "Luftlinie";

  // The static export starts in the district overview. Restore a shared route after hydration.
  useEffect(() => {
    let pendingFrame = 0;
    function restoreLocation() {
      const url = new URL(window.location.href);
      const restored = readRouteLocation(url, blockIds);
      setView(restored.view);
      setMode(restored.mode);
      if (restored.view === "routes") {
        setSelectedId(restored.blockId ?? rankings[restored.mode][0].id);
      }
      cancelAnimationFrame(pendingFrame);
      if (["#routenwahl", "#route-ranking", "#district-map", "#standortvergleich", "#standortwahl"].includes(url.hash)) {
        pendingFrame = requestAnimationFrame(() => {
          const target = document.getElementById(url.hash.slice(1));
          target?.focus({ preventScroll: true });
          const section = document.getElementById("kartenanalyse");
          // On wide screens the picker and the route are in adjacent columns.
          const top = url.hash === "#routenwahl" && section && getComputedStyle(section).display === "grid" ? section : target;
          top?.scrollIntoView({ block: "start", behavior: "instant" });
        });
      }
    }
    restoreLocation();
    window.addEventListener("popstate", restoreLocation);
    window.addEventListener("hashchange", restoreLocation);
    return () => {
      cancelAnimationFrame(pendingFrame);
      window.removeEventListener("popstate", restoreLocation);
      window.removeEventListener("hashchange", restoreLocation);
    };
  }, []);

  function updateLocation(id: string | null, nextMode: Mode, hash: string, push: boolean) {
    const url = new URL(window.location.href);
    const next = writeRouteLocation(url, id, nextMode, hash);
    if (next === url.pathname + url.search + url.hash) return;
    if (push) window.history.pushState(null, "", next);
    else window.history.replaceState(null, "", next);
  }

  function changeView(next: View) {
    setView(next);
    if (next === "routes") setSelectedId(selected.id);
    updateLocation(next === "routes" ? selected.id : null, mode, next === "routes" ? "#routenwahl" : "#kartenanalyse", true);
  }

  function changeMode(next: Mode) {
    setMode(next);
    updateLocation(view === "routes" ? selected.id : null, next, view === "routes" ? "#district-map" : "#kartenanalyse", false);
  }

  function chooseBlock(id: string, push = false) {
    setSelectedId(id);
    setView("routes");
    updateLocation(id, mode, "#district-map", push || view !== "routes");
  }

  function openBlock(id: string) {
    chooseBlock(id, true);
    requestAnimationFrame(() => {
      mapRegion.current?.focus({ preventScroll: true });
      mapRegion.current?.scrollIntoView({ block: "start" });
    });
  }

  function browseRoutes(step: -1 | 1) {
    const nextBlock = ranking[selectedIndex + step];
    if (nextBlock) chooseBlock(nextBlock.id);
  }

  return (
    <main className="survey">
      {children}

      <section className="survey-sheet" id="kartenanalyse" tabIndex={-1} aria-label="Karte und Auswahl">
        <aside className={view === "routes" ? "survey-margin survey-margin--routes" : "survey-margin"} aria-label="Kartenauswertung">
          {view === "sites" && <div className="survey-reading" aria-live="polite">
            <span className="survey-count">{gaps[mode]}</span>
            <p>von {blocks.length} bewohnten Blöcken liegen im Modell mehr als <strong>{threshold} m {distanceType}</strong> vom nächsten Brunnen entfernt. {mode === "walk" ? `In Luftlinie sind es ${gaps.air}.` : `Zu Fuß sind es ${gaps.walk}.`}</p>
            <meter className="survey-proportion" min={0} max={blocks.length} value={gaps[mode]} aria-label={`Anteil der Blöcke mit mehr als ${threshold} Metern Entfernung`}>{gaps[mode]} von {blocks.length}</meter>
          </div>}
          <div className="survey-inputs">
            <fieldset className="survey-modes">
              <legend>Entfernung messen</legend>
              <div>{(["walk", "air"] as const).map(value => (
                <button key={value} type="button" aria-pressed={mode === value} onClick={() => changeMode(value)}>
                  {value === "walk" ? "Fußweg" : "Luftlinie"}
                </button>
              ))}</div>
            </fieldset>
            <fieldset className="survey-views">
              <legend>Karte untersuchen</legend>
              <div>{(["sites", "routes"] as const).map(value => (
                <button key={value} type="button" aria-pressed={view === value} onClick={() => changeView(value)}>
                  {value === "sites" ? "Neuer Brunnen" : "Route auswählen"}
                </button>
              ))}</div>
            </fieldset>
            {view === "routes" && (
              <div id="routenwahl" tabIndex={-1} role="region" aria-label="Route auswählen">
                <RoutePicker blocks={blocks} startPositions={startPositions} mode={mode} selectedId={selected.id} onChoose={(id, showOnMap) => showOnMap ? openBlock(id) : chooseBlock(id)} />
              </div>
            )}
            {view === "sites" && (
              <fieldset className="survey-picks" id="standortwahl" tabIndex={-1}>
                <legend>Standort anzeigen</legend>
                <div>{scenarios.map((candidate, i) => (
                  <button type="button" key={candidate.name} aria-pressed={scenarioIndex === i} onClick={() => setScenarioIndex(i)}>
                    {candidate.name}
                  </button>
                ))}</div>
                <p className="survey-location" aria-live="polite" aria-atomic="true">{locations[site.name] ?? site.site}<br /><strong>{number.format(site.gainResidents)} Menschen</strong> hätten im Bezirk neu einen Brunnen in höchstens {threshold} m Fußweg.</p>
                <a className="survey-download" href="#standortvergleich">Standorte vergleichen</a>
              </fieldset>
            )}
          </div>
        </aside>
        <div className="survey-map" id="district-map" ref={mapRegion} tabIndex={-1} role="region" aria-label="Kartenausschnitt">
          {view === "routes" && (
            <div className="survey-selected">
              <div className="survey-route-reading" aria-live="polite" aria-atomic="true">
                <div className="survey-route-measure">
                  <span>{distanceType} · Rang {selectedIndex + 1} von {ranking.length}</span>
                  <strong>{number.format(routeDistance(selected, mode))} m</strong>
                </div>
                <div className="survey-route-endpoints">
                  <p><b>Start</b> {selected.walk.originStreet ? `${selected.walk.originStreet} · ${selected.name}` : selected.name}{startPositions.has(selected.id) && ` · ${startPositions.get(selected.id)}`}</p>
                  <p><b>Brunnen</b> {mode === "walk" ? selected.walk.fountain : selected.fountain}</p>
                  {selected.walk.fountain !== selected.fountain && <p className="survey-other-fountain">{mode === "walk" ? "In Luftlinie" : "Zu Fuß"} liegt ein anderer Brunnen näher.</p>}
                </div>
              </div>
              <div className="survey-route-controls">
                <div className="survey-route-steps" role="group" aria-label="Nach Entfernung sortierte Strecken">
                  <button type="button" aria-disabled={selectedIndex === 0} onClick={() => browseRoutes(-1)}><span aria-hidden="true">←</span> Voriger Rang</button>
                  <button type="button" aria-disabled={selectedIndex === ranking.length - 1} onClick={() => browseRoutes(1)}>Nächster Rang <span aria-hidden="true">→</span></button>
                </div>
                <a className="survey-route-change" href="#routenwahl">Anderen Start wählen</a>
              </div>
            </div>
          )}
          <MapView mode={mode} scenarioIndex={scenarioIndex} selectedBlockId={view === "routes" ? selected.id : null} rankedBlockIds={rankedBlockIds[mode]} startPositions={startPositions} thresholdM={threshold} onSelectBlock={chooseBlock} />
          {view === "routes" && <a className="survey-download" href="#route-ranking">{mode === "walk" ? "Zu den 15 längsten Wegen" : "Zu den 15 größten Abständen"}</a>}
        </div>
      </section>

      {view === "sites" ? (
        <section className="survey-results" id="standortvergleich" tabIndex={-1} aria-labelledby="results-title">
          <div className="survey-results-intro">
            <h2 id="results-title">Viktoriapark oder Stralau?</h2>
            <p>Verglichen wird je ein neuer Brunnen. Das Modell zählt die Menschen, deren Fußweg von mehr als {threshold} auf höchstens {threshold} Meter sinkt.</p>
          </div>
          <div className="survey-comparison">
            <p className="survey-verdict"><strong>Ein Brunnen im Gebiet {districtLeader.name} würde bezirksweit {number.format(districtLeader.gainResidents - districtRunnerUp.gainResidents)} Menschen mehr erreichen als der Vorschlag im Gebiet {districtRunnerUp.name}.</strong> Im Gebiet {localLeader.name} würde ein Brunnen rund {localLeader.localShare} % der bisherigen Lücke schließen ({number.format(localLeader.localGainResidents)} von {number.format(localLeader.localGap)} Menschen). Im Gebiet {localRunnerUp.name} wären es rund {localRunnerUp.localShare} % ({number.format(localRunnerUp.localGainResidents)} von {number.format(localRunnerUp.localGap)}).</p>
            <table>
              <caption className="survey-sr">Standortvergleich im Modell. Einwohnerzahlen und gerundete Anteile bei {threshold} Metern Fußweg.</caption>
              <thead><tr><th scope="col"><span className="survey-sr">Kennzahl</span></th>{scenarios.map(candidate => <th scope="col" key={candidate.name}>{candidate.name}</th>)}</tr></thead>
              <tbody>
                {comparisonMetrics.map(({ field, label }) => <tr key={field} className={field === "gainResidents" ? "survey-gains" : undefined}>
                  <th scope="row">{label}</th>
                  {scenarios.map(candidate => <td key={candidate.name}>
                    <span className="comparison-site-label" aria-hidden="true">{candidate.name}</span>
                    <span className="comparison-value">{number.format(candidate[field])}{field === "localShare" && " %"}</span>
                  </td>)}
                </tr>)}
              </tbody>
            </table>
            <ScenarioWalks key={site.name} siteName={site.name} />
            <p className="survey-location">Im Gebiet {site.name} wurden {number.format(site.searchCandidates)} Punkte im Fußwegenetz geprüft. {site.tieCount > 1 ? `${number.format(site.tieCount)} davon erreichen gleich viele Menschen und teilen sich den ersten Platz. Die Karte zeigt einen dieser Punkte.` : "Der markierte Punkt erreicht unter diesen Standorten die meisten Menschen im Bezirk."} Wasseranschluss und Zugänglichkeit vor Ort sind noch zu prüfen.</p>
            <a className="survey-download" href={comparisonHref} download="brunnenwege-standortvergleich.csv">Standortvergleich als CSV laden</a>
            <p><a className="survey-download" href="#standortwahl">Zurück zur Standortwahl</a></p>
          </div>
        </section>
      ) : (
        <section className="survey-results" id="route-ranking" tabIndex={-1} aria-labelledby="results-title">
          <div className="survey-results-intro">
            <h2 id="results-title">{mode === "walk" ? "Die längsten Wege" : "Die größten Abstände"}</h2>
            <p>Bei {gaps[mode]} von {blocks.length} bewohnten Blöcken liegt der nächste Brunnen mehr als {threshold} m {distanceType} entfernt. Wähle einen der 15 am weitesten entfernten Blöcke, um die Strecke zu sehen.</p>
          </div>
          <ol className="survey-ranks">
            {ranking.slice(0, 15).map((block, i) => (
              <li key={block.id}>
                <button type="button" aria-pressed={block.id === selected.id} aria-controls="district-map" onClick={() => openBlock(block.id)}>
                  <span className="survey-rank">{String(i + 1).padStart(2, "0")}</span>
                  <span><strong>{block.walk.originStreet || block.name}</strong><small>{block.name}{startPositions.has(block.id) && ` · ${startPositions.get(block.id)}`}</small></span>
                  <b>{number.format(routeDistance(block, mode))} m</b>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      <footer className="survey-footer">
        <details>
          <summary>Daten und Berechnung</summary>
          <div className="survey-notes">
            <section>
              <h2>Wie die Wege entstehen</h2>
              <p>Für jeden der {blocks.length} bewohnten Blöcke und Teilblöcke liegt ein Startpunkt innerhalb der Fläche. Er vertritt alle dort gemeldeten Menschen. Für die Luftlinie zählt die direkte Entfernung zum nächstgelegenen berücksichtigten Brunnen, auch jenseits der Bezirksgrenze.</p>
              <p>Für den Fußweg werden Blockpunkte und Brunnen mit dem begehbaren Wegenetz von OpenStreetMap verbunden. Der Dijkstra-Algorithmus sucht den kürzesten Weg. Die geschätzten Anschlussstücke an beiden Enden zählen mit.</p>
              <p>Tragen mehrere Startpunkte im selben Gebiet denselben Straßennamen, zählt die Karte sie nach ihrer Lage von Westen oder von Norden. Dafür verwendet sie die Koordinaten der Blockpunkte.</p>
              <p>Für jeden der beiden Planungsräume wurden alle begehbaren Netzknoten als mögliche Brunnenstandorte geprüft. Ausgewählt wurde der Punkt, an dem die meisten Menschen im Bezirk die Modellschwelle von {walking.meta.thresholdM} Metern erreichen würden. Gezählt wird, wer vorher darüber lag und mit dem neuen Brunnen höchstens {walking.meta.thresholdM} Meter zu Fuß hätte.</p>
            </section>
            <section className="survey-sources">
              <h2>Quellen und Datenstände</h2>
              <p><a href="https://daten.berlin.de/datensaetze/digitale-farbige-orthophotos-2025-dop20rgbi-wms-6529de5a">Berliner Luftbilder 2025</a><br />Geoportal Berlin, Senatsverwaltung für Stadtentwicklung, Bauen und Wohnen. Schwarzweißdarstellung eines Bildausschnitts, Datenlizenz Deutschland – Zero 2.0. Das Luftbild dient der Orientierung.</p>
              {district.sources.map((source, i) => {
                const [name, credit, license, licenseUrl] = sourceDescriptions[i];
                return <p key={source.url}><a href={source.url}>{name}</a><br />{credit} <a href={licenseUrl}>{license}</a></p>;
              })}
              <p><a href={walking.meta.osmSource}>Wegenetz und Gewässer, Berlin-Auszug von Geofabrik</a><br />© OpenStreetMap-Mitwirkende, 6. Dezember 2026. <a href="https://www.openstreetmap.org/copyright">ODbL 1.0</a></p>
              <p><a href="https://github.com/bpnace/brunnenwege">Quellcode (MIT)</a> · <a href="https://github.com/bpnace/brunnenwege/blob/main/DATENLIZENZEN.md">Aufbereitete Daten und ihre Lizenzen</a><br />Eigene Texte und Gestaltung stehen unter <a href="https://creativecommons.org/licenses/by/4.0/deed.de">CC BY 4.0</a>.</p>
            </section>
            <section>
              <h2>Grenzen der Daten</h2>
              <p>Die Bevölkerungsdaten beschreiben ganze Blöcke. Der Weg von einer einzelnen Haustür kann deshalb länger oder kürzer sein. Im verwendeten Brunnenauszug fehlen tagesaktuelle Betriebszeiten. Als außer Betrieb gekennzeichnete Brunnen wurden herausgefiltert. Die übliche Saison reicht von Mai bis Oktober.</p>
              <p>Für eine genauere Karte wären zeitgestempelte, täglich aktualisierte Betriebs- und Störungsmeldungen pro Brunnen hilfreich. Kartierte öffentliche Eingänge mit Angaben zu Stufen und Zugänglichkeit würden die Startpunkte verbessern. Vor einem Bau bleiben Grundstück, Wasseranschluss und Genehmigung vor Ort zu prüfen.</p>
            </section>
            <section>
              <h2>Werkzeuge und KI</h2>
              <p>Python liest die Berliner Geodienste ein. Pyosmium verarbeitet den OpenStreetMap-Auszug, pyproj rechnet die Koordinaten in das metrische System ETRS89 / UTM 33N um. Die Webkarte verwendet Next.js, React und TypeScript.</p>
              <p>OpenAI Codex unterstützte die Entwicklung der Auswertungsskripte, die Gestaltung und Programmierung der Karte, die deutschen Texte und die Softwaretests. Die Entfernungen und Einwohnerzahlen werden aus den verlinkten Daten berechnet.</p>
            </section>
          </div>
        </details>
      </footer>
    </main>
  );
}
