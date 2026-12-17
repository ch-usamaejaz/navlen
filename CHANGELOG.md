# Changes

## 0.1.0

The first public version.

- Reads 14 job sources every day, drops what breaks your rules, and scores the rest against your resume on the free tier of Google's Gemini.
- Leaves out remote jobs that only hire in a region you don't live in, also when the job site calls them "Anywhere in the World", and says so when a posting contradicts itself.
- Writes a letter and a tailored resume for the best matches, and marks the lines that say more than your own resume does.
- Looks up employers on the official visa sponsor lists of the UK, the Netherlands, Ireland, Canada and the US.
- Tells you whether a company's remote jobs are open to people where you live, and what shows that the company exists.
- Skips a job by itself when it closes, and brings it back when the posting is up again.
- Tells you when a job is gone, keeps coming back or has been open for months, and looks again when you're about to apply.
- Tells what a job requires from what's only nice to have, and lowers a score for requirements you lack.
- Checks every run for things that can't be right, like a source that only sends old jobs, and tells you.
- Asks why you skip a job, and scores the next ones with that in mind.
- Shows your search as a map, with today's tasks as a route and the minutes it takes.
- Adds up the skills your matches ask for that you don't have yet.
- Follows replies in your Gmail, and sends a morning email.
- Starts with `npm start`: it sets up the database, and the dashboard asks for your resume and a Gemini key.

Known limits: the daily schedule installs itself only on Windows, and the searches it comes with are for senior JavaScript and TypeScript roles. Both are explained in the [README](README.md).
