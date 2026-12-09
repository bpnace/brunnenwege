"use client";

import { csvDownload } from "./csv";
import { useState } from "react";
import district from "../data.json";
import walking from "../walking.json";
import "./scenario-walks.css";

const metres = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
const routes: Record<string, { mExact: number; originStreet: string | null }> = walking.blocks;
const blocks = new Map(district.blocks.map(block => [block.id, block]));
const examplesBySite = new Map(walking.scenarios.map(site => {
  const examples = Object.entries(site.newWalkMByBlock).map(([id, after]) => {
    const block = blocks.get(id);
    if (!block || typeof after !== "number") throw new Error(`Ungültige Standortdaten für Block ${id}`);
    const route = routes[id];
    return { id, before: route.mExact, after, street: route.originStreet ?? block.name, area: block.name };
  });
  examples.sort((a, b) => (b.before - b.after) - (a.before - a.after));
  const csvHref = csvDownload([
    ["Standort", "Block_ID", "Planungsraum", "Straße", "Fußweg_bisher_m", "Fußweg_mit_neuem_Brunnen_m"],
    ...examples.map(block => [site.name, block.id, block.area, block.street, Math.round(block.before), Math.round(block.after)]),
  ]);
  return [site.name, { examples, csvHref }];
}));

export default function ScenarioWalks({ siteName }: { siteName: string }) {
  const [index, setIndex] = useState(0);
  const site = examplesBySite.get(siteName);
  if (!site) return null;
  const { examples, csvHref } = site;
  const selected = examples[index];

  return <details className="scenario-walks">
    <summary>Wie viel kürzer würden die Wege?</summary>
    <p>Mit dem Vorschlag für {siteName} läge für {examples.length} Wohnblöcke erstmals ein Brunnen in höchstens {walking.meta.thresholdM} Metern Gehentfernung. Der Block mit der größten Verkürzung steht zuerst.</p>
    <label htmlFor="scenario-example">Wohnblock auswählen und Wege vergleichen</label>
    <select id="scenario-example" value={index} onChange={event => setIndex(Number(event.target.value))}>
      {examples.map((example, i) => <option key={example.id} value={i}>{example.street} · bisher {metres.format(example.before)} m</option>)}
    </select>
    <div aria-live="polite" aria-atomic="true" className="scenario-walks__result">
      <p><strong>{selected.street}</strong>{selected.area !== selected.street && ` · ${selected.area}`}</p>
      <dl>
        <div><dt>Zum bestehenden Brunnen</dt><dd>{metres.format(selected.before)} m</dd></div>
        <div><dt>Mit neuem Brunnen</dt><dd>{metres.format(selected.after)} m</dd></div>
      </dl>
    </div>
    <p>Beide Wege beginnen am selben Punkt im Wohnblock. Von einer einzelnen Haustür kann die Entfernung abweichen.</p>
    <a className="survey-download" href={csvHref} download={`brunnenwege-${siteName.toLowerCase().replaceAll(" ", "-")}.csv`}>Fußwege aller {examples.length} Blöcke als CSV laden</a>
  </details>;
}
