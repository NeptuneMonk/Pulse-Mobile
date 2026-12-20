/**
 * Product name and copy live here.
 *
 * The product name is Pulse Mobile. If it changes again, edit:
 *   1. This file
 *   2. package.json  "name", "productName", "description", "homepage"
 *   3. public/manifest.json  "name", "short_name", "description"
 *
 * In-app labels and the document title read this module.
 * The static index.html title is replaced on startup from appTitle().
 */

export const APP_NAME = 'Pulse Mobile';
export const APP_SHORT_NAME = 'Pulse';
export const APP_TAGLINE = 'Encrypted Calls. On-Chain Signals.';
export const APP_DESCRIPTION = 'A private, peer-to-peer phone for the decentralized world. Call setup travels over the Elektron blockchain, then connects directly with secure WebRTC.';
export const APP_ID_SCHEME = 'pulse';
export const APP_THEME_COLOR = '#0B0B14';
export const APP_BACKGROUND = '#0B0B14';
export const APP_LIVE = '#18F288';
export const APP_VIOLET = '#6A00FF';
export const APP_MAGENTA = '#FF3DBD';
export const APP_CYAN = '#00E5FF';
export const GITHUB_URL = 'https://github.com/NeptuneMonk/Pulse-Mobile';
export const PAGES_URL = 'https://neptunemonk.github.io/Pulse-Mobile/';
/** GitHub Pages project path for NeptuneMonk/Pulse-Mobile. Case-sensitive. */
export const PAGES_BASE_PATH = '/Pulse-Mobile';

export function appTitle() {
  return `${APP_NAME} — ${APP_TAGLINE}`;
}
