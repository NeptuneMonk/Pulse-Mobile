# pulse-ring-push

Blind Web Push ring watcher for [Pulse Mobile](https://pulsemobile.app), running on Cloudflare Workers + SQLite-backed Durable Objects (`RingWatcher`).

## How it works

- Devices opt in by calling `POST /subscribe` with their Elektron signaling address (`1...` P2PKH or `be1q...` P2WPKH) and standard browser `PushSubscription`.
- The Worker stores only the 20-byte `hash160` and push subscription (up to 5 devices per `hash160`, 30-day TTL) in the `RingWatcher` Durable Object's SQLite storage.
- While at least one active subscription exists, a Durable Object alarm polls `${ELEKTRON_API}/mempool/txids` every 5 seconds (~17,280 requests/day, well within the Cloudflare Free tier). When 0 active subscriptions remain, the alarm is cancelled and the Worker idles at 0 requests/day.
- For each new mempool transaction, the Worker fetches `/tx/:txid/hex`, extracts any `547`-lepton P2PKH/P2WPKH outputs, skips self-sent rings (matching input spender `hash160`s), and sends a blind encrypted Web Push (`{"t":"ring"}`) using native Web Crypto VAPID (RFC 8292) + `aes128gcm` (RFC 8291). It never decrypts signaling payloads or learns who called.

## Endpoints

- `GET /health` — Returns `{ ok: true, service: "pulse-ring-push", activeSubscribers }`
- `GET /vapid-public-key` — Returns `{ publicKey }` (65-byte uncompressed P-256 base64url key)
- `POST /subscribe` — Body: `{ address, subscription: { endpoint, keys: { p256dh, auth } } }`
- `POST /unsubscribe` — Body: `{ endpoint }`
- `POST /test` — Body: `{ endpoint }` (fires a single blind `{"t":"test"}` push to an existing subscription)

## Local Testing

```bash
node --test test/worker.test.mjs
```

## Deploying with Wrangler

1. Generate a VAPID P-256 keypair (never commit the private key):
   - Set `VAPID_PUBLIC_KEY` (base64url raw 65-byte uncompressed P-256 public key)
   - Set `VAPID_PRIVATE_JWK` (JSON string of the ECDSA P-256 private JWK)
2. Upload secrets and deploy:

```bash
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_JWK
npx wrangler deploy
```
