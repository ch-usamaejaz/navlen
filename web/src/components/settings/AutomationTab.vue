<script setup>
// The daily run, the autopilot, the digest email and follow-up reminders.
import { onMounted, ref } from 'vue';
import { api, post } from '../../api.js';
import ArmedButton from '../ArmedButton.vue';
import SettingGroups from './SettingGroups.vue';

const settings = ref(null);
const status = ref(null);
const error = ref('');
const mailResult = ref('');

onMounted(async () => {
  try {
    [settings.value, status.value] = await Promise.all([api('/settings'), api('/schedule')]);
  } catch (e) { error.value = e.message; }
});

async function checkMail() {
  mailResult.value = 'Checking…';
  try {
    const r = await api('/digest/check');
    mailResult.value = r.ok ? `Logged in to Gmail as ${r.from}; the digest goes to ${r.to}.` : `Gmail login failed: ${r.error}`;
  } catch (e) { mailResult.value = e.message; }
}

async function sendDigest() {
  mailResult.value = 'Sending…';
  const r = await post('/digest/send', {});
  mailResult.value = `Sent "${r.subject}" to ${r.to}.`;
}
</script>

<template>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!settings" class="quiet">Loading…</p>
  <template v-else>
    <p class="set-intro">Navlen finds and scores jobs, writes applications for the best ones and moves them along when
      replies arrive. It never sends an application: that stays with you.</p>
    <div class="set-status">
      <template v-if="status.task.installed">
        <p><strong>The {{ status.taskName }} task is installed.</strong>
          It wakes every hour, starts the run once {{ status.time }} has passed{{ status.enabled ? '' : ' (but the daily run is switched off below)' }},
          and checks Gmail for replies if that's on.</p>
        <p>Next check: {{ status.task.nextCheck || 'unknown' }}.
          Last check: {{ status.task.lastCheck ? `${status.task.lastCheck}${status.task.lastResult ? `, ${status.task.lastResult}` : ''}` : 'never' }}.</p>
      </template>
      <p v-else><strong>The scheduled task isn't installed{{ status.task.note ? ` (${status.task.note})` : '' }}.</strong>
        In the project folder, run <code>npm run schedule:install</code>. To remove it later, <code>npm run schedule:uninstall</code>.</p>
    </div>
    <SettingGroups :settings="settings" :groups="['Schedule', 'Autopilot', 'Follow-ups', 'Digest']" />
    <fieldset class="set-group"><legend class="sr">Check the digest</legend>
      <div class="set-actions">
        <a class="btn small line" href="/api/digest/preview" target="_blank" rel="noopener">Preview the latest digest</a>
        <button type="button" class="btn small line" @click="checkMail">Check Gmail login</button>
        <ArmedButton class="btn small line" confirm-label="Click again to send it" :action="sendDigest">Send the latest digest now</ArmedButton>
      </div>
      <p v-if="mailResult" class="set-help" role="status">{{ mailResult }}</p>
    </fieldset>
    <fieldset class="set-group"><legend>Scheduler log</legend>
      <pre class="set-log" tabindex="0" role="group" aria-label="Scheduler log">{{ status.log.length ? status.log.join('\n') : 'No scheduled checks yet.' }}</pre>
    </fieldset>
  </template>
</template>
