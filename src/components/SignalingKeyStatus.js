import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getBalanceForKey } from '../signaling/addressBalance';
import { explorerAddressUrl, formatLeptons, getChainParams } from '../config/chain';
import { exportWif, importIdentity } from '../storage/keys';
import { signalEstimates } from '../phone/signalLevel';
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
          getBalanceForKey(identity.address),
          identity.changeAddress ? getBalanceForKey(identity.changeAddress) : Promise.resolve({ total: 0 }),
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

  const estimate = signalEstimates();

  return (
    <section className="stack" data-testid="signaling-key">
      <h2 className="phone-section" style={{ fontSize: 16 }}>Signal credit</h2>
      <p className="lede">
        This address pays the Elektron coins that carry a call signal across the Elektron network.
        It is not a wallet. Do not send Bitcoin here. The address uses the same version byte as Bitcoin, but the coins must be Elektron.
      </p>
      <p className="lede">
        Who you call, which direction the call went, and when it happened can be read by anyone watching the network.
        Elektron may drop old history after about {chain.pruneDays} days. That does not erase a copy someone already saved.
      </p>
      <p className="lede">
        While this phone checks for calls, the public explorer sees this address and this device&apos;s network address. The reply is not re-checked.
      </p>
      <p className="lede" data-testid="signaling-address" style={{ wordBreak: 'break-all', color: '#f0c14a' }}>
        {identity.address}
      </p>
      <button type="button" className="term-btn" onClick={() => copy(identity.address, 'Address')}>
        Copy address
      </button>
      <p className="lede">
        {balance == null && !error && 'Checking credit…'}
        {balance != null && (balance > 0 ? formatLeptons(balance) : 'No Elek yet. Fund this address before placing a call.')}
        {error && 'Credit check unavailable.'}
      </p>
      {error ? <p className="lede">{error}</p> : null}
      <p className="lede">
        Estimate only, one input, fee rate 3. A short voice setup is about {formatLeptons(estimate.voice.need)}.
        A longer video setup is about {formatLeptons(estimate.video.need)}.
        Answering spends credit too, about {formatLeptons(estimate.answer.need)}.
        The real check happens when the call is placed. {chain.label}.
      </p>
      <a className="term-btn amber" href={explorerAddressUrl(identity.address)} target="_blank" rel="noreferrer"
        style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', width: 'fit-content' }}>
        Explorer
      </a>
      <details className="term-fold">
        <summary>Key backup</summary>
        <KeyBackup onImported={onImported} />
      </details>
      <details className="term-fold">
        <summary>Unencrypted WIF. Anyone who sees it controls the key and its Elek.</summary>
        <div className="stack">
          <button type="button" onClick={() => copy(exportWif(), 'Signaling key')} className="term-btn amber">
            Copy WIF
          </button>
          <textarea value={importText} onChange={(e) => setImportText(e.target.value)}
            placeholder="Paste a WIF to restore this identity"
            aria-label="Paste a WIF to restore this identity"
          />
          <button type="button" onClick={doImport} disabled={!importText.trim()} className="term-btn">
            Import raw key
          </button>
        </div>
      </details>
    </section>
  );
}
