import React, { useState } from 'react';
import { toast } from 'sonner';
import { decryptKeyBackup, downloadKeyBackup, encryptKeyBackup } from '../storage/keyBackup';
import { exportWif, importIdentity } from '../storage/keys';

const RISK = 'Whoever has this backup and its passphrase controls this profile and any Elek sent to it. Pulse Mobile cannot reset the passphrase. Nothing is uploaded.';

export default function MeProfileBackup({ onImported }) {
  const [mode, setMode] = useState(null);
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [restoreText, setRestoreText] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);

  const resetSave = () => {
    setPassphrase('');
    setConfirm('');
  };

  const resetLoad = () => {
    setRestoreText('');
    setRestorePass('');
    setFileName('');
  };

  const saveBackup = async () => {
    if (passphrase !== confirm) {
      toast.error('Passphrases do not match');
      return;
    }
    setBusy(true);
    try {
      const payload = await encryptKeyBackup(exportWif(), passphrase);
      downloadKeyBackup(payload);
      resetSave();
      setMode(null);
      toast.success('Backup saved on this device');
    } catch (err) {
      toast.error(err.message || 'Could not save the backup');
    } finally {
      setBusy(false);
    }
  };

  const loadProfile = async () => {
    setBusy(true);
    try {
      const wif = await decryptKeyBackup(restoreText, restorePass);
      const next = importIdentity(wif);
      resetLoad();
      setMode(null);
      onImported(next);
    } catch (err) {
      toast.error(err.message || 'Could not load that profile');
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const text = await file.text();
    setRestoreText(text.trim());
    setFileName(file.name || 'profile backup');
  };

  return (
    <section className="me-card" data-testid="me-profile-backup">
      <h2 className="phone-section" style={{ fontSize: 16 }}>Profile backup</h2>
      <p className="lede">
        Save a passphrase-protected backup of this profile, or load one from a file.
        The raw private key stays in Advanced.
      </p>
      <p className="lede">{RISK}</p>
      <div className="row-actions">
        <button
          type="button"
          className="term-btn"
          data-testid="me-save-backup"
          onClick={() => setMode((current) => (current === 'save' ? null : 'save'))}
        >
          {mode === 'save' ? 'Close' : 'Save backup'}
        </button>
        <button
          type="button"
          className="term-btn amber"
          data-testid="me-load-profile"
          onClick={() => setMode((current) => (current === 'load' ? null : 'load'))}
        >
          {mode === 'load' ? 'Close' : 'Load profile from file'}
        </button>
      </div>
      {mode === 'save' && (
        <div className="stack" data-testid="me-save-backup-form">
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Passphrase (8+ characters)"
            autoComplete="new-password"
            aria-label="Backup passphrase"
          />
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repeat passphrase"
            autoComplete="new-password"
            aria-label="Repeat backup passphrase"
          />
          <button type="button" className="term-btn" onClick={saveBackup} disabled={busy} data-testid="me-save-backup-submit">
            Save backup file
          </button>
        </div>
      )}
      {mode === 'load' && (
        <div className="stack" data-testid="me-load-profile-form">
          <label className="lede" htmlFor="me-profile-file">Choose a Pulse Mobile backup file</label>
          <input
            id="me-profile-file"
            type="file"
            accept=".txt,text/plain"
            onChange={onFile}
            data-testid="me-profile-file"
          />
          {fileName ? <p className="lede" data-testid="me-profile-file-name">{fileName}</p> : null}
          <input
            type="password"
            value={restorePass}
            onChange={(e) => setRestorePass(e.target.value)}
            placeholder="Passphrase"
            autoComplete="current-password"
            aria-label="Backup passphrase to load profile"
            data-testid="me-load-passphrase"
          />
          <button
            type="button"
            className="term-btn amber"
            onClick={loadProfile}
            disabled={busy || !restoreText.trim()}
            data-testid="me-load-profile-submit"
          >
            Load profile
          </button>
        </div>
      )}
    </section>
  );
}
