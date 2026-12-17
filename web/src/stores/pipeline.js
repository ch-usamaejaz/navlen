// The jobs on the map, from a scored match to an answer, and what the autopilot and the Gmail checks
// did lately.
import { defineStore } from 'pinia';
import { computed, reactive, ref } from 'vue';
import { api, patchJob, post } from '../api.js';
import { SKIP_REASONS, STATUS_LABELS, companyName } from '../format.js';
import { whyNoRun } from '../pipeline-text.js';
import { useAppStore } from './app.js';
import { useUiStore } from './ui.js';

/** The status a drop on a column sets; Found and Ready are handled in move(). */
const COLUMN_STATUS = { applied: 'applied', interviewing: 'interviewing', offer: 'offer', closed: 'rejected_by_employer' };

export const usePipelineStore = defineStore('pipeline', () => {
  const columns = ref([]);
  const cards = ref([]);
  const withoutText = ref(0); // how many sound right but came without their posting's text
  const activity = ref(null);
  const schedule = ref(null);
  const autopilot = ref(null); // the autopilot.* settings
  const loading = ref(false);
  const loaded = ref(false);
  const checked = ref(false); // the activity and the autopilot's settings have been asked for
  const scheduleChecked = ref(false);
  const error = ref('');
  const noDatabase = ref(false); // the server answers, but MySQL doesn't
  const building = reactive(new Set()); // jobs whose kit is being built
  let seq = 0;

  async function load() {
    const my = ++seq;
    loading.value = true;
    try {
      const map = await api('/pipeline');
      if (my !== seq) return;
      columns.value = map.columns;
      cards.value = map.cards;
      withoutText.value = map.withoutText;
      error.value = '';
      loaded.value = true;
    } catch (e) {
      if (my !== seq) return;
      error.value = e.message;
      noDatabase.value = e.code === 'no_database';
    } finally {
      if (my === seq) loading.value = false;
    }
  }

  /** When the next run is. On its own, because asking Windows about the task takes a second. */
  async function loadSchedule() {
    schedule.value = await api('/schedule').catch(() => null);
    scheduleChecked.value = true;
  }

  /** What the autopilot did, its settings, and when it runs next. */
  async function loadAutopilot() {
    const asked = loadSchedule();
    const [act, settings] = await Promise.all([api('/activity').catch(() => null), api('/settings').catch(() => null)]);
    activity.value = act;
    const value = (key) => settings.find((s) => s.key === key)?.value;
    autopilot.value = settings && {
      enabled: !!value('autopilot.enabled'), minScore: value('autopilot.minScore'),
      kitsPerRun: value('autopilot.kitsPerRun'), syncInbox: !!value('autopilot.syncInbox'),
    };
    checked.value = true;
    await asked;
  }

  /** The hourly Gmail check works. Until that's known, assume so: most of what's said depends on it. */
  const gmail = computed(() => !checked.value || (!!autopilot.value?.syncInbox && !!activity.value?.lastInboxSync?.ok));
  /** There is a daily run, as far as is known. */
  const daily = computed(() => !schedule.value || whyNoRun(schedule.value) == null);

  const byColumn = computed(() => {
    const out = Object.fromEntries(columns.value.map((c) => [c.key, []]));
    for (const c of cards.value) out[c.column]?.push(c);
    return out;
  });

  const find = (id) => cards.value.find((c) => c.id === id);

  async function setStatus(card, status) {
    const previous = card.status;
    const app = useAppStore();
    const set = async (applicationStatus) => {
      await patchJob(card.id, { applicationStatus });
      await app.jobChanged(card.id);
    };
    await set(status);
    useUiStore().showToast(`${companyName(card)}: ${STATUS_LABELS[status] || status}`, () => set(previous));
  }

  /** Tailor the resume and save the kit (a minute or two); the card moves to Ready. */
  async function buildKit(card) {
    if (building.has(card.id)) return;
    building.add(card.id);
    const ui = useUiStore();
    try {
      await post(`/jobs/${card.id}/kit/tailor`, {});
      ui.showToast(`The application to ${companyName(card)} is written: check it before you send it`);
    } catch (e) {
      ui.showToast(`Couldn't write the application: ${e.message}`);
    } finally {
      building.delete(card.id);
    }
    await useAppStore().jobChanged(card.id);
  }

  /** A block dropped on a district. A job moved from its own panel may not be on the map: pass it as `job`. */
  async function move(id, to, job = null) {
    const card = find(id) ?? job;
    if (!card || card.column === to) return;
    const ui = useUiStore();
    try {
      if (to === 'ready') {
        if (card.column === 'found') return await buildKit(card);
        // Back from Applied or later: waiting again. Without a kit it lands in Found.
        return await setStatus(card, 'interested');
      }
      if (to === 'found') {
        if (card.column === 'ready') {
          ui.showToast('A job with a letter and resume stays in Ready. "Start over" in the editor throws them away.');
          return;
        }
        return await setStatus(card, 'interested');
      }
      card.column = to; // show it at once; the reload confirms it
      await setStatus(card, COLUMN_STATUS[to]);
    } catch (e) {
      ui.showToast(e.message);
      await load();
    }
  }

  /**
   * You sent the application: move it to Applied. Resolves to the changed job and an undo as soon
   * as it is saved; the pages catch up behind it, and so does the interview prep, which is written
   * now to be ready by the time they call. The undo resolves when the map has the job back.
   */
  async function markApplied(card) {
    const app = useAppStore();
    const job = await patchJob(card.id, { applicationStatus: 'applied' });
    app.jobChanged(card.id);
    post(`/jobs/${card.id}/interview-prep`).catch(() => {});
    const undo = async () => {
      await patchJob(card.id, { applicationStatus: card.status });
      await app.jobChanged(card.id);
    };
    return { job, undo };
  }

  /** Reading the posting isn't applying, so this only offers to mark it. The offer waits until you are back. */
  function askIfApplied(card) {
    const ui = useUiStore();
    ui.showToast(`Did you apply to ${companyName(card)} while you were there?`, async () => {
      const { undo } = await markApplied(card);
      ui.showToast(`${companyName(card)}: Applied`, undo);
    }, "I've applied");
  }

  /** Note why a job was skipped; null takes the reason back. */
  async function setSkipReason(id, skipReason) {
    await patchJob(id, { skipReason });
    await useAppStore().jobChanged(id);
  }

  /** Skip a job for good, and ask why: the next scores count on it. One that is known to be closed needs no question. */
  async function skip(card, { isClosed = false } = {}) {
    const app = useAppStore();
    const ui = useUiStore();
    const change = async (what) => {
      await patchJob(card.id, what);
      await app.jobChanged(card.id);
    };
    const undo = () => change({ applicationStatus: card.status });
    await change({ applicationStatus: 'skipped', ...(isClosed && { skipReason: 'closed' }) });
    if (isClosed) return ui.showToast(`${companyName(card)}: Skipped`, undo);
    ui.showToast(`${companyName(card)}: Skipped. Why?`, undo, 'Undo', whyChoices((skipReason) => change({ skipReason }), undo));
  }
  /** The answers to "Why?". `save` keeps one. */
  function whyChoices(save, undo) {
    return SKIP_REASONS.map(([key, text]) => ({
      text,
      act: async () => {
        await save(key);
        useUiStore().showToast(key === 'closed' ? 'Noted. That says nothing about what you like.' : 'Noted. The next scores count on it.', undo);
      },
    }));
  }

  /** Move a follow-up, or clear it with null. With an undo. */
  async function setFollowUp(item, followUpAt, message) {
    const set = async (at) => {
      await patchJob(item.id, { followUpAt: at, followUpNote: at ? item.followUpNote ?? null : null });
      await useAppStore().jobChanged(item.id);
    };
    const ui = useUiStore();
    try {
      await set(followUpAt);
      ui.showToast(message, () => set(item.followUpAt));
    } catch (e) { ui.showToast(e.message); }
  }

  return {
    columns, cards, withoutText, activity, schedule, autopilot, loading, loaded, checked, scheduleChecked, error, noDatabase, building, byColumn, gmail, daily,
    load, loadAutopilot, find, setStatus, buildKit, move, markApplied, askIfApplied, skip, setSkipReason, whyChoices, setFollowUp,
  };
});
