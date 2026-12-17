# Navlen

**A co-pilot that guides you to your next role, anywhere in the world.**

Navlen, from *navigate*, runs on your own computer and on the free tier of Google's Gemini, so using it costs nothing. Every morning it searches 14 job sources for remote and relocation roles, looks up which employers can sponsor a visa, checks that the jobs are still open, scores each new posting against your resume, tailors your resume and writes a cover letter for the best matches, and emails you what's ready. Then it shows your job search as a map: every job is a block in it, and what needs you today is a route through the streets, with the minutes it takes. You read each application and send it yourself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/map-night.png">
  <img src="docs/screenshots/map.png" alt="The map: the districts Found, Ready, Applied, Interviewing, Offer and Closed with a block for each job, and a blue route with six numbered stops through the streets. The panel beside it says 18 min, 6 stops, done by 09:44, with a Start button">
</picture>

<sub>All pictures show made-up people, jobs and companies (`npm run demo`). Only the streets are real.</sub>

## How a day goes

1. **It searches.** At the time you choose, it reads about 3,400 postings: from Greenhouse, Ashby, Lever, Adzuna, Jooble, Remotive, RemoteOK, We Work Remotely, Arbeitnow, Himalayas, Hacker News and Y Combinator, and from the job alerts LinkedIn and Indeed send to your Gmail. Duplicates, jobs that fail your rules for role, stack, location, visa or salary, and jobs that are gone from the company's own site are dropped.
2. **It scores.** Every job left gets a quick score. The best 30 get a full score with a breakdown and a cover letter, and the top 10 are checked again by a stronger model.
3. **It writes.** For the best new matches (75 or more, up to 5 a day) it tailors your resume and writes the cover letter. Each application then waits for you in Ready, as a stop on the route.
4. **It reports.** A digest email lists the applications that are ready, the follow-ups due and the other new matches.
5. **You apply.** Press "Start", read the letter and the resume, send them on the employer's site and press "I've sent it". Navlen reminds you to follow up if there's no reply in 7 days.
6. **It keeps track.** Every hour it reads your Gmail. A confirmation, an interview invite, an offer or a rejection moves the job for you.

All of this fits in Gemini's free daily quota, with calls left for applications you ask for yourself. The dashboard shows how much of the quota is left and when it fills up again. When it's used up, the rest waits for the next day: no bill can start.

## Features

### A map that says what to do

The map at the top of this README is the whole dashboard. Found, Ready, Applied, Interviewing and Offer are its districts, and the streets between them say what takes a job on: "Navlen writes it", "You send it", "They answer", "They decide". A better match stands taller. The blue route passes everything that needs you today: applications to send, a follow-up that's due, an interview to prepare for. If you only have ten minutes, "Just the best" leaves the three best applications.

Drag a block to move a job, or drop a found one on Ready to have its application written. Replies in your Gmail move them without you.

### From stop to stop

![One stop up close: a blue sign says "Read your letter", the letter lies beside the road with two sentences marked, and the list beside it says what to check in each, with the buttons Keep it and Cut it](docs/screenshots/letter.png)

Press Start and you go through them one by one. The sign says what to do now and what comes after it. Navlen marks the sentences in the letter that deserve a second look: a skill you don't have, a number that isn't in your resume, a promise about moving or your visa. Then you check the resume and send both on the employer's site. If you press "I've sent it" by mistake, Undo takes it back. It all works from the keyboard too.

### Can you back it up?

![The resume up close, with two lines marked. The list beside it says that GraphQL is listed for another job and that "Architected" is a bigger word than the person's own, and offers Keep it, Use mine and Cut it](docs/screenshots/resume.png)

AI that tailors a resume likes to improve it: a skill moves to another job, "built" becomes "architected". Navlen compares every line with your own resume, marks the ones that say more than you did, and shows your own line next to each. Keep it, use yours, or cut it. The letters own up as well: when a job needs something you haven't done, the letter says so in one plain sentence.

### Applications you can check line by line

![The editor: the resume as a page you type in, with the posting's keywords beside it](docs/screenshots/editor.png)

You edit the letter and the resume as the pages they will be. Beside them you see which of the posting's keywords are in your resume and which are missing, and that changes as you type. Titles, employers and dates always come from your own resume; the AI only changes the wording. Download both as PDFs.

### Scores that explain themselves

![The jobs whose employer can sponsor a visa as a list, one of them open with the streets of Amsterdam, why it scored 93 and what's missing, and the map with only those jobs lit](docs/screenshots/job.png)

Every full score says why: the skills you have and the ones you lack, whether the level is right, the visa outlook, the location and any red flags. You also see the streets you'd be walking through and what time it is there. What's only nice to have doesn't count against a job, and neither does Go when they ask for "Python, TypeScript or Go" and you know TypeScript. Skip a job, and Navlen asks why in one click: the pay, the place, the skills or the work. [The next scores count on it](docs/how-it-works.md#learning-from-what-you-skip).

The filters are a sentence you change word by word, including by visa, place, level and missing skills, and what they find lights up on the map.

### What to learn next

A score tells you what you lack for one job. Navlen also adds that up: the skills the jobs on your map ask for that aren't in your resume, how many ask for each, and for how many of those it's the only thing you lack. Press one, and the jobs behind the number light up on the map. It's counted in the postings themselves, so it takes none of the day's AI calls. [How it counts](docs/how-it-works.md#what-to-learn-next).

### Employers that can sponsor a visa

If you need a visa to work abroad, Navlen looks up every employer on the official lists: who holds a sponsor licence in the UK and the Netherlands, and who was approved to hire from abroad in Ireland, Canada and the US. The job's panel tells you what it found, under which name, with a link to the list: "Can sponsor a visa. Kadijk B.V. is on the Dutch list of recognised sponsors." The scores take it into account, and one press lights up only these employers. The lists are downloaded whole and searched on your computer, so nobody learns which employers you look at. [More about the lists](docs/how-it-works.md#who-can-sponsor-a-visa).

### Who is behind the job

"Remote" often means remote in one country. Navlen adds up everything it has read from a company and tells you whom its remote jobs are for: "Hires worldwide: 35 of the 58 remote jobs Navlen has seen are open to anyone", or "All 9 remote jobs Navlen has seen are for people elsewhere". It also says what shows that the company exists: a careers page of its own, or its name on an official list. When it finds nothing it says so, and never calls a company fake. One press lights up the remote jobs at companies that hire where you live. [How it knows](docs/how-it-works.md#who-is-behind-the-job).

### Jobs that are really open

Job boards keep postings up long after the job is gone, and some are put up again every few weeks. Navlen compares what it found with the company's own site, remembers every time a job was put up, and looks again when you're about to apply. So it can tell you: "Gone from Quay's own site, though LinkedIn still shows it", "Put up 4 times since May", "Open for 7 months". A job that's gone gets no application and leaves your route. The doubtful ones stay, with the reason on their block, because only you can decide whether they're worth ten minutes. [How it knows](docs/how-it-works.md#is-the-job-still-open).

### A morning email

<img src="docs/screenshots/digest.png" alt="The digest email: today's route with a button at each stop, the applications first and then the follow-up that's due, and below it more matches" width="560">

The same route by email: the applications that are ready and the follow-ups due, with a button at each stop that opens it in the dashboard. Below it are the other matches, with a short reason each.

### And also

- **Interview prep:** once you've applied, likely technical and behavioral questions with answers drawn from your experience, topics to brush up on and questions to ask.
- **People, notes and a history** on every application.
- **What Navlen did:** every run, application and email, which sources bring in jobs, who answers, and how much free AI is left today.
- **Form-fill bookmarklet:** fills your name, email, phone and LinkedIn on an application form and keeps the cover letter beside it.
- **Confidential work stays confidential:** client names under NDA are replaced with a generic description everywhere text could reach an employer.

## You stay in control

- **It never submits an application.** LinkedIn's terms forbid automated applying, and application forms ask legal questions (work authorization, sponsorship) that only you should answer.
- **It keeps to your facts.** Titles, employers and dates always come from your resume, the prompts forbid new facts, and the writing rules in your profile go into every prompt. AI can still overstate a highlight, so reading both pages is always the first step.
- **Everything is a setting.** Your profile, the scoring prompts (versioned, with a preview), searches, company boards, filter rules, models and the schedule are all edited in the dashboard, with no code changes.
- **Your data stays with you.** Navlen runs on your machine and keeps everything in your own MySQL database. Its API answers only this computer: other devices on your network can't reach it, and other websites open in your browser can't read it.
- **Gemini doesn't learn who you are.** It gets the postings, your profile and what your resume says you did. On the free tier Google uses that to improve its products, and people may read it, so your name, contact details, employers and schools go out as stand-ins like `EMPLOYER_1`. Your computer puts the real names back into the answer.

## Get started

You need [Node.js](https://nodejs.org) 22 or later and MySQL 8 (Docker is fine).

```bash
git clone https://github.com/ch-usamaejaz/navlen.git
cd navlen
npm start
```

The first time, `npm start` installs the packages, asks for your MySQL login and creates the database. Then it opens the dashboard, and that shows the rest:

1. **Upload your resume** as a PDF or Word file. It's read on your computer, without AI. Check what was found, correct it, and save.
2. **Paste a Gemini key.** [Get a free one](https://aistudio.google.com/apikey) in a Google Cloud project without billing: that's what keeps it free.
3. **Press Run now.** The first run takes about 20 minutes.

The searches and filter rules it comes with look for senior JavaScript and TypeScript web roles. If yours is different, change them in **Settings** under **Searches** and **Filter rules**, and add searches for your own country. **Profile** holds where you live, your level and stack, and what to avoid. **Automation** sets the time of the daily run and what Navlen does on its own.

To have it run every morning on Windows, also when the dashboard is closed, use `npm run schedule:install` once.

Some things need a line in `.env`: the digest email, reply tracking and the job alerts from LinkedIn and Indeed need a Gmail [app password](https://myaccount.google.com/apppasswords), and free [Adzuna](https://developer.adzuna.com/signup) and [Jooble](https://jooble.org/api/about) keys add two more sources. [Configuration](docs/configuration.md) has them all.

**Just looking?** `npm run demo` opens the dashboard with made-up data at http://localhost:5174. It only needs MySQL (set in `.env`). Nothing in the demo calls Gemini, reads Gmail or starts a run; only the streets around a job come from the internet.

## Learn more

- [How it works](docs/how-it-works.md): the daily loop, the scoring, the applications it writes, the free quota and Gmail tracking
- [Configuration](docs/configuration.md): `.env`, every setting and the schedule
- [Reference](docs/reference.md): the tech stack, project layout, database, API and development tasks
- [Design](docs/design.md): why it looks like a map, and the rules that keep it consistent

## Coming up next

This isn't built yet. It's what we'll be covering next:

- **Someone to write to.** Suggest a person at the company, with a short message that you send yourself.

## Help make it better

Found a bug, or is a job source you use missing? [Open an issue](https://github.com/ch-usamaejaz/navlen/issues/new/choose). If you want to fix or add something yourself, [CONTRIBUTING.md](CONTRIBUTING.md) says how to start, and `npm run demo` gives you made-up data to work with. Please report security problems [in private](SECURITY.md).

## Built with

Node.js, Express and MySQL; Google Gemini through `@google/genai`; Vue 3, Pinia and Vite, with a map it draws itself; pdf-lib, nodemailer and imapflow. There's no headless browser: every source is read through public JSON APIs, feeds or plain HTML.

The streets around a job come from [OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://openmaptiles.org/), with data from [OpenStreetMap](https://www.openstreetmap.org/copyright). Cities are looked up with [Open-Meteo](https://open-meteo.com/), from [GeoNames](https://www.geonames.org/). The typeface is [Sofia Sans](https://github.com/lettersoup/Sofia-Sans) by Lettersoup.

## Good to know

- The schedule uses Windows Task Scheduler. On macOS or Linux, run `npm run scheduled` every hour with cron. The task doesn't wake a sleeping computer: a missed morning runs as soon as it wakes.
- Google's free models are sometimes too busy to answer. A run then waits for them, and after a while a smaller backup model does the work, so a run can take half an hour. The run's log says when the backup answered.
- Jobs from LinkedIn and Indeed come out of the job alerts they email you ([LinkedIn](docs/how-it-works.md#linkedin-by-email), [Indeed](docs/how-it-works.md#indeed-by-email)). An alert has little or nothing of a job's text: paste the text in the job's panel, and it's scored in full.
- AI tailoring can still overstate a highlight. Read every line before you send it.
- Chrome asks before a website may connect to this computer, and the form-fill bookmarklet needs that: it runs on the employer's page and gets your details from Navlen. Allow it when Chrome asks.
- More in [Known limitations](docs/how-it-works.md#known-limitations).

## License

[MIT](LICENSE): use it, change it and share it. Respect each job source's terms of service.
