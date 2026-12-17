import { expect, test } from 'vitest';
import { followUpMessage, mailLink } from './messages.js';

const now = new Date(2026, 11, 11, 9);
const job = { title: 'Senior Engineer', company: 'Baumgart', applicationStatus: 'applied', statusUpdatedAt: new Date(2026, 11, 2, 14).toISOString() };

test('a follow-up says when you applied, and greets the person you know', () => {
  const { subject, text } = followUpMessage({ job, name: 'Sam Rivera', now });
  expect(subject).toBe('My application for Senior Engineer');
  expect(text).toMatch(/^Hello Baumgart team,\n\nI applied for the Senior Engineer role on 2 December, and/);
  expect(text).toMatch(/\n\nKind regards,\nSam Rivera$/);
  expect(followUpMessage({ job, to: { name: 'Jordan Ellis' }, now }).text).toMatch(/^Hi Jordan,/);
  expect(followUpMessage({ job: { ...job, company: null, statusUpdatedAt: null }, now }).text).toMatch(/^Hello,\n\nI applied for the Senior Engineer role recently, and/);
});

test('after an interview it asks what comes next', () => {
  const { subject, text } = followUpMessage({ job: { ...job, applicationStatus: 'interviewing' }, now });
  expect(subject).toBe('Senior Engineer: what comes next');
  expect(text).toContain('Thank you again for the time you took to talk');
});

test('it opens in your mail program', () => {
  expect(mailLink('jordan@example.com', { subject: 'A & B', text: 'One\n\nTwo' })).toBe('mailto:jordan@example.com?subject=A%20%26%20B&body=One%0D%0A%0D%0ATwo');
});
