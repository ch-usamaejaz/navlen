# Reference

The project layout, database, API and development tasks. For the product overview see the [README](../README.md).

## Tech stack

- **Runtime**: Node 22+ (uses native `fetch`, `--env-file`, `--test`)
- **DB**: MySQL 8
- **AI**: Google Gemini via `@google/genai` (Google's current SDK; `@google/generative-ai` is deprecated), on its free tier: [which model does what](how-it-works.md#the-free-quota). All but the embedding model are settings.
- **Server**: Express, answering only this computer (see [Who can call the API](#who-can-call-the-api))
- **Dashboard**: Vue 3 (single-file components with `<script setup>`) + Pinia + Vite; Vitest with happy-dom for its tests. The map is drawn as SVG by the app itself, without a map library. The typeface is Sofia Sans, self-hosted through Fontsource (no font request leaves the computer); see [Design](design.md)
- **City maps**: `@mapbox/vector-tile` + `pbf` read the map tiles the streets are cut from ([how](how-it-works.md#the-city-on-a-jobs-page))
- **PDF**: `pdf-lib`
- **Email**: `imapflow` + `mailparser` (replies and the job alerts from LinkedIn and Indeed, over Gmail IMAP), `nodemailer` (digest over Gmail SMTP)
- **No headless browser** — the sources use public JSON APIs, feeds or plain HTML, and LinkedIn's alert emails

## Project structure

```
navlen/
├── src/
│   ├── apply.js              ← The pipeline: npm run apply (one run at a time, via a MySQL lock)
│   ├── scheduled.js          ← Hourly check run by the scheduled task; starts the daily run, sends the digest
│   ├── schedule.js           ← isRunDue(): when the daily run is due (pure, tested)
│   ├── schedule-status.js    ← Scheduled task state + scheduler log for the dashboard
│   ├── digest.js             ← Digest email: gathers one run's news, decides whether to send, sends via Gmail SMTP
│   ├── digest-email.js       ← The email itself: subject, HTML and text (pure, tested)
│   ├── server.js             ← Express API: npm run server
│   ├── local-only.js         ← Keeps the API to this computer; the bookmarklet's per-job keys
│   ├── settings.js           ← Runtime settings: defaults, validation, overrides stored in MySQL
│   ├── config-store.js       ← Sources, searches, company boards, filter rules, company flags (MySQL)
│   ├── rules.js              ← Filter rule engine: whole-word keywords or regex, compiled per kind
│   ├── rule-defaults.js      ← The rules a new installation starts with (also used by tests and as a fallback)
│   ├── config.js             ← What stays in code: concurrency, embedding model, free limits, price table, HTTP limits
│   ├── http.js               ← Fetch wrappers with timeout, retries, global concurrency limit
│   ├── mysql.js              ← How Navlen logs in to MySQL, makes its database, and says what's wrong when it can't
│   ├── db.js                 ← MySQL pool, dedup hash, all CRUD, run records, pipeline lock
│   ├── migrate.js            ← Runs migrations/*.sql once each (also on first DB use)
│   ├── plan.js               ← Free or paid key, the models for each job, how much of the free day is left
│   ├── pace.js               ← A line per model that keeps calls inside the limits per minute (pure, tested)
│   ├── mask.js               ← Stand-ins for your name, contact details, employers and schools on the free tier
│   ├── genai.js              ← The Gemini client (@google/genai): JSON and embeddings, busy models, the backup
│   ├── gemini.js             ← Quick scores (batched), full scores, resume tailoring, interview prep; usage logging
│   ├── candidate.js          ← Candidate profile (where you live, level, stack, writing rules) stored in MySQL
│   ├── prompts.js            ← Versioned prompt templates with {{placeholders}} from the profile
│   ├── analysis.js           ← The score breakdown: enums, labels, normalization, list filters
│   ├── kit.js                ← Application kits (a letter and a resume for one job): tailored resume merge, keyword coverage, storage
│   ├── claims.js             ← Can you back it up: a tailored resume, a letter and a posting next to your own resume
│   ├── essence.js            ← What a posting comes down to, for the quick score: what it asks for, and what is known without AI
│   ├── gaps.js               ← Does it matter that you lack it: what a posting requires, what is a choice, what is only a plus
│   ├── skips.js              ← Why you skipped a job, and what the AI hears about your past decisions
│   ├── selfcheck.js          ← After every run: does what it brought make sense?
│   ├── autopilot.js          ← After scoring: picks the best new matches and builds their kits
│   ├── cards.js              ← The jobs on the map and in the list: which district each is in, its filters, what a block says
│   ├── logos.js              ← The companies' logos: where they are, downloading them into MySQL
│   ├── places.js             ← Which city a posting means, the time there, and the streets around its middle
│   ├── tracker.js            ← Activity feed, follow-up reminders, contacts
│   ├── embeddings.js         ← Resume + job embeddings, cosine similarity, cache
│   ├── concurrency.js        ← pMap (bounded-concurrency map)
│   ├── facts.js              ← The facts read from a posting without AI: pay, visa, where you'd work
│   ├── filters.js            ← filterJob: rules, hidden companies, visa, home-country rules (profile), remote jobs for other regions, salary floor
│   ├── countries.js          ← The names and cities postings use for a country; which countries a job's location names
│   ├── regions.js            ← Where a remote job may be done from, and whether that can include your country (pure, tested)
│   ├── postings.js           ← Is the job still open: saves every place a job was put up, compares with the companies' own sites, says it in words
│   ├── skills.js             ← What to learn next: how postings write skills, and which of them aren't in your resume
│   ├── sponsors.js           ← Can the employer sponsor a visa: keeps the official lists in MySQL, looks up every job, says it in words
│   ├── sponsor-lists.js      ← The official lists of five countries: where they are and how to read them (readers pure, tested)
│   ├── employers.js          ← Who is behind a job: does the company hire where you live, and what shows that it exists, in words
│   ├── company-names.js      ← What two names of the same company have in common (pure, tested)
│   ├── spreadsheets.js       ← Reads the CSV and Excel files those lists come in (pure, tested)
│   ├── unzip.js              ← Takes the files out of a .xlsx or .docx
│   ├── words.js              ← Accents and whole words, for the filters and the names above
│   ├── relevance.js          ← isTechJsRole / classifyRole on the active rules
│   ├── ranking.js            ← Per-company cap, company name normalization
│   ├── visa.js               ← detectVisaSponsorship + detectWorkMode regexes
│   ├── salary.js             ← parseSalary — multi-currency range parser; pay in the currency of the posting
│   ├── dates.js              ← Today as a local date
│   ├── profiles.js           ← loadResume(profile) — multi-resume support
│   ├── resume.js             ← Your resume.json: reads it, says what's missing, saves what the dashboard sends
│   ├── resume-file.js        ← An uploaded PDF or Word file as lines of text
│   ├── resume-reader.js      ← Those lines as a resume: who, skills, jobs, schools (no AI; pure, tested)
│   ├── env-file.js           ← Puts a value in .env and leaves the rest as it is
│   ├── gemini-key.js         ← Tries a Gemini key at Google and keeps it in .env
│   ├── gmail.js              ← Opens your Gmail over IMAP, read only
│   ├── inbox.js              ← Replies in Gmail: sensitive-content skip, classify acks/rejections/interviews/offers
│   ├── confidential.js       ← NDA client-name redaction
│   ├── pdf.js                ← buildCoverLetterPdf (multi-page), buildResumePdf (from the saved kit when there is one)
│   └── sources/
│       ├── index.js          ← Source registry; runs the enabled sources with their searches/boards
│       ├── collect.js        ← Partial-failure handling; per-board results for board health
│       ├── greenhouse.js     ← Company boards from the company_boards table
│       ├── ashby.js          ← 〃
│       ├── lever.js          ← 〃 (no Lever boards seeded)
│       ├── linkedin-alerts.js ← The jobs in LinkedIn's job alert emails, read in your Gmail
│       ├── indeed-alerts.js  ← The jobs in Indeed's emails: your alerts, and matches employers send
│       ├── adzuna.js         ← Indeed/Reed/SimplyHired aggregator (free API key)
│       ├── jooble.js         ← 140+ board aggregator (free API key)
│       ├── remotive.js, remoteok.js, weworkremotely.js, arbeitnow.js, himalayas.js
│       ├── ycombinator.js    ← Work at a Startup
│       └── hackernews.js     ← Latest "Who is Hiring" thread parser
├── migrations/               ← 0001 schema, 0002 run records, 0003 runtime config + seed, 0004 quick scores + digest,
│                               0005 profile, prompt versions, score breakdown, application kits, tracker,
│                               0006 autopilot counters and the Gmail check log, 0007 the bookmarklet key secret,
│                               0008 free calls in the usage log, 0009 LinkedIn's alerts as a source,
│                               0010 letter dates, 0011 the official sponsor lists, 0012 logos and city maps,
│                               0013 every place a job was put up, 0014 the marked lines you kept,
│                               0015 remote companies and what is known of every employer,
│                               0016 Indeed's alerts as a source, 0017 why a job was skipped,
│                               0018 which facts were read again and what a run found odd, 0019 more words for engineering jobs
├── scripts/
│   ├── start.js              ← npm start: packages, MySQL login, then the API and the dashboard
│   ├── schedule-install.ps1  ← npm run schedule:install (Windows Task Scheduler, hourly + at logon)
│   ├── schedule-uninstall.ps1
│   ├── refresh-sponsor-lists.js ← npm run refresh:sponsor-lists (the official lists)
│   ├── import-visa-sponsors.js ← npm run import:visa-sponsors (a list of your own)
│   └── demo.js               ← npm run demo: made-up data in navlen_demo (demo-jobs.js, demo-logos.js), served on :5174 (the screenshots)
├── web/                      ← The dashboard: a Vue 3 app (Vite root)
│   ├── index.html
│   ├── bookmarklet.js        ← Form-fill bookmarklet and its panel (in a shadow root), served by the API
│   └── src/
│       ├── main.js, App.vue  ← Entry; the map with its panels, keyboard shortcuts, digest links
│       ├── api.js            ← API client
│       ├── format.js         ← Labels, dates, stages, event texts
│       ├── map.js            ← The map's geometry: where the streets, the parks, the coast and the route run
│       ├── route.js          ← Today's route: which jobs need you, what to do at each, in which order and how long it takes
│       ├── checks.js         ← What to look at in a letter and a tailored resume before you send them (no AI)
│       ├── messages.js       ← The follow-up message (no AI)
│       ├── flow.js           ← The flow in words: whose turn it is, How it works, what's next for a job
│       ├── today.js          ← What the first panel says about the last run, and the stops before the first one
│       ├── resume-form.js    ← Your resume as the fields of a form, and back
│       ├── quota.js          ← The free quota in words: used, left, when it fills up again
│       ├── pipeline-text.js  ← How the autopilot is described: last run, next run, Gmail checks, activity, costs
│       ├── dialogs.js        ← Which dialog is on top, so the message with Undo can move into it
│       ├── media.js          ← The screen widths the code needs to know (the styles have the same ones)
│       ├── stores/           ← Pinia: app (what's beside the map, theme, sources, free quota), pipeline (the jobs on the map),
│       │                       route (today's stops), jobs (the list and its filters), papers (a job with its letter, resume
│       │                       and place), resume (your own), street (a trip from stop to stop), run, ui (dialogs, messages)
│       ├── components/       ← map/ (the ground, the districts and their blocks, the route, the tools); panel/ (today's route,
│       │                       the list, a job, What Navlen did, "Sent to"); street/ (street level); paper/ (letter, resume,
│       │                       posting, message, interview prep); settings/ (one per tab); KitEditor, ResumeDialog, RunPanel, HowDialog,
│       │                       CityMap, CompanyLogo, NavIcon
│       ├── styles/           ← tokens.css, base.css and a file per part of the screen (docs/design.md explains them)
│       └── **/*.spec.js      ← Vitest, next to what they test
├── tests/                    ← node:test: parsers, LinkedIn and Indeed alerts, pipeline helpers, config/settings/schedule/rules, profile/prompts/kits/tracker, sponsor lists, companies, Gmail's answers, logos, cities and their maps, autopilot, digest, demo, free plan, reading a resume, .env
├── resume.example.json       ← A made-up resume: the demo's, and what the file looks like
├── resume.json               ← Your resume (gitignored; parsed once → embedded)
├── resume.before-*.json      ← The one you had before you changed it (gitignored)
├── data/                     ← Local only (gitignored)
│   ├── resume-embedding.json ← Cached embedding (auto-regenerated)
│   ├── visa-sponsors.json    ← Optional list for npm run import:visa-sponsors
│   ├── scheduler.log         ← One line per hourly check
│   └── run-logs/             ← Full output of the last 30 scheduled runs
├── .env                      ← Secrets (gitignored)
├── .env.example              ← Template
├── docs/                     ← How it works, configuration, this reference, screenshots
├── vite.config.js            ← Proxy /api → :3001 (API_PORT to change it)
└── package.json
```

## Database schema

```
jobs                       ← every job we've ever fetched (deduped)
├── id, source, external_id (UNIQUE), dedup_hash (INDEX)
├── title, company, location, url, description, tags JSON
├── posted_at, first_seen_at
├── filter_status (pending/kept/rejected), filter_reason
├── embedding JSON, embedding_similarity   ← gemini-embedding-001 cache
├── salary_min_usd, salary_max_usd, salary_currency, salary_period
├── visa_signal (sponsors_visa/no_sponsorship/unknown)
├── work_mode (remote/hybrid/onsite/unknown)
├── facts_reader              ← which version of src/facts.js read the pay, visa and work mode: older ones are read again
├── posting_state             ← gone/doubt/open, or empty when nothing is known. Written anew by every run and check
├── not_on_own_site           ← 1 = the company's own list has nothing like it
├── application_status (new/interested/applied/interviewing/offer/rejected_by_employer/no_answer/skipped)
├── skip_reason                 ← why you skipped it: skills, place, pay, work, closed, or empty
├── application_notes, status_updated_at
├── follow_up_at, follow_up_note  ← the next date: a reminder ("applied" sets one tracker.followUpDays out), when you talk,
│                                   or when they need your answer. Midnight means the whole day
└── resume_profile            ← reserved for multi-resume

scored_jobs               ← Gemini results, keyed by job_id
├── job_id (PK), run_date, stage ('quick' = first-pass score only, 'full')
├── score INT, reasoning       ← the quick score until the job is fully scored
├── cover_letter, ats_bullets JSON
├── quick_score, quick_reason, quick_scored_at  ← kept after a full score too
├── pro_score, pro_reasoning, pro_cover_letter, pro_ats_bullets, pro_scored_at
├── letter_written_at          ← when a newer letter replaced the score's own (writing an application can do that)
├── analysis JSON, pro_analysis JSON  ← breakdown: summary, matched/missing skills, nice to have, fits, red flags, keywords
├── visa_outlook, seniority_fit, location_fit, missing_skills  ← from the second look's breakdown when there is one (filterable)
├── prompt_version_id, pro_prompt_version_id, quick_prompt_version_id
└── scored_at

job_postings              ← every place a job was put up, and every time
├── job_id, source, external_id (UNIQUE together), url, location
├── posted_at                 ← by the site's own date
├── first_seen_at, last_seen_at
├── gone_at                   ← when Navlen found it taken down
└── checked_at                ← when its page was last opened to see

application_events        ← timeline per job
├── job_id, event_type, occurred_at, notes
└── email_message_id (UNIQUE per job — Gmail dedup key)

source_health             ← logged on every fetch
└── source, run_at, fetched_count, duration_ms, error_message

api_usage                 ← every Gemini call; the free quota is counted from it
└── ts, model, operation, prompt_tokens, response_tokens, cost_usd, run_date, free (1 = on the free tier,
    refused calls included, because Google counts those too)

pipeline_runs             ← one row per run (terminal, dashboard or schedule)
├── run_date, trigger (cli/ui/schedule), status (running/ok/partial/failed)
├── fetched, inserted, kept, rejected, embedded, embed_failed, quick_scored,
│   quick_failed, flash_scored, flash_failed, pro_scored, pro_failed, kits_built, kits_failed
├── settings JSON             ← the settings the run used
├── digest_sent_at
├── error_message, warnings JSON  ← shown in "What Navlen did", under "Needs a look"
└── checks JSON               ← the same, for what the self-check found

settings                  ← only values changed from the defaults in src/settings.js
sources                   ← which sources run (name, enabled)
search_queries            ← source, keywords, location, params, last count/error
company_boards            ← company, ats (greenhouse/ashby/lever), slug, last count/error, 404 streak
filter_rules              ← kind, pattern, is_regex, enabled, note
company_flags             ← company_key, hidden, visa_sponsor (1 = you say it sponsors, 0 = it doesn't), note

sponsor_lists             ← one row per official list (uk, nl, ie, ca, us): the time it covers, employers, loaded_at, last error
sponsor_employers         ← who is on them: name as the list prints it, place, permits; name_key and close_key to look it up
                            (about 230,000 rows, 45 MB)
job_sponsors              ← what a list says about a job's employer: found (same/close/none), name, place, permits.
                            Written anew by every run

remote_companies          ← Remote in Tech's list: name_key, name, slug, region, policy, loaded_at
company_checks            ← one row per spelling of a company: hires (yes/no/empty), known, facts JSON. Written anew by every run

company_logos             ← company_key, url, type, image, checked_at. The image stays empty when the picture was no use
city_maps                 ← city_key, name, country, timezone, latitude, longitude, map (JSON outlines). Without a name: nobody
                            can say which city is meant

candidate_profile         ← one row: the profile as JSON
prompt_versions           ← kind (full_score/quick_score/tailor), version, body, note, active
application_kits          ← job_id, cover_letter, resume JSON, keywords JSON, tailored_by, prompt_version_id
kept_lines                ← job_id, line_hash, line, kept_at: marked lines of an application that you looked at and kept
job_contacts              ← job_id, name, role, email, url, notes
inbox_syncs               ← one row per Gmail check: trigger (schedule/dashboard), scanned, matched, moved, error
app_secrets               ← secrets the app makes for itself: 'bookmarklet' signs the per-job bookmarklet keys
```

## API endpoints (server.js, default port 3001)

```
GET    /api/health                          health check
GET    /api/stats                           total counts by status, follow-ups due
GET    /api/runs                            list of run_dates with summaries
GET    /api/search?status&q&country         the list: {total, jobs}, best first, at most 500. status: map (what's on the map), all, active
       &minScore&run&visa&location          (still to apply to), text (needs its posting's text) or a job's own; run: a date
       &seniority&maxMissing&skill&company  YYYY-MM-DD; company: yes or no (remote, and it hires where you live), known or unknown;
                                            visa=ok: not needed, offered or likely; visa=listed: on a sponsor list;
                                            skill: what the job asks for, like "Kubernetes"
GET    /api/learn-next                      the skills the jobs on the map ask for and your resumes don't have: {of, skills: [{name, jobs, only}]}
GET    /api/jobs/:id                        single job detail
PATCH  /api/jobs/:id                        update applicationStatus, skipReason (skills, place, pay, work, closed or null), applicationNotes,
                                            followUpAt (YYYY-MM-DD, YYYY-MM-DDTHH:MM or null), followUpNote
PATCH  /api/jobs/bulk                       {ids: [], applicationStatus, skipReason}: bulk update
POST   /api/jobs/:id/check                  look up again whether the job is still open: {changed}
GET    /api/jobs/:id/timeline               application_events for a job
GET    /api/jobs/:id/place                  where it is: {city, country, timezone, map}, each null when it isn't certain
GET    /api/logos/:key                      a company's logo, as a picture
GET    /api/jobs/:id/cover-letter.pdf       PDF download
GET    /api/jobs/:id/resume.pdf             resume PDF: the saved kit, else the resume with the posting's skills first
GET    /api/funnel                          all-time status counts ("new" = full-score matches, fresh, not acted on)
GET    /api/source-health?days              per-source fetch history
GET    /api/source-health/warnings          sources that returned 0 jobs recently
GET    /api/run-status                      current run, the free quota, today's cost, last pipeline run outcome
GET    /api/quota                           {quota: {resetsAt, jobs: [{key, used, limit, models}]}}; null with a paid key
PUT    /api/gemini-key                      {key} → tried at Google, then kept in .env: {quota, needsKey}
GET    /api/usage?days                      Gemini calls and cost by day and model
GET    /api/bookmarklet/:id?key             for the bookmarklet: your contact info, and the job's title, company and cover letter
POST   /api/inbox/sync                      run Gmail IMAP scan now (recorded in inbox_syncs)
POST   /api/jobs/:id/rescore                full score now ({pro: true} adds a second look; {description} is the posting's text,
                                            kept first, for a job that came without it)

GET    /api/settings                        every setting with its value, default and help
PUT    /api/settings/:key                   {value} → validated and saved (400 with a message if invalid)
DELETE /api/settings/:key                   back to the default
GET    /api/config/sources                  [{name, enabled, needs}] (needs: what .env still lacks); PATCH /api/config/sources/:name {enabled}
GET    /api/config/searches                 POST, PATCH /:id, DELETE /:id
GET    /api/config/boards                   POST, PATCH /:id, DELETE /:id
GET    /api/config/rules                    POST, PATCH /:id, DELETE /:id
POST   /api/config/rules/test               {kind, pattern, is_regex} → matches among the last 14 days' jobs
GET    /api/config/companies                PUT {company, hidden?, visaSponsor?, note?}
GET    /api/config/sponsor-lists            the official sponsor lists that count for you: employers, the time they cover, last error
GET    /api/digest/preview?runId            the digest email as HTML (default: latest run)
POST   /api/digest/send                     send the digest for the latest run now
GET    /api/digest/check                    Gmail SMTP login check (sends nothing)
GET    /api/schedule                        scheduled task state + scheduler log

GET    /api/resume                          your resume: {resume, file, changedAt, missing, homeCountry}; resume is null while there's none
POST   /api/resume/read                     a PDF or .docx as the body → {resume, notes}; nothing is saved
PUT    /api/resume                          {resume} → checked and saved in resume.json
GET    /api/candidate-profile               the profile, with field metadata
PUT    /api/candidate-profile               {field: value, …} → validated and saved
GET    /api/prompts                         every prompt kind with its versions and the placeholders
POST   /api/prompts/:kind                   {body, note} → saved as the next version and made active
POST   /api/prompts/:kind/:id/activate      use an older version again
POST   /api/prompts/:kind/preview           {body, jobId?} → the whole prompt it would send (no AI call)
GET    /api/jobs/:id/kit                    the application (a draft from the resume and the score when none is saved)
PUT    /api/jobs/:id/kit                    {coverLetter, resume, keywords} → saved
DELETE /api/jobs/:id/kit                    back to the draft
POST   /api/jobs/:id/kit/kept               {line, keep} → the marked lines you looked at and kept
POST   /api/jobs/:id/kit/tailor             tailor the resume to the posting with AI, then save (an empty body starts from the score);
                                            a letter from before your profile last changed is written anew, unless you edited it
POST   /api/kit/coverage                    {keywords, resume} → keyword coverage of an unsaved edit
GET    /api/pipeline                        the map: columns (found, ready, applied, interviewing, offer, closed) with their totals, cards (the
                                            blocks) and withoutText: how many sound right but need their posting's text
GET    /api/activity                        the last 2 weeks' runs and job events (with the companies' logos), and the last Gmail check
GET    /api/follow-ups                      follow-ups due today or overdue
GET    /api/jobs/:id/contacts               POST {name, role, email, url, notes}; PATCH, DELETE /api/contacts/:id
```

A call that needs Gemini answers 429 with `quota_used_up` and when the quota fills up again, once no model has free calls left.

In the demo (`npm run demo` sets `NAVLEN_DEMO`), `POST /api/run-apply`, `/api/inbox/sync` and `/api/digest/send` answer 403, every Gemini call fails with "Gemini is off in the demo", and a resume or a key can't be saved. The only thing it gets from the internet is the streets around a job you open. The demo also sets `RESUME_FILE` to a made-up resume, so the bookmarklet and the PDFs never show yours.

### Who can call the API

Only this computer, and only the dashboard among the pages in your browser:

- The API listens on 127.0.0.1, so other devices on your network can't reach it.
- A request whose `Host` header isn't `127.0.0.1`, `localhost` or `[::1]` gets a 403. That stops DNS rebinding, where a website points its own name at 127.0.0.1 to read the API as if it were its own.
- A browser request whose `Origin` is a page not served from this computer gets a 403, so a site open in another tab can't read your data or start anything. The dashboard reaches the API through Vite's proxy; requests without an `Origin` (curl, links, downloads) are let through.
- The bookmarklet runs on employers' pages, so `GET /api/bookmarklet/:id` is the one route open to other sites. It needs the job's key, which the dashboard puts in the bookmarklet's link: an HMAC of the job id, made with a secret kept in `app_secrets`. A key someone copies from a page reads that one job's letter and your contact details, which the bookmarklet shows on that page anyway.

The logic is in `src/local-only.js`; the server logs each refused host or site once.

## Dashboard

Why it looks the way it does is in [Design](design.md).

| Where | What |
|---|---|
| The map | Every match that waits for you and everything you applied to, as a block in its district: Found, Ready, Applied, Interviewing, Offer or Closed. Found has room for the best 80 and shows their logos; point at one to read what it is. Press a block to open the job, or drag it to another district to move the job there. A found one dropped on Ready gets its application written. Drag or scroll the map to move it, zoom with Ctrl and the wheel, and come back with the arrow at the bottom right. With the keyboard, <kbd>Tab</kbd> goes from district to district and the arrow keys from block to block |
| Today's route | The first panel: how long everything takes that needs you today, the stops in order, "Everything today" or "Just the best", the dates after today, [what to learn next](how-it-works.md#what-to-learn-next), the jobs that need their posting's text, and what the last run did. "Start" goes to the first stop. [What counts as a stop](how-it-works.md#todays-route) |
| Street level | One stop up close. For an application: the letter with what to check in it, the resume with its new lines marked, then sending it (their form, the two PDFs, "I've sent it"). For the others: a follow-up message to copy, the interview prep, or the date and what they said. Keys: <kbd>N</kbd> or <kbd>Space</kbd> on, <kbd>A</kbd> I've sent it, <kbd>O</kbd> open their site, <kbd>S</kbd> skip the job (or not today), <kbd>I</kbd> keep it for later, <kbd>P</kbd> interview prep, <kbd>Esc</kbd> back to the map. After "I've sent it", <kbd>Z</kbd> takes it back |
| Search (<kbd>Ctrl</kbd> <kbd>K</kbd>) | Title, company, location and tags, across every run |
| The list | What a search or a filter finds; the same jobs light up on the map. The buttons above the map are filters ("Can sponsor a visa", "Remote", "Hires from …", "80 and up", "New today"), and the sentence above the list has them all: which jobs, country, lowest score, and under "More filters" the run, posting, company, visa, place, level, missing skills and a skill to learn. "Apply one by one" goes through the ones you can send. Point at a logo to tick a job, then skip, mark or reset the ticked ones together, with an Undo. Up and down go through the jobs |
| A job | The streets of its city, what to do next, why it scored what it did, what the sponsor lists say, [who is behind it](how-it-works.md#who-is-behind-the-job), what you have and lack, and the time there. Below: its papers, notes, people and what happened. Once you've applied: the next date, and what they said. "It's in …", at the bottom, moves it anywhere |
| Scores | "First look" means the quick score only; "Score it in full" gives it a full score and a letter now (a second look follows if it's a match). A job that came without its text, like one from a LinkedIn alert, has a box to paste the text in first |
| Write the application | Tailors your resume to the posting with AI and keeps the letter from the score, or writes a new one if your profile has changed since: a minute or two, and one of the day's free calls |
| Change it | The letter and the resume as pages you type in, with live keyword coverage. "Rewrite with AI" tailors it again; "Start over" throws it away. Titles, employers and dates always come from your resume |
| On their site | Opens the employer's page. It doesn't mark the job applied; when you're back, a message asks whether you did |
| Hide a company | At the foot of a job: removes the company's jobs now and rejects them in future runs. Undo in the message, or later in Settings → Companies |
| What Navlen did | When the next run is, and two weeks of runs, applications written and emails that moved a job. Beside it: what needs a look (a failed run, a source gone quiet), how much free AI is left today, who answers, and postings per source. With a paid key it shows what the AI cost in 30 days |
| Run now | Starts a run and shows its log; when today's run has already happened it asks first, and says what's left of the free quota |
| Menu | Run now, All jobs, What Navlen did, "Check Gmail for replies", How it works, Settings, Refresh, the free scores left. Day and night colors have a button beside it |
| Settings | General (how many jobs, thresholds, models, sources), Automation (schedule, autopilot, follow-ups, digest), Profile, Prompts (versions, preview), Searches, Company boards, Filter rules (with a "Test" against recent jobs), Companies (hidden ones, the official sponsor lists, visa sponsors of your own) |
| Addresses | `#today`, `#jobs` and `#activity` open a panel, `#today/ID` and `#jobs/ID` a job; `?job=ID` (the digest's links) opens one too, with `&apply=1` what it needs from you and with `&kit=1` the editor |
| Letter PDF, Resume PDF | What you see on screen. Without a saved application, the letter from the score and your resume with the posting's skills first |
| Bookmarklet | Each job has its own, under "Send it" at street level: drag it to the bookmarks bar, then click it on that job's application form to fill your name, email, phone and LinkedIn and show the letter. Chrome asks whether the site may connect to this computer: allow it, or the bookmarklet can't reach Navlen. It carries the job's key, so one from before 10 Dec 2026 says it's out of date: drag a fresh one |

## Development

```bash
# Full pipeline run
npm run apply

# Daily schedule
npm run schedule:install     # hourly check; runs once a day after the time in Settings
npm run scheduled            # one check now, as the task would (logs to data/scheduler.log)
npm run schedule:uninstall

# The official sponsor lists
npm run refresh:sponsor-lists # read them all now and look up every job's employer (a run does it by itself)

# The API + dashboard, and everything they need
npm start
npm start -- --no-open       # without opening the browser

# The two by themselves
npm run server        # in one terminal
npm run dev           # in another

# The demo: rebuilds the navlen_demo database with made-up jobs, then serves it
# (API on :3002, dashboard on :5174). Gemini, Gmail, email and runs are off in it.
npm run demo
npm run demo -- --seed-only   # just rebuild the data, e.g. before retaking screenshots

# Tests
npm test              # parsers, LinkedIn and Indeed alerts, dedup, relevance, visa, HTML cleanup, NDA redaction, per-company cap, inbox matching, settings, schedule, rules, profile, prompts, kits, tracker, sponsor lists, companies, logos, city maps, autopilot, digest, demo, free plan, reading a resume, .env
npm run test:web      # Vitest: the map and the route, what to check in a letter, what the panels say, the stores, components

# Wipe run data and start fresh (settings, searches, boards, rules, company flags, logos and city maps stay)
node --env-file=.env --input-type=module -e "
import mysql from 'mysql2/promise';
const c = await mysql.createConnection({ host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT), user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE, multipleStatements: true });
await c.query('SET FOREIGN_KEY_CHECKS=0; TRUNCATE jobs; TRUNCATE job_postings; TRUNCATE scored_jobs; TRUNCATE job_sponsors; TRUNCATE company_checks; TRUNCATE application_events; TRUNCATE application_kits; TRUNCATE kept_lines; TRUNCATE job_contacts; TRUNCATE source_health; TRUNCATE api_usage; TRUNCATE pipeline_runs; TRUNCATE inbox_syncs; SET FOREIGN_KEY_CHECKS=1;');
await c.end();
"
rm -f data/resume-embedding.json
```
