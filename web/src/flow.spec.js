import { describe, expect, test } from 'vitest';
import { howItWorks, nextStep } from './flow.js';
import { STAGES } from './format.js';

describe('the flow in words', () => {
  test('every district has its place in How it works', () => {
    expect(howItWorks().map((s) => s.key)).toEqual(STAGES.map((s) => s.key));
  });

  test('nothing claims that Gmail is watched when it is not', () => {
    const applied = (options) => howItWorks(options).find((s) => s.key === 'applied').text;
    expect(applied()).toMatch(/^It watches your Gmail/);
    expect(applied({ gmail: false })).not.toMatch(/watches your Gmail/);
  });

  test('the daily run and the free quota are mentioned only when there are any', () => {
    expect(howItWorks()[0].text).toMatch(/^Once a day, or when you press Run now, it reads/);
    expect(howItWorks({ daily: false })[0].text).toMatch(/^When you press Run now, it reads/);
    expect(howItWorks()[0].text).not.toMatch(/free/);
    expect(howItWorks({ free: true })[0].text).toMatch(/Google's free AI quota\.$/);
  });

  test('visas are mentioned only when you need one', () => {
    expect(howItWorks()[0].text).not.toMatch(/visa/);
    expect(howItWorks({ visa: true })[0].text).toMatch(/drops what you've ruled out or what is no longer open, looks up which employers can sponsor a visa and scores the rest/);
  });

  test('what comes next for one job', () => {
    expect(nextStep('found', { quick: true })).toMatch(/only had a quick look/);
    expect(nextStep('found', { quick: true, needsText: true })).toMatch(/copy the text of the posting and paste it below/);
    expect(['found', 'ready', 'applied', 'offer'].map((s) => nextStep(s)).join('')).toBe(''); // the buttons say it
    expect(nextStep('ready', { gone: true, needsText: true })).toMatch(/took the posting down/);
    expect(nextStep('closed')).toBe('They said no to this one.');
    expect(nextStep('closed', { unanswered: true })).toBe('They never answered this one.');
    expect(nextStep('closed', { skipped: true })).toBe('You skipped this one.');
    expect(nextStep('closed', { skipped: true, gone: true })).toMatch(/took the posting down/);
  });
});
