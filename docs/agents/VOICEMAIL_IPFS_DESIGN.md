# Private voicemail over IPFS

Design note only. No application code changes in this document. Line numbers are from Pulse Mobile `main` at `b95d0f5` unless a Sup repository is named.

Sup sources read for this note:

- [embiimob/Sup](https://github.com/embiimob/Sup) `e74682cdf44b96614f2bc4ff421d616979f15913` (`master`)
- [embiimob/SupGalaxy](https://github.com/embiimob/SupGalaxy) `d6bf42a11e81c1086b8755caf6ce12db2c38fb81` (`main`)

## 1. Pulse voicemail today

Voicemail never leaves the phone. Nothing is written to Elektron, P2FK, or IPFS. The voicemail tab says so: an Elektron signaling packet is too small to carry audio, and the app has no upload server (`src/pages/PulseApp.js:468`).

There are two recordings. Both become an IndexedDB blob and a PLAY button.

### Dialer recording

`leaveVoicemail` (`src/components/PhoneDialer.js:132-139`) requires a microphone and a contact with keys, then sets `answering_machine_cid` to `null` and `answering_machine_max_seconds` to 15. It does not ask the recipient's phone anything.

`startVmRecording` (`src/components/PhoneDialer.js:156-195`):

- `requestUserMedia({ audio: true, video: false })`
- `MediaRecorder` with `audio/webm;codecs=opus` when the browser supports it, otherwise `audio/webm`
- `audioBitsPerSecond` is not set, so the bitrate is the browser default
- `recorder.start(100)` timeslices every 100 ms
- a timer stops the recorder at `maxSec * 1000`, which is 15 seconds with the object above
- `onstop` builds one `Blob` and calls `onSendVoicemail(contact, blob)`

`onSendVoicemail` (`src/pages/PulseApp.js:286-294`) stores that blob with `direction: 'out'` and toasts "Voicemail saved on this device". The contact is not notified.

The answering-machine screen can play a greeting from `https://ipfs.io/ipfs/${answering_machine_cid}` (`src/components/PhoneDialer.js:304-308`). The only assignment of that field in this app sets it to `null` (`PhoneDialer.js:138`). The greeting branch does not run.

### Live answering machine

Settings default `answering_machine_enabled` to false and `answering_machine_max_seconds` to 15 (`src/storage/settings.js:18-26`). The machine runs only when `accept_calls` is false and the machine is on (`src/pages/PulseApp.js:175-208`).

After the WebRTC session is connected, `ActiveCall` plays the local greeting (or a 400 ms 1 kHz beep) into the outbound audio track, then records the remote stream (`src/components/ActiveCall.js:290-359`):

- same MIME choice, `audio/webm;codecs=opus` or `audio/webm`
- `audioBitsPerSecond` is not set
- `recorder.start(200)`
- stop at `maxSeconds` (default 15) and hang up
- `onRecorded` calls `addVoicemail` with `direction: 'in'` (`PulseApp.js:198-206`)

The greeting itself is a local blob under IndexedDB key `greeting` (`src/storage/settings.js:58-67` and `src/components/CallSettings.js:64-86`). Peers do not read it. `settings.js:1-5` says the old Cthulhu app stored greetings on IPFS and that Pulse does not.

### Storage, playback, size

`addVoicemail` (`src/storage/voicemail.js:3-20`) writes `{ id, fromAddress, fromName, direction, createdAt, blob }` into the `voicemails` object store of the `pulse-mobile` database. `listVoicemails` sorts newest first. `deleteVoicemail` deletes by id.

`playVm` (`src/pages/PulseApp.js:326-331`) creates an object URL and calls `audio.play()` from the PLAY click. There is no autoplay.

No byte cap is enforced. A 15-second Opus recording is whatever the browser produced. This note does not invent a measured size, because `audioBitsPerSecond` is unset and no sample was captured for this document.

### What is not sent

RING dust is 547 and ANSW dust is 548 (`src/signaling/webrtcPhone.js:32-33`). The mempool watcher only treats those two values as call signals (`webrtcPhone.js:225-230`). A voicemail blob is not passed to `buildPrivateMessage`, `eciesEncrypt`, or `buildAndBroadcast`. The on-chain fee for today's voicemail is 0. The recording exists only in this browser's IndexedDB.

## 2. How Sup walkie-talkie works

The walkie-talkie is in the desktop app [embiimob/Sup](https://github.com/embiimob/Sup), form `DiscoBall`, not in SupGalaxy. SupGalaxy has a separate IPFS upload used for game offers and world saves. Both are quoted below. No file named walkie was found. The feature is the record button plus the `WALKIE_TALKIE_ENABLED` flag.

### Record

`DiscoBall` constructs `WaveInEvent` and never assigns `WaveFormat` (`DiscoBall.cs:114-119`). Samples are written with `new WaveFileWriter(wavFileName, waveIn.WaveFormat)` (`DiscoBall.cs:780`). `wavFileName` is `sup.wav` (`DiscoBall.cs:45`). The file is PCM WAV. This checkout does not set sample rate, channel count, or bit depth, so those values are whatever NAudio's `WaveInEvent` has at construction. This note does not guess them.

Click and hold starts `waveIn.StartRecording()` (`DiscoBall.cs:724-734`). Mouse up starts a one-shot 1000 ms timer (`DiscoBall.cs:120-124` and `738-740`), and the timer stops the recorder (`DiscoBall.cs:1036-1053`). Clips shorter than 2.2 seconds are dropped (`DiscoBall.cs:803-808`). There is no maximum length in this path.

The button tooltip says the clip is attached on release, and that walkie-talkie mode is enabled on the connection screen (`README.md:50`, `DiscoBall.cs:74`).

### Upload

Upload is a local Kubo binary, not an HTTPS API and not a pinning service:

```text
ipfs\ipfs.exe add "<file>"
```

`DiscoBall.cs:866-901`. The parser expects `added <hash> <filename>` and takes `outputParts[1]` as the hash. There is no API token and no `Authorization` header.

If the message is marked `PRIVATE 🤐`, the WAV is encrypted first with `Root.EncryptRootBytes(...)` and written to `root\<id>\SEC`, and that SEC file is what `ipfs add` uploads (`DiscoBall.cs:840-861`). The attachment tag is then `IPFS:<hash>\SEC` (`DiscoBall.cs:905-908`). A public clip is tagged `IPFS:<hash>\sup.wav` (`DiscoBall.cs:910-912`).

After add, the same hash is fetched back with `ipfs get <hash> -o ipfs\<hash>` and, only when a file named `IPFS_PINNING_ENABLED` exists, `ipfs pin add <hash>` (`DiscoBall.cs:933-997`). Pinning is off unless that flag file was created from the connection screen (`Connections.cs:804-808`).

The connection screen starts the daemon with `ipfs.exe daemon --repo-dir <app>\ipfs` after `ipfs init`, or stops it with `ipfs shutdown` (`Connections.cs:344-406`). It checks the daemon with `ipfs swarm peers` (`Connections.cs:311-320`). Default Kubo API and gateway ports are not overridden in that command. The desktop app does not call `http://127.0.0.1:5001/api/v0/add`. It shells `ipfs.exe`.

No Pinata, web3.storage, Filebase, or `supturn.com` IPFS host appears in this Sup checkout. `supturn.com` is Pulse's TURN relay, not this upload path.

### On-chain announcement

Walkie mode does not add a new transaction type. On release, if `WALKIE_TALKIE_ENABLED` exists, `btnRefresh.PerformClick()` runs (`DiscoBall.cs:1011-1014`). That is the same "etch" button as a normal message (`DiscoBall.cs:75`).

`btnRefresh` appends each attachment as `<<tag>>`, then a 4-byte negative salt `<<salt>>` (`DiscoBall.cs:443-461`). A public message is UTF-8, split into 20-byte chunks, padded with `#`, and Base58Check-encoded with the chain version byte (`DiscoBall.cs:527-548`). A private message is encrypted with `Root.EncryptRootBytes` before that same chunking (`DiscoBall.cs:490-518`), so the `IPFS:` tag is inside the ciphertext.

Each encoded address is an output of `0.00000546` (546 satoshis). `DiscoBall.cs:609` shows the cost as `0.00000546 * encodedList.Count` plus miner fee. Walkie mode sends immediately with `SendMany` and skips the Yes/No confirm (`DiscoBall.cs:611-635`). The normal path asks first (`DiscoBall.cs:655-673`).

The constructor defaults `testnet` to true (`DiscoBall.cs:56`). When `testnet` is false the RPC is `http://127.0.0.1:8332` and the version byte is `"0"` (`DiscoBall.cs:95-100`). The live-feed profile lookup shown below uses `http://127.0.0.1:18332` and version `"111"` (`SupMain.cs:1873`).

The audio bytes are not in the transaction. The transaction carries the `IPFS:<cid>\filename` string (in the clear when public, inside ECIES when private) plus the text, signature, and salt.

### Fetch and autoplay

The live monitor parses `<<...>>` attachments (`SupMain.cs:1901-1907`). An audio attachment calls `AddMedia(content, false, true, true)` (`SupMain.cs:2068-2072`). The last argument is `autoPlay: true`. The same `true, true` call appears at `SupMain.cs:2499`, `2864`, `3220`, and `3582`.

`AddMedia` for an `IPFS:` path (`SupMain.cs:6856-6928`):

1. If `IPFS_API_HELPERS_ENABLED` exists, `IpfsHelper.TryGetFromPublicGateways(cid, localPath)`.
2. That helper tries, in order, `https://ipfs.io/ipfs/<cid>` then `https://p2fk.io/ipfs/<cid>`, 30 s each (`IpfsHelper.cs:286-305`).
3. On success, and if pinning is enabled, it runs `ipfs add` on the downloaded file and `ipfs pin add <hash>` (`IpfsHelper.cs:198-275`).
4. If the gateways fail, `ipfs.exe get <cid> -o ipfs\<cid>` with a 550 s wait (`SupMain.cs:6921-6929`).

The connection-screen tooltip states that order: public gateways first (ipfs.io, then p2fk.io), then the local Kubo node (`Connections.cs:42`).

If `autoPlay` is set and the extension is audio, `audioPlayer.AddToPlaylist(videolocation)` runs (`SupMain.cs:7015-7017` and `7064-7066`). `AudioPlayer.PlayNext` starts `WaveOut.Play()` immediately for `.wav`, `.mp3`, or `.webm` (`AudioPlayer.cs:50-79`). That is the global-broadcast behavior: a live-feed audio attachment plays without another click. Walkie mode is what makes the sender skip the confirm dialog. The receiver autoplay is the live feed, and it is not limited to walkie senders.

### SupGalaxy upload, which is not the walkie

SupGalaxy posts JSON to `https://p2fk.io/ipfs` as `multipart/form-data` field `file`, with no `Authorization` header, and reads `resData.cid` (`js/web-rtc.js:818-833` and `js/main.js:5440-5454`). Fetch gateways are `https://ipfs.filebase.io/ipfs/` then `https://p2fk.io/ipfs/` (`js/declare.js:60`). Message outputs use 546 sats (`js/wallet.js:17-18` and `564-583`).

On 2026-12-09, `GET https://p2fk.io/ipfs` and `OPTIONS https://p2fk.io/ipfs` both returned HTTP 500 with body title `HTTP Error 500.30 - ASP.NET Core app failed to start`, `server: cloudflare`, `x-powered-by: ASP.NET`, and `access-control-allow-origin: *`. `HEAD https://ipfs.io/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG` returned 429 from this environment, so that gateway answered and rate-limited the probe. `HEAD https://p2fk.io/ipfs/<same cid>` returned the same 500.30. The server implementation of `POST /ipfs` was not read: GitHub code search was rate-limited, and the process was not running. The client shows no auth.

### Can Pulse reuse this from GitHub Pages?

The desktop path cannot. It shells a local `ipfs.exe` and a local Bitcoin RPC with the usernames `good-user` / `better-password`. A static page on `https://neptunemonk.github.io/Pulse-Mobile/` cannot spawn that process.

`POST https://p2fk.io/ipfs` is a browser `fetch` with CORS `*` in the response headers observed above, and the SupGalaxy client sends no key. That shape is reusable from Pages if the host is up. It was not up during this check. It also has no client-side auth, so an open add endpoint can be filled by anyone. Nothing in the Sup or SupGalaxy trees shows a `supturn.com` IPFS API analogous to Pulse's TURN relay.

## 3. Proposed private voicemail

Keep the 15-second cap and the tap-to-play inbox. Replace "save the blob locally and stop" with: encrypt, upload ciphertext, announce a small notice, fetch on tap.

Do not change `eciesEncrypt` / `eciesDecrypt`. Call them as they are (`src/crypto/ecies.js:93` and `:140`). Do not put audio in a RING or ANSW. Dust 547 and 548 stay call signals.

### Record

Keep `MediaRecorder` and `audio/webm;codecs=opus`, falling back to `audio/webm` (`PhoneDialer.js:159-160`, `ActiveCall.js:339-340`). Keep the 15-second stop. Add a hard reject before upload when `blob.size` is over 256 KiB. That cap is a design limit, not a measured recording. 256 KiB is 15 seconds at about 136 kbit/s, which is above typical speech Opus and still a small IPFS block. The current code does not set `audioBitsPerSecond`, so the cap is what keeps a surprising browser default off the network.

The dialer clip is the one that should be uploaded. The live answering machine already has the caller on a WebRTC call and stores the recording on the receiver's own phone. Uploading that copy as well would duplicate a file the receiver already has. This design sends the dialer "leave voicemail" clip to the other phone. The answering-machine path can stay local until a later change.

### Encrypt the audio

Build the recipient's 65-byte key with the existing `publicKeyFromPKXY(pkx, pky)` and call `eciesEncrypt(pubKey, audioBytes)`. Upload those bytes, not the WAV and not a SEC-wrapped copy. SEC framing is for the on-chain notice, where the indexer expects it (`src/signaling/p2fk.js:147-165`). The IPFS object is the raw `tag(65) || iv(16) || ciphertext` from `eciesEncrypt`.

The contact gate already requires keys (`PhoneDialer.js:135`). A contact without `pkx` and `pky` cannot be a recipient.

### Upload

`POST` the ciphertext to the upload endpoint in section 4. Store the returned CID. If the upload fails, do not build a transaction, and keep today's local outbox blob so the sender still has the clip.

### Notice

Plaintext, then the existing private-message assembly:

```text
VM:<cid>|<mime>|<seconds><<-unix-seconds>>
```

Example shape, not a recorded message: `VM:bafy…|audio/webm;codecs=opus|15<<-1765300000>>`.

Reuse `buildPrivateMessage` (`src/signaling/p2fk.js:140-180`):

1. Append the `<<-unix>>` salt. `timestampFromSalt` treats an absolute value below `1e9` as the old random salt (`src/signaling/callAuth.js:35-38`). A current unix second is above that.
2. Sign with `buildSignedPayload` so the signer is the signaling key, not the change address that pays the fee (`callAuth.js:1-6`).
3. `eciesEncrypt` to the recipient and wrap `SEC`.
4. `encodePayloadToAddresses` in 20-byte chunks (`p2fk.js:42-55`).
5. Recipient address, then the sender address last (`p2fk.js:168-178`).

Broadcast with `buildAndBroadcast` at a new dust amount **549**. 547 and 548 stay RING and ANSW. 546 is the ordinary dust the fee comment avoids (`src/signaling/signalCost.js:1-8`). 549 is not referenced in `src/` today. The call watcher ignores it, so a voicemail does not ring. The cost is that an observer can tell a 549-sat transaction from a call without decrypting. That is the same kind of direction bit already accepted for 547 versus 548 (`docs/agents/INTEGRATION_STATUS.md` conflict 2). A single shared dust value would hide the type and would also make the phone try to parse voicemail as SDP. Keep 549 unless the owner later collapses the markers on purpose.

### Signature, time, and replay

Reuse the PR #22 checks in `src/signaling/callAuth.js`: inner signature, signer is the P2PKH of the signing key, `<<-unix>>` salt, and the payload-hash replay set (`callAuth.js:155`). A bad signature, a signer who is not the claimed sender, or a repeated payload hash is dropped.

Do not reuse the 120-second call window for mail. `CALL_MAX_AGE_MS` is 120 seconds because a ring is stale after that (`callAuth.js:17-18`). A voicemail notice has to survive the recipient's phone being closed. Recommended age for `VM:` only: 7 days. RING and ANSW stay at 120 seconds. `CALL_AUTH_STRICT` stays false for calls. A `VM:` notice with no signature or no timestamp should be rejected even while strict mode is off, because there is no legacy voicemail on chain to preserve.

The receiver also records the notice txid in the same handled-txid style the call monitor uses, so a reload does not insert the inbox row twice.

### Inbox and playback

On a 549-sat output to this identity's address, decrypt, verify, and insert an inbox row: sender address, time, seconds, CID, and a status of `ready` or `fetch-failed`. Do not fetch during the mempool poll. Do not call `audio.play()` until the row's PLAY control, which is the same gesture as `playVm` (`PulseApp.js:326-331`).

PLAY then:

1. Fetch the CID from the gateways in order. Recommended order: the owner's public read gateway, then `https://ipfs.io/ipfs/<cid>`. `https://p2fk.io/ipfs/<cid>` is a third try only while that host is actually serving. On 2026-12-09 it returned 500.30.
2. Require a successful body under the same 256 KiB cap.
3. `eciesDecrypt` with this device's signaling private key.
4. `new Blob([bytes], { type: mime })` and the existing object-URL play.
5. Cache the decrypted blob in the current `voicemails` store so a later PLAY does not depend on the gateway.

No playlist, no live-feed autoplay, and no broadcast to followers. One notice has one recipient address.

### Fee versus today

Today's voicemail broadcasts nothing. The fee is 0.

The notice is the only new transaction. Using `estimateSignalNeed` (`src/signaling/signalCost.js:13-35`) on one worked example:

| Piece | Value |
| --- | --- |
| Plaintext before the salt | `VM:` + 59-character CIDv1 + `\|audio/webm;codecs=opus\|` + `15` = 88 bytes |
| Salt `<<-1765300000>>` | 15 bytes |
| Salted length | 103 |
| Signed prefix used by `secPayloadBytes` | 95 (`signalCost.js:41-42`) |
| Plain length | 198 |
| AES-CBC padded length | 208 |
| ECIES output `81 + padded` | 289 |
| SEC wrapper `5 + 3 + 289` | 297 |
| Data outputs `ceil(297 / 20)` | 15 |
| Plus recipient and sender | 17 |
| Dust `549 * 17` | 9333 |
| Output vbytes `(17 + 1) * 34 + 10` | 622 |
| Tx size `1 * 148 + 622` | 770 |
| Fee `max(770 * 3, 300)` | 2310 |
| Need `9333 + 2310 + 546` | 12189 sats |

A CIDv0 is 46 characters and trims a few bytes. A different MIME string moves the chunk count. This is the formula, not a broadcast that was measured. The audio stays off-chain. Putting a 256 KiB ciphertext into P2FK would be `ceil(256 * 1024 / 20)` = 13108 outputs before encryption overhead, which is the size problem `PulseApp.js:468` already states.

### Retention

`ipfs add` on the owner's node should pin. Public gateways used for fetch do not promise to keep the block. Sup only pins when `IPFS_PINNING_ENABLED` exists, and that pin is the local repo (`DiscoBall.cs:981-997`). Pulse should pin on the sending node at upload time.

Recommended pin life: 30 days, then unpin. The recipient's decrypted copy in IndexedDB is the durable inbox. If the sender's node is the only pin and it is offline or garbage-collects, PLAY fails until some other peer has the block. Show "Could not fetch this message" and leave the row.

### Failure modes

| Failure | Behavior |
| --- | --- |
| Microphone denied | Same permission message as today. No upload. |
| Blob over 256 KiB or past 15 s | Stop and do not upload. The 15 s timer already stops the recorder. |
| Upload HTTP error or missing CID | Toast the failure. Keep the local outbox blob. Do not broadcast. |
| Broadcast rejected or not seen | Ciphertext may sit pinned and unread. It is not a second send unless the user taps again. A retry must build a new salt so the replay set does not treat it as the same payload. |
| Notice older than 7 days | Drop. Do not insert an inbox row. |
| Bad signature, wrong signer, replayed hash | Drop. Log the reason. Do not show the CID. |
| Every gateway fails | Inbox row stays, PLAY shows the fetch error, local outbox on the sender is unchanged. |
| Decrypt throws | PLAY shows "Could not decrypt". Do not feed the bytes to `Audio`. |
| MIME the browser cannot play | PLAY shows "Playback failed", which `playVm` already does on `audio.play()` rejection. |

### Metadata that stays public

The ciphertext on IPFS does not reveal the audio. These do leak:

- The sender and recipient signaling addresses are dust outputs, same as a private message today (`p2fk.js:168-178`).
- Dust 549 tells an observer this output group is not a 547/548 call.
- The number of 20-byte chunks tells the size of the encrypted notice, not the size of the audio.
- The CID is inside the encrypted notice, so it is not on chain in the clear. Anyone who learns the CID can download the ciphertext from a public gateway. They still need the recipient private key to decrypt.
- The gateway sees the fetcher's IP address when PLAY runs.
- A public CID of encrypted data is still a correlation handle if the same CID is copied into a second channel.

Do not log the CID, the blob, or the plaintext. A log line may include byte length, MIME, and duration.

## 4. Upload options

A GitHub Pages bundle is public. Any key compiled into it is public.

| Option | What it is | Pros | Cons | Owner must provide |
| --- | --- | --- | --- | --- |
| (a) Sup / p2fk.io | Desktop Sup shells local `ipfs.exe`. SupGalaxy `POST https://p2fk.io/ipfs` with field `file` and no auth (`web-rtc.js:825-828`). Fetch helpers use `https://ipfs.io/ipfs/<cid>` and `https://p2fk.io/ipfs/<cid>`. | No new account if that host is healthy. CORS on the live response allows `*` and `POST`. | `GET` and `OPTIONS` on `https://p2fk.io/ipfs` returned 500.30 on 2026-12-09. No client auth, so a recovered open add can be abused. No retention promise was found in the client. Not a `supturn.com` IPFS API. The desktop path is not callable from Pages. | Nothing if the host is adopted as-is, which is a bad fit while it is down and unauthenticated. |
| (b) Pinata, web3.storage, Filebase, or similar | HTTPS add with an API key, JWT, or space token. SupGalaxy already fetches through `https://ipfs.filebase.io/ipfs/` (`declare.js:60`) and does not show an upload token. | Works from a browser when CORS allows it. Someone else runs the disks. | A key in the Pages bundle can be copied and used to fill the account. Scoped, rate-limited keys reduce the damage and do not stop it. A tiny worker that checks a wallet signature and then calls the pinner keeps the key off the page. | An account, a quota, and either a key the owner accepts as public or a worker the owner runs. |
| (c) Kubo on the 2 TB mini PC | `ipfs daemon` behind a reverse proxy. Upload is `POST /api/v0/add` with an API token. Receivers use a read-only gateway path such as `https://<host>/ipfs/<cid>`. | Pinning is under the owner's control. The disk is already the stated store. Same operational idea as running supturn for TURN, with the token kept out of git. Recipients only need the public gateway. | The PC must stay online for the pin to matter. The token must not be committed. An unauthenticated API is the same open-add problem as p2fk.io. | A hostname, TLS, CORS limited to the Pages origin, `Access-Control-Allow-Headers` including the token header, and an API token. |
| (d) Helia in the browser | The page is the IPFS node. | No server. | When the tab closes, the block is gone unless some other node pinned it. The recipient cannot fetch later. Not sufficient on its own. | Nothing, and that is why it does not meet the requirement. |

### Recommendation

Use **(c)**. Run Kubo on the mini PC. Pin on add. Publish a read-only gateway for PLAY. Put the API token in device settings (localStorage), not in the repository and not in the Pages bundle. The sender's browser sends the token only to that host. Receivers never see it.

`https://p2fk.io/ipfs` is the closest existing shared uploader and it was down, unauthenticated, and undocumented on the server side in this pass. A Pinata-style key inside the bundle is usable by anyone who loads the site. Helia does not retain the block.

If every visitor of the public site must send voicemail without pasting a token, add a small proxy in front of that same Kubo node: the page signs the ciphertext hash with the signaling key, the proxy checks the signature, rate-limits per address, and then calls `/api/v0/add`. The pinning key stays on the PC. That proxy is still the owner's machine, not a second vendor, and it is the mitigation when a purely static page cannot hold a secret.

`supturn.com` was not found as an IPFS API in embiimob/Sup or embiimob/SupGalaxy. It should not be assumed to store these blocks.
