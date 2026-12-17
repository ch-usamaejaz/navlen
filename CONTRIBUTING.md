# Helping with Navlen

Thank you for looking. Bug reports, job sources and small fixes are all welcome. For something bigger, [open an issue](https://github.com/ch-usamaejaz/navlen/issues/new/choose) first, so we can agree on it before you spend an evening on it.

## Start

You need Node.js 22 or later and MySQL 8.

```bash
git clone https://github.com/ch-usamaejaz/navlen.git
cd navlen
npm install
cp .env.example .env     # then put your MySQL login in it
npm run demo             # made-up jobs at http://localhost:5174, no Gemini key needed
```

The demo has its own database, `navlen_demo`, and builds it again at every start. Your own data stays as it is.

Before you send a pull request:

```bash
npm test
npm run test:web
npm run build
```

The [reference](docs/reference.md) says where everything is, [how it works](docs/how-it-works.md) says why, and [design](docs/design.md) has the rules for the screens.

## What to keep in mind

- **Navlen never sends an application.** The person does that, after reading it. Changes that apply by themselves don't fit.
- **It has to fit in Gemini's free tier.** A day has few calls, so count or compare on the computer where you can, and say in the pull request how many calls a change adds.
- **Nothing personal goes to the AI.** Names, contact details, employers and schools are replaced before a prompt is sent. New prompts go the same way.
- **It doesn't invent.** A letter or resume may only say what the person's own resume says.
- **Only made-up people and companies** in code, tests and pictures. Never a real resume, and no keys.
- **The database changes through a new file in `migrations/`.** Files that are already there stay as they are.

## Adding a job source

A source is one file in `src/sources/`. It reads a public API or a feed and returns a list of jobs. Look at `remotive.js` for a small one, add yours to the list in `src/sources/index.js`, and add a test with a short made-up answer from the site.

By contributing you agree that your work is shared under the [MIT license](LICENSE).
