/**
 * The Sharp Flow loader: the fin surfaces, crosses a line of dots, and
 * goes under. The dots light as it passes ("the record is the water").
 * Under it, "Swim with the sharps." from the brand guidelines, outlined
 * so it looks the same before any font has loaded.
 *
 *   <FinLoader />                 the line above
 *   <FinLoader label="Grading" /> your own words, as live text
 *   <FinLoader label={false} />   no words
 *
 * One loader for the whole site. index.html carries a copy that shows
 * before the app has downloaded; scripts/brand/syncBootLoader.mjs writes
 * that copy from this component.
 */
import { useId } from 'react';
import { BRAND, FIN_MARK_PATH, LOADER_LINE } from './brandPaths';
import './brand.css';

const DOTS = 16;
const DOT_X0 = 10;
const DOT_GAP = 12;
const WATER_Y = 48; // the fin shows only above this line
const FIN_W = 42;
const FIN_H = (FIN_W * 0.76) / 0.9;
const PERIOD = 2.4; // seconds; matches brand.css
const LINE_EM = 0.065; // the line's type size, as a share of the loader's width
// Fin centre runs from x=4 to x=196 over one period (see sf-fin-x), so it
// passes over every dot. It is under water at both ends.
const dotDelay = (cx) => `${(((cx - 4) / 192) * PERIOD).toFixed(3)}s`;

export default function FinLoader({ label, fullScreen = false, width = 160, clipId, style }) {
  const autoId = useId();
  const id = clipId || `sf-clip-${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const ownWords = typeof label === 'string' && label.trim() !== '';
  const lineScale = (width * LINE_EM) / 100; // LOADER_LINE is drawn at 100 units per em
  return (
    <div
      className={`sf-loader${fullScreen ? ' sf-loader--screen' : ''}`}
      role="status"
      aria-label={ownWords ? label : 'Loading'}
      style={style}
    >
      <svg className="sf-loader__art" viewBox="0 0 200 64" width={width} height={(width * 64) / 200} aria-hidden="true">
        <defs>
          <clipPath id={id}>
            <rect x="-30" y="0" width="260" height={WATER_Y} />
          </clipPath>
        </defs>
        {Array.from({ length: DOTS }, (_, i) => {
          const cx = DOT_X0 + i * DOT_GAP;
          return <circle key={cx} className="sf-loader__dot" cx={cx} cy="56" r="2.4" fill={BRAND.cream} style={{ '--sf-d': dotDelay(cx) }} />;
        })}
        <g clipPath={`url(#${id})`}>
          <g className="sf-loader__x">
            <g className="sf-loader__y">
              <svg x="0" y={WATER_Y - FIN_H} width={FIN_W} height={FIN_H} viewBox="0 0 100 100" preserveAspectRatio="none">
                <path d={FIN_MARK_PATH} fill={BRAND.gold} />
              </svg>
            </g>
          </g>
        </g>
      </svg>
      {ownWords ? <div className="sf-loader__label">{label}</div> : null}
      {label === undefined ? (
        <svg
          className="sf-loader__line"
          viewBox={`0 0 ${LOADER_LINE.width} ${LOADER_LINE.height}`}
          width={LOADER_LINE.width * lineScale}
          height={LOADER_LINE.height * lineScale}
          aria-hidden="true"
        >
          <path d={LOADER_LINE.d} fill={BRAND.mist} />
        </svg>
      ) : null}
    </div>
  );
}
