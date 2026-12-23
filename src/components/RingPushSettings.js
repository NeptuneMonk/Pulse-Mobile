import React, { useCallback, useEffect, useState } from 'react';
import { FiBell, FiBellOff } from 'react-icons/fi';
import { toast } from 'sonner';
import {
  beginRingPushPermissionRequest,
  disableRingPush,
  enableRingPush,
  getPushPermission,
  getRingPushState,
  isPushSupported,
  isRingPushEnabled,
  needsIosHomeScreenInstall,
  sendTestRingPush,
} from '../push/ringPush';

export const DENIED_RECOVERY_COPY = 'Notifications are blocked in your browser. Tap the site-settings icon next to pulsemobile.app in the address bar → Permissions → Notifications → Allow, then tap Retry.';

function statusCopy({ iosHint, supported, permission, enabled }) {
  if (iosHint) return 'On iPhone, tap Share, then Add to Home Screen, and open Pulse from that icon.';
  if (!supported) return 'This browser cannot receive background ring notifications.';
  if (permission === 'denied') return 'Permission blocked. Use Retry after you allow notifications.';
  if (enabled) return 'Enabled. This phone can buzz for incoming 547 rings while the browser is closed.';
  return 'Off. Incoming rings only alert you while Pulse Mobile is open.';
}

export default function RingPushSettings({ address }) {
  const [enabled, setEnabled] = useState(() => isRingPushEnabled());
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [permission, setPermission] = useState(() => getPushPermission());
  const [retryTick, setRetryTick] = useState(0);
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

  useEffect(() => {
    const refresh = () => sync();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [sync]);

  const finishEnable = useCallback(async (permissionPromise) => {
    setBusy(true);
    try {
      await enableRingPush(address, { permissionPromise });
      toast.success('Background ring notifications on');
    } catch (err) {
      toast.error(err.message || 'Could not update ring notifications');
    } finally {
      sync();
      setBusy(false);
    }
  }, [address, sync]);

  const toggle = useCallback(() => {
    if (busy) return;
    if (iosHint) {
      toast.error('Add Pulse Mobile to the Home Screen first');
      return;
    }
    if (enabled) {
      setBusy(true);
      disableRingPush()
        .then(() => {
          toast.success('Background ring notifications off');
        })
        .catch((err) => {
          toast.error(err.message || 'Could not update ring notifications');
        })
        .finally(() => {
          sync();
          setBusy(false);
        });
      return;
    }
    // Start the permission prompt in this tap, before any await or state flush.
    const permissionPromise = getPushPermission() === 'default'
      ? beginRingPushPermissionRequest()
      : Promise.resolve(getPushPermission());
    finishEnable(permissionPromise);
  }, [busy, enabled, finishEnable, iosHint, sync]);

  const retryPermission = useCallback(() => {
    if (busy) return;
    const current = getPushPermission();
    setPermission(current);
    if (current === 'denied') {
      setRetryTick((tick) => tick + 1);
      return;
    }
    const permissionPromise = current === 'default'
      ? beginRingPushPermissionRequest()
      : Promise.resolve(current);
    finishEnable(permissionPromise);
  }, [busy, finishEnable]);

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
      {blocked ? (
        <>
          <p className="text-xs font-mono text-amber-400 mt-2" data-testid="ring-push-denied" data-retry={retryTick}>
            {DENIED_RECOVERY_COPY}
          </p>
          <div className="row-actions" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="term-btn"
              onClick={retryPermission}
              disabled={busy || iosHint || !supported || !address}
              data-testid="ring-push-retry"
            >
              Retry
            </button>
          </div>
        </>
      ) : null}
      <p className="text-xs font-mono text-green-200/80 mt-2">
        Enabling sends your public Elektron address to the Pulse push relay so this phone can buzz for incoming 547 rings while the browser is closed. The relay never sees who called or decrypts call data.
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
