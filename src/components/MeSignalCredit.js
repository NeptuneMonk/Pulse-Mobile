import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { explorerAddressUrl, formatLeptons } from '../config/chain';
import { loadIdentityBalance } from '../phone/identityBalance';

export default function MeSignalCredit({ identity, openFund = false, onBalance }) {
  const [balance, setBalance] = useState(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(true);
  const [showFund, setShowFund] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (openFund) setShowFund(true);
  }, [openFund]);

  const refresh = useCallback(() => {
    setTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setBalance(null);
    setError('');
    setChecking(true);
    (async () => {
      try {
        const total = await loadIdentityBalance(identity);
        if (!cancelled) {
          setBalance(total);
          onBalance?.(total);
        }
      } catch (e) {
        if (!cancelled) setError(e.message || 'Balance lookup failed');
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => { cancelled = true; };
  }, [identity.address, identity.changeAddress, tick]);

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(identity.address);
      toast.success('Funding address copied');
    } catch {
      toast.error('Clipboard unavailable');
    }
  };

  let status = 'Checking credit…';
  if (!checking && error) status = 'Credit check unavailable.';
  else if (!checking && balance != null && balance > 0) status = formatLeptons(balance);
  else if (!checking && balance != null) status = 'No Elek yet. Fund this address before placing a call.';

  return (
    <section className="me-card" data-testid="me-signal-credit">
      <h2 className="phone-section" style={{ fontSize: 16 }}>Signal credit</h2>
      <p
        className={`me-credit-amount${balance > 0 ? ' is-live' : ''}`}
        data-testid="me-balance"
        data-state={checking ? 'loading' : error ? 'error' : balance > 0 ? 'funded' : 'empty'}
      >
        {status}
      </p>
      {error ? <p className="lede" data-testid="me-balance-error">{error}</p> : null}
      <p className="lede">Elek on this phone pays for call signals. This is not a Bitcoin wallet.</p>
      <div className="row-actions">
        <button type="button" className="term-btn" onClick={refresh} data-testid="me-refresh-balance">
          Refresh
        </button>
        <button
          type="button"
          className="term-btn amber"
          onClick={() => setShowFund((v) => !v)}
          aria-expanded={showFund}
          data-testid="me-top-up"
        >
          {showFund ? 'Hide address' : 'Top up'}
        </button>
      </div>
      {showFund && (
        <div className="stack" data-testid="me-funding-address">
          <p className="lede">Send Elek only to this address. Do not send Bitcoin.</p>
          <p className="lede" style={{ wordBreak: 'break-all', color: '#FF3DBD' }} data-testid="me-address">
            {identity.address}
          </p>
          <div className="row-actions">
            <button type="button" className="term-btn" onClick={copyAddress}>
              Copy address
            </button>
            <a
              className="term-btn amber"
              href={explorerAddressUrl(identity.address)}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
            >
              Explorer
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
