import React, { useEffect } from 'react';
import { Toaster } from 'sonner';
import PulseApp from './pages/PulseApp';
import { syncRelayMode } from './config/ice';

export default function App() {
  useEffect(() => {
    syncRelayMode(window.location.search, window.localStorage);
  }, []);
  return (
    <>
      <PulseApp />
      <Toaster theme="dark" position="bottom-center" />
    </>
  );
}
