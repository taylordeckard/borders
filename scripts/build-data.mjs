// Builds src/data/world.json (map shapes) and src/data/game.json (countries,
// land borders, daily schedule) from Natural Earth's public-domain map.
// Run with `npm run data`. The existing schedule order is kept: new start
// countries go at the end, and ones that no longer qualify are dropped.
import fs from 'node:fs';
import { feature, mergeArcs, neighbors } from 'topojson-client';
import iso from 'i18n-iso-countries';
import { waters } from './waters.mjs';

const root = new URL('..', import.meta.url);
const topo = JSON.parse(fs.readFileSync(new URL('node_modules/world-atlas/countries-50m.json', root)));

// Shown on the map, but not countries you can guess.
const TERRITORIES = new Set([
  'N. Mariana Is.', 'U.S. Virgin Is.', 'Guam', 'American Samoa', 'Puerto Rico', 'S. Geo. and the Is.',
  'Br. Indian Ocean Ter.', 'Saint Helena', 'Pitcairn Is.', 'Anguilla', 'Falkland Is.', 'Cayman Is.', 'Bermuda',
  'British Virgin Is.', 'Turks and Caicos Is.', 'Montserrat', 'Jersey', 'Guernsey', 'Isle of Man', 'Niue',
  'Cook Is.', 'Aruba', 'Curaçao', 'St. Pierre and Miquelon', 'Wallis and Futuna Is.', 'St-Martin',
  'St-Barthélemy', 'Fr. Polynesia', 'New Caledonia', 'Fr. S. Antarctic Lands', 'Åland', 'Greenland',
  'Faeroe Is.', 'Macao', 'Hong Kong', 'Indian Ocean Ter.', 'Heard I. and McDonald Is.', 'Norfolk Island',
  'Ashmore and Cartier Is.', 'Siachen Glacier', 'Antarctica', 'Sint Maarten',
]);

const MERGE = { Somaliland: 'Somalia', 'N. Cyprus': 'Cyprus' };

const RENAME = {
  'Marshall Is.': 'Marshall Islands', 'United States of America': 'United States', eSwatini: 'Eswatini',
  'S. Sudan': 'South Sudan', 'Solomon Is.': 'Solomon Islands', 'St. Vin. and Gren.': 'Saint Vincent and the Grenadines',
  'St. Kitts and Nevis': 'Saint Kitts and Nevis', 'W. Sahara': 'Western Sahara', Macedonia: 'North Macedonia',
  'Eq. Guinea': 'Equatorial Guinea', 'Dominican Rep.': 'Dominican Republic', 'Dem. Rep. Congo': 'DR Congo',
  Congo: 'Republic of the Congo', 'Central African Rep.': 'Central African Republic', 'Cabo Verde': 'Cape Verde',
  'Bosnia and Herz.': 'Bosnia and Herzegovina', 'Antigua and Barb.': 'Antigua and Barbuda', Vatican: 'Vatican City',
  "Côte d'Ivoire": 'Ivory Coast',
};

const ALIASES = {
  US: ['USA', 'America'], GB: ['UK', 'Great Britain', 'Britain', 'England', 'Scotland', 'Wales'], AE: ['UAE', 'Emirates'],
  CD: ['DRC', 'Democratic Republic of the Congo', 'Congo Kinshasa', 'Zaire'], CG: ['Congo Brazzaville'],
  CF: ['CAR'], CI: ["Côte d'Ivoire"], CZ: ['Czech Republic'], MM: ['Burma'], SZ: ['Swaziland'], TR: ['Türkiye'],
  CV: ['Cabo Verde'], TL: ['East Timor'], NL: ['Holland'], VA: ['Holy See'], BA: ['Bosnia'], MK: ['Macedonia'],
  EH: ['Sahrawi Republic'], KR: ['Republic of Korea'], KP: ['DPRK'],
};

// Real land borders too short for the map's resolution.
const EXTRA_BORDERS = [['ES', 'MA'], ['BW', 'ZM']];

// --- shapes -------------------------------------------------------------
const byName = new Map(topo.objects.countries.geometries.map((g) => [g.properties.name, g]));
for (const name of [...TERRITORIES, ...Object.keys(MERGE), ...Object.keys(RENAME)]) {
  if (!byName.has(name)) throw new Error(`Not in source map: ${name}`);
}
for (const [from, into] of Object.entries(MERGE)) {
  const target = byName.get(into);
  Object.assign(target, mergeArcs(topo, [target, byName.get(from)]));
  byName.delete(from);
}

// France's overseas departments are not part of its playable shape.
const france = byName.get('France');
const inEurope = (arcs) => {
  const [lon, lat] = feature(topo, { type: 'Polygon', arcs }).geometry.coordinates[0][0];
  return lon > -6 && lon < 10 && lat > 41 && lat < 52;
};
byName.set('French overseas', { type: 'MultiPolygon', properties: {}, arcs: france.arcs.filter((a) => !inEurope(a)) });
france.arcs = france.arcs.filter(inEurope);
TERRITORIES.add('French overseas');

const countries = [];
const shapes = [];
for (const [name, g] of byName) {
  const shape = { type: g.type, arcs: g.arcs };
  if (!TERRITORIES.has(name)) {
    const id = name === 'Kosovo' ? 'XK' : iso.numericToAlpha2(g.id);
    if (!id) throw new Error(`No ISO code: ${name}`);
    shape.id = id;
    countries.push({ id, name: RENAME[name] ?? name, aliases: ALIASES[id] ?? [] });
  }
  shapes.push(shape);
}
// Too small for the source map, but still a valid guess.
countries.push({ id: 'TV', name: 'Tuvalu', aliases: [] });
countries.sort((a, b) => a.name.localeCompare(b.name, 'en'));

// --- borders ------------------------------------------------------------
const borders = Object.fromEntries(countries.map((c) => [c.id, new Set()]));
neighbors(shapes).forEach((list, i) => {
  const a = shapes[i].id;
  for (const j of list) if (a && shapes[j].id) borders[a].add(shapes[j].id);
});
for (const [a, b] of EXTRA_BORDERS) { borders[a].add(b); borders[b].add(a); }

for (const water of waters) for (const id of water.countries) if (!borders[id]) throw new Error(`${water.name}: unknown country ${id}`);

// --- schedule -----------------------------------------------------------
const ringSizes = (start) => {
  const seen = new Set([start]);
  let edge = [start];
  return [1, 2, 3].map(() => {
    edge = [...new Set(edge.flatMap((id) => [...borders[id]]))].filter((id) => !seen.has(id));
    edge.forEach((id) => seen.add(id));
    return edge.length;
  });
};
const starts = countries.map((c) => c.id).filter((id) => {
  const total = ringSizes(id).reduce((a, b) => a + b);
  return borders[id].size >= 3 && total >= 15 && total <= 35;
});
let seed = 20261229;
const random = () => { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
for (let i = starts.length - 1; i > 0; i--) {
  const j = Math.floor(random() * (i + 1));
  [starts[i], starts[j]] = [starts[j], starts[i]];
}

const gameFile = new URL('src/data/game.json', root);
const previous = fs.existsSync(gameFile) ? JSON.parse(fs.readFileSync(gameFile)).schedule : [];
const schedule = [...previous.filter((id) => starts.includes(id)), ...starts.filter((id) => !previous.includes(id))];

const out = (file, data) => fs.writeFileSync(new URL(`src/data/${file}`, root), JSON.stringify(data));
out('world.json', { type: 'Topology', transform: topo.transform, arcs: topo.arcs, objects: { countries: { type: 'GeometryCollection', geometries: shapes } } });
out('game.json', { countries, borders: Object.fromEntries(Object.entries(borders).map(([k, v]) => [k, [...v].sort()])), schedule, waters });
console.log(`${countries.length} countries, ${Object.values(borders).reduce((n, s) => n + s.size, 0) / 2} borders, ${waters.length} waters, ${starts.length} start countries`);
