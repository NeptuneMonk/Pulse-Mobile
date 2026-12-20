global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import PhoneDialer from './PhoneDialer';

const CONTACTS = [
  { address: '1AdaExample', urn: 'Ada', hasKeys: true, pkx: 'aa', pky: 'bb' },
];

function renderDialer() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <PhoneDialer
        isOpen
        embedded
        contacts={CONTACTS}
        onClose={() => {}}
        onCall={() => {}}
        onSendVoicemail={() => {}}
      />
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

test('dial search is not focused when the contact picker opens', async () => {
  const view = renderDialer();
  const input = view.host.querySelector('[data-testid="phone-search-input"]');
  expect(input).not.toBeNull();
  expect(document.activeElement).not.toBe(input);

  // The old dialer focused search 200ms after open; wait past that delay.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 250));
  });

  expect(document.activeElement).not.toBe(input);
  view.unmount();
});

test('dial search focuses when the user taps the field', async () => {
  const view = renderDialer();
  const input = view.host.querySelector('[data-testid="phone-search-input"]');
  expect(input).not.toBeNull();

  await act(async () => {
    input.focus();
  });

  expect(document.activeElement).toBe(input);
  view.unmount();
});
