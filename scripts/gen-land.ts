// Generates src/map/land.json: the dot grid of the world map. Run: node scripts/gen-land.ts
import { readFileSync, writeFileSync } from "node:fs";
import { geoContains } from "d3-geo";
import { feature } from "topojson-client";
import { MAP_H, MAP_W, projection } from "../src/map/projection.ts";

const topo = JSON.parse(readFileSync("node_modules/world-atlas/land-110m.json", "utf8"));
const land = feature(topo, topo.objects.land);
const STEP = 4.4;
const dots: number[] = [];
for (let y = STEP / 2; y < MAP_H; y += STEP) {
  const row = Math.round(y / STEP);
  for (let x = (row % 2 ? STEP / 2 : 0) + STEP / 4; x < MAP_W; x += STEP) {
    const ll = projection.invert?.([x, y]);
    if (!ll || ll[1] < -58) continue;
    if (geoContains(land as never, ll)) dots.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
  }
}
writeFileSync("src/map/land.json", JSON.stringify(dots));
console.log(`${dots.length / 2} dots`);
