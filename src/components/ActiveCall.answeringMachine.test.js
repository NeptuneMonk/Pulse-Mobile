global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ActiveCall from './ActiveCall';

jest.mock('../signaling/webrtcPhone', () => ({
  createMediaConnection: jest.fn(() => new Promise(() => {})),
  createOffer: jest.fn(),
  createAnswer: jest.fn(),
  applyAnswer: jest.fn(),
  broadcastRing: jest.fn(),
  broadcastAnswer: jest.fn(),
  createCallMonitor: jest.fn(() => ({ connect: jest.fn(), disconnect: jest.fn() })),
  decryptCallSignal: jest.fn(),
  cleanupCall: jest.fn(),
  closePeerConnection: jest.fn(),
  sdpHasVideo: jest.fn(() => false),
  ringFundingUtxosForAnswer: jest.fn(async () => []),
}));

jest.mock('../signaling/callGlare', () => ({
  abandonOutboundAttempt: jest.fn(),
}));

jest.mock('../phone/callTones', () => ({
  startDialingTone: jest.fn(),
  stopDialingTone: jest.fn(),
  playConnectedTone: jest.fn(),
  playHangupTone: jest.fn(),
  stopAllTones: jest.fn(),
}));

const CONTACT = { address: '1AdaExample', urn: 'Ada', name: 'Ada', image: null };

function renderCall(props = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <ActiveCall
        contact={CONTACT}
        wif="wif"
        userAddress="1User"
        userPKX="aa"
        userPKY="bb"
        network="main"
        privateKeyBytes={new Uint8Array(32)}
        onEnd={() => {}}
        isIncoming
        incomingSignal={{ txid: 'ring' }}
        callType="audio"
        answeringMachine={{
          greetingUrl: null,
          maxSeconds: 15,
          liveScreening: false,
          onRecorded: () => {},
        }}
        {...props}
      />,
    );
  });
  return {
    host,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

test('answering machine uses a distinct voicemail view instead of live-call controls', () => {
  const view = renderCall();
  expect(view.host.querySelector('[data-testid="answering-machine-view"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="answering-machine-badge"]').textContent).toBe('ANSWERING MACHINE');
  expect(view.host.querySelector('[data-testid="answering-machine-status"]').textContent).toMatch(/Connecting|Playing greeting|voicemail/i);
  expect(view.host.querySelector('[data-testid="call-mute-btn"]')).toBeNull();
  expect(view.host.querySelector('[data-testid="call-cam-btn"]')).toBeNull();
  expect(view.host.querySelector('[data-testid="call-hangup-btn"]').textContent).toMatch(/Stop/);
  expect(view.host.querySelector('[data-testid="answering-machine-screening"]').textContent).toBe('Live screening off');
  const remoteAudio = view.host.querySelector('audio');
  expect(remoteAudio).not.toBeNull();
  expect(remoteAudio.muted).toBe(true);
  view.unmount();
});

test('live screening on leaves remote audio unmuted on the voicemail screen', () => {
  const view = renderCall({
    answeringMachine: {
      greetingUrl: null,
      maxSeconds: 15,
      liveScreening: true,
      onRecorded: () => {},
    },
  });
  expect(view.host.querySelector('[data-testid="answering-machine-screening"]').textContent).toBe('Live screening on');
  expect(view.host.querySelector('[data-testid="answering-machine-screen-toggle"]')).not.toBeNull();
  const remoteAudio = view.host.querySelector('audio');
  expect(remoteAudio.muted).toBe(false);
  view.unmount();
});

test('a normal incoming call still shows live-call mute and camera controls', () => {
  const view = renderCall({ answeringMachine: null });
  expect(view.host.querySelector('[data-testid="answering-machine-view"]')).toBeNull();
  expect(view.host.querySelector('[data-testid="call-mute-btn"]')).not.toBeNull();
  expect(view.host.querySelector('[data-testid="call-controls"]')).not.toBeNull();
  view.unmount();
});
