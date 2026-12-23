import React, { useCallback, useEffect, useState } from 'react';
import { FiBell, FiBellOff } from 'react-icons/fi';
import { toast } from 'sonner';
import {
  disableRingPush,
  enableRingPush,
  getPushPermission,
  getRingPushState,
  isPushSupported,
  isRingPushEnabled,
  needsIosHomeScreenInstall,
  sendTestRingPush,
} from '../push/ringPush';

function statusCopy({ iosHint, supported, permission, enabled }) {
  if (iosHint) return 'On iPhone, tap Share, then Add to Home Screen, and open Pulse from that icon.';
  if (!supported) return 'This browser cannot receive background ring notifications.';
  if (permission === 'denied') return 'Permission blocked. Allow notifications in the browser settings to enable this.';
  if (enabled) return 'Enabled. This phone can buzz for incoming 547 rings while the browser is closed.';
  return 'Off. Incoming rings only alert you while Pulse Mobile is open.';
}

export default function RingPushSettings({ address }) {
  const [enabled, setEnabled] = useState(() => isRingPushEnabled());
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [permission, setPermission] = useState(() => getPushPermission());
  const iosHint = needsIosHomeScreenInstall();
  const supported = isPushSupported();
  const blocked = permission === 'denied';

  const sync = useCallback(() => {
    setEnabled(isRingPushEnabled());
    setPermission(getPushPermission());
  }, []);

  useEffect(() => {
    sync();
  }, [sync, address]);

  const toggle = useCallback(async () => {
    if (busy) return;
    if (iosHint) {
      toast.error('Add Pulse Mobile to the Home Screen first');
      return;
    }
    setBusy(true);
    try {
      if (enabled) {
        await disableRingPush();
        toast.success('Background ring notifications off');
      } else {
        await enableRingPush(address);
        toast.success('Background ring notifications on');
      }
    } catch (err) {
      toast.error(err.message || 'Could not update ring notifications');
    } finally {
      sync();
      setBusy(false);
    }
  }, [address, busy, enabled, iosHint, sync]);

  const sendTest = useCallback(async () => {
    if (testing) return;
    setTesting(true);
    try {
      await sendTestRingPush();
      toast.success('Test alert sent');
    } catch (err) {
      toast.error(err.message || 'Could not send a test alert');
    } finally {
      setTesting(false);
    }
  }, [testing]);

  const stateLabel = blocked ? 'Permission Blocked' : enabled ? 'Enabled' : 'Off';
  const stored = getRingPushState();
  const addressDrift = enabled && stored.address && address && stored.address !== address;

  return (
    <div className="p-3 rounded-lg border border-green-900/20 bg-black/20" data-testid="ring-push-settings">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {enabled && !blocked
            ? <FiBell size={14} className="text-green-500" />
            : <FiBellOff size={14} className={blocked ? 'text-red-500' : 'text-green-700/40'} />}
          <div>
            <p className="text-sm font-mono text-green-400">BACKGROUND RING NOTIFICATIONS</p>
            <p className="text-xs font-mono text-green-200/80" data-testid="ring-push-status">
              {stateLabel}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={toggle}
          disabled={busy || (!enabled && (blocked || iosHint || !supported || !address))}
          aria-pressed={enabled}
          className={`w-12 h-6 shrink-0 rounded-full transition-all relative ${
            enabled && !blocked ? 'bg-green-800/60' : blocked ? 'bg-red-900/40' : 'bg-green-950/40'
          }`}
          data-testid="ring-push-toggle"
        >
          <div className={`absolute top-0.5 w-5 h-5 rounded-full transition-all ${
            enabled && !blocked ? 'left-6 bg-green-400' : blocked ? 'left-0.5 bg-red-500' : 'left-0.5 bg-green-700/50'
          }`} />
        </button>
      </div>
      <p className="text-xs font-mono text-green-200/80 mt-2">
        Enabling sends your public Elektron address to the Pulse push relay
        (pulse-ring-push.nbobby79.workers.dev) so this phone can buzz for incoming 547 rings
        while the browser is closed. The relay never sees who called or decrypts call data.
      </p>
      <p className="text-xs font-mono text-green-200/70 mt-2" data-testid="ring-push-hint">
        {statusCopy({ iosHint, supported, permission, enabled })}
      </p>
      {iosHint ? (
        <p className="text-xs font-mono text-amber-400 mt-2" data-testid="ring-push-ios-hint">
          iPhone Safari needs Add to Home Screen before Web Push can run.
        </p>
      ) : null}
      {enabled && !blocked ? (
        <div className="row-actions" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="term-btn"
            onClick={sendTest}
            disabled={testing}
            data-testid="ring-push-test"
          >
            {testing ? 'Sending…' : 'Send Test Alert'}
          </button>
        </div>
      ) : null}
      {addressDrift ? (
        <p className="text-xs font-mono text-amber-400 mt-2">
          This phone will refresh the relay with the current signaling address.
        </p>
      ) : null}
    </div>
  );
}
