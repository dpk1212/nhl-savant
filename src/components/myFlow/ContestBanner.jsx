/**
 * Beat the Sharps, always in view: the week, the clock, and the member's
 * place against the line. Opens the standings.
 */
import { ChevronRight, Trophy } from 'lucide-react';
import { countdownShort } from '../../lib/myFlowBoard.js';
import { useNow } from './useTicker.js';

const sign = (u) => `${u > 0 ? '+' : u < 0 ? '\u2212' : ''}${Math.abs(Math.round(u * 100) / 100)}u`;

export default function ContestBanner({ standing, onOpen }) {
  const now = useNow(1000);
  if (!standing) return null;
  const { week, line, rank, of, gap, me, toQualify } = standing;
  let lineText;
  if (!me) lineText = <>Tail or fade {toQualify} plays this week to get a rank.</>;
  else if (!rank) lineText = <>{toQualify} more graded {toQualify === 1 ? 'play' : 'plays'} to get a rank.</>;
  else if (gap < 0) lineText = <><b>#{rank}</b> of {of} {'\u00b7'} <b className="w">{sign(-gap).replace('+', '')} above the line</b></>;
  else lineText = <><b>#{rank}</b> of {of} {'\u00b7'} <b>{sign(gap).replace('+', '')}</b> to beat the sharps</>;
  return (
    <button type="button" className="sfm-btn sfm-banner" onClick={onOpen}>
      <span className="sfm-banner-ic"><Trophy size={18} /></span>
      <span className="sfm-banner-t">
        <span className="k">Beat the Sharps {'\u00b7'} {week.label}</span>
        <span className="l">{lineText}</span>
      </span>
      <span className="sfm-banner-r">
        <span className="k">Line <b>{sign(line?.units || 0)}</b></span>
        <span className="c">{countdownShort(week.endsAt - now)}</span>
      </span>
      <ChevronRight size={16} className="chev" />
    </button>
  );
}
