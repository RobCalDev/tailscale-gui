// Generates src/map/land.json: the dot grid of the world map. Run: node scripts/gen-land.ts
import { readFileSync, writeFileSync } from "node:fs";
import { geoContains } from "d3-geo";
import { feature } from "topojson-client";
import { MAP_H, MAP_W, projection } from "../src/map/projection.ts";

const topo = JSON.parse(readFileSync("node_modules/world-atlas/land-110m.json", "utf8"));
const land = feature(topo, topo.objects.land);
function grid(STEP: number) {
const dots: number[] = [];
for (let y = STEP / 2; y < MAP_H; y += STEP) {
  const row = Math.round(y / STEP);
  for (let x = (row % 2 ? STEP / 2 : 0) + STEP / 4; x < MAP_W; x += STEP) {
    const ll = projection.invert?.([x, y]);
    if (!ll || ll[1] < -58) continue;
    if (geoContains(land as never, ll)) dots.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
  }
}
return dots;
}
// Two grids: the whole world, and a finer one for when the map is zoomed in.
for (const [file, step] of [["land.json", 4.4], ["land-fine.json", 1.9]] as const) {
  const dots = grid(step);
  writeFileSync(`src/map/${file}`, JSON.stringify({ step, dots }));
  console.log(`${file}: ${dots.length / 2} dots`);
}
