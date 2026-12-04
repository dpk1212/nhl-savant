/**
 * Sharp Flow logo pieces, drawn from the brand guidelines' own vectors.
 * The wordmark is outlined Inter ExtraBold, so it never falls back to
 * another font. Use these; do not retype or redraw the logo.
 */
import { BRAND, FIN_MARK_ASPECT, FIN_MARK_PATH, FIN_TILE_PATH, WORDMARK } from './brandPaths';

/** The fin alone. `width` in px; height follows the guide's 0.9 : 0.76 proportion. */
export function FinMark({ width = 24, color = BRAND.gold, style, ...rest }) {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      width={width}
      height={width / FIN_MARK_ASPECT}
      aria-hidden="true"
      style={{ flex: 'none', display: 'inline-block', ...style }}
      {...rest}
    >
      <path d={FIN_MARK_PATH} fill={color} />
    </svg>
  );
}

/** The fin tile: gold tile, navy fin, 22% corner radius. Minimum 16px. */
export function FinTile({ size = 32, tile = BRAND.gold, fin = BRAND.navy, style, ...rest }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" style={{ flex: 'none', display: 'block', ...style }} {...rest}>
      <rect width="100" height="100" rx="22" fill={tile} />
      <path d={FIN_TILE_PATH} fill={fin} />
    </svg>
  );
}

/** SH[fin]RP FLOW. `height` in px is the height of the letters' line (fin top to baseline). Minimum 120px wide. */
export function Wordmark({ height = 22, color = BRAND.cream, finColor = BRAND.gold, style, ...rest }) {
  const { width, height: h, sh, rpFlow, fin } = WORDMARK;
  return (
    <svg
      viewBox={`0 0 ${width} ${h}`}
      width={(height * width) / h}
      height={height}
      role="img"
      aria-label="Sharp Flow"
      style={{ flex: 'none', display: 'block', ...style }}
      {...rest}
    >
      <path d={sh} fill={color} />
      <path d={rpFlow} fill={color} />
      <svg x={fin.x} y={fin.y} width={fin.width} height={fin.height} viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={FIN_MARK_PATH} fill={finColor} />
      </svg>
    </svg>
  );
}
