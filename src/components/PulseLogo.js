import React from 'react';

export default function PulseLogo({ size = 28, title = 'Pulse Mobile', className = '' }) {
  const gradientId = React.useId().replace(/:/g, '');
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={title}
    >
      <defs>
        <linearGradient id={gradientId} x1="6" y1="52" x2="58" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00E5FF" />
          <stop offset="42%" stopColor="#6A00FF" />
          <stop offset="100%" stopColor="#FF3DBD" />
        </linearGradient>
      </defs>
      <rect x="7" y="28" width="5" height="10" rx="2.5" fill="#00E5FF" />
      <rect x="15" y="20" width="5" height="26" rx="2.5" fill="#6A00FF" />
      <rect x="23" y="12" width="5" height="40" rx="2.5" fill="#FF3DBD" />
      <rect x="31" y="22" width="5" height="22" rx="2.5" fill={`url(#${gradientId})`} />
      <path
        d="M40 14h9.2c7.1 0 12.3 4.7 12.3 11.4 0 6.8-5.2 11.5-12.3 11.5H46V50h-6V14zm6 7.2v8.6h3.1c3.4 0 5.6-1.8 5.6-4.3s-2.2-4.3-5.6-4.3H46z"
        fill={`url(#${gradientId})`}
      />
    </svg>
  );
}

export function PulseWordmark({ compact = false }) {
  return (
    <span className={`pulse-wordmark${compact ? ' is-compact' : ''}`}>
      <PulseLogo size={compact ? 26 : 34} />
      <span className="pulse-wordmark-text">
        <span className="pulse-wordmark-name">PULSE</span>
        <span className="pulse-wordmark-sub">MOBILE</span>
      </span>
    </span>
  );
}
