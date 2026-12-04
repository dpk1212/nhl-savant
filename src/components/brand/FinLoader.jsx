/**
 * The Sharp Flow loader: the fin surfaces, crosses a line of dots, and
 * goes under. The dots light as it passes ("the record is the water").
 *
 * One loader for the whole site. index.html carries a copy that shows
 * before the app has downloaded; scripts/brand/syncBootLoader.mjs writes
 * that copy from this component.
 */
import { useId } from 'react';
import { BRAND, FIN_MARK_PATH } from './brandPaths';
import './brand.css';

const DOTS = 16;
const DOT_X0 = 10;
const DOT_GAP = 12;
const WATER_Y = 48; // the fin shows only above this line
const FIN_W = 42;
const FIN_H = (FIN_W * 0.76) / 0.9;
const PERIOD = 2.4; // seconds; matches brand.css
// Fin centre runs from x=4 to x=196 over one period (see sf-fin-x), so it
// passes over every dot. It is under water at both ends.
const dotDelay = (cx) => `${(((cx - 4) / 192) * PERIOD).toFixed(3)}s`;

export default function FinLoader({ label, fullScreen = false, width = 160, clipId, style }) {
  const autoId = useId();
  const id = clipId || `sf-clip-${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <div
      className={`sf-loader${fullScreen ? ' sf-loader--screen' : ''}`}
      role="status"
      aria-label={label || 'Loading'}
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
      {label ? <div className="sf-loader__label">{label}</div> : null}
    </div>
  );
}
