import {
  addAddressFromHash,
  hashName,
  hasRelayQuery,
  hasStoredWif,
  isStandaloneDisplay,
  shouldShowPhoneApp,
  WIF_STORAGE_KEY,
} from './entryView';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
  };
}

test('a first-time web visitor sees the landing page', () => {
  expect(shouldShowPhoneApp({
    hash: '',
    search: '',
    storage: memoryStorage(),
    standalone: false,
  })).toBe(false);
});

test('a stored signaling WIF opens the phone app', () => {
  expect(shouldShowPhoneApp({
    hash: '',
    search: '',
    storage: memoryStorage({ [WIF_STORAGE_KEY]: 'L1example' }),
    standalone: false,
  })).toBe(true);
});

test('#add=<address> opens the phone app for a first-time visitor', () => {
  expect(shouldShowPhoneApp({
    hash: '#add=1BoatSLRHtKNngkdXEeobR76b53LETtpyT',
    search: '',
    storage: memoryStorage(),
    standalone: false,
  })).toBe(true);
});

test('#app opens the phone app for a first-time visitor', () => {
  expect(shouldShowPhoneApp({
    hash: '#app',
    search: '',
    storage: memoryStorage(),
    standalone: false,
  })).toBe(true);
});

test('?relay=tcp opens the phone app so existing bookmarks stay intact', () => {
  expect(shouldShowPhoneApp({
    hash: '',
    search: '?relay=tcp',
    storage: memoryStorage(),
    standalone: false,
  })).toBe(true);
});

test('standalone PWA display opens the phone app', () => {
  expect(shouldShowPhoneApp({
    hash: '',
    search: '',
    storage: memoryStorage(),
    standalone: true,
  })).toBe(true);
});

test('landing section hashes keep a returning user on the landing page', () => {
  for (const hash of ['#features', '#how-it-works', '#get-started']) {
    expect(shouldShowPhoneApp({
      hash,
      search: '',
      storage: memoryStorage({ [WIF_STORAGE_KEY]: 'L1example' }),
      standalone: false,
    })).toBe(false);
  }
});

test('#about shows the landing page even when a WIF is stored', () => {
  expect(shouldShowPhoneApp({
    hash: '#about',
    search: '',
    storage: memoryStorage({ [WIF_STORAGE_KEY]: 'L1example' }),
    standalone: false,
  })).toBe(false);
});

test('#about wins over standalone display and relay query flags', () => {
  expect(shouldShowPhoneApp({
    hash: '#about',
    search: '?relay=tcp',
    storage: memoryStorage({ [WIF_STORAGE_KEY]: 'L1example' }),
    standalone: true,
  })).toBe(false);
});

test('add hashes expose the short address for the contact sheet', () => {
  expect(addAddressFromHash('#add=1BoatSLRHtKNngkdXEeobR76b53LETtpyT')).toBe('1BoatSLRHtKNngkdXEeobR76b53LETtpyT');
  expect(addAddressFromHash('#app')).toBeNull();
});

test('hash names ignore a leading hash and extra query text', () => {
  expect(hashName('#App')).toBe('app');
  expect(hashName('#about?from=me')).toBe('about');
});

test('relay detection treats any relay query flag as present', () => {
  expect(hasRelayQuery('?relay=tcp')).toBe(true);
  expect(hasRelayQuery('?relay=auto')).toBe(true);
  expect(hasRelayQuery('?foo=1')).toBe(false);
});

test('stored WIF lookup survives missing storage', () => {
  expect(hasStoredWif(null)).toBe(false);
  expect(hasStoredWif(memoryStorage())).toBe(false);
});

test('standalone detection reads display-mode and navigator.standalone', () => {
  expect(isStandaloneDisplay({
    matchMedia: () => ({ matches: true }),
    navigator: {},
  })).toBe(true);
  expect(isStandaloneDisplay({
    matchMedia: () => ({ matches: false }),
    navigator: { standalone: true },
  })).toBe(true);
  expect(isStandaloneDisplay({
    matchMedia: () => ({ matches: false }),
    navigator: {},
  })).toBe(false);
});
