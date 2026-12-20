import React from 'react';
import { LOOKING_UP_COPY } from '../contacts/lookup';

export default function AddContactSheet({
  lookingUp,
  error,
  preview,
  onAdd,
  onClose,
}) {
  if (!lookingUp && !error && !preview) return null;
  return (
    <div className="add-contact-sheet" data-testid="add-contact-sheet" role="dialog" aria-label="Add Contact?">
      <h2 className="phone-section" style={{ fontSize: 16 }}>{error ? 'Could not add contact' : 'Add Contact?'}</h2>
      {lookingUp ? (
        <p className="lede" data-testid="looking-up-profile">{LOOKING_UP_COPY}</p>
      ) : null}
      {error ? (
        <p className="lede" data-testid="add-contact-error">{error}</p>
      ) : null}
      {preview ? (
        <div className="stack" data-testid="resolved-profile-preview">
          <div className="profile-card-row">
            <div className="profile-avatar" aria-hidden="true">{preview.emoji || (preview.name || '?').slice(0, 1).toUpperCase()}</div>
            <div className="profile-card-copy">
              <h3 className="profile-name">{preview.name || 'Pulse ID'}</h3>
              {preview.handle ? <p className="lede">{preview.handle}</p> : null}
              {preview.note || preview.bio ? <p className="lede">{preview.note || preview.bio}</p> : null}
              <p className="lede" style={{ wordBreak: 'break-all' }} data-testid="preview-short-address">
                {preview.address}
              </p>
            </div>
          </div>
          <button type="button" className="term-btn amber" data-testid="confirm-add-contact" onClick={onAdd}>
            Add Contact
          </button>
        </div>
      ) : null}
      <button type="button" className="term-btn" data-testid="close-add-contact" onClick={onClose}>
        Close
      </button>
    </div>
  );
}
