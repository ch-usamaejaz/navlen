# Navlen's design language

*Navlen* comes from *navigate*, so Navlen looks like a map. Your job search is a city, every job is a block in it, and what you have to do today is a route through the streets. The screen answers three questions before you read a word: **where does each job stand, what needs me today, and how long will it take?**

![The map: the districts Found, Ready, Applied, Interviewing, Offer and Closed with a block for each job, and a blue route with six numbered stops running through the streets. The panel on the left says 18 min, 6 stops, done by 09:44](screenshots/map.png)

## Why a map

Most job trackers are a table or a board of cards, and both leave the planning to you: which one first, and is there time for it before work? A map with a route on it has answered that for everyone who has ever followed one. You see where you are, where you're going, what's on the way and when you'll be there, and nobody has to explain it.

It also keeps the board. The districts are the columns and the blocks are the cards: you can still see everything at once, and drag a job to where it should be.

Two rules stand above the rest. You can look at it all day, so the ground is pale and quiet. And it explains itself, so every part of the picture means something. The sea, the parks and the trees are the only things on it that don't, and they stay behind the blocks.

## The city

- **Districts** are the stages: Found, Ready, Applied, Interviewing and Offer, from left to right. Closed lies by the water, off the way.
- **Streets** are what takes a job from one district to the next, so they're named after it: "Navlen writes it", "You send it", "They answer", "They decide". That is the whole flow, and whose turn it is.
- **A block** is a job. It says as much as its district needs: in Found only the logo, because there are many and you haven't chosen one yet; in Ready the role, the place, the visa and the score; in Applied how long ago you sent it; in Interviewing and Offer the next date.
- **An empty lot** is a job that's gone: a dashed outline where the block stood, with no wall and no stop.
- **A better match stands taller.** A block's height follows its score, up to 7 pixels of wall at 90 and above. The four best in Found also get four times the ground.
- **What you search for lights up, and the rest steps back.** The filters above the map and the list beside it show the same jobs the same way, so a filter never makes you lose your place.

Where the streets, the parks and the coast run is worked out from the blocks (`web/src/map.js`), so the city grows with your search and the route always finds a way through it.

## The route

The route is the one bold thing on screen. It starts at the white disc with the arrow, which is you, passes everything that needs you today and ends at the flag. Six kinds of stop can be on it:

| What's waiting | The stop says | Minutes |
|---|---|---|
| An application is ready | Apply to … | 3 |
| A follow-up is due | Follow up with … | 1 |
| You talk to them today or on the next working day | Prepare for … | 5 |
| A meeting is over | How did … go? | 2 |
| They want to talk, and there's no date yet | Answer … | 2 |
| An offer needs your answer | Answer … | 2 |

The big number is the time they take together. On a short day, "Just the best" leaves only the three best applications. Any stop can come off the route, and is back tomorrow.

**A day without stops looks like one**: "Nothing today", when the next run is, and a map without a route.

## Street level

Press Start and you're down in the street, at the first stop. The sign says what to do now and what comes after it, the paper lies beside the road, and the bar below has the rest of the trip.

![Street level: a blue sign says "Read your letter", with "Then check your resume" under it. Beside the road lies the letter, with the two sentences to check marked and numbered](screenshots/letter.png)

An application takes three steps: the letter, the resume, sending it. Each has one button that takes you on, and what you do there can be said in a few words. What to check is marked in the paper itself, at the line, with the same number as in the list beside it. The first one is open, with what you can do about it; on a phone that stands right under the line. When you have dealt with one, its mark goes and the next one opens.

**When you've sent one**, its block moves to Applied before your eyes, and a sign says what Navlen does now and where the trip goes on. Undo is right there.

## Color

| | Day | Night |
|---|---|---|
| Land, streets, blocks | `#E9ECE9`, `#FFFFFF`, `#FFFFFF` | `#192022`, `#2B3538`, `#273135` |
| Water, parks | `#BCD9DF`, `#D3E2C9` | `#173038`, `#1D2F27` |
| Panels | `#FFFFFF` | `#1F282B` |
| Words: full, quiet | `#12211D`, `#4C5F5A` | `#EDF3F0`, `#AEBDB8` |
| **The route** | `#2352DF` | `#5C88FF` |
| The sign | `#12276B` | `#1C347F` |

- **Blue is the route, and what takes you along it**: the line, its numbers, the button that goes on, a link. If it's blue, it leads somewhere. Nothing is blue for decoration, and no stage has a color of its own: where a job stands is where its block is.
- **The other strong colors belong to the companies.** Their logos are the only thing on the map that tells one block from another at a glance, so nothing competes with them.
- **Red is for what went wrong**, and for the second press on something that can't be undone.
- **Night is a map at night**, with its own colors. It follows your system, or the button at the top right.

![The same map in its night colors: dark ground, dark water and a lighter blue route](screenshots/map-night.png)

## Type

The typeface is [Sofia Sans](https://github.com/lettersoup/Sofia-Sans), which the type foundry Lettersoup drew for wayfinding signs in the city of Sofia. On the map it's used in its semi condensed width, as street names are. It's open source (SIL Open Font License) and served with the dashboard, so no font request leaves your computer.

The time left is the largest thing on screen at 46px, as it is in a car. A panel's title is 25px, a district's name 21px, a heading 16px, text 15px and the small print 13.5 to 14.5px. Figures all have the same width, so scores and minutes line up.

## Logos and places

- **A logo** comes from the feed or the email the job came in. Navlen keeps it and serves it itself. A company without one gets its first letter in two colors, always the same two for that company.
- **The map at the top of a job** shows the streets in the middle of its city, drawn in the same colors as the rest, with the logo standing on them. It's there because "Amsterdam" is a word, and this is where you'd be living. A job you can do from anywhere has none. Where the streets come from is in [How it works](how-it-works.md#the-city-on-a-jobs-page).

![The list of jobs whose employer can sponsor a visa, the job that's open with a map of Amsterdam, why it scored 93, what the list of sponsors says and what's missing, and beside it the map with only those jobs lit](screenshots/job.png)

## Paper is paper

Letters, resumes and postings are sheets with square corners, white by day and a little darker by night. Letters and resumes are set in Helvetica because the PDFs are: you read what the employer will get. You also change them there, by typing in the page itself.

![The editor: the resume as a page you type in, and beside it which of the posting's keywords are in it](screenshots/editor.png)

## Words

- It talks like someone giving directions: "Read your letter", "Then check your resume", "Nothing today". A button says what will happen, and the message after it uses the same words.
- The filters are a sentence, and each underlined part is a menu: "Jobs on the map in any country with 80 or more."
- An **application** is the letter and resume written for one job. A **posting** is what the employer wrote. (The code calls an application a *kit*; the screen never does.)
- It only says what's true. Without Gmail nobody watches for replies, and then nothing here claims so.
- An error says what failed and what to do next. An empty district says what would fill it.

The words about the flow come from one file (`web/src/flow.js`), so no two places can disagree.

## How it behaves

- **Navlen never sends anything**, and the screen never makes it look as if it did: the button says "I've sent it".
- **No "Are you sure?" popups.** What can be undone offers an Undo. What can't asks in its own button ("Throw this away?") and forgets after four seconds.
- **Motion follows something you did**: the map moves to the job you open, the next paper drives in. The route draws itself once, when you arrive. Nothing loops, except the line under a block whose application is being written. With *reduce motion* on, nothing moves.
- **The map moves like a map.** Drag it, scroll it, zoom with Ctrl and the wheel or with the buttons, and one button brings you back to the start of the route.

## In a narrow window

Below 720 pixels the city is one street. The route runs straight down it with the blocks on one side, and today's time is a sheet at the bottom that slides up to show the stops. Street level keeps its sign on top and puts the one button that goes on under your thumb. Between that and 1180 pixels, a job opens over the list instead of beside it.

![Three narrow windows: the street with its stops, a job with the map of its city, and a letter at street level](screenshots/narrow.png)

The API answers only the computer it runs on, so this is for a window beside the employer's site rather than for your phone.

## Accessibility

- **Text** has a contrast of at least 4.5:1 on everything it stands on, by day and by night. The route and the edges of fields have at least 3:1.
- **Color never carries a meaning alone.** A stop has a number, a score is a figure, a lit job is also in the list, and each tile in Found says its job, place and score to a screen reader.
- **The keyboard reaches everything.** Tab goes from district to district, the arrow keys from block to block, and the first Tab on the page offers to skip the map. What you can drag, you can also move from the job's panel.

Every screen passes axe (WCAG 2.2 AA) by day and by night, wide and narrow.

## Outside the dashboard

**The digest email** is today's route as an email: the same numbers on the same blue line, with a button at each stop. Mail clients don't load web fonts, so the type falls back to the system's.

**The bookmarklet's panel** is the sign from street level on the employer's own page. It lives in a shadow root, where that page's CSS can't reach it, and follows the system's day or night setting.

## Building with it

The tokens are in `web/src/styles/tokens.css` and the shared pieces in `base.css`; the map, the panels, street level and the settings each have a file of their own.

- Use `--route` only for the route and what takes you along it. Ask "where does it lead?" If there's no answer, use `--ink`.
- `.btn` is the next step, once on a screen. `.btn.line` is any other action and `.text-btn` a small one among text.
- `.sheet` is for documents. A panel is never a sheet.
- Geometry belongs in `map.js` and the rules of the route in `route.js`. Both are plain functions with tests, so a change to either can be checked without a page.

## What it leaves out on purpose

Rows of counters, grids of equal cards, colored status pills, tinted boxes with a colored left edge, small capitals with wide spacing, facts strung together with dots, arrows on buttons, sparkles for AI, gradients, glass, and near-black screens with one neon accent. Each has its place, but together they're the look of a product nobody made a decision about.
