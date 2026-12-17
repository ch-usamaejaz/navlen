// The list of jobs, its filters and the ticked jobs, against a fake API.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const mocks = vi.hoisted(() => ({ api: vi.fn(), patch: vi.fn() }));
vi.mock('../api.js', () => ({
  api: mocks.api, patch: mocks.patch, patchJob: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(),
}));

const { newestText, useJobsStore } = await import('./jobs.js');
const { useAppStore } = await import('./app.js');
const { usePipelineStore } = await import('./pipeline.js');
const { useUiStore } = await import('./ui.js');

let status; // job id → its status on the server
const WAITING = new Set(['new', 'interested']);
const card = (id) => ({ id, company: `Company ${id}`, title: 'Engineer', status: status[id], column: 'found', stage: 'full', score: 70 + id * 5, isRemote: id === 1, isListed: id > 1, runDate: '2026-12-10' });
const waiting = () => Object.keys(status).map(Number).filter((id) => WAITING.has(status[id])).map(card);
const asked = () => mocks.api.mock.calls.map(([path]) => path).filter((path) => path.startsWith('/search')).map((path) => Object.fromEntries(new URLSearchParams(path.split('?')[1])));

beforeEach(() => {
  location.hash = '';
  setActivePinia(createPinia());
  vi.clearAllMocks();
  status = { 1: 'new', 2: 'interested', 3: 'new' };
  mocks.api.mockImplementation(async (path) => {
    if (path.startsWith('/search')) return { total: waiting().length, jobs: waiting() };
    if (path === '/pipeline') return { columns: [], cards: waiting(), withoutText: 0 };
    if (path === '/runs') return [{ runDate: '2026-12-10' }];
    if (path === '/learn-next') return { of: waiting().length, skills: [{ name: 'C#', jobs: waiting().length, only: 1 }] };
    return null;
  });
  mocks.patch.mockImplementation(async (path, { ids, applicationStatus }) => {
    for (const id of ids) status[id] = applicationStatus;
    return {};
  });
});

/** The list as "All jobs" opens it. */
async function listed() {
  const jobs = useJobsStore();
  useAppStore().view = 'jobs';
  await jobs.load();
  return jobs;
}

describe('what to learn next', () => {
  test('a skill from the list finds the jobs that ask for it, and the list follows when a job changes', async () => {
    const jobs = useJobsStore();
    await jobs.loadToLearn();
    expect(jobs.toLearn).toEqual([{ name: 'C#', jobs: 3, only: 1 }]);
    jobs.filter({ skill: 'C#' });
    await vi.waitFor(() => expect(jobs.loaded).toBe(true));
    expect(asked()).toEqual([{ status: 'map', skill: 'C#' }]);
    expect(jobs.isFiltered).toBe(true);
    status[3] = 'skipped';
    await useAppStore().jobChanged(3);
    expect(jobs.toLearn[0].jobs).toBe(2);
  });

  test('an answer that fails leaves the list as it was', async () => {
    const jobs = useJobsStore();
    await jobs.loadToLearn();
    mocks.api.mockRejectedValue(new Error('Gone'));
    await jobs.loadToLearn();
    expect(jobs.toLearn).toHaveLength(1);
  });
});

describe('the filters', () => {
  test('one opens the list and lights its jobs up on the map; taking the last one off leads back to the route', async () => {
    const jobs = useJobsStore();
    const app = useAppStore();
    expect(jobs.lit).toBe(null);
    jobs.filter({ minScore: 80 });
    await vi.waitFor(() => expect(jobs.loaded).toBe(true));
    expect(app.view).toBe('jobs');
    expect(asked()).toEqual([{ status: 'map', minScore: '80' }]);
    expect([...jobs.lit]).toEqual([1, 2, 3]);
    jobs.filter({ minScore: 0 });
    expect(app.view).toBe('today');
    expect(jobs.lit).toBe(null);
  });

  test('taking the last one off in the sentence above the list keeps the list', async () => {
    const jobs = await listed();
    await jobs.filter({ country: 'Spain' }, { stays: true });
    await jobs.filter({ country: '' }, { stays: true });
    expect(useAppStore().view).toBe('jobs');
  });

  test('a search looks through every job, not only the ones on the map', async () => {
    const jobs = await listed();
    await jobs.filter({ search: 'vue' });
    await jobs.filter({ status: 'applied' });
    expect(asked().slice(1)).toEqual([{ status: 'all', q: 'vue' }, { status: 'applied', q: 'vue' }]);
  });

  test('the quick ones count what is on the map, and only those that find something are offered', async () => {
    await Promise.all([usePipelineStore().load(), useAppStore().loadRuns()]);
    const jobs = useJobsStore();
    const now = new Date(2026, 11, 10, 12);
    expect(jobs.chips.map((c) => [c.key, c.count])).toEqual([['remote', 1], ['best', 2], ['new', 3]]);
    useAppStore().needsVisa = true; // sponsors matter only then
    expect(jobs.chips[0]).toMatchObject({ key: 'visa', text: 'Can sponsor a visa', count: 2, on: false });
    jobs.chips[0].set();
    expect(jobs.filters.visa).toBe('listed');
    expect(jobs.chips[0].on).toBe(true);
    jobs.chips[0].set();
    expect(jobs.isFiltered).toBe(false);
    expect([newestText('2026-12-10', now), newestText('2026-12-09', now), newestText('2026-12-04', now)]).toEqual(['New today', 'New yesterday', 'New on 4 Dec']);
  });
});

describe('ticked jobs', () => {
  test('change together, and the undo gives each its own old status back', async () => {
    const jobs = await listed();
    jobs.selected.add(1);
    jobs.selected.add(2);
    await jobs.bulkUpdate('skipped');
    expect(status).toEqual({ 1: 'skipped', 2: 'skipped', 3: 'new' });
    expect(jobs.list.map((j) => j.id)).toEqual([3]);
    expect(jobs.selected.size).toBe(0);
    const { toast } = useUiStore();
    expect(toast.message).toBe('2 jobs: Skipped. Why?');
    expect(toast.choices.map((c) => c.text)).toEqual(['Missing skills', 'Place or visa', 'Pay', 'Not my kind of work', "It's closed"]);
    await toast.undo();
    expect(status).toEqual({ 1: 'new', 2: 'interested', 3: 'new' });
    expect(jobs.list.map((j) => j.id)).toEqual([1, 2, 3]);
  });

  test('one is called by its company', async () => {
    const jobs = await listed();
    jobs.selected.add(3);
    await jobs.bulkUpdate('interested');
    expect(useUiStore().toast.message).toBe('Company 3: Interested');
  });

  test('a job that leaves the list is no longer ticked', async () => {
    const jobs = await listed();
    jobs.selected.add(1);
    jobs.selected.add(3);
    status[1] = 'applied';
    await useAppStore().jobChanged(1);
    expect([...jobs.selected]).toEqual([3]);
  });
});

describe('going through the list', () => {
  test('with the arrow keys', async () => {
    const jobs = await listed();
    const app = useAppStore();
    jobs.step(1);
    expect(app.jobId).toBe(1);
    jobs.step(1);
    expect(app.jobId).toBe(2);
    jobs.step(-1);
    jobs.step(-1);
    expect(app.jobId).toBe(1); // there is nothing before the first
  });

  test('when the job you opened leaves the list, the one after it opens', async () => {
    const jobs = await listed();
    const app = useAppStore();
    app.openJob(2);
    status[2] = 'skipped';
    await app.jobChanged(2);
    expect(app.jobId).toBe(3);
    status[3] = 'skipped';
    await app.jobChanged(3);
    expect(app.jobId).toBe(1);
    status[1] = 'skipped';
    await app.jobChanged(1);
    expect(app.jobId).toBe(null);
    expect(jobs.list).toEqual([]);
  });
});
