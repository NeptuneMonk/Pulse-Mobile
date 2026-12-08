# ELEKTRON_INTEGRATION.md: Elektron protocol, node and mempool report for Pulse Mobile

Owner: Elektron Protocol & Mempool Specialist agent. Other agents should not edit this file. Put responses in your own report and cite this file by name.

Status: research and review only. No Pulse production code was changed. This branch changes only this file.

Date of research: 2026-12-05 (America/Chicago).

## Sources inspected (pinned)

| Repo | Commit | What it is |
|---|---|---|
| `kutlusoy/elektron-net` | `596278b168dec8143c9276b29865fc2164f3dbb0` (tag v4.0.6, merged 2026-10-29) | Elektron node (`elektrond`). Bitcoin Core fork. This is the **authoritative source** used for every VERIFIED node claim below. |
| `kutlusoy/elektron-net-mobile` | `4a93435b2de9cf98d93c9ce5f5229dc802a1d878` (m0.2.1, 2026-11-12) | Android wallet that bundles `elektrond` v4.0.6 |
| `kutlusoy/elektron-net-mempool` | `6dc5fc3245888a3945570a881b01b296afee2a4c` (2026-11-19) | mempool.space fork behind `https://mempool.elektron-net.org` |
| `NeptuneMonk/Pulse-Mobile` | `e61649ee20d900901f955b042d77d54b47d378ca` (main) | The code this report reviews |
| `NeptuneMonk/cthulhuwebapp` | `32fdad43b3ed94d0caec03c934cc43709244e86c` (main) | Where the P2FK and phone code came from |

Live probes of `https://mempool.elektron-net.org/api` ran on 2026-12-05 around 12:37 CST. Only GET requests and two POSTs of an **invalid** 5-byte transaction were sent. No valid transaction was broadcast.

Other agent reports: `docs/agents/` did not exist on `main` when this report was written, so there was no `THREAT_MODEL.md`, `UX_REVIEW.md` or `INTEGRATION_STATUS.md` to read. Where those reports should pick something up, this file says so. Existing repo docs read: `docs/EXTRACTION_REPORT.md`, `docs/MIGRATION_LOG.md`, `docs/DEPENDENCY_MAP.md`, `README.md`.

Labels used: **VERIFIED** (read in source at the pinned commit or observed live), **UNVERIFIED** (stated by docs or the owner but not confirmed in code, or inferred), **REQUIRES TESTING** (can only be settled on the live network). Each finding is also tagged with one category: `[CONSENSUS RULE]`, `[MEMPOOL POLICY]`, `[RPC BEHAVIOR]`, `[IMPLEMENTATION DETAIL]` or `[UNKNOWN]`.

---

# Executive Summary

1. **Pulse transactions are standard on Elektron as built today.** P2FK puts data into fake **P2PKH** outputs (25-byte `OP_DUP OP_HASH160 <20 bytes> OP_EQUALVERIFY OP_CHECKSIG`). The P2PKH dust threshold on Elektron is **546 leptons**. RING uses 547 per output and ANSW uses 548, so both clear the threshold, but only by **1–2 leptons**. Elektron's mempool policy (dust, standardness, min relay fee, RBF, cluster limits) is unchanged from the upstream Bitcoin Core base. All Elektron-specific code changes are in block timing, pruning, snapshots and UTXO attestation, not in the mempool. — VERIFIED
2. **The four dust numbers the owner supplied are correct** for the default `-dustrelayfee` of 3000 lep/kvB: P2WPKH 294, P2WSH/P2TR 330, P2SH 540, P2PKH 546. — VERIFIED (`src/policy/policy.cpp` `GetDustThreshold`, `src/policy/policy.h:68`)
3. **The minimum relay fee is 0.1 lep/vB** (`DEFAULT_MIN_RELAY_TX_FEE{100}` lep/kvB) and the incremental relay fee is also 0.1 lep/vB. Pulse's default of 3 lep/vB is 30 times the floor. The public explorer reports `fastestFee: 1` and an **empty mempool**. — VERIFIED
4. **The biggest Elektron-specific risk for Pulse is the 60-second block time, not fees.** On a nearly empty mempool, any relayable transaction will probably be mined in the next block (about 60 s on average, and often sooner). Pulse's call monitor **drops confirmed transactions** (`src/signaling/webrtcPhone.js:419`). A RING or ANSW that is mined before the other side's 4-second poll sees it is silently missed. On Bitcoin testnet with 10-minute blocks this was rare. On Elektron it may not be. The size of the effect — REQUIRES TESTING. The code path — VERIFIED.
5. **P2FK carries over byte-for-byte from Cthulhu.** `encodePayloadToAddresses` and `decodeCallSignal` are identical. Only the network object and version byte changed: 111 on Bitcoin testnet became 0 on Elektron mainnet, because Elektron reuses Bitcoin mainnet's base58 prefixes 0/5/128. Signaling addresses therefore **look exactly like Bitcoin mainnet addresses**. — VERIFIED
6. **Private broadcast is real upstream Bitcoin Core code that Elektron inherited unchanged.** It is **off by default** (`DEFAULT_PRIVATE_BROADCAST{false}`). When it is on, `sendrawtransaction` **does not put the tx in the local mempool**. It sends the tx over up to 3 short-lived Tor/I2P connections and accepts it locally only when it comes back from the network. `getprivatebroadcastinfo` lists that queue. `abortprivatebroadcast` removes a tx from the queue. It cannot recall a tx that peers already have. **Pulse should not use private broadcast for signaling.** It adds latency, and the node that originates the tx does not see it in its own mempool right away. — VERIFIED
7. **The Elektron Android mobile node gives other apps no usable interface today.** JSON-RPC is bound to `127.0.0.1`, and the only auth is a cookie file in the wallet app's private data directory, which other apps cannot read. REST, ZMQ and `rpc*` options are blocked from the user's "extra arguments". Only one activity (launcher plus an `elek:` URI scheme) and no service, provider or receiver is exported. A LAN "server mode" with `rpcauth` users and method whitelists is **planned, not built**. There is **no iOS node**. Separately, the **Foreground profile runs `-blocksonly=1`**, which disables transaction relay, so a phone node in that profile would never see a RING in its mempool. — VERIFIED
8. **The public explorer hides reject reasons.** `POST /api/tx` returns only `{"code":-N}` with no message. Pulse's retry and classification logic in `broadcastTx` matches on reject strings (`txBuilder.js:126-133`), so it can never fire through this explorer. One of those strings, `too-long-mempool-chain`, also no longer exists in Elektron, which uses cluster mempool (`too-large-cluster`). — VERIFIED

---

# Verified Elektron Behavior

| # | Finding | Category | Label | Source |
|---|---|---|---|---|
| V1 | Elektron v4.0.6 is a Bitcoin Core fork. Its tree includes upstream's cluster mempool (`DEFAULT_CLUSTER_LIMIT{64}`), private broadcast (`src/private_broadcast.{h,cpp}`) and the v30-style `-datacarriersize` default (100,000 vB). The exact upstream base commit is not documented. | IMPLEMENTATION DETAIL | VERIFIED (features present). Exact upstream version UNVERIFIED | `src/policy/policy.h:72-84`, `src/private_broadcast.h`, `doc-elektron/BITCOIN_CORE_DIFF.md` |
| V2 | No `Elektron Net:` change markers exist in `src/policy/`, `src/txmempool.*`, `src/kernel/mempool_options.h`, `src/rpc/mempool.cpp`, `src/node/transaction.cpp` or `src/private_broadcast.*`. In `src/policy/feerate.*` and `policy.cpp` the only changes are the copyright line, the `ELEK`/`lep` unit strings and comments. `BITCOIN_CORE_DIFF.md` (which says it lists "every deliberate divergence") lists no mempool or relay policy change. | MEMPOOL POLICY | VERIFIED | `grep -rn "Elektron" src/policy src/txmempool.* src/kernel/mempool* src/rpc/mempool.cpp src/node/transaction.cpp`; `doc-elektron/BITCOIN_CORE_DIFF.md` §1-§6 |
| V3 | Block target spacing is 60 s on mainnet, testnet and testnet4. | CONSENSUS RULE | VERIFIED | `src/kernel/chainparams.cpp:104` (main), `:279` (test), `:373` (test4) |
| V4 | Mainnet base58 prefixes: P2PKH `0`, P2SH `5`, WIF `128`, xpub `0488B21E`, xprv `0488ADE4`. Bech32 HRP `be`. Testnet uses 111/196/239 and HRP `tb`. | CONSENSUS RULE (address encoding is node/wallet-level, not block validity) | VERIFIED | `src/kernel/chainparams.cpp:225-231`, `:321-327` |
| V5 | Mainnet magic `e1 ec 7a 6e`, P2P port 8333, RPC 8332 (the same ports as Bitcoin). | IMPLEMENTATION DETAIL | VERIFIED | `src/kernel/chainparams.cpp:185-189`; `doc-elektron/BITCOIN_CORE_DIFF.md` §1 |
| V6 | BIP34 and SegWit are active from height 1. | CONSENSUS RULE | VERIFIED | `src/kernel/chainparams.cpp:86,91` |
| V7 | Pruning is mandatory, depth-based, at 197,280 blocks (137 days). `-txindex` is not available. This does not affect mempool behavior. | CONSENSUS RULE / IMPLEMENTATION DETAIL | VERIFIED | `src/kernel/chainparams.cpp:167`; `doc-elektron/BITCOIN_CORE_DIFF.md` §2.1 |
| V8 | The public explorer runs node `/Elektron:4.0.6/` with the `electrum` backend. Address endpoints work. Websocket `GET /api/v1/ws` returns 404. Mempool is empty (`count: 0`). Recommended fees are all 1 lep/vB. Tip height was 341,780. | IMPLEMENTATION DETAIL | VERIFIED (live, 2026-12-05 ~12:37 CST) | `GET /api/v1/backend-info`, `/api/mempool`, `/api/v1/fees/recommended`, `/api/blocks/tip/height` |

---

# Consensus Rules

Nothing in Elektron's consensus changes affects a P2PKH-input, P2PKH-output transaction like a Pulse signal.

- **C1** — The script engine, SegWit, sighash and transaction format are inherited unchanged from Bitcoin Core. Legacy P2PKH spending with `nonWitnessUtxo` (which Pulse uses) is valid. `[CONSENSUS RULE]` VERIFIED (`BITCOIN_CORE_DIFF.md` lists no script or tx-format change; `src/policy/policy.h:104-110` keeps the Bitcoin mandatory flags).
- **C2** — 60-second blocks (V3). For Pulse this sets **how long a signal stays unconfirmed**: about 60 s on average, exponentially distributed. `[CONSENSUS RULE]` VERIFIED.
- **C3** — Every coinbase must carry an extra `OP_RETURN` UTXO attestation. This only affects miners and pools, not Pulse. `[CONSENSUS RULE]` VERIFIED (`BITCOIN_CORE_DIFF.md` §2, §6).
- **C4** — "Stoic Awakening" (minimum-difficulty blocks after more than 120 s without a block) was active only up to height 149,999 and is now retired. The current height is above 340k, so it no longer shortens block intervals. `[CONSENSUS RULE]` VERIFIED (`README.md`; `doc-elektron/CHANGELOG-stoic-awakening-retirement.md`).
- **C5** — The "Bitcoin Signed Message" prefix inside the encrypted P2FK envelope is application data. Elektron consensus never sees it. `[CONSENSUS RULE]` VERIFIED: it is inside an ECIES ciphertext, and Elektron's `src/rpc/signmessage.cpp` changes only help text, per `BITCOIN_CORE_DIFF.md` §5.3.

---

# Mempool Policy

All values are defaults from `elektrond` v4.0.6. A node operator can change any of them, but most fee and dust flags are `DEBUG_ONLY` (`src/init.cpp:682-695`).

| Rule | Value on Elektron | Source | Label |
|---|---|---|---|
| Standard tx versions | 1–3 (3 = TRUC) | `src/policy/policy.h:151-152` | VERIFIED |
| Max standard tx weight | 400,000 WU (100 kvB) | `policy.h:38` | VERIFIED |
| Min non-witness size | 65 bytes | `policy.h:40` | VERIFIED |
| Standard output types | P2PKH, P2SH, P2WPKH, P2WSH, P2TR, P2A anchor, bare multisig up to x-of-3 (`-permitbaremultisig` default **true**), NULL_DATA (OP_RETURN) | `policy.cpp:81-99`, `policy.h:52` | VERIFIED |
| OP_RETURN (datacarrier) | On by default. Total budget `MAX_OP_RETURN_RELAY = 400000/4 = 100,000` bytes per tx, shared by all OP_RETURN outputs. Multiple OP_RETURN outputs are allowed | `policy.h:79-84`, `policy.cpp:138-152`, `kernel/mempool_options.h:53` | VERIFIED |
| Dust outputs allowed per tx | At most **1**, and only as "ephemeral dust" in a **0-fee** tx. Any normal-fee tx with even one dust output is rejected (`reason = "dust"`) | `policy.h:95`, `policy.cpp:159-162`, `policy/ephemeral_policy.cpp:27` | VERIFIED |
| Dust relay fee | 3000 lep/kvB | `policy.h:68` | VERIFIED |
| Min relay fee | 100 lep/kvB = **0.1 lep/vB** | `policy.h:70`; checked in `validation.cpp:702-715` (`CheckFeeRate`, reasons `min relay fee not met` / `mempool min fee not met`) | VERIFIED |
| Incremental relay fee (RBF bump / eviction step) | 100 lep/kvB | `policy.h:48` | VERIFIED |
| Block min tx fee (default mining template) | 1 lep/kvB | `policy.h:36` | VERIFIED |
| Mempool size | 300 MB default (5 MB with `-blocksonly`) | `kernel/mempool_options.h:19-21` | VERIFIED |
| Mempool expiry | **336 hours (14 days)**. Checked in `LimitMempoolSize` after each acceptance | `kernel/mempool_options.h:23`; `validation.cpp:267-279`; `txmempool.cpp:811` | VERIFIED |
| Size eviction | Lowest-feerate chunks are trimmed first. The rolling minimum fee then rises and decays with a 12-hour half-life | `txmempool.cpp:829-861`; `txmempool.h:212` | VERIFIED |
| Cluster limits (replaces ancestor/descendant limits) | 64 txs or 101 kvB per cluster. Reject reason is `too-large-cluster`. `-limitancestorcount` is deprecated and used only by the wallet | `policy.h:72-74`; `validation.cpp:1023`; `init.cpp:660,668` | VERIFIED |
| RBF | Full RBF always. No opt-in signal is needed, and `nSequence=0xfffffffd` is harmless but not required. Replacement must improve the feerate diagram | `validation.cpp:674` (`ReplacementChecks`); `policy/rbf.cpp:137`; `fullrbf` remains only as a deprecated RPC field (`rpc/mempool.cpp:1069`) | VERIFIED |
| TRUC (v3) | Supported upstream rules, only when tx version = 3. Pulse uses bitcoinjs-lib's default version 2, so TRUC does not apply | `validation.cpp:954-955` | VERIFIED (rules present). Pulse's tx version UNVERIFIED (bitcoinjs default, not set explicitly) |
| Mempool persistence | `-persistmempool` default true | `node/mempool_persist_args.h:18` | VERIFIED |

**Pulse impact:**
- **P1** — A Pulse RING/ANSW (1 P2PKH input, about 40 P2PKH outputs, see the size estimate below) is about 1.6 kvB. That is far under 100 kvB and passes `IsStandardTx`. `[MEMPOOL POLICY]` VERIFIED by reading the rules. Acceptance of a real Pulse tx — REQUIRES TESTING (T1).
- **P2** — Mempool expiry (14 days) and size eviction will not affect Pulse's seconds-scale exchange while the mempool is empty. **What actually removes a signal from the mempool is confirmation**, about 60 s on average. `[MEMPOOL POLICY]` VERIFIED.

---

# Dust and Fee Rules

### Dust thresholds (default `-dustrelayfee` 3000 lep/kvB)

`GetDustThreshold` (`src/policy/policy.cpp:28-65`) computes `(serialized_output_size + spend_input_size) × 3000 / 1000`. The spend input size is 148 bytes for non-witness outputs and 67 bytes for witness outputs. Unspendable outputs (OP_RETURN) have threshold 0.

| Output type | Output bytes | + spend | Threshold | Owner's figure | Label |
|---|---|---|---|---|---|
| P2PKH | 34 | 148 | **546** | 546 | VERIFIED |
| P2SH | 32 | 148 | **540** | 540 | VERIFIED |
| P2WPKH | 31 | 67 | **294** | 294 | VERIFIED |
| P2WSH | 43 | 67 | **330** | 330 | VERIFIED |
| P2TR | 43 | 67 | **330** | 330 | VERIFIED |
| OP_RETURN | n/a | n/a | 0 (any value is allowed, but a value above 0 is burned. `sendrawtransaction` refuses a burn above `maxburnamount`, default 0) | — | VERIFIED (`rpc/mempool.cpp:72-75,99-103`) |

An output is dust if `nValue < threshold` (`policy.cpp:67-70`). That means 546 itself is **not** dust for P2PKH. `[MEMPOOL POLICY]` VERIFIED.

### Pulse's actual values

| Pulse constant | Value | vs threshold | Label |
|---|---|---|---|
| `RING_DUST` (`webrtcPhone.js:22`) | 547 lep per P2PKH output | +1 over 546 | VERIFIED standard at default policy |
| `ANSW_DUST` (`webrtcPhone.js:23`) | 548 lep per P2PKH output | +2 over 546 | VERIFIED standard at default policy |
| `DUST_AMOUNT` change margin (`txBuilder.js:26`) | 546 | Change is only created if it is above the per-output dust value (547/548), otherwise it goes to fee | VERIFIED |
| Default fee rate (`txBuilder.js:280`) | 3 lep/vB (session-stored, min 3) | 30× the min relay fee | VERIFIED |
| Fee floor (`txBuilder.js:301`) | `max(size × rate, 300)` lep | — | VERIFIED |
| Auto-retry (`txBuilder.js:388`) | +2 lep/vB up to 10, **only if the error text matches** | Never fires behind the public explorer (see RPC section) | VERIFIED |

### Size and cost estimate for one RING (UNVERIFIED, arithmetic only)

- Compressed SDP is about 300–500 B (from the `compressSDP` comment, `webrtcPhone.js:26-30`). `RING:` + 34-char address + 2×64 hex PKX/PKY + separators adds about 170 B. Salt `<<-NNNNN>>` adds about 10 B. The inner `SIG<d>88<d><88-char sig>` adds 95 B. ECIES adds 65 (tag) + 16 (IV) + up to 16 (padding). The `SEC<sep><len><sep>` header adds about 8 B. Total ≈ **700–900 B**.
- At 20 B per P2FK address, that is about 35–45 data outputs, plus a recipient output and a sender output, all at 547.
- vsize ≈ 10 + 148 (1 input) + 34 × (~42 + change) ≈ **1.6 kvB**. Fee at 3 lep/vB ≈ 4,800 lep. Dust ≈ 42 × 547 ≈ 23,000 lep. **Total ≈ 28,000 lep (0.00028 ELEK) per RING.** ANSW is a little smaller (no identity block).
- The real value — REQUIRES TESTING (T1): log `vsize` from `testmempoolaccept` or the explorer.

### Fee behavior relevant to "low fee but relayable"

- **F1** — Any feerate ≥ 0.1 lep/vB is relayable while mempools are below their size limit. `[MEMPOOL POLICY]` VERIFIED.
- **F2** — Default miners include anything ≥ 0.001 lep/vB (`DEFAULT_BLOCK_MIN_TX_FEE{1}` lep/kvB). With an empty mempool, **a low fee does not keep a tx unconfirmed**. It will very likely be in the next block. `[MEMPOOL POLICY]` VERIFIED for the default. Real pool settings — REQUIRES TESTING.
- **F3** — Phone nodes run with `-maxmempool` 30/50/100 MB (`elektron-net-mobile` `NodeProfile.kt:4-6`). If the network mempool ever grows past that, the phone's rolling minimum fee rises above 0.1 lep/vB and low-fee signals stop showing up in phone mempools first. This does not matter today (the mempool is empty). `[MEMPOOL POLICY]` VERIFIED mechanism. UNVERIFIED as a future issue.

---

# P2FK Compatibility

### What Pulse's P2FK produces — VERIFIED `[IMPLEMENTATION DETAIL]`

- `encodePayloadToAddresses` (`src/signaling/p2fk.js:42-56`) splits the payload into 20-byte chunks, pads the last one with `#` (0x23), and Base58Check-encodes each chunk with `versionByte`. On Elektron mainnet `getP2fkVersionByte()` returns **0** (`src/config/chain.js:28,89-91`), so every chunk becomes a **P2PKH address** (`1…`).
- `buildAndBroadcast` (`src/signaling/txBuilder.js:164`, outputs at about lines 329-335) adds each address as a P2PKH output worth `dustAmount` (547 RING / 548 ANSW). The recipient address and then the sender address are appended as P2PKH outputs at the same value (`p2fk.js:165-176`). Change goes to a derived P2PKH address. Inputs are P2PKH, spent with `nonWitnessUtxo` and `sequence 0xfffffffd` (`txBuilder.js:322`).
- **Output type: P2PKH only.** There is no bare multisig and no SegWit. Pulse never builds OP_RETURN, but the decoder already **reads** one 0-value OP_RETURN push if present (`webrtcPhone.js:241-257`).

### Cthulhu vs Pulse — VERIFIED `[IMPLEMENTATION DETAIL]`

- `encodePayloadToAddresses`: **byte-identical** (diff of Cthulhu `frontend/src/utils/p2fk.js` against Pulse `src/signaling/p2fk.js`).
- `decodeCallSignal`: **identical** apart from comments (Cthulhu `frontend/src/utils/webrtcPhone.js` vs Pulse `src/signaling/webrtcPhone.js:212-291`).
- `buildPrivateMessageTransaction`: only the network selection changed. Cthulhu used `bitcoin.networks.testnet` with version 111. Pulse uses `getBitcoinjsNetwork()` with version 0.
- RING/ANSW dust 547/548 and the 4-second poll are unchanged.
- **Discovery changed:** Cthulhu polled `/address/:addr/txs/mempool` (mempool only). Pulse polls `/address/:addr/txs` (mixed) and skips confirmed txs (`webrtcPhone.js:411-421`). See R1 for why this matters more on Elektron.

### Does P2FK "work identically" on Elektron?

| Aspect | Verdict | Label |
|---|---|---|
| Script/standardness of P2FK outputs | Same as Bitcoin. P2PKH with any 20-byte hash is standard | VERIFIED (`policy.cpp:81-99`; Solver unchanged) |
| Dust | Same formula and thresholds as Bitcoin Core defaults. 547/548 pass | VERIFIED |
| Address string | Version byte 0 on Elektron mainnet, so addresses are indistinguishable from Bitcoin mainnet addresses. Bitcoin testnet used 111 (`m…`/`n…`) | VERIFIED (`chainparams.cpp:225`) |
| Decoding | `decodeAddressPayloads` uses `fromBase58Check` and ignores the version byte, so decoding is network-agnostic | VERIFIED (`webrtcPhone.js:340-355`) |
| Explorer `scriptpubkey_address` | The public explorer renders P2PKH as base58 `1…` (same prefixes) | REQUIRES TESTING (T1). No Pulse tx has been observed yet |
| Third-party P2FK indexers (Sup!/p2fk.io `Root.cs`) | Not needed for calls. An indexer would need an "Elektron" network entry to show Pulse traffic | UNVERIFIED (out of scope) |
| UTXO-set footprint | Each fake-P2PKH output is **provably unspendable in practice but not provably unspendable to the node**, so each one stays in the UTXO set forever. On Elektron the UTXO set is the **permanent state that survives 137-day pruning** and is committed in every block's attestation and in snapshots. Roughly 40 permanent UTXOs per RING and per ANSW | VERIFIED mechanism (`BITCOIN_CORE_DIFF.md` §2). Ecosystem impact UNVERIFIED |

**Bottom line:** P2FK as used by Cthulhu works on Elektron with the version-byte change that Pulse already made. No consensus or policy change is needed. — VERIFIED (static analysis). End-to-end — REQUIRES TESTING (T1–T3).

---

# Relevant RPCs

All in `src/rpc/mempool.cpp` unless noted. Elektron changed only help-text strings in RPC files (`BITCOIN_CORE_DIFF.md` §5.3).

### `sendrawtransaction(hexstring, maxfeerate=0.10 ELEK/kvB, maxburnamount=0)` — `rpc/mempool.cpp:47-139`
- With private broadcast **off** (the default), it calls `BroadcastTransaction(..., MEMPOOL_AND_BROADCAST_TO_ALL, wait_callback=true)` (`node/transaction.cpp:32-140`). That runs full ATMP, adds the tx to the local mempool, marks it "unbroadcast" (the node re-announces it until a peer requests it), and announces it to all peers. `[RPC BEHAVIOR]` VERIFIED.
- If a tx with the same txid is already in the mempool, the call does not fail. It re-announces (`node/transaction.cpp:63-71`). If it is already confirmed with unspent outputs, it returns `RPC_TRANSACTION_ALREADY_IN_UTXO_SET` (`:53-60`). `[RPC BEHAVIOR]` VERIFIED.
- Rejects any OP_RETURN or invalid-op output with value above `maxburnamount` (default 0) (`:99-103`). `[RPC BEHAVIOR]` VERIFIED.
- With private broadcast **on**: see the next section.
- **Pulse use:** this is the right submit call for a local or self-hosted node. Keep `maxfeerate` at its default. Expect error code -26 (`RPC_VERIFY_REJECTED`) with a reason string when talking to a node directly.

### `testmempoolaccept(rawtxs[], maxfeerate)` — `rpc/mempool.cpp:264-413`
- Runs full policy and consensus checks with no side effects. Returns `allowed`, `vsize`, `fees.base`, `effective-feerate`, `reject-reason` and `reject-details`. Accepts up to `MAX_PACKAGE_COUNT` txs as a parent-before-child package. `[RPC BEHAVIOR]` VERIFIED.
- The public explorer exposes it as `POST /api/txs/test` (`elektron-net-mempool` `backend/src/api/bitcoin/bitcoin.routes.ts:82`), but hides the result on error the same way it does for `/api/tx` (live probe returned `{"error":"testmempoolaccept RPC error: {\"code\":-4}"}` for an invalid tx). `[IMPLEMENTATION DETAIL]` VERIFIED.
- **Pulse use:** optional pre-flight before broadcasting, to get `vsize` and the real reject reason (dust, min relay fee and so on) during diagnostics. Do not put it in the hot call path: it adds a round trip, and `sendrawtransaction` performs the same check anyway.

### `getrawmempool(verbose=false, mempool_sequence=false)` — `rpc/mempool.cpp:658-707`
- Returns txids, or a txid→entry map when verbose. `mempool_sequence=true` returns a sequence number for syncing with ZMQ `sequence`. `[RPC BEHAVIOR]` VERIFIED.
- **Pulse use:** a local node has **no address index**. Detecting a RING means fetching new txids and pulling each new tx with `getrawtransaction` (works for mempool txs without `-txindex`), then checking outputs for 547/548 and the user's address. That is fine at today's near-zero traffic. ZMQ `rawtx` would be cheaper, but the mobile app blocks `zmq*` options (see Mobile).

### `getmempoolentry(txid)` — `rpc/mempool.cpp:870-901`
- Returns `vsize`, `weight`, `time` (entry time), `height`, fees, ancestor/descendant/cluster stats. Throws if the tx is not in the mempool. `[RPC BEHAVIOR]` VERIFIED (`MempoolEntryDescription`, `:433+`).
- **Pulse use:** a caller can confirm its own RING is in a given node's mempool and when it entered (`time`). A "not in mempool" error after a successful send means it was either mined or replaced. Distinguish the two with `getrawtransaction` / `gettxspendingprevout`.

### `getmempoolinfo` — `rpc/mempool.cpp:1075-1115`
- Returns `size`, `bytes`, `usage`, `maxmempool`, `mempoolminfee`, `minrelaytxfee`, `incrementalrelayfee` and so on. `[RPC BEHAVIOR]` VERIFIED.
- **Pulse use:** read `mempoolminfee` and `minrelaytxfee` at startup instead of hard-coding fee floors.

### `gettxspendingprevout(outputs[], …)` — `rpc/mempool.cpp:903+`
- Reports which mempool tx spends a given outpoint. `[RPC BEHAVIOR]` VERIFIED (signature).
- **Pulse use:** detect that a RING's funding input was double-spent or replaced.

### `getrawtransaction` (`src/rpc/rawtransaction.cpp`)
- Without `-txindex`, which Elektron never has, it finds mempool txs, and confirmed txs only when given `blockhash`. `[RPC BEHAVIOR]` VERIFIED from the upstream behavior plus the Elektron explorer comment (`elektron-net-mempool` `backend/src/api/bitcoin/bitcoin-api.ts:286-289`). Exact Elektron code path UNVERIFIED (file not read line by line).

---

# Private Broadcast Investigation

The facts below come from the source, not from the command names. Everything here is upstream Bitcoin Core code present unchanged in Elektron v4.0.6, with no `Elektron` markers in these files. `[RPC BEHAVIOR]` / `[IMPLEMENTATION DETAIL]` — VERIFIED.

### Enabling
- `-privatebroadcast` defaults to **false** (`src/net.h:89` `DEFAULT_PRIVATE_BROADCAST{false}`). Help text: "Broadcast transactions submitted via sendrawtransaction RPC using short-lived connections through the Tor or I2P networks, without putting them in the mempool first. Transactions submitted through the wallet are not affected by this option" (`src/init.cpp:697-704`).
- Startup fails if neither Tor nor I2P is or can become reachable (`init.cpp:2643-2662`). At call time, `sendrawtransaction` throws `RPC_MISC_ERROR` if neither `NET_ONION` nor `NET_I2P` is reachable (`rpc/mempool.cpp:115-124`).
- A separate `privbcast` thread starts only when the option is on (`src/net.cpp:3607-3610`). Up to `MAX_PRIVATE_BROADCAST_CONNECTIONS = 64` short-lived connections, outside `-maxconnections` (`net.h:77`, `init.cpp:569,1046`).
- **The Elektron mobile app does not set `-privatebroadcast`.** Its network args add only `-torcontrol`, `-onion`/`-proxy`, `-i2psam` and so on (`elektron-net-mobile` `node/NetworkArgs.kt:6-29`). The option name starts with neither `rpc` nor `zmq`, so a user could probably add it through "extra arguments" (`NodeConfig.kt:49-57`). UNVERIFIED whether the UI allows that.

### What `sendrawtransaction` does when enabled
1. `BroadcastTransaction(..., NO_MEMPOOL_PRIVATE_BROADCAST)` first runs ATMP with `test_accept=true`. An invalid or non-standard tx is rejected right away (`node/transaction.cpp:75-85`).
2. It does **not** add the tx to the local mempool. It calls `PeerManager::InitiateTxBroadcastPrivate(tx)` (`node/transaction.cpp:135-136`; `net_processing.cpp:2599-2608`), which queues the tx and asks connman for `NUM_PRIVATE_BROADCAST_PER_TX = 3` new private connections (`net_processing.cpp:208`).
3. On each private connection, after the handshake, it sends an `INV` for that one tx (`PushPrivateBroadcastTx`, `net_processing.cpp:3887-3903`). Reception is confirmed by the peer's `PONG` to our `PING` (`private_broadcast.h:92-97`; `net_processing.cpp:6116-6117`). The connection must finish within `PRIVATE_BROADCAST_MAX_CONNECTION_LIFETIME = 3 min` (`net_processing.cpp:210`).
4. The tx enters the local mempool **only when a normal peer relays it back**. At that point it is removed from the private queue and unused connection slots are cancelled (`net_processing.cpp:4743-4752`).
5. Re-attempts: every 2–3 minutes (`ReattemptPrivateBroadcast`, `net_processing.cpp:1734-1763`) a tx counts as stale if it was never sent within 5 min (`INITIAL_STALE_DURATION`) or not received back within 1 min of sending (`STALE_DURATION`) (`private_broadcast.h:33-39`). A stale tx is re-validated with `test_accept`. If still valid, more connections are opened. If it is now invalid (mined, conflicted), it is dropped.

### `getprivatebroadcastinfo` — `rpc/mempool.cpp:142-207`
- No arguments. Returns `{ transactions: [ { txid, wtxid, hex, time_added, peers: [ { address, sent, received? } ] } ] }` from `PeerManagerImpl::GetPrivateBroadcastInfo()`, which reads `m_tx_for_private_broadcast.GetBroadcastInfo()` (`net_processing.cpp:1956-1959`). `received` appears only after that peer has confirmed by PONG. Only transactions **currently in the private-broadcast queue** are listed. Once a tx comes back from the network, it disappears from this list.

### `abortprivatebroadcast(id)` — `rpc/mempool.cpp:209-262`
- `id` is matched against **both txid and wtxid** of every queued tx. All matches are removed from the queue (`PeerManagerImpl::AbortPrivateBroadcast`, `net_processing.cpp:1961-1980`), and the pending private connections for them are cancelled (`NumToOpenSub`). Returns `{ removed_transactions: [ { txid, wtxid, hex } ] }`. If nothing matched, it throws `RPC_INVALID_ADDRESS_OR_KEY` "Transaction not in private broadcast queue".
- **It only stops this node from making further private-broadcast attempts.** Nothing in the code sends anything to peers, so it **cannot recall a tx from peers that already got the INV or the tx**. It is **not** a "cancel transaction" feature.

### Verdict for Pulse
- **Do not use private broadcast for RING/ANSW.** `[IMPLEMENTATION DETAIL]` VERIFIED reasoning:
  - It adds Tor/I2P connection setup per tx, often several seconds and up to minutes, plus the round trip back before the local mempool has the tx. A caller watching its own node would not see its own RING right away.
  - Pulse's privacy problem is the visible on-chain metadata (recipient and sender addresses in plain P2PKH outputs, 547/548 markers), not the IP address that first relayed the tx. Private broadcast does not change any of that. → for `THREAT_MODEL.md`.
- Possible later use, explicitly optional: a privacy-mode setting for users who accept slower call setup. REQUIRES TESTING (T7) to measure latency on Elektron's small Tor/I2P peer set.
- On the public explorer path, the explorer's node decides. With its current config it does a normal broadcast (inferred from the fact that a submission succeeds without Tor; UNVERIFIED).

---

# Mobile Node Integration

### What is actually exposed (elektron-net-mobile m0.2.1) — VERIFIED `[IMPLEMENTATION DETAIL]`

| Interface | State | Source |
|---|---|---|
| JSON-RPC | `-server=1 -rpcbind=127.0.0.1 -rpcallowip=127.0.0.1 -rpcport=8332` (testnet 18332) | `app/src/main/java/org/elektronnet/mobile/node/NodeConfig.kt:25-47`; `app/build.gradle.kts:68,82` |
| RPC auth | **Cookie only.** `-rpccookiefile=<datadir>/.rpc-cookie`, `-rpcpassword=` (empty). The datadir is inside the app's private `filesDir`. The node recreates the cookie at every start | `NodeConfig.kt:20,32-33`; `node/StorageReport.kt:20-22`; `node/RpcClient.kt:21-63`; README §8 |
| User-changeable RPC/REST/ZMQ | **Blocked.** Extra args starting with `rpc`, `zmq`, or equal to `server`, `datadir`, `conf`, `bind`, `whitebind`, `whitelist`, `rest` (including `-no…` forms) are filtered out | `NodeConfig.kt:49-57` |
| Exported Android components | `MainActivity` (launcher plus `VIEW` intent for URI scheme `elek:` / `elektest:`). `NodeService` has `exported=false`. There are no providers, receivers, AIDL or bound services | `app/src/main/AndroidManifest.xml:26-49`; `app/build.gradle.kts:62,76` |
| Cleartext HTTP | Allowed only to `127.0.0.1` / `localhost` from inside the wallet app | `app/src/main/res/xml/network_security_config.xml:3-6` |
| Node profiles | Foreground: `-blocksonly=1 -maxmempool=30`. Balanced (default): `-maxmempool=50`. AlwaysOn: `-maxmempool=100`. If background is disabled, or battery or thermal is reduced, the app forces **Foreground** | `node/NodeProfile.kt:3-7`; `policy/PolicyEngine.kt:27-30`; `policy/PolicySettings.kt:14-15` |
| LAN "server mode" (rpcauth users, method whitelist) | **Planned, not built** | README §2 "Next milestone"; `doc-elektron/guideline-mobile-fullnode-wallet-plan.md` §3.7, S26-S28, Phase 4b |
| Platforms | Android only (minSdk 28, arm64). **No iOS node exists** | README §5 |
| Private broadcast | Not enabled by the app | `node/NetworkArgs.kt` |

### Can a separate Pulse app talk to the local Elektron node?

- **Today: no sanctioned way.** `[IMPLEMENTATION DETAIL]` VERIFIED.
  - Android loopback TCP is shared between apps, so another app holding the `INTERNET` permission **can open** `127.0.0.1:8332`. That part is the general Android networking model — UNVERIFIED for this app specifically (REQUIRES TESTING T8).
  - But it **cannot authenticate**. The cookie is in another app's private storage, and the RPC password is empty and cannot be changed (the `rpc*` args are blocked).
  - There is no exported IPC.
- **A browser or PWA build of Pulse can never call node RPC directly**, even with credentials. Core's HTTP RPC server sends no CORS headers and answers non-POST requests, including the browser's `OPTIONS` preflight, with 405 "JSONRPC server handles only POST requests" (`src/httprpc.cpp:200`, and no `Access-Control` strings anywhere in `httprpc.cpp`/`httpserver.cpp`). `[RPC BEHAVIOR]` VERIFIED.
- **Even with access, the Foreground profile breaks discovery.** `-blocksonly=1` turns off transaction relay, so a RING never reaches that node's mempool. Only the Balanced and AlwaysOn profiles keep a relaying mempool. `[IMPLEMENTATION DETAIL]` VERIFIED (profile args). The upstream meaning of blocksonly (no tx relay) — VERIFIED as upstream behavior. Also stated in the plan doc line 93: "`-blocksonly` in the Foreground profile … stops mempool-based unconfirmed-incoming display".
- **Possible future paths, in order of feasibility:**
  1. Elektron ships server mode (§3.7) with an `rpcauth` user whose whitelist includes `sendrawtransaction`, `testmempoolaccept`, `getrawmempool`, `getrawtransaction`, `getmempoolentry`, `getmempoolinfo`. Native Pulse could then use it over loopback. UNVERIFIED (not built).
  2. Pulse bundles its own `elektrond`, as the Elektron wallet does: about 5–8 GB of storage and a foreground service. That is a heavy product decision for the Lead.
  3. Ask upstream (kutlusoy) for an exported, permission-guarded Android intent or bound service for "submit raw tx" and "watch address/script". It does not exist today.

### Local node vs public explorer for Pulse

| | Local / self-hosted node | Public explorer `mempool.elektron-net.org` |
|---|---|---|
| Availability | Phone must be running the node in Balanced/AlwaysOn, synced, with peers | One host, run by the Elektron dev. Single point of failure and of observation |
| Privacy | No third party sees which address you poll. The tx still goes to the P2P network | The explorer operator sees every polled address (call graph), IP and timing → `THREAT_MODEL.md` |
| Discovery | No address index. Scan the mempool (`getrawmempool` + `getrawtransaction`) or ZMQ (blocked on mobile) | Address index (electrum backend). `/address/:addr/txs` works |
| Latency | Sees a tx when it arrives over P2P (trickle ~2–5 s per hop, see Propagation) | Explorer node, then electrs mempool sync, then Pulse's 4 s poll. Unknown lag (T4) |
| Error detail | Full reject reason strings | Numeric code only |
| Browser compatibility | No (no CORS) | Yes (CORS `*`) |
| Cost | Storage, battery, bandwidth | None |

Recommendation: keep the public explorer for the web build now. For a native build, run a **self-hosted** `elektron-net-mempool` + electrs (the owner already has a mini PC for self-hosting) and set `REACT_APP_MEMPOOL_API`/`REACT_APP_MEMPOOL_WS`. Revisit local-node integration only after Elektron ships server mode.

---

# Bitcoin vs Elektron Differences

Only differences that matter to Pulse are listed. Label VERIFIED unless noted.

| # | Difference | Bitcoin (testnet, as Cthulhu used it) | Elektron | Pulse impact | Category |
|---|---|---|---|---|---|
| D1 | Block interval | 600 s (testnet3/4 often irregular) | **60 s** | Signals leave the mempool about 10× sooner. The "skip confirmed" monitor can miss them (R1) | CONSENSUS RULE |
| D2 | P2PKH/P2SH/WIF prefixes | testnet 111/196/239 | **0/5/128, the same as Bitcoin mainnet** | P2FK addresses look like BTC mainnet addresses. Users could fund them with real BTC by mistake, or paste them into Bitcoin tools | CONSENSUS-adjacent (chainparams) |
| D3 | Bech32 HRP | `tb` | `be` | Not used by P2FK. Only matters if Pulse ever adds SegWit outputs | chainparams |
| D4 | Mandatory pruning, no `-txindex` | optional | always | Old confirmed signals cannot be fetched by txid without the block hash. Irrelevant for live calls | CONSENSUS / IMPL |
| D5 | Fee market | testnet: noisy, sometimes congested | Empty mempool, 1 lep/vB "fastest" | Low fee ≠ long mempool residence | MEMPOOL (observed) |
| D6 | Ancestor limit → cluster limit | Depends on upstream version (older testnet nodes: `too-long-mempool-chain`) | `too-large-cluster`, 64 txs | Pulse's string match in `txBuilder.js:126` is dead code | MEMPOOL POLICY |
| D7 | Explorer | mempool.space/Esplora: `/txs/mempool` and websocket available | `/txs/mempool` 404, websocket 404, reject reasons hidden | Discovery via the mixed `/txs` endpoint. No error classification | IMPLEMENTATION DETAIL |
| D8 | UTXO-set role | UTXO set is ordinary state | UTXO set is the **permanent, attested** state that survives pruning | Each P2FK output is a permanent UTXO entry in Elektron's long-lived state | CONSENSUS (attestation) |
| D9 | Network size | Large | Small (one public explorer; seeds mostly run by one operator: `chainparams.cpp:204-221`) | Propagation likely fast, but there are few independent relays | IMPLEMENTATION DETAIL. Real topology REQUIRES TESTING |
| D10 | Units | sat | lepton (same 1e8 scale) | No code change. Labels only | — |

Identical to Bitcoin Core (no Pulse change needed): dust formula and thresholds, min relay fee, incremental fee, full RBF, TRUC, datacarrier limits, mempool expiry and size, tx relay timing (`INBOUND_INVENTORY_BROADCAST_INTERVAL{5s}`, `OUTBOUND_INVENTORY_BROADCAST_INTERVAL{2s}`, `net_processing.cpp:174-185`), `TXID_RELAY_DELAY`/`NONPREF_PEER_TX_DELAY{2s}` (`node/txdownloadman.h:32-36`), and the RPC semantics of all ten RPCs listed. — VERIFIED.

### Propagation `[IMPLEMENTATION DETAIL]`
- Tx announcements are batched (trickled): about every 2 s on average (Poisson) to outbound peers and every 5 s to inbound peers, up to 70 invs per 5 s burst (`net_processing.cpp:174-185,6534-6536`). Peers that relay by txid instead of wtxid, and non-preferred peers, add 2 s before the tx is requested (`txdownloadman.h:32-34`). VERIFIED (unchanged from upstream).
- On a small network with 2–3 hops, expect a tx to reach the explorer's node in a few seconds. That is an estimate, UNVERIFIED → T4.

---

# Unknowns

| # | Unknown | Why it matters | Category | How to resolve |
|---|---|---|---|---|
| U1 | How long from `POST /api/tx` until the tx shows up in `/address/:addr/txs` on the public explorer (electrs mempool sync interval) | Sets the detection window against 60 s blocks | UNKNOWN | T4 |
| U2 | How often a RING/ANSW is mined before the counterparty's poll sees it | Missed calls (R1) | UNKNOWN | T3 |
| U3 | Whether Elektron pools refresh templates often enough to include a fresh tx within seconds | Same as U2 | UNKNOWN | T3 |
| U4 | Real vsize of RING/ANSW at typical SDP sizes (with and without video, many ICE candidates) | Fee and dust budget | UNKNOWN | T1 |
| U5 | Whether any relay node or pool runs a non-default `-dustrelayfee`, `-minrelaytxfee` or `-datacarrier` | 547/548 is only 1–2 lep above the threshold | UNKNOWN | T1/T2 against several nodes |
| U6 | Exact upstream Bitcoin Core base commit of Elektron v4.0.6 | Precise upstream diffing | IMPLEMENTATION DETAIL | Ask the maintainer or diff against upstream tags |
| U7 | Whether the public explorer's deployed backend matches repo HEAD (it reports `gitCommit: "local"`) | Error and route behavior | IMPLEMENTATION DETAIL | Observed behavior is recorded in V8 |
| U8 | Whether an OP_RETURN single push larger than 520 bytes is standard as an alternative carrier (`Solver` checks `IsPushOnly` only, `script/solver.cpp:185`) | Only relevant if the Lead ever considers the OP_RETURN option (Recommendations, optional) | MEMPOOL POLICY | T6 with `testmempoolaccept` |
| U9 | Whether another Android app can open a TCP socket to the Elektron wallet's `127.0.0.1:8332` on current Android versions | Mobile path | IMPLEMENTATION DETAIL | T8 |
| U10 | Tor/I2P peer count on Elektron (private-broadcast latency) | Only if private mode is ever offered | UNKNOWN | T7 |
| U11 | The tx `version` field bitcoinjs-lib `Psbt` emits in Pulse (expected 2) | TRUC rules apply only to v3 | IMPLEMENTATION DETAIL | Decode any built tx in T1 |

---

# Required Real-World Tests

Prerequisites: two funded Pulse signaling keys on Elektron mainnet. Fund the `1…` P2PKH address. The Elektron mobile wallet accepts legacy base58 destinations: `wallet/AddressCheck.kt:11-22` allows versions 0x00 and 0x05. Budget: about 30,000 lep per signal, so 1 ELEK covers more than 3,000 signals. Use a node you control where possible (desktop `elektrond` with `-server=1`). Do not use private broadcast for T1–T5.

| ID | Test | Method | Pass criterion | Settles |
|---|---|---|---|---|
| T1 | Acceptance and size | Build a real RING and ANSW with the unchanged Pulse code but **do not broadcast**. Run `testmempoolaccept '["<hex>"]'` on a local node, or `POST /api/txs/test` (code only). Decode with `decoderawtransaction` | `allowed: true`. Record `vsize`, `fees.base`, tx `version`, output count, and that all data outputs are `pubkeyhash` at 547/548 | U4, U5, U11, P1 |
| T2 | Broadcast and visibility | Broadcast via the explorer. Then (a) poll `/api/tx/<txid>` and `/api/address/<recipient>/txs` every 1 s, (b) on 1–2 independent nodes run `getmempoolentry <txid>` | Visible on the explorer and on independent nodes. Record time until visible on each | Propagation (D9) |
| T3 | Confirmation race | Send 30–50 RING-shaped self-test txs at random times. For each, record broadcast time, first time seen unconfirmed in `/address/.../txs`, and confirmation time | Estimate P(confirmed before first unconfirmed sighting with a 4 s poll). Above ~1% means R1 needs a fix | U2, U3 |
| T4 | Explorer lag | As in T2, compare when the explorer's address endpoint first shows the tx with when a local node's `getrawmempool` first shows it | Median and p95 lag | U1 |
| T5 | Full call | Two devices on different networks, the current Pulse build, 20 calls | Call setup success rate and setup time. Log the txids and how many polls each signal survived | End to end |
| T6 | (Optional, only if the Lead wants it) OP_RETURN carrier | `testmempoolaccept` a tx carrying the SEC blob in one 0-value OP_RETURN push (>520 B) plus a 547 recipient output | Report `allowed` / `reject-reason` | U8 |
| T7 | (Optional) Private broadcast latency | Desktop node with Tor and `-privatebroadcast=1`. `sendrawtransaction`, poll `getprivatebroadcastinfo` and a second node's `getmempoolentry` | Time until the tx appears on the second node | U10 |
| T8 | (Optional) Android loopback reachability | On a phone running the Elektron wallet (Balanced), a test app connects to `127.0.0.1:8332` with no auth | Expect HTTP 401. Confirms that only auth, not reachability, is the barrier | U9 |

Do not change fees during T1–T5 (per the Lead's instruction). Measure at the default 3 lep/vB first.

---

# Risks

| # | Risk | Severity | Label |
|---|---|---|---|
| R1 | **Missed signals from fast confirmation.** `createCallMonitor` skips `status.confirmed` (`webrtcPhone.js:419`). With 60 s blocks, an empty mempool and miners taking anything ≥0.001 lep/vB, a signal can confirm before it is seen unconfirmed. The window is explorer lag plus up to 4 s of poll interval. Confirmed RING/ANSW are then ignored forever, and the caller waits on an ANSW it will never "see" | **High** | Mechanism VERIFIED. Rate REQUIRES TESTING (T3) |
| R2 | **Dust margin of 1–2 lep.** Any relay or pool with a slightly higher `-dustrelayfee` would reject every Pulse signal (`reason "dust"`). Any future upstream change to the dust rules would too | Medium | VERIFIED mechanism. Network config UNVERIFIED |
| R3 | **Blind error handling.** The public explorer returns only `{"code":-N}`, so `broadcastTx` cannot recognize fee or chain errors. The retry path never runs. The user-facing messages also say "~10 min", which is wrong for Elektron (`txBuilder.js:127,396`) | Medium (UX and diagnostics) | VERIFIED |
| R4 | **Single public explorer.** One operator. A websocket is not exposed. Availability and observation risk → `THREAT_MODEL.md` | Medium | VERIFIED (live) |
| R5 | **Address confusion.** Elektron P2PKH addresses are byte-identical in format to Bitcoin mainnet addresses (D2). A user may send BTC to a Pulse key, or import a Pulse WIF into a Bitcoin wallet → `UX_REVIEW.md` | Medium | VERIFIED |
| R6 | **Permanent UTXO bloat and metadata.** About 40 unspendable outputs per signal stay in Elektron's attested UTXO set forever. Recipient and sender addresses are plain outputs, which is a permanent call-graph record even though Elektron prunes history after 137 days → `THREAT_MODEL.md` | Medium (ecosystem and privacy) | VERIFIED mechanism |
| R7 | **Phone node in Foreground profile is blocks-only.** A future local-node integration would miss every incoming RING unless the profile is Balanced/AlwaysOn | Medium (future) | VERIFIED |
| R8 | **Unconfirmed change chains.** Sequential signals spend unconfirmed change. The cluster limit is 64, so this is unlikely to bite with 60 s blocks. Explorer UTXO lag could select already-spent inputs, causing a conflict or RBF | Low | VERIFIED limits. Lag REQUIRES TESTING |
| R9 | **RBF and replacement.** Full RBF means anyone with the key can replace a signal. This is not a third-party risk. A Pulse retry with the same inputs and a higher fee would replace the earlier RING under a new txid, and the receiver might see both | Low | VERIFIED rule |
| R10 | **Young network.** The README states it is "not yet intended for material financial use". Hard forks and restarts have happened (v4.0 genesis restart) | Low–Medium | VERIFIED (README) |

---

# Recommendations

These are recommendations for the Lead. Nothing has been implemented. "Change" means a change the Lead may choose. WebRTC, ECIES and the P2FK encoding are not touched by any of them.

### Recommended Pulse configuration (baseline, no fee optimization)

| Setting | Value | Why | Label |
|---|---|---|---|
| Network | Elektron mainnet, P2FK version byte 0, `bitcoinjs` network from `src/config/chain.js` (already correct) | V4 | VERIFIED |
| Output type | Keep P2PKH P2FK outputs | Standard. Same as Cthulhu | VERIFIED |
| RING/ANSW dust | Keep 547/548 for now. **Do not go below 547.** If T1/T2 show any `dust` rejection, move both up together (for example 600/601) and update `decodeCallSignal` | 546 threshold (R2) | VERIFIED threshold |
| Fee rate | Keep 3 lep/vB default for baseline testing | 30× min relay. Cost is negligible | VERIFIED floor |
| maxfeerate / maxburnamount | Defaults (explorer path does not expose them) | — | — |
| RBF signaling | Harmless. Full RBF is on regardless | — | VERIFIED |
| Broadcast | Normal `sendrawtransaction` (explorer `POST /api/tx`). **Not** private broadcast | Private Broadcast verdict | VERIFIED |
| Poll interval | Keep 4 s until T3/T4 results are in | — | — |
| Explorer | Default public. Plan a self-hosted `elektron-net-mempool` + electrs with websocket | R4 | — |

### Integration recommendations (for the Lead to decide)

1. **R1 fix (highest priority, after T3 confirms the rate):** in `createCallMonitor`, stop discarding confirmed txs outright. Instead, accept a RING/ANSW that is confirmed **but recent**, for example `status.block_time` within the last ~90–120 s, or within 1–2 blocks of the tip. Keep the existing `seenTxids` dedupe and the 10 s duplicate suppression in `PulseApp.js`. The caller's ANSW wait has the same issue. The change goes in the monitor's filter only. Encryption, P2FK and WebRTC are untouched. `[IMPLEMENTATION DETAIL]`
2. **Error handling:** treat any explorer broadcast error as opaque. Show the numeric code. Map `-26` = rejected by policy, `-25` = missing or spent inputs, `-27` = already in chain. Remove or adjust the "~10 min" strings to "~1 min". Add `too-large-cluster` next to the dead `too-long-mempool-chain` match for self-hosted nodes. `[RPC BEHAVIOR]`
3. **Diagnostics mode:** optionally call `POST /api/txs/test` (or `testmempoolaccept` on a self-hosted node) before broadcasting, to log `vsize` and fee, and the reject reason where available.
4. **Self-hosted explorer:** restores the websocket (`REACT_APP_MEMPOOL_WS`) and full error text (a self-hosted node returns the reason through RPC; the explorer still strips it unless patched), and removes the third-party observer.
5. **Fee floors from the node:** when talking to a node directly, read `getmempoolinfo.mempoolminfee` and `minrelaytxfee` instead of constants.
6. **Local node (later):** do not plan on the Elektron Android wallet's node until server mode (§3.7) ships. If it does, request whitelist access for `sendrawtransaction`, `testmempoolaccept`, `getrawmempool`, `getrawtransaction`, `getmempoolentry`, `getmempoolinfo`, `gettxspendingprevout`, and require the Balanced/AlwaysOn profile.
7. **Optional, needs Lead and owner sign-off, not recommended now:** an OP_RETURN carrier for the SEC blob, keeping one 547/548 P2PKH output to the recipient as the marker. It would avoid about 40 permanent UTXOs per signal (R6), and the decoder already reads a single OP_RETURN push. It changes the on-chain format and SUP/P2FK compatibility, so it is a protocol decision, not a fix. Run T6 first.

---

## Handoff to Lead

### Immediate findings
- Elektron mempool policy is unchanged upstream Bitcoin Core. Dust is P2PKH 546 / P2SH 540 / P2WPKH 294 / P2WSH and P2TR 330 (the owner's figures are confirmed). Min relay fee is 0.1 lep/vB. Mempool expiry is 14 days. Full RBF. Cluster limit 64. VERIFIED.
- Pulse P2FK creates **P2PKH outputs only**, at 547 (RING) / 548 (ANSW). They are standard on Elektron with a 1–2 lepton margin. VERIFIED.
- The P2FK encoder and decoder are identical to Cthulhu's. Only the version byte moved from 111 to 0. Elektron P2PKH addresses look like BTC mainnet addresses. VERIFIED.
- 60 s blocks and an empty mempool mean signals likely confirm within about a minute. The current monitor ignores confirmed txs, so there is a **missed-call risk**. VERIFIED mechanism. Rate REQUIRES TESTING.
- Private broadcast: inherited upstream, off by default. It skips the local mempool and sends via up to 3 Tor/I2P one-shot connections. `getprivatebroadcastinfo` lists that queue and `abortprivatebroadcast` only removes a tx from it. Not suitable for Pulse signaling. VERIFIED.
- The Elektron Android node exposes only cookie-authenticated loopback RPC. Other apps cannot get the cookie. No exported IPC. Foreground profile is blocks-only. No iOS node. Server mode is planned only. VERIFIED.
- The public explorer hides reject reasons and has no websocket. VERIFIED (live).

### Recommended actions
1. Run T1 → T5 in order at the current settings (3 lep/vB, 547/548). Do not change fees first.
2. If T3 shows more than ~1% confirm-before-seen, change the `createCallMonitor` filter to accept recently confirmed signals (Recommendation 1).
3. Fix the broadcast error handling and the "~10 min" copy (Recommendation 2).
4. Plan a self-hosted explorer with websocket (Recommendation 4).
5. Do not use private broadcast or the mobile node for signaling at this time.

### Requires real-world testing
- T1 acceptance and real vsize. T2 visibility on independent nodes. T3 confirmation race rate. T4 explorer lag. T5 end-to-end call success. Optional: T6 OP_RETURN carrier standardness, T7 private broadcast latency, T8 Android loopback reachability.

### Open questions
- Does the Lead want a fix for R1 now, or after T3 data?
- Should dust move above the 1–2 lep margin pre-emptively (for example 600/601)? This report recommends waiting for T1/T2.
- Will the owner run a self-hosted `elektron-net-mempool` + electrs on the mini PC?
- Ask kutlusoy whether Elektron mobile server mode will allow a whitelist role for raw-tx submit and mempool reads, and whether an Android IPC "submit/watch" API is on the roadmap.
- `THREAT_MODEL.md` should assess the explorer as observer (R4), the permanent on-chain call graph (R6) and private broadcast's limited value. `UX_REVIEW.md` should assess BTC/ELEK address confusion (R5) and the "~10 min" copy.

### Files/functions affected (for the Lead's decision; none changed by this agent)
- `src/signaling/webrtcPhone.js`: `createCallMonitor` (the confirmed filter at line 419, poll at 430), `decodeCallSignal` (212-291, only if dust values change), `RING_DUST`/`ANSW_DUST` (22-23)
- `src/signaling/txBuilder.js`: `broadcastTx` (118-136, error mapping), `buildAndBroadcast` (164+, fee default at 280, floor at 301, retry at 388-397, "~10 min" text at 127/396)
- `src/signaling/chainExplorer.js`: `broadcast` (error body is `{"error":"... {\"code\":N}"}`). Optional `testTx` helper for `POST /api/txs/test`
- `src/config/chain.js`: `getMempoolApiBase`, `getMempoolWsUrl` (self-hosted explorer)
- `src/signaling/p2fk.js`: no change recommended
- `src/crypto/ecies.js`, WebRTC code: no change recommended

## Addendum after Stage 2 attempt 2 (2026-12-08)

Recorded by the lead from the Elektron agent's notes and from the call logs. This addendum does not change the recommendations above. The electrs parsing claim is the agent's reading of source. It was not re-checked against the running explorer in this run.

- `GET /address/:addr/txs` on the public explorer did not list RING `dcbff5e33d4453a930b0c581f7344fd1740ffd187996deef040087f17ddd8690` while it was unconfirmed. Phone B polled every 4s and `txCount` stayed 4 from before `02:19:42Z` through `02:22:15Z`. The same tx was visible at `02:22:19.987Z` already confirmed, `block_time` `1796696537` (`02:22:17Z`).
- `GET /api/v1/statistics/2h` showed that txid in the backend mempool from `02:20:13Z` to `02:22:16Z`.
- Agent's source note: `kutlusoy/elektron-net-electrs` uses `bitcoincore-rpc-json` 0.19.0. `getmempoolentry` fails to parse a result that has no `bip125-replaceable` field unless the node runs `-deprecatedrpc=bip125`. Those mempool txs are then omitted from address endpoints.
- `GET /api/mempool/txids`, `GET /api/mempool/recent`, and the websocket `mempool-txids` stream do not use that address index. The websocket needs HTTP/1.1, so it is the riskier client.
- Block gaps over the last 600 blocks, as reported with this attempt: mean 68s, median 47s, p90 158s, p99 293s, max 456s, 17% over 120s.

---

# ADDENDUM (2026-12-07): unconfirmed-tx visibility, endpoints, block timing, mobile node

Research only. No repo code was changed. Labels: VERIFIED = read in source or observed live this session. UNVERIFIED = inferred or not testable from the sandbox.

## A1. Why `GET /api/address/:addr/txs` never showed the unconfirmed tx

**Most likely cause (VERIFIED in source, live deployment config UNVERIFIED): the explorer's Electrum server (`elektron-net-electrs`) silently drops every mempool tx because of a field the Elektron node does not emit.**

1. The explorer builds address history from Electrum (`backend/src/api/bitcoin/electrum-api.ts`: `getAddressTransactions` -> `getScriptHashHistory`). Electrs serves mempool history from its own mempool copy.
2. Electrs fills that copy in `src/mempool.rs:67-100`. For each new txid it calls `daemon.get_mempool_entries` (`src/daemon.rs:269-284`), which sends `getmempoolentry` and parses the reply as `bitcoincore_rpc_json::GetMempoolEntryResult`. On a parse error it logs at **debug** level ("probably due to RBF"), returns `None`, and `mempool.rs` then skips the tx (`missing mempool entry`).
3. `GetMempoolEntryResult` in `bitcoincore-rpc-json 0.19.0` (the pinned version, `Cargo.toml:28`) has a **required** field `bip125_replaceable: bool`, serde name `bip125-replaceable` (`src/lib.rs:1133-1134` of the crate).
4. The Elektron node only adds `bip125-replaceable` to `getmempoolentry` when `-deprecatedrpc=bip125` is set (`src/rpc/mempool.cpp:460,565-574`; the option is a hidden debug arg, `init.cpp:657`). Default is off.
5. So with a default node, every `getmempoolentry` reply fails to deserialize in electrs, and **no unconfirmed tx ever enters electrs's mempool**. Confirmed txs are indexed from blocks and are unaffected. This matches the observation exactly: confirmed history works, mempool history is always empty.

Caveat: I could not read the live server's flags or logs. If its node runs `-deprecatedrpc=bip125`, this explanation is wrong and the cause is something else (not found). A cheap check for the operator: run electrs with `RUST_LOG=debug` and grep for "failed to get mempool entry".

**Corroboration (VERIFIED live):** the explorer backend itself does see mempool txs. Its mempool-space backend reads them straight from the node RPC, not from electrs. `/api/v1/statistics/2h` showed the Lead's tx in the backend mempool from about 02:20:13 to 02:22:16 UTC on 2026-12-08 (8:20-8:22 PM America/Chicago, 2026-12-07), while `/address/:addr/txs` stayed empty. `/api/mempool` showed `count: 0` when polled later because the tx had already been mined (the stats window is about 2 minutes).

**Fixes, cheapest first (self-hosted or upstream):**
- Start the node with `-deprecatedrpc=bip125`. One flag, no code change. UNVERIFIED that nothing else in electrs breaks.
- Patch electrs: define a local `GetMempoolEntryResult` without `bip125-replaceable` (it only uses `vsize`, `fees.base`, `depends`). VERIFIED those are the only fields used (`mempool.rs:95-101`).
- Pulse does not need electrs at all (see A4).

## A2. What works on the public explorer today (for Pulse's receiver)

| Endpoint | Result | Use for RING detection |
|---|---|---|
| `GET /api/address/:addr/txs` (and `/txs/mempool`) | Confirmed only, mempool always empty (see A1) | **No** for unconfirmed. Fine as a confirmed fallback |
| `GET /api/mempool/txids`, `GET /api/mempool/recent` | Reflect the backend's node-RPC mempool, so unconfirmed txs **do** appear for the ~60 s they exist | Possible, but you must fetch each tx and decode it. Costly and racy |
| `GET /api/tx/:txid`, `/tx/:txid/status` | Works for a known txid, mempool or confirmed | Yes, once the txid is known |
| WebSocket `wss://mempool.elektron-net.org/api/v1/ws` | Handshake works (HTTP/1.1 only; with HTTP/2, `curl` gets a misleading 404). `want`, `mempool-txids` and `track-address` messages are accepted. **CORRECTED in A6:** `track-address` pushes come from the backend's own node-RPC mempool cache, not electrs (source-verified; not live-verified). The `mempool-transactions` stream was verified live | `mempool-txids` and `mempool-transactions` streams: yes (A6) |
| Electrum TCP 50001/50002 | UNVERIFIED. The sandbox routes all ports through a proxy, so open-port checks are meaningless | Same electrs mempool bug would apply |

Operational implication: with ~60 s blocks and a ~2 min observed mempool window, polling every 5-10 s on `/mempool/txids` and diffing is the only public-explorer path that sees unconfirmed txs. It costs one request per tx for decoding. Use the WebSocket `mempool-txids` stream if possible instead of polling.

## A3. Block intervals (VERIFIED live, last 600 blocks, heights ~344145-344744, about 11.2 h)

- Mean 68.1 s, median 47 s (target is 60 s, `nPowTargetSpacing`).
- Percentiles: p10 9 s, p25 20 s, p75 93 s, p90 158 s, p95 198 s, p99 293 s. Max 456 s.
- 17% of gaps exceed 120 s; 0.8% exceed 300 s. One negative gap (timestamps are not strictly monotone).
- Consequence for Pulse: a RING can sit unconfirmed for a few minutes (typical 1-3 min), and about 1 in 6 txs waits more than 2 min for the first confirmation. Mempool-based signaling with a 60-90 s call window will frequently see the RING get mined during the window. The receiver must therefore treat "in a block" the same as "in mempool" (poll `/address/:addr/txs` for confirmed and the mempool source for unconfirmed), and not rely on mempool presence alone. This is the same as the existing Pulse recommendation, and the numbers above make it a hard requirement.

## A4. Minimal self-host options for per-address mempool visibility

1. **Node only, no explorer (smallest).** Run `elektrond` (pruned, as mandated) with `-txindex=0`, Balanced/Always-on style args (not `-blocksonly`), and poll `getrawmempool` + `getrawtransaction` for each new txid, then match P2FK outputs/addresses locally. VERIFIED these RPCs exist (`rpc/mempool.cpp:658-707`, `rawtransaction.cpp`). Alternatively use `-zmqpubrawtx` (standard Core option, not tested here) to push every new tx. This needs no address index, which fits Pulse because the RING's destination is a known fake-key address set. A small relay service can expose a WebSocket to the browser (Core RPC has no CORS, see the mobile section).
2. **Node + patched electrs** (A1 fix) for true per-address subscriptions and history.
3. **Full mempool-explorer stack** (`elektron-net-mempool` docker-compose). VERIFIED that the local compose file uses `MEMPOOL_BACKEND: "none"`, while the live site evidently uses electrum. With the `none` backend there is no address lookup at all.

Recommended for Pulse: option 1 behind a thin WebSocket relay. It avoids the electrs bug, sees unconfirmed txs as soon as the node does, and is the least infrastructure.

## A5. Would the Elektron mobile node help Pulse see unconfirmed incoming txs? (Nick's question)

**Short answer: not today. It only helps a user for their own wallet, not for a separate Pulse app.** Re-checked 2026-12-07 against GitHub.

- **Newer commits:** `main` is still `4a93435` (m0.2.1, 2026-11-12), and release `v4.0.6-m0.2.1` is the latest. Other branches: `4.0.7` (`6e62f05`, 2026-11-23, doc-only: "reference node v4.0.7") and `DOAPQ` (`c62d3ee`, 2026-12-06, testnet flavor moves to Testnet4 and `tbe` HRP; no change to the manifest, RPC, auth or profiles). Open PRs (#57, #61, #62, #64) are Electrum-import and CI only. VERIFIED. Nothing newer changes the earlier findings.
- **LAN / server mode:** still **not built**. Plan doc `doc-elektron/guideline-mobile-fullnode-wallet-plan.md` section 3.7 says only the first step ("node only" first-run choice) exists. Bind to the LAN address, `rpcauth` users, `-rpcwhitelist` roles and a "Mining" role are all planned. No `rpcauth`/`rpcwhitelist` code in `app/src/main` on any branch (grep; only a test that asserts these args are **filtered out**). VERIFIED.
- **Exported Android surface:** only `MainActivity` (launcher plus `VIEW` for `elek:` / `elektest:` URIs). `NodeService` is `exported=false`. No providers, receivers, bound services or AIDL. Same on `4.0.7`. VERIFIED (`AndroidManifest.xml`).
- **RPC access from another app:** RPC is on `127.0.0.1:8332`, cookie auth with the cookie in the wallet's private dir, empty `-rpcpassword`, and `rpc*` args from users are filtered. A second app can reach the port but cannot authenticate. VERIFIED (source); reachability itself UNVERIFIED.
- **Full vs Foreground relay modes:** Foreground = `-blocksonly=1 -maxmempool=30` (no tx relay, so **no unconfirmed txs at all**). Balanced (default) = `-maxmempool=50`, AlwaysOn = `-maxmempool=100`; both relay txs and have a mempool. The app forces Foreground when background is disabled or battery/thermal is low. Plan doc line 93 says Foreground "stops mempool-based unconfirmed-incoming display". VERIFIED (`NodeProfile.kt:4-6`).
- **What it does give:** in Balanced/AlwaysOn the phone's own node sees a RING within seconds of relay and the wallet UI can show unconfirmed incoming txs for the wallet's own addresses. Pulse cannot consume that.
- **Paths that would make it useful for Pulse:** (a) upstream ships server mode with an `rpcauth` user whitelisting `getrawmempool`, `getrawtransaction`, `sendrawtransaction`; (b) upstream adds an exported, permission-guarded intent or bound service; (c) Pulse bundles its own `elektrond` (about 5-8 GB, UNVERIFIED size). None exists now. A browser/PWA Pulse could not call node RPC anyway (no CORS).
- **Bottom line:** do not plan around the Elektron mobile node for v1. Use a public or self-hosted source (A2/A4) and treat confirmation as equivalent to mempool visibility.

---

# ADDENDUM 2 (2026-12-07 evening): fetching a full unconfirmed tx

Research only. No repo code changed, nothing broadcast, nothing pushed. Live tests ran 21:17-21:23 America/Chicago (03:17-03:23 UTC on 2026-12-08). Backend source: `kutlusoy/elektron-net-mempool` at `6dc5fc3`.

## A6.1 Short answer

- **`GET /api/tx/:id` and `GET /api/tx/:id/status` are NOT electrs-served, and both FAIL with HTTP 500 for unconfirmed txs.** VERIFIED live on 2 real unconfirmed txs. The body is `{"error":"Failed to get transaction"}` (or `"...transaction status"`). It is a 500, not a 404.
- **`GET /api/tx/:id/hex` WORKS for unconfirmed txs** (HTTP 200, `text/plain`, raw tx hex). VERIFIED live on the same 2 txs. This is the recommended per-tx fetch.
- **`GET /api/tx/:id/raw` does not exist** (404 "Cannot GET /api/v1/tx/:id/raw", an nginx/Express route miss). No such route in the backend.
- **WebSocket `track-mempool`** pushes full decoded txs, including `vout[].value`, `scriptpubkey` and `scriptpubkey_address`, for every new mempool tx. VERIFIED live. It needs no per-tx fetch.
- **CORS:** `access-control-allow-origin: *` on every HTTP response, including `/hex`. Preflight `OPTIONS` returns 200 with allow-methods/headers. The WebSocket upgrade succeeds with a browser-style `Origin` header (no origin check). So a browser/PWA can use all of the above.

## A6.2 Source: how this fork serves `/api/tx/:id` (cites are in `backend/src/`)

The live site runs the `electrum` backend (`bitcoin-api-factory.ts:9-16` picks `ElectrumApi`). `ElectrumApi` does **not** override `$getRawTransaction` (it only calls it, `electrum-api.ts:108,194,247`), so every tx route below runs the **bitcoind-RPC code in `BitcoinApi`**, not electrs. electrs is only used for address/scripthash history.

| Route | Registration | Handler | Path taken |
|---|---|---|---|
| `GET /tx/:txId` | `api/bitcoin/bitcoin.routes.ts:80` | `getTransaction` `:309-324` | `transactionUtils.$getTransactionExtendedRetry(txId, addPrevouts=true, ..., addMempoolData=true)` (`api/transaction-utils.ts:76-110`) -> `BitcoinApi.$getRawTransaction` (`api/bitcoin/bitcoin-api.ts:39-47`) |
| `GET /tx/:txId/status` | `:84` | `getTransactionStatus` `:428-444` | same call with `addPrevouts=true` |
| `GET /tx/:txId/hex` | `:83` | `getRawTransaction` `:328-358` | `bitcoinApi.$getRawTransaction(txId, skipConversion=true)` with **no** `addPrevouts`; sends `getrawtransaction` to the node; replies `text/plain` hex |
| `GET /tx/:txId/outspends` | `:85` | `getTransactionOutspends` | works for mempool txs (live) |
| `/tx/:txId/raw`, `/v1/transactions` | not registered | - | 404 |
| `GET /v1/tx/:txId/cached` | `:47` | `getCachedTx` `:1096-1111` | `rbfCache.getTx()` only: RBF-tracked txs. Returns **204** for a normal unconfirmed tx |

Why `/tx/:id` fails while `/hex` works (**strong inference, internal error text not seen**):
- `BitcoinApi.$getRawTransaction` has a mempool-cache shortcut (`bitcoin-api.ts:41-45`): if the tx is in the backend's mempool cache **and** `addPrevout` is true, it calls `$addPrevouts` (`:405-421`).
- `$addPrevouts` fetches each parent with `this.$getRawTransaction(vin.txid, false, false)` and **no block hash** (`:412`).
- Elektron nodes are pruned with no `-txindex`, so `getrawtransaction` of a confirmed parent fails without a block hint. The fork added that hint everywhere else (`$calculateFeeFromInputs`, `:464`, with the comment "Without -txindex, bitcoind needs a block hint"), but **not in `$addPrevouts`**.
- `/hex` never asks for prevouts, so it only needs the mempool tx itself, which the node returns without an index.
- Supporting live evidence: once the same tx was mined, `GET /api/tx/:id` returned 200 with full JSON (confirmed path uses the block-hash lookup, `transaction-utils.ts:92-99`). I tested tx `40298a55...183e` (mined in block 344795, about 30 s after first seen): 500 while unconfirmed, then 200 with `vin[].prevout`.
- The same `addPrevouts=true` call is used in the WebSocket `track-tx` with `watch-mempool` path (`websocket-handler.ts:205,214,223`). Live, `{"track-tx":T,"watch-mempool":true}` on an unconfirmed tx returned **only** `txPosition` and **no** `tx` (the `$getMempoolTransactionExtended` call fails and is swallowed at `:226`).

Fix for the operator (not done): pass a block hint (`$findBlockHashForTx(vin.txid)`) in `$addPrevouts`, or make the mempool-cache path skip prevouts when the caller only needs outputs.

## A6.3 Live capture, real unconfirmed txs (VERIFIED)

Two txs seen via `/api/mempool/txids` polling every 2 s; each endpoint was fetched within about 0.5-1 s of first sight.

| Endpoint | Tx A `40298a55...183e` (3251 vB, first seen 21:20:39 CST) | Tx B `81b94de3...2b32` (about 2153 vB, first seen 21:21:23 CST) |
|---|---|---|
| `/api/tx/:id` | **500** `{"error":"Failed to get transaction"}` | **500** same |
| `/api/tx/:id/status` | **500** `{"error":"Failed to get transaction status"}` | **500** same |
| `/api/tx/:id/hex` | **200** `0200000001c412933e...` (starts `02000000 01`, 91 outputs) | **200** |
| `/api/tx/:id/raw` | 404 (no route) | 404 |
| `/api/tx/:id/outspends` | 200 `[{"spent":false},...]` | 200 |
| `/api/v1/tx/:id/cached` | **204**, empty body | 204 |
| `/api/v1/transactions?txId[]=` | 404 (no route) | 404 |
| `/api/v1/tx/:id/rbf` | 200 `{"replacements":null,"replaces":null}` | 200 |
| `/api/v1/cpfp/:id` | 200 `{"ancestors":[],"effectiveFeePerVsize":3.0009,"sigops":364,"fee":9756,"adjustedVsize":3251,...}`, no vouts | 200 |
| `/api/v1/transaction-times?txId[]=` | 200 `[1796700039]` (first-seen epoch) | 200 |
| `/api/mempool/recent` | 200, array of up to **10** newest, **summary only**: `{"txid","fee":9756,"vsize":3251,"value":598191,"rate":3.0009,"time":1796700039}`. **No vouts, no addresses** | same shape |
| `/api/mempool/txids` | 200 JSON array of txids, seen within about 1 s of first-seen | 200 |
| `/api/v1/tx/:id/audit`, `/api/v1/tx/:id/times` | 404 | 404 |

Typical latency from this sandbox: 350-700 ms per call.

## A6.4 WebSocket (`wss://mempool.elektron-net.org/api/v1/ws`, HTTP/1.1 upgrade; VERIFIED live unless noted)

Messages are JSON text frames. After connecting, the server also floods unrelated frames (`loadingIndicators`, about 460 KB each, listing other users' address lookups; it also exposes that anyone subscribing/looking up an address is visible to others). Filter by key.

| Client message | What the server pushes | Full tx body? |
|---|---|---|
| `{"track-mempool":true}` | Key `mempool-transactions`: `{"sequence":28933,"added":[<full tx objects>],"removed":[txids],"mined":[...],"replaced":[...]}`. Each `added` tx has `txid, version, locktime, size, weight, fee, vin[] (prevout:null, scriptsig, txid, vout, sequence), vout[] ({"value":548,"scriptpubkey":"76a914...88ac","scriptpubkey_address":"18bJ4M7X2n69CFawtqCn5QCAxjERVR6bMT","scriptpubkey_type":"p2pkh",...})`. Sample frame for Tx B was 37,005 bytes | **YES.** Value in sats, address and scriptpubkey for every output. Frame arrived 21:21:21.753 CST-equivalent, about 1 s after the tx hit the node mempool. Best option |
| `{"track-mempool-txids":true}` | Key `mempool-txids`: `{"sequence":28933,"added":["81b94de3..."],"removed":[],"mined":[],"replaced":[]}` | No, txids only |
| `{"track-tx":"<txid>"}` | `txPosition` `{"txid":...,"position":{"block":0,"vsize":2153}}` only | No |
| `{"track-tx":"<txid>","watch-mempool":true}` | Same, `txPosition` only. The `tx` frame **never arrives** because of the prevout bug (A6.2) | No (fails) |
| `{"track-scriptpubkeys":[...]}` | Server replied `track-scriptpubkeys-error: "too many scriptpubkeys requested, this connection supports tracking a maximum of 1 scriptpubkeys"` when I sent 91. Max is **1** per connection on this server (`MAX_TRACKED_ADDRESSES`). A single-spk subscription was **not** live-tested (no tx paying it appeared) | Source: `multi-scriptpubkey-transactions` with `mempool:[full txs]` (`websocket-handler.ts:899-921`), built from the node-RPC mempool cache, not electrs. **SOURCE ONLY** |
| `{"track-address":"<addr>"}` / `{"track-addresses":[...]}` | Source: `address-transactions` / `multi-address-transactions` pushes (`websocket-handler.ts:861-899`). Built from `makeAddressCache(newTransactions)`, i.e. the node-RPC mempool, not electrs. Same 1-address cap (`:326-333`). Not live-tested for the same reason. **SOURCE ONLY** | Source: yes, `getFullTransactions` swallows the prevout failure (`:1491-1500`) and returns the cached tx with vouts |
| `{"track-mempool-block":0}` | `projected-block-transactions` only, empty when mempool is empty | Not reliably |

Because the address cap is 1 and each subscription tells the operator which address you watch, `track-mempool` plus client-side filtering is the practical option. It is also the only one verified.

## A6.5 CORS (VERIFIED)

- Every `/api/*` HTTP response I tested (`/mempool/txids`, `/tx/:id/hex`, `/tx/:id`, `/mempool/recent`, 404 pages) carries `access-control-allow-origin: *`, `access-control-allow-methods: GET, POST, PUT, DELETE, OPTIONS`, `access-control-allow-headers: Accept,Authorization,Cache-Control,Content-Type,DNT,If-Modified-Since,Keep-Alive,Origin,User-Agent,X-Requested-With`. No `Access-Control-Allow-Credentials`, so do not send cookies.
- `OPTIONS` preflight with `Origin`, `Access-Control-Request-Method: GET` and `-Headers: content-type` returns **200** with those headers (body `GET,HEAD`).
- `/tx/:id/hex` is `text/plain; charset=utf-8` with the same CORS headers, so `fetch().then(r => r.text())` works from a browser.
- WebSocket: handshake with `Origin: https://pulse.example` got `101 Switching Protocols`. Browsers cannot force HTTP/1.1, but `new WebSocket(wss://...)` negotiates it by itself, so this is fine.

## A6.6 Recommended Pulse flow

1. **Preferred (low latency, no per-tx fetch):** open `wss://mempool.elektron-net.org/api/v1/ws` and send `{"track-mempool":true}`. For each frame with key `mempool-transactions`, loop over `added[]`, check `vout[].scriptpubkey_address` against Pulse's signaling address set (or decode the P2FK payload from the 91-output pattern), and ignore `loadingIndicators`. Also read `mined[]` and `removed[]` to detect the tx leaving the mempool. Reconnect on close. Caveat: one frame per mempool refresh carries all new txs (about 37 KB for one 91-output tx), and the backend may emit it only once per refresh, so a missed frame is a missed RING. Run the HTTP poll below at the same time as a safety net.
2. **Fallback (verified today):** poll `GET /api/mempool/txids` every 2 s, diff against a seen-set, and for each new txid call **`GET /api/tx/:id/hex`**. Decode the hex locally (bitcoinjs-lib, which Pulse already ships) to get outputs. Do **not** call `/api/tx/:id` or `/status` for unconfirmed txs: they return 500. Treat 404 or 500 from `/hex` as "not yet" and retry with backoff for a few seconds, then fall back to `/api/tx/:id` (this works once the tx is mined, usually within 1-2 min; see A3 for block times).
3. **After confirmation:** `GET /api/tx/:id` and `/status` work (200). `/address/:addr/txs` still depends on the electrs bug in A1.
4. Never rely on `/api/mempool/recent` (10 txs, no outputs) or `/api/v1/tx/:id/cached` (204 for non-RBF txs).
5. Log HTTP status and body for each failure. Pulse previously did not log it, which hid the 500s.

## A6.7 What I did not verify

- The exact internal exception text behind the 500 (live server logs not visible). The `$addPrevouts`-without-block-hint explanation fits the source and live behavior but is an inference.
- `track-address`, `track-addresses` and a single `track-scriptpubkeys` push bodies live (source-read only; no tx paid a watched address).
- Whether the `mempool-transactions` frame can be skipped under load (not stress-tested).
- Electrum TCP (50001/50002), which is untestable from this sandbox.
