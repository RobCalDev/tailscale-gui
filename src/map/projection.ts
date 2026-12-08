import { geoNaturalEarth1 } from "d3-geo";

/** The map's fixed frame. Land dots and every lat/lon on the map go through this one projection. */
export const MAP_W = 1000;
export const MAP_H = 470;

export const projection = geoNaturalEarth1()
  .scale(190)
  .translate([MAP_W / 2, MAP_H / 2 + 38])
  .precision(0.1);

export function project(lon: number, lat: number): [number, number] {
  return projection([lon, lat]) ?? [MAP_W / 2, MAP_H / 2];
}
