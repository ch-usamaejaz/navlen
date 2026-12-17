// The demo's companies, jobs and letters. All of them are invented.

// ---------------------------------------------------------------------------------------------
// Letters that were written for one job. The others come from a template (see demo.js).

const LETTERS = {
  kadijk: `Dear Kadijk team,

Your warehouse teams pack by the minute, and your posting says their screens can't keep up any more. That's the kind of problem I like most.

At Tidewell Pay I rebuilt the dashboard our merchants work in all day, in Vue 3 and TypeScript. Pages that took 4.1 seconds now open in 1.3. I also built the Node.js services behind it, which handle 2 million transactions a month. Before that, at Orchardline, I moved order processing to queued workers on AWS, and the checkout timeouts at peak stopped.

You ask for Kubernetes. I've worked with containers for years, but someone else ran the cluster, so I'd be learning that part with you.

I live in Cape Town and would move to Amsterdam for this role. I could start in March.

I'd be glad to show you the dashboard and talk through what I would do differently today.

Kind regards,
Sam Rivera`,
  fennelly: `Dear Fennelly Health team,

People open your app when they're worried, often on an old phone and with one hand free. A slow or confusing screen costs them more than a few seconds.

At Tidewell Pay I rebuilt the merchant dashboard in Vue 3 and Pinia, and page loads dropped from 4.1 s to 1.3 s. I added contract tests as well, so a change in the API fails in our pipeline and not in front of a customer.

You ask for someone who has led accessibility audits. I haven't, so I'd be learning that part from your team.

I live in Cape Town and would need a work permit. I'd move to Dublin as soon as it's there.

I'd like to hear which screen gives your patients the most trouble today.

Kind regards,
Sam Rivera`,
  pelham: `Dear Pelham Energy team,

A home battery that charges at the wrong minute costs more than it saves. Your posting asks for people who want to be exact about that, and I do.

At Tidewell Pay I built the Node.js and TypeScript services behind merchant payouts: 2 million transactions a month at 99.95% uptime, where paying twice isn't an option. Releases that took a day now take 40 minutes.

You move meter readings with Kafka. I've built on queues before, with SQS and Lambda, but not on Kafka itself, so that would be new to me.

I live in Cape Town and would need visa sponsorship to work in London.

I'd be glad to talk about how you keep prices and batteries in step.

Kind regards,
Sam Rivera`,
  okafor: `Dear Okafor Pay team,

A market stall that can take a card sells more on the days when nobody carries cash. I like that your product starts there.

I work on the other end of such a payment. At Tidewell Pay I build the Node.js and TypeScript services that pay merchants out: 2 million transactions a month at 99.95% uptime. I also rebuilt the dashboard those merchants use, and its pages now open in 1.3 seconds instead of 4.1.

Your posting asks for someone who helps others grow. At Orchardline I mentored three junior engineers through their first production releases, and I'd like to do that again.

I'd be glad to talk whenever it suits you.

Kind regards,
Sam Rivera`,
};

const KADIJK_POSTING = `Kadijk makes the software that warehouses run on: what to pick, where it lies and which box it goes in. Every minute, people in 60 warehouses pack by our screens. They have grown faster than those screens can keep up with, and that's what we'd like your help with.

What you'll do

- Rebuild the packing screen in Vue 3 and TypeScript, so it answers before a packer can look up.
- Split the Node.js services behind it, one warehouse at a time, without a night of downtime.
- Spend a day a month on a warehouse floor. You'll learn more there than from our tickets.

What we're looking for

- 6+ years of building web products, with TypeScript, Vue 3 and Node.js.
- You know your way around PostgreSQL and AWS, and CI/CD is a habit.
- Kubernetes is a plus. We run everything on it.
- You say what you think, and you write it down clearly.

What you get

- A salary of €75,000 - €90,000 per year, and 28 days off.
- Two days a week at our office in Amsterdam, close to the station.
- We're a recognised sponsor, and we help with the visa and the move.`;

// ---------------------------------------------------------------------------------------------
// Interview prep for the job with a call coming up. Like Gemini's, it claims nothing the resume doesn't.

const PREP = {
  technicalQuestions: [
    { topic: 'Readings', q: 'Meter readings arrive late, twice or not at all. How do you store them?',
      a: 'I\'d key every reading by its meter and its minute, so a second copy replaces the first instead of adding to it, and mark what was estimated until the real one arrives. I\'ve run the Node.js and TypeScript services behind merchant payouts at Tidewell Pay, with 2 million transactions a month, so I know how often a network call arrives twice.' },
    { topic: 'Queues', q: 'What belongs in a database transaction, and what on a queue?',
      a: 'Whatever must be true together goes in one transaction; whatever can happen a moment later goes on a queue. At Orchardline I moved order processing to queued workers on AWS, with SQS and Lambda, and the checkout timeouts at peak stopped.' },
    { topic: 'Releases', q: 'How do you change a service other teams depend on?',
      a: 'With contract tests, so a breaking change fails in the pipeline and not in production. I added them at Tidewell Pay together with a GitHub Actions pipeline, and a release went from a day to 40 minutes.' },
    { topic: 'PostgreSQL', q: 'A report over a year of readings has become slow. Where do you look first?',
      a: 'At the query plan, before any code: a missing index or a scan of old rows explains most of it. Then at what else holds locks on the same table. Only after that would I think about a read replica or a summary table.' },
  ],
  behavioralQuestions: [
    { q: 'Tell us about something you improved that users noticed.',
      a: 'The merchant dashboard at Tidewell Pay took 4.1 seconds to load. I rebuilt it in Vue 3 and Pinia, and measured as I went. Pages now load in 1.3 seconds.' },
    { q: 'How do you help someone with less experience?',
      a: 'At Orchardline I mentored three junior engineers through their first production releases. I\'d tell how one of them went, from the first small change to the release.' },
  ],
  studyTopics: [
    'How the day-ahead power market works: auctions, hours and prices', 'Partitions and indexes for time series in PostgreSQL',
    'Idempotency keys and retries between services', 'What a grid operator asks of a wind farm',
  ],
  talkingPoints: [
    'Payouts at Tidewell Pay: 2 million transactions a month at 99.95% uptime',
    'You built both sides of a product: the services and the dashboard',
    'Releases that went from a day to 40 minutes',
  ],
  questionsToAsk: [
    'Which forecast is wrong most often, and what does that cost?', 'Who decides that a change is safe to release?',
    'How do the platform and trading teams share on-call?',
  ],
};

// ---------------------------------------------------------------------------------------------
// The jobs with a story. `column` is the district each stands in; `list` jobs aren't on the map. Of its
// posting: `up` is how many days it has been there, `back` the days before now it was there before, and
// `gone` how many days ago it was taken down.

export const JOBS = [
  // Ready: the applications this morning's run wrote.
  { key: 'kadijk', company: 'Kadijk', title: 'Senior Full-Stack Engineer', location: 'Amsterdam, Netherlands', mode: 'hybrid', source: 'greenhouse',
    about: 'makes the software that warehouses run on', keywords: ['TypeScript', 'Vue 3', 'Node.js', 'PostgreSQL', 'AWS', 'CI/CD', 'Kubernetes'], missing: ['Kubernetes'],
    score: 91, pro: 93, visa: 'likely', loc: 'relocation', pay: [75000, 90000, 'EUR'], posting: KADIJK_POSTING, letter: LETTERS.kadijk, alsoOn: 'linkedin_alerts',
    note: 'The Vue and Node.js screens you build for merchants are what this team needs for its packers. Kubernetes is the only gap.', column: 'ready',
    summary: 'Senior full-stack engineer with 9 years of building products in Vue 3, TypeScript and Node.js, most recently a dashboard that merchants work in all day and the services behind it. Ships on AWS, and mentors junior engineers.',
    highlights: [
      'Rebuilt the merchant dashboard in Vue 3, Pinia and GraphQL; pages that took 4.1 s now open in 1.3 s.', // GraphQL is from another job
      'Architected the Node.js, TypeScript and PostgreSQL services behind merchant payouts, handling 2 million transactions a month at 99.95% uptime.', // "Built", says the resume
      'Added contract tests and a GitHub Actions pipeline that cut releases from a day to 40 minutes.',
    ] },
  { key: 'fennelly', company: 'Fennelly Health', title: 'Senior Frontend Engineer', location: 'Dublin, Ireland', mode: 'hybrid', source: 'ashby',
    about: 'makes the app patients use to book and prepare for a visit', keywords: ['Vue 3', 'TypeScript', 'Pinia', 'REST APIs', 'Vite', 'Accessibility'], missing: ['Accessibility'],
    score: 88, pro: 89, visa: 'likely', loc: 'relocation', pay: [80000, 95000, 'EUR'], letter: LETTERS.fennelly,
    note: 'A patient app in Vue 3 and TypeScript, close to the dashboard you rebuilt. They want someone who has led accessibility audits.', column: 'ready' },
  { key: 'pelham', company: 'Pelham Energy', title: 'Senior Software Engineer', location: 'London, United Kingdom', mode: 'hybrid', source: 'lever',
    about: 'charges home batteries when power is cheap', keywords: ['Node.js', 'TypeScript', 'PostgreSQL', 'AWS', 'Terraform', 'Kafka'], missing: ['Kafka'],
    score: 86, visa: 'likely', loc: 'relocation', pay: [80000, 95000, 'GBP'], letter: LETTERS.pelham,
    note: 'Services that have to be exact to the minute, like the payouts you run now. Kafka would be new to you.', column: 'ready' },
  { key: 'okafor', company: 'Okafor Pay', title: 'Senior Node.js Engineer', location: 'Remote (Worldwide)', mode: 'remote', source: 'weworkremotely',
    about: 'lets small shops take card payments on a phone', keywords: ['Node.js', 'TypeScript', 'Payments', 'PostgreSQL', 'Redis', 'Docker'], missing: [],
    score: 81, visa: 'not_needed', loc: 'remote_worldwide', pay: [90000, 110000, 'USD'], letter: LETTERS.okafor,
    note: 'Payments in Node.js for small shops, and nothing in the posting that you lack.', column: 'ready', up: 152 },
  { key: 'hazelmere', company: 'Hazelmere Books', title: 'Senior Frontend Engineer', location: 'Edinburgh, United Kingdom', mode: 'hybrid', source: 'ashby',
    about: 'helps libraries lend to each other', keywords: ['Vue 3', 'TypeScript', 'Vite', 'REST APIs'], missing: [], score: 79, visa: 'likely', loc: 'relocation', pay: [65000, 78000, 'GBP'],
    note: 'A small Vue 3 team that works with libraries, and nothing in the posting that you lack.', column: 'ready', daysAgo: 4, gone: 1 },

  // Applied.
  { key: 'baumgart', company: 'Baumgart', title: 'Senior Full-Stack Engineer', location: 'Berlin, Germany', mode: 'hybrid', source: 'linkedin_alerts',
    about: 'plans the routes of forest workers', keywords: ['Vue 3', 'Node.js', 'TypeScript', 'PostgreSQL', 'German'], missing: ['German'], score: 84, visa: 'offered', loc: 'relocation',
    pay: [80000, 95000, 'EUR'], note: 'Vue and Node.js in Berlin, and they sponsor the visa. Some German helps.', column: 'applied', appliedDaysAgo: 9, followUp: -1 },
  { key: 'gramercy', company: 'Gramercy Data', title: 'Senior Engineer, Platform', location: 'Remote (Worldwide)', mode: 'remote', source: 'greenhouse',
    about: 'checks the data that analysts rely on', keywords: ['Node.js', 'TypeScript', 'AWS', 'Terraform', 'PostgreSQL'], missing: [], score: 82, visa: 'not_needed', loc: 'remote_worldwide',
    note: 'Platform work in TypeScript on AWS, all of it on your resume.', column: 'applied', appliedDaysAgo: 1, followUp: 6 },
  { key: 'moreau', company: 'Moreau Santé', title: 'Senior Frontend Engineer', location: 'Lyon, France', mode: 'hybrid', source: 'himalayas',
    about: 'makes scheduling software for hospitals', keywords: ['Vue 3', 'TypeScript', 'Pinia', 'French'], missing: ['French'], score: 80, visa: 'likely', loc: 'relocation',
    note: 'A Vue 3 team in Lyon that works in English. French is a plus.', column: 'applied', appliedDaysAgo: 4, followUp: 3, ack: true },
  { key: 'kallang', company: 'Kallang Pay', title: 'Full-Stack Engineer', location: 'Singapore', mode: 'onsite', source: 'adzuna',
    about: 'runs a wallet for commuters', keywords: ['React', 'Node.js', 'TypeScript', 'Payments', 'MySQL'], missing: [], score: 78, visa: 'likely', loc: 'relocation',
    note: 'Payments again, with React in front. On site five days a week.', column: 'applied', appliedDaysAgo: 3, followUp: 4 },
  { key: 'ferreira', company: 'Ferreira Energia', title: 'Senior Node.js Engineer', location: 'Remote (Worldwide)', mode: 'remote', source: 'remotive',
    about: 'reads the meters of solar farms', keywords: ['Node.js', 'TypeScript', 'Redis', 'Docker'], missing: [], score: 77, visa: 'not_needed', loc: 'remote_worldwide',
    note: 'Backend work in Node.js for solar farms.', column: 'applied', appliedDaysAgo: 5, followUp: 2 },
  { key: 'kalamaja', company: 'Kalamaja ID', title: 'Senior Software Engineer', location: 'Remote (Europe, Africa)', mode: 'remote', source: 'ashby',
    about: 'makes a login that works in every country', keywords: ['TypeScript', 'Node.js', 'GraphQL', 'PostgreSQL'], missing: [], score: 76, visa: 'not_needed', loc: 'region_locked',
    note: 'Identity services in TypeScript and GraphQL, open to your time zone.', column: 'applied', appliedDaysAgo: 6, followUp: 1 },

  // Interviewing, an offer, and what's closed. `workday` is a date so many working days ahead, and an hour.
  { key: 'halvorsen', company: 'Halvorsen Energi', title: 'Senior Software Engineer', location: 'Oslo, Norway', mode: 'hybrid', source: 'greenhouse',
    about: 'decides when wind farms sell their power', keywords: ['Node.js', 'TypeScript', 'PostgreSQL', 'AWS', 'CI/CD'], missing: [], score: 88, visa: 'likely', loc: 'relocation',
    note: 'Node.js services where timing is everything, and a team that asked about your payouts work.', column: 'interviewing', appliedDaysAgo: 12, inviteDaysAgo: 2,
    workday: [1, 10], followUpNote: 'Call with the platform team', prep: PREP,
    contact: { name: 'Jordan Ellis', role: 'Technical recruiter', email: 'jordan.ellis@example.com', notes: 'Sent the invitation. Two people from the platform team join the call.' } },
  { key: 'davisville', company: 'Davisville Robotics', title: 'Full-Stack Engineer', location: 'Toronto, ON, Canada', mode: 'hybrid', source: 'lever',
    about: 'builds robots that stock shelves at night', keywords: ['React', 'Node.js', 'TypeScript', 'WebSockets'], missing: [], score: 83, visa: 'likely', loc: 'relocation',
    note: 'The screens that people steer the robots with, in React and Node.js.', column: 'interviewing', appliedDaysAgo: 15, interviewingDaysAgo: 6,
    workday: [3], followUpNote: 'Take-home: a small fleet screen', notes: 'Take-home: show 20 robots on a floor plan, live. About four hours.' },
  { key: 'tanabe', company: 'Tanabe Robotics', title: 'Senior Frontend Engineer', location: 'Remote (Worldwide)', mode: 'remote', source: 'ashby',
    about: 'makes arms that fold laundry', keywords: ['Vue 3', 'TypeScript', 'WebSockets', 'Vite'], missing: [], score: 85, visa: 'not_needed', loc: 'remote_worldwide', pay: [11000000, 11500000, 'JPY'],
    note: 'A small remote team that works in Vue 3 and values what users notice.', column: 'offer', appliedDaysAgo: 24, inviteDaysAgo: 17, offerDaysAgo: 1,
    workday: [2], followUpNote: 'They need an answer', notes: 'Ask about the days off around New Year, and the budget for a desk at home.',
    contact: { name: 'Morgan Lee', role: 'Engineering manager', email: 'morgan.lee@example.com', notes: 'Hiring manager; made the offer by phone.' } },
  ...[
    ['ostergaard', 'Østergaard', 'Copenhagen, Denmark', 'sells design furniture online', 11, 3], ['brunner', 'Brunner', 'Zurich, Switzerland', 'keeps the books of hotels', 14, 5],
    ['noe', 'Noe Labs', 'San Francisco, CA', 'writes meeting notes for teams', 16, 6], ['sandoval', 'Sandoval', 'Mexico City, Mexico', 'delivers hot lunches to offices', 18, 8],
    ['novak', 'Novák Systems', 'Prague, Czechia', 'makes ticket machines for trams', 21, 9],
  ].map(([key, company, location, about, appliedDaysAgo, rejectedDaysAgo], i) => ({
    key, company, location, about, appliedDaysAgo, rejectedDaysAgo, title: 'Senior Software Engineer', mode: 'hybrid', source: ['jooble', 'adzuna', 'hackernews'][i % 3],
    keywords: ['Node.js', 'TypeScript', 'PostgreSQL'], missing: [], score: 78 - i, visa: 'likely', loc: 'relocation', note: 'Node.js and TypeScript, with a move.', column: 'closed', ack: i === 1,
  })),

  // Not on the map: first looks that wait for a full score, and full scores below a match.
  { key: 'briarwood', company: 'Briarwood', title: 'Senior Full-Stack Engineer', location: 'Cape Town, South Africa (Hybrid)', mode: 'hybrid', source: 'linkedin_alerts', titleOnly: true, quick: 68,
    quickReason: 'A senior full-stack role in your home city. The alert has only the title, so the stack isn\'t known.', column: 'list' },
  { key: 'cinderpath', company: 'Cinderpath', title: 'Senior Software Engineer, Search', location: 'Remote (US)', mode: 'remote', source: 'adzuna', about: 'runs a marketplace for used bicycles', quick: 63,
    quickReason: 'Search infrastructure; US-only remote.', column: 'list' },
  { key: 'juniperrail', company: 'Juniper Rail', title: 'Node.js Developer', location: 'Remote (Europe)', mode: 'remote', source: 'arbeitnow', about: 'sells train tickets across Europe', quick: 58,
    quickReason: 'Node role; level and location unclear.', column: 'list' },
  { key: 'pikeview', company: 'Pikeview', title: 'Staff Frontend Engineer', location: 'Remote (Worldwide)', mode: 'remote', source: 'greenhouse', about: 'makes video editing tools for teams',
    keywords: ['React', 'TypeScript', 'Design systems', 'Micro-frontends', 'Performance'], missing: ['Design systems', 'Micro-frontends'], score: 52, visa: 'not_needed', level: 'too_senior',
    loc: 'remote_worldwide', note: 'A staff-level frontend role, above your level and frontend-only.', column: 'list' },
  { key: 'moorhen', company: 'Moorhen Mobile', title: 'Senior Software Engineer (React Native)', location: 'Remote (EMEA)', mode: 'remote', source: 'himalayas', about: 'makes a fitness app',
    keywords: ['React Native', 'TypeScript', 'iOS', 'Android', 'GraphQL'], missing: ['React Native', 'iOS', 'Android'], score: 47, visa: 'not_needed', loc: 'region_locked',
    note: 'Mostly mobile work, which your resume doesn\'t show.', column: 'list' },
];

// ---------------------------------------------------------------------------------------------
// Everything else the runs found: company, city, score. "R" is remote; "s" has the employer on a sponsor list.

const PLACES = {
  Vancouver: 'Vancouver, BC, Canada', Toronto: 'Toronto, ON, Canada', Montreal: 'Montreal, QC, Canada', Lisbon: 'Lisbon, Portugal', Porto: 'Porto, Portugal', Barcelona: 'Barcelona, Spain',
  Madrid: 'Madrid, Spain', Valencia: 'Valencia, Spain', Bilbao: 'Bilbao, Spain', Warsaw: 'Warsaw, Poland', Krakow: 'Kraków, Poland', London: 'London, United Kingdom', Leeds: 'Leeds, United Kingdom',
  Bristol: 'Bristol, United Kingdom', York: 'York, United Kingdom', Cardiff: 'Cardiff, United Kingdom', Glasgow: 'Glasgow, United Kingdom', Utrecht: 'Utrecht, Netherlands', Rotterdam: 'Rotterdam, Netherlands',
  Eindhoven: 'Eindhoven, Netherlands', 'The Hague': 'The Hague, Netherlands', Munich: 'Munich, Germany', Berlin: 'Berlin, Germany', Hamburg: 'Hamburg, Germany', Budapest: 'Budapest, Hungary',
  Milan: 'Milan, Italy', Turin: 'Turin, Italy', Rome: 'Rome, Italy', Cork: 'Cork, Ireland', Galway: 'Galway, Ireland', Dublin: 'Dublin, Ireland', Aarhus: 'Aarhus, Denmark', Odense: 'Odense, Denmark',
  Stockholm: 'Stockholm, Sweden', Malmo: 'Malmö, Sweden', Helsinki: 'Helsinki, Finland', Sofia: 'Sofia, Bulgaria', Tokyo: 'Tokyo, Japan', Singapore: 'Singapore', Vienna: 'Vienna, Austria', Ghent: 'Ghent, Belgium',
  'Cape Town': 'Cape Town, South Africa', Athens: 'Athens, Greece', R: 'Remote (Worldwide)', 'R EU': 'Remote (Europe)',
};

const FOUND = `Kits Outdoor:Vancouver:79:s; Alfama Travel:R:78; Poblenou Games:Barcelona:77; Marrick Audio:R:76; Karanja Logistics:R:75; Kowalska Studio:Warsaw:75; Aldersgate:London:74:s; Tiller:Utrecht:74:s;
Grünwald:Munich:74; Jansen Lines:Rotterdam:73:s; Mwangi Labs:R:73; Estrela:R:73; Varga:Budapest:72; Ortega:Madrid:72; Hallam:Leeds:72:s; Brookmere:Bristol:72:s; Zanetti:Milan:71; Dunmore:Cork:71:s;
Sorrel:R:71; Yilmaz:R:71; Cestari:Turin:70; Larsen:Aarhus:70; Wexford:Galway:70:s; Farrow:Toronto:70:s; Rosling:Stockholm:69; Quillon:R:69; Nakuru:R:69; Petrova:Sofia:68; Ibarra:Bilbao:68; Ueno:Tokyo:68;
Kallang Pay:R:67; Noe Labs:R:67; Grünwald:Berlin:67; Aldersgate:Leeds:66:s; Kits Outdoor:R:66; Tiller:Eindhoven:66:s; Ortega:Valencia:65; Estrela:Lisbon:65; Mwangi Labs:R:65; Dunmore:Dublin:64:s; Sorrel:R EU:64;
Larsen:Odense:64; Hallam:York:63:s; Alfama Travel:R:63; Varga:Vienna:62; Zanetti:Rome:62; Jansen Lines:The Hague:61:s; Brookmere:Cardiff:61:s; Cestari:R EU:60; Rosling:R:60; Ashdown:London:73:s; Vermeulen:Ghent:72;
Ironbark:Cape Town:72; Lindqvist:Malmo:71; Oakhurst:Montreal:71:s; Thistle & Fen:Glasgow:70:s; Papadakis:Athens:70; Wessels:Cape Town:69; Juniper Desk:R:69; Hartwig:Hamburg:68; Moss & Quay:R EU:68; Nieminen:Helsinki:68;
Quarry Lane:R:67; Uplands:Bristol:66:s; Corvina:Porto:66; Elder Street:R:65; Fairholm:Glasgow:65:s; Delacroix:Montreal:64:s; Ingram Works:R:64; Vesterbro:Aarhus:63; Ravelin:R EU:63; Yarrow:London:62:s; Zielinska:Krakow:62;
Coppice:R:62; Overton:Leeds:61:s; Paper Lantern:R:61; Lumen Yard:Berlin:61; Hollis:Dublin:60:s; Tamarind:Singapore:60; Emberly:R:60; Ostler:Utrecht:60:s; Brightwater:Toronto:60:s; Nettle:R EU:60; Wrenfield:Cork:60:s`;

const ROLES = [
  ['Senior Software Engineer', ['Node.js', 'TypeScript', 'PostgreSQL', 'AWS'], ['Kafka', 'Kubernetes', 'Python']], ['Full-Stack Engineer', ['Vue 3', 'Node.js', 'TypeScript', 'MySQL'], ['Nuxt', 'Kubernetes', 'Stripe']],
  ['Senior Frontend Engineer', ['Vue 3', 'TypeScript', 'Pinia', 'Vite'], ['Accessibility', 'Cypress', 'Design systems']], ['Senior Node.js Engineer', ['Node.js', 'TypeScript', 'Redis', 'Docker'], ['RabbitMQ', 'Go', 'Elasticsearch']],
];
const ALSO = ['Terraform', 'Figma', 'gRPC', 'Datadog', 'Storybook']; // what some of them ask for besides
const ABOUTS = [
  'makes booking software for small hotels', 'tracks parcels for independent shops', 'plans shifts for nurses', 'sells train tickets across Europe', 'keeps the books of small companies', 'makes learning apps for schools',
  'rents out electric bikes', 'runs a marketplace for used furniture', 'helps farmers plan a season', 'makes a calendar for music teachers', 'insures musical instruments', 'measures how much energy a building uses',
  'maps the trees of a city', 'sends flowers by subscription', 'makes maps for hikers', 'prints photo books',
];
const SOURCES = ['greenhouse', 'linkedin_alerts', 'ashby', 'adzuna', 'lever', 'himalayas', 'remotive', 'jooble', 'weworkremotely', 'arbeitnow'];
// Each country's list, and what its companies are called in full.
const LISTS = { Canada: ['ca', 'Inc.'], 'United Kingdom': ['uk', 'Ltd'], Netherlands: ['nl', 'B.V.'], Ireland: ['ie', 'Limited'] };

/** The employers on the official lists: list → [{ name, place, permits }]. */
export const SPONSORS = {
  nl: [{ name: 'Kadijk B.V.' }], ie: [{ name: 'Fennelly Health Limited', permits: 14 }], uk: [{ name: 'Pelham Energy Ltd', place: 'London' }],
  ca: [{ name: 'Davisville Robotics Inc.', permits: 3 }], us: [{ name: 'CINDERPATH LABS INC', permits: 6 }],
};

/** The rest of each job is made up from its place in the table, so every seed is the same. */
export const FOUND_JOBS = FOUND.split(';').map((text, i) => {
  const [company, place, score, isSponsor] = text.trim().split(':');
  const [title, skills, gaps] = ROLES[i % ROLES.length];
  const missing = i % 5 === 4 ? [] : [gaps[i % gaps.length], ...(i % 7 < 3 ? [ALSO[i % ALSO.length]] : [])];
  const isRemote = place.startsWith('R');
  const location = PLACES[place.trim()];
  if (isSponsor) {
    const [list, form] = LISTS[location.split(', ').at(-1)];
    const name = `${company} ${form}`;
    if (!SPONSORS[list].some((e) => e.name === name)) SPONSORS[list].push({ name, ...(list === 'ie' || list === 'ca' ? { permits: 2 + (company.length % 9) } : {}) });
  }
  return {
    key: `found-${i}`, company, title, location, missing, score: Number(score), column: 'found',
    mode: isRemote ? 'remote' : i % 4 ? 'hybrid' : 'onsite', source: SOURCES[i % SOURCES.length],
    about: ABOUTS[[...company].reduce((n, c) => n + c.codePointAt(0), 0) % ABOUTS.length],
    keywords: [...skills, ...missing],
    visa: isRemote || place === 'Cape Town' ? 'not_needed' : isSponsor ? 'likely' : ['unclear', 'likely', 'unlikely'][i % 3],
    loc: place === 'R' ? 'remote_worldwide' : isRemote ? 'region_locked' : place === 'Cape Town' ? 'home_country' : 'relocation',
    level: i % 9 === 7 ? 'unclear' : 'match',
    pay: isRemote && i % 3 === 0 ? [70000 + (i % 5) * 5000, 90000 + (i % 5) * 5000, 'USD'] : null,
    note: missing.length ? `Your ${skills[0]} and ${skills[1]} fit what they ask for. ${missing[0]} would be new to you.` : `${skills[0]}, ${skills[1]} and ${skills[2]}, all of it on your resume.`,
    daysAgo: i % 7 === 0 ? 0 : 1 + (i * 5) % 21, // some this morning, the rest over the last three weeks
    ...{ 4: { up: 214 }, 2: { back: [190, 96] }, 14: { up: 131 }, 26: { back: [205, 130, 61] } }[i],
  };
});
