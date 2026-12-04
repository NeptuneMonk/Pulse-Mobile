# Extraction report

Pulse Mobile is the phone path taken out of Cthulhu (`NeptuneMonk/cthulhuwebapp`) and pointed at Elektron instead of Bitcoin. The Cthulhu app in this repository was not modified. Signaling (P2FK, ECIES, SDP compression, RING dust 547, ANSW dust 548, propagation rather than confirmation) was copied, not redesigned.

## Scan

The phone stack lived in the Cthulhu frontend:

- UI: `PhoneDialer.js`, `ActiveCall.js`, `IncomingCallAlert.js`, `CallSettings.js`, orchestrated by `WalkieTalkiePage.js`
- Call engine: `frontend/src/utils/webrtcPhone.js`
- Crypto: `ecies.js`, `ecc.js`, and the private-message builders in `p2fk.js`
- Fees and broadcast: `txBuilder.js` `buildAndBroadcast`, UTXOs via `chainExplorer.js`
- Sounds, history, debug log: `callTones.js`, `callHistory.js`, `callDebugLog.js`

Mesh was a parallel path, not the mempool protocol: `meshPhone.js`, `meshAudioRelay.js`, `MeshVisualizer.js`, `useMeshRelay.js`, and the mesh hooks inside `ActiveCall` and `WalkieTalkiePage`.

Wallet UI, feeds, profiles, the marketplace, and the Python backend are unrelated to call setup. `CallSettings` and the dialer's pre-call check did call `REACT_APP_BACKEND_URL` for `/api/call-settings` and IPFS greeting upload. That backend is not part of Pulse Mobile.

## What was extracted

| Cthulhu source | Pulse Mobile |
| --- | --- |
| `utils/webrtcPhone.js` | `src/signaling/webrtcPhone.js` |
| `utils/p2fk.js` (phone functions only) | `src/signaling/p2fk.js` |
| `utils/txBuilder.js` (`buildAndBroadcast` and address helpers) | `src/signaling/txBuilder.js` |
| `utils/chainExplorer.js` (Bitcoin mempool/blockstream) | `src/signaling/chainExplorer.js` (Elektron REST only) |
| `utils/ecies.js`, `utils/ecc.js` | `src/crypto/` |
| `utils/callTones.js`, `callHistory.js`, `callDebugLog.js` | `src/phone/` |
| `PhoneDialer.js`, `ActiveCall.js`, `IncomingCallAlert.js`, `CallSettings.js` | `src/components/` |

New modules, because the old app borrowed them from the wallet and the backend: `src/config/chain.js`, `src/config/ice.js`, `src/config/brand.js`, `src/storage/keys.js`, `src/storage/settings.js`, `src/storage/voicemail.js`, `src/contacts/contacts.js`, `src/phone/mediaPermissions.js`, `src/phone/fullscreen.js`, `src/pages/PulseApp.js`.

## Elektron instead of Bitcoin

Only chain parameters, endpoint URLs, and names changed.

Verified from [elektron-net.org](https://elektron-net.org), `kutlusoy/elektron-net` `src/kernel/chainparams.cpp`, and `doc-elektron/BITCOIN_CORE_DIFF.md`:

- Mainnet magic `0xe1ec7a6e`, P2P 8333, RPC 8332
- Address versions identical to Bitcoin mainnet numerically (P2PKH 0, script 5, WIF 128), Bech32 HRP `be`
- Mandatory prune at 197,280 blocks (about 137 days)
- Public explorer `https://mempool.elektron-net.org` with browser CORS

The public explorer's REST API works for UTXOs, raw transactions, address transactions, and broadcast. `GET /api/v1/ws` and `GET /api/address/:addr/txs/mempool` returned 404. The monitor polls `/address/:addr/txs` and skips confirmed transactions. A self-hosted `elektron-net-mempool` can restore the websocket through `REACT_APP_MEMPOOL_WS`. No new server was added.

## Removed

Mesh phone, mesh audio relay, mesh visualizer, mesh hooks, Cthulhu wallet screens, social and marketplace code, the backend call-settings API, IPFS greeting upload, platform treasury tax HTTP calls (RING/ANSW already used non-546 dust, which skipped that tax), and every import back into the Cthulhu tree.

## Not verified live

A two-browser call on Elektron was not placed. That needs two funded signaling keys, microphone permission, and a mempool that both clients can see. The production bundle was built with `npm run build`. Broadcast was probed only with an invalid raw transaction, which the explorer rejected with an RPC error (the route exists and allows CORS). No valid signal was published.

## Repository

The app lives at the root of `https://github.com/NeptuneMonk/Pulse-Mobile`. A copy remains in `beacon/` on `cthulhuwebapp` and does not modify the Cthulhu application. GitHub Pages for the product uses base path `/Pulse-Mobile`.
