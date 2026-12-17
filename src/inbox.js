import { simpleParser } from 'mailparser';
import { getDb, addApplicationEvent } from './db.js';
import { gmailReady, withMailbox } from './gmail.js';
import { applyStatusFollowUp } from './tracker.js';
import { decodeEntities, stripHtml } from './http.js';
import { nameKeys } from './company-names.js';

const ACK_RE = /\b(thank you for (applying|your (application|interest))|we (have )?received your application|application (was|has been) received|we got your application|application (is )?(in (the )?works|under review|being reviewed))\b/i;
// How employers say no. One of these in a sentence is enough, unless the sentence is about something that
// may still happen ("if you are not selected") or about how they answer ("we can't reply to everyone").
const REJECTION_RES = [
  /\b(?:we (?:regret to inform|are sorry)|(?:won't|will not|not) be (?:moving|going|proceeding|progressing) (?:forward|ahead|further|with)|not progressing your application|not the right fit at this time)\b/i,
  /\bunfortunately,? (?:we|after)\b/i,
  /\bunfortunately\b.{0,160}\b(?:other (?:candidates|applicants)|another candidate|(?:another|a different) direction|a direction that|not (?:been )?(?:selected|successful|shortlisted)|unsuccessful)\b/i,
  /\b(?:candidates|applicants) whose (?:qualifications|backgrounds?|profiles?|experience|skills)\b/i,
  /\b(?:decided|chosen|chose|opted) (?:to (?:move|proceed|go|continue|progress)\b.{0,60}\b(?:other|another|different)|not to (?:move|proceed|go|continue|progress|pursue|advance))\b/i,
  /\b(?:mov(?:e|ing)|proceed(?:ing)?|go(?:ing)?|progress(?:ing)?) (?:forward|ahead|on)\b.{0,60}\bwith (?:other|another|different) (?:candidates?|applicants?)\b/i,
  /\b(?:unable|not able) to (?:proceed|move forward|progress|take your application|offer you (?:a|the|this) (?:position|role|job|interview))\b/i,
  /\b(?:does not|doesn't|do not|don't) (?:meet|match|fit) (?:the|our) (?:\w+ ){0,2}(?:criteria|requirements|needs)\b/i,
  /\bnot (?:be )?selected\b/i,
  /\b(?:position|role|vacancy|opening|job)\b.{0,60}\b(?:has|have) (?:now |already |since |just )?been filled\b|\bposition filled\b/i,
  /\b(?:your )?application (?:was|has been|is) (?:unsuccessful|rejected|declined|not successful)\b/i,
];
const NOT_YET = /\b(?:if (?:you|your|we|the|this|selected|not)|in case|should (?:you|your|we)|whether)\b/i;
const ABOUT_ANSWERS = /\b(?:respond|reply|replies|contact|get back to|feedback|every (?:applicant|application|candidate)|each (?:applicant|application|candidate)|reschedul\w*|postpone\w*|delay\w*)\b/i;
/** Whether a text says no to your application. */
function saysNo(text) {
  return text.split(/(?<=[.!?])\s+/).some((sentence) => REJECTION_RES.some((re, i) => {
    const found = re.exec(sentence);
    if (!found || NOT_YET.test(sentence.slice(0, found.index))) return false;
    return i !== 1 || !ABOUT_ANSWERS.test(sentence); // "Unfortunately, we" starts all kinds of sentences
  }));
}
const INTERVIEW_RE = /\b(would (you )?like to (schedule|set up)|invite you to (a|an) (call|interview|conversation|chat)|technical (interview|screen|assessment)|first[-\s]round (interview|screen|call)|schedule (a|an) (call|interview|chat|meeting|screen)|book (a|an) (call|interview|chat|meeting)|find (a )?time to (chat|talk|meet|interview)|available.*for (a|an) (call|interview|chat|conversation)|when (are|would) you (be )?available|propose.*times?.*(call|interview)|please pick (a|an) (time|slot)|here are (a few|some) times|use (this|the following) link to schedule)\b/i;
const OFFER_RE = /\b(offer of (employment|the position)|we['’]?d like to (extend|make).*offer|pleased to offer|congratulations.*offer|formal offer letter|offer letter attached)\b/i;
// A subject that says "we got your application" wins over scheduling words in the body
// ("if your profile fits, we'll schedule a call") that would otherwise read as an invite.
const SUBJECT_ACK_RE = /\b(application (received|submitted|confirmation|confirmed)|thanks? (you )?for (applying|your application|your interest)|received (your application|successfully)|we('ve| have) received your application|your application (to|at|for) .+ (received|submitted))\b/i;
// LinkedIn's notification after an Easy Apply. The company is in the subject.
const PLATFORM_APPLICATION_SENT_RE = /\byour application was sent to (.+?)\s*$/i;
// And the one that passes on the employer's answer: "Your application to Senior Engineer at Northlight".
const PLATFORM_ANSWER_RE = /^\s*your application to (.+) at (.+?)\s*$/i;
// Job boards whose own name appears in their emails; a job AT one of these companies
// must not match just because the platform's name is in the footer.
const PLATFORM_COMPANY_NAMES = new Set([
  'linkedin', 'indeed', 'glassdoor', 'jobgether', 'ziprecruiter', 'monster', 'wellfound',
  'angellist', 'dice', 'simplyhired', 'remoteok', 'weworkremotely', 'himalayas', 'arbeitnow',
  'remotive', 'naukri', 'workatastartup', 'jooble', 'adzuna',
]);
// Company named only in the body: also require most of the job title to appear.
const BODY_MATCH_MIN_TITLE_SCORE = 0.5;

const SENSITIVE_FROM_DOMAINS = /(?:^|[.@])(chase|wellsfargo|bankofamerica|citibank|citi|usbank|capitalone|amex|americanexpress|discover|hsbc|barclays|lloyds|santander|natwest|deutsche-bank|bbva|tdbank|pnc|charles\.?schwab|fidelity|vanguard|etrade|robinhood|interactivebrokers|coinbase|binance|kraken|kucoin|gemini\.com|paypal|venmo|cashapp|wise\.com|revolut|payoneer|stripe\.com|squareup|zelle|jazzcash|easypaisa|hbl|ubl|mcb|nbpfunds|meezanbank|alfalah|allied|askari|faysalbank|silkbank|standardchartered|irs\.gov|hmrc\.gov\.uk|ato\.gov\.au|cra-arc\.gc\.ca|fbr\.gov\.pk|ssa\.gov|medicare|aetna|cigna|bcbs|kaiserpermanente|unitedhealthgroup|anthem|humana|kp\.org)\b/i;

const SENSITIVE_SUBJECT_RE = /\b(statement|transaction|balance|deposit\s+(notice|alert)|withdrawal|wire\s+(transfer|instructions)|payment\s+(received|sent|confirmation|reminder|due|overdue|failed|declined)|invoice|receipt|tax\s+(form|return|refund|notice|withholding)|1099|W[-]?2|paystub|pay\s*stub|payroll|direct\s+deposit|account\s+(statement|locked|verification|suspended|frozen|update|access|activity)|fraud\s+(alert|notice)|suspicious\s+activity|security\s+(alert|notice)|password\s+(reset|change)|two[-\s]?factor|2FA|OTP|verification\s+code|verify\s+your|confirm\s+your\s+(identity|email|account)|lab\s+results|prescription|appointment\s+(confirmation|reminder)|insurance\s+(claim|policy|premium|EOB)|medical\s+(record|bill|invoice)|HSA|FSA|401k|IRA|mortgage|loan\s+(statement|payment|approval)|credit\s+(score|report|card)|charge\s+(declined|posted|disputed))\b/i;

// Systems that companies hire with. What they send is about an application, whoever the employer is.
const HIRING_DOMAINS = /(?:^|\.)(?:greenhouse(?:-mail)?\.io|ashbyhq\.com|lever\.co|smartrecruiters\.com|workable(?:mail)?\.com|recruitee\.com|teamtailor(?:-mail)?\.com|myworkday(?:jobs)?\.com|applytojob\.com|icims\.com|bamboohr\.com|jobvite\.com|manatal\.com|breezy\.hr|taleo\.net|pinpointhq\.com)$/i;
const HIRING_SUBJECT_RE = /\b(?:your (?:job )?application (?:to|for|at|with|as)|your (?:application|interest in)|appl(?:ying|ied) (?:to|for|at|with)|application (?:received|update|status|to|for)|interview|candida(?:te|cy)|recruit(?:ing|ment|er))\b/i;
const BANK_PRODUCT_RE = /\b(?:cards?|loans?|accounts?|mortgages?|credit|overdraft|insurance|savings|wallet|financing)\b/i;
const domainOf = (address) => (address.split('@')[1] || '').toLowerCase();

/** Mail that isn't Navlen's business. Banks hire too, so what is plainly about an application isn't their banking mail. */
export function isSensitiveEmail(fromName, fromAddr, subject) {
  if (SENSITIVE_SUBJECT_RE.test(subject)) return true;
  if (!SENSITIVE_FROM_DOMAINS.test(`${fromName} ${fromAddr}`.toLowerCase())) return false;
  if (HIRING_DOMAINS.test(domainOf(fromAddr))) return false;
  return !HIRING_SUBJECT_RE.test(subject) || BANK_PRODUCT_RE.test(subject);
}

/** One line of plain words: no entities, and one kind of apostrophe, so the patterns above find them. */
const plainly = (text) => decodeEntities(text ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u00ad\u034f\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();

/**
 * What a mail says: the start of its plain text and of its HTML. LinkedIn's has the employer's answer only in the
 * HTML, followed by other jobs, which are left out.
 */
export function bodyOf({ text, html } = {}) {
  const rich = plainly(html ? stripHtml(html) : '').split(/\btop jobs (?:looking|that|for)\b/i)[0];
  return [plainly(text).slice(0, 4000), rich.slice(0, 4000)].filter(Boolean);
}

/** What you sent an application for, whatever came of it. An answer is about one of these. */
const SENT = new Set(['applied', 'interviewing', 'offer', 'no_answer', 'rejected_by_employer']);
const ANSWERS = new Set(['offer', 'rejection', 'interview_invite']);

const ROLE_IN_TEXT = /\b(?:for|as|in|to) (?:(?:the|our|a|an) )?((?:\p{Lu}|\.NET)[^.;!?]{2,80}?) (?:role|position|opening|vacancy|job|at|with)\b/gu;
const ROLE_WORD = /\b(?:engineer|engineering|developer|architect|designer|manager|lead|analyst|scientist|consultant|specialist|administrator|head|director|owner|tester|programmer)\b/i;
/** What subjects say around the name of a role. */
const SUBJECT_WORDS = new Set(`re fwd fw your you our we have has the this that for from with about and application applications applying applied apply applicant job role position opening
  vacancy thank thanks update updates status process news regarding important information info next step steps follow followup received receipt successfully confirmation confirmed submitted submission
  interest interview invitation invite candidate candidacy recruiting recruitment hiring team careers career decision outcome result feedback response reply joining working opportunity`.split(/\s+/));
/** Whether a mail names a role that isn't this job: "Technical Lead" isn't your "Senior Developer" there. */
function isAboutAnother(job, subject, body) {
  const company = new Set(plainWords(job.company).split(' '));
  const mine = new Set(titleKeywords(job.title));
  const isOther = (words) => words.some((w) => !mine.has(w) && !company.has(w));
  const roles = [...body.slice(0, 1500).matchAll(ROLE_IN_TEXT)].map((m) => m[1]).filter((role) => ROLE_WORD.test(role));
  return roles.some((role) => isOther(titleKeywords(role)))
    || (ROLE_WORD.test(subject) && isOther(titleKeywords(subject).filter((w) => !SUBJECT_WORDS.has(w))));
}

/** The names a company goes by, to compare two of them: "Northlight | Energy" is also "Northlight". */
const namesOf = (company) => new Set([company, String(company ?? '').split(/\s[|–-]\s/)[0]].flatMap((name) => nameKeys(name).flatMap((k) => [k.exact, k.close])));
const isSameCompany = (a, b) => [...a].some((name) => b.has(name));

/**
 * What a mail means for your jobs: null when nothing, { isSensitive } when it isn't to be read, otherwise
 * { job, type, newStatus, confidence, titleScore, fromPlatform }. newStatus is null when the mail only goes
 * in the job's history.
 */
export function readMail({ fromName = '', fromAddr = '', subject = '', text, html }, jobs) {
  if (isSensitiveEmail(fromName, fromAddr, subject)) return { isSensitive: true };
  const parts = bodyOf({ text, html });
  if (parts.some(isSensitiveBody)) return { isSensitive: true };
  const body = parts.join(' ');
  const classification = classifyEmail(subject, body);

  // An answer is about something you sent, so a job like it that you only found doesn't get it.
  const find = (some) => findMatchingJob(some, fromName, fromAddr, subject, body);
  const sent = jobs.filter((j) => SENT.has(j.status));
  // So is a confirmation, unless it names another one: "Thanks for applying to Quay" is for the job you applied to there.
  const isAck = classification?.type === 'application_ack';
  const amongSent = isAck || ANSWERS.has(classification?.type) ? find(sent) : null;
  const amongAll = amongSent?.confidence === 'high' && !isAck ? null : find(jobs);
  const isForSent = amongSent?.confidence === 'high' && (!isAck || amongSent.titleScore === 1 || amongAll.titleScore < 1);
  const match = isForSent ? amongSent : amongAll;
  if (!match) return null;
  const { job, confidence, titleScore, fromPlatform, platformApplicationSent, platformAnswer } = match;
  // A platform's "application sent" notice is a confirmation, whatever its footer says.
  const type = platformApplicationSent ? 'application_ack' : classification?.type;
  if (!type) return { job, type: null };
  // Only named in the text, and you never applied there: the answer is about something else.
  if (ANSWERS.has(type) && confidence !== 'high' && !SENT.has(job.status)) return null;

  // Gate ALL status changes (interview_invite → interviewing, ack → applied, ...) on strict signals: company
  // named in the subject or sender, and most of the job title present. A platform's mail only counts when it
  // confirms an application to a named company or passes on its no. Anything weaker is recorded as an event
  // and never changes the status.
  const isNo = type === 'rejection';
  // A no often leaves the title out ("the position you applied for"). It's clear when there is only one it can be about.
  const theirs = namesOf(job.company);
  const isOnlyOne = isNo && SENT.has(job.status) && sent.filter((j) => j.status !== 'rejected_by_employer' && isSameCompany(namesOf(j.company), theirs)).length === 1;
  const isTrusted = confidence === 'high' && (titleScore >= (fromPlatform ? 0.65 : 0.6) || isOnlyOne) && (titleScore === 1 || platformApplicationSent || (platformAnswer && titleScore >= 0.6) || !isAboutAnother(job, subject, body)) && (!fromPlatform || platformApplicationSent || (platformAnswer && isNo));
  const isFresh = job.status === 'new' || job.status === 'interested';
  const wanted = platformApplicationSent ? null : classification.newStatus;
  const newStatus = isTrusted && job.status !== 'rejected_by_employer' ? wanted || (isFresh ? 'applied' : null) : null;
  return { job, type, newStatus: newStatus === job.status ? null : newStatus, confidence, titleScore, fromPlatform };
}

/** How many days of mail to read: back to the last check that worked and a day before it, within limits. */
export function daysToRead(lastOkAt, { now = new Date(), least = 2, most = 30 } = {}) {
  if (!lastOkAt) return least;
  return Math.min(most, Math.max(least, Math.ceil((now - new Date(lastOkAt)) / 86_400_000) + 1));
}

export async function syncInbox({ daysBack = 14, mailbox = 'INBOX' } = {}) {
  if (!gmailReady()) {
    return { ok: false, error: 'gmail_not_configured', message: 'Set GMAIL_USER and GMAIL_APP_PASSWORD in .env' };
  }

  return withMailbox(async (client) => {
    const since = new Date(Date.now() - daysBack * 24 * 3600 * 1000);
    const matchedJobs = await loadCandidateMatches();
    const seen = await mailsSeen();
    let scanned = 0;
    let skippedSensitive = 0;
    let matchedCompany = 0;
    let classified = 0;
    const updates = [];

    for await (const message of client.fetch({ since }, { envelope: true, source: true, uid: true })) {
      scanned++;
      const env = message.envelope || {};
      const fromName = env.from?.[0]?.name || '';
      const fromAddr = env.from?.[0]?.address || '';
      const subject = env.subject || '';

      if (isSensitiveEmail(fromName, fromAddr, subject)) { // before its text is even looked at
        skippedSensitive++;
        continue;
      }

      const parsed = await simpleParser(message.source).catch(() => ({}));
      const messageId = parsed.messageId || `no-id-${env.date ? new Date(env.date).getTime() : message.uid}-${fromAddr}`;
      // It had its say on an earlier check. Read again, a no would go on to the next job like it at the same company.
      if (seen.has(messageId)) continue;

      const read = readMail({ fromName, fromAddr, subject, text: parsed.text, html: parsed.html }, matchedJobs);
      if (read?.isSensitive) skippedSensitive++;
      if (!read?.job) continue;
      const { job: matchedJob, type, newStatus, confidence, titleScore, fromPlatform } = read;
      matchedCompany++;
      if (!type) continue;
      classified++;

      const previousStatus = matchedJob.status;
      const result = await applyClassification(
        matchedJob.id,
        { type, newStatus },
        `${type} via email from ${fromAddr} (match=${confidence}): "${subject.slice(0, 120)}"`,
        messageId
      );
      seen.add(messageId);
      if (newStatus && result.inserted) matchedJob.status = newStatus; // the next mail may be the answer to this one

      updates.push({
        jobId: matchedJob.id,
        company: matchedJob.company,
        title: matchedJob.title,
        previousStatus,
        classification: type,
        newStatus,
        confidence,
        titleScore: Number(titleScore.toFixed(2)),
        fromPlatform,
        promoted: !!newStatus,
        eventDeduped: !result.inserted,
        subject: subject.slice(0, 100),
        fromAddr,
      });
    }
    return {
      ok: true,
      candidates: matchedJobs.length,
      scanned,
      skippedSensitive,
      matchedCompany,
      classified,
      processed: updates.length,
      updates,
    };
  }, mailbox);
}

const SENSITIVE_BODY_RE = /\b(account\s+(?:number|balance|statement)|routing\s+number|sort\s+code|IBAN|SWIFT|BIC|card\s+ending\s+in|last\s+four|SSN|social\s+security|tax\s+identification|TIN\s+\d|EIN\s+\d|policy\s+number|claim\s+number|prescription\s+for|diagnosis|protected\s+health\s+information|PHI|wire\s+(?:instructions|details)|ACH\s+credit|ACH\s+debit)\b/i;

function isSensitiveBody(body) {
  return SENSITIVE_BODY_RE.test(body.slice(0, 2000));
}

/** The mails that are in a job's history already, by their Message-ID. */
async function mailsSeen() {
  const p = await getDb();
  const [rows] = await p.query("SELECT DISTINCT email_message_id AS id FROM application_events WHERE email_message_id IS NOT NULL AND email_message_id NOT LIKE 'status-%'");
  return new Set(rows.map((r) => r.id));
}

/** The jobs a mail can be about. Those that said no are among them: a second mail about one isn't about another job. */
async function loadCandidateMatches() {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT id, company, title, application_status FROM jobs
     WHERE application_status <> 'skipped'
     ORDER BY status_updated_at DESC, first_seen_at DESC
     LIMIT 5000`
  );
  return rows.map((r) => ({
    id: r.id,
    company: r.company,
    title: r.title,
    status: r.application_status,
    normCompany: norm(r.company),
    companyWords: normWords(r.company),
    normTitle: norm(r.title),
  }));
}

const JOB_PLATFORM_DOMAINS = /^(linkedin|indeed|monster|ziprecruiter|glassdoor|simplyhired|dice|wellfound|angellist|remoteok|weworkremotely|himalayas|arbeitnow|remotive|naukri|stackoverflow|gitlab|github|jobgether|workatastartup)\.(com|co|io|net|org)$/i;

function isJobPlatformSender(fromAddr) {
  const domain = (fromAddr.split('@')[1] || '').toLowerCase();
  return JOB_PLATFORM_DOMAINS.test(domain);
}

const TITLE_STOPWORDS = new Set([
  'senior', 'sr', 'junior', 'jr', 'lead', 'staff', 'principal', 'mid', 'level',
  'the', 'and', 'a', 'an', 'of', 'for', 'to', 'with', 'in', 'on', 'at', 'by',
  'i', 'ii', 'iii', 'iv', 'v',
  'remote', 'hybrid', 'onsite',
  'all', 'genders', 'mwd', 'mfd',
]);

function titleKeywords(title) {
  const tokens = String(title || '').toLowerCase().split(/[^a-z0-9+#.]+/).filter(Boolean);
  return tokens.filter((t) => t.length >= 3 && !TITLE_STOPWORDS.has(t));
}

/** How much two titles have in common, from 0 to 1. Stricter than the one below: what only one of them says counts too. */
function sameTitleScore(a, b) {
  const [mine, theirs] = [a, b].map((t) => new Set(titleKeywords(t)));
  const all = new Set([...mine, ...theirs]);
  return all.size ? [...mine].filter((w) => theirs.has(w)).length / all.size : 0;
}

/** The role in "Your application was sent to Northlight / Senior Engineer / Northlight / Oslo". Other jobs follow it. */
function roleSentTo(company, body) {
  const text = plainly(body);
  const lower = text.toLowerCase();
  const name = plainly(company).toLowerCase();
  const said = lower.indexOf(`sent to ${name}`);
  const from = said < 0 ? 0 : said + 8 + name.length;
  const ends = [lower.indexOf(name, from), lower.indexOf('view job', from), from + 160].filter((i) => i > from);
  return text.slice(from, Math.min(...ends));
}

function titleMatchScore(jobTitle, emailHaystack) {
  const kws = titleKeywords(jobTitle);
  if (!kws.length) return 0;
  let hits = 0;
  for (const kw of kws) {
    if (emailHaystack.includes(kw)) hits++;
  }
  return hits / kws.length;
}

export function findMatchingJob(jobs, fromName, fromAddr, subject, body) {
  const domain = (fromAddr.split('@')[1] || '').toLowerCase();
  const fromPlatform = JOB_PLATFORM_DOMAINS.test(domain);
  const titleHay = `${subject} ${(body || '').slice(0, 1500)}`.toLowerCase();

  if (fromPlatform) {
    // Job boards mail digests, alerts and recommendations that name many companies.
    // Those about your application name the company and the role: they are "your application was sent to X", and X's answer.
    const sentTo = subject.match(PLATFORM_APPLICATION_SENT_RE);
    const answer = sentTo ? null : subject.match(PLATFORM_ANSWER_RE);
    const target = namesOf(sentTo?.[1] ?? answer?.[2] ?? '');
    if (!target.size) return null;
    const role = answer ? answer[1] : roleSentTo(sentTo[1], body);
    let best = null;
    for (const j of jobs) {
      if (!isSameCompany(j.names ??= namesOf(j.company), target)) continue;
      const ts = sameTitleScore(j.title, role);
      if (!best || ts > best.titleScore) best = { job: j, titleScore: ts };
    }
    if (!best) return null;
    return { job: best.job, confidence: 'high', titleScore: best.titleScore, fromPlatform, platformApplicationSent: !!sentTo, platformAnswer: !!answer };
  }

  // Company names match whole words only. Matching squashed text found "Wing" inside
  // "following" and "Very LLC" inside "deliverygroup.example".
  const inText = (text) => [normWords(text), plainWords(text)];
  const [senderWords, subjWords, bodyWords] = [fromName, subject, (body || '').slice(0, 1500)].map(inText);
  const labels = domain.split(/[.-]/).filter(Boolean);

  let best = null;
  for (const j of jobs) {
    const { words: company, isPlain } = companyWordsOf(j);
    const squashed = isPlain ? company.replaceAll(' ', '') : j.normCompany ?? norm(j.company);
    if (squashed.length < 3) continue;
    const has = (texts) => texts[isPlain ? 1 : 0].includes(company);
    let companyConfidence = null;
    if (has(subjWords) || has(senderWords)) companyConfidence = 'high';
    else if (labels.some((l) => l === squashed || (squashed.length >= 5 && l.startsWith(squashed)))) companyConfidence = 'high';
    else if (has(bodyWords)) companyConfidence = 'medium';
    if (!companyConfidence) continue;
    // Every email mentions LinkedIn/Indeed somewhere; that's not a match for a job there.
    if (companyConfidence === 'medium' && PLATFORM_COMPANY_NAMES.has(squashed)) continue;
    const ts = titleMatchScore(j.title, titleHay);
    if (companyConfidence === 'medium' && ts < BODY_MATCH_MIN_TITLE_SCORE) continue;
    const total = (companyConfidence === 'high' ? 100 : 50) + ts * 100;
    if (!best || total > best.total) {
      best = { job: j, companyConfidence, titleScore: ts, total };
    }
  }
  if (!best) return null;
  return {
    job: best.job,
    confidence: best.companyConfidence,
    titleScore: best.titleScore,
    fromPlatform,
    platformApplicationSent: false,
    platformAnswer: false,
  };
}

const COMPANY_SUFFIX_RE = /\b(inc|llc|ltd|gmbh|co|corp|technologies|tech|labs|systems)\b/g;

function asciiLower(s) {
  // "España" → "espana", so accented names match however the email spells them.
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Company name squashed to letters and digits, e.g. "Very LLC" → "very". */
export function norm(s) {
  return asciiLower(s)
    .replace(COMPANY_SUFFIX_RE, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

/** Text as space-separated words with a space at each end, for whole-word `includes`. */
function plainWords(s) {
  const words = asciiLower(s).replace(/[^a-z0-9]+/g, ' ').trim();
  return words ? ` ${words} ` : '';
}
/** The same without what companies add to their names. */
export const normWords = (s) => plainWords(asciiLower(s).replace(COMPANY_SUFFIX_RE, ' '));

/** Nothing but words like these is no name: "Software Limited" would be found in every "Limited". */
const NO_NAME_RE = /^ (?:(?:limited|private|pvt|group|company|solutions|services|software|digital|global|international|the|and|uk|us|usa) )*$/;
/** A company's name as words to look for, and whether it has to be all of them. */
function companyWordsOf(job) {
  const words = job.companyWords ?? normWords(job.company);
  return words && NO_NAME_RE.test(words) ? { words: plainWords(job.company), isPlain: true } : { words, isPlain: false };
}

export function classifyEmail(subject, body) {
  const hay = plainly(`${subject}. ${body || ''}`);
  // Order matters: offer > rejection > acknowledgement subject > interview > ack.
  // Rejection takes precedence over interview because "we won't be moving forward to next steps"
  // contains scheduling-adjacent words but is clearly a rejection. Rejections often have a
  // "thank you for applying" subject, so they're checked before the subject-based ack.
  if (OFFER_RE.test(hay)) return { type: 'offer', newStatus: 'offer' };
  if (saysNo(hay)) return { type: 'rejection', newStatus: 'rejected_by_employer' };
  if (SUBJECT_ACK_RE.test(subject)) return { type: 'application_ack', newStatus: null };
  if (INTERVIEW_RE.test(hay)) return { type: 'interview_invite', newStatus: 'interviewing' };
  if (ACK_RE.test(hay)) return { type: 'application_ack', newStatus: null };
  return null;
}

async function applyClassification(jobId, classification, notes, emailMessageId) {
  const eventResult = await addApplicationEvent(jobId, classification.type, notes, emailMessageId);
  if (classification.newStatus && eventResult.inserted) {
    const p = await getDb();
    await p.execute(
      `UPDATE jobs SET application_status = ?, status_updated_at = NOW() WHERE id = ?`,
      [classification.newStatus, jobId]
    );
    await addApplicationEvent(
      jobId,
      `status:${classification.newStatus}`,
      'auto-set from inbox sync',
      emailMessageId ? `status-${emailMessageId}` : null
    );
    await applyStatusFollowUp(jobId, classification.newStatus);
  }
  return eventResult;
}
