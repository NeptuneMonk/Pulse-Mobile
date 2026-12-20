import React, { useMemo, useState } from 'react';
import MeProfileBackup from './MeProfileBackup';
import {
  contactsBackupStatus,
  loadLastContactsBackup,
  loadLastPublished,
  profilePublishStatus,
} from '../storage/profileState';
import ExplorerTxLink from './ExplorerTxLink';

export default function MeBackupSync({
  contacts,
  draft,
  published,
  backupMeta,
  creditEmpty,
  busy,
  publishPreview,
  restorePreview,
  restoreNotice,
  pruneReminder,
  onNeedCredit,
  onOpenPublish,
  onConfirmPublish,
  onCancelPublish,
  onRestoreFromChain,
  onConfirmRestore,
  onCancelRestore,
  onImported,
}) {
  const profileStatus = useMemo(
    () => profilePublishStatus({ draft, published: published || loadLastPublished() }),
    [draft, published],
  );
  const contactStatus = useMemo(
    () => contactsBackupStatus({ contacts, backup: backupMeta || loadLastContactsBackup() }),
    [contacts, backupMeta],
  );
  const [fileNote] = useState(
    'Saves your private key + contacts to a file on this device (permanent safety net beyond 137-day chain pruning).',
  );

  const startPublish = () => {
    if (creditEmpty) {
      onNeedCredit?.();
      return;
    }
    onOpenPublish?.();
  };

  return (
    <section className="me-card" data-testid="me-backup-sync">
      <h2 className="phone-section" style={{ fontSize: 16 }}>Backup & Sync</h2>

      <div className="backup-row" data-testid="onchain-sync-row">
        <h3 className="backup-row-title">On-chain Sync</h3>
        <p className="lede" data-testid="sync-profile-status">
          Profile · {published?.txid && (profileStatus.kind === 'pending' || profileStatus.kind === 'published') ? (
            <ExplorerTxLink txid={published.txid} className="explorer-status-link" testId="sync-profile-status-link">
              {profileStatus.label}
            </ExplorerTxLink>
          ) : profileStatus.label}
        </p>
        <p className="lede" data-testid="sync-contacts-status">
          Contacts · {(backupMeta || loadLastContactsBackup())?.txid ? (
            <ExplorerTxLink
              txid={(backupMeta || loadLastContactsBackup()).txid}
              className="explorer-status-link"
              testId="sync-contacts-status-link"
            >
              {contactStatus.label}
            </ExplorerTxLink>
          ) : contactStatus.label}
        </p>
        {pruneReminder?.showCountdown ? (
          <div
            className={`prune-countdown is-${pruneReminder.stage}`}
            data-testid="prune-countdown"
            data-stage={pruneReminder.stage}
          >
            <p className="lede" data-testid="prune-countdown-copy">
              {pruneReminder.stage === 'expired'
                ? 'On-chain profile and contact backup expired. Re-publish to restore your short Pulse ID.'
                : `${pruneReminder.remainingDaysLabel} days remaining before network cleanup.`}
            </p>
            <div className="prune-countdown-bar" aria-hidden="true">
              <span style={{ width: `${Math.max(0, Math.min(100, (Number(pruneReminder.remainingDays) / 137) * 100))}%` }} />
            </div>
          </div>
        ) : null}
        <div className="row-actions">
          <button
            type="button"
            className="term-btn amber"
            data-testid="publish-updates"
            disabled={busy}
            onClick={startPublish}
          >
            {creditEmpty ? 'Needs Signal credit' : 'Publish updates'}
          </button>
          <button
            type="button"
            className="term-btn"
            data-testid="restore-from-chain"
            disabled={busy}
            onClick={() => onRestoreFromChain?.()}
          >
            Restore from chain
          </button>
        </div>

        {publishPreview ? (
          <div className="stack" data-testid="publish-preview">
            <p className="lede"><strong>Public</strong> — profile name, bio, emoji, and calling key.</p>
            <p className="lede" data-testid="publish-preview-public">
              {publishPreview.profile
                ? `${publishPreview.profile.name || 'Unnamed'} · ${publishPreview.profile.bio || 'No bio'}`
                : 'Profile already matches the chain.'}
            </p>
            <p className="lede"><strong>Encrypted</strong> — contacts, encrypted to your own key with AES-256-GCM.</p>
            <p className="lede" data-testid="publish-preview-encrypted">
              {publishPreview.contacts
                ? `${publishPreview.contactCount} contacts will be encrypted and published.`
                : 'Contacts already match the last backup.'}
            </p>
            <div className="row-actions">
              <button
                type="button"
                className="term-btn amber"
                data-testid="confirm-publish-updates"
                disabled={busy || (!publishPreview.profile && !publishPreview.contacts)}
                onClick={() => onConfirmPublish?.()}
              >
                Confirm publish
              </button>
              <button type="button" className="term-btn" onClick={() => onCancelPublish?.()}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {restorePreview ? (
          <div className="stack" data-testid="restore-preview">
            {restorePreview.status === 'found' ? (
              <>
                <p className="lede" data-testid="restore-backup-summary">
                  Encrypted backup from {restorePreview.updatedAtMs
                    ? new Date(restorePreview.updatedAtMs).toLocaleString()
                    : 'an unknown time'}
                  {' · '}
                  {restorePreview.contactCount} contacts
                </p>
                {restorePreview.olderThanLocal ? (
                  <p className="lede" data-testid="restore-older-warning">
                    This backup is older than contacts already on this phone. Restore still merges and never drops local contacts.
                  </p>
                ) : null}
                <div className="row-actions">
                  <button
                    type="button"
                    className="term-btn amber"
                    data-testid="confirm-restore-chain"
                    onClick={() => onConfirmRestore?.()}
                  >
                    Merge restored contacts
                  </button>
                  <button type="button" className="term-btn" onClick={() => onCancelRestore?.()}>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <p className="lede" data-testid="restore-missing">
                No active on-chain profile or contacts backup was found for this ID.
              </p>
            )}
          </div>
        ) : null}

        {restoreNotice ? (
          <p className="lede" role="status" data-testid="restore-notice">{restoreNotice}</p>
        ) : null}
      </div>

      <div className="backup-row" data-testid="device-file-backup-row">
        <h3 className="backup-row-title">Device File Backup</h3>
        <p className="lede" data-testid="file-backup-distinction">{fileNote}</p>
        <MeProfileBackup onImported={onImported} />
      </div>
    </section>
  );
}
