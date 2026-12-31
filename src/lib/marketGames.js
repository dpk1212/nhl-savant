/**
 * Every game on the prediction markets, Polymarket and Kalshi merged: price,
 * volume, the money and ticket split, and the large trades. Moved here
 * unchanged from pages/SharpFlow.jsx so the Signals page and its preview
 * read the same games the rest of Sharp Flow does.
 */
import { flipUFCGameKey } from '../../scripts/lib/ufcFighters.js';
import { resolveOutcomeSide } from '../utils/teamNameMapper.js';

export function buildGameData(polyData, kalshiData) {
  const games = [];

  const processSport = (sport) => {
    const polyGames = polyData?.[sport] || {};
    const kalshiGames = kalshiData?.[sport] || {};
    const allKeys = new Set([...Object.keys(polyGames), ...Object.keys(kalshiGames)]);

    for (const key of allKeys) {
      if (sport === 'UFC') {
        const flip = flipUFCGameKey(key);
        if (flip && allKeys.has(flip)) {
          if (!polyGames[key] && polyGames[flip]) continue;
          if (polyGames[key] && polyGames[flip] && key > flip) continue;
          if (!polyGames[key] && !polyGames[flip] && key > flip) continue;
        }
      }
      const poly = polyGames[key];
      const kalshi = kalshiGames[key];

      const awayProb = poly?.awayProb ?? kalshi?.awayProb ?? null;
      const homeProb = poly?.homeProb ?? kalshi?.homeProb ?? null;
      // 3-way (soccer): draw is a third priced outcome on the same game
      const drawProb = poly?.drawProb ?? null;
      const polyVol = poly?.volume24h || 0;
      const kalshiVol = kalshi?.volume24h || 0;
      const volume = polyVol + kalshiVol;

      const polyFlow = poly || {};
      const kalshiFlow = kalshi?.tradeFlow || {};
      const polyTrades = poly?.tradeCount || 0;
      const polyCash = poly?.sampleCash || 0;
      const kTrades = kalshiFlow?.tradeCount || 0;
      const kCash = kalshiFlow?.sampleCash || 0;
      const totalTrades = polyTrades + kTrades;
      const totalCash = polyCash + kCash;

      // 3-way (soccer): home% is NOT the complement of away% (draw holds the
      // remainder), so use Polymarket's per-side percentages directly.
      const isThreeWay = sport === 'SOC';
      const awayTicketPct = isThreeWay ? (polyFlow.awayTicketPct || 0) : totalTrades > 0
        ? Number(((((polyFlow.awayTicketPct || 0) / 100 * polyTrades) + ((kalshiFlow.awayTicketPct || 0) / 100 * kTrades)) / totalTrades * 100).toFixed(1))
        : polyFlow.awayTicketPct || kalshiFlow.awayTicketPct || 0;
      const homeTicketPct = isThreeWay ? (polyFlow.homeTicketPct || 0) : totalTrades > 0 ? Number((100 - awayTicketPct).toFixed(1)) : polyFlow.homeTicketPct || kalshiFlow.homeTicketPct || 0;
      const awayMoneyPct = isThreeWay ? (polyFlow.awayMoneyPct || 0) : totalCash > 0
        ? Number(((((polyFlow.awayMoneyPct || 0) / 100 * polyCash) + ((kalshiFlow.awayMoneyPct || 0) / 100 * kCash)) / totalCash * 100).toFixed(1))
        : polyFlow.awayMoneyPct || kalshiFlow.awayMoneyPct || 0;
      const homeMoneyPct = isThreeWay ? (polyFlow.homeMoneyPct || 0) : totalCash > 0 ? Number((100 - awayMoneyPct).toFixed(1)) : polyFlow.homeMoneyPct || kalshiFlow.homeMoneyPct || 0;

      const away = poly?.awayTeam || key.split('_')[0]?.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b\w/g, c => c.toUpperCase()) || '';
      const home = poly?.homeTeam || key.split('_').slice(1).join('_')?.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b\w/g, c => c.toUpperCase()) || '';

      const polyWhales = poly?.whales?.topTrades || [];
      const kalshiWhales = kalshi?.whales?.topTrades || [];
      const whaleCount = (poly?.whales?.count || 0) + (kalshi?.whales?.count || 0);
      const whaleCash = (poly?.whales?.totalCash || 0) + (kalshi?.whales?.totalCash || 0);

      const allWhales = [
        ...polyWhales.map(t => ({ ...t, source: 'Polymarket', sport, away, home })),
        ...kalshiWhales.map(t => ({ ...t, source: 'Kalshi', sport, away, home })),
      ].sort((a, b) => b.amount - a.amount);

      // Price movement
      const polyHistory = poly?.priceHistory;
      const kalshiHistory = kalshi?.priceHistory;
      const priceChange = polyHistory?.change ?? kalshiHistory?.change ?? null;
      const priceOpen = polyHistory?.open ?? kalshiHistory?.open ?? null;
      const priceCurrent = polyHistory?.current ?? kalshiHistory?.current ?? null;

      // Whale direction analysis
      let whaleBuyAway = 0, whaleBuyHome = 0, whaleSellAway = 0, whaleSellHome = 0;
      let whaleCashAway = 0, whaleCashHome = 0;
      for (const w of allWhales) {
        const side = resolveOutcomeSide(w.outcome, away, home);
        // SOC: Draw whales and unattributed No-side trades carry no
        // away/home direction — exclude from the 2-way whale tally.
        if (sport === 'SOC' && side === null) continue;
        const isAway = side === 'away';
        if (w.side === 'BUY') {
          if (isAway) { whaleBuyAway++; whaleCashAway += w.amount; }
          else { whaleBuyHome++; whaleCashHome += w.amount; }
        } else {
          if (isAway) whaleSellAway++;
          else whaleSellHome++;
        }
      }
      const whaleDirection = whaleCashAway > whaleCashHome ? 'away' : whaleCashHome > whaleCashAway ? 'home' : null;

      const ticketDivergence = Math.abs(awayTicketPct - awayMoneyPct);

      // Most recent trade timestamp (for "Starting Soon" sort — active games bubble up)
      const latestTradeTs = allWhales.length > 0
        ? Math.max(...allWhales.map(w => w.ts || 0))
        : 0;

      // Price move is tracked on the away team's price
      // Positive = away team's odds improving, Negative = away team's odds dropping (home improving)
      const priceMovedTeam = priceChange > 0 ? away : priceChange < 0 ? home : null;

      // Spread and total market data (Polymarket + Kalshi)
      const polySpread = poly?.polySpread || null;
      const polyTotal = poly?.polyTotal || null;
      const kalshiSpreads = kalshi?.spreads || null;
      const kalshiTotals = kalshi?.totals || null;

      games.push({
        key, sport, away, home, awayProb, homeProb, drawProb, volume,
        awayTicketPct, homeTicketPct, awayMoneyPct, homeMoneyPct,
        drawMoneyPct: poly?.drawMoneyPct ?? null,
        drawTicketPct: poly?.drawTicketPct ?? null,
        totalTrades, totalCash, whaleCount, whaleCash,
        allWhales, ticketDivergence,
        priceChange, priceOpen, priceCurrent, priceMovedTeam,
        whaleDirection, whaleCashAway, whaleCashHome,
        whaleBuyAway, whaleBuyHome,
        polyVol, kalshiVol, latestTradeTs,
        polySpread, polyTotal, kalshiSpreads, kalshiTotals,
      });
    }
  };

  processSport('CBB');
  processSport('CFB');
  processSport('NHL');
  processSport('MLB');
  processSport('NBA');
  processSport('SOC');
  processSport('UFC');
  processSport('WNBA');
  processSport('NFL');
  processSport('ATP');
  processSport('CS2');
  processSport('LOL');

  games.sort((a, b) => b.volume - a.volume);
  return games;
}
