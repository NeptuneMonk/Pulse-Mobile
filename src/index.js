import React from 'react';
import ReactDOM from 'react-dom/client';
import { Buffer } from 'buffer';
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
