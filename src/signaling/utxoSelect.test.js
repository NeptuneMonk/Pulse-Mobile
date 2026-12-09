import { excludeSpent, orderUtxos, pendingSpentIds } from './utxoSelect';

const confirmed = { txid: 'aa', vout: 0, value: 100000, status: { confirmed: true } };
const change = { txid: 'bb', vout: 1, value: 50000, status: { confirmed: false } };

test('a pending spend of a confirmed coin is skipped and change is kept', () => {
  const left = excludeSpent([confirmed, change], ['aa:0']);
  expect(left).toEqual([change]);
});

test('confirmed coins sort ahead of larger unconfirmed coins', () => {
  const bigger = { txid: 'cc', vout: 0, value: 900000, status: { confirmed: false } };
  expect(orderUtxos([bigger, confirmed]).map((utxo) => utxo.txid)).toEqual(['aa', 'cc']);
});

test('pending spends are the inputs of unconfirmed txs only', () => {
  const ids = pendingSpentIds([
    { status: { confirmed: true }, vin: [{ txid: 'old', vout: 1 }] },
    { status: { confirmed: false }, vin: [{ txid: 'aa', vout: 0 }, { txid: 'dd', vout: 2 }] },
  ]);
  expect(ids).toEqual(['aa:0', 'dd:2']);
});
