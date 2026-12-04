import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { APP_NAME } from '../config/brand';
import { encodePulseId, saveDisplayName } from '../contacts/pulseId';

export default function PulseIdCard({ identity, displayName, onDisplayName }) {
  const [draft, setDraft] = useState(displayName || '');
  const idText = encodePulseId({
    address: identity.address,
    pkx: identity.pkx,
    pky: identity.pky,
    name: displayName,
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(idText);
      toast.success('Pulse ID copied');
    } catch {
      toast.error('Clipboard unavailable. Select the text below.');
    }
  };

  const commitName = () => {
    saveDisplayName(draft.trim());
    onDisplayName(draft.trim());
  };

  return (
    <div className="mb-4 rounded border border-amber-900/40 bg-black/40 p-3" data-testid="pulse-id-card">
      <h2 className="text-[11px] font-mono tracking-widest text-amber-300 mb-2">YOUR {APP_NAME.toUpperCase()} ID</h2>
      <div className="flex flex-col sm:flex-row gap-3 items-start">
        <div className="bg-[#070b07] p-2 rounded border border-amber-900/30">
          <QRCodeSVG value={idText} size={168} bgColor="#070b07" fgColor="#f5b942" level="M" />
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <p className="text-[9px] font-mono text-green-700 leading-relaxed">
            Show this code, or send the text. It is your signaling address and encryption key. It is not a payment request.
          </p>
          <label className="block text-[9px] font-mono text-green-600">
            NAME ON THIS ID
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitName}
              maxLength={40}
              placeholder="Optional"
              className="mt-1 w-full bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono text-green-200"
            />
          </label>
          <button type="button" onClick={copy}
            className="min-h-[44px] px-3 rounded border border-amber-700/50 text-[10px] font-mono text-amber-200"
            data-testid="copy-pulse-id">
            COPY ID
          </button>
          <p className="text-[8px] font-mono text-green-800 break-all select-all">{idText}</p>
        </div>
      </div>
    </div>
  );
}
