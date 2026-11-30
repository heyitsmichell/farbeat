// Single source for public URLs (legal pages, invite links).
// TODO(release): SITE_URL is a placeholder. The domain must be real, with live /terms, /privacy and /i/<code> pages, before store submission.
export const SITE_URL = 'https://farbeat.app';
// TODO(release): SUPPORT_EMAIL is a placeholder. It must be a real, monitored inbox before store submission.
export const SUPPORT_EMAIL = 'hello@farbeat.app';
export const TERMS_URL = `${SITE_URL}/terms`;
export const PRIVACY_URL = `${SITE_URL}/privacy`;
export const inviteUrl = (code: string): string => `${SITE_URL}/i/${encodeURIComponent(code)}`;
// TODO(release): no in-app licences list exists yet. This placeholder page must list open-source licences before store submission.
export const LICENCES_URL = `${SITE_URL}/licences`;
