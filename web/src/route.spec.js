// What is on today's route, against a Friday morning.
import { describe, expect, test } from 'vitest';
import { bestOf, comingUp, dayName, doneBy, inDrivingOrder, legsOf, minutesOf, minutesText, standingText, stopsOf, taskOf } from './route.js';

const now = new Date(2026, 11, 11, 9, 6);
const on = (day, hour = 0) => new Date(2026, 11, day, hour).toISOString();
const card = (id, column, more = {}) => ({ id, column, company: `C${id}`, title: 'Engineer', score: 80, ...more });

describe('what a job needs from you today', () => {
  test('an application that is written goes on the route, one that is only found does not', () => {
    expect(taskOf(card(1, 'ready'), now)).toBe('send');
    expect(taskOf(card(1, 'found'), now)).toBeNull();
    expect(taskOf(card(1, 'closed'), now)).toBeNull();
  });

  test('an application for a job that is gone stays off the route, one with a doubt does not', () => {
    const posting = (state, short) => ({ posting: { state, short } });
    expect(taskOf(card(1, 'ready', posting('gone', 'No longer open')), now)).toBeNull();
    expect(taskOf(card(1, 'ready', posting('doubt', 'Open for 7 months')), now)).toBe('send');
    expect(taskOf(card(1, 'applied', { status: 'applied', followUpAt: on(11), ...posting('gone', 'No longer open') }), now)).toBe('follow');
  });

  test('a follow-up from the day it is due', () => {
    expect(taskOf(card(1, 'applied', { followUpAt: on(10) }), now)).toBe('follow');
    expect(taskOf(card(1, 'applied', { followUpAt: on(11) }), now)).toBe('follow');
    expect(taskOf(card(1, 'applied', { followUpAt: on(12) }), now)).toBeNull();
    expect(taskOf(card(1, 'applied'), now)).toBeNull();
  });

  test('an interview the working day before it, and afterwards or without a date the question what comes next', () => {
    const meet = (followUpAt, at = now) => taskOf(card(1, 'interviewing', { followUpAt }), at);
    expect(meet(on(14, 10))).toBe('prepare'); // Monday, seen from Friday
    expect(meet(on(15, 10))).toBeNull();
    expect(meet(on(15, 10), new Date(2026, 11, 14, 9))).toBe('prepare');
    expect(meet(on(11, 10))).toBe('prepare');
    expect(meet(on(11, 8))).toBe('answer'); // it was an hour ago
    expect(meet(on(11))).toBe('prepare'); // due today, the whole day
    expect(meet(null)).toBe('answer');
  });

  test('an offer when its answer is due, or when nobody said when', () => {
    expect(taskOf(card(1, 'offer', { followUpAt: on(15) }), now)).toBeNull();
    expect(taskOf(card(1, 'offer', { followUpAt: on(11) }), now)).toBe('answer');
    expect(taskOf(card(1, 'offer'), now)).toBe('answer');
    expect(taskOf(card(1, 'offer', { followUpNote: 'You said yes' }), now)).toBeNull();
  });
});

describe('the route', () => {
  const cards = [
    card(1, 'ready', { score: 93 }), card(2, 'ready', { score: 89 }), card(3, 'ready', { score: 86 }), card(4, 'ready', { score: 81 }),
    card(5, 'applied', { statusUpdatedAt: on(2), followUpAt: on(10) }), card(6, 'applied', { statusUpdatedAt: on(10), followUpAt: on(17) }),
    card(7, 'interviewing', { followUpAt: on(14, 10), followUpNote: 'Call with the platform team' }),
  ];

  test('its stops say what to do and how long it takes', () => {
    const stops = stopsOf(cards, now);
    expect(stops.map((s) => s.title)).toEqual(['Apply to C1', 'Apply to C2', 'Apply to C3', 'Apply to C4', 'Follow up with C5', 'Prepare for C7']);
    expect(stops.map((s) => s.note).slice(3)).toEqual(['Engineer', 'No answer for 9 days', 'Call on Monday, 10:00']);
    expect([minutesOf(stops), doneBy(stops, now)]).toEqual([18, '09:24']);
    expect([minutesText(18), minutesText(60), minutesText(72)]).toEqual(['18 min', '1 h', '1 h 12 min']);
  });

  test('what you took off is left out, and the best are the three best applications', () => {
    expect(stopsOf(cards, now, new Set([1, 7])).map((s) => s.id)).toEqual([2, 3, 4, 5]);
    expect(bestOf(stopsOf(cards, now)).map((s) => s.id)).toEqual([1, 2, 3]);
    expect(stopsOf([card(8, 'interviewing', { followUpAt: on(10, 10) })], now)[0].title).toBe('How did C8 go?');
  });

  test('it goes down one street and up the next, and over the top to any other', () => {
    expect(legsOf([1, 2, 3])).toEqual([{ street: 1, down: true }, { street: 2, down: false }, { street: 3, down: true }]);
    expect(legsOf([1, 3])).toEqual([{ street: 1, down: true }, { street: 3, down: true }]);
    expect(legsOf([2, 3, 4])).toEqual([{ street: 2, down: true }, { street: 3, down: false }, { street: 4, down: true }]);
    const due = (id) => card(id, 'applied', { followUpAt: on(10) });
    const stops = stopsOf([due(1), due(2), card(3, 'ready'), card(4, 'ready')], now);
    expect(inDrivingOrder(stops).map((s) => s.id)).toEqual([3, 4, 2, 1]); // up past Applied, so from its lower end
    expect(inDrivingOrder(stops, true).map((s) => s.id)).toEqual([3, 4, 1, 2]);
  });
});

describe('in words', () => {
  test('days', () => {
    expect([10, 11, 12, 14, 17, 18, 8].map((d) => dayName(on(d), now))).toEqual(['yesterday', 'today', 'tomorrow', 'Monday', 'Thursday', '18 December', '8 December']);
  });

  test('where a job stands', () => {
    const say = (column, more) => standingText(card(1, column, more), now);
    expect(say('applied', { statusUpdatedAt: on(11, 8) })).toBe('Sent today');
    expect(say('applied', { statusUpdatedAt: on(10, 23) })).toBe('Sent yesterday');
    expect(say('applied', { statusUpdatedAt: on(8), followUpAt: on(15) })).toBe('Sent 3 days ago');
    expect(say('interviewing', { followUpAt: on(16), followUpNote: 'Take-home: a small fleet screen' })).toBe('Take-home by Wed');
    expect(say('interviewing', { followUpAt: on(12, 14) })).toBe('Tomorrow, 14:00');
    expect(say('interviewing', { followUpAt: on(16) })).toBe('On Wednesday');
    expect(say('interviewing', {})).toBe('No date yet');
    expect(say('offer', { followUpAt: on(15) })).toBe('Answer by Tuesday');
    expect(say('offer', { followUpAt: on(10) })).toBe('Answer was due yesterday');
    expect(say('closed')).toBe('They said no');
    expect(say('closed', { status: 'no_answer' })).toBe('No answer');
    expect(say('ready')).toBe('');
  });

  test('what comes after today, without the reminders Navlen sets by itself', () => {
    const cards = [
      card(1, 'offer', { followUpAt: on(15) }), card(2, 'interviewing', { followUpAt: on(14, 10), followUpNote: 'Call with the platform team' }),
      card(3, 'interviewing', { followUpAt: on(16), followUpNote: 'Take-home: a small fleet screen' }),
      card(4, 'applied', { followUpAt: on(12), followUpNote: 'No reply yet? Send a short follow-up.' }),
      card(5, 'applied', { followUpAt: on(22), followUpNote: 'Ask about the team' }), card(6, 'interviewing', { followUpAt: on(10, 10) }),
    ];
    expect(comingUp(cards, now)).toEqual([
      { id: 2, day: 'Mon', text: 'Call with C2, 10:00' }, { id: 1, day: 'Tue', text: 'Answer C1' },
      { id: 3, day: 'Wed', text: 'Take-home for C3' }, { id: 5, day: '22 Dec', text: 'C5: Ask about the team' },
    ]);
  });
});
