// The structured part of a full score: matched and missing skills, seniority, visa and
// location as fixed values, so the dashboard can show and filter them.

export const ANALYSIS_ENUMS = {
  seniorityFit: ['match', 'too_junior', 'too_senior', 'unclear'],
  visaOutlook: ['not_needed', 'offered', 'likely', 'unlikely', 'excluded', 'unclear'],
  locationFit: ['remote_worldwide', 'home_country', 'relocation', 'region_locked', 'unclear'],
};

// Plain words for the values, for emails and the run's markdown files.
export const ANALYSIS_LABELS = {
  seniorityFit: { match: 'right level', too_junior: 'below your level', too_senior: 'above your level', unclear: 'level unclear' },
  visaOutlook: {
    not_needed: 'no visa needed', offered: 'sponsorship offered', likely: 'sponsorship likely',
    unlikely: 'sponsorship unlikely', excluded: 'no sponsorship', unclear: 'visa unclear',
  },
  locationFit: {
    remote_worldwide: 'remote worldwide', home_country: 'in your country', relocation: 'relocation',
    region_locked: 'remote, region-locked', unclear: 'location unclear',
  },
};

/**
 * One line for emails: "Sponsorship likely; relocation; missing: GraphQL, AWS". `sponsor` is what an official
 * list says about the employer, like "Can sponsor a visa"; it knows better than the AI's guess. `posting` is
 * what to look out for in its postings, like "Open for 7 months".
 */
export function analysisSummaryLine(a, sponsor = '', posting = '') {
  const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
  if (!a) return [sponsor, sponsor ? lower(posting) : posting].filter(Boolean).join('; ');
  const guess = a.visaOutlook !== 'unclear' ? ANALYSIS_LABELS.visaOutlook[a.visaOutlook] : null;
  const parts = [
    sponsor && a.visaOutlook !== 'offered' ? lower(sponsor) : guess,
    a.locationFit !== 'unclear' ? ANALYSIS_LABELS.locationFit[a.locationFit] : null,
    a.seniorityFit && a.seniorityFit !== 'match' && a.seniorityFit !== 'unclear' ? ANALYSIS_LABELS.seniorityFit[a.seniorityFit] : null,
    a.missingSkills?.length ? `missing: ${a.missingSkills.slice(0, 4).join(', ')}` : 'no missing skills',
    lower(posting),
  ].filter(Boolean);
  const line = parts.join('; ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

// Visa outlooks that need no worrying: the dashboard's "Visa: fine" filter.
export const VISA_OK = ['not_needed', 'offered', 'likely'];

function cleanList(v, max) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(v) ? v : []) {
    const s = String(item ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

const pick = (v, allowed) => {
  const s = String(v ?? '').trim().toLowerCase();
  return allowed.includes(s) ? s : 'unclear';
};

/** Coerce the model's structured output into the stored shape. */
export function normalizeAnalysis(parsed) {
  const p = parsed || {};
  return {
    summary: String(p.summary ?? p.reasoning ?? '').trim().slice(0, 1500),
    matchedSkills: cleanList(p.matchedSkills, 15),
    missingSkills: cleanList(p.missingSkills, 12), // what the job requires
    niceToHave: cleanList(p.niceToHave, 12),
    seniorityFit: pick(p.seniorityFit, ANALYSIS_ENUMS.seniorityFit),
    visaOutlook: pick(p.visaOutlook, ANALYSIS_ENUMS.visaOutlook),
    locationFit: pick(p.locationFit, ANALYSIS_ENUMS.locationFit),
    redFlags: cleanList(p.redFlags, 8),
    keywords: cleanList(p.keywords, 25),
  };
}

// The employer is on an official sponsor list, and it matters for this job: see answersFor() in src/sponsors.js.
const ON_A_LIST = `EXISTS (SELECT 1 FROM job_sponsors js WHERE js.job_id = j.id AND js.found <> 'none')
  AND COALESCE(s.visa_outlook, IF(j.visa_signal = 'no_sponsorship', 'excluded', '')) NOT IN ('not_needed', 'excluded')`;

/**
 * SQL conditions (on jobs aliased j and scored_jobs aliased s) for the dashboard's analysis filters.
 * query: { visa, seniority, location, maxMissing }. Unknown values are ignored.
 */
export function analysisFilterSql(query, params) {
  const where = [];
  const visa = String(query.visa || '');
  if (visa === 'ok') where.push(`s.visa_outlook IN (${VISA_OK.map((v) => `'${v}'`).join(',')})`);
  else if (visa === 'listed') where.push(ON_A_LIST);
  else if (ANALYSIS_ENUMS.visaOutlook.includes(visa)) { where.push('s.visa_outlook = ?'); params.push(visa); }
  const seniority = String(query.seniority || '');
  if (ANALYSIS_ENUMS.seniorityFit.includes(seniority)) { where.push('s.seniority_fit = ?'); params.push(seniority); }
  const location = String(query.location || '');
  if (ANALYSIS_ENUMS.locationFit.includes(location)) { where.push('s.location_fit = ?'); params.push(location); }
  if (query.maxMissing !== undefined && query.maxMissing !== '') {
    const n = Number(query.maxMissing);
    if (Number.isInteger(n) && n >= 0 && n <= 50) { where.push('s.missing_skills <= ?'); params.push(n); }
  }
  return where;
}
