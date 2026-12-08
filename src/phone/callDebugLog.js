/**
 * Call Debug Logger — persistent log storage for P2P call troubleshooting.
 * Stores timestamped entries in localStorage so they survive navigation.
 * Viewable from the call debug panel in settings.
 */

const STORAGE_KEY = 'pulse_call_debug_log';
const MAX_ENTRIES = 500;

/**
 * Add a log entry.
 * @param {string} level - 'INFO' | 'WARN' | 'ERROR' | 'TX' | 'RX' | 'ICE' | 'SDP' | 'STAGE'
 * @param {string} message - Human-readable message
 * @param {object} [data] - Optional structured data (will be JSON stringified)
 */
export function callLog(level, message, data = null) {
  try {
    const entries = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    const entry = {
      ts: new Date().toISOString(),
      t: Date.now(),
      level,
      msg: message,
    };
    if (data) entry.data = typeof data === 'string' ? data : JSON.stringify(data);
    entries.push(entry);
    // Trim to max
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch (e) {
    console.warn('callLog write failed:', e);
  }
}

/**
 * Get all log entries.
 * @returns {Array<{ts: string, t: number, level: string, msg: string, data?: string}>}
 */
export function getCallLogs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

/**
 * Clear all log entries.
 */
export function clearCallLogs() {
  localStorage.setItem(STORAGE_KEY, '[]');
}

function formatLogEntry(entry) {
  const time = entry.ts || '';
  const dataStr = entry.data ? ` | ${entry.data}` : '';
  return `[${time}] [${entry.level}] ${entry.msg}${dataStr}`;
}

function isMonitorEntry(entry) {
  return typeof entry?.msg === 'string' && entry.msg.startsWith('MONITOR_');
}

function isIceEntry(entry) {
  const msg = entry?.msg || '';
  return msg.startsWith('ICE_') || msg === 'TURN_RESULT';
}

/**
 * Get logs as a plain-text string for copy-paste.
 * The background monitor section is always present, including when no call
 * has started, so an export from the idle phone is not blank.
 */
export function exportCallLogs() {
  const entries = getCallLogs();
  const callEvents = entries.filter((entry) => !isMonitorEntry(entry) && !isIceEntry(entry));
  const monitor = entries.filter(isMonitorEntry);
  const ice = entries.filter(isIceEntry);
  const callBody = callEvents.length
    ? callEvents.map(formatLogEntry).join('\n')
    : '(no call events yet)';
  const monitorBody = monitor.length
    ? monitor.map(formatLogEntry).join('\n')
    : '(no monitor lines yet)';
  const iceBody = ice.length
    ? ice.map(formatLogEntry).join('\n')
    : '(no ice lines yet)';
  return `=== CALL EVENTS ===\n${callBody}\n\n=== ICE ===\n${iceBody}\n\n=== BACKGROUND MONITOR ===\n${monitorBody}`;
}

/** Named Stage 2–4 event. Does not change call behavior. */
export function stageLog(event, data = null) {
  callLog('STAGE', event, data);
}

export function downloadCallLogs() {
  const text = exportCallLogs() || 'No call log entries.';
  const blob = new Blob([text], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'pulse-mobile-call-log.txt';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
