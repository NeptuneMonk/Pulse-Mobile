import React from 'react';
import ReactDOM from 'react-dom/client';
import { Buffer } from 'buffer';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import './index.css';
import App from './App';
import { appTitle, APP_DESCRIPTION, APP_THEME_COLOR } from './config/brand';

document.title = appTitle();
const description = document.querySelector('meta[name="description"]');
if (description) description.setAttribute('content', APP_DESCRIPTION);
const theme = document.querySelector('meta[name="theme-color"]');
if (theme) theme.setAttribute('content', APP_THEME_COLOR);

if (!window.Buffer) window.Buffer = Buffer;

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
