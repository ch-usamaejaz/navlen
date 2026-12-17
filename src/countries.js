import { escapeRe, stripAccents } from './words.js';

// How postings say where a job is: a country's name, a short form of it, or just a city. The
// country filter (GET /api/search) and the home-country rules (src/filters.js) read it. A country
// that isn't here goes by its own name.
export const PLACES = {
  Worldwide: ['Worldwide', 'Remote', 'Anywhere', 'Global', 'Any location', 'Fully Remote'],
  Remote: ['Remote', 'Worldwide', 'Anywhere'],
  'United States': ['United States', 'USA', 'U.S.', 'U.S.A', 'New York', 'San Francisco', 'Los Angeles', 'Seattle', 'Boston', 'Austin', 'Chicago', 'Denver', 'Atlanta', 'Texas', 'California', ', CA', ', NY', ', WA', ', MA', ', TX', ', IL', ', FL', ', CO'],
  'United Kingdom': ['United Kingdom', 'England', 'Scotland', 'Wales', 'London', 'Manchester', 'Edinburgh', 'Bristol', 'Cambridge', 'Birmingham', 'Leeds', 'Glasgow', 'Belfast', 'Cardiff', 'Oxford', 'Brighton', 'Liverpool', 'Nottingham', 'Sheffield', 'Southampton', 'Newcastle upon Tyne', ', UK'],
  Germany: ['Germany', 'Deutschland', 'Berlin', 'Munich', 'München', 'Hamburg', 'Frankfurt', 'Köln', 'Cologne', 'Düsseldorf', 'Stuttgart'],
  Netherlands: ['Netherlands', 'Nederland', 'Holland', 'Amsterdam', 'Rotterdam', 'Utrecht', 'Eindhoven', 'The Hague', 'Den Haag', 'Groningen', 'Almere', 'Schiphol'],
  Ireland: ['Ireland', 'Dublin', 'Cork', 'Galway'],
  France: ['France', 'Paris', 'Lyon', 'Marseille', 'Toulouse', 'Nice', 'Bordeaux'],
  Spain: ['Spain', 'España', 'Madrid', 'Barcelona', 'Valencia', 'Seville', 'Bilbao'],
  Italy: ['Italy', 'Italia', 'Milan', 'Milano', 'Rome', 'Roma', 'Turin', 'Torino', 'Bologna'],
  Switzerland: ['Switzerland', 'Schweiz', 'Suisse', 'Zurich', 'Zürich', 'Geneva', 'Basel', 'Bern', 'Lausanne'],
  Austria: ['Austria', 'Österreich', 'Vienna', 'Wien', 'Graz', 'Salzburg'],
  Belgium: ['Belgium', 'België', 'Belgique', 'Brussels', 'Bruxelles', 'Antwerp', 'Ghent'],
  Poland: ['Poland', 'Polska', 'Warsaw', 'Warszawa', 'Krakow', 'Kraków', 'Wrocław', 'Wroclaw', 'Gdansk', 'Gdańsk'],
  Canada: ['Canada', 'Toronto', 'Vancouver', 'Montreal', 'Ottawa', 'Calgary', 'Edmonton', 'Waterloo'],
  Australia: ['Australia', 'Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide'],
  'New Zealand': ['New Zealand', 'Auckland', 'Wellington', 'Christchurch'],
  Singapore: ['Singapore'],
  UAE: ['UAE', 'United Arab Emirates', 'Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman'],
  'Saudi Arabia': ['Saudi Arabia', 'Riyadh', 'Jeddah', 'Dammam', 'NEOM'],
  Brazil: ['Brazil', 'Brasil', 'São Paulo', 'Sao Paulo', 'Rio de Janeiro', 'Belo Horizonte'],
  Mexico: ['Mexico', 'México', 'Mexico City', 'Guadalajara', 'Monterrey'],
  'South Africa': ['South Africa', 'Cape Town', 'Johannesburg', 'Pretoria', 'Durban'],
};

/** What a posting's location may say for a country. */
export const placesOf = (country) => PLACES[country] ?? [country];

// The short forms only count in capitals: "join us" isn't a country.
const SHORT = { 'United States': 'US', 'United Kingdom': 'UK' };
export const shortName = (country) => SHORT[country] ?? null;

const NAMES = {
  us: 'United States', usa: 'United States', 'u.s.': 'United States', 'u.s.a.': 'United States', 'united states of america': 'United States',
  uk: 'United Kingdom', 'u.k.': 'United Kingdom', 'great britain': 'United Kingdom', england: 'United Kingdom', scotland: 'United Kingdom', wales: 'United Kingdom',
  'united arab emirates': 'UAE', 'the netherlands': 'Netherlands', holland: 'Netherlands', deutschland: 'Germany',
};
/** A country under the one name the rest of Navlen knows it by. */
export const countryName = (name) => NAMES[String(name).trim().toLowerCase()] ?? String(name).trim();

// --- the country of a location ----------------------------------------------------------------------
// For the countries that publish who can sponsor a visa (src/sponsor-lists.js). A city alone only looks
// like one of them: "Cambridge, MA" isn't in the United Kingdom, so the region or code after it decides.

const list = (text) => text.split('|');
/** Its name and its regions say the country outright. Codes only count in capitals, and a region's only after a comma. */
export const REGIONS = {
  'United States': {
    names: list('United States|U.S.|U.S.A.|USA|Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Wisconsin|Wyoming|District of Columbia'),
    cities: ['NYC', 'SF', 'Bay Area', 'Manhattan', 'Brooklyn', 'Washington'],
    codes: ['US'],
    // Without AR, DE, ID and IN: after a city those mean Argentina, Germany, Indonesia and India.
    regionCodes: list('AL|AK|AZ|CA|CO|CT|DC|FL|GA|HI|IA|IL|KS|KY|LA|MA|MD|ME|MI|MN|MO|MS|MT|NC|ND|NE|NH|NJ|NM|NV|NY|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VA|VT|WA|WI|WV|WY'),
  },
  'United Kingdom': { names: list('United Kingdom|Great Britain|England|Scotland|Wales|Northern Ireland'), codes: ['UK', 'GB', 'GBR'] },
  Canada: {
    names: list('Canada|Alberta|British Columbia|Manitoba|New Brunswick|Newfoundland|Nova Scotia|Ontario|Prince Edward Island|Quebec|Saskatchewan'),
    codes: ['CAN'],
    regionCodes: list('AB|BC|MB|NB|NS|ON|PE|QC|SK'),
  },
  Ireland: { names: ['Ireland'], codes: ['IE'] },
  Netherlands: { names: list('Netherlands|Nederland|Noord-Holland|Zuid-Holland|North Holland|South Holland|Noord-Brabant|Gelderland|Overijssel|Flevoland'), codes: ['NL'] },
};

const known = new Map([['new south wales', { country: null, kind: 'says' }]]); // in Australia, whatever its last word
for (const [country, { names, cities = [], codes, regionCodes = [] }] of Object.entries(REGIONS)) {
  const add = (words, kind) => {
    for (const w of words.map((word) => stripAccents(word).toLowerCase())) if (!known.has(w)) known.set(w, { country, kind });
  };
  add(names, 'says');
  add(codes, 'code');
  add(regionCodes, 'region');
  add([...cities, ...placesOf(country).filter((w) => !w.startsWith(','))], 'city');
}
const KNOWN_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...known.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'giu');

/** Which of the countries in REGIONS a location is in: none for "Remote", two for "London, UK; New York, NY". */
export function countriesIn(location) {
  const text = stripAccents(location);
  const places = [];
  for (const { 0: word, index } of text.matchAll(KNOWN_RE)) {
    let { country, kind } = known.get(word.toLowerCase());
    const afterComma = /,\s*$/.test(text.slice(0, index));
    if (kind === 'code' || kind === 'region') {
      if (word !== word.toUpperCase()) continue; // "or", "me"
      if (word === 'NL' && /^[\s,]*Canada/.test(text.slice(index + 2))) continue; // Newfoundland
      // CA is Canada, too: in "Toronto, ON, CA", and where it doesn't follow a city.
      if (word === 'CA' && (!afterComma || places.at(-1)?.country === 'Canada')) country = 'Canada';
      else if (kind === 'region' && !afterComma) continue;
    }
    places.push({ country, kind, from: index, to: index + word.length });
  }
  const meant = places.filter((p, i) => {
    const next = places[i + 1];
    const settled = p.kind === 'city' && next && next.kind !== 'city' && /^[\s,(]*$/.test(text.slice(p.to, next.from));
    return p.country && (!settled || next.country === p.country);
  });
  return [...new Set(meant.map((p) => p.country))];
}
