import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
    clear: () => { data.clear(); },
  };
}

beforeEach(() => {
  global.localStorage = memoryStorage();
});

test('live screening defaults off so voicemail stays silent', () => {
  expect(DEFAULT_SETTINGS.answering_machine_live_screening).toBe(false);
  expect(loadSettings().answering_machine_live_screening).toBe(false);
});

test('live screening persists after it is turned on and off', () => {
  saveSettings({ answering_machine_live_screening: true });
  expect(loadSettings().answering_machine_live_screening).toBe(true);
  saveSettings({ answering_machine_live_screening: false });
  expect(loadSettings().answering_machine_live_screening).toBe(false);
});

test('older stored settings without live screening still load as off', () => {
  localStorage.setItem('pulse_call_settings', JSON.stringify({
    accept_calls: false,
    answering_machine_enabled: true,
  }));
  const loaded = loadSettings();
  expect(loaded.answering_machine_enabled).toBe(true);
  expect(loaded.answering_machine_live_screening).toBe(false);
});
