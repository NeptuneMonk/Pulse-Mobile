import { useEffect, useRef, useState } from 'react';
import { nextLeftScreenWarning, pageIsVisible } from './callVisibility';

export default function useLeftScreenWarning({ callState, pcRef }) {
  const [leftNote, setLeftNote] = useState(false);
  const hiddenDuringCallRef = useRef(false);
  const leftNoteRef = useRef(false);
  const callStateRef = useRef(callState);
  callStateRef.current = callState;
  leftNoteRef.current = leftNote;

  useEffect(() => {
    const sync = () => {
      const pc = pcRef?.current;
      const next = nextLeftScreenWarning({
        pageVisible: pageIsVisible(),
        hiddenDuringCall: hiddenDuringCallRef.current,
        callState: callStateRef.current,
        connectionState: pc?.connectionState,
        iceConnectionState: pc?.iceConnectionState,
        currentlyShowing: leftNoteRef.current,
      });
      hiddenDuringCallRef.current = next.hiddenDuringCall;
      if (next.showWarning !== leftNoteRef.current) {
        leftNoteRef.current = next.showWarning;
        setLeftNote(next.showWarning);
      }
    };

    const onVisible = () => {
      if (pageIsVisible()) sync();
    };

    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onVisible);
    const interval = setInterval(sync, 1000);
    sync();
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onVisible);
      clearInterval(interval);
    };
  }, [pcRef]);

  useEffect(() => {
    const pc = pcRef?.current;
    const next = nextLeftScreenWarning({
      pageVisible: pageIsVisible(),
      hiddenDuringCall: hiddenDuringCallRef.current,
      callState,
      connectionState: pc?.connectionState,
      iceConnectionState: pc?.iceConnectionState,
      currentlyShowing: leftNoteRef.current,
    });
    hiddenDuringCallRef.current = next.hiddenDuringCall;
    if (next.showWarning !== leftNoteRef.current) {
      leftNoteRef.current = next.showWarning;
      setLeftNote(next.showWarning);
    }
  }, [callState, pcRef]);

  return leftNote;
}
