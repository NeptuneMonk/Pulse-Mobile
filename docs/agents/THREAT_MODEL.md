# Pulse Mobile Threat Model

Read-only review of the Pulse Mobile tree at the repository root. No production code was changed. No two-browser call was placed, and no exploit was executed. `docs/agents/ELEKTRON_INTEGRATION.md`, `docs/agents/UX_REVIEW.md`, and `docs/agents/INTEGRATION_STATUS.md` were not in the tree at review time. This file is the handoff.

Status words:

- **VERIFIED** — the source, the GitHub Actions workflow, or the deployed Pages bundle shows this directly. It does not mean a live attack was run.
- **REQUIRES TESTING** — a real browser, a funded Elektron mempool, or a second client is needed before treating the impact as demonstrated.
- **UNVERIFIED** — not established from the materials above.
- **Hypothesis** — a reasoned guess, labeled as such in the finding.

Severity is impact if the finding is true. Priority is when to spend engineering time. The protocol shape to preserve is RING transaction, Elektron mempool, ANSW transaction, WebRTC. Do not replace ECIES or the mempool signal path to fix authentication. The inner signature already covers the SDP. It is not checked.

## What is already true

A passive mempool archivist who does not have the recipient's private key cannot read the SDP. `buildPrivateMessageTransaction` in `src/signaling/p2fk.js` signs the payload, encrypts that blob with ECIES to the recipient public key, wraps it as `SEC`, and splits it into 20-byte P2FK addresses. Media after ICE connects is browser DTLS-SRTP, not something this repository implements. The README is right about those two layers and wrong that they add up to an authenticated phone. See F-01 and F-04.

The deployed site `https://neptunemonk.github.io/Pulse-Mobile/` serves `static/js/main.2e137422.js` (fetched during this review). That bundle contains no WIF, no cloud API key material, and no `.map` file (`main.2e137422.js.map` returned 404). `service-worker.js` returned 404. `GENERATE_SOURCEMAP=false` is set in `package.json`. `build/` is gitignored and is not in the repository.

# Executive Summary

Pulse Mobile is a static page that builds Elektron transactions in the browser. Call setup is an encrypted blob inside a public transaction. The media keys are the browser's. The identity key is one secp256k1 key stored as a WIF in `localStorage`. That key is the signaling address, the encryption key, and the key that spends the Elek used for dust.

The critical gap is authentication, not the cipher. `decryptCallSignal` strips the Bitcoin message signature and never recovers a public key. `PulseApp` treats `callerAddress`, `callerPKX`, and `callerPKY` inside a RING as the caller. `ActiveCall` applies the first ANSW that decrypts under the caller's long-term key, with no comparison to the dialed contact. The DTLS fingerprint is whatever fingerprint was inside the SDP that was applied. It is not bound to the Pulse ID on the screen. A spoofed RING from anyone who knows the target's encryption public key is a working impersonation of a saved contact, including a real WebRTC offer minted by the attacker. That path is **VERIFIED** from the code. A spoofed ANSW is the same missing check in the other direction. Whether an attacker who has not seen the offer can produce an SDP answer the browser will accept is **REQUIRES TESTING**. A poisoned Pulse ID, where the address and the encryption key are not the same key, makes the outgoing interception **VERIFIED**, because the offer is encrypted to the attacker while the dust output still pays the real address, which is world-readable.

The call graph is public. Dust of 547 leptons means RING and 548 means ANSW (`src/signaling/webrtcPhone.js`). Output order puts the recipient address and then the sender's long-term address on the transaction in the clear. Anyone can list calls for a known Pulse ID, and anyone scanning the mempool for those two values can list calls without knowing an ID. Elektron prune (about 137 days) deletes chain history from pruning nodes. It is not deletion from an archivist. The README sentence "The Elektron network sees ciphertext" (`README.md`) understates what the network sees.

The default explorer is polled every 4 seconds with the signaling address in the URL (`createCallMonitor`). That host learns which IP is online for which Pulse ID. The client trusts the explorer's JSON. It does not check a transaction id or a script.

The WIF sits in `localStorage` under `pulse_signaling_wif` on origin `https://neptunemonk.github.io`. Every GitHub Pages project of that account shares the origin. Voicemail audio is an unencrypted IndexedDB blob on the same origin. There is no signaling forward secrecy. Later theft of the WIF decrypts every archived SDP (IP addresses, ICE ufrag and password, DTLS fingerprints). It does not, by itself, decrypt recorded SRTP.

This is not a reason to abandon mempool signaling. It is a reason not to recommend Pulse to real users as a confidential or authenticated phone until the signature that is already inside the envelope is required, Pulse IDs with mismatched keys are rejected, and replay of a captured RING cannot ring the phone again.

Finding counts: **1 CRITICAL, 7 HIGH, 4 MEDIUM, 1 LOW** (13 findings).

# Security Assumptions

These are the assumptions the review used. If one of them is false, the findings that depend on it get worse, not better.

1. Anything broadcast on Elektron is retained by someone after mempool eviction and after prune. Prune in `src/config/chain.js` (`pruneBlocks: 197280`) is a node retention rule, not a privacy control.
2. TLS to `mempool.elektron-net.org` (or whatever `REACT_APP_MEMPOOL_API` was baked in) holds. The URL path, which contains the signaling address, is then visible to that host and not to a passive network observer. A TLS interceptor is the same as a malicious explorer (F-05).
3. `crypto.getRandomValues` and WebCrypto AES-CBC are sound. `Math.random` is used for the payload salt and is not treated as a secret (F-13).
4. Browser DTLS-SRTP uses ephemeral keys. Pulse does not disable that and does not implement SRTP itself. Historical media ciphertext stays confidential if the DTLS private key was not logged. The SDP does not contain the DTLS private key.
5. secp256k1 has cofactor 1. The review did not look for a curve break.
6. Users who only share a Pulse ID are sharing the address and the encryption public key, not the WIF. `encodePulseId` does not include the WIF. That part is sound.
7. No `dangerouslySetInnerHTML`, `eval`, or `document.write` in `src/`. React text rendering is the XSS control inside this bundle. That is not a proof against a compromised dependency.
8. The live bundle inspected was `main.2e137422.js`, last-modified on the Pages response 4 Dec 2026. A later workflow run can publish a different file.

# Assets

| Asset | Where it lives | Who must not get it |
| --- | --- | --- |
| Signaling private key (WIF and raw bytes) | `localStorage` `pulse_signaling_wif`; React state `identity.wif` and `identity.privateKeyBytes`; clipboard if the user copies it | Anyone but the owner. Theft spends Elek, decrypts every past SDP, and impersonates the Pulse ID. |
| Elek on the main, change, and royalties addresses | Elektron UTXOs. Change key is `SHA256(mainPriv \|\| "p2fk-change")`. Royalties key is `SHA256(mainPriv \|\| "p2fk-royalties")` in `deriveChangeKeyPair` / `buildAndBroadcast` (`src/signaling/txBuilder.js`) | A thief of the main key. The change key alone does not reveal the main key. |
| Encryption public key (`pkx`, `pky`) | Pulse ID text and QR; inside every RING plaintext; compressed form in the scriptSig the first time the main address is spent | It is a public capability. Knowing it is enough to encrypt a forged RING. It is not a secret, and it must not be described as one. |
| Signaling address | Pulse ID, every signal's dust outputs, explorer history | A stable pseudonym. Knowing it reveals the call graph. It becomes an encryption capability after the main address spends (public key in the scriptSig). |
| SDP (offer and answer) | ECIES ciphertext in the transaction, archived | The peer, and anyone who later has the recipient private key. Contains candidates (IPs), `a=ice-ufrag`, `a=ice-pwd`, `a=fingerprint`, `a=setup`. |
| Media | DTLS-SRTP on the ICE path. Not stored by Pulse except voicemail. | A party who completed DTLS with the accepted fingerprint. A TURN relay sees sizes and timing, not plaintext, unless the relay is doing more than relaying. |
| Voicemail and greeting | IndexedDB `pulse-mobile`, stores `voicemails` and `blobs`, unencrypted (`src/storage/voicemail.js`, `src/storage/settings.js`) | Anyone who can read this origin's IndexedDB. |
| Contacts, call history, display name, debug log | `localStorage` keys `pulse_contacts`, `pulse_call_history`, `pulse_display_name`, `pulse_call_debug_log` | Same origin. This is the local social graph, with addresses and timestamps. |
| Presence | HTTP poll every 4 seconds | The explorer operator, and anyone who can see that TLS session's client address. |

# Adversaries

The brief's adversary is the one used here. Mapped onto this code:

| Adversary | What they can already do against this code |
| --- | --- |
| Mempool archivist, including a peer who stores transactions after eviction | Read every plaintext field in F-04. Store every ciphertext forever. Replay the ciphertext in a new transaction (F-09). Cannot read SDP without the private key. |
| Party who knows a target's Pulse ID (address + pkx + pky), which is the QR | Encrypt a forged RING. Impersonate any saved contact (F-01). Enumerate the target's calls (F-04). |
| Party who knows only the address | Enumerate calls. Encrypt to the target only after the main-address public key appears in a spend, or from some other copy of the Pulse ID. |
| Explorer operator (default `https://mempool.elektron-net.org/api`) | Bind IP to address while the app is open (F-05). Omit, delay, or invent the JSON the client treats as a transaction. Invention is free signaling. A real Elektron broadcast still costs dust. |
| STUN operator (Google, stunprotocol.org) | See the reflexive address and the time of the call. They do not see the Pulse ID in the STUN packet. Correlation with mempool timing is a hypothesis (F-10). |
| TURN operator (default Open Relay host baked into `src/config/ice.js`) | See both peers when ICE selects a relay. See duration, sizes, and IPs. Cannot decrypt SRTP by being the relay. The fallback username and credential are in the client on purpose; they are not a private secret. Do not reuse them for a private relay. |
| Caller or callee who is malicious, or who published a mismatched Pulse ID | The peer is supposed to see your SDP, including your public IP. A mismatched key lets them see it while the UI shows someone else (F-03). |
| Person with a temporarily unlocked device, or a script on `https://neptunemonk.github.io` | Read the WIF, contacts, history, and voicemail (F-06, F-12). |
| Passive Wi-Fi observer | Sees connections to the explorer host, to STUN (often plaintext UDP), and to `turn:` (not `turns:`). Does not see the signaling address inside HTTPS. |

# Attack Surfaces

1. **Elektron transactions and the public mempool.** Dust values, output order, input scriptSigs, ciphertext length, timestamps.
2. **The explorer HTTP API** used for UTXOs, raw transactions, broadcast, balance, and the 4-second address poll. Optional websocket if `REACT_APP_MEMPOOL_WS` is set. It is empty in the default and in the inspected bundle.
3. **The browser origin** `https://neptunemonk.github.io`, including other Pages projects, extensions, and an unlocked device.
4. **WebRTC ICE** to the configured STUN and TURN servers, and the candidates embedded in the SDP by `createOffer` / `createAnswer`.
5. **Out-of-band Pulse ID** (QR, paste, manual address and key fields). This is the trust root for "who I meant to call." The app does not check that the key matches the address.
6. **Local stores**: `localStorage`, `sessionStorage` (`pulse_fee_rate`), IndexedDB.
7. **The build**. Create React App inlines `REACT_APP_*`. The workflow passes TURN and mempool values as Actions `vars`, which become public in the bundle. Empty TURN vars keep the defaults in `src/config/ice.js`.

# Findings

## F-01 — Incoming caller identity is not authenticated

- **Finding:** A RING is accepted if it decrypts under the local private key and parses as `RING:`. The displayed caller is the address and name taken from that plaintext, not from a signature and not from the key that paid for the transaction. The DTLS fingerprint the callee will accept is the fingerprint in the attacker's offer.
- **Severity:** CRITICAL
- **Status:** VERIFIED
- **Evidence:** `broadcastRing` builds `RING:<callerAddress>|<callerPKX>|<callerPKY>|<compressed sdp>` (`src/signaling/webrtcPhone.js`, about lines 166–169). `buildSignedPayload` (`src/signaling/p2fk.js`, about lines 103–118) puts a recoverable Bitcoin message signature in front of that string, inside the ciphertext. `stripSigPrefix` (about lines 193–232) removes an 88-character signature if the `SIG` prefix is present, and returns the bytes unchanged if the prefix is absent. `decryptCallSignal` (about lines 298–334) calls `stripSigPrefix` and then splits on `RING:`. Nothing in the repository recovers a public key or compares one to `callerPKX` / `callerPKY`. `PulseApp`'s monitor (about lines 80–129) overwrites the sender with `decrypted.callerAddress` and the keys with `decrypted.callerPKX` / `callerPKY`, then `findContact` resolves the display name from that address. `answerIncomingCall` (`src/components/ActiveCall.js`, about lines 388–461) encrypts the answer to those embedded keys. `IncomingCallAlert` shows `caller.urn`, which for a saved contact is the contact's name. The paying input is not shown.
- **Attack prerequisite:** The target's encryption public key. Sources that are enough: a Pulse ID they shared, or the compressed public key in a P2PKH scriptSig from a previous spend of their main address. `buildAndBroadcast` signs legacy P2PKH inputs (`src/signaling/txBuilder.js`). The first call that spends the main address publishes that key. The address alone, seen as a recipient output before any spend, is not enough to encrypt. Broadcasting the forged RING costs one signaling transaction (see F-11). An explorer that the target trusts can inject the JSON without a real transaction (F-05).
- **Information exposed:** The target sees a call from a contact of the attacker's choosing. If they accept, their answer SDP (public IP, ICE credentials, DTLS fingerprint) is encrypted to the attacker's key, and the media session is with the attacker. The real contact is not on the path.
- **Impact:** The person on the screen is not the WebRTC peer. DTLS authenticates the attacker's certificate because that is the fingerprint in the offer the callee accepted. This is a full call impersonation, not a metadata leak.
- **Recommended mitigation:** After decrypt, require the `SIG` prefix. Recover the public key from the existing Bitcoin message signature over the same bytes `buildSignedPayload` signs (single SHA-256 of the salted message, uppercase hex, then the Bitcoin signed-message hash inside `bitcoinMessageSign`). Require that key to equal the claimed `pkx`/`pky`, and require the claimed address to be the P2PKH of that key. If the address is a saved contact, require the saved `pkx`/`pky` to match. Reject unsigned payloads. The backwards-compatible branch in `stripSigPrefix` that returns the buffer unchanged is the impersonation path. Do not authenticate by comparing the input address to the contact: a legitimate spend is often the change address (`deriveChangeKeyPair`), which the peer cannot know. The signature is made with the main WIF even when the input is change. Keep RING, mempool, ANSW, and WebRTC. Do not replace ECIES for this bug.
- **Implementation priority:** PRE-PUBLIC-RELEASE
- **Affected files:** `src/signaling/p2fk.js` (`buildSignedPayload`, `bitcoinMessageSign`, `stripSigPrefix`), `src/signaling/webrtcPhone.js` (`decryptCallSignal`, `broadcastRing`), `src/pages/PulseApp.js` (monitor callback), `src/components/ActiveCall.js` (`answerIncomingCall`), `src/components/IncomingCallAlert.js`

## F-02 — The caller does not bind the ANSW, or the DTLS fingerprint, to the dialed Pulse ID

- **Finding:** While waiting, the caller decrypts any ANSW paid to their address and calls `applyAnswer` on it. The dialed contact is not consulted. The fingerprint that DTLS will pin is the one in that answer.
- **Severity:** HIGH
- **Status:** VERIFIED for the missing check. Whether a third party who cannot read the offer can still produce an answer SDP that `setRemoteDescription` accepts is **REQUIRES TESTING**.
- **Evidence:** `initiateOutgoingCall` in `src/components/ActiveCall.js` (about lines 319–344) ignores signals whose input addresses include `userAddress`, then on `signal.type === 'ANSW'` decrypts and, if the plaintext type is `ANSW`, sets `answerAppliedRef` and calls `applyAnswer`. `contact.address` is not compared. `decryptCallSignal` returns no sender key for an ANSW (`ANSW:` is only the compressed SDP, `broadcastAnswer` about lines 189–191). The duplicate guard runs before `await decryptCallSignal`, and the flag is set after that await, so two ANSW callbacks can both pass the guard. The later successful `applyAnswer` wins. A failed `applyAnswer` sets the flag back to false (about lines 340–343), so a garbage answer does not block a later one. `compressSDP` keeps `a=fingerprint` and `a=setup` (about lines 44–45). The browser checks the DTLS certificate against that fingerprint. Pulse never checks the fingerprint against a key it already knew.
- **Attack prerequisite:** For a blind forged ANSW: ability to broadcast a 548-lepton transaction encrypted to the caller, plus an SDP the browser will accept as an answer to an offer the attacker has not read. **Hypothesis:** Chrome audio offers are stable enough (mid, opus payload type) that a hand-built answer sometimes applies. That hypothesis is not confirmed. For a forged ANSW after the attacker has read the real offer: see F-03 (mismatched Pulse ID) or a stolen callee key. Those cases do not need the hypothesis.
- **Information exposed:** If a forged answer is applied, the caller sends media to the attacker and the UI still shows the dialed contact (`ActiveCall` renders `contact.urn`). ICE credentials and the caller's candidates were already inside the RING, encrypted to whoever's key was on the contact record.
- **Impact:** Outgoing calls have no end-to-end check that the media peer is the Pulse ID that was dialed. DTLS is doing its job against a network attacker who does not control the SDP. It does not repair a substituted ANSW.
- **Recommended mitigation:** Same signature requirement as F-01, on the ANSW plaintext, before `applyAnswer`. The recovered public key must be the dialed contact's key. Put a call id or the offer's `a=ice-ufrag` inside the signed ANSW so a captured answer cannot be applied to a later offer. Set the "answer already applied" flag before the first await, or ignore every ANSW whose recovered key does not match, including concurrent ones. Do not treat the last dust output as proof: any sender can write the contact's address there. Do not replace the WebRTC stack.
- **Implementation priority:** PRE-PUBLIC-RELEASE
- **Affected files:** `src/components/ActiveCall.js` (`initiateOutgoingCall`), `src/signaling/webrtcPhone.js` (`broadcastAnswer`, `decryptCallSignal`, `applyAnswer`, `compressSDP`), `src/signaling/p2fk.js`

## F-03 — A Pulse ID is not required to be one key

- **Finding:** The address and the encryption point are stored and used independently. A contact can name one person's address and another person's public key. The RING is then encrypted to the second person and the dust output pays the first. The first person's client cannot decrypt. Anyone watching that address on the public mempool can fetch the transaction. The second person can decrypt the offer, build a matching answer, and pass F-02's check as it stands today.
- **Severity:** HIGH
- **Status:** VERIFIED
- **Evidence:** `decodePulseId` / `normalize` in `src/contacts/pulseId.js` (about lines 59–69) requires a non-empty address and two 64-hex strings. It does not check that the point is on the curve or that `HASH160(compressed(pubkey))` equals the address. The manual form in `src/pages/PulseApp.js` (`submitContact`, about lines 282–291) only checks that the three fields are non-empty. `addContact` (`src/contacts/contacts.js`) stores them as provided. `broadcastRing` encrypts to `contact.pkx`/`contact.pky` and passes `contact.address` as the recipient output. `publicKeyFromPKXY` (`src/crypto/ecies.js`) concatenates `04 || x || y` and the curve check happens later inside `eciesEncrypt`, not at import. Legitimate IDs created by `PulseIdCard` / `encodePulseId` are one key, because `loadOrCreateIdentity` derives the address and `pkx`/`pky` from the same WIF (`src/storage/keys.js`). The hole is import and the manual form, not ID generation.
- **Attack prerequisite:** The user saves a Pulse ID or a pasted record where `a` and `x,y` do not match. A QR photographed in person from `PulseIdCard` matches. A pasted link, a relayed link, or the manual fields do not have to.
- **Information exposed:** The full offer SDP, including the caller's candidates and ICE credentials, to the holder of the mismatched key. The subsequent ANSW is theirs.
- **Impact:** Outgoing-call interception that does not depend on guessing an SDP. The UI shows the name stored on the poisoned contact.
- **Recommended mitigation:** On every import and immediately before `broadcastRing`, compute the P2PKH address of the compressed point and require equality with `a`. Reject points that are not on secp256k1. Show the address and a short fingerprint of the key on the contact so two people can compare them out of band. That check preserves the current QR. It rejects only inconsistent records. Safety numbers beyond the address match are FUTURE HARDENING, not required to close this bug.
- **Implementation priority:** PRE-PUBLIC-RELEASE
- **Affected files:** `src/contacts/pulseId.js` (`normalize`), `src/contacts/contacts.js` (`addContact`), `src/pages/PulseApp.js` (`saveIdText`, `submitContact`), `src/components/ActiveCall.js` (`broadcastRing` call)

## F-04 — The call graph, direction, and rough size are public, and the address does not rotate

- **Finding:** Every signal publishes the long-term address of the counterparty and of the sender, and publishes whether the transaction is a RING or an ANSW. The signaling address is permanent. Prune does not remove an archive.
- **Severity:** HIGH
- **Status:** VERIFIED
- **Evidence:** `RING_DUST = 547` and `ANSW_DUST = 548` (`src/signaling/webrtcPhone.js`, lines 22–23). `decodeCallSignal` classifies on those values before decrypt (about lines 215–221). If both values appear, the code treats the transaction as a RING. `buildPrivateMessageTransaction` appends the recipient address and then the sender's main address (`src/signaling/p2fk.js`, about lines 165–176). `buildAndBroadcast` writes those outputs in order at the dust value, and writes change only when it is strictly greater than dust (change equal to dust is bumped by one lepton, `src/signaling/txBuilder.js`, about lines 327–360). So the last 547- or 548-lepton output is the sender's main address, and the one before it is the recipient, except for a negligible address collision with a payload chunk. The input can be the change or royalties address, so the input is a worse identity signal than the last dust output. The sender echo is still the long-term address even when change pays the fee. `loadOrCreateIdentity` creates one key and reuses it (`src/storage/keys.js`). There is no rotation code. The `SEC` header and the decimal length are outside the ciphertext, inside the P2FK bytes, so an observer who base58-decodes the dust outputs sees `SEC` and the ciphertext length. `compressSDP` does not pad to a fixed size. **Hypothesis:** video calls are distinguishable from audio calls by output count, because a second m-line and extra candidates survive compression. Exact thresholds are **REQUIRES TESTING**. README "Privacy and signaling" says these transactions are not a record the application stores, and that prune removes chain history after about 137 days. Both sentences can be true of Pulse's own disk and of pruning nodes, and false of the adversary in this review. README "Encryption" says the network sees ciphertext. The network also sees the graph.
- **Attack prerequisite:** Ability to read the mempool or an archive. No target key is required to build the graph. A known Pulse ID is required only if the question is "who did this person call" rather than "list every Pulse call."
- **Information exposed:** Who signaled whom, which direction, when the transactions propagated, and a size that tracks SDP complexity. Not the SDP contents. Not the hangup time: nothing in the protocol publishes a hangup, so duration is not on chain unless a TURN relay logs the allocation (F-10).
- **Impact:** Permanent social graph for a product that reads as a private phone. The 547/548 values are a network-wide Pulse detector. Address reuse is what makes the rows join across days.
- **Recommended mitigation:** Tell users, in the product and in the README, that counterparties and direction are public and that prune is not deletion. That documentation fix is PRE-PUBLIC-RELEASE because the current sentence is the kind of claim other agents will repeat. Using one dust value for both RING and ANSW, and reading the type only after decrypt, removes the direction bit and the global "this is a call" marker as a separate value. Payload size will still correlate with video versus audio until the ciphertext is padded. A stable inbound address is required for the current "watch this address" design. Do not rotate it per call in the MVP. See "Identity Privacy" below. Do not invent a mixer for the MVP.
- **Implementation priority:** PRE-PUBLIC-RELEASE for the honest description and for anyone deciding whether the graph is acceptable. FUTURE HARDENING for a single dust value and size padding.
- **Affected files:** `src/signaling/webrtcPhone.js` (`RING_DUST`, `ANSW_DUST`, `compressSDP`, `decodeCallSignal`), `src/signaling/p2fk.js` (`buildPrivateMessageTransaction`, `encodePayloadToAddresses`), `src/signaling/txBuilder.js` (`buildAndBroadcast`), `README.md`, `src/storage/keys.js`

## F-05 — The explorer learns who is online, and its JSON is trusted as a transaction

- **Finding:** With the app open, the browser requests that browser's signaling address from the configured explorer every 4 seconds. Signal handling trusts the JSON body. It does not recompute a txid or check input signatures.
- **Severity:** HIGH
- **Status:** VERIFIED
- **Evidence:** `createCallMonitor` (`src/signaling/webrtcPhone.js`, about lines 408–431) `fetch`es `addressTxsUrl(myAddress)` immediately and on a 4-second interval. `addressTxsUrl` defaults to `{MEMPOOL_API}/address/{address}/txs` (`src/config/chain.js`, about lines 133–137). The default base is `https://mempool.elektron-net.org/api`. The inspected Pages bundle contains that host. `processTx` passes the parsed object to `decodeCallSignal`, which reads `tx.vout`, `tx.vin`, and `tx.txid`. There is no raw-hex check. `buildAndBroadcast` also `fetchUtxos` for the main address, the change address, and the royalties address in one shot (`src/signaling/txBuilder.js`, about lines 183–190), so a send links those three addresses at the explorer even when the royalties address has never been paid. `getChangeAddress` stores `pulse_change_${mainAddr}` locally. `SignalingKeyStatus` loads main and change balances on view. The workflow does not set `REACT_APP_MEMPOOL_WS`. The websocket path sends `{"track-address": myAddress}` if a URL is configured (about lines 382–388). The poll `fetch` does not set `cache: 'no-store'`. Whether the live explorer's cache headers can replay a stale mempool view is **REQUIRES TESTING**.
- **Attack prerequisite:** Operate the explorer the user is built against, or terminate TLS to it. A random Elektron peer does not see the browser's poll. They do see the same transactions once they propagate.
- **Information exposed:** IP address, the Pages origin (the `Origin` header on the fetch), the signaling address, the change and royalties addresses when a call is sent, and the fact that the app is open. A lying explorer can deliver a forged RING or ANSW with no Elek cost. The user's client will decrypt it if it was encrypted to them.
- **Impact:** The default infrastructure operator has a live directory of open Pulse clients. They can also skip the dust cost of F-01, F-07, and F-11. Users who run their own explorer move this trust to themselves, which is the right long-term host, and they still have the F-01 problem against the real mempool.
- **Recommended mitigation:** Document this trust in the UI next to the signaling key. Prefer a user-run explorer before a large user base, without adding a Pulse backend (the README already says that). Optionally fetch `/tx/{txid}/hex` and check the txid and that the output values match the JSON before ringing or applying an SDP. That check removes free injection. It does not remove a paid mempool forgery, which F-01 still has to stop. Polling will always reveal presence to whoever answers the request.
- **Implementation priority:** PRE-PUBLIC-RELEASE for the documentation and for not describing the explorer as a dumb pipe. Verifying hex is PRE-PUBLIC-RELEASE if the public explorer stays the default. A self-hosted explorer is FUTURE HARDENING for users who want a different operator, not a protocol change.
- **Affected files:** `src/signaling/webrtcPhone.js` (`createCallMonitor`), `src/signaling/chainExplorer.js`, `src/config/chain.js` (`getMempoolApiBase`, `addressTxsUrl`), `src/signaling/txBuilder.js` (`buildAndBroadcast`), `src/components/SignalingKeyStatus.js`, `.github/workflows/pages.yml`

## F-06 — One long-term private key sits in plaintext localStorage on a shared GitHub Pages origin, and signaling has no forward secrecy

- **Finding:** The same secret spends funds, decrypts every past and future signal, and is the identity. It is stored unencrypted. The production origin is shared with every other Pages site of `neptunemonk`. Compromise of the key decrypts archived SDPs. It does not decrypt archived SRTP.
- **Severity:** HIGH
- **Status:** VERIFIED
- **Evidence:** `STORAGE_KEY = 'pulse_signaling_wif'` and `loadOrCreateIdentity` / `importIdentity` / `exportWif` in `src/storage/keys.js` (lines 15–52). The README says the key is not encrypted at rest. `SignalingKeyStatus` copies `exportWif()` to the clipboard (about lines 86–88). `ActiveCall` receives `wif` and `privateKeyBytes` as props. `package.json` `homepage` and `.github/workflows/pages.yml` publish to `https://neptunemonk.github.io/Pulse-Mobile/`. Browsers key `localStorage` and IndexedDB by origin (scheme, host, port), not by path. Other project sites under `neptunemonk.github.io` can read this WIF. The inspected HTML response had no Content-Security-Policy. There is no passphrase, no wipe control, and no rotation. `ECPair.makeRandom` in `generateNewWallet` runs once. `deriveChangeKeyPair` and the royalties derivation mean the main WIF also reveals those child keys. The reverse is not true. ECIES uses this same long-term key as the recipient key (`eciesDecrypt`). There is no per-call key and no ratchet. `compressSDP` keeps candidates, `a=ice-ufrag`, `a=ice-pwd`, and `a=fingerprint`, so a later decryption of the archive yields those fields and the propagation time. It does not yield the DTLS private key. Media forward secrecy is the browser's, and only for the SRTP. A party who has the WIF during the call can also place their own authenticated signals once F-01 is fixed, and can place them today without that fix.
- **Attack prerequisite:** Script execution on `https://neptunemonk.github.io` (another Pages project, a compromised project, or an extension with access to that origin), or a temporarily unlocked device, or a stolen backup of the browser profile, or the clipboard after "Copy WIF".
- **Information exposed:** The WIF, hence all archived SDP metadata for this identity, the Elek balance, and the ability to impersonate the user indefinitely. Voicemail blobs on the same origin (F-12).
- **Impact:** One local read is a permanent break of signaling confidentiality and of the identity. Publishing on `github.io` makes "local" include every other site on that host. A dedicated domain does not fix an unlocked device. It does remove the other-project path, which is specific to this deploy.
- **Recommended mitigation:** Before real users are pointed at the Pages URL, serve Pulse from an origin that hosts nothing else. Keep the WIF out of a world-readable backup control, or gate the backup behind an explicit warning that is already half-present ("treat this like a password"). A device passphrase that wraps the WIF is PRE-PUBLIC-RELEASE if the threat includes an unlocked device left alone. WebCrypto non-extractable keys do not fit the current design, because `bitcoinjs-lib` has to sign with the raw key. Key separation (a funding key distinct from the identity key) stops the scriptSig of a call from being the encryption key. That is the right FUTURE HARDENING, and it does not require a new network. Forward secrecy for signaling means a ratchet so old envelopes cannot be opened with the current key. That is FUTURE HARDENING. Do not block the authentication fix on a ratchet. Rotation after suspected theft is a new Pulse ID plus telling contacts. It does not hide envelopes already archived under the old key.
- **Implementation priority:** PRE-PUBLIC-RELEASE for the origin and for not recommending the current storage as safe against a shared `github.io` origin or an unlocked device. FUTURE HARDENING for a ratchet and for key separation.
- **Affected files:** `src/storage/keys.js`, `src/components/SignalingKeyStatus.js`, `src/components/ActiveCall.js`, `src/signaling/txBuilder.js` (`deriveChangeKeyPair`, royalties seed), `src/crypto/ecies.js`, `package.json`, `.github/workflows/pages.yml`, `public/index.html`

## F-07 — The answering machine auto-answers unauthenticated RINGs and spends the user's Elek

- **Finding:** If "accept calls" is off and the answering machine is on, every RING that passes the 10-second per-sender filter becomes a full answer: an ANSW transaction, a WebRTC session, and a recording. Default settings leave this off.
- **Severity:** HIGH
- **Status:** VERIFIED
- **Evidence:** `DEFAULT_SETTINGS` in `src/storage/settings.js` has `accept_calls: true` and `answering_machine_enabled: false`. The branch in `src/pages/PulseApp.js` (about lines 146–180) runs when accept is false and the machine is true. It does not look at a signature or a contact allowlist. It sets `activeCall` with `answeringMachine`, which mounts `ActiveCall`, which calls `answerIncomingCall` and `broadcastAnswer`. That spends dust and fees from the local wallet and gathers ICE, so the caller's offer (or a forged offer, F-01) receives the user's candidates. The recording is stored by `addVoicemail` as a plaintext blob.
- **Attack prerequisite:** The user has enabled the answering machine. The attacker can deliver a RING (F-01 or F-09). Each attempt costs the attacker one signal unless the explorer injects it (F-05). It costs the user one ANSW.
- **Information exposed:** The user's public IP and ICE credentials, an Elek debit, and a recording of whatever the remote side sends. The remote side is the forged caller if F-01 is open.
- **Impact:** Unattended spending and unattended media exposure. With F-01 unfixed, the machine will talk to anyone who can encrypt to the user, while the log shows the impersonated name.
- **Recommended mitigation:** Do not auto-answer unless the RING signature matches a saved contact (the F-01 check). Keep the default off. Show a visible "this will spend Elek and answer by itself" state in `CallSettings`. A global rate limit belongs with F-11.
- **Implementation priority:** PRE-PUBLIC-RELEASE
- **Affected files:** `src/pages/PulseApp.js`, `src/components/ActiveCall.js`, `src/components/CallSettings.js`, `src/storage/settings.js`, `src/storage/voicemail.js`

## F-08 — ECIES is unauthenticated AES-256-CBC with a custom KDF

- **Finding:** The construction is confidentiality under a long-term secp256k1 key, not authenticated encryption, and not a modern KDF. The missing sender check (F-01) is a larger problem than replacing the cipher. The inner signature, once it is required, also rejects modified plaintext.
- **Severity:** MEDIUM
- **Status:** VERIFIED for the construction. A practical padding oracle or a browser timing attack was not demonstrated (**REQUIRES TESTING** / hypothesis, and the network does not return decrypt errors to the sender).
- **Evidence:** `src/crypto/ecies.js`. Curve: secp256k1 via `@noble/secp256k1` (`Point.fromHex`, `getPublicKey`, `Point.multiply`). Ephemeral secret: 32 bytes from `crypto.getRandomValues`, rejected if zero or if greater than or equal to the curve order (about lines 97–114). Shared secret: uncompressed point `04 || X || Y`. KDF: `SHA256(SHA256(sharedPoint))` (`deriveAesKey`, `doubleSha256`). Cipher: WebCrypto AES-CBC, random 16-byte IV prepended, PKCS#7 by WebCrypto. Wire format: `tag(65) || iv(16) || ciphertext`. No HMAC, no AES-GCM, no HKDF, and the ephemeral public key is not bound into the KDF. `eciesDecrypt` and `eciesEncrypt` use `Point.multiply` on a BigInt scalar (about lines 108 and 151) rather than `getSharedSecret`. **Hypothesis:** that noble `Point.multiply` path is variable-time in the installed `@noble/secp256k1` 1.7.1. A browser timing attack on it is not claimed. Library versions are pinned in `package.json` (`@noble/secp256k1` 1.7.1, `@noble/hashes` 1.6.1). The `SEC` wrapper (`wrapAsSEC` / the inline copy in `buildPrivateMessageTransaction`) is cleartext framing. Decrypt errors throw. `PulseApp` swallows them. There is no on-chain error oracle. Cofactor 1 removes the small-subgroup issue. IV reuse is not present in the code: a new IV is drawn per encrypt.
- **Attack prerequisite:** For a passive read: the recipient private key (F-06), or a break of the construction that this review did not find. For malleation: ability to edit the ciphertext and still produce valid PKCS#7 and a plaintext the parser accepts. Without the key, that is blind. Once F-01 requires the signature over the whole plaintext, blind edits fail closed.
- **Information exposed:** Nothing beyond F-04 and F-06 for a passive observer. The construction does not add sender authentication. Anyone with the public key can produce a ciphertext that decrypts. That is normal ECIES, and it is why the signature has to be checked.
- **Impact:** Not IND-CCA. Acceptable as the confidentiality layer for an MVP if, and only if, unsigned or badly signed plaintexts are rejected and replay is bounded (F-09). Replacing it with AES-GCM would break bit-compatibility with the Cthulhu SUP envelope. This product does not talk to Cthulhu (see `docs/EXTRACTION_REPORT.md`). A future cipher change is allowed. It is not the fix for F-01.
- **Recommended mitigation:** Leave the envelope in place for the authentication patch. Add the signature check first. If the cipher is ever changed, use an AEAD and bind the ephemeral public key into the KDF, and version the `SEC` payload so old envelopes still decrypt. Switch scalar multiplication to the library's constant-time shared-secret API when someone touches `ecies.js`. Do not do that refactor in the same change as the signature check.
- **Implementation priority:** FUTURE HARDENING for the cipher and the scalar API. The signature half is F-01, which is PRE-PUBLIC-RELEASE.
- **Affected files:** `src/crypto/ecies.js` (`eciesEncrypt`, `eciesDecrypt`, `deriveAesKey`, `wrapAsSEC`, `unwrapSEC`), `src/signaling/p2fk.js` (inline `SEC` framing, about lines 150–160)

## F-09 — A captured RING can ring the phone again, including as the original caller

- **Finding:** There is no timestamp, no single-use nonce, and no binding of an ANSW to a specific offer. The same ciphertext in a new transaction is a new signal. Signature verification alone will not stop this, because a genuine RING already carries a valid signature.
- **Severity:** HIGH
- **Status:** VERIFIED for the client behavior. Whether a replayed offer still completes ICE is **REQUIRES TESTING**. The incoming-call UI does not depend on that.
- **Evidence:** The salt is `-Math.floor(Math.random() * 99999)` (`src/signaling/p2fk.js`, line 138). It is stripped by `/<<-?\d+>>$/` in `decryptCallSignal` and never stored. `seenTxids` in `createCallMonitor` is an in-memory `Set` keyed by txid, so a new transaction id passes, and a reload starts empty. Confirmed transactions are skipped (`if (tx?.status?.confirmed) continue`, about line 419), so a replay has to be a new unconfirmed transaction, not the old txid. `PulseApp` suppresses the same `signal.from` for 10 seconds (about lines 89–91). `signal.from` is the first input address (`decodeCallSignal`, about lines 230–235), which the replayer chooses. A different funding address bypasses the 10 seconds. The decrypted `callerAddress` is still the original caller, so `findContact` shows that contact's name. An ANSW replay is encrypted to the original caller. **Hypothesis:** `setRemoteDescription` rejects it when the new offer's m-lines do not match. The race in F-02 matters if it does not reject.
- **Attack prerequisite:** A copy of a previous RING transaction (public) and enough Elek to publish a new transaction whose dust outputs carry the same `SEC` bytes and pay the same recipient. The attacker does not need the recipient's private key for a straight replay. They need it only to mint a fresh impersonation (F-01).
- **Information exposed:** A false incoming call from the original caller. If the user accepts, their client builds a real answer to the old offer and encrypts it to the key embedded in that offer (the original caller, unless the original RING was already a forgery). The replayer does not learn the answer unless they are that caller.
- **Impact:** Harassment that wears a trusted name, for as long as archives exist. After F-01 is fixed, this is the remaining impersonation of a past caller. It is not, by itself, a media MITM by a third party.
- **Recommended mitigation:** Put a creation time and a random id inside the signed region. Reject envelopes outside a short window (a few minutes, matched to mempool propagation, not to block confirmation). Remember accepted ids for that window in `sessionStorage` or memory. Put the offer's ice-ufrag or the RING's id into the signed ANSW (F-02). Keep the 10-second filter as a UI debounce, not as the security control. The salt can stay as padding. It is not a nonce. `Math.random` is fine only while nobody treats the salt as unguessable.
- **Implementation priority:** PRE-PUBLIC-RELEASE
- **Affected files:** `src/signaling/p2fk.js` (salt, `buildSignedPayload`), `src/signaling/webrtcPhone.js` (`decryptCallSignal`, `createCallMonitor`), `src/pages/PulseApp.js` (`recentRef`)

## F-10 — WebRTC embeds host and server-reflexive addresses, and the default ICE servers are third parties with a shared TURN credential

- **Finding:** The peer connection asks for every default candidate and writes them into the SDP that is archived under the long-term key. There is no relay-only switch. STUN is Google plus stunprotocol.org. TURN falls back to a public relay over `turn:` with a credential compiled into the client.
- **Severity:** MEDIUM
- **Status:** VERIFIED for the configuration and for what `compressSDP` keeps. Which browsers substitute mDNS `.local` host candidates is **REQUIRES TESTING**.
- **Evidence:** `createMediaConnection` constructs `RTCPeerConnection` with only `iceServers` (`src/signaling/webrtcPhone.js`, line 72). No `iceTransportPolicy`. `createOffer` and `createAnswer` wait up to 5 seconds for gathering and then send `localDescription.sdp`. `compressSDP` keeps `a=candidate`, `a=ice-ufrag`, `a=ice-pwd`, `a=fingerprint`, and the `o=` line. `getIceServers` (`src/config/ice.js`) always adds `stun:stun.l.google.com:19302`, `stun:stun1.l.google.com:19302`, `stun:stun2.l.google.com:19302`, and `stun:stun.stunprotocol.org:3478`. If `REACT_APP_TURN_URL` is missing or empty, the URLs are `turn:openrelay.metered.ca:80`, `:443`, and `:443?transport=tcp`, with the fallback username and credential on lines 38–39 of `src/config/ice.js`. The inspected bundle `main.2e137422.js` contains those STUN hosts, those `turn:` URLs, and that same fallback username and credential as string literals. It does not contain `turns:` or `iceTransportPolicy`. `.github/workflows/pages.yml` passes `REACT_APP_TURN_URL`, `REACT_APP_TURN_USERNAME`, and `REACT_APP_TURN_PASSWORD` from Actions `vars`. Empty vars are falsy in `getIceServers`, so the defaults apply. Those vars are not a secret store: Create React App inlines them. A private relay password placed in `vars` would be world-readable in the bundle and should be rotated if it is reused anywhere else. The value that is actually in the bundle today is the public relay default, not a private key. This report does not reprint it.
- **Attack prerequisite:** For the peer (or F-01/F-03 attacker) to learn the public IP: they can decrypt the SDP. A mempool observer cannot, without the private key. For Google or the TURN operator: the client talks to them during the call. For a LAN observer: STUN is typically plaintext UDP, and the configured TURN URIs are `turn:` rather than `turns:`. **Hypothesis:** a LAN observer can see the reflexive address in STUN and may see a TURN peer address. That packet capture was not done.
- **Information exposed:** To the decrypting peer: host candidates if the browser emits them, server-reflexive address, relay address if used, ICE ufrag and password, DTLS fingerprint. To STUN operators: the user's public IP and the time. To the TURN operator, when a relay is selected: both sides' allocation metadata and packet sizes. ICE prefers host and srflx, so the relay is the fallback, not the usual path. The shared credential means every Pulse user shares one public relay's capacity and logging.
- **Impact:** IP address disclosure to the counterparty is inherent to non-relay WebRTC and is archived for the life of the long-term key (F-06). The default relay is an undeclared third party on the media path whenever direct ICE fails. It is operationally fragile (a public demo relay can disappear or log) more than it is a stolen-secret incident.
- **Recommended mitigation:** Add an explicit relay-only choice (`iceTransportPolicy: 'relay'`) for users who would rather reveal their IP to a relay they run than to the peer. Do not make a third-party relay the silent default for a privacy-sensitive build. `REACT_APP_TURN_URL=off` already exists and yields STUN only. Prefer `turns:` if a relay is required. Keep embedding candidates in the SDP. Trickle ICE over a second mempool round is extra metadata and extra fees. It is not required. Document that the peer learns the public IP. mDNS is a browser behavior. Do not claim the app hides LAN addresses until that is tested on Chrome, Firefox, and Safari, including iOS.
- **Implementation priority:** PRE-PUBLIC-RELEASE for an accurate ICE description and for not treating the baked-in relay credential as private. FUTURE HARDENING for a relay-only toggle and a first-party `turns:` relay.
- **Affected files:** `src/config/ice.js` (`getIceServers`), `src/signaling/webrtcPhone.js` (`createMediaConnection`, `createOffer`, `createAnswer`, `compressSDP`), `.github/workflows/pages.yml`, `env.example`

## F-11 — Signaling spam is priced like a call, and the client does little to absorb it

- **Finding:** Anyone who can encrypt to a user can ring them. The main cost is the attacker's dust and fee, not the victim's CPU. The UI shows one incoming call at a time. The 10-second suppressor is per input address.
- **Severity:** MEDIUM
- **Status:** VERIFIED for the control flow. Exact lepton cost of a typical audio SDP is **REQUIRES TESTING** (it depends on candidate count). The order of magnitude below is from the code's chunking, not from a measured call.
- **Evidence:** `encodePayloadToAddresses` emits one output per 20 bytes (`src/signaling/p2fk.js`, about lines 42–55). Each output is 547 or 548 leptons, plus a fee from `buildAndBroadcast` (default at least 3 leptons per virtual byte, minimum 300 leptons, about lines 275–306). A compressed offer is the SDP lines `compressSDP` keeps, plus the `RING:` identity prefix (address, 64-hex `pkx`, 64-hex `pky`), plus about 95 bytes of `SIG` framing, plus the salt, plus an 81-byte ECIES header and PKCS#7. **Hypothesis:** that is on the order of a few dozen to a little over a hundred dust outputs for a normal audio offer, and more for video. That is well under an Elek (1 Elek = 1e8 leptons) and it is the same shape as a real call. `eciesDecrypt` is one scalar multiplication and one AES. `PulseApp` decrypts after the 10-second per-`signal.from` check, so one sender is not decrypted in a loop. A new funding address is decrypted and, if no call is on screen, rings. While `incomingRef` is set, further RINGs return without queuing (about line 116). Decline clears that slot. The answering machine path does not use that slot (F-07). `seenTxids` does not survive reload, so a still-unconfirmed RING rings again on refresh.
- **Attack prerequisite:** The target public key, and either Elek for dust or a compromised explorer (F-05) for a free ring. Decrypt-cost exhaustion of the phone is not the cheap part. The ring is.
- **Information exposed:** That the target is online, if they answer or if their client polls in a visible way. The attacker already knew the public key.
- **Impact:** Harassment and, with F-07, unattended spending. Not a CPU denial of service at mempool prices. Not free, except via a lying explorer.
- **Recommended mitigation:** After F-01, a "contacts only" setting that drops unknown signatures is the proportionate filter and should ship with the signature check (PRE-PUBLIC-RELEASE as a setting, default on for the answering machine, user choice for the ringer). Unknown callers can still ring if the user wants a public Pulse ID. That is an product decision, and it should be explicit. A single global minimum gap between rings is a reasonable extra. Do not try to make ringing impossible. The dust price is the abuse budget.
- **Implementation priority:** PRE-PUBLIC-RELEASE for contacts-only on the answering machine and as an option on the ringer. FUTURE HARDENING for finer rate limits.
- **Affected files:** `src/pages/PulseApp.js`, `src/signaling/webrtcPhone.js` (`createCallMonitor`), `src/signaling/txBuilder.js` (`buildAndBroadcast`), `src/components/CallSettings.js`

## F-12 — Voicemail, history, contacts, and the debug log are plaintext on the origin

- **Finding:** Voice recordings and the local social graph are stored in the clear. The dialer "leave a voicemail" path does not send audio anywhere. The answering machine records remote WebRTC audio into the same store.
- **Severity:** MEDIUM
- **Status:** VERIFIED
- **Evidence:** `addVoicemail` writes `{fromAddress, fromName, direction, createdAt, blob}` into IndexedDB (`src/storage/voicemail.js`). `saveGreeting` writes the greeting blob under `blobs` / `greeting` (`src/storage/settings.js`). `pulse_call_history` stores type, contact name, contact address, timestamp, duration, status, network, up to 100 rows (`src/phone/callHistory.js`). `clearCallHistory` exists and has no caller in `src/`. The history tab in `PulseApp` has no clear control. `pulse_contacts` stores name, address, `pkx`, `pky` (`src/contacts/contacts.js`). `pulse_call_debug_log` stores up to 500 lines, including txids and ICE notes, not the full SDP (`src/phone/callDebugLog.js`). The settings tab can clear the debug log. `PhoneDialer.js` still comments that voicemail is an encrypted DM. `PulseApp.onSendVoicemail` only calls `addVoicemail` with `direction: 'out'`. The migration log is the one that matches the code. A future agent should not "restore" an upload from that comment.
- **Attack prerequisite:** Read access to this origin's storage (F-06), or an unlocked device.
- **Information exposed:** Recorded audio, who was called, when, for how long, and the contact book. Outbound "voicemail" is a local recording that the other party never received.
- **Impact:** Device theft or a same-origin script exposes the contents of calls that were recorded, not only the setup metadata. In-transit media that was not recorded is unaffected.
- **Recommended mitigation:** A wipe for history, voicemail, and logs next to the existing debug-log clear, PRE-PUBLIC-RELEASE, so an unlocked-device incident has a user response. Encrypting blobs with a key wrapped by a passphrase is FUTURE HARDENING and only helps if the passphrase is not also in `localStorage`. Do not upload voicemail to IPFS or a new server to "encrypt it." The current local answering-machine design is the right shape once F-07 is gated on a contact signature.
- **Implementation priority:** PRE-PUBLIC-RELEASE for a wipe and for not advertising local recordings as encrypted. FUTURE HARDENING for encryption at rest.
- **Affected files:** `src/storage/voicemail.js`, `src/storage/settings.js`, `src/phone/callHistory.js`, `src/phone/callDebugLog.js`, `src/contacts/contacts.js`, `src/pages/PulseApp.js`, `src/components/PhoneDialer.js`

## F-13 — Residual client exposure

- **Finding:** Several smaller behaviors are real and should not be mixed into the critical findings.
- **Severity:** LOW
- **Status:** VERIFIED unless a row says otherwise.
- **Evidence:**
  - **QR contents.** `encodePulseId` emits `pulse://id?a=<address>&x=<pkx>&y=<pky>&n=<optional name>` (`src/contacts/pulseId.js`). `PulseIdCard` renders that string as a QR (`qrcode.react`, level M, 168 px) and as selectable text on the main call tab, whenever a call is not active. The QR is the public identity. It does not contain the WIF. A photograph of the main screen is a permanent copy of the encryption key and the address. The optional name is whatever the user typed (`maxLength` 40).
  - **No service worker.** `public/` has `index.html`, `manifest.json`, icons, and `favicon.svg` only. The live `service-worker.js` URL 404s. There is no extra Cache Storage of API responses. Pages cache-control on the HTML and the JS observed during this review was `max-age=600`. The manifest is a standalone PWA shell (`display: standalone`, `scope: "."`). Installed scope does not create a separate `localStorage`. Permissions stay on the origin.
  - **No CSP.** `public/index.html` has no Content-Security-Policy meta tag. The live response headers observed during this review did not include one. GitHub Pages also sent `access-control-allow-origin: *` on the HTML and the JS, which does not expose `localStorage`.
  - **Permissions.** `requestUserMedia` in `src/phone/mediaPermissions.js` is the only `getUserMedia` wrapper. A grant is for the origin, so it is shared with other Pages on that host (F-06). The prompts themselves are normal.
  - **Fingerprinting.** No analytics beacon and no canvas fingerprinting code. WebRTC candidate gathering is the fingerprinting surface, and only during a call. `resolveImageUrl` in `ActiveCall.js` and `IncomingCallAlert.js` will load an `http` or `ipfs.io` URL if a contact `image` is set. The Pulse ID parser never sets `image`. A contact forged in `localStorage` could. **Hypothesis:** a future avatar field on the Pulse ID becomes a request to an attacker URL when the phone rings. Do not add that field without treating it as a network fetch.
  - **Salt and delimiters.** `Math.random` chooses the salt and the P2FK delimiters (`src/signaling/p2fk.js`, lines 34 and 138 and 152–153). Ephemeral keys and IVs use `crypto.getRandomValues`. The salt is not a security nonce (F-09).
  - **Debug and console.** `buildAndBroadcast` `console.log`s the main, change, and royalties addresses. Failed UTXO selection throws an `Error` string that includes those addresses.
  - **Clipboard.** Copy address, copy Pulse ID, and copy WIF use `navigator.clipboard`. Other local apps can read the clipboard after that.
  - **Self-filter gap.** `PulseApp` treats main and change as "own" addresses, not the royalties address. A signal funded only by the royalties key is not classified as self. Decrypt still fails unless the payload was encrypted to this user. Low practical value because users are told to fund the main address.
- **Attack prerequisite:** Physical view of the screen (QR), a later code change (avatar), or devtools (console).
- **Information exposed:** The public Pulse ID from the QR. Local addresses in devtools.
- **Impact:** Shoulder-surfing the main screen captures the capability to ring this user (F-01) and to be called as them only if the WIF were in the QR, which it is not.
- **Recommended mitigation:** Move the QR behind an explicit "show my ID" action before a wide release, so the idle screen is not a standing barcode. Add a CSP that allows only `'self'` when the origin is dedicated. Do not add a service worker that caches explorer responses. Leave `Math.random` alone until the signed timestamp in F-09 exists.
- **Implementation priority:** FUTURE HARDENING, except the QR-on-the-idle-screen choice, which is a small PRE-PUBLIC-RELEASE product decision.
- **Affected files:** `src/components/PulseIdCard.js`, `src/contacts/pulseId.js`, `public/index.html`, `public/manifest.json`, `src/phone/mediaPermissions.js`, `src/components/ActiveCall.js`, `src/components/IncomingCallAlert.js`, `src/signaling/p2fk.js`, `src/signaling/txBuilder.js`, `src/pages/PulseApp.js`

# Metadata Analysis

What a mempool archivist sees on a normal call, without any private key:

| Field | Visible | Required for this protocol |
| --- | --- | --- |
| Recipient signaling address (dust output) | Yes | Yes, while discovery is "poll my address" |
| Sender long-term address (last dust output) | Yes | No. The recipient learns the caller inside the ciphertext. The echo exists so a P2FK indexer and this client can see the sender even when the input is change. |
| Funding input and its scriptSig public key | Yes | A funding input is required to pay. It does not have to be the identity key. Today it often is, and that publishes the encryption key. |
| Direction | Yes, 547 vs 548 | No. The plaintext already starts with `RING:` or `ANSW:`. |
| `SEC` and ciphertext length | Yes | Framing is required for the current decoder. The length leaks size. Fixed padding is optional. |
| Ciphertext bytes | Yes | Yes |
| Propagation time | Yes | Yes, as a side effect of broadcast |
| SDP, IPs, ICE secrets, fingerprint, display name | No | No |
| Hangup and duration | No | No |
| Contact nicknames stored on the device | No | No |

Change outputs link a second address into the same cluster, because change is the only output that is not dust. The royalties address joins the cluster at the explorer when a call is sent, even if it never appears on chain (F-05).

**Hypothesis (REQUIRES TESTING):** output count separates audio from video for current Chrome and Safari. Do not ship a fingerprint claim with a hard byte cutoff until two real SDPs are measured.

Timing that is public is setup timing: RING propagation, then ANSW propagation inside the 90-second client timeout (`ActiveCall`). Correlation of that pair is strong because each transaction names the other party. A global passive adversary who also sees STUN is not required to build the graph. STUN correlation is only needed if the question is "which IP placed this already-public call" without being the explorer and without decrypting the SDP.

# Identity Privacy

**Permanent signaling address.** One WIF, one address, every call (`loadOrCreateIdentity`). That address is the Pulse ID. Contacts dial it. The monitor polls it. Rotation per call would make the published ID stale unless a new directory existed. A directory of fresh addresses is its own metadata channel. For this architecture, the inbound address should stay stable. Users should treat it like a phone number that publishes a call log to anyone who looks, not like a Signal session.

**Should signaling addresses rotate?** Not per call, and not as an MVP patch. Optional rotation is "generate a new identity and give people the new QR." The old address keeps receiving dust until clients stop watching it. Old transactions stay attributable to the old address forever in an archive.

**Long-term correlation.** The address joins every RING and ANSW it sends or receives. The scriptSig of the first main-address spend joins the encryption public key to that address. After that, "knows the address" and "can encrypt a forged RING" are the same fact (F-01). Before that spend, the address reveals the graph and not the key.

**Should encryption keys rotate?** Only as a new Pulse ID, after suspected theft, or as a planned identity change. Rotation does not provide forward secrecy for envelopes encrypted to the old key. Those are already archived. A ratchet would. Do not describe key rotation as forward secrecy.

**Consequences of learning a signaling address.** Query explorer history and future mempool traffic for that address. Read counterparties, direction, times, and sizes (F-04). Watch the address and copy ciphertext into a replay (F-09). After the main key has been spent, or if the learner also has `pkx`/`pky`, encrypt a new RING (F-01) and, if the answering machine is on, force a spend (F-07). They still cannot read other people's envelopes to this address without the private key. They cannot spend the Elek without the private key.

**Contact graph.** The on-chain graph is the call graph, not the full address book. Saved contacts who were never called do not appear on chain. They do appear in `pulse_contacts` (F-12).

**Pulse ID leakage.** The QR and the text are the address, both public-key coordinates, and an optional name. That is the designed out-of-band channel. It is not a payment request and it is not a secret. Showing it on the idle screen widens who gets a copy (F-13).

# Local Device Security

The identity key, the contact book, the call log, the debug log, the greeting, and voicemail are all readable by any script that can run as `https://neptunemonk.github.io`, and by anyone holding an unlocked session. There is no at-rest encryption and no wipe for history or voicemail.

`importIdentity` replaces the WIF in place. The previous identity is gone from the device if it was not copied. There is no confirmation dialog (`src/storage/keys.js`, `SignalingKeyStatus`).

IndexedDB database name is `pulse-mobile`, version 1, stores `blobs` and `voicemails`. It is not encrypted and not origin-isolated from other Pages on the host.

A temporarily unlocked device is enough for the full F-06 impact. The attacker copies one localStorage key and can decrypt the historical archive later, from another computer.

# WebRTC/STUN/TURN

**DTLS fingerprint, end to end.** The fingerprint is carried inside the encrypted SDP and is pinned by the browser for that `RTCPeerConnection`. It is end-to-end authenticated to the Pulse ID only if the SDP was signed by that Pulse ID's key and the peer checked the signature. Today the check does not exist (F-01, F-02). A spoofed RING therefore can MITM the media: the attacker generates the offer, the callee's browser pins the attacker's fingerprint, and DTLS succeeds to the attacker. A spoofed ANSW can MITM the media if the caller's browser accepts the attacker's answer SDP. That second condition is **REQUIRES TESTING** when the attacker has not read the offer, and **VERIFIED** when they have (F-03, or a stolen callee key).

The caller does not verify that the ANSW came from the intended recipient. See F-02.

**What DTLS does protect.** A network attacker who only forwards UDP, and who does not get a substituted SDP accepted, cannot finish DTLS as the peer and cannot decrypt SRTP later by stealing the WIF. ICE ufrag and password in a decrypted live SDP let someone send connectivity checks. They do not reveal the SRTP keys. The fingerprint still has to match.

**Host, srflx, mDNS, relay.** The app never sets relay-only policy and never strips `typ host` or `typ srflx`. Server-reflexive addresses in the archived SDP are the user's public IP, as seen by STUN, delivered to whoever can decrypt. Host addresses depend on the browser. This review did not run Chrome, Firefox, or Safari. Do not claim mDNS protection in user-facing copy until those three are tested. Relay candidates appear only if TURN is configured and the browser gathers them. The default build does configure TURN.

**STUN metadata.** Four STUN servers are hardcoded, three of them Google. They learn IP and time. They do not learn the Pulse ID from the STUN protocol. The explorer poll in the same minute is a separate, stronger link (F-05).

**TURN metadata.** Default URIs are unauthenticated-TLS `turn:` to `openrelay.metered.ca` on 80 and 443. The username and credential in `src/config/ice.js` lines 38–39 are compiled into `main.2e137422.js`. They are the public relay's published defaults. This review found no separate private credential in the repo, the workflow, or the bundle. Do not paste those defaults into a private TURN server. If a later build puts a real password in `REACT_APP_TURN_PASSWORD`, treat the bundle as the disclosure and rotate the password. The relay, when used, sees IP addresses, timing, and packet sizes. It does not see SRTP plaintext by virtue of the TURN protocol.

**Candidate gathering.** Offers and answers are full trickled-into-SDP blobs, with a 5-second cap. Candidates are not sent as later transactions. That is the right shape for this fee model. The cost is a larger first transaction and a larger size oracle (F-04).

# Transaction Security

**Before encryption.** The signed plaintext is:

- RING: `RING:<main address>|<pkx hex>|<pky hex>|<compressed SDP><<-salt>>`
- ANSW: `ANSW:<compressed SDP><<-salt>>`

`buildSignedPayload` prepends `SIG`, a delimiter, the ASCII length `88`, a delimiter, and the 88-character base64 Bitcoin signature. The signature covers the uppercase hex SHA-256 of that salted string, under the prefix `Bitcoin Signed Message` (`bitcoinMessageSign` and `chain.js` `messagePrefix`). The prefix is an application tag. Elektron does not check it. The salt is outside the SDP and inside the signature. No recipient address, expiry, or call id is inside the signed string.

**After encryption, before it hits the wire.** ECIES output is `ephemeral uncompressed pubkey || IV || AES-CBC ciphertext`. That is wrapped as ASCII `SEC`, a separator byte, the decimal ciphertext length, a separator byte, and the ciphertext. `buildPrivateMessageTransaction` builds this wrapper itself. It does not call `wrapAsSEC`, but the bytes match.

**On the wire.** `encodePayloadToAddresses` splits those bytes into 20-byte chunks, pads the last chunk with `0x23` (`#`), and base58check-encodes them with version `0` on mainnet (`getP2fkVersionByte`). Those fake addresses are dust outputs. Then the real recipient address, then the sender's main address, at 547 or 548 leptons. Change, if any, is a larger output to the change address. There is no OP_RETURN in the builder. `decodeCallSignal` still looks for one and prepends it if present. A third party can add an OP_RETURN on their own forged transaction. The decoder will include it. That does not bypass ECIES.

**What distinguishes RING from ANSW without decrypting.** The dust value. The plaintext prefix is encrypted. Size is a secondary distinguisher (F-04). A RING whose change calculation lands exactly on 547 leptons is bumped to 548, so that one transaction contains both values and is still classified as a RING because a 547 output exists. How often change lands on that exact value is **REQUIRES TESTING**. It is a real branch in `buildAndBroadcast`.

**Markers an analyst can scan.** Output value 547 or 548. A run of version-0 addresses. After a base58 decode, the ASCII bytes `SEC`. Sender main address in the last dust output. Recipient in the previous dust output.

# Replay and Spoofing

| Action | Authenticated today | What the receiver does | Media result |
| --- | --- | --- | --- |
| Fresh RING encrypted to the target, claiming a contact's address and the attacker's key | No | Shows the contact, answers to the attacker's key | Session with the attacker if the user accepts or if the machine is on. **VERIFIED.** |
| Fresh ANSW encrypted to the caller, from anyone | No | `applyAnswer` if the type string is `ANSW` | MITM if the SDP is a valid answer to this offer. Blind case **REQUIRES TESTING.** Mismatched Pulse ID case **VERIFIED** (F-03). |
| Replay of a genuine RING in a new tx | The old signature would still verify | Shows the original caller again | UI spoof **VERIFIED.** ICE success **REQUIRES TESTING.** |
| Replay of the same txid | n/a | Dropped by `seenTxids` until reload; after confirmation, dropped by the confirmed filter | No new ring from the same txid while it is confirmed. |
| Replay of an ANSW | No | May apply if it is the first ANSW and the SDP matches | **REQUIRES TESTING.** |
| Garbage ciphertext | n/a | `eciesDecrypt` throws, `PulseApp` ignores it | No ring. |

Spoofing does not require breaking AES. It requires the recipient's public key, which the protocol is built to publish.

The 10-second map and `answerAppliedRef` are UI guards. They are not authentication.

# Secrets and Build Security

Reviewed: the source tree, `.github/workflows/pages.yml`, `env.example`, `.gitignore`, and the live file `https://neptunemonk.github.io/Pulse-Mobile/static/js/main.2e137422.js`.

- No `.env` is committed. `.gitignore` lists `.env`, `.env.local`, and `build/`.
- No WIF-shaped string and no common cloud key prefix was found in the deployed bundle.
- `REACT_APP_*` identifiers are compiled out, as Create React App does. The bundle contains the default explorer origin and the default ICE servers, which means the Pages build did not override them with a private relay.
- TURN username and credential fallbacks are public defaults and are present as literals in that bundle. Cite `src/config/ice.js` lines 36–39. Do not treat them as confidential. Do not reprint them into tickets. If a non-default password is ever shipped through Actions `vars`, rotate it, because the bundle is public. The workflow uses `vars`, not `secrets`. That is correct only because the client has to know the value. It is the wrong place for any credential that should stay server-side. Pulse has no server-side credential today.
- `REACT_APP_ELEKTRON_NETWORK` is not set in the workflow. The client defaults to mainnet (`getChainId` in `src/config/chain.js`).
- Source maps are off in `package.json` and the live `.map` URL 404s.
- No service worker is deployed.
- `npm run build` was not re-run in this review. The live bundle was fetched and scanned. A later push to `main` can change it. The workflow runs on push to `main` and on `workflow_dispatch`.

No private key was found. Nothing in this section needs a credential rotation unless a private TURN password was reused as the public relay password outside this repository. This review cannot see systems outside the repo and the public bundle.

# Pre-Public-Release Requirements

Do not recommend Pulse to real users as a private or authenticated phone until the first four items are done. The mempool path stays.

1. **Require the inner signature** on RING and ANSW. Reject a missing `SIG`. Bind the recovered key to the claimed address and, for an ANSW, to the dialed contact. Then the DTLS fingerprint is bound to the Pulse ID. (F-01, F-02)
2. **Reject inconsistent Pulse IDs** where the public key does not hash to `a`. (F-03)
3. **Put an expiry and an id inside the signed plaintext**, and put the offer id into the signed answer. (F-09, F-02)
4. **Gate the answering machine on a contact-matching signature.** Keep it off by default. (F-07)
5. **Correct the privacy description** in the README and in anything agents tell users: counterparties, direction, size, and timing are public; prune is not deletion; the explorer sees IP and address together; the peer sees the public IP inside the SDP. (F-04, F-05, F-10)
6. **Serve real users from a dedicated origin** before their WIF is created in `localStorage` on `github.io`. Offer a wipe of the key, history, and voicemail. (F-06, F-12)
7. **Decide the ICE default in public.** Either document the shared relay as a third party or build with `REACT_APP_TURN_URL=off` until a relay you operate exists. Do not put a private password in `REACT_APP_TURN_*`. (F-10)
8. **Contacts-only mode** as a user setting, forced for the answering machine. (F-11)

A demo that is clearly labeled "unauthenticated signaling, public call graph" can exist before item 1. A recommendation to real users cannot.

# Future Hardening

These are improvements. They are not substitutes for the list above, and they are not a new protocol.

- One dust value for RING and ANSW, plus padded ciphertext length, to shrink F-04.
- A funding key that is not the identity key, so a scriptSig is not the encryption key.
- A signaling ratchet if archived SDP metadata must survive later theft of the identity key. DTLS already covers the media.
- AEAD instead of AES-CBC, and the constant-time shared-secret API, if `ecies.js` is edited for another reason (F-08).
- Relay-only toggle and `turns:` to a relay the operator controls (F-10).
- Hex-verify transactions before the UI rings, aimed at a lying explorer (F-05). Paid mempool forgeries remain, and F-01 still handles them.
- Passphrase-wrapped local stores for the WIF and voicemail (F-06, F-12).
- Safety number (a short hash of the key) that two people can read aloud, beyond the address-equality check.
- CSP locked to `'self'` on the dedicated origin.
- Hide the idle-screen QR behind a deliberate action (F-13).

Out of scope for a proportionate fix: a new transport, a blockchain mixer, replacing WebRTC, or dropping mempool signaling.

# Top 10 Priorities

1. **PRE-PUBLIC-RELEASE / CRITICAL.** Require a valid inner signature and match the recovered key to the claimed Pulse ID before any ring UI, auto-answer, or `applyAnswer`. (F-01, F-02)
2. **PRE-PUBLIC-RELEASE / HIGH.** Reject Pulse IDs whose `pkx`/`pky` is not the key for address `a`, at import and before encrypting a RING. (F-03)
3. **PRE-PUBLIC-RELEASE / HIGH.** Bind each ANSW to the dialed contact's key and to this offer's id, and close the double-`await` race around `answerAppliedRef`. (F-02)
4. **PRE-PUBLIC-RELEASE / HIGH.** Sign a short expiry into the envelope so a captured RING cannot ring the phone again as the original caller. (F-09)
5. **PRE-PUBLIC-RELEASE / HIGH.** Auto-answer only when that signature matches a saved contact. (F-07)
6. **PRE-PUBLIC-RELEASE / HIGH.** Replace the "network sees ciphertext" and prune-as-deletion wording so the public call graph is an explicit product fact. (F-04)
7. **PRE-PUBLIC-RELEASE / HIGH.** Move off the shared `neptunemonk.github.io` origin before real WIFs are stored there, and add a wipe for the key and local records. (F-06, F-12)
8. **PRE-PUBLIC-RELEASE / HIGH.** Treat the default explorer as a presence log and as an unauthenticated signal source. Say so in the UI. Verify tx hex if that host stays the default. (F-05)
9. **PRE-PUBLIC-RELEASE / MEDIUM.** Stop shipping a shared public TURN password as the silent default. Add relay-only later. Do not claim mDNS hides addresses until it is tested. (F-10)
10. **FUTURE HARDENING / MEDIUM.** Keep AES-CBC for now. Separate the funding key from the identity key, and add a ratchet only if archived SDP metadata must survive later key theft. (F-08, F-06)

## Handoff to Lead

### Immediate findings

- F-01 is the blocker. Incoming calls trust attacker-controlled `callerAddress` / `callerPKX` / `callerPKY` after an optional signature is stripped. The media peer is whoever built the offer. The signature that would stop this is already in the ciphertext (`buildSignedPayload`). `stripSigPrefix` discards it, and the no-prefix path is accepted.
- F-02 is the same hole on the return path. The caller does not check that the ANSW signer is the contact they dialed, so the DTLS fingerprint is not bound to that contact. Blind SDP compatibility is the only open question. Do not wait on that test to land the check.
- F-03 makes outgoing interception reliable without a blind SDP: mismatched address and key. Legitimate QR codes from `PulseIdCard` already match. Rejecting mismatches will not break honest IDs.
- F-04 and F-05 are the privacy brief other agents must not soften. 547 vs 548, output order, permanent addresses, and the 4-second poll are the whole story. IPs are not in the clear on chain.
- F-06 is a deploy problem as much as a crypto problem. `localStorage` on `https://neptunemonk.github.io` is shared by every Pages project of that user. The live bundle is `main.2e137422.js`. It contains the public TURN default and no private key.
- F-07 is F-01 plus an unattended spend, currently off by default.
- F-09 survives a signature check. A real past RING is a valid future ring until an expiry exists.

### Recommended actions

Preserve RING, mempool, ANSW, WebRTC, and the current ECIES bytes. In `decryptCallSignal` (or a function it calls), require the signature, recover the key, and return that key to `PulseApp` and `ActiveCall`. Compare it to the contact. Add a signed timestamp and a call id in the same plaintext `buildSignedPayload` already signs, so verifiers do not have to grow a second crypto stack. Reject Pulse IDs that fail `P2PKH(compressed(pk)) == address`. Gate `answeringMachine` on the same check. Update `README.md` privacy paragraphs in a follow-up that a human asked for. This review was constrained not to edit anything but this file, so the README is intentionally untouched.

Do not authenticate by `signal.from`. That value is the first input, and legitimate inputs are often the change address from `deriveChangeKeyPair`. The main WIF still produces the inner signature in that case.

Do not "fix" voicemail by uploading it. `PhoneDialer.js` has a stale comment about an encrypted DM. The live path is `onSendVoicemail` → `addVoicemail` on this device only.

Specialist docs that were absent, and that should read this file before they write user-facing claims: `docs/agents/ELEKTRON_INTEGRATION.md`, `docs/agents/UX_REVIEW.md`, `docs/agents/INTEGRATION_STATUS.md`.

### Requires real-world testing

- Two funded browsers on Elektron mainnet, which the extraction report also did not run. Confirm a normal call still completes after the signature check, including a second call that spends the change address.
- Whether a forged ANSW that was not derived from the real offer can pass `setRemoteDescription` on Chrome, Firefox, and Safari (F-02).
- Whether a replayed genuine offer still gathers ICE or only produces the incoming UI (F-09).
- mDNS versus raw host candidates on those browsers, and a packet capture of default STUN and `turn:` if LAN metadata is going to be described precisely (F-10).
- Measured dust-output counts for audio and video SDPs, so F-04's size oracle can be stated with numbers (F-11).
- Explorer cache headers on `/address/{addr}/txs`, because the poll does not send `cache: 'no-store'` (F-05).

### Open questions

- Is a public, permanent call graph an accepted product property if the UI says so? The protocol can hide direction (one dust value) without a rewrite. It cannot hide the recipient address while discovery is address polling.
- Will production stay on `neptunemonk.github.io`, or is a dedicated origin available before users are invited?
- Is the public Open Relay an acceptable fallback, or should the public build set `REACT_APP_TURN_URL=off`?
- Should unknown signed callers be able to ring, or is the default contacts-only?
- Are there already archived test RINGs from development identities whose WIFs are sitting in browsers? If yes, those WIFs decrypt those SDPs. This review found none in git.
- Does Elektron mempool policy reject the transaction sizes video SDPs produce? Not tested. `buildAndBroadcast` has no Pulse-specific size cap.

### Files/functions affected

- `src/crypto/ecies.js` — `eciesEncrypt`, `eciesDecrypt`, `deriveAesKey`, `publicKeyFromPKXY`. Confidentiality layer. Do not rewrite it to fix F-01.
- `src/signaling/p2fk.js` — `buildPrivateMessageTransaction`, `buildSignedPayload`, `bitcoinMessageSign`, `stripSigPrefix`, `encodePayloadToAddresses`, `derivePKXPKY`. Signature is created here and discarded later.
- `src/signaling/webrtcPhone.js` — `compressSDP`, `createMediaConnection`, `createOffer`, `createAnswer`, `applyAnswer`, `broadcastRing`, `broadcastAnswer`, `decodeCallSignal`, `decryptCallSignal`, `createCallMonitor`.
- `src/signaling/txBuilder.js` — `buildAndBroadcast`, `deriveChangeKeyPair`, `generateNewWallet`, `getChangeAddress`. Dust order, change bump, royalties query.
- `src/signaling/chainExplorer.js` — `getUTXOs`, `broadcast`, `getBalance`. Trusted JSON.
- `src/pages/PulseApp.js` — mempool monitor, contact match, answering machine.
- `src/components/ActiveCall.js` — `initiateOutgoingCall`, `answerIncomingCall`.
- `src/components/IncomingCallAlert.js` — name shown for a RING.
- `src/components/PulseIdCard.js`, `src/contacts/pulseId.js`, `src/contacts/contacts.js` — ID encode/decode and storage.
- `src/storage/keys.js`, `src/storage/settings.js`, `src/storage/voicemail.js`, `src/phone/callHistory.js`, `src/phone/callDebugLog.js` — plaintext local assets.
- `src/config/ice.js`, `src/config/chain.js` — ICE defaults, explorer URL, dust-related chain params.
- `src/phone/mediaPermissions.js` — sole `getUserMedia` path.
- `public/index.html`, `public/manifest.json` — no CSP, no service worker, PWA shell.
- `.github/workflows/pages.yml`, `package.json`, `env.example` — build-time public configuration.
- `README.md` — privacy sentences to correct in a later, explicitly requested edit.

Deployed artifact checked: `https://neptunemonk.github.io/Pulse-Mobile/static/js/main.2e137422.js`. No source map. No service worker. No private key. Public ICE defaults present.
