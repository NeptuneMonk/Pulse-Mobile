# Dependency map

Pulse Mobile does not import `frontend/`, `backend/`, or any other Cthulhu path. Arrows point at a module the file imports.

## Call path

```
src/pages/PulseApp.js
  -> components/PhoneDialer.js
  -> components/ActiveCall.js
  -> components/IncomingCallAlert.js
  -> components/CallSettings.js
  -> components/SignalingKeyStatus.js
  -> signaling/webrtcPhone.js
  -> storage/keys.js
  -> storage/settings.js
  -> storage/voicemail.js
  -> contacts/contacts.js
  -> phone/callHistory.js
  -> phone/callDebugLog.js
  -> config/chain.js
  -> config/brand.js

components/ActiveCall.js
  -> signaling/webrtcPhone.js
  -> phone/callTones.js
  -> phone/callDebugLog.js
  -> phone/fullscreen.js

components/PhoneDialer.js
  -> phone/callTones.js
  -> phone/mediaPermissions.js
  -> config/brand.js

components/CallSettings.js
  -> storage/settings.js
  -> phone/mediaPermissions.js

signaling/webrtcPhone.js
  -> signaling/p2fk.js          buildPrivateMessageTransaction, stripSigPrefix
  -> signaling/txBuilder.js     buildAndBroadcast
  -> crypto/ecies.js            eciesDecrypt, unwrapSEC
  -> config/ice.js              getIceServers
  -> config/chain.js            mempool URLs
  -> phone/mediaPermissions.js  requestUserMedia

signaling/p2fk.js
  -> crypto/ecies.js            eciesEncrypt, publicKeyFromPKXY (dynamic import)
  -> crypto/ecc.js
  -> config/chain.js            bitcoinjs network, P2FK version byte

signaling/txBuilder.js
  -> signaling/chainExplorer.js getUTXOs, getRawTx, broadcast
  -> crypto/ecc.js
  -> config/chain.js

signaling/chainExplorer.js
  -> config/chain.js            REACT_APP_MEMPOOL_API

storage/keys.js
  -> signaling/txBuilder.js     generateNewWallet, getAddressFromWIF, getChangeAddress
  -> signaling/p2fk.js          derivePKXPKY
  -> crypto/ecc.js
  -> config/chain.js
```

## Packages

Runtime libraries, all declared in `beacon/package.json`:

| Package | Used for |
| --- | --- |
| `react`, `react-dom`, `react-scripts` | UI and the static build |
| `bitcoinjs-lib`, `ecpair`, `@bitcoin-js/tiny-secp256k1-asmjs` | P2PKH keys, P2FK addresses, PSBT signing |
| `@noble/secp256k1`, `@noble/hashes` | ECIES |
| `buffer`, `process` | Browser polyfills for the Bitcoin libraries |
| `react-icons` | Call controls |
| `sonner` | Toasts |
| `qrcode.react` | Draws a Pulse ID QR code |
| `@zxing/browser` | Reads a QR code from a camera stream this app already opened |

Dev: `@craco/craco`, `tailwindcss`, `postcss`, `autoprefixer`. Craco only adds the Buffer polyfill and an optional `uint8array-tools` alias. There is no Tailwind component library from Cthulhu and no Radix/shadcn copy.

## External services the browser calls

| Service | Required | Config |
| --- | --- | --- |
| Elektron mempool REST | Yes, to discover UTXOs, broadcast, and see RING/ANSW | `REACT_APP_MEMPOOL_API` |
| Elektron mempool websocket | No. Public host does not expose it. Polling is the default | `REACT_APP_MEMPOOL_WS` |
| Google STUN and stunprotocol.org | NAT traversal | compiled into `src/config/ice.js` |
| TURN | Fallback for symmetric NAT. Defaults to the previous public relay | `REACT_APP_TURN_*` |

Not used: Cthulhu's API, IPFS upload, mesh websockets, Blockstream, Bitcoin mempool.space, a database, or an account server.

## Cthulhu modules deliberately not imported

`meshPhone.js`, `meshAudioRelay.js`, `meshClient.js`, `meshNode.js`, `meshRelay.js`, `meshNotifications.js`, `MeshVisualizer.js`, `useMeshRelay.js`, `useWallet.js`, wallet components, `useAuth.js`, `WalkieTalkiePage.js` (the radio UI), `standalone.js`, and the Python backend.

`WalkieTalkiePage.js` held the mempool RING loop, glare handling, and the incoming-call wiring. That behavior was reimplemented in `PulseApp.js` against local contacts and local call settings. The mesh monitor in that page was dropped.
