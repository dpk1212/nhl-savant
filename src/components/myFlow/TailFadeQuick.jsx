/**
 * The compact Tail / Fade on a locked-page row. Sits over the row's footer
 * line (a sibling of the row's own button, never inside it), so the row
 * keeps its height. Tap the fin: tail at our stake, with Undo. Hold the
 * fin: open the sheet to change the stake. The arrow opens the fade sheet.
 */
import { useRef } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { FinMark } from '../brand/Brand';
import { FACE } from '../sharpFlow/cards/faceTokens.js';
import { canFade } from '../../lib/myFlow.js';
import { useMyFlow, fmtU, quickVisible } from './myFlowCtx.js';
import { useMyFlowStyles } from './myFlowCss.js';

const HOLD_MS = 450;

export default function TailFadeQuick({ f }) {
  useMyFlowStyles();
  const flow = useMyFlow();
  const timer = useRef(null);
  const held = useRef(false);
  if (!quickVisible(flow, f)) return null;
  const pos = flow.positionFor(f.id);
  const started = Number.isFinite(f.commenceMs) && Date.now() >= f.commenceMs;

  if (pos) {
    const t = pos.stance === 'tail';
    return (
      <div className="sfm sfm-quick">
        <button
          type="button"
          className={`sfm-btn sfm-chip ${t ? 't' : 'f'}`}
          disabled={started}
          aria-label={`${t ? 'Tailed' : 'Faded'} ${fmtU(pos.units)}. Change or remove.`}
          onClick={() => flow.open(f, pos.stance)}
        >
          {t ? <FinMark width={11} color={FACE.gold} /> : <ArrowLeftRight size={12} strokeWidth={2.6} />}
          {t ? 'TAILED' : 'FADED'} {fmtU(pos.units)}
        </button>
      </div>
    );
  }

  const ours = Number(f.units ?? f.fullUnits) || 1;
  const down = () => {
    held.current = false;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { held.current = true; flow.open(f, 'tail'); }, HOLD_MS);
  };
  const cancel = () => clearTimeout(timer.current);
  const fadeOk = canFade(f);
  return (
    <div className="sfm sfm-quick">
      <button
        type="button"
        className="sfm-btn sfm-qb t"
        aria-label={`Tail ${f.pickLabel} at Sharp Flow's ${fmtU(ours)}. Press and hold to change the stake.`}
        onPointerDown={down}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => { cancel(); if (!held.current) flow.quickTail(f); }}
      >
        <FinMark width={12} color={FACE.gold} />{fmtU(ours)}
      </button>
      <button
        type="button"
        className="sfm-btn sfm-qb f"
        disabled={!fadeOk}
        aria-label={fadeOk ? `Fade ${f.pickLabel}` : 'This play cannot be faded'}
        onClick={() => flow.open(f, 'fade')}
      >
        <ArrowLeftRight size={13} strokeWidth={2.6} />
      </button>
    </div>
  );
}
