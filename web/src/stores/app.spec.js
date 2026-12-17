import { beforeEach, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const answers = {};
vi.mock('../api.js', () => ({ api: vi.fn(async (path) => answers[path] ?? []) }));
const { useAppStore } = await import('./app.js');

beforeEach(() => setActivePinia(createPinia()));

test('what the last run found odd about itself needs a look', async () => {
  answers['/source-health/warnings'] = [{ source: 'jooble', reason: 'found nothing in the last 7 days' }];
  answers['/run-status'] = { running: false, lastPipelineRun: { status: 'ok', runDate: '2026-12-17', checks: [{ key: 'stale:hackernews', strong: 'Hacker News', text: 'sends old jobs only: the newest is from 23 March 2020' }] } };
  const app = useAppStore();
  await app.refreshPanels();
  expect(app.warnings.map((w) => w.strong + w.text)).toEqual(['Jooble found nothing in the last 7 days', 'Hacker News sends old jobs only: the newest is from 23 March 2020']);
  answers['/run-status'].running = true;
  await app.refreshPanels();
  expect(app.warnings).toHaveLength(1);
});
