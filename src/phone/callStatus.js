/**
 * Phone-language labels for the call screen.
 * The raw error stays in the debug log. This mapper only recognizes two
 * prefixes and otherwise uses the hang-up reason. It must not echo a WIF
 * or a UTXO list.
 */

export function callStatusCopy({ callState, connected, reason, message, iceNote }) {
  if (connected && callState !== 'ended') {
    return { title: 'Connected', detail: '' };
  }
  if (callState === 'ended') return endedCopy(reason, message, iceNote);
  switch (callState) {
    case 'permission':
      return { title: 'Calling', detail: 'Waiting for the microphone.' };
    case 'initiating':
      return { title: 'Calling', detail: 'Getting the microphone ready.' };
    case 'broadcasting':
      return { title: 'Calling', detail: 'Placing the call.' };
    case 'waiting':
      return { title: 'Ringing', detail: 'Waiting for an answer.' };
    case 'answering':
      return { title: 'Connecting', detail: 'Answering.' };
    case 'connecting':
      return { title: 'Connecting', detail: 'Connecting.' };
    default:
      return { title: 'Calling', detail: '' };
  }
}

function endedCopy(reason, message, iceNote) {
  if (iceNote) return { title: 'Failed', detail: iceNote };
  const msg = String(message || '');
  if (msg.startsWith('Insufficient balance') || msg.startsWith('No UTXOs available')) {
    return {
      title: 'Failed',
      detail: 'Not enough credit to place this call. Open Settings, then Advanced, and add credit to this phone.',
    };
  }
  if (msg.startsWith('Wallet lookup failed')) {
    return {
      title: 'Failed',
      detail: 'Could not check credit for this call. Check the connection and try again.',
    };
  }
  if (reason === 'no-answer') return { title: 'Ended', detail: 'No answer.' };
  if (reason === 'user' || reason === 'dismissed' || reason === 'remote-hangup' || reason === 'remote-disconnected') {
    return { title: 'Ended', detail: 'Call ended.' };
  }
  return { title: 'Failed', detail: 'The call did not connect.' };
}
