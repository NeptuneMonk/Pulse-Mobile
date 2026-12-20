/**
 * Elektron Net chain parameters and public API endpoints.
 *
 * Verified against:
 *   - https://elektron-net.org (Bech32m be1, 60s blocks, 137-day prune)
 *   - https://github.com/kutlusoy/elektron-net src/kernel/chainparams.cpp
 *   - https://github.com/kutlusoy/elektron-net/blob/main/doc-elektron/BITCOIN_CORE_DIFF.md
 *   - https://mempool.elektron-net.org (public mempool.space fork, CORS *)
 *
 * Elektron is a minimal Bitcoin Core fork. P2PKH version bytes match Bitcoin
 * mainnet (0 / 5 / WIF 128), so a signaling address looks like a Bitcoin
 * address. It is NOT a Bitcoin address. Fund it on Elektron only.
 *
 * The P2FK signed-message prefix stays "Bitcoin Signed Message". That prefix
 * is the application-layer format inside the encrypted payload. Elektron
 * consensus does not check it, and changing it would change signaling.
 */

const MAINNET = {
  id: 'elektron',
  label: 'Elektron',
  messagePrefix: '\x18Bitcoin Signed Message:\n',
  bech32: 'be',
  bip32: { public: 0x0488b21e, private: 0x0488ade4 },
  pubKeyHash: 0x00,
  scriptHash: 0x05,
  wif: 0x80,
  p2fkVersionByte: 0,
  magic: 'e1ec7a6e',
  p2pPort: 8333,
  rpcPort: 8332,
  unit: 'Elek',
  atom: 'lep',
  atomsPerUnit: 100000000,
  pruneBlocks: 197280,
  pruneDays: 137,
  blockSeconds: 60,
  seeds: ['seed.elektron-net.org', 'seeder.eleknet.org'],
};

// Present so a self-hosted testnet explorer can be selected with
// REACT_APP_ELEKTRON_NETWORK=testnet. There is no public testnet API.
const TESTNET = {
  id: 'elektron-testnet',
  label: 'Elektron testnet',
  messagePrefix: '\x18Bitcoin Signed Message:\n',
  bech32: 'tb',
  bip32: { public: 0x043587cf, private: 0x04358394 },
  pubKeyHash: 0x6f,
  scriptHash: 0xc4,
  wif: 0xef,
  p2fkVersionByte: 111,
  magic: '0b110907',
  p2pPort: 18333,
  rpcPort: 18332,
  unit: 'Elek',
  atom: 'lep',
  atomsPerUnit: 100000000,
  pruneBlocks: 197280,
  pruneDays: 137,
  blockSeconds: 60,
  seeds: [],
};

const DEFAULT_API = 'https://mempool.elektron-net.org/api';

export function getChainId() {
  const raw = (process.env.REACT_APP_ELEKTRON_NETWORK || 'mainnet').toLowerCase();
  return raw === 'testnet' ? 'testnet' : 'mainnet';
}

export function getChainParams() {
  return getChainId() === 'testnet' ? TESTNET : MAINNET;
}

/** bitcoinjs-lib network object for the active Elektron chain. */
export function getBitcoinjsNetwork() {
  const p = getChainParams();
  return {
    messagePrefix: p.messagePrefix,
    bech32: p.bech32,
    bip32: { ...p.bip32 },
    pubKeyHash: p.pubKeyHash,
    scriptHash: p.scriptHash,
    wif: p.wif,
  };
}

export function getP2fkVersionByte() {
  return getChainParams().p2fkVersionByte;
}

/**
 * REST base, no trailing slash.
 * Default: https://mempool.elektron-net.org/api
 * Override: REACT_APP_MEMPOOL_API
 */
export function getMempoolApiBase() {
  const raw = process.env.REACT_APP_MEMPOOL_API;
  const base = raw == null || raw === '' ? DEFAULT_API : raw;
  return base.replace(/\/$/, '');
}

/**
 * WebSocket URL for mempool.space-style `track-address` events.
 *
 * The public explorer's backend supports this socket (same handler as
 * mempool.space) but https://mempool.elektron-net.org/api/v1/ws returned
 * HTTP 404 at extraction time — the public reverse proxy does not expose it.
 * Leave this empty to use REST polling only. Point it at your own
 * elektron-net-mempool instance when you have one, for example
 * wss://your-host/api/v1/ws
 *
 * Override: REACT_APP_MEMPOOL_WS
 */
export function getMempoolWsUrl() {
  const raw = process.env.REACT_APP_MEMPOOL_WS;
  if (raw == null || raw === '' || raw === 'off') return '';
  return raw;
}

/**
 * URL that lists transactions for an address.
 *
 * The public explorer serves GET /api/address/:addr/txs (confirmed and
 * unconfirmed) and does not mount /address/:addr/txs/mempool (404 HTML).
 * The call monitor delivers unconfirmed rows. A confirmed row is delivered
 * only when Call Settings accepts recently confirmed signals and block_time
 * is within RECENT_CONFIRMED_SIGNAL_SEC. See createCallMonitor.
 *
 * Override the path template with REACT_APP_MEMPOOL_ADDRESS_TXS.
 * Use {address} as the placeholder. Example: /address/{address}/txs/mempool
 */
export function addressTxsUrl(address) {
  const tmpl = process.env.REACT_APP_MEMPOOL_ADDRESS_TXS || '/address/{address}/txs';
  const path = tmpl.replace('{address}', encodeURIComponent(address));
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${getMempoolApiBase()}${suffix}`;
}

/** Human explorer page for an address (strip the /api suffix). */
export function explorerAddressUrl(address) {
  const api = getMempoolApiBase();
  const origin = api.replace(/\/api$/, '');
  return `${origin}/address/${address}`;
}

/** Human explorer page for a transaction. */
export function explorerTxUrl(txid) {
  const api = getMempoolApiBase();
  const origin = api.replace(/\/api$/, '');
  return `${origin}/tx/${encodeURIComponent(String(txid || '').trim())}`;
}

export function formatLeptons(lep) {
  const { unit, atomsPerUnit } = getChainParams();
  const whole = Number(lep || 0) / atomsPerUnit;
  if (!Number.isFinite(whole)) return `0 ${unit}`;
  return `${whole.toLocaleString(undefined, { maximumFractionDigits: 8 })} ${unit}`;
}
