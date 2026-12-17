// Moving jobs on the map, against a fake API.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const mocks = vi.hoisted(() => ({ api: vi.fn(), post: vi.fn(), patchJob: vi.fn() }));
vi.mock('../api.js', () => ({
  api: mocks.api, post: mocks.post, patchJob: mocks.patchJob, patch: vi.fn(), put: vi.fn(), del: vi.fn(),
}));

const { usePipelineStore } = await import('./pipeline.js');
const { useUiStore } = await import('./ui.js');

const COLUMNS = ['found', 'ready', 'applied', 'interviewing', 'offer', 'closed'].map((key) => ({ key, label: key, total: 0 }));
const card = (id, column, status) => ({ id, column, status, title: `Job ${id}`, company: `Company ${id}` });

beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  mocks.api.mockImplementation(async (path) => {
    if (path === '/pipeline') {
      return {
        columns: COLUMNS,
        cards: [card(1, 'found', 'new'), card(2, 'ready', 'new'), card(3, 'applied', 'applied'), card(4, 'interviewing', 'interviewing')],
        withoutText: 2,
      };
    }
    if (path === '/settings') return [];
    return null;
  });
  mocks.post.mockResolvedValue({});
  mocks.patchJob.mockResolvedValue({});
});

async function loaded() {
  const pipeline = usePipelineStore();
  await pipeline.load();
  return pipeline;
}

describe('moving a job', () => {
  test('every job is in its district', async () => {
    const pipeline = await loaded();
    expect(pipeline.withoutText).toBe(2);
    expect(pipeline.byColumn.found.map((c) => c.id)).toEqual([1]);
    expect(pipeline.byColumn.offer).toEqual([]);
  });

  test('Found to Ready writes the application', async () => {
    const pipeline = await loaded();
    await pipeline.move(1, 'ready');
    expect(mocks.post).toHaveBeenCalledWith('/jobs/1/kit/tailor', {});
    expect(mocks.patchJob).not.toHaveBeenCalled();
    expect(pipeline.building.size).toBe(0);
    expect(useUiStore().toast.message).toBe('The application to Company 1 is written: check it before you send it');
  });

  test('when that fails it says why and frees the job', async () => {
    mocks.post.mockRejectedValueOnce(new Error('daily budget reached'));
    const pipeline = await loaded();
    await pipeline.move(1, 'ready');
    expect(useUiStore().toast.message).toBe("Couldn't write the application: daily budget reached");
    expect(pipeline.building.size).toBe(0);
  });

  test('Ready back to Found is refused', async () => {
    const pipeline = await loaded();
    await pipeline.move(2, 'found');
    expect(mocks.patchJob).not.toHaveBeenCalled();
    expect(useUiStore().toast.message).toMatch(/stays in Ready\./);
  });

  test('back from Applied means interested again', async () => {
    const pipeline = await loaded();
    await pipeline.move(3, 'found');
    expect(mocks.patchJob).toHaveBeenCalledWith(3, { applicationStatus: 'interested' });
  });

  test('Closed is a rejection, with an undo', async () => {
    const pipeline = await loaded();
    await pipeline.move(4, 'closed');
    expect(mocks.patchJob).toHaveBeenCalledWith(4, { applicationStatus: 'rejected_by_employer' });
    const ui = useUiStore();
    expect(ui.toast.undo).toBeTypeOf('function');
    await ui.toast.undo();
    expect(mocks.patchJob).toHaveBeenLastCalledWith(4, { applicationStatus: 'interviewing' });
  });

  test('skipping takes one click, and the question why may stay open', async () => {
    const pipeline = await loaded();
    const ui = useUiStore();
    await pipeline.skip(pipeline.find(2));
    expect(mocks.patchJob.mock.calls).toEqual([[2, { applicationStatus: 'skipped' }]]);
    expect(ui.toast.message).toBe('Company 2: Skipped. Why?');
    await ui.toast.choices.find((c) => c.text === 'Pay').act();
    expect(mocks.patchJob).toHaveBeenLastCalledWith(2, { skipReason: 'pay' });
    expect(ui.toast).toMatchObject({ message: 'Noted. The next scores count on it.', choices: [] });
    await ui.toast.undo();
    expect(mocks.patchJob).toHaveBeenLastCalledWith(2, { applicationStatus: 'new' });
  });

  test('a job that is known to be closed is skipped without a question', async () => {
    const pipeline = await loaded();
    await pipeline.skip(pipeline.find(2), { isClosed: true });
    expect(mocks.patchJob).toHaveBeenCalledWith(2, { applicationStatus: 'skipped', skipReason: 'closed' });
    expect(useUiStore().toast).toMatchObject({ message: 'Company 2: Skipped', choices: [] });
  });

  test('"I\'ve applied" saves it, starts the interview prep and can be undone', async () => {
    mocks.patchJob.mockResolvedValueOnce({ id: 2, followUpAt: '2026-12-17' });
    const pipeline = await loaded();
    const { job, undo } = await pipeline.markApplied(pipeline.find(2));
    expect(job.followUpAt).toBe('2026-12-17');
    expect(mocks.patchJob).toHaveBeenCalledWith(2, { applicationStatus: 'applied' });
    expect(mocks.post).toHaveBeenCalledWith('/jobs/2/interview-prep');
    await undo();
    expect(mocks.patchJob).toHaveBeenLastCalledWith(2, { applicationStatus: 'new' });
  });

  test('an offer to mark it applied, after you opened their site from a job that still waits', async () => {
    const pipeline = await loaded();
    const ui = useUiStore();
    pipeline.askIfApplied(pipeline.find(1));
    expect(ui.toast).toMatchObject({ message: 'Did you apply to Company 1 while you were there?', undoLabel: "I've applied" });
    expect(mocks.patchJob).not.toHaveBeenCalled();
    await ui.toast.undo();
    expect(mocks.patchJob).toHaveBeenCalledWith(1, { applicationStatus: 'applied' });
    expect(ui.toast).toMatchObject({ message: 'Company 1: Applied', undoLabel: 'Undo' });
  });

  test('a drop on its own district does nothing', async () => {
    const pipeline = await loaded();
    await pipeline.move(3, 'applied');
    await pipeline.move(99, 'offer');
    expect(mocks.patchJob).not.toHaveBeenCalled();
    expect(mocks.post).not.toHaveBeenCalled();
  });
});
