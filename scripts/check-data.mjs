import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL("../" + name, import.meta.url));
const raw = read("data.json");
const data = JSON.parse(raw);
const walking = JSON.parse(read("walking.json"));
const water = JSON.parse(read("water.json"));

assert.equal(createHash("sha256").update(raw).digest("hex"), walking.meta.inputSha256,
  "Das Wegenetz gehört zu einem anderen Blockbestand.");
assert.deepEqual(new Set(data.blocks.map(block => block.id)), new Set(Object.keys(walking.blocks)),
  "Die Fußwege decken den Blockbestand nicht ab.");
assert.ok(water.rings.length && water.osmExtractSha256 === walking.meta.osmExtractSha256,
  "Gewässer und Wegenetz benötigen denselben OSM-Auszug.");
