// Single source for public URLs (legal pages, invite links).
// TODO(release): SITE_URL is a placeholder. The domain must be real, with live /terms, /privacy and /i/<code> pages, before store submission.
export const SITE_URL = 'https://farbeat.app';
// The real, read support inbox (2026-12-24).
export const SUPPORT_EMAIL = 'farbeat.app@gmail.com';
export const TERMS_URL = `${SITE_URL}/terms`;
export const PRIVACY_URL = `${SITE_URL}/privacy`;
export const inviteUrl = (code: string): string => `${SITE_URL}/i/${encodeURIComponent(code)}`;
