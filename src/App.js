import React, { useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import PulseApp from './pages/PulseApp';
import LandingPage from './pages/LandingPage';
import { syncRelayMode } from './config/ice';
import { readEntryView } from './routing/entryView';

export default function App() {
  const [showApp, setShowApp] = useState(() => readEntryView().showApp);

  useEffect(() => {
    syncRelayMode(window.location.search, window.localStorage);
  }, []);

  useEffect(() => {
    const sync = () => setShowApp(readEntryView().showApp);
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  const openApp = () => {
    if (window.location.hash !== '#app') {
      window.location.hash = 'app';
    }
    setShowApp(true);
  };

  return (
    <>
      {showApp ? <PulseApp /> : <LandingPage onOpenApp={openApp} />}
      <Toaster theme="dark" position="top-center" />
    </>
  );
}
