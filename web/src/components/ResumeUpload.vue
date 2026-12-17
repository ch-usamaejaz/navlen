<script setup>
// The button that takes a resume as a PDF or Word file. What's read from it opens on the paper.
import { ref } from 'vue';
import { useResumeStore } from '../stores/resume.js';

defineProps({ line: { type: Boolean, default: false }, small: { type: Boolean, default: false } });
const emit = defineEmits(['read']);
const mine = useResumeStore();
const field = ref(null);

async function take(e) {
  const [file] = e.target.files;
  e.target.value = ''; // the same file again counts too
  if (!file) return;
  await mine.read(file);
  if (!mine.error) emit('read');
}
</script>

<template>
  <button type="button" class="btn" :class="{ line, small }" :disabled="mine.reading" @click="field.click()"><slot>{{ mine.reading ? 'Reading it' : 'Upload your resume' }}</slot></button>
  <input ref="field" type="file" hidden accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" aria-label="Your resume as a PDF or Word file" @change="take">
</template>
