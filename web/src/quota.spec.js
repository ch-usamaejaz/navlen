import { describe, expect, test } from 'vitest';
import { quotaRows, refillText, scoresLeft, secondRunText, writingTakes } from './quota.js';

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
const quota = (used = {}) => ({
  resetsAt: at(11, 13).toISOString(),
  jobs: [['full', 40], ['second', 20], ['write', 20], ['quick', 500], ['embed', 1000], ['backup', 500]]
    .map(([key, limit]) => ({ key, limit, used: used[key] ?? 0, models: [`${key}-1`, `${key}-2`] })),
});

describe('the free quota', () => {
  test('a line per job, and the backup only once it has helped', () => {
    const rows = quotaRows(quota({ full: 30, embed: 190 }));
    expect(rows.map((r) => r.key)).toEqual(['full', 'second', 'write', 'quick', 'embed']);
    expect(rows[0]).toEqual({ key: 'full', name: 'Full scores and letters', used: '30', limit: '40', share: 0.75, models: 'full-1, then full-2' });
    expect(rows[4].limit).toBe('1,000');
    expect(quotaRows(quota({ backup: 3 })).at(-1).key).toBe('backup');
    expect(quotaRows(null)).toEqual([]);
  });

  test('when it fills up again', () => {
    expect(refillText(quota(), at(11, 9))).toBe('at 13:00');
    expect(refillText(quota(), at(10, 21))).toBe('tomorrow at 13:00');
  });

  test('what is left, for the menu and before a second run', () => {
    expect(scoresLeft(quota({ full: 30 }))).toBe('10 of 40');
    expect(scoresLeft(quota({ full: 44 }))).toBe('0 of 40');
    expect(secondRunText(quota({ full: 30 }), at(10, 21))).toBe(
      "Today's free quota has 10 of its 40 full scores left. After those a smaller backup model does the scoring. The quota fills up again tomorrow at 13:00.",
    );
    expect(secondRunText(quota({ full: 40 }), at(11, 9))).toMatch(/^Today's free full scores are used up\. .* at 13:00\.$/);
  });

  test('what writing an application takes', () => {
    expect(writingTakes(quota({ write: 5 }))).toBe("It takes a minute or two and one of today's free calls; 15 of 20 are left.");
    expect(writingTakes(quota({ write: 20 }))).toMatch(/the backup model writes it\.$/);
    expect(writingTakes(null)).toMatch(/costs about a cent\.$/);
  });
});
