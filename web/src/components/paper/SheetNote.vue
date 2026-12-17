<script setup>
// What to check about a marked line, right under it. Phones only: elsewhere the list beside the paper has it.
defineProps({
  check: { type: Object, required: true },
  acts: { type: Function, default: () => [] }, // (check) => [{ text, act }]
  busy: { type: Boolean, default: false },
});
</script>

<template>
  <div class="sheet-note">
    <p><b>{{ check.title }}</b> {{ check.text }}</p>
    <p v-if="check.mine"><b>Your own line:</b> {{ check.mine }}</p>
    <p v-if="acts(check).length" class="check-acts"><button v-for="a in acts(check)" :key="a.text" type="button" class="chip" :disabled="busy" @click="a.act">{{ a.text }}</button></p>
  </div>
</template>
