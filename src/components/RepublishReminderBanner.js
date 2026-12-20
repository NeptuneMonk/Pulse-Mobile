import React from 'react';

export default function RepublishReminderBanner({
  reminder,
  busy = false,
  onRepublish,
  onSnooze,
}) {
  if (!reminder?.shouldShowBanner || !reminder.copy) return null;
  const stage = reminder.stage || 'remind';
  return (
    <div
      className={`republish-banner is-${stage}`}
      data-testid="republish-reminder-banner"
      data-stage={stage}
      role="status"
    >
      <p className="republish-banner-copy" data-testid="republish-reminder-copy">
        {reminder.copy.message}
      </p>
      <div className="row-actions">
        <button
          type="button"
          className="term-btn amber"
          data-testid="republish-now"
          disabled={busy}
          onClick={() => onRepublish?.()}
        >
          {reminder.copy.primaryLabel}
        </button>
        {reminder.copy.secondaryLabel ? (
          <button
            type="button"
            className="term-btn"
            data-testid="republish-snooze"
            disabled={busy}
            onClick={() => onSnooze?.()}
          >
            {reminder.copy.secondaryLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}
