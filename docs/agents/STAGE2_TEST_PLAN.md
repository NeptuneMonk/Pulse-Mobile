# Stage 2 test plan

Prove that an Elektron mempool can carry a RING from one Pulse Mobile device to another, and an ANSW back, without confirming the transactions.

This environment cannot run the test. Results below are blank on purpose.

## What you need

- Two phones or computers, each with a current browser, on the internet.
- Both open the same build (GitHub Pages https://neptunemonk.github.io/Pulse-Mobile/ after this branch is merged, or `npm start` on a shared checkout).
- A way to put Elek on each **signaling address** shown in the app. That address looks like a Bitcoin address. It is an Elektron address. Bitcoin sent to it does not arrive.

## How much Elek

From the current client and from Elektron `src/policy/policy.cpp` (not from a broadcast):

- A P2PKH output is treated as dust when its value is **below** 546 leptons at the default dust rate (3000 lep/kvB). RING outputs are **547**. ANSW outputs are **548**. They are above that default, so they are not the single-dust-output rule (`MAX_DUST_OUTPUTS_PER_TX` is 1, and it counts only outputs below the threshold).
- The payload is split into 20-byte chunks. Each chunk is one 547 or 548 lepton output, plus the recipient and sender outputs. An audio SDP was described in the original phone code as compressing to a few hundred bytes before encryption. Encryption and the signature add on the order of 200 bytes. A rough audio RING is on the order of **40 outputs**, about **22,000 leptons** of dust, plus a fee. The client uses about **3 leptons per virtual byte**, with a floor of 300 leptons, unless you have a higher rate stored from a retry.
- Video SDPs are larger. More outputs, more leptons.
- **Fund each signaling address with 0.01 Elek (1,000,000 leptons).** That covers several audio attempts and a video attempt, including change. If the balance is short, the log shows `RING_BROADCAST` or `ANSW_BROADCAST` with `ok: false` and the error text. There is no fee experiment in this test. Do not lower the dust values.

Where the coins come from is outside this repo. Elektron has no faucet documented in the client. Use a miner, an exchange, or someone who already holds Elek, and send to the address on the signaling-key panel. Wait until the panel shows a balance (it reads the public explorer, which can be slow).

## Steps

Do this once for audio. Repeat later for video only after audio signaling works. Video is Stage 4. This plan stops at signaling plus "the peer connection reached connected" if it happens to; a connected call is a bonus, not a reason to skip the log.

1. Device A: open the app. Copy the signaling address. Fund it. Confirm the balance.
2. Device B: same, with its own address.
3. On each device open Settings, or the call screen, and clear the call log so the paste starts clean.
4. Device A: open "Your Pulse ID", copy the ID or show the QR.
5. Device B: paste or scan that ID. The recent list should show A's name or address.
6. Device B: copy its own Pulse ID to A the same way, so A can call B. (Either direction is fine. The rest assumes A calls B.)
7. Device A: open the dialer and place an **audio** call to B. Do not hang up.
8. Watch B. Within about two minutes an incoming call should appear. Accept it.
9. Leave both devices on the call screen until either the log says `WEBRTC_CONNECTED` or the call times out (about 90 seconds) or you hang up.
10. On **each** device, copy or export the call log. Paste both into the report, unedited.

## What to look for

On the caller log, in order when it works:

- `CALL_START` direction outgoing
- `RING_CREATED` with a byte count
- `RING_BROADCAST` with `ok: true` and a `txid`
- `ANSW_OBSERVED` with a txid
- `ANSW_DECRYPTED` with a byte count
- `ICE_STATE` lines and, if the path works, `WEBRTC_CONNECTED` with `elapsedMs`
- `CALL_END` when you hang up

On the recipient log:

- `RING_OBSERVED` with the caller's txid (this can appear before you accept)
- `RING_DECRYPTED` after you accept
- `ANSW_CREATED`
- `ANSW_BROADCAST` with `ok: true` and a txid
- the same ICE and `WEBRTC_CONNECTED` / `CALL_END` lines

Also open the txid on https://mempool.elektron-net.org and note whether it is in the mempool (unconfirmed is success for this test) or rejected.

If `RING_BROADCAST` is `ok: false`, paste the error string exactly. In particular keep any `dust`, `min relay fee not met`, `txn-mempool-conflict`, or `too-long-mempool-chain` text. That is the evidence for a later protocol change. Do not change the app during the test.

## Blank result sheet

```
Date:
Build (Pages URL or git commit):
Device A (browser, OS):
Device B:
Caller txid:
Recipient txid:
Caller RING_BROADCAST:
Recipient RING_OBSERVED:
Recipient ANSW_BROADCAST:
Caller ANSW_OBSERVED:
WEBRTC_CONNECTED on A (elapsedMs or absent):
WEBRTC_CONNECTED on B:
Full caller log:
Full recipient log:
```
