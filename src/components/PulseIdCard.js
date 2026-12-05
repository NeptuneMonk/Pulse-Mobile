import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { APP_NAME } from '../config/brand';
import { encodePulseId, loadPublicCard, savePublicCard } from '../contacts/pulseId';

export default function PulseIdCard({ identity }) {
  const initial = loadPublicCard();
  const [card, setCard] = useState(initial);
  const idText = encodePulseId({
    address: identity.address,
    pkx: identity.pkx,
    pky: identity.pky,
    name: card.name,
    handle: card.handle,
    note: card.note,
    emoji: card.emoji,
    includePublic: card.includePublic,
  });

  const commit = (next) => {
    const saved = savePublicCard(next);
    setCard(saved);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(idText);
      toast.success('Pulse ID copied');
    } catch {
      toast.error('Clipboard unavailable. Select the text below.');
    }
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
            The QR always contains your signaling address and encryption public key. It is not a payment request.
          </p>
          <label className="flex items-start gap-2 text-[10px] font-mono text-amber-200">
            <input type="checkbox" checked={card.includePublic}
              onChange={(e) => commit({ ...card, includePublic: e.target.checked })} />
            <span>PUBLIC. Put the name, handle, note, and emoji on this ID. Anyone who sees the code can read them. Leave this off to share only the key.</span>
          </label>
          <input value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value })}
            onBlur={() => commit(card)} maxLength={40} placeholder="Display name"
            className="w-full bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono text-green-200" />
          <input value={card.handle} onChange={(e) => setCard({ ...card, handle: e.target.value })}
            onBlur={() => commit(card)} maxLength={24} placeholder="Handle"
            className="w-full bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono text-green-200" />
          <input value={card.note} onChange={(e) => setCard({ ...card, note: e.target.value })}
            onBlur={() => commit(card)} maxLength={80} placeholder="Short public note"
            className="w-full bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono text-green-200" />
          <input value={card.emoji} onChange={(e) => setCard({ ...card, emoji: e.target.value })}
            onBlur={() => commit(card)} maxLength={8} placeholder="Emoji, optional"
            className="w-full bg-black/40 border border-green-900/40 rounded px-2 py-2 text-[11px] font-mono text-green-200" />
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
