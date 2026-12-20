/** @jest-environment node */
import { getBalanceForKey } from '../signaling/addressBalance';
import { needsCalleeFundingPrompt } from './calleeFunding';

const P2PKH = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const P2WPKH = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';

test('callee funding uses the summed 1 and be1q balances', async () => {
  const seen = [];
  const lookup = async (address, options) => {
    seen.push({ address, timeout: options?.timeout });
    return {
      confirmed: address === P2WPKH ? 40000 : 20000,
      unconfirmed: 0,
      total: address === P2WPKH ? 40000 : 20000,
    };
  };
  const balance = await getBalanceForKey(P2PKH, (form) => lookup(form, { timeout: 4500 }));
  expect(seen.map((row) => row.address).sort()).toEqual([P2PKH, P2WPKH].sort());
  expect(seen.every((row) => row.timeout === 4500)).toBe(true);
  expect(balance.total).toBe(60000);
  expect(needsCalleeFundingPrompt(20000, 'audio')).toBe(true);
  expect(needsCalleeFundingPrompt(balance.total, 'audio')).toBe(false);
});

test('Elek only on the be1q form still counts as enough to answer', async () => {
  const lookup = async (address) => ({
    confirmed: address === P2WPKH ? 100000 : 0,
    unconfirmed: 0,
    total: address === P2WPKH ? 100000 : 0,
  });
  const balance = await getBalanceForKey(P2PKH, lookup);
  expect(balance.total).toBe(100000);
  expect(needsCalleeFundingPrompt(balance.total, 'video')).toBe(false);
});
