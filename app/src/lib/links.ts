// Single source for public URLs (legal pages, invite links).
// Free Cloudflare address, live since 2026-12-25; the pages are in /site. Keep it running if the domain farbeat.app is bought later: invites already sent point here.
export const SITE_URL = 'https://farbeat.farbeat-app.workers.dev';
// The real, read support inbox (2026-12-24).
export const SUPPORT_EMAIL = 'farbeat.app@gmail.com';
export const TERMS_URL = `${SITE_URL}/terms`;
export const PRIVACY_URL = `${SITE_URL}/privacy`;
export const inviteUrl = (code: string): string => `${SITE_URL}/i/${encodeURIComponent(code)}`;
