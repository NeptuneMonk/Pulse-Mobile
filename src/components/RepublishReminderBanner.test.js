global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RepublishReminderBanner from './RepublishReminderBanner';
import { computeRepublishReminder } from '../phone/republishReminder';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = 1_700_000_000_000;

function reminderAt(days, extras = {}) {
  return computeRepublishReminder({
    published: {
      txid: 'ab'.repeat(32),
      seq: 1,
      publishedAtMs: NOW - days * DAY_MS,
      publishedBlockHeight: 0,
    },
    backup: extras.backup || null,
    nowMs: NOW,
    snoozeUntilMs: extras.snoozeUntilMs || 0,
    callBusy: !!extras.callBusy,
  });
}

function renderBanner(reminder, handlers = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <RepublishReminderBanner
        reminder={reminder}
        onRepublish={handlers.onRepublish}
        onSnooze={handlers.onSnooze}
      />,
    );
  });
  return {
    host,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

test('ok stage does not render the banner', () => {
  const view = renderBanner(reminderAt(20));
  expect(view.host.querySelector('[data-testid="republish-reminder-banner"]')).toBeNull();
  view.unmount();
});

test('remind stage shows a 5-day snooze', () => {
  const onSnooze = jest.fn();
  const view = renderBanner(reminderAt(100), { onSnooze });
  const banner = view.host.querySelector('[data-testid="republish-reminder-banner"]');
  expect(banner.getAttribute('data-stage')).toBe('remind');
  expect(banner.textContent).toMatch(/Keep your short Pulse ID & contact backup active/);
  expect(banner.textContent).toMatch(/re-publish within \d+ days/);
  expect(banner.textContent).not.toMatch(/block/i);
  expect(view.host.querySelector('[data-testid="republish-now"]').textContent).toBe('Re-publish now');
  expect(view.host.querySelector('[data-testid="republish-snooze"]').textContent).toBe('Remind in 5 days');
  act(() => { view.host.querySelector('[data-testid="republish-snooze"]').click(); });
  expect(onSnooze).toHaveBeenCalledTimes(1);
  view.unmount();
});

test('urgent stage under 5 remaining days caps snooze to Remind tomorrow', () => {
  const view = renderBanner(reminderAt(133));
  const banner = view.host.querySelector('[data-testid="republish-reminder-banner"]');
  expect(banner.getAttribute('data-stage')).toBe('urgent');
  expect(banner.textContent).toMatch(/Action needed/);
  expect(view.host.querySelector('[data-testid="republish-snooze"]').textContent).toBe('Remind tomorrow');
  view.unmount();
});

test('urgent stage with 5 or more days left keeps a 5-day snooze', () => {
  const view = renderBanner(reminderAt(126));
  expect(view.host.querySelector('[data-testid="republish-reminder-banner"]').getAttribute('data-stage')).toBe('urgent');
  expect(view.host.querySelector('[data-testid="republish-snooze"]').textContent).toBe('Snooze 5 days');
  view.unmount();
});

test('critical stage only offers Later today', () => {
  const view = renderBanner(reminderAt(135));
  const banner = view.host.querySelector('[data-testid="republish-reminder-banner"]');
  expect(banner.getAttribute('data-stage')).toBe('critical');
  expect(banner.textContent).toMatch(/Expiring in \d+ days/);
  expect(view.host.querySelector('[data-testid="republish-snooze"]').textContent).toBe('Later today');
  view.unmount();
});

test('expired stage asks to re-publish and has no snooze', () => {
  const view = renderBanner(reminderAt(140));
  const banner = view.host.querySelector('[data-testid="republish-reminder-banner"]');
  expect(banner.getAttribute('data-stage')).toBe('expired');
  expect(banner.textContent).toMatch(/expired/);
  expect(view.host.querySelector('[data-testid="republish-now"]').textContent).toBe('Re-publish');
  expect(view.host.querySelector('[data-testid="republish-snooze"]')).toBeNull();
  view.unmount();
});

test('a snoozed reminder stays hidden', () => {
  const view = renderBanner(reminderAt(100, { snoozeUntilMs: NOW + 1000 }));
  expect(view.host.querySelector('[data-testid="republish-reminder-banner"]')).toBeNull();
  view.unmount();
});
