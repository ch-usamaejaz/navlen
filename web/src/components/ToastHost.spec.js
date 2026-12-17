// The toast while dialogs open and close: the browser lets nothing outside the top one be clicked.
import { afterEach, expect, test } from 'vitest';
import { createApp, h, nextTick, reactive } from 'vue';
import { createPinia } from 'pinia';
import ModalDialog from './ModalDialog.vue';
import ToastHost from './ToastHost.vue';

let app;
let host;
afterEach(() => {
  app.unmount();
  host.remove();
});

test('the toast lives in the dialog on top, so its button can be clicked', async () => {
  const open = reactive({ job: false, editor: false });
  const dialog = (name) => h(ModalDialog, { id: name, open: open[name], onClose: () => { open[name] = false; } }, { default: () => name });
  host = document.createElement('div');
  document.body.append(host);
  app = createApp({ render: () => [dialog('job'), dialog('editor'), h(ToastHost)] });
  app.use(createPinia());
  app.mount(host);

  const home = () => document.querySelector('.toast').parentElement;
  const settled = async () => { await nextTick(); await nextTick(); };
  expect(home()).toBe(document.body);
  open.job = true;
  await settled();
  expect(home().id).toBe('job');
  open.editor = true;
  await settled();
  expect(home().id).toBe('editor');
  document.getElementById('editor').close();
  await settled();
  expect(home().id).toBe('job');
  open.job = false;
  await settled();
  expect(home()).toBe(document.body);
});
