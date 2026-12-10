/**
 * What a shared position says: the card designs on offer, the words on each
 * card and the text that goes with the post. Pure, so the copy is tested;
 * lib/positionShareCards.js draws it.
 *
 * Cards show units, never dollars, and the member's own price when they set
 * one. Every card carries the member's handle and referral link.
 */
import { FREEZE_MS, priceOf } from './myFlow.js';
import { refLink } from './myFlowShareCard.js';
import { proofLines } from './shareProof.js';

export const FORMATS = [
  { id: 'post', label: 'Post 16:9', w: 1200, h: 675 },
  { id: 'square', label: 'Square 4:5', w: 1080, h: 1350 },
  { id: 'story', label: 'Story 9:16', w: 1080, h: 1920 },
];

const STYLES = {
  ticket: { id: 'ticket', label: 'Sharp alert', gradedLabel: 'Receipt', blurb: 'The pick with the sharps\u2019 record, the money and the Pinnacle tape.', gradedBlurb: 'The pick and its proof, graded at the final.' },
  tape: { id: 'tape', label: 'Line move', blurb: 'Pinnacle\u2019s odds and limits since the open.', gradedBlurb: 'Where you got it against where it closed.' },
  sharps: { id: 'sharps', label: 'The sharps', blurb: 'Who is on it: the money, the split, the record.', gradedBlurb: 'The sharps you rode with, and how it ended.' },
  record: { id: 'record', label: 'Our record', blurb: 'Sharp Flow\u2019s record on plays like this one.' },
  slip: { id: 'slip', label: 'Slip', blurb: 'A betting slip, time-stamped to the second.', gradedBlurb: 'The slip, stamped with the result.' },
  front: { id: 'front', label: 'Front page', blurb: 'One headline in plain English.', gradedBlurb: 'The result as a headline.' },
  poll: { id: 'poll', label: 'Tail or fade?', blurb: 'Asks your followers to pick a side.' },
  countdown: { id: 'countdown', label: 'Countdown', blurb: 'Time left to get in, as a ring.' },
  scoreboard: { id: 'scoreboard', label: 'Scoreboard', blurb: 'This result and your record when you ' },
};

/** Designs for a position: five before the final, four after. */
export function stylesFor(model) {
  const p = model.proof || {};
  const has = { tape: !!p.tapeFrom, sharps: !!(p.money || p.record), record: !!(p.level || p.cell) };
  const ids = (model.graded
    ? ['ticket', 'tape', 'sharps', 'slip', 'front', 'scoreboard']
    : ['ticket', 'tape', 'sharps', 'record', 'slip', 'front', 'poll', 'countdown'])
    .filter((id) => has[id] !== false);
  return ids.map((id) => {
    const s = STYLES[id];
    const label = model.graded && s.gradedLabel ? s.gradedLabel : s.label;
    let blurb = model.graded && s.gradedBlurb ? s.gradedBlurb : s.blurb;
    if (id === 'scoreboard') blurb += model.tail ? 'tail.' : 'fade.';
    return { id, label, blurb };
  });
}

const MARKET = { ml: 'MONEYLINE', spread: 'SPREAD', total: 'TOTAL' };

export const fmtOddsText = (o) => {
  const n = Number(o);
  if (!Number.isFinite(n) || n === 0) return '';
  return n > 0 ? `+${n}` : `\u2212${Math.abs(n)}`;
};
export const fmtUnitsText = (u, sign = false) => {
  const n = Math.round((Number(u) || 0) * 100) / 100;
  const s = `${Math.abs(n)}u`;
  if (!sign) return s;
  return n > 0 ? `+${s}` : n < 0 ? `\u2212${s}` : s;
};

function etClock(ms, seconds = false) {
  if (!Number.isFinite(ms)) return null;
  return `${new Date(ms).toLocaleTimeString('en-US', {
    timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}),
  })} ET`;
}

function etDay(ms) {
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
}

/** The other team, for "vs …" under the selection. */
function opponent(p) {
  const sel = String(p.selection || p.team || '').toLowerCase();
  const away = p.away || '';
  const home = p.home || '';
  if (!away || !home) return null;
  if (p.marketType === 'total') return `${away} @ ${home}`;
  if (sel.startsWith(away.toLowerCase())) return `vs ${home}`;
  if (sel.startsWith(home.toLowerCase())) return `vs ${away}`;
  return `${away} @ ${home}`;
}

/** The member's record for one stance, oldest first, for the scoreboard. */
export function stanceRecord(graded, stance) {
  const list = (graded || [])
    .filter((p) => p.stance === stance && p.outcome)
    .sort((a, b) => (a.commenceMs || a.createdAt || 0) - (b.commenceMs || b.createdAt || 0));
  let w = 0, l = 0, pu = 0, units = 0;
  for (const p of list) {
    if (p.outcome === 'WIN') w++;
    else if (p.outcome === 'LOSS') l++;
    else pu++;
    units += Number(p.profit) || 0;
  }
  return {
    w, l, pu,
    record: `${w}-${l}${pu ? `-${pu}` : ''}`,
    units: Math.round(units * 100) / 100,
    last: list.slice(-20).map((p) => p.outcome),
    lastIds: list.slice(-20).map((p) => p.id || null),
  };
}

/**
 * Everything a card needs, from a position (graded or not).
 *   handle   the member's public handle
 *   graded   the member's graded positions, for the scoreboard
 *   score    { away, home } final score when the docs have it
 */
export function shareModel(pos, { handle = null, graded = [], score = null, now = Date.now() } = {}) {
  const tail = pos.stance === 'tail';
  const isGraded = !!pos.graded && !!pos.outcome;
  const odds = priceOf(pos);
  const lockMs = Number.isFinite(pos.commenceMs) ? pos.commenceMs - FREEZE_MS : null;
  const started = Number.isFinite(pos.commenceMs) && now >= pos.commenceMs;
  const locked = Number.isFinite(lockMs) && now >= lockMs;
  const sharpsWith = (pos.sharpsWith || []).length;
  const sharpsAgainst = (pos.sharpsAgainst || []).length;
  const id = String(pos.id || '').replace(/[^A-Za-z0-9]/g, '').slice(-6).toUpperCase() || 'SLIP';
  const at = handle ? `@${handle}` : 'I';

  const market = MARKET[pos.marketType] || 'MONEYLINE';
  let when;
  if (isGraded) when = 'FINAL';
  else if (started) when = 'IN PLAY';
  else if (locked) when = `STARTS ${etClock(pos.commenceMs)}`;
  else if (lockMs) when = `LOCKS ${etClock(lockMs)}`;
  else when = '';

  const levelWord = pos.level ? `${pos.level.toLowerCase()} play` : 'play';
  const subject = pos.team || pos.selection;

  let headline;
  let sentence;
  let kicker;
  let tone = tail ? 'tail' : 'fade';
  if (!isGraded) {
    kicker = tail ? 'MY TAIL' : 'MY FADE';
    headline = tail
      ? `${at} ${handle ? 'is' : 'am'} tailing Sharp Flow's ${levelWord} on ${subject}.`
      : `${at} ${handle ? 'is' : 'am'} fading Sharp Flow on ${subject}.`;
    sentence = tail ? `Tailing Sharp Flow's ${levelWord}.` : 'Fading Sharp Flow on this one.';
  } else {
    const o = pos.outcome;
    tone = o === 'WIN' ? 'win' : o === 'LOSS' ? 'loss' : 'push';
    kicker = o === 'WIN' ? 'CASHED' : o === 'LOSS' ? 'GRADED' : 'PUSH';
    const verb = tail ? 'tailed' : 'faded';
    const won = fmtUnitsText(pos.profit).replace('u', ' units');
    if (o === 'WIN') {
      headline = tail
        ? `${at} tailed Sharp Flow on ${subject} and cashed ${won}.`
        : `${at} faded Sharp Flow on ${subject} and won ${won}.`;
      sentence = tail ? 'Tailed Sharp Flow. Cashed.' : 'Faded Sharp Flow. Cashed.';
    } else if (o === 'LOSS') {
      headline = tail
        ? `${at} tailed Sharp Flow on ${subject}. Not this time.`
        : `${at} faded Sharp Flow on ${subject}. Sharp Flow won this one.`;
      sentence = tail ? 'Tailed Sharp Flow. Lost this one.' : 'Faded Sharp Flow. Sharp Flow got this one.';
    } else {
      headline = `${at} ${verb} Sharp Flow on ${subject}. Push, stake back.`;
      sentence = 'Push. Stake back.';
    }
  }

  const proofText = !tail
    ? (sharpsAgainst ? `${sharpsAgainst} proven sharp${sharpsAgainst === 1 ? '' : 's'} on the other side` : 'Against the Sharp Flow play')
    : sharpsWith ? `${sharpsWith} proven sharp${sharpsWith === 1 ? '' : 's'} on the same side`
      : sharpsAgainst ? 'No proven sharp with it' : 'Unopposed by proven sharps';

  const scoreLine = score && Number.isFinite(score.away) && Number.isFinite(score.home) && pos.away && pos.home
    ? `${pos.away} ${score.away} \u00b7 ${pos.home} ${score.home}` : null;

  const proof = proofLines(pos.proof, { stance: pos.stance, myOdds: odds });
  const lead = proofLead(proof, tail);
  if (!isGraded && lead) sentence = lead;

  return {
    id,
    tail,
    proof,
    tape: pos.proof?.tape || null,
    stance: pos.stance,
    tone,
    graded: isGraded,
    outcome: isGraded ? pos.outcome : null,
    handle,
    link: refLink(handle),
    sport: pos.sport || '',
    market,
    when,
    meta: [pos.sport, market, when].filter(Boolean).join(' \u00b7 '),
    selection: pos.selection || pos.team || '',
    opponent: opponent(pos),
    game: [pos.away, pos.home].filter(Boolean).join(' @ '),
    odds,
    oddsText: fmtOddsText(odds),
    ownPrice: Number.isFinite(pos.myOdds),
    units: pos.units,
    unitsText: fmtUnitsText(pos.units),
    toWin: pos.toWin ?? null,
    toWinText: Number.isFinite(pos.toWin) ? fmtUnitsText(pos.toWin, true) : null,
    profit: isGraded ? pos.profit : null,
    profitText: isGraded ? fmtUnitsText(pos.profit, true) : null,
    level: pos.level || null,
    ourUnits: pos.ourUnits || 0,
    sharpsWith,
    sharpsAgainst,
    proofText,
    stanceWord: tail ? 'With Sharp Flow' : 'Against Sharp Flow',
    tappedAt: pos.createdAt || null,
    tappedClock: etClock(pos.createdAt, true),
    tappedShort: etClock(pos.createdAt),
    lockMs,
    commenceMs: pos.commenceMs ?? null,
    lockClock: etClock(lockMs),
    startClock: etClock(pos.commenceMs),
    dayLabel: etDay(pos.commenceMs || pos.createdAt || now),
    scoreLine,
    headline,
    sentence,
    kicker,
    record: stanceRecord(graded, pos.stance),
    posId: pos.id || null,
    now,
  };
}

/**
 * The single strongest fact about the play, as a sentence. Null when the
 * play has no proof saved.
 */
export function proofLead(p, tail = true) {
  if (!p) return null;
  if (tail) {
    if (p.size && p.sharpWord) return `${p.sharpWord === 'A sharp' ? 'A sharp' : 'The top sharp'} bet ${p.size} their usual size.`;
    if (p.money && p.unopposed) return `${p.money} of sharp money, nothing sharp against it.`;
    if (p.money && p.moneyPct) return `${p.money} of sharp money, ${p.moneyPct} of it on this side.`;
    if (p.tapeMoved && p.limitUp) return `Pinnacle moved ${p.tapeFrom} to ${p.tapeTo} and raised the limit.`;
    if (p.level) return `Sharp Flow's ${p.level.name.toLowerCase()} plays: ${p.level.rec}, ${p.level.units} in ${p.recDays} days.`;
    return null;
  }
  if (p.money) return `Fading ${p.money} of sharp money.`;
  if (p.tapeMoved) return `Fading the move from ${p.tapeFrom} to ${p.tapeTo}.`;
  return null;
}

/** Time left to get in: until lock, then until the start. */
export function countdown(m) {
  const target = Number.isFinite(m.lockMs) && m.now < m.lockMs ? m.lockMs : m.commenceMs;
  const label = target === m.lockMs ? 'UNTIL LOCK' : 'UNTIL START';
  if (!Number.isFinite(target) || m.now >= target) return { text: 'LIVE', label: 'GAME ON', frac: 0 };
  const mins = Math.ceil((target - m.now) / 60000);
  const h = Math.floor(mins / 60);
  const mm = mins % 60;
  const text = h ? `${h}:${String(mm).padStart(2, '0')}` : `${mm}m`;
  const left = target - m.now;
  const span = [3600000, 3 * 3600000, 6 * 3600000, 12 * 3600000].find((x) => left <= x) || 24 * 3600000;
  return { text, label, frac: Math.min(1, left / span) };
}

/** The words that go with the image. The image carries the numbers. */
export function shareText(style, m) {
  const pick = `${m.selection}${m.oddsText ? ` ${m.oddsText}` : ''}`;
  let t;
  if (style === 'poll' && !m.graded) {
    t = `${pick}. Sharp Flow's ${m.level ? `${m.level.toLowerCase()} play` : 'play'}${m.lockClock ? `, locks ${m.lockClock}` : ''}. I took my side. Tail or fade?`;
  } else if (style === 'scoreboard' && m.graded) {
    t = `${m.tail ? 'Tailing' : 'Fading'} Sharp Flow, I'm ${m.record.record}, ${fmtUnitsText(m.record.units, true)}.`;
  } else if (!m.graded) {
    t = m.tail ? `Tailing Sharp Flow: ${pick}, ${m.unitsText}.` : `Fading Sharp Flow: ${pick}, ${m.unitsText}.`;
    const p = m.proof;
    if (p && style === 'tape' && p.tapeFrom) t += ` Pinnacle ${p.tapeFrom} to ${p.tapeTo}${p.limitTo ? `, limit ${p.limitTo}` : ''}.`;
    else if (p && (style === 'sharps' || style === 'ticket') && p.record) t += ` Sharps on it: ${p.record}${p.money ? `, ${p.money} in` : ''}.`;
    else if (p && style === 'record' && p.level) t += ` Our ${p.level.name.toLowerCase()} plays: ${p.level.rec}, ${p.level.units} in ${p.recDays} days.`;
    if (m.lockClock && style === 'countdown') t += ` Locks ${m.lockClock}.`;
  } else if (m.outcome === 'WIN') {
    t = m.tail ? `Tailed Sharp Flow on ${pick}. Cashed ${m.profitText}.` : `Faded Sharp Flow on ${pick} and won ${m.profitText}.`;
    if (style === 'tape' && m.proof?.beatClose) t += ` Closed ${m.proof.beatClose}.`;
  } else if (m.outcome === 'LOSS') {
    t = m.tail ? `Tailed Sharp Flow on ${pick}. Lost ${m.unitsText}. On to the next.` : `Faded Sharp Flow on ${pick}. Sharp Flow won this one.`;
  } else {
    t = `${m.tail ? 'Tailed' : 'Faded'} Sharp Flow on ${pick}. Push.`;
  }
  return `${t} ${m.link}`;
}

export const xIntentUrl = (text) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
