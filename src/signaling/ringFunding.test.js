/** @jest-environment node */
import {
  RING_DUST,
  attachRingFunding,
  dedupeSyntheticUtxos,
  findSpendableRingOutputs,
  isP2fkDustValue,
  resolveRingFundingUtxos,
  ringFundingExtraOutputs,
  toSyntheticUtxos,
} from './ringFunding';

const ME = '1AmTXWi4NQT9iqoaBMicZLrVNeSeoeoxXD';
const OTHER = '1GGXvLGmBvuRRPPD7JUFs4pWrznnP5SJPg';
const TXID = 'aff45b966c58799150403591a7690898789b9afda1d12c363ff4614b3e9312c4';
const P2PKH = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const P2WPKH = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';

function ringTx(extra = []) {
  return {
    txid: TXID,
    hex: '00aabb',
    vout: [
      { scriptpubkey_address: OTHER, value: RING_DUST },
      { scriptpubkey_address: ME, value: RING_DUST },
      { scriptpubkey_address: OTHER, value: RING_DUST },
      ...extra,
    ],
  };
}

test('broadcastRing extraOutputs stay empty unless a funding amount is set', () => {
  expect(ringFundingExtraOutputs(ME, 0)).toEqual([]);
  expect(ringFundingExtraOutputs(ME, undefined)).toEqual([]);
  expect(ringFundingExtraOutputs('', 100000)).toEqual([]);
  expect(ringFundingExtraOutputs(ME, 547)).toEqual([]);
  expect(ringFundingExtraOutputs(ME, 100000)).toEqual([{ address: ME, value: 100000 }]);
});

test('P2FK decode still keys off 547 and 548, not the funding payment', () => {
  expect(isP2fkDustValue(547)).toBe(true);
  expect(isP2fkDustValue(548)).toBe(true);
  expect(isP2fkDustValue(100000)).toBe(false);
  const tx = ringTx([{ scriptpubkey_address: ME, value: 100000 }]);
  const dust = tx.vout.filter((out) => out.value === RING_DUST);
  expect(dust).toHaveLength(3);
  expect(dust.every((out) => out.value === 547)).toBe(true);
  expect(tx.vout.some((out) => out.scriptpubkey_address === ME && out.value === 547)).toBe(true);
});

test('a RING funding output to us becomes a synthetic UTXO and ignores dust', () => {
  const tx = ringTx([{ scriptpubkey_address: ME, value: 100000 }]);
  expect(findSpendableRingOutputs(tx, ME)).toEqual([{ txid: TXID, vout: 3, value: 100000 }]);
  expect(findSpendableRingOutputs(ringTx(), ME)).toEqual([]);
  expect(findSpendableRingOutputs(tx, OTHER)).toEqual([]);
  const signal = attachRingFunding({ type: 'RING', txid: TXID }, tx, ME);
  expect(signal.rawTxHex).toBe('00aabb');
  expect(signal.fundingOutputs).toEqual([{ txid: TXID, vout: 3, value: 100000 }]);
  expect(toSyntheticUtxos(signal.fundingOutputs, signal.rawTxHex)).toEqual([{
    txid: TXID,
    vout: 3,
    value: 100000,
    source: 'main',
    rawTxHex: '00aabb',
  }]);
});

test('synthetic UTXOs are dropped when the explorer already lists the same outpoint', () => {
  const synthetic = [{ txid: TXID, vout: 3, value: 100000, source: 'main', rawTxHex: '00aabb' }];
  const explorer = [{ txid: TXID, vout: 3, value: 100000 }];
  expect(dedupeSyntheticUtxos(explorer, synthetic)).toEqual([]);
  expect(dedupeSyntheticUtxos([], synthetic)).toEqual(synthetic);
  expect(dedupeSyntheticUtxos([], [...synthetic, ...synthetic])).toEqual(synthetic);
  const other = [{ txid: TXID, vout: 1, value: 547 }];
  expect(dedupeSyntheticUtxos(other, synthetic)).toEqual(synthetic);
});

test('a be1q funding output is recognized for the matching 1 address', () => {
  const tx = {
    txid: TXID,
    hex: '00ccdd',
    vout: [
      { scriptpubkey_address: OTHER, value: RING_DUST },
      { scriptpubkey_address: P2PKH, value: RING_DUST },
      { scriptpubkey_address: P2WPKH, value: 100000 },
    ],
  };
  expect(findSpendableRingOutputs(tx, P2PKH)).toEqual([{ txid: TXID, vout: 2, value: 100000 }]);
  expect(findSpendableRingOutputs(tx, P2WPKH)).toEqual([{ txid: TXID, vout: 2, value: 100000 }]);
  const signal = attachRingFunding({ type: 'RING', txid: TXID }, tx, P2PKH);
  expect(signal.fundingOutputs).toEqual([{ txid: TXID, vout: 2, value: 100000 }]);
  expect(toSyntheticUtxos(signal.fundingOutputs, signal.rawTxHex)[0]).toMatchObject({
    txid: TXID,
    vout: 2,
    value: 100000,
    source: 'main',
    rawTxHex: '00ccdd',
  });
});

test('resolveRingFundingUtxos fetches hex when the address poll had none', async () => {
  const signal = {
    type: 'RING',
    txid: TXID,
    rawTxHex: null,
    fundingOutputs: [{ txid: TXID, vout: 3, value: 100000 }],
  };
  const rows = await resolveRingFundingUtxos(signal, ME, {
    getRawTx: async (txid) => {
      expect(txid).toBe(TXID);
      return 'deadbeef';
    },
  });
  expect(rows).toEqual([{
    txid: TXID,
    vout: 3,
    value: 100000,
    source: 'main',
    rawTxHex: 'deadbeef',
  }]);
});
