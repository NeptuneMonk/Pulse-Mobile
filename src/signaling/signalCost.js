/**
 * Same arithmetic as the insufficient-balance check in txBuilder.js:
 *   outputVBytes = outputCount * 34 + 10
 *   txSize = inputs * 148 + outputVBytes
 *   fee = max(txSize * feeRate, 300)
 *   need = dustTotal + fee + 546
 * Tax is skipped because RING/ANSW dust is 547/548, not 546.
 * One input and fee rate 3 are the selector's minimum, not a measured wallet.
 */

const DUST_RESERVE = 546;

export function estimateSignalNeed({
  payloadBytes,
  dustAmount,
  feeRate = 3,
  inputs = 1,
  extraAddresses = 2,
}) {
  const dataOutputs = Math.ceil(Math.max(0, payloadBytes) / 20);
  const targetOutputs = dataOutputs + extraAddresses;
  const dustTotal = dustAmount * targetOutputs;
  const outputCount = targetOutputs + 1;
  const outputVBytes = outputCount * 34 + 10;
  const txSize = inputs * 148 + outputVBytes;
  const fee = Math.max(txSize * feeRate, 300);
  return {
    dataOutputs,
    targetOutputs,
    dustTotal,
    fee,
    need: dustTotal + fee + DUST_RESERVE,
    feeRate,
    inputs,
  };
}

/**
 * Byte length of the SEC blob that encodePayloadToAddresses would split.
 * RING adds address|pkx|pky. Salt is the longest <<-99999>>. The signature
 * prefix is 95 bytes. AES-CBC adds a full padding block when the length is
 * already a multiple of 16.
 */
export function secPayloadBytes(compressedSdp, kind) {
  const body = String(compressedSdp || '');
  const message = kind === 'ANSW'
    ? `ANSW:${body}`
    : `RING:${'1'.repeat(34)}|${'a'.repeat(64)}|${'b'.repeat(64)}|${body}`;
  const salted = `${message}<<-99999>>`;
  const plain = 95 + salted.length;
  const padded = (Math.floor(plain / 16) + 1) * 16;
  const encrypted = 81 + padded;
  const digits = String(encrypted).length;
  return 5 + digits + encrypted;
}

export function estimateCallSats(compressedSdp, kind) {
  const dustAmount = kind === 'ANSW' ? 548 : 547;
  const payloadBytes = secPayloadBytes(compressedSdp, kind);
  return {
    payloadBytes,
    compressedSdpBytes: String(compressedSdp || '').length,
    ...estimateSignalNeed({ payloadBytes, dustAmount }),
  };
}
