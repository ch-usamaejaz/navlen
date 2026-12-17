<script setup>
// You sent an application, and its block has just moved to Applied. The sign says what happens now and
// where the trip goes on. Keys: N or Space goes on, Z takes it back.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { companyName, longDay } from '../../format.js';
import { usePipelineStore } from '../../stores/pipeline.js';
import { useStreetStore } from '../../stores/street.js';
import { useUiStore } from '../../stores/ui.js';

const pipeline = usePipelineStore();
const street = useStreetStore();
const ui = useUiStore();
const title = ref(null);

const next = computed(() => pipeline.find(street.sent.rest[0]));
const then = computed(() => {
  const { followUpAt } = street.sent;
  if (followUpAt) return `If they haven't answered by ${longDay(followUpAt)}, Navlen reminds you.`;
  return pipeline.gmail ? 'Navlen watches your Gmail, and moves the job when they answer.' : 'Tell Navlen when they answer.';
});

/** The sign goes, so the keyboard goes on from the job's block. */
const toBlock = (id) => setTimeout(() => document.querySelector(`.map .block[data-id="${id}"]`)?.focus({ preventScroll: true }));
function goOn() {
  if (street.sent.rest.length) return street.goOn();
  toBlock(street.sent.id);
  street.sent = null;
}
async function undo() {
  const { id, undo: takeBack } = street.sent;
  street.sent = null;
  try { await takeBack(); } catch (e) { ui.showToast(e.message); }
  toBlock(id);
}

function onKey(e) {
  if (ui.covered() || e.ctrlKey || e.metaKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === ' ' && e.target.closest?.('button, a')) return;
  const action = { n: goOn, ' ': goOn, z: undo }[e.key.toLowerCase()];
  if (!action) return;
  e.preventDefault();
  action();
}
onMounted(() => {
  window.addEventListener('keydown', onKey);
  // The street closes first, and gives the focus back to where you set out.
  setTimeout(() => title.value?.focus({ preventScroll: true }));
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <section class="sent" aria-labelledby="sent-title">
    <h1 id="sent-title" ref="title" tabindex="-1">Sent to {{ street.sent.name }}</h1>
    <p>{{ then }}</p>
    <div class="acts">
      <button type="button" class="btn" @click="goOn">{{ street.sent.rest.length ? `Next: ${companyName(next ?? {})}` : 'Done' }}</button>
      <button type="button" class="btn line" title="You didn't send it after all (Z)" @click="undo">Undo</button>
    </div>
  </section>
</template>
