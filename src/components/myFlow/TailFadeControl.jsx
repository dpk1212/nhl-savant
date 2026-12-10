/**
 * Tail / Fade on a play. `row` is the compact strip under a locked-page row;
 * otherwise it is the bar above the full card. Renders nothing when My Flow
 * is off, the play has no price, or the game started without a position.
 */
import { ArrowLeftRight, Share2 } from 'lucide-react';
import { FinMark } from '../brand/Brand';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import { canFade } from '../../lib/myFlow.js';
import { useMyFlow, fmtOdds, fmtU } from './myFlowCtx.js';
import { useMyFlowStyles } from './myFlowCss.js';

export default function TailFadeControl({ face, row = false }) {
  useMyFlowStyles();
  const flow = useMyFlow();
  if (!flow || !face?.id) return null;
  const pos = flow.positionFor(face.id);
  const started = Number.isFinite(face.commenceMs) && Date.now() >= face.commenceMs;
  if (!pos && (started || face.graded || face.outcome)) return null;
  const hasPrice = Number.isFinite(Number(face.bestOdds ?? face.odds)) && Number(face.bestOdds ?? face.odds) !== 0;
  if (!pos && !hasPrice) return null;

  const stop = (e) => e.stopPropagation();
  const open = (stance) => (e) => { e.stopPropagation(); if (!started) flow.open(face, stance); };
  const cls = row ? 'sfm sfm-tf' : 'sfm sfm-bar';

  if (pos) {
    const t = pos.stance === 'tail';
    return (
      <div className={cls} onClick={stop} onKeyDown={stop} role="group" aria-label="Your position">
        <button type="button" className={`sfm-btn sfm-chip ${t ? 't' : 'f'}`} onClick={open(pos.stance)} disabled={started}>
          {t ? <FinMark width={11} color={FACE.gold} /> : <ArrowLeftRight size={12} strokeWidth={2.6} />}
          {t ? 'TAILED' : 'FADED'} {fmtU(pos.units)}
        </button>
        <span className="lab">{pos.selection} at {fmtOdds(pos.odds)}</span>
        <button type="button" className="sfm-btn go sh" onClick={(e) => { e.stopPropagation(); flow.share(pos.id, face); }} aria-label={`Share your ${t ? 'tail' : 'fade'}`}>
          <Share2 size={14} strokeWidth={2.4} />Share
        </button>
        {!started ? <button type="button" className="sfm-btn go" onClick={open(pos.stance)}>Edit</button> : null}
      </div>
    );
  }

  const fadeOk = canFade(face);
  return (
    <div className={cls} onClick={stop} onKeyDown={stop} role="group" aria-label="Tail or fade this play">
      <span className="lab">{row ? 'Add to My Flow' : 'Add this play to My Flow'}</span>
      <button type="button" className="sfm-btn go t" onClick={open('tail')}>
        <FinMark width={11} color={FACE.gold} />Tail
      </button>
      <button type="button" className="sfm-btn go f" onClick={open('fade')} disabled={!fadeOk} title={fadeOk ? undefined : 'No price on the other side'}>
        <ArrowLeftRight size={12} strokeWidth={2.6} />Fade
      </button>
    </div>
  );
}
