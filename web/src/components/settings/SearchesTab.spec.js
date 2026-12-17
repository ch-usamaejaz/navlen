import { afterEach, expect, test, vi } from 'vitest';
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { api } from '../../api.js';
import SearchesTab from './SearchesTab.vue';

vi.mock('../../api.js', () => ({ api: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn() }));

let app;
afterEach(() => app?.unmount());

const search = (id, source) => ({ id, source, keywords: `vue ${id}`, location: '', enabled: true });
async function open(names) {
  app?.unmount();
  api.mockImplementation(async (path) => (path === '/config/searches'
    ? [search(1, 'jooble'), search(2, 'linkedin')]
    : names.map((name) => ({ name, enabled: true, needs: null }))));
  const host = document.createElement('div');
  app = createApp(SearchesTab);
  app.use(createPinia()).mount(host);
  await new Promise((r) => { setTimeout(r, 10); });
  return { headings: host.querySelectorAll('h4').length, options: host.querySelectorAll('option').length, text: host.textContent };
}

test('searches of a source that the server does not list stay out of sight', async () => {
  const off = await open(['jooble', 'adzuna']);
  expect([off.headings, off.options]).toEqual([2, 2]);
  expect(off.text).not.toContain('vue 2');
  const on = await open(['jooble', 'adzuna', 'linkedin']);
  expect([on.headings, on.options]).toEqual([3, 3]);
  expect(on.text).toContain('vue 2');
});
