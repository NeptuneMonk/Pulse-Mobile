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
export const APP_TAGLINE = 'Elektron-Mempool Signaled Voice & Video';
export const APP_DESCRIPTION = 'Encrypted peer-to-peer voice and video. Call setup is signaled through the Elektron mempool.';
export const APP_ID_SCHEME = 'pulse';
export const APP_THEME_COLOR = '#070b07';
export const APP_BACKGROUND = '#070b07';
/** GitHub Pages project path for NeptuneMonk/Pulse-Mobile. Case-sensitive. */
export const PAGES_BASE_PATH = '/Pulse-Mobile';

export function appTitle() {
  return `${APP_NAME} — ${APP_TAGLINE}`;
}
