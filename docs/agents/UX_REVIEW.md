# Stage 6 UX review

Reviewed 2026-12-09 from `src/` on `main` after PR #19. No application code was changed. The 5 Dec 2026 review (PR #6) and its screenshots in `docs/agents/ux-screenshots/` are the earlier pass. Decision rows for that pass stay in `INTEGRATION_STATUS.md`. This file is the stage 6 pass. Items marked **Code** were read and not clicked. Nothing here was run on Android or iOS.

## Top 5

1. **High.** A failed call says SIGNAL LOST. Empty wallet, lookup failure, and ICE failure look the same.
2. **High.** The incoming call is a small card at the top-right, with a 30-second countdown, not a full-screen ring.
3. **Medium.** First run silently creates a key. The funding card is the first screen, and it does not say the other person also spends Elek to answer.
4. **Medium.** The balance is a total, not the cost of the next call. A video ring can fail for fee size while the total still looks funded.
5. **Medium.** The microphone is requested when the dialer opens, and again when the call starts. A wifi-to-cellular switch is invisible until a broadcast fails.

## Findings

### U-01 High — failures share one label

`src/components/ActiveCall.js` lines 983 and 1051 render `SIGNAL LOST` when `callState` is `ended`. The catch paths log `OUTGOING CALL FAILED` or `ANSW FAILED` with `e.message` and then hang up. `src/signaling/txBuilder.js` throws `Insufficient balance: need ~N sats, have M`. After PR #19, a dead explorer throws `Wallet lookup failed (network): …` from `src/signaling/utxoFetch.js`. Neither string is what the call screen shows. The 2026-12-09 failure (ANSW built, then "No UTXOs" while the change address held 442,035 leptons) would have looked like a dropped call.

Proposed fix: map `Insufficient balance` and `Wallet lookup failed` to two sentences and a next step. Leave the raw line in the debug log. Do not print the WIF or the UTXO set.

Effort: small, one commit in `ActiveCall.js`. Risk: low. A wrong mapping that hides a real ICE failure would be worse, so only match those two prefixes and leave everything else as the current ended state with its `CALL_END.reason`.

### U-02 High — incoming call is a corner card

`src/components/IncomingCallAlert.js` line 73 is `fixed top-4 right-4 z-50 w-72`. Accept and Decline are `text-[10px]` (lines 120–129). The countdown starts at 30 seconds (line 29) and then calls `onMissed` or `onDecline` (lines 51–63). The ringtone starts on mount (lines 36–42), which mobile browsers block unless the page was already unlocked. The card says "via Elektron mempool" (lines 112–114).

Proposed fix: full-screen incoming call, name, Answer and Decline at the bottom, at least 44px. Keep the ringtone unlock that already exists.

Effort: small layout commit. Risk: low. Do not change when a RING is accepted. A missed-call timeout change should stay a separate decision so a slower answer is not cut off by accident.

### U-03 Medium — first run and the Pulse ID

`src/pages/PulseApp.js` calls `loadOrCreateIdentity` on mount. `src/storage/keys.js` lines 34–42 write a WIF with no explanation. The first card is `SignalingKeyStatus` (`src/components/SignalingKeyStatus.js` lines 52–76): address, "Checking fee balance…", "No Elek yet", Explorer. The Pulse ID QR is `src/components/PulseIdCard.js`. The raw `pulse://` string is still on the card. Contact rows still show the base58 address.

Proposed fix: one sentence on the QR ("this is how someone calls you, it is not a payment"). Keep the address behind a disclosure. Do not move the funding card off the page until that card still says Elektron coins, not Bitcoin (`SignalingKeyStatus.js` lines 58–61).

Effort: copy and layout, one commit. Risk: medium if the address disappears entirely. Support needs the address. Hide it, do not delete it.

### U-04 Medium — balance and fee before the call

`SignalingKeyStatus.js` lines 20–24 add main and change totals and line 70 prints the sum. It does not estimate a RING. `src/signaling/signalCost.js` is the same formula as the insufficient-balance check. A video offer after PR #18 was still about 95,876 leptons before the codec cut, against a balance that can look healthy. Both sides pay: the answer is a 548-lepton transaction too (`webrtcPhone.js` lines 28–29). The UI does not say that.

Proposed fix: under the balance, one line for "a voice call costs about N, a video call about M, and answering spends credit too", using `estimateCallSats` on a recent offer size or a stated constant. Update the constant when codec trimming ships.

Effort: small. Risk: the estimate assumes one input and fee rate 3. Label it as an estimate so a shortfall still shows the real error from U-01.

### U-05 Medium — permission prompts

`src/components/PhoneDialer.js` line 66 calls `preflightMicrophone` when the dialer opens. The call waits again in `requestCallMedia` before any RING. A denial on the call screen is the dedicated panel in `ActiveCall.js` lines 915–925, with Retry and Dismiss, and it says no signal was sent. QR scan asks for the camera only. That part is in good shape.

Proposed fix: do not remove the dialer preflight until a phone test (the open UX T5). If it stays, the dialer should say why the prompt appeared.

Effort: copy only if the preflight stays; a behavior change is a separate commit. Risk: removing the preflight can surprise people who were used to granting the mic before the call. The second wait already blocks the RING, so the product does not need both forever.

### U-06 Medium — network switching

There is no online/offline banner. `ActiveCall.js` `visibilitychange` only logs. A wifi-to-cellular change drops the explorer fetch. Before PR #19 that became "No UTXOs" in about 100–200 ms. After PR #19 it should throw `Wallet lookup failed (network)` and log `UTXO_FETCH` with address, attempt, status, and error. The screen still uses U-01's label, so the user cannot see the difference. ICE on an existing call is not restarted when the network changes.

Proposed fix: U-01's sentence for the lookup error, plus a single "You are offline" line when `navigator.onLine` is false. Do not restart ICE in this commit.

Effort: small. Risk: low. An ICE restart without a new offer does not reconnect a call that already exchanged one SDP.

### U-07 Low — call controls

In-call mute, camera, and hang-up live in `ActiveCall.js`. Mute and camera buttons are `w-10 h-10` (40px). Hang-up is larger (`w-12`). Tabs are short. Instructional type is often 8–11px on `#070b07`. The 5 Dec review measured about 2.8:1 for inactive tabs. That contrast was not re-measured in this pass.

Proposed fix: 44px targets and one step up in type, without changing the green terminal look.

Effort: small, easy to get wrong on a 360px width. Risk: low if hang-up stays on screen. Check 360 and 390 widths. This pass did not.

### U-08 Low — history says completed too early

`PulseApp.js` still records an outgoing or incoming attempt as `completed` before the peer connection exists. A failed attempt can show `completed · 0s`. The 5 Dec review saw that. The write was not re-run here.

Proposed fix: write `ringing` or `failed` until `connectionState` is `connected`.

Effort: small. Risk: low. Missed calls must stay missed, not become failed.

## Not re-tested

No phone. No screenshot session in this pass. Ringtone-after-gesture, the 360px hang-up position, and QR scan of a real code are still the 5 Dec notes plus later device calls, not a new browser pass.
