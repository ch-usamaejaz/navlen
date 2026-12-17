# Configuring Navlen

Almost everything is edited in the dashboard (Settings, in the menu at the top right) and stored in MySQL, so a change needs no code edit and no restart. Only secrets live in `.env`.

## Secrets and connections (`.env`)

`npm start` makes this file from `.env.example` and puts your MySQL login in it, and the dashboard puts your Gemini key in it. The rest you add yourself, and it counts after a restart:

| Variable | Needed for |
|---|---|
| `GEMINI_API_KEY_FREE_TIER` | Required, unless you use a paid key. A free [Gemini key](https://aistudio.google.com/apikey) for scoring, tailoring and embeddings (see [The Gemini key](#the-gemini-key)) |
| `GEMINI_API_KEY` | Optional. A paid key, only used when there is no free one |
| `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` | Required. The database; the first run creates the tables |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Optional. The digest email, the hourly check for replies and the job alerts from [LinkedIn](how-it-works.md#linkedin-by-email) and [Indeed](how-it-works.md#indeed-by-email) ([app password](https://myaccount.google.com/apppasswords)) |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | Optional. The Adzuna source ([free key](https://developer.adzuna.com/signup)) |
| `JOOBLE_API_KEY` | Optional. The Jooble source ([free key](https://jooble.org/api/about)) |
| `CONFIDENTIAL_TERMS` | Optional. Client names under NDA and what to say instead: `Name=>generic description;Other=>…` |
| `RESUME_FILE` | Optional. Use this resume file instead of `resume.json` (and the per-role `resume.<role>.json` files); `npm run demo` points it at its made-up one |
| `PORT`, `WEB_PORT` | Optional. Where `npm start` puts the API (default 3001) and the dashboard (default 5173). With `npm run dev` the dashboard finds the API through `API_PORT` |

### The Gemini key

Google's free tier is enough for a run a day. What makes a key free is its project: create the key in [AI Studio](https://aistudio.google.com/apikey) in a Google Cloud project that has no billing account. A key from a project with billing is charged, whatever Navlen calls it. Limits count per project, so a second key in the same project doesn't add calls.

Without any key the dashboard opens and has a field to paste one in. Navlen asks Google whether the key works, which costs none of the quota, and keeps it in `.env` as `GEMINI_API_KEY_FREE_TIER`. With a free key, every call uses it. Nothing moves on to a paid key when the quota is used up, even if `.env` has both. To use a paid key, leave `GEMINI_API_KEY_FREE_TIER` empty; the dashboard then shows what the AI cost instead of the quota, and `run.dailyBudgetUsd` caps the spending.

## Settings

The names are the ones the API uses; in the dashboard each setting has a label and an explanation. The first groups are under Settings → General; the schedule, the autopilot, follow-ups and the digest are under Settings → Automation. Settings marked *free* or *paid* only count, and only show, with that kind of Gemini key.

| Setting | Default | Effect |
|---|---|---|
| `run.fullScoreBudget` | 30 | Jobs fully scored (breakdown, cover letter) per run |
| `run.proBudget` | 10 | Best matches that get a second look from a stronger model |
| `run.matchScore` | 60 | Score that counts as a match: it gets a block on the map, a place in the digest and, if it's among the best, a second look |
| `run.maxPerCompany` | 2 | Per-company cap: before full scoring, in the digest, and in the list when it shows more than what's on the map |
| `run.maxJobAgeDays` | 3 | Only jobs posted in the last N days are scored, and those Navlen sees for the first time, up to two weeks old |
| `postings.oldDays` | 120 | Point out postings that are open for N days or more |
| `run.expireAfterDays` | 30 | Jobs you haven't done anything with leave the map after this many days |
| `run.minDescriptionChars` | 600 | Shorter descriptions, like the first 500 characters that Adzuna sends, aren't fully scored until you paste the posting's text in the job's panel |
| `run.dailyBudgetUsd` | 2.00 | *Paid.* Scoring stops for the day at this Gemini spend (0 = no limit) |
| `quick.enabled` | on | Quick-score every kept job; off = pick by resume similarity |
| `quick.model` | gemini-3.1-flash-lite | *Paid.* Quick-score model |
| `quick.minScoreForFull` | 50 | Lowest quick score worth a full score |
| `quick.batchSize` / `quick.maxJobs` | 10 / 500 | Jobs per request / per run |
| `free.full` | gemini-3.8-flash, gemini-3.6-flash | *Free.* Full scores and letters. When the first has used up its day, the next takes over |
| `free.second` | gemini-4-hydrogen | *Free.* Second looks |
| `free.write` | gemini-3-flash-preview | *Free.* Tailored resumes and interview prep |
| `free.quick` | gemini-3.1-flash-lite | *Free.* Quick scores |
| `free.backup` | gemini-3.5-flash-lite | *Free.* Steps in when a job's own models are used up or too busy |
| `free.limits` | {} | *Free.* Limits that changed at Google, like `{"gemini-3.8-flash": {"rpd": 50}}`: `rpm` requests a minute, `tpm` input tokens a minute, `rpd` requests a day |
| `models.flash` / `models.pro` | gemini-3-flash-preview / gemini-3.1-pro-preview | *Paid.* Full-score and second-look models |
| `models.pricing` | {} | *Paid.* Prices for models missing from the built-in table |
| `schedule.enabled` / `schedule.time` | on / 09:00 | Daily run (needs the scheduled task) |
| `digest.enabled` / `digest.to` / `digest.maxJobs` | on / GMAIL_USER / 10 | Digest email |
| `tracker.followUpDays` | 7 | Reminder this many days after marking a job applied (0 = none) |
| `autopilot.enabled` | on | Write applications for the best new matches after each run |
| `autopilot.minScore` | 75 | Lowest score that gets an application (jobs you mark interested always qualify) |
| `autopilot.kitsPerRun` | 5 | Applications written per run, one per company |
| `autopilot.syncInbox` | on | Check Gmail for replies every hour (needs the scheduled task) |
| `app.dashboardUrl` | http://localhost:5173 | Base for digest links |
| `filters.minSalaryUsd` | 30000 | Reject if the known salary is below this (annual USD) |
| `filters.otherRegions` | on | Reject remote jobs that only hire in regions without your country, unless you could move there ([how](how-it-works.md#remote-jobs-that-only-hire-elsewhere)) |
| `sources.adzunaCountries` | 18 countries | Every Adzuna search runs in each |

The profile, prompts, searches, company boards, filter rules and company flags have their own tabs. A board can be added by its whole address, like `https://jobs.lever.co/acme`. The job sources are at the bottom of General: one that needs something in `.env` says so and is skipped until it's there.

**Fixed in code (`src/config.js`)**: `EMBED_BATCH_SIZE` 20, `QUICK_CONCURRENCY` 4, `FLASH_CONCURRENCY` 5, `PRO_CONCURRENCY` 3, `GEMINI_EMBEDDING_MODEL` (changing it invalidates every stored embedding), `FREE_LIMITS` (the free tier's limits per model), `PRICING_USD_PER_M_TOKENS`, `HTTP_MAX_CONCURRENT` 6, `HTTP_TIMEOUT_MS`.

## Your resume (`resume.json`)

The resume every prompt, application and PDF starts from. Upload it in the dashboard as a PDF or Word file (.docx), before the first run or later under Settings → Profile. It's read on your computer, without AI, and opens on a page where you correct it. Nothing is saved until you press Save, and the resume you had before stays next to it as `resume.before-YYYY-MM-DD.json`. A scanned PDF has no text to read, and the old `.doc` format has to be saved as `.docx` first.

What you save is `resume.json`. You can also write that file yourself, starting from `resume.example.json`. Git ignores your copies, so they never end up in a commit. Tailoring rewrites its wording for each job, but the titles, employers and dates always come from this file.

| Field | What it's for |
|---|---|
| `name`, `email`, `phone`, `linkedin`, `location` | The head of both PDFs and the form-fill bookmarklet. Write the location as "City, Country": Navlen takes your country from it. The phone number and LinkedIn can stay empty |
| `yearsOfExperience`, `summary` | The scores and the top of the resume |
| `skills`, `skillOrder` | Skills in groups of your own, and the order of the groups |
| `experience` | `title`, `company`, `from`, `to`, `highlights` and the `keywords` of each job, newest first |
| `education`, `certifications` | As they should stand on the PDF. Both are optional |
| `preferences` | Optional, and only used until you change your profile: `needsVisaSponsorship`, `openToRelocation`, `rolesOfInterest`, `rolesToExclude` |

Where you live and what you want can also be edited in Settings → Profile. Once you change something there, that profile is the one that counts. A `resume.frontend.json`, `resume.backend.json` or `resume.fullstack.json` next to it is used instead for jobs of that kind.

## The schedule

```bash
npm run schedule:install     # Windows: a task that checks every hour and at logon
npm run scheduled            # one check now, as the task would (logs to data/scheduler.log)
npm run schedule:uninstall
```

Each check starts the daily run once the time in Settings → Automation has passed and no run finished today, and looks in Gmail for replies. A check missed while the computer slept runs as soon as it wakes; the task doesn't wake the computer, so a laptop asleep at 09:00 runs the day's pipeline when it's opened. On macOS or Linux, a cron entry that runs `npm run scheduled` every hour does the same job; the dashboard's task status only knows Windows' Task Scheduler.

## Visa sponsors

The official sponsor lists need no setup: if your profile says you need a visa abroad, each run reads the ones that are due and [looks up every job's employer](how-it-works.md#who-can-sponsor-a-visa). Settings → Companies shows the lists and how recent they are.

```bash
npm run refresh:sponsor-lists                      # read them all now, instead of waiting for the next run
npm run import:visa-sponsors -- path/to/list.json  # add your own: { "knownSponsors": ["…", "…"] } (default: data/visa-sponsors.json)
```

Settings → Companies also marks a company as a visa sponsor or as none, and in the scoring that counts more than the official lists. It's where you hide companies you never want to see, too.
