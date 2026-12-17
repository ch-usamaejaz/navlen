<script setup>
// Settings: everything but a prompt saves as soon as it changes; a prompt saves as a new version.
import { computed, provide } from 'vue';
import { useAppStore } from '../stores/app.js';
import { usePipelineStore } from '../stores/pipeline.js';
import { useUiStore } from '../stores/ui.js';
import ModalDialog from './ModalDialog.vue';
import NavIcon from './NavIcon.vue';
import AutomationTab from './settings/AutomationTab.vue';
import BoardsTab from './settings/BoardsTab.vue';
import CompaniesTab from './settings/CompaniesTab.vue';
import GeneralTab from './settings/GeneralTab.vue';
import ProfileTab from './settings/ProfileTab.vue';
import PromptsTab from './settings/PromptsTab.vue';
import RulesTab from './settings/RulesTab.vue';
import SearchesTab from './settings/SearchesTab.vue';

const TABS = [
  { key: 'general', label: 'General', component: GeneralTab },
  { key: 'automation', label: 'Automation', component: AutomationTab },
  { key: 'profile', label: 'Profile', component: ProfileTab },
  { key: 'prompts', label: 'Prompts', component: PromptsTab },
  { key: 'searches', label: 'Searches', component: SearchesTab },
  { key: 'boards', label: 'Company boards', component: BoardsTab },
  { key: 'rules', label: 'Filter rules', component: RulesTab },
  { key: 'companies', label: 'Companies', component: CompaniesTab },
];

const ui = useUiStore();
const app = useAppStore();
const pipeline = usePipelineStore();
const current = computed(() => TABS.find((t) => t.key === ui.settingsTab) ?? TABS[0]);

// A change that affects which jobs the dashboard lists reloads it when the dialog closes.
let listChanged = false;
provide('markListChanged', () => { listChanged = true; });

async function onClosed() {
  ui.settingsTab = null;
  if (app.view !== 'jobs') pipeline.loadAutopilot(); // what the panels say about it
  if (!listChanged) return;
  listChanged = false;
  await Promise.all([app.loadProfile(), app.loadRuns()]);
  await app.loadView();
}
</script>

<template>
  <ModalDialog class="settings-dialog" :open="ui.settingsTab != null" aria-labelledby="settingsTitle" @close="onClosed">
    <div class="settings">
      <nav class="settings-index" aria-labelledby="settingsTitle">
        <h2 id="settingsTitle" class="title" tabindex="-1" autofocus>Settings</h2>
        <button v-for="t in TABS" :key="t.key" type="button" :aria-current="t.key === current.key ? 'page' : undefined" @click="ui.openSettings(t.key)">{{ t.label }}</button>
      </nav>
      <div :key="current.key" class="settings-body">
        <h3 class="title">{{ current.label }}</h3>
        <component :is="current.component" />
      </div>
      <button type="button" class="settings-close" aria-label="Close settings" title="Close (Esc)" @click="ui.settingsTab = null"><NavIcon name="close" /></button>
    </div>
  </ModalDialog>
</template>
