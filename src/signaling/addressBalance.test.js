/** @jest-environment node */
import { getBalanceForKey } from './addressBalance';

const P2PKH = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const P2WPKH = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';

test('balances of the 1 and be1q forms are added', async () => {
  const lookup = async (address) => ({
    confirmed: address === P2PKH ? 10 : 7,
    unconfirmed: 0,
    total: address === P2PKH ? 10 : 7,
  });
  await expect(getBalanceForKey(P2PKH, lookup)).resolves.toEqual({
    confirmed: 17,
    unconfirmed: 0,
    total: 17,
  });
});

test('a failed be1q lookup still returns the 1 address balance', async () => {
  const lookup = async (address) => {
    if (address === P2WPKH) throw new Error('be1 lookup failed');
    return { confirmed: 4, unconfirmed: 1, total: 5 };
  };
  await expect(getBalanceForKey(P2PKH, lookup)).resolves.toEqual({
    confirmed: 4,
    unconfirmed: 1,
    total: 5,
  });
});
