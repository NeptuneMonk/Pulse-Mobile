/**
 * Local call settings and answering-machine greeting.
 * The Cthulhu app stored these on its backend and greeting audio on IPFS.
 * Pulse Mobile keeps them on this device only. Peers do not read them; the
 * recipient's own client applies them when a RING arrives.
 */
/**
 * A confirmed RING or ANSW is eligible for the testing toggle when
 * now - block_time is within this many seconds. Older confirmed signals
 * are rejected. This is not a timestamp inside the encrypted payload.
 */
export const RECENT_CONFIRMED_SIGNAL_SEC = 150;

const SETTINGS_KEY = 'pulse_call_settings';
const DB_NAME = 'pulse-mobile';
const DB_VERSION = 1;

export const DEFAULT_SETTINGS = {
  accept_calls: true,
  /** Testing switch. Default on so the Stage 2 retry measures late confirmed signals. */
  accept_recent_confirmed: true,
  answering_machine_enabled: false,
  answering_machine_max_seconds: 15,
  /** Classic speaker screening while a caller leaves a voicemail. Default off. */
  answering_machine_live_screening: false,
  status_message: '',
  has_greeting: false,
};

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    return { ...DEFAULT_SETTINGS, ...(raw || {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial) {
  const next = { ...loadSettings(), ...partial };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return next;
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      if (!db.objectStoreNames.contains('voicemails')) {
        db.createObjectStore('voicemails', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveGreeting(blob) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('blobs', 'readwrite');
    tx.objectStore('blobs').put(blob, 'greeting');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return saveSettings({ has_greeting: true });
}

export async function loadGreeting() {
  const db = await openDb();
  const blob = await new Promise((resolve, reject) => {
    const tx = db.transaction('blobs', 'readonly');
    const req = tx.objectStore('blobs').get('greeting');
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return blob || null;
}

export async function clearGreeting() {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('blobs', 'readwrite');
    tx.objectStore('blobs').delete('greeting');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return saveSettings({ has_greeting: false });
}

export { openDb };
