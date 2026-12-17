// Your own resume: whether there is one, and the one on the screen while you check it.
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { api, put } from '../api.js';
import { useAppStore } from './app.js';
import { useUiStore } from './ui.js';

export const useResumeStore = defineStore('resume', () => {
  const mine = ref(null); // { resume, file, changedAt, missing, homeCountry }, once it's known
  const draft = ref(null); // { resume, notes, from } while it's on the screen; `from` is the file you uploaded
  const reading = ref(false);
  const error = ref(''); // why a file couldn't be read

  async function load() {
    try { mine.value = await api('/resume'); error.value = ''; } catch (e) { error.value = e.message; }
  }

  /** Read a PDF or Word file and show what's in it. Nothing is saved yet. */
  async function read(file) {
    if (!file || reading.value) return;
    reading.value = true;
    error.value = '';
    try {
      if (file.size > 15 * 1024 * 1024) throw new Error('That file is too large for a resume.');
      const { resume, notes } = await api('/resume/read', { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' } });
      draft.value = { resume, notes, from: file.name };
    } catch (e) { error.value = e.message; } finally { reading.value = false; }
  }

  /** Show the resume as it's saved, to change it. */
  async function edit() {
    await load();
    if (error.value) useUiStore().showToast(error.value);
    else if (mine.value?.resume) draft.value = { resume: mine.value.resume, notes: [], from: null };
    else useUiStore().showToast("There's no resume to open yet.");
  }

  /** Save what's on the screen. Where you live and your level may follow from it. */
  async function save(resume) {
    mine.value = await put('/resume', { resume });
    await useAppStore().loadProfile();
  }

  return { mine, draft, reading, error, load, read, edit, save };
});
