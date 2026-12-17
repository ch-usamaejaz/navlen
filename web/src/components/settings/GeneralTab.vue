<script setup>
import { onMounted, ref } from 'vue';
import { api, patch } from '../../api.js';
import { sourceName } from '../../format.js';
import { useAppStore } from '../../stores/app.js';
import { useUiStore } from '../../stores/ui.js';
import SettingGroups from './SettingGroups.vue';

const app = useAppStore();
const ui = useUiStore();
const settings = ref(null);
const sources = ref([]);
const error = ref('');
const KNOWN_MODELS = [
  'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite',
  'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-3.1-pro-preview', 'gemini-2.5-pro',
];

onMounted(async () => {
  try {
    [settings.value, sources.value] = await Promise.all([api('/settings'), api('/config/sources')]);
  } catch (e) { error.value = e.message; }
});

async function toggleSource(s, enabled) {
  try {
    await patch(`/config/sources/${encodeURIComponent(s.name)}`, { enabled });
    s.enabled = enabled;
  } catch (e) {
    ui.showToast(e.message);
  }
}
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!settings" class="quiet">Loading…</p>
  <template v-else>
    <p class="set-intro">Changes apply from the next run. A value that differs from its default is marked changed, with a Reset button beside it.</p>
    <p v-if="app.quota" class="set-intro">The AI is free: Navlen uses Google's free tier and keeps within its limits. People at Google may read what is sent there, so your name, contact details, employers and school go out as stand-ins, and the answers get the real ones back.</p>
    <SettingGroups :settings="settings" :groups="['Run', 'Quick scoring', 'Filters', 'Sources', 'Free models', 'Models']" />
    <fieldset class="set-group"><legend>Job sources</legend>
      <p class="set-help">Switched-off sources are skipped on the next run. Their searches and boards are kept.</p>
      <div class="set-sources">
        <label v-for="s in sources" :key="s.name" class="set-source">
          <input type="checkbox" :checked="s.enabled" @change="toggleSource(s, $event.target.checked)">
          <span>{{ sourceName(s.name) }}<span v-if="s.needs" class="quiet">, needs {{ s.needs }}</span></span>
        </label>
      </div>
      <p class="set-help"><strong>LinkedIn alerts</strong> are the job alert emails LinkedIn sends to your Gmail. To set them up, search for a job on LinkedIn, switch on the job alerts toggle and choose email under Manage alerts. You can have 20. An alert names a job without its text, so paste that into the job's panel to have it scored in full.</p>
      <p class="set-help"><strong>Indeed alerts</strong> work the same way: search on Indeed, enter your email address under the results to get the new jobs, and choose daily. They have a line or two of each posting.</p>
      <p v-if="sources.some((s) => s.name === 'linkedin')" class="set-help"><strong>LinkedIn search</strong> is at your own risk: LinkedIn's user agreement doesn't allow software to search or copy its pages.</p>
    </fieldset>
    <datalist id="set-models"><option v-for="m in KNOWN_MODELS" :key="m" :value="m" /></datalist>
  </template>
</template>
