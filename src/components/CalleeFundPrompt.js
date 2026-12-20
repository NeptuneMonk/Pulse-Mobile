/**
 * Terminal prompt shown before ringing a contact whose signaling address
 * looks too empty to pay for ANSW. CALL ANYWAY covers a slow lookup and any
 * leftover coins still sitting on an older derived change address.
 */
import React, { useMemo, useState } from 'react';
import {
  DEFAULT_FUND_ELEK,
  DEFAULT_FUND_SATS,
  formatElek,
  parseElekToSats,
  validateFundSend,
} from '../phone/calleeFunding';

export default function CalleeFundPrompt({
  contact,
  callType = 'audio',
  contactBalanceSats = 0,
  callerBalanceSats = null,
  onSendAndCall,
  onCallAnyway,
  onCancel,
}) {
  const [customElek, setCustomElek] = useState('');
  const [error, setError] = useState('');
  const [pendingLargeSats, setPendingLargeSats] = useState(null);

  const name = contact?.urn || contact?.name || 'this contact';
  const customTrimmed = customElek.trim();
  const parsedCustom = useMemo(
    () => (customTrimmed ? parseElekToSats(customTrimmed) : null),
    [customTrimmed],
  );

  const attemptSend = (sats) => {
    const largeConfirmed = pendingLargeSats === sats;
    const verdict = validateFundSend({
      sats,
      callerBalanceSats,
      callType,
      largeConfirmed,
    });
    if (!verdict.ok) {
      setError(verdict.error);
      setPendingLargeSats(verdict.needsLargeConfirm ? sats : null);
      return;
    }
    setError('');
    setPendingLargeSats(null);
    onSendAndCall(sats);
  };

  const sendDefault = () => attemptSend(DEFAULT_FUND_SATS);

  const sendCustom = () => {
    const parsed = parseElekToSats(customElek);
    if (!parsed.ok) {
      setError(parsed.error);
      setPendingLargeSats(null);
      return;
    }
    attemptSend(parsed.sats);
  };

  return (
    <div
      className="phone-fund"
      data-testid="callee-fund-prompt"
      role="dialog"
      aria-modal="true"
      aria-labelledby="callee-fund-title"
    >
      <div className="fund-body">
        <p id="callee-fund-title" className="incoming-kicker">LOW CREDIT</p>
        <p className="incoming-name">{name}</p>
        <p className="lede fund-balance" data-testid="callee-fund-balance">
          {formatElek(contactBalanceSats)}
        </p>
        <p className="lede">
          {name} may not have enough Elek to answer this {callType === 'video' ? 'video ' : ''}call.
          You can send a little Elek with the ring so they can reply, call anyway, or cancel.
        </p>
        {callerBalanceSats != null && (
          <p className="lede" data-testid="callee-fund-caller-balance">
            This phone: {formatElek(callerBalanceSats)}
          </p>
        )}
        <label className="fund-label" htmlFor="callee-fund-custom">
          Custom amount (ELEK)
        </label>
        <input
          id="callee-fund-custom"
          data-testid="callee-fund-custom"
          inputMode="decimal"
          autoComplete="off"
          placeholder={DEFAULT_FUND_ELEK}
          value={customElek}
          onChange={(e) => {
            setCustomElek(e.target.value);
            setError('');
            setPendingLargeSats(null);
          }}
          aria-label="Custom amount in ELEK"
        />
        {parsedCustom && !parsedCustom.ok && customTrimmed ? (
          <p className="lede fund-error" role="alert">{parsedCustom.error}</p>
        ) : null}
        {error ? <p className="lede fund-error" role="alert" data-testid="callee-fund-error">{error}</p> : null}
      </div>
      <div className="fund-actions">
        <button
          type="button"
          className="term-btn"
          data-testid="callee-fund-send-default"
          onClick={sendDefault}
        >
          SEND {DEFAULT_FUND_ELEK} ELEK &amp; CALL
        </button>
        <button
          type="button"
          className="term-btn amber"
          data-testid="callee-fund-send-custom"
          onClick={sendCustom}
          disabled={!parsedCustom || !parsedCustom.ok}
        >
          SEND CUSTOM &amp; CALL
        </button>
        <button
          type="button"
          className="term-btn"
          data-testid="callee-fund-call-anyway"
          onClick={onCallAnyway}
        >
          CALL ANYWAY
        </button>
        <button
          type="button"
          className="term-btn danger"
          data-testid="callee-fund-cancel"
          onClick={onCancel}
        >
          CANCEL
        </button>
      </div>
    </div>
  );
}

export function CalleeBalanceCheck({ contact, onCancel }) {
  const name = contact?.urn || contact?.name || 'this contact';
  return (
    <div
      className="phone-fund"
      data-testid="callee-balance-check"
      role="status"
      aria-live="polite"
    >
      <div className="fund-body">
        <p className="incoming-kicker">CHECKING CREDIT</p>
        <p className="incoming-name">{name}</p>
        <p className="lede">Looking up whether they can pay to answer. A slow explorer will not block the call.</p>
      </div>
      <div className="fund-actions">
        <button
          type="button"
          className="term-btn danger"
          data-testid="callee-balance-cancel"
          onClick={onCancel}
        >
          CANCEL
        </button>
      </div>
    </div>
  );
}
