<script setup>
// One underlined part of the filter sentence. The words are drawn; the menu is a native select
// laid over them, so the keyboard and screen readers get the real thing.
import { computed } from 'vue';

const props = defineProps({
  label: { type: String, required: true },
  value: { type: String, required: true },
  /** [value, words in the sentence, words in the menu (when they differ)] */
  options: { type: Array, required: true },
});
const emit = defineEmits(['change']);
const words = computed(() => props.options.find(([v]) => v === props.value)?.[1] ?? props.value);
const inMenu = ([, text, menu]) => menu ?? text.charAt(0).toUpperCase() + text.slice(1);
</script>

<template>
  <span class="part"><span aria-hidden="true">{{ words }}</span><select :value="value" :aria-label="label" @change="emit('change', $event.target.value)"><option v-for="o in options" :key="o[0]" :value="o[0]">{{ inMenu(o) }}</option></select></span>
</template>
