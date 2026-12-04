/**
 * The site's addresses, for server-side code that sends a member back to it.
 *
 * sharpflowhq.com is the site. nhlsavant.com still serves the same build
 * and forwards browsers to it, so a checkout started there just before the
 * move may still return there.
 *
 * safeReturnUrl: Stripe sends the member to whatever return address the
 * session was created with. The address comes from the browser, so only our
 * own addresses are accepted; anything else gets the fallback.
 */
const SITE_ORIGIN = 'https://sharpflowhq.com';

const SITE_HOSTS = new Set([
  'sharpflowhq.com',
  'www.sharpflowhq.com',
  'nhlsavant.com',
  'www.nhlsavant.com',
]);

/** Local development only. Never reachable from someone else's link. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

function safeReturnUrl(candidate, fallback) {
  if (typeof candidate !== 'string' || !candidate || candidate.length > 2000) return fallback;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    return fallback;
  }
  if (url.username || url.password) return fallback;
  if (url.protocol === 'https:' && SITE_HOSTS.has(url.hostname) && !url.port) return url.toString();
  if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return url.toString();
  return fallback;
}

module.exports = { SITE_ORIGIN, SITE_HOSTS, safeReturnUrl };
