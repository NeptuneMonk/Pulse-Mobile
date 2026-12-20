global.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import useLeftScreenWarning from './useLeftScreenWarning';
import { LEFT_SCREEN_WARNING } from './callVisibility';

function Harness({ pc, callState }) {
  const pcRef = useRef(pc);
  pcRef.current = pc;
  const leftNote = useLeftScreenWarning({ callState, pcRef });
  return leftNote ? <p data-testid="left-screen-warning">{LEFT_SCREEN_WARNING}</p> : <p data-testid="call-live">live</p>;
}

function setHidden(hidden) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
}

function renderHarness(pc, callState) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const draw = (nextPc, nextState) => {
    act(() => {
      root.render(<Harness pc={nextPc} callState={nextState} />);
    });
  };
  draw(pc, callState);
  return {
    host,
    draw,
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

beforeEach(() => {
  setHidden(false);
});

test('returning to a live connected call clears the stale left-screen warning', () => {
  const pc = { connectionState: 'connected', iceConnectionState: 'completed' };
  const view = renderHarness(pc, 'connected');
  act(() => {
    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
  });
  act(() => {
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(view.host.querySelector('[data-testid="left-screen-warning"]')).toBeNull();
  expect(view.host.querySelector('[data-testid="call-live"]')).not.toBeNull();
  view.unmount();
});

test('returning to a disconnected call keeps the warning until the peer reconnects', () => {
  const pc = { connectionState: 'connected', iceConnectionState: 'connected' };
  const view = renderHarness(pc, 'connected');
  act(() => {
    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
  });
  pc.connectionState = 'disconnected';
  pc.iceConnectionState = 'disconnected';
  act(() => {
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(view.host.querySelector('[data-testid="left-screen-warning"]').textContent).toBe(LEFT_SCREEN_WARNING);

  pc.connectionState = 'connected';
  pc.iceConnectionState = 'completed';
  act(() => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(view.host.querySelector('[data-testid="left-screen-warning"]')).toBeNull();
  view.unmount();
});
