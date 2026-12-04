# Migration log

Each line is a move, a trim, or a behavior change from Cthulhu to Pulse Mobile. Signaling byte layout was not rewritten.

## Moved and kept

| Change | Notes |
| --- | --- |
| `webrtcPhone.js` moved to `src/signaling/webrtcPhone.js` | SDP compress/decompress, `createOffer`, `createAnswer`, `applyAnswer`, `broadcastRing`, `broadcastAnswer`, `decodeCallSignal`, `decryptCallSignal`, `createCallMonitor`, `cleanupCall` kept. Dust values stay 547 and 548. |
| ICE server list | Google STUN kept. TURN URLs read from `REACT_APP_TURN_URL`, `REACT_APP_TURN_USERNAME`, `REACT_APP_TURN_PASSWORD`, with the old public Open Relay values as the default. |
| Mempool URLs | Removed `mempool.space` mainnet/testnet constants. `createCallMonitor` reads `src/config/chain.js`. |
| `getUserMedia` | Calls go through `src/phone/mediaPermissions.js`. Constraints for audio and user-facing video live there. |
| `p2fk.js` trimmed | Kept `encodePayloadToAddresses`, `bitcoinMessageSign`, `buildSignedPayload`, `buildPrivateMessageTransaction`, `stripSigPrefix`, `derivePKXPKY`, and their private helpers. Dropped profiles, posts, objects, marketplace, polls. |
| Signed-message prefix | Still `Bitcoin Signed Message`. Application-layer P2FK format, not an Elektron consensus field. |
| Network object | `buildPrivateMessageTransaction` and `buildAndBroadcast` take the Elektron network from `getBitcoinjsNetwork()` instead of `btc-mainnet` / `btc-testnet`. P2FK version byte is 0 on Elektron mainnet (111 on the optional testnet). |
| `txBuilder.js` trimmed | Kept WIF parse, change-address derivation, `generateNewWallet`, `getAddressFromWIF`, `getChangeAddress`, `fetchUtxos`, `broadcastTx`, `buildAndBroadcast`. Dropped wallet send helpers and pending-transaction UI storage. |
| Treasury tax | `getTreasuryAddress` returns null and the `/treasury/log-tax` request was removed. RING/ANSW pass dust 547/548, and the original builder already skipped tax unless dust was exactly 546, so those transactions do not gain or lose a tax output. |
| Fee cache key | `cthulhu_fee_rate` session key renamed to `pulse_fee_rate`. Same fallback of 3 lep/vB. |
| `chainExplorer.js` | Replaced the multi-chain explorer (Bitcoin, Dogecoin, Litecoin, Mazacoin, Blockstream fallback) with one Elektron REST client. A second explorer would be the wrong chain. |
| `ecies.js`, `ecc.js`, `callTones.js` | Copied. |
| `callHistory.js`, `callDebugLog.js` | Copied. Storage keys renamed from `cthulhu_*` to `pulse_*`. `addCallRecord` now returns the stored record so the UI can update duration. |
| `PhoneDialer.js` | Kept contact list, mic check, audio call, video call, and the voicemail recorder. Removed the fetch of `/api/call-settings`. A call starts immediately. "Leave voicemail" records locally. |
| `ActiveCall.js` | Kept the WebRTC outgoing and incoming paths, video layout, mute, camera, and hang-up. Deleted mesh lifecycle, mesh RING/ANSW, mesh trickle ICE, and mesh audio relay. ICE failure ends the call instead of switching to a relay. Answering-machine mode plays a local greeting into the outbound track and records the remote stream. |
| `IncomingCallAlert.js` | Kept. Label says the ring arrived on the Elektron mempool. |
| `CallSettings.js` | Rewritten against local storage and IndexedDB. Same toggles (accept calls, answering machine, greeting, status). No IPFS upload. |
| `WalkieTalkiePage.js` | Not moved. Its mempool RING handler, glare rule (higher address yields), self-filter (main and change address), and 10-second duplicate suppression were ported into `PulseApp.js`. Radio UI, push-to-talk, mesh monitor, and profile API lookups were not. |
| Contacts | Replaced the address book as the way you meet someone. A Pulse ID (`pulse://id`) bundles address + pkx + pky, shown as a QR code and as copyable text. Scanning uses the camera through `requestUserMedia`. Recent IDs stay in local storage. |

## Dropped

| Cthulhu file | Reason |
| --- | --- |
| `meshPhone.js`, `meshAudioRelay.js`, `meshClient.js`, `meshNode.js`, `meshRelay.js`, `meshNotifications.js`, `meshFirstFetch.js` | Mesh signaling and relays are out of scope. |
| `MeshVisualizer.js`, `useMeshRelay.js` | Mesh UI. |
| `components/wallet/*`, `WalletModal.js`, `useWallet.js` | No wallet UI. One local signaling key replaces it. |
| `useAuth.js` and profile fetches inside the call page | No accounts. Caller identity is the key embedded in the RING payload, matched against local contacts. |
| Backend `/api/call-settings`, `/api/ipfs/upload`, `/api/profile` | No application server. |
| Cthulhu Pages/service-worker/analytics markup | Not part of the phone. Pulse Mobile has its own `index.html` and web manifest. |

## Behavior that is not identical

| Topic | Cthulhu | Pulse Mobile |
| --- | --- | --- |
| Chain | Bitcoin testnet by default in the phone code, Bitcoin mainnet optional | Elektron mainnet. Testnet only if you set the env var and your own explorer. |
| Incoming discovery | mempool.space websocket plus `/txs/mempool` | REST poll of `/address/:addr/txs`, unconfirmed only, unless `REACT_APP_MEMPOOL_WS` is set. |
| Remote "do not disturb" | Caller asked the Cthulhu API before ringing and could play a busy tone immediately | Caller always sends RING. The recipient drops it locally when calls are disabled. The caller hears silence until the 90-second timeout. |
| Voicemail delivery | Caller uploaded audio to IPFS and sent the CID as an encrypted DM | Answering machine records the live WebRTC audio on the recipient device. A dialer recording stays on the caller's device. |
| Greeting hosting | IPFS CID | IndexedDB blob, played into the WebRTC audio track. |
| Platform tax | Best-effort HTTP lookup, skipped for phone dust | Lookup removed. Phone dust still skips the tax branch. |
| Identity | Logged-in wallet | Key generated in the browser. |

## Branding and packaging

The product name is Pulse Mobile (`src/config/brand.js`, `package.json` name `pulse-mobile`, `public/manifest.json`). The tagline is "Elektron-Mempool Signaled Voice & Video". GitHub Pages base path is `/Pulse-Mobile`.

The app is the root of `NeptuneMonk/Pulse-Mobile`. The same files are also in `beacon/` on `cthulhuwebapp`. The Cthulhu frontend and backend were not edited.
