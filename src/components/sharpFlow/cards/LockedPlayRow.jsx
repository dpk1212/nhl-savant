/**
 * One play as a row on the locked page. It reads the same card data as the
 * full card, so the pick, the price and the stake can never disagree with it.
 * Display only.
 */
import { useEffect, useMemo, useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import TeamCrest, { pickCrestName } from './TeamCrest.jsx';
import { BookLogo } from './bookLogo.jsx';
import { resolveHeroShop } from '../../../lib/shopTicketLine.js';
import { lockClock } from '../../../lib/lockClock.js';
import { stakeLevel } from '../../../lib/stakeLevel.js';
import { cellKey, recordLabel, unitsLabel, marketLabel } from '../../../lib/cardRecords.js';
import { useCardRecords } from './useCardRecords.js';
import { usePlayListStyles } from './playListCss.js';
import TailFadeQuick from '../../myFlow/TailFadeQuick.jsx';
import { useMyFlow, quickVisible } from '../../myFlow/myFlowCtx.js';
import { collegeFace, splitCollegePick } from '../../../utils/collegeSchool.js';

const minus = (s) => String(s ?? '').replace(/-/g, '\u2212');

function priceLabel(o) {
  const n = Number(o);
  if (!Number.isFinite(n) || n === 0) return null;
  return n > 0 ? `+${n}` : minus(n);
}

function matchupLabel(f) {
  const ok = (s) => s && !/^(over|under)$/i.test(s);
  const nick = (s) => String(s || '').trim().split(/\s+/).pop();
  const a = ok(f.awayShort) ? f.awayShort : nick(f.away);
  const h = ok(f.homeShort) ? f.homeShort : nick(f.home);
  return a && h ? `${a} @ ${h}` : [f.away, f.home].filter(Boolean).join(' @ ');
}

/** The row's own clock. It only ticks while the lock is still ahead. */
function useRowClock(commenceMs, on) {
  const [now, setNow] = useState(() => Date.now());
  const lockEpoch = on && Number.isFinite(commenceMs) ? commenceMs - 15 * 60 * 1000 : null;
  useEffect(() => {
    if (lockEpoch == null || Date.now() >= lockEpoch) return undefined;
    const id = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(id);
  }, [lockEpoch]);
  return on ? lockClock(commenceMs, now) : null;
}

export function Pips({ level }) {
  return (
    <span className="sfp-pips" aria-hidden>
      {[1, 2, 3, 4].map((i) => <i key={i} className={i <= level ? 'on' : undefined} />)}
    </span>
  );
}

function signedUnits(n) {
  const v = Number(n) || 0;
  return `${v > 0 ? '+' : v < 0 ? '\u2212' : ''}${Math.abs(v).toFixed(2)}u`;
}

function LockStatus({ f, clock, graded }) {
  if (graded) {
    const win = f.outcome === 'WIN';
    const push = f.outcome === 'PUSH';
    const pnl = Number.isFinite(f.profit) ? f.profit : (win ? f.toWin : push ? 0 : -(f.units || 0));
    if (push) return <span className="lk">Push</span>;
    return <span className={`lk ${win ? 'won' : 'lost'}`}>{win ? 'Won' : 'Lost'} {signedUnits(pnl)}</span>;
  }
  if (f.isLive || f.gameTime === 'LIVE') {
    return <span className="lk locked"><span className="dot" />Locked · Live</span>;
  }
  if (!clock) return f.gameTime ? <span className="lk">Starts {f.gameTime}</span> : null;
  if (clock.state === 'locked') {
    return <span className="lk locked"><Lock size={12} strokeWidth={2.6} />Locked</span>;
  }
  if (clock.state === 'soon') {
    const m = Math.max(1, Math.ceil(clock.remMs / 60000));
    return <span className="lk soon"><LockOpen size={12} strokeWidth={2.6} />Locks in {m}m</span>;
  }
  const at = new Date(clock.lockEpoch).toLocaleTimeString('en-US', {
    timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit',
  });
  return <span className="lk" title="Locks 15 minutes before the start"><LockOpen size={12} strokeWidth={2.6} />Locks {at} ET</span>;
}

export default function LockedPlayRow({ f: raw, rowKey, open = false, onTap = null }) {
  // College teams are named by school: sixteen schools are the Eagles.
  const f = useMemo(() => collegeFace(raw), [raw]);
  usePlayListStyles();
  const records = useCardRecords();
  const flow = useMyFlow();
  const tracked = !(f.units > 0);
  const graded = !!(f.graded || f.outcome === 'WIN' || f.outcome === 'LOSS' || f.outcome === 'PUSH');
  const clock = useRowClock(f.commenceMs, !tracked && !graded);
  const level = tracked ? null : stakeLevel(f.fullUnits ?? f.units);
  const crest = pickCrestName(f);
  const heroPx = Number.isFinite(f.heroOdds) ? f.heroOdds : (f.ticketOffMain ? null : (f.lockOdds ?? f.odds));
  const shop = resolveHeroShop({ bestOdds: f.bestOdds, bestBook: f.bestBook, books: f.books, fallbackOdds: heroPx });
  const price = priceLabel(shop.odds);
  const cell = records?.byCell?.[cellKey(f.sport, f.marketType)] || null;
  const rec = recordLabel(cell);
  const tap = () => { if (onTap) onTap(rowKey); };
  const onKey = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      tap();
    }
  };
  const game = matchupLabel(f);
  const schools = f.collegeNamed ? { away: f.awaySchool, home: f.homeSchool } : null;
  // School and bet apart, so a long school shortens and the bet never does.
  const pick = splitCollegePick(f);
  // The picked school is already spelled out in the headline, so on a tight
  // line it gives way first and the opponent stays whole. A headline too
  // long to be sure of showing in full gives way evenly instead, and a very
  // short school has nothing to give.
  const giveWay = pick && f.pickLabel.length <= 24 && String(f.pickSchool).length > 6 ? f.side : null;
  const live = f.isLive || f.gameTime === 'LIVE';
  const quick = quickVisible(flow, f);

  const row = (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={open}
      aria-label={`${f.pickLabel}, ${tracked ? 'no stake' : `${Number(f.units).toFixed(1)} units`}. Open the full card.`}
      className={`sfp-row${open ? ' on' : ''}${tracked ? ' quiet' : ''}${quick ? ' sfm-hasq' : ''}`}
      data-play-row={tracked ? 'tracked' : 'staked'}
      onClick={tap}
      onKeyDown={onKey}
    >
      <div className="a">
        {crest ? (
          <TeamCrest name={crest} sport={f.sport} size={tracked ? 32 : 38} />
        ) : (
          <div className="tl">{String(f.sport || '').slice(0, 4)}</div>
        )}
        <div className="m">
          {pick ? <b className="pk" title={f.pickLabel}><em>{pick[0]}</em><i>{pick[1]}</i></b> : <b>{f.pickLabel}</b>}
          {schools ? (
            <span className="gm" title={`${schools.away} @ ${schools.home}`}>
              <i>{f.sport}{' \u00b7\u00a0'}</i>
              <em className={giveWay === 'away' ? 'pk' : undefined}>{schools.away}</em>
              <i>{'\u00a0@\u00a0'}</i>
              <em className={giveWay === 'home' ? 'pk' : undefined}>{schools.home}</em>
              {tracked && f.gameTime ? <i>{`\u00a0\u00b7 ${live ? 'Live' : f.gameTime}`}</i> : null}
            </span>
          ) : (
            <span>
              {f.sport}{game ? ` \u00b7 ${game}` : ''}
              {tracked && f.gameTime ? ` \u00b7 ${live ? 'Live' : f.gameTime}` : ''}
            </span>
          )}
        </div>
        <div className="u">
          {tracked ? <em>No stake</em> : (
            <>
              <b className={graded ? 'done' : undefined}>{Number(f.units).toFixed(1)}u</b>
              {level ? <Pips level={level.level} /> : null}
            </>
          )}
        </div>
      </div>
      {!tracked ? (
        <div className="b">
          {price ? (
            <span className="px" title={shop.book ? `Best price now, at ${shop.book}` : 'Best price now'}>
              {shop.book ? <span className="lg"><BookLogo name={shop.book} size={16} /></span> : null}
              {price}
            </span>
          ) : null}
          {rec ? (
            <span
              className="fm"
              title={`Our ${marketLabel(f.sport, f.marketType)}, last ${records.days} days: ${rec}, ${unitsLabel(cell)}`}
            >
              Last {records.days}d <b className={cell.units < -0.05 ? 'neg' : undefined}>{rec}</b>
            </span>
          ) : null}
          <LockStatus f={f} clock={clock} graded={graded} />
        </div>
      ) : null}
    </div>
  );
  if (!quick) return row;
  return (
    <div className="sfm-qwrap">
      {row}
      <TailFadeQuick f={f} />
    </div>
  );
}
