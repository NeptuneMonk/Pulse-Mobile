import React, { useEffect, useState } from 'react';
import { getBalanceForKey } from '../signaling/addressBalance';
import { describeSignal } from '../phone/signalLevel';

const HEIGHTS = [6, 10, 14];

export default function SignalMeter({ identity }) {
  const [balance, setBalance] = useState(null);
  const [error, setError] = useState('');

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
        if (!cancelled) setError(e.message || 'lookup failed');
      }
    })();
    return () => { cancelled = true; };
  }, [identity.address, identity.changeAddress]);

  const info = describeSignal(balance, error);

  return (
    <div className="signal-meter" role="status" aria-label={info.label} data-testid="signal-meter" data-level={info.level}>
      <span className="signal-bars" aria-hidden="true">
        {HEIGHTS.map((height, index) => (
          <i key={height} className={index < info.bars ? 'on' : ''} style={{ height }} />
        ))}
      </span>
      <span>{info.label}</span>
    </div>
  );
}
