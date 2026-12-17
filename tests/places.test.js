// Which city a posting means, and the map cut out around it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP, certainPlace, citiesIn, cutMap, cutRing, onlyTimeZone, toPath } from '../src/places.js';

const cities = (location) => citiesIn(location).map((c) => c.city);

test('citiesIn: the city without what is written around it', () => {
  for (const [location, expected] of [
    ['Hybrid - San Francisco, New York City', ['San Francisco', 'New York']],
    ['The City, Central London', ['London']], ['Greater London, England, United Kingdom', ['London']], ['San Francisco Bay Area', ['San Francisco']],
    ['Cape Town, South Africa (Hybrid)', ['Cape Town']], ['Amsterdam / Utrecht', ['Amsterdam', 'Utrecht']], ['London and Manchester', ['London', 'Manchester']],
    ['Remote, US - New York', ['New York']], ['Warszawa, Polska', ['Warsaw']], ['Den Haag, NL', ['The Hague']], ['Singapore', ['Singapore']],
    ['Worldwide', []], ['Remote in Europe', []], ['N/A', []], ['', []], [null, []],
  ]) assert.deepEqual(cities(location), expected, String(location));
});

test('citiesIn: only a country, or a state of one', () => {
  assert.deepEqual(citiesIn('Remote (UK)'), [{ city: null, country: 'GB' }]);
  assert.deepEqual(citiesIn('Remote within Germany'), [{ city: null, country: 'DE' }]);
  assert.deepEqual(citiesIn('Remote, OR'), [{ city: null, country: 'US' }]);
  assert.deepEqual(citiesIn('Georgia'), [], 'a country or a state: nobody can say');
});

test('citiesIn: a code of two letters can be a state or a country', () => {
  assert.deepEqual(citiesIn('Berlin, DE'), [{ city: 'Berlin', within: [[['US', 'Delaware'], ['DE', null]]] }]);
  assert.deepEqual(citiesIn('Portland, OR'), [{ city: 'Portland', within: [[['US', 'Oregon']]] }]);
  assert.deepEqual(citiesIn('Toronto, ON, CA')[0].within, [[['CA', 'Ontario']], [['US', 'California'], ['CA', null]]]);
});

const town = (name, country, admin1, population, code = 'PPL') => ({ name, country_code: country, admin1, population, feature_code: code });

test('certainPlace: one place, or none at all', () => {
  const cambridge = [town('Cambridge', 'GB', 'England', 145_674), town('Cambridge', 'CA', 'Ontario', 129_920), town('Cambridge', 'US', 'Massachusetts', 110_402)];
  const find = (location, results) => { const p = certainPlace(results, citiesIn(location)[0]); return p && `${p.name}, ${p.country_code}`; };
  assert.equal(find('Cambridge', cambridge), null, 'three of about the same size');
  assert.equal(find('Cambridge, UK', cambridge), 'Cambridge, GB');
  assert.equal(find('Cambridge, MA', cambridge), 'Cambridge, US');
  assert.equal(find('Berlin, DE', [town('Berlin', 'DE', 'State of Berlin', 3_426_354), town('Berlin', 'US', 'New Hampshire', 9_367)]), 'Berlin, DE');
  assert.equal(find('Wren', [town('Wren', 'US', 'Alabama', 217)]), null, 'a village nobody named a country for');
  assert.equal(find('Sky, Netherlands', [town('Sky', 'NL', 'Gelderland', 0, 'PRK')]), null, 'a park is no town');
  assert.equal(find('Milan, Italy', [town('Milano', 'IT', 'Umbria', 40), town('Milan', 'IT', 'Lombardy', 1_371_498)]), 'Milan, IT');
  assert.equal(find('Milan, Italy', []), null);
});

test('onlyTimeZone: for a country that has one', () => {
  assert.equal(onlyTimeZone('NL'), 'Europe/Amsterdam');
  assert.equal(onlyTimeZone('US'), null);
  assert.equal(onlyTimeZone(null), null);
});

test('outlines: cut at the edge, and written short', () => {
  assert.equal(toPath([[0, 0], [10, 0], [10, 4.4], [10, 4.2], [3, -2]], true), 'M0 0l10 0 0 4-7-6z');
  assert.equal(toPath([[5, 5], [5.2, 5.1]]), '', 'nothing left of it once rounded');
  const around = cutRing([[-5000, -5000], [5000, -5000], [5000, 5000], [-5000, 5000]]);
  assert.deepEqual([Math.min(...around.map((p) => p[0])), Math.max(...around.map((p) => p[0]))], [-24, MAP.width + 24]);
  assert.deepEqual([Math.min(...around.map((p) => p[1])), Math.max(...around.map((p) => p[1]))], [-24, MAP.height + 24]);
  assert.deepEqual(cutRing([[-90, -90], [-80, -90], [-80, -80]]), []);
});

test('cutMap: what a tile has, by kind, with the place in the middle', async () => {
  const layer = (...shapes) => ({ length: shapes.length, extent: 4096, feature: (i) => ({ type: shapes[i].type ?? 3, properties: shapes[i].properties ?? {}, loadGeometry: () => shapes[i].lines }) });
  const square = (x, y, size) => [{ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size }, { x, y }];
  const line = { type: 2, lines: [[{ x: 0, y: 2048 }, { x: 4096, y: 2048 }]] };
  const asked = [];
  // The middle of tile 8192, 8192 is a little south-east of 0° 0°.
  const half = 180 / 2 ** 14;
  const map = await cutMap(-half, half, async (x, y) => {
    asked.push(`${x},${y}`);
    return { layers: {
      water: layer({ lines: [square(2000, 2000, 96)] }),
      building: layer({ lines: [square(0, 0, 10)] }), // far from the middle
      landcover: layer({ properties: { class: 'grass' }, lines: [square(2100, 2100, 50)] }, { properties: { class: 'sand' }, lines: [square(2000, 2000, 96)] }),
      transportation: layer({ ...line, properties: { class: 'primary' } }, { ...line, properties: { class: 'rail', brunnel: 'tunnel' } }, { ...line, properties: { class: 'ferry' } }),
    } };
  });
  assert.deepEqual(asked, ['8192,8192']);
  assert.match(map.water, /^M6\d\d 3\d\dl\d+ 0 0 \d+-\d+ 0z$/);
  assert.match(map.park, /^M.*z$/);
  assert.match(map.main, /^M-?\d+ 435l\d+ 0$/);
  assert.deepEqual([map.building, map.rail, map.lane, map.street], ['', '', '', '']);
});
