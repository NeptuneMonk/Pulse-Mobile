# Integration status

Lead decision log for Pulse Mobile. Specialist reports are advisory. The owner has final authority.

The owner merged the three specialist reports into `main` (PRs #3, #6, and #7, merge `ce3a392`). This log does not edit those files. Application source is unchanged since `b122c70` (PRs #2 and #4). Claims were checked against that source and against the reports now at:

- [docs/agents/ELEKTRON_INTEGRATION.md](ELEKTRON_INTEGRATION.md) — PR #3
- [docs/agents/UX_REVIEW.md](UX_REVIEW.md) — PR #6, with screenshots in [docs/agents/ux-screenshots/](ux-screenshots/)
- [docs/agents/THREAT_MODEL.md](THREAT_MODEL.md) — PR #7

## Current Build Status

- `main` includes the Stage 1/2 readiness work, the permissions, key-backup, and public Pulse ID work, and the three specialist reports above.
- `npm run build` passed on those branches before merge. This reconciliation changes only this file.
- Pages run [47269146536](https://github.com/NeptuneMonk/Pulse-Mobile/actions/runs/47269146536): attempt 1 failed because Pages was disabled; attempt 2 succeeded after the owner set the source to GitHub Actions. The workflow on `main` uses actions v5 (Node 24 runtime) and builds the site with Node 22. Asset prefix remains `/Pulse-Mobile/`.

## Current Protocol Status

Implemented and not redesigned: caller SDP offer, compress, ECIES, P2FK RING at dust 547; recipient decrypt, SDP answer, ECIES, P2FK ANSW at dust 548; caller decrypt, `applyAnswer`, WebRTC.

`buildSignedPayload` still puts a Bitcoin-style signature inside the encrypted blob. `decryptCallSignal` calls `stripSigPrefix`, which discards that signature and, if the `SIG` prefix is missing, returns the bytes unchanged (`p2fk.js`). Nothing checks the signer.

Proven on Elektron: a RING broadcasts, the other phone can decrypt it from the mempool, and a completed cross-network audio call went through the supturn relay at 2026-12-08 23:32Z (ANSW at 18.7s, ICE connected 130ms later, 46 seconds of audio). The owner reports video and audio working after PR #18. This integrator did not watch that video call. Cthulhu had already completed audio and video on Bitcoin testnet.

## Conflicts between reports

Current behavior stays in place until the named test says otherwise.

1. **Confirmed signals vs replay.** Elektron recommendation 1: accept a RING or ANSW confirmed in the last 90–120 seconds, because 60-second blocks can confirm a signal before the 4-second poll sees it unconfirmed. Threat model F-09: a captured RING is a valid future ring until an expiry exists, and accepting confirmed history widens that window. **Decision: ACCEPT FOR TESTING behind toggle, default on.** Call Settings "Accept recently confirmed signals (testing)" delivers a confirmed RING or ANSW whose `block_time` is within `RECENT_CONFIRMED_SIGNAL_SEC` (150). Older confirmed signals are still rejected. That age check is the replay guard for this test. It is not F-09: the encrypted plaintext is unchanged. The toggle is read the first time a txid is seen in that page session; a later flip does not replay it. The handled-txid record is kept in memory and in localStorage for 30 minutes, so a reload does not ring the same transaction again. The 150-second cutoff still drops an older confirmed signal the phone has never handled. Owner's concern: a RING older than about 2 minutes is stale for a live call, so if the phone can see the signal only after confirmation, it rings about a minute late on average. This toggle is for measurement, not the final design. Attempt 2 showed B's alert only after confirmation (`source` `recently-confirmed`, age 3s). The 150-second window stays. It is time after `block_time`, not the gap between blocks. Over the last 600 blocks those gaps were mean 68s, median 47s, p90 158s, p99 293s, max 456s, and 17% were over 120s. The caller's no-answer wait is `CALLER_NO_ANSWER_MS` (300s) so a p90 gap still fits. A 456s gap can still time out. That is a testing limit, not a reason to widen the replay window.

2. **547 vs 548 as a direction bit.** Threat model F-04 future hardening: use one dust value for RING and ANSW so an observer cannot tell direction without decrypting. Elektron report: keep 547 and 548, do not go below 547, and change them only if a real `dust` reject appears. **Preserve** 547 and 548. **Decision: DEFER** the single-dust change. Resolving test: Stage 2 must first show that 547 and 548 relay. A privacy measurement of the dust bit is a later test, not a reason to change the marker before that.

3. **OP_RETURN carrier.** Elektron recommendation 7: optional, not recommended now, would drop many P2PKH outputs and change the on-chain format. Threat model F-04 wants less lasting metadata but also says not to invent a new transport for the MVP. **Preserve** multi-output P2PKH. **Decision: DEFER.** Resolving test: Elektron T6 (`testmempoolaccept` of an OP_RETURN carrier) only after Stage 2, and only with an explicit owner decision. Not scheduled.

4. **When to ask for the microphone.** UX-05: request the microphone when the user places or answers a call, not when the dialer opens. Current `main` (`PhoneDialer.js`) still runs `preflightMicrophone` when the dialer opens, which is the Cthulhu walkie behavior kept on purpose in PR #4. The call itself still waits again inside `requestCallMedia` before any RING or ANSW. **Preserve** the preflight. **Decision: TEST FIRST.** Resolving test: UX T5 on a phone — whether the dialer-open prompt causes denials before the user understands the call. Do not remove it on the basis of the review alone.

5. **Simpler first screen vs required warnings.** UX-02 would move the address, the Bitcoin warning, and the key backup off the call tab. Threat model F-04, F-05, and F-06 require the product to say that counterparties and direction are public, that prune is not deletion, and that the explorer sees address plus IP. **Preserve** the signaling-key card and the Bitcoin warning where they are. **Decision: DEFER** the layout move to Stage 6, and do not ship it until the privacy sentences in F-04 are present on the funding surface. Resolving test: a copy review of the moved screen against those sentences, not a protocol test.

6. **Answering machine while calls are accepted.** UX-09 suggests the answering machine should work without first turning incoming calls off. Threat model F-07: auto-answer spends Elek on an unauthenticated RING; the default is off, and auto-answer should require a contact-matching signature. Current `main`: answering machine runs only when `accept_calls` is false (`PulseApp.js`). **Preserve** that gate. **Decision: DEFER** the UX change until the Stage 5 signature check exists. Resolving test: after F-01, a device test that auto-answer runs only for a saved contact.

7. **Fee changes.** Elektron says do not change the 3 lep/vB default until T1–T5. Threat-model padding and a single dust value would change transaction size and fees. **Preserve** the fee. Both reports agree not to tune it now. No conflict in the decision. Stage 7 stays deferred.

## Elektron Integration Decisions

| Source | Recommendation | Evidence | Decision | Reason | Status | Test required | Affected files | Related commit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ELEKTRON_INTEGRATION.md, baseline table | Keep Elektron mainnet, P2PKH, version byte 0. | Matches `src/config/chain.js` and `p2fk.js` on `main`. | ACCEPT NOW | Already the code. No edit. | Done | None | `src/config/chain.js` | none |
| ELEKTRON_INTEGRATION.md, baseline | Keep RING 547 and ANSW 548. Do not go below 547. Move both only if a test returns `dust`. | `policy.cpp` `GetDustThreshold`: P2PKH dust is 546 leptons at 3000 lep/kvB. `IsDust` is `<`. `MAX_DUST_OUTPUTS_PER_TX` is 1 only for outputs under that line. `webrtcPhone.js` still uses 547 and 548. | ACCEPT NOW | Preserve the known signaling values. The 1–2 lepton margin is real and is why Stage 2 must record a reject reason if one appears. | Done (values unchanged) | Stage 2 broadcast. Paste txid or the reject text. | `src/signaling/webrtcPhone.js` | none |
| ELEKTRON_INTEGRATION.md, baseline | Keep the 3 lep/vB fee for baseline tests. | `txBuilder.js` falls back to 3. `DEFAULT_MIN_RELAY_TX_FEE` is 100 lep/kvB (0.1 lep/vB). | ACCEPT NOW | Stage 7 is not allowed to move this before Stage 2. | Done | T1 records vsize and fee. Do not change the rate during that test. | `src/signaling/txBuilder.js` | none |
| ELEKTRON_INTEGRATION.md, baseline | Keep the 4 second poll until T3 and T4. | `createCallMonitor` polls every 4 seconds. Websocket URL is empty unless `REACT_APP_MEMPOOL_WS` is set. | ACCEPT NOW | Changing the interval before the missed-signal measurement is a guess. | Done | T3 and T4 | `src/signaling/webrtcPhone.js` | none |
| ELEKTRON_INTEGRATION.md, Private Broadcast | Do not use private broadcast for RING or ANSW. | Inherited Bitcoin Core behavior, off by default. When on, `sendrawtransaction` does not enter the local mempool immediately. Pulse posts to the public explorer. | REJECT | It fights the design. The recipient must see the tx in the public mempool. | Not used | None | none | none |
| ELEKTRON_INTEGRATION.md rec 1, risk R1 | Accept a RING or ANSW that confirmed in the last 90–120 seconds instead of skipping every confirmed tx. | Attempt 1's RING confirmed about 115s after broadcast (block 344707) and phone B never rang. `/txs` listing of unconfirmed txs is still unproven. See conflict 1 and Real-World Test Results. | ACCEPT FOR TESTING behind toggle, default on | The window is 150 seconds (`RECENT_CONFIRMED_SIGNAL_SEC`), which covers the 90–120 second recommendation and attempt 1's 115 second confirmation. Older than that stays rejected. No plaintext field was added. Default on so the retry measures it. Not the final design: a confirm-only signal rings about a minute late. | In testing | Retry the same audio call. Both phones export logs. B stays open at least 3 minutes. | `src/signaling/webrtcPhone.js`, `src/storage/settings.js`, `src/components/CallSettings.js` | none |
| ELEKTRON_INTEGRATION.md rec 2 | Map explorer reject codes and replace the "~10 min" strings with "~1 min". | `txBuilder.js` still says "~10 min" at the ancestor-chain and retry errors. Elektron blocks are 60 seconds. The public explorer strips the raw policy reason. | DEFER | The wording is stale, but it is not on the call screen. Change it in a Stage 6 copy commit after Stage 2 shows which errors users actually hit. Do not guess new RPC mappings before a captured error body. | Not started | A failed broadcast whose `RING_BROADCAST` data includes the explorer body. | `src/signaling/txBuilder.js` | none |
| ELEKTRON_INTEGRATION.md rec 3 | Optional `POST /api/txs/test` before broadcast. | Not in the client. `sendrawtransaction` already checks. | DEFER | Stage 7 diagnostic. Extra round trip on the call path is not justified before a baseline txid. | Not started | T1 on a node the owner controls, outside the hot path. | `src/signaling/chainExplorer.js` | none |
| ELEKTRON_INTEGRATION.md rec 4 | Self-hosted mempool explorer plus websocket. | Public `GET /api/v1/ws` is 404. `REACT_APP_MEMPOOL_WS` already exists. | DEFER | Stage 5 or 8. The web MVP stays on the public REST API until Stage 2 fails for a reason a private explorer would fix. | Not started | Stage 2 first. | `src/config/chain.js` | none |
| ELEKTRON_INTEGRATION.md rec 5 | Read `mempoolminfee` from a node. | The web client has no node RPC. | DEFER | Stage 8. | Not started | A node integration test that does not exist yet. | none | none |
| ELEKTRON_INTEGRATION.md rec 6 | Do not depend on the Elektron Android wallet node. | Report: cookie-auth loopback RPC, no IPC for other apps, foreground mode is blocks-only, no iOS node. Not re-verified in this run beyond the report text. | DEFER | The web MVP must not require it. Revisit only if Elektron ships a server mode the owner can whitelist. | Not started | None for the web app. | none | none |
| ELEKTRON_INTEGRATION.md rec 7 | Optional OP_RETURN carrier. | Decoder can read an OP_RETURN, but RING/ANSW payload is the P2PKH outputs. The report says this is not recommended now. See conflict 3. | DEFER | Protocol change. Not a defect fix. | Not started | T6 only after Stage 2 and an owner decision. | `src/signaling/webrtcPhone.js`, `src/signaling/p2fk.js` | none |

## Security Decisions

Checked against `main` after PR #4. The threat model was written against an earlier bundle (`main.2e137422.js`) and against a tree that did not yet contain this log. Findings about missing signature checks are still true. Findings about the backup screen and the QR camera prompt are partly stale.

| Source | Recommendation | Evidence | Decision | Reason | Status | Test required | Affected files | Related commit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| THREAT_MODEL.md F-01 | After decrypt, require the inner `SIG`, recover the public key, and require it to match the claimed `pkx`/`pky` and the P2PKH address. Reject a missing signature. Do not trust `signal.from` (often the change address). | `decryptCallSignal` uses `stripSigPrefix` and then trusts `RING:` fields. `stripSigPrefix` returns the buffer unchanged when `SIG` is absent. `buildSignedPayload` already signs the plaintext. Verified on `main`. | ACCEPT NOW | Meaningful authentication hole. Minimal fix is a verifier only: no change to ECIES, compression, or how the transaction is built, because the signature is already inside the ciphertext. Stage 5. It does not block Stage 2. A demo can stay unauthenticated until this ships; do not describe the phone as authenticated before then. | Not started | Local round trip: a payload from `buildPrivateMessageTransaction` verifies, a flipped byte or a missing `SIG` does not, and a call that spends the change address still verifies against the main key. Then one two-device call. | `src/signaling/webrtcPhone.js`, `src/signaling/p2fk.js`, `src/pages/PulseApp.js` | none |
| THREAT_MODEL.md F-02 | Before `applyAnswer`, require the ANSW signer to be the dialed contact's key. | `ActiveCall` applies the first decrypted `ANSW` and does not compare keys. Verified. The extra call-id inside the signed answer is F-09, not this row. | ACCEPT NOW | Same verifier as F-01, on the return path. Stage 5, same commit as F-01 if it stays verifier-only. | Not started | The F-01 round trip, plus an ANSW whose signer is not the dialed contact is ignored. | `src/components/ActiveCall.js`, `src/signaling/webrtcPhone.js` | none |
| THREAT_MODEL.md F-03 | Reject a Pulse ID whose `pkx`/`pky` is not the compressed key for address `a`, at import and before `broadcastRing`. | `decodePulseId` checks hex length only. `broadcastRing` encrypts to the supplied `pkx`/`pky` and pays the supplied address. They are not compared. Honest IDs from `PulseIdCard` are one key. Verified. | ACCEPT NOW | Small check. Does not change the QR of an honest ID. Stage 5, commit after or with F-01. | Not started | Import a mismatched pair and confirm it is rejected. Import a card-generated ID and confirm it is kept. | `src/contacts/pulseId.js`, `src/signaling/webrtcPhone.js` | none |
| THREAT_MODEL.md F-04 | Say in the README that counterparties, direction, size, and timing are public, and that prune is not deletion of an observer's archive. Do not rotate the address per call. | README privacy section says signaling is ephemeral and that Elektron prunes history after about 137 days. It does not say an observer can archive 547 vs 548 before prune. Dust values are still distinct. Verified. | ACCEPT NOW | Documentation only, Stage 5, before any public recommendation. The single-dust idea is the deferred conflict above. Address rotation is rejected for the MVP because the monitor watches one address. | Not started | Copy review. No chain test. | `README.md` | none |
| THREAT_MODEL.md F-05 | Say that the explorer sees the polling address and the client IP, and that the JSON is not re-checked. Optional later: fetch raw hex and check the txid. | Poll is every 4 seconds to `addressTxsUrl`. No txid recompute. Verified. | ACCEPT NOW | The sentence is Stage 5 docs, next to F-04. Hex verify is deferred: it does not stop a paid forgery, which F-01 does. | Docs not started. Hex verify not started. | None for the sentence. | `README.md` | none |
| THREAT_MODEL.md F-06 | Move off the shared `neptunemonk.github.io` origin before real users create a WIF there. Wrap the at-rest WIF. | `package.json` `homepage` is `https://neptunemonk.github.io/Pulse-Mobile`. Origin is the host, so other Pages projects of that user share `localStorage`. `keys.js` still stores the WIF in plaintext. PR #4 added an encrypted export (`keyBackup.js`) and a risk sentence in `KeyBackup.js`. The report's "treat this like a password" line is stale: that was the old backup control. The at-rest claim is not stale. The cited bundle hash is stale. | DEFER | Stage 5 deploy choice for the owner. Export encryption is already shipped. Wrapping the live `localStorage` value does not fix a shared origin. Do not block Stage 2. | Export done in PR #4. Origin move not started. | Owner confirms the hostname they want before any user is told to use Pages as a daily phone. | `src/storage/keys.js`, deploy config | PR #4 for the export only |
| THREAT_MODEL.md F-07 | Auto-answer only when the RING signature matches a saved contact. Keep the default off. | Default `accept_calls` is true and answering machine is false (`settings.js`). Auto-answer runs only when calls are off and the machine is on, and it does not check a signature. Verified. | ACCEPT NOW | Stage 5, in the same commit as F-01 or the one immediately after. Do not loosen the accept-calls gate before that (conflict 6). | Not started | After the verifier exists: unknown RING is not auto-answered; a saved contact is. | `src/pages/PulseApp.js` | none |
| THREAT_MODEL.md F-08 | Do not replace AES-CBC to fix authentication. | `ecies.js` is the SUP construction. F-01 is the larger hole. Verified that decrypt does not check a signature. | REJECT | A cipher swap is a rewrite of working ECIES. The report itself says to leave the envelope. | Not started | None | `src/crypto/ecies.js` | none |
| THREAT_MODEL.md F-09 | Put a creation time and an id in the signed plaintext. Reject old envelopes. Remember ids. Put the offer id in the signed ANSW. | No timestamp or call id in `broadcastRing` / `broadcastAnswer`. The 10-second map in `PulseApp.js` is per sender address only. Verified. | ACCEPT NOW | Stage 5, commit after F-01. This one changes the plaintext both sides emit, so it is not in the verifier-only commit. It does not block Stage 2. | Not started | Two current clients complete a call. An old captured RING pasted into a new tx is ignored. | `src/signaling/webrtcPhone.js`, `src/signaling/p2fk.js` | none |
| THREAT_MODEL.md F-10 | Do not ship a shared TURN password as a silent default. Add relay-only later. Do not claim mDNS hides addresses. | `ice.js` still defaults to the public Open Relay endpoints if env is unset. `REACT_APP_TURN_URL=off` exists. No relay-only switch. | DEFER | Stage 5, owner decision on whether the public demo keeps the relay. Not a signaling defect. mDNS is TEST FIRST: do not document it until Chrome, Firefox, and Safari are checked. | Not started | Packet capture only if the owner wants the IP claim to be precise. | `src/config/ice.js` | none |
| THREAT_MODEL.md F-11 | Contacts-only ring filter after F-01. Default it on for the answering machine. | Unknown RINGs still open the incoming UI. Verified. | DEFER | Stage 5, after F-01. The dust price remains the abuse budget. Do not pretend ringing can be made impossible. | Not started | Setting off: stranger can ring. Setting on: stranger cannot. Machine only answers a saved contact. | `src/pages/PulseApp.js` | none |
| THREAT_MODEL.md F-12 | A wipe for history, voicemail, and logs. Do not upload voicemail. | Call log can be cleared. History and voicemail have no single wipe. Voicemail stays local. Verified. The report's note that the dialer does not deliver audio is correct. | ACCEPT NOW | Stage 6. A button, not a new store. Blob encryption stays deferred. | Not started | Wipe removes the three stores and the key stays until a separate control says otherwise. | `src/pages/PulseApp.js`, `src/phone/callHistory.js`, `src/storage/voicemail.js` | none |
| THREAT_MODEL.md F-13 | Hide the idle QR behind a deliberate action. CSP on a dedicated origin. Ignore the royalties self-filter unless it shows up. | QR is on the call tab. No CSP meta. Royalties address is not in the self-filter. Verified. Low severity. | DEFER | Stage 6 for the QR. CSP waits on the origin decision (F-06). | Not started | None before that UX pass. | `src/components/PulseIdCard.js` | none |

## UX Decisions

The UX review ran before PR #4 was merged. It says the threat model and this log were not in the tree. Line numbers and several behaviors are stale. Decisions below use current `main`.

| Source | Recommendation | Evidence | Decision | Reason | Status | Test required | Affected files | Related commit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| UX-01 | Map failures to phone language and a next step. Keep raw errors in the log. | `txBuilder.js` throws "Insufficient balance" and similar. The call screen still ends on SIGNAL LOST for many failures. History can say completed. Verified. | ACCEPT NOW | Stage 6. Does not touch crypto. Must not print the WIF or the UTXO set (F-06). | Not started | UX T6 and T3 on a device: empty balance, no answer, and a broadcast error. | `src/components/ActiveCall.js`, `src/pages/PulseApp.js` | none |
| UX-02 | Make the call tab a phone. Move credit, the address, and the backup behind one status line. | The call tab still shows the signaling card beside or above the phone. See conflict 5. | DEFER | Stage 6 only after the funding screen still carries the Bitcoin warning and the public-call-graph sentences. | Not started | Copy review, then UX T1. | `src/pages/PulseApp.js`, `src/components/SignalingKeyStatus.js` | none |
| UX-03 | Keep hang-up on screen during a call. Do not leave the funding card above it. | `ActiveCall` is inline in the call tab. The signaling card is a grid sibling. Verified. | ACCEPT NOW | Stage 6. Layout only. | Not started | UX T8 at 390px width. | `src/pages/PulseApp.js`, `src/components/ActiveCall.js` | none |
| UX-04 | Full-screen incoming call, Answer and Decline at the bottom, name only. | `IncomingCallAlert` is a small top-right card. Verified. | ACCEPT NOW | Stage 6. | Not started | UX T4 on a phone, including whether the ringtone plays. | `src/components/IncomingCallAlert.js` | none |
| UX-05 | Call from the contact row. Ask for the microphone at call time, not when the dialer opens. | Dialer still preflights on open (`PhoneDialer.js`). Call time also waits in `requestCallMedia`. See conflict 4. | TEST FIRST | Removing the preflight undoes a behavior PR #4 kept from Cthulhu. The second wait already blocks RING. | Not started | UX T5. | `src/components/PhoneDialer.js` | none |
| UX-06 | Use Ringing, Connecting, Connected, Failed, Ended, No answer. Do not mark history completed before connect. | `startOutgoing` and `acceptIncoming` pass `status: 'completed'` before the peer connection exists (`PulseApp.js`). Labels still include BROADCASTING SIGNAL and SIGNAL LOST. PR #4 added WAITING FOR PERMISSION. The review's TUNING FREQUENCY list is stale. | ACCEPT NOW | Stage 6. The premature `completed` status is a real bug in the history record. Wording plus the history write. | Not started | Place a call that fails and confirm history is not completed. | `src/pages/PulseApp.js`, `src/components/ActiveCall.js`, `src/phone/callHistory.js` | none |
| UX-07 | QR scan should request the camera only, and the error should name the camera. | `QrScanner.js` calls `requestUserMedia({ audio: false, video: true })`. `permissionMessage` uses `error.kind`. Verified on `main`. The review's "always requests audio" and the microphone toast are stale. | REJECT | Already done in PR #4. Do not reopen it. | Done | None | `src/components/QrScanner.js`, `src/phone/mediaPermissions.js` | PR #4 |
| UX-08 | One plain sentence for the Pulse ID. Hide the raw text. Show the name on contact rows; put the address behind a disclosure. | The card still shows the full `pulse://` string. Rows show name, handle, note, and address. Verified. | ACCEPT NOW | Stage 6. Keep the text available. Do not remove the address from troubleshooting. | Not started | UX T2. | `src/components/PulseIdCard.js`, `src/pages/PulseApp.js` | none |
| UX-09 | Do not say a dialer voicemail was delivered. Explain the answering-machine rule in one sentence. | Dialer path stores locally. The long voicemail paragraph is still in `PulseApp.js`. The proposal to enable the machine while calls are accepted conflicts with F-07. See conflict 6. | ACCEPT NOW | Stage 6 for the "saved on this phone" sentence only. The gate change is conflict 6 and stays deferred. | Not started | Read the dialer toast after a local recording. | `src/pages/PulseApp.js`, `src/components/PhoneDialer.js` | none |
| UX-10 | Larger type, contrast, names on icon buttons, 44px tabs. | Many labels are 8–10px `green-800` on `#070b07`. Several round buttons are 40px. Verified by reading the components. | ACCEPT NOW | Stage 6. The green terminal look can stay. | Not started | UX T8 with a screen reader. | `src/components/ActiveCall.js`, `src/components/PhoneDialer.js`, `src/pages/PulseApp.js` | none |
| UX-11 | One offline line. Say the call may have dropped when returning to a background tab. | `visibilitychange` only writes a log line. Failed balance fetch sets a local error on the key card. Verified. | ACCEPT NOW | Stage 6. | Not started | UX T7. | `src/components/ActiveCall.js`, `src/components/SignalingKeyStatus.js` | none |
| UX-12 | Move hand-typed keys and the debug log under Settings troubleshooting. | Both are already off the primary buttons (details disclosure, and the log is on the call and in Settings). Verified. | DEFER | Stage 6 polish. The log stays visible through Stage 2 because the owner must paste it. | Not started | After Stage 2. | `src/pages/PulseApp.js` | none |
| UX-13 | Put the name in the QR while typing. Confirm before remove. | `PulseIdCard` updates React state on change, so the QR follows the draft. The review's blur-only claim is stale. Remove is still one tap. Verified. | ACCEPT NOW | Stage 6 for the confirm. The draft-name half is already done. | Confirm not started | Tap remove and cancel. | `src/pages/PulseApp.js` | none |
| UX-14 | Cancel the dialer's 600ms timer on hang-up. | `PhoneDialer.js` `initiateCall` still uses `setTimeout` 600ms without storing the id. Verified. | ACCEPT NOW | Stage 6. Small and reversible. | Not started | Start a call and hang up inside the dialer before the call screen opens. | `src/components/PhoneDialer.js` | none |
| UX-15 | Remove or relabel the status message. Fix the local-video `h-18` class. | Status message is saved locally and not shown to the peer. `h-18` is not a default Tailwind height. Verified. | DEFER | Stage 6 polish. | Not started | None | `src/components/CallSettings.js`, `src/components/ActiveCall.js` | none |
| UX-16 | Reduced motion, focus trap, 44px in-call controls. | Pulse animations are not gated. In-call mute and camera buttons are `w-10 h-10`. Verified. | DEFER | Stage 6 polish. Can ship with UX-10. | Not started | UX T8. | `src/components/ActiveCall.js`, `src/index.css` | none |
| UX-17 | Share button and call-back from history. | Not implemented. | DEFER | Optional. After UX-06 so history is trustworthy. | Not started | None | `src/components/PulseIdCard.js`, `src/pages/PulseApp.js` | none |
| UX-18 | Wake lock while connected. Native incoming-call UI later. | No wake lock. README already says Capacitor is not included. | DEFER | Optional. Do not block the copy work. | Not started | A connected call on a phone that sleeps. | `src/components/ActiveCall.js` | none |
| UX review, Pulse identity section | The backup control is "Copy WIF (treat this like a password)" on the call screen. | Stale. `SignalingKeyStatus.js` now renders `KeyBackup` (passphrase file and QR, risk sentence) and puts raw WIF in a disclosure. The WIF in `localStorage` is still plaintext. | REJECT | Already replaced in PR #4. Do not move the encrypted backup off the funding card until UX-02's conflict is resolved. The at-rest key is F-06, not this row. | Done | None | `src/components/KeyBackup.js` | PR #4 |

## Stage 2 attempt 2 decisions

| Source | Recommendation | Evidence | Decision | Reason | Status | Test required | Affected files | Related commit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Attempt 2, self-ring | Drop a signal this phone sent. Do not change how the transaction is built. | `buildPrivateMessageTransaction` appends the sender signaling address and `buildAndBroadcast` pays it the same 547 or 548 as every other P2FK output. That is the protocol's last dust output, not change. Change is a separate address above the dust amount. Attempt 2 input `18JNYVZUDEeK62CG2fQG7JZ5XezxV8fBv` is that change address, so an input check against only `1GGXv…` misses it. Earlier RINGs `bc8e970b…`, `20a54241…`, and `b8ab92a5…` also paid 547 to A's own address. | ACCEPT NOW | Receive-side only. Ignore an input that spends our signaling address or our change address, and ignore a txid this page just broadcast. Log `self-sent`. | Done in this pull request | A calls B. A's log shows `self-sent` and no incoming alert for A's own txid. | `src/signaling/webrtcPhone.js`, `src/pages/PulseApp.js` | this pull request |
| Attempt 2, answerer hangup | Stay in the call after `ANSW_BROADCAST` until ICE connects or the timeout. | B's `CALL_END` was 172ms after `ANSW_BROADCAST`, duration 0, no button. The one-second poll called hang-up as soon as `connectionState` was `failed`. ICE is already checking while the answer is broadcast. | ACCEPT NOW | Do not hang up on `failed` or `disconnected` until the call has connected once. Log `ANSWERER_WAITING`. Every `CALL_END` has `reason`. | Done in this pull request | B answers and the call screen stays up after the answer broadcast. `CALL_END.reason` is set when it does end. | `src/components/ActiveCall.js` | this pull request |
| Attempt 2, no ringtone | Unlock audio on the first gesture, play the ring, vibrate, keep the alert. | B showed Answer and logged no ring. Mobile autoplay blocks an `AudioContext` created when the alert appears. | ACCEPT NOW | The alert stays. `RINGTONE_PLAY` records ok or the error. | Done in this pull request | Place a call after tapping the page once. B's log has `RINGTONE_PLAY`. | `src/phone/callTones.js`, `src/components/IncomingCallAlert.js`, `src/pages/PulseApp.js` | this pull request |
| Attempt 2, caller timeout | Wait longer than 90s for the answer. | A's `CALL_TIMEOUT` was 90s (`02:21:12`) and the block was at `02:22:17`. B could not answer in time. | ACCEPT NOW | `CALLER_NO_ANSWER_MS` is 300000. Stage 2 testing, not the final product timer. The answer watcher uses the same recent-confirmed toggle. | Done in this pull request | A stays up past a one-block gap. The log shows the 300s limit if nobody answers. | `src/components/ActiveCall.js` | this pull request |
| Elektron agent addendum, attempt 2 | Monitor via `/api/mempool/txids` or `/api/mempool/recent`, then `GET /tx/:id`, instead of trusting `/address/:addr/txs` for unconfirmed signals. | B's `/address/:addr/txs` poll stayed at `txCount` 4 from before broadcast through `02:22:15`. The new tx appeared at `02:22:19` already confirmed, `block_time` `1796696537` (`02:22:17Z`), age 3s. `/api/v1/statistics/2h` showed `dcbff5e3` in the backend mempool from `02:20:13` to `02:22:16Z`. The agent's reading of `kutlusoy/elektron-net-electrs` (`bitcoincore-rpc-json` 0.19.0) is that `getmempoolentry` fails to parse without `bip125-replaceable` unless the node runs `-deprecatedrpc=bip125`, so electrs drops mempool txs from address endpoints. That server behavior was not re-checked in this run. `/api/mempool/txids`, `/api/mempool/recent`, and the websocket `mempool-txids` stream bypass electrs. The websocket needs HTTP/1.1. | ACCEPT FOR TESTING | REST poll of `/api/mempool/txids`, then `GET /tx/:id` for new ids only. The address poll stays as the confirmed fallback. Both paths share one txid record, marked synchronously before the fetch, and kept in localStorage for 30 minutes. A busy phone ignores another RING. The caller applies one answer. Websocket is not used. | In testing | `signalGate.test.js` feeds one tx as mempool-list then as address-poll and expects one alert. Then a real call: B's log shows `source` `mempool-list` before the block, or `already handled` when the confirmed poll arrives second. | `src/signaling/webrtcPhone.js`, `src/signaling/signalGate.js` | this pull request |

## Awaiting Tests

- Another Stage 2 audio call after this pull request, toggle left on. A is `1GGXvLGmBvuRRPPD7JUFs4pWrznnP5SJPg`. B is @kattacomi `1AmTXWi4NQT9iqoaBMicZLrVNeSeoeoxXD`. A should log `self-sent` for its own RING and stay up for 300s. B should show the alert, a `RINGTONE_PLAY` line, and stay on the call after `ANSW_BROADCAST` with `ANSWERER_WAITING`.
- Mempool hex on a real call. `GET /api/tx/:id` is HTTP 500 until the transaction is mined, and `GET /api/tx/:id/hex` is 200. The next call should show `source` `mempool-list` before the block and `already handled` on the confirmed sighting.
- UX T5 before any change to when the microphone prompt appears.
- mDNS versus raw host candidates before any sentence that says LAN addresses are hidden.
- Local signature round trip before F-01 rejects live calls.

## Deferred Work

- Stage 7 fee and eviction experiments, `testmempoolaccept` on the call path, OP_RETURN carrier, single dust value.
- Stage 8 mobile-node RPC and reading `mempoolminfee` from a node.
- Self-hosted explorer.
- Dedicated site origin and CSP.
- At-rest encryption of the live WIF and of voicemail blobs. Export encryption is already shipped.
- On-chain public profile. Public fields ride in the Pulse ID only when PUBLIC is checked (PR #4).
- Answering machine while incoming calls stay enabled, until F-01 and F-07.
- Contacts-only ring filter, relay-only ICE, hex re-check of explorer JSON, wake lock, share sheet.

## Rejected Recommendations

- Private broadcast for signaling.
- Replacing ECIES or AES-CBC to fix the missing signature check.
- Treating UX-07 as open work. Camera-only scan is on `main`.
- Treating the old WIF backup paragraph as the current UI.
- Rotating the signaling address per call in the MVP.
- Any dust, fee, or carrier change before Stage 2 returns a reject string.

## Real-World Test Results

### Stage 2 attempt 1 — 2026-12-08 ~01:56Z

Audio only. Phone A (owner) called @kattacomi. Phone B address `1AmTXWi4NQT9iqoaBMicZLrVNeSeoeoxXD`. No application change had been made for this attempt. The monitor still skipped every confirmed transaction and wrote nothing unless a call was already on screen.

Phone A log:

- Media permission succeeded.
- ICE candidates in the offer: host and srflx. No relay candidates. 5 candidates.
- `RING_CREATED` 1998 bytes at about +5.2s. The offer waited about 5s for ICE gathering.
- `RING_BROADCAST` ok at `2026-12-08T01:56:49.973Z`.
- txid `b8ab92a5960eda3c599c086d65a38e79ee376436cb73d9de355968785fd9dabf`.
- No ANSW. Hangup at `2026-12-08T01:57:51Z`.

Explorer, checked by the integrator after the call:

- The transaction has 91 outputs. It pays B one 547-lepton output.
- Input address `1GGXvLGmBvuRRPPD7JUFs4pWrznnP5SJPg`.
- Confirmed in block 344707. `block_time` `2026-12-08T01:58:44Z`, about 115 seconds after broadcast and after A's hangup.
- It is listed in `/api/address/1AmTXWi4NQT9iqoaBMicZLrVNeSeoeoxXD/txs` as confirmed.

Phone B: the app was open and in the foreground. No ring and no incoming UI. The exported log was empty. At that build the log recorded nothing outside a call, so an idle phone could not show whether the poll ran.

Unresolved: whether `/address/:addr/txs` ever lists an unconfirmed transaction. At check time `/api/mempool` returned count 0 and `/api/mempool/recent` returned `[]`, so that could not be tested. Attempt 1 does not prove the confirmed-filter caused the miss during the call. The transaction was still unconfirmed from broadcast until after hangup. If B stayed open through `01:58:44Z`, the filter would then drop the RING and the old log would still be empty.

Dust 547 was accepted by the network. No dust or fee change.

Follow-up, after this result: conflict 1 is ACCEPT FOR TESTING behind the Call Settings toggle, default on. The 150-second window would have included this RING at confirmation (about 115 seconds after broadcast). It would not have rung B during A's call, because the block was after hangup. It would ring B only if B's app was still polling when the confirmed row became visible. That late ring is what the retry measures. The encrypted payload is unchanged.

### Stage 2 attempt 2 — 2026-12-08

Audio only. A is the owner, signaling address `1GGXvLGmBvuRRPPD7JUFs4pWrznnP5SJPg`. B is @kattacomi, `1AmTXWi4NQT9iqoaBMicZLrVNeSeoeoxXD`. The build under test had the recent-confirmed toggle (default on) and the background monitor. It did not yet have the self-sent filter, the answerer wait, the ringtone unlock, or the 300s caller timeout.

Phone A:

- `RING` txid `dcbff5e33d4453a930b0c581f7344fd1740ffd187996deef040087f17ddd8690` broadcast ok at `02:19:42.126Z`.
- `RING_CREATED` at about +5.2s, 1997 bytes, 5 candidates, no relay. `ICE_GATHERING_COMPLETE` at about +40s.
- `NO ANSWER AFTER 90 SECONDS`, `CALL_TIMEOUT` at `02:21:12Z`.
- At `02:22:20.354Z` A's own log showed `RING_OBSERVED` for that same txid, `from` `18JNYVZUDEeK62CG2fQG7JZ5XezxV8fBv`, dust 547. A's background monitor logged `MONITOR_TX` / `MONITOR_ACCEPT` type RING, `source` `recently-confirmed`, on A's own address.
- Earlier RINGs `bc8e970b…`, `20a54241…`, and `b8ab92a5…` also each paid 547 to A's own address.

Phone B:

- Polled every 4s. `txCount` stayed 4 from before the broadcast through `02:22:15Z`.
- At `02:22:19.987Z`, `MONITOR_TX` confirmed, `blockTime` `1796696537` (`02:22:17Z`), `ageSec` 3, `source` `recently-confirmed`, decrypt ok, incoming call from NeptuneMonk. The answer button was on screen. There was no ring sound.
- B answered at `02:24:04Z`. `RING_DECRYPTED` 1415 bytes. Media ok. Remote audio track attached at `02:24:04.300Z`, before the answer was sent. `ANSW_CREATED` 2508 bytes, 12 candidates. `ANSW_BROADCAST` ok, txid `a6a79dae3c6119fc69c9e0b0b515f53a2207cf55a7e35269740763a276079f6c`, at `02:24:10.458Z`.
- `HANGUP` 0m 0s and `CALL_END` at `02:24:10.630Z`, 172ms later, with no button press.
- One `Failed to fetch` (`http` 0) and one HTTP 500 on the monitor.

Conclusion: `GET /address/:addr/txs` did not list this RING while it was unconfirmed. B saw it only as a confirmed transaction, about 3 seconds after the block. `/api/v1/statistics/2h` showed `dcbff5e3` in the backend mempool from `02:20:13Z` to `02:22:16Z`.

Elektron agent addendum, recorded as evidence. The electrs claim is from that agent's reading of source and was not re-verified on the server in this run:

- Explorer electrs is `kutlusoy/elektron-net-electrs`, using `bitcoincore-rpc-json` 0.19.0. `getmempoolentry` fails to parse when the result has no `bip125-replaceable` field unless the node is run with `-deprecatedrpc=bip125`. Mempool transactions are then dropped from the address endpoints.
- `GET /api/mempool/txids`, `GET /api/mempool/recent`, and the websocket `mempool-txids` stream do not go through that electrs address index. The websocket needs HTTP/1.1.
- Block gaps over the last 600 blocks: mean 68s, median 47s, p90 158s, p99 293s, max 456s, 17% over 120s.

The 547-to-self output is not a dust bug. The sender signaling address is the last P2FK output and is paid 547 on a RING and 548 on an ANSW. Change is a different address. No transaction-construction change.

### Stage 2 attempt 3 — 2026-12-08

Audio only, on the build that polls `/api/mempool/txids`. A is the owner. B is @kattacomi.

- A broadcast RING `aff45b966c58799150403591a7690898789b9afda1d12c363ff4614b3e9312c4` at `03:02:28.57Z`.
- A's mempool list fetched that tx once, at `03:02:29Z`, and logged it `self-sent`. That filter worked. There was no second alert.
- The block time was `1796699132` (`03:05:31Z`). The RING sat unconfirmed for about 183 seconds. That is longer than a typical one-block gap, which is why seeing the mempool copy matters.
- `ANSW_WATCH` logged `acceptRecentConfirmed` true and window 150.
- A hung up by hand at `03:04:19Z`, `reason` `user`, before the block.
- On both phones `MONITOR_MEMPOOL` repeated with the same `newTxids` and `fetched: 0`. A showed `{mempoolSize:1, newTxids:1, fetched:0}` from `02:59:12Z`, then `{mempoolSize:2, newTxids:1, fetched:0}`. B showed `{mempoolSize:2, newTxids:2, fetched:0}` at `03:05:23Z`, `03:05:27Z`, and `03:05:31Z` while `aff45b…` was still in the mempool. The new ids were not fetched and were not marked seen.
- At `03:00:57Z` A logged txid `0055de95…` with `firstPath` `mempool-list` and never logged a `MONITOR_TX` for a fetch of that id.
- B received the RING from the address poll as `recently-confirmed` at `03:05:35Z`, age 4 seconds, decrypt ok. That was after A had hung up. No duplicate incoming call.

Cause: the list poll wrote the handled-txid record before `GET /tx/:id`. A failed fetch released that record and did not log the status, so the next poll counted the id as new again and `fetched` stayed 0. A claim that stuck with path `mempool-list` also made later polls skip the fetch, which is the `0055de95…` line with no fetch log. The fix fetches first, logs `fetch failed` with the HTTP status, and marks the txid only after the body arrives.

### Unconfirmed transaction body — Elektron agent, checked live

`GET /api/tx/:id` and `GET /api/tx/:id/status` return HTTP 500 `{"error":"Failed to get transaction"}` for unconfirmed transactions on `mempool.elektron-net.org`. The same URLs work after the transaction is mined. The agent's guess, not re-checked on the server here, is that the backend's `$addPrevouts` fails on a pruned node that has no txindex. `GET /api/tx/:id/hex` returns 200 `text/plain` raw hex for those unconfirmed transactions, with CORS `*`. `GET /api/tx/:id/raw` and `GET /api/v1/transactions` are 404. `GET /api/mempool/recent` has no outputs.

The mempool list now reads `/hex` and decodes it locally. Output addresses come from the P2PKH script (version byte 0). Input addresses are not in the hex. The self-sent check still matches txids this page broadcast. It also hashes the pubkey pushed in a P2PKH scriptSig (signature push, then pubkey push) to the signaling or change address. A scriptSig with no pubkey leaves that input unknown. HTTP 404 and 500 on `/hex` retry with backoff and still log `fetch failed` plus the status. The poll stays at 4 seconds.

### Attempts 4–10 and the night of 2026-12-09

Logs for attempts 4, 8, and 10 were not in the notes for this update. Those rows are not filled in. What follows is only what was reported with the PRs.

| Attempt | What was reported | Result |
| --- | --- | --- |
| 4 | No log attached here. | Not recorded. |
| 5 | ICE failed. PR #15 added redacted candidate and pair logs. | Failed. |
| 6 | The ANSW decrypted about 18s after the ring. The caller still ended `no-answer` at 300s because that timer was not cleared. | Failed. Timer cleared on answer in PR #16. |
| 7 | Same home wifi. About 15s after `setRemoteDescription`, the failure-time `ICE_PAIRS` log was empty. | Failed. Chrome 157 deletes `remote-candidate` and `candidate-pair` stats once ICE has failed, so that snapshot does not prove the candidates were never installed. Not re-checked on the phones after the early stats log. |
| 8 | No log attached here. | Not recorded. |
| 9 | Nick `66.35.106.x` srflx, Kat `66.35.113.x` srflx, both using `192.168.1.x` privately. ICE went checking, then failed. No relay candidate. | Failed. PR #17 added the supturn relay. |
| 10 | No separate log attached here. | Not recorded. |

Proven call, owner, 2026-12-08 23:32Z, after PR #17 was live. Nick's phone to Kat's phone, different networks. ANSW at 18.7s. ICE connected 130ms later. 46 seconds of audio. Signaling and the relay are proven for audio. Stages 2, 3, and 4 are treated as proven for that audio path.

After PR #18 the owner reports video and audio working. This update does not add a txid or a duration for that call.

2026-12-09, Kat `1AmTXWi4NQT9iqoaBMicZLrVNeSeoeoxXD`, change `15f2puhBGuSKHhj9Va48ffG6LPEojmSbfu`, royalties `16ky8Z5Rcpto3tH8hZZS1Aoxc4hAZJ5hCf`. RINGs at `03:07:48Z` (audio) and `03:20:05Z` (video) decrypted, the ANSW was built, and the broadcast failed about 100–200ms later with `No UTXOs available` while the phone was switching between wifi and cellular. At `03:25Z` the explorer showed the change address holding a confirmed 442,035-lepton output (block 346004) and the main address funded. The code path was a failed UTXO fetch returned as an empty list (`fetchUtxos` catch). PR #19 retries the fetch and throws `Wallet lookup failed (network)` instead. A retry of this call after that deploy is not in these notes.

A video offer of 7639 bytes, 14 candidates, two m-lines, failed with `Insufficient balance: need ~170988 sats, have 167968`. That size is why the codec cut is a separate pull request. It is not claimed to be one of attempts 4–10.

| Source | Recommendation | Evidence | Decision | Reason | Status | Test required | Affected files | Related commit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Elektron agent, live check | Poll every 2 seconds. | Unconfirmed RINGs have been invisible on the address endpoint for up to about 183 seconds. A faster poll would notice `/mempool/txids` sooner. | Awaiting owner decision | Not implemented. The 4 second poll stays. | Proposed | None until the owner asks for it. | `src/signaling/webrtcPhone.js` | none |
| Elektron agent, live check | WebSocket `wss://mempool.elektron-net.org/api/v1/ws`, send `{"track-mempool":true}`. Frames use the key `mempool-transactions` with `added[]` full transactions, including `vout.scriptpubkey_address`. Latency is about 1 second. Filter out large `loadingIndicators` frames. Reconnect on close. | The agent reports this stream bypasses the address index and includes output addresses, so the client would not need `/hex`. Needs HTTP/1.1. | Awaiting owner decision | Not implemented. REST `/mempool/txids` plus `/tx/:id/hex` is the path under test. | Proposed | None until the owner asks for it. | `src/signaling/webrtcPhone.js` | none |

## Current Known Issues

- `GET /address/:addr/txs` does not list an unconfirmed RING. `GET /api/tx/:id` returns HTTP 500 for those transactions. The mempool list uses `GET /api/tx/:id/hex` instead. The address poll remains the confirmed fallback. `GET /address/:addr/txs/mempool` and `GET /api/v1/ws` on the public host are still not the call path.
- A signal can confirm inside one 60-second block before that poll. Rate unknown.
- 547 and 548 sit 1 and 2 leptons above the default dust line.
- Incoming caller identity and the applied answer are not authenticated (F-01, F-02). Stage 5 review is `docs/agents/SECURITY_REVIEW.md`. Not fixed.
- The WIF sits in plaintext `localStorage` on `https://neptunemonk.github.io` if the user uses GitHub Pages.
- The default relay is `supturn.com` with the published `supgalaxy` credential (PR #17). Cross-network audio used it at 23:32Z. The credential is in the Pages bundle.
- Call history can say `completed` before the call connects.
- `txBuilder.js` still says "~10 min" for a chain whose blocks are 60 seconds.
- README privacy text understates the public call graph.

## Next Milestone

Stages 2–4 are proven for cross-network audio (2026-12-08 23:32Z, supturn). The owner reports video and audio after PR #18. Next is a phone retry of the 2026-12-09 lookup failure on the PR #19 build, and the codec-size cut if that pull request lands. Stage 5 is the signature check, not another relay.

## Implementation queue

Separate commits. Do not start these during the Stage 2 test itself.

1. **Stage 2 attempt 1 is recorded.** The RING was accepted by Elektron (547 leptons, 91 outputs, confirmed in block 344707). Phone B's log was empty. Next is a retry with the background monitor log, not a dust change.
2. **Stage 2 testing toggle, shipped.** Accept a confirmed RING or ANSW whose `block_time` is within 150 seconds, behind "Accept recently confirmed signals (testing)", default on. Older confirmed signals stay rejected. The encrypted plaintext is unchanged. The retry in Next Milestone is what decides whether this stays.
3. **Stage 5, verifier only.** F-01 and F-02: require `SIG`, recover the key, bind RING to the claimed address and key, bind ANSW to the dialed contact. No new plaintext fields. Unit round trip first, then one two-device call.
4. **Stage 5, next commit.** F-03: reject a Pulse ID whose public key does not match `a`.
5. **Stage 5, next commit.** F-09 and the call-id half of F-02, plus F-07: signed expiry and id, answering machine only for a matching contact. This is the first change to the plaintext.
6. **Stage 5, docs commit.** F-04 and F-05 sentences in the README. F-10: decide the public TURN default in that same note, without a code default change unless the owner says to build with `REACT_APP_TURN_URL=off`.
7. **Stage 6.** UX-06 history status, UX-01 failure sentences, UX-14 dialer timer, UX-09 "saved on this phone", UX-03 and UX-04 layout. One commit per item.
8. **Stage 6 later.** UX-08, UX-10, UX-11, confirm-before-remove. Troubleshooting grouping waits until Stage 2 logs are no longer needed on the call screen.

## Minimal fix proposed for F-01 (not in this pull request)

After `eciesDecrypt`, before the incoming UI or `applyAnswer`:

- Reject plaintext that has no `SIG` prefix. Delete the pass-through in `stripSigPrefix` for this path only, or stop calling it until the signature is checked.
- Recover the public key from the existing Bitcoin message signature over the same hash `buildSignedPayload` already signs.
- For a RING, require that key's `pkx`/`pky` to match the claimed fields, and require the claimed address to be the P2PKH of that key.
- For an ANSW, require that key to match the dialed contact.
- Do not compare `signal.from`. Legitimate inputs are often the change address, while the signature is still from the main key.

No change to ECIES, compression, dust, or transaction construction. The signature is already in the ciphertext. Schedule it as Stage 5. It does not block the Stage 2 test. A local sign-and-verify round trip has to pass before the call path starts rejecting.
