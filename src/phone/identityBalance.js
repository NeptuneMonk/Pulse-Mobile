import { getBalanceForKey } from '../signaling/addressBalance';

/**
 * Live Elek total for this phone: published address plus the legacy derived
 * change address. New calls return leftover ELEK to the published address;
 * older coins on the change address still count until they are spent.
 * Same lookup Advanced uses. A failed lookup throws; callers must not invent a number.
 */
export async function loadIdentityBalance(identity, lookup) {
  const [main, change] = await Promise.all([
    getBalanceForKey(identity.address, lookup),
    identity.changeAddress
      ? getBalanceForKey(identity.changeAddress, lookup)
      : Promise.resolve({ total: 0 }),
  ]);
  return (main.total || 0) + (change.total || 0);
}
