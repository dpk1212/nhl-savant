/**
 * Numbers behind the two pictures on the phone paywall: the season line and
 * the grid of recent results. Both read graded picks the caller has already
 * narrowed to the public record, so they always agree with the headline.
 */

const byDate = (a, b) => String(a.date).localeCompare(String(b.date));

/** Running profit at the end of each day, oldest first, starting from 0. */
export function proofSeries(picks) {
  if (!Array.isArray(picks) || picks.length === 0) return [];
  const sorted = picks.filter((p) => p && p.date).slice().sort(byDate);
  const days = [0];
  let cum = 0;
  let last = null;
  for (const p of sorted) {
    cum += Number(p.profit) || 0;
    if (p.date !== last) {
      days.push(+cum.toFixed(2));
      last = p.date;
    } else {
      days[days.length - 1] = +cum.toFixed(2);
    }
  }
  return days.length > 1 ? days : [];
}

/** The last n results, oldest first: 'W', 'L' or 'P'. */
export function lastResults(picks, n = 90) {
  if (!Array.isArray(picks) || picks.length === 0) return [];
  const mark = { WIN: 'W', LOSS: 'L', PUSH: 'P' };
  const out = picks
    .filter((p) => p && p.date && mark[p.outcome])
    .slice()
    .sort(byDate)
    .map((p) => mark[p.outcome]);
  return out.slice(Math.max(0, out.length - n));
}

/**
 * The season line as SVG paths inside a w × h box. `zeroY` is where 0 sits,
 * or null when the whole line is on one side of it.
 */
export function chartPaths(series, w = 300, h = 80, pad = 4) {
  if (!Array.isArray(series) || series.length < 2) return null;
  const lo = Math.min(...series);
  const hi = Math.max(...series);
  const span = hi - lo || 1;
  const x = (i) => pad + (i / (series.length - 1)) * (w - pad * 2);
  const y = (v) => pad + (1 - (v - lo) / span) * (h - pad * 2);
  const pts = series.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const line = `M${pts.join(' L')}`;
  const area = `${line} L${x(series.length - 1).toFixed(1)},${h} L${x(0).toFixed(1)},${h} Z`;
  const lastV = series[series.length - 1];
  return {
    line,
    area,
    end: { x: +x(series.length - 1).toFixed(1), y: +y(lastV).toFixed(1) },
    zeroY: lo < 0 && hi > 0 ? +y(0).toFixed(1) : null,
  };
}
