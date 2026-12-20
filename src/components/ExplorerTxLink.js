import React from 'react';
import { explorerTxUrl } from '../config/chain';

export default function ExplorerTxLink({
  txid,
  className = '',
  testId,
  children,
}) {
  const id = String(txid || '').trim();
  if (!id) return children;
  return (
    <a
      className={className}
      href={explorerTxUrl(id)}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
    >
      {children}
    </a>
  );
}
