# Executive Summary

Pulse Mobile can be tapped through like a phone, and the QR add-contact path works, but a person who does not know Elektron cannot finish a call. The first screen is a signaling-key panel: a legacy-looking address, an Elek balance, a Bitcoin warning, and a WIF backup. Calling is a second step, behind that panel. When a call cannot be signaled, the phone says **SIGNAL LOST** and the only explanation is a Settings debug log. On a 360×640 screen the hang-up button is below the fold during that failure.

Reviewed 5 Dec 2026 from `src/` plus a local `npm start` session (Create React App on `http://127.0.0.1:3000`). Chrome headless, mobile viewports, `--use-fake-device-for-media-stream`. Permission denial was a second launch without `--use-fake-ui-for-media-stream`. Screenshots are in `docs/agents/ux-screenshots/`.

`docs/agents/THREAT_MODEL.md`, `docs/agents/ELEKTRON_INTEGRATION.md`, and `docs/agents/INTEGRATION_STATUS.md` were not in the tree. Security-sensitive recommendations are marked **Security review required: YES** and should be checked against the threat model when it exists. This review did not change application code.

Labels used below: **Ran** (seen in the headless session), **Code** (read, not exercised), **Device** (needs a real phone).

### Direct answers

**Can someone who knows nothing about crypto make and receive a Pulse call?** They can open the app, get an identity with no setup step, show a QR, paste or scan a Pulse ID, and press a call icon. They cannot complete a call until the signaling address holds Elek, and the screen never says that in phone language. Receiving also needs the page to stay open in the browser, Elek on the recipient's key (the answer is a transaction too), and the recipient to notice a small card at the top-right. **Ran** for the outgoing attempt and the empty balance. **Code** for receive. **Device** for a real ring.

**Can they make a call without knowing what a mempool is?** Not from this UI. The document title is `Pulse Mobile — Elektron-Mempool Signaled Voice & Video` (`src/config/brand.js` `appTitle()`, `src/index.js`). The header repeats "Elektron mempool" twice (`src/pages/PulseApp.js` around 308–316). The incoming card says "via Elektron mempool" (`src/components/IncomingCallAlert.js` 101–103).

**Do they understand what a Pulse ID is?** The card is labeled "YOUR PULSE MOBILE ID" and shows a QR, which is the right idea. The sentence under it says the code "is your signaling address and encryption key." The raw `pulse://id?a=…&x=…&y=…` string is printed in 8px green. **Ran.**

**Is the QR workflow obvious?** Showing, copying, pasting, and opening the camera are obvious. Paste of a valid `pulse://` ID saved a contact named Ada (**Ran**). Paste of garbage toasted "That text is not a Pulse ID" (**Ran**). Scanning a real code was not completed: the fake camera is a green test pattern (`12-qr-scan-fake-camera.png`). There is no system share sheet (**Code**).

**Does displaying a blockchain address confuse users?** Yes. The signaling address is the second thing on screen, styled like a receive address, and every contact row repeats a full base58 address (`03-contact-saved-390.png`).

**Does the signaling balance look like a wallet?** Yes. It is the first card, amber, with "No Elek yet — fund this address", an Explorer link, and "BACKUP / IMPORT KEY". The copy says "It is not a wallet" in the same paragraph that says lepton, mempool, Bitcoin, and version byte (`src/components/SignalingKeyStatus.js` 53–77). **Ran.**

**Can signal availability be communicated without wallet complexity?** Yes. A single line such as "Ready to call" or "Add signal credit before calling or answering" is enough on the phone screen. The address, Explorer, and WIF belong on a funding/troubleshooting screen. Both people spend credit (RING and ANSW), which the UI never says (**Code**, `broadcastRing` / `broadcastAnswer` in `src/signaling/webrtcPhone.js`).

**What could leave the normal interface?** The header mempool paragraph, the signaling-key card, the raw address under each contact, the raw `pulse://` string, the hand-entry form for PKX/PKY, the call debug log, "P2P ENCRYPTED", and the status-message field (it is stored locally and never sent).

**What takes too many taps?** To call someone already saved: scroll past the funding card, **OPEN DIALER** (this asks for the microphone), then a phone icon. The contact row itself only has **REMOVE**. There is no redial from history.

**What happens when something fails?** The in-call line becomes **SIGNAL LOST**. It does not say why, and it does not point at the "No Elek yet" line sitting above it (`07-signal-lost-390.png`). The cause is appended to Settings → CALL DEBUG (`10-settings-debug-log.png`). No-answer (90s), ICE failure, and a user hang-up do not share one clear label (**Code**).

**Can users tell Ringing / Connecting / Connected / Failed / Ended?** Partially, and the words are not those words. Observed: dialer **RINGING...** for a fraction of a second, then **PREPARING MEDIA...**, then **SIGNAL LOST**. Other code paths say BROADCASTING SIGNAL, WAITING FOR ANSWER, ESTABLISHING DIRECT LINK, CONNECTED — DIRECT P2P, SIGNAL LOST. History recorded the failed attempt as `outgoing · Ada · completed · 0s` (**Ran**, `09-history-completed-0s.png`).

**Does it behave well on an actual phone?** Not established. Layout was checked in headless Chrome at 360×640, 375×667, 390×844, and 412×915. No horizontal overflow at those widths (**Ran**). Hang-up was off-screen at 360×640 (**Ran**). Android Chrome and iOS Safari were not used.

**Are buttons big enough?** Audio, video, and voicemail icons in the dialer are 44×44 (**Ran**). Hang-up in the call view is 48×48 (`w-12 h-12`) but was not on screen at 360×640. Tabs are about 31px tall. The dialer close control is 16×16. The signaling address hit target is 17px tall. Settings switches are 48×24.

**Can primary actions be reached one-handed?** The dialer is vertically centered, which is reasonable. The incoming-call card is `fixed top-4 right-4` (**Code**). Hang-up on a short screen requires a scroll past the funding card (**Ran**).

**Is important text readable?** The product name, the "No Elek yet" line, contact names, and the QR are readable. Instructional copy is 8–11px. Inactive tabs measured about **2.8:1** against `#070b07` (WCAG AA for normal text is 4.5:1). The raw Pulse ID is 8px at about **2.8:1**.

# First-Run Experience

There is no welcome, no "create your Pulse ID" step, and no explanation of what has to happen before the first call. `PulseApp` calls `loadOrCreateIdentity()` on mount (`src/pages/PulseApp.js` 58–66, `src/storage/keys.js` 34–42). A WIF is written to `localStorage` key `pulse_signaling_wif` immediately. If that throws, the UI stays on "Preparing signaling key…" (`PulseApp.js` 302–304) with the error only in a toast. **Code** for the error path. The happy path was **Ran**: the first paint is the screen in `01-first-run-390x844.png`.

Order on a phone (single column; the `lg:grid-cols-[280px_1fr]` split in `PulseApp.js` 318 does not apply under 1024px):

1. Wordmark, tagline "Elektron-Mempool Signaled Voice & Video", and a right-aligned paragraph that says mempool twice.
2. **SIGNALING KEY** card (`SignalingKeyStatus`).
3. Tabs CALL / HISTORY / VOICEMAIL / SETTINGS.
4. **OPEN DIALER**, then the Pulse ID QR, then paste/scan, then the contact list.

At 390×844 the funding card fills the first screen. OPEN DIALER was on the first screen (document y ≈ 445–476). The contact list was below the QR. At 360×640 the same stack pushes the QR to the bottom edge (`02-first-run-360x640.png`).

Reload kept the same address and the saved contact (**Ran**). There is no service worker (`public/` has no worker). A cold load with the network disabled failed with `net::ERR_INTERNET_DISCONNECTED` and an empty page (**Ran**). That is normal for this dev server; the production Pages build is also a static bundle with no offline shell (**Code**, no service worker in the repo).

The static `<title>` is "Voice & Video" until JavaScript runs (`public/index.html` line 15). After boot the title is the mempool tagline (**Ran**).

# Pulse Identity

Identity creation is silent and local. The user-facing name is split across two concepts that a new person cannot tell apart:

| Surface | What the user sees | File |
| --- | --- | --- |
| Signaling key | Base58 address, Elek total, Explorer, WIF import | `src/components/SignalingKeyStatus.js` |
| Pulse ID | QR of `pulse://id?a&x&y&n` | `src/components/PulseIdCard.js`, `src/contacts/pulseId.js` |

The Pulse ID is the right object for the product. `encodePulseId` puts the address and both public-key halves in one text (`pulseId.js` 22–28). The card tells the user to show the code or send the text, and it says the code is not a payment request (`PulseIdCard.js` 38–39). That last clause is useful. The words "signaling address and encryption key" are not.

The name field commits on blur only (`PulseIdCard.js` 25–27, 46). The QR and COPY ID use the saved `displayName`, not the draft. Typing a name and copying before leaving the field shares an ID with no name. **Code.** Not re-checked in the browser.

COPY ID uses `navigator.clipboard` and, on failure, tells the user to select the text underneath (`PulseIdCard.js` 16–22). Clipboard success was not measured in this session.

BACKUP / IMPORT KEY reveals "Copy WIF (treat this like a password)" and a textarea (`SignalingKeyStatus.js` 80–98). The key in `localStorage` is unencrypted (`src/storage/keys.js` header comment). That backup has to stay reachable. It should not sit on the call screen.

# Contacts and QR Flow

Adding a contact by paste **Ran**:

- Garbage text → toast "That text is not a Pulse ID".
- `pulse://id?a=1Boat…&x=<64 hex>&y=<64 hex>&n=Ada` → toast "Saved Ada", row titled Ada, full address underneath, **REMOVE** only.

The row is not a button. `PulseApp.js` 392–402 renders the name, the address at `text-[9px] text-green-800`, and remove. There is no edit. `src/contacts/contacts.js` has `addContact` and `removeContact` only. Removing does not ask. The REMOVE control measured 32×44 at 390px wide, easy to miss and easy to hit by accident.

Empty copy calls the list "recent IDs" (`PulseApp.js` 353, 390). The dialer's empty state says "NO CONTACTS WITH ENCRYPTION KEYS" even when the list is simply empty (`PhoneDialer.js` 384–386).

**Scan QR** toggles an inline `<video>` (`src/components/QrScanner.js`). With a fake camera the video was 1280×720 and showed the Chromium test pattern (`12-qr-scan-fake-camera.png`). No viewfinder, no "point at their Pulse ID" line, no torch. CANCEL SCAN is 44px tall. Decoding a real Pulse QR was **not** run.

Scan permission denial **Ran**: the scanner closed and a toast said "Allow microphone access when the browser asks…" (`13-scan-denied-mic-toast.png`). Cause: `requestUserMedia` always requests audio (`src/phone/mediaPermissions.js` 29–31), and `permissionHint` always talks about the microphone (`mediaPermissions.js` 66–69). A QR scan does not need a microphone.

The hand-entry form is behind "Enter an address and key by hand" (`PulseApp.js` 404–412, `15-manual-key-form.png`). Placeholders: Signaling address, Encryption PKX (hex), Encryption PKY (hex). That form is a troubleshooting tool. It is the only way to fix a bad name, because contacts cannot be edited.

Self-ID paste is rejected with "That ID is this device" (`PulseApp.js` 271–273). **Code.**

# Calling

The only call buttons are inside `PhoneDialer`, opened with OPEN DIALER (`PulseApp.js` 354–357, 468–474).

**Ran** at 390×844 and 360×640 with the microphone allowed:

1. Dialer opens centered. Header shows MIC OK. Search is focused (`PhoneDialer.js` 64–67).
2. Ada's row shows a truncated address (`1BoatSLRHtK…`), a lock icon, and three 44×44 buttons: audio, video, voicemail (`04-dialer-390.png`, `05-dialer-360.png`). They fit at 360px wide (last button ended near x=321).
3. Audio call showed **RINGING...** in the dialer, then the dialer closed and `ActiveCall` showed **PREPARING MEDIA...** (`06-preparing-media-390.png`).
4. About 8 seconds later the line was **SIGNAL LOST** (`07-signal-lost-390.png`).

The dialer's RINGING state is a 600ms `setTimeout` before `onCall` (`PhoneDialer.js` 82–88). It is not the network. `hangUp` in the dialer (107–120) does not clear that timer, so a hang-up in that window still starts `ActiveCall`. **Code.**

`ActiveCall` then keeps the label PREPARING MEDIA through `getUserMedia` and through ICE gathering, which waits up to 5 seconds (`src/signaling/webrtcPhone.js` `createOffer`, 88–106). Only after that does the label become BROADCASTING SIGNAL (`ActiveCall.js` 309–310, 707).

Observed failure cause, from CALL DEBUG after this run: `Point is not on elliptic curve`. The test contact used synthetic hex that is not a real curve point, so this session did **not** broadcast an underfunded transaction. The UI path is the same one an empty balance uses: `initiateOutgoingCall`'s `catch` logs `OUTGOING CALL FAILED: ${e.message}` and sets `ended` (`ActiveCall.js` 371–374). It does not toast. The empty-balance string in code is `Insufficient balance: need ~… sats, have … sats. Fund your wallet and try again.` (`src/signaling/txBuilder.js` 308–309). A missing-UTXO string includes the main, change, and royalty addresses (`txBuilder.js` 209–210). Both would surface only in the debug log.

`startOutgoing` writes the history row as `status: 'completed'` before the call connects (`PulseApp.js` 191–198). `updateCallDuration` then forces `status: 'completed'` again (`src/phone/callHistory.js` 47–54). The failed attempt was stored as `outgoing · Ada · completed · 0s` (**Ran**). The type allows `failed` and `no_answer` (`callHistory.js` 18) and nothing in the call view sets them.

No-answer is a 90s timer that calls `hangUp()` (`ActiveCall.js` 365–369 and 478–483). Hang-up sets SIGNAL LOST and leaves the screen after 1 second (`ActiveCall.js` 500–513). A broadcast error sets SIGNAL LOST and **stays** until the user taps hang-up. ICE `failed` calls `hangUp()` immediately (`ActiveCall.js` 117–119). A person cannot tell those apart.

Connected controls exist only after `callState === 'connected'` (`ActiveCall.js` 753–774): mute and, for video, camera. They are `w-10 h-10` (40px). Hang-up is always shown, `w-12 h-12`, with no accessible name. Video full-screen uses `src/phone/fullscreen.js` and no-ops when the API is missing. The local preview uses `h-18` (`ActiveCall.js` 652). Tailwind's default scale has no `h-18` (`tailwind.config.js` does not extend spacing), so that height class does nothing.

A connected call, a video call, mute, and camera-off were **not** reached. Media acquisition itself did succeed in the debug log (`MEDIA ACQUIRED — audio:1 video:0`) before the encrypt error.

In-call vocabulary (`ActiveCall.js` 639–711): TUNING FREQUENCY, BROADCASTING SIGNAL, SCANNING FOR RESPONSE, LOCKING FREQUENCY, ESTABLISHING DIRECT LINK, CONNECTED — DIRECT P2P, P2P ENCRYPTED, SIGNAL LOST. None of those map cleanly onto Ringing / Connecting / Connected / Failed / Ended.

# Incoming Calls

Not triggered in the browser. There is no second funded identity here, and a synthetic mempool transaction was not injected. This section is **Code**.

`createCallMonitor` polls `addressTxsUrl` every 4 seconds and swallows network errors (`src/signaling/webrtcPhone.js` 408–431). On a RING, `PulseApp.js` 78–185:

- Drops the user's own addresses and repeats inside 10 seconds.
- If already in a call, ignores the ring, unless glare and the local address sorts higher, in which case the outgoing call is cleared with only a debug line `GLARE — yielding to incoming RING`.
- If `accept_calls` is off and the answering machine is off, the ring is stored as missed/declined and the caller is not told. The caller waits up to 90s and then sees SIGNAL LOST.
- If `accept_calls` is off and the answering machine is on, the app auto-answers. There is no incoming card.
- Otherwise it sets `incoming` and mounts `IncomingCallAlert`.

The alert is a 288px card (`w-72`) fixed at `top-4 right-4` (`IncomingCallAlert.js` 62). It is not a full-screen incoming call. Accept and Decline are `py-2` with 10px type, so they are likely under 44px tall (not measured). The subtitle is "via Elektron mempool". Unknown callers are labeled with the first 8 characters of an address (`PulseApp.js` 122–125). A 30s countdown calls `onMissed` (`IncomingCallAlert.js` 28, 40–53).

Accept always starts `callType: 'audio'` (`PulseApp.js` 231–236). Video is detected later from the SDP (`ActiveCall.js` `sdpHasVideo`, 399–405), so a video call can still open the camera, but the incoming card does not say video.

Ringtone is Web Audio started from the alert's effect (`src/phone/callTones.js` `startRingtone`). That effect is not a user gesture. Mobile Safari and Chrome often leave `AudioContext` suspended in that situation. **Device.**

The page has to be open and the poll has to be running. There is no push notification, no wake lock, and backgrounding only writes `TAB IN BACKGROUND — CALL MAY DROP` to the debug log (`ActiveCall.js` 518–527). Nothing is shown to the user.

# Permissions

Microphone and camera go through `src/phone/mediaPermissions.js` only. That part of the structure is sound. The prompts are attached to the wrong moments.

| Action | What is requested | What the user is told | Evidence |
| --- | --- | --- | --- |
| Open the dialer | Microphone, then the stream is stopped | MIC OK, or NO MIC plus "MICROPHONE REQUIRED — GRANT PERMISSION IN BROWSER SETTINGS" | **Ran** `11-mic-denied.png`. Check is `PhoneDialer.js` 52–62. Buttons get `disabled` when the mic is unavailable (`428–431`). |
| Start a call after MIC OK | Microphone again, camera as well for video | ActiveCall permission panel if denied (`ActiveCall.js` 585–603): "Grant … permission in your browser settings" | **Code.** The dialer already consumed the prompt, so this screen appears when the dialer check passed and the call-time request fails (typical for camera). |
| Scan QR | Camera **and** microphone | Denial toast is the microphone hint | **Ran** `13-scan-denied-mic-toast.png` |
| Record a greeting or a local voicemail | Microphone | `permissionHint` toast | **Code** (`CallSettings.js` 54–79, `PhoneDialer.js` 123–166) |

Denial recovery never deep-links to site settings (browsers do not allow that reliably). The dialer footer is the clearest sentence in the app. The QR toast is the wrong device. There is no "Try again" that re-requests after a denial; `getUserMedia` will not re-prompt until the user changes the browser setting, and the UI does not say that distinction beyond "browser settings".

The in-call permission panel (**Code**, `ActiveCall.js` 585–603) has a DISMISS button and does not offer a one-tap retry. DISMISS calls `onEnd()` immediately.

# Failure States

| Situation | What the person sees | Where it actually goes | Evidence |
| --- | --- | --- | --- |
| New key, zero Elek | "No Elek yet — fund this address" on the funding card. A call still starts. | Broadcast throws the sats/wallet sentence or the UTXO sentence. UI: SIGNAL LOST. | Balance line **Ran**. Throw text **Code** (`txBuilder.js` 209, 309). |
| Any `broadcastRing` / `broadcastAnswer` error | SIGNAL LOST, hang-up still required to leave | `callLog` only (`ActiveCall.js` 371–374, 463–475) | **Ran** for a bad public key (`Point is not on elliptic curve` in `10-settings-debug-log.png`). Same catch for low balance. |
| No answer, 90s | SIGNAL LOST for about 1s, then the call screen closes | History updated as completed, duration 0 because the timer starts only when connected | **Code** |
| ICE failed | Same hang-up path | Debug: `DIRECT LINK FAILED` | **Code** |
| Peer has calls off and no answering machine | Caller waits, then SIGNAL LOST | Callee stores a missed row and shows nothing (`PulseApp.js` 132–143) | **Code** |
| Explorer down | "Balance unavailable" plus the raw error under the funding card (`SignalingKeyStatus.js` 72–78). Incoming monitor keeps polling forever with an empty `catch` | No banner, no retry button | **Code.** This session's explorer was reachable enough to return an empty balance. |
| Offline cold start | Browser error page, app does not load | No service worker | **Ran** |
| Offline after load | Stale "No Elek yet" (balance is fetched once per identity). A call ends as SIGNAL LOST. | Poll errors ignored | **Code** |
| Bad pasted ID | Toast "That text is not a Pulse ID" | Stays on the form | **Ran** |
| Camera/mic denied inside a call | Dedicated "ACCESS DENIED" panel | — | **Code** |
| QR camera denied | Mic-worded toast, scanner closes | — | **Ran** |

CALL DEBUG is on the Settings tab for everyone (`PulseApp.js` 454–462), above no disclosure. It is the only place a failed call is explained, and the lines use MEMPOOL, SDP, ICE, and TX.

# Mobile Layout

Viewports checked in headless Chrome with `isMobile` and touch, device scale 2. `documentElement.scrollWidth` matched the viewport at 360, 375, 390, and 412. No horizontal overflow (**Ran**).

| Check | Result |
| --- | --- |
| 360×640 first screen | Funding card, tabs, top of the QR. Tagline wraps to two lines. Header paragraph is `text-right` and looks ragged (`PulseApp.js` 313, `02-first-run-360x640.png`). |
| 390×844 first screen | Funding card through the start of the Pulse ID card (`01-first-run-390x844.png`). |
| 412×915 | Same stack, no overflow (**Ran**, screenshot not kept). |
| Dialer at 360 and 390 | Fits. Three 44px round buttons fit on one row. Close glyph is 16×16 (`PhoneDialer.js` 207–210). Search field text box is about 15px tall. |
| Call at 390×844 | Funding card stays above the call. Hang-up was visible (`07-signal-lost-390.png`). |
| Call at 360×640 | Hang-up `getBoundingClientRect().top` was **675** in a **640**px viewport. Not visible without scrolling (`08-hangup-below-fold-360x640.png`). The funding card occupies the space where the call controls need to be. |

`body` padding uses `env(safe-area-inset-*)` (`src/index.css` 10–18). `position: fixed` elements do not inherit that padding. The incoming card (`top-4`) and the Sonner toaster (`bottom-center` in `src/App.js`) can sit under a notch or a home indicator. **Code.** The toaster did cover the bottom of the contact list after "Saved Ada" (`03-contact-saved-390.png`).

`public/manifest.json` is `display: standalone`, `orientation: any`, dark theme. There is no install hint in the UI. A home-screen launch was not tested.

The call surface is inline in the page (`ActiveCall` comment: "not as a modal overlay"). On a phone the funding card, the header essay, and the call compete for one column. During a call the funding card should not remain above the controls.

# Accessibility

No `aria-*` attributes exist under `src/` (search covered `aria-` and `role=`). Icon-only controls:

- Dialer close: no name (`PhoneDialer.js` 207).
- Audio/video/voicemail: `title` only, which is unreliable with touch and with some screen readers (`PhoneDialer.js` 436, 449, 461).
- In-call hang-up: no `title` and no name (`ActiveCall.js` 777).
- Mute, camera, full-screen: `title` only, and mute/camera are 40px.
- Settings switches: a `<button>` with no `aria-pressed` (`CallSettings.js` 138–143, 164–169). Measured 48×24.

The name-on-ID field is the only labeled input (`PulseIdCard.js` 41). Contact fields, the paste box, the search box, and the status box use placeholders alone.

Tabs are four `<button>`s, not a tablist (`PulseApp.js` 322–329). Inactive tabs use `text-green-800` (`#166534`) on `#070b07`. Measured contrast about **2.78:1** at 10px. Header helper text and the Pulse ID explanation use `text-green-700` at 9–10px, about **3.95:1**. The raw `pulse://` line is 8px `text-green-800`, about **2.78:1**. Primary green (`text-green-300` / `text-green-400`) and the amber balance line are readable in the screenshots.

`prefers-reduced-motion` is not referenced. `animate-pulse` is on the incoming card, the dialer ring, and several call states. Emulating reduced motion on the idle home screen left zero running animations, because nothing there pulses until a call. A ringing call was not re-shot under reduced motion. Treat the gap as **Code**.

The dialer does not trap focus and does not close on Escape (`PhoneDialer.js` has no key handler). Focus does move to the search field. **Code**, with the focus move consistent with the search caret visible in `05-dialer-360.png`.

Color is backed by text for call state and for MIC OK / NO MIC. The lock vs warning icons on a contact (`PhoneDialer.js` 422–426) are 9px and have no text.

# Crypto Terminology

Strings a person hits on the normal path:

| Location | String |
| --- | --- |
| `src/config/brand.js` 15–16, document title | "Elektron-Mempool Signaled Voice & Video"; description names the Elektron mempool |
| `PulseApp.js` 313–315 | "Signals ride the Elektron mempool." |
| `SignalingKeyStatus.js` 56–71 | SIGNALING KEY, Elektron, lepton, mempool, wallet, Bitcoin, version byte, Elek, Explorer |
| `SignalingKeyStatus.js` 88–91 | WIF |
| `PulseIdCard.js` 39 | "signaling address and encryption key" |
| `PulseApp.js` 408–409 | "Signaling address", "Encryption PKX (hex)", "Encryption PKY (hex)" |
| `IncomingCallAlert.js` 102 | "via Elektron mempool" |
| `ActiveCall.js` 640–711 | BROADCASTING SIGNAL, DIRECT P2P, P2P ENCRYPTED |
| `PulseApp.js` 432–434 | WebRTC, "Elektron signaling packet" |
| `public/manifest.json` description, `public/index.html` meta | Elektron mempool |
| `txBuilder.js` 309, debug only today | "sats", "Fund your wallet" |

Radio-flavored words (TUNING FREQUENCY, SIGNAL LOST) fit a communications appliance. Mempool, lepton, Elek, WIF, PKX, sats, and Bitcoin do not.

The address format is a separate problem from the words. Elektron P2PKH uses Bitcoin's version byte, so the address looks like a Bitcoin address (`src/config/chain.js` header, `SignalingKeyStatus.js` 60–61). Showing it on the call screen trains people to treat Pulse as a wallet. The warning not to send Bitcoin is necessary somewhere. That somewhere is the funding screen, not the first paragraph of the phone.

# Signal Funding Experience

What the product needs: the user knows whether a call can be signaled, and a person who is out of credit can find out how to add it without learning chain vocabulary.

What ships (`SignalingKeyStatus.js`):

- Heading SIGNALING KEY and the chain label "Elektron".
- A paragraph about lepton fees, the mempool, Bitcoin, and the version byte.
- The full address as a copy button (hit target 17px tall, **Ran**).
- "Checking fee balance…", then either `formatLeptons` (`src/config/chain.js` 147–152, up to 8 decimal places plus "Elek") or "No Elek yet — fund this address".
- An Explorer link to `mempool.elektron-net.org` (`explorerAddressUrl`).
- WIF backup / import.

There is no send form and no seed phrase. That matches the README ("That is the whole funding surface"). The problem is placement and language, not a hidden wallet dashboard.

Gaps:

- Zero balance does not disable CALL. The user discovers the problem as SIGNAL LOST.
- The UI never estimates "enough for a few calls" vs "empty".
- Answering spends credit too. A recipient with an empty key accepts, then fails inside `broadcastAnswer`, with the same SIGNAL LOST treatment (`ActiveCall.js` 458–475). **Code.**
- "Fund this address" does not say where Elek comes from. There is no in-app purchase, and this review does not propose one. The sentence can still say "Signal credit is empty. Calling and answering both use a little credit on this ID" and offer the address only after the person asks how to add credit.
- Balance errors pass through `e.message` from the explorer (`SignalingKeyStatus.js` 26). That can be an HTTP body. Keep it off the phone face.

# Recommended Changes

### UX-01 — Say why a call failed, in phone language

Priority: BLOCKER

Current behavior: `ActiveCall` turns broadcast errors, and the ended state in general, into the line SIGNAL LOST (`ActiveCall.js` 371–374, 645, 711). The exception text is written only by `callLog`. Settings renders the last 40 log lines (`PulseApp.js` 454–461). `txBuilder.js` throws `Insufficient balance: … sats … Fund your wallet` (309) and `No UTXOs available across main(…), change(…), royalties(…)` (209–210).

Problem: The phone and the reason are disconnected. In `07-signal-lost-390.png` the screen says both "No Elek yet" and "SIGNAL LOST" and never relates them. The debug log is the error UI (`10-settings-debug-log.png`).

User impact: A new user retries, or concludes the product is broken. Someone who opens Settings sees mempool, SDP, and either a crypto library error or a wallet sentence.

Recommendation: Map failures to a short status and a next step on the call surface. Empty or low credit: "Not enough signal credit to place this call" plus a control that opens the funding screen. No answer: "No answer". Peer unreachable after connect: "Could not connect". Keep raw errors in the debug log. Do not show WIF, UTXO addresses, tx hex, or the word wallet.

Affected files/components: `src/components/ActiveCall.js` (`initiateOutgoingCall`, `answerIncomingCall`, the status lines around 639–711), `src/pages/PulseApp.js` (history status, debug panel), `src/signaling/txBuilder.js` (error strings around 126–135, 209–210, 308–309, 395–397).

Security review required: YES

`docs/agents/THREAT_MODEL.md` was not in the repo. The replacement copy must not reveal the WIF or the set of addresses a failed build inspected. Confirm against the threat model before shipping the new strings.

### UX-02 — Make the first screen a phone, and make credit a status

Priority: BLOCKER

Current behavior: `SignalingKeyStatus` is the first column of the home grid (`PulseApp.js` 318–320) and, on a phone, the first card. It shows the address, an Elek amount, Explorer, and WIF (`SignalingKeyStatus.js` 53–99). The header tagline and paragraph are mempool copy (`brand.js` 15–16, `PulseApp.js` 308–316).

Problem: The product definition is "open, contact, call". The implementation opens onto a funding panel that uses wallet language, including a denial that it is a wallet.

User impact: A person who does not know Elektron does not know what the address is for, does not know how to get Elek, and does not know that both sides need credit. They can still tap into a call that will fail as in UX-01.

Recommendation: On the call tab, show one status line: ready, or not enough credit to call or answer. Put the address, the "do not send Bitcoin" warning, the Explorer link, and WIF backup on a funding screen opened from that line (Settings is a reasonable home). Keep the backup path; the WIF in `localStorage` is the identity (`src/storage/keys.js`). Change `APP_TAGLINE` / `APP_DESCRIPTION` and the header so the normal title is Pulse Mobile as a calling app. Leave chain names for the funding screen.

Affected files/components: `src/components/SignalingKeyStatus.js`, `src/pages/PulseApp.js` (318–320, 308–316), `src/config/brand.js`, `public/index.html` (meta description and title), `public/manifest.json` (description).

Security review required: YES

Moving the WIF control changes how people back up an unencrypted key. Hiding the Bitcoin warning entirely would make a Bitcoin payment to this address more likely. Keep both, off the default call face. Threat model file was absent; review the backup flow against it.

### UX-03 — Keep hang-up on screen during a call

Priority: BLOCKER

Current behavior: An active call is inline under the header and the signaling-key card (`PulseApp.js` 335–349). At 360×640, after the call reached SIGNAL LOST, the hang-up button's top was 675px in a 640px-tall viewport. It was not visible (`08-hangup-below-fold-360x640.png`). At 390×844 the same button was on screen (`07-signal-lost-390.png`).

Problem: The control that ends the call sits below a funding card and a four-line header.

User impact: On a short phone the person sees SIGNAL LOST (or, in a longer call, the contact name) and cannot hang up without discovering that the page scrolls. One-handed use fails for the most important in-call action.

Recommendation: While `activeCall` is set, render the call as the whole screen (or pin the control bar to the bottom of the viewport). Do not stack the funding card above it. Keep the hang-up target at least 48px and inside the thumb reach, with safe-area padding.

Affected files/components: `src/pages/PulseApp.js` (the `activeCall` branch around 335–349 and the header/grid around 307–320), `src/components/ActiveCall.js` (control bar 749–794).

Security review required: NO

### UX-04 — Incoming call should take the screen

Priority: HIGH VALUE

Current behavior: `IncomingCallAlert` is a 288px card at the top-right (`IncomingCallAlert.js` 62–121). Subtitle: "via Elektron mempool". Countdown 30s, then missed. Ringtone starts in an effect with no user gesture (`callTones.js` 66–74). Unknown names are 8 characters of an address (`PulseApp.js` 122–125). Accept does not say audio vs video.

Problem: A phone call arrives as a corner toast. The thumb is at the bottom. The card can sit under the notch because it is `fixed` and ignores safe-area insets (`index.css` only pads `body`).

User impact: Missed calls, especially with the screen locked, the tab backgrounded, or the ringtone blocked by autoplay policy. The mempool subtitle is noise at the moment of answering.

Recommendation: Full-screen incoming UI with Answer and Decline at the bottom, at least 48px tall, caller name only, and "Incoming call" as the status. If the offer contains video, say so. Add safe-area padding. On real devices, confirm whether the ringtone actually plays; if it does not, show a visual ring that does not depend on audio.

Affected files/components: `src/components/IncomingCallAlert.js`, `src/pages/PulseApp.js` (476–484, 118–129), `src/phone/callTones.js`.

Security review required: NO

### UX-05 — Call from the contact, and ask for the mic at call time

Priority: HIGH VALUE

Current behavior: The contact row cannot start a call (`PulseApp.js` 392–402). OPEN DIALER runs `getUserMedia` immediately (`PhoneDialer.js` 52–62). The close control is a 16px icon. Call icons are 44px and are the right size.

Problem: The path is scroll → OPEN DIALER → permission → icon. The permission fires before the person has decided to call. The close target is far under 44px (measured 16×16 at 390 and at 360).

User impact: Extra taps, a surprising permission prompt, and a close control that is hard to hit. Denial disables every call button until browser settings change, which the footer does explain.

Recommendation: Put audio and video actions on the contact row. Request the microphone when they place or answer a call, not when the dialer opens. Make the dialer close control at least 44×44 if the dialer stays. Keep the 44px round call buttons.

Affected files/components: `src/pages/PulseApp.js` (contact list 392–402, dialer open 354–357), `src/components/PhoneDialer.js` (52–62, 207–210, 428–463).

Security review required: NO

### UX-06 — Use four call states, and record what happened

Priority: HIGH VALUE

Current behavior: Labels include RINGING (dialer, fake, 600ms), PREPARING MEDIA, BROADCASTING SIGNAL, WAITING FOR ANSWER, ESTABLISHING DIRECT LINK, CONNECTED — DIRECT P2P, SIGNAL LOST. History is written as `completed` at start (`PulseApp.js` 191–198) and again in `updateCallDuration` (`callHistory.js` 47–54). The failed run was `outgoing · Ada · completed · 0s` (`09-history-completed-0s.png`).

Problem: Ringing, connecting, connected, failed, and ended are not distinguishable. A failed call looks successful in History. No-answer auto-dismisses after 1s via `hangUp`, while a broadcast error stays on SIGNAL LOST until the user taps hang-up.

User impact: People wait through "preparing media" with no idea the app is still gathering a route, then cannot tell a failure from a hang-up. History cannot be trusted.

Recommendation: Show only: Ringing, Connecting, Connected, Failed, Ended, No answer. Drive history from the same event. Stop marking a call completed before it connects. Show the connected timer only while connected (already true). This is the wording; UX-01 is the failure explanation and the next step.

Affected files/components: `src/components/ActiveCall.js` (status block 639–711, timers 365–369 and 478–483), `src/components/PhoneDialer.js` (82–88 and the status block 240–252), `src/pages/PulseApp.js` (`startOutgoing`, `endCall`, `acceptIncoming`), `src/phone/callHistory.js`.

Security review required: NO

### UX-07 — Let QR scan ask for the camera only

Priority: HIGH VALUE

Current behavior: `QrScanner` calls `requestUserMedia({ video: true })` (`QrScanner.js` 22). `requestUserMedia` always sets `audio` (`mediaPermissions.js` 29–31). Denial uses `permissionHint`, which tells the user to allow the microphone (`mediaPermissions.js` 66–69). **Ran:** toast in `13-scan-denied-mic-toast.png`, scanner closed.

Problem: Adding a contact by camera is blocked on a microphone decision, and the recovery text names the wrong device.

User impact: Someone who allows the camera and denies the mic, or who denies the combined prompt, cannot scan. They may then change the microphone setting and still be confused.

Recommendation: Add a camera-only option to `requestUserMedia` (no audio track) and use it from `QrScanner`. Point the denial hint at the camera. Keep the microphone hint for calls. A one-line "Point the camera at their Pulse ID" on the scanner is enough; a viewfinder can wait.

Affected files/components: `src/phone/mediaPermissions.js` (`requestUserMedia`, `permissionHint`), `src/components/QrScanner.js`.

Security review required: NO

### UX-08 — Describe a Pulse ID as the thing you share so someone can call you

Priority: HIGH VALUE

Current behavior: The QR is labeled well. Under it: "It is your signaling address and encryption key." The full `pulse://` URL is always visible at 8px (`PulseIdCard.js` 38–57). Each contact shows the full base58 address (`PulseApp.js` 397).

Problem: The share object is explained as key material. The address under the name looks like a payment address. The URL is too small to read and too technical to want.

User impact: People hesitate to show the QR, or they try to pay the address. They do not get a one-sentence meaning of Pulse ID.

Recommendation: One line under the QR: "This is your Pulse ID. Someone scans it to call you." Keep COPY ID. Move the raw text behind "Show the text". On contact rows, show the name only. Keep the address available from a details disclosure for troubleshooting.

Affected files/components: `src/components/PulseIdCard.js`, `src/pages/PulseApp.js` (392–398), `src/components/PhoneDialer.js` (412–418, the address subline).

Security review required: NO

### UX-09 — Stop saying a voicemail was delivered

Priority: HIGH VALUE

Current behavior: The dialer's voicemail button records on this device (`PhoneDialer.js` 90–97, 122–167). The button `title` says "Record a voicemail on this device", which touch users do not see. The flow then says "SENDING VOICEMAIL..." and "VOICEMAIL SENT" / "Message delivered to …" (`PhoneDialer.js` 334–352). `PulseApp.onSendVoicemail` writes IndexedDB and toasts "Voicemail saved on this device" (`PulseApp.js` 254–262). The Voicemail tab explains, in 9px type, that a dialer recording is local and that an Elektron packet cannot hold audio (`PulseApp.js` 432–434, `14-voicemail-tab.png`). The answering machine runs only when incoming calls are **off** (`CallSettings.js` 147–165, confirmed visually: "Turn off incoming calls first").

Problem: Two opposite sentences are on screen for one action. The answering machine is gated backwards from a phone: people turn incoming calls off to turn the machine on.

User impact: The sender thinks the other person received a message. The recipient never does, unless they had already disabled incoming calls and enabled the machine, which is a live call rather than this button.

Recommendation: On the dialer flow, say "Saved on this phone" and do not say sent or delivered. In Settings, let the answering machine be "answer with a message when I don't pick up" without requiring incoming calls to be blocked, or explain the current rule in one plain sentence and rename the control. The 9px WebRTC paragraph can become "Recordings stay on this phone."

Affected files/components: `src/components/PhoneDialer.js` (334–352), `src/pages/PulseApp.js` (254–262, 430–448), `src/components/CallSettings.js` (146–173), `src/pages/PulseApp.js` answering-machine branch (146–180).

Security review required: NO

### UX-10 — Raise type size, contrast, and names

Priority: HIGH VALUE

Current behavior: Most UI type is `text-[8px]` through `text-[11px]` (`PulseApp.js`, `PhoneDialer.js`, `ActiveCall.js`, `CallSettings.js`). Inactive tabs measured ~2.8:1. Instruction text ~4.0:1 at 9–10px. No accessible names on icon buttons (see Accessibility). Tab hit height measured ~31px. Switches measured 24px tall. Inputs on the contact form measured 35px tall.

Problem: The screen fails ordinary mobile readability and WCAG contrast for the text that explains what to do. Tabs and switches are under a 44px target.

User impact: The empty state "No recent IDs…", the inactive tab labels, and the Pulse ID instructions are hard to read. Screen-reader users get unlabeled buttons for close, hang-up, and the call icons (titles only).

Recommendation: Body and instructions at 14px or larger. Muted text at least 4.5:1, for example a lighter green than `green-800` / `green-700` on `#070b07`. `aria-label` on every icon-only button. `aria-pressed` on the two switches. Tab and switch targets at least 44px tall. This is not a visual redesign; the green-on-black terminal look can stay.

Affected files/components: `src/pages/PulseApp.js` (tab classes 325–327), `src/index.css`, `src/components/PhoneDialer.js`, `src/components/ActiveCall.js`, `src/components/CallSettings.js`, `src/components/IncomingCallAlert.js`, `src/components/PulseIdCard.js`.

Security review required: NO

### UX-11 — Tell the user when the phone is offline or the call will die

Priority: HIGH VALUE

Current behavior: No `navigator.onLine` handler. The call monitor ignores fetch failures (`webrtcPhone.js` 423). Balance is one request (`SignalingKeyStatus.js` 14–30). Backgrounding logs a warning and shows nothing (`ActiveCall.js` 518–527). Refresh drops React call state; the identity survived a reload (**Ran**). Cold offline does not load the app (**Ran**). There is no wake lock.

Problem: The product depends on a live tab and a reachable explorer, and it does not say so.

User impact: Backgrounding on a phone suspends timers and often the peer connection. The user thinks they are still on a call. An explorer outage looks like a mysterious SIGNAL LOST or a stuck "Checking fee balance…".

Recommendation: A single offline/unavailable line when fetches fail or the browser is offline. If the tab is hidden during a connected call, show "Call may drop while Pulse is in the background" when they return, if the peer connection is gone. Do not pretend a refreshed page can resume a call; if they refresh mid-call, the next screen should be the idle phone, which it already is, and history should say Ended (see UX-06).

Affected files/components: `src/signaling/webrtcPhone.js` (`poll`), `src/components/SignalingKeyStatus.js`, `src/components/ActiveCall.js` (visibility handler 518–527), `src/pages/PulseApp.js`.

Security review required: NO

### UX-12 — Move hand-typed keys and the debug log off the main path

Priority: POLISH

Current behavior: PKX/PKY fields are one disclosure away on the call tab (`PulseApp.js` 404–412). CALL DEBUG is open on Settings (`PulseApp.js` 454–462). WIF import is one tap on the funding card (`SignalingKeyStatus.js` 80–98).

Problem: These are recovery tools. They are the densest crypto language in the product. The debug log is also how UX-01's errors escape today, so it should stay until UX-01 ships, then sit behind "Troubleshooting".

User impact: Curious people paste a WIF into the wrong box, or read SDP lines and think the app is a chain explorer.

Recommendation: Keep the tools. Group them under Settings → Troubleshooting. Do not delete WIF export.

Affected files/components: `src/pages/PulseApp.js`, `src/components/SignalingKeyStatus.js`.

Security review required: YES

Same backup concern as UX-02. An extra tap is fine; removing the export is not.

### UX-13 — Commit the display name, and don't delete a contact on a mis-tap

Priority: POLISH

Current behavior: Name is saved on blur (`PulseIdCard.js` 25–27, 46). Contacts cannot be renamed (`contacts.js`). REMOVE is immediate (`PulseApp.js` 399–400) and measured 32px wide.

Problem: The shared ID can omit the name the person just typed. A bad name sticks. A narrow REMOVE sits on the same row as the only contact.

User impact: The other phone shows an address fragment instead of a name (`PulseApp.js` 124). A mis-tap drops the contact; re-adding means scanning again.

Recommendation: Include the draft name in the QR and the copy as the user types. Allow rename. Confirm before remove, and make the control at least 44×44.

Affected files/components: `src/components/PulseIdCard.js`, `src/contacts/contacts.js`, `src/pages/PulseApp.js` (399–400).

Security review required: NO

### UX-14 — Cancel the dialer's delayed call

Priority: POLISH

Current behavior: `initiateCall` waits 600ms and then calls `onCall` (`PhoneDialer.js` 82–88). `hangUp` (107–120) does not clear that timer. The dialer shows RINGING during the wait, which is not the remote ring.

Problem: Hanging up immediately can still open `ActiveCall`. The word RINGING is used before any signal is sent.

User impact: A mistaken tap is hard to undo. The status lies for the first half-second, then jumps to PREPARING MEDIA.

Recommendation: Store the timer id and clear it in `hangUp`. Show "Calling…" only after `ActiveCall` has actually started, or skip the delay.

Affected files/components: `src/components/PhoneDialer.js` (`initiateCall`, `hangUp`).

Security review required: NO

### UX-15 — Small call-screen defects

Priority: POLISH

Current behavior: The status message is saved locally and the control says "Not published" (`CallSettings.js` 222–239). `PhoneDialer` only displays `recipientSettings.status_message` during the local voicemail flow, and that object sets `status_message: null` (`PhoneDialer.js` 95, 256–259). The local video frame uses `h-18` (`ActiveCall.js` 652), which Tailwind does not generate. The header blurb is `text-right` and wraps badly at 360px (`PulseApp.js` 313, `02-first-run-360x640.png`).

Problem: A setting that cannot be seen by anyone, a preview box with no designed height, and a right-aligned paragraph on a narrow screen.

User impact: People write a status, wait for it to show up on the other phone, and it never does. Video preview sizing is accidental. The first paragraph is harder to read than it needs to be.

Recommendation: Remove the status field until a call can display it, or say "Only you see this" in 14px type and stop offering it as a presence feature. Replace `h-18` with a real height (`h-24` or similar). Left-align the header paragraph.

Affected files/components: `src/components/CallSettings.js` (222–241), `src/components/PhoneDialer.js` (90–96, 256–259), `src/components/ActiveCall.js` (652), `src/pages/PulseApp.js` (313).

Security review required: NO

### UX-16 — Motion, focus, and in-call control size

Priority: POLISH

Current behavior: `animate-pulse` is used on incoming, dialer, and call states. No `prefers-reduced-motion` handling. The dialer has no focus trap and no Escape. Mute and camera buttons are 40×40 and only have `title`.

Problem: Motion and keyboard behavior are unfinished. The in-call secondary controls are under the 44px target.

User impact: Vestibular sensitivity during ring animations. Keyboard users can tab out of the dialer into the page behind it. Mute is slightly small for a thumb.

Recommendation: Gate pulse animations on `prefers-reduced-motion: no-preference`. Close the dialer on Escape and keep focus inside it while it is open. Size mute, camera, and full-screen to at least 44px. Add `aria-label`s (can ship with UX-10).

Affected files/components: `src/components/PhoneDialer.js`, `src/components/ActiveCall.js` (753–792), `src/components/IncomingCallAlert.js`, `src/index.css`.

Security review required: NO

### UX-17 — Share the Pulse ID, and call back from history

Priority: OPTIONAL

Current behavior: Sharing is the QR plus COPY ID. History rows are not buttons (`PulseApp.js` 419–427). `clearCallHistory` exists (`callHistory.js` 61) and is not wired up.

Problem: On a phone, sending a QR image usually means a screenshot. Calling back means finding the contact and opening the dialer again.

User impact: More steps for the two actions people repeat.

Recommendation: A Share button using `navigator.share` when it exists, falling back to COPY ID. Tap a history row to call that contact again when the contact is still saved.

Affected files/components: `src/components/PulseIdCard.js`, `src/pages/PulseApp.js` (history list), `src/phone/callHistory.js`.

Security review required: NO

### UX-18 — Keep the screen awake, and plan for a real incoming-call surface

Priority: OPTIONAL

Current behavior: No Wake Lock. No notification. Incoming UI is in-page only. `public/manifest.json` can install the site as a standalone app; that still will not ring when the process is suspended.

Problem: A browser tab is a poor telephone. This is a platform limit, not a CSS bug.

User impact: The screen sleeps during a call. A backgrounded phone does not ring.

Recommendation: Request a screen wake lock while `callState === 'connected'`, and release it on hang-up. Document a native wrapper (the README already mentions Capacitor is not included) as the place for a real incoming-call UI. Do not block the copy and layout work on that wrapper.

Affected files/components: `src/components/ActiveCall.js`, `src/phone/fullscreen.js` (neighboring phone capabilities), `public/manifest.json`.

Security review required: NO

# Blockers

- UX-01 — Failed calls only say SIGNAL LOST; the reason is a debug log.
- UX-02 — The first screen is a signaling-key balance, not a phone.
- UX-03 — Hang-up is below the fold on a 360×640 screen.

# High Value Improvements

- UX-04 — Incoming call is a top-right card.
- UX-05 — Call from the contact; ask for the mic when calling.
- UX-06 — Real call states, and history that tells the truth.
- UX-07 — QR scan should request the camera only.
- UX-08 — Explain Pulse ID without keys and addresses.
- UX-09 — Voicemail must not say it was delivered.
- UX-10 — Type size, contrast, names, and tab targets.
- UX-11 — Offline and backgrounding are silent.

# Polish

- UX-12 — Move hand-typed keys and the debug log under troubleshooting.
- UX-13 — Name commit, rename, and confirm before remove.
- UX-14 — The dialer's 600ms hang-up still places the call.
- UX-15 — Unpublished status, `h-18` preview, right-aligned header.
- UX-16 — Reduced motion, focus trap, 44px mute/camera.

# Optional Ideas

- UX-17 — System share and redial from history.
- UX-18 — Wake lock, and a native incoming-call surface later.

# Suggested Real-Device Tests

Run these on a funded pair of Elektron addresses and on an empty address. Use Android Chrome (current stable) and iOS Safari (current stable), portrait, including one small phone (width ≤ 360, height ≤ 640) and one tall phone (390×844 class). Install to the home screen from the manifest as a third pass on Android. Do not use desktop responsive mode for the pass/fail call.

### T1 — First open

1. Clear site data. Open the Pages URL (or the dev server) in portrait.
2. Confirm the first useful control you understand without help. Record the words you would use to describe the screen.
3. Note whether you can find "make a call" without scrolling.
4. Reload. Confirm the same Pulse ID QR returns.
5. Force-quit the browser and reopen. Confirm the ID survived.

Pass: a new person can say what the QR is for. Fail: their description is "a Bitcoin wallet" or they cannot find the call action.

### T2 — Share and add

1. On phone A, read the name field, type a name, and copy or share before tapping away.
2. On phone B, scan A's QR with SCAN QR. Grant only the camera if the browser asks separately. Then repeat denying the camera.
3. Paste A's copied text on phone B.
4. Confirm B shows A's name, not an address, and can start a call from that row (today: only via OPEN DIALER).

Pass: scan works with camera permission alone, the name is present, denial text names the camera. Today the denial text names the microphone (UX-07); treat that as a known fail.

### T3 — Outgoing call, funded

1. Fund A and B with enough Elek for several signals.
2. From A, audio-call B. Read every status word out loud until B's phone shows the incoming UI.
3. On B, answer. Talk for 15 seconds. Mute, unmute. Hang up from A, then repeat hanging up from B.
4. Repeat as video. Cover the camera. Switch full screen.
5. Open History on both phones and read the row.

Pass: each side can say Ringing, Connecting, Connected, or Ended, and History matches. Record the actual words if they differ.

### T4 — Incoming call presentation

1. Lock B's screen, or switch to another app, then call from A.
2. Repeat with B's browser in the foreground, portrait, one thumb.
3. Let it ring 30 seconds without answering.
4. Decline once. Answer once with the phone speaker at a normal distance and note whether a ringtone played.
5. On iOS, repeat after the first user gesture on the page and before any gesture.

Pass: B can answer one-handed without hunting. Ringtone behavior is written down for each OS. Today the UI is a top-right card (UX-04); treat a miss as a known fail.

### T5 — Permission denial

1. Reset site permissions.
2. Open the dialer and deny the microphone. Try both call icons.
3. Allow the microphone, start a video call, deny the camera.
4. Deny the camera on SCAN QR.
5. Change the permission in system settings and return. Note whether the app recovers without a reload.

Pass: every denial names the device that was denied and tells the person they must change the browser setting. Today QR denial names the microphone.

### T6 — Empty and low credit

1. On a fresh identity, call a valid contact (real curve point, not a pasted dummy).
2. Read the call screen and History.
3. Fund only enough for one signal. Place a call. Answer on the other phone if the answer spends the last of B's credit.
4. Place a second call immediately (pending-transaction path in `txBuilder.js`).

Pass: the screen says the call cannot be signaled and points at how to add credit. History does not say completed. Write down the exact sentence. Do not pass UX-01 on the desktop "Point is not on elliptic curve" result; that was a bad test key.

### T7 — No answer, calls disabled, background, refresh

1. B leaves the app open with incoming calls on. A calls. B does not answer. Wait past 90 seconds. Record A's words and both histories.
2. B turns incoming calls off and the answering machine off. A calls again.
3. B turns incoming calls off and the answering machine on, with and without a greeting. A calls. Confirm where the recording appears.
4. During a connected call, switch away for 60 seconds and come back. Note audio, video, and any warning.
5. During a connected call, pull to refresh / reload. Confirm the call is gone and History's wording.
6. Turn on airplane mode on the call screen and on the home screen.

Pass: no-answer, rejected, failed, and ended are different sentences. Background and refresh behavior is written down even if the call drops.

### T8 — Small screen and one hand

1. On a ≤640px-tall phone, start a call (or reach SIGNAL LOST). Without scrolling, try to hang up.
2. Measure with a finger: tabs, OPEN DIALER, dialer close, answer, decline, hang-up, mute.
3. Turn on the OS large-text setting and repeat the first screen.
4. Turn on reduced motion and trigger an incoming call. Animations should calm down (today they will not; record that).
5. Run a screen reader across the dialer and the in-call buttons. Close, hang-up, and the round icons should have names (today they mostly do not).

Pass: hang-up is visible without scrolling (UX-03). Primary controls are at least 44×44. Large text does not clip the tabs.

# Handoff to Lead

### Immediate findings

- The happy path is implemented as screens, and paste-to-contact works, but the first screen is a signaling-key / Elek / Bitcoin panel. Title and header say mempool.
- A failed call displays SIGNAL LOST with no cause. The cause is in Settings → CALL DEBUG. An empty balance tells the user to "fund this address" and does not block or explain the failed call. The sats/wallet sentence exists in `txBuilder.js` and was not the error this browser happened to hit (the test key was not on the curve). The call screen behavior is the same.
- At 360×640 the hang-up button was off-screen (top 675px, viewport 640px) because the funding card stays above the call.
- History stored that failed attempt as `outgoing · Ada · completed · 0s`.
- Opening the dialer prompts for the microphone. Scanning a QR prompts for the microphone too, and the denial toast talks about the microphone.
- The dialer voicemail flow says the message was delivered. It is stored on this device. The answering machine only runs when incoming calls are switched off.
- No horizontal overflow at 360, 375, 390, or 412. Dialer call buttons are 44px. Many other targets and most type sizes are not.
- `docs/agents/THREAT_MODEL.md`, `ELEKTRON_INTEGRATION.md`, and `INTEGRATION_STATUS.md` were not present. UX-01, UX-02, and UX-12 need a security look because they move user-visible key material and error text.

### Recommended actions

1. Ship UX-01, UX-02, and UX-03 before more visual polish. They are the difference between a phone and a key panel that places a call.
2. Then UX-04 through UX-11: incoming call, call-from-contact, honest states, camera-only scan, Pulse ID copy, honest voicemail, type/contrast/names, offline line.
3. Polish and optional items can follow. Do not remove WIF export. Do not drop the "this address is not Bitcoin" warning; move it to the funding screen.
4. Re-run T3, T6, and T8 on device after those three blockers. This review's call never connected.

### Requires real-world testing

- Whether the incoming ringtone plays on Android Chrome and iOS Safari (T4, T5).
- Incoming-card reachability under a notch and with the browser chrome (T4, T8).
- A real funded call: time spent in each status, and the exact low-balance sentence (T3, T6).
- Background, lock, and reload mid-call (T7).
- Home-screen install (`manifest.json`) vs a browser tab.
- QR decode from a second phone's screen, in daylight (T2). The fake camera only proved the scanner opens.
- Large text and a screen reader (T8).

### Open questions

- Is a zero-credit identity allowed to open the dialer, or should CALL stay disabled until the status line says ready? UX-02 assumes they can see the phone and get a clear block at call time.
- Should the answering machine work while incoming calls are on (ring, then machine), or is "machine only when calls are blocked" intentional? The current Settings sentence is honest and still backwards from a phone.
- Dev-only: React `StrictMode` remounts `ActiveCall` and the start effect has no unmount cleanup (`ActiveCall.js` 492–497). Production does not double-invoke. If duplicate signals show up in development, that is why.
- Who is expected to hand the user their first Elek? The UI cannot explain it until that answer exists. The copy in UX-02 should name the real source once the Lead has one. No purchase flow is proposed here.
- `h-18` on the local video preview looks like a bug (`ActiveCall.js` 652). Confirm before treating UX-15 as purely cosmetic.

### Files/components affected

- `src/pages/PulseApp.js` — shell, tabs, contacts, history, voicemail copy, incoming mount, call records.
- `src/components/SignalingKeyStatus.js` — funding card.
- `src/components/PulseIdCard.js` — QR and ID copy.
- `src/components/QrScanner.js` — scan UI.
- `src/components/PhoneDialer.js` — dialer, permission-on-open, voicemail wording, 600ms call.
- `src/components/ActiveCall.js` — states, failures, controls, background log, local preview class.
- `src/components/IncomingCallAlert.js` — incoming card.
- `src/components/CallSettings.js` — incoming toggle, answering machine, unpublished status.
- `src/phone/mediaPermissions.js` — combined mic+camera, denial hint.
- `src/phone/callHistory.js` — status always completed.
- `src/phone/callTones.js` — ringtone without a gesture.
- `src/signaling/txBuilder.js` — user-facing throw strings (do not change transaction construction except the error text a person can see).
- `src/signaling/webrtcPhone.js` — silent poll failures; ICE wait that the UI calls "preparing media".
- `src/storage/keys.js` — silent identity create; WIF backup target.
- `src/contacts/contacts.js` — no rename.
- `src/contacts/pulseId.js` — ID text shape (copy around it, not the scheme, unless product asks).
- `src/config/brand.js`, `public/index.html`, `public/manifest.json`, `src/index.css` — title, description, safe area, type.

Screenshots: `docs/agents/ux-screenshots/01` through `15`.
