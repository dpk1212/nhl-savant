/**
 * Achievements as a trophy case: struck medals, what's closest to earning,
 * how rare each one is among members, and a sheet with the tier ladder.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Share2 } from 'lucide-react';
import { ACHIEVEMENTS } from '../../lib/myFlowAchievements.js';
import Medallion from './Medallion.jsx';
import { TIER_COLOR } from './medalTokens.js';

const TIERS = ['Bronze', 'Silver', 'Gold'];
const rare = (pct) => (Number.isFinite(pct) ? (pct < 1 ? 'Under 1% of members' : `${Math.round(pct)}% of members`) : null);

function Sheet({ a, rarity, onClose, onShare }) {
  const steps = ACHIEVEMENTS.find((x) => x.id === a.id)?.steps || [];
  return createPortal(
    <div className="sfm">
      <div className="sfm-scrim" onClick={onClose} />
      <div className="sfm-sheet sfm-trophy" role="dialog" aria-modal="true" aria-label={a.name}>
        <div className="sfm-grab" />
        <div className="sfm-trophy-top">
          <Medallion a={a} size={112} shine={a.tier > 0} />
          <h2>{a.name}</h2>
          <span className="sfm-meta">{a.value} {a.unit}</span>
        </div>
        <div className="sfm-ladder">
          {steps.map((n, i) => {
            const name = steps.length === 1 ? 'Earned' : TIERS[i];
            const color = steps.length === 1 ? TIER_COLOR.gold : TIER_COLOR[name.toLowerCase()];
            const got = a.tier > i;
            const pct = rarity?.[a.id]?.[i];
            return (
              <div key={name} className={`step${got ? ' got' : ''}`} style={{ '--c': color }}>
                <i />
                <span className="nm">{name}</span>
                <span className="sfm-meta">{n} {a.unit}</span>
                <span className="sfm-meta rr">{rare(pct) || ''}</span>
              </div>
            );
          })}
        </div>
        {!a.maxed ? (
          <div style={{ marginTop: 12 }}>
            <div className="sfm-row sfm-meta"><span>To {steps.length === 1 ? 'earn it' : TIERS[a.tier]}</span><span>{a.value} / {a.next}</span></div>
            <div className="sfm-prog"><i style={{ width: `${a.progress * 100}%` }} /></div>
          </div>
        ) : null}
        {a.tier ? <button type="button" className="sfm-btn sfm-cta" onClick={() => onShare(a)}><Share2 size={16} /> Share</button> : null}
        <button type="button" className="sfm-btn sfm-mo-done" onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body,
  );
}

export default function TrophyCase({ list, rarity, onShare }) {
  const [open, setOpen] = useState(null);
  const earned = list.filter((a) => a.tier > 0).length;
  const next = list.filter((a) => !a.maxed).sort((x, y) => y.progress - x.progress).slice(0, 2);
  return (
    <div className="sfm-case">
      <div className="sfm-row" style={{ marginBottom: 10 }}>
        <span className="sfm-k">Trophy case</span>
        <span className="sfm-meta">{earned} of {list.length} earned</span>
      </div>
      {next.length ? (
        <div className="sfm-next">
          {next.map((a) => (
            <button key={a.id} type="button" className="sfm-btn sfm-next-i" onClick={() => setOpen(a)}>
              <Medallion a={{ ...a, tier: a.tier, progress: a.progress }} size={46} />
              <span className="t">
                <span className="sfm-k">Closest {a.tier ? `to ${TIERS[a.tier] || 'Gold'}` : 'to earn'}</span>
                <b>{a.name}</b>
                <span className="sfm-meta">{a.value} of {a.next} {a.unit}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="sfm-medals">
        {list.map((a) => (
          <button key={a.id} type="button" className={`sfm-btn sfm-medal-i${a.tier ? ' on' : ''}`} onClick={() => setOpen(a)}>
            <Medallion a={a} size={72} />
            <b>{a.name}</b>
            <span className="tier" style={{ color: a.tier ? TIER_COLOR[a.single ? 'gold' : a.tierName] : undefined }}>
              {a.tier ? (a.single ? 'Earned' : a.tierName) : `${Math.round(a.progress * 100)}%`}
            </span>
            {a.tier && rarity?.[a.id] ? <span className="rr">{rare(rarity[a.id][a.tier - 1])}</span> : null}
          </button>
        ))}
      </div>
      {open ? <Sheet a={open} rarity={rarity} onClose={() => setOpen(null)} onShare={(a) => { setOpen(null); onShare(a); }} /> : null}
    </div>
  );
}
