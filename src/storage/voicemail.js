import { openDb } from './settings';

export async function addVoicemail({ fromAddress, fromName, blob, direction = 'in' }) {
  const record = {
    id: `vm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    fromAddress: fromAddress || '',
    fromName: fromName || '',
    direction,
    createdAt: Date.now(),
    blob,
  };
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('voicemails', 'readwrite');
    tx.objectStore('voicemails').put(record);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return record;
}

export async function listVoicemails() {
  const db = await openDb();
  const rows = await new Promise((resolve, reject) => {
    const tx = db.transaction('voicemails', 'readonly');
    const req = tx.objectStore('voicemails').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteVoicemail(id) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('voicemails', 'readwrite');
    tx.objectStore('voicemails').delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
