<script setup>
// The whole flow as a route: one stop for each district of the map, with whose turn it is there.
import { computed } from 'vue';
import { howItWorks } from '../flow.js';
import { stageLabel } from '../format.js';
import { useAppStore } from '../stores/app.js';
import { usePipelineStore } from '../stores/pipeline.js';
import { useUiStore } from '../stores/ui.js';
import ModalDialog from './ModalDialog.vue';
import NavIcon from './NavIcon.vue';

const app = useAppStore();
const pipeline = usePipelineStore();
const ui = useUiStore();
const stops = computed(() => howItWorks({ gmail: pipeline.gmail, daily: pipeline.daily, free: !!app.quota, visa: app.needsVisa }));
</script>

<template>
  <ModalDialog class="how" :open="ui.howOpen" close-on-backdrop aria-labelledby="how-title" @close="ui.howOpen = false">
    <header>
      <h2 id="how-title" class="title" tabindex="-1" autofocus>Navlen reads and writes, you check and send</h2>
      <button type="button" aria-label="Close" title="Close (Esc)" @click="ui.howOpen = false"><NavIcon name="close" /></button>
    </header>
    <ol>
      <li v-for="(s, i) in stops" :key="s.key" :class="{ 'is-off-route': !s.who }">
        <span class="stop-n num" aria-hidden="true"><template v-if="s.who">{{ i + 1 }}</template></span>
        <div><h3>{{ stageLabel(s.key) }}</h3><p><b v-if="s.who">{{ s.who }}.</b> {{ s.text }}</p></div>
      </li>
    </ol>
  </ModalDialog>
</template>
