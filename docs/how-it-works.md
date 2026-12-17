# How Navlen works

Navlen runs one loop a day, plus an hourly look at your inbox. This page explains each step and the decisions behind it. For the settings that tune each step, see [Configuration](configuration.md).

## The daily loop

```
   14 sources          dedup +            embed every       quick score      best 30 →
   (Greenhouse,        filter rules       kept job vs       every kept       full score with
   Ashby, Lever,       (from MySQL):      resume            job, 10 per      reasons (cover letter,
   Adzuna, Jooble,     role / stack /     (gemini-          request          breakdown) → top 10
   Remotive, WWR,      location / visa /  embedding-001)    (gemini-3.1-     get a second look
   RemoteOK, HN,       salary / hidden        ↓             flash-lite)            ↓
   Arbeitnow, YC,      companies         similarity             ↓            MySQL + dashboard
   Himalayas, your         ↓             ranking          picks what gets    + digest email
   mailed alerts)   →  jobs table    →                 →  a full score   →  + Gmail IMAP sync
                                                                             + PDF export
                                                                             + applications for
                                                                               the best
```

A `npm run apply` invocation does the whole pipeline in about 20 minutes for ~3,400 fetched jobs, inside [Gemini's free quota](#the-free-quota). Most of that time it waits for its turn, because the free tier allows only a few calls a minute. The Windows scheduled task (`npm run schedule:install`) starts it once a day, emails the digest afterwards and checks Gmail for replies every hour.

## Inside a run (`npm run apply`)

```
┌──────────────────────────────────────────────────────────────────────────┐
│  src/apply.js                                                            │
│                                                                          │
│  0. GET_LOCK('navlen_pipeline')        → a second run exits (code 2)     │
│     loadSettings(), loadActiveRules()  → this run's settings and rules   │
│     loadProfile(), loadActivePrompts() → who you are, prompt versions    │
│     startPipelineRun()                 → row in pipeline_runs            │
│                                                                          │
│  1. fetchAllSources()                  → enabled sources in parallel     │
│       Searches (Jooble, Adzuna) and company boards come from MySQL;      │
│       each search/board records its last count or error.                 │
│       LinkedIn's and Indeed's job alerts are read in your Gmail.         │
│       A board answering 404 on 3 runs in a row is switched off.          │
│       At most 6 requests in flight overall; 429/5xx/timeouts retried.    │
│                                                                          │
│  2. saveJobs()                         → dedup_hash(title+company)       │
│       One row per job, and one for every place it was put up.            │
│       A job that came without its text takes it from another source.     │
│       What the company's own site no longer lists is marked as gone.     │
│                                                                          │
│  3. Sponsor lists                      → if you need a visa abroad       │
│       Reads the official lists that are a week or a month old again,     │
│       and looks up every job's employer on those of its countries.       │
│                                                                          │
│     Companies                          → src/employers.js                │
│       Which of them hire where you live, and what shows they exist.      │
│                                                                          │
│  4. filterJob(each new job)            → reject if:                      │
│       - title / location / stack rules match (filter_rules table)        │
│       - no engineering signal, company hidden, "no sponsorship" outside  │
│         your country, onsite or hybrid in a city of your country you     │
│         don't work in (both from the profile), salary under floor        │
│                                                                          │
│  5. Embed kept jobs → cosine similarity to the resume (cached)           │
│                                                                          │
│  6. QUICK SCORES (free.quick, 10 jobs per request, 4 in parallel)        │
│       Every kept job gets a 0-100 score + one-line reason, saved as      │
│       scored_jobs.stage = 'quick'.                                       │
│       All requests failing → this run falls back to similarity order.    │
│                                                                          │
│  7. PICK THE FULL-SCORE QUEUE                                            │
│       Quick-scored jobs (this run and earlier ones still fresh), filter  │
│       rules re-applied, quick score ≥ quick.minScoreForFull, best first; │
│       max run.maxPerCompany per company; run.fullScoreBudget jobs.       │
│       Postings under run.minDescriptionChars wait for you to paste       │
│       their text.                                                        │
│                                                                          │
│  8. FULL SCORES (free.full, 5 in parallel) → stage = 'full'              │
│       score, summary, breakdown (matched/missing skills, level, visa,    │
│       location, red flags, ATS keywords) and cover letter; gaps checked  │
│       against the posting; learns from what you applied to and skipped   │
│                                                                          │
│  9. SECOND LOOKS (free.second) for the top run.proBudget at or above     │
│     run.matchScore → scored_jobs.pro_*                                   │
│                                                                          │
│     Every Gemini call waits its turn inside the free limits. Once the    │
│     quota is used up for every model that could help, the rest waits     │
│     for the next run (this one is marked partial, with a warning).       │
│                                                                          │
│  10. AUTOPILOT: applications for up to autopilot.kitsPerRun jobs at or   │
│      above autopilot.minScore (interested first, one per company):       │
│      resume tailored, letter written, the job moves to Ready             │
│                                                                          │
│  11. PICTURES for the map: the companies' logos that are still missing,  │
│      and the streets around the best jobs. Each is fetched once.         │
│                                                                          │
│  12. SELF-CHECK (src/selfcheck.js): does what came in make sense?        │
│                                                                          │
│  13. finishPipelineRun() → ok/partial/failed                             │
│      Every full-score call failing (a bad key, say) fails the run.       │
└──────────────────────────────────────────────────────────────────────────┘
```

## Finding jobs

How the day's postings become a short list.

### Cross-source dedup
Same job from a LinkedIn alert + Greenhouse + Remotive → ONE row. `dedup_hash = sha256(normalize(title) + '|' + normalize(company))`. Legal forms don't count, so "Acme GmbH" and "Acme" are the same company. Every place the job was put up is a row in `job_postings`, with the date it was posted, when a run last saw it and when it was gone. When the first source only had a title or a few lines, the job takes its text from one that has more.

### Is the job still open?
Boards keep postings up after the job is gone, so Navlen asks the places that know, without any AI:

- **The company's own site.** Greenhouse, Ashby and Lever list every job a company has open. A posting that was on that list and no longer is, is gone. Jobs found elsewhere, on LinkedIn say, are compared with the same list. Titles differ between sites, so Navlen only says that a job isn't there when nothing on the list comes close.
- **The posting itself.** For jobs that wait for you, Navlen opens the page again on sites that say when a job is closed: Arbeitnow, Remotive, Remote OK, We Work Remotely, Himalayas and Y Combinator. That happens in the daily run and, a few pages at a time, in the hourly check. The other sites don't say it, so about those jobs you only learn how old they are. An email with job alerts counts as a sighting on the day it was sent, not on every day Navlen reads it. And an employer may close a job on its own site while a job site still shows it: if you run into that, skip the job with "It's closed".
- **Once more when you apply.** On your way through the route, Navlen looks up the job you're at and the one after it, unless it saw them in the last hour. If one has closed, the sign says so before you read the letter.
- **What it saw before.** A job that is put up for the third time, with at least three weeks between the times, "keeps coming back".

| What the block says | What it means | What Navlen does |
|---|---|---|
| No longer open | Every posting it knows of is gone, or it's gone from the company's own site | No scores, no application, no stop on the route. It leaves Found. A job with an application written, or one you marked interested, is skipped with the reason "It's closed", by the run or the hourly check. It comes back when the posting is up again. If you put it back yourself, it stays |
| Ask where they hire | The place is another region, the text says "we hire globally" ([remote jobs elsewhere](#remote-jobs-that-only-hire-elsewhere)) | Points it out |
| Not on their own site | The company's own list has nothing like it | Points it out |
| Keeps coming back | Put up three times or more | Points it out |
| Open for 7 months | Longer than `postings.oldDays` (120 days; about a quarter of all postings on company sites are older than that) | Points it out |

The job's panel has the whole sentence, with a link when there's a posting to see. If a job you never acted on is put up again after three weeks or more, it counts as new again. The sentence of filters has a part for all this: "whose postings raise a doubt", "that are no longer open".

**What it can't tell.** An old posting can be a real job that's hard to fill, or one that's always open because the company hires for it all year. And a company can list a job it has no plans to fill. Navlen tells you what it saw, not why.

### LinkedIn, by email
LinkedIn emails you the jobs that match your job alerts, and Navlen reads those emails in your own Gmail (the last 7 days, read only). It never opens a link in them. The only thing it loads is the companies' logos, as your mail program does when it shows you the email. To set it up:

1. Search for a job on LinkedIn and switch on the job alerts toggle of the results. You can have 20 alerts.
2. Under "Manage alerts", choose email, daily.
3. Put `GMAIL_USER` and `GMAIL_APP_PASSWORD` in `.env`. Navlen reads the alerts on its next run.

An alert names a job's title, company and place, but not its text. Such a job gets a quick score from its title (at most 70). If it scores 70, the first panel says that it came without its posting ("Paste its text"): open the posting, copy its text and paste it in the job's panel, and it's scored in full like any other. The same goes for the few lines some other sources give. Adzuna, the biggest of them, sends the first 500 characters, which often only describe the company, so a full score would be a guess. If the same job is on the company's own site or on another source with its whole text, Navlen takes the text from there.

### Indeed, by email
Indeed has no job search for other programs, and it turns them away from its site. What it does have is job alerts by email, and Navlen reads those in your Gmail in the same way: the last 7 days, read only, without opening a link. To set it up:

1. Search on Indeed, for example for "full stack developer" in your city, and another time for remote jobs.
2. Enter your email address under the results to get new jobs, and choose daily. Use the Gmail address from your `.env`.

It also reads the "job match" emails that employers have Indeed send you. Both have a line or two of the posting at most, so these jobs get a quick score, and a full one once you've pasted the text. The pay an alert mentions is in the job's text. A place without a country gets the one of the Indeed site it came from: "Cape Town" from za.indeed.com is "Cape Town, South Africa".

### What Navlen reads from a posting by itself
Some facts decide about a job before any AI sees it, so Navlen reads them with plain rules (`src/facts.js`): what it pays (`src/salary.js`), and what it says about visas and where you'd work (`src/visa.js`). It reads sentence by sentence, because the words alone mislead: "not eligible for relocation assistance" offers nothing, and "help people start a business from anywhere in the world" isn't about your desk. When a source sends such a fact as a field of its own, as Ashby, Lever, Adzuna and others do, that counts before the text. When these rules get better, the next run reads the stored jobs again.

### How old a job may be
Only jobs from the last few days are scored (`run.maxJobAgeDays`, 3). A job also counts as new when Navlen sees it for the first time now and it's at most two weeks old. Otherwise a computer that was off for a weekend, or a site that sends a job late, would cost you jobs without a word. Good quick scores wait up to two weeks for a full one.

### Is this run right?
A source can answer without an error and still send nonsense. For a while, Navlen read Hacker News's hiring thread of March 2020 every day, and nothing looked broken. So at the end of every run it looks at what it brought (`src/selfcheck.js`) and says so when

- a source only sends old jobs, brings far less than usual, or didn't answer many of its searches,
- the filter rules leave out every developer job of a company,
- pay can't be right, names came in broken, or many jobs were left out for their age,
- the quick score is far from the full one, or most full scores end low,
- there was no run for days.

You see it in "What Navlen did" under "Needs a look", in the run's log and in the morning email. It finds what it was told to look for. It can't tell whether a score is right, so now and then read a posting next to its score.

### Home-country exemption
Jobs in the country you live in (Settings → Profile) don't need visa sponsorship, so the visa filter is bypassed and the prompt treats them as native applications. Navlen recognises your country by its name, by the usual short forms and cities of some 20 countries (`src/countries.js`: "Austin, TX", "Remote (US)"), and by the cities you list in the profile. Onsite or hybrid jobs in the cities you list are rejected, except in the ones where you'd work onsite. The salary floor is in dollars, so it doesn't count for a job at home that pays in a local currency.

### Remote jobs that only hire elsewhere
"Remote" often means remote within one country: "Remote - United States", "Europe Only", "Remote, AMER". When you live somewhere else, Navlen rejects such a job before any AI reads it, so the free quota goes to jobs you can get. `src/regions.js` reads the location, and it only rejects a job when it understands every word of it and none of the places can include your country. "Remote (West Coast)" stays, and so does "Remote, EMEA" for someone in Pakistan, which some companies count in. The quick score looks at those.

The place has to be the employer's own, and some sites put a label over it. We Work Remotely calls nearly every job "Anywhere in the World", while the text starts with "Headquarters: Remote - USA". Navlen takes that line when it names a place to be remote in. Just a city says where the company is, so then the label stays. And when the job is also on the company's own site, the place given there counts. A job without any place is "Remote", never "Worldwide".

These stay as well:

- If you're open to relocating: jobs that offer a visa or help with the move, and jobs that name an office too ("London, UK; Remote, UK").
- If you're open to relocating and don't need a visa abroad: all of them.
- Jobs whose title says "Worldwide".
- Jobs whose text says the opposite of their location, like "We hire globally" under "Remote, AMER". The block says "Ask where they hire".

The reason is stored with the job ("remote, but not from Kenya: Remote - United States"). To see such jobs anyway, switch off `filters.otherRegions` in Settings → General. Jobs rejected before that stay rejected.

### Expiry and counts
A job you haven't done anything with leaves the map once its posting date (or the date Navlen first saw it) is older than `run.expireAfterDays`. A search still finds it, and so do the filters when they say "Jobs of any kind". Found holds the matches, which are jobs fully scored at or above `run.matchScore` and still fresh, and the jobs you marked interested. The map has room for the best 80 of them; the list shows the others too.

## Scoring

Quick scores for everything, careful ones for the best, inside a free quota.

### Quick scores, then full scores
Every kept job gets a quick score from a small model (10 jobs per request), using the same caps as the full rubric: seniority, stack, visa, location limits. A small model is easily impressed, so it doesn't only get the start of the posting. It gets the part that says what the job asks for, and what Navlen found in the whole text: required skills your resume doesn't show, years of experience, a language you'd have to speak, whether a remote job is open to you (`src/essence.js`). The full-score budget then goes to the best quick scores instead of the top of an embedding ranking. A job loses a point for every day it has been up when its turn is decided, so fresh ones go first. Quick-scored jobs stay candidates for two weeks, so a strong job that missed today's budget is picked up tomorrow. Embedding similarity still breaks ties and is the fallback when quick scoring is off or failing.

### Score breakdown
A full score returns structured fields besides the number: a summary, matched and missing skills, level, visa and location fit, red flags and the posting's ATS keywords. Visa, level, location and the number of missing skills are database columns, so the list can filter on them. Scores made before the breakdown keep their ATS bullets; re-score a job to get one.

### What counts as a gap
A posting lists more than it requires, and the AI tends to write all of it down as missing. So it's asked for two lists, what the job requires and what would be nice to have, and Navlen then holds both against the posting's own sentences and your resume (`src/gaps.js`), without AI:

- "At least one of Python, TypeScript or Go" is met by one of them. So are "Java or a similar language" and "AWS, GCP, or Azure".
- What stands below "Nice to have" or is called "a plus" is only nice to have.
- "Unspecified tech stack" is nothing you lack.

Only requirements lower a score. With one missing a job gets at most 89, with two 84, with three 74, with four 64 and with more 59, so from three on no application is written by itself. What you lack is read again whenever you open a job, so a skill you add to your resume is off the list at once. The score itself stays until you press "Score it again".

A job that requires a language you don't speak, or is written in one, gets at most 55, and so do a remote job for a region without your country and one that only takes people who already live there ("You currently live in the Netherlands"). The quick score has the same limits. Navlen takes it that you speak English and the language of the country you live in. Put any others in your resume.

It reads sentences, not minds: "React, Python or Go" may mean two things, and then it counts as a requirement.

### Learning from what you skip
When you skip a job, Navlen asks why. One click answers it, and you can leave it open or change it later on the job's panel.

| You say | What the next scores make of it |
|---|---|
| Missing skills | Jobs that need the same skills score lower |
| Place or visa | Jobs with the same problem of place or visa score lower |
| Pay | Jobs that pay about that score lower. It says nothing about the work |
| Not my kind of work | Jobs with similar work score lower |
| It's closed | Nothing: that isn't about you |

The last ten skips with a reason and the last five jobs you applied to go along with every score, the quick ones too. It takes no extra AI calls. A skip without a reason isn't passed on, because a title alone can mislead: you may have skipped a "Full Stack Engineer" for its pay. On the free plan, the AI gets the titles and reasons without the companies' names.

### What to learn next
The list under today's route adds up what the jobs on the map ask for and your resume doesn't have. Navlen knows the names of about 140 skills, with the ways people write them ("k8s" and "EKS" are Kubernetes), and looks for them in the postings on your computer. No AI is involved. Names that are ordinary words too only count where they can't mean anything else: "Go to market" isn't the language, and neither is "Spring 2027" the framework.

For any other trade it learns the names from the full scores: a skill that three of them say you lack is on the list, and so are the jobs whose score names it. What nobody can learn, like "8+ years of experience", is left out.

A skill shows up once three jobs ask for it. It's left out when one of your resumes has it, or when your profile says you don't work with it. "It's the only thing you lack" comes from the full scores. Jobs that are gone or said no still count, because they say what employers want as well.

### Who can sponsor a visa
What a posting says comes first. Jobs in your own country need no visa, a posting abroad that rules sponsorship out ("no sponsorship", "US citizens only") is dropped, and one that offers it, or a move, scores 5 points more.

Most postings say nothing. So if your profile says you need a visa abroad, every run looks up each job's employer on the official list of the country the job is in:

| Country | The list | What being on it means | Read again |
|---|---|---|---|
| United Kingdom | [Licensed sponsors](https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers) with an A rating for Skilled Workers | It can sponsor | Weekly |
| Netherlands | [Recognised sponsors](https://ind.nl/en/public-register-recognised-sponsors/public-register-work) for work | It can sponsor | Weekly |
| Ireland | [Employers given work permits](https://enterprise.gov.ie/en/what-we-do/workplace-and-skills/employment-permits/statistics/), this year and last | It has done it before | Weekly |
| Canada | [Employers approved to hire from abroad](https://open.canada.ca/data/en/dataset/90fed587-1364-4f33-a9ee-208181dc0b97) in the last four quarters: high-wage jobs and the Global Talent Stream | It has done it before | Monthly |
| United States | [Employers approved for H-1B hires](https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub), this fiscal year and last, without extensions | It has done it before | Monthly |

Together that's about 219,000 employers. Navlen downloads each list whole and searches it on your computer, so nobody learns which employers you look at. The lists are public: the UK's is under the Open Government Licence v3.0, Canada's under the Open Government Licence – Canada, the Dutch and Irish ones may be used when the source is named, and the American one is public information. If one can't be read, the copy from before still counts, and "What Navlen did" says so.

**Names.** A posting says "Acme", the list says "ACME (UK) LIMITED". Navlen compares names without capitals, accents, the legal form and the country, and knows "trading as". If they're the same then, the dashboard says that the employer *can sponsor a visa*, or *has sponsored visas*. If they're only the same without words like "Bank", "Technologies" or "Group", it says *may*. It always prints the name on the list and links to it, so you can see whether that's them. Recruiters are left out, because a list says nothing about who they hire for.

**What it does.** The answer is on the job's block and in its panel, and in the digest, and both scores take it into account. "Can sponsor a visa", above the map, lights up only these jobs. Nothing is dropped for not being on a list. If you know better, mark the company as a sponsor, or as none, under Settings → Companies.

**What it can't tell.** Being on a list means that an employer can sponsor, or has done it, not that it will for this job. Not being on the UK's or the Dutch one means that it has no licence under that name. On the other three it means little: it may never have asked.

### Who is behind the job
A job's panel answers two questions about the company. Both answers come from what Navlen has read anyway, without AI, and every run works them out again.

**Remote: does it hire where you live?** One posting that says "Remote" tells you little. All of a company's postings together tell you more: "35 of the 58 remote jobs Navlen has seen are open to anyone, 15 only to people elsewhere". Only the employer's own words count for that: the place on its own careers page, or a sentence like "We hire globally". A job site's label doesn't. We Work Remotely's "Anywhere in the World" counts as not saying. Where the postings say nothing, [Remote in Tech's list](https://remoteintech.company/) of about 880 remote companies fills in. Volunteers keep it, under the ISC licence, so the postings count for more, and it only counts for companies that are remote first and have a remote job.

**Company: is there any sign of it besides the posting?** A careers page of its own, its name on an official list of employers, or a place on Remote in Tech's list. The line says which and links to it, so you can see whether that's them. Recruiters are named as such, and so is an employer that keeps its name back.

There are no stars and no "fake". A company on no list may be small or use another name there, so Navlen says that it didn't find it and leaves the looking up to you. Nothing is dropped or scored lower for it. "Hires from …", above the map, lights up the remote jobs at companies that take people from your country, and the sentence above the list can show the ones Navlen couldn't confirm.

Remote in Tech's list is downloaded whole once a week and searched on your computer. No register is asked about a single company, because that would tell somebody which employers you look at.

### Candidate profile
Settings → Profile holds who the scores are for: the country and city you live in, the cities you'd work onsite in, whether you need sponsorship abroad, your level, stack, stacks you avoid, target and excluded roles, how applications present you, and writing rules. Until you change something there, it follows your resume: where you live comes from its `location` ("City, Country"), and the rest from its `preferences`. A run doesn't start before it knows your country. The filters use the location fields; the prompts use the rest through `{{placeholders}}`; every cover letter, tailored resume and interview prep follows the writing rules. Each run records the profile it used.

### Versioned prompts
Settings → Prompts edits the full-score rubric, the quick-score instructions and the resume-tailoring prompt. The resume, profile, posting, writing rules and answer format are added around them, so an edit can't break the format of the answer. Saving makes a new version; every score and application records the version that produced it, and an older version can be made active again. "Preview" shows the whole prompt for your newest scored job without calling the AI.

## The free quota

Gemini's free tier allows a number of calls a day for each model, and only a few a minute. A day's run fits in it because each of Navlen's jobs has a model of its own:

| What for | Model | Free calls a day | A typical run uses |
|---|---|---|---|
| Comparing postings with your resume (embeddings) | gemini-embedding-001 | 1,000 | 200–500 |
| Quick scores, 10 jobs in each | gemini-3.1-flash-lite | 500 | 20–35 |
| Full scores and letters | gemini-3.8-flash, then gemini-3.6-flash | 20 each | 30 |
| Second looks, and applications that need a new letter | gemini-4-hydrogen | 20 | 10 |
| Tailored resumes and interview prep | gemini-3-flash-preview | 20 | 5 |
| Backup for all but the embeddings | gemini-3.5-flash-lite | 500 | none on a good day |

These are the limits AI Studio showed on 10 December 2026. Google changes them now and then and doesn't promise them; [AI Studio](https://aistudio.google.com/) lists yours, and `free.limits` corrects Navlen's copy.

**The day** runs from midnight to midnight Pacific time, so it may start again in the middle of yours. The dashboard shows when, on your own clock, and how many calls each job has used.

**The minute** has limits too: 5 calls for the better models, 15 for the small ones and 30,000 tokens for embeddings. Each model has a line, and a call waits in it until it fits. That's what makes a run take about 20 minutes.

**When a model is too busy**, Google turns the call away, and the refusal still counts as one of the day's calls. So Navlen doesn't keep knocking: a busy model rests for 15 seconds, then twice as long each time, while the next one works. A run waits up to two minutes for a job's own models before it asks the backup; when you press a button, the backup answers at once. The run log names the model when it wasn't the first choice. The backup is smaller: on ten jobs the paid models had already scored, its scores were 4 points lower on average, and it agreed on which jobs were matches for 8 of them.

**When the quota is used up** for every model that could help, what's left waits for the next run. Nothing moves on to a paid key.

### What Google gets to see
On the free tier Google uses what it's sent to improve its products, and people may read it ([terms](https://aistudio.google.com/docs/terms)). So what says who you are stays on your computer (`src/mask.js`): your name, email, phone and links, your employers, schools and certificate numbers go out as stand-ins such as `CANDIDATE_NAME` and `EMPLOYER_1`, and the answer gets the real ones back. What still goes out is what the scores need: the postings, what your resume says you did and when, your skills, and from your profile where you live, your level and what you're looking for. "Preview" under Settings → Prompts shows exactly what is sent.

In the European Economic Area, Switzerland and the United Kingdom, Google's terms give free calls the same protection as paid ones. They also say that an app you offer to users there needs a paid key.

### With a paid key
Without a free key Navlen uses `GEMINI_API_KEY` and the models under `models.*`. A run takes 8–12 minutes and costs about $0.65 to $0.75. Every call logs its tokens and cost, thinking tokens included (they're billed as output), and before each scoring call the run checks today's spend against `run.dailyBudgetUsd` and stops once it's reached. Google doesn't use paid calls to improve its products, so your details go out as they are, except client names under NDA.

## Preparing applications

What Navlen drafts for you, and what it never changes.

### Autopilot
After full scoring, each run writes applications for up to `autopilot.kitsPerRun` (default 5) jobs: new or interested, fully scored, fresh, not hidden, at or above `autopilot.minScore` (default 75), one per company, jobs you marked interested first. If the free quota runs out, the run stops writing and says how many were left. They wait in Ready, as stops on today's route and in the digest, and "What Navlen did" lists each one ("Application written"). The autopilot never submits an application: LinkedIn's terms forbid automated applying, and application forms ask legal questions (work authorization, sponsorship) that you should answer yourself.

### An application and its keyword coverage
An application (the code calls it a *kit*) is a letter and a resume for one job. It starts from your resume and the score's cover letter and keywords. Writing it, by the autopilot or with "Write the application", reorders skills and rewrites the summary and highlights for the posting, but titles, employers, dates and education always come from the resume, and the prompt forbids new facts. If the letter is from before your profile last changed (your writing rules, say), the same call writes a new one; a letter you've edited stays as it is. Coverage counts the posting's keywords found in that resume, matching variants such as "NodeJS" and "Node.js". Read every line before sending: tailoring can still overstate.

### What to check before you send it
AI rewords most of a resume when it tailors it, and now and then a line ends up saying more than you did. So Navlen compares both papers with your own resume and marks what you may not be able to back up (`src/claims.js`, `web/src/checks.js`). It compares the texts word by word, without AI.

In the letter, at most four things:

- a skill your resume doesn't have, and whether the letter says so openly;
- a number that's neither in your resume nor in the posting;
- a promise about moving, starting or your visa, which comes from your profile and may have changed;
- praise such as "proven" or "extensive" that your resume doesn't have.

In the tailored resume, every line with:

- a skill that isn't on your resume, or that you list for another job: "You list GraphQL for Orchardline, not for Tidewell Pay";
- a number that isn't on your resume, or that belongs to another job;
- a bigger word than yours, such as "architected" where you wrote "built";
- praise your resume doesn't have.

Lines that only say the same in other words aren't marked. For each marked line you see your own one, and you choose: **Keep it**, **Use mine** or **Cut it**. Undo takes any of them back. A line you kept isn't marked again for that job (the `kept_lines` table), unless its words change.

It knows the skills in `src/skills.js` and the ones your resume lists. What isn't marked can still be wrong, so this doesn't replace reading it.

### Owning up to what you lack
When a letter is written, the AI gets the list of skills that the posting names and your resume doesn't show, from the same comparison. It may not claim any of them. If the job [requires](#what-counts-as-a-gap) some, the letter says plainly that you haven't worked with the most important one, and what comes closest. What is only nice to have stays out of it. Left to guess, it claimed skills people didn't have and denied some they did. Letters you already have stay as they are.

### Confidential client names
Set `CONFIDENTIAL_TERMS` in `.env` as `Name=>replacement;Other=>replacement`. The names are replaced, on whole words and longest first:
- when the resume is loaded, so Gemini, both PDFs and the dashboard never see them;
- in every Gemini output: reasoning, cover letter, ATS bullets and interview prep;
- in API responses and the cover-letter PDF, which also covers text generated before the setting existed.

## The map

How the dashboard turns all this into a picture, and where its parts come from. None of it uses AI.

### Today's route
A job is a stop on the route when it needs you today:

| The job | The stop | Minutes |
|---|---|---|
| Its application is ready | Apply to … | 3 |
| You applied, and the follow-up is due | Follow up with … | 1 |
| You talk to them today or on the next working day | Prepare for … | 5 |
| The meeting is over | How did … go? | 2 |
| They invited you, and there's no date yet | Answer … | 2 |
| They made an offer, and the answer is due or has no date | Answer … | 2 |

The time at the top is the sum, so it's an estimate: some letters need more than a minute. "Just the best" leaves only the three best applications. A stop you take off stays off until tomorrow.

### The companies' logos
LinkedIn's alerts, We Work Remotely, Remotive, RemoteOK, Himalayas and Y Combinator send the address of a company's logo along with its jobs, and a company's own board on Greenhouse, Ashby or Lever shows one. A run downloads the ones still missing, the best jobs' first and at most 80, and keeps them in MySQL. Your browser gets them from there, so no other site learns which jobs you look at. Only pictures of up to 1.5 MB from the open web are taken, and the dashboard shows a company without one as its first letter.

### The city on a job's page
Which city a posting means is looked up in [Open-Meteo's place search](https://open-meteo.com/en/docs/geocoding-api), which is built on GeoNames. It also knows the time there. The streets around the middle come from [OpenFreeMap](https://openfreemap.org/), which serves OpenStreetMap's data. The first learns the name of a city and the second which piece of the map you need; neither learns of the job or the company. Each city is fetched once, by a run or when you first open a job there, and kept in MySQL as outlines of about 100 kB.

When it isn't certain which city is meant ("Springfield", "EMEA"), or you can work from anywhere, there's no map.

## Keeping track

What happens after you apply.

### Follow-ups
Marking a job applied sets a reminder `tracker.followUpDays` (default 7) days out, unless one is already set; interviewing, or going back to interested (an undo), clears only that automatic reminder; an offer, rejection, closing it without an answer, skip or reset clears it. A reminder you set on a job you haven't applied to yet counts too. When it's due, it's a stop on today's route, with a short message you can change and copy, and a line in the digest, which is also sent when only follow-ups are due. Opening a posting doesn't mark a job applied: you do, or a confirmation in your Gmail does.

When nobody answers, close it with "No answer" in the job's panel. It goes to Closed, counts as an application without a reply in the response rates, and still tells the scoring what you like. If they write after all, the Gmail check moves it on.

Once they want to talk, the same date says when, with a time if you give one, and once there's an offer, when they need your answer.

### Reading your Gmail
- **Sensitive filter**: bank/payroll/tax/medical emails skipped BEFORE any body parsing. An employer that is a bank still counts when the email is plainly about an application.
- **Platform emails**: from LinkedIn/Indeed/etc., only "your application was sent to X" and "your application to [job] at X" count, for the job at X. The recommended jobs below such an answer, digests and alerts are ignored.
- **Whole-word company matching**: a company must appear as whole words in the subject or sender name, or be the sender's domain (so "Wing" doesn't match "following"). Body-only mentions also need most of the job title.
- **How a no is recognised**: sentence by sentence, in the plain and the formatted text. "If you are not selected" and "we can't reply to everyone" aren't one.
- **Classification order**: offer > rejection > acknowledgement subject > interview. "Application received" emails that mention scheduling stay acknowledgements.
- **Title-aware matching**: when you apply to multiple roles at the same company, each ack email matches its specific position by title keywords.
- **Auto-promote**: `new` job + employer ack/interview/offer email with high-confidence company match → flips status automatically.
- **Jobs move on their own**: a reply moves a job to its next district (interview invite → Interviewing, rejection → Closed, offer → Offer). Only a newly seen email does that, so a job you moved yourself stays where you put it. Each check is recorded; "What Navlen did" says when the last one was and what it moved.
- **Message-ID dedup**: re-syncing same inbox never adds duplicate timeline rows, and one email never counts for two jobs.
- **Days without a check**: a check reads back to the last one that worked, up to 30 days, so nothing is missed while the computer was off.

### Daily schedule and digest
`npm run schedule:install` registers a Windows scheduled task that runs `src/scheduled.js` every hour and at logon. Once the time in Settings has passed, and no run finished today, it starts the pipeline (`trigger = schedule`); a failed run is retried at the next check, up to 3 times a day. Afterwards it emails the digest to `digest.to` or GMAIL_USER, unless there's nothing to say: no new applications, no other matches, no follow-ups due and no failure. First comes the route: the applications the run wrote and the follow-ups due, each with a button that opens it right there in the dashboard. Then come the other matches at or above `run.matchScore` (per-company cap, with links to the posting and the dashboard). The subject says the same in short: "4 applications ready to send, 6 more matches, 1 follow-up due (Thu 10 Dec)". Every hourly check also looks in Gmail for replies (`autopilot.syncInbox`) and opens a few of the waiting jobs' pages, to see whether they're still there. If MySQL isn't running, nothing can be done, and `data/scheduler.log` says so. After three checks in a row like that you get one email about it, because otherwise the days would pass in silence. `npm run schedule:uninstall` removes the task.

### Run records
Every run writes a `pipeline_runs` row. "What Navlen did" lists it under "Needs a look", and the first panel says so, when the last run failed, stopped without a result, or had failing sources, embeddings or scoring calls. A failed run never looks like a quiet day.

## Settings

### Changing settings without a restart
Everything you might tune lives in MySQL and is edited in Settings: each setting is validated on save, and only changed values are stored, so "Reset" returns to the code default. Filter rules are either words (whole words, case-insensitive: "intern" doesn't match "internal") or JavaScript regexes; "Test" shows which of the last 14 days' jobs a rule would match before you add it. Rule changes also apply to quick-scored jobs still waiting for a full score.

## Known limitations

- Jobs from LinkedIn's alerts come without their text, so you have to paste it for a full score. If LinkedIn changes how its emails look, the run says that no job could be read from them.
- Same-source dedup is aggressive: a company with three openings of the same title, or the same one in three cities, gets one job. If the one shown is gone, its panel links to one that's still open.
- No Lever boards are seeded (the well-known ones moved to other systems); add one under Settings → Company boards.
- The schedule uses Windows Task Scheduler and runs only while you're logged in. It doesn't wake a sleeping computer: missed checks run as soon as it wakes, so a laptop that sleeps through 09:00 runs the day's pipeline when it's opened.
- The official sponsor lists know employers by their legal name. One that hires under another name is missed, and two companies can share a name, so look at the name the job's panel prints.
- The salary parser misses many ranges written in prose, and can mistake other numbers near salary words for a salary.
- Google's free models are at times too busy to answer. A run still finishes, but takes up to half an hour, and the smaller backup model does more of the scoring.
- With a paid key, second looks by Gemini Pro are sometimes erratic, dropping 30 points or more from the first score over an unclear location.
- Gmail moves a job only when the email names the company in its subject, its sender or beside the job's title. An employer that writes under another name is missed, so move that job yourself.
- What Navlen says about a company comes from the postings it has read. With one or two of them that's a hint and no more.
- Scores made before the breakdown existed have none, so the filters for visa, place, level and missing skills hide those jobs until they're re-scored.
- AI tailoring can still overstate a highlight. Read every line before you send it; the editor is there to fix what isn't true.
- Since version 142, Chrome asks before a website may connect to this computer. The form-fill bookmarklet runs on the employer's page and gets your details from Navlen, so it waits until you allow it.
- Applying stays manual: Navlen prepares each application up to the employer's form, and you submit it.
