import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  loadProfileDraft,
  profilePublishStatus,
  sanitizeProfileFields,
  saveProfileDraft,
} from '../storage/profileState';
import ExplorerTxLink from './ExplorerTxLink';

const PRIVACY_NOTE = 'Public profile info (name, bio, and calling key) is published on-chain so anyone with your short Pulse ID can add you. Even after 137-day pruning, public chain data may be archived.';

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'P';
  return parts.slice(0, 2).map((part) => part[0].toUpperCase()).join('');
}

export default function MeProfileCard({
  draft,
  published,
  creditEmpty,
  publishing,
  publishNotice,
  onDraftChange,
  onNeedCredit,
  onSaveLocal,
  onSavePublish,
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(() => draft || loadProfileDraft());
  const status = useMemo(
    () => profilePublishStatus({ draft: draft || loadProfileDraft(), published }),
    [draft, published],
  );
  const shown = draft || loadProfileDraft();

  const openEdit = () => {
    setForm(draft || loadProfileDraft());
    setEditing(true);
  };

  const update = (patch) => {
    setForm((current) => ({ ...current, ...patch }));
  };

  const saveLocal = () => {
    const fields = sanitizeProfileFields(form);
    if (!fields) {
      toast.error('Use an emoji avatar. Remote image URLs are not allowed.');
      return;
    }
    const saved = saveProfileDraft(fields, { dirty: true });
    onDraftChange?.(saved);
    onSaveLocal?.(saved);
    setEditing(false);
    toast.success('Profile saved on this device');
  };

  const savePublish = async () => {
    const fields = sanitizeProfileFields(form);
    if (!fields) {
      toast.error('Use an emoji avatar. Remote image URLs are not allowed.');
      return;
    }
    if (creditEmpty) {
      onNeedCredit?.();
      return;
    }
    const saved = saveProfileDraft(fields, { dirty: true });
    onDraftChange?.(saved);
    const ok = await onSavePublish?.(saved);
    if (ok) setEditing(false);
  };

  return (
    <section className="me-card" data-testid="me-profile-card">
      <div className="profile-card-row">
        <div className="profile-avatar" data-testid="profile-avatar" aria-hidden="true">
          {shown.emoji || initials(shown.name)}
        </div>
        <div className="profile-card-copy">
          <h2 className="profile-name" data-testid="profile-display-name">
            {shown.name || 'Your profile'}
          </h2>
          {shown.handle ? <p className="lede" data-testid="profile-handle">{shown.handle}</p> : null}
          {shown.bio ? <p className="lede" data-testid="profile-bio">{shown.bio}</p> : null}
          {published?.txid && (status.kind === 'pending' || status.kind === 'published') ? (
            <ExplorerTxLink
              txid={published.txid}
              className={`status-pill is-${status.kind}`}
              testId="profile-status-pill"
            >
              {status.label}
            </ExplorerTxLink>
          ) : (
            <p
              className={`status-pill is-${status.kind}`}
              data-testid="profile-status-pill"
              data-kind={status.kind}
            >
              {status.label}
            </p>
          )}
        </div>
        <button type="button" className="term-btn amber" data-testid="edit-profile" onClick={openEdit}>
          Edit
        </button>
      </div>
      {publishNotice ? (
        <p className="lede" role="status" data-testid="profile-publish-notice">{publishNotice}</p>
      ) : null}

      {editing && (
        <div className="profile-edit-sheet" data-testid="edit-profile-sheet">
          <h3 className="phone-section" style={{ fontSize: 16 }}>Edit profile</h3>
          <input
            value={form.name}
            onChange={(e) => update({ name: e.target.value })}
            maxLength={40}
            placeholder="Display name"
            aria-label="Display name"
            data-testid="edit-display-name"
          />
          <input
            value={form.handle}
            onChange={(e) => update({ handle: e.target.value })}
            maxLength={24}
            placeholder="Handle (display only)"
            aria-label="Handle"
            data-testid="edit-handle"
          />
          <textarea
            value={form.bio}
            onChange={(e) => update({ bio: e.target.value })}
            maxLength={120}
            placeholder="Short bio"
            aria-label="Short bio"
            data-testid="edit-bio"
          />
          <p className="lede">{(form.bio || '').length}/120</p>
          <input
            value={form.emoji}
            onChange={(e) => update({ emoji: e.target.value })}
            maxLength={8}
            placeholder="Emoji avatar"
            aria-label="Emoji avatar"
            data-testid="edit-emoji"
          />
          <p className="lede" data-testid="profile-privacy-note">{PRIVACY_NOTE}</p>
          <div className="row-actions">
            <button
              type="button"
              className="term-btn amber"
              data-testid="save-and-publish"
              disabled={publishing}
              onClick={savePublish}
            >
              {creditEmpty ? 'Needs Signal credit' : (publishing ? 'Publishing…' : 'Save & Publish')}
            </button>
            <button
              type="button"
              className="term-btn"
              data-testid="save-locally"
              disabled={publishing}
              onClick={saveLocal}
            >
              Save locally
            </button>
            <button type="button" className="term-btn" onClick={() => setEditing(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
