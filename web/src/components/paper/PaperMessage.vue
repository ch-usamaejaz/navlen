<script setup>
// A short message to send when nobody has answered. It's a template, so change it as you like.
const subject = defineModel('subject', { type: String, required: true });
const text = defineModel('text', { type: String, required: true });
</script>

<template>
  <article class="sheet sheet-message" aria-label="Message">
    <label><span class="sheet-date">Subject</span><input v-model="subject" type="text"></label>
    <hr class="sheet-rule">
    <textarea v-model="text" rows="12" aria-label="Message"></textarea>
  </article>
</template>
