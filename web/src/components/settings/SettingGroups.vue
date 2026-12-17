<script setup>
import SettingField from './SettingField.vue';

defineProps({
  settings: { type: Array, required: true },
  groups: { type: Array, required: true },
});
</script>

<template>
  <template v-for="group in groups" :key="group">
    <fieldset v-if="settings.some((s) => s.group === group)" class="set-group">
      <legend>{{ group }}</legend>
      <SettingField v-for="s in settings.filter((x) => x.group === group)" :key="s.key" :setting="s" />
    </fieldset>
  </template>
</template>
