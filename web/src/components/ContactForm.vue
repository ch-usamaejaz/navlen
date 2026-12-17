<script setup>
import { reactive, ref } from 'vue';

const props = defineProps({
  contact: { type: Object, default: () => ({}) },
  submitLabel: { type: String, default: 'Add' },
  cancellable: { type: Boolean, default: false },
  save: { type: Function, required: true },
});
const emit = defineEmits(['cancel']);
const FIELDS = ['name', 'role', 'email', 'url', 'notes'];
const values = reactive(Object.fromEntries(FIELDS.map((k) => [k, props.contact[k] || ''])));
const error = ref('');
const busy = ref(false);

async function submit() {
  error.value = '';
  busy.value = true;
  try {
    await props.save({ ...values });
    if (!props.contact.id) for (const k of FIELDS) values[k] = '';
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form class="contact-form field" @submit.prevent="submit">
    <input v-model="values.name" placeholder="Name" aria-label="Name" required>
    <input v-model="values.role" placeholder="Role, like recruiter" aria-label="Role">
    <input v-model="values.email" type="email" placeholder="Email" aria-label="Email">
    <input v-model="values.url" placeholder="LinkedIn or another link" aria-label="Link">
    <input v-model="values.notes" class="wide" placeholder="Notes" aria-label="Notes">
    <div class="acts wide">
      <button type="submit" class="btn small" :disabled="busy">{{ submitLabel }}</button>
      <button v-if="contact.id || cancellable" type="button" class="btn small line" @click="emit('cancel')">Cancel</button>
    </div>
    <p v-if="error" class="error wide">{{ error }}</p>
  </form>
</template>
