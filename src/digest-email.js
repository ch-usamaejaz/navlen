// The digest email: what the dashboard says in the morning, in the same look (docs/design.md): the sign
// with what there is to do, today's stops on their route, then the other matches. It only turns data into
// text, so it can be tested without a database. Mail clients load no web fonts and draw no SVG, so the
// type falls back and the name has no mark.

import { payText } from './salary.js';

const INK = '#12211d';
const QUIET = '#4c5f5a';
const LINE = '#d5dcd8';
const LAND = '#e9ece9';
const ROUTE = '#2352df';
const SIGN = { background: '#12276b', quiet: '#b6c6f7' };
const FONT = "'Sofia Sans','Segoe UI',Roboto,Helvetica,Arial,sans-serif";
/** Checking and sending one application, as the dashboard counts it (MINUTES in web/src/route.js). */
const MINUTES_EACH = 3;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => Number(n ?? 0).toLocaleString('en-GB');
const count = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const formatDay = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const companyName = (j) => j.company || 'Unknown company';

const MODES = { remote: 'remote', hybrid: 'hybrid', onsite: 'on site' };

/** Where the job is, and how you'd work there unless the location already says so. */
function placeText({ location, workMode }) {
  const place = (location || '').trim();
  const mode = MODES[workMode];
  if (!place) return mode ? capitalize(mode) : '';
  return !mode || new RegExp(mode.replace(' ', '[- ]?'), 'i').test(place) ? place : `${place}, ${mode}`;
}

/** The pay stays on one line. */
const placeAndPay = (j) => [placeText(j), payText(j.pay).replaceAll(' ', '\u00a0')].filter(Boolean).join(', ');

/** "due today", "due yesterday", "due on Wed 9 Dec". */
function dueText(at, now) {
  const day = (d) => new Date(d).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  return `due ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `on ${formatDay(at)}`}`;
}

/** "a, b and c". */
const sentence = (parts) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

// --- the pieces of the page ------------------------------------------------------------------------

const row = (style, body) => `<tr><td align="center" style="${style}">
<div style="max-width:600px;margin:0 auto;text-align:left;word-break:break-word">${body}</div></td></tr>`;
const card = (body) => row(`padding:12px 12px 0;color:${INK}`, `<div style="padding:20px 20px 22px;border-radius:18px;background:#ffffff">${body}</div>`);
const h2 = (text) => `<h2 style="margin:0;font-size:18px;font-weight:600;line-height:1.3">${esc(text)}</h2>`;
const p = (text, style = '') => `<p style="margin:6px 0 0;font-size:15px;line-height:1.5${style}">${text}</p>`;
const link = (href, text) => `<a href="${esc(href)}" style="color:${ROUTE};font-weight:600;text-decoration:none">${esc(text)}</a>`;
/** The first one is filled, the others are outlines, as in the dashboard. */
const button = (href, text, filled) => `<a href="${esc(href)}" style="display:inline-block;padding:8px 17px;border:1px solid ${filled ? ROUTE : LINE};border-radius:20px;background:${filled ? ROUTE : '#ffffff'};color:${filled ? '#ffffff' : INK};font-size:15px;font-weight:600;text-decoration:none">${esc(text)}</a>`;

/** A job. A stop has its number on the route, which goes on to the next one; any other is a line in a list. */
function entry({ stop, score, title, lines, links }, i, all) {
  const isLast = i === all.length - 1;
  const road = isLast ? '' : `;background:linear-gradient(${ROUTE},${ROUTE}) 10px 0/6px 100% no-repeat`;
  const number = `<td valign="top" width="26" style="padding:0${road}"><div style="width:26px;height:26px;border-radius:50%;background:${ROUTE};color:#ffffff;font-size:14px;font-weight:700;line-height:26px;text-align:center">${stop}</div></td>`;
  const below = isLast ? 0 : stop ? 24 : 16;
  const border = stop || !i ? '' : `;border-top:1px solid ${LINE}`;
  const top = stop ? 2 : i ? 14 : 0;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;color:${INK}"><tr>
${stop ? number : ''}<td valign="top" style="padding:${top}px 0 ${below}px ${stop ? 14 : 0}px${border}">
<div style="font-size:16px;font-weight:600;line-height:1.35">${esc(title)}</div>
${lines.filter(Boolean).map((l) => `<div style="margin-top:2px;color:${QUIET};font-size:15px;line-height:1.45">${esc(l)}</div>`).join('\n')}
<div style="margin-top:${stop ? 11 : 7}px;font-size:15px">${links.map(([href, text]) => (stop ? button(href, text, stop === 1) : link(href, text))).join(' &nbsp; ')}</div></td>
${score == null ? '' : `<td valign="top" align="right" width="44" style="padding:${top}px 0 0 12px${border};font-size:17px;line-height:1.3">${score}</td>`}
</tr></table>`;
}

// --- the email -------------------------------------------------------------------------------------------

/**
 * One run as an email: { subject, html, text }. kits are the applications it wrote, jobs the
 * other matches, followUps what is due today, waiting how many quick-scored matches are left,
 * withoutText how many need their posting's text first, spend what the day's AI cost, or null on
 * Google's free tier.
 */
export function digestEmail({ run, kits, jobs, followUps, waiting, withoutText = 0, spend, matchScore, base }, now = new Date()) {
  const c = run.counts;
  const day = formatDay(`${run.runDate}T12:00:00`);
  const failed = run.status === 'failed';
  const jobLink = (j) => `${base}/?job=${j.id}`;
  const stopLink = (j) => `${jobLink(j)}&apply=1`; // opens what it needs from you

  const news = [
    kits.length ? `${count(kits.length, 'application')} ready to send` : '',
    jobs.length ? count(jobs.length, kits.length ? 'more match' : 'new match', kits.length ? 'more matches' : 'new matches') : '',
    followUps.length ? `${count(followUps.length, 'follow-up')} due` : '',
  ].filter(Boolean);
  const subject = failed ? `The run on ${day} failed` : `${news.join(', ') || 'No new matches'} (${day})`;

  const are = (n) => (n === 1 ? 'is' : 'are');
  const [it, its] = kits.length === 1 ? ['it', 'It has'] : ['them', 'Each has'];
  const stops = [
    ...kits.map((k) => ({ score: k.score, title: `Apply to ${companyName(k)}`, lines: [k.title, placeAndPay(k), k.posting && `${k.posting}.`], links: [[stopLink(k), 'Check and send']] })),
    ...followUps.map((f) => ({ title: `Follow up with ${companyName(f)}`, lines: [`${f.title}, ${dueText(f.followUpAt, now)}`, f.followUpNote], links: [[stopLink(f), 'Follow up']] })),
  ].map((s, i) => ({ stop: i + 1, ...s }));
  const route = stops.length ? {
    title: kits.length ? `${count(kits.length, 'application')} ${are(kits.length)} ready to\u00a0send` : `${count(followUps.length, 'follow-up')} ${are(followUps.length)} due`,
    text: kits.length ? `${its} a letter and a resume written for the job. Check ${it}, then send ${it} on the employer's site. That takes about ${kits.length * MINUTES_EACH} minutes.` : '',
    entries: stops,
  } : null;
  const matches = jobs.length ? {
    title: kits.length ? count(jobs.length, 'more match', 'more matches') : `${count(jobs.length, 'new match', 'new matches')} to look through`,
    entries: jobs.map((j) => ({ score: j.score, title: companyName(j), lines: [j.title, placeAndPay(j), j.breakdown && `${j.breakdown}.`, j.reasoning], links: [[jobLink(j), 'Read more'], [j.url, 'On their site']] })),
  } : null;

  // What needs you leads; a run with nothing in it says so.
  const parts = [route, matches].filter(Boolean);
  if (failed) parts.unshift({ title: `The run on ${day} failed`, entries: [], problems: [run.error || 'No error was recorded.', ...run.warnings] });
  else if (!parts.length) parts.push({ title: 'Nothing new today', text: `Nothing scored ${matchScore} or more.`, entries: [] });

  const did = [`${num(c.flash_scored)} scored in full`, c.kits_built ? `${count(c.kits_built, 'application')} written` : '', spend == null ? '' : `$${spend.toFixed(2)} spent on Gemini`].filter(Boolean);
  const left = [
    waiting ? `${count(waiting, 'more looks', 'more look')} good and ${waiting === 1 ? 'waits' : 'wait'} for a full score; the next run takes the best.` : '',
    withoutText ? `${count(withoutText, 'job sounds', 'jobs sound')} right but came without ${withoutText === 1 ? 'its' : 'their'} text. Paste it in Navlen and ${withoutText === 1 ? 'it gets' : 'they get'} a score.` : '',
  ].filter(Boolean).join(' ');
  parts.push({
    title: `${count(c.fetched ?? 0, 'posting')} read`, text: `${capitalize(sentence(did))}${spend == null ? ", all on Google's free AI quota" : ''}.${left ? ` ${left}` : ''}`, entries: [],
    problems: [...(run.status === 'partial' ? run.warnings : []), ...(run.checks ?? []).map((c) => `${c.strong} ${c.text}.`)],
  });
  const [lead, ...rest] = parts;
  const problemTitle = failed ? 'What went wrong' : run.status === 'partial' ? 'Some steps had problems' : 'Needs a look';
  const problemsOf = (part) => (part.problems ?? []).slice(0, 5);
  const entries = (part) => part.entries.map(entry).join('\n');
  const problems = (part) => (problemsOf(part).length ? `<h3 style="margin:14px 0 0;font-size:15px;font-weight:600">${problemTitle}</h3><ul style="margin:4px 0 0;padding-left:20px;font-size:15px;line-height:1.5">${problemsOf(part).map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '');

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;background:${LAND}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${LAND};font-family:${FONT}">
${row('padding:12px 12px 0;color:#ffffff', `<div style="padding:18px 20px 22px;border-radius:18px;background:${SIGN.background}"><div style="color:${SIGN.quiet};font-size:15px;font-weight:600">Navlen</div>
<h1 style="margin:12px 0 0;font-size:28px;font-weight:700;line-height:1.12">${esc(lead.title)}</h1>${lead.text ? p(esc(lead.text), `;color:${SIGN.quiet}`) : ''}${problems(lead)}</div>`)}
${lead.entries.length ? card(entries(lead)) : ''}
${rest.map((part) => card([h2(part.title), part.text ? p(esc(part.text), `;color:${QUIET}`) : '', part.entries.length ? `<div style="margin-top:14px">${entries(part)}</div>` : '', problems(part)].join('\n'))).join('\n')}
${row(`padding:22px 32px 34px;color:${QUIET};font-size:14px;line-height:1.5`, `${link(base, 'Open Navlen')}<br>This comes after each scheduled run. You can switch it off in Settings, under Automation.`)}
</table>
</body></html>`;

  const text = [
    ...parts.flatMap((part) => [
      part.title, ...(part.text ? [part.text] : []), '',
      ...part.entries.flatMap((e) => [
        `${e.stop ? `${e.stop}. ` : ''}${e.title}${e.score == null ? '' : ` (${e.score})`}`, ...e.lines.filter(Boolean).map((l) => `  ${l}`), ...e.links.map(([href, t]) => `  ${t}: ${href}`), '',
      ]),
      ...(problemsOf(part).length ? [`${problemTitle}:`, ...problemsOf(part).map((w) => `- ${w}`), ''] : []),
    ]),
    `Open Navlen: ${base}`,
  ].join('\n').replaceAll('\u00a0', ' ');

  return { subject, html, text };
}
