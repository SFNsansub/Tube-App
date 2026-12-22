// Not a general browser: only YouTube, plus the Google pages it needs for consent and sign-in.
export function isAllowed(url) {
  if (url === 'about:blank') return true;
  const m = /^https:\/\/([^/?#:@]+)(?::\d+)?(?:[/?#]|$)/i.exec(url || '');
  if (!m) return false;
  const host = m[1].toLowerCase();
  return host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be' ||
    host === 'consent.google.com' || host === 'consent.youtube.com' ||
    host === 'accounts.google.com';
}
