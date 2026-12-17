import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// Where the API listens. The dashboard reaches it through the /api proxy; the bookmarklet, which
// runs on employers' pages, calls it directly. API_PORT points a second dashboard at another
// server (npm run demo uses 3002).
const API = `http://127.0.0.1:${process.env.API_PORT || 3001}`;

export default defineConfig({
  root: 'web',
  plugins: [vue()],
  define: {
    __NAVLEN_API__: JSON.stringify(API),
  },
  server: {
    port: 5173,
    // Elsewhere "localhost" can be an IPv6 address that the browser or npm start doesn't try.
    host: process.platform === 'win32' ? undefined : '127.0.0.1',
    proxy: {
      '/api': API,
    },
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  // Component and store tests (npm run test:web); the API's tests use node:test.
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.spec.js'],
  },
});
