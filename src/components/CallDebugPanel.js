import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { clearCallLogs, downloadCallLogs, exportCallLogs, getCallLogs } from '../phone/callDebugLog';

export default function CallDebugPanel() {
  const [text, setText] = useState('');

  useEffect(() => {
    const refresh = () => setText(exportCallLogs());
    refresh();
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, []);

  const copy = async () => {
    const body = text || exportCallLogs();
    try {
      await navigator.clipboard.writeText(body || 'No call log entries.');
      toast.success('Call log copied');
    } catch {
      toast.error('Clipboard unavailable. Use export.');
    }
  };

  return (
    <div className="mt-4 rounded border border-green-900/40 p-3" data-testid="call-debug-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-[10px] font-mono text-green-500">CALL LOG</p>
        <div className="flex gap-2">
          <button type="button" onClick={copy}
            className="min-h-[44px] px-3 rounded border border-green-700/40 text-[10px] font-mono text-green-300">
            COPY
          </button>
          <button type="button" onClick={() => { downloadCallLogs(); toast.success('Call log downloaded'); }}
            className="min-h-[44px] px-3 rounded border border-green-700/40 text-[10px] font-mono text-green-300">
            EXPORT
          </button>
          <button type="button" onClick={() => { clearCallLogs(); setText(''); }}
            className="min-h-[44px] px-3 rounded border border-green-900/40 text-[10px] font-mono text-green-800">
            CLEAR
          </button>
        </div>
      </div>
      <p className="text-[8px] font-mono text-green-800 mb-2">
        {getCallLogs().length} entries. Copy and export include call events and the background monitor, even when no call is on screen. Paste both sections after a real Elektron test.
      </p>
      <pre className="max-h-64 overflow-auto text-[9px] font-mono text-green-700 whitespace-pre-wrap">
        {text || 'No call log entries.'}
      </pre>
    </div>
  );
}
