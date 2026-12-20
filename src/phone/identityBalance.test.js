import { loadIdentityBalance } from './identityBalance';
import { getBalanceForKey } from '../signaling/addressBalance';

jest.mock('../signaling/addressBalance', () => ({
  getBalanceForKey: jest.fn(),
}));

test('identity balance adds the published address and the change address', async () => {
  getBalanceForKey.mockImplementation(async (address) => {
    if (address === 'main') return { total: 100 };
    if (address === 'change') return { total: 40 };
    return { total: 0 };
  });
  await expect(loadIdentityBalance({ address: 'main', changeAddress: 'change' })).resolves.toBe(140);
});

test('a failed identity balance lookup throws instead of inventing a total', async () => {
  getBalanceForKey.mockRejectedValue(new Error('lookup failed'));
  await expect(loadIdentityBalance({ address: 'main', changeAddress: 'change' })).rejects.toThrow('lookup failed');
});
