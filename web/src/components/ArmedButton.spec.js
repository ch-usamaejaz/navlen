import { afterEach, describe, expect, test, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import { createPinia } from 'pinia';
import ArmedButton from './ArmedButton.vue';

// Mounted with Vue itself: the button, a click that waits for the re-render, and its text.
const mounted = [];
function make(props) {
  const host = document.createElement('div');
  document.body.append(host);
  const app = createApp({
    render: () => h(ArmedButton, { confirmLabel: 'Delete?', ...props }, { default: () => 'Delete' }),
  });
  app.use(createPinia());
  app.mount(host);
  mounted.push({ app, host });
  const button = host.querySelector('button');
  return {
    button,
    click: async () => {
      button.click();
      await nextTick();
    },
    text: () => button.textContent.trim(),
  };
}

afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount();
    host.remove();
  }
});

describe('ArmedButton', () => {
  test('the first click arms it, the second runs the action', async () => {
    const action = vi.fn();
    const b = make({ action });
    await b.click();
    expect(action).not.toHaveBeenCalled();
    expect(b.text()).toBe('Delete?');
    expect(b.button.classList.contains('set-armed')).toBe(true);
    await b.click();
    expect(action).toHaveBeenCalledOnce();
    expect(b.text()).toBe('Delete');
  });

  test('a screen reader hears the question too', async () => {
    const b = make({ action: vi.fn(), 'aria-label': 'Delete this search' });
    expect(b.button.getAttribute('aria-label')).toBe('Delete this search');
    await b.click();
    expect(b.button.getAttribute('aria-label')).toBe('Delete?');
  });

  test('it disarms after 4 seconds', async () => {
    vi.useFakeTimers();
    const action = vi.fn();
    const b = make({ action });
    await b.click();
    vi.advanceTimersByTime(4000);
    await nextTick();
    expect(b.text()).toBe('Delete');
    await b.click();
    expect(action).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  test('without a need to confirm, one click runs it', async () => {
    const action = vi.fn();
    const b = make({ action, needsConfirm: () => false });
    await b.click();
    expect(action).toHaveBeenCalledOnce();
  });
});
