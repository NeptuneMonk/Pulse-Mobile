/**
 * Balance of one signaling key, including the be1q form of the same hash160.
 * One failed lookup does not hide the other form. Both failing throws.
 */
import { getBalance } from './chainExplorer';
import { addressForms } from './addressFormat';

export async function getBalanceForKey(address, lookup = getBalance) {
  const forms = addressForms(address);
  if (!forms.length) return lookup(address);
  const settled = await Promise.all(forms.map(async (form) => {
    try {
      return { ok: true, balance: await lookup(form) };
    } catch (error) {
      return { ok: false, error };
    }
  }));
  const good = settled.filter((row) => row.ok);
  if (!good.length) throw settled[0].error;
  return good.reduce((sum, row) => ({
    confirmed: sum.confirmed + (row.balance.confirmed || 0),
    unconfirmed: sum.unconfirmed + (row.balance.unconfirmed || 0),
    total: sum.total + (row.balance.total || 0),
  }), { confirmed: 0, unconfirmed: 0, total: 0 });
}
