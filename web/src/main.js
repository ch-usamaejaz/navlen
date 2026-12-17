import { createApp } from 'vue';
import { createPinia } from 'pinia';
// The typeface ships with the app, so nothing is fetched from a font service (docs/design.md).
import '@fontsource-variable/sofia-sans';
import '@fontsource-variable/sofia-sans-semi-condensed';
import App from './App.vue';
import './styles/index.css';

createApp(App).use(createPinia()).mount('#app');
