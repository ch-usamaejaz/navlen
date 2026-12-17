<script setup>
// A native <dialog> shown as a modal while `open` is true. Esc asks `guard` first: a guard
// that returns true keeps the dialog open (e.g. to warn about unsaved changes).
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { dialogClosed, dialogOpened } from '../dialogs.js';

const props = defineProps({
  open: { type: Boolean, default: false },
  guard: { type: Function, default: null },
  closeOnBackdrop: { type: Boolean, default: false },
});
const emit = defineEmits(['close']);
const el = ref(null);

function sync() {
  const d = el.value;
  if (!d) return;
  if (props.open && !d.open) {
    d.showModal();
    dialogOpened(d);
  } else if (!props.open && d.open) {
    leaveField();
    d.close();
  }
}
/** A field saves when you leave it, so leave it before it goes. */
function leaveField() {
  if (el.value?.contains(document.activeElement)) document.activeElement.blur();
}
watch(() => props.open, sync, { flush: 'post' });
onMounted(sync);
onBeforeUnmount(() => dialogClosed(el.value));

function onClose() {
  dialogClosed(el.value);
  emit('close');
}

function onCancel(e) {
  if (props.guard?.()) e.preventDefault();
  else leaveField();
}
/** The backdrop belongs to the dialog element itself; a click on anything inside has another target. */
function onMousedown(e) {
  if (props.closeOnBackdrop && e.target === el.value) el.value.close();
}
</script>

<template>
  <dialog ref="el" class="dialog" @cancel="onCancel" @close="onClose" @mousedown="onMousedown">
    <slot v-if="open" />
  </dialog>
</template>
