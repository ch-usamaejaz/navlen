// Your resume as the fields of the paper you check it on, and back. Lists are text while you type: one
// point per line, skills with commas between.
import { categoryLabel, splitLines, splitList } from './format.js';

const text = (v) => (v == null ? '' : String(v));

/** A resume → what the fields hold. Each row keeps what else the file says about it in `rest`. */
export function toForm(resume) {
  const r = resume ?? {};
  return {
    name: text(r.name), email: text(r.email), phone: text(r.phone), linkedin: text(r.linkedin), location: text(r.location),
    yearsOfExperience: r.yearsOfExperience ?? 0,
    summary: text(r.summary),
    skills: Object.entries(r.skills ?? {}).filter(([, items]) => Array.isArray(items)).map(([key, items]) => ({ key, label: categoryLabel(key), text: items.join(', ') })),
    experience: (r.experience ?? []).map(({ title, company, from, to, highlights, keywords, ...rest }) => ({
      title: text(title), company: text(company), from: text(from), to: text(to), highlights: (highlights ?? []).join('\n'), keywords: (keywords ?? []).join(', '), rest,
    })),
    education: (r.education ?? []).map(({ degree, institution, years, note, ...rest }) => ({ degree: text(degree), institution: text(institution), years: text(years), note: text(note), rest })),
    certifications: (r.certifications ?? []).map(({ name, issuer, date, credentialId, ...rest }) => ({ name: text(name), issuer: text(issuer), date: text(date), credentialId: text(credentialId), rest })),
  };
}

export const NEW_ROW = {
  skills: () => ({ key: '', label: '', text: '' }),
  experience: () => ({ title: '', company: '', from: '', to: 'Present', highlights: '', keywords: '', rest: {} }),
  education: () => ({ degree: '', institution: '', years: '', note: '', rest: {} }),
  certifications: () => ({ name: '', issuer: '', date: '', credentialId: '', rest: {} }),
};

/** The fields → a resume. A group of skills keeps its own name in the file as long as you don't rename it. */
export function fromForm(form) {
  const skills = {};
  for (const s of form.skills) {
    const items = splitList(s.text);
    const label = s.label.replace(/\s+/g, ' ').trim();
    const name = s.key && label === categoryLabel(s.key) ? s.key : label || 'Skills';
    if (items.length) skills[name] = [...(skills[name] ?? []), ...items];
  }
  const row = ({ rest, ...fields }) => ({ ...rest, ...fields });
  return {
    name: form.name, email: form.email, phone: form.phone, linkedin: form.linkedin, location: form.location,
    yearsOfExperience: Number(form.yearsOfExperience) || 0,
    summary: form.summary,
    skills,
    experience: form.experience.map((e) => ({ ...row(e), highlights: splitLines(e.highlights), keywords: splitList(e.keywords) })),
    education: form.education.map(row),
    certifications: form.certifications.map(row),
  };
}
