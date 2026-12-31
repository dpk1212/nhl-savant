import { memo } from 'react';
import TeamCrest from '../cards/TeamCrest.jsx';
import { BookLogo } from '../cards/bookLogo.jsx';
import { fmtCents, fmtLine, fmtOdds, fmtStart, fmtTotalLine, sportName } from '../../../lib/signalsBoard.js';
import { Flash, Pips } from './signalBits.jsx';

/** One game in the list, read for the chosen market. */
function SignalRow({ row, read, head, on, onOpen, now, quiet = false }) {
  const L = read.leanSide;
  const { names, sport } = row;
  const matchup = `${names.away} @ ${names.home}`;
  const when = row.day === 'live' ? null : fmtStart(row.startMs, now);
  const total = read.market === 'total';
  const fmt = total ? fmtTotalLine : fmtLine;

  if (quiet || !L) {
    return (
      <button type="button" className={`sfs-row quiet${on ? ' on' : ''}`} onClick={() => onOpen(row.key)} data-testid="signals-row">
        <span className="a">
          <span className="sfs-tile">{sport}</span>
          <span className="m">
            <b>{matchup}</b>
            <span>{row.day === 'live' ? 'Live' : when || 'Time to come'}{L ? ` · leans ${L.label}` : ''}</span>
          </span>
          {head ? <span className="u"><b>{head.big}</b><em>{head.cap}</em></span> : null}
        </span>
      </button>
    );
  }

  const bestLine = !read.market || read.market === 'ml' || L.bestLine == null || L.bestLine === L.line ? null : fmt(L.bestLine);
  return (
    <button type="button" className={on ? 'sfs-row on' : 'sfs-row'} onClick={() => onOpen(row.key)} aria-pressed={on} data-testid="signals-row">
      <span className="a">
        {total
          ? <span className="sfs-tile" style={{ fontSize: 16 }}>{L.key === 'over' ? 'O' : 'U'}</span>
          : L.key === 'draw' ? <span className="sfs-tile">X</span> : <TeamCrest name={L.full} sport={sport} size={38} />}
        <span className="m">
          <b>{L.label}</b>
          <span>{sportName(sport)} · {matchup}</span>
        </span>
        {head ? (
          <span className="u">
            <b>{head.big}</b>
            <em>{head.cap}</em>
            <Pips met={read.met} of={read.of} small />
          </span>
        ) : <span className="u"><Pips met={read.met} of={read.of} small /></span>}
      </span>
      <span className="b">
        {L.best != null ? (
          <span className="sfs-px" title={L.bestBook ? `Best major book, ${L.bestBook}` : 'Best major book'}>
            {L.bestBook ? <span className="lg"><BookLogo name={L.bestBook} size={16} /></span> : null}
            {bestLine ? `${bestLine} ` : ''}{fmtOdds(L.best)}
          </span>
        ) : null}
        {L.fair != null ? <span>Sharp <b>{fmtOdds(L.fair)}</b></span> : null}
        {L.ex != null && L.exNear ? (
          <span className="sfs-ex" title={L.exLive ? 'Exchange price, live' : 'Exchange price'}>
            <i className={L.exLive ? 'sfs-dot on' : 'sfs-dot'} />
            <Flash v={fmtCents(L.ex)}><b>{fmtCents(L.ex)}</b></Flash>
          </span>
        ) : null}
        {row.day === 'live'
          ? <span className="st live"><i className="sfs-dot on" />Live</span>
          : <span className="st">{when}</span>}
      </span>
    </button>
  );
}

export default memo(SignalRow);
