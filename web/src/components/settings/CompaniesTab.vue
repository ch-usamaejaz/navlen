<script setup>
import { computed, inject, onMounted, ref } from 'vue';
import { api, put } from '../../api.js';
import { useUiStore } from '../../stores/ui.js';
import NavIcon from '../NavIcon.vue';

const ui = useUiStore();
const markListChanged = inject('markListChanged', () => {});
const flags = ref(null);
const lists = ref(null);
const error = ref('');
const formError = ref('');
const company = ref('');
const filter = ref('');
const SHOWN = 80;

async function load() {
  try { flags.value = await api('/config/companies'); } catch (e) { error.value = e.message; }
}
onMounted(async () => {
  lists.value = await api('/config/sponsor-lists').catch(() => null);
  await load();
});

const hidden = computed(() => (flags.value || []).filter((f) => f.hidden));
const sponsors = computed(() => (flags.value || []).filter((f) => f.visaSponsor === true));
const filtered = computed(() => {
  const q = filter.value.trim().toLowerCase();
  return sponsors.value.filter((s) => !q || s.key.includes(q));
});

async function submit(e) {
  formError.value = '';
  const action = e.submitter?.value;
  const change = action === 'hide' ? { hidden: true } : action === 'sponsor' ? { visaSponsor: true } : { visaSponsor: false };
  try {
    await put('/config/companies', { company: company.value, ...change });
    if (action === 'hide') markListChanged();
    company.value = '';
    await load();
  } catch (err) { formError.value = err.message; }
}

async function setFlag(name, change) {
  try {
    await put('/config/companies', { company: name, ...change });
    if ('hidden' in change) markListChanged();
    await load();
  } catch (e) { ui.showToast(e.message); }
}
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!flags" class="quiet">Loading…</p>
  <template v-else>
    <form class="set-add field" @submit.prevent="submit">
      <input v-model="company" placeholder="Company, as job listings write it" required aria-label="Company">
      <button type="submit" value="hide" class="btn small">Hide company</button>
      <button type="submit" value="sponsor" class="btn small line">Mark visa sponsor</button>
      <button type="submit" value="nosponsor" class="btn small line">Not a sponsor</button>
    </form>
    <p class="set-help">Hidden companies drop out of the dashboard now and are rejected on future runs. In the scoring, what you say about
      a company's visas counts more than the official lists.</p>
    <p v-if="formError" class="error">{{ formError }}</p>
    <h4 class="set-subhead">Hidden <span v-if="hidden.length" class="quiet">{{ hidden.length }}</span></h4>
    <p v-if="!hidden.length" class="set-help">None yet. At the foot of a job's panel there is a button that hides its company.</p>
    <table v-else class="set-table">
      <tbody>
        <tr v-for="f in hidden" :key="f.company">
          <td>{{ f.company }}</td><td class="quiet">{{ f.note || '' }}</td>
          <td class="set-right"><button type="button" class="text-btn" @click="setFlag(f.company, { hidden: false })">Show again</button></td>
        </tr>
      </tbody>
    </table>
    <template v-if="lists">
      <h4 class="set-subhead">Official sponsor lists</h4>
      <p v-if="!lists.length" class="set-help">Not used: your profile says you need no visa to work abroad.</p>
      <p v-else class="set-help">Every run looks up the employer of each job in these countries. Navlen downloads whole lists and searches them on
        this computer, so nobody sees which employers you look at. A name can differ from the one in the posting, and being on a list means
        an employer can sponsor, not that it will for this job.</p>
      <ul class="set-lists">
        <li v-for="l in lists" :key="l.key">
          <b>{{ l.country }}</b>
          <a :href="l.page" target="_blank" rel="noopener">{{ l.title }}</a>
          <span v-if="l.loadedAt">{{ l.employers.toLocaleString('en') }} employers {{ l.covers }}</span>
          <span v-else-if="!l.error" class="quiet">The next run reads it</span>
          <span v-if="l.error" class="set-bad">The last update failed: {{ l.error }}</span>
        </li>
      </ul>
    </template>
    <h4 class="set-subhead">Your own list of visa sponsors <span v-if="sponsors.length" class="quiet">{{ sponsors.length }}</span></h4>
    <p v-if="!sponsors.length" class="set-help">None yet.</p>
    <div v-else class="field"><input v-model="filter" placeholder="Find a sponsor" aria-label="Find a sponsor"></div>
    <div class="set-chips">
      <span v-for="s in filtered.slice(0, SHOWN)" :key="s.company" class="set-chip">{{ s.company }}<button type="button" class="set-remove"
        title="Remove from the sponsor list" :aria-label="`Remove ${s.company} from the sponsor list`" @click="setFlag(s.company, { visaSponsor: null })"><NavIcon name="close" :size="13" /></button></span>
      <span v-if="filtered.length > SHOWN" class="quiet">and {{ filtered.length - SHOWN }} more. Type a name above to find one.</span>
    </div>
  </template>
</template>
