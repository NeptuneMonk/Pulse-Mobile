import {
  decodePulseId,
  encodePulseId,
  formatPulseAddLink,
  formatPulseColonId,
  formatShortPulseId,
  parsePulseIdInput,
  parseShortPulseId,
  pulseIdFailure,
  pulseIdFailureMessage,
} from './pulseId';

const address = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const pkx = 'ab'.repeat(32);
const pky = 'cd'.repeat(32);

test('the Pulse ID card text round-trips', () => {
  const id = encodePulseId({ address, pkx, pky, name: 'Ada', includePublic: false });
  expect(id.startsWith('pulse://id?')).toBe(true);
  expect(decodePulseId(id)).toMatchObject({ address, pkx, pky, name: '' });
  expect(pulseIdFailure(id)).toBeNull();
});

test('a public card keeps the optional name on the same link', () => {
  const id = encodePulseId({ address, pkx, pky, name: 'Ada', includePublic: true });
  expect(decodePulseId(id).name).toBe('Ada');
});

test('accepts the link the card generates when a scanner adds a prefix or space', () => {
  const id = encodePulseId({ address, pkx, pky });
  expect(decodePulseId(`Pulse ID ${id}`)).toMatchObject({ address, pkx, pky });
  expect(decodePulseId(`  ${id}\n`)).toMatchObject({ address });
});

test('accepts the same link when the scheme casing differs', () => {
  const id = encodePulseId({ address, pkx, pky });
  const mixed = `PULSE://${id.slice('pulse://'.length)}`;
  expect(decodePulseId(mixed)).toMatchObject({ address, pkx, pky });
});

test('a bare address is recognized and is not a complete Pulse ID', () => {
  expect(decodePulseId(address)).toBeNull();
  expect(pulseIdFailure(address)).toBe('address-only');
  expect(pulseIdFailureMessage('address-only')).toMatch(/only an address/);
});

test('a pulse link that has the address and no public key says why', () => {
  expect(decodePulseId(`pulse://id?a=${address}`)).toBeNull();
  expect(pulseIdFailure(`pulse://id?a=${address}`)).toBe('address-only');
});

test('a pulse link with a bad public key says why', () => {
  expect(pulseIdFailure(`pulse://id?a=${address}&x=zzzz&y=${pky}`)).toBe('bad-key');
  expect(pulseIdFailureMessage('bad-key')).toMatch(/public key/);
});

test('other text is not a Pulse ID', () => {
  expect(decodePulseId('https://example.com/id')).toBeNull();
  expect(pulseIdFailure('https://example.com/not-a-pulse-id')).toBe('not-a-pulse-id');
  expect(pulseIdFailure('')).toBe('empty');
  expect(pulseIdFailureMessage('not-a-pulse-id')).toMatch(/not a Pulse ID/);
});

test('the JSON form still decodes', () => {
  const json = JSON.stringify({ a: address, x: pkx, y: pky, n: 'Ada' });
  expect(decodePulseId(json)).toMatchObject({ address, pkx, pky, name: 'Ada' });
});

test('a be1q Pulse ID is accepted and stored in lowercase', () => {
  const be1 = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';
  const id = encodePulseId({ address: be1.toUpperCase(), pkx, pky });
  expect(decodePulseId(id)).toMatchObject({ address: be1, pkx, pky });
  expect(pulseIdFailure(be1.toUpperCase())).toBe('address-only');
});

test('short Pulse ID helpers parse bare, pulse:, and add-link forms', () => {
  const be1 = 'be1q0xcqpzrky6eff2g52qdye53xkk9jxkvr6p27vz';
  expect(formatShortPulseId(be1.toUpperCase())).toBe(be1);
  expect(formatPulseColonId(address)).toBe(`pulse:${address}`);
  expect(formatPulseAddLink(be1)).toBe(`https://pulsemobile.app/#add=${be1}`);
  expect(parseShortPulseId(address)).toMatchObject({ address, kind: 'short', form: 'bare' });
  expect(parseShortPulseId(`pulse:${be1.toUpperCase()}`)).toMatchObject({ address: be1, form: 'pulse' });
  expect(parseShortPulseId(`https://pulsemobile.app/#add=${address}`)).toMatchObject({ address, form: 'url' });
  expect(decodePulseId(address)).toBeNull();
  expect(pulseIdFailure(address)).toBe('address-only');
});

test('parsePulseIdInput keeps legacy pulse://id and address|pubkey forms', () => {
  const id = encodePulseId({ address, pkx, pky, name: 'Ada', includePublic: true });
  expect(parsePulseIdInput(id)).toMatchObject({ address, pkx, pky, name: 'Ada', kind: 'legacy' });
  expect(parsePulseIdInput(`${address}|${pkx}|${pky}`)).toMatchObject({
    address, pkx, pky, kind: 'legacy-pipe',
  });
  expect(parsePulseIdInput(`${address}|02${'ab'.repeat(32)}`)).toMatchObject({
    address, pubkey: `02${'ab'.repeat(32)}`, kind: 'legacy-pipe',
  });
  expect(decodePulseId(id).address).toBe(address);
});
