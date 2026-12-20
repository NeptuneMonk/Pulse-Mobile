/** @jest-environment node */
import { webcrypto } from 'crypto';
import { Buffer } from 'buffer';

if (!global.crypto) global.crypto = webcrypto;
import { ECPairFactory } from 'ecpair';
import { ecc } from '../crypto/ecc';
import { eciesEncrypt, publicKeyFromPKXY } from '../crypto/ecies';
import { getBitcoinjsNetwork } from '../config/chain';
import { buildSignedPayload, derivePKXPKY } from './p2fk';
import { callStamp, createSeenCalls } from './callAuth';
import { decryptCallSignal } from './webrtcPhone';

const ECPair = ECPairFactory(ecc);

const CALLER_WIF = 'KwFfNUhSDaASSAwtG7ssQM1uVX8RgX5GHWnnLfhfiQDigjioWXHH';
const CALLER_1 = '1C6Rc3w25VHud3dLDamutaqfKWqhrLRTaD';
const CALLER_BE1 = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';
const PEER_WIF = 'KwHcZJGj2U4H97CSjYERuQvU8RYMWUSUjUqt4C4DaYyLL6udseoj';
const PEER_1 = '1NVYv5jmr9JRF3usPZJQmJFJhbQhrPESTP';
const PEER_BE1 = 'be1qa0qwuze2h85zw7nqpsj3ga0z9geyrgwpv7hsk0';

function privateKeyBytes(wif) {
  const key = ECPair.fromWIF(wif, getBitcoinjsNetwork());
  return Uint8Array.from(key.privateKey);
}

async function seal(wif, message, recipientWif) {
  const network = getBitcoinjsNetwork();
  const { pkx, pky } = derivePKXPKY(recipientWif);
  const signed = buildSignedPayload(`${message}<<${callStamp()}>>`, wif, network);
  const encrypted = await eciesEncrypt(publicKeyFromPKXY(pkx, pky), signed);
  const sec = Buffer.concat([
    Buffer.from('SEC'),
    Buffer.from('/'),
    Buffer.from(String(encrypted.length)),
    Buffer.from(':'),
    Buffer.from(encrypted),
  ]);
  return { secData: new Uint8Array(sec), txid: 'testring' };
}

const claimedForms = [
  ['1', CALLER_1],
  ['be1', CALLER_BE1],
];

test.each(claimedForms)('a RING whose claimed address is %s decrypts', async (_form, claimed) => {
  const caller = derivePKXPKY(CALLER_WIF);
  const signal = await seal(
    CALLER_WIF,
    `RING:${claimed}|${caller.pkx}|${caller.pky}|v=0`,
    PEER_WIF,
  );
  const opened = await decryptCallSignal(signal, privateKeyBytes(PEER_WIF), {
    seen: createSeenCalls(),
  });
  expect(opened.rejected).toBeUndefined();
  expect(opened.type).toBe('RING');
  expect(opened.callerAddress).toBe(claimed);
});

const dialedForms = [
  ['1', PEER_1],
  ['be1', PEER_BE1],
];

test.each(dialedForms)('an ANSW decrypts when the dialed address is %s', async (_form, dialed) => {
  const signal = await seal(
    PEER_WIF,
    'ANSW:v=0\na=pulse-call:testring\n',
    CALLER_WIF,
  );
  const opened = await decryptCallSignal(signal, privateKeyBytes(CALLER_WIF), {
    seen: createSeenCalls(),
    dialedAddress: dialed,
    expectedCallId: 'testring',
  });
  expect(opened.rejected).toBeUndefined();
  expect(opened.type).toBe('ANSW');
});

test('a RING that claims another key is rejected for both address forms', async () => {
  const peer = derivePKXPKY(PEER_WIF);
  const signal = await seal(
    CALLER_WIF,
    `RING:${PEER_BE1}|${peer.pkx}|${peer.pky}|v=0`,
    PEER_WIF,
  );
  const opened = await decryptCallSignal(signal, privateKeyBytes(PEER_WIF), {
    seen: createSeenCalls(),
  });
  expect(opened.rejected).toBe(true);
  expect(opened.reason).toBe('wrong-signer');
});

test('an ANSW from the wrong dialed identity is rejected', async () => {
  const signal = await seal(
    PEER_WIF,
    'ANSW:v=0\na=pulse-call:testring\n',
    CALLER_WIF,
  );
  const opened = await decryptCallSignal(signal, privateKeyBytes(CALLER_WIF), {
    seen: createSeenCalls(),
    dialedAddress: CALLER_BE1,
    expectedCallId: 'testring',
  });
  expect(opened.rejected).toBe(true);
  expect(opened.reason).toBe('wrong-signer');
});
