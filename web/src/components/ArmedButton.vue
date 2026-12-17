<script setup>
// A button that needs a second click within 4 seconds, instead of a confirm() popup.
// `needsConfirm` decides at click time whether the second click is needed (default: always).
import { onBeforeUnmount, ref } from 'vue';
import { useUiStore } from '../stores/ui.js';

const props = defineProps({
  confirmLabel: { type: String, required: true },
  action: { type: Function, required: true },
  needsConfirm: { type: Function, default: () => true },
  disabled: { type: Boolean, default: false },
});
defineOptions({ inheritAttrs: false });
const ui = useUiStore();
const armed = ref(false);
const busy = ref(false);
let timer;

async function click() {
  if (props.needsConfirm() && !armed.value) {
    armed.value = true;
    clearTimeout(timer);
    timer = setTimeout(() => { armed.value = false; }, 4000);
    return;
  }
  armed.value = false;
  clearTimeout(timer);
  busy.value = true;
  try {
    await props.action();
  } catch (e) {
    ui.showToast(e.message);
  } finally {
    busy.value = false;
  }
}
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <button type="button" v-bind="$attrs" :class="{ 'set-armed': armed }" :aria-label="armed ? confirmLabel : $attrs['aria-label']" :disabled="busy || disabled" @click="click">
    <template v-if="armed">{{ confirmLabel }}</template>
    <slot v-else />
  </button>
</template>
