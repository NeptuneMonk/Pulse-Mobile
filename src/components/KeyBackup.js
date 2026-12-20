import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { decryptKeyBackup, downloadKeyBackup, encryptKeyBackup } from '../storage/keyBackup';
import { exportWif, importIdentity } from '../storage/keys';
import QrScanner from './QrScanner';

const RISK = 'Whoever has this backup and its passphrase controls the signaling key and any Elek sent to it. Pulse Mobile cannot reset the passphrase. Nothing is uploaded.';

export default function KeyBackup({ onImported }) {
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [backup, setBackup] = useState('');
  const [restoreText, setRestoreText] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);

  const createBackup = async () => {
    if (passphrase !== confirm) {
      toast.error('Passphrases do not match');
      return;
    }
    setBusy(true);
    try {
      const payload = await encryptKeyBackup(exportWif(), passphrase);
      setBackup(payload);
      toast.success('Backup created on this device');
    } catch (err) {
      toast.error(err.message || 'Could not create the backup');
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    setBusy(true);
    try {
      const wif = await decryptKeyBackup(restoreText, restorePass);
      const next = importIdentity(wif);
      setRestoreText('');
      setRestorePass('');
      setScanning(false);
      onImported(next);
    } catch (err) {
      toast.error(err.message || 'Could not restore that backup');
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const text = await file.text();
    setRestoreText(text.trim());
  };

  return (
    <div className="mt-3 space-y-3" data-testid="key-backup">
      <p className="text-[10px] font-mono text-red-300/90 leading-relaxed">{RISK}</p>
      <div className="space-y-2">
        <p className="text-[10px] font-mono text-amber-300">ENCRYPTED BACKUP</p>
        <input type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)}
          placeholder="Passphrase (8+ characters)" autoComplete="new-password"
          className="w-full bg-black/50 border border-amber-900/40 rounded px-2 py-2 text-[11px] font-mono text-amber-100" />
        <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
          placeholder="Repeat passphrase" autoComplete="new-password"
          className="w-full bg-black/50 border border-amber-900/40 rounded px-2 py-2 text-[11px] font-mono text-amber-100" />
        <button type="button" onClick={createBackup} disabled={busy}
          className="min-h-[44px] px-3 rounded border border-amber-700/50 text-[10px] font-mono text-amber-200 disabled:opacity-40">
          CREATE BACKUP
        </button>
        {backup && (
          <div className="space-y-2">
            <QRCodeSVG value={backup} size={180} bgColor="#0B0B14" fgColor="#FF3DBD" level="L" />
            <p className="text-[8px] font-mono text-amber-700 break-all select-all">{backup}</p>
            <button type="button" onClick={() => downloadKeyBackup(backup)}
              className="min-h-[44px] px-3 rounded border border-amber-700/50 text-[10px] font-mono text-amber-200">
              DOWNLOAD FILE
            </button>
          </div>
        )}
      </div>
      <div className="space-y-2">
        <p className="text-[10px] font-mono text-amber-300">RESTORE ON THIS DEVICE</p>
        <input type="file" accept=".txt,text/plain" onChange={onFile}
          data-testid="advanced-profile-file"
          className="block w-full text-[10px] font-mono text-amber-200" />
        <textarea value={restoreText} onChange={(e) => setRestoreText(e.target.value)}
          placeholder="Or paste a pulse-key backup"
          className="w-full h-16 bg-black/50 border border-amber-900/40 rounded p-2 text-[10px] font-mono text-amber-100" />
        <button type="button" onClick={() => setScanning((v) => !v)}
          className="min-h-[44px] px-3 rounded border border-amber-900/50 text-[10px] font-mono text-amber-400">
          {scanning ? 'CLOSE SCANNER' : 'SCAN BACKUP QR'}
        </button>
        {scanning && (
          <QrScanner onResult={(text) => { setRestoreText(text.trim()); setScanning(false); }} onClose={() => setScanning(false)} />
        )}
        <input type="password" value={restorePass} onChange={(e) => setRestorePass(e.target.value)}
          placeholder="Passphrase" autoComplete="current-password"
          data-testid="advanced-load-passphrase"
          className="w-full bg-black/50 border border-amber-900/40 rounded px-2 py-2 text-[11px] font-mono text-amber-100" />
        <button type="button" onClick={restore} disabled={busy || !restoreText.trim()}
          data-testid="advanced-load-profile-submit"
          className="min-h-[44px] px-3 rounded border border-amber-700/50 text-[10px] font-mono text-amber-200 disabled:opacity-40">
          RESTORE
        </button>
      </div>
    </div>
  );
}
