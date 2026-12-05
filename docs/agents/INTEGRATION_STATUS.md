# Integration status

Lead decision log for Pulse Mobile. Specialist reports, when they exist, are advisory. The owner has final authority. This file is the record of what the lead accepted.

No file under `docs/agents/` other than this log, its README, and `STAGE2_TEST_PLAN.md` is in the repository yet. `ELEKTRON_INTEGRATION.md`, `THREAT_MODEL.md`, and `UX_REVIEW.md` have not been written.

## Current Build Status

- App root: `NeptuneMonk/Pulse-Mobile` at commit history through merged PR #1 (`e61649e`), plus this branch.
- `npm ci` and `CI=true npm run build` succeeded on this branch after the call-log instrumentation. The production bundle is prefixed `/Pulse-Mobile/`.
- GitHub Pages workflow: `.github/workflows/pages.yml`.
- Latest run on `main` before this branch: [run 47269146536](https://github.com/NeptuneMonk/Pulse-Mobile/actions/runs/47269146536). Attempt 1 failed with a 404 from `actions/deploy-pages` because Pages was not enabled. The owner enabled Pages with source GitHub Actions. Attempt 2 completed with conclusion **success** (updated 2026-12-04). There is no remaining Pages failure in the workflow file from that run.
- Deployment commit on this branch moves `actions/checkout`, `actions/setup-node`, `actions/upload-pages-artifact`, and `actions/deploy-pages` to v5 so those actions run on Node 24. Node 20 actions are deprecated. The site build uses Node 22. This has not been executed on GitHub yet; it runs when this change reaches `main`.

## Current Protocol Status

Implemented in the client, copied from the Cthulhu phone path, and not redesigned:

1. Caller creates an SDP offer, compresses it, encrypts it with ECIES, and broadcasts a P2FK transaction with dust **547** leptons (`RING:`).
2. Recipient polls the Elektron explorer, decrypts a RING addressed to them, creates an SDP answer, encrypts it, and broadcasts dust **548** (`ANSW:`).
3. Caller decrypts the answer, applies it, and completes WebRTC.

Proven on Elektron: **nothing**. Cthulhu completed real audio and video calls using Bitcoin testnet mempool signaling. Pulse Mobile has not had a two-device Elektron call. Do not treat a successful production build as proof of mempool signaling or of WebRTC.

## Elektron Integration Decisions

| Source | Recommendation | Evidence | Decision | Reason | Status | Test required | Affected files | Related commit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Lead, reading `kutlusoy/elektron-net` `src/policy/policy.cpp` and `policy.h` | Keep RING 547 and ANSW 548. Do not change dust values before a relay test. | `GetDustThreshold` documents 546 leptons for a standard P2PKH output at `DUST_RELAY_TX_FEE` 3000 lep/kvB. `IsDust` is strict `<`. 547 and 548 are above that default. `MAX_DUST_OUTPUTS_PER_TX` is 1 and applies only to outputs below the dust threshold. `DEFAULT_MIN_RELAY_TX_FEE` is 100 lep/kvB. The app targets about 3 lep/vB. | TEST FIRST | A higher node `-dustrelayfee` would classify 547 as dust and then reject a multi-output RING (`reason = dust`). That is not the default. Changing dust without a rejected txid would abandon the known Bitcoin-testnet behavior. | Open | Stage 2 broadcast. Paste the txid or the exact reject reason. | `src/signaling/webrtcPhone.js` | none (no protocol edit) |
| Lead, probing `https://mempool.elektron-net.org` on 2026-12-05 | Confirm the public explorer shows unconfirmed address transactions. | `GET /api/mempool` returned count 0. `GET /api/address/:addr/txs/mempool` returned HTTP 404. `GET /api/address/:addr/txs` returned 10 transactions, all `status.confirmed: true`, for a coinbase address while the mempool was empty. `GET /api/v1/ws` was 404 at extraction. The mempool.space API this explorer forks lists mempool transactions first on `/address/:addr/txs`. That was **not observed**, because no unconfirmed transaction was available. | TEST FIRST | Stage 2 depends on the monitor, which skips `status.confirmed === true`. If unconfirmed RINGs are absent from `/txs`, the recipient will never see them. | Open | Broadcast a RING and, within a few seconds, fetch `/api/address/<recipient>/txs` and confirm a `confirmed: false` entry with dust 547. | `src/signaling/webrtcPhone.js`, `src/config/chain.js` | none |

## Security Decisions

No specialist threat model is in the repo.

| Source | Recommendation | Evidence | Decision | Reason | Status | Test required | Affected files | Related commit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Owner | Encrypt the signaling key with a passphrase and offer a file and a QR so another browser can restore it. State that the holder of the backup controls the key and its Elek. No server. | The key is a WIF in localStorage. Clearing site data or changing devices loses the Pulse ID and any Elek on that address. | ACCEPT NOW | Owner request. Encryption is Web Crypto PBKDF2-SHA-256 and AES-GCM. It does not touch call signaling. A raw WIF import remains behind an explicit warning. | Done in the key-backup commit | Owner: create a backup, restore it in a second browser profile, confirm the address matches, and confirm a wrong passphrase fails. | `src/storage/keyBackup.js`, `src/components/KeyBackup.js`, `src/components/SignalingKeyStatus.js` | key-backup commit |

## UX Decisions

No specialist UX review is in the repo. The call log is on the Stage 1/2 branch. Permission handling is an owner request on the following branch and is recorded with that commit.

| Source | Recommendation | Evidence | Decision | Reason | Status | Test required | Affected files | Related commit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Owner, this run | Capture Stage 2–4 events and make the log exportable. | Existing `callLog` already stored timestamped lines. It did not name every checklist event, and Settings showed only the last 40 lines without copy or download. | ACCEPT NOW | Logging and a viewer do not change SDP, encryption, or transactions. The owner needs the log to paste back real-device results. | Done in the instrumentation commit | Owner paste of a log after Stage 2. | `src/phone/callDebugLog.js`, `src/components/CallDebugPanel.js`, `src/components/ActiveCall.js`, `src/pages/PulseApp.js` | instrumentation commit on the Stage 1/2 branch |
| Owner | Wait for mic/camera permission before RING, ANSW, or QR scan. Retry denied, dismissed, missing, and busy devices. If the camera is refused on a video call, continue as audio. | Cthulhu `ActiveCall` already awaited `getUserMedia` and returned before `broadcastRing` / `broadcastAnswer` on denial. It did not name dismissed or in-use, and a camera denial aborted the whole call. The walkie page pre-requested the mic and released the tracks. | ACCEPT NOW | This is required before Stage 3 and matches the working order. The audio fallback is the owner's addition. Signaling bytes are unchanged. The offer is created only after the microphone promise settles. | Done in the permissions commit | Owner: deny, dismiss, and retry a mic prompt; deny camera on a video call and confirm the log shows audio-only and a RING only after that. | `src/phone/mediaPermissions.js`, `src/signaling/webrtcPhone.js`, `src/components/ActiveCall.js`, `src/components/PhoneDialer.js`, `src/components/QrScanner.js`, `src/components/CallSettings.js` | permissions commit |
| Owner | Let callers pick people by name. Optional public name, handle, note, and emoji. | A Pulse ID already carried an optional name. An on-chain profile would be a new transaction and would expire when Elektron prunes history (~137 days). RING/ANSW must stay unchanged. | ACCEPT NOW for the ID and the local address book. DEFER the on-chain publish. | The QR and the address book need no protocol change and survive pruning. Publishing on Elektron is TEST FIRST after Stage 2, not part of this change. | ID fields done. Chain publish not started. | Owner: check PUBLIC, scan the ID on a second device, confirm the address book shows the name and handle. | `src/contacts/pulseId.js`, `src/contacts/contacts.js`, `src/components/PulseIdCard.js`, `src/pages/PulseApp.js` | public-card commit |

## Awaiting Tests

- Stage 2: RING reaches the public mempool and the other device observes and decrypts it; ANSW does the same in reverse. Plan: `STAGE2_TEST_PLAN.md`.
- Whether `/api/address/:addr/txs` includes `confirmed: false` mempool transactions.
- Whether a many-output 547/548 transaction is accepted by Elektron relay (dust and standardness).
- Stage 3 audio and Stage 4 video on two real devices. Not run here.

## Deferred Work

- Fee and eviction experiments (Stage 7) until Stage 2 has a txid.
- Direct Elektron mobile-node integration (Stage 8). The web app uses the public REST explorer.
- On-chain public profile via a new P2FK message. See the UX decision below. Not implemented. Do not add it until Stage 2 has a successful RING and ANSW, and a separate test shows a non-call dust transaction relays.

## Rejected Recommendations

None. No specialist report has recommended a protocol change.

## Real-World Test Results

None. This environment cannot place a two-device Elektron call. Do not invent timings, txids, or ICE results.

## Current Known Issues

- Public explorer websocket `GET /api/v1/ws` returns 404. The app polls.
- `GET /api/address/:addr/txs/mempool` returns 404. The monitor uses `/api/address/:addr/txs` and ignores confirmed transactions. Unconfirmed inclusion is unproven while the mempool is empty.
- Signaling dust sits 1 and 2 leptons above the documented 546-lepton P2PKH dust threshold. A node with a higher dust fee would reject a multi-output signal. Not observed.
- Pages attempt 1 failed only because Pages was disabled. Attempt 2 succeeded. The Node 20 action warning is addressed on this branch and is not yet deployed.
- No live audio or video proof on Elektron.

## Next Milestone

Stage 2. The owner runs `docs/agents/STAGE2_TEST_PLAN.md` on two devices and pastes both call logs. Do not change RING/ANSW, compression, ECIES, or transaction construction unless that test returns a specific reject reason.
