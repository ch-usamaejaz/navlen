import { expect, test } from 'vitest';
import example from '../../resume.example.json';
import { categoryLabel } from './format.js';
import { NEW_ROW, fromForm, toForm } from './resume-form.js';

const { preferences, skillOrder, ...resume } = example;

test('a resume goes through the form and comes back the same', () => {
  expect(fromForm(toForm(resume))).toEqual(resume);
});

test('what the form does not show stays with its row', () => {
  const form = toForm({ ...resume, experience: [{ ...resume.experience[0], team: 'Payouts' }] });
  form.experience[0].highlights = '• Built it.\n\n - Ran it. ';
  form.experience[0].keywords = 'Go, , SQL';
  expect(fromForm(form).experience[0]).toMatchObject({ team: 'Payouts', highlights: ['Built it.', 'Ran it.'], keywords: ['Go', 'SQL'] });
});

test('skills: a renamed group gets its new name, two with one name are one, empty ones go', () => {
  const form = toForm({ skills: { projectManagement: ['Jira'], devops: ['Docker'] } });
  expect(form.skills.map((s) => s.label)).toEqual(['Project management', 'DevOps']);
  form.skills[0].label = 'Planning\n';
  form.skills.push({ ...NEW_ROW.skills(), label: 'Planning', text: 'Trello' }, NEW_ROW.skills(), { key: '', label: ' ', text: 'Git' });
  expect(fromForm(form).skills).toEqual({ Planning: ['Jira', 'Trello'], devops: ['Docker'], Skills: ['Git'] });
});

test('an empty form is an empty resume', () => {
  expect(fromForm(toForm(null))).toEqual({ name: '', email: '', phone: '', linkedin: '', location: '', yearsOfExperience: 0, summary: '', skills: {}, experience: [], education: [], certifications: [] });
});

test('a name you gave a group yourself is written as it is', () => {
  expect(['Cloud & DevOps', 'Skills', 'CI/CD', 'projectManagement', 'soft'].map(categoryLabel)).toEqual(['Cloud & DevOps', 'Skills', 'CI/CD', 'Project management', 'Soft skills']);
});
