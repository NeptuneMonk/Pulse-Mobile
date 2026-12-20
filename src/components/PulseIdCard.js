import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { APP_NAME } from '../config/brand';
import {
  encodePulseId,
  formatPulseAddLink,
  formatPulseColonId,
  loadPublicCard,
} from '../contacts/pulseId';
import { loadLastPublished, loadProfileDraft } from '../storage/profileState';

export default function PulseIdCard({ identity, published }) {
  const card = loadProfileDraft() || loadPublicCard();
  const lastPublished = published === undefined ? loadLastPublished() : published;
  const isPublished = !!(lastPublished && lastPublished.txid);
  const fullId = encodePulseId({
    address: identity.address,
    pkx: identity.pkx,
    pky: identity.pky,
    name: card.name,
    handle: card.handle,
    note: card.bio || card.note,
    emoji: card.emoji,
    includePublic: true,
  });
  const addLink = formatPulseAddLink(identity.address);
  const colonId = formatPulseColonId(identity.address);
  const shareText = isPublished ? addLink : fullId;
  const qrValue = isPublished ? addLink : fullId;

  const copy = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(label);
    } catch {
      toast.error('Clipboard unavailable. Open the raw ID and select it.');
    }
  };

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: `${APP_NAME} ID`, text: shareText, url: isPublished ? addLink : undefined });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    copy(shareText, isPublished ? 'Pulse ID link copied' : 'Pulse ID copied');
  };

  return (
    <div className="stack" data-testid="pulse-id-card">
      <p className="lede">This is how someone calls you. It is not a payment.</p>
      {!isPublished ? (
        <p className="lede" data-testid="publish-to-unlock">
          Publish your profile once to unlock a short, clickable Pulse ID link.
        </p>
      ) : null}
      <div className="qr-plate">
        <QRCodeSVG value={qrValue} size={200} bgColor="#0B0B14" fgColor="#FF3DBD" level="M" />
      </div>
      {isPublished ? (
        <>
          <a
            className="pulse-short-id"
            href={addLink}
            data-testid="short-pulse-id"
          >
            {colonId}
          </a>
          <div className="row-actions">
            <button type="button" onClick={share} className="term-btn" data-testid="share-pulse-id">
              Share
            </button>
            <button
              type="button"
              onClick={() => copy(addLink, 'Pulse ID link copied')}
              className="term-btn amber"
              data-testid="copy-pulse-id"
            >
              Copy link
            </button>
          </div>
          <details className="term-fold" data-testid="show-full-offline-id">
            <summary>Show full offline ID</summary>
            <p className="lede" style={{ wordBreak: 'break-all' }}>{fullId}</p>
          </details>
        </>
      ) : (
        <>
          <div className="row-actions">
            <button type="button" onClick={() => copy(fullId, 'Pulse ID copied')} className="term-btn amber" data-testid="copy-pulse-id">
              Copy ID
            </button>
            <button type="button" onClick={share} className="term-btn" data-testid="share-pulse-id">
              Share
            </button>
          </div>
          <details className="term-fold">
            <summary>Show the raw Pulse ID</summary>
            <p className="lede" style={{ wordBreak: 'break-all' }}>{fullId}</p>
          </details>
        </>
      )}
    </div>
  );
}
