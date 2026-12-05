import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getBalance } from '../signaling/chainExplorer';
import { explorerAddressUrl, formatLeptons, getChainParams } from '../config/chain';
import { exportWif, importIdentity } from '../storage/keys';
import KeyBackup from './KeyBackup';

export default function SignalingKeyStatus({ identity, onImported }) {
  const [balance, setBalance] = useState(null);
  const [error, setError] = useState('');
  const [importText, setImportText] = useState('');
  const chain = getChainParams();

  useEffect(() => {
    let cancelled = false;
    setBalance(null);
    setError('');
    (async () => {
      try {
        const [main, change] = await Promise.all([
          getBalance(identity.address),
          identity.changeAddress ? getBalance(identity.changeAddress) : Promise.resolve({ total: 0 }),
        ]);
        if (!cancelled) setBalance((main.total || 0) + (change.total || 0));
      } catch (e) {
        if (!cancelled) setError(e.message || 'Balance lookup failed');
      }
    })();
    return () => { cancelled = true; };
  }, [identity.address, identity.changeAddress]);

  const copy = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error('Clipboard unavailable');
    }
  };

  const doImport = () => {
    try {
      const next = importIdentity(importText);
      setImportText('');
      onImported(next);
      toast.success('Signaling key imported');
    } catch (e) {
      toast.error(e.message || 'Could not import that key');
    }
  };

  return (
    <section className="rounded-lg border border-amber-900/40 bg-black/40 p-4" data-testid="signaling-key">
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <h2 className="text-[11px] font-mono tracking-[0.18em] text-amber-300">SIGNALING KEY</h2>
        <span className="text-[9px] font-mono text-amber-700">{chain.label}</span>
      </div>
      <p className="text-[10px] font-mono text-amber-100/70 leading-relaxed mb-3">
        This address pays the lepton fee that carries a call signal across the Elektron mempool.
        It is not a wallet. Do not send Bitcoin here — the address uses the same version byte as Bitcoin, but the coins must be Elektron.
      </p>
      <button type="button" onClick={() => copy(identity.address, 'Address')}
        className="block w-full text-left font-mono text-[11px] text-amber-200 break-all hover:text-amber-100"
        data-testid="signaling-address">
        {identity.address}
      </button>
      <div className="mt-2 flex items-center justify-between gap-2 text-[10px] font-mono">
        <span className="text-amber-500/80">
          {balance == null && !error && 'Checking fee balance…'}
          {balance != null && (balance > 0 ? formatLeptons(balance) : 'No Elek yet — fund this address')}
          {error && 'Balance unavailable'}
        </span>
        <a className="text-amber-400 underline" href={explorerAddressUrl(identity.address)} target="_blank" rel="noreferrer">
          Explorer
        </a>
      </div>
      {error && <p className="mt-1 text-[9px] font-mono text-red-400/80">{error}</p>}

      <KeyBackup onImported={onImported} />
      <details className="mt-3">
        <summary className="text-[9px] font-mono text-amber-700 cursor-pointer min-h-[44px] flex items-center">
          Unencrypted WIF. Anyone who sees it controls the key and its Elek.
        </summary>
        <div className="mt-2 space-y-2">
          <button type="button" onClick={() => copy(exportWif(), 'Signaling key')}
            className="min-h-[44px] text-[9px] font-mono text-amber-300 underline">
            Copy WIF
          </button>
          <textarea value={importText} onChange={(e) => setImportText(e.target.value)}
            placeholder="Paste a WIF to restore this identity"
            className="w-full h-16 bg-black/50 border border-amber-900/40 rounded p-2 text-[10px] font-mono text-amber-100"
          />
          <button type="button" onClick={doImport} disabled={!importText.trim()}
            className="min-h-[44px] px-3 rounded border border-amber-700/50 text-[10px] font-mono text-amber-200 disabled:opacity-40">
            IMPORT RAW KEY
          </button>
        </div>
      </details>
    </section>
  );
}
