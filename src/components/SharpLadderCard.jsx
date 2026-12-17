/**
 * The Sharp Ladder on the account page: the member's next bill, where they
 * stand on the price steps, and when the price drops again.
 *
 * It reads the member's own record (ladder_members/{uid}), which only the
 * server writes. It draws nothing at all unless the program is switched on
 * for this member and the record says Stripe holds the price shown
 * (see src/lib/sharpLadderCard.js). Any read error also draws nothing.
 */
import { useEffect, useId, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase/config';
import { ladderCardView, money } from '../lib/sharpLadderCard.js';
import { inviteLink } from '../lib/ladderInvite.js';

const CSS = `
.sfl { --navy:#0A0E27; --gold:#F5B82E; --cream:#F4F1E8; --mist:#B4BAD4; --mut:#8A91B4; --green:#2FD57E; --line:rgba(255,255,255,0.09);
  margin-bottom: 2rem; padding: 22px 22px 20px; border-radius: 16px; color: var(--cream);
  border: 1px solid rgba(245,184,46,0.4);
  background: radial-gradient(100% 80% at 0% 0%, rgba(245,184,46,0.13), transparent 60%), linear-gradient(180deg, #151B3E, #0F1430);
  font-feature-settings: 'tnum'; line-height: 1.35; }
.sfl *, .sfl *::before, .sfl *::after { box-sizing: border-box; }
.sfl.quiet { border-color: var(--line); background: linear-gradient(180deg, #151B30, #0F1425); }
.sfl .k { font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--mut); }
.sfl .top { display: flex; align-items: center; gap: 16px; margin-top: 10px; }
.sfl .who { flex: 1; min-width: 0; }
.sfl .tier { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.1; }
.sfl .sub { font-size: 13px; color: var(--mist); margin-top: 4px; }
.sfl .price { text-align: right; flex: none; }
.sfl .price .n { font-size: 38px; font-weight: 800; letter-spacing: -0.03em; line-height: 1; color: var(--gold); text-shadow: 0 0 22px rgba(245,184,46,0.35); margin-top: 3px; }
.sfl .price .n small { font-size: 14px; font-weight: 600; color: var(--mist); text-shadow: none; letter-spacing: 0; }
.sfl .price .was { margin-top: 6px; font-size: 12px; color: var(--mut); }
.sfl .price .was s { margin-right: 6px; }
.sfl .off { display: inline-block; padding: 2px 7px; border-radius: 6px; font-size: 11px; font-weight: 800; color: var(--green); background: rgba(47,213,126,0.13); }
.sfl .stairs { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); align-items: end; gap: 3px; height: 124px; margin-top: 20px; }
.sfl .col { display: flex; flex-direction: column; justify-content: flex-end; align-items: center; height: 100%; }
.sfl .bar { width: 100%; border-radius: 3px 3px 1px 1px; background: rgba(180,186,212,0.16); }
.sfl .bar.paid { background: rgba(244,241,232,0.82); }
.sfl .bar.next { background: var(--gold); box-shadow: 0 0 14px rgba(245,184,46,0.55); }
.sfl .dot { flex: none; width: 10px; height: 10px; margin-bottom: 5px; border-radius: 50%; background: var(--green); border: 2px solid #0B1029; box-shadow: 0 0 0 2px var(--green), 0 0 12px rgba(47,213,126,0.6); }
.sfl .axis { display: flex; justify-content: space-between; gap: 8px; margin-top: 8px; font-size: 12px; color: var(--mut); }
.sfl .axis b { color: var(--mist); font-weight: 700; }
.sfl .legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 10px; font-size: 12px; color: var(--mist); }
.sfl .legend i { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }
.sfl .drop { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 16px; padding: 12px 14px; border-radius: 14px; border: 1px solid rgba(245,184,46,0.4); background: rgba(245,184,46,0.07); }
.sfl .drop .a { font-size: 13px; color: var(--mist); }
.sfl .drop .a b { display: block; font-size: 18px; font-weight: 800; color: var(--cream); margin-top: 2px; }
.sfl .drop .a b em { font-style: normal; color: var(--gold); }
.sfl .drop .b { flex: none; text-align: right; font-size: 13px; color: var(--mist); }
.sfl .drop .b b { display: block; font-size: 14px; color: var(--cream); }
.sfl .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 12px; }
.sfl .stat { padding: 10px 12px; border-radius: 12px; background: rgba(255,255,255,0.035); border: 1px solid var(--line); }
.sfl .stat b { display: block; font-size: 18px; font-weight: 800; margin-top: 3px; }
.sfl .stat b.g { color: var(--green); }
.sfl .tiers { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 4px; margin-top: 16px; padding-top: 16px; border-top: 1px solid rgba(180,186,212,0.14); }
.sfl .t { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 4px; font-size: 11px; color: var(--mut); }
.sfl .t b { font-weight: 700; color: var(--mut); line-height: 1.15; }
.sfl .t.on b { color: var(--mist); }
.sfl .t.now b { color: var(--cream); }
.sfl .t.now svg { filter: drop-shadow(0 0 8px rgba(245,184,46,0.55)); }
.sfl .fr { margin-top: 16px; padding-top: 16px; border-top: 1px solid rgba(180,186,212,0.14); }
.sfl .frh { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.sfl .frt { font-size: 18px; font-weight: 800; letter-spacing: -0.01em; margin-top: 4px; }
.sfl .frs { font-size: 13px; color: var(--mist); margin-top: 4px; }
.sfl .frs em { font-style: normal; font-weight: 700; color: var(--gold); }
.sfl .frc { flex: none; text-align: right; font-size: 12px; color: var(--mist); }
.sfl .pips { display: flex; justify-content: flex-end; gap: 6px; margin-bottom: 6px; }
.sfl .pip { width: 16px; height: 16px; border-radius: 50%; border: 1.5px solid rgba(180,186,212,0.35); }
.sfl .pip.in { background: var(--gold); border-color: var(--gold); box-shadow: 0 0 10px rgba(245,184,46,0.45); }
.sfl .pip.wait { border-style: dashed; border-color: var(--gold); }
.sfl .frl { display: flex; align-items: stretch; gap: 8px; margin-top: 12px; }
.sfl .frl code { flex: 1; min-width: 0; padding: 11px 12px; border-radius: 10px; border: 1px solid var(--line); background: rgba(0,0,0,0.28); color: var(--cream); font: 600 13px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: all; }
.sfl .frl button { flex: none; min-width: 104px; padding: 0 16px; border: 0; border-radius: 10px; background: var(--gold); color: var(--navy); font: 800 13px/1 inherit; font-family: inherit; cursor: pointer; }
.sfl .frl button:focus-visible { outline: 2px solid var(--cream); outline-offset: 2px; }
.sfl .frl button.done { background: rgba(47,213,126,0.16); color: var(--green); }
.sfl h3 { margin: 8px 0 0; font-size: 20px; font-weight: 800; letter-spacing: -0.01em; color: var(--cream); }
.sfl .p { margin: 6px 0 0; font-size: 14px; color: var(--mist); line-height: 1.55; max-width: 62ch; }
.sfl .fine { margin: 14px 0 0; font-size: 12px; color: var(--mut); line-height: 1.5; }
@media (max-width: 520px) {
  .sfl { padding: 18px 14px 16px; }
  .sfl .price .n { font-size: 30px; }
  .sfl .tier { font-size: 22px; }
  .sfl .top { gap: 10px; }
  .sfl .stairs { height: 104px; gap: 2px; }
  .sfl .drop { flex-direction: column; align-items: flex-start; }
  .sfl .drop .b { text-align: left; }
  .sfl .top > svg { width: 52px; height: 52px; }
  .sfl .stats { gap: 6px; }
  .sfl .stat { padding: 9px 9px; }
  .sfl .stat .k { font-size: 10px; letter-spacing: 0.06em; }
  .sfl .stat b { font-size: 16px; }
  .sfl .tiers { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 4px; }
  .sfl .frt { font-size: 16px; }
  .sfl .frl { flex-direction: column; }
  .sfl .frl button { min-height: 44px; }
}
`;

/** Metal for each tier: [dark, light, dark, light] stops. */
const METAL = [
  ['#232A55', '#4A5290', '#2A3160', '#5A63A6'],
  ['#7A4A20', '#E6B07A', '#9A6332', '#F3C998'],
  ['#7D8196', '#F2F4FA', '#9CA1B8', '#FFFFFF'],
  ['#A97A08', '#FFE08A', '#D9A21C', '#FFF1C2'],
  ['#B8860B', '#FFF1C2', '#F5B82E', '#FFFBEA'],
  ['#A7A28C', '#FFFFFF', '#D8D4C2', '#F4F1E8'],
];
const UNLIT = ['#1B2147', '#2A3160', '#1B2147', '#2A3160'];

/** A struck medal with a ladder on its face; one rung lit per tier reached. */
function LadderMedal({ index, size, lit }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const m = lit ? METAL[Math.max(0, index)] : UNLIT;
  const rail = lit ? m[1] : 'rgba(255,255,255,0.14)';
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" style={{ flex: 'none' }}>
      <defs>
        <linearGradient id={`m${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={m[1]} />
          <stop offset="0.35" stopColor={m[0]} />
          <stop offset="0.6" stopColor={m[3]} />
          <stop offset="1" stopColor={m[2]} />
        </linearGradient>
        <radialGradient id={`f${uid}`} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor={lit ? '#1C2459' : '#151A3D'} />
          <stop offset="1" stopColor="#080B22" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="47" fill={`url(#m${uid})`} />
      <circle cx="50" cy="50" r="39" fill={`url(#f${uid})`} stroke="rgba(0,0,0,0.35)" strokeWidth="1.5" />
      {lit ? <circle cx="50" cy="50" r="34" fill="none" stroke={`url(#m${uid})`} strokeWidth="1" strokeDasharray="1.2 3.2" /> : null}
      <rect x="35" y="27" width="2.6" height="46" rx="1.3" fill={rail} />
      <rect x="62.4" y="27" width="2.6" height="46" rx="1.3" fill={rail} />
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <rect key={n} x="38" y={66 - n * 7} width="24" height="3.4" rx="1.2" fill={lit && n <= index ? m[3] : 'rgba(255,255,255,0.14)'} />
      ))}
    </svg>
  );
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Bring a friend: the member's invite link and how many friends have counted. */
function Friends({ friends, origin }) {
  const [copied, setCopied] = useState(false);
  const base = origin || (typeof window !== 'undefined' ? window.location.origin : 'https://sharpflowhq.com');
  const link = inviteLink(base, friends.code);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // No clipboard here. The link is shown and can be selected by hand.
    }
  };
  const pips = [];
  for (let i = 0; i < friends.max; i += 1) {
    pips.push(i < friends.counted ? 'in' : i < friends.counted + friends.waiting ? 'wait' : '');
  }
  return (
    <div className="fr">
      <div className="frh">
        <div>
          <div className="k">Bring a friend</div>
          {friends.left > 0 ? (
            <div className="frt">Skip {friends.stepsEach} steps for each friend who joins</div>
          ) : (
            <div className="frt">All {friends.max} friends counted</div>
          )}
          {friends.left > 0 && friends.gain ? (
            <div className="frs">
              Your next friend takes your next bill from {money(friends.gain.fromCents)} to <em>{money(friends.gain.toCents)}</em>
            </div>
          ) : null}
          {friends.left === 0 ? (
            <div className="frs">You skipped {friends.stepsEarned} steps. Thank you for bringing them.</div>
          ) : null}
        </div>
        <div className="frc" role="img" aria-label={`${friends.counted} of ${friends.max} friends counted${friends.waiting ? `, ${friends.waiting} in the ${friends.holdDays}-day wait` : ''}`}>
          <div className="pips">{pips.map((p, i) => <i className={`pip ${p}`} key={i} />)}</div>
          {friends.counted} of {friends.max} counted
          {friends.waiting ? <><br />{friends.waiting} in the {friends.holdDays}-day wait</> : null}
        </div>
      </div>
      {friends.left > 0 ? (
        <>
          <div className="frl">
            <code>{link.replace(/^https?:\/\//, '')}</code>
            <button type="button" className={copied ? 'done' : ''} onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>
          <p className="fine">
            A friend counts when they join with your link as a new member, pay their first bill at half the regular
            price or more, and {friends.holdDays} days pass with no refund. Up to {friends.max} friends count.
            Steps from friends are part of your ladder, so they start over with it if you cancel.
          </p>
        </>
      ) : null}
    </div>
  );
}

/** Draws one view from ladderCardView. Nothing in here reads data. */
export function SharpLadderCardView({ view, origin }) {
  if (!view) return null;

  if (view.kind === 'yearly') {
    return (
      <section className="sfl quiet" aria-label="The Sharp Ladder">
        <style>{CSS}</style>
        <div className="k">The Sharp Ladder</div>
        <h3>You already have our lowest price</h3>
        <p className="p">
          The Sharp Ladder lowers the monthly and weekly price a little with every payment.
          Yearly is cheaper than the last step of that ladder, so there is nothing for you to climb.
        </p>
      </section>
    );
  }

  if (view.kind === 'coupon') {
    return (
      <section className="sfl quiet" aria-label="The Sharp Ladder">
        <style>{CSS}</style>
        <div className="k">The Sharp Ladder</div>
        <h3>Your discount is doing the work for now</h3>
        <p className="p">
          The Sharp Ladder lowers the price with every payment made at the regular price.
          You have a discount on your plan, so your price stays as it is.
          If that discount ends, your first regular-price payment starts the ladder:
          {' '}{money(view.listCents)}, then {money(view.firstDropCents)}, and down from there.
        </p>
      </section>
    );
  }

  const { bars } = view;
  const label = `Price steps from ${money(view.listCents)} down to ${money(view.floorCents)}. Your next bill is ${money(view.nextBillCents)}.`;
  return (
    <section className="sfl" aria-label="Your price on the Sharp Ladder">
      <style>{CSS}</style>
      <div className="k">The Sharp Ladder</div>
      <div className="top">
        <LadderMedal index={view.tierIndex} size={68} lit={!view.start} />
        <div className="who">
          <div className="tier">{view.start ? 'Your ladder starts here' : view.tier}</div>
          <div className="sub">
            {view.start
              ? `${view.planWord} · your price drops with every payment`
              : `${count(view.payments, 'payment')} counted · ${view.planWord}`}
          </div>
        </div>
        <div className="price">
          <div className="k">Your next bill</div>
          <div className="n">{money(view.nextBillCents)}<small>/{view.per}</small></div>
          <div className="was">
            {view.nextBillCents < view.listCents
              ? (<><s>{money(view.listCents)}</s><span className="off">{view.offPercent}% off</span></>)
              : 'Regular price'}
          </div>
        </div>
      </div>

      <div className="stairs" role="img" aria-label={label}>
        {bars.map((b) => (
          <div className="col" key={b.from}>
            {b.state === 'next' ? <i className="dot" /> : null}
            <div className={`bar ${b.state === 'ahead' ? '' : b.state}`} style={{ height: `${Math.round(18 + b.height * 82)}%`, maxHeight: 'calc(100% - 17px)' }} />
          </div>
        ))}
      </div>
      <div className="axis">
        <span>Regular price <b>{money(view.listCents)}</b></span>
        <span>Lowest, from payment {view.floorBill} <b>{money(view.floorCents)}</b></span>
      </div>
      <div className="legend">
        {view.start ? null : <span><i style={{ background: 'rgba(244,241,232,0.82)' }} />{view.skipped ? 'Paid or skipped' : 'Paid'}</span>}
        <span><i style={{ background: '#F5B82E' }} />Your next bill</span>
        <span><i style={{ background: 'rgba(180,186,212,0.16)' }} />Still to come</span>
      </div>

      <div className="drop">
        {view.drop ? (
          <div className="a">
            {view.drop.payments === 1 ? 'After your next payment' : `After ${view.drop.payments} more payments`}
            <b>{money(view.drop.fromCents)} → <em>{money(view.drop.toCents)}</em></b>
          </div>
        ) : (
          <div className="a">
            You have the lowest price on the ladder
            <b>{money(view.nextBillCents)} on every bill from here</b>
          </div>
        )}
        {view.nextTier ? (
          <div className="b">{count(view.nextTier.payments, 'payment')} to<b>{view.nextTier.name}</b></div>
        ) : null}
      </div>

      {view.start ? null : (
        <div className="stats">
          <div className="stat"><span className="k">Saved</span><b className="g">{money(view.savedCents)}</b></div>
          <div className="stat"><span className="k">Payments</span><b>{view.payments}</b></div>
          <div className="stat"><span className="k">Lowest</span><b>{money(view.floorCents)}</b></div>
        </div>
      )}

      <div className="tiers">
        {view.tiers.map((t, i) => (
          <div className={`t${t.reached ? ' on' : ''}${t.current ? ' now' : ''}`} key={t.name}>
            <LadderMedal index={i} size={36} lit={t.reached} />
            <b>{t.name}</b>
            <span>{money(t.cents)}</span>
          </div>
        ))}
      </div>

      {view.friends ? <Friends friends={view.friends} origin={origin} /> : null}

      <p className="fine">
        Every payment at the regular or ladder price counts. The lower price shows on your bill as “Sharp Ladder”
        and does not combine with other discounts. If you cancel and sign up again, your ladder starts over.
      </p>
    </section>
  );
}

export default function SharpLadderCard({ user }) {
  const [rec, setRec] = useState(null);
  const uid = user?.uid || null;
  useEffect(() => {
    setRec(null);
    if (!uid) return undefined;
    return onSnapshot(
      doc(db, 'ladder_members', uid),
      (snap) => setRec(snap.exists() ? snap.data() : null),
      () => setRec(null),
    );
  }, [uid]);
  return <SharpLadderCardView view={ladderCardView(rec)} />;
}
