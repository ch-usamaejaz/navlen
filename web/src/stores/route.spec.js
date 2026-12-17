import { beforeEach, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const answers = {};
vi.mock('../api.js', () => ({ api: vi.fn(async (path) => answers[path] ?? []) }));
const { usePipelineStore } = await import('./pipeline.js');
const { useRouteStore } = await import('./route.js');

beforeEach(() => setActivePinia(createPinia()));

test('the panel names the jobs Navlen skipped since yesterday, unless you put one back', () => {
  const at = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const skipped = (jobId, company, hours) => ({ jobId, company, title: 'Engineer', type: 'status:skipped', notes: 'They took the posting down', at: at(hours) });
  usePipelineStore().activity = { events: [
    { jobId: 2, company: 'Northlight', type: 'status:new', notes: null, at: at(1) },
    skipped(1, 'Quay', 2), skipped(2, 'Northlight', 3), skipped(3, 'Old Mill', 30),
    { jobId: 4, company: 'Harbor', type: 'status:skipped', notes: null, at: at(1) },
  ] };
  expect(useRouteStore().gone.map((j) => j.company)).toEqual(['Quay']);
});
