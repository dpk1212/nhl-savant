/**
 * Kalshi trades → who the money and the tickets are on.
 *
 * One tally per market type. Moneyline trades make the moneyline split and
 * spread trades make the spread split. They are never added together: a
 * bet on a team to cover is not a bet on that team to win.
 *
 * A trade counts for the side the taker bought. Yes on a team's market is
 * that team. No is the other team. Dollars are contracts times the price
 * the taker paid.
 */

export const KALSHI_WHALE_MIN = 100;

export function newFlow() {
  return { awayTickets: 0, homeTickets: 0, awayCash: 0, homeCash: 0 };
}

/**
 * Add one market's trades to a tally.
 * `yesTeam` is the side a Yes buys ('away' or 'home').
 * Trades of `whaleMin` dollars or more are pushed onto `big`, tagged with
 * `marketType` when one is given.
 */
export function addTrades(flow, trades, yesTeam, {
  awayName = 'away', homeName = 'home', big = null, marketType = null, whaleMin = KALSHI_WHALE_MIN,
} = {}) {
  const noTeam = yesTeam === 'away' ? 'home' : 'away';
  for (const t of trades || []) {
    const count = parseFloat(t.count_fp || '0');
    const yesPrice = parseFloat(t.yes_price_dollars || '0');
    const noPrice = parseFloat(t.no_price_dollars || '0');
    const isYes = t.taker_side === 'yes';
    const cash = isYes ? count * yesPrice : count * noPrice;
    const team = isYes ? yesTeam : noTeam;

    if (team === 'away') { flow.awayTickets++; flow.awayCash += cash; } else { flow.homeTickets++; flow.homeCash += cash; }

    if (big && cash >= whaleMin) {
      big.push({
        amount: Math.round(cash),
        side: 'BUY',
        outcome: team === 'away' ? awayName : homeName,
        price: Math.round((isYes ? yesPrice : noPrice) * 100),
        ts: t.created_time ? new Date(t.created_time).getTime() : null,
        ...(marketType ? { marketType } : {}),
      });
    }
  }
  return flow;
}

/** The published split for one tally, or null when it has no trades. */
export function flowSplit(flow) {
  const tickets = flow.awayTickets + flow.homeTickets;
  const cash = flow.awayCash + flow.homeCash;
  if (tickets <= 0) return null;
  return {
    awayTicketPct: Number((flow.awayTickets / tickets * 100).toFixed(1)),
    homeTicketPct: Number((flow.homeTickets / tickets * 100).toFixed(1)),
    awayMoneyPct: cash > 0 ? Number((flow.awayCash / cash * 100).toFixed(1)) : 0,
    homeMoneyPct: cash > 0 ? Number((flow.homeCash / cash * 100).toFixed(1)) : 0,
    tradeCount: tickets,
    sampleCash: Math.round(cash),
  };
}

/**
 * The big trades kept on a game: the ten largest of each market, largest
 * first, so one busy market cannot push the others off the list.
 */
export function topBigTrades(big, each = 10) {
  const sorted = [...big].sort((a, b) => b.amount - a.amount);
  const pick = (type) => sorted.filter((t) => (t.marketType || 'ml') === type).slice(0, each);
  return [...pick('ml'), ...pick('spread'), ...pick('total')].sort((a, b) => b.amount - a.amount);
}
