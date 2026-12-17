// What to learn next: the skills your matches ask for that aren't in your resume. Counted in the postings
// themselves, without AI. People write a skill in many ways ("k8s", "Kubernetes (EKS)", "React.js"), and
// many names are ordinary words too, so "Go to market" and "Spring 2027" must not count.
import { escapeRe, keywordPattern } from './words.js';

// The usual names, one kind of thing to a line. "=" adds other ways to write one, ":=" lists the only ways that count. A way in quotes
// has to be written exactly so, capitals included; one between slashes is a pattern.
const KNOWN = `
JavaScript | TypeScript | Python | Java | Kotlin | Swift := "Swift", SwiftUI | Ruby | PHP | Rust := "Rust" | Scala | Elixir | Haskell | Clojure | Perl | Solidity | Dart
Go := Golang, /Go(?![\\p{L}\\p{N}#+-]| (?:to|live|above|beyond|the|get|ahead|further|on|out|through|into|deep|from|for|with|big)\\b)/ | C# := "C#", csharp | C++ := "C++" | .NET := ".NET", ".Net", dotnet, "ASP.NET"
SQL | GraphQL | gRPC | WebSockets = WebSocket | WebAssembly = WASM | WebGL = Three.js | WebRTC
React := "React", "ReactJS", "React.js" | Next.js | Vue = Vue.js, Vue 3 | Nuxt = Nuxt.js | Angular = AngularJS | Svelte = SvelteKit | SolidJS = Solid.js | Remix := "Remix" | Astro := "Astro" | Ember := Ember.js, "Ember" | jQuery
Redux | Pinia | MobX | TanStack = React Query | Tailwind CSS = Tailwind | Sass = SCSS | Storybook | Vite | Webpack | React Native | Expo := "Expo" | Flutter | Electron := "Electron" | Ionic := "Ionic"
Node.js = "Node" | Express := Express.js, "Express" | NestJS = Nest.js | Fastify | Deno | Bun := "Bun" | Django | Flask := "Flask" | FastAPI | Ruby on Rails = "Rails", RoR | Laravel | Symfony | Spring Boot = "Spring Framework", "Spring MVC" | Phoenix := Phoenix LiveView, Phoenix framework
PostgreSQL = Postgres | MySQL | MongoDB | Redis | Elasticsearch = OpenSearch | DynamoDB | Cassandra | SQLite | Snowflake := "Snowflake" | BigQuery | ClickHouse | Databricks | dbt := "dbt" | Prisma := "Prisma" | Supabase | Firebase | Neo4j | pgvector
Kafka | RabbitMQ | Apache Spark = PySpark | Airflow | Temporal := "Temporal" | Event-driven architecture = event driven, event sourcing | Microservices
AWS = Amazon Web Services | Azure | Google Cloud = GCP | Vercel | Cloudflare | Docker | Kubernetes = k8s, EKS, GKE, AKS | Helm := "Helm" | Terraform | Pulumi | Ansible | Serverless = AWS Lambda | Linux | Nginx
CI/CD = CICD, continuous integration, continuous delivery | GitHub Actions | GitLab CI | Jenkins | CircleCI | ArgoCD = Argo CD | Datadog | Grafana | Prometheus := "Prometheus" | OpenTelemetry | Sentry := "Sentry"
Cypress := "Cypress" | Playwright | Selenium | Jest := "Jest" | Vitest | Test-driven development = TDD | Web accessibility := WCAG, a11y, web accessibility, accessibility standards, accessible interfaces
Web performance = Core Web Vitals | Design systems | Figma | D3.js := "D3", "D3.js" | Micro frontends = microfrontend
PyTorch | TensorFlow | RAG := "RAG", retrieval-augmented generation | LangChain = LangGraph | Prompt engineering | MCP := "MCP", Model Context Protocol
OAuth = OAuth2, OpenID Connect, OIDC | SAML | Stripe := Stripe API, Stripe Billing, Stripe Connect, Stripe integration | Shopify | Salesforce | WordPress | Contentful | Unity := Unity3D, Unity engine | Domain-driven design = DDD
`;

const exactly = (word) => `(?<![\\p{L}\\p{N}.#+])${escapeRe(word)}(?![\\p{L}\\p{N}#+]|\\.\\p{L})`;
const anyOf = (patterns, flags) => (patterns.length ? new RegExp(patterns.map((p) => `(?:${p})`).join('|'), flags) : null);

/** A skill: { name, loose, exact, learned }, two patterns, the first for any capitals. Learned ones come from the scores. */
function toSkill(name, ways, learned = false) {
  const loose = [];
  const exact = [];
  for (const way of ways) {
    const word = /^"(.+)"$/.exec(way)?.[1];
    const pattern = /^\/(.+)\/$/.exec(way)?.[1];
    if (pattern) exact.push(`(?<![\\p{L}\\p{N}.#+])${pattern}`);
    else if (word) exact.push(exactly(word));
    else loose.push(keywordPattern(way).source);
  }
  return { name, loose: anyOf(loose, 'iu'), exact: anyOf(exact, 'u'), learned };
}

const SKILLS = KNOWN.trim().split('\n').flatMap((line, kind) => line.split(' | ').map((entry) => {
  const [, name, only, ways = ''] = /^(.+?)(?: (:?)= (.+))?$/.exec(entry.trim());
  return { ...toSkill(name, [...(only ? [] : [name]), ...ways.split(', ').filter(Boolean)]), kind: Math.max(1, kind) }; // the first two lines are languages
}));

const isIn = (skill, text) => !!(skill.loose?.test(text) || skill.exact?.test(text));
/** In a short list of skills, "accessibility" and "node" do mean the skill, whatever the capitals. */
const isNamed = (skill, item) => isIn(skill, item) || keywordPattern(skill.name).test(item) || (skill.name === 'Web accessibility' && /accessib/i.test(item));

/** The whole text is a way to write this skill: "k8s", "Model Context Protocol". */
const isAll = (skill, text) => [skill.exact, skill.loose].some((p) => p?.exec(text)?.[0].length === text.length);

/** The skills a text names, with the word it uses for each: [{ skill, said }]. `yours` adds the ones a resume lists, by category. */
export function skillsIn(text, yours = {}) {
  const listed = Object.values(yours ?? {}).flat().filter((s) => typeof s === 'string').flatMap(namesIn)
    .filter((n) => !SKILLS.some((s) => isNamed(s, n))).map((n) => toSkill(n, [n], true));
  return [...SKILLS, ...listed].flatMap((s) => {
    const said = (s.exact?.exec(text) ?? s.loose?.exec(text))?.[0];
    return said ? [{ skill: { name: s.name, isIn: (other) => isIn(s, other) }, said }] : [];
  });
}

/** What kind of thing a text names, as a number: two languages have the same one. Null for no known skill. */
export const kindOf = (text) => SKILLS.find((s) => isNamed(s, text))?.kind ?? null;

/** The skill with this name. One that isn't known counts when a score names it. */
export function skillCalled(name) {
  const clean = String(name ?? '').trim().slice(0, 60);
  if (!/[\p{L}\p{N}]/u.test(clean)) return null;
  const skill = SKILLS.find((s) => s.name.toLowerCase() === clean.toLowerCase()) ?? SKILLS.find((s) => isAll(s, clean)) ?? toSkill(clean, [clean], true);
  return { ...skill, isIn: (text) => isIn(skill, text) };
}

/**
 * Whether a job asks for a skill: its posting names it, or its score says you lack it. `job` is
 * { title, description, company, missing }. A company that is called like a skill talks about itself.
 */
export function asksFor(skill, job) {
  if (job.missing.some((item) => isNamed(skill, item))) return true;
  return !skill.learned && !isNamed(skill, job.company ?? '') && isIn(skill, `${job.title ?? ''}\n${job.description ?? ''}`);
}

// What the scores write down that nobody can learn: "Specific Backend Framework", "8+ years of experience".
const NO_SKILL = /\b(years?|yrs|experiences?|specific|specified|unspecified|unlisted|unknown|requirements?|stack|details|mentioned|degree|seniority|portfolio|background|location|residen\w+|relocation|visa|citizen\w*|clearance|authori[sz]ation|time ?zone|on-?site)\b/i;
/** "AWS (EC2, S3) / Vercel" is two names. */
const namesIn = (item) => item.replace(/\([^)]*\)/g, ' ').split(/\s+\/\s+|,|;|\s+(?:and|or|&)\s+/).map((s) => s.replace(/\s+/g, ' ').trim())
  .filter((s) => s.length > 1 && s.length <= 40 && s.split(' ').length <= 4 && !NO_SKILL.test(s));

/** Skills the scores name that aren't in the list above: how Navlen knows any trade's. */
function learnedFrom(jobs, atLeast) {
  const found = new Map(); // a plain form of the name → { names, jobs }
  for (const job of jobs) {
    const names = job.missing.flatMap(namesIn).filter((n) => !SKILLS.some((s) => isNamed(s, n)));
    for (const name of new Map(names.map((n) => [n.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/s$/, ''), n]))) {
      const entry = found.get(name[0]) ?? { name: name[1], jobs: 0 };
      found.set(name[0], { ...entry, jobs: entry.jobs + 1 });
    }
  }
  return [...found.values()].filter((f) => f.jobs >= atLeast).map((f) => toSkill(f.name, [f.name], true));
}

/**
 * The skills these jobs ask for that you don't have: [{ name, jobs, only }], most wanted first. `jobs` says
 * how many ask for it and `only` in how many of those it's all you lack, as far as they are scored in full.
 * `resume` is the text of your resumes and `avoid` the stacks your profile says you don't work in.
 */
export function skillsToLearn(jobs, { resume = '', avoid = [], atLeast = 3 } = {}) {
  const unwanted = avoid.flatMap((a) => a.split('/')).map((a) => a.trim()).filter(Boolean);
  return [...SKILLS, ...learnedFrom(jobs, atLeast)]
    .filter((s) => !isIn(s, resume) && !unwanted.some((u) => isNamed(s, u)))
    .map((s) => {
      const asking = jobs.filter((job) => asksFor(s, job));
      return { name: s.name, jobs: asking.length, only: asking.filter((job) => job.missing.length === 1 && isNamed(s, job.missing[0])).length };
    })
    .filter((s) => s.jobs >= atLeast)
    .sort((a, b) => b.jobs - a.jobs || b.only - a.only || a.name.localeCompare(b.name));
}
