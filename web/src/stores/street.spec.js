// A trip from stop to stop, against a fake API.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const mocks = vi.hoisted(() => ({ api: vi.fn(), post: vi.fn() }));
vi.mock('../api.js', () => ({ api: mocks.api, patchJob: vi.fn(), patch: vi.fn(), post: mocks.post, put: vi.fn(), del: vi.fn() }));

const { usePipelineStore } = await import('./pipeline.js');
const { useRouteStore } = await import('./route.js');
const { useStreetStore } = await import('./street.js');

const midnight = (days) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.toISOString(); };
const CARDS = [
  { id: 1, column: 'ready', score: 90, title: 'Engineer', company: 'Kadijk' },
  { id: 2, column: 'ready', score: 80, title: 'Engineer', company: 'Fennelly' },
  { id: 3, column: 'applied', score: 70, title: 'Engineer', company: 'Baumgart', followUpAt: midnight(0), statusUpdatedAt: midnight(-7) },
  { id: 4, column: 'found', score: 60, title: 'Engineer', company: 'Kits' },
];

beforeEach(async () => {
  localStorage.clear();
  setActivePinia(createPinia());
  mocks.post.mockReset().mockResolvedValue({ changed: false });
  mocks.api.mockImplementation(async (path) => (path === '/pipeline' ? { columns: [], cards: CARDS, withoutText: 0 } : {}));
  await usePipelineStore().load();
});
const titles = (street) => street.ahead.map((s) => s.title ?? 'Apply');

describe('a trip', () => {
  test('passes the stops of the route, with fewer minutes left at every step', () => {
    const street = useStreetStore();
    street.start();
    expect(titles(street)).toEqual(['Apply to Kadijk', 'Apply to Fennelly', 'Follow up with Baumgart']);
    expect(street.ahead.map((s) => s.minutes)).toEqual([3, 3, 1]);
    street.step += 1;
    expect(street.ahead[0].minutes).toBe(2);
    street.next();
    expect([street.jobId, street.step]).toEqual([2, 0]);
    street.next();
    expect(street.trip.kind).toBe('follow');
    street.next();
    expect(street.isOpen).toBe(false);
  });

  test('looks up whether the jobs you are about to apply to are still open, once', async () => {
    const street = useStreetStore();
    street.start();
    expect(mocks.post.mock.calls.map(([path]) => path)).toEqual(['/jobs/1/check', '/jobs/2/check']);
    street.next(); // a follow-up comes after this one, and that needs no check
    street.startAt(1);
    expect(mocks.post).toHaveBeenCalledTimes(2);
  });

  test('one that turns out to be closed shows it, and no answer changes nothing', async () => {
    mocks.post.mockImplementation(async (path) => { if (path !== '/jobs/1/check') throw new Error('offline'); return { changed: true }; });
    const loads = () => mocks.api.mock.calls.filter(([path]) => path === '/pipeline').length;
    const before = loads();
    useStreetStore().start();
    await vi.waitFor(() => expect(loads()).toBe(before + 1));
  });

  test('from a stop further on it goes on from there', () => {
    const street = useStreetStore();
    street.startAt(2);
    expect(titles(street)).toEqual(['Apply to Fennelly', 'Follow up with Baumgart']);
  });

  test('a job that is no stop today is a trip of its own, to apply there', () => {
    const street = useStreetStore();
    street.startAt(4);
    expect(street.ahead).toHaveLength(1);
    expect(street.trip).toMatchObject({ ids: [4], kind: 'send' });
  });

  test('what you do at a stop stays the same while you are there, even when the job moves on', async () => {
    const street = useStreetStore();
    street.start();
    mocks.api.mockImplementation(async (path) => (path === '/pipeline' ? { columns: [], cards: CARDS.map((c) => (c.id === 1 ? { ...c, column: 'applied', followUpAt: midnight(7) } : c)), withoutText: 0 } : {}));
    await usePipelineStore().load();
    expect(street.ahead[0]).toMatchObject({ id: 1, kind: 'send' });
    expect(street.ahead).toHaveLength(3);
  });

  test('sending one leads back to the map, and Next goes on with the rest', () => {
    const street = useStreetStore();
    street.start();
    street.arrived({ id: 1, name: 'Kadijk', followUpAt: null, undo: () => {} });
    expect(street.isOpen).toBe(false);
    expect(street.sent).toMatchObject({ name: 'Kadijk', rest: [2, 3] });
    street.goOn();
    expect(street.sent).toBe(null);
    expect([street.jobId, street.ahead.length]).toEqual([2, 2]);
  });
});

test('reading a job is no trip', () => {
  const street = useStreetStore();
  street.read(4, 'posting');
  expect([street.isOpen, street.jobId, street.page, street.trip]).toEqual([true, 4, 'posting', null]);
  street.end();
  expect(street.isOpen).toBe(false);
});

describe("today's route", () => {
  test('a stop you take off stays off for the day', () => {
    const route = useRouteStore();
    expect(route.numberOf(2)).toBe(2);
    route.takeOff(2);
    expect(route.numberOf(2)).toBe(0);
    expect(route.numberOf(3)).toBe(2);
    setActivePinia(createPinia()); // as after a reload
    expect([...useRouteStore().off]).toEqual([2]);
    useRouteStore().putBack(2);
    expect(useRouteStore().off.size).toBe(0);
  });

  test('yesterday is forgotten', () => {
    localStorage.setItem('navlen-off-today', JSON.stringify({ date: '2020-01-01', ids: [2] }));
    setActivePinia(createPinia());
    expect(useRouteStore().off.size).toBe(0);
  });

  test('"Just the best" has the applications only, and is offered only when it is shorter', async () => {
    const route = useRouteStore();
    expect(route.hasPlans).toBe(true);
    route.plan = 'best';
    expect(route.stops.map((s) => s.id)).toEqual([1, 2]);
    mocks.api.mockImplementation(async (path) => (path === '/pipeline' ? { columns: [], cards: CARDS.slice(0, 2), withoutText: 0 } : {}));
    await usePipelineStore().load();
    expect(route.hasPlans).toBe(false);
  });
});
