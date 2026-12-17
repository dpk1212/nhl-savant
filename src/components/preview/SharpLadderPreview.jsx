/**
 * The Sharp Ladder card in every state, with made-up members
 * (#/locked-card-states?view=ladder, add &only=3 or &only=7,8 to pick states),
 * and every Sharp Ladder moment (add &moment=1 ... &moment=9).
 * Local preview only: nothing here is read from or written to the database,
 * and the page is left out of the published site.
 *
 * Every sample is a record shaped like the server's, passed through the same
 * ladderCardView the account page uses, so what shows here is what the real
 * logic decides, including the samples that must show nothing.
 */
import { SharpLadderCardView } from '../SharpLadderCard.jsx';
import { LADDER_PLANS, LADDER_TIERS, floorAt, ladderCardView, monthlyStep, priceAt } from '../../lib/sharpLadderCard.js';
import { LadderMomentView } from '../LadderMoments.jsx';
import { ladderMoments, ladderSnapshot } from '../../lib/ladderMoments.js';

/** A record like the server writes for a member `position` payments in. */
function sample(plan, position, extra = {}) {
  const p = LADDER_PLANS[plan];
  const floor = floorAt(plan);
  const pos = Math.min(floor, position);
  const step = monthlyStep(plan, pos);
  const next = LADDER_TIERS.find((t) => t.from > step) || null;
  let nextTier = null;
  if (next) {
    let at = pos;
    while (at < floor && monthlyStep(plan, at) < next.from) at += 1;
    nextTier = { name: next.name, payments: at - pos };
  }
  let tier = null;
  for (const t of LADDER_TIERS) if (step >= t.from) tier = t.name;
  let saved = 0;
  for (let bill = 1; bill <= position; bill += 1) saved += p.list - priceAt(plan, bill);
  return {
    v: 1, mode: 'on', plan, eligible: true, reason: null,
    payments: position, tenure: position, lead: 0, position: pos, tier,
    atFloor: pos >= floor, club: false,
    listCents: p.list, nextBillCents: priceAt(plan, pos + 1), thenCents: priceAt(plan, pos + 2),
    savedCents: saved, unreadable: 0, nextTier, priceSet: true,
    ...extra,
  };
}

const off = (plan, reason) => ({
  v: 1, mode: 'on', plan, eligible: false, reason, payments: 0, tenure: 0, lead: 0, position: 0, tier: null,
  atFloor: false, club: false, listCents: plan === 'year' ? 15000 : LADDER_PLANS[plan].list, nextBillCents: null, thenCents: null,
  savedCents: 0, unreadable: 0, nextTier: null, priceSet: true,
});

const FRIENDS = (counted, waiting) => ({ refCode: 'K7WQ4MHP', friendsCounted: counted, friendsWaiting: waiting });

const SAMPLES = [
  ['In the free trial, or before the first regular-price payment', sample('month', 0)],
  ['Monthly, 1 payment made', sample('month', 1)],
  ['Monthly, 5 payments made', sample('month', 5)],
  ['Monthly, 12 payments made', sample('month', 12)],
  ['Monthly, 30 payments made (bottom of the ladder)', sample('month', 30)],
  ['Weekly, 9 payments made', sample('week', 9)],
  ['Yearly member', off('year', 'yearly')],
  ['Member on another discount', off('month', 'coupon')],
  ['MUST SHOW NOTHING: the program is not switched on for this member', sample('month', 5, { mode: 'shadow' })],
  ['MUST SHOW NOTHING: Stripe does not hold the lower price yet', sample('month', 5, { priceSet: false })],
  ['MUST SHOW NOTHING: a bill in the history could not be read', sample('month', 5, { unreadable: 1 })],
  // Friends switched on (the record carries an invite code).
  ['Friends: monthly, 1 payment, no friends yet', sample('month', 1, FRIENDS(0, 0))],
  ['Friends: monthly, 4 payments, 1 friend counted and 1 in the wait', sample('month', 7, { ...FRIENDS(1, 1), payments: 4, tenure: 4, lead: 3, savedCents: 1331 })],
  ['Friends: monthly, 2 payments, all 4 friends counted', sample('month', 14, { ...FRIENDS(4, 0), payments: 2, tenure: 2, lead: 12, savedCents: 291 })],
  ['Friends: weekly, 3 payments, no friends yet', sample('week', 3, FRIENDS(0, 0))],
  ['Friends: before the first payment', sample('month', 0, FRIENDS(0, 0))],
  ['Friends: at the bottom of the ladder (a friend cannot lower the price further)', sample('month', 30, FRIENDS(1, 0))],
];

/** What a browser that last saw this record would remember. */
const seen = (rec) => ladderSnapshot(ladderCardView(rec));

// [title, what the browser last saw, the member's record now]
const MOMENTS = [
  ['The first time a member sees the ladder: 3 payments already made', null, sample('month', 3)],
  ['The first time, before any regular-price payment', null, sample('month', 0)],
  ['A payment counted: the price dropped', seen(sample('month', 2)), sample('month', 3)],
  ['A payment counted: a new level (Pro)', seen(sample('month', 3)), sample('month', 4)],
  ['Weekly, a payment counted with no price change yet', seen(sample('week', 6)), sample('week', 7)],
  ['The lowest price reached', seen(sample('month', 22)), sample('month', 23)],
  ['A friend joined with the link (in the 14-day wait)', seen(sample('month', 4, FRIENDS(0, 0))), sample('month', 4, FRIENDS(0, 1))],
  ['A friend counted: 3 steps skipped, and a new level', seen(sample('month', 4, FRIENDS(0, 1))), sample('month', 7, { ...FRIENDS(1, 0), payments: 4, tenure: 4, lead: 3 })],
  ['The fourth friend counted', seen(sample('month', 11, { ...FRIENDS(3, 1), payments: 2, tenure: 2, lead: 9 })), sample('month', 14, { ...FRIENDS(4, 0), payments: 2, tenure: 2, lead: 12 })],
];

function MomentPreview({ n }) {
  const row = MOMENTS[n - 1];
  const list = row ? ladderMoments(row[1], ladderCardView(row[2])) : [];
  return (
    <div style={{ minHeight: '100vh', background: 'linear-gradient(135deg, #0A0E27 0%, #1A1F3A 50%, #0A0E27 100%)' }} data-moment={row ? row[0] : 'none'}>
      {list.length ? <LadderMomentView moment={list[0]} left={list.length - 1} origin="https://sharpflowhq.com" onDone={() => {}} onOpen={() => {}} /> : (
        <div data-nothing style={{ padding: 24, color: '#8A91B4', fontSize: 13 }}>(no moment)</div>
      )}
    </div>
  );
}

export default function SharpLadderPreview() {
  const moment = typeof window !== 'undefined' ? (window.location.hash.match(/[?&]moment=(\d+)/) || [])[1] : null;
  if (moment) return <MomentPreview n={Number(moment)} />;
  const only = typeof window !== 'undefined' ? (window.location.hash.match(/[?&]only=([\d,]+)/) || [])[1] : null;
  const list = only ? SAMPLES.filter((_, i) => only.split(',').includes(String(i + 1))) : SAMPLES;
  return (
    <div style={{ minHeight: '100vh', background: 'linear-gradient(135deg, #0A0E27 0%, #1A1F3A 50%, #0A0E27 100%)', padding: '2rem 1.5rem 4rem' }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        {list.map(([title, rec]) => {
          const view = ladderCardView(rec);
          return (
            <div key={title} data-sample={title}>
              <div style={{ color: '#9aa6bd', fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', margin: '0 0 10px' }}>
                {SAMPLES.findIndex(([t]) => t === title) + 1}. {title}
              </div>
              {view ? <SharpLadderCardView view={view} origin="https://sharpflowhq.com" /> : (
                <div data-nothing style={{ margin: '0 0 2rem', padding: '14px 16px', border: '1px dashed rgba(180,186,212,0.3)', borderRadius: 12, color: '#8A91B4', fontSize: 13 }}>
                  (nothing is drawn)
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
