import { fetchJson, stripHtml } from '../http.js';
import { collectSettled } from './collect.js';

const ENDPOINTS = [
  'https://remotive.com/api/remote-jobs?category=software-dev',
  'https://remotive.com/api/remote-jobs?search=javascript',
  'https://remotive.com/api/remote-jobs?search=typescript',
  'https://remotive.com/api/remote-jobs?search=vue',
  'https://remotive.com/api/remote-jobs?search=react',
  'https://remotive.com/api/remote-jobs?search=node',
];

export async function fetchRemotive() {
  const results = await Promise.allSettled(ENDPOINTS.map((u) => fetchJson(u)));
  const { values, warnings } = collectSettled(results, ENDPOINTS);
  const seen = new Map();
  for (const data of values) {
    for (const j of data.jobs || []) {
      if (!seen.has(j.id)) seen.set(j.id, j);
    }
  }
  const jobs = [...seen.values()].map((j) => ({
    source: 'remotive',
    externalId: String(j.id),
    title: j.title,
    company: j.company_name,
    location: j.candidate_required_location || 'Remote',
    workMode: 'remote',
    salary: j.salary,
    url: j.url,
    tags: j.tags || [],
    description: stripHtml(j.description),
    postedAt: j.publication_date,
    logo: j.company_logo,
  }));
  return { jobs, warnings };
}
