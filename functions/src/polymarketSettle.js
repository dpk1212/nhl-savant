/**
 * Closed Polymarket match moneyline. Same gate the GitHub grader uses.
 * One outcome at 1 and the rest at 0 is a settlement. Every outcome at
 * 0.5 is a void. Anything still trading stays ungraded.
 */

function asList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function settledMoneyline(event) {
  if (!event) return null;
  const markets = Array.isArray(event.markets) ? event.markets : [];
  const ml = markets.find((m) => String(m?.sportsMarketType || "").toLowerCase() === "moneyline" && (m.closed === true || m.closed === "true"));
  if (!ml) return null;
  const outcomes = asList(ml.outcomes).map((name) => String(name || "").trim());
  const prices = asList(ml.outcomePrices).map((price) => Number(price));
  if (outcomes.length < 2 || outcomes.length !== prices.length) return null;
  if (outcomes.some((name) => !name) || prices.some((price) => !Number.isFinite(price))) return null;
  const winners = outcomes.filter((name, i) => prices[i] >= 0.99);
  const losers = outcomes.filter((name, i) => prices[i] <= 0.01);
  if (winners.length === 1 && losers.length === outcomes.length - 1) return { winner: winners[0] };
  if (prices.every((price) => Math.abs(price - 0.5) < 0.001)) return { voided: true };
  return null;
}

function mainSlug(sport, slug) {
  const s = String(slug || "").toLowerCase();
  if (sport === "ATP") {
    if (!s.startsWith("atp-") || s.startsWith("atp-doubles")) return "";
    if (!/^atp-.+-\d{4}-\d{2}-\d{2}$/.test(s)) return "";
    if (/completed-match|set-winner|first-set|set-total|match-total|set-handicap|game-handicap|handicap|qualify|doubles|totals-/i.test(s)) return "";
    return s;
  }
  if (sport === "CS2" || sport === "LOL") {
    if (!/^(cs2|lol)-.+-\d{4}-\d{2}-\d{2}$/.test(s)) return "";
    return s;
  }
  return "";
}

function tokens(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1);
}

function sameName(a, b) {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.length || !right.length) return false;
  if (left.join("") === right.join("")) return true;
  if (left.length < 2 || right.length < 2) return false;
  return left[0] === right[0] && left[left.length - 1] === right[right.length - 1];
}

function gameFromSettlement(pick, settlement) {
  if (!settlement) return null;
  if (settlement.voided) return { awayScore: 0, homeScore: 0, voided: true };
  const winner = settlement.winner;
  if (!winner) return null;
  const away = sameName(winner, pick.away) && !sameName(winner, pick.home);
  const home = sameName(winner, pick.home) && !sameName(winner, pick.away);
  if (away) return { awayScore: 1, homeScore: 0, voided: false };
  if (home) return { awayScore: 0, homeScore: 1, voided: false };
  return null;
}

module.exports = {
  settledMoneyline,
  mainSlug,
  gameFromSettlement,
};
