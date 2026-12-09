const STORAGE_KEY = 'pulse_spent_outpoints';
const MAX_ENTRIES = 200;
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

function read(now) {
  try {
    const rows = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return (Array.isArray(rows) ? rows : []).filter((row) => row && row.id && now - row.at < MAX_AGE_MS);
  } catch {
    return [];
  }
}

export function loadSpentOutpoints(now = Date.now()) {
  return new Set(read(now).map((row) => row.id));
}

export function rememberSpentOutpoints(ids, now = Date.now()) {
  const rows = read(now);
  const seen = new Set(rows.map((row) => row.id));
  for (const id of ids || []) {
    if (!id || seen.has(id)) continue;
    rows.push({ id, at: now });
    seen.add(id);
  }
  const kept = rows.slice(-MAX_ENTRIES);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(kept)); } catch { /* ignore */ }
  return new Set(kept.map((row) => row.id));
}
