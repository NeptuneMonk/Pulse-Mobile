global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CallSettings from './CallSettings';
import { loadSettings, saveSettings } from '../storage/settings';

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

function renderSettings() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(<CallSettings />);
  });
  return {
    host,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  saveSettings({
    accept_calls: false,
    answering_machine_enabled: true,
    answering_machine_live_screening: false,
  });
});

test('voicemail setup shows live screening off and the built-in greeting note', async () => {
  const view = renderSettings();
  await act(async () => {
    await Promise.resolve();
  });

  const toggle = view.host.querySelector('[data-testid="call-toggle-live-screening"]');
  expect(toggle).not.toBeNull();
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
  expect(view.host.textContent).toMatch(/built-in default greeting/i);
  expect(view.host.querySelector('[data-testid="call-default-greeting-note"]')).not.toBeNull();
  view.unmount();
});

test('live screening toggle persists on and off', async () => {
  const view = renderSettings();
  await act(async () => {
    await Promise.resolve();
  });

  const toggle = view.host.querySelector('[data-testid="call-toggle-live-screening"]');
  await act(async () => {
    toggle.click();
  });
  expect(loadSettings().answering_machine_live_screening).toBe(true);
  expect(toggle.getAttribute('aria-pressed')).toBe('true');

  await act(async () => {
    toggle.click();
  });
  expect(loadSettings().answering_machine_live_screening).toBe(false);
  view.unmount();
});
