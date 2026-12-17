// Where a job is, for its panel: the streets around the middle of the city, and what time it is there.
// Which city a posting means comes from Open-Meteo's place search (GeoNames), the streets from OpenFreeMap
// (OpenStreetMap). Each city is asked for once, by this computer and with nothing but its name, and kept
// in MySQL. A map is only shown when there's no doubt about the city.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { getDb } from './db.js';
import { fetchJson, request } from './http.js';
import { stripAccents } from './words.js';

const plain = (s) => stripAccents(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const list = (text) => text.split('|');

// --- which city a posting means ------------------------------------------------------------------------

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
/** Whether two capitals are a country's code today: not "DD", and "UK" goes by GB. */
const isCountry = (code) => /^[A-Z]{2}$/.test(code) && regionNames.of(code) !== code && new Intl.Locale(`und-${code}`).region === code;
const COUNTRY_CODES = new Map();
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
for (const code of LETTERS.flatMap((a) => LETTERS.map((b) => a + b))) if (isCountry(code)) COUNTRY_CODES.set(plain(regionNames.of(code)), code);
for (const [code, names] of Object.entries({
  US: 'usa|u s|u s a|united states of america', GB: 'uk|u k|great britain|england|scotland|wales|northern ireland', IE: 'republic of ireland',
  NL: 'nederland|holland|the netherlands', DE: 'deutschland', AT: 'osterreich', CH: 'schweiz|suisse', BE: 'belgie|belgique', FR: 'republique francaise',
  ES: 'espana', IT: 'italia', PL: 'polska', SE: 'sverige', DK: 'danmark', NO: 'norge', FI: 'suomi', CZ: 'czech republic|cesko', TR: 'turkey|turkiye',
  BR: 'brasil', MX: 'mexico', AE: 'uae', KR: 'korea|republic of korea', HK: 'hong kong', RU: 'russian federation', VN: 'viet nam',
})) for (const name of list(names)) COUNTRY_CODES.set(name, code);

const STATES = {
  US: Object.fromEntries(list('AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming').map((s) => [s.slice(0, 2), s.slice(3)])),
  CA: Object.fromEntries(list('AB Alberta|BC British Columbia|MB Manitoba|NB New Brunswick|NL Newfoundland and Labrador|NS Nova Scotia|ON Ontario|PE Prince Edward Island|QC Quebec|SK Saskatchewan').map((s) => [s.slice(0, 2), s.slice(3)])),
};
/** What a part of a location can stand for: [[country, state or province]], its name or code read both ways. */
function regionsCalled(part) {
  const states = Object.entries(STATES).flatMap(([country, all]) => Object.entries(all)
    .filter(([code, state]) => plain(state) === plain(part) || code === part).map(([, state]) => [country, state]));
  const country = COUNTRY_CODES.get(plain(part)) ?? (isCountry(part) ? part : null);
  return country ? [...states, [country, null]] : states;
}

/** Cities that share their name with a country or a state. */
const ALSO_CITIES = new Set(['singapore', 'luxembourg', 'monaco', 'hong kong', 'new york', 'washington', 'quebec', 'mexico city', 'kuwait city']);
/** What people there call a city the place search only knows by its English name. */
const ENGLISH = Object.fromEntries(list('warszawa Warsaw|wien Vienna|den haag The Hague|s gravenhage The Hague|goteborg Gothenburg|bangalore Bengaluru|lisboa Lisbon|milano Milan|roma Rome|torino Turin|firenze Florence|napoli Naples|venezia Venice|genova Genoa|praha Prague|kobenhavn Copenhagen|bruxelles Brussels|brussel Brussels|antwerpen Antwerp|gent Ghent|geneve Geneva|bucuresti Bucharest|beograd Belgrade|athina Athens|moskva Moscow|kyiv Kyiv|kiev Kyiv|krakow Krakow|lodz Lodz|nyc New York|new york city New York|washington dc Washington|sf San Francisco|bombay Mumbai|gurgaon Gurugram|saigon Ho Chi Minh City|ciudad de mexico Mexico City|sao paulo Sao Paulo')
  .map((s) => { const at = s.search(/ \p{Lu}/u); return [s.slice(0, at), s.slice(at + 1)]; }));

/** Words around a city's name that say how or roughly where you'd work. "IN" and "OR" are states. */
const AROUND = /\b(?:fully|100%|remote(?:ly)?|hybrid|on[ -]?site|in[ -]?office|office|flexible|working|based|greater|metropolitan|metro|bay area|area|region|central|downtown|inner|city of(?: the)?|the city|hq|headquarters?)\b/giu;
const JOINING = /\b(?:in|within|across)\b/g;
const NOWHERE = new Set(list('worldwide|anywhere|global|world|international|emea|apac|apj|latam|europe|eu|european union|americas|north america|south america|latin america|africa|asia|middle east|nordics|benelux|dach|n a|na|multiple locations|multiple|various|various locations|any|any location|home|home office|tbd|location'));

/**
 * The cities a location can mean, in the order to try them: [{ city, within }]. `within` has one entry per
 * country or state the posting adds, each with what it can stand for: "Berlin, DE" is in Germany or in
 * Delaware. A location with only a country gives { city: null, country }.
 */
export function citiesIn(location) {
  const out = [];
  for (const place of String(location ?? '').split(/[;|•/+&]|\b(?:or|and)\b/).slice(0, 4)) {
    const parts = place.split(/[,()[\]:]|\s[-–—]\s/).map((p) => p.replace(AROUND, ' ').replace(JOINING, ' ').replace(/\s+/g, ' ').trim())
      .filter((p) => /\p{L}{2}/u.test(p) && !NOWHERE.has(plain(p)));
    const cities = [];
    const within = [];
    for (const part of parts) {
      const regions = regionsCalled(part);
      if (!regions.length || (!cities.length && ALSO_CITIES.has(plain(part)))) cities.push(ENGLISH[plain(part)] ?? part);
      else within.push(regions);
    }
    const countries = new Set(within.flat().map(([country]) => country));
    if (!cities.length && countries.size === 1) out.push({ city: null, country: [...countries][0] });
    for (const city of cities.slice(0, 2)) out.push({ city, within });
  }
  return out;
}

/** The one place the search can mean, or null: the biggest there, when no other comes near it in size. */
export function certainPlace(results, { city, within = [] }) {
  const people = (r) => Number(r.population ?? 0);
  const isIn = (r) => within.every((regions) => regions.some(([country, state]) => r.country_code === country && (!state || plain(r.admin1) === plain(state))));
  const there = results.filter((r) => /^PPL/.test(r.feature_code ?? '') && isIn(r));
  const exact = there.filter((r) => plain(r.name) === plain(city));
  const [top, next] = (exact.length ? exact : there).toSorted((a, b) => people(b) - people(a));
  if (!top || people(top) < (!within.length ? 100_000 : exact.length ? 0 : 15_000)) return null;
  return next && people(next) * 3 > people(top) ? null : top;
}

/** The time zone of a country that has only one, or null. */
export function onlyTimeZone(country) {
  if (!country) return null;
  const locale = new Intl.Locale(`und-${country}`);
  const zones = locale.getTimeZones?.() ?? locale.timeZones ?? [];
  return zones.length === 1 ? zones[0] : null;
}

// --- the streets --------------------------------------------------------------------------------------------

const ZOOM = 14;
// The piece of city a map shows: 980 by 610 metres around its middle, in units of 70 cm.
export const MAP = { width: 1400, height: 870, metres: 980 };
const MARGIN = 24; // outlines go on past the edge, so no cut shows

/** A ring cut off at the edges of the map. */
export function cutRing(ring) {
  const edge = (points, k, limit, isIn) => points.flatMap((a, i) => {
    const b = points[(i + 1) % points.length];
    const out = isIn(a[k]) ? [a] : [];
    if (isIn(a[k]) !== isIn(b[k])) {
      const t = (limit - a[k]) / (b[k] - a[k]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    return out;
  });
  let r = edge(ring, 0, -MARGIN, (v) => v >= -MARGIN);
  r = edge(r, 0, MAP.width + MARGIN, (v) => v <= MAP.width + MARGIN);
  r = edge(r, 1, -MARGIN, (v) => v >= -MARGIN);
  return edge(r, 1, MAP.height + MARGIN, (v) => v <= MAP.height + MARGIN);
}

/** Points as a short SVG path: whole units, each step from the one before. */
export function toPath(points, close = false) {
  let [x, y] = points[0].map(Math.round);
  const start = `M${x} ${y}`;
  let steps = '';
  for (const p of points.slice(1)) {
    const [nx, ny] = p.map(Math.round);
    if (nx === x && ny === y) continue;
    steps += `${steps && nx >= x ? ' ' : ''}${nx - x}${ny >= y ? ' ' : ''}${ny - y}`;
    [x, y] = [nx, ny];
  }
  return steps ? `${start}l${steps}${close ? 'z' : ''}` : '';
}

const touches = (points) => {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return Math.max(...xs) > -MARGIN && Math.min(...xs) < MAP.width + MARGIN && Math.max(...ys) > -MARGIN && Math.min(...ys) < MAP.height + MARGIN;
};

const STREETS = {
  main: ['motorway', 'trunk', 'primary', 'secondary'], street: ['tertiary', 'minor', 'busway'], lane: ['service', 'path', 'track'], rail: ['rail', 'transit'],
};
const streetKind = (kind) => Object.keys(STREETS).find((k) => STREETS[k].includes(kind));

let tileAddress = null; // it has a date in it, so it changes when the map does
async function fetchTile(x, y) {
  tileAddress ??= (await fetchJson('https://tiles.openfreemap.org/planet', { retries: 1 })).tiles[0];
  try {
    const { body } = await request(tileAddress.replace('{z}', ZOOM).replace('{x}', x).replace('{y}', y), { as: 'bytes', retries: 1 });
    return new VectorTile(new PbfReader(body));
  } catch (e) {
    tileAddress = null;
    throw e;
  }
}

/** The outlines around a point: { water, park, building, main, street, lane, rail }, each an SVG path. */
export async function cutMap(latitude, longitude, getTile = fetchTile) {
  const sin = Math.sin(latitude * Math.PI / 180);
  const across = (longitude + 180) / 360 * 2 ** ZOOM; // in tiles
  const down = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 2 ** ZOOM;
  const tileMetres = 40_075_016.7 * Math.cos(latitude * Math.PI / 180) / 2 ** ZOOM;
  const unit = MAP.width * tileMetres / MAP.metres; // map units in one tile
  const left = across - MAP.width / 2 / unit;
  const top = down - MAP.height / 2 / unit;

  const map = { water: '', park: '', building: '', main: '', street: '', lane: '', rail: '' };
  for (let x = Math.floor(left); x <= Math.floor(left + MAP.width / unit); x++) {
    for (let y = Math.floor(top); y <= Math.floor(top + MAP.height / unit); y++) {
      const tile = await getTile(x, y);
      const each = (name, use) => {
        const layer = tile.layers[name];
        for (let i = 0; i < (layer?.length ?? 0); i++) {
          const shape = layer.feature(i);
          use(shape, shape.loadGeometry().map((line) => line.map((p) => [(x - left + p.x / layer.extent) * unit, (y - top + p.y / layer.extent) * unit])));
        }
      };
      const area = (into) => (_shape, rings) => {
        for (const ring of rings) {
          const cut = touches(ring) ? cutRing(ring.slice(0, -1)) : [];
          if (cut.length > 2) map[into] += toPath(cut, true);
        }
      };
      each('water', area('water'));
      each('landcover', (shape, rings) => ['grass', 'wood'].includes(shape.properties.class) && area('park')(shape, rings));
      each('park', area('park'));
      each('building', area('building'));
      each('transportation', (shape, lines) => {
        const kind = streetKind(shape.properties.class);
        if (!kind || shape.type !== 2 || shape.properties.brunnel === 'tunnel') return;
        for (const line of lines) if (touches(line)) map[kind] += toPath(line);
      });
    }
  }
  return map;
}

// --- a job's place --------------------------------------------------------------------------------------------

const keyOf = ({ city, within }) => [plain(city), ...within.map((regions) => regions.map(([country, state]) => (state ? `${plain(state)} ${country}` : country)).join('/'))].join(', ').slice(0, 160);

async function search({ city, within }) {
  const countries = new Set(within.flat().map(([country]) => country));
  const params = new URLSearchParams({ name: city, count: '20', language: 'en', format: 'json', ...(countries.size === 1 && { countryCode: [...countries][0] }) });
  return (await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { retries: 1 })).results ?? [];
}

/** A city with its map, from MySQL or else looked up, or null when it isn't certain which one is meant. */
async function loadCity(at) {
  const p = await getDb();
  const key = keyOf(at);
  const [[known]] = await p.query('SELECT name, country, timezone, latitude, longitude, map FROM city_maps WHERE city_key = ?', [key]);
  if (known && (known.map || !known.name)) return known.name ? known : null;
  const place = known ? null : certainPlace(await search(at), at);
  const city = known ?? { name: place?.name ?? null, country: place?.country_code ?? null, timezone: place?.timezone ?? null, latitude: place?.latitude ?? null, longitude: place?.longitude ?? null };
  // A city counts even when its streets can't be fetched now. The next one to ask tries those again.
  if (city.name) city.map = await cutMap(Number(city.latitude), Number(city.longitude)).then(JSON.stringify, () => null);
  await p.query(
    `INSERT INTO city_maps (city_key, name, country, timezone, latitude, longitude, map) VALUES (?)
     ON DUPLICATE KEY UPDATE map = VALUES(map), looked_up_at = NOW()`,
    [[key, city.name, city.country, city.timezone, city.latitude, city.longitude, city.map ?? null]]
  );
  return city.name ? city : null;
}

/**
 * Where a job is: { city, country, timezone, map }, each null when it isn't certain. A remote job has no
 * city to show, only the time in the one its team is in.
 */
export async function placeOf({ location, workMode }) {
  const tries = citiesIn(location);
  for (const at of tries.filter((t) => t.city)) {
    const found = await loadCity(at);
    if (!found) continue;
    const isRemote = workMode === 'remote';
    return {
      city: isRemote ? null : found.name, country: regionNames.of(found.country), timezone: found.timezone,
      map: isRemote || !found.map ? null : { width: MAP.width, height: MAP.height, metres: MAP.metres, ...JSON.parse(found.map) },
    };
  }
  const country = tries.find((t) => t.country)?.country ?? null;
  return { city: null, country: country && regionNames.of(country), timezone: onlyTimeZone(country), map: null };
}

/** Fetch the maps these jobs will show, so opening one needn't wait for it. Returns how many were new. */
export async function fetchMaps(jobs) {
  const p = await getDb();
  const countMaps = async () => Number((await p.query('SELECT COUNT(map) AS n FROM city_maps'))[0][0].n);
  const before = await countMaps();
  for (const job of jobs) if (job.workMode !== 'remote') await placeOf(job).catch(() => {}); // one at a time: nobody is waiting
  return (await countMaps()) - before;
}
