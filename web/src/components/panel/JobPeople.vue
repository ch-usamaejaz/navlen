<script setup>
// The people you know at a job: recruiters, someone who could refer you.
import { ref, watch } from 'vue';
import { api, del, patch, post } from '../../api.js';
import { useAppStore } from '../../stores/app.js';
import { useUiStore } from '../../stores/ui.js';
import ArmedButton from '../ArmedButton.vue';
import ContactForm from '../ContactForm.vue';

const props = defineProps({ jobId: { type: Number, required: true } });
const app = useAppStore();
const ui = useUiStore();

const people = ref([]);
const adding = ref(false);
const editing = ref(null); // the person whose form is open

async function load(id = props.jobId) {
  const found = await api(`/jobs/${id}/contacts`).catch(() => []);
  if (id === props.jobId) people.value = found;
}
watch(() => props.jobId, () => {
  people.value = [];
  adding.value = false;
  editing.value = null;
  load();
}, { immediate: true });
watch(() => ui.jobRevision, () => load());

async function change(action) {
  await action();
  await app.jobChanged(props.jobId);
}
const add = (values) => change(() => post(`/jobs/${props.jobId}/contacts`, values)).then(() => { adding.value = false; });
const save = (values) => change(() => patch(`/contacts/${editing.value}`, values)).then(() => { editing.value = null; });
const remove = (person) => change(() => del(`/contacts/${person.id}`));
</script>

<template>
  <section class="job-sec">
    <h2 class="head">People</h2>
    <ul v-if="people.length" class="people">
      <li v-for="c in people" :key="c.id">
        <ContactForm v-if="editing === c.id" :contact="c" submit-label="Save" :save="save" @cancel="editing = null" />
        <template v-else>
          <p><b>{{ c.name }}</b><template v-if="c.role">, {{ c.role }}</template></p>
          <p v-if="c.email || c.url" class="people-links">
            <a v-if="c.email" :href="`mailto:${c.email}`">{{ c.email }}</a>
            <a v-if="c.url" :href="c.url" target="_blank" rel="noopener">{{ c.url.replace(/^https?:\/\/(www\.)?/, '') }}</a>
          </p>
          <p v-if="c.notes" class="quiet">{{ c.notes }}</p>
          <p class="people-acts">
            <button type="button" class="text-btn" @click="editing = c.id">Edit</button>
            <ArmedButton class="text-btn" confirm-label="Delete for good?" :action="() => remove(c)">Delete</ArmedButton>
          </p>
        </template>
      </li>
    </ul>
    <ContactForm v-if="adding" :save="add" cancellable @cancel="adding = false" />
    <button v-else type="button" class="text-btn" @click="adding = true">Add a person</button>
  </section>
</template>
