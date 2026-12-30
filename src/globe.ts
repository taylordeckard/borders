import { geoArea } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson';
import world from './data/world.json';

// Shapes and spherical geometry for the map. No page code here, so it can be tested.

export type Shape = Feature<Polygon | MultiPolygon>;
export type LonLat = [number, number];
type Vector = [number, number, number];
export interface Cap { center: LonLat; radius: number } // radius in radians

const RAD = Math.PI / 180;
const toVector = ([lon, lat]: Position): Vector => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const toLonLat = ([x, y, z]: Vector): LonLat => [Math.atan2(y, x) / RAD, Math.asin(Math.max(-1, Math.min(1, z))) / RAD];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vector): Vector => { const n = Math.hypot(...v) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const angle = (cosine: number) => Math.acos(Math.max(-1, Math.min(1, cosine)));

export const distance = (a: Position, b: Position) => angle(dot(toVector(a), toVector(b)));

/** Close to the smallest circle on the globe that holds every point. */
export function capAround(points: Position[]): Cap {
  const vectors = points.map(toVector);
  let center = unit(vectors.reduce((s, v): Vector => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]));
  const farthest = () => vectors.reduce((a, b) => (dot(b, center) < dot(a, center) ? b : a));
  for (let i = 1; i <= 60; i++) {
    const far = farthest();
    const step = 1 / (i + 1);
    center = unit([center[0] + (far[0] - center[0]) * step, center[1] + (far[1] - center[1]) * step, center[2] + (far[2] - center[2]) * step]);
  }
  return { center: toLonLat(center), radius: angle(dot(farthest(), center)) };
}

/** Half the width and height the points cover when looking straight at `center`, on a globe of radius 1. */
export function extentFrom(center: LonLat, points: Position[]): [number, number] {
  const [lon, lat] = [center[0] * RAD, center[1] * RAD];
  let w = 0, h = 0;
  for (const p of points) {
    const v = toVector(p);
    const toward = v[0] * Math.cos(lon) + v[1] * Math.sin(lon);
    w = Math.max(w, Math.abs(v[1] * Math.cos(lon) - v[0] * Math.sin(lon)));
    h = Math.max(h, Math.abs(v[2] * Math.cos(lat) - toward * Math.sin(lat)));
  }
  return [w, h];
}

/** The same map with points closer than `gap` degrees dropped. Neighbors share arcs, so borders still meet. */
function simplify(topology: Topology, gap: number): Topology {
  const { scale, translate } = topology.transform!;
  const arcs = topology.arcs.map((arc) => {
    let x = 0, y = 0;
    const points = arc.map(([dx, dy]): Position => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]);
    let last = points[0];
    const kept = points.filter((p, i) => {
      const far = Math.hypot((p[0] - last[0]) * Math.cos(p[1] * RAD), p[1] - last[1]) >= gap;
      if (i && i < points.length - 1 && !far) return false;
      last = p;
      return true;
    });
    // Keep small islands and short borders as shapes, not lines: closed arcs need four points, open ones three.
    const least = Math.min(points.length, String(points[0]) === String(points.at(-1)) ? 4 : 3);
    return kept.length >= least ? kept : Array.from({ length: least }, (_, i) => points[Math.round((i * (points.length - 1)) / (least - 1))]);
  });
  return { type: 'Topology', objects: topology.objects, arcs };
}

const read = (t: Topology) => (feature(t, t.objects.countries as GeometryCollection) as unknown as FeatureCollection<Polygon | MultiPolygon>).features as Shape[];
const topology = world as unknown as Topology;

export const shapes = read(topology);
const polygons = (s: Shape) => (s.geometry.type === 'Polygon' ? [s.geometry.coordinates] : s.geometry.coordinates);
const areaOf = (coordinates: Position[][]) => geoArea({ type: 'Polygon', coordinates });

/** For drawing while the globe moves, in the same order as `shapes`. */
export const roughShapes = read(simplify(topology, 0.4)).map((rough, i): Shape => {
  // Cutting corners can turn a sliver inside out, which would then cover the whole globe.
  const exact = polygons(shapes[i]);
  const coordinates = polygons(rough).map((p, j) => (Math.abs(areaOf(p) - areaOf(exact[j])) > 0.01 ? exact[j] : p));
  return { ...rough, geometry: { type: 'MultiPolygon', coordinates } };
});

const outline = (s: Shape): Position[] => polygons(s).flatMap((p) => p[0]);

/** Where each shape is, to skip the ones out of view. */
export const caps = roughShapes.map((s) => capAround(outline(s)));

/** The outline of each country's biggest landmass, so far-off islands don't skew centers or zoom. */
export const mainlands = new Map(roughShapes.filter((s) => s.id).map((s) => (
  [String(s.id), polygons(s).reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a))[0]]
)));
export const mainlandCaps = new Map([...mainlands].map(([id, points]) => [id, capAround(points)]));
