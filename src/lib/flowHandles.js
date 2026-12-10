/**
 * Public names on the Beat the Sharps board: 3 to 20 lowercase letters,
 * numbers, dashes or underscores, unique (claimed in flow_handles/{name}),
 * never posing as Sharp Flow or staff, and never offensive. The same
 * checks run here, in firestore.rules, and in the hourly board build.
 */

export const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{2,19}$/;

/** Anything containing these (dashes and underscores ignored) reads as Sharp Flow or its staff. */
export const RESERVED = ['sharpflow', 'nhlsavant', 'savant', 'admin', 'official', 'support', 'staff', 'moderator'];

/** The owner's account may hold a reserved name. */
export const OWNER_UID = 'TJs6JFr8JxXRzCsMmNMC8MIOtYw2';

/**
 * Offensive words, matched as substrings after folding look-alike digits.
 * Kept short and severe on purpose: false positives on ordinary names
 * cost more than an occasional miss the owner can rename.
 */
export const BLOCKED = [
  'fuck', 'shit', 'cunt', 'bitch', 'nigg', 'nigga', 'fag', 'faggot', 'retard', 'rape', 'whore', 'slut',
  'dick', 'cock', 'pussy', 'penis', 'vagina', 'porn', 'nazi', 'hitler', 'kike', 'spic', 'chink', 'tranny', 'kkk',
];

const fold = (s) => s.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't').replace(/[_-]/g, '');

/** Lowercased, spaces to dashes. */
export function normalizeHandle(text) {
  return String(text || '').trim().toLowerCase().replace(/\s+/g, '-');
}

/** null when the name can be claimed, else why not. */
export function handleProblem(text, { uid = null } = {}) {
  const h = normalizeHandle(text);
  if (!HANDLE_RE.test(h)) return 'format';
  const flat = h.replace(/[_-]/g, '');
  if (uid !== OWNER_UID && RESERVED.some((r) => flat.includes(r))) return 'reserved';
  const folded = fold(h);
  if (BLOCKED.some((w) => folded.includes(w))) return 'blocked';
  return null;
}

export const HANDLE_MESSAGES = {
  format: '3 to 20 letters, numbers, dashes or underscores.',
  reserved: 'That name is reserved.',
  blocked: 'Pick a different name.',
  taken: 'That name is taken.',
};
