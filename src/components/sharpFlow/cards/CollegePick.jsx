import { useLayoutEffect, useRef, useState } from 'react';
import { fitCollegePick } from '../../../utils/collegeSchool.js';

/**
 * The big pick on a college card: a school and a bet ("Boston College",
 * "+12.5"). A school runs longer than a mascot, so the pick is fitted to
 * the room it really has before the stake:
 *
 *   1. On one line at full size when it fits.
 *   2. On one line, a little smaller.
 *   3. The school on its own line with the bet under it at full size.
 *   4. Only then is the school cut short. The bet is never cut.
 *
 * Until it has measured it draws exactly like the plain headline.
 */

const GAP = 12; // clear space kept before the stake
const SPACE = 0.24; // the gap between school and bet, in ems

const textWidth = (el) => {
  if (!el) return 0;
  const r = document.createRange();
  r.selectNodeContents(el);
  return r.getBoundingClientRect().width;
};

const START = { lines: 1, scale: 1, cut: false, room: 0, betW: 0 };

export default function CollegePick({ school, bet, className, style, title }) {
  const box = useRef(null);
  const schoolEl = useRef(null);
  const betEl = useRef(null);
  const [fit, setFit] = useState(START);
  const betText = String(bet || '').trim();

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const hero = el.closest('[data-hero]') || el.parentElement;
    const measure = () => {
      const stake = hero ? hero.querySelector('.live-stake') : null;
      const mine = el.getBoundingClientRect();
      const room = stake ? stake.getBoundingClientRect().left - mine.left - GAP : mine.width;
      // Under the stake sits its strength row, which starts further left.
      const rest = stake ? [...stake.parentElement.children].filter((c) => c !== stake) : [];
      const under = rest.length
        ? Math.min(...rest.map((c) => c.getBoundingClientRect().left)) - mine.left - GAP
        : room;
      // Widths at full size, whatever size and layout they are drawn in
      // now, so the answer cannot flip back and forth.
      const full = parseFloat(getComputedStyle(el).fontSize) || 24;
      const sNow = Number(schoolEl.current?.dataset.scale) || 1;
      const bNow = Number(betEl.current?.dataset.scale) || 1;
      const betW = textWidth(betEl.current) / bNow;
      const gap = SPACE * full;
      const next = fitCollegePick({
        school: textWidth(schoolEl.current) / sNow, bet: betW, gap, room, under,
      });
      const r = Math.round(room);
      const b = Math.ceil(betW + gap);
      setFit((was) => (was.lines === next.lines && was.scale === next.scale && was.cut === next.cut
        && was.room === r && was.betW === b
        ? was
        : { ...next, room: r, betW: b }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(hero || el);
    // Letters change width when the web font arrives.
    let live = true;
    if (document.fonts?.ready) document.fonts.ready.then(() => { if (live) measure(); });
    return () => { live = false; ro.disconnect(); };
  }, [school, betText]);

  const two = fit.lines === 2;
  const clip = { overflow: 'hidden', textOverflow: 'ellipsis' };
  // As wide as its letters, so it may run on beside the stake the way the
  // plain pick does, and never past the room.
  const schoolStyle = two
    ? {
      display: 'block', lineHeight: 1.12, width: 'max-content', maxWidth: fit.room,
      ...(fit.cut ? clip : null),
    }
    : fit.cut
      ? {
        display: 'inline-block', verticalAlign: 'bottom',
        maxWidth: Math.max(0, fit.room - fit.betW * fit.scale), ...clip,
      }
      : null;
  return (
    <div ref={box} className={className} style={style} title={title} data-college-pick={fit.lines}>
      <span ref={schoolEl} data-scale={fit.scale} style={{ fontSize: `${fit.scale}em`, ...schoolStyle }}>
        {school}
      </span>
      {/* A real space for copying and for screen readers. It takes no
          room: the gap is drawn by the bet's margin so it can be measured. */}
      <span style={{ fontSize: 0 }}>{' '}</span>
      <span
        ref={betEl}
        data-scale={two ? 1 : fit.scale}
        style={two
          ? { display: 'block', marginTop: 3 }
          : { fontSize: `${fit.scale}em`, marginLeft: `${SPACE}em` }}
      >
        {betText}
      </span>
    </div>
  );
}
