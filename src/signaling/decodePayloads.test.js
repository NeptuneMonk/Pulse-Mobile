/** @jest-environment node */
import { decodeAddressPayloads } from './webrtcPhone';

const P2PKH = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const P2WPKH = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';
const P2WSH = 'be1qqurswpc8qurswpc8qurswpc8qurswpc8qurswpc8qurswpc8qursupc2vn';

test('a base58 payload chunk still contributes its 20 hash bytes', () => {
  const bytes = decodeAddressPayloads([P2PKH]);
  expect(bytes.length).toBe(20);
});

test('a v0 20-byte be1q address contributes 20 bytes and a 32-byte program contributes none', () => {
  const witness = decodeAddressPayloads([P2WPKH]);
  expect(witness.length).toBe(20);
  expect(decodeAddressPayloads([P2PKH]).equals(witness)).toBe(true);
  expect(decodeAddressPayloads([P2WSH]).length).toBe(0);
  expect(decodeAddressPayloads([P2PKH, P2WSH]).length).toBe(20);
});
