/**
 * One-time note on the plays page explaining Tail / Fade. Shown only while
 * My Flow is on and until the member closes it.
 */
import { useState } from 'react';
import { useMyFlow } from './myFlowCtx.js';
import { useMyFlowStyles } from './myFlowCss.js';

const KEY = 'sf_my_flow_hint_seen';

export default function MyFlowHint() {
  useMyFlowStyles();
  const flow = useMyFlow();
  const [seen, setSeen] = useState(() => {
    try { return window.localStorage.getItem(KEY) === '1'; } catch { return false; }
  });
  if (!flow || seen) return null;
  const close = () => {
    setSeen(true);
    try { window.localStorage.setItem(KEY, '1'); } catch { /* private mode */ }
  };
  return (
    <div className="sfm sfm-hint" role="note">
      <span>
        <b>New:</b> tap the fin to tail a play at our stake. Hold it to change the stake, or tap the arrow to fade.
        Everything you tail or fade is graded in My Flow.
      </span>
      <button type="button" className="sfm-btn" onClick={close}>Got it</button>
    </div>
  );
}
