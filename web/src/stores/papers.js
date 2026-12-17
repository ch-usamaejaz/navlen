// Jobs, their applications (letter, resume) and where they are, as the panels show them. What is already
// here shows at once when you move between jobs, while a fresh copy loads behind it.
import { defineStore } from 'pinia';
import { reactive } from 'vue';
import { api } from '../api.js';

export const usePapersStore = defineStore('papers', () => {
  const entries = reactive({}); // job id → { job, kit }
  const pending = new Map();

  /** Fetch a job and its kit. The kit is the saved one, or a draft from your resume and the score. */
  function load(id) {
    if (pending.has(id)) return pending.get(id);
    const request = Promise.all([api(`/jobs/${id}`), api(`/jobs/${id}/kit`).catch(() => null)])
      .then(([job, kit]) => {
        entries[id] = { job, kit };
        return entries[id];
      })
      .finally(() => pending.delete(id));
    pending.set(id, request);
    return request;
  }

  const ensure = (id) => (entries[id] ? Promise.resolve(entries[id]) : load(id));

  const places = reactive({}); // job id → { city, country, timezone, map }; nothing while it loads
  const asked = new Set();
  /** Where a job is, with the streets of its city. A city nobody asked for before takes a second. */
  async function loadPlace(id) {
    if (asked.has(id)) return;
    asked.add(id);
    try {
      places[id] = await api(`/jobs/${id}/place`);
    } catch {
      places[id] = { city: null, country: null, timezone: null, map: null };
      asked.delete(id);
    }
  }

  return { entries, places, load, ensure, loadPlace };
});
