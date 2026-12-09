"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ChangeEvent, KeyboardEvent } from "react";
import "./route-picker.css";

export type RoutePickerBlock = Readonly<{
  id: string;
  name: string;
  distance: number;
  walk: Readonly<{
    originStreet: string;
    mExact: number;
    fountain: string;
  }>;
  fountain: string;
}>;

export type RoutePickerProps = {
  blocks: readonly RoutePickerBlock[];
  startPositions: ReadonlyMap<string, string>;
  mode: "walk" | "air";
  selectedId: string;
  onChoose: (id: string, showOnMap: boolean) => void;
};

type PreparedBlock = {
  block: RoutePickerBlock;
  street: string;
  area: string;
  fountain: string;
  streetKey: string;
  areaKey: string;
  position: string;
  roundedMeters: number;
  streetVariants: string[];
  areaVariants: string[];
  searchVariants: string[];
};

const initialResultLimit = 8;
const resultPageSize = 8;
const meter = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
const collator = new Intl.Collator("de", { sensitivity: "base", numeric: true });

function displayStreet(street: string) {
  return street.trim() || "Ohne bekannte Straße";
}

function displayArea(area: string) {
  return area.trim() || "Unbekanntes Gebiet";
}

function displayFountain(fountain: string) {
  return fountain.trim() || "Unbekannter Brunnen";
}

/**
 * Keep the search local and forgiving. The two forms make u/ü/ue (and their
 * equivalents for ä and ö) interchangeable without changing what is shown.
 */
function normalize(value: string, umlaut: "plain" | "expanded") {
  const lower = value.toLocaleLowerCase("de-DE")
    .replaceAll("ß", "ss")
    .replaceAll("ä", umlaut === "expanded" ? "ae" : "a")
    .replaceAll("ö", umlaut === "expanded" ? "oe" : "o")
    .replaceAll("ü", umlaut === "expanded" ? "ue" : "u");

  return lower
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function searchVariants(value: string) {
  const forms = new Set<string>();

  for (const umlaut of ["plain", "expanded"] as const) {
    const form = normalize(value, umlaut);
    if (!form) continue;

    forms.add(form);
    forms.add(form.replaceAll(" ", ""));

    // Let “Str.” and “Straße” find one another, including compound names
    // such as “Bismarckstraße”. “Stralauer” is deliberately not changed.
    forms.add(form.replace(/strasse(?=\s|$)/g, "str"));
    forms.add(form.replace(/str(?=\s|$)/g, "strasse"));
  }

  return [...forms];
}

function shortBlockId(id: string) {
  const code = id.split(".").pop()?.trim();
  return code || id;
}

function routeMeters(block: RoutePickerBlock, mode: RoutePickerProps["mode"]) {
  return mode === "walk" ? block.walk.mExact : block.distance;
}

function routeLabel(mode: RoutePickerProps["mode"]) {
  return mode === "walk" ? "Fußweg" : "Luftlinie";
}

function routeKey(entry: PreparedBlock) {
  return `${entry.areaKey}\u0000${entry.streetKey}\u0000${entry.roundedMeters}\u0000${entry.position}`;
}

function isPreparedMatch(entry: PreparedBlock, queries: string[]) {
  return queries.some(search => entry.searchVariants.some(candidate => candidate.includes(search)));
}

function relevance(entry: PreparedBlock, queries: string[]) {
  const fields = [...entry.streetVariants, ...entry.areaVariants];
  let score = Number.POSITIVE_INFINITY;

  for (const search of queries) {
    for (const field of fields) {
      if (field === search) score = Math.min(score, 0);
      else if (field.startsWith(search)) score = Math.min(score, 1);
      else if (field.includes(search)) score = Math.min(score, 2);
    }
  }

  return score;
}

export default function RoutePicker({ blocks, startPositions, mode, selectedId, onChoose }: RoutePickerProps) {
  const [query, setQuery] = useState("");
  const [resultLimit, setResultLimit] = useState(initialResultLimit);
  const searchRef = useRef<HTMLInputElement>(null);
  const firstResultRef = useRef<HTMLButtonElement>(null);
  const resultRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocusResultId = useRef<string | null>(null);
  const reactId = useId().replaceAll(":", "");
  const searchId = `route-picker-search${reactId}`;
  const resultId = `route-picker-results${reactId}`;
  const nativeId = `route-picker-native${reactId}`;
  const modeName = routeLabel(mode);
  const trimmedQuery = query.trim();
  const normalizedQuery = useMemo(() => searchVariants(trimmedQuery), [trimmedQuery]);

  const prepared = useMemo<PreparedBlock[]>(() => blocks.map(block => {
    const street = displayStreet(block.walk.originStreet);
    const area = displayArea(block.name);
    const fountain = displayFountain(mode === "walk" ? block.walk.fountain : block.fountain);
    const roundedMeters = Math.round(routeMeters(block, mode));
    return {
      block,
      street,
      area,
      fountain,
      position: startPositions.get(block.id) ?? "",
      streetKey: normalize(street, "plain") || "__unknown_street__",
      areaKey: normalize(area, "plain") || "__unknown_area__",
      roundedMeters,
      streetVariants: searchVariants(block.walk.originStreet),
      areaVariants: searchVariants(block.name),
      searchVariants: searchVariants(`${block.walk.originStreet} ${block.name} ${block.id}`),
    };
  }), [blocks, mode, startPositions]);

  const filtered = useMemo(() => {
    if (!trimmedQuery || normalizedQuery.length === 0) return [];

    return prepared
      .filter(entry => isPreparedMatch(entry, normalizedQuery))
      .map(entry => ({ entry, score: relevance(entry, normalizedQuery) }))
      .sort((left, right) => {
        const scoreDifference = left.score - right.score;
        if (scoreDifference) return scoreDifference;

        const streetDifference = collator.compare(left.entry.street, right.entry.street);
        if (streetDifference) return streetDifference;

        const areaDifference = collator.compare(left.entry.area, right.entry.area);
        if (areaDifference) return areaDifference;

        const positionDifference = collator.compare(left.entry.position, right.entry.position);
        if (positionDifference) return positionDifference;

        const meterDifference = left.entry.roundedMeters - right.entry.roundedMeters;
        if (meterDifference) return meterDifference;
        return collator.compare(left.entry.block.id, right.entry.block.id);
      })
      .map(({ entry }) => entry);
  }, [normalizedQuery, prepared, trimmedQuery]);

  const visible = filtered.slice(0, resultLimit);
  const remaining = filtered.length - visible.length;

  useEffect(() => {
    const id = pendingFocusResultId.current;
    if (!id) return;
    const result = resultRefs.current.get(id);
    if (!result) return;
    result.focus();
    pendingFocusResultId.current = null;
  }, [visible]);

  const duplicateResultKeys = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of prepared) {
      const key = routeKey(entry);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return new Set([...counts].filter(([, count]) => count > 1).map(([key]) => key));
  }, [prepared]);

  const groups = useMemo(() => {
    const areaMap = new Map<string, { label: string; entries: PreparedBlock[] }>();
    for (const entry of prepared) {
      const key = entry.areaKey;
      const group = areaMap.get(key);
      if (group) group.entries.push(entry);
      else areaMap.set(key, { label: entry.area, entries: [entry] });
    }

    return [...areaMap.values()].sort((a, b) => collator.compare(a.label, b.label)).map(group => ({
      label: group.label,
      entries: group.entries.sort((a, b) => collator.compare(a.street, b.street) ||
        collator.compare(a.position, b.position) || a.roundedMeters - b.roundedMeters || collator.compare(a.block.id, b.block.id)),
    }));
  }, [prepared]);

  function choose(id: string, showOnMap = true) {
    // Clearing here also removes the result buttons, so the parent can move
    // focus to the selected route without this component stealing it back.
    setQuery("");
    setResultLimit(initialResultLimit);
    pendingFocusResultId.current = null;
    onChoose(id, showOnMap);
  }

  function handleSearchChange(event: ChangeEvent<HTMLInputElement>) {
    setQuery(event.target.value);
    setResultLimit(initialResultLimit);
    pendingFocusResultId.current = null;
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || visible.length === 0) return;
    event.preventDefault();
    firstResultRef.current?.focus();
  }

  const clearSearch = () => {
    setQuery("");
    setResultLimit(initialResultLimit);
    pendingFocusResultId.current = null;
    searchRef.current?.focus();
  };

  return (
    <div className="route-picker">
      <div className="route-picker__search">
        <label className="route-picker__label" htmlFor={searchId}>Straße oder Gebiet suchen</label>
        <div className="route-picker__input-wrap">
          <input
            id={searchId}
            ref={searchRef}
            type="search"
            value={query}
            placeholder="z. B. Krachtstraße"
            autoComplete="off"
            spellCheck={false}
            aria-controls={trimmedQuery ? resultId : undefined}
            onChange={handleSearchChange}
            onKeyDown={handleSearchKeyDown}
          />
          {query && (
            <button type="button" className="route-picker__clear" onClick={clearSearch}>
              Leeren
            </button>
          )}
        </div>

        {trimmedQuery && (
          <div className="route-picker__results" id={resultId}>
            <p className="route-picker__status" role="status" aria-live="polite">
              {filtered.length === 0
                ? `Keine Treffer für „${trimmedQuery}“.`
                : `${filtered.length} Treffer`}
            </p>
            {visible.length > 0 && (
              <div className="route-picker__result-list">
                {visible.map((entry, index) => {
                  const needsId = duplicateResultKeys.has(routeKey(entry));
                  const idText = needsId ? ` · Block ${shortBlockId(entry.block.id)}` : "";
                  return (
                    <button
                      type="button"
                      className="route-picker__result"
                      key={entry.block.id}
                      ref={node => {
                        if (node) resultRefs.current.set(entry.block.id, node);
                        else resultRefs.current.delete(entry.block.id);
                        if (index === 0) firstResultRef.current = node;
                      }}
                      aria-pressed={entry.block.id === selectedId}
                      onClick={() => choose(entry.block.id)}
                    >
                      <strong>{entry.street}</strong>
                      <span>{entry.area}{entry.position && ` · ${entry.position}`}</span>
                      <small>{meter.format(entry.roundedMeters)} m {modeName} → {entry.fountain}{idText}</small>
                    </button>
                  );
                })}
              </div>
            )}
            {remaining > 0 && (
              <button
                type="button"
                className="route-picker__more"
                onClick={() => {
                  const nextFocusId = filtered[visible.length]?.block.id ?? null;
                  setResultLimit(limit => Math.min(limit + resultPageSize, filtered.length));
                  pendingFocusResultId.current = nextFocusId;
                }}
              >
                Mehr anzeigen ({remaining})
              </button>
            )}
          </div>
        )}
      </div>

      <details className="route-picker__native">
        <summary>Alle Wohnblöcke anzeigen</summary>
        <div className="route-picker__native-content">
          <label htmlFor={nativeId}>Wohnblock auswählen</label>
          <select id={nativeId} value={selectedId} onChange={event => choose(event.target.value, false)}>
            {groups.map(group => (
              <optgroup key={group.label} label={group.label}>
                {group.entries.map(entry => (
                  <option key={entry.block.id} value={entry.block.id} title={`Block ${entry.block.id}`}>
                    {entry.street}{entry.position && ` · ${entry.position}`} · {meter.format(entry.roundedMeters)} m{duplicateResultKeys.has(routeKey(entry)) && ` · Block ${shortBlockId(entry.block.id)}`}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button type="button" className="route-picker__open" onClick={() => choose(selectedId)}>Gewählte Route anzeigen</button>
        </div>
      </details>
    </div>
  );
}
