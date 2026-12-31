/**
 * LockedCardStates — production LockedPositionCardView fixtures.
 * Open at #/locked-card-states.
 */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import Navigation from '../Navigation';
import { publishCardRecords } from '../../lib/cardRecords.js';
import { LockedPositionCardView } from '../sharpFlow/cards/PositionCards';
import LockedPlayList from '../sharpFlow/LockedPlayList.jsx';
import LockedPlayRow from '../sharpFlow/cards/LockedPlayRow.jsx';
import LockedMobileTop, { SharpFlowMobileNav } from '../sharpFlow/LockedMobileTop';
import { MyFlowProvider } from '../myFlow/MyFlowContext.jsx';
import TailFadeControl from '../myFlow/TailFadeControl.jsx';
import MyFlowPage from '../myFlow/MyFlowPage.jsx';
import { etDate, makeHandle } from '../../lib/myFlow.js';
import { buildBoard } from '../../lib/myFlowBoard.js';
import { proofFromFace } from '../../lib/shareProof.js';
import { SharpFlowPaywall } from '../../pages/SharpFlow';
import LockedFilterBar from '../sharpFlow/LockedFilterBar';
import { defaultLockedFilter, describeLockedSlate } from '../../lib/lockedFilter.js';
import { normalizeWalletShort } from '../../lib/mySharps.js';
import { shortTeamNick } from '../../utils/teamIdentity.js';
import SignalsBoard from '../sharpFlow/signals/SignalsBoard.jsx';
import { buildGameData } from '../../lib/marketGames.js';

const tape = (day, marks) => marks.split('').map((mark, i) => ({
  date: `2026-10-${String(day + i).padStart(2, '0')}`,
  won: mark === 'W' ? 1 : 0,
}));

const now = Date.now();
const H = 36e5;
const t0 = now - 8 * H;

const pinPath = (open, mid, close, max = 1900) => ([
  { t: t0 / 1000, odds: open, max: Math.round(max * 0.55) },
  { t: (t0 + 2.5 * H) / 1000, odds: mid, max: Math.round(max * 0.7) },
  { t: (t0 + 5 * H) / 1000, odds: close, max },
  { t: (t0 + 7 * H) / 1000, odds: close - 2, max },
]);

const leadTrust = {
  short: 'eeabaf',
  proven: true,
  whitelisted: true,
  whitelist: 'CONFIRMED',
  invested: 5400,
  sizeRatio: 1.6,
  displaySizeRatio: 1.6,
  hardMarket: true,
  priorClvPct: 61,
  roi: 26,
  wr: 73,
  record: '11-4',
  sport: 'NFL',
  trustScore: 4600,
  trust: {
    record: '8-3',
    banger: { label: '+60% ROI', tone: 'hot', kind: 'roi', score: 2060 },
    secondary: ['8-3', '73% WR'],
    bookKind: 'positions',
  },
  trustBook: {
    record: '8-3', wr: 73, roi: 60, dollarRoi: 48, kind: 'positions', n: 11,
  },
  bookPnl: 8400,
  l30Roi: 26,
  recent: tape(8, 'WLWWLWWW'),
};

/** Both-side board for battle bars (FULL / LOSERS / CONFIRMED+HC). */
const showcaseBoard = [
  { ...leadTrust, side: 'ours' },
  {
    short: 'flat01', side: 'ours', proven: true, whitelisted: true, whitelist: 'FLAT',
    invested: 2100, sizeRatio: 0.9, displaySizeRatio: 0.9,
    record: '8-7', wr: 53, roi: 4, priorClvPct: 51,
    bookPnl: 1100,
    l30Roi: 4,
    recent: tape(9, 'LWLWWLW'),
  },
  {
    short: 'lose9a', side: 'against', proven: false, whitelisted: false, whitelist: 'WR50',
    invested: 1800, sizeRatio: 0.4, displaySizeRatio: 0.4,
    record: '5-12', wr: 29, roi: -24, priorClvPct: 36,
  },
];

const contestedBoard = [
  {
    short: 'a91f2c', side: 'ours', invested: 6200,
    sizeRatio: 1.8, displaySizeRatio: 1.8, whitelist: 'CONFIRMED', whitelisted: true, proven: true,
    hardMarket: true, priorClvPct: 58, roi: 22, wr: 67, record: '14-7',
    bookPnl: 18600,
    l30Roi: 22,
    recent: tape(8, 'WWLWWWLW'),
  },
  {
    short: 'b3e811', side: 'ours', proven: true, whitelisted: true, whitelist: 'CONFIRMED',
    invested: 3600, sizeRatio: 1.2, displaySizeRatio: 1.2,
    record: '9-6', wr: 60, roi: 14, priorClvPct: 54,
    bookPnl: 6400,
    l30Roi: 14,
    recent: tape(9, 'WLWWLWL'),
  },
  {
    short: 'flat22', side: 'ours', proven: true, whitelisted: true, whitelist: 'FLAT',
    invested: 1800, sizeRatio: 0.7, displaySizeRatio: 0.7,
    record: '7-6', wr: 54, roi: 3, priorClvPct: 49,
    bookPnl: 900,
    l30Roi: 3,
    recent: tape(11, 'LWWLWL'),
  },
  {
    short: 'c9vs01', side: 'against', proven: true, whitelisted: true, whitelist: 'CONFIRMED',
    invested: 2400, sizeRatio: 1.1, displaySizeRatio: 1.1,
    hardMarket: true, priorClvPct: 52, roi: 12, wr: 63, record: '8-5',
  },
  {
    short: 'lose01', side: 'against', proven: false, whitelisted: false, whitelist: 'WR50',
    invested: 3200, sizeRatio: 0.5, displaySizeRatio: 0.5,
    record: '6-11', wr: 35, roi: -18, priorClvPct: 41,
  },
  {
    short: 'lose02', side: 'ours', proven: false, whitelisted: false, whitelist: 'WR50',
    skillEligible: true,
    invested: 900, sizeRatio: 0.3, displaySizeRatio: 0.3,
    record: '4-9', wr: 31, roi: -22, priorClvPct: 38,
  },
];

const base = {
  sport: 'NFL',
  away: 'New York Jets',
  home: 'Pittsburgh Steelers',
  gameTime: '7:00 PM',
  pickLabel: 'Over 37.5',
  ourMarketLabel: 'Over 37.5',
  ticketLine: 37.5,
  marketType: 'total',
  lockOdds: 100,
  gotOdds: -122,
  heroOdds: 100,
  mainNowLabel: 'flagged at Over 36.5 · -122',
  ticketOffMain: true,
  instrumentVariant: 'ALT',
  peakOdds: -118,
  nowOdds: -120,
  fairLine: -109,
  sharpEntryOdds: -108,
  currentFairOdds: -120,
  bestOdds: -102,
  liveBestOdds: -102,
  clvPct: 1.4,
  units: 5.4,
  toWin: 4.43,
  pathBaseUnits: 1.5,
  unitsPreTape: 1.5,
  tapeAction: 'boost',
  stakePath: 'TOP',
  confirmedOnSide: 1,
  sharpUsd: 7500,
  sideInvested: 7500,
  moneyPct: 81,
  against: { abbr: 'Under', proven: 0, invested: 0 },
  wallets: [leadTrust],
  mapWallets: showcaseBoard,
  boardMoneyFull: { ours: 7500, theirs: 1800, total: 9300, oursPct: 81 },
  boardMoneyLosers: { ours: 0, theirs: 1800, total: 1800, oursPct: 0 },
  boardMoneyConfirmed: { ours: 5400, theirs: 0, total: 5400, oursPct: 100 },
  boardMoneyHcPct: 100,
  boardMoneyHcOurs: 5400,
  boardMoneyNonHcOurs: 0,
  boardMoneySources: { wallets: 7500, exchange: 1800 },
  pinnMax: 2100,
  pinnMovePp: 2.6,
  steam: { show: true, tag: '4.8% open', tagShort: '4.8%', tier: 'gold' },
  pinPath: pinPath(-104, -118, -120, 2100),
  evFlagged: -2.8,
  edge: 14,
  bestBook: 'FanDuel',
  liveBestBook: 'FanDuel',
  books: [
    { name: 'Pinnacle', odds: -109, line: 37.5, sharp: true },
    { name: 'FanDuel', odds: -102, best: true, line: 37.5 },
    { name: 'DraftKings', odds: -126, line: 37.5 },
    { name: 'BetMGM', odds: -120, line: 37.5 },
    { name: 'Circa', odds: -105, line: 37.5 },
    { name: 'Novig', odds: -106, line: 37.5 },
    { name: 'Polymarket', odds: -101, line: 37.5 },
    { name: 'Kalshi', odds: -114, line: 37.5 },
  ],
};

const FIXTURES = [
  {
    title: 'Showcase — GOLD 14-day T5 lead, nobody against',
    f: {
      ...base,
      commenceMs: now + 12 * H,
      gold: true,
      goldTip: '14-day tier-5 lead · nobody tier 5 against',
    },
  },
  {
    title: 'Contested — IN, EDGE 14 does not gold it',
    f: {
      ...base,
      sport: 'NFL',
      away: 'Carolina Panthers',
      home: 'Jacksonville Jaguars',
      gameTime: '7:30 PM',
      pickLabel: 'Jaguars ML',
      ourMarketLabel: 'Jaguars ML',
      marketType: 'ml',
      side: 'home',
      lockOdds: 108,
      gotOdds: 117,
      heroOdds: 108,
      mainNowLabel: null,
      ticketOffMain: false,
      instrumentVariant: 'MAIN',
      units: 5.4,
      toWin: 5.83,
      sharpUsd: 11600,
      sideInvested: 11600,
      moneyPct: 78,
      confirmedOnSide: 2,
      against: { abbr: 'CAR', proven: 1, invested: 5600, avgRoi: -4 },
      wallets: [
        {
          ...leadTrust,
          short: 'a91f2c',
          invested: 6200,
          sizeRatio: 1.8,
          displaySizeRatio: 1.8,
          whitelist: 'CONFIRMED',
          whitelisted: true,
          trust: {
            record: '14-7',
            banger: { label: 'L30 +$18K', tone: 'hot', kind: 'l30pnl', score: 5180 },
            secondary: ['14-7', '67% WR'],
            bookKind: 'positions',
          },
          trustScore: 5700,
        },
        { short: 'b3e811', proven: true, whitelisted: true, whitelist: 'CONFIRMED',
          invested: 3600, sizeRatio: 1.2, displaySizeRatio: 1.2, trustScore: 2100,
          trust: { record: '9-6', banger: { label: '+22% ROI', tone: 'good', kind: 'roi', score: 2022 }, secondary: ['9-6'] } },
      ],
      mapWallets: contestedBoard,
      boardMoneyFull: { ours: 11600, theirs: 9800, total: 21400, oursPct: 54 },
      boardMoneyLosers: { ours: 900, theirs: 7400, total: 8300, oursPct: 11 },
      boardMoneyConfirmed: { ours: 9800, theirs: 2400, total: 12200, oursPct: 80 },
      boardMoneyHcPct: 63,
      boardMoneyHcOurs: 6200,
      boardMoneyNonHcOurs: 3600,
      boardMoneySources: { wallets: 15200, exchange: 6200 },
      fairLine: -135,
      sharpEntryOdds: -135,
      currentFairOdds: -140,
      bestOdds: -130,
      liveBestOdds: -130,
      gotOdds: 117,
      lockOdds: 108,
      evFlagged: 1.2,
      pinnMovePp: -9.4,
      steam: { show: false },
      pinPath: pinPath(-125, -135, -140, 1800),
      commenceMs: now + 12.5 * H,
    },
  },
  {
    title: 'MLB — Source B lead',
    f: {
      ...base,
      sport: 'MLB',
      away: 'Atlanta Braves',
      home: 'Milwaukee Brewers',
      gameTime: '4:11 PM',
      pickLabel: 'Brewers ML',
      marketType: 'ml',
      side: 'home',
      lockOdds: -126,
      gotOdds: -126,
      heroOdds: -126,
      mainNowLabel: null,
      ticketOffMain: false,
      units: 4.0,
      toWin: 3.17,
      tapeAction: 'hold',
      pathBaseUnits: 4.0,
      unitsPreTape: 4.0,
      wallets: [{
        ...leadTrust,
        sport: 'MLB',
        trust: {
          record: '22-14',
          banger: { label: '+41% $ ROI', tone: 'hot', kind: 'dollarRoi', score: 3041 },
          secondary: ['22-14', '61% WR'],
          bookKind: 'positions',
        },
      }],
      commenceMs: now + 9 * H,
      gold: true,
      goldTip: '14-day tier-5 lead · nobody tier 5 against',
      pinPath: pinPath(-118, -124, -120, 1900),
      sharpEntryOdds: -118,
      currentFairOdds: -120,
      fairLine: -119,
      bestOdds: -115,
      liveBestOdds: -115,
      evFlagged: 0.4,
      pinnMovePp: 1.1,
    },
  },
  {
    title: 'NO PLAY — muted on tape',
    f: {
      ...base,
      pickLabel: 'Mariners ML',
      sport: 'MLB',
      units: 0,
      toWin: 0,
      mutedBy: 'tape-weak',
      tapeAction: 'mute',
      unitsPreTape: 1.5,
      stakePath: 'MONITORING',
      commenceMs: now + 5 * H,
      pinPath: null,
    },
  },
  {
    title: 'Buried — the other side has the money',
    f: {
      ...base,
      sport: 'NBA',
      away: 'Los Angeles Lakers',
      home: 'Golden State Warriors',
      side: 'away',
      gameTime: '10:10 PM',
      pickLabel: 'Lakers ML',
      ourMarketLabel: 'Lakers ML',
      marketType: 'ml',
      units: 1,
      toWin: 0.71,
      heroOdds: -133,
      bestOdds: -133,
      lockOdds: -133,
      gotOdds: -133,
      mainNowLabel: null,
      ticketOffMain: false,
      instrumentVariant: 'MAIN',
      confirmedOnSide: 1,
      sharpUsd: 3400,
      sideInvested: 3400,
      against: { abbr: 'Warriors', proven: 0, invested: 33000 },
      wallets: [{
        ...leadTrust,
        short: '1895dc',
        invested: 3400,
        sport: 'NBA',
        trust: {
          record: '14-8',
          banger: { label: 'L30 +$5.6K', tone: 'hot', kind: 'l30pnl', score: 5600 },
          secondary: ['14-8', '64% WR'],
          bookKind: 'positions',
        },
        bookPnl: 5600,
        l30Roi: 26,
        recent: tape(6, 'LWWLWWWLWWLWW'),
      }],
      mapWallets: [
        {
          short: 'd9dcb1', side: 'ours', invested: 1008, sizeRatio: 1.6,
          proven: true, whitelisted: true, whitelist: 'CONFIRMED',
          wins: 15, losses: 6, bookPnl: 940, l30Roi: 6.3,
          recent: tape(1, 'WWLWWWWLWWWWW'),
        },
        {
          short: 'c6c4d6', side: 'ours', invested: 614, sizeRatio: 1.1,
          proven: true, whitelisted: true, whitelist: 'CONFIRMED',
          wins: 6, losses: 2, bookPnl: 1636, l30Roi: 15.6,
          recent: tape(8, 'WWLWW'),
        },
        {
          short: 'bf28eb', side: 'ours', invested: 1243, whitelist: 'WR50',
          wins: 7, losses: 4, bookPnl: 3454, l30Roi: 17.1,
        },
        {
          short: '2a8409', side: 'against', invested: 50186,
          wins: 15, losses: 15, bookPnl: 360578, l30Roi: 29,
        },
        {
          short: '8996d3', side: 'against', invested: 800, whitelist: 'WR50',
          wins: 4, losses: 8, bookPnl: -47146, l30Roi: -40.2,
        },
      ],
      boardMoneyFull: { ours: 3400, theirs: 33000, total: 36400, oursPct: 9 },
      boardMoneyLosers: { ours: 0, theirs: 33000, total: 33000, oursPct: 0 },
      boardMoneyConfirmed: { ours: 3400, theirs: 0, total: 3400, oursPct: 100 },
      boardMoneyHcPct: 0,
      boardMoneyHcOurs: 0,
      boardMoneyNonHcOurs: 3400,
      commenceMs: now + 11 * H,
      goldStack: false,
    },
  },
  {
    title: 'NO PLAY — unopposed, below size bar',
    f: {
      ...base,
      pickLabel: 'Mariners ML',
      sport: 'MLB',
      units: 0,
      toWin: 0,
      tapeAction: 'hold',
      stakePath: 'MONITORING',
      commenceMs: now + 5 * H,
      pinPath: null,
      mapWallets: [{ ...leadTrust, side: 'ours' }],
      against: { abbr: 'Under', proven: 0, invested: 0 },
      boardMoneyFull: { ours: 7500, theirs: 0, total: 7500, oursPct: 100 },
      boardMoneyLosers: { ours: 0, theirs: 0, total: 0, oursPct: 0 },
      boardMoneyConfirmed: { ours: 5400, theirs: 0, total: 5400, oursPct: 100 },
    },
  },
];

// Lock and result states, for checking the new face (?face=2).
const lockBase = FIXTURES[0].f;
FIXTURES.push(
  {
    title: 'Lock — inside the last hour',
    f: { ...lockBase, id: 'lock-soon', units: 2, toWin: 1.96, commenceMs: now + 53 * 60000, gold: false },
  },
  {
    title: 'Lock — locked',
    f: { ...lockBase, id: 'lock-set', units: 1, toWin: 0.98, commenceMs: now + 5 * 60000, gold: false },
  },
  {
    title: 'Graded — won',
    f: { ...lockBase, id: 'graded-win', units: 3, toWin: 2.94, commenceMs: now - 4 * H, outcome: 'WIN', profit: 2.94, gold: false },
  },
);

// The new face on small sharp money: no dollars, share only.
FIXTURES.unshift(
  {
    title: 'New face — small sharp bet, share only',
    f: {
      ...lockBase,
      id: 'face-small',
      sport: 'CBB',
      away: 'Indiana Hoosiers',
      home: 'Iowa Hawkeyes',
      gameTime: '7:00 PM',
      pickLabel: 'Under 140.5',
      ourMarketLabel: 'Under 140.5',
      ticketLine: 140.5,
      marketType: 'total',
      units: 2,
      toWin: 1.89,
      gold: false,
      commenceMs: now + 107 * 60000,
      lockOdds: -106, gotOdds: -106, heroOdds: -106, bestOdds: -106, liveBestOdds: -106,
      bestBook: 'Novig', liveBestBook: 'Novig',
      mainNowLabel: null, ticketOffMain: false, instrumentVariant: 'MAIN',
      fairLine: -113, sharpEntryOdds: -118, currentFairOdds: -121, nowOdds: -121,
      pinPath: pinPath(-112, -118, -121, 1500),
      against: { abbr: 'Over', proven: 0, invested: 40 },
      sharpUsd: 17, sideInvested: 29,
      wallets: [{
        ...leadTrust, short: '11f1d2', sport: 'CBB', invested: 17, sizeRatio: 0.2, displaySizeRatio: 0.2,
        wins: 214, losses: 146, bookPnl: 11500, l30Roi: 29.5,
        trust: { record: '214-146', secondary: ['214-146'], bookKind: 'positions' },
        recent: tape(1, 'LWWWLWWWWWWWLWWWWWWW'),
      }],
      mapWallets: [
        {
          short: '11f1d2', side: 'ours', invested: 17, sizeRatio: 0.2, displaySizeRatio: 0.2,
          proven: true, whitelisted: true, whitelist: 'CONFIRMED',
          wins: 214, losses: 146, bookPnl: 11500, l30Roi: 29.5,
          recent: tape(1, 'LWWWLWWWWWWWLWWWWWWW'),
        },
        { short: 'ce056f', side: 'ours', invested: 12, whitelist: 'WR50', wins: 26, losses: 19, l30Roi: -3.3 },
        { short: '383239', side: 'against', invested: 40, whitelist: 'WR50', wins: 9, losses: 12, l30Roi: 11.8 },
      ],
      books: [
        { name: 'Pinnacle', odds: -121, line: 140.5, sharp: true },
        { name: 'Novig', odds: -106, best: true, line: 140.5 },
        { name: 'FanDuel', odds: -110, line: 140.5 },
        { name: 'DraftKings', odds: -112, line: 140.5 },
        { name: 'BetMGM', odds: -115, line: 140.5 },
      ],
    },
  },
  {
    title: 'New face — a press shows its dollars',
    f: {
      ...lockBase,
      id: 'face-press',
      sport: 'NBA',
      away: 'Brooklyn Nets',
      home: 'Chicago Bulls',
      side: 'away',
      gameTime: '8:00 PM',
      pickLabel: 'Nets ML',
      ourMarketLabel: 'Nets ML',
      marketType: 'ml',
      units: 1,
      toWin: 1.45,
      gold: false,
      commenceMs: now + 5 * H,
      lockOdds: 145, gotOdds: 145, heroOdds: 145, bestOdds: 145, liveBestOdds: 145,
      bestBook: 'DraftKings', liveBestBook: 'DraftKings',
      mainNowLabel: null, ticketOffMain: false, instrumentVariant: 'MAIN',
      ticketLine: null,
      fairLine: 132, sharpEntryOdds: 128, currentFairOdds: 130, nowOdds: 130,
      pinPath: pinPath(138, 132, 130, 2400),
      against: { abbr: 'Bulls', proven: 1, invested: 260 },
      wallets: [{
        ...leadTrust, short: '4be2a9', sport: 'NBA', invested: 310, sizeRatio: 2.1, displaySizeRatio: 2.1,
        wins: 41, losses: 29, bookPnl: 6200, l30Roi: 12.4,
        trust: { record: '41-29', secondary: ['41-29'], bookKind: 'positions' },
        recent: tape(1, 'WLWWLWWLWWWLWLWWWLWW'),
      }],
      mapWallets: [
        {
          short: '4be2a9', side: 'ours', invested: 310, sizeRatio: 2.1, displaySizeRatio: 2.1,
          proven: true, whitelisted: true, whitelist: 'CONFIRMED',
          wins: 41, losses: 29, bookPnl: 6200, l30Roi: 12.4,
          recent: tape(1, 'WLWWLWWLWWWLWLWWWLWW'),
        },
        {
          short: '77c0de', side: 'ours', invested: 90, sizeRatio: 0.6, displaySizeRatio: 0.6,
          proven: true, whitelisted: true, whitelist: 'CONFIRMED',
          wins: 18, losses: 13, bookPnl: 1900, l30Roi: 5.1,
          recent: tape(2, 'WLWWLWLWW'),
        },
        {
          short: 'e41b07', side: 'against', invested: 260, sizeRatio: 0.8, displaySizeRatio: 0.8,
          proven: true, whitelisted: true, whitelist: 'CONFIRMED',
          wins: 22, losses: 17, bookPnl: 2400, l30Roi: 3.8,
        },
      ],
      books: [
        { name: 'Pinnacle', odds: 130 },
        { name: 'DraftKings', odds: 145, best: true },
        { name: 'FanDuel', odds: 138 },
        { name: 'BetMGM', odds: 135 },
        { name: 'Caesars', odds: 128 },
        { name: 'Kalshi', odds: 140 },
      ],
    },
  },
);

function LabCard({ title, f }) {
  const [shorts, setShorts] = useState(() => new Set(['b3e811']));
  const mySharps = {
    shorts,
    names: { b3e811: 'Harbor' },
    ready: true,
    atCap: false,
    onToggle: async ({ walletShort }) => {
      const id = normalizeWalletShort(walletShort);
      if (!id) return { reason: 'auth' };
      setShorts((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      return {};
    },
  };
  return (
    <div>
      <div style={{ color: '#647089', fontSize: '0.62rem', fontWeight: 700, marginBottom: 6, letterSpacing: '0.06em' }}>
        {title}
      </div>
      <LockedPositionCardView f={f} mySharps={mySharps} />
    </div>
  );
}

/**
 * A sample slate for the plays list (#/locked-card-states?view=page). Each
 * row is one of the sample cards above with its own pick, stake and start.
 */
function samplePlays() {
  const pickOf = (id) => FIXTURES.find((x) => x.f.id === id).f;
  const under = pickOf('face-small');
  const nets = pickOf('face-press');
  const quiet = FIXTURES.find((x) => x.title.startsWith('NO PLAY')).f;
  const mk = (src, id, o) => ({
    ...src, id, ...o,
    ourMarketLabel: o.pickLabel,
    heroOdds: o.px, lockOdds: o.px, gotOdds: o.px, bestOdds: o.px, liveBestOdds: o.px,
    bestBook: o.book, liveBestBook: o.book,
    books: (src.books || []).map((b) => (b.best ? { ...b, name: o.book, odds: o.px } : b)),
    toWin: o.units * (o.px > 0 ? o.px / 100 : 100 / Math.abs(o.px)),
    commenceMs: now + o.start * 60000,
  });
  const staked = [
    mk(nets, 'pg-max', { sport: 'ATP', away: 'Liam Cooper', home: 'Nicolas Hollender', side: 'home', pickLabel: 'Nicolas Hollender ML', units: 4, px: -115, book: 'FanDuel', start: 9, gameTime: '5:10 PM' }),
    mk(nets, 'pg-vs', { sport: 'NHL', away: 'Boston Bruins', home: 'Toronto Maple Leafs', side: 'home', pickLabel: 'Maple Leafs ML', units: 3, px: -128, book: 'DraftKings', start: 52, gameTime: '7:00 PM' }),
    mk(under, 'pg-s1', { pickLabel: 'Under 140.5', units: 2, px: -108, book: 'Novig', start: 107, gameTime: '7:00 PM' }),
    mk(under, 'pg-s2', { sport: 'NBA', away: 'Miami Heat', home: 'Indiana Pacers', pickLabel: 'Under 236.5', units: 2, px: 104, book: 'BetMGM', start: 110, gameTime: '7:00 PM' }),
    mk(nets, 'pg-l1', { pickLabel: 'Nets ML', units: 1, px: 135, book: 'Novig', start: 180, gameTime: '8:10 PM' }),
    mk(nets, 'pg-l2', { sport: 'CBB', away: 'Penn Quakers', home: 'Lafayette Leopards', side: 'away', pickLabel: 'Penn Quakers ML', units: 1, px: -100, book: 'FanDuel', start: 110, gameTime: '7:00 PM' }),
    mk(nets, 'pg-l3', { sport: 'NHL', away: 'Dallas Stars', home: 'Colorado Avalanche', side: 'away', pickLabel: 'Stars ML', units: 1, px: 122, book: 'DraftKings', start: 240, gameTime: '9:10 PM' }),
    mk(under, 'pg-l4', { sport: 'NBA', away: 'Denver Nuggets', home: 'Phoenix Suns', pickLabel: 'Over 228.5', units: 1, px: -110, book: 'FanDuel', start: 250, gameTime: '9:25 PM' }),
    mk(nets, 'pg-l5', { sport: 'NFL', away: 'Green Bay Packers', home: 'Chicago Bears', side: 'away', marketType: 'spread', pickLabel: 'Packers \u22122.5', units: 0.5, px: -105, book: 'BetMGM', start: 300, gameTime: '10:15 PM' }),
    mk(nets, 'pg-l6', { sport: 'CBB', away: 'Gonzaga Bulldogs', home: 'Saint Mary\u2019s Gaels', side: 'home', pickLabel: 'Saint Mary\u2019s ML', units: 0.5, px: 150, book: 'Novig', start: 320, gameTime: '10:30 PM' }),
  ];
  const names = [
    ['NBA', 'Orlando Magic', 'Atlanta Hawks', 'Hawks ML'], ['NHL', 'Ottawa Senators', 'Buffalo Sabres', 'Sabres ML'],
    ['CBB', 'Yale Bulldogs', 'Brown Bears', 'Yale ML'], ['NBA', 'Utah Jazz', 'Portland Trail Blazers', 'Jazz ML'],
    ['NHL', 'Seattle Kraken', 'Calgary Flames', 'Flames ML'], ['CBB', 'Drake Bulldogs', 'Bradley Braves', 'Bradley ML'],
  ];
  const tracked = names.map(([sport, away, home, pickLabel], i) => ({
    ...quiet, id: `pg-t${i}`, sport, away, home, pickLabel, ourMarketLabel: pickLabel,
    awayShort: null, homeShort: null,
    side: pickLabel.startsWith(home.split(' ').pop()) ? 'home' : 'away',
    gameTime: `${7 + (i % 3)}:${i % 2 ? '30' : '00'} PM`, commenceMs: now + (120 + i * 25) * 60000,
  }));
  return [...staked, ...tracked].map((f) => ({
    f,
    key: f.id,
    units: f.units || 0,
    sport: f.sport,
    commenceMs: f.commenceMs,
    gameTime: new Date(f.commenceMs).toISOString(),
    isMonitoring: !(f.units > 0),
  }));
}

/**
 * A college slate (#/locked-card-states?view=college), built from real team
 * names as they arrive: basketball with the mascot, football without. The
 * pick label and short names are made the way the live page makes them, so
 * the row has to turn "Eagles ML" into the school on its own.
 */
function collegePlays() {
  const pickOf = (id) => FIXTURES.find((x) => x.f.id === id).f;
  const under = pickOf('face-small');
  const nets = pickOf('face-press');
  const quiet = FIXTURES.find((x) => x.title.startsWith('NO PLAY')).f;
  const mk = (src, id, o) => {
    const total = /^(Over|Under)/.test(o.bet);
    const awayShort = total ? 'Under' : shortTeamNick(o.away, o.home);
    const homeShort = total ? 'Over' : shortTeamNick(o.home, o.away);
    const pickLabel = total ? o.bet : `${o.side === 'home' ? homeShort : awayShort} ${o.bet}`;
    // The other side, worded the way the live cards word it.
    const theirs = total
      ? (/^Over/.test(o.bet) ? 'Under' : 'Over')
      : (o.side === 'home' ? awayShort : homeShort);
    return {
      ...src, id, ...o, awayShort, homeShort, pickLabel,
      ourMarketLabel: pickLabel,
      oppMarketLabel: total ? o.bet.replace(/^(Over|Under)/, theirs) : `${theirs} ${o.bet === 'ML' ? 'ML' : ''}`.trim(),
      against: src.against ? { ...src.against, abbr: theirs } : src.against,
      marketType: total ? 'total' : o.bet === 'ML' ? 'ml' : 'spread',
      heroOdds: o.px, lockOdds: o.px, gotOdds: o.px, bestOdds: o.px, liveBestOdds: o.px,
      bestBook: o.book, liveBestBook: o.book,
      books: (src.books || []).map((b) => (b.best ? { ...b, name: o.book, odds: o.px } : b)),
      toWin: (o.units || 0) * (o.px > 0 ? o.px / 100 : 100 / Math.abs(o.px)),
      commenceMs: now + o.start * 60000,
    };
  };
  const rows = [
    mk(nets, 'cg-1', { sport: 'CBB', away: 'Binghamton Bearcats', home: 'Niagara Purple Eagles', side: 'home', bet: 'ML', units: 4, px: -113, book: 'Kalshi', start: 200, gameTime: '6:30 PM' }),
    mk(nets, 'cg-2', { sport: 'CFB', away: 'Kansas State', home: 'Texas Tech', side: 'away', bet: '\u22123.5', units: 3, px: -108, book: 'DraftKings', start: 230, gameTime: '7:00 PM' }),
    mk(nets, 'cg-3', { sport: 'CBB', away: 'Central Connecticut State Blue Devils', home: 'Massachusetts-Lowell River Hawks', side: 'away', bet: '+12.5', units: 2, px: -110, book: 'FanDuel', start: 240, gameTime: '7:00 PM' }),
    mk(under, 'cg-4', { sport: 'CBB', away: 'Mississippi Valley State Delta Devils', home: 'Mississippi State Bulldogs', bet: 'Over 141.5', units: 2, px: -105, book: 'Novig', start: 250, gameTime: '7:30 PM' }),
    mk(nets, 'cg-5', { sport: 'CBB', away: 'Boston College Eagles', home: 'Eastern Michigan Eagles', side: 'away', bet: 'ML', units: 1, px: 124, book: 'BetMGM', start: 260, gameTime: '8:00 PM' }),
    mk(nets, 'cg-6', { sport: 'CBB', away: 'North Carolina Tar Heels', home: 'Duke Blue Devils', side: 'home', bet: 'ML', units: 1, px: -142, book: 'FanDuel', start: 300, gameTime: '9:00 PM' }),
    mk(nets, 'cg-7', { sport: 'CBB', away: 'Texas A&M Aggies', home: 'St. John\u2019s Red Storm', side: 'away', bet: '+4.5', units: 0.5, px: -104, book: 'Novig', start: 320, gameTime: '9:30 PM' }),
    mk(quiet, 'cg-t1', { sport: 'CBB', away: 'Florida Atlantic Owls', home: 'Florida International Golden Panthers', side: 'home', bet: 'ML', units: 0, px: -120, book: 'FanDuel', start: 150, gameTime: '7:00 PM' }),
    mk(quiet, 'cg-t2', { sport: 'CBB', away: 'Southeastern Louisiana Lions', home: 'George Washington Revolutionaries', side: 'away', bet: 'ML', units: 0, px: 310, book: 'FanDuel', start: 175, gameTime: '7:30 PM' }),
    mk(quiet, 'cg-t3', { sport: 'CFB', away: 'New Mexico State', home: 'Middle Tennessee', side: 'home', bet: 'ML', units: 0, px: -135, book: 'FanDuel', start: 190, gameTime: '8:00 PM' }),
  ];
  return rows.map((f) => ({
    f,
    key: f.id,
    units: f.units || 0,
    sport: f.sport,
    commenceMs: f.commenceMs,
    gameTime: new Date(f.commenceMs).toISOString(),
    isMonitoring: !(f.units > 0),
  }));
}

function CollegePreview() {
  const [plays] = useState(collegePlays);
  const [sort, setSort] = useState('units');
  return (
    <LockedPlayList
      picks={plays}
      sort={sort}
      onSort={setSort}
      renderRow={(p, row) => <LockedPlayRow key={p.key} f={p.f} rowKey={p.key} open={row.open} onTap={row.onTap} />}
      renderCard={(p) => <LockedPositionCardView f={p.f} />}
    />
  );
}

function PagePreview() {
  const [plays] = useState(samplePlays);
  const [sort, setSort] = useState('units');
  return (
    <LockedPlayList
      picks={plays}
      sort={sort}
      onSort={setSort}
      renderRow={(p, row) => <LockedPlayRow key={p.key} f={p.f} rowKey={p.key} open={row.open} onTap={row.onTap} />}
      renderCard={(p) => <LockedPositionCardView f={p.f} />}
    />
  );
}

/**
 * The plays page inside the phone chrome a member sees
 * (#/locked-card-states?view=phone): the top bar, the status strip, the
 * list, and the bottom menu, on the sample slate.
 */
function PhonePreview() {
  const [plays] = useState(() => samplePlays().map((p) => ({ ...p, slateDay: 'today' })));
  const [filter, setFilter] = useState(defaultLockedFilter);
  const [tab, setTab] = useState('whaleSignals');
  const picksByDay = { today: plays, yesterday: [] };
  const view = describeLockedSlate(plays, filter);
  return (
    <div className="sf-locktop-page">
      <Navigation />
      <LockedMobileTop
        dateLabel="TUESDAY, DEC 8"
        statsText={view.dayLine.text}
        dayMini={view.dayLine.mini}
        section="locked"
        sections={[
          { id: 'watchlist', label: 'My Sharps', count: 3 },
          { id: 'locked', label: 'Locked' },
          { id: 'hc', label: 'HC', count: 4 },
          { id: 'positions', label: 'Live' },
        ]}
        onSection={() => {}}
        viewMode={tab}
        onViewMode={setTab}
        onOpenModel={() => {}}
        model={{ profit: null, record: '', winPct: null, series: [], liveN: 2, dots: [], sharps: '214', filtered: 0, sharpMoney: '$1.2M' }}
        filters={(
          <LockedFilterBar flush picksByDay={picksByDay} filter={filter} view={view} onChange={setFilter} hideSort />
        )}
      >
        <LockedPlayList
          picks={view.feed}
          day={filter.day}
          sort={filter.sort}
          onSort={(sort) => setFilter({ ...filter, sort })}
          showTitle={false}
          renderRow={(p, row) => <LockedPlayRow key={p.key} f={p.f} rowKey={p.key} open={row.open} onTap={row.onTap} />}
          renderCard={(p) => <LockedPositionCardView f={p.f} />}
        />
      </LockedMobileTop>
    </div>
  );
}

/**
 * The phone page a free visitor sees (#/locked-card-states?view=paywall):
 * the top bar and the paywall, on the public record file.
 */
function PaywallPreview() {
  const [pnl, setPnl] = useState(null);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}sharp-flow-pnl.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setPnl(d))
      .catch(() => {});
  }, []);
  return (
    <div className="sf-locktop-page">
      <Navigation />
      <LockedMobileTop guest>
        <div style={{ padding: '0 12px 104px' }}>
          <SharpFlowPaywall isMobile page pnlData={pnl} />
        </div>
      </LockedMobileTop>
    </div>
  );
}

/**
 * My Flow on the sample slate (#/locked-card-states?view=myflow&flow=1):
 * Tail / Fade on the plays page and the My Flow tab, with an in-memory
 * store seeded with two weeks of graded positions. Nothing is saved.
 */
function oppOf(f) {
  const nick = (s) => String(s || '').trim().split(/\s+/).pop();
  const label = String(f.pickLabel || '');
  let opp = null;
  if (/^Over /.test(label)) opp = label.replace(/^Over/, 'Under');
  else if (/^Under /.test(label)) opp = label.replace(/^Under/, 'Over');
  else if (/ ML$/.test(label)) opp = `${nick(f.side === 'home' ? f.away : f.home)} ML`;
  else {
    const m = /^(.*) ([\u2212+-])(\d+(?:\.\d+)?)$/.exec(label);
    if (m) opp = `${nick(f.side === 'home' ? f.away : f.home)} ${m[2] === '+' ? '\u2212' : '+'}${m[3]}`;
  }
  const px = Number(f.bestOdds);
  const oppPx = Number.isFinite(px) ? (px < 0 ? Math.round(Math.abs(px) * 0.92) : -Math.round(px * 1.08)) : null;
  return opp && f.units > 0 && f.sport !== 'SOC' ? { oppMarketLabel: opp, oppBestOdds: oppPx, oppBestBook: f.bestBook } : {};
}

function flowSeed() {
  const pressFace = FIXTURES.find((x) => x.f.id === 'face-press')?.f;
  const sampleProof = pressFace ? proofFromFace(pressFace, null, now) : null;
  // Five weeks of graded positions from a fixed seed, so the preview is the
  // same every time: varied sports, markets, prices, strengths and timing.
  let r = 7;
  const rnd = () => { r = (r * 16807) % 2147483647; return (r - 1) / 2147483646; };
  const pickOf = (arr) => arr[Math.floor(rnd() * arr.length)];
  const day = (k) => etDate(now - k * 864e5);
  const games = {
    NHL: [['Dallas Stars', 'Colorado Avalanche'], ['Seattle Kraken', 'Calgary Flames'], ['Ottawa Senators', 'Buffalo Sabres'], ['Boston Bruins', 'Toronto Maple Leafs']],
    NBA: [['Boston Celtics', 'New York Knicks'], ['Utah Jazz', 'Portland Trail Blazers'], ['Miami Heat', 'Indiana Pacers'], ['Denver Nuggets', 'Phoenix Suns']],
    CBB: [['Yale Bulldogs', 'Brown Bears'], ['Drake Bulldogs', 'Bradley Braves'], ['Purdue Boilermakers', 'Wisconsin Badgers']],
    NFL: [['Green Bay Packers', 'Chicago Bears'], ['Buffalo Bills', 'Miami Dolphins']],
    ATP: [['Liam Cooper', 'Nicolas Hollender'], ['Joel Schwaerzler', 'Martin Landaluce']],
  };
  const sharps = ['eeabaf', '77c0de', '4be2a9', 'e41b07', 'c0ffee', '9d1a22'];
  const books = ['FanDuel', 'DraftKings', 'BetMGM', 'Novig', 'Caesars'];
  const levels = [['Solid', 1], ['Strong', 2], ['Very strong', 3], ['Max', 4]];
  // Win chance by sport and stance shapes a believable edge and leak.
  const p = { NHL: 0.64, NBA: 0.55, CBB: 0.52, NFL: 0.48, ATP: 0.58 };
  const positions = [];
  const pnl = [];
  for (let i = 0; i < 72; i++) {
    const sport = pickOf(['NHL', 'NHL', 'NBA', 'NBA', 'NBA', 'CBB', 'CBB', 'NFL', 'ATP']);
    const [away, home] = pickOf(games[sport]);
    const marketType = sport === 'ATP' ? 'ml' : pickOf(['ml', 'ml', 'ml', 'spread', 'total']);
    const stance = rnd() < 0.22 ? 'fade' : 'tail';
    const [level, units] = pickOf(levels);
    const odds = pickOf([-180, -150, -135, -120, -110, -105, 100, 110, 125, 145, 165, 210]);
    const k = 1 + Math.floor(i / 2.1);
    const date = day(k);
    const commenceMs = Date.parse(`${date}T${pickOf(['17', '19', '23', '24'])}:00:00Z`);
    const lead = pickOf([5, 30, 90, 200, 400]);
    const nick = (t) => t.split(' ').pop();
    const team = marketType === 'total' ? `${rnd() < 0.5 ? 'Under' : 'Over'} ${sport === 'NHL' ? 6.5 : 221.5}` : nick(home);
    const fadeLoses = stance === 'fade' && sport === 'NBA' && marketType === 'ml';
    const youWin = rnd() < (fadeLoses ? 0.25 : p[sport] + (level === 'Max' ? 0.06 : 0));
    const ours = stance === 'tail' ? (youWin ? 'WIN' : 'LOSS') : (youWin ? 'LOSS' : 'WIN');
    const w1 = pickOf(sharps); const w2 = pickOf(sharps); const a1 = pickOf(sharps);
    const docId = `${date}_${sport}_seed${i}`;
    const fadeOdds = odds < 0 ? Math.round(Math.abs(odds) * 0.92) : -Math.round(odds * 1.08);
    const selection = marketType === 'total'
      ? (stance === 'tail' ? team : team.startsWith('Under') ? team.replace('Under', 'Over') : team.replace('Over', 'Under'))
      : `${nick(stance === 'tail' ? home : away)} ${marketType === 'ml' ? 'ML' : stance === 'tail' ? '\u22123.5' : '+3.5'}`;
    positions.push({
      id: `${docId}_home`, playKey: `${docId}:home`, docId, sideKey: 'home', stance, date, sport, marketType,
      team, away, home, commenceMs, selection, odds: stance === 'tail' ? odds : fadeOdds,
      book: pickOf(books), units: stance === 'tail' ? units : Math.min(2, units), ourUnits: units, level,
      phase: lead < 15 ? 'post_lock' : 'pre_lock', vsBoard: stance === 'tail' ? 'with' : 'against',
      sharpsWith: stance === 'tail' ? [...new Set([w1, w2])] : [a1],
      sharpsAgainst: stance === 'tail' ? (rnd() < 0.5 ? [a1].filter((x) => x !== w1 && x !== w2) : []) : [...new Set([w1, w2])].filter((x) => x !== a1),
      createdAt: commenceMs - lead * 60000,
      ...(i % 9 === 4 ? { dropped: { at: now } } : {}),
      ...(k <= 2 ? { settled: { side: ours, at: now } } : {}),
      ...(i % 3 === 0 ? { proof: sampleProof } : {}),
    });
    pnl.push({ date, sport, marketType, away, home, team, units, outcome: ours, profit: ours === 'WIN' ? +(units * (odds > 0 ? odds / 100 : 100 / -odds)).toFixed(2) : -units, v8_agsTier: 'LOCK' });
  }
  for (let i = 0; i < 20; i++) {
    pnl.push({ date: day(1 + i), sport: 'NBA', marketType: 'total', away: `A${i}`, home: `H${i}`, team: 'Under 220.5', units: i % 2 ? 3 : 2, outcome: i % 3 ? 'WIN' : 'LOSS', profit: i % 3 ? 1.8 : -2, v8_agsTier: 'LOCK' });
  }
  return { positions, pnl };
}

/** Thirty sample members over five weeks, so the board has a field. */
function sampleBoard(pnl) {
  let r = 11;
  const rnd = () => { r = (r * 16807) % 2147483647; return (r - 1) / 2147483646; };
  const members = Array.from({ length: 30 }, (_, m) => {
    const skill = 0.42 + rnd() * 0.22;
    const busy = 2 + Math.floor(rnd() * 5);
    const positions = [];
    for (let k = 0; k < 35; k++) {
      if (rnd() > busy / 6) continue;
      const date = etDate(now - k * 864e5);
      const n = 1 + Math.floor(rnd() * 2);
      for (let j = 0; j < n; j++) {
        const win = rnd() < skill;
        const odds = [-150, -120, -110, 100, 120, 150][Math.floor(rnd() * 6)];
        const units = [1, 1, 2, 2, 3, 4][Math.floor(rnd() * 6)];
        positions.push({ id: `s${m}-${k}-${j}`, date, stance: rnd() < 0.2 ? 'fade' : 'tail', units, odds, settled: { side: win ? 'WIN' : 'LOSS', at: now - k * 864e5 } });
      }
    }
    positions.forEach((p) => { if (p.stance === 'fade') p.settled.side = p.settled.side === 'WIN' ? 'LOSS' : 'WIN'; });
    // Member 0 is the previewer under an old name, as after a rename.
    return m === 0 ? { handle: 'quiet-badger-5001', key: 'preview-me', positions } : { handle: makeHandle(`sample-${m}`), positions };
  });
  return buildBoard({ members, pnlPicks: pnl, now });
}

function MyFlowPreview() {
  const [plays] = useState(() => samplePlays().map((p) => ({ ...p, slateDay: 'today', f: { ...p.f, ...oppOf(p.f) } })));
  const seed = useMemo(flowSeed, []);
  const board = useMemo(() => sampleBoard(seed.pnl), [seed]);
  const store = useMemo(() => {
    let positions = seed.positions;
    // seenAch empty and seenAt null: the preview opens with an achievement
    // moment and a new-results dot, as a returning member would see them.
    let prefs = { display: 'units', unitDollars: null, alerts: { locks: true, results: true, weekly: true }, hidden: false, seenAt: null, seenAch: {} };
    return {
      load: async () => ({ handle: 'sharp-otter-4821', positions, prefs }),
      savePrefs: async (_h, p) => { prefs = p; },
      saveHandle: async (h) => h,
      deleteAll: async () => { positions = []; },
      save: async (_h, pos) => { positions = [...positions.filter((p) => p.id !== pos.id), pos]; },
      remove: async (id) => { positions = positions.filter((p) => p.id !== id); },
    };
  }, [seed]);
  const [filter, setFilter] = useState(defaultLockedFilter);
  const [tab, setTab] = useState(/[?&]tab=myflow/.test(window.location.hash) ? 'myFlow' : 'whaleSignals');
  const picksByDay = { today: plays, yesterday: [] };
  const view = describeLockedSlate(plays, filter);
  return (
    <MyFlowProvider enabled store={store} pnlPicks={seed.pnl} board={board} memberKey="preview-me">
      {tab === 'myFlow' ? (
        <div className="sf-locktop-page" style={{ padding: '76px 1rem 1rem' }}>
          <Navigation />
          <MyFlowPage onGoToPlays={() => setTab('whaleSignals')} />
          <SharpFlowMobileNav enabled viewMode={tab} onViewMode={setTab} />
        </div>
      ) : (
        <div className="sf-locktop-page">
          <Navigation />
          <LockedMobileTop
            dateLabel="THURSDAY, DEC 10"
            statsText={view.dayLine.text}
            dayMini={view.dayLine.mini}
            section="locked"
            sections={[
              { id: 'watchlist', label: 'My Sharps', count: 3 },
              { id: 'locked', label: 'Locked' },
              { id: 'hc', label: 'HC', count: 4 },
              { id: 'positions', label: 'Live' },
            ]}
            onSection={() => {}}
            viewMode={tab}
            onViewMode={setTab}
            onOpenModel={() => {}}
            model={{ profit: null, record: '', winPct: null, series: [], liveN: 2, dots: [], sharps: '214', filtered: 0, sharpMoney: '$1.2M' }}
            filters={(
              <LockedFilterBar flush picksByDay={picksByDay} filter={filter} view={view} onChange={setFilter} hideSort />
            )}
          >
            <LockedPlayList
              picks={view.feed}
              day={filter.day}
              sort={filter.sort}
              onSort={(sort) => setFilter({ ...filter, sort })}
              showTitle={false}
              renderRow={(p, row) => <LockedPlayRow key={p.key} f={p.f} rowKey={p.key} open={row.open} onTap={row.onTap} />}
              renderCard={(p) => (
                <>
                  {p.f.units > 0 ? <TailFadeControl face={p.f} /> : null}
                  <LockedPositionCardView f={p.f} />
                </>
              )}
            />
          </LockedMobileTop>
        </div>
      )}
    </MyFlowProvider>
  );
}

/**
 * The Signals page on the published market files
 * (#/locked-card-states?view=signals, add &frame=phone for the phone page).
 */
function SignalsPreview({ phone }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('signals');
  useEffect(() => {
    const get = (f) => fetch(`${import.meta.env.BASE_URL}${f}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([get('polymarket_data.json'), get('kalshi_data.json'), get('pinnacle_history.json')])
      .then(([polyData, kalshiData, pinnacleHistory]) => setData({ polyData, kalshiData, pinnacleHistory }));
  }, []);
  const games = useMemo(() => (data ? buildGameData(data.polyData, data.kalshiData) : []), [data]);
  const board = data ? <SignalsBoard games={games} pinnacleHistory={data.pinnacleHistory} polyData={data.polyData} kalshiData={data.kalshiData} /> : null;
  if (phone) {
    return (
      <div className="sf-locktop-page" style={{ minHeight: '100vh', background: '#0B0F1F' }}>
        <Navigation />
        <div style={{ padding: '1rem', paddingBottom: 96 }}>{board}</div>
        <SharpFlowMobileNav enabled viewMode={tab} onViewMode={setTab} />
      </div>
    );
  }
  return (
    <div style={{ minHeight: '100vh', background: '#0B0F1F', padding: '1.5rem 1rem' }}>
      <div style={{ maxWidth: 1168, margin: '0 auto' }}>{board}</div>
    </div>
  );
}

// The Sharp Ladder card in every state (#/locked-card-states?view=ladder).
// Local preview only: it is left out of the published site.
const SharpLadderPreview = import.meta.env.DEV ? lazy(() => import('./SharpLadderPreview.jsx')) : null;

export default function LockedCardStates() {
  const ladder = typeof window !== 'undefined' && /[?&]view=ladder/.test(window.location.hash);
  const page = typeof window !== 'undefined' && /[?&]view=page/.test(window.location.hash);
  const college = typeof window !== 'undefined' && /[?&]view=college/.test(window.location.hash);
  const paywall = typeof window !== 'undefined' && /[?&]view=paywall/.test(window.location.hash);
  const phone = typeof window !== 'undefined' && /[?&]view=phone/.test(window.location.hash);
  const myflow = typeof window !== 'undefined' && /[?&]view=myflow/.test(window.location.hash);
  const signals = typeof window !== 'undefined' && /[?&]view=signals/.test(window.location.hash);
  const phoneFrame = typeof window !== 'undefined' && /[?&]frame=phone/.test(window.location.hash);
  // The new face reads our own record from the same file the live page loads.
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}sharp-flow-pnl.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (Array.isArray(d?.picks)) publishCardRecords(d.picks); })
      .catch(() => {});
  }, []);
  if (ladder && SharpLadderPreview) return <Suspense fallback={null}><SharpLadderPreview /></Suspense>;
  if (myflow) return <MyFlowPreview />;
  if (signals) return <SignalsPreview phone={phoneFrame} />;
  if (paywall) return <PaywallPreview />;
  if (phone) return <PhonePreview />;
  if (college) {
    return (
      <div style={{ minHeight: '100vh', background: '#0B0F1F', padding: '1.5rem 1rem' }}>
        <div style={{ maxWidth: 780, margin: '0 auto' }}>
          <CollegePreview />
        </div>
      </div>
    );
  }
  if (page) {
    return (
      <div style={{ minHeight: '100vh', background: '#0B0F1F', padding: '1.5rem 1rem' }}>
        <div style={{ maxWidth: 1168, margin: '0 auto' }}>
          <PagePreview />
        </div>
      </div>
    );
  }
  return (
    <div style={{ minHeight: '100vh', background: '#0B0F1F', padding: '1.5rem 1rem' }}>
      {/* Same width and gap as the live board: 1200 wide, two columns. */}
      <div style={{ maxWidth: 1168, margin: '0 auto' }}>
        <div style={{ color: '#9aa6bd', fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.14em', marginBottom: 18 }}>
          LOCKED CARD — GOLD = HARD+ FOR · PROVEN ≥75% STACK
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(460px, 100%), 1fr))', gap: '18px 12px' }}>
          {FIXTURES.map(({ title, f }) => (
            <LabCard key={title} title={title} f={f} />
          ))}
        </div>
      </div>
    </div>
  );
}
