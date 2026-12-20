global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { WIF_STORAGE_KEY } from './routing/entryView';

jest.mock('./pages/PulseApp', () => function MockPulseApp() {
  return <div data-testid="phone-app">phone</div>;
});

jest.mock('./pages/LandingPage', () => function MockLanding() {
  return <div data-testid="landing-page">landing</div>;
});

function setLocation({ hash = '', search = '' } = {}) {
  window.history.replaceState({}, '', `/${search}${hash}`);
}

function renderApp() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(<App />);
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
  window.localStorage.clear();
  setLocation();
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
  Object.defineProperty(window.navigator, 'standalone', {
    configurable: true,
    value: false,
  });
});

test('first-time visitor sees the landing page', () => {
  const view = renderApp();
  expect(view.host.querySelector('[data-testid="landing-page"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="phone-app"]')).toBeNull();
  view.unmount();
});

test('stored WIF opens the phone app', () => {
  window.localStorage.setItem(WIF_STORAGE_KEY, 'L1example');
  const view = renderApp();
  expect(view.host.querySelector('[data-testid="phone-app"]')).not.toBeNull();
  view.unmount();
});

test('#add=<address> opens the phone app so the add-contact sheet can run', () => {
  setLocation({ hash: '#add=1BoatSLRHtKNngkdXEeobR76b53LETtpyT' });
  const view = renderApp();
  expect(view.host.querySelector('[data-testid="phone-app"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="landing-page"]')).toBeNull();
  view.unmount();
});

test('#app opens the phone app', () => {
  setLocation({ hash: '#app' });
  const view = renderApp();
  expect(view.host.querySelector('[data-testid="phone-app"]')).not.toBeNull();
  view.unmount();
});

test('?relay=tcp opens the phone app', () => {
  setLocation({ search: '?relay=tcp' });
  const view = renderApp();
  expect(view.host.querySelector('[data-testid="phone-app"]')).not.toBeNull();
  view.unmount();
});

test('standalone PWA opens the phone app', () => {
  window.matchMedia = (query) => ({
    matches: query === '(display-mode: standalone)',
    media: query,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
  const view = renderApp();
  expect(view.host.querySelector('[data-testid="phone-app"]')).not.toBeNull();
  view.unmount();
});

test('#about shows the landing page for a returning user', () => {
  window.localStorage.setItem(WIF_STORAGE_KEY, 'L1example');
  setLocation({ hash: '#about' });
  const view = renderApp();
  expect(view.host.querySelector('[data-testid="landing-page"]')).not.toBeNull();
  view.unmount();
});
