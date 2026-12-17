// The map's geometry, for blocks like the demo's.
import { describe, expect, test } from 'vitest';
import { DISTRICTS, LANE, MAP_WIDTH, STREET_X, TOP, drawGround, drawRoute, drawStreet, rounded } from './map.js';

/** A district with blocks of one height, under each other. */
const row = (ids, h = 115) => ids.map((id, i) => ({ id, y: TOP + i * (h + LANE), h }));
const blocks = {
  found: row(['f1'], 800), ready: row([1, 2, 3, 4]), applied: row([5, 6, 7]), interviewing: row([8, 9]), offer: row([10]), closed: [{ id: 'c', y: 224, h: 80 }],
};
const stop = (id, street) => ({ id, street });
/** The corners of a route, with the round parts taken out. */
const corners = (route) => [...route.path.matchAll(/Q(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const [, ready, applied, talks, offer] = STREET_X;

test('the districts stand side by side with a street between them', () => {
  expect(DISTRICTS.map((d) => d.x)).toEqual([0, 183, 403, 623, 847]);
  expect(STREET_X).toEqual([-17, 166, 386, 606, 830, 1048]);
  expect(MAP_WIDTH).toBe(1085);
});

test('corners are round, and only as round as there is room for', () => {
  expect(rounded([[0, 0], [100, 0], [100, 50]])).toBe('M0,0L90,0Q100,0 100,10L100,50');
  expect(rounded([[0, 0], [8, 0], [8, 50]])).toBe('M0,0L4,0Q8,0 8,4L8,50');
});

describe('the route', () => {
  test('past the applications, under them, up to a follow-up and over to an interview', () => {
    const route = drawRoute([stop(1, 1), stop(2, 1), stop(3, 1), stop(4, 1), stop(5, 2), stop(8, 3)], blocks);
    const under = blocks.ready.at(-1).y + 115 + TOP;
    expect(corners(route)).toEqual([[ready, 0], [ready, under], [applied, under], [applied, 0], [talks, 0]]);
    expect(route.pins.map((p) => [p.n, p.x, p.to])).toEqual([[1, 166, 183], [2, 166, 183], [3, 166, 183], [4, 166, 183], [5, 386, 403], [6, 606, 623]]);
    expect(route.pins[0].y).toBe(TOP + 57.5);
    expect(route.flag).toEqual([talks, TOP + 115 + 52]);
  });

  test('it takes the first lane after the last stop of a street', () => {
    const route = drawRoute([stop(1, 1), stop(2, 1), stop(5, 2)], blocks);
    const lane = blocks.ready[1].y + 115 + LANE / 2;
    expect(corners(route)).toEqual([[ready, 0], [ready, lane], [applied, lane]]);
    expect(route.crossings).toEqual([]); // the lane is there already
    expect(route.flag).toEqual([applied, 0]); // it ends going up
  });

  test('a follow-up that lies further down than the applications gets a street of its own', () => {
    const route = drawRoute([stop(1, 1), stop(7, 2), stop(5, 2)], { ...blocks, ready: row([1]) });
    expect(route.crossings).toEqual([{ street: 1, y: blocks.applied[2].y + 57.5 + 40 }]);
    expect(corners(route)[1]).toEqual([ready, route.crossings[0].y]);
  });

  test('a street without stops is only passed', () => {
    const route = drawRoute([stop(1, 1), stop(2, 1), stop(3, 1), stop(4, 1), stop(10, 4)], blocks);
    const under = blocks.ready.at(-1).y + 115 + TOP;
    expect(corners(route)).toEqual([[ready, 0], [ready, under], [applied, under], [applied, 0], [offer, 0]]);
  });

  test('stops that are not on the map are left out, and without any there is no route', () => {
    expect(drawRoute([stop(1, 1), stop(99, 2)], blocks).pins).toHaveLength(1);
    expect(drawRoute([stop(99, 2)], blocks)).toBeNull();
    expect(drawRoute([], blocks)).toBeNull();
  });
});

describe('the ground', () => {
  const numbers = (path) => path.match(/-?[\d.]+/g).map(Number);

  test('the water stays clear of the interviews and of what is closed', () => {
    const many = { ...blocks, interviewing: row([1, 2, 3, 4, 5, 6, 7]) };
    for (const some of [blocks, many]) {
      const { shore } = drawGround(some);
      const lowest = some.interviewing.at(-1).y + 115;
      expect(numbers(shore)[1]).toBeGreaterThan(some.closed[0].y + some.closed[0].h);
      expect(numbers(shore)[1]).toBeGreaterThan(lowest - 30);
    }
  });

  test('the streets have their names where the route leaves room', () => {
    const route = drawRoute([stop(1, 1), stop(8, 3)], blocks);
    const { names } = drawGround(blocks, route);
    expect(names.map((n) => n.text)).toEqual(['Navlen writes it', 'You send it', 'They answer', 'They decide']);
    expect(names[2].y).toBe(route.flag[1] + 92);
    expect(names.every((n, i) => n.y >= route.reach[i + 1] + 92)).toBe(true);
  });

  test('it is the same every time, and an empty district has room too', () => {
    expect(drawGround(blocks)).toEqual(drawGround(blocks));
    const empty = Object.fromEntries(Object.keys(blocks).map((k) => [k, []]));
    expect(JSON.stringify(drawGround(empty))).not.toMatch(/NaN|null|undefined/);
  });
});

test('on a phone the route goes straight down', () => {
  const street = drawStreet([row([1, 2]), [{ id: 5, y: 400, h: 100 }], []], [stop(1, 1), stop(5, 2)], 390, 20);
  expect(street.pins.map((p) => [p.n, p.y])).toEqual([[1, TOP + 57.5], [2, 450]]);
  expect(street.path).toBe('M34 20V508');
  expect(drawStreet([row([1])], [], 390, 20).path).toBe('');
});
