/**
 * My Flow settings: public name, what others can see, hiding from public
 * boards, alerts, and deleting every My Flow position and setting.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { HANDLE_MESSAGES, handleProblem, normalizeHandle } from '../../lib/flowHandles.js';
import { useMyFlow } from './myFlowCtx.js';
import { useMyFlowStyles } from './myFlowCss.js';

const ALERTS = [
  ['locks', 'When a play you tailed or faded locks, or we drop it'],
  ['results', 'Results, win or lose'],
  ['weekly', 'Sunday night: your week against the board'],
];

export default function MyFlowSettings({ onClose }) {
  useMyFlowStyles();
  const flow = useMyFlow();
  const [name, setName] = useState(flow?.handle || '');
  const [nameMsg, setNameMsg] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!flow) return null;
  const prefs = flow.prefs || {};
  const alerts = prefs.alerts || {};
  const saveName = async () => {
    const problem = handleProblem(name);
    if (problem) { setNameMsg(HANDLE_MESSAGES[problem]); return; }
    const h = normalizeHandle(name);
    try {
      await flow.saveHandle(h);
      setName(h);
      setNameMsg('Saved.');
    } catch (e) {
      setNameMsg(HANDLE_MESSAGES[e?.message] || 'Could not save. Try again.');
    }
  };
  const wipe = async () => {
    await flow.deleteAll();
    onClose();
    flow.showToast('Your My Flow positions and settings are deleted.', null);
  };

  return createPortal(
    <div className="sfm">
      <div className="sfm-scrim" onClick={onClose} />
      <div className="sfm-sheet" role="dialog" aria-modal="true" aria-label="My Flow settings">
        <div className="sfm-grab" />
        <div className="sfm-row"><b style={{ fontSize: 18 }}>My Flow settings</b><button type="button" className="sfm-btn sfm-mini" onClick={onClose}>Done</button></div>

        <div className="sfm-k" style={{ marginTop: 16 }}>Your public name</div>
        <div className="sfm-row" style={{ gap: 8, marginTop: 6 }}>
          <input className="sfm-input wide" value={name} maxLength={20} onChange={(e) => { setName(e.target.value); setNameMsg(null); }} aria-label="Public name" />
          <button type="button" className="sfm-btn sfm-mini" onClick={saveName} disabled={name === flow.handle}>Save</button>
        </div>
        <div className="sfm-meta" style={{ marginTop: 6 }}>{nameMsg || 'Shown on leaderboards and share images. Never your real name or email.'}</div>

        <div className="sfm-k" style={{ marginTop: 18 }}>What others can see</div>
        <div className="sfm-sub" style={{ marginTop: 6 }}>
          Your public name, record, and positions after their games start. Open positions, your unit size and your settings stay private.
        </div>
        <label className="sfm-row sfm-switchrow">
          <span>Hide me from public leaderboards</span>
          <input type="checkbox" checked={!!prefs.hidden} onChange={(e) => flow.setPrefs({ ...prefs, hidden: e.target.checked })} />
        </label>

        <div className="sfm-k" style={{ marginTop: 18 }}>Alerts for your positions</div>
        {ALERTS.map(([k, label]) => (
          <label key={k} className="sfm-row sfm-switchrow">
            <span>{label}</span>
            <input type="checkbox" checked={alerts[k] !== false} onChange={(e) => flow.setPrefs({ ...prefs, alerts: { ...alerts, [k]: e.target.checked } })} />
          </label>
        ))}
        <div className="sfm-meta" style={{ marginTop: 6 }}>Sent to devices where lock alerts are on. Not sent during the preview yet.</div>

        <div className="sfm-k" style={{ marginTop: 18 }}>Your data</div>
        {confirmDelete ? (
          <div className="sfm-danger">
            <span>This deletes every tail, fade, result and setting in My Flow. It cannot be undone.</span>
            <div className="sfm-row" style={{ gap: 8, marginTop: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="sfm-btn sfm-mini" onClick={() => setConfirmDelete(false)}>Keep my data</button>
              <button type="button" className="sfm-btn sfm-mini bad" onClick={wipe}>Delete everything</button>
            </div>
          </div>
        ) : (
          <button type="button" className="sfm-btn sfm-mini bad" style={{ marginTop: 8 }} onClick={() => setConfirmDelete(true)}>Delete my My Flow data</button>
        )}
      </div>
    </div>,
    document.body,
  );
}
