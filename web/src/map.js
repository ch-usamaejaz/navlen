// The map's geometry: where the streets, the parks, the water and the route run, worked out from the
// blocks that stand on it. Pure functions: numbers in, SVG paths out. Everything is in the map's own
// pixels, with (0, 0) on the middle of the top street, at the left edge of Found.
import { legsOf } from './route.js';

export const ROAD = 20; // how wide a street is
const WALK = 7; // the pavement on either side
const GAP = ROAD + 2 * WALK; // from one district to the next
export const LANE = 19; // from one block to the next
export const TOP = ROAD / 2 + WALK; // where the first block of a district stands
const FAR = 6000; // further than any screen shows

const WIDTHS = [['found', 149], ['ready', 186], ['applied', 186], ['interviewing', 190], ['offer', 184]];
/** The districts from left to right: [{ key, x, w }]. Closed lies under Offer. */
export const DISTRICTS = [];
for (const [key, w] of WIDTHS) DISTRICTS.push({ key, w, x: DISTRICTS.length ? DISTRICTS.at(-1).x + DISTRICTS.at(-1).w + GAP : 0 });
/** The middle of the street to the left of each district, and of the last one, to the right of Offer. */
export const STREET_X = [...DISTRICTS.map((d) => d.x - GAP / 2), DISTRICTS.at(-1).x + DISTRICTS.at(-1).w + GAP / 2];
/** From the first street to the edge of the last. */
export const MAP_WIDTH = STREET_X.at(-1) + ROAD - STREET_X[0];

const round = (n) => Math.round(n * 10) / 10;

/** A line through some points, with round corners. */
export function rounded(points, r = 10) {
  let d = `M${points[0].map(round)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = points.slice(i - 1, i + 2);
    const [back, on] = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])];
    const q = Math.min(r, back / 2, on / 2);
    const near = (p, length) => [b[0] + ((p[0] - b[0]) * q) / length, b[1] + ((p[1] - b[1]) * q) / length].map(round);
    d += `L${near(a, back)}Q${b.map(round)} ${near(c, on)}`;
  }
  return `${d}L${points.at(-1).map(round)}`;
}

/** The lanes under each block of a district; the last one is the street under the district. */
const lanesOf = (blocks) => blocks.map((b, i) => b.y + b.h + (i < blocks.length - 1 ? LANE / 2 : TOP));

/**
 * The route: { path, flag, pins: [{ id, n, x, y, to }], crossings }. `blocks` has the blocks of each
 * district as { id, y, h }, from top to bottom, and `stops` is in driving order. Crossings are the
 * streets the route needs that aren't there yet: [{ street, y }].
 */
export function drawRoute(stops, blocks) {
  const placed = stops.map((s, i) => ({ ...s, n: i + 1, ...blocks[DISTRICTS[s.street].key]?.find((b) => b.id === s.id) })).filter((s) => s.h);
  if (!placed.length) return null;
  const middle = (b) => b.y + b.h / 2;
  const crossings = [];
  const points = [[STREET_X[0], 0]];

  /** From the last stop on one street to the next one, along the first lane that lies low enough. */
  function across(street, lowest = 0) {
    const last = Math.max(...placed.filter((s) => s.street === street).map(middle));
    const lanes = lanesOf(blocks[DISTRICTS[street].key]);
    let y = lanes.find((lane) => lane > last && lane >= lowest + ROAD);
    if (y == null) y = lowest + 2 * ROAD;
    if (!lanes.slice(0, -1).includes(y)) crossings.push({ street, y });
    points.push([STREET_X[street], y], [STREET_X[street + 1], y]);
  }

  const legs = legsOf([...new Set(placed.map((s) => s.street))]);
  legs.forEach(({ street, down }, i) => {
    const before = legs[i - 1];
    if (!down) across(street - 1, Math.max(...placed.filter((s) => s.street === street).map(middle)));
    else if (before?.down) { across(before.street); points.push([STREET_X[before.street + 1], 0]); }
    points.push([STREET_X[street], 0]);
  });

  // The flag stands a little past the last stop.
  const last = placed.at(-1);
  const { down } = legs.at(-1);
  const flag = [STREET_X[last.street], down ? last.y + last.h + 52 : Math.max(0, last.y - 52)];
  if (down) points.push(flag);
  else points.splice(-1, 1, flag);
  return {
    path: rounded(points), flag, crossings,
    pins: placed.map((s) => ({ id: s.id, n: s.n, x: STREET_X[s.street], y: middle(s), to: DISTRICTS[s.street].x })),
    /** How far down each street the route reaches, so nothing else is written there. */
    reach: STREET_X.map((x) => Math.max(0, ...points.filter((p) => p[0] === x).map((p) => p[1]))),
  };
}

/** The same trees every time. */
function* randomFrom(seed) {
  for (let n = seed; ;) { n = (n * 16807) % 2147483647; yield (n - 1) / 2147483646; }
}

/** Trees of different sizes in a box, none of them touching: [{ x, y, r }]. */
function grove([x0, y0, x1, y1], count, seed, isFree = () => true) {
  const random = randomFrom(seed);
  const next = () => random.next().value;
  const trees = [];
  for (let tries = count * 30; tries > 0 && trees.length < count; tries--) {
    const tree = { x: round(x0 + next() * (x1 - x0)), y: round(y0 + next() * (y1 - y0)), r: round(2.6 + next() * 2.6) };
    if (isFree(tree) && !trees.some((t) => Math.hypot(t.x - tree.x, t.y - tree.y) < t.r + tree.r + 1)) trees.push(tree);
  }
  return trees;
}

const bottomOf = (blocks) => (blocks.length ? blocks.at(-1).y + blocks.at(-1).h : TOP + 80);
const PARK = 480; // the height of one piece of a park

/**
 * The ground under the blocks: paths for the streets and the lanes, the parks with their trees and a
 * footpath, the water and its depths, the names of the streets and the arrows on the top one. `blocks`
 * has the blocks of all six districts, and `route` what drawRoute made of them.
 */
export function drawGround(blocks, route = null) {
  const x = STREET_X;
  const under = (key) => bottomOf(blocks[key]) + TOP; // the street under a district
  const [ready, talks, offer] = [under('ready'), under('interviewing'), under('offer')];

  // The coast runs past Closed and along the end of Interviewing.
  const coast = Math.max(bottomOf(blocks.closed), talks - 28);
  const bay = Math.max(talks + 118, coast + 60);
  const beach = x[3] + 34;
  const shore = `M${FAR} ${coast + 4}L2600 ${coast + 4}C${x[5] + 260} ${coast + 8} ${x[5] + 120} ${coast + 50} ${x[4] + 70} ${coast + 72}S${beach + 92} ${bay + 36} ${beach + 36} ${bay + 120}S${beach + 70} ${bay + 330} ${beach - 6} ${bay + 1780}V${FAR}H${FAR}z`;
  const coastRoad = `M${FAR} ${coast - 30}L2600 ${coast - 30}C${x[5] + 250} ${coast - 26} ${x[5] + 108} ${coast + 16} ${x[4] + 52} ${coast + 40}S${beach + 62} ${bay + 10} ${x[3]} ${bay + 112}V${FAR}`;

  const streets = [
    `M${-FAR} 0H${FAR}`, ...[0, 1, 2].map((i) => `M${x[i]} ${-FAR}V${FAR}`), `M${x[3]} ${-FAR}V${bay + 112}`, `M${x[4]} ${-FAR}V${coast + 36}`, `M${x[5]} ${-FAR}V${coast + 24}`,
    `M${x[1]} ${ready}H${x[2]}`, `M${x[3]} ${talks}H${x[4]}`, `M${x[4]} ${offer}H${x[5]}`, coastRoad,
    ...(route?.crossings ?? []).map((c) => `M${x[c.street]} ${c.y}H${x[c.street + 1]}`),
  ];
  const lanes = ['ready', 'applied', 'interviewing', 'offer'].flatMap((key) => {
    const i = DISTRICTS.findIndex((d) => d.key === key);
    return lanesOf(blocks[key]).slice(0, -1).map((y) => `M${x[i]} ${y}H${x[i + 1]}`);
  });

  // A park under Ready, with a footpath through each piece of it, and a small one by the water.
  const [left, right] = [x[1] + TOP, x[2] - TOP];
  const bottom = Math.max(ready + 2 * PARK, ...Object.values(blocks).map(bottomOf)) + PARK;
  const pieces = Array.from({ length: Math.ceil((bottom - ready) / PARK) }, (_, i) => ready + TOP + i * PARK);
  const footpath = (top) => (px) => top + 96 + Math.sin(px / 34) * 16;
  const trees = pieces.flatMap((top, i) => grove([left + 10, top + 12, right - 10, top + PARK - 4], 120, 7 + i, (t) => Math.abs(t.y - footpath(top)(t.x)) > 13));
  trees.push(...grove([x[3] + TOP + 8, talks + TOP + 10, x[4] - TOP - 10, talks + TOP + 66], 26, 5));
  const STEPS = 24;
  const walks = pieces.map((top) => Array.from({ length: STEPS + 1 }, (_, i) => left + (i / STEPS) * (right - left))
    .map((px, i) => `${i ? 'L' : 'M'}${round(px)} ${round(footpath(top)(px))}`).join(''));

  // What leads from one district to the next is the name of the street between them.
  const reach = route?.reach ?? x.map(() => 0);
  const names = [
    { street: 1, from: ready + 110, text: 'Navlen writes it' }, { street: 2, from: ready + 110, text: 'You send it' },
    { street: 3, from: talks - 60, text: 'They answer' }, { street: 4, from: offer + 61, text: 'They decide' },
  ].map(({ street, from, text }) => ({ x: x[street], y: Math.max(from, reach[street] + 92), text }));
  const arrows = [x[0] + 70, x[1] + 92, x[2] + 92, x[3] + 96, x[4] + 84].filter((px) => !route || !isOnRoute(route, px));

  return {
    streets: streets.join(''), lanes: lanes.join(''), names, arrows, trees,
    parks: [`M${left} ${ready + TOP}H${right}V${FAR}H${left}z`, `M${x[3]} ${talks}H${x[4]}V${coast + 36}C${x[4]} ${coast + 36} ${beach + 62} ${bay + 10} ${x[3]} ${bay + 112}z`],
    walks: walks.join(''), shore, bottom: Math.max(...Object.values(blocks).map(bottomOf), bay + 112),
  };
}

/** Whether the route runs along the top street at some point. */
function isOnRoute(route, px) {
  const top = [...route.path.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  return top.some((p, i) => i && Math.abs(p[1]) < 1 && Math.abs(top[i - 1][1]) < 1 && (p[0] - px) * (top[i - 1][0] - px) <= 0);
}

// --- one street, for a phone ------------------------------------------------------------------------------

/** On a phone the map is one street, straight down, with the blocks to its right. */
export const PHONE = { street: 34, blocks: 62 };

/**
 * { streets, lanes, path, pins, flag } for blocks under each other: `districts` is a list of lists of
 * { id, y, h }, from top to bottom. The route starts at `from`.
 */
export function drawStreet(districts, stops, width, from) {
  const x = PHONE.street;
  const lanes = districts.flatMap((blocks) => blocks.slice(1).map((b, i) => `M${x} ${round((blocks[i].y + blocks[i].h + b.y) / 2)}H${width + ROAD}`));
  const sides = districts.filter((blocks) => blocks.length).slice(0, -1).map((blocks) => `M${-ROAD} ${round(bottomOf(blocks) + 22)}H${width + ROAD}`);
  const all = districts.flat();
  const pins = stops.map((s, i) => ({ ...all.find((b) => b.id === s.id), n: i + 1 })).filter((p) => p.h).map((p) => ({ id: p.id, n: p.n, x, y: p.y + p.h / 2, to: PHONE.blocks }));
  const flag = pins.length ? [x, pins.at(-1).y + 58] : null;
  return { streets: `M${x} ${-FAR}V${FAR}${sides.join('')}`, lanes: lanes.join(''), pins, flag, path: flag ? `M${x} ${from}V${round(flag[1])}` : '' };
}
