/**
 * Our own record, cut the ways the locked card shows it: by stake level, by
 * sport and market, and both together. Staked and graded plays only, over
 * the 14 days that end yesterday (Eastern). Today's grades stay out so the
 * numbers do not move while a member is reading them. Display only.
 */
import { stakeLevel } from './stakeLevel.js';

const DAY_MS = 86400000;
const OUTCOME = { WIN: 'W', LOSS: 'L', PUSH: 'P' };

function etDate(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(ms));
}

function shiftDate(dateStr, days) {
  return new Date(Date.parse(`${dateStr}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function blank() {
  return { w: 0, l: 0, p: 0, n: 0, units: 0, staked: 0, seq: '' };
}

function add(cell, mark, profit, units) {
  if (mark === 'W') cell.w += 1;
  else if (mark === 'L') cell.l += 1;
  else cell.p += 1;
  cell.n += 1;
  cell.units += profit;
  cell.staked += units;
  cell.seq += mark;
}

export function cellKey(sport, marketType) {
  return `${String(sport || '').toUpperCase()}|${String(marketType || 'ml').toLowerCase()}`;
}

export function summarizeRecords(picks, now = Date.now(), days = 14) {
  const today = etDate(now);
  const from = shiftDate(today, -days);
  const to = shiftDate(today, -1);
  const out = { from, to, days, all: blank(), byLevel: {}, byCell: {}, byCellLevel: {} };
  const rows = (Array.isArray(picks) ? picks : [])
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p && typeof p.date === 'string' && p.date >= from && p.date <= to)
    .sort((a, b) => (a.p.date < b.p.date ? -1 : a.p.date > b.p.date ? 1 : a.i - b.i));
  for (const { p } of rows) {
    const mark = OUTCOME[String(p.outcome || '').toUpperCase()];
    const units = Number(p.units);
    const lv = stakeLevel(units);
    if (!mark || !lv) continue;
    const profit = Number.isFinite(Number(p.profit)) ? Number(p.profit) : 0;
    const cell = cellKey(p.sport, p.marketType);
    const cellLevel = `${cell}|${lv.level}`;
    add(out.all, mark, profit, units);
    add((out.byLevel[lv.level] ||= blank()), mark, profit, units);
    add((out.byCell[cell] ||= blank()), mark, profit, units);
    add((out.byCellLevel[cellLevel] ||= blank()), mark, profit, units);
  }
  return out;
}

/** 10–6–1. The push count shows only when there is one. */
export function recordLabel(cell) {
  if (!cell || !cell.n) return null;
  return `${cell.w}\u2013${cell.l}${cell.p ? `\u2013${cell.p}` : ''}`;
}

/** +5.9u */
export function unitsLabel(cell) {
  if (!cell || !cell.n) return null;
  const u = Math.round(cell.units * 10) / 10;
  return `${u > 0 ? '+' : u < 0 ? '\u2212' : ''}${Math.abs(u).toFixed(1)}u`;
}

const MARKET_WORD = { ml: 'moneylines', spread: 'spreads', total: 'totals' };
const MARKET_SHORT = { ml: 'ML', spread: 'spreads', total: 'totals' };

export function marketLabel(sport, marketType, short = false) {
  const mt = String(marketType || 'ml').toLowerCase();
  const word = (short ? MARKET_SHORT : MARKET_WORD)[mt] || mt;
  return `${String(sport || '').toUpperCase()} ${word}`.trim();
}

let snapshot = null;
const listeners = new Set();

export function publishCardRecords(picks, now = Date.now()) {
  snapshot = summarizeRecords(picks, now);
  listeners.forEach((fn) => fn());
}

export function getCardRecords() {
  return snapshot;
}

export function subscribeCardRecords(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
