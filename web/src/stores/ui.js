// Dialogs and the toast.
import { defineStore } from 'pinia';
import { reactive, ref } from 'vue';
import { topDialog } from '../dialogs.js';

export const useUiStore = defineStore('ui', () => {
  const toast = reactive({ message: '', undo: null, undoLabel: 'Undo', choices: [], show: false, id: 0 });
  let timer;

  /** Hide the toast after a while, but not while you are in another tab. */
  function startTimer() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (document.hidden) document.addEventListener('visibilitychange', startTimer, { once: true });
      else toast.show = false;
    }, toast.choices.length ? 12_000 : toast.undo ? 6500 : 4500);
  }

  /**
   * A short message at the bottom. An action adds a button that runs it: Undo, unless labelled otherwise.
   * `choices` are more of them, for a question you may leave open: [{ text, act }].
   */
  function showToast(message, undo = null, undoLabel = 'Undo', choices = []) {
    hideToast();
    Object.assign(toast, { message, undo, undoLabel, choices, show: true, id: toast.id + 1 });
    startTimer();
  }
  /** Keep it while the pointer is on it. */
  function holdToast() {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', startTimer);
  }
  function hideToast() {
    holdToast();
    toast.show = false;
  }

  const kitJobId = ref(null); // the job whose letter and resume you are changing
  const kitPage = ref('letter'); // or 'resume'
  const jobRevision = ref(0); // goes up when any job changed, so an open one reloads
  const settingsTab = ref(null); // null while settings are closed
  const lastSettingsTab = ref('general');
  const howOpen = ref(false); // "How it works"

  function openKit(id, page = 'letter') {
    kitPage.value = page;
    kitJobId.value = id;
  }
  function openSettings(tab = lastSettingsTab.value) {
    settingsTab.value = tab;
    lastSettingsTab.value = tab;
  }

  /** True while a dialog covers the page (the page's own keyboard shortcuts pause). */
  const covered = () => topDialog.value != null;

  return {
    toast, showToast, hideToast, holdToast, startTimer,
    kitJobId, kitPage, jobRevision, settingsTab, lastSettingsTab, howOpen,
    openKit, openSettings, covered,
  };
});
