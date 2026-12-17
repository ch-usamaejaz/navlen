<script setup>
// Where the Gemini key goes. It's tried at Google before it's kept in .env.
import { ref } from 'vue';
import { put } from '../api.js';
import { useAppStore } from '../stores/app.js';

defineProps({ line: { type: Boolean, default: false } });
const emit = defineEmits(['saved']);
const app = useAppStore();
const key = ref('');
const error = ref('');
const saving = ref(false);

async function save() {
  saving.value = true;
  error.value = '';
  try {
    const answer = await put('/gemini-key', { key: key.value });
    app.quota = answer.quota;
    app.needsKey = answer.needsKey;
    key.value = '';
    emit('saved');
  } catch (e) { error.value = e.message; } finally { saving.value = false; }
}
</script>

<template>
  <form class="key-form" @submit.prevent="save">
    <label class="field"><span class="sr">Your Gemini key</span><input v-model="key" type="password" autocomplete="off" spellcheck="false" placeholder="Paste the key here" :aria-invalid="!!error || undefined"></label>
    <button type="submit" class="btn" :class="{ line }" :disabled="saving || !key.trim()">{{ saving ? 'Trying it' : 'Save' }}</button>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </form>
</template>
