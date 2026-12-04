import React from 'react';
import { Toaster } from 'sonner';
import PulseApp from './pages/PulseApp';

export default function App() {
  return (
    <>
      <PulseApp />
      <Toaster theme="dark" position="bottom-center" />
    </>
  );
}
