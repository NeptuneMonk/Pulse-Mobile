# Stage 5 security review

Reviewed 2026-12-09 against `main` after PR #19 (`a456c21`). No application code was changed. Findings are from reading the source and from `npm audit` (62 advisories: 2 critical, 16 high, 40 moderate, 4 low). Live calls, a Pages response-header capture, and an iOS device were not part of this pass. Severity is the impact on this phone, not the raw npm label, except where the audit row says otherwise.

## Top 5

1. **Critical.** The signaling WIF is plaintext in `localStorage` on a shared GitHub Pages origin.
2. **High.** A RING or ANSW is accepted after decrypt with no signature check, so a copied payload can ring again and the sender is not proven.
3. **High.** The first decrypted ANSW is applied. It is not required to be the person who was dialed.
4. **High.** The supturn username and password are compiled into the Pages bundle.
5. **Medium.** The public mempool shows who called whom, the direction, and the approximate size. The explorer also sees the client's IP.

## Findings

### S-01 Critical — plaintext WIF on a shared origin

`src/storage/keys.js` lines 15 and 34–47. `STORAGE_KEY` is `pulse_signaling_wif`. `loadOrCreateIdentity` writes a new WIF on first paint. `importIdentity` and `exportWif` read and write the same key. Nothing encrypts it at rest. `package.json` `homepage` is `https://neptunemonk.github.io/Pulse-Mobile`. Browsers key `localStorage` by origin, not by path, so any other page on `neptunemonk.github.io` can read it. An XSS in this app can read it too. The copy control in `src/components/SignalingKeyStatus.js` lines 81–87 still puts that WIF on the clipboard.

Proposed fix: serve the phone on its own origin, and wrap the stored WIF with a passphrase or the platform keystore. Export encryption in `src/storage/keyBackup.js` does not cover the live value.

Effort: origin move is a deploy decision. Wrapping the stored key is a small crypto change with a migration for existing phones. Risk of the fix: a lost passphrase strands the Elek on that address. Do not rotate the address in the same change.

### S-02 High — RING and ANSW are not authenticated, and an old payload can be replayed

`src/signaling/webrtcPhone.js` `decryptCallSignal` lines 292–328 calls `stripSigPrefix` and then trusts the `RING:` address, `pkx`, and `pky`. `src/signaling/p2fk.js` `stripSigPrefix` lines 193–198 returns the bytes unchanged when the `SIG` prefix is missing, and otherwise discards the 88-character signature without recovering a key. `buildSignedPayload` still signs the plaintext. Nothing checks it.

Anyone who paid for a copy of the P2FK outputs can put those same payload addresses in a new transaction. The new txid is not the old one, so `src/signaling/signalGate.js` (the 30-minute handled-txid record, lines 27–49) does not stop it. The phone decrypts the old SDP and shows a ring. There is no expiry inside the ciphertext (`broadcastRing` / `broadcastAnswer` do not add one).

Proposed fix: the verifier already sketched at the bottom of `INTEGRATION_STATUS.md`. Require `SIG`, recover the public key, and bind a RING to the claimed address and key. Put a creation time and an id in the signed plaintext and reject old ids. That second step changes the plaintext both sides send, so old and new clients will not share it until both update.

Effort: one verifier commit, then a second commit for the expiry fields. Risk: rejecting a missing `SIG` drops any client that encrypted without the prefix. Current `buildSignedPayload` always adds it, so honest current clients keep working. The expiry field is a wire change and needs both phones updated together.

### S-03 High — the answer is not bound to the dialed contact

`src/components/ActiveCall.js` applies the first decrypted `ANSW` (`applyAnswer` around the answer watcher). `decryptCallSignal` returns no sender key for an ANSW (`webrtcPhone.js` line 177 is `ANSW:` plus the SDP only). A transaction that pays the caller's address at 548 leptons and encrypts to the caller's key is accepted, whoever built it.

Proposed fix: same verifier as S-02, and require the recovered key to be the contact that was dialed.

Effort: same commit as the verifier. Risk: low if the check is only on the answer path. A mismatch must be ignored, not hung up as a hard error, so a stranger's ANSW does not kill a real answer that arrives next.

### S-04 High — TURN credentials are in the bundle

`src/config/ice.js` lines 43–47. The default is `turn:supturn.com` with username `supgalaxy` and credential `supgalaxy`, the values SupGalaxy publishes and the owner approved for Pulse. GitHub Pages sets no env vars, so the production build contains them. Anyone can read the bundle and use the relay. The relay operator sees the allocation IP, the port, and the timing. The credential is not a secret.

`iceConfigSummary` logs hostnames only. The password is still in the JavaScript.

Proposed fix: leave the approved relay in place. Do not pretend the password is private. If abuse appears, SupGalaxy rotates it and Pulse ships the new value. A later option is `REACT_APP_TURN_URL` at build time so a private relay is not committed.

Effort: none until rotation. Risk of removing the default: cross-network calls fall back to STUN only, which failed in attempt 9.

### S-05 Medium — mempool metadata and the explorer

Direction is public: RING dust is 547 and ANSW dust is 548 (`src/signaling/webrtcPhone.js` lines 28–29). The recipient address and the sender's last dust output are visible. Timing and approximate size are visible. `src/signaling/chainExplorer.js` polls the public explorer, which sees the client IP and the address. Prune on Elektron does not delete an observer's copy.

Proposed fix: say this on the funding screen and in the README. Do not collapse 547 and 548 until the owner asks. That change is a protocol change, not a docs fix.

Effort: a copy commit. Risk: low. Collapsing the dust values is a separate decision and can break an old decoder that classifies on 547 versus 548.

### S-06 Medium — ECIES is unauthenticated encryption

`src/crypto/ecies.js` lines 1–21. The envelope is ephemeral secp256k1 plus AES-256-CBC. There is no MAC. Integrity was supposed to be the inner Bitcoin signature, which S-02 discards. A wrong key fails padding checks often enough to throw, but that is not a substitute for authentication.

Proposed fix: do not replace AES-CBC. Check the signature (S-02). A cipher swap would break every phone already in the field.

Effort: covered by S-02. Risk of a cipher change: old and new clients cannot decrypt each other.

### S-07 Medium — dependency audit

`npm audit` on 2026-12-09: 2 critical, 16 high, 40 moderate, 4 low.

Production: `bitcoinjs-lib` 7.0.0–7.0.1, critical, "undetected merkle node duplication" when validating a block's merkle root. This app builds and parses transactions and addresses. It does not validate a block header's merkle root. Practical impact here is lower than the npm label. Still upgrade when a fixed 7.x exists, and re-test address and PSBT signing.

The other critical advisory is `websocket-driver` via `react-scripts` / `sockjs` / `webpack-dev-server`. Those are the development server, not the Pages bundle. High advisories in `nth-check`, `postcss`, `svgo`, `serialize-javascript`, and `webpack-dev-server` are the same toolchain. `npm audit` reports the fix as a `react-scripts` bump, which is a framework upgrade, not a one-line patch.

Proposed fix: bump `bitcoinjs-lib` in its own commit after a signing test. Plan a CRA upgrade separately. Do not `npm audit fix --force` on the call branch.

Effort: small for bitcoinjs if the release is API-compatible; large for CRA. Risk: a forced tree rewrite can break the Pages build.

### S-08 Medium — no Content-Security-Policy on Pages

`public/index.html` has no CSP meta tag. `.github/workflows/pages.yml` uploads the CRA build and does not set response headers. GitHub Pages does not give this repo a header control. Inline scripts from a compromised dependency would run.

Proposed fix: a CSP meta tag can ship without a new origin (`default-src 'self'`, connect to the explorer and `supturn.com`, media and blob for WebRTC). A real header needs the dedicated origin in S-01.

Effort: small for a meta tag, then a browser pass because WebRTC and the QR camera are easy to break. Risk: a tight `connect-src` blocks the explorer or TURN and calls fail.

### S-09 Low — wallet and fee safety

The signaling key spends Elek. The screen says not to send Bitcoin (`SignalingKeyStatus.js` lines 58–61). The builder throws `Insufficient balance: need ~N sats, have M` (`txBuilder.js` around the UTXO selection) and, after PR #19, `Wallet lookup failed (network): …` when the explorer does not answer. Those strings reach the log. The call screen still collapses them to `SIGNAL LOST` (`ActiveCall.js` around lines 983 and 1051). A user can copy the WIF from the same card.

547 and 548 lepton outputs are not filtered out of the spendable set (`utxoFetch.js`). A confirmed output of any size, including the 442,035-lepton change output, can pay a call. The false "no UTXOs" on 2026-12-09 was a swallowed fetch error, fixed in PR #19, not a dust filter.

Proposed fix: show the network error and the balance error in phone language (UX review). Do not add a new spend path.

Effort: small. Risk: low if the raw error stays in the log and the WIF is not added to the message.

## What was not re-checked

No new packet capture of TURN. No XSS exploit was run. No forged RING was broadcast. npm audit versions are the tree as installed on this machine on 2026-12-09.
