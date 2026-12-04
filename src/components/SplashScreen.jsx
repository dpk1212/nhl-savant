/**
 * First-visit splash: the fin surfaces, glides into place as the A of
 * SHARP FLOW, the name appears around it, then the tagline.
 * About two seconds; any key, click or tap skips it.
 *
 * No numbers on this screen. Records belong on the record page, where
 * they can be checked.
 */
import { useEffect, useState } from 'react';
import { BRAND, FIN_MARK_PATH, TAGLINE, WORDMARK } from './brand/brandPaths';
import './brand/brand.css';

// The guide's lockup proportions: tagline at 0.35 of the wordmark size, 0.275em below it.
const TAG_SCALE = 0.35;
const TAG_GAP = 27.5;
const ART_W = Math.max(WORDMARK.width, TAGLINE.width * TAG_SCALE);
const ART_H = WORDMARK.height + TAG_GAP + TAGLINE.height * TAG_SCALE;

export default function SplashScreen({ onComplete }) {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let done = false;
    const timers = [];
    const finish = () => {
      if (done) return;
      done = true;
      onComplete();
    };
    timers.push(setTimeout(() => setLeaving(true), 2000));
    timers.push(setTimeout(finish, 2300));

    const skip = (e) => {
      e.preventDefault();
      setLeaving(true);
      timers.push(setTimeout(finish, 300));
    };
    window.addEventListener('keydown', skip);
    window.addEventListener('click', skip);
    window.addEventListener('touchstart', skip);

    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('keydown', skip);
      window.removeEventListener('click', skip);
      window.removeEventListener('touchstart', skip);
    };
  }, [onComplete]);

  const { fin } = WORDMARK;
  return (
    <div className={`sf-splash${leaving ? ' sf-splash--out' : ''}`}>
      <svg className="sf-splash__art" viewBox={`0 0 ${ART_W} ${ART_H}`} role="img" aria-label="Sharp Flow. Follow the money. See the record.">
        <defs>
          <clipPath id="sf-splash-water">
            <rect x="-40" y="-20" width={ART_W + 80} height={WORDMARK.height + 20} />
          </clipPath>
        </defs>
        <path className="sf-splash__sh" d={WORDMARK.sh} fill={BRAND.cream} />
        <path className="sf-splash__rp" d={WORDMARK.rpFlow} fill={BRAND.cream} />
        <g clipPath="url(#sf-splash-water)">
          <g className="sf-splash__x">
            <g className="sf-splash__y">
              <svg x={fin.x} y={fin.y} width={fin.width} height={fin.height} viewBox="0 0 100 100" preserveAspectRatio="none">
                <path d={FIN_MARK_PATH} fill={BRAND.gold} />
              </svg>
            </g>
          </g>
        </g>
        <g className="sf-splash__tag" transform={`translate(0 ${WORDMARK.height + TAG_GAP}) scale(${TAG_SCALE})`}>
          <path d={TAGLINE.d} fill={BRAND.mist} />
        </g>
      </svg>
    </div>
  );
}
