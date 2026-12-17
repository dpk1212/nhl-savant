/**
 * Sharp Ladder invite links: sharpflowhq.com/?invite=CODE.
 * (Not ?ref=, which My Flow share links already use for a handle.)
 *
 * Pure helpers: reading the code from the address, and keeping it in the
 * browser until the visitor signs in. No database, no network.
 * The code letters are a copy of functions/src/sharpLadder.js;
 * tests/testSharpLadderCard.mjs fails if the two ever differ.
 */

export const INVITE_KEY = 'sf_ladder_invite';
export const INVITE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_LENGTH = 8;
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_TRIES = 5;

export function isInviteCode(code) {
  return typeof code === 'string' && code.length === INVITE_LENGTH && [...code].every((ch) => INVITE_LETTERS.includes(ch));
}

/** The invite code in an address's query string, or null. */
export function inviteCodeFrom(search) {
  let raw = null;
  try { raw = new URLSearchParams(String(search || '')).get('invite'); } catch { return null; }
  if (!raw) return null;
  const code = raw.trim().toUpperCase();
  return isInviteCode(code) ? code : null;
}

/** The invite held in this browser: { code, at, tries }, or null when there is none worth using. */
export function readInvite(storage, now) {
  try {
    const held = JSON.parse(storage.getItem(INVITE_KEY) || 'null');
    if (!held || !isInviteCode(held.code) || !Number.isFinite(held.at)) return null;
    if (now - held.at > KEEP_MS || now < held.at) return null;
    if (!(Number.isInteger(held.tries) && held.tries >= 0 && held.tries < MAX_TRIES)) return null;
    return { code: held.code, at: held.at, tries: held.tries };
  } catch {
    return null;
  }
}

/** Keep an invite. The first link a visitor used wins. Returns the code now held. */
export function rememberInvite(storage, code, now) {
  if (!isInviteCode(code)) return null;
  const held = readInvite(storage, now);
  if (held) return held.code;
  try {
    storage.setItem(INVITE_KEY, JSON.stringify({ code, at: now, tries: 0 }));
    return code;
  } catch {
    return null;
  }
}

/** Count one attempt to hand the invite in, so a broken one stops being sent. */
export function noteInviteTry(storage, now) {
  const held = readInvite(storage, now);
  if (!held) return;
  try { storage.setItem(INVITE_KEY, JSON.stringify({ ...held, tries: held.tries + 1 })); } catch { /* nothing to do */ }
}

export function forgetInvite(storage) {
  try { storage.removeItem(INVITE_KEY); } catch { /* nothing to do */ }
}

/** The link a member shares. */
export function inviteLink(origin, code) {
  return `${String(origin || '').replace(/\/+$/, '')}/?invite=${code}`;
}

/** Is the server's answer final? Anything but "not open yet" or a failure is. */
export function inviteAnswerIsFinal(answer) {
  if (!answer || typeof answer !== 'object') return false;
  if (answer.ok === true) return true;
  return typeof answer.reason === 'string' && answer.reason !== 'closed' && answer.reason !== 'error';
}
