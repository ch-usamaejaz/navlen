<script setup>
// The toast is a popover, so it lies over everything. While a dialog is open it lives inside that
// dialog: the browser lets nothing outside it be clicked, and Undo has to work.
import { nextTick, onMounted, ref, watch } from 'vue';
import { topDialog } from '../dialogs.js';
import { useStreetStore } from '../stores/street.js';
import { useUiStore } from '../stores/ui.js';

const street = useStreetStore();
const ui = useUiStore();
const el = ref(null);

function raise() {
  const t = el.value;
  if (!t?.showPopover) return;
  // Showing it again puts it on top; moving it to another dialog has hidden it.
  if (t.matches(':popover-open')) t.hidePopover();
  t.showPopover();
}
onMounted(raise);
watch([() => ui.toast.id, topDialog], () => nextTick(raise));

async function act(action) {
  ui.hideToast();
  try {
    await action?.();
  } catch (e) {
    ui.showToast(`That didn't work: ${e.message}`);
  }
}
</script>

<template>
  <Teleport :to="topDialog ?? 'body'">
    <div ref="el" popover="manual" class="toast" @mouseenter="ui.holdToast" @mouseleave="ui.toast.show && ui.startTimer()" :class="{ show: ui.toast.show, 'is-asking': ui.toast.choices.length, 'is-over-bar': street.trip || ui.kitJobId }" role="status" aria-live="polite">
      <span>{{ ui.toast.message }}</span>
      <button v-if="ui.toast.undo" type="button" class="btn small line" :tabindex="ui.toast.show ? 0 : -1" @click="act(ui.toast.undo)">{{ ui.toast.undoLabel }}</button>
      <p v-if="ui.toast.choices.length" class="toast-why"><button v-for="c in ui.toast.choices" :key="c.text" type="button" :tabindex="ui.toast.show ? 0 : -1" @click="act(c.act)">{{ c.text }}</button></p>
    </div>
  </Teleport>
</template>
