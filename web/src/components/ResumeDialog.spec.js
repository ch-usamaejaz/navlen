import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import example from '../../../resume.example.json';
import GeminiKey from './GeminiKey.vue';
import ResumeDialog from './ResumeDialog.vue';
import StartPanel from './panel/StartPanel.vue';
import { useAppStore } from '../stores/app.js';
import { useResumeStore } from '../stores/resume.js';

let app; let host; let answers; let asked;
const settle = async () => { for (let i = 0; i < 6; i++) { await Promise.resolve(); await nextTick(); } await new Promise((r) => { setTimeout(r); }); await nextTick(); };

function show(component) {
  host = document.createElement('div');
  document.body.append(host);
  app = createApp({ render: () => h(component) });
  const pinia = createPinia();
  setActivePinia(pinia);
  app.use(pinia);
  app.mount(host);
}
const button = (text) => [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const field = (label) => host.querySelector(`[aria-label="${label}"]`);
async function type(el, value) { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); await nextTick(); }
const status = () => host.querySelector('.kit-status').textContent;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close ??= function close() { this.open = false; };
  Element.prototype.scrollTo ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  asked = [];
  answers = {};
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = `${init.method ?? 'GET'} ${String(url).replace(/^.*\/api/, '')}`;
    asked.push({ path, body: init.body });
    const { status: code = 200, json = {} } = answers[path] ?? {};
    return { ok: code < 400, status: code, headers: new Headers({ 'content-type': 'application/json' }), json: async () => json, text: async () => JSON.stringify(json) };
  }));
});
afterEach(() => { app.unmount(); host.remove(); vi.unstubAllGlobals(); });

test('an uploaded resume is shown to check, and only saved when you say so', async () => {
  show(ResumeDialog);
  const mine = useResumeStore();
  const { preferences, skillOrder, ...resume } = example;
  answers['POST /resume/read'] = { json: { resume, notes: [{ at: 'other', text: 'Not taken over: Projects.' }] } };
  await mine.read(new File(['%PDF'], 'sam.pdf'));
  await settle();
  expect(host.querySelector('h1').textContent).toBe('Check your resume');
  expect(host.querySelector('.resume-notes').textContent).toBe('Not taken over: Projects.');
  expect(field('Your name').value).toBe(example.name);
  expect(asked.filter((a) => a.path.startsWith('PUT'))).toEqual([]);

  // Closing asks once, because nothing is saved yet.
  button('Close').click(); await nextTick();
  expect(status()).toMatch(/isn't saved/);
  expect(mine.draft).not.toBeNull();

  await type(field('Your name'), 'Ana Lima');
  button('Add a job').click(); await settle();
  expect(host.querySelectorAll('[data-rows="experience"]').length).toBe(example.experience.length + 1);
  await type(field('Title of job 1'), 'Staff Engineer');

  answers['PUT /resume'] = { status: 400, json: { message: 'Your resume still needs an employer for Staff Engineer.', error: 'Your resume still needs an employer for Staff Engineer.' } };
  button('Save').click(); await settle();
  expect(status()).toMatch(/needs an employer/);
  expect(mine.draft).not.toBeNull();

  answers['PUT /resume'] = { json: { resume, missing: [], homeCountry: 'South Africa' } };
  button('Save').click(); await settle();
  const sent = JSON.parse(asked.filter((a) => a.path === 'PUT /resume').at(-1).body).resume;
  expect(sent.name).toBe('Ana Lima');
  expect(sent.experience[0]).toMatchObject({ title: 'Staff Engineer', to: 'Present' });
  expect(sent.experience[1].title).toBe(example.experience[0].title);
  expect(mine.draft).toBeNull();
});

test("a file that can't be read says why, and opens nothing", async () => {
  show(ResumeDialog);
  const mine = useResumeStore();
  answers['POST /resume/read'] = { status: 400, json: { error: 'The file is empty.', message: 'The file is empty.' } };
  await mine.read(new File([''], 'x.pdf'));
  expect([mine.error, mine.draft, mine.reading]).toEqual(['The file is empty.', null, false]);
  await mine.read({ size: 16 * 1024 * 1024, name: 'huge.pdf' });
  expect(mine.error).toMatch(/too large/);
});

test('the first stops: upload first, the run last', async () => {
  answers['GET /resume'] = { json: { resume: null, missing: [], homeCountry: null } };
  show(StartPanel);
  const at = useAppStore();
  at.needsKey = true; at.quotaKnown = true;
  await settle();
  const stops = () => [...host.querySelectorAll('.start-stops > li')].map((li) => li.className);
  expect(stops()).toEqual(['is-now', 'is-later', 'is-later']);
  expect(button('Upload your resume')).toBeTruthy();
  expect(button('Run now')).toBeFalsy();

  answers['GET /resume'] = { json: { resume: example, missing: [], homeCountry: 'South Africa' } };
  at.needsKey = false;
  await useResumeStore().load(); await settle();
  expect(stops()).toEqual(['is-done', 'is-done', 'is-now']);
  expect(button('Run now').disabled).toBe(false);
});

test('a key that Google refuses stays in the field; a good one counts at once', async () => {
  show(GeminiKey);
  const at = useAppStore();
  at.needsKey = true;
  const input = host.querySelector('input');
  expect(button('Save').disabled).toBe(true);
  await type(input, 'made-up');
  answers['PUT /gemini-key'] = { status: 400, json: { error: "Google doesn't accept this key.", message: "Google doesn't accept this key." } };
  button('Save').click(); await settle();
  expect(host.querySelector('[role="alert"]').textContent).toMatch(/doesn't accept/);
  expect([input.value, at.needsKey]).toEqual(['made-up', true]);
  answers['PUT /gemini-key'] = { json: { quota: { jobs: [] }, needsKey: false } };
  button('Save').click(); await settle();
  expect([at.needsKey, at.quota]).toEqual([false, { jobs: [] }]);
});
