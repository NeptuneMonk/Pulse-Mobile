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
      toast.error('Clipboard unavailable. Open the raw ID and select it.');
    }
  };

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: `${APP_NAME} ID`, text: idText });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    copy();
  };

  return (
    <div className="stack" data-testid="pulse-id-card">
      <p className="lede">This is how someone calls you. It is not a payment.</p>
      <div className="qr-plate">
        <QRCodeSVG value={idText} size={200} bgColor="#050805" fgColor="#f0c14a" level="M" />
      </div>
      <label className="lede" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', minHeight: 48 }}>
        <input type="checkbox" checked={card.includePublic}
          onChange={(e) => commit({ ...card, includePublic: e.target.checked })} />
        <span>Public. Put your name, handle, note, and emoji on this ID. Anyone who sees the code can read them. Leave this off to share only the key.</span>
      </label>
      <input value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value })}
        onBlur={() => commit(card)} maxLength={40} placeholder="Display name" aria-label="Display name" />
      <input value={card.handle} onChange={(e) => setCard({ ...card, handle: e.target.value })}
        onBlur={() => commit(card)} maxLength={24} placeholder="Handle" aria-label="Handle" />
      <input value={card.note} onChange={(e) => setCard({ ...card, note: e.target.value })}
        onBlur={() => commit(card)} maxLength={80} placeholder="Short public note" aria-label="Public note" />
      <input value={card.emoji} onChange={(e) => setCard({ ...card, emoji: e.target.value })}
        onBlur={() => commit(card)} maxLength={8} placeholder="Emoji, optional" aria-label="Emoji" />
      <div className="row-actions">
        <button type="button" onClick={copy} className="term-btn amber" data-testid="copy-pulse-id">
          Copy ID
        </button>
        <button type="button" onClick={share} className="term-btn" data-testid="share-pulse-id">
          Share
        </button>
      </div>
      <details className="term-fold">
        <summary>Show the raw Pulse ID</summary>
        <p className="lede" style={{ wordBreak: 'break-all' }}>{idText}</p>
      </details>
    </div>
  );
}
