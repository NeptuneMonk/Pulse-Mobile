# Pulse Mobile

**Elektron-Mempool Signaled Voice & Video**

Pulse Mobile places encrypted peer-to-peer voice and video calls. Call setup travels as short-lived Elektron transactions. After the WebRTC session connects, the chain is out of the path. Media goes directly between the two browsers.

This repository is the app. It does not import the Cthulhu application. On [NeptuneMonk/Pulse-Mobile](https://github.com/NeptuneMonk/Pulse-Mobile) these files are the repository root.

## GitHub Pages

`.github/workflows/pages.yml` builds this app on pushes to `main` and deploys to:

https://pulsemobile.app/

The asset base path is `/`, set by `package.json` `"homepage"` and `PUBLIC_URL` in the workflow. `public/CNAME` contains `pulsemobile.app` so GitHub Actions deployments keep the custom domain. Enable GitHub Pages for the repository (source: GitHub Actions) and point the custom domain at `pulsemobile.app` before the first deploy.

GitHub Pages has no SPA rewrite, so `https://pulsemobile.app/` is the only entry URL. First-time web visitors see the landing page. The phone app opens immediately when a signaling key is already stored, when the URL is `#app` or `#add=<address>`, when it includes `?relay=`, or when the installed PWA launches. Returning users can open the landing page again at `#about`.

The same tree is also kept under `beacon/` on `cthulhuwebapp` so the extraction stays next to the code it came from. That copy does not change the Cthulhu app. Pages for the product belongs on this repository, because the site is published at `https://pulsemobile.app/`.

## What it is, and what it is not

Pulse Mobile is not a social network, not a wallet, and not a messaging platform. It does one job: establish an encrypted WebRTC call using Elektron mempool signaling.

Kept from Cthulhu's phone: P2FK signaling, ECIES, SDP compression, RING/ANSW dust markers, mempool monitoring, audio calls, video calls, voicemail, and the answering machine.

Removed: mesh networking, mesh relays, mesh websockets, social features, the marketplace, feeds, Cthulhu's profile system, and the wallet dashboard. Pulse keeps an optional public profile of its own, described under Contacts and Pulse IDs.

## Architecture

```
Elektron mempool  ->  encrypted P2FK signal  ->  WebRTC  ->  voice / video
```

| Piece | Where | Role |
| --- | --- | --- |
| Chain params and API URLs | `src/config/chain.js` | Elektron magic, ports, address versions, mempool base URL |
| Product name | `src/config/brand.js` | Pulse Mobile labels, Pulse ID scheme |
| ICE servers | `src/config/ice.js` | Google STUN plus TURN from env |
| SDP, RING, ANSW, monitor | `src/signaling/webrtcPhone.js` | Unchanged call signaling |
| P2FK encode / private message | `src/signaling/p2fk.js` | Subset of Cthulhu's encoder |
| Transaction build and broadcast | `src/signaling/txBuilder.js` | Client-side PSBT, Elektron explorer |
| Explorer HTTP | `src/signaling/chainExplorer.js` | mempool.space-shaped REST |
| ECIES | `src/crypto/ecies.js` | SUP-compatible encryption |
| Microphone and camera | `src/phone/mediaPermissions.js` | The only `getUserMedia` wrapper |
| Contacts | `src/contacts/` | Local name, address, encryption key; short Pulse ID lookup |
| On-chain records | `src/protocol/` | `PLSP` profiles, `PLSB` backups, `OP_RETURN` framing |
| Publish and reminder | `src/phone/chainPublish.js`, `src/phone/republishReminder.js` | Explicit profile and backup publish; 90-day re-publish reminder |
| Keys and settings | `src/storage/` | Browser storage, plus last-publish metadata for the reminder |
| Background ring push | `src/push/ringPush.js`, `public/sw.js`, `cloudflare/pulse-ring-push/` | Opt-in Web Push so a closed phone can buzz for a 547 RING |

There is no application server. The browser talks to the public Elektron explorer, to STUN/TURN, and to the other peer.

## Call flow

Caller:

1. Open the microphone (and camera, for video) through `requestUserMedia`.
2. Create a WebRTC offer and wait briefly for ICE candidates to gather into the SDP.
3. Compress the SDP, encrypt it to the recipient's public key (ECIES), wrap it as a P2FK private message.
4. Before ringing, look up the contact's signaling-key balance across both the `1...` and `be1q` forms. If it is below the answer threshold (50,000 sats audio / 100,000 sats video), ask whether to send Elek with the call. A slow or failed explorer lookup does not block the call.
5. Broadcast a transaction whose dust outputs are **547 leptons**. The payload starts with `RING:` and includes the caller's address and encryption key. An optional funding payment to the recipient is a separate output above 547.

Recipient:

1. Poll the Elektron mempool for transactions that pay the local signaling address.
2. Recognize dust **547** as RING and **548** as ANSW. Ignore anything else.
3. Decrypt the SDP, build an answer, encrypt it to the caller, broadcast dust **548**. If the RING also paid a spendable funding output, that unconfirmed output can pay the ANSW immediately.

Caller:

1. Decrypt the answer, apply it to the peer connection.
2. When ICE connects, signaling is finished. Confirmation is not required. Mempool propagation is enough.

The WebRTC media path is ordinary browser audio and video. It is encrypted by DTLS-SRTP. The Elektron transaction only carries the encrypted session description.

## Elektron

Elektron Net is a minimal fork of Bitcoin Core ([elektron-net.org](https://elektron-net.org), node source [kutlusoy/elektron-net](https://github.com/kutlusoy/elektron-net)). Pulse Mobile uses Elektron mainnet. Parameters below are from `src/kernel/chainparams.cpp` on that repository and were checked against the public site.

| Parameter | Elektron mainnet |
| --- | --- |
| Network magic | `0xe1ec7a6e` |
| P2P port | 8333 |
| RPC port | 8332 |
| P2PKH version / script / WIF | 0 / 5 / 128 (same numbers as Bitcoin) |
| BIP32 versions | `0x0488B21E` / `0x0488ADE4` |
| Bech32 HRP | `be` (`be1q…`, `be1p…`) |
| Block interval | 60 seconds |
| Unit | Elek, 1 Elek = 100,000,000 leptons |
| Prune depth | 197,280 blocks, about 137 days |

P2FK payload chunks still use base58 P2PKH addresses (version byte 0), the same encoding Cthulhu used on Bitcoin. A new signaling key publishes as `be1q` P2WPKH. A key that was already stored, or restored from a WIF, stays on `1...` so an old QR or contact does not change. Both forms **look like Bitcoin addresses**. They are Elektron addresses. Sending Bitcoin to them does nothing on Elektron, and sending Elek to a Bitcoin wallet does nothing there.

The P2FK signed-message prefix inside the encrypted envelope is still `Bitcoin Signed Message`. That string is part of the signaling format. Elektron consensus does not check it. It was not changed.

Testnet parameters (magic `0x0b110907`, port 18333, version byte 111, HRP `tb`) are in `src/config/chain.js`. Select them with `REACT_APP_ELEKTRON_NETWORK=testnet` and point `REACT_APP_MEMPOOL_API` at an explorer you run. There is no public testnet explorer.

### Public mempool API

[mempool.elektron-net.org](https://mempool.elektron-net.org) is a mempool.space fork. Its REST API allows browser calls (`Access-Control-Allow-Origin: *`). Checked while this app was extracted:

| Request | Result |
| --- | --- |
| `GET /api/v1/fees/recommended` | JSON fees |
| `GET /api/v1/backend-info` | `backend: electrum`, core `Elektron:4.0.6` |
| `GET /api/address/:addr` | Address stats |
| `GET /api/address/:addr/utxo` | UTXOs (large addresses can take tens of seconds) |
| `GET /api/address/:addr/txs` | Transactions, confirmed and unconfirmed |
| `GET /api/tx/:txid` and `/hex` | Transaction lookup |
| `POST /api/tx` | Broadcast raw hex (`text/plain`) |
| `GET /api/v1/ws` | **404.** The public proxy does not expose the websocket |
| `GET /api/address/:addr/txs/mempool` | **404** HTML, not an empty mempool list |

The call monitor still understands the mempool.space websocket (`track-address` / `address-transactions`). Leave `REACT_APP_MEMPOOL_WS` empty unless you run [elektron-net-mempool](https://github.com/kutlusoy/elektron-net-mempool) yourself and proxy `wss://<host>/api/v1/ws`. With the public host, discovery is REST polling every 4 seconds of `/address/{address}/txs`, skipping confirmed transactions. That is the same RING/ANSW detection as the original mempool slice. Set `REACT_APP_MEMPOOL_ADDRESS_TXS=/address/{address}/txs/mempool` if your explorer mounts that route.

Defaults and overrides live in `src/config/chain.js`:

| Variable | Default |
| --- | --- |
| `REACT_APP_MEMPOOL_API` | `https://mempool.elektron-net.org/api` |
| `REACT_APP_MEMPOOL_WS` | empty (polling only) |
| `REACT_APP_MEMPOOL_ADDRESS_TXS` | `/address/{address}/txs` |
| `REACT_APP_ELEKTRON_NETWORK` | `mainnet` |

If that public API disappears, do not add a backend to Pulse Mobile. Run an Elektron node ([elektrond](https://github.com/kutlusoy/elektron-net), P2P 8333, RPC 8332) and the Elektron mempool explorer, then set the two URL variables to your host.

## Privacy and signaling

Call-setup transactions are ephemeral signaling packets. They need to reach the public mempool, be visible to the other person's client, and stay visible long enough for that client to poll them. They do not need to be confirmed.

Elektron prunes transaction history after about 137 days (197,280 blocks at a 60-second target). This is a consensus rule, not an optional node setting: the project site and `MandatoryPruneDepth` in `chainparams.cpp` both set that window, and there is no archival mode. Nodes keep block headers and the current UTXO set. What prune does to a Pulse record depends on the output type.

P2FK call signals (`RING` / `ANSW`) carry an ECIES-encrypted SDP split across 20-byte P2PKH burn outputs. The ciphertext stays encrypted. Signaling is built around mempool propagation rather than confirmation. If a signal is mined, old block history still prunes at 197,280 blocks (~137 days), but those unspent P2PKH burn outputs remain in the UTXO set, detached from block order and history.

`OP_RETURN` records (`PLSP` public profiles and `PLSB` encrypted contacts backups) use provably unspendable `OP_RETURN` outputs. Those outputs never enter the UTXO set, so they are deleted when Elektron prunes old blocks at 197,280 blocks (~137 days). That is why Pulse reminds users at 90 days to re-publish.

## Encryption

The SDP is encrypted with the same ECIES construction Cthulhu used for SUP private messages (ephemeral secp256k1 key, double SHA-256 of the shared point, AES-256-CBC). It is wrapped as `SEC`, then as a signed P2FK payload, then split into 20-byte base58 addresses. Only the recipient's private key decrypts it. The Elektron network sees ciphertext.

## WebRTC and TURN

`src/config/ice.js` includes Google STUN (`stun.l.google.com` and the two extra Google servers) and the SupGalaxy relay: `stun:supturn.com:3478` plus `turn:supturn.com` on 3478 (UDP and TCP) and 443 (TCP). That relay is the built-in default, including the GitHub Pages build, which sets no environment variables. Replace the TURN entries at build time:

```
REACT_APP_TURN_URL=turn:example:3478
REACT_APP_TURN_USERNAME=
REACT_APP_TURN_PASSWORD=
```

`REACT_APP_TURN_URL` may be a comma-separated list. When it is set, those URLs replace the supturn TURN entries and use `REACT_APP_TURN_USERNAME` and `REACT_APP_TURN_PASSWORD`. Set `REACT_APP_TURN_URL=off` to disable that default. Google STUN and `stun:supturn.com` stay.

`REACT_APP_TURN_EXTRA` appends more TURN providers after that list, in the order written. One provider is `urls|username|credential`. Several providers are separated by `;`. Urls for one provider are comma-separated and share its credential. The GitHub Pages workflow reads the repository secret `TURN_EXTRA` and passes it as `REACT_APP_TURN_EXTRA`. An absent secret is an empty value and the build keeps the supturn default. Create React App bakes every `REACT_APP_*` value into the bundle, so a fallback password is visible in the built JavaScript the same way the public supturn credential is. Leave the variables unset for the supturn default.

```
REACT_APP_TURN_EXTRA=turn:relay.example:3478?transport=udp,turn:relay.example:3478?transport=tcp|pulse|secret
```

## Signaling key

Broadcasting a signal spends leptons on dust and miner fees. The app generates one key in the browser and stores the WIF in local storage. The Me tab shows the live Elek balance, a way to copy the funding address, the public profile, and Backup & Sync. Advanced still shows the same credit, the address, and a way to copy or import the key. That is the whole funding surface. There is no balance history, no send form, and no seed-phrase setup.

Fund the address with Elektron (Elek) only. A new key has no coins until you send it some. Test calls need enough leptons for a few hundred dust outputs (a compressed audio SDP is a few hundred bytes, 20 bytes per output, 547 or 548 leptons each, plus the fee).

The key is not encrypted at rest. Treat a raw WIF like a password. Losing the key means you cannot decrypt incoming signals to that identity, and any Elek on the address is stuck with it.

The Me tab and the Advanced signaling panel can wrap the key in a passphrase (PBKDF2-SHA-256 and AES-GCM, 150,000 iterations) and give you the same text as a download and as a QR code. Load that file with the passphrase on this phone or another browser. After a load, Me shows the restored Pulse ID and signal credit. Whoever has the backup and the passphrase controls the key and its Elek. There is no recovery service. A wrong passphrase does not reveal the key. The raw WIF stays in Advanced behind its existing reveal.

## Contacts and Pulse IDs

Someone you can call is a local record: name, Elektron address, encryption public key, and any public handle, note, or emoji they chose to put on their profile. The address book shows the name, not only the key. The private key is never in a Pulse ID.

After a profile is published on-chain, the short Pulse ID is the signaling address. Me shares it as `https://pulsemobile.app/#add=<address>` (shown as `pulse:<address>`). The same short form accepts a bare `1...` or `be1q` address. Adding a short ID looks up the latest `PLSP` public profile on Elektron (`src/contacts/lookup.js`) and fails closed if none is active. The full offline ID remains `pulse://id?a=…&x=…&y=…` (the scheme follows `APP_ID_SCHEME` in `src/config/brand.js`). That legacy form already carries the calling key, so it still works without a chain lookup. `address|pubkey` is accepted the same way.

Publishing is optional and explicit. Me can Save & Publish a signed `PLSP` profile, and Backup & Sync can publish a `PLSB` contacts backup encrypted with AES-256-GCM to the identity key. Both are self-spend transactions whose data sits in 0-lepton `OP_RETURN` outputs (`src/protocol/`, `src/phone/chainPublish.js`). The profile fields are public. The backup ciphertext is not readable without the identity key. Restore from chain merges contacts and never drops a local record or a pinned calling key.

`OP_RETURN` records leave the chain when Elektron prunes history at 197,280 blocks (~137 days). After 90 days Pulse shows a re-publish reminder. The first reminder can be snoozed for 5 days (`src/protocol/pruneStatus.js`, `src/phone/republishReminder.js`).

Background ring notifications are off by default. Settings can opt in to Web Push through the Cloudflare Worker at `https://pulse-ring-push.nbobby79.workers.dev`. Enabling it sends this phone's public Elektron address and a browser push subscription to that relay so a 547 RING can buzz the device while the browser is closed. The relay never sees who called and never decrypts call data. iPhone needs Add to Home Screen before Web Push can run. Worker source lives in `cloudflare/pulse-ring-push/`.

Call settings (accept calls, answering machine, greeting, status text) are local too. The old Cthulhu API that published those settings is gone. The recipient's own app enforces them when a RING arrives:

- Accept calls on: show the incoming-call alert.
- Accept calls off, answering machine on: answer automatically with the normal ANSW transaction, play the local greeting into the call, record the remote audio, hang up, and keep the recording on this device.
- Accept calls off, answering machine off: ignore the RING. The caller times out.

The dialer's "leave a voicemail" button records audio on the caller's device only. An encrypted SDP packet cannot hold a sound file, and Pulse Mobile does not upload to IPFS. The answering-machine path above is how a message actually reaches the other person, and it uses the same RING/ANSW signaling as a live call.

## Mobile and a future store build

The UI is a single column on a phone, with safe-area padding and touch-friendly call buttons. `public/manifest.json` is a standalone web app manifest (name Pulse Mobile, short name Pulse). `public/sw.js` handles Web Push ring alerts only and does not precache app bundles. Camera and microphone prompts go through `src/phone/mediaPermissions.js` only. Fullscreen is optional and does nothing on webviews that lack the Fullscreen API.

A native wrapper such as Capacitor is not included. The app is a static build and does not depend on Node, Electron, or a desktop-only browser API.

## Develop

```bash
npm ci
npm start
```

Production build:

```bash
npm run build
```

`homepage` is `https://pulsemobile.app`, so the production bundle serves asset URLs from `/`. Open `build/index.html` via that custom domain, or serve `build/` at the site root.

Copy `env.example` to `.env` to override the explorer or TURN servers. Restart the dev server after changing `REACT_APP_*` variables.

## Docs

- [Extraction report](docs/EXTRACTION_REPORT.md)
- [Dependency map](docs/DEPENDENCY_MAP.md)
- [Migration log](docs/MIGRATION_LOG.md)
- [Integration status](docs/agents/INTEGRATION_STATUS.md) — lead decisions, known issues, next milestone
- [Stage 2 test plan](docs/agents/STAGE2_TEST_PLAN.md) — two-device Elektron RING/ANSW steps

The call screen and Settings include a call log with copy and export. After a real call, paste that log back.
