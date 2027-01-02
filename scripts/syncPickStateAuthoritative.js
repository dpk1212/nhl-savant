/**
 * syncPickStateAuthoritative.js — Server-side recompute of every today's
 * Sharp Intel pick on every fetch cycle.
 *
 * WHY: The browser-driven sync (src/pages/SharpFlow.jsx → syncPickHealth)
 * only fires when a tab is open and the computed status differs from the
 * last stamped value. If nobody opens the dashboard between a transient
 * mute and T-15 freeze, the bad state sticks. Audit (2026-05-01 slate) found
 * 7 of 15 LOCKED/LEAN sides in stale states.
 *
 * THIS SCRIPT runs in the GitHub Actions fetch loop every ~8 min, reads the
 * just-written JSON snapshots (same data the browser sees) plus
 * sharpWalletProfiles (prefer data/wallet-profiles.json; Firestore fallback)
 * and sharpFlowPicks/Spreads/Totals from Firestore, recomputes the canonical
 * state for every pick side pre-T-15, and writes back. Last-write-wins; the
 * browser sync continues to write too — they apply identical logic so they
 * agree.
 *
 * BEHAVIOUR (the contract):
 *   • Every cycle is independent. Live consensus is recomputed from current
 *     sharp_action_positions; the canonical state is whatever the v7.4
 *     ladder says about *right now*. No hysteresis, no confirmation counts,
 *     no debouncing — if dw flipped to -2 this cycle, the pick is CANCELLED
 *     this cycle.
 *   • v7.4 — single floor display contract (post-2026-05-02 picks):
 *       LOCK iff HC_m ≥ +1  OR  (Σ ≥ 5 ∧ dw,dq ≥ +1).
 *     Anything else (including the v7.3 LEAN cohort and v6.6 Σ ∈ {3,4})
 *     gets lockStage='SHADOW' written back so the locked-list display gate
 *     hides them automatically. Recovery is instant: a SHADOW side that
 *     re-crosses the floor flips back to lockStage='LOCKED' the same cycle.
 *   • Status, lockTier, units, HC margin, and stamps are all free to flip
 *     in any direction (ACTIVE↔MUTED↔CANCELLED↔ACTIVE, SHADOW↔LOCKED↔ELITE,
 *     up or down on units) up until T-15. Cancel is *not* sticky pre-T-15.
 *   • HC rescue freshness re-evaluates every cycle: if a pick was promoted
 *     via v73-hc-rescue and live HC margin drops < +1 (with v6.6 floor
 *     failing), it demotes that same cycle. If HC recovers, it re-promotes.
 *   • Always restamps v8_walletConsensusVersion = 9 (kills the Lightning
 *     consVer=6 stuck-on-v6 bug seen in the 2026-05-01 audit).
 *
 * T-15 freeze is the ONLY gate. Once now >= commenceTime - 15 min, writes
 * are skipped so the doc state is a stable record at lock-in time. Same
 * window the browser uses, so client and server agree on the cutoff.
 * commenceTime follows the latest Polymarket start while the card is still
 * pending and that start is in the future. A later correction reopens a
 * seal taken against the old time.
 *
 * Usage:
 *   node scripts/syncPickStateAuthoritative.js                    # today
 *   node scripts/syncPickStateAuthoritative.js --date=2026-05-02
 *   node scripts/syncPickStateAuthoritative.js --dry-run          # log only
 *   node scripts/syncPickStateAuthoritative.js --force            # bypass T-15
 *                                                                   freeze (one-shot
 *                                                                   fix for stuck
 *                                                                   post-freeze state)
 */

import 'dotenv/config';
import admin from 'firebase-admin';
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { pruneCandidatePath, writePruneCandidates } from './lib/pruneHeldConfirm.js';

import {
  AGS_FALLBACK_CALIBRATION,
  AGS_MIN_PROVEN_WALLETS,
  AGS_V12_FALLBACK_CALIBRATION,
  HC_RATIO,
  HC_MINI_FLOOR,
  aggregateSideProven,
  aggregateSideV12,
  agsSizeMultiplier,
  agsTierFromValue,
  agsV12HcStake,
  agsV12SizeMultiplier,
  agsV12TierFromValue,
  computeAgs,
  computeAgsFromPositions,
  computeAgsV12,
  meetsAgsHardMute,
  meetsAgsLockFloor,
  positionToWalletDetail,
} from '../src/lib/ags.js';
import { stakeSizeRatio } from '../src/lib/sizeRatioBands.js';
import {
  WHITELIST_VERSION,
  WHITELIST_FROM,
  PROVEN_B_MIN_N,
  PROVEN_B_MIN_WR,
  PROVEN_B_MIN_DOLLAR_ROI,
  isConfirmedSportRec,
  isProvenSportRec,
} from '../src/lib/whitelistTier.js';

import {
  CLV_HIST_FROM,
  CLV_LEDGER_COLLECTION,
  CLV_LEDGER_DOC_ID,
  CLV_TOP2_BOOST_MIN,
  CLV_TOP2_CANCEL_MAX,
  GLOBAL_UNIT_CAP,
  TAPE_MUTE_BELOW,
  TAPE_BOOST_ABOVE,
  TAPE_BOOST_MULT,
  TAPE_EDGE_WEIGHT,
  TAPE_NET_WEIGHT,
  TAPE_SIZING_LIVE_FROM,
  EDGE_PRIOR_AG_WR,
  applyClvTop2UnitPolicy,
  applyTapeUnitPolicy,
  applyBothE10TapeFloor,
  applyQConvMuteOverlay,
  applyFoolsGoldMuteOverlay,
  applyFlinchFailOpenMuteOverlay,
  applyMaxSrSub4MuteOverlay,
  applyNoConfirmedMuteOverlay,
  applyTopCrowdedConvictionMuteOverlay,
  applyEvDriftEdgeMuteOverlay,
  applyFavJuiceMuteOverlay,
  applyFavJuiceLastPublish,
  maxForSizeRatio,
  leadForSizeRatio,
  meanForRoiNorm,
  countConfirmedOnSide,
  isMaxSrSub4MuteLive,
  isNoConfirmedMuteLive,
  isTopCrowdedMuteLive,
  isEvDriftEdgeMuteLive,
  isFavJuiceMuteLive,
  MAX_SR_SUB4_MUTE_FROM,
  MAX_SR_SUB4_MUTED_BY,
  NO_CONFIRMED_MUTE_FROM,
  NO_CONFIRMED_MUTED_BY,
  TOP_CROWDED_MUTE_FROM,
  TOP_CROWDED_MUTED_BY,
  EV_DRIFT_EDGE_MUTE_FROM,
  EV_DRIFT_EDGE_MUTED_BY,
  FAV_JUICE_MUTE_FROM,
  FAV_JUICE_MUTE_THR,
  FAV_JUICE_MUTED_BY,
  EV_DRIFT_EDGE_MIN,
  EV_DRIFT_DEV_MAX,
  EV_DRIFT_CURRENT_MAX,
  bestProvenForSide,
  computeConfirmedUnoppSized,
  computeConfirmedQ1Sized,
  confirmedQ1BypassesAgsCreateGate,
  confirmedUnoppBypassesAgsCreateGate,
  applyConfirmedQ1UnitFloor,
  applyConfirmedUnoppUnitFloor,
  buildFlatDollarQBySport,
  computeForTop2PctPos,
  computeNetMeanPrior,
  computeQConv,
  computeTapeScore,
  computePathEdgeBlendWr,
  resolvePathPriorWr,
  americanOddsImpliedWr,
  hydrateClvLedger,
  isTapeSizingLive,
  isBothE10TapeBoostLive,
  isQConvMuteLive,
  isFoolsGoldMuteLive,
  isFlinchFailOpenMuteLive,
  isConfirmedUnoppPromoteLive,
  isConfirmedQ1PromoteLive,
  qConvMuteThresholdFromValues,
  QCONV_MUTE_FALLBACK_THR,
  QCONV_MUTE_FROM,
  QCONV_MUTE_LOOKBACK_FROM,
  QCONV_MUTE_MIN_PRIORS,
  QCONV_STATE_COLLECTION,
  QCONV_STATE_DOC_ID,
  FOOLS_GOLD_MUTE_FROM,
  FOOLS_GOLD_EDGE_MIN,
  FLINCH_FAIL_OPEN_MUTE_FROM,
  CONFIRMED_UNOPP_FROM,
  CONFIRMED_UNOPP_MIN_SIZE,
  CONFIRMED_UNOPP_UNITS,
  CONFIRMED_Q1_FROM,
  CONFIRMED_Q1_MIN_SIZE,
  CONFIRMED_Q1_UNITS,
  CONFIRMED_Q1_PRESS_UNITS,
  BLEND_PATH_LOOKBACK_FROM,
  BLEND_PATH_MIN_N,
  BLEND_WR_BASE,
  BLEND_STATE_COLLECTION,
  BLEND_STATE_DOC_ID,
} from '../src/lib/walletClvSkill.js';
import {
  EXP_WIN_LAMBDA_FROZEN,
  EXP_WIN_LOOKBACK_FROM,
  EXP_WIN_STATE_COLLECTION,
  EXP_WIN_STATE_DOC_ID,
  computeExpectedWin,
  applyExpectedWinStamps,
  fitExpWinLambda,
} from '../src/lib/expectedWin.js';
import { loadWalletProfilesMap } from './lib/loadWalletProfiles.js';
import { unpackClvLedgerDoc } from './lib/clvLedgerStore.js';
import { cleanStoredTeam, stripPlayerPropsSuffix } from './lib/playerPropsEvent.js';
import { adoptedCommenceMs, commenceMoveReopensLock } from './lib/commenceFollow.js';
import { acceptFullGameSidePosition, splitFullGameTotalPositions } from './lib/totalMarketFilter.js';
import { flipUFCGameKey, remapUFCPinnSides, canonicalUFCKey, isUFCFlipAlias } from './lib/ufcFighters.js';
import { slugDatesAreBoardLeftovers } from './lib/positionEventMatch.js';
import {
  collectScanBoardProvenPositions,
  collectScanSoftKeys,
  mapPositionsToStakeWalletDetails,
  mergeScanBoardIntoLive,
  positionSoftKey,
} from './lib/hydrateLivePositionsFromScan.js';
import { buildIsProvenFn, buildWalletPriorStatsFn } from '../src/lib/marketProvenCarve.js';
import { resolveInstrument, ticketAmerican, coherentTicket, walletsOnSide, isBooklessMlSport } from '../src/lib/ticketInstrument.js';
import { polySteamForSide } from '../src/lib/polySteam.js';
import {
  bestAvailableTicket,
  booklessT15Shop,
  snapshotBookRail,
  flaggedSnapshotFromPeakLock,
  isT15BestLockLive,
  lockIsT15Shop,
  lockTicketTeamLabel,
  notifiedLineHolds,
} from '../src/lib/t15BestLock.js';
import {
  inheritSpreadMarketHints,
  signedSpreadEntryLine,
} from '../src/lib/spreadLineSign.js';
import {
  captureTicketTape,
  applyTicketTapeStamps,
  resolveTicketEvDrift,
  analyzeTicketTapeLog,
  hoursUntilMs,
} from '../src/lib/ticketTapeCapture.js';
import {
  applyUnitTierEvSteamOverlay,
  isSteamOn,
  UNIT_TIER_EV_MUTED_BY,
} from '../src/lib/unitTierEvSteamOverlay.js';
import {
  applyBoardShareMuteOverlayFromTicket,
  BOARD_SHARE_MUTED_BY,
} from '../src/lib/boardShareMuteOverlay.js';
import {
  applyStFatMuteOverlay,
  isStFatMuteLive,
  ST_FAT_MUTE_FROM,
  ST_FAT_MUTED_BY,
} from '../src/lib/stFatMuteOverlay.js';
import {
  applyMarketSkillMuteOverlay,
  isMarketSkillMuteLive,
  MARKET_SKILL_MUTE_FROM,
  ML_MKT_SKILL_MUTED_BY,
  ST_QUAL_WIPE_MUTED_BY,
  ST_HARD_SLIP_MUTED_BY,
  ML_SKILL_MIN_N,
  ML_SKILL_MIN_WR,
  ST_HARD_MIN_N,
  ST_HARD_MIN_WR,
  ST_HARD_MIN_DOLLAR_ROI,
  countHardMarketFor,
} from '../src/lib/marketSkillMuteOverlay.js';
import {
  applyHardMuteExceptionOverlay,
  lastAppliedMute,
  isHardMuteExceptionLive,
  isHardTwoForExceptionLive,
  isHardExceptionRescueStamp,
  HARD_MUTE_EXCEPTION_FROM,
  HARD_MUTE_EXCEPTION_RESCUED_BY,
  HARD_TWO_FOR_EXCEPTION_FROM,
  HARD_TWO_FOR_RESCUED_BY,
  HARD_TWO_FOR_FLOOR_U,
  HARD_TWO_FOR_CAP_U,
  isHardTwoForMarginLive,
  HARD_TWO_FOR_MARGIN_FROM,
  isHardStPressExceptionLive,
  HARD_ST_PRESS_EXCEPTION_FROM,
  HARD_ST_PRESS_RESCUED_BY,
  HARD_ST_PRESS_MIN_SR,
  HARD_ST_PRESS_CAP_U,
} from '../src/lib/hardMuteExceptionOverlay.js';
import {
  applyHardAgMuteOverlay,
  isHardAgMuteLive,
  isHardAgMarginLive,
  HARD_AG_MUTE_FROM,
  HARD_AG_MARGIN_FROM,
  HARD_AG_MUTED_BY,
} from '../src/lib/hardAgMuteOverlay.js';
import {
  applyHardStForRequireOverlay,
  isHardStForRequireLive,
  HARD_ST_FOR_REQUIRE_FROM,
  HARD_ST_FOR_MUTED_BY,
} from '../src/lib/hardStForRequireOverlay.js';
import {
  applyGoldStackSizeCapOverlay,
  isGoldStackSizeCapLive,
  GOLD_STACK_SIZE_CAP_FROM,
  GOLD_STACK_SIZE_CAP,
  GOLD_STACK_SIZE_CAPPED_BY,
} from '../src/lib/goldStackSizeCapOverlay.js';
import {
  applyHardUnoppFloorOverlay,
  isHardUnoppFloorLive,
  HARD_UNOPP_FLOOR_FROM,
  HARD_UNOPP_FLOOR_U,
  HARD_UNOPP_MIN_SR,
  HARD_UNOPP_FLOORED_BY,
  HARD_UNOPP_STAKE_TIER,
} from '../src/lib/hardUnoppFloorOverlay.js';
import {
  applyFormTierOverlay,
  isFormTierLive,
  isFormMuteStamp,
  isFormRescueStamp,
  FORM_TIER_FROM,
  FORM_BOOST_FLOOR_U,
  FORM_BOOST_CAP_U,
  FORM_RESCUE_U,
  FORM_PRESS_MIN_SR,
  FORM_OUT_MUTED_BY,
  FORM_CONTESTED_MUTED_BY,
  FORM_PRESS_BOOSTED_BY,
  FORM_PRESS_RESCUED_BY,
} from '../src/lib/formTierOverlay.js';
import {
  evaluateFadeProvenHoldFromTicket,
} from '../src/lib/fadeProvenHold.js';
import {
  SPORT_UNLOCK_GATE_FROM,
  applySportConfirmedUnlockOverlay,
  buildSportConfirmedCounts,
  isSportUnlockGateLive,
} from '../src/lib/sportConfirmedUnlock.js';
import {
  CLIMATE_TURNOUT_GATE_FROM,
  applyClimateTurnoutOverlay,
  buildClimateBySport,
  climateForSport,
  isClimateTurnoutGateLive,
  sideRowsFromPickDocs,
  ticketAbFeatures,
} from '../src/lib/climateTurnoutCap.js';
import {
  STEAM_TAIL_POLICY_FROM,
  STEAM_TAIL_MUTED_BY,
  applySteamTailPolicyFromTicket,
  countSourceAbOnSide,
  isSteamTailPolicyLive,
  resolveSteamLifecycle,
} from '../src/lib/steamTailPolicy.js';
import {
  isRankEligibleOnSourceB,
} from '../src/lib/actionLockPin.js';
import { oddsCap } from '../src/lib/oddsCap.js';
import { stakePriceOdds } from '../src/lib/payOdds.js';
import {
  applyMlDoorSteamPolicy,
  mlDoorKind,
  mlDoorSteamStamp,
  ML_DOOR_RESCUE_BY,
  ML_DOOR_STAKE_TIER,
  ML_DOOR_UNCOUNTED_REASONS,
} from '../src/lib/mlDoorSteamPolicy.js';
import {
  TOP3_PICK_PROMOTED_BY,
  TOP3_PICK_RESCUED_BY,
  TOP3_PICK_STAKE_TIER,
  applyTop3PickRung,
  isTop3PickLive,
  oppositeStakeUnits,
  top3PickStamp,
} from '../src/lib/top3PickRung.js';
import {
  GAP_LEAD_PROMOTED_BY,
  GAP_LEAD_RESCUED_BY,
  GAP_LEAD_STAKE_TIER,
  applyGapLeadRescue,
  gapConfirmedWallets,
  gapLeadStamp,
  isGapLeadLive,
} from '../src/lib/gapLeadRescue.js';
import { loadMorningRanks } from './lib/morningRankCache.js';
import { cbbV12StakeMuted, CBB_MATURE_MUTED_BY } from '../src/lib/cbbStakeMute.js';
import {
  V12PLUS_ML_DISABLED_MUTED_BY,
  V12PLUS_ML_DISABLED_REASON,
  V12PLUS_ML_STAKE_DISABLED_FIELD,
  V12PLUS_ML_STAKE_DISABLED_REASON_FIELD,
  V12PLUS_ML_UNITS_PRE_FIELD,
  applyV12plusMlStakeDisable,
  isV12plusMlDisabled,
} from '../src/lib/v12plusMlDisabled.js';
import {
  EARLY_MOVE_MUTED_BY,
  EARLY_MOVE_REASON,
  decideEarlyMove,
  earlyMoveFrom,
  earlyMoveMuted,
  earlyMoveStakes,
  earlyMoveStamp,
} from '../src/lib/earlyMoveMute.js';
import {
  BOARD_SCORE_MUTED_BY,
  BOARD_SCORE_REASON,
  BOARD_SCORE_RESCUED_BY,
  BOARD_SCORE_STAKE_TIER,
  applyBoardScore,
  boardHeldCard,
  boardOppositeSide,
  boardOppositeUnits,
  boardScoreFrom,
  boardScoreMuted,
  boardScoreRescued,
  boardScoreStakes,
  boardScoreStamp,
  boardSpreadRaiseOffFrom,
  boardSpreadRaises,
  boardStampWallets,
  boardStoredCard,
  boardTrustWallets,
  isBoardScoreLive,
  readBoardCard,
} from '../src/lib/boardScore.js';
import {
  applyEdgeUnder5Mute,
  blendEdgeForSide,
  EDGE_UNDER5_MUTED_BY,
  edgeUnder5Stamp,
} from '../src/lib/edgeUnder5.js';
import {
  T5_LEAD_FROM,
  T5_LEDGER_COLLECTION,
  T5_NO_T5_ST_MUTED_BY,
  applyT5Lead,
  hydrateT5SeasonLedger,
  setT5SeasonLedger,
  t5LeadForSide,
  t5LeadStamp,
  t5OppHasT5,
  t5StSteamOn,
} from '../src/lib/t5LeadPolicy.js';
import {
  applyPressUnder5Cap,
  pressUnder5CapStamp,
} from '../src/lib/pressUnder5Cap.js';
import {
  applyOgEdgeStake,
  ogEdgeStakeStamp,
} from '../src/lib/ogEdgeStake.js';
import {
  ML_MINI_MUTED_BY,
  ML_MINI_RESCUED_BY,
  ML_MINI_STAKE_TIER,
  applyMlMiniRung,
  mlMiniStamp,
  qualifyingMinis,
} from '../src/lib/mlMiniRung.js';
import {
  SPREAD_STEAM_RESCUED_BY,
  SPREAD_STEAM_STAKE_TIER,
  applySpreadSteamRung,
  qualifyingSpreadSteam,
  spreadSteamStamp,
} from '../src/lib/spreadSteamRung.js';
import {
  TOTAL_MINI_RESCUED_BY,
  TOTAL_MINI_STAKE_TIER,
  applyTotalMiniRung,
  qualifyingTotalMinis,
  totalMiniStamp,
} from '../src/lib/totalMiniRung.js';
import {
  ML_PRESS_MUTED_BY,
  ML_PRESS_RESCUED_BY,
  ML_PRESS_STAKE_TIER,
  applyMlPressRung,
  mlPressStamp,
  qualifyingPresses,
} from '../src/lib/mlPressRung.js';
import {
  V13_ML_COUNT_OPENS_PROMOTED_BY,
  V13_ML_DOOR_SPREAD_WIDE,
  V13_ML_MUTED_BY,
  V13_ML_OPENED_BY_COUNT,
  V13_ML_OPENED_BY_FIELD,
  V13_ML_RESCUED_BY,
  V13_ML_SPREAD_WIDE_PROMOTED_BY,
  V13_ML_STAKE_TIER,
  applyV13MlPath,
  v13CountOpensSide,
  v13MlStamp,
  v13OpensSide,
  v13SpreadWideOpensSide,
} from '../src/lib/v13MlPath.js';
import {
  TRUSTED_SPREAD_MUTED_BY,
  TRUSTED_SPREAD_RESCUED_BY,
  TRUSTED_SPREAD_STAKE_TIER,
  applyTrustedSpreadPath,
  trustedSpreadStamp,
} from '../src/lib/trustedSpreadPath.js';
import {
  TRUSTED_TOTAL_MUTED_BY,
  TRUSTED_TOTAL_PROMOTED_BY,
  TRUSTED_TOTAL_RESCUED_BY,
  TRUSTED_TOTAL_STAKE_TIER,
  applyTrustedTotalPath,
  trustedTotalOneSize,
  trustedTotalOneSizeFrom,
  trustedTotalOpensSide,
  trustedTotalAlone,
  trustedTotalStamp,
  trustedTotalStarLadder,
} from '../src/lib/trustedTotalPath.js';
import { isSportDoorLive, trustedCountStamp } from '../src/lib/trustedList.js';
import {
  ML_SKILL_STAMP_FIELDS,
  applyMlSkillRung,
  isMlSkillLive,
  mlSkillFrom,
  mlSkillStakes,
  mlSkillStamp,
} from '../src/lib/mlSkillRung.js';
import {
  ML_CONFIRM_MUTED_BY,
  ML_CONFIRM_REASON,
  ML_CONFIRM_STAMP_FIELDS,
  applyMlConfirm,
  isMlConfirmLive,
  mlConfirmFrom,
  mlConfirmMuted,
  mlConfirmWouldCancel,
  mlConfirmStakes,
  mlConfirmStamp,
} from '../src/lib/mlConfirm.js';
import {
  ML_AGREE_STAMP_FIELDS,
  applyMlAgree,
  isMlAgreeLive,
  mlAgreeFrom,
  mlAgreePressed,
  mlAgreeStakes,
  mlAgreeStamp,
  mlAgreeStampMoved,
} from '../src/lib/mlAgree.js';
import {
  ML_STAR_HOLD_MUTED_BY,
  ML_STAR_MUTED_BY,
  ML_STAR_REASON,
  ML_STAR_RESCUED_BY,
  ML_STAR_STAKE_TIER,
  ML_STAR_STAMP_FIELDS,
  applyMlStar,
  isMlStarLive,
  isMlStarNetReopenLive,
  isMlStarNetRescueLive,
  mlStarBoosted,
  mlStarCancelled,
  mlStarFrom,
  mlStarNetReopen,
  mlStarNetReopenFrom,
  mlStarNetRescue,
  mlStarNetRescueFrom,
  mlStarRescued,
  mlStarStakes,
  mlStarStamp,
  mlStarStampMoved,
} from '../src/lib/mlStar.js';
import {
  ML_SORT_MUTED_BY,
  ML_SORT_REASON,
  ML_SORT_STAMP_FIELDS,
  applyMlSort,
  isMlSortLive,
  mlSortBoostOn,
  mlSortBoosted,
  mlSortCancelOn,
  mlSortCancelled,
  mlSortFrom,
  mlSortStakes,
  mlSortStamp,
  mlSortStampMoved,
} from '../src/lib/mlSort.js';
import {
  ML_CONSENSUS_STAMP_FIELDS,
  applyMlConsensus,
  isMlConsensusLive,
  mlConsensusFrom,
  mlConsensusHoldOn,
  mlConsensusMoved,
  mlConsensusStakes,
  mlConsensusStamp,
  mlConsensusStampMoved,
  mlConsensusUpOn,
} from '../src/lib/mlConsensus.js';
import {
  ST_SORT_MUTED_BY,
  ST_SORT_REASON,
  ST_SORT_STAMP_FIELDS,
  applyStSort,
  isStSortLive,
  stSortBoostOn,
  stSortBoosted,
  stSortCancelOn,
  stSortCancelled,
  stSortFrom,
  stSortStakes,
  stSortStamp,
  stSortStampMoved,
} from '../src/lib/stSort.js';
import {
  ML_WALLET_COUNT_STAMP_FIELDS,
  applyMlWalletCount,
  isMlWalletCountLive,
  mlWalletCountFrom,
  mlWalletCountStakes,
  mlWalletCountStamp,
} from '../src/lib/mlWalletCount.js';
import {
  T5_EDGE_BAND_RESCUED_BY,
  T5_EDGE_BAND_STAKE_TIER,
  applyT5EdgeBandRescue,
  t5EdgeBandLabel,
  t5EdgeBandStamp,
} from '../src/lib/t5EdgeBandRescue.js';
import {
  MOVED_AGAINST_FROM,
  MOVED_AGAINST_MUTED_BY,
  decideMovedAgainst,
  emptyMovedAgainstLedger,
  loadMovedAgainstLedger,
  movedAgainstStamp,
  steamMoveM,
  steamPctsFromPinn,
} from '../src/lib/movedAgainstEdge.js';
import {
  MID_BAND_MUTED_BY,
  SHORT_MOVE_MUTED_BY,
  STEAM_BOOK_FROM,
  applySteamBook,
  steamBookStamp,
  t5MarketLead,
} from '../src/lib/steamBookPolicy.js';
import {
  evaluatePressLadder,
  atpMayStake,
  pressStamp,
  stampedPressEdge,
  isPressLadderLive,
  isPressStampLive,
  isPressEdgeNetLive,
  trustMarginRead,
  applyPressEdgeNetClamp,
  pressEdgeNetStamp,
  PRESS_EDGE_NET_FROM,
  PRESS_EDGE_NET_HOLE_MAX,
  PRESS_EDGE_NET_BAD,
  PRESS_EDGE_NET_MIN_UNITS,
  PRESS_EDGE_NET_MUTED_BY,
  PRESS_LADDER_FROM,
  PRESS_GATE_MUTED_BY,
  isPressMirrorLive,
  isPressMirrorShape,
  evaluatePressMirror,
  pressMirrorEval,
  pressMirrorStamp,
  PRESS_M_FROM,
  PRESS_M_UNITS,
  PRESS_M_STAKE_TIER,
  PRESS_M_SUPERSEDED_REASON,
  isSteamSLive,
  STEAM_S_FROM,
  STEAM_S_STAKE_TIER,
  isSoloQLive,
  SOLO_Q_FROM,
  SOLO_Q_STAKE_TIER,
  isFadeFLive,
  FADE_F_FROM,
  FADE_F_STAKE_TIER,
  FADE_F_VETO_MUTED_BY,
  FADE_F_UNITS,
  STEAM_S_UNITS,
  STEAM_C_UNITS,
  PRESS_X_UNITS,
  PRESS_X_UNITS_STEAM_ON,
  PRESS_N_UNITS_CLEAN,
  PRESS_N_UNITS_MOVED,
  PRESS_U_UNITS,
  PRESS_BAND_4_UNITS,
  PRESS_DOG_IMPLIED_MAX,
  PRESS_DOG_UNITS,
  R6_UNITS,
  isTrustLive,
  TRUST_FROM,
  TRUST_G_STAKE_TIER,
  TRUST_G_UNITS,
  TRUST_G_SHORT_UNITS,
  TRUST_G_SWEET_UNITS,
  TRUST_G_SHORT_V13_UNITS,
  isTrustGPriceLive,
  TRUST_G_TIER,
  TRUST_G_RATIO_MAX,
  TRUST_G_SWEET_MIN,
  TRUST_G_SWEET_MAX,
  TRUST_TIER_MIN,
  ML_FLOOR_UNITS,
  ML_FLOOR_IMPLIED_MIN,
  ML_FLOOR_IMPLIED_MAX,
  ST_CAP_UNITS,
  SPREAD_CAP_UNITS,
  TRUST_S_STAKE_TIER,
  TRUST_S_UNITS,
  TRUST_S_PRESS_UNITS,
  TRUST_S_IMPLIED_MIN,
  TRUST_S_IMPLIED_MAX,
  TRUST_T_STAKE_TIER,
  TRUST_T_MIN_FOR,
  TRUST_T_UNITS,
  TRUST_T_PRESS_UNITS,
  TRUST_T_PRESS_IMPLIED_MAX,
  TRUST_M_MARGIN,
  TRUST_M_ML_UNITS,
  TRUST_M_FLOOR_UNITS,
  TRUST_M_CONVICTION_RATIO,
  TRUST_M_DOLLAR_MARGIN,
  TRUST_M_STRONG_FLOOR_UNITS,
  TRUST_M_PLUS1_CEIL_UNITS,
  isTrustMRule,
  isTrustAgsBypass,
  groupHasTrustedWallet,
  isTrustedPositionWallet,
} from '../src/lib/pressLadderOverlay.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(__dirname, '../public');

/** Display names for fair-book cascade (matches snapshotPinnacle.js). */
const FAIR_BOOK_DISPLAY = {
  pinnacle: 'Pinnacle',
  circa: 'Circa',
  bookmaker: 'Bookmaker',
  lowvig: 'LowVig',
  betonlineag: 'BetOnline',
};
function fairBookLabel(key) {
  return FAIR_BOOK_DISPLAY[key] || (key ? String(key) : 'Pinnacle');
}
// ── Constants ───────────────────────────────────────────────────────────────
// AGS-Unified v9 — every gate (lock, mute, tier, sizing) reads ONLY from the
// AGS-U composite + calibration quintiles. The legacy v7.x routes (HC margin,
// Δw≥2, Δw=1+AGS, ags-rescue, Σ-floor, etc.) and their per-version cutover
// constants are gone. The 5 features driving AGS-U live in src/lib/ags.js;
// see that file for design rationale + holdout backtest evidence.
const QUALITY_CONTRIB_CUT = 30;
const WHITELIST_CONSENSUS_VERSION = 9;

// Base unit sizing per market (multiplied by agsSizeMultiplier(ags) to get
// final units). These are the LOCK-tier (q60..q80) defaults; ELITE/PREMIUM
// scale up via the multiplier (≥ q90 → 2.00×, ≥ q80 → 1.50×) and
// LEAN/WEAK scale down (≥ q40 → 0.50×, ≥ q20 → 0.20×, < q20 → 0).
const BASE_UNITS_ML            = 2.50;
const BASE_UNITS_SPREAD_TOTAL  = 1.50;

// Odds caps — src/lib/oddsCap.js. Long dogs clamp; +120 or shorter is uncapped.

// T-15 freeze window (matches browser).
const T_MINUS_15_MIN_MS = 15 * 60 * 1000;

// CLI args. --force is the only override; it bypasses the T-15 freeze for
// one-shot fixes of state that got stuck post-freeze in an old broken cycle.
const argv = process.argv.slice(2);
const DRY_RUN = argv.includes('--dry-run');
const FORCE = argv.includes('--force');
const dateArg = argv.find(a => a.startsWith('--date='));
// ET date — picks/positions are date-tagged in America/New_York, not UTC.
// Without this, after ~8 PM ET we'd target tomorrow's date and find no
// positions (positions are still being written under today's ET date).
const TARGET_DATE = dateArg
  ? dateArg.split('=')[1]
  : new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

const OPERATOR_MUTED_BY = 'manual';
/** Operator pull — last writer after all sizing. Survives steam-tail / RANK-rescue republish. */
function isOperatorKilled(pick, side, sd) {
  if (sd && sd.manualMute === true) return true;
  const id = pick?._id || pick?.id || '';
  return id === '2026-09-20_WNBA_sea_lva' && String(side) === 'home';
}

// ── AGS-Unified v9 helpers ─────────────────────────────────────────────────
// Every helper here reads ONLY the AGS-U composite + calibration. Δw,
// HC margin, and Δq are computed for diagnostic stamping (so the v6
// daily report can still slice cohorts by them) but they are never
// consulted to make a lock/mute/sizing decision.

// Stars from AGS-U value — quintile-based, monotone with composite.
//   ≥ q90 → 5.0   (ELITE)
//   ≥ q80 → 4.5   (PREMIUM)
//   ≥ q60 → 4.0   (LOCK)
//   ≥ q40 → 3.0   (LEAN)
//   ≥ q20 → 2.5   (WEAK)
//   <  q20 → 1.0  (FADE)
function starsFromAgs(ags, calibration) {
  if (ags == null || !Number.isFinite(ags)) return 1.0;
  const q = (calibration && calibration.quintiles) ? calibration.quintiles : AGS_FALLBACK_CALIBRATION.quintiles;
  if (ags >= q.q90) return 5.0;
  if (ags >= q.q80) return 4.5;
  if (ags >= q.q60) return 4.0;
  if (ags >= q.q40) return 3.0;
  if (ags >= q.q20) return 2.5;
  return 1.0;
}

// v12 stars from tier label. Tier already encodes the quintile band so we
// don't need to re-quintize the raw score. Tier names match v11 vocabulary
// (ELITE/PREMIUM/LOCK/LEAN/WEAK/FADE) — semantics changed but labels stable.
//   ELITE   → 5.0
//   PREMIUM → 4.5
//   LOCK    → 4.0
//   LEAN    → 3.0
//   WEAK    → 2.5
//   FADE    → 1.0
function starsFromTierV12(tier) {
  switch (tier) {
    case 'ELITE': return 5.0;
    case 'PREMIUM': return 4.5;
    case 'LOCK': return 4.0;
    case 'LEAN': return 3.0;
    case 'WEAK': return 2.5;
    case 'FADE':
    default: return 1.0;
  }
}

// Lock tier from AGS-U value. Wraps src/lib/ags::agsTierFromValue so the
// label and cutoffs stay in lockstep with the client. Six tiers map 1:1 to
// the agsSizeMultiplier sizing bands.
function lockTierFromAgs(ags, calibration) {
  return agsTierFromValue(ags, calibration);
}

// Health status from AGS-U value.
//   AGS-U missing                       → MUTED  (no_ags_signal)
//   < AGS_MIN_PROVEN_WALLETS proven     → MUTED  (insufficient_proven_wallets)
//   < q20 (calibrated hard mute floor)  → MUTED  (ags_hard_mute, "FADE" tier)
//   else                                → ACTIVE
//
// No CANCELLED state — the legacy `winners_killed` (Δw ≤ -2) was a proxy
// for "the proven-wallet stack overwhelmingly opposes this side", which
// AGS-U captures directly (any pick with strongly opposing wallets has
// AGS-U ≪ q20 and trips the hard mute). One signal, one decision.
function evaluateBaseHealth({ ags, agsProvenTotal, calibration }) {
  if (ags == null || !Number.isFinite(ags)) {
    return { status: 'MUTED', reason: 'no_ags_signal' };
  }
  if (Number.isFinite(agsProvenTotal) && agsProvenTotal < AGS_MIN_PROVEN_WALLETS) {
    return { status: 'MUTED', reason: 'insufficient_proven_wallets' };
  }
  if (meetsAgsHardMute(ags, calibration)) {
    return { status: 'MUTED', reason: 'ags_hard_mute' };
  }
  return { status: 'ACTIVE', reason: null };
}

// Sizing — base × AGS-U sizing multiplier × odds cap.
// AGS-U < q20 returns 0 via agsSizeMultiplier (HARD MUTE).
// Same formula for ML, SPREAD, TOTAL — only the base differs.
// v11 path — preserved for reference/shadow stamps only. v12 is now
// authoritative for finalUnits (see unitsFromAgsV12 below).
function unitsFromAgs(ags, marketType, odds, calibration) {
  if (ags == null || !Number.isFinite(ags)) return 0;
  const m = agsSizeMultiplier(ags, calibration);
  if (m === 0) return 0;
  const base = (marketType === 'SPREAD' || marketType === 'TOTAL')
    ? BASE_UNITS_SPREAD_TOTAL
    : BASE_UNITS_ML;
  const capped = oddsCap(base * m, odds);
  return Math.round(capped * 100) / 100;
}

// v12 sizing — agsV12SizeMultiplier returns ABSOLUTE units (the ladder is
// the answer, not a multiplier on top of a per-market base). Mute rule:
// score ≤ 0 → 0. Ladder: 0.25/0.50/1.00/3.00/5.00 for SMALL/LEAN/LOCK/
// PREMIUM/ELITE. Same odds-cap as v11 so long underdogs don't get sized up.
function unitsFromAgsV12(scoreV12, odds, calibration) {
  if (scoreV12 == null || !Number.isFinite(scoreV12) || scoreV12 <= 0) return 0;
  const units = agsV12SizeMultiplier(scoreV12, calibration);
  if (units === 0) return 0;
  const capped = oddsCap(units, odds);
  return Math.round(capped * 100) / 100;
}

// ── AGS-Unified v12.1 — HC-margin staking cutover ───────────────────────────
// V12 still SELECTS the side (score > 0). From this date forward the STAKE +
// display tier come from the HC margin (see agsV12HcStake in src/lib/ags.js):
//   margin 2 → SUPER 6u, margin 1 → TOP 4u, margin ≥3 → CONFIRMED 1u,
//   non-HC or WEAK-tier HC → MONITORING 0u (visible, never staked).
// Picks dated before this keep their score-quintile ladder so the dashboard
// can split the eras cleanly (history is never rewritten).
const V12_1_EFFECTIVE_FROM = '2026-06-15';
function isV121Eligible(pickDate) {
  if (!pickDate || typeof pickDate !== 'string') return false;
  // ISO YYYY-MM-DD strings compare lexicographically == chronologically.
  return pickDate >= V12_1_EFFECTIVE_FROM;
}

// v12.1 sizing — derive { stakeTier, units } from the HC margin via
// agsV12HcStake, then apply the same odds cap as the score ladder. MONITORING
// and FADE return 0u. Returns post-cap, rounded units alongside the stake tier.
function hcStakeFromV12({ scoreV12, scoreTier, hcMargin, miniHcMargin, odds, calibration }) {
  const { stakeTier, unitsRaw } = agsV12HcStake({
    score: scoreV12,
    scoreTier,
    hcMargin,
    miniHcMargin,
    calibration,
  });
  if (!unitsRaw) return { stakeTier, units: 0 };
  const capped = oddsCap(unitsRaw, odds);
  return { stakeTier, units: Math.round(capped * 100) / 100 };
}

// v12 health — score ≤ 0 is MUTED by rule (no separate calibrated mute
// floor; the mute IS the rule). Active otherwise.
function evaluateBaseHealthV12({ scoreV12 }) {
  if (scoreV12 == null || !Number.isFinite(scoreV12)) {
    return { status: 'MUTED', reason: 'no_agsv12_signal' };
  }
  if (scoreV12 <= 0) {
    return { status: 'MUTED', reason: 'agsv12_mute_below_zero' };
  }
  return { status: 'ACTIVE', reason: null };
}

// ── Wallet consensus reconstruction (mirrors UI computeWalletConsensus) ─────
function dedupBySide(positions) {
  const m = new Map();
  for (const p of positions) {
    if (!p.wallet || !p.side) continue;
    const k = `${String(p.wallet).toLowerCase()}|${p.side}`;
    const cur = m.get(k);
    if (!cur || (p.invested || 0) > (cur.invested || 0)) m.set(k, p);
  }
  return [...m.values()];
}

function computeWalletConsensus(rawPositions, mySide, sport, walletProfiles) {
  const out = {
    forW: 0, agW: 0, delta: 0,
    qualityForT30: 0, qualityAgT30: 0, qualityMargin: 0,
    hcConfFor: 0, hcConfAg: 0, hcDominant: false, hcMargin: 0,
    miniHcConfFor: 0, miniHcConfAg: 0, miniHcMargin: 0,
  };
  if (!Array.isArray(rawPositions) || !mySide || !sport) return out;
  const positions = dedupBySide(rawPositions);
  let qFor = 0, qAg = 0, forW = 0, agW = 0, hcF = 0, hcA = 0, mhcF = 0, mhcA = 0;
  for (const p of positions) {
    const short = String(p.walletShort || p.wallet || '').slice(-6).toLowerCase();
    const profile = walletProfiles.get(short) || walletProfiles.get(short.toUpperCase());
    const sportRec = profile?.bySport?.[sport];
    const modelSr = Number.isFinite(Number(p.v8_sizeRatio)) && Number(p.v8_sizeRatio) > 0
      ? Number(p.v8_sizeRatio)
      : (p.avgSportBet > 0 ? (p.invested || 0) / p.avgSportBet : null);
    const sr = stakeSizeRatio(
      { invested: p.invested, sizeRatio: modelSr, v8_sizeRatio: p.v8_sizeRatio },
      profile,
      sport,
    ) ?? modelSr ?? 0;
    const c = p.v8_walletContribution ?? 0;
    if (c >= QUALITY_CONTRIB_CUT) {
      if (p.side === mySide) qFor++;
      else if (p.side) qAg++;
    }
    if (isProvenSportRec(sportRec)) {
      if (p.side === mySide) forW++;
      else if (p.side) agW++;
    }
    if (isConfirmedSportRec(sportRec) && sr >= HC_RATIO) {
      if (p.side === mySide) hcF++;
      else if (p.side) hcA++;
    } else if (isConfirmedSportRec(sportRec) && sr >= HC_MINI_FLOOR) {
      // Mini-HC band: CONFIRMED + sized HC_MINI_FLOOR ≤ sizeRatio < HC_RATIO.
      if (p.side === mySide) mhcF++;
      else if (p.side) mhcA++;
    }
  }
  out.forW = forW;
  out.agW = agW;
  out.delta = forW - agW;
  out.qualityForT30 = qFor;
  out.qualityAgT30 = qAg;
  out.qualityMargin = qFor - qAg;
  out.hcConfFor = hcF;
  out.hcConfAg = hcA;
  out.hcMargin = hcF - hcA;
  out.hcDominant = hcF >= 1 && hcA === 0;
  out.miniHcConfFor = mhcF;
  out.miniHcConfAg = mhcA;
  out.miniHcMargin = mhcF - mhcA;
  return out;
}

// ── AGS calibration + per-wallet tier lookup ────────────────────────────────
// Loaded once per main() invocation. Writes back nothing — purely a read of
// the calibration doc the daily cron maintains. Falls back to the
// hardcoded last-known-good values in src/lib/ags.js if Firestore is empty
// (cold start, cron failure, etc.) so AGS computation never blocks the
// lock pipeline.
async function loadAgsCalibration(db) {
  try {
    const d = await db.collection('agsCalibration').doc('current').get();
    if (d.exists) {
      const data = d.data();
      if (data && data.normalizers) {
        return { ...data, source: data.source || 'firestore' };
      }
    }
    console.warn('[ags] agsCalibration/current missing or malformed — using fallback calibration');
    return AGS_FALLBACK_CALIBRATION;
  } catch (e) {
    console.warn('[ags] failed to load calibration, using fallback:', e.message);
    return AGS_FALLBACK_CALIBRATION;
  }
}

// isProvenFn lives in src/lib/marketProvenCarve.js — Door 2 sport Proven
// only. HARD+ is overlay, not Proven. v12 quality uses the sport book.

// HC eligibility — CONFIRMED tier only. The sizeRatio ≥ HC_RATIO threshold
// is enforced inside aggregateSideProven. This is strictly stricter than
// isProven (FLAT-tier wallets count toward proven aggregates but not toward
// HC subset features).
function buildIsHcEligibleFn(walletProfiles) {
  return (walletShort, sport) => {
    if (!walletShort || !sport) return false;
    const key = String(walletShort).toLowerCase();
    const profile = walletProfiles.get(key) || walletProfiles.get(key.toUpperCase());
    return isConfirmedSportRec(profile?.bySport?.[sport]);
  };
}

// v11 — returns the wallet's top-level `profile.picks` aggregate (any-sport
// featured-pick history) at scoring time. Drives the AGS-U v11 dWinnerCtPreA
// feature. `profile.picks` is refreshed every cron cycle by exportWalletProfiles.js
// so this is near-causal in production (lag = time since last profile export).
function buildWalletStatsFn(walletProfiles) {
  return (walletShort) => {
    if (!walletShort) return null;
    const key = String(walletShort).toLowerCase();
    const profile = walletProfiles.get(key) || walletProfiles.get(key.toUpperCase());
    const picks = profile?.picks;
    if (!picks) return null;
    return {
      picksN: Number(picks.n) || 0,
      picksFlatRoi: Number(picks.flatRoi) || 0,
    };
  };
}

// v12 prior stats — buildWalletPriorStatsFn lives in marketProvenCarve.js
// (Door 2 sport Source B book). Same near-causal lag as v11 (~8 min).

// ── RANK-RESCUE (2-for-0 wallet slice) ──────────────────────────────────────
// A side "qualifies" when ≥2 ELIGIBLE whitelist wallets back it and 0 back the
// other side. Eligible = whitelistTier ∈ {CONFIRMED,FLAT,WR50} AND ≥8 settled
// Action (Source B) bets in-sport; featured n only if the Action book is empty.
// Used ONLY to rescue HC-muted picks — NOT to up-size already-staked picks.
const RANK_RESCUE_UNITS = 4;
function isRankEligible(profile, sport) {
  return isRankEligibleOnSourceB(profile, sport);
}
function computeRankSlice(walletDetails, mySide, sport, walletProfiles) {
  if (!Array.isArray(walletDetails) || !mySide || !sport) return { backing: 0, against: 0, qualifies: false };
  let backing = 0, against = 0;
  const seen = new Set();
  for (const w of walletDetails) {
    const short = String(w.walletShort || w.wallet || '').slice(-6).toLowerCase();
    if (!short || seen.has(short)) continue;            // one vote per wallet
    seen.add(short);
    const profile = walletProfiles.get(short) || walletProfiles.get(short.toUpperCase());
    if (!isRankEligible(profile, sport)) continue;
    if (w.side === mySide) backing++;
    else if (w.side) against++;
  }
  return { backing, against, qualifies: backing >= 2 && against === 0 };
}

// CONFIRMED-UNOPP / CONFIRMED-Q1 promote — see walletClvSkill.js
/** Live flatDollar Q map (sport → wallet → Q); set once in main() after profiles load. */
let FLAT_DOLLAR_Q_BY_SPORT = new Map();
/** NFL/CFB Confirmed-n by sport — sport unlock CAP preload (Idea 1). */
let SPORT_CONFIRMED_N_BY_SPORT = new Map();
let movedAgainstLedger = emptyMovedAgainstLedger();
/** sport → { color, activeA, activeAB, pctABRoster, … } for TARGET_DATE */
let CLIMATE_BY_SPORT = new Map();

/**
 * Rebuild sport-day climate from live position groups + today's pick docs.
 * RED = no Sharp A on any FOR side that sport-day → half exposure at size time.
 *
 * walletProfiles MUST be passed in — it lives on main()'s stack, not module
 * scope. PR #103 closed over it here and ReferenceError'd every fetch cycle
 * (2026-08-30: zero shipped locks) before createMissingLockedPicks ran.
 */
function refreshClimateBySport({ groups = null, pickDocs = null, walletProfiles = null } = {}) {
  const rows = [];
  if (groups && typeof groups.entries === 'function') {
    for (const [key, positions] of groups.entries()) {
      const sport = String(key || '').split('|')[0];
      if (!sport || !Array.isArray(positions) || !positions.length) continue;
      const bySide = new Map();
      for (const p of positions) {
        const side = p?.side;
        if (!side) continue;
        if (!bySide.has(side)) bySide.set(side, []);
        bySide.get(side).push(p);
      }
      const marketType = String(key || '').split('|')[2] || null;
      for (const [side, posList] of bySide) {
        rows.push({
          sport,
          side,
          walletDetails: mapPositionsToStakeWalletDetails(posList, sport, walletProfiles, marketType),
        });
      }
    }
  }
  if (Array.isArray(pickDocs) && pickDocs.length) {
    rows.push(...sideRowsFromPickDocs(pickDocs, { date: TARGET_DATE }));
  }
  CLIMATE_BY_SPORT = buildClimateBySport(rows, FLAT_DOLLAR_Q_BY_SPORT);
  return CLIMATE_BY_SPORT;
}
// (ALL live CONFIRMED × size≥0.5 × unopposed by CONFIRMED → 1u rescue).

// ── SHARP-RESCUE / v12abc "c" ───────────────────────────────────────────────
// Door (unchanged): score > 0, still 0u after HC + RANK.
//
// From SHARP_C_EDGE_NET_FROM (2026-07-19): EDGE / netCLV two-gate replaces
// proven-$ quality. Jun1+ CF: ~53.5% WR · +9u vs legacy Path C −23u.
//   • BOTH  (EDGE ≥ 5 AND netCLV ≥ 5) → SHARP @ 3u
//   • ONE   (exactly one clears)      → SHARP-LEAN @ 1.5u
//   • NEITHER                         → stay 0u
// EDGE = winner-align mean FOR − (mean AG ?? 50); net = causal netMeanPrior.
// Sport WR: Source A only through 2026-08-12; from 2026-08-13 → 70% B / 30% A.
//
// Legacy (SHARP_LIVE_FROM .. pre EDGE_NET): proven-$ + mean picks.wr + forCount
// (+ retune chalk/for≥3). Still used for MINI- cut / pre-cutover TOP+ boost.
// Graded/COMPLETED docs are never rewritten either way.
const SHARP_LIVE_FROM   = '2026-06-26';  // original Path C cutover
const SHARP_C_RETUNE_FROM = '2026-07-12'; // optimal-levels cutover (include today; was 07-13)
const SHARP_C_EDGE_NET_FROM = '2026-07-19'; // EDGE/net two-gate Path C + TOP NEITHER mute
const EDGE_NET_SIZE_FROM = '2026-07-19'; // board-wide BOTH boost / soft NEITHER shrink + RANK tape-exempt
const EDGE_BAND_SIZE_FROM = '2026-07-20'; // Path A/C EDGE ladder live (v1: mute<5 · half 5–10)
const EDGE_BAND_MUTE7_FROM = '2026-07-22'; // v2: mute<7 · ×0.75 on 7–10 · boost≥10
const EDGE_BAND_ABS_FROM = '2026-08-03'; // v3: absolute units — <7≤1u · 7–11→2–3u · ≥11→4–6u
const EDGE_RANK_BAND_FROM = '2026-07-22'; // RANK-only EDGE overlay (forward-only)
const SHARP_MIN_QN      = 8;             // min settled positions for a $ROI read
const SHARP_MIN_QROI    = 10;            // positions.dollarRoi threshold (%)
const SHARP_MIN_PN      = 5;             // min settled picks to count toward wr
const SHARP_WR_BASE     = 50;            // mean picks.wr floor — legacy SHARP
const SHARP_WR_PRIME    = 55;            // mean picks.wr floor — legacy SHARP-PRIME
const SHARP_MIN_FOR_LEGACY = 2;          // pre-retune consensus floor
const SHARP_MIN_FOR_RETUNE = 3;          // retune consensus floor
const SHARP_NO_CHALK_ODDS = -150;        // legacy retune: skip when odds ≤ this
const SHARP_UNITS       = 3;             // SHARP / BOTH stake
const SHARP_PRIME_UNITS = 4;             // legacy SHARP-PRIME only
const SHARP_LEAN_UNITS  = 1.5;           // ONE-gate lean stake (edge-net era)
const SHARP_EDGE_THR    = 5;
const SHARP_NET_THR     = 5;
const EDGE_NET_BOTH_MULT = 1.25;         // BOTH gate → path × 1.25 (cap 6u)
const EDGE_NET_NEITHER_SOFT_MULT = 0.5;  // soft shrink (not mute) on MINI/SHARP/CONFIRMED
/** Legacy EDGE band (2026-07-20 .. 2026-07-21): mute <5 · ×0.5 on 5–10. */
const EDGE_BAND_MUTE_BELOW_V1 = 5;
const EDGE_BAND_MID_MULT_V1 = 0.5;
/** Live EDGE band (2026-07-22 .. 2026-08-02): mute <7 · ×0.75 on 7–10. */
const EDGE_BAND_MUTE_BELOW_V2 = 7;
const EDGE_BAND_MID_MULT_V2 = 0.75;
const EDGE_BAND_BOOST_AT = 10;           // EDGE ≥ 10 → × boost (A/C + RANK) — v1/v2 / RANK
const EDGE_BAND_BOOST_MULT = 1.25;       // EDGE ≥ 10 → ×1.25 (cap 6u)
/** Absolute EDGE unit bands (2026-08-03+ Path A/C): hard clamp, not multipliers. */
const EDGE_BAND_ABS_LT7_CAP = 1;         // EDGE < 7 → max 1u
const EDGE_BAND_ABS_MID_AT = 7;          // inclusive mid lower
const EDGE_BAND_ABS_HI_AT = 11;          // EDGE ≥ 11 → 4–6u reserved
const EDGE_BAND_ABS_MID_MIN_U = 2;
const EDGE_BAND_ABS_MID_MAX_U = 3;
const EDGE_BAND_ABS_HI_MIN_U = 4;
const EDGE_BAND_ABS_HI_MAX_U = 6;
/** RANK-only EDGE bands (2026-07-22+): mute <0 · ×0.75 on 0–7 · HOLD (7,10) · boost ≥10. */
const EDGE_RANK_MUTE_BELOW = 0;
const EDGE_RANK_SOFT_AT = 7;             // inclusive soft upper bound
const EDGE_RANK_SOFT_MULT = 0.75;        // same mid mult as A/C v2
const TOP_BOOST_UNITS   = 5;             // HC-1 TOP + proven-$ → boost 4u → 5u (pre-retune only)
const MINI_REDUCED_UNITS = 1;            // gate-fail MINI (no proven-$) → 3u → 1u
/** NEITHER soft-shrink tiers (TOP/TOP+ stay hard-muted earlier; RANK exempt). */
const EDGE_NET_SOFT_NEITHER_TIERS = new Set([
  'MINI', 'MINI-', 'SHARP', 'SHARP-PRIME', 'SHARP-LEAN', 'CONFIRMED',
]);
/** Path A + Path C tiers — A/C EDGE band ladder. RANK uses RANK-only bands below. */
const EDGE_BAND_SIZE_TIERS = new Set([
  'SUPER', 'TOP', 'TOP+', 'MINI', 'MINI-', 'CONFIRMED',
  'SHARP', 'SHARP-PRIME', 'SHARP-LEAN',
]);
function isSharpRescueLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= SHARP_LIVE_FROM;
}
function isSharpCRetuneLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= SHARP_C_RETUNE_FROM;
}
function isSharpCEdgeNetLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= SHARP_C_EDGE_NET_FROM;
}
function isEdgeNetSizeLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= EDGE_NET_SIZE_FROM;
}
function isEdgeBandSizeLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= EDGE_BAND_SIZE_FROM;
}
function isEdgeBandMute7Live(pickDate) {
  return typeof pickDate === 'string' && pickDate >= EDGE_BAND_MUTE7_FROM;
}
function isEdgeBandAbsLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= EDGE_BAND_ABS_FROM;
}
function isEdgeRankBandLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= EDGE_RANK_BAND_FROM;
}
/** True when this tier should run applyEdgeBandSizeOverlay on pickDate. */
function isEdgeBandApplicable(tier, pickDate) {
  if (EDGE_BAND_SIZE_TIERS.has(tier)) return isEdgeBandSizeLive(pickDate);
  if (tier === 'RANK') return isEdgeRankBandLive(pickDate);
  return false;
}
/** Thresholds / stamps for the active EDGE band ladder version. */
function edgeBandLadderParams(pickDate) {
  if (isEdgeBandMute7Live(pickDate)) {
    return {
      muteBelow: EDGE_BAND_MUTE_BELOW_V2,
      midMult: EDGE_BAND_MID_MULT_V2,
      muteBand: 'LT7',
      muteReason: 'edge_lt7',
      midAction: 'SOFT',
      midReason: 'edge_7_10',
    };
  }
  return {
    muteBelow: EDGE_BAND_MUTE_BELOW_V1,
    midMult: EDGE_BAND_MID_MULT_V1,
    muteBand: 'LT5',
    muteReason: 'edge_lt5',
    midAction: 'HALF',
    midReason: 'edge_5_10',
  };
}
/**
 * Board-wide EDGE/net size overlay (after paths + fadeTop, before tape).
 * BOTH → ×1.25 · ONE hold · NEITHER soft ×0.5 on MINI/SHARP/CONFIRMED · RANK hold.
 * TOP/TOP+ NEITHER hard mute stays upstream (0u before this runs).
 * From EDGE_BAND_SIZE_FROM, Path A/C use applyEdgeBandSizeOverlay instead.
 */
function applyEdgeNetSizeOverlay({
  units,
  bucket,
  tier,
  edge = null,
  net = null,
  odds = null,
  oddsCapFn = null,
  unitCap = GLOBAL_UNIT_CAP,
} = {}) {
  const pre = Number.isFinite(units) ? Math.max(0, units) : 0;
  if (!(pre > 0)) {
    return { units: 0, action: 'PASS', reason: null, unitsPrePolicy: pre };
  }
  if (tier === 'RANK') {
    return { units: pre, action: 'HOLD', reason: 'rank_exempt', unitsPrePolicy: pre };
  }
  // Fail-open when neither metric could be scored (don't treat missing as NEITHER).
  const hasEdge = edge != null && Number.isFinite(Number(edge));
  const hasNet = net != null && Number.isFinite(Number(net));
  if (!hasEdge && !hasNet) {
    return { units: pre, action: 'HOLD', reason: 'fail_open_no_metrics', unitsPrePolicy: pre };
  }
  if (bucket === 'BOTH') {
    let out = Math.min(unitCap, pre * EDGE_NET_BOTH_MULT);
    if (typeof oddsCapFn === 'function') out = oddsCapFn(out, odds);
    out = Math.min(unitCap, Math.round(out * 100) / 100);
    if (Math.abs(out - pre) < 0.01) {
      return { units: pre, action: 'HOLD', reason: null, unitsPrePolicy: pre };
    }
    return { units: out, action: 'BOOST', reason: 'edge_net_both', unitsPrePolicy: pre };
  }
  if (bucket === 'ONE') {
    return { units: pre, action: 'HOLD', reason: null, unitsPrePolicy: pre };
  }
  // NEITHER
  if (EDGE_NET_SOFT_NEITHER_TIERS.has(tier)) {
    let out = Math.round(pre * EDGE_NET_NEITHER_SOFT_MULT * 100) / 100;
    if (typeof oddsCapFn === 'function') out = oddsCapFn(out, odds);
    out = Math.max(0, Math.round(out * 100) / 100);
    return { units: out, action: 'HALF', reason: 'edge_net_neither_soft', unitsPrePolicy: pre };
  }
  return { units: pre, action: 'HOLD', reason: null, unitsPrePolicy: pre };
}
/**
 * Absolute EDGE → unit bands (Path A/C, 2026-08-03+).
 *   E < 7      → max 1u (CAP, never floor a muted 0)
 *   7 ≤ E < 11 → clamp into [2, 3]
 *   E ≥ 11     → clamp into [4, 6] (≤ unitCap)
 * Odds cap may still shrink after the EDGE clamp.
 */
function clampUnitsToEdgeAbsBand(pre, edge, {
  odds = null,
  oddsCapFn = null,
  unitCap = GLOBAL_UNIT_CAP,
} = {}) {
  const e = Number(edge);
  let out;
  let action;
  let band;
  let reason;
  if (e < EDGE_BAND_ABS_MID_AT) {
    out = Math.min(pre, EDGE_BAND_ABS_LT7_CAP);
    band = 'LT7';
    reason = 'edge_lt7_cap1';
    action = Math.abs(out - pre) < 0.01 ? 'HOLD' : 'CAP';
  } else if (e < EDGE_BAND_ABS_HI_AT) {
    out = Math.min(EDGE_BAND_ABS_MID_MAX_U, Math.max(EDGE_BAND_ABS_MID_MIN_U, pre));
    band = 'MID7_11';
    reason = 'edge_7_11';
    action = Math.abs(out - pre) < 0.01 ? 'HOLD' : 'CLAMP';
  } else {
    const hiMax = Math.min(unitCap, EDGE_BAND_ABS_HI_MAX_U);
    out = Math.min(hiMax, Math.max(EDGE_BAND_ABS_HI_MIN_U, pre));
    band = 'GE11';
    reason = 'edge_ge11';
    action = Math.abs(out - pre) < 0.01 ? 'HOLD' : 'CLAMP';
  }
  if (typeof oddsCapFn === 'function') out = oddsCapFn(out, odds);
  out = Math.min(unitCap, Math.max(0, Math.round(out * 100) / 100));
  if (Math.abs(out - pre) < 0.01) {
    action = 'HOLD';
  } else if (action === 'HOLD') {
    // oddsCap moved units after an in-band HOLD
    action = e < EDGE_BAND_ABS_MID_AT ? 'CAP' : 'CLAMP';
  }
  return {
    units: out, action, band, reason, unitsPrePolicy: pre,
  };
}

/** Missing-EDGE fail-open: FOR proven wallet with solid on-chain / $ book. */
const EDGE_MISSING_SOURCE_B_MIN_ROI = 5; // % dollar or position-flat
// n≥4: Source B printers often have thinner settled books than featured picks;
// still enough to HOLD path size while winnerAlign EDGE catches up.
const EDGE_MISSING_SOURCE_B_MIN_N = 4;

/**
 * True when at least one CONFIRMED/FLAT wallet on `side` has solid Source B
 * (on-chain flat or $ ROI). Used so Path A/C can HOLD path units while
 * winner-align EDGE is still null instead of hard-muting to 0u.
 */
function forSideHasSolidSourceB(walletDetails, side, sport, walletProfiles) {
  if (!Array.isArray(walletDetails) || !side || !sport || !walletProfiles) return false;
  const seen = new Set();
  for (const w of walletDetails) {
    if (!w || w.side !== side) continue;
    const short = String(w.walletShort || w.wallet || '').slice(-6).toLowerCase();
    if (!short || seen.has(short)) continue;
    seen.add(short);
    const profile = walletProfiles.get(short)
      || walletProfiles.get(short.toUpperCase())
      || walletProfiles.get(String(w.walletShort || w.wallet || ''));
    const rec = profile?.bySport?.[sport];
    const tier = rec?.whitelistTier;
    if (tier !== 'CONFIRMED' && tier !== 'FLAT') continue;
    const n = Math.max(
      Number(rec.positions?.n) || 0,
      Number(rec.picks?.n) || 0,
    );
    if (n < EDGE_MISSING_SOURCE_B_MIN_N) continue;
    const dol = Number(rec.positions?.dollarRoi);
    const flat = Number(rec.positions?.positionFlatRoi);
    const roi = Math.max(
      Number.isFinite(dol) ? dol : -Infinity,
      Number.isFinite(flat) ? flat : -Infinity,
    );
    if (roi >= EDGE_MISSING_SOURCE_B_MIN_ROI) return true;
  }
  return false;
}

/**
 * EDGE band size ladder (after paths + fadeTop, before tape).
 * Path A/C:
 *   2026-07-20 .. 2026-07-21: mute E<5 · ×0.5 on 5–10 · boost ≥10 ×1.25
 *   2026-07-22 .. 2026-08-02: mute E<7 · ×0.75 on 7–10 · boost ≥10 ×1.25
 *   2026-08-03+:              abs units E<7→≤1u · 7–11→[2,3] · ≥11→[4,6]
 *   missing EDGE → MUTE 0u, unless FOR has solid Source B → HOLD (wait for EDGE)
 * Path B RANK only (2026-07-22+; unchanged by abs ladder):
 *   mute E<0 · ×0.75 on 0–7 · HOLD (7,10) · boost ≥10 ×1.25 (same boost mult)
 *   missing EDGE → HOLD (fail-open)
 * DISSENT / untiered / pre-gate RANK → EXEMPT.
 * Reuses the same overlay stamps / boost mult as A/C; RANK bands are path-local.
 */
function applyEdgeBandSizeOverlay({
  units,
  tier,
  edge = null,
  odds = null,
  oddsCapFn = null,
  unitCap = GLOBAL_UNIT_CAP,
  pickDate = null,
  solidSourceB = false,
} = {}) {
  const pre = Number.isFinite(units) ? Math.max(0, units) : 0;
  if (!(pre > 0)) {
    return {
      units: 0, action: 'PASS', band: null, reason: null, unitsPrePolicy: pre,
    };
  }
  // ── RANK 2-for-0 only — does not change Path A/C thresholds ───────────
  if (tier === 'RANK') {
    if (!isEdgeRankBandLive(pickDate)) {
      return {
        units: pre, action: 'EXEMPT', band: null, reason: 'tier_exempt', unitsPrePolicy: pre,
      };
    }
    const hasEdge = edge != null && Number.isFinite(Number(edge));
    if (!hasEdge) {
      return {
        units: pre, action: 'HOLD', band: 'MISSING', reason: 'edge_missing_hold', unitsPrePolicy: pre,
      };
    }
    const e = Number(edge);
    if (e < EDGE_RANK_MUTE_BELOW) {
      return {
        units: 0, action: 'MUTE', band: 'LT0', reason: 'edge_lt0', unitsPrePolicy: pre,
      };
    }
    if (e <= EDGE_RANK_SOFT_AT) {
      let out = Math.round(pre * EDGE_RANK_SOFT_MULT * 100) / 100;
      if (typeof oddsCapFn === 'function') out = oddsCapFn(out, odds);
      out = Math.max(0, Math.round(out * 100) / 100);
      return {
        units: out, action: 'SOFT', band: 'MID', reason: 'edge_0_7', unitsPrePolicy: pre,
      };
    }
    if (e < EDGE_BAND_BOOST_AT) {
      return {
        units: pre, action: 'HOLD', band: 'MID7_10', reason: null, unitsPrePolicy: pre,
      };
    }
    let outRank = Math.min(unitCap, pre * EDGE_BAND_BOOST_MULT);
    if (typeof oddsCapFn === 'function') outRank = oddsCapFn(outRank, odds);
    outRank = Math.min(unitCap, Math.round(outRank * 100) / 100);
    if (Math.abs(outRank - pre) < 0.01) {
      return {
        units: pre, action: 'HOLD', band: 'GE10', reason: null, unitsPrePolicy: pre,
      };
    }
    return {
      units: outRank, action: 'BOOST', band: 'GE10', reason: 'edge_ge10', unitsPrePolicy: pre,
    };
  }
  if (!EDGE_BAND_SIZE_TIERS.has(tier)) {
    return {
      units: pre, action: 'EXEMPT', band: null, reason: 'tier_exempt', unitsPrePolicy: pre,
    };
  }
  const hasEdge = edge != null && Number.isFinite(Number(edge));
  if (!hasEdge) {
    // Solid Source B on FOR: keep path stake while EDGE populates (Wings -9.5
    // style — CONFIRMED printer, thin/no against → winnerAlign EDGE null).
    if (solidSourceB) {
      return {
        units: pre,
        action: 'HOLD',
        band: 'MISSING',
        reason: 'edge_missing_source_b_hold',
        unitsPrePolicy: pre,
      };
    }
    return {
      units: 0, action: 'MUTE', band: 'MISSING', reason: 'edge_missing', unitsPrePolicy: pre,
    };
  }
  const e = Number(edge);
  // v3 absolute unit bands (forward-only) — replaces mute/soft/boost multipliers
  if (isEdgeBandAbsLive(pickDate)) {
    return clampUnitsToEdgeAbsBand(pre, e, { odds, oddsCapFn, unitCap });
  }
  const ladder = edgeBandLadderParams(pickDate);
  if (e < ladder.muteBelow) {
    return {
      units: 0, action: 'MUTE', band: ladder.muteBand, reason: ladder.muteReason, unitsPrePolicy: pre,
    };
  }
  if (e < EDGE_BAND_BOOST_AT) {
    let out = Math.round(pre * ladder.midMult * 100) / 100;
    if (typeof oddsCapFn === 'function') out = oddsCapFn(out, odds);
    out = Math.max(0, Math.round(out * 100) / 100);
    return {
      units: out, action: ladder.midAction, band: 'MID', reason: ladder.midReason, unitsPrePolicy: pre,
    };
  }
  let out = Math.min(unitCap, pre * EDGE_BAND_BOOST_MULT);
  if (typeof oddsCapFn === 'function') out = oddsCapFn(out, odds);
  out = Math.min(unitCap, Math.round(out * 100) / 100);
  if (Math.abs(out - pre) < 0.01) {
    return {
      units: pre, action: 'HOLD', band: 'GE10', reason: null, unitsPrePolicy: pre,
    };
  }
  return {
    units: out, action: 'BOOST', band: 'GE10', reason: 'edge_ge10', unitsPrePolicy: pre,
  };
}

/**
 * Re-apply abs EDGE unit bands after tape / BOTH-E10 so those overlays cannot
 * put Path A/C tickets outside the EDGE ladder. No-op when already compliant
 * or when abs ladder is not live for pickDate.
 */
function reclampEdgeAbsAfterTape({
  units,
  tier,
  edge = null,
  odds = null,
  oddsCapFn = null,
  unitCap = GLOBAL_UNIT_CAP,
  pickDate = null,
} = {}) {
  if (!isEdgeBandAbsLive(pickDate)) return null;
  if (!EDGE_BAND_SIZE_TIERS.has(tier)) return null;
  const pre = Number.isFinite(units) ? Math.max(0, units) : 0;
  if (!(pre > 0)) return null;
  if (edge == null || !Number.isFinite(Number(edge))) return null;
  const clamped = clampUnitsToEdgeAbsBand(pre, Number(edge), {
    odds, oddsCapFn, unitCap,
  });
  if (Math.abs(clamped.units - pre) < 0.01) return null;
  return {
    ...clamped,
    unitsPrePolicy: pre,
    reason: `${clamped.reason}_post_tape`,
  };
}
function sharpMinFor(pickDate) {
  return isSharpCRetuneLive(pickDate) ? SHARP_MIN_FOR_RETUNE : SHARP_MIN_FOR_LEGACY;
}
function isSharpChalk(odds) {
  return Number.isFinite(odds) && odds <= SHARP_NO_CHALK_ODDS;
}
/** BOTH / ONE / NEITHER for EDGE≥eThr × net≥nThr two-gate. */
function edgeNetGateBucket(edge, net, eThr = SHARP_EDGE_THR, nThr = SHARP_NET_THR) {
  const eOk = edge != null && Number.isFinite(Number(edge)) && Number(edge) >= eThr;
  const nOk = net != null && Number.isFinite(Number(net)) && Number(net) >= nThr;
  if (eOk && nOk) return 'BOTH';
  if (eOk || nOk) return 'ONE';
  return 'NEITHER';
}

/** Skill-feature stamp schema version — bump when fields/thresholds change. */
const SKILL_FEATURE_VERSION = 36; // v36: roll back HARD+ v12 presence + market-prior quality — Door 2 sport book only

/** Q1 floor options — HARD+ FOR gate from 2026-09-28. Fail-open when the book cannot be judged. */
function q1HardForOpts(walletDetails, side, sport, marketType, pickDate, profiles) {
  const hard = countHardMarketFor(walletDetails, side, sport, marketType, profiles);
  return {
    minSize: CONFIRMED_Q1_MIN_SIZE,
    pickDate,
    hardForN: hard.hardForN,
    hardJudged: hard.judged,
  };
}

/**
 * Full EDGE / netCLV / Tape bundle for analysis without rebuild.
 * Computed from point-in-time walletDetails + profiles + CLV ledger.
 */
function buildSkillFeatureBundle({
  wd, side, sport, pickDate, walletProfiles, sportWinnerBoards, clvLedger,
  winnerAlign = null,
}) {
  const wa = winnerAlign || (
    Array.isArray(wd) && wd.length > 0 && sport
      ? computeWinnerAlign(wd, side, sport, walletProfiles, sportWinnerBoards, pickDate)
      : null
  );
  const net = computeNetMeanPrior(wd, side, pickDate, clvLedger);
  const edge = wa?.edge ?? null;
  const netMean = net.netMeanPrior;
  const tape = computeTapeScore(edge, netMean);
  const top2 = computeForTop2PctPos(wd, side, pickDate, clvLedger);
  const eOk = edge != null && Number.isFinite(Number(edge)) && Number(edge) >= SHARP_EDGE_THR;
  const nOk = netMean != null && Number.isFinite(Number(netMean)) && Number(netMean) >= SHARP_NET_THR;
  const bucket = edgeNetGateBucket(edge, netMean);
  const edgeTerm = edge != null && Number.isFinite(Number(edge))
    ? Math.round((TAPE_EDGE_WEIGHT * (Number(edge) / 10)) * 1000) / 1000
    : null;
  const netTerm = netMean != null && Number.isFinite(Number(netMean))
    ? Math.round((TAPE_NET_WEIGHT * (Number(netMean) / 10)) * 1000) / 1000
    : null;
  return {
    winnerAlign: wa,
    net,
    top2,
    edge,
    netMeanPrior: netMean,
    tape,
    edgeGateOk: eOk,
    netGateOk: nOk,
    edgeNetBucket: bucket,
    tapeEdgeTerm: edgeTerm,
    tapeNetTerm: netTerm,
  };
}

/** Last mute in overlay order (market-skill first → tape last). */
function stackLastMute({
  marketSkillPolicy = null,
  stFatPolicy = null,
  boardSharePolicy = null,
  unitTierPolicy = null,
  favJuicePolicy = null,
  steamTailPolicy = null,
  evDriftPolicy = null,
  topCrowdedPolicy = null,
  noConfirmedPolicy = null,
  maxSrSub4Policy = null,
  flinchFailOpenPolicy = null,
  foolsGoldPolicy = null,
  qConvPolicy = null,
  tapePolicy = null,
} = {}) {
  return lastAppliedMute([
    marketSkillPolicy,
    stFatPolicy,
    boardSharePolicy,
    unitTierPolicy,
    favJuicePolicy,
    steamTailPolicy,
    evDriftPolicy,
    topCrowdedPolicy,
    noConfirmedPolicy,
    maxSrSub4Policy,
    flinchFailOpenPolicy,
    foolsGoldPolicy,
    qConvPolicy,
    tapePolicy,
  ]);
}

/** Write canonical skill stamps onto a patch/create object (mutates target). */
function applySkillFeatureStamps(target, bundle, now, {
  tapeAction = null,
  unitsPreTape = null,
  edgeNetSizeAction = null,
  unitsPreEdgeNetSize = null,
  edgeBandAction = null,
  edgeBand = null,
  unitsPreEdgeBand = null,
  bothE10TapeAction = null,
  unitsPreBothE10 = null,
  bothE10TapeMode = null,
  qConv = null,
  qConvThr = null,
  qConvAction = null,
  unitsPreQConv = null,
  bestForTier = null,
  nForProven = null,
  foolsGoldAction = null,
  unitsPreFoolsGold = null,
  flinchFailOpenAction = null,
  unitsPreFlinchFailOpen = null,
  maxSr = null,
  maxSrSub4Action = null,
  unitsPreMaxSrSub4 = null,
  nConfirmedFor = null,
  noConfirmedAction = null,
  unitsPreNoConfirmed = null,
  leadSR = null,
  forRoiNormMean = null,
  topCrowdedAction = null,
  unitsPreTopCrowded = null,
  evDriftAction = null,
  unitsPreEvDrift = null,
  firstEv = null,
  currentEv = null,
  dEv = null,
  nSportConfirmed = null,
  sportUnlockAction = null,
  sportUnlockCap = null,
  unitsPreSportUnlock = null,
  climateColor = null,
  climateActiveA = null,
  climateActiveAB = null,
  climatePctABRoster = null,
  climateAction = null,
  unitsPreClimate = null,
  steamTailAction = null,
  unitsPreSteamTail = null,
  favJuiceAction = null,
  unitsPreFavJuice = null,
  unitTierEvSteamAction = null,
  unitsPreUnitTierEvSteam = null,
  boardShareAction = null,
  unitsPreBoardShare = null,
  boardShare = null,
  boardShareProven = null,
  stFatAction = null,
  unitsPreStFat = null,
  marketSkillAction = null,
  unitsPreMarketSkill = null,
  hardMuteExceptionAction = null,
  unitsPreHardMuteException = null,
  hardMuteExceptionFrom = null,
  hardAgMuteAction = null,
  unitsPreHardAgMute = null,
  hardStForRequireAction = null,
  unitsPreHardStForRequire = null,
  goldStackCapAction = null,
  unitsPreGoldStackCap = null,
  hardUnoppFloorAction = null,
  unitsPreHardUnoppFloor = null,
  formTierAction = null,
  unitsPreFormTier = null,
  formTierFrom = null,
  formTierTier = null,
  formTierForm = null,
  formTierOppo = null,
  formTierPerfForN = null,
  formTierPerfAgN = null,
  formTierInPressN = null,
  fadeProvenHoldAction = null,
  fadeProvenHoldReason = null,
  fadeProvenShare = null,
  steamTailReason = null,
  steamTailArriving = null,
  steamTailOnLock = null,
  steamTailSharpAB = null,
  steamTailBand = null,
  ticketHasA = null,
  ticketHasAB = null,
  ticketNA = null,
  ticketNAB = null,
  blendTier = null,
  pathBlendPriors = null,
  sideOdds = null,
  stakeUnits = null,
  expWinPriors = null,
  pinnGame = null,
  marketType = 'ml',
  sideNorm = 'home',
  ticketLine = null,
  commenceMs = null,
  existingTapeLog = null,
} = {}) {
  const wa = bundle.winnerAlign;
  if (wa) {
    target.v8_winnerAlignEdge = wa.edge;
    target.v8_winnerAlignMeanFor = wa.meanFor;
    target.v8_winnerAlignMeanAg = wa.meanAg;
    target.v8_winnerAlignTopFor = wa.topFor;
    target.v8_winnerAlignTopAg = wa.topAg;
    target.v8_winnerAlignForN = wa.forN;
    target.v8_winnerAlignAgN = wa.agN;
    target.v8_winnerAlignHasBoth = wa.hasBoth;
    target.v8_winnerAlignFadeTop60 = wa.fadeTop60;
    target.v8_winnerAlignMeanBehind5 = wa.meanBehind5;
    target.v8_winnerAlignHasTop5For = wa.hasTop5For;
    target.v8_winnerAlignHasTop5Ag = wa.hasTop5Ag;
    target.v8_winnerAlignTopUnopp = wa.topUnopp;
    target.v8_winnerAlignEliteUnopp = wa.eliteUnopp;
    target.v8_winnerAlignTopVsTop = wa.topVsTop;
    target.v8_winnerAlignEvaluatedAt = now;
    if (wa.wrMode != null) target.v8_edgeWrMode = wa.wrMode;
  }
  target.v8_forTop2PctPos = bundle.top2.top2Pct;
  target.v8_forTop2NSkill = bundle.top2.nForSkill;
  target.v8_netMeanPrior = bundle.net.netMeanPrior;
  target.v8_netClvMeanFor = bundle.net.meanFor;
  target.v8_netClvMeanAg = bundle.net.meanAg;
  target.v8_netClvNFor = bundle.net.nFor;
  target.v8_netClvNAg = bundle.net.nAg;
  target.v8_tapeScore = bundle.tape;
  target.v8_tapeEdgeTerm = bundle.tapeEdgeTerm;
  target.v8_tapeNetTerm = bundle.tapeNetTerm;
  if (tapeAction != null) target.v8_tapeAction = tapeAction;
  if (unitsPreTape != null && Number.isFinite(unitsPreTape)) target.v8_unitsPreTape = unitsPreTape;
  // Gate diagnostics — Path C / TOP overlay + free analysis without rebuild
  target.v8_edgeGateOk = bundle.edgeGateOk;
  target.v8_netGateOk = bundle.netGateOk;
  target.v8_edgeNetBucket = bundle.edgeNetBucket;
  target.v8_edgeGateThr = SHARP_EDGE_THR;
  target.v8_netGateThr = SHARP_NET_THR;
  if (edgeNetSizeAction != null) target.v8_edgeNetSizeAction = edgeNetSizeAction;
  if (unitsPreEdgeNetSize != null && Number.isFinite(unitsPreEdgeNetSize)) {
    target.v8_unitsPreEdgeNetSize = unitsPreEdgeNetSize;
  }
  if (edgeBandAction != null) target.v8_edgeBandAction = edgeBandAction;
  if (edgeBand != null) target.v8_edgeBand = edgeBand;
  if (unitsPreEdgeBand != null && Number.isFinite(unitsPreEdgeBand)) {
    target.v8_unitsPreEdgeBand = unitsPreEdgeBand;
  }
  if (bothE10TapeAction != null) target.v8_bothE10TapeAction = bothE10TapeAction;
  if (unitsPreBothE10 != null && Number.isFinite(unitsPreBothE10)) {
    target.v8_unitsPreBothE10 = unitsPreBothE10;
  }
  if (bothE10TapeMode != null) target.v8_bothE10TapeMode = bothE10TapeMode;
  if (qConv != null && Number.isFinite(Number(qConv))) target.v8_qConv = Number(qConv);
  if (qConvThr != null && Number.isFinite(Number(qConvThr))) target.v8_qConvThr = Number(qConvThr);
  if (qConvAction != null) target.v8_qConvAction = qConvAction;
  if (unitsPreQConv != null && Number.isFinite(unitsPreQConv)) {
    target.v8_unitsPreQConv = unitsPreQConv;
  }
  if (bestForTier != null) target.v8_bestForTier = bestForTier;
  if (nForProven != null && Number.isFinite(Number(nForProven))) {
    target.v8_nForProven = Number(nForProven);
  }
  if (foolsGoldAction != null) target.v8_foolsGoldAction = foolsGoldAction;
  if (unitsPreFoolsGold != null && Number.isFinite(unitsPreFoolsGold)) {
    target.v8_unitsPreFoolsGold = unitsPreFoolsGold;
  }
  if (flinchFailOpenAction != null) target.v8_flinchFailOpenAction = flinchFailOpenAction;
  if (unitsPreFlinchFailOpen != null && Number.isFinite(unitsPreFlinchFailOpen)) {
    target.v8_unitsPreFlinchFailOpen = unitsPreFlinchFailOpen;
  }
  if (maxSr != null && Number.isFinite(Number(maxSr))) target.v8_maxSr = Number(maxSr);
  if (maxSrSub4Action != null) target.v8_maxSrSub4Action = maxSrSub4Action;
  if (unitsPreMaxSrSub4 != null && Number.isFinite(unitsPreMaxSrSub4)) {
    target.v8_unitsPreMaxSrSub4 = unitsPreMaxSrSub4;
  }
  if (nConfirmedFor != null && Number.isFinite(Number(nConfirmedFor))) {
    target.v8_nConfirmedFor = Number(nConfirmedFor);
  }
  if (noConfirmedAction != null) target.v8_noConfirmedAction = noConfirmedAction;
  if (unitsPreNoConfirmed != null && Number.isFinite(unitsPreNoConfirmed)) {
    target.v8_unitsPreNoConfirmed = unitsPreNoConfirmed;
  }
  if (leadSR != null && Number.isFinite(Number(leadSR))) target.v8_leadSR = Number(leadSR);
  if (forRoiNormMean != null && Number.isFinite(Number(forRoiNormMean))) {
    target.v8_forRoiNormMean = Number(forRoiNormMean);
  }
  if (topCrowdedAction != null) target.v8_topCrowdedAction = topCrowdedAction;
  if (unitsPreTopCrowded != null && Number.isFinite(unitsPreTopCrowded)) {
    target.v8_unitsPreTopCrowded = unitsPreTopCrowded;
  }
  if (firstEv != null && Number.isFinite(Number(firstEv))) target.v8_ticketEvFirst = Number(firstEv);
  if (currentEv != null && Number.isFinite(Number(currentEv))) target.v8_ticketEvCurrent = Number(currentEv);
  if (dEv != null && Number.isFinite(Number(dEv))) target.v8_ticketEvDEv = Number(dEv);
  if (evDriftAction != null) target.v8_evDriftAction = evDriftAction;
  if (unitsPreEvDrift != null && Number.isFinite(unitsPreEvDrift)) {
    target.v8_unitsPreEvDrift = unitsPreEvDrift;
  }
  if (nSportConfirmed != null && Number.isFinite(Number(nSportConfirmed))) {
    target.v8_sportConfirmedN = Number(nSportConfirmed);
  }
  if (sportUnlockAction != null) target.v8_sportUnlockAction = sportUnlockAction;
  if (sportUnlockCap != null && Number.isFinite(Number(sportUnlockCap))) {
    target.v8_sportUnlockCap = Number(sportUnlockCap);
  }
  if (unitsPreSportUnlock != null && Number.isFinite(unitsPreSportUnlock)) {
    target.v8_unitsPreSportUnlock = unitsPreSportUnlock;
  }
  if (climateColor != null) target.v8_climateColor = climateColor;
  if (climateActiveA != null && Number.isFinite(Number(climateActiveA))) {
    target.v8_climateActiveA = Number(climateActiveA);
  }
  if (climateActiveAB != null && Number.isFinite(Number(climateActiveAB))) {
    target.v8_climateActiveAB = Number(climateActiveAB);
  }
  if (climatePctABRoster != null && Number.isFinite(Number(climatePctABRoster))) {
    target.v8_climatePctABRoster = Number(climatePctABRoster);
  }
  if (climateAction != null) target.v8_climateAction = climateAction;
  if (unitsPreClimate != null && Number.isFinite(unitsPreClimate)) {
    target.v8_unitsPreClimate = unitsPreClimate;
  }
  if (steamTailAction != null) target.v8_steamTailAction = steamTailAction;
  if (unitsPreSteamTail != null && Number.isFinite(unitsPreSteamTail)) {
    target.v8_unitsPreSteamTail = unitsPreSteamTail;
  }
  if (favJuiceAction != null) target.v8_favJuiceAction = favJuiceAction;
  if (unitsPreFavJuice != null && Number.isFinite(unitsPreFavJuice)) {
    target.v8_unitsPreFavJuice = unitsPreFavJuice;
  }
  if (unitTierEvSteamAction != null) target.v8_unitTierEvSteamAction = unitTierEvSteamAction;
  if (unitsPreUnitTierEvSteam != null && Number.isFinite(unitsPreUnitTierEvSteam)) {
    target.v8_unitsPreUnitTierEvSteam = unitsPreUnitTierEvSteam;
  }
  if (boardShareAction != null) target.v8_boardShareAction = boardShareAction;
  if (unitsPreBoardShare != null && Number.isFinite(unitsPreBoardShare)) {
    target.v8_unitsPreBoardShare = unitsPreBoardShare;
  }
  if (boardShare != null && Number.isFinite(Number(boardShare))) {
    target.v8_boardShare = Number(boardShare);
  }
  if (boardShareProven != null && Number.isFinite(Number(boardShareProven))) {
    target.v8_boardShareProven = Number(boardShareProven);
  }
  if (stFatAction != null) target.v8_stFatAction = stFatAction;
  if (unitsPreStFat != null && Number.isFinite(unitsPreStFat)) {
    target.v8_unitsPreStFat = unitsPreStFat;
  }
  if (marketSkillAction != null) target.v8_marketSkillAction = marketSkillAction;
  if (unitsPreMarketSkill != null && Number.isFinite(unitsPreMarketSkill)) {
    target.v8_unitsPreMarketSkill = unitsPreMarketSkill;
  }
  if (hardMuteExceptionAction != null) target.v8_hardMuteExceptionAction = hardMuteExceptionAction;
  if (unitsPreHardMuteException != null && Number.isFinite(unitsPreHardMuteException)) {
    target.v8_unitsPreHardMuteException = unitsPreHardMuteException;
  }
  if (hardMuteExceptionFrom != null) target.v8_hardMuteExceptionFrom = hardMuteExceptionFrom;
  if (hardAgMuteAction != null) target.v8_hardAgMuteAction = hardAgMuteAction;
  if (unitsPreHardAgMute != null && Number.isFinite(unitsPreHardAgMute)) {
    target.v8_unitsPreHardAgMute = unitsPreHardAgMute;
  }
  if (hardStForRequireAction != null) target.v8_hardStForRequireAction = hardStForRequireAction;
  if (unitsPreHardStForRequire != null && Number.isFinite(unitsPreHardStForRequire)) {
    target.v8_unitsPreHardStForRequire = unitsPreHardStForRequire;
  }
  if (goldStackCapAction != null) target.v8_goldStackCapAction = goldStackCapAction;
  if (unitsPreGoldStackCap != null && Number.isFinite(unitsPreGoldStackCap)) {
    target.v8_unitsPreGoldStackCap = unitsPreGoldStackCap;
  }
  if (hardUnoppFloorAction != null) target.v8_hardUnoppFloorAction = hardUnoppFloorAction;
  if (unitsPreHardUnoppFloor != null && Number.isFinite(unitsPreHardUnoppFloor)) {
    target.v8_unitsPreHardUnoppFloor = unitsPreHardUnoppFloor;
  }
  if (formTierAction != null) target.v8_formTierAction = formTierAction;
  if (unitsPreFormTier != null && Number.isFinite(unitsPreFormTier)) {
    target.v8_unitsPreFormTier = unitsPreFormTier;
  }
  if (formTierFrom != null) target.v8_formTierFrom = formTierFrom;
  if (formTierTier != null) target.v8_formTierTier = formTierTier;
  if (formTierForm != null) target.v8_formTierForm = formTierForm;
  if (formTierOppo != null) target.v8_formTierOppo = formTierOppo;
  if (formTierPerfForN != null && Number.isFinite(formTierPerfForN)) target.v8_formTierPerfForN = formTierPerfForN;
  if (formTierPerfAgN != null && Number.isFinite(formTierPerfAgN)) target.v8_formTierPerfAgN = formTierPerfAgN;
  if (formTierInPressN != null && Number.isFinite(formTierInPressN)) target.v8_formTierInPressN = formTierInPressN;
  if (fadeProvenHoldAction != null) target.v8_fadeProvenHoldAction = fadeProvenHoldAction;
  if (fadeProvenHoldReason != null) target.v8_fadeProvenHoldReason = fadeProvenHoldReason;
  if (fadeProvenShare != null && Number.isFinite(Number(fadeProvenShare))) {
    target.v8_fadeProvenShare = Number(fadeProvenShare);
  }
  if (steamTailReason != null) target.v8_steamTailReason = steamTailReason;
  if (steamTailArriving != null) target.v8_steamTailArriving = !!steamTailArriving;
  if (steamTailOnLock != null) target.v8_steamTailOnLock = !!steamTailOnLock;
  if (steamTailSharpAB != null) target.v8_steamTailSharpAB = !!steamTailSharpAB;
  if (steamTailBand != null) target.v8_steamTailBand = steamTailBand;
  if (ticketHasA != null) target.v8_ticketHasA = !!ticketHasA;
  if (ticketHasAB != null) target.v8_ticketHasAB = !!ticketHasAB;
  if (ticketNA != null && Number.isFinite(Number(ticketNA))) target.v8_ticketNA = Number(ticketNA);
  if (ticketNAB != null && Number.isFinite(Number(ticketNAB))) target.v8_ticketNAB = Number(ticketNAB);
  // Path × EDGE expected WR (tracking only — no unit effect)
  const meanFor = wa?.meanFor ?? bundle.winnerAlign?.meanFor ?? null;
  const prior = resolvePathPriorWr(pathBlendPriors?.byTier, blendTier, {
    minN: BLEND_PATH_MIN_N,
    baseWr: pathBlendPriors?.baseWr ?? BLEND_WR_BASE,
  });
  const blend = computePathEdgeBlendWr({
    pathWr: prior.pathWr,
    meanFor,
    pathN: prior.pathN,
  });
  if (blend) {
    target.v8_blendWr = blend.blendWr;
    target.v8_blendPathWr = blend.pathWr;
    target.v8_blendEdgeWr = blend.edgeWr;
    target.v8_blendWp = blend.wp;
    target.v8_blendWe = blend.we;
    if (blend.pathN != null) target.v8_blendPathN = blend.pathN;
    target.v8_blendPathSource = prior.source;
  }
  const mktWr = americanOddsImpliedWr(sideOdds);
  if (mktWr != null) {
    target.v8_mktImpliedWr = Math.round(mktWr * 1000) / 10; // pct 1dp
  }
  // Market-anchored expected win — tracking only, no unit effect.
  const expWin = computeExpectedWin({
    odds: sideOdds,
    units: stakeUnits,
    tape: bundle?.tape ?? null,
    edge: bundle?.edge ?? bundle?.winnerAlign?.edge ?? null,
    lambda: expWinPriors?.lambda ?? EXP_WIN_LAMBDA_FROZEN,
    lambdaN: expWinPriors?.n ?? null,
    source: expWinPriors?.source ?? 'frozen',
  });
  if (expWin) applyExpectedWinStamps(target, expWin);
  const tapeSnap = captureTicketTape({
    pinnGame,
    marketType,
    sideNorm,
    line: ticketLine,
    offerOdds: sideOdds,
    commenceMs,
    nowMs: now,
  });
  applyTicketTapeStamps(target, tapeSnap, {
    existingLog: existingTapeLog ?? target.v8_ticketTapeLog ?? null,
    nowMs: now,
    hoursUntilGame: hoursUntilMs(commenceMs, now),
  });
  target.v8_skillFeatureVersion = SKILL_FEATURE_VERSION;
  target.v8_skillEvaluatedAt = now;
}

/** Book tape when it exists. Tennis and esports use the Polymarket line. */
function liveSteamPcts({
  pinnGame = null, polySteam = null, sport = null, side = null,
  market = null, line = null, commenceMs = null, nowMs = Date.now(),
} = {}) {
  const pinn = steamPctsFromPinn(pinnGame, {
    marketType: market,
    sideNorm: side,
    line,
    nowSec: Math.floor(Number(nowMs) / 1000),
    freezeAtMs: commenceMs,
  });
  if (pinn) return pinn;
  if (!isBooklessMlSport(sport)) return null;
  return polySteamForSide(polySteam, side);
}

function movedAgainstOnSide({
  units, pickDate, sport, market, odds, walletDetails, side, profiles = null,
  manual = false, killed = false,
  pinnGame = null, line = null, commenceMs = null, storedSteam = null, polySteam = null, nowMs = Date.now(),
}) {
  const live = liveSteamPcts({
    pinnGame, polySteam, sport, side, market, line, commenceMs, nowMs,
  });
  return decideMovedAgainst({
    units,
    pickDate,
    sport,
    market,
    odds,
    walletDetails,
    side,
    walletProfiles: profiles,
    ledger: movedAgainstLedger,
    steam: live || storedSteam || null,
    manual,
    killed,
  });
}

function steamBookOnSide({
  units, pickDate, sport, market, odds, side, pressEdge, mktFor, mktAg, ceiling,
  manual = false, killed = false, hold = false,
  pinnGame = null, line = null, commenceMs = null, storedSteam = null, polySteam = null, nowMs = Date.now(),
}) {
  const live = liveSteamPcts({
    pinnGame, polySteam, sport, side, market, line, commenceMs, nowMs,
  });
  return applySteamBook({
    units,
    pickDate,
    sport,
    market,
    odds,
    ceiling,
    m: steamMoveM(live || storedSteam || null),
    edge: stampedPressEdge(pressEdge),
    lead: t5MarketLead(mktFor, mktAg),
    manual,
    killed,
    hold,
  });
}

/** Live tape steam, else the stamp already on the side. Missing is not a shorten. */
function ladderSteam(snap, stored) {
  const live = snap?.steam;
  const has = (row) => row && (row.lastHourPct != null && row.lastHourPct !== ''
    || row.sinceOpenPct != null && row.sinceOpenPct !== '');
  if (has(live)) return live;
  return has(stored) ? stored : null;
}

function pinnTapeFromMeta(gameMeta, pick, mkt, side, sd, extra = {}) {
  const gm = gameMeta?.get?.(`${pick.sport}|${pick.gameKey}`) || extra.meta || null;
  let pinnGame = extra.pinnGame ?? gm?.pinnGame ?? null;
  if (!pinnGame && String(pick.sport || '').toUpperCase() === 'UFC' && pick.gameKey) {
    const flip = flipUFCGameKey(pick.gameKey);
    const alt = flip ? gameMeta?.get?.(`${pick.sport}|${flip}`) : null;
    if (alt?.pinnGame) pinnGame = remapUFCPinnSides(alt.pinnGame);
  }
  return {
    pinnGame,
    marketType: extra.marketType ?? mkt ?? pick.marketType ?? 'ml',
    sideNorm: extra.sideNorm ?? side,
    ticketLine: extra.ticketLine ?? sd?.peak?.line ?? sd?.lock?.line ?? null,
    commenceMs: extra.commenceMs ?? gm?.commenceTime ?? null,
    existingTapeLog: extra.existingTapeLog ?? sd?.v8_ticketTapeLog ?? null,
    polySteam: gm?.polySteam ?? null,
  };
}

function steamInputsForOverlay(snap, sd) {
  const tape = analyzeTicketTapeLog(sd?.v8_ticketTapeLog);
  const life = resolveSteamLifecycle(sd?.v8_ticketTapeLog, snap);
  const steamTier = snap?.steam?.tier ?? sd?.v8_steamTier ?? null;
  const lastHourPct = snap?.steam?.lastHourPct
    ?? sd?.v8_steamLastHourPct
    ?? tape.lastHourLock
    ?? null;
  const snapEv = snap && Number.isFinite(Number(snap.evPct)) ? Number(snap.evPct) : null;
  return {
    steamTier,
    lastHourPct,
    tapeSteamOnLock: life.steamOnLock === true || tape.steamOnLock === true,
    steamArriving: life.steamArriving === true,
    lockEv: tape.evLock ?? snapEv,
  };
}

/** Every side key a market can carry (mirrors the create / flip side lists). */
function marketSideKeys(sport, mkt) {
  return mkt === 'TOTAL' ? ['over', 'under']
    : sport === 'SOC' ? ['away', 'home', 'draw']
    : ['away', 'home'];
}

/**
 * PRESS-M sibling view for one side: every other side of the market with its
 * live v12 score, its own ladder result on the same walletDetails (odds
 * from its stored snapshot when it has one, steam off — steam never creates
 * units on a side the money and press are against) and the units it carries
 * in Firestore today (manual stake included). Superseded siblings carry 0u.
 */
function pressMirrorSiblings({ wd, side, sport, mkt, walletProfiles, walletPriorStatsFn, sideDocs }) {
  const out = [];
  for (const s of marketSideKeys(sport, mkt)) {
    if (s === side) continue;
    const agg = walletPriorStatsFn ? aggregateSideV12(wd, s, sport, walletPriorStatsFn) : null;
    const scoreV12 = agg && Number.isFinite(agg.score) ? agg.score : null;
    const doc = sideDocs && sideDocs[s] ? sideDocs[s] : null;
    const docLive = doc && !doc.superseded;
    const docOdds = docLive ? (doc.peak?.odds ?? doc.lock?.odds ?? null) : null;
    const ladder = evaluatePressLadder({
      walletDetails: wd, side: s, sport, marketType: mkt, walletProfiles, sideOdds: docOdds, steamOn: false,
    });
    const ladderUnits = Number.isFinite(scoreV12) && scoreV12 > 0 && ladder ? (ladder.units || 0) : 0;
    const stakedUnits = docLive && Number.isFinite(Number(doc.finalUnits)) ? Number(doc.finalUnits) : 0;
    out.push({ side: s, scoreV12, ladderUnits, stakedUnits, docLive: !!docLive, shape: isPressMirrorShape(ladder) });
  }
  return out;
}

function skillStampsDrifted(sd, bundle, {
  tapeAction = null, qConv = null, qConvAction = null, foolsGoldAction = null,
  flinchFailOpenAction = null, maxSrSub4Action = null, noConfirmedAction = null,
  topCrowdedAction = null,
  evDriftAction = null,
  sportUnlockAction = null,
  climateAction = null,
  steamTailAction = null,
  favJuiceAction = null,
  unitTierEvSteamAction = null,
  boardShareAction = null,
  stFatAction = null,
  fadeProvenHoldAction = null,
  hardMuteExceptionAction = null,
  hardAgMuteAction = null,
  hardStForRequireAction = null,
  goldStackCapAction = null,
  hardUnoppFloorAction = null,
  formTierAction = null,
  blendWr = null, expWin = null,
} = {}) {
  if ((sd.v8_skillFeatureVersion || 0) !== SKILL_FEATURE_VERSION) return true;
  if (sd.v8_skillEvaluatedAt == null) return true;
  const edge = bundle.edge;
  const prevEdge = sd.v8_winnerAlignEdge;
  if ((prevEdge == null) !== (edge == null)) return true;
  if (Number.isFinite(prevEdge) && Number.isFinite(edge) && Math.abs(prevEdge - edge) >= 0.05) return true;
  if (blendWr != null && Number.isFinite(Number(blendWr))) {
    const prevB = sd.v8_blendWr;
    if (prevB == null || Math.abs(Number(prevB) - Number(blendWr)) >= 0.15) return true;
  }
  if (expWin != null && Number.isFinite(Number(expWin))) {
    const prevE = sd.v8_expWin;
    if (prevE == null || Math.abs(Number(prevE) - Number(expWin)) >= 0.15) return true;
  }
  const net = bundle.netMeanPrior;
  const prevNet = sd.v8_netMeanPrior;
  if ((prevNet == null) !== (net == null)) return true;
  if (Number.isFinite(prevNet) && Number.isFinite(net) && Math.abs(prevNet - net) >= 0.05) return true;
  const tape = bundle.tape;
  const prevTape = sd.v8_tapeScore;
  if ((prevTape == null) !== (tape == null)) return true;
  if (Number.isFinite(prevTape) && Number.isFinite(tape) && Math.abs(prevTape - tape) >= 0.05) return true;
  if ((sd.v8_edgeNetBucket || null) !== bundle.edgeNetBucket) return true;
  if (!!sd.v8_edgeGateOk !== !!bundle.edgeGateOk) return true;
  if (!!sd.v8_netGateOk !== !!bundle.netGateOk) return true;
  if (tapeAction != null && (sd.v8_tapeAction || null) !== tapeAction) return true;
  if ((sd.v8_winnerAlignForN || 0) !== (bundle.winnerAlign?.forN || 0)) return true;
  if ((sd.v8_winnerAlignAgN || 0) !== (bundle.winnerAlign?.agN || 0)) return true;
  if ((sd.v8_netClvNFor || 0) !== (bundle.net.nFor || 0)) return true;
  if ((sd.v8_netClvNAg || 0) !== (bundle.net.nAg || 0)) return true;
  if (qConv != null && Number.isFinite(Number(qConv))) {
    const prevQc = sd.v8_qConv;
    if (prevQc == null || Math.abs(Number(prevQc) - Number(qConv)) >= 0.05) return true;
  }
  if (qConvAction != null && (sd.v8_qConvAction || null) !== qConvAction) return true;
  if (foolsGoldAction != null && (sd.v8_foolsGoldAction || null) !== foolsGoldAction) return true;
  if (flinchFailOpenAction != null && (sd.v8_flinchFailOpenAction || null) !== flinchFailOpenAction) return true;
  if (maxSrSub4Action != null && (sd.v8_maxSrSub4Action || null) !== maxSrSub4Action) return true;
  if (noConfirmedAction != null && (sd.v8_noConfirmedAction || null) !== noConfirmedAction) return true;
  if (topCrowdedAction != null && (sd.v8_topCrowdedAction || null) !== topCrowdedAction) return true;
  if (evDriftAction != null && (sd.v8_evDriftAction || null) !== evDriftAction) return true;
  if (sportUnlockAction != null && (sd.v8_sportUnlockAction || null) !== sportUnlockAction) return true;
  if (climateAction != null && (sd.v8_climateAction || null) !== climateAction) return true;
  if (steamTailAction != null && (sd.v8_steamTailAction || null) !== steamTailAction) return true;
  if (favJuiceAction != null && (sd.v8_favJuiceAction || null) !== favJuiceAction) return true;
  if (unitTierEvSteamAction != null && (sd.v8_unitTierEvSteamAction || null) !== unitTierEvSteamAction) return true;
  if (boardShareAction != null && (sd.v8_boardShareAction || null) !== boardShareAction) return true;
  if (stFatAction != null && (sd.v8_stFatAction || null) !== stFatAction) return true;
  if (fadeProvenHoldAction != null && (sd.v8_fadeProvenHoldAction || null) !== fadeProvenHoldAction) return true;
  if (hardMuteExceptionAction != null && (sd.v8_hardMuteExceptionAction || null) !== hardMuteExceptionAction) return true;
  if (hardAgMuteAction != null && (sd.v8_hardAgMuteAction || null) !== hardAgMuteAction) return true;
  if (hardStForRequireAction != null && (sd.v8_hardStForRequireAction || null) !== hardStForRequireAction) return true;
  if (goldStackCapAction != null && (sd.v8_goldStackCapAction || null) !== goldStackCapAction) return true;
  if (hardUnoppFloorAction != null && (sd.v8_hardUnoppFloorAction || null) !== hardUnoppFloorAction) return true;
  if (formTierAction != null && (sd.v8_formTierAction || null) !== formTierAction) return true;
  return false;
}

const PATH_ABC_TIERS = new Set([
  'SUPER', 'TOP', 'TOP+', 'MINI', 'MINI-', 'CONFIRMED',
  'RANK', 'SHARP', 'SHARP-PRIME', 'SHARP-LEAN',
]);

/**
 * Expanding Q1 thr for qConv mute: prior staked A/B/C qConv (date < asOfDate).
 * Prefers stamped v8_qConv; else recomputes from peak walletDetails + profiles.
 * Caches on qConvMuteState/current. Fail-open callers use FALLBACK when null.
 */
async function loadQConvMuteThreshold(db, walletProfiles, asOfDate, { dryRun = false } = {}) {
  const fallback = {
    thr: QCONV_MUTE_FALLBACK_THR,
    n: 0,
    source: 'fallback',
    lookbackFrom: QCONV_MUTE_LOOKBACK_FROM,
  };
  if (!isQConvMuteLive(asOfDate)) {
    return { ...fallback, thr: null, source: 'pre_cutover' };
  }
  try {
    const ref = db.collection(QCONV_STATE_COLLECTION).doc(QCONV_STATE_DOC_ID);
    const cached = await ref.get();
    if (cached.exists) {
      const d = cached.data() || {};
      const thr = Number(d.thr);
      const n = Number(d.n) || 0;
      const asOf = d.asOfDate || null;
      // Reuse cache for the same slate day when priors already sufficient.
      if (Number.isFinite(thr) && n >= QCONV_MUTE_MIN_PRIORS && asOf === asOfDate) {
        return {
          thr, n, source: d.source || 'cache', lookbackFrom: d.lookbackFrom || QCONV_MUTE_LOOKBACK_FROM,
        };
      }
    }
  } catch (e) {
    console.warn(`qConv mute thr cache read failed: ${e.message}`);
  }

  const values = [];
  const cols = ['sharpFlowPicks', 'sharpFlowSpreads', 'sharpFlowTotals'];
  try {
    for (const col of cols) {
      const snap = await db.collection(col)
        .where('date', '>=', QCONV_MUTE_LOOKBACK_FROM)
        .where('date', '<', asOfDate)
        .get();
      for (const doc of snap.docs) {
        const data = doc.data() || {};
        const sport = data.sport;
        for (const [sideKey, sd] of Object.entries(data.sides || {})) {
          if (!sd || sd.superseded) continue;
          const tier = sd.v8_hcStakeTier;
          const units = Number(sd.finalUnits ?? 0);
          if (!PATH_ABC_TIERS.has(tier) || !(units > 0)) continue;
          if (sd.result?.tracked) continue;
          let qc = Number(sd.v8_qConv);
          if (!Number.isFinite(qc)) {
            const wd = sd.peak?.v8Scoring?.walletDetails
              || sd.lock?.v8Scoring?.walletDetails
              || [];
            qc = computeQConv(wd, sideKey, sport, walletProfiles);
          }
          if (qc != null && Number.isFinite(qc)) values.push(qc);
        }
      }
    }
  } catch (e) {
    console.warn(`qConv mute thr bootstrap scan failed: ${e.message}`);
    return fallback;
  }

  const thr = qConvMuteThresholdFromValues(values) ?? QCONV_MUTE_FALLBACK_THR;
  const out = {
    thr,
    n: values.length,
    source: values.length >= QCONV_MUTE_MIN_PRIORS ? 'expanding_q1' : 'fallback_thin',
    lookbackFrom: QCONV_MUTE_LOOKBACK_FROM,
  };
  if (!dryRun) {
    try {
      await db.collection(QCONV_STATE_COLLECTION).doc(QCONV_STATE_DOC_ID).set({
        thr: out.thr,
        n: out.n,
        source: out.source,
        lookbackFrom: out.lookbackFrom,
        asOfDate,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    } catch (e) {
      console.warn(`qConv mute thr cache write failed: ${e.message}`);
    }
  }
  return out;
}

/**
 * Expanding path-tier WR priors for blend expected WR.
 * Graded staked sides with date ∈ [BLEND_PATH_LOOKBACK_FROM, asOfDate).
 * Cached on blendWrState/current per slate day.
 */
async function loadPathBlendPriors(db, asOfDate, { dryRun = false } = {}) {
  const empty = {
    byTier: {},
    baseWr: BLEND_WR_BASE,
    n: 0,
    source: 'empty',
    lookbackFrom: BLEND_PATH_LOOKBACK_FROM,
  };
  if (!asOfDate || typeof asOfDate !== 'string') return empty;

  try {
    const ref = db.collection(BLEND_STATE_COLLECTION).doc(BLEND_STATE_DOC_ID);
    const cached = await ref.get();
    if (cached.exists) {
      const d = cached.data() || {};
      if (d.asOfDate === asOfDate && d.byTier && typeof d.byTier === 'object') {
        const allN = Number(d.byTier.ALL?.n) || Number(d.n) || 0;
        return {
          byTier: d.byTier,
          baseWr: Number.isFinite(Number(d.baseWr)) ? Number(d.baseWr) : BLEND_WR_BASE,
          n: allN,
          source: d.source || 'cache',
          lookbackFrom: d.lookbackFrom || BLEND_PATH_LOOKBACK_FROM,
        };
      }
    }
  } catch (e) {
    console.warn(`blend path priors cache read failed: ${e.message}`);
  }

  const byTier = {};
  const bump = (tier, won) => {
    if (!tier) return;
    if (!byTier[tier]) byTier[tier] = { n: 0, w: 0 };
    byTier[tier].n += 1;
    if (won) byTier[tier].w += 1;
  };

  const cols = ['sharpFlowPicks', 'sharpFlowSpreads', 'sharpFlowTotals'];
  try {
    for (const col of cols) {
      const snap = await db.collection(col)
        .where('date', '>=', BLEND_PATH_LOOKBACK_FROM)
        .where('date', '<', asOfDate)
        .get();
      for (const doc of snap.docs) {
        const data = doc.data() || {};
        for (const sd of Object.values(data.sides || {})) {
          if (!sd || sd.superseded) continue;
          const tier = sd.v8_hcStakeTier;
          const units = Number(sd.finalUnits ?? 0);
          if (!tier || !(units > 0)) continue;
          if (sd.result?.tracked) continue;
          const outcome = sd.result?.outcome || sd.outcome;
          if (outcome !== 'WIN' && outcome !== 'LOSS') continue;
          bump(tier, outcome === 'WIN');
          bump('ALL', outcome === 'WIN');
        }
      }
    }
  } catch (e) {
    console.warn(`blend path priors scan failed: ${e.message}`);
    return empty;
  }

  const all = byTier.ALL || { n: 0, w: 0 };
  const baseWr = all.n >= BLEND_PATH_MIN_N ? all.w / all.n : BLEND_WR_BASE;
  const out = {
    byTier,
    baseWr,
    n: all.n,
    source: all.n >= BLEND_PATH_MIN_N ? 'expanding' : 'thin_base',
    lookbackFrom: BLEND_PATH_LOOKBACK_FROM,
  };
  if (!dryRun) {
    try {
      await db.collection(BLEND_STATE_COLLECTION).doc(BLEND_STATE_DOC_ID).set({
        byTier: out.byTier,
        baseWr: out.baseWr,
        n: out.n,
        source: out.source,
        lookbackFrom: out.lookbackFrom,
        asOfDate,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    } catch (e) {
      console.warn(`blend path priors cache write failed: ${e.message}`);
    }
  }
  return out;
}

/**
 * Expanding λ for expected-win stamps.
 * Graded staked sides with date ∈ [EXP_WIN_LOOKBACK_FROM, asOfDate).
 * Cached on expectedWinState/current per slate day.
 */
async function loadExpectedWinLambda(db, asOfDate, { dryRun = false } = {}) {
  const frozen = {
    lambda: EXP_WIN_LAMBDA_FROZEN,
    n: 0,
    w: 0,
    wr: null,
    impl: null,
    source: 'frozen',
    lookbackFrom: EXP_WIN_LOOKBACK_FROM,
  };
  if (!asOfDate || typeof asOfDate !== 'string') return frozen;

  try {
    const ref = db.collection(EXP_WIN_STATE_COLLECTION).doc(EXP_WIN_STATE_DOC_ID);
    const cached = await ref.get();
    if (cached.exists) {
      const d = cached.data() || {};
      if (d.asOfDate === asOfDate && Number.isFinite(Number(d.lambda))) {
        return {
          lambda: Number(d.lambda),
          n: Number(d.n) || 0,
          w: Number(d.w) || 0,
          wr: d.wr != null ? Number(d.wr) : null,
          impl: d.impl != null ? Number(d.impl) : null,
          source: d.source === 'frozen' || d.source === 'expanding'
            ? d.source
            : ((Number(d.n) || 0) >= 15 ? 'expanding' : 'frozen'),
          lookbackFrom: d.lookbackFrom || EXP_WIN_LOOKBACK_FROM,
        };
      }
    }
  } catch (e) {
    console.warn(`expected-win lambda cache read failed: ${e.message}`);
  }

  const rows = [];
  const cols = ['sharpFlowPicks', 'sharpFlowSpreads', 'sharpFlowTotals'];
  try {
    for (const col of cols) {
      const snap = await db.collection(col)
        .where('date', '>=', EXP_WIN_LOOKBACK_FROM)
        .where('date', '<', asOfDate)
        .get();
      for (const doc of snap.docs) {
        const data = doc.data() || {};
        for (const sd of Object.values(data.sides || {})) {
          if (!sd || sd.superseded) continue;
          const units = Number(sd.finalUnits ?? 0);
          if (!(units > 0)) continue;
          if (sd.result?.tracked) continue;
          const outcome = sd.result?.outcome || sd.outcome;
          if (outcome !== 'WIN' && outcome !== 'LOSS') continue;
          const odds = sd.peak?.odds ?? sd.lock?.odds ?? null;
          const impl = americanOddsImpliedWr(odds);
          if (impl == null) continue;
          rows.push({
            won: outcome === 'WIN' ? 1 : 0,
            impl,
            units,
            tape: sd.v8_tapeScore ?? null,
            edge: sd.v8_winnerAlignEdge ?? null,
          });
        }
      }
    }
  } catch (e) {
    console.warn(`expected-win lambda scan failed: ${e.message}`);
    return frozen;
  }

  const fit = fitExpWinLambda(rows);
  const out = {
    lambda: fit.lambda,
    n: fit.n,
    w: fit.w,
    wr: fit.wr,
    impl: fit.impl,
    source: fit.source,
    lookbackFrom: EXP_WIN_LOOKBACK_FROM,
  };
  if (!dryRun) {
    try {
      await db.collection(EXP_WIN_STATE_COLLECTION).doc(EXP_WIN_STATE_DOC_ID).set({
        lambda: out.lambda,
        rawLambda: fit.rawLambda,
        n: out.n,
        w: out.w,
        wr: out.wr,
        impl: out.impl,
        source: out.source,
        lookbackFrom: out.lookbackFrom,
        frozenFallback: EXP_WIN_LAMBDA_FROZEN,
        asOfDate,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    } catch (e) {
      console.warn(`expected-win lambda cache write failed: ${e.message}`);
    }
  }
  return out;
}

// ── PATH-D / v12abcd "d" — DISSENT-WEIGHTED rescue (contribMargin ≤ 0) ─────
// Mute rescue that Path A/B/C leave at 0u. Uses walletDetails contribution
// (walletBase × convictionMult), NOT proven-$ forCount (Path C) and NOT the
// 2-for-0 whitelist slice (Path B).
//   • score > 0, still muted after HC / RANK / SHARP
//   • MLB only
//   • american odds ≤ +200 (no longshot dogs)
//   • contribMargin = Σ FOR contrib − Σ AGAINST contrib ≤ 0
//   • maxShare = max FOR contrib / total contrib < 0.35 (dispersed)
// Stake 1u. Live from PATH_D_LIVE_FROM. Jun-1 raw CM≤0 alone was −1.5u;
// this PKG filter is the production gate (+7.1u CF Jun 1–Jul 11).
const PATH_D_LIVE_FROM = '2026-07-12';
const PATH_D_UNITS = 1;
const PATH_D_MAX_ODDS = 200;       // skip dogs longer than +200
const PATH_D_MAX_SHARE = 0.35;    // single-wallet concentration cap
function isPathDLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= PATH_D_LIVE_FROM;
}
function computePathDSlice(walletDetails, mySide) {
  const empty = {
    fo: 0, ag: 0, contribFor: 0, contribAg: 0, contribMargin: 0,
    maxShare: null, qualifies: false,
  };
  if (!Array.isArray(walletDetails) || !mySide) return empty;
  const seen = new Set();
  let fo = 0, ag = 0, contribFor = 0, contribAg = 0, maxFor = 0, total = 0;
  for (const w of walletDetails) {
    const short = String(w.walletShort || w.wallet || '').slice(-6).toLowerCase();
    if (!short || seen.has(short)) continue;
    seen.add(short);
    const c = Number(w.contribution) || 0;
    total += c;
    if (w.side === mySide) {
      fo++;
      contribFor += c;
      if (c > maxFor) maxFor = c;
    } else {
      ag++;
      contribAg += c;
    }
  }
  const contribMargin = contribFor - contribAg;
  const maxShare = total > 0 ? maxFor / total : null;
  const qualifies = contribMargin <= 0
    && maxShare != null
    && maxShare < PATH_D_MAX_SHARE;
  return { fo, ag, contribFor, contribAg, contribMargin, maxShare, qualifies };
}

// ── WINNER-ALIGN (v12abcde) — EDGE feature + limited mute ─────────────────
// Site thesis: follow real winners. EDGE = mean FOR − (mean AG ?? 50) sport WR
// (Source A picks through 2026-08-12; 70% Source B positions + 30% Source A from 2026-08-13).
// FOR-side mean/top/N always stamp when FOR wallets have sport WR — even with
// nobody against — so analysis can profile underlying metrics on every W/L.
// hasBoth stays true only when a real AG side exists (Policy E gates).
//
// Cutover: WINNER_ALIGN_LIVE_FROM. Pre-cutover history is never rewritten.
//
// From TAPE_SIZING_LIVE_FROM (2026-07-15): EDGE stake overrides are FROZEN.
// Pipeline becomes: Paths A–D → fadeTop60 mute only (SHARP-LEAN ML proven ≥50 HOLD 2026-09-18+) → TAPE mute/boost on
// path units. EDGE is still stamped (tape input). No EDGE size ladder,
// WINNER rescue, or Top-Winner Policy E unit effects.
//
// Pre-tape era (2026-07-12 .. 2026-07-14):
//   1. MUTE  — A/B/C stakes → 0u if fadeTop WR≥60 OR meanEdge≤−5
//   2. SIZE  — survivors resized by path × EDGE class
//   3. RESCUE — still 0u + score>0 + EDGE≥3 → WINNER @ 6/4/3
//   4. TOP-WINNER E — top_cap / top_floor / top_junk
const WINNER_ALIGN_LIVE_FROM = '2026-07-12';
/** EDGE sport-WR blend: 70% Source B (positions) + 30% Source A (featured picks). */
const EDGE_SPORT_WR_BLEND_FROM = '2026-08-13';
const EDGE_SPORT_WR_B_WEIGHT = 0.70;
const EDGE_SPORT_WR_A_WEIGHT = 0.30;
const WINNER_ALIGN_MIN_N = 8;
const WINNER_ALIGN_FADE_TOP_WR = 60;
const WINNER_ALIGN_MEAN_BEHIND = -5;
const WINNER_ALIGN_EDGE10 = 10; // ~Q5 floor on Jun1+ score>0 causal sample
const WINNER_ALIGN_EDGE5 = 5;
const WINNER_ALIGN_EDGE3 = 3;
const WINNER_ALIGN_RESCUE_E10_UNITS = 6;
const WINNER_ALIGN_RESCUE_E5_UNITS = 4;
const WINNER_ALIGN_RESCUE_E3_UNITS = 3;
const WINNER_ALIGN_BAD_EDGE_CAP = 1; // EDGE < 0 → max stake (A/B/C)
const WINNER_ALIGN_ELITE_WR = 60; // absolute WR floor for "elite unopposed"
const WINNER_ALIGN_TOP_N = 5; // per-sport Top-N by featured WR
const WINNER_ALIGN_OPPOSED_CAP = 1;
const WINNER_ALIGN_MUTE_TIERS = new Set([
  'SUPER', 'TOP', 'TOP+', 'MINI', 'MINI-', 'CONFIRMED',
  'RANK', 'SHARP', 'SHARP-PRIME', 'SHARP-LEAN',
]);
const WINNER_ALIGN_PATH_A = new Set(['SUPER', 'TOP', 'TOP+', 'MINI', 'MINI-', 'CONFIRMED']);
const WINNER_ALIGN_JUNK_CUT_TIERS = new Set([
  ...WINNER_ALIGN_MUTE_TIERS,
  'DISSENT',
]);
const TOP_EDGE_NET_TIERS = new Set(['TOP', 'TOP+']);
function isWinnerAlignLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= WINNER_ALIGN_LIVE_FROM;
}
function isEdgeSportWrBlendLive(pickDate) {
  return typeof pickDate === 'string' && pickDate >= EDGE_SPORT_WR_BLEND_FROM;
}
/** EDGE size / rescue / Policy E unit effects — frozen once tape sizing ships. */
function isWinnerAlignEdgeStakeLive(pickDate) {
  return isWinnerAlignLive(pickDate) && !isTapeSizingLive(pickDate);
}
/** Source A — featured picks.wr (n≥8). */
function sportSourceAWr(profile, sport) {
  const rec = profile?.bySport?.[sport];
  if (!rec) return null;
  const n = Number(rec.picks?.n) || 0;
  const wr = Number(rec.picks?.wr);
  if (n < WINNER_ALIGN_MIN_N || !Number.isFinite(wr)) return null;
  return wr;
}
/** Source B — on-chain positions.wr (n≥8). */
function sportSourceBWr(profile, sport) {
  const rec = profile?.bySport?.[sport];
  if (!rec) return null;
  const n = Number(rec.positions?.n) || 0;
  const wr = Number(rec.positions?.wr);
  if (n < WINNER_ALIGN_MIN_N || !Number.isFinite(wr)) return null;
  return wr;
}
/**
 * Sport WR used for EDGE / winner-align boards.
 * Pre 2026-08-13: Source A only (legacy).
 * From EDGE_SPORT_WR_BLEND_FROM: 0.7·B + 0.3·A when both clear n≥8;
 * else whichever book clears (B preferred when only one exists).
 */
function sportFeaturedWr(profile, sport, pickDate = null) {
  const a = sportSourceAWr(profile, sport);
  const b = sportSourceBWr(profile, sport);
  if (!isEdgeSportWrBlendLive(pickDate)) return a;
  if (a != null && b != null) {
    return EDGE_SPORT_WR_B_WEIGHT * b + EDGE_SPORT_WR_A_WEIGHT * a;
  }
  if (b != null) return b;
  return a;
}
/**
 * Per-sport leaderboards from sharpWalletProfiles (n≥8 sport WR).
 * Built once per sync cycle — Top-5 by WR and elite (WR≥60) sets.
 * `pickDate` selects Source A vs 70/30 B/A blend (same as EDGE).
 */
function buildSportWinnerBoards(walletProfiles, pickDate = null) {
  const bySport = new Map(); // sport -> [{ short, wr, n }]
  for (const [shortRaw, profile] of walletProfiles) {
    const short = String(shortRaw || '').slice(-6).toLowerCase();
    if (!short || !profile?.bySport) continue;
    for (const sport of Object.keys(profile.bySport)) {
      const wr = sportFeaturedWr(profile, sport, pickDate);
      if (wr == null) continue;
      const rec = profile.bySport[sport];
      // Prefer Source B n for blend era (actual position sample); else Source A n.
      const nB = Number(rec?.positions?.n) || 0;
      const nA = Number(rec?.picks?.n) || 0;
      const n = isEdgeSportWrBlendLive(pickDate)
        ? (nB >= WINNER_ALIGN_MIN_N ? nB : nA)
        : nA;
      if (!bySport.has(sport)) bySport.set(sport, []);
      bySport.get(sport).push({ short, wr, n });
    }
  }
  const boards = new Map();
  for (const [sport, arr] of bySport) {
    const sorted = [...arr].sort((a, b) => b.wr - a.wr || b.n - a.n);
    boards.set(sport, {
      top5: new Set(sorted.slice(0, WINNER_ALIGN_TOP_N).map((x) => x.short)),
      elite60: new Set(arr.filter((x) => x.wr >= WINNER_ALIGN_ELITE_WR).map((x) => x.short)),
    });
  }
  return boards;
}
/** Mean FOR−AG sport WR edge + fade-top + top-winner diagnostics. */
function computeWinnerAlign(
  walletDetails, mySide, sport, walletProfiles, sportWinnerBoards = null, pickDate = null,
) {
  const empty = {
    forWrs: [], agWrs: [], forN: 0, agN: 0, meanFor: null, meanAg: null, edge: null,
    topFor: null, topAg: null, hasBoth: false, fadeTop60: false, meanBehind5: false,
    hasTop5For: false, hasTop5Ag: false, hasE60For: false, hasE60Ag: false,
    topUnopp: false, eliteUnopp: false, topVsTop: false,
    wrMode: isEdgeSportWrBlendLive(pickDate) ? 'blend_70b_30a' : 'source_a',
  };
  if (!Array.isArray(walletDetails) || !mySide || !sport) return empty;
  const board = sportWinnerBoards?.get?.(sport) || null;
  const forWrs = [];
  const agWrs = [];
  const forShorts = [];
  const agShorts = [];
  const seen = new Set();
  for (const w of walletDetails) {
    const short = String(w.walletShort || w.wallet || '').slice(-6).toLowerCase();
    if (!short || seen.has(short)) continue;
    seen.add(short);
    const profile = walletProfiles.get(short) || walletProfiles.get(short.toUpperCase());
    const wr = sportFeaturedWr(profile, sport, pickDate);
    if (wr == null) continue;
    if (w.side === mySide) { forWrs.push(wr); forShorts.push(short); }
    else if (w.side) { agWrs.push(wr); agShorts.push(short); }
  }
  const meanFor = forWrs.length ? forWrs.reduce((s, x) => s + x, 0) / forWrs.length : null;
  const meanAg = agWrs.length ? agWrs.reduce((s, x) => s + x, 0) / agWrs.length : null;
  const topFor = forWrs.length ? Math.max(...forWrs) : null;
  const topAg = agWrs.length ? Math.max(...agWrs) : null;
  const hasBoth = meanFor != null && meanAg != null;
  // Unopposed: still stamp EDGE vs coin-flip prior so FOR WR + tape stay on every side.
  const edge = meanFor != null
    ? meanFor - (meanAg != null ? meanAg : EDGE_PRIOR_AG_WR)
    : null;
  const fadeTop60 = topAg != null
    && topAg >= WINNER_ALIGN_FADE_TOP_WR
    && (topFor == null || topAg > topFor);
  const meanBehind5 = hasBoth && edge <= WINNER_ALIGN_MEAN_BEHIND;
  let hasTop5For = false, hasTop5Ag = false, hasE60For = false, hasE60Ag = false;
  if (board) {
    for (const s of forShorts) {
      if (board.top5.has(s)) hasTop5For = true;
      if (board.elite60.has(s)) hasE60For = true;
    }
    for (const s of agShorts) {
      if (board.top5.has(s)) hasTop5Ag = true;
      if (board.elite60.has(s)) hasE60Ag = true;
    }
  } else {
    // Fallback without boards: absolute WR thresholds only (no Top-5 rank).
    hasE60For = forWrs.some((wr) => wr >= WINNER_ALIGN_ELITE_WR);
    hasE60Ag = agWrs.some((wr) => wr >= WINNER_ALIGN_ELITE_WR);
  }
  const topUnopp = hasTop5For && !hasTop5Ag;
  const eliteUnopp = hasE60For && !hasE60Ag;
  const topVsTop = hasTop5For && hasTop5Ag;
  return {
    forWrs, agWrs, forN: forWrs.length, agN: agWrs.length,
    meanFor, meanAg, edge, topFor, topAg,
    hasBoth, fadeTop60, meanBehind5,
    hasTop5For, hasTop5Ag, hasE60For, hasE60Ag,
    topUnopp, eliteUnopp, topVsTop,
    wrMode: isEdgeSportWrBlendLive(pickDate) ? 'blend_70b_30a' : 'source_a',
  };
}

function computeSharpQuality(walletDetails, mySide, sport, walletProfiles, pickDate) {
  const empty = { forCount: 0, maxQRoi: -Infinity, meanPWr: null, provenDollar: false, qualifies: false, prime: false };
  if (!Array.isArray(walletDetails) || !mySide) return empty;
  const minFor = sharpMinFor(pickDate);
  let forCount = 0, maxQRoi = -Infinity; const wrPool = [];
  const seen = new Set();
  for (const w of walletDetails) {
    const short = String(w.walletShort || w.wallet || '').slice(-6).toLowerCase();
    if (!short || seen.has(short)) continue;             // one vote per wallet
    seen.add(short);
    if (w.side !== mySide) continue;                     // FOR side only
    forCount++;
    const profile = walletProfiles.get(short) || walletProfiles.get(short.toUpperCase());
    if (!profile) continue;
    const q = profile.positions || {};
    if ((Number(q.n) || 0) >= SHARP_MIN_QN && Number.isFinite(Number(q.dollarRoi))) {
      maxQRoi = Math.max(maxQRoi, Number(q.dollarRoi));
    }
    const pk = profile.picks || {};
    if ((Number(pk.n) || 0) >= SHARP_MIN_PN && Number.isFinite(Number(pk.wr))) {
      wrPool.push(Number(pk.wr));
    }
  }
  const meanPWr = wrPool.length ? wrPool.reduce((s, x) => s + x, 0) / wrPool.length : null;
  const provenDollar = maxQRoi >= SHARP_MIN_QROI;
  const qualifies = provenDollar && meanPWr != null && meanPWr >= SHARP_WR_BASE && forCount >= minFor;
  const prime = qualifies && meanPWr >= SHARP_WR_PRIME;
  return { forCount, maxQRoi, meanPWr, provenDollar, qualifies, prime, minFor };
}

// ── Firebase init ──────────────────────────────────────────────────────────
function initFirebase() {
  if (!admin.apps.length) {
    const sakPath = join(__dirname, '..', 'serviceAccountKey.json');
    if (existsSync(sakPath)) {
      admin.initializeApp({ credential: admin.credential.cert(JSON.parse(readFileSync(sakPath, 'utf8'))) });
    } else {
      admin.initializeApp({
        credential: admin.credential.cert({
          project_id: process.env.VITE_FIREBASE_PROJECT_ID,
          client_email: process.env.FIREBASE_CLIENT_EMAIL,
          private_key: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
        }),
      });
    }
  }
  const db = admin.firestore();
  db.settings({ ignoreUndefinedProperties: true });
  return db;
}

// ── Build position groups from sharp_action_positions for today ────────────
function buildPositionGroupsFromFirestore(positions) {
  const groups = new Map();
  for (const p of positions) {
    const k = `${p.sport}|${p.gameKey}|${p.marketType}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  return groups;
}

/**
 * Full-game total tickets more than 2.5 points off the main line, by
 * group key. The scrub takes them off the board; the trusted total path
 * still counts them. Rebuilt on every scrub.
 */
const farLineTotalsByGroup = new Map();

/**
 * Drop F5 / team-total / 1H / far-alt rows from TOTAL clusters so AGS/HC
 * never stakes on derivative Over/Under contracts (DET@SEA 2026-08-06).
 * Full-game rows on a far line are set aside for the trusted total path.
 * Returns count removed.
 */
function scrubNonFullGameTotals(groups, gameMeta) {
  let removed = 0;
  farLineTotalsByGroup.clear();
  for (const [gk, list] of groups.entries()) {
    const [sport, gameKey, mkt] = gk.split('|');
    if (mkt !== 'TOTAL') continue;
    const gm = gameMeta.get(`${sport}|${gameKey}`);
    const mainLine = mainTotalLine(gm) ?? gm?.polyTotalLine ?? null;
    const { kept, farLine, dropped } = splitFullGameTotalPositions(list, { mainLine, sport });
    removed += farLine.length + dropped.length;
    if (farLine.length) farLineTotalsByGroup.set(gk, farLine);
    groups.set(gk, kept);
  }
  return removed;
}

/**
 * The positions the trusted total path reads on one game: the board's
 * positions plus the full-game tickets on far lines. Its record was
 * graded on every line a wallet held, so the live count reads the same
 * tickets (OKC@IND 2026-11-23: list wallets on Under 221.5 with the main
 * at 224.5 left the Under's count at 1 where every line reads 3).
 * First-half, quarter, and team totals stay out. Nothing else reads the
 * far lines.
 */
function totalLadderPositions(sport, gameKey, positions) {
  const far = farLineTotalsByGroup.get(`${sport}|${gameKey}|TOTAL`);
  return far && far.length ? [...(positions || []), ...far] : positions;
}

/**
 * Every game-market cluster of this scan, by sport|gameKey|market. The
 * same map the scrubs write to, so a read after them sees what the
 * board sees. Set once per scan.
 */
let scanPositionGroups = new Map();

/**
 * The positions on the same game in another market, for a ladder that
 * reads its sister market: the moneyline and the spread on one team.
 */
function gameMarketPositions(sport, gameKey, market) {
  return scanPositionGroups.get(`${sport}|${gameKey}|${market}`) || [];
}

/**
 * Board score. Today's pick docs by sport|gameKey|market, the sides the
 * create pass built this scan, and every card the rule has sized so far
 * this scan (sport|gameKey|market|side). Set once per scan.
 */
let scanPickDocs = new Map();
let scanCreatedSides = new Map();
let scanBoardCards = new Map();

function boardScanSide(sport, gameKey, market, side) {
  const key = `${sport}|${gameKey}|${market}`;
  return scanCreatedSides.get(key)?.[side] ?? scanPickDocs.get(key)?.sides?.[side] ?? null;
}

/** A card as it stands now: sized this scan, else as its doc stores it. */
function boardScanCard(sport, gameKey, market, side) {
  const fresh = scanBoardCards.get(`${sport}|${gameKey}|${market}|${side}`);
  if (fresh) return { ...fresh, fresh: true };
  return boardStoredCard(boardScanSide(sport, gameKey, market, side));
}

/**
 * The stake against one moneyline side, for the star rescue: the other
 * side of its own market as the doc holds it now, and the spread card on
 * the other team as it stands this scan.
 */
function mlStarOpponentUnits(sport, gameKey, side, sides) {
  const own = oppositeStakeUnits(side, sides);
  const oppKey = boardOppositeSide(side);
  const spread = oppKey ? Number(boardScanCard(sport, gameKey, 'SPREAD', oppKey)?.units) : 0;
  return Math.max(own, spread > 0 ? spread : 0);
}

/**
 * What the board score rule reads for one card: the wallets on it against
 * the wallets on the other side, pooled with the sister market on a
 * moneyline or a spread (the same team's side and the other team's side,
 * when they are on our board), the stake on the other side of its own
 * market, and the two sister-market cards.
 */
function boardScoreContext({ sport, gameKey, market, side, own = null }) {
  const ours = own || { for: [], ag: [] };
  const oppKey = boardOppositeSide(side);
  const oppositeUnits = oppKey ? boardOppositeUnits(boardScanCard(sport, gameKey, market, oppKey)) : 0;
  const sister = market === 'ML' ? 'SPREAD' : market === 'SPREAD' ? 'ML' : null;
  let same = null;
  let other = null;
  let peerSame = null;
  let peerOpp = null;
  if (sister && oppKey) {
    same = boardStampWallets(boardScanSide(sport, gameKey, sister, side));
    other = boardStampWallets(boardScanSide(sport, gameKey, sister, oppKey));
    if (same) peerSame = boardScanCard(sport, gameKey, sister, side);
    if (other) {
      peerOpp = boardScanCard(sport, gameKey, sister, oppKey);
      if (peerOpp && peerOpp.fresh !== true) {
        // The other card's team read, from its side of the table.
        peerOpp = {
          ...peerOpp,
          team: readBoardCard({
            own: other,
            same: boardStampWallets(boardScanSide(sport, gameKey, market, oppKey)),
            other: ours,
          }).teamScore,
        };
      }
    }
  }
  return { read: readBoardCard({ own: ours, same, other }), oppositeUnits, peerOpp, peerSame };
}

/**
 * Drop 1Q/4Q/1H/2H ML and spread rows so AGS/HC never stakes a period
 * contract as the game (Toledo@MSU 4Q ML, 2026-09-01).
 */
function scrubNonFullGameSides(groups, gameMeta) {
  let removed = 0;
  for (const [gk, list] of groups.entries()) {
    const [sport, gameKey, mktRaw] = gk.split('|');
    const mkt = String(mktRaw || '').toUpperCase();
    if (mkt !== 'ML' && mkt !== 'SPREAD') continue;
    const gm = gameMeta?.get(`${sport}|${gameKey}`);
    const kept = [];
    for (const p of list) {
      const gate = acceptFullGameSidePosition({
        title: p.title || '',
        slug: p.slug || p.eventSlug || '',
        conditionId: p.conditionId,
        fgConditionId: gm?.polyMlConditionId,
        marketType: mkt === 'SPREAD' ? 'spread' : 'ml',
        sport,
      });
      if (gate.ok) kept.push(p);
      else removed++;
    }
    groups.set(gk, kept);
  }
  return removed;
}

// ── Game metadata sources (commenceTime + odds) ────────────────────────────
// For NEWLY CREATED pick docs (no browser sync ever ran), we need
// commenceTime and current odds. Browser-facing JSON files are the same
// data the UI reads, so we mirror that.
function loadGameMetadata() {
  const meta = new Map(); // key: `${sport}|${gameKey}` → { commenceTime, away, home, mlOdds: { away, home }, spread, total }
  try {
    const poly = JSON.parse(readFileSync(join(PUBLIC, 'polymarket_data.json'), 'utf8'));
    for (const sport of ['NBA', 'MLB', 'NHL', 'CBB', 'CFB', 'SOC', 'UFC', 'WNBA', 'NFL', 'ATP', 'CS2', 'LOL']) {
      const games = poly[sport] || {};
      for (const [gk, g] of Object.entries(games)) {
        const key = `${sport}|${gk}`;
        const cur = meta.get(key) || {};
        // polymarket `commence` / `polyGameTime` is an ISO string.
        const ctRaw = g.commence || g.polyGameTime || null;
        if (ctRaw) {
          const ms = new Date(ctRaw).getTime();
          if (Number.isFinite(ms)) cur.commenceTime = ms;
        }
        cur.away = stripPlayerPropsSuffix(g.awayTeam || '') || cur.away || null;
        cur.home = stripPlayerPropsSuffix(g.homeTeam || '') || cur.home || null;
        cur.polyAwayProb = typeof g.awayProb === 'number' ? g.awayProb : null;
        cur.polyHomeProb = typeof g.homeProb === 'number' ? g.homeProb : null;
        cur.polyDrawProb = typeof g.drawProb === 'number' ? g.drawProb : null;
        // Main full-game O/U line from fetchPolymarketData (never F5/TT).
        const ptLine = g.polyTotal?.line;
        if (Number.isFinite(ptLine)) cur.polyTotalLine = Number(ptLine);
        if (g.polyMl?.conditionId) cur.polyMlConditionId = String(g.polyMl.conditionId);
        if (g.polySteam) cur.polySteam = g.polySteam;
        meta.set(key, cur);
      }
    }
  } catch (e) {
    console.warn('[meta] polymarket_data.json unreadable:', e.message);
  }
  try {
    const pinn = JSON.parse(readFileSync(join(PUBLIC, 'pinnacle_history.json'), 'utf8'));
    for (const sport of ['NBA', 'MLB', 'NHL', 'CBB', 'CFB', 'SOC', 'UFC', 'WNBA', 'NFL', 'ATP', 'CS2', 'LOL']) {
      const games = pinn[sport] || {};
      for (const [gk, g] of Object.entries(games)) {
        const key = `${sport}|${gk}`;
        const cur = meta.get(key) || {};
        const cT = g.opener?.t ?? g.current?.t ?? null;
        if (cT && !cur.commenceTime) cur.commenceTime = cT * 1000;
        if (g.current) {
          cur.mlOdds = { away: g.current.away, home: g.current.home, draw: g.current.draw ?? null };
        } else if (g.opener) {
          cur.mlOdds = { away: g.opener.away, home: g.opener.home, draw: g.opener.draw ?? null };
        }
        // Most reputable fair book that quoted this game (pinnacle → … → lowvig).
        if (g.fairBook) cur.fairBook = g.fairBook;
        else if (g.history?.[g.history.length - 1]?.fairBook) {
          cur.fairBook = g.history[g.history.length - 1].fairBook;
        }
        // Spread line + odds (Pinnacle opener — pinnacle_history doesn't
        // track spreads over time the way it does ML). Populated for the
        // cron's create-missing path so spread picks written without a
        // browser session still have peak.line and peak.odds set.
        if (g.spreadOpener) {
          cur.spreadOpener = {
            awayLine: g.spreadOpener.awayLine,
            awayOdds: g.spreadOpener.awayOdds,
            homeLine: g.spreadOpener.homeLine,
            homeOdds: g.spreadOpener.homeOdds,
          };
        }
        if (g.spreadCurrent) {
          cur.spreadCurrent = {
            awayLine: g.spreadCurrent.awayLine,
            awayOdds: g.spreadCurrent.awayOdds,
            homeLine: g.spreadCurrent.homeLine,
            homeOdds: g.spreadCurrent.homeOdds,
          };
        }
        if (g.fairSpreadBook) cur.fairSpreadBook = g.fairSpreadBook;
        // Main full-game total + odds (sportsbook). Ticket instrument for
        // TOTAL locks — never a Polymarket alt (7.5 vs 8.5) wallet vote.
        if (g.totalCurrent) {
          cur.totalCurrent = {
            line: g.totalCurrent.line,
            overOdds: g.totalCurrent.overOdds,
            underOdds: g.totalCurrent.underOdds,
          };
        }
        if (g.totalOpener) {
          cur.totalOpener = {
            line: g.totalOpener.line,
            overOdds: g.totalOpener.overOdds,
            underOdds: g.totalOpener.underOdds,
          };
        }
        if (g.bestOver) cur.bestOver = g.bestOver;
        if (g.bestUnder) cur.bestUnder = g.bestUnder;
        if (g.fairTotalBook) cur.fairTotalBook = g.fairTotalBook;
        cur.pinnGame = g;
        if (g.awayTeam && (!cur.away || /\bplayer props\b/i.test(cur.away))) cur.away = g.awayTeam;
        if (g.homeTeam && (!cur.home || /\bplayer props\b/i.test(cur.home))) cur.home = g.homeTeam;
        meta.set(key, cur);
      }
    }
  } catch (e) {
    console.warn('[meta] pinnacle_history.json unreadable:', e.message);
  }
  // UFC: Poly title-order keys miss Odds API away_home tape. Attach the
  // remapped row onto the Poly key so lock/steam see Pin fair + movement.
  for (const [key, cur] of [...meta.entries()]) {
    if (!key.startsWith('UFC|') || cur.pinnGame) continue;
    const flip = flipUFCGameKey(key.slice(4));
    if (!flip) continue;
    const alt = meta.get(`UFC|${flip}`);
    if (!alt?.pinnGame && !alt?.mlOdds) continue;
    if (alt.mlOdds) {
      cur.mlOdds = {
        away: alt.mlOdds.home,
        home: alt.mlOdds.away,
        draw: alt.mlOdds.draw ?? null,
      };
    }
    if (alt.fairBook && !cur.fairBook) cur.fairBook = alt.fairBook;
    if (alt.pinnGame) cur.pinnGame = remapUFCPinnSides(alt.pinnGame);
    if (!cur.commenceTime && alt.commenceTime) cur.commenceTime = alt.commenceTime;
    meta.set(key, cur);
  }
  return meta;
}

/** Polymarket implied % (0–100 or 0–1) → American odds. */
function americanFromImpliedPct(pct) {
  if (!Number.isFinite(pct) || pct <= 0) return null;
  const p = pct > 1 ? pct / 100 : pct;
  if (!(p > 0 && p < 1)) return null;
  return p >= 0.5
    ? -Math.round((p / (1 - p)) * 100)
    : Math.round(((1 - p) / p) * 100);
}

/**
 * ML ticket odds from game meta: fair book (Pinnacle/cascade) first, then
 * Polymarket implied (same path draw already used). Never invent -110.
 */
function mlOddsFromMeta(meta, side) {
  if (!meta) return null;
  if (side === 'home') {
    const pinn = meta.mlOdds?.home;
    if (Number.isFinite(pinn) && pinn !== 0) return pinn;
    return americanFromImpliedPct(meta.polyHomeProb);
  }
  if (side === 'away') {
    const pinn = meta.mlOdds?.away;
    if (Number.isFinite(pinn) && pinn !== 0) return pinn;
    return americanFromImpliedPct(meta.polyAwayProb);
  }
  if (side === 'draw') {
    const pinn = meta.mlOdds?.draw;
    if (Number.isFinite(pinn) && pinn !== 0) return pinn;
    return americanFromImpliedPct(meta.polyDrawProb);
  }
  return null;
}

/** Sportsbook main FG total line (Pinnacle/Odds API), else Polymarket main O/U. */
function mainTotalLine(meta) {
  const pinn = meta?.totalCurrent?.line ?? meta?.totalOpener?.line;
  if (Number.isFinite(pinn) && pinn >= 1.5) return pinn;
  if (Number.isFinite(meta?.polyTotalLine) && meta.polyTotalLine >= 1.5) return meta.polyTotalLine;
  return null;
}

/**
 * Odds for the MAIN total line only. Prefer best retail when its point
 * matches the main line; else fair-book over/under on that line.
 * Never invent -110 and never use an alt-line book's price.
 */
function mainTotalOdds(meta, side) {
  const line = mainTotalLine(meta);
  if (!Number.isFinite(line)) return null;
  const best = side === 'under' ? meta?.bestUnder : meta?.bestOver;
  if (best && Number.isFinite(best.odds) && Number.isFinite(best.line)
      && Math.abs(best.line - line) <= 0.051) {
    return best.odds;
  }
  const fair = meta?.totalCurrent || meta?.totalOpener;
  if (fair && Number.isFinite(fair.line) && Math.abs(fair.line - line) <= 0.051) {
    const o = side === 'under' ? fair.underOdds : fair.overOdds;
    if (Number.isFinite(o)) return o;
  }
  return null;
}

// Mode-of value across positions on a side. Used to compute the consensus
// line (entryLine) for SPREAD and TOTAL picks the cron auto-creates.
// Returns null if no positions agree on a value.
// Plausibility ranges by sport+market. Polymarket activity-feed entries
// occasionally surface placeholder values (entryLine=1 most commonly), and
// without a guard the cron will happily burn that into peak.line/lock.line
// — which then renders as "Over 1" on the dashboard instead of the real
// total. Real-world incident 2026-05-10 (NBA SAS/MIN total): one position
// had entryLine=1, consensusLine returned 1, the cron stamped lock.line=1
// and lock.team="Over 1", and the card showed "Over 1" until manually
// repaired. Reject anything outside the plausible band before voting.
const LINE_PLAUSIBILITY = {
  TOTAL: {
    NBA: { min: 150, max: 300 }, // typical 200-260
    WNBA: { min: 130, max: 220 }, // typical 150-180
    NFL: { min: 20, max: 80 }, // football totals — typical 40-55
    CFB: { min: 20, max: 120 }, // college totals can run higher
    MLB: { min: 4,   max: 25  }, // typical 6.5-12.5
    NHL: { min: 3,   max: 12  }, // typical 5-7
    SOC: { min: 0.5, max: 7.5 }, // soccer goals — typical 1.5-3.5
    DEFAULT: { min: 1.5, max: 400 }, // catch-all that still rejects 1
  },
  SPREAD: {
    CFB: { min: -75, max: 75 }, // FCS mismatches can be +30+
    DEFAULT: { min: -30, max: 30 }, // covers every NBA/NHL/MLB spread
  },
};
function isPlausibleLine(ln, sport, marketType) {
  if (!Number.isFinite(ln)) return false;
  const mt = (marketType || '').toUpperCase();
  const band = LINE_PLAUSIBILITY[mt]?.[(sport || '').toUpperCase()]
    ?? LINE_PLAUSIBILITY[mt]?.DEFAULT;
  if (!band) return true; // unknown market — trust whatever caller gave us
  return ln >= band.min && ln <= band.max;
}

function positionHandicap(p, marketType) {
  const mt = String(marketType || p.marketType || '').toUpperCase();
  if (mt === 'SPREAD' || mt === 'SP') {
    const signed = signedSpreadEntryLine(p);
    if (Number.isFinite(signed)) return signed;
  }
  return p.entryLine ?? p.spreadLine ?? p.totalLine ?? null;
}

function consensusLine(positions, side, sport = null, marketType = null) {
  const mt = String(marketType || '').toUpperCase();
  const rows = mt === 'SPREAD' ? inheritSpreadMarketHints(positions) : positions;
  const counts = new Map(); // line → { n, invested }
  for (const p of rows) {
    if (p.side !== side) continue;
    const ln = positionHandicap(p, marketType);
    if (ln == null) continue;
    // Sanity-gate per sport/market BEFORE voting so a single garbage
    // entryLine=1 can't outvote a single legit line.
    if ((sport || marketType) && !isPlausibleLine(ln, sport, marketType)) continue;
    const cur = counts.get(ln) || { n: 0, invested: 0 };
    cur.n += 1;
    cur.invested += Number(p.invested) || 0;
    counts.set(ln, cur);
  }
  if (counts.size === 0) return null;
  let bestLine = null;
  let bestN = -1;
  let bestInv = -1;
  const byInvested = String(marketType || '').toUpperCase() === 'TOTAL';
  for (const [ln, c] of counts) {
    if (byInvested) {
      if (c.invested > bestInv || (c.invested === bestInv && c.n > bestN)) {
        bestLine = ln;
        bestInv = c.invested;
        bestN = c.n;
      }
    } else if (c.n > bestN) {
      bestLine = ln;
      bestN = c.n;
    }
  }
  return bestLine;
}

/**
 * Size-weighted Polymarket avgPrice → American odds for a side.
 * Optional `line` filter keeps alt and main markets from mixing.
 * PHI@STL 2026-08-10: Cardinals -1.5 @ 0.33 → +203 (not Pinnacle home +1.5 @ -158).
 * Totals: SEA@NYY Over 8.5 @ 0.519 → -108 (Vault instrument, not live MAIN 9.5).
 */
function consensusOddsFromPoly(positions, side, line = null) {
  const rows = inheritSpreadMarketHints(positions);
  let sumInv = 0;
  let sumPxInv = 0;
  for (const p of rows || []) {
    if (p.side !== side) continue;
    if (line != null && Number.isFinite(Number(line))) {
      const el = Number(positionHandicap(p, p.marketType || 'SPREAD'));
      if (Number.isFinite(el) && Math.abs(el - Number(line)) > 0.051) continue;
    }
    const inv = Number(p.invested) || 0;
    const px = Number(p.avgPrice);
    if (!(inv > 0) || !(px > 0)) continue;
    sumInv += inv;
    sumPxInv += px * inv;
  }
  if (!(sumInv > 0)) return null;
  return americanFromImpliedPct(sumPxInv / sumInv);
}
/** @deprecated alias — spreads + totals share the same Poly→American path. */
const consensusSpreadOddsFromPoly = consensusOddsFromPoly;

// Mirror of src/pages/SharpFlow.jsx → unitTier(units). Lives here so the
// cron's create-missing path can stamp peak.unitTier in the same shape
// the browser writes (otherwise the dashboard renders "undefined").
function unitTierLabel(units) {
  if (units >= 2.5) return 'MAX';
  if (units >= 1.5) return 'STRONG';
  return 'STANDARD';
}

// Build the peak fields the dashboard render reads — sharpCount,
// totalInvested, walletProfile, consensusStrength — from the proven
// positions backing this side. The browser computes these from a much
// richer client-side dataset; here we approximate from Firestore-stored
// position records. Output shape mirrors src/pages/SharpFlow.jsx
// → buildSideData / buildSpreadTotalSideData so the renderer never sees
// undefined fields and the "$null / Pistons null" bug can't recur.
function buildPeakStatsFromPositions(positions, side, isProvenFn, sport) {
  // isProvenFn expects the SHORT form of the wallet (last-6 hex,
  // lowercased) — that's the key shape walletProfiles is built with.
  // Passing p.wallet (full address) silently misses every wallet and
  // collapses totalInvested / sharpCount / consensusStrength to 0,
  // which renders as "$null" / "—" on the dashboard. Mirrors the
  // same shortOf() logic computeWalletConsensus already uses (line 398).
  const shortOf = (p) => String(p.walletShort || p.wallet || '').slice(-6).toLowerCase();
  const proven = positions.filter(p => p.side === side && isProvenFn(shortOf(p), sport, p));
  const opposing = positions.filter(p => p.side !== side && isProvenFn(shortOf(p), sport, p));
  const conWalletCount = proven.length;
  const oppWalletCount = opposing.length;
  const totalInvested = proven.reduce((s, p) => s + (Number(p.invested) || 0), 0);
  const oppInvested = opposing.reduce((s, p) => s + (Number(p.invested) || 0), 0);
  // Tier dominance — pick the highest tier present on the for side.
  const tierRank = { ELITE: 3, STRONG: 2, MOD: 1, NEW: 0 };
  let dominantTier = 'NEW';
  for (const p of proven) {
    const t = p.tier || 'NEW';
    if ((tierRank[t] ?? -1) > (tierRank[dominantTier] ?? -1)) dominantTier = t;
  }
  // Money/wallet split — total of invested across both sides.
  const totalMoney = totalInvested + oppInvested;
  const totalWallets = conWalletCount + oppWalletCount;
  const moneyPct = totalMoney > 0 ? Math.round((totalInvested / totalMoney) * 100) : 50;
  const walletPct = totalWallets > 0 ? Math.round((conWalletCount / totalWallets) * 100) : 50;
  let grade = 'LEAN';
  if (moneyPct >= 80 && walletPct >= 75) grade = 'DOMINANT';
  else if (moneyPct >= 65 && walletPct >= 60) grade = 'STRONG';
  // Concentration — top wallet's share of for-side $$$. 1.0 = single wallet.
  let topShare = 0;
  if (totalInvested > 0) {
    const top = Math.max(...proven.map(p => Number(p.invested) || 0));
    topShare = top / totalInvested;
  }
  // Conviction — average sizeRatio (avg-bet vs the wallet's typical bet).
  // Falls back to 1.0 when missing — the browser uses ~0.5–2.0 range.
  let conviction = 0;
  let sizeRatioSum = 0, sizeRatioN = 0;
  for (const p of proven) {
    const r = Number(p.betMultiplier ?? p.sizeRatio);
    if (Number.isFinite(r) && r > 0) { sizeRatioSum += r; sizeRatioN++; }
  }
  if (sizeRatioN > 0) conviction = +(sizeRatioSum / sizeRatioN).toFixed(3);
  return {
    sharpCount: conWalletCount,
    totalInvested: Math.round(totalInvested),
    consensusStrength: { moneyPct, walletPct, grade },
    walletProfile: {
      dominantTier,
      breadth: totalWallets > 0 ? +(conWalletCount / totalWallets).toFixed(3) : 0,
      conWalletCount,
      oppWalletCount,
      sportSharpCount: conWalletCount,
      concentration: +topShare.toFixed(3),
      conviction,
      consensusTier: grade,
      counterSharpScore: 0,
    },
  };
}

// positionToWalletDetail is imported from src/lib/ags.js so the cron and
// the UI share one definition of the position → walletDetail transform.
// Any change to feature inputs (sizeRatio, convictionMult, contribution,
// walletBase) MUST happen in src/lib/ags.js so both sides update together.

// ── Both-sides analytical sidecar ──────────────────────────────────────────
// Pure read-only metric computation for a single market-side, used to
// populate the doc-level `agsBothSides` analytical record (NOT inside the
// `sides` map). Mirrors the AGS / consensus / HC-margin path the active
// side uses, but never touches `sides[*]`, finalUnits, lockStage, status,
// or any grading field — purely a documentation-grade snapshot of what
// each side looked like at every cycle pre-T-15 so we can later analyze
// "we picked side A; was side B actually the better play?"
//
// Returns null when there's zero whitelist activity for or against this
// side (so we don't litter docs with empty {ags:null} stamps when the
// scanner has no proven-wallet signal yet).
function computeSideAnalytics(
  positions, side, sport, walletProfiles, agsCalibration, isProvenFn, isHcEligibleFn,
  walletStatsFn = null, walletPriorStatsFn = null,
  { sportWinnerBoards = null, clvLedger = null, pickDate = null, marketType = null } = {},
) {
  if (!Array.isArray(positions) || positions.length === 0) return null;
  const live = computeWalletConsensus(positions, side, sport, walletProfiles);
  if (live.forW === 0 && live.agW === 0 && live.hcConfFor === 0 && live.hcConfAg === 0) {
    return null;
  }
  const walletDetails = mapPositionsToStakeWalletDetails(positions, sport, walletProfiles, marketType);
  const agg = aggregateSideProven(walletDetails, side, sport, isProvenFn, isHcEligibleFn, walletStatsFn);
  const agsRes = agg ? computeAgs(agg, agsCalibration) : null;
  const aggV12 = walletPriorStatsFn ? aggregateSideV12(walletDetails, side, sport, walletPriorStatsFn) : null;
  const agsV12Res = aggV12 ? computeAgsV12(aggV12, agsCalibration) : null;
  const out = {
    ags: agsRes && Number.isFinite(agsRes.ags) ? agsRes.ags : null,
    agsTier: agsRes ? (agsRes.tier ?? null) : null,
    agsQuintile: agsRes ? (agsRes.quintile ?? null) : null,
    agsProvenForCount: agsRes ? (agsRes.provenForCount || 0) : 0,
    agsProvenAgCount: agsRes ? (agsRes.provenAgCount || 0) : 0,
    agsComponents: agsRes ? (agsRes.components || null) : null,
    // v12 sidecar — same shape but prefixed for clarity. Lets reports
    // compare "what v11 said about this side" vs "what v12 says".
    agsV12: agsV12Res && Number.isFinite(agsV12Res.agsV12) ? agsV12Res.agsV12 : null,
    agsV12Tier: agsV12Res ? (agsV12Res.tier ?? null) : null,
    agsV12Quintile: agsV12Res ? (agsV12Res.quintile ?? null) : null,
    agsV12ForCount: agsV12Res ? (agsV12Res.forCount || 0) : 0,
    agsV12AgCount: agsV12Res ? (agsV12Res.agCount || 0) : 0,
    agsV12ForMean: agsV12Res ? (agsV12Res.forMean || 0) : 0,
    agsV12AgMean: agsV12Res ? (agsV12Res.agMean || 0) : 0,
    dw: live.delta,
    dq: live.qualityMargin,
    hcMargin: live.hcMargin,
    hcConfFor: live.hcConfFor,
    hcConfAg: live.hcConfAg,
    hcDominant: live.hcDominant,
    walletForCount: live.forW,
    walletAgCount: live.agW,
  };
  // EDGE / netCLV / Tape — both poles, every cycle (analysis without rebuild)
  if (pickDate && clvLedger) {
    const skill = buildSkillFeatureBundle({
      wd: walletDetails, side, sport, pickDate, walletProfiles, sportWinnerBoards, clvLedger,
    });
    out.edge = skill.edge;
    out.edgeMeanFor = skill.winnerAlign?.meanFor ?? null;
    out.edgeMeanAg = skill.winnerAlign?.meanAg ?? null;
    out.edgeForN = skill.winnerAlign?.forN ?? 0;
    out.edgeAgN = skill.winnerAlign?.agN ?? 0;
    out.netMeanPrior = skill.netMeanPrior;
    out.netClvMeanFor = skill.net.meanFor;
    out.netClvMeanAg = skill.net.meanAg;
    out.netClvNFor = skill.net.nFor;
    out.netClvNAg = skill.net.nAg;
    out.tape = skill.tape;
    out.tapeEdgeTerm = skill.tapeEdgeTerm;
    out.tapeNetTerm = skill.tapeNetTerm;
    out.edgeGateOk = skill.edgeGateOk;
    out.netGateOk = skill.netGateOk;
    out.edgeNetBucket = skill.edgeNetBucket;
    out.edgeGateThr = SHARP_EDGE_THR;
    out.netGateThr = SHARP_NET_THR;
    out.skillFeatureVersion = SKILL_FEATURE_VERSION;
  }
  return out;
}

// Convenience wrapper: compute analytics for BOTH sides of a given market
// at once and return a side-keyed record ready to merge as
// `agsBothSides` on the pick doc. Returns null when both sides are
// empty (nothing meaningful to record). Includes EDGE/net/tape per side.
function computeBothSidesAnalytics(
  positions, marketType, sport, walletProfiles, agsCalibration, isProvenFn, isHcEligibleFn,
  walletStatsFn = null, walletPriorStatsFn = null,
  { sportWinnerBoards = null, clvLedger = null, pickDate = null } = {},
) {
  const sides = marketType === 'TOTAL' ? ['over', 'under']
    : sport === 'SOC' ? ['away', 'home', 'draw']
    : ['away', 'home'];
  const out = {};
  let any = false;
  for (const side of sides) {
    const stamp = computeSideAnalytics(
      positions, side, sport, walletProfiles, agsCalibration, isProvenFn, isHcEligibleFn,
      walletStatsFn, walletPriorStatsFn,
      { sportWinnerBoards, clvLedger, pickDate, marketType },
    );
    if (stamp) {
      out[side] = stamp;
      any = true;
    }
  }
  return any ? out : null;
}

// ── Auto-create missing locked-pick docs ───────────────────────────────────
// Architectural fix (2026-05-05): the cron only UPDATES existing pick
// docs; if a side first qualified for the floor when no browser was
// open, it never got written. This pass scans every (sport|gameKey|mkt)
// group of sharp_action_positions and, for any side that passes the
// v7.5 floor without an existing doc, builds + writes a minimal pick
// doc so subsequent reconcileSide() calls (next cycle) can take over.
//
// Build is intentionally minimal: lockStage='LOCKED' so reconcileSide
// processes it, peak.v8Scoring.walletDetails so AGS can compute, and
// enough top-level metadata (date/sport/gameKey/teams/commenceTime) for
// the dashboard to render. Browser-driven syncs will enrich any other
// fields (criteria, evEdge, etc.) the next time a user opens the page.
async function createMissingLockedPicks({
  db, groups, walletProfiles, agsCalibration, isProvenFn, isHcEligibleFn,
  walletStatsFn, walletPriorStatsFn,
  existingDocIds, gameMeta, now, dryRun, force,
  sportWinnerBoards = null,
  clvLedger = null,
  qConvMuteThr = null,
  pathBlendPriors = null,
  expWinPriors = null,
  skipSides = null, // Set of `${col}|${docId}|${side}` — sides a PRESS-M flip keeps superseded
  existingSideKeys = null, // `${col}|${docId}|${side}` already on a live doc. Reconcile owns those.
  existingSideUnits = null, // `${col}|${docId}|${side}` → finalUnits of a live pick
  existingManualSides = null, // `${col}|${docId}|${side}` carrying a manual stake
}) {
  const created = []; // { col, docId, side, ags, agsTotal }
  const skipped = []; // { reason, ... }
  const writes = new Map(); // col → [{ docId, payload }]
  // Same T-15 freeze as reconcileSide — create used to allow until T-5, which
  // minted late locks (e.g. BOS -1.5 @ 7:01 for a 7:07 first pitch).

  /** True if any side in this group has PENDING CONFIRMED×Q1×sized≥0.5. */
  function groupHasConfirmedQ1Sized(positions, sport, marketType) {
    if (!isConfirmedQ1PromoteLive(TARGET_DATE)) return false;
    const wd = mapPositionsToStakeWalletDetails(positions, sport, walletProfiles, marketType);
    const trialSides = marketType === 'TOTAL' ? ['over', 'under']
      : sport === 'SOC' ? ['away', 'home', 'draw']
      : ['away', 'home'];
    return trialSides.some((s) => computeConfirmedQ1Sized(
      wd, s, sport, walletProfiles, FLAT_DOLLAR_Q_BY_SPORT,
      q1HardForOpts(wd, s, sport, marketType, TARGET_DATE, walletProfiles),
    ).qualifies);
  }

  /** Teams-only meta when poly/pinn missing — commence must still come from real sources. */
  function metaFallbackFromPositions(positions, sport, gameKey) {
    const sample = positions[0] || {};
    const existing = gameMeta.get(`${sport}|${gameKey}`) || {};
    return {
      ...existing,
      away: existing.away || sample.away || null,
      home: existing.home || sample.home || null,
      commenceTime: existing.commenceTime || null,
      mlOdds: existing.mlOdds || null,
      fairBook: existing.fairBook || null,
      totalCurrent: existing.totalCurrent || null,
      totalOpener: existing.totalOpener || null,
      polyTotalLine: existing.polyTotalLine || null,
      bestOver: existing.bestOver || null,
      bestUnder: existing.bestUnder || null,
      q1MetaFallback: true,
    };
  }

  for (const [groupKey, positions] of groups.entries()) {
    const [sport, gameKey, marketType] = groupKey.split('|');
    const col = marketType === 'SPREAD' ? 'sharpFlowSpreads'
      : marketType === 'TOTAL' ? 'sharpFlowTotals'
      : 'sharpFlowPicks';
    // docId convention MUST match the browser's syncPickToFirebase /
    // syncSpreadPickToFirebase / syncTotalPickToFirebase paths, otherwise
    // we'll write a duplicate doc with a different ID. ML uses no
    // suffix; SPREAD appends "_spread"; TOTAL appends "_total".
    const suffix = marketType === 'SPREAD' ? '_spread'
      : marketType === 'TOTAL' ? '_total'
      : '';
    const docId = `${TARGET_DATE}_${sport}_${gameKey}${suffix}`;
    const docAlready = existingDocIds.has(`${col}|${docId}`);
    if (String(gameKey).endsWith('__2')) {
      const baseId = `${TARGET_DATE}_${sport}_${String(gameKey).replace(/__2$/, '')}${suffix}`;
      if (existingDocIds.has(`${col}|${baseId}`)) {
        skipped.push({ docId, col, reason: 'false_doubleheader_base_exists' });
        continue;
      }
    }

    // Reject *past* Polymarket leftovers (wnba-atl-wsh-2026-08-07 on Aug 8).
    // Do not require slug === TARGET_DATE — night games carry the next UTC
    // date on the slug (TNF 8:35pm ET → nfl-sf-la-2026-09-11). Writer already
    // keeps those via eventId; this used to drop them before v12 stamped.
    {
      const slugDates = positions
        .map((p) => (String(p.slug || p.eventSlug || '').match(/(20\d{2}-\d{2}-\d{2})/) || [])[1])
        .filter(Boolean);
      if (slugDatesAreBoardLeftovers(slugDates, TARGET_DATE)) {
        skipped.push({
          docId, col, reason: 'slug_date_not_target',
          slugDates: [...new Set(slugDates)],
        });
        continue;
      }
    }

    let meta = gameMeta.get(`${sport}|${gameKey}`);
    let usedQ1MetaFallback = false;
    if (!meta) {
      if (groupHasConfirmedQ1Sized(positions, sport, marketType)) {
        meta = metaFallbackFromPositions(positions, sport, gameKey);
        usedQ1MetaFallback = true;
        console.log(`  Q1 meta fallback: ${docId} (teams from positions; commence still required)`);
      } else {
        skipped.push({ docId, col, reason: 'no_metadata' });
        continue;
      }
    }
    if (!meta.commenceTime) {
      skipped.push({
        docId, col,
        reason: usedQ1MetaFallback ? 'q1_force_no_commenceTime' : 'no_commenceTime',
      });
      continue;
    }
    // CRITICAL: only create picks for games actually happening on TARGET_DATE
    // (in ET). polymarket_data.json contains games for multiple days
    // (today + tomorrow); without this guard we'd write tomorrow's
    // games under today's date prefix.
    const gameDateET = new Date(meta.commenceTime).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    if (gameDateET !== TARGET_DATE) {
      skipped.push({ docId, col, reason: 'game_not_target_date', gameDateET });
      continue;
    }
    if (!force && now >= meta.commenceTime - T_MINUS_15_MIN_MS) {
      skipped.push({ docId, col, reason: 'past_t_minus_15' });
      continue;
    }

    const sides = marketType === 'TOTAL' ? ['over', 'under']
      : sport === 'SOC' ? ['away', 'home', 'draw']
      : ['away', 'home'];
    const newSides = {};
    const unitsAgainst = (side) => {
      const opp = { home: 'away', away: 'home', over: 'under', under: 'over' }[side] || '';
      if (!opp) return 0;
      const fresh = Number(newSides[opp]?.finalUnits);
      const stored = Number(existingSideUnits?.get(`${col}|${docId}|${opp}`));
      return Math.max(fresh > 0 ? fresh : 0, stored > 0 ? stored : 0);
    };
    // The largest live stake on another side of this game: another side of
    // this market (stored, or built earlier in this pass), or the other
    // team's spread. Read by the moneyline count-open below.
    const competingStake = (side) => {
      let top = 0;
      for (const other of sides) {
        if (other === side) continue;
        const fresh = Number(newSides[other]?.finalUnits);
        const stored = Number(existingSideUnits?.get(`${col}|${docId}|${other}`));
        top = Math.max(top, fresh > 0 ? fresh : 0, stored > 0 ? stored : 0);
      }
      if (marketType === 'ML') {
        const opp = { home: 'away', away: 'home' }[side];
        const spread = opp
          ? Number(existingSideUnits?.get(`sharpFlowSpreads|${docId}_spread|${opp}`))
          : 0;
        if (spread > 0) top = Math.max(top, spread);
      }
      return top;
    };
    for (const side of sides) {
      const top3Early = isTop3PickLive(TARGET_DATE)
        ? applyTop3PickRung({
          units: 0, sport, market: marketType, side, pickDate: TARGET_DATE, positions,
          opponentUnits: unitsAgainst(side),
        })
        : { fires: false, units: 0, action: 'hold', reason: 'off' };
      const gapEarly = applyGapLeadRescue({
        units: 0, sport, market: marketType, side, pickDate: TARGET_DATE, positions,
        opponentUnits: unitsAgainst(side),
        confirmedWallets: gapConfirmedWallets(positions, walletProfiles, sport),
      });
      const sideAlready = docAlready && existingSideKeys?.has(`${col}|${docId}|${side}`);
      if (sideAlready) continue;
      // The trusted total path stakes this side at a fair price (every
      // sport from 2026-11-23). It opens the side whatever the v12 score
      // says, and adds it to a doc that already holds the other side.
      const manualAgainstCreate = !!existingManualSides?.has(
        `${col}|${docId}|${{ home: 'away', away: 'home', over: 'under', under: 'over' }[side] || ''}`,
      );
      const listTotalOpens = marketType === 'TOTAL'
        && !manualAgainstCreate
        && trustedTotalOpensSide({
          pickDate: TARGET_DATE, sport, market: marketType, side,
          positions: totalLadderPositions(sport, gameKey, positions),
        });
      // The moneyline count opens the card (from 2026-11-24): the trusted
      // wide count and the profitable count are each ahead by 1 or more
      // on this side, and no other side of the game is a live staked
      // play. It gets a side past the v12 score, and onto a doc that
      // already holds the other side. The ladder sizes it like any card,
      // and it is written only when the ladder stakes it.
      const v13CountOpens = marketType === 'ML'
        && !manualAgainstCreate
        && v13CountOpensSide({
          pickDate: TARGET_DATE, sport, side, positions,
          competingUnits: competingStake(side),
        });
      const v13CountDocOpen = v13CountOpens
        && docAlready && !top3Early.fires && !gapEarly.fires && !listTotalOpens;
      // The moneyline wide door (from 2026-11-24): the trusted spread count
      // ahead by 2 or more on this team and the moneyline count not behind.
      // It opens a side the score did not pick, and adds one to a doc that
      // already holds the other side. A side that is here for the door
      // alone is marked, and takes the price size only.
      const v13WideOpens = marketType === 'ML'
        && !manualAgainstCreate
        && v13SpreadWideOpensSide({
          pickDate: TARGET_DATE, sport, side, positions,
          spreadPositions: gameMarketPositions(sport, gameKey, 'SPREAD'),
        });
      // The count goes first: a side both doors would open is the count's,
      // and the ladder sizes it.
      const v13WideDocOpen = v13WideOpens
        && !v13CountOpens
        && docAlready && !top3Early.fires && !gapEarly.fires && !listTotalOpens;
      if (docAlready && !top3Early.fires && !gapEarly.fires && !listTotalOpens
        && !v13CountOpens && !v13WideOpens) continue;
      const live = computeWalletConsensus(positions, side, sport, walletProfiles);
      // Quick-skip: no Door-2, no HC, and no trusted wallet on this game.
      // Door-2 misses a market-trusted total (Houston 2026-10-30, 2a8409 / a1be00).
      // Trust is read on the whole cluster so the other side can still veto.
      // A top-3 pick wallet is not required to be on the whitelist.
      const trustedOnGame = groupHasTrustedWallet(positions, walletProfiles, sport, marketType);
      const mlMiniOpens = marketType === 'ML' && qualifyingMinis({ sport, side, positions }).length > 0;
      const spreadSteamOpens = marketType === 'SPREAD' && qualifyingSpreadSteam({ sport, side, positions }).length > 0;
      const totalMiniOpens = marketType === 'TOTAL' && qualifyingTotalMinis({ sport, side, positions }).length > 0;
      const pressOpens = marketType === 'ML' && qualifyingPresses({ sport, side, positions }).length > 0;
      // On the trusted list (every sport from 2026-11-20) the side opens
      // when the list is ahead on it. On a morning with no list, one
      // tier-book wallet.
      const v13Opens = marketType === 'ML' && v13OpensSide({ pickDate: TARGET_DATE, sport, side, positions });
      if (!top3Early.fires && !gapEarly.fires && !mlMiniOpens && !spreadSteamOpens && !totalMiniOpens && !pressOpens && !v13Opens && !v13WideOpens && !listTotalOpens && live.forW === 0 && live.agW === 0 && live.hcConfFor === 0 && live.hcConfAg === 0 && !trustedOnGame) continue;

      // Build walletDetails for AGS-U (sport-local size — Action parity).
      const walletDetails = mapPositionsToStakeWalletDetails(positions, sport, walletProfiles, marketType);
      const q1Early = isConfirmedQ1PromoteLive(TARGET_DATE)
        ? computeConfirmedQ1Sized(
          walletDetails, side, sport, walletProfiles, FLAT_DOLLAR_Q_BY_SPORT,
          q1HardForOpts(walletDetails, side, sport, marketType, TARGET_DATE, walletProfiles),
        )
        : { qualifies: false, forQ1Sized: 0, bestSize: null, targetUnits: CONFIRMED_Q1_UNITS, wallets: [] };
      // v11 (informational / sidecar diagnostic)
      const agg = aggregateSideProven(walletDetails, side, sport, isProvenFn, isHcEligibleFn, walletStatsFn);
      const agsRes = agg ? computeAgs(agg, agsCalibration) : null;
      const agsValue = agsRes && Number.isFinite(agsRes.ags) ? agsRes.ags : null;
      const agsProvenTotal = agsRes ? (agsRes.provenForCount || 0) + (agsRes.provenAgCount || 0) : 0;
      // v12 (AUTHORITATIVE — drives ship gate, tier, units)
      const aggV12 = walletPriorStatsFn ? aggregateSideV12(walletDetails, side, sport, walletPriorStatsFn) : null;
      const agsV12Res = aggV12 ? computeAgsV12(aggV12, agsCalibration) : null;
      const scoreV12 = agsV12Res && Number.isFinite(agsV12Res.agsV12) ? agsV12Res.agsV12 : null;

      // v12 ship gate — score > 0. Wallet-pool adequacy is implicit in the
      // quality score (non-HC_BASE wallets contribute 0; no qualified
      // wallets → score 0 → muted). CONFIRMED-Q1×sized and CONFIRMED-UNOPP
      // bypass mute so Action winners still get a Locked card.
      const unoppEarly = isConfirmedUnoppPromoteLive(TARGET_DATE)
        ? computeConfirmedUnoppSized(
          walletDetails, side, sport, walletProfiles,
          { minSize: CONFIRMED_UNOPP_MIN_SIZE },
        )
        : { qualifies: false, forSized: 0, agConfirmed: 0, bestSize: null, wallets: [] };
      // A side a PRESS-M flip superseded this cycle (or earlier) stays as it
      // is — the mirror side is the one this pass is here to build.
      if (skipSides && skipSides.has(`${col}|${docId}|${side}`)) {
        skipped.push({ docId, side, reason: 'press_m_superseded_v12_side' });
        continue;
      }
      // ─── PRESS-M on create — the ladder shape on the side V12 muted ───
      // Score ≤ 0 here, a V12 side (score > 0) among the siblings that the
      // ladder leaves at 0u, and this side carries money + seasoned press
      // with no Door-2 wallet against → force-create at 1u (PRESS-M).
      let pressMirrorCreate = null;
      let pressMirrorShapeCreate = null;
      let pressMirrorForceCreate = false;
      let trustProbeCreate = false;
      if (isPressMirrorLive(TARGET_DATE) && !(Number.isFinite(scoreV12) && scoreV12 > 0)) {
        // pickDate so a later read of this eval sees trust units. PRESS-M
        // reads gate flags only; the trust layer does not change those.
        pressMirrorShapeCreate = evaluatePressLadder({
          walletDetails, side, sport, marketType, walletProfiles, sideOdds: null, steamOn: false,
          pickDate: TARGET_DATE,
        });
        pressMirrorCreate = evaluatePressMirror({
          shapeEval: pressMirrorShapeCreate,
          scoreV12,
          siblings: pressMirrorSiblings({
            wd: walletDetails, side, sport, mkt: marketType, walletProfiles, walletPriorStatsFn, sideDocs: null,
          }),
        });
        if (pressMirrorCreate.fires) {
          pressMirrorForceCreate = true;
          console.log(
            `  PRESS-M bypass: ${docId} ${side} (score=${scoreV12 ?? '∅'} · ${pressMirrorCreate.reason} → force create ${PRESS_M_UNITS}u)`,
          );
        }
      }
      let q1ForceBypassAgs = false;
      let unoppForceBypassAgs = false;
      // The trusted total path opens a side the score did not pick. It is
      // read before every other bypass: the side is the ladder's, and a
      // top-3 or gap-lead price check does not get to skip it.
      const listTotalForceCreate = listTotalOpens
        && !pressMirrorForceCreate
        && !(Number.isFinite(scoreV12) && scoreV12 > 0);
      // The moneyline count-open and the wide door are the last ways past
      // the score: each forces a side only when no other bypass built it,
      // and the count is read first.
      let v13CountForceCreate = false;
      let v13WideForceCreate = false;
      if (pressMirrorForceCreate) {
        // handled above — falls through to build the side
      } else if (listTotalForceCreate) {
        console.log(`  LIST-TOTAL bypass: ${docId} ${side} (score=${scoreV12 ?? '∅'} → the trusted total path opens the side)`);
      } else if (scoreV12 == null) {
        if (confirmedQ1BypassesAgsCreateGate(q1Early.qualifies, scoreV12)) {
          q1ForceBypassAgs = true;
          console.log(`  Q1 AGS bypass: ${docId} ${side} (agsv12_no_signal → force create)`);
        } else if (confirmedUnoppBypassesAgsCreateGate(unoppEarly.qualifies, scoreV12)) {
          unoppForceBypassAgs = true;
          console.log(`  UNOPP AGS bypass: ${docId} ${side} (agsv12_no_signal → force create)`);
        } else if (top3Early.fires) {
          console.log(`  TOP3-PICK bypass: ${docId} ${side} (agsv12_no_signal → force create ${top3Early.units}u)`);
        } else if (gapEarly.fires) {
          console.log(`  GAP-LEAD bypass: ${docId} ${side} (agsv12_no_signal → force create ${gapEarly.units}u)`);
        } else if (trustedOnGame) {
          // Odds are not known yet. TRUST-S stakes inside an implied window,
          // so the decision waits for the ladder call that has the ticket price.
          trustProbeCreate = true;
          console.log(`  TRUST probe: ${docId} ${side} (agsv12_no_signal · trusted wallet on ${marketType})`);
        } else if (v13CountOpens) {
          v13CountForceCreate = true;
          console.log(`  V13-ML count-open bypass: ${docId} ${side} (agsv12_no_signal → the trusted count opens the side)`);
        } else if (v13WideOpens) {
          v13WideForceCreate = true;
          console.log(`  V13-ML wide door bypass: ${docId} ${side} (agsv12_no_signal → the spread count opens the side)`);
        } else {
          skipped.push({ docId, side, reason: 'agsv12_no_signal' });
          continue;
        }
      } else if (scoreV12 <= 0) {
        if (confirmedQ1BypassesAgsCreateGate(q1Early.qualifies, scoreV12)) {
          q1ForceBypassAgs = true;
          console.log(
            `  Q1 AGS bypass: ${docId} ${side} (agsv12_mute score=${scoreV12} → force create)`,
          );
        } else if (confirmedUnoppBypassesAgsCreateGate(unoppEarly.qualifies, scoreV12)) {
          unoppForceBypassAgs = true;
          console.log(
            `  UNOPP AGS bypass: ${docId} ${side} (agsv12_mute score=${scoreV12} → force create)`,
          );
        } else if (top3Early.fires) {
          console.log(`  TOP3-PICK bypass: ${docId} ${side} (agsv12_mute score=${scoreV12} → force create ${top3Early.units}u)`);
        } else if (gapEarly.fires) {
          console.log(`  GAP-LEAD bypass: ${docId} ${side} (agsv12_mute score=${scoreV12} → force create ${gapEarly.units}u)`);
        } else if (trustedOnGame) {
          trustProbeCreate = true;
          console.log(`  TRUST probe: ${docId} ${side} (agsv12_mute score=${scoreV12} · trusted wallet on ${marketType})`);
        } else if (v13CountOpens) {
          v13CountForceCreate = true;
          console.log(`  V13-ML count-open bypass: ${docId} ${side} (agsv12_mute score=${scoreV12} → the trusted count opens the side)`);
        } else if (v13WideOpens) {
          v13WideForceCreate = true;
          console.log(`  V13-ML wide door bypass: ${docId} ${side} (agsv12_mute score=${scoreV12} → the spread count opens the side)`);
        } else {
          skipped.push({ docId, side, reason: 'agsv12_mute_below_zero', score: scoreV12 });
          continue;
        }
      }

      const top3ForceCreate = top3Early.fires
        && !listTotalForceCreate
        && !pressMirrorForceCreate
        && !q1ForceBypassAgs
        && !unoppForceBypassAgs
        && !(Number.isFinite(scoreV12) && scoreV12 > 0);
      const gapForceCreate = gapEarly.fires
        && !listTotalForceCreate
        && !top3ForceCreate
        && !pressMirrorForceCreate
        && !q1ForceBypassAgs
        && !unoppForceBypassAgs
        && !(Number.isFinite(scoreV12) && scoreV12 > 0);
      // On the board for the count alone, or for the wide door alone: past
      // the score gate, or onto a doc that already held the other side.
      const v13CountOpened = v13CountForceCreate || v13CountDocOpen;
      const v13WideOpened = v13WideForceCreate || v13WideDocOpen;
      const promotedBy = listTotalForceCreate
        ? TRUSTED_TOTAL_PROMOTED_BY
        : (v13CountForceCreate
          ? V13_ML_COUNT_OPENS_PROMOTED_BY
          : v13WideForceCreate
          ? V13_ML_SPREAD_WIDE_PROMOTED_BY
          : (top3ForceCreate
            ? TOP3_PICK_PROMOTED_BY
            : (gapForceCreate
              ? GAP_LEAD_PROMOTED_BY
              : (q1ForceBypassAgs
                ? 'confirmed-q1-force'
                : (unoppForceBypassAgs ? 'confirmed-unopp-force' : 'ags-unified-v12')))));
      const finalTier = agsV12Res?.tier || 'FADE';
      const peakStars = starsFromTierV12(finalTier);
      // ── Pinnacle odds + line. ML uses live mlOdds; SPREAD uses the
      // pinnacle opener (pinnacle_history doesn't track spreads over
      // time); TOTAL falls back to -110 (no Pinnacle source for totals
      // in pinnacle_history.json — browser sync writes the live retail
      // book number, but the cron only has Pinnacle ML).
      // Ticket = vault Poly on this line. Tape = books on the same line.
      // Never copy MAIN juice onto an alt or ML juice onto a run line.
      let odds = null;
      let line = null;
      let tapeOdds = null;
      let instrumentVariant = 'MAIN';
      let ticketPolyPrice = null;
      if (marketType === 'ML') {
        const inst = resolveInstrument({ family: 'ML', side, positions, meta, sport });
        odds = ticketAmerican(inst, null) ?? mlOddsFromMeta(meta, side);
        tapeOdds = inst.tape?.now ?? mlOddsFromMeta(meta, side);
        ticketPolyPrice = inst.ticket?.polyPrice ?? null;
      } else if (marketType === 'SPREAD') {
        const walletLine = consensusLine(positions, side, sport, 'SPREAD');
        const inst = resolveInstrument({
          family: 'SPREAD', side, positions, meta, stampedLine: walletLine, sport,
        });
        line = inst.line ?? walletLine ?? null;
        odds = ticketAmerican(inst, null);
        tapeOdds = inst.tape?.now ?? null;
        instrumentVariant = inst.variant;
        ticketPolyPrice = inst.ticket?.polyPrice ?? null;
      } else if (marketType === 'TOTAL') {
        const walletLine = consensusLine(positions, side, sport, 'TOTAL');
        let stamped = walletLine;
        if ((stamped == null || !isPlausibleLine(stamped, sport, 'TOTAL')) && q1Early.qualifies) {
          const q1Set = new Set((q1Early.wallets || []).map((w) => String(w).toLowerCase()));
          for (const p of positions) {
            if (p.side !== side) continue;
            const short = String(p.walletShort || p.wallet || '').slice(-6).toLowerCase();
            if (!q1Set.has(short)) continue;
            const ln = Number(p.entryLine ?? p.totalLine);
            if (isPlausibleLine(ln, sport, 'TOTAL')) {
              stamped = ln;
              console.log(`  Q1 line fallback: ${docId} ${side} entryLine=${ln}`);
              break;
            }
          }
        }
        const inst = resolveInstrument({
          family: 'TOTAL', side, positions, meta, stampedLine: stamped, sport,
        });
        line = inst.line ?? stamped ?? null;
        odds = ticketAmerican(inst, null);
        tapeOdds = inst.tape?.now ?? null;
        instrumentVariant = inst.variant;
        ticketPolyPrice = inst.ticket?.polyPrice ?? null;
      }
      // TOTAL without a usable line = F5/alt contamination or missing poly —
      // do not create a staked pick (DET@SEA bare "Over -110" 2026-08-06).
      if (marketType === 'TOTAL' && (line == null || !isPlausibleLine(line, sport, 'TOTAL'))) {
        skipped.push({ docId, side, reason: 'total_missing_plausible_line', line });
        continue;
      }
      // ML/SPREAD/TOTAL without a ticket price — never create a staked lock at 0 odds.
      // Wait for the next cycle once pinnacle_history / poly has a quote.
      if ((marketType === 'ML' || marketType === 'SPREAD' || marketType === 'TOTAL')
          && (!Number.isFinite(odds) || odds === 0)) {
        skipped.push({ docId, side, reason: 'missing_ticket_odds', marketType });
        continue;
      }
      // Stake price is the book on the card. `odds` stays the Polymarket
      // receipt on peak. A receipt at -100 does not price the juice mute
      // or the top-3 pick'em.
      const stakeOdds = stakePriceOdds({
        stampedOdds: odds,
        bookOnLine: tapeOdds,
        oddsSource: Number.isFinite(ticketPolyPrice) ? 'poly_avgPrice' : (meta?.fairBook || null),
        bookLabel: Number.isFinite(ticketPolyPrice) ? 'Polymarket' : null,
      });
      if (top3ForceCreate && !gapForceCreate && !trustProbeCreate) {
        const pricedTop3 = applyTop3PickRung({
          units: 0,
          odds: stakeOdds,
          sport,
          market: marketType,
          side,
          pickDate: TARGET_DATE,
          positions,
          opponentUnits: unitsAgainst(side),
        });
        if (!pricedTop3.fires) {
          skipped.push({ docId, side, reason: 'top3_book_price', odds: stakeOdds });
          continue;
        }
      }

      // v12 ladder is the authoritative bet size. unitsFromAgsV12 applies
      // the mute-on-≤0 rule + the absolute ladder (0.25/0.50/1/3/5) +
      // the odds cap. v11 multiplier is recorded as a sidecar for
      // reference/back-compat with old reports.
      const peakUnits = unitsFromAgsV12(scoreV12, odds ?? null, agsCalibration);
      const agsUnitsMult = agsValue != null ? agsSizeMultiplier(agsValue, agsCalibration) : 0;
      const agsV12UnitsRaw = agsV12SizeMultiplier(scoreV12, agsCalibration);

      // ── v12.1 HC-margin staking overlay (going-forward) ─────────────────
      // Newly-created docs are dated TARGET_DATE; when on/after the cutover
      // the STAKE + product tier come from the HC margin. finalTier (score
      // quintile) is kept as a diagnostic; v8_hcStakeTier carries the product
      // tier and peakUnitsApplied is the HC-based, odds-capped size.
      const createV121Eligible = isV121Eligible(TARGET_DATE);
      let hcStakeTierCreate = null;
      let peakUnitsApplied = peakUnits;
      if (createV121Eligible) {
        const hc = hcStakeFromV12({
          scoreV12,
          scoreTier: finalTier,
          hcMargin: live.hcMargin,
          miniHcMargin: live.miniHcMargin,
          odds: odds ?? null,
          calibration: agsCalibration,
        });
        hcStakeTierCreate = hc.stakeTier;     // SUPER | TOP | MINI | CONFIRMED | MONITORING
        peakUnitsApplied = hc.units;          // odds-capped; MONITORING → 0u
      }

      // Path overlays on create (same gates as reconcile) so brand-new docs
      // don't briefly show TOP NEITHER or miss Path C until the next cycle.
      const top2Create = computeForTop2PctPos(walletDetails, side, TARGET_DATE, clvLedger);
      const waCreateEdge = createV121Eligible
        ? computeWinnerAlign(walletDetails, side, sport, walletProfiles, sportWinnerBoards, TARGET_DATE)
        : null;
      const netCreate = computeNetMeanPrior(walletDetails, side, TARGET_DATE, clvLedger);
      // MINI- cut first (proven-$ gate), matching reconcile order.
      if (createV121Eligible && isSharpRescueLive(TARGET_DATE) && hcStakeTierCreate === 'MINI') {
        const sqCreate = computeSharpQuality(walletDetails, side, sport, walletProfiles, TARGET_DATE);
        if (!sqCreate.provenDollar) {
          peakUnitsApplied = Math.round(oddsCap(MINI_REDUCED_UNITS, odds ?? null) * 100) / 100;
          hcStakeTierCreate = 'MINI-';
        }
      }
      let edgeNetSizeCreate = null;
      let edgeBandSizeCreate = null;
      let bothE10Create = null;
      if (createV121Eligible && isSharpCEdgeNetLive(TARGET_DATE) && scoreV12 > 0) {
        const createBucket = edgeNetGateBucket(waCreateEdge?.edge ?? null, netCreate.netMeanPrior);
        // TOP / TOP+ NEITHER → mute
        if (TOP_EDGE_NET_TIERS.has(hcStakeTierCreate) && peakUnitsApplied > 0 && createBucket === 'NEITHER') {
          peakUnitsApplied = 0;
        }
        // Path C rescue when still muted (RANK runs on reconcile; create fills C)
        if (peakUnitsApplied === 0 && (
          !hcStakeTierCreate
          || hcStakeTierCreate === 'MONITORING'
          || hcStakeTierCreate === 'FADE'
          || TOP_EDGE_NET_TIERS.has(hcStakeTierCreate)
        )) {
          if (createBucket === 'BOTH') {
            peakUnitsApplied = Math.round(oddsCap(SHARP_UNITS, odds ?? null) * 100) / 100;
            hcStakeTierCreate = 'SHARP';
          } else if (createBucket === 'ONE') {
            peakUnitsApplied = Math.round(oddsCap(SHARP_LEAN_UNITS, odds ?? null) * 100) / 100;
            hcStakeTierCreate = 'SHARP-LEAN';
          }
        }
        // CONFIRMED-UNOPP promote when still 0u after Path C (Q1 runs below for all create paths)
        if (peakUnitsApplied === 0 && isConfirmedUnoppPromoteLive(TARGET_DATE)) {
          const unoppCreate = computeConfirmedUnoppSized(
            walletDetails, side, sport, walletProfiles,
            { minSize: CONFIRMED_UNOPP_MIN_SIZE },
          );
          if (unoppCreate.qualifies) {
            peakUnitsApplied = Math.round(oddsCap(CONFIRMED_UNOPP_UNITS, odds ?? null) * 100) / 100;
            hcStakeTierCreate = 'CONFIRMED-UNOPP';
          }
        }
        // Size overlay before tape: A/C EDGE band (2026-07-20+) + RANK-only
        // bands (2026-07-22+). Else legacy BOTH/NEITHER soft size. DISSENT exempt.
        if (isEdgeBandApplicable(hcStakeTierCreate, TARGET_DATE) && peakUnitsApplied > 0) {
          edgeBandSizeCreate = applyEdgeBandSizeOverlay({
            units: peakUnitsApplied,
            tier: hcStakeTierCreate,
            edge: waCreateEdge?.edge ?? null,
            odds: odds ?? null,
            oddsCapFn: oddsCap,
            unitCap: GLOBAL_UNIT_CAP,
            pickDate: TARGET_DATE,
            solidSourceB: forSideHasSolidSourceB(walletDetails, side, sport, walletProfiles),
          });
          peakUnitsApplied = edgeBandSizeCreate.units;
        } else if (isEdgeNetSizeLive(TARGET_DATE) && peakUnitsApplied > 0) {
          edgeNetSizeCreate = applyEdgeNetSizeOverlay({
            units: peakUnitsApplied,
            bucket: createBucket,
            tier: hcStakeTierCreate,
            edge: waCreateEdge?.edge ?? null,
            net: netCreate.netMeanPrior,
            odds: odds ?? null,
            oddsCapFn: oddsCap,
            unitCap: GLOBAL_UNIT_CAP,
          });
          peakUnitsApplied = edgeNetSizeCreate.units;
        }
      }
      // EDGE band on A/C + RANK-only overlay even when Path C edge-net create skipped.
      if (createV121Eligible && isEdgeBandApplicable(hcStakeTierCreate, TARGET_DATE)
          && peakUnitsApplied > 0 && !edgeBandSizeCreate) {
        edgeBandSizeCreate = applyEdgeBandSizeOverlay({
          units: peakUnitsApplied,
          tier: hcStakeTierCreate,
          edge: waCreateEdge?.edge ?? null,
          odds: odds ?? null,
          oddsCapFn: oddsCap,
          unitCap: GLOBAL_UNIT_CAP,
          pickDate: TARGET_DATE,
          solidSourceB: forSideHasSolidSourceB(walletDetails, side, sport, walletProfiles),
        });
        peakUnitsApplied = edgeBandSizeCreate.units;
      }

      // CONFIRMED-Q1 promote before tape (opposed OK) — including AGS-mute force path
      // so CONFIRMED-Q1 gets tape-mute exemption.
      if (createV121Eligible && isConfirmedQ1PromoteLive(TARGET_DATE)) {
        const q1PreTape = applyConfirmedQ1UnitFloor({
          units: peakUnitsApplied,
          odds: odds ?? null,
          q1Result: q1Early,
          oddsCapFn: oddsCap,
        });
        if (q1PreTape.floored) {
          peakUnitsApplied = q1PreTape.units;
          hcStakeTierCreate = q1PreTape.tier;
        }
      }

      const tapeCreate = computeTapeScore(waCreateEdge?.edge ?? null, netCreate.netMeanPrior);
      let clvPolicyCreate;
      if (isTapeSizingLive(TARGET_DATE)) {
        // RANK / CONFIRMED-UNOPP / CONFIRMED-Q1 exempt from tape mute.
        const rankTapeMuteExempt = (hcStakeTierCreate === 'RANK'
            || hcStakeTierCreate === 'CONFIRMED-UNOPP'
            || hcStakeTierCreate === 'CONFIRMED-Q1')
          && tapeCreate != null && tapeCreate < TAPE_MUTE_BELOW;
        if (rankTapeMuteExempt) {
          const tapeExemptReason = hcStakeTierCreate === 'CONFIRMED-Q1'
            ? 'confirmed_q1_tape_mute_exempt'
            : (hcStakeTierCreate === 'CONFIRMED-UNOPP'
              ? 'confirmed_unopp_tape_mute_exempt'
              : 'rank_tape_mute_exempt');
          clvPolicyCreate = {
            units: peakUnitsApplied,
            action: 'HOLD',
            reason: tapeExemptReason,
            mutedBy: null,
            unitsPrePolicy: peakUnitsApplied,
          };
        } else {
          clvPolicyCreate = applyTapeUnitPolicy({
            units: peakUnitsApplied,
            odds: odds ?? null,
            tape: tapeCreate,
            oddsCapFn: oddsCap,
            unitCap: GLOBAL_UNIT_CAP,
          });
        }
        // Map tape action into create stamps (reuse clvTop2Action field sparingly —
        // primary action lives on v8_tapeAction).
        peakUnitsApplied = clvPolicyCreate.units;
        // Skill top floor: BOTH → 5u · ONE (E≥10 xor tape-boost) → 4u
        if (isBothE10TapeBoostLive(TARGET_DATE) && peakUnitsApplied > 0) {
          bothE10Create = applyBothE10TapeFloor({
            units: peakUnitsApplied,
            edge: waCreateEdge?.edge ?? null,
            tape: tapeCreate,
            odds: odds ?? null,
            oddsCapFn: oddsCap,
            unitCap: GLOBAL_UNIT_CAP,
          });
          peakUnitsApplied = bothE10Create.units;
        }
        // Abs EDGE ladder is authoritative — undo tape/BOTH floors outside band.
        const edgeAbsReclampCreate = reclampEdgeAbsAfterTape({
          units: peakUnitsApplied,
          tier: hcStakeTierCreate,
          edge: waCreateEdge?.edge ?? null,
          odds: odds ?? null,
          oddsCapFn: oddsCap,
          unitCap: GLOBAL_UNIT_CAP,
          pickDate: TARGET_DATE,
        });
        if (edgeAbsReclampCreate) {
          const priorPre = edgeBandSizeCreate?.unitsPrePolicy;
          peakUnitsApplied = edgeAbsReclampCreate.units;
          edgeBandSizeCreate = {
            ...edgeAbsReclampCreate,
            unitsPrePolicy: Number.isFinite(priorPre)
              ? priorPre
              : edgeAbsReclampCreate.unitsPrePolicy,
          };
        }
      } else {
        clvPolicyCreate = applyClvTop2UnitPolicy({
          units: peakUnitsApplied,
          odds: odds ?? null,
          top2Pct: top2Create.top2Pct,
          oddsCapFn: oddsCap,
          unitCap: GLOBAL_UNIT_CAP,
        });
        peakUnitsApplied = clvPolicyCreate.units;
      }

      // CONFIRMED-Q1 / UNOPP late fill if still under-floored after sizing mutes.
      // Q1 + UNOPP both run when AGS-muted (force-create bypass).
      if (createV121Eligible && isConfirmedQ1PromoteLive(TARGET_DATE)) {
        const q1Late = applyConfirmedQ1UnitFloor({
          units: peakUnitsApplied,
          odds: odds ?? null,
          q1Result: q1Early,
          oddsCapFn: oddsCap,
        });
        if (q1Late.floored) {
          peakUnitsApplied = q1Late.units;
          hcStakeTierCreate = q1Late.tier;
        }
      }
      if (createV121Eligible && isConfirmedUnoppPromoteLive(TARGET_DATE)
          && (scoreV12 > 0 || unoppForceBypassAgs)) {
        const unoppLate = applyConfirmedUnoppUnitFloor({
          units: peakUnitsApplied,
          odds: odds ?? null,
          unoppResult: unoppEarly,
          oddsCapFn: oddsCap,
        });
        if (unoppLate.floored) {
          peakUnitsApplied = unoppLate.units;
          hcStakeTierCreate = unoppLate.tier;
        }
      }

      // qConv Q1 mute — after tape / EDGE abs (Path C SHARP* only;
      // Path A + RANK + CONFIRMED-UNOPP/Q1 exempt — see QCONV_MUTE_TIERS).
      const qConvCreate = createV121Eligible
        ? computeQConv(walletDetails, side, sport, walletProfiles)
        : null;
      let qConvPolicyCreate = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        qConvPolicyCreate = applyQConvMuteOverlay({
          units: peakUnitsApplied,
          qConv: qConvCreate,
          thr: qConvMuteThr,
          tier: hcStakeTierCreate,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = qConvPolicyCreate.units;
      }

      // FOOLS cancel — final dial after qConv (best FOR = FLAT → 0u MUTE).
      const bestForCreate = (createV121Eligible && Array.isArray(walletDetails) && walletDetails.length > 0)
        ? bestProvenForSide(walletDetails, side, sport, walletProfiles)
        : { tier: null, nForProven: 0, flatRoi: null, walletShort: null };
      let foolsGoldPolicyCreate = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        foolsGoldPolicyCreate = applyFoolsGoldMuteOverlay({
          units: peakUnitsApplied,
          edge: waCreateEdge?.edge ?? null,
          bestForTier: bestForCreate.tier,
          tier: hcStakeTierCreate,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = foolsGoldPolicyCreate.units;
      }

      // CONFIRMED-Q1 / UNOPP hard floor after mutes (create path) — includes AGS-mute force.
      let q1FlooredCreate = false;
      let unoppFlooredCreate = false;
      if (createV121Eligible && isConfirmedQ1PromoteLive(TARGET_DATE)) {
        const q1Floor = applyConfirmedQ1UnitFloor({
          units: peakUnitsApplied,
          odds: odds ?? null,
          q1Result: q1Early,
          oddsCapFn: oddsCap,
        });
        if (q1Floor.floored) {
          peakUnitsApplied = q1Floor.units;
          hcStakeTierCreate = q1Floor.tier;
          q1FlooredCreate = true;
        }
      }
      if (createV121Eligible && isConfirmedUnoppPromoteLive(TARGET_DATE)
          && (scoreV12 > 0 || unoppForceBypassAgs)) {
        const unoppFloor = applyConfirmedUnoppUnitFloor({
          units: peakUnitsApplied,
          odds: odds ?? null,
          unoppResult: unoppEarly,
          oddsCapFn: oddsCap,
        });
        if (unoppFloor.floored) {
          peakUnitsApplied = unoppFloor.units;
          hcStakeTierCreate = unoppFloor.tier;
          unoppFlooredCreate = true;
        }
      }

      // Flinch / fail-open leftover mute — after Q1/UNOPP restore
      // so those floors cannot revive a stub. 4u+ and unflagged tickets HOLD.
      // Create has no tape log: arriving is always false (first sample = lock).
      let flinchFailOpenPolicyCreate = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        const abCreate = countSourceAbOnSide(walletDetails, side, sport, walletProfiles);
        flinchFailOpenPolicyCreate = applyFlinchFailOpenMuteOverlay({
          units: peakUnitsApplied,
          odds: odds ?? null,
          edge: waCreateEdge?.edge ?? null,
          tapeAction: clvPolicyCreate?.action ?? null,
          tier: hcStakeTierCreate,
          pickDate: TARGET_DATE,
          steamArriving: false,
          sharpAB: abCreate.sharpAB,
        });
        peakUnitsApplied = flinchFailOpenPolicyCreate.units;
      }

      // maxSR sub-4 mute — after flinch, before no-CONFIRMED. Cuts only
      // remaining sub-4u with max FOR sizeRatio < 1. Never resizes or repaths.
      let maxSrSub4PolicyCreate = null;
      const maxSrCreate = maxForSizeRatio(walletDetails, side);
      if (createV121Eligible && peakUnitsApplied > 0) {
        maxSrSub4PolicyCreate = applyMaxSrSub4MuteOverlay({
          units: peakUnitsApplied,
          maxSR: maxSrCreate,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = maxSrSub4PolicyCreate.units;
      }

      // no-CONFIRMED mute — after maxSR. Cuts remaining tickets with zero
      // CONFIRMED on FOR. Never resizes or repaths.
      let noConfirmedPolicyCreate = null;
      const nConfirmedCreate = countConfirmedOnSide(walletDetails, side, sport, walletProfiles, marketType);
      if (createV121Eligible && peakUnitsApplied > 0) {
        noConfirmedPolicyCreate = applyNoConfirmedMuteOverlay({
          units: peakUnitsApplied,
          nConfirmed: nConfirmedCreate,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = noConfirmedPolicyCreate.units;
      }

      // TOP crowded-conviction mute — after no-CONFIRMED. TOP/TOP+ only.
      // Does not touch any other path or upstream sizing math.
      let topCrowdedPolicyCreate = null;
      const leadSrCreate = leadForSizeRatio(walletDetails, side);
      const forRoiNormCreate = meanForRoiNorm(walletDetails, side);
      if (createV121Eligible && peakUnitsApplied > 0) {
        topCrowdedPolicyCreate = applyTopCrowdedConvictionMuteOverlay({
          units: peakUnitsApplied,
          tier: hcStakeTierCreate,
          leadSR: leadSrCreate,
          edge: waCreateEdge?.edge ?? null,
          forRoiNormMean: forRoiNormCreate,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = topCrowdedPolicyCreate.units;
      }

      // Ev-drift × EDGE mute — after crowded, before climate. EDGE≥15 ∧
      // dEv≤−1.5 → 0u. Steam-tail (T) is the last size overlay. On create
      // there is no prior first Ev → HOLD (fail-open). Fires on later
      // reconcile cycles once the tape log has a first sample.
      let evDriftPolicyCreate = null;
      let evDriftCreate = { firstEv: null, currentEv: null, dEv: null };
      let liveTapeCreate = null;
      let tapeCreateCtxEarly = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        tapeCreateCtxEarly = pinnTapeFromMeta(
          gameMeta, { sport, gameKey }, marketType, side, { peak: { line } }, { meta },
        );
        liveTapeCreate = captureTicketTape({
          pinnGame: tapeCreateCtxEarly.pinnGame,
          marketType: tapeCreateCtxEarly.marketType,
          sideNorm: tapeCreateCtxEarly.sideNorm,
          line: tapeCreateCtxEarly.ticketLine,
          offerOdds: odds ?? null,
          commenceMs: tapeCreateCtxEarly.commenceMs,
          nowMs: now,
        });
        evDriftCreate = resolveTicketEvDrift(null, liveTapeCreate);
        evDriftPolicyCreate = applyEvDriftEdgeMuteOverlay({
          units: peakUnitsApplied,
          edge: waCreateEdge?.edge ?? null,
          firstEv: evDriftCreate.firstEv,
          currentEv: evDriftCreate.currentEv,
          dEv: evDriftCreate.dEv,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = evDriftPolicyCreate.units;
      }

      // Climate turnout CAP — RED → half exposure. Before sport unlock so
      // unlock remains absolute max on already-halved units. Never mutes to 0.
      let climatePolicyCreate = null;
      const climateCreate = climateForSport(CLIMATE_BY_SPORT, sport);
      const ticketAbCreate = ticketAbFeatures({
        walletDetails,
        side,
        sport,
        qBySport: FLAT_DOLLAR_Q_BY_SPORT,
      });
      if (createV121Eligible && peakUnitsApplied > 0) {
        climatePolicyCreate = applyClimateTurnoutOverlay({
          units: peakUnitsApplied,
          climateColor: climateCreate?.color ?? null,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = climatePolicyCreate.units;
      }

      // Sport Confirmed unlock CAP — last CAP before steam-tail. NFL/CFB only.
      // Caps published units by sport-wide CONFIRMED count. Never mutes to 0.
      let sportUnlockPolicyCreate = null;
      const nSportConfirmedCreate = SPORT_CONFIRMED_N_BY_SPORT.get(String(sport).toUpperCase())
        ?? SPORT_CONFIRMED_N_BY_SPORT.get(sport)
        ?? null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        sportUnlockPolicyCreate = applySportConfirmedUnlockOverlay({
          units: peakUnitsApplied,
          sport,
          nSportConfirmed: nSportConfirmedCreate,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = sportUnlockPolicyCreate.units;
      }

      // Steam-tail policy T — last size overlay. Cut junk 1u, floor A/B
      // arriving to 2u (2026-09-28+ needs HARD+ FOR), boost native 2–3u
      // A/B arriving to 4u, steam-confirm 4u and 5.4u+. 5u untouched.
      // Fail-open 4u/fat when steam unobserved. Ev-drift stays upstream.
      let steamTailPolicyCreate = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        if (!tapeCreateCtxEarly) {
          tapeCreateCtxEarly = pinnTapeFromMeta(
            gameMeta, { sport, gameKey }, marketType, side, { peak: { line } }, { meta },
          );
        }
        if (!liveTapeCreate) {
          liveTapeCreate = captureTicketTape({
            pinnGame: tapeCreateCtxEarly.pinnGame,
            marketType: tapeCreateCtxEarly.marketType,
            sideNorm: tapeCreateCtxEarly.sideNorm,
            line: tapeCreateCtxEarly.ticketLine,
            offerOdds: odds ?? null,
            commenceMs: tapeCreateCtxEarly.commenceMs,
            nowMs: now,
          });
        }
        steamTailPolicyCreate = applySteamTailPolicyFromTicket({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          walletDetails,
          side,
          sport,
          marketType,
          walletProfiles,
          existingLog: null,
          liveSnap: liveTapeCreate,
          hasPinnGame: !!tapeCreateCtxEarly.pinnGame,
          unitsPreClimate: (climatePolicyCreate && Number.isFinite(climatePolicyCreate.unitsPrePolicy))
            ? climatePolicyCreate.unitsPrePolicy
            : null,
          unitsPreSportUnlock: (sportUnlockPolicyCreate && Number.isFinite(sportUnlockPolicyCreate.unitsPrePolicy))
            ? sportUnlockPolicyCreate.unitsPrePolicy
            : null,
        });
        peakUnitsApplied = steamTailPolicyCreate.units;
      }

      // Heavy-favorite mute — diagnostic for the legacy chain (after
      // steam-tail). Press / TRUST / PRESS-M can restake after this;
      // applyFavJuiceLastPublish re-runs after the ladder. American
      // odds juicier than -425 → 0u. Does not change oddsCap or path math.
      let favJuicePolicyCreate = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        favJuicePolicyCreate = applyFavJuiceMuteOverlay({
          units: peakUnitsApplied,
          odds: stakeOdds,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = favJuicePolicyCreate.units;
      }

      // Unit-tier EV × steam — after fav-juice. Mute EV < −2 no steam;
      // floor 2–<4u → 4u only on arriving / last-hour ≥ 3%, not LEAN/FADE,
      // lock-EV < −1 veto. Steam-on / tiny EV alone is not a yes.
      let unitTierPolicyCreate = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        const steamCreate = steamInputsForOverlay(liveTapeCreate, null);
        unitTierPolicyCreate = applyUnitTierEvSteamOverlay({
          units: peakUnitsApplied,
          currentEv: evDriftCreate?.currentEv ?? null,
          pickDate: TARGET_DATE,
          lockTier: finalTier,
          ...steamCreate,
        });
        peakUnitsApplied = unitTierPolicyCreate.units;
      }

      // Board $ share — after unit-tier. Mute 25–45 always;
      // <25 keep only proven ≥50% (junk-against). Missing details fail-open.
      let boardSharePolicyCreate = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        boardSharePolicyCreate = applyBoardShareMuteOverlayFromTicket({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          walletDetails,
          side,
          sport,
          walletProfiles,
        });
        peakUnitsApplied = boardSharePolicyCreate.units;
      }

      // Spread/total fat mute — after board-share. Leftover BOTH any
      // units + arriving ≥4u → 0u. ML exempt. Fail-open if BOTH and
      // arriving both unknown. Manual exempt at the call site.
      let stFatPolicyCreate = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        const steamCreateFat = steamInputsForOverlay(liveTapeCreate, null);
        stFatPolicyCreate = applyStFatMuteOverlay({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          marketType,
          bothMode: bothE10Create?.mode ?? null,
          edge: waCreateEdge?.edge ?? null,
          tape: tapeCreate,
          steamArriving: steamCreateFat.steamArriving,
        });
        peakUnitsApplied = stFatPolicyCreate.units;
      }

      // Market-skill mute — after st-fat, before operator kill. ML needs a
      // n≥6 WR≥52 FOR wallet. S/T needs qual-$ AGREE plus a HARD backer.
      // Never hides wallets from v12, never resizes or flips.
      let marketSkillPolicyCreate = null;
      if (createV121Eligible && peakUnitsApplied > 0) {
        marketSkillPolicyCreate = applyMarketSkillMuteOverlay({
          units: peakUnitsApplied,
          marketType,
          sport,
          side,
          walletDetails,
          walletProfiles,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = marketSkillPolicyCreate.units;
      }

      // HARD mute exception — after last mute, before HARD+ AG mute.
      // 09-24: restore uPre when last mutedBy is tape/maxsr/fools/crowded
      // and a HARD FOR wallet backs the side. tape-weak S/T stays muted.
      // 09-28: 2+ unique HARD+ FOR and 0 HARD+ AG also restores steam-tail /
      // leftover / st-fat / tape-weak S/T at max(uPre, 3) capped at 4.
      // 09-28: S/T 1 HARD+ FOR sized ≥1.5× sport usual / 0 AG restores the
      // same mute set at uPre capped 4 (no 3u floor). ML stays on 1-for / 2-for.
      let hardExceptionPolicyCreate = null;
      if (createV121Eligible) {
        const lastMuteCreate = stackLastMute({
          marketSkillPolicy: marketSkillPolicyCreate,
          stFatPolicy: stFatPolicyCreate,
          boardSharePolicy: boardSharePolicyCreate,
          unitTierPolicy: unitTierPolicyCreate,
          favJuicePolicy: favJuicePolicyCreate,
          steamTailPolicy: steamTailPolicyCreate,
          evDriftPolicy: evDriftPolicyCreate,
          topCrowdedPolicy: topCrowdedPolicyCreate,
          noConfirmedPolicy: noConfirmedPolicyCreate,
          maxSrSub4Policy: maxSrSub4PolicyCreate,
          flinchFailOpenPolicy: flinchFailOpenPolicyCreate,
          foolsGoldPolicy: foolsGoldPolicyCreate,
          qConvPolicy: qConvPolicyCreate,
          tapePolicy: clvPolicyCreate,
        });
        hardExceptionPolicyCreate = applyHardMuteExceptionOverlay({
          units: peakUnitsApplied,
          mutedBy: lastMuteCreate.mutedBy,
          unitsPreMute: lastMuteCreate.unitsPre,
          marketType,
          sport,
          side,
          walletDetails,
          walletProfiles,
          pickDate: TARGET_DATE,
        });
        if (hardExceptionPolicyCreate.action === 'RESCUE') {
          peakUnitsApplied = hardExceptionPolicyCreate.units;
          if (Number.isFinite(Number(odds))) {
            peakUnitsApplied = Math.round(oddsCap(peakUnitsApplied, odds) * 100) / 100;
          }
        }
      }

      // HARD+ AG mute — after HARD exception, before operator kill.
      // Get out of the way when a HARD wallet is on the other side.
      // Remutes both-sides tickets the exception just put back.
      // Fail-open HOLD if byMarket schema is missing. 4u+ not exempt.
      let hardAgPolicyCreate = null;
      if (createV121Eligible) {
        hardAgPolicyCreate = applyHardAgMuteOverlay({
          units: peakUnitsApplied,
          marketType,
          sport,
          side,
          walletDetails,
          walletProfiles,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = hardAgPolicyCreate.units;
      }

      // S/T HARD+ FOR require — after HARD+ AG, before operator kill.
      // Spreads/totals with no HARD wallet on our side → 0u.
      // ML exempt. Fail-open HOLD if byMarket schema is missing. 4u+ not exempt.
      let hardStForPolicyCreate = null;
      if (createV121Eligible) {
        hardStForPolicyCreate = applyHardStForRequireOverlay({
          units: peakUnitsApplied,
          marketType,
          sport,
          side,
          walletDetails,
          walletProfiles,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = hardStForPolicyCreate.units;
      }

      // GOLD-stack size cap — after S/T HARD+ FOR, before operator kill.
      // Off-stack >4u → 4u. Stack keeps fat. Fail-open HOLD if we
      // cannot judge HARD+ / proven share. Manual create has no stake yet.
      let goldStackCapPolicyCreate = null;
      if (createV121Eligible) {
        goldStackCapPolicyCreate = applyGoldStackSizeCapOverlay({
          units: peakUnitsApplied,
          marketType,
          sport,
          side,
          walletDetails,
          walletProfiles,
          pickDate: TARGET_DATE,
        });
        peakUnitsApplied = goldStackCapPolicyCreate.units;
      }

      // HARD+ margin floor — after GOLD cap, before operator kill.
      // Unique HARD margin (FOR−AG) ≥ +1 and ≥1 HARD FOR at ≥1.0× → 2u.
      // Fills MONITORING 0u and listed leftover / steam-tail / market-skill
      // holes so v12 can ship size. Fail-open HOLD if schema is missing.
      let hardUnoppFloorPolicyCreate = null;
      if (createV121Eligible && scoreV12 > 0) {
        const lastMuteFloorCreate = stackLastMute({
          marketSkillPolicy: marketSkillPolicyCreate,
          stFatPolicy: stFatPolicyCreate,
          boardSharePolicy: boardSharePolicyCreate,
          unitTierPolicy: unitTierPolicyCreate,
          favJuicePolicy: favJuicePolicyCreate,
          steamTailPolicy: steamTailPolicyCreate,
          evDriftPolicy: evDriftPolicyCreate,
          topCrowdedPolicy: topCrowdedPolicyCreate,
          noConfirmedPolicy: noConfirmedPolicyCreate,
          maxSrSub4Policy: maxSrSub4PolicyCreate,
          flinchFailOpenPolicy: flinchFailOpenPolicyCreate,
          foolsGoldPolicy: foolsGoldPolicyCreate,
          qConvPolicy: qConvPolicyCreate,
          tapePolicy: clvPolicyCreate,
        });
        hardUnoppFloorPolicyCreate = applyHardUnoppFloorOverlay({
          units: peakUnitsApplied,
          mutedBy: lastMuteFloorCreate.mutedBy,
          unitsPreMute: lastMuteFloorCreate.unitsPre,
          marketType,
          sport,
          side,
          walletDetails,
          walletProfiles,
          pickDate: TARGET_DATE,
        });
        if (hardUnoppFloorPolicyCreate.action === 'FLOOR') {
          peakUnitsApplied = hardUnoppFloorPolicyCreate.units;
          if (Number.isFinite(Number(odds))) {
            peakUnitsApplied = Math.round(oddsCap(peakUnitsApplied, odds) * 100) / 100;
          }
          if (hcStakeTierCreate === 'MONITORING') {
            hcStakeTierCreate = HARD_UNOPP_STAKE_TIER;
          }
        }
      }

      // Form × tier layer — last policy before operator kill. Performing
      // FOR wallet (PROVEN / ESTABLISHED / RISING on the sport book) read
      // through its own trailing form: OUT → 0u; IN-form performing AG → 0u;
      // IN + pressing + 0 performing AG → max(u, 4) capped 5; same cell at
      // 0u from board-share / st-fat / ev-drift-edge → 3u. Fail-open HOLD.
      let formTierPolicyCreate = null;
      if (createV121Eligible) {
        const lastMuteFormCreate = stackLastMute({
          marketSkillPolicy: marketSkillPolicyCreate,
          stFatPolicy: stFatPolicyCreate,
          boardSharePolicy: boardSharePolicyCreate,
          unitTierPolicy: unitTierPolicyCreate,
          favJuicePolicy: favJuicePolicyCreate,
          steamTailPolicy: steamTailPolicyCreate,
          evDriftPolicy: evDriftPolicyCreate,
          topCrowdedPolicy: topCrowdedPolicyCreate,
          noConfirmedPolicy: noConfirmedPolicyCreate,
          maxSrSub4Policy: maxSrSub4PolicyCreate,
          flinchFailOpenPolicy: flinchFailOpenPolicyCreate,
          foolsGoldPolicy: foolsGoldPolicyCreate,
          qConvPolicy: qConvPolicyCreate,
          tapePolicy: clvPolicyCreate,
        });
        // A HARD+ AG / S/T HARD+ FOR mute after the stack is not one of the
        // three rescue-able mutes — pass it so the rescue path sees it and holds.
        const lateMuteCreate = hardStForPolicyCreate?.mutedBy
          || hardAgPolicyCreate?.mutedBy
          || null;
        formTierPolicyCreate = applyFormTierOverlay({
          units: peakUnitsApplied,
          mutedBy: lateMuteCreate || lastMuteFormCreate.mutedBy,
          unitsPreMute: lastMuteFormCreate.unitsPre,
          marketType,
          sport,
          side,
          walletDetails,
          walletProfiles,
          pickDate: TARGET_DATE,
        });
        if (formTierPolicyCreate.action === 'MUTE') {
          peakUnitsApplied = 0;
        } else if (formTierPolicyCreate.action === 'BOOST' || formTierPolicyCreate.action === 'RESCUE') {
          peakUnitsApplied = formTierPolicyCreate.units;
          if (Number.isFinite(Number(odds))) {
            peakUnitsApplied = Math.round(oddsCap(peakUnitsApplied, odds) * 100) / 100;
          }
        }
      }
      // ─── PRESS LADDER on create (mirrors reconcile) ───────────────────
      let pressEvalCreate = null;
      let pressAppliedCreate = false;
      if (isPressStampLive(TARGET_DATE) && Array.isArray(walletDetails) && walletDetails.length > 0) {
        if (!liveTapeCreate) {
          const tapeCtxPress = pinnTapeFromMeta(
            gameMeta, { sport, gameKey }, marketType, side, { peak: { line } }, { meta },
          );
          liveTapeCreate = captureTicketTape({
            pinnGame: tapeCtxPress.pinnGame,
            marketType: tapeCtxPress.marketType,
            sideNorm: tapeCtxPress.sideNorm,
            line: tapeCtxPress.ticketLine,
            offerOdds: odds ?? null,
            commenceMs: tapeCtxPress.commenceMs,
            nowMs: now,
          });
        }
        // TRUST-G yields the market to PRESS-M (see reconcile): a sibling with
        // the mirror shape and no V12 score keeps this side at 0u.
        const trustMirrorYieldCreate = isTrustLive(TARGET_DATE) && marketType === 'ML' && peakUnitsApplied > 0
          && isPressMirrorLive(TARGET_DATE) && Number.isFinite(scoreV12) && scoreV12 > 0
          && pressMirrorSiblings({
            wd: walletDetails, side, sport, mkt: marketType, walletProfiles, walletPriorStatsFn, sideDocs: null,
          }).some((s) => s.shape && !(Number.isFinite(s.scoreV12) && s.scoreV12 > 0));
        pressEvalCreate = evaluatePressLadder({
          walletDetails,
          side,
          sport,
          marketType,
          walletProfiles,
          sideOdds: odds ?? null,
          steamOn: isSteamOn(steamInputsForOverlay(liveTapeCreate, null)),
          pickDate: TARGET_DATE,
          // Legacy chain's stake before the ladder overrides — TRUST-G input.
          legacyUnits: trustMirrorYieldCreate ? 0 : peakUnitsApplied,
          steam: ladderSteam(liveTapeCreate, null),
        });
      }
      if (isPressLadderLive(TARGET_DATE)) {
        // TRUST: a TRUST rung ships through the AGS quality gate (no V12 score).
        // isTrustMRule misses TRUST-T (`trust_t` / `trust_m_floor`).
        const trustForceCreate = isTrustAgsBypass(pressEvalCreate);
        const pressScoreOkCreate = (scoreV12 != null && Number.isFinite(scoreV12) && scoreV12 > 0) || trustForceCreate;
        const pressUnitsCreate = pressScoreOkCreate && pressEvalCreate && pressEvalCreate.units > 0
          ? pressEvalCreate.units
          : (pressMirrorForceCreate ? PRESS_M_UNITS : 0);
        peakUnitsApplied = pressUnitsCreate > 0 && Number.isFinite(Number(odds))
          ? Math.round(oddsCap(pressUnitsCreate, odds) * 100) / 100
          : pressUnitsCreate;
        if (!atpMayStake(sport, marketType, pressEvalCreate)) peakUnitsApplied = 0;
        if (pressScoreOkCreate) {
          hcStakeTierCreate = peakUnitsApplied > 0 ? pressEvalCreate.rung : 'MONITORING';
        } else if (pressMirrorForceCreate) {
          hcStakeTierCreate = peakUnitsApplied > 0 ? PRESS_M_STAKE_TIER : 'MONITORING';
        }
        pressAppliedCreate = true;
      }
      // Last publish mute — press / TRUST / PRESS-M cannot lock a
      // long favorite. Keeps an earlier MUTE stamp when already 0u.
      if (pressAppliedCreate && peakUnitsApplied > 0) {
        const favJuiceLastCreate = applyFavJuiceLastPublish({
          units: peakUnitsApplied,
          odds: stakeOdds,
          pickDate: TARGET_DATE,
          priorPolicy: favJuicePolicyCreate,
        });
        peakUnitsApplied = favJuiceLastCreate.units;
        if (favJuiceLastCreate.muted) {
          favJuicePolicyCreate = favJuiceLastCreate.policy;
          hcStakeTierCreate = 'MONITORING';
        }
      }
      // Last size clamp — two cells the live card lost at 2u and up.
      // Runs on the units that would ship (post odds cap, post fav-juice).
      let pressEdgeNetPolicyCreate = null;
      if (pressAppliedCreate) {
        pressEdgeNetPolicyCreate = applyPressEdgeNetClamp({
          units: peakUnitsApplied,
          pressEdge: pressEvalCreate?.edge ?? null,
          netMeanPrior: netCreate?.netMeanPrior ?? null,
          pickDate: TARGET_DATE,
          sport,
        });
        if (pressEdgeNetPolicyCreate.action === 'MUTE') {
          peakUnitsApplied = 0;
          hcStakeTierCreate = 'MONITORING';
        }
      }
      // Moneyline door × steam. Dated inside the policy so October tickets
      // keep the units they shipped. Create usually has no tape yet, so
      // this holds; the next reconcile has a first row and applies it.
      // A never-cut stays when the other side has no season tier 5.
      const t5LeadCreate = t5LeadForSide({
        walletDetails, side, sport, asOf: TARGET_DATE,
      });
      const oppHasT5Create = t5OppHasT5(t5LeadCreate);
      let mlDoorPolicyCreate = null;
      const unitsBeforeDoor = peakUnitsApplied;
      const tierBeforeDoor = hcStakeTierCreate;
      if (pressAppliedCreate) {
        mlDoorPolicyCreate = applyMlDoorSteamPolicy({
          units: peakUnitsApplied,
          opponentUnits: unitsAgainst(side),
          sport,
          marketType,
          odds: odds ?? null,
          pickDate: TARGET_DATE,
          door2For: pressEvalCreate?.door2For,
          door2Ag: pressEvalCreate?.door2Ag,
          door2Known: !!pressEvalCreate && !ML_DOOR_UNCOUNTED_REASONS.has(pressEvalCreate.reason),
          tapeLog: null,
          liveSnap: liveTapeCreate,
          oppHasT5: oppHasT5Create,
          pressGateMuted: peakUnitsApplied === 0
            && !favJuicePolicyCreate?.mutedBy
            && pressEdgeNetPolicyCreate?.action !== 'MUTE'
            && pressEvalCreate?.pressFlat !== true
            && scoreV12 != null && Number.isFinite(scoreV12) && scoreV12 > 0
            && !(pressEvalCreate?.floorFade?.status === 'VETO' && isFadeFLive(TARGET_DATE)),
        });
        peakUnitsApplied = mlDoorPolicyCreate.units;
        if (mlDoorKind(mlDoorPolicyCreate.action) === 'cut') hcStakeTierCreate = 'MONITORING';
        if (mlDoorKind(mlDoorPolicyCreate.action) === 'rescue') hcStakeTierCreate = ML_DOOR_STAKE_TIER;
      }
      let top3PolicyCreate = null;
      let gapPolicyCreate = null;
      let t5EdgeBandCreate = null;
      let movedAgainstCreate = null;
      let steamBookCreate = null;
      let ogEdgeStakeCreate = null;
      let mlMiniCreate = null;
      let spreadSteamCreate = null;
      let totalMiniCreate = null;
      let mlPressCreate = null;
      let v13MlCreate = null;
      let trustedSpreadCreate = null;
      let trustedTotalCreate = null;
      let unitsBeforeGap = peakUnitsApplied;
      let tierBeforeGap = hcStakeTierCreate;
      if (!isOperatorKilled({ _id: docId }, side, null)) {
        const unitsBeforeTop3 = peakUnitsApplied;
        const tierBeforeTop3 = hcStakeTierCreate;
        if (isTop3PickLive(TARGET_DATE)) {
          top3PolicyCreate = applyTop3PickRung({
            units: peakUnitsApplied,
            odds: stakeOdds,
            sport,
            market: marketType,
            side,
            pickDate: TARGET_DATE,
            positions,
            opponentUnits: unitsAgainst(side),
          });
          top3PolicyCreate.unitsBefore = unitsBeforeTop3;
          top3PolicyCreate.tierBefore = tierBeforeTop3;
          if (top3PolicyCreate.action === 'floor' || top3PolicyCreate.action === 'rescue') {
            peakUnitsApplied = top3PolicyCreate.units;
            hcStakeTierCreate = TOP3_PICK_STAKE_TIER;
          }
        }
        unitsBeforeGap = peakUnitsApplied;
        tierBeforeGap = hcStakeTierCreate;
        gapPolicyCreate = applyGapLeadRescue({
          units: peakUnitsApplied,
          odds: stakeOdds,
          sport,
          market: marketType,
          side,
          pickDate: TARGET_DATE,
          positions,
          opponentUnits: unitsAgainst(side),
          pressEdge: pressEvalCreate?.edge ?? null,
          confirmedWallets: gapConfirmedWallets(positions, walletProfiles, sport),
        });
        gapPolicyCreate.unitsBefore = unitsBeforeGap;
        gapPolicyCreate.tierBefore = tierBeforeGap;
        if (gapPolicyCreate.action === 'rescue' || gapPolicyCreate.action === 'boost') {
          peakUnitsApplied = gapPolicyCreate.units;
          hcStakeTierCreate = GAP_LEAD_STAKE_TIER;
        }
      }
      // Edge under 5. After the gap rung. From Nov 6 a locked play comes
      // off only when the blended edge is under 5 and steam is off.
      // From Nov 16 the mute passes and the later stake rules size it.
      let edgeUnder5Create = null;
      if (pressAppliedCreate && !isOperatorKilled({ _id: docId }, side, null)) {
        edgeUnder5Create = applyEdgeUnder5Mute({
          units: peakUnitsApplied,
          pressEdge: pressEvalCreate?.edge ?? null,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          odds: odds ?? null,
          gapFires: gapPolicyCreate?.fires === true,
          steamOn: pressEvalCreate?.steamOn === true,
          oppHasT5: oppHasT5Create,
          blendEdge: blendEdgeForSide({
            walletDetails,
            side,
            sport,
            market: marketType,
            walletProfiles,
            odds: odds ?? null,
          }),
        });
        if (edgeUnder5Create.action === 'MUTE') {
          peakUnitsApplied = 0;
          hcStakeTierCreate = 'MONITORING';
        }
      }
      if (isOperatorKilled({ _id: docId }, side, null)) {
        peakUnitsApplied = 0;
      }
      // Opening-week hold. The side is still created so it grades.
      if (cbbV12StakeMuted(sport, TARGET_DATE)) {
        peakUnitsApplied = 0;
        hcStakeTierCreate = 'MONITORING';
      }
      // Season tier-5 seats. After press-edge and the top-3 rung. The
      // stake stays where the card put it, then the seat floor/ceiling.
      // A 6/14-day margin with winner-align edge ≥ 11 adds 1u after the
      // band; the ceiling does not eat it. Odds cap runs after the add.
      // A press-edge zero comes back at 1u on a 6/14-day lead or when
      // neither side has a tier 5. Gold is empty-other-side 14-day, staked.
      let t5PolicyCreate = null;
      {
        let edgeWould = false;
        if (pressEdgeNetPolicyCreate?.action === 'MUTE') {
          const would = applyEdgeUnder5Mute({
            units: pressEdgeNetPolicyCreate.unitsPrePolicy,
            pressEdge: pressEvalCreate?.edge ?? null,
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            odds: odds ?? null,
            gapFires: gapPolicyCreate?.fires === true,
            steamOn: pressEvalCreate?.steamOn === true,
            oppHasT5: oppHasT5Create,
            blendEdge: blendEdgeForSide({
              walletDetails,
              side,
              sport,
              market: marketType,
              walletProfiles,
              odds: odds ?? null,
            }),
          });
          edgeWould = would.action === 'MUTE';
        }
        const operatorCreate = isOperatorKilled({ _id: docId }, side, null);
        t5PolicyCreate = applyT5Lead({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          odds: odds ?? null,
          walletDetails,
          sport,
          side,
          market: marketType,
          steamOn: t5StSteamOn(liveTapeCreate),
          pressEdge: pressEvalCreate?.edge ?? null,
          manual: false,
          pressEdgeMuted: pressEdgeNetPolicyCreate?.action === 'MUTE',
          fromRescue: mlDoorKind(mlDoorPolicyCreate?.action) === 'rescue'
            || top3PolicyCreate?.action === 'rescue'
            || gapPolicyCreate?.action === 'rescue',
          blocked: operatorCreate
            || cbbV12StakeMuted(sport, TARGET_DATE)
            || !!favJuicePolicyCreate?.mutedBy
            || edgeUnder5Create?.action === 'MUTE'
            || edgeWould
            || mlDoorKind(mlDoorPolicyCreate?.action) === 'cut',
          winnerAlignEdge: waCreateEdge?.edge ?? null,
        });
        if (t5PolicyCreate.action !== 'EXEMPT') {
          peakUnitsApplied = t5PolicyCreate.units;
          if (peakUnitsApplied > 0 && Number.isFinite(Number(odds))) {
            peakUnitsApplied = Math.round(oddsCap(peakUnitsApplied, odds) * 100) / 100;
          }
          if (t5PolicyCreate.action === 'RESCUE' && peakUnitsApplied > 0 && t5PolicyCreate.tier) {
            hcStakeTierCreate = t5PolicyCreate.tier;
          }
          if (t5PolicyCreate.action === 'MUTE') {
            hcStakeTierCreate = 'MONITORING';
          }
        }
      }
      // Press-edge under-5 cap. After the seat, the 1-unit rescue, and
      // the odds cap. Under 5 stops at 1, except two moneylines at 2:
      // a 14-day lead with nobody tier 5 against, and a fresh tier 5.
      // 5+ and a missing edge stay.
      let pressUnder5CapCreate = null;
      if (!isOperatorKilled({ _id: docId }, side, null)
          && !cbbV12StakeMuted(sport, TARGET_DATE)) {
        pressUnder5CapCreate = applyPressUnder5Cap({
          units: peakUnitsApplied,
          pressEdge: pressEvalCreate?.edge ?? null,
          pickDate: TARGET_DATE,
          market: marketType,
          seatId: t5PolicyCreate?.seat?.id ?? null,
          for14: t5PolicyCreate?.lead?.for14 ?? 0,
          against: t5PolicyCreate?.lead?.a ?? 0,
          ledger: t5PolicyCreate?.lead?.ledger === true,
        });
        if (pressUnder5CapCreate.action !== 'EXEMPT') {
          peakUnitsApplied = pressUnder5CapCreate.units;
        }
      }
      // Favorite juice again, after every rung that can put units back.
      // Top 3, the gap, the door, and the under-5 cap all sit past the
      // first mute. A price juicier than -425 ends at 0 on every sport.
      if (peakUnitsApplied > 0 && !isOperatorKilled({ _id: docId }, side, null)) {
        const favJuiceAfterCreate = applyFavJuiceLastPublish({
          units: peakUnitsApplied,
          odds: stakeOdds,
          pickDate: TARGET_DATE,
          priorPolicy: favJuicePolicyCreate,
        });
        if (favJuiceAfterCreate.muted) {
          peakUnitsApplied = 0;
          favJuicePolicyCreate = favJuiceAfterCreate.policy;
          hcStakeTierCreate = 'MONITORING';
        }
      }
      // Tier-5 market-edge rescue. The under-5 cap and the juice have
      // already run, so a 3u stays 3u and a price juicier than -425 stays 0.
      t5EdgeBandCreate = applyT5EdgeBandRescue({
        units: peakUnitsApplied,
        pickDate: TARGET_DATE,
        sport,
        market: marketType,
        odds: stakeOdds,
        opponentUnits: unitsAgainst(side),
        t4: { for: trustMarginRead(pressEvalCreate?.trust?.mktFor, pressEvalCreate?.trust?.mktAg).tFor },
        label: t5EdgeBandLabel({
          units: peakUnitsApplied,
          killed: isOperatorKilled({ _id: docId }, side, null),
          cbb: cbbV12StakeMuted(sport, TARGET_DATE),
          pressApplied: pressAppliedCreate,
          favJuice: !!favJuicePolicyCreate?.mutedBy,
          edgeUnder5: edgeUnder5Create?.action === 'MUTE',
          t5Mute: !!t5PolicyCreate?.mutedBy,
          doorCut: mlDoorKind(mlDoorPolicyCreate?.action) === 'cut',
          hole: pressEdgeNetPolicyCreate?.clause === 'hole',
          pressEdgeNet: !!pressEdgeNetPolicyCreate?.mutedBy,
          quality: pressAppliedCreate && !(Number(scoreV12) > 0),
          market: marketType,
        }),
      });
      if (t5EdgeBandCreate.action === 'RESCUE') {
        peakUnitsApplied = t5EdgeBandCreate.units;
        hcStakeTierCreate = T5_EDGE_BAND_STAKE_TIER;
        console.log(`  T5-EDGE-BAND: ${docId} ${side} ${t5EdgeBandCreate.label} edge=${t5EdgeBandCreate.edge} → 3u`);
      }
      // Price moved against and the wallet edge is under 3.5. After every
      // rung that can put units back, including the 3u rescue. Manual stake
      // does not exist on a new doc. Operator kill and the T-15 freeze win.
      {
        const tapeMoved = pinnTapeFromMeta(
          gameMeta, { sport, gameKey }, marketType, side, { peak: { line } }, { meta },
        );
        movedAgainstCreate = movedAgainstOnSide({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          odds: stakeOdds,
          walletDetails,
          side,
          profiles: walletProfiles,
          killed: isOperatorKilled({ _id: docId }, side, null),
          pinnGame: tapeMoved.pinnGame,
          line: tapeMoved.ticketLine,
          commenceMs: tapeMoved.commenceMs,
          polySteam: tapeMoved.polySteam,
          nowMs: now,
        });
        if (movedAgainstCreate.action === 'MUTE') {
          peakUnitsApplied = 0;
          hcStakeTierCreate = 'MONITORING';
          console.log(
            `  MOVED-AGAINST: ${docId} ${side} M=${movedAgainstCreate.m}`
            + ` edge=${movedAgainstCreate.edge ?? '∅'} → 0u`,
          );
        }
        steamBookCreate = steamBookOnSide({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          odds: stakeOdds,
          side,
          pressEdge: pressEvalCreate?.edge,
          mktFor: pressEvalCreate?.trust?.mktFor,
          mktAg: pressEvalCreate?.trust?.mktAg,
          ceiling: t5PolicyCreate?.seat?.ceiling,
          killed: isOperatorKilled({ _id: docId }, side, null),
          hold: pressEvalCreate?.rung === TRUST_G_STAKE_TIER,
          pinnGame: tapeMoved.pinnGame,
          line: tapeMoved.ticketLine,
          commenceMs: tapeMoved.commenceMs,
          polySteam: tapeMoved.polySteam,
          nowMs: now,
        });
        if (steamBookCreate.mute.action === 'MUTE') {
          peakUnitsApplied = 0;
          hcStakeTierCreate = 'MONITORING';
          console.log(
            `  SHORT-MOVE: ${docId} ${side} M=${steamBookCreate.mute.m}`
            + ` edge=${steamBookCreate.mute.edge} → 0u`,
          );
        } else if (steamBookCreate.resize.action === 'BOOST') {
          peakUnitsApplied = steamBookCreate.units;
          console.log(
            `  STEAM-10: ${docId} ${side} M=${steamBookCreate.resize.m}`
            + ` ${steamBookCreate.resize.unitsPrePolicy}u → ${steamBookCreate.units}u`,
          );
        } else if (steamBookCreate.mid.action === 'ADD' || steamBookCreate.mid.action === 'CUT') {
          peakUnitsApplied = steamBookCreate.units;
          if (!(peakUnitsApplied > 0)) hcStakeTierCreate = 'MONITORING';
          const verb = steamBookCreate.mid.action === 'ADD' ? '+1u' : '−1u';
          console.log(
            `  MID-BAND: ${docId} ${side} M=${steamBookCreate.mid.m}`
            + ` edge=${steamBookCreate.mid.edge} ${steamBookCreate.mid.unitsPrePolicy}u ${verb}`
            + ` → ${steamBookCreate.units}u`,
          );
        }
      }

      // Summer EDGE last among size overlays. Juice still zeros a price
      // juicier than -425. A 10+ stake over 1 and under 3 doubles. A 1u
      // stake at 10+ goes to 0. 5 up to 10 keeps the ladder stake and
      // caps it at 2.5. Under 5, a stake under 3 goes to 0, except a
      // moneyline whose price has shortened. The odds cap is inside
      // the double. Every sport, from 2026-11-15.
      if (!isOperatorKilled({ _id: docId }, side, null)) {
        ogEdgeStakeCreate = applyOgEdgeStake({
          units: peakUnitsApplied,
          edge: waCreateEdge?.edge ?? null,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          move: steamBookCreate?.mute?.m ?? null,
          odds: odds ?? null,
          hold: pressEvalCreate?.rung === TRUST_G_STAKE_TIER,
        });
        if (ogEdgeStakeCreate.action === 'MUTE'
            || ogEdgeStakeCreate.action === 'DOUBLE'
            || ogEdgeStakeCreate.action === 'CAP'
            || ogEdgeStakeCreate.action === 'RESCUE') {
          peakUnitsApplied = ogEdgeStakeCreate.units;
          if (!(peakUnitsApplied > 0)) hcStakeTierCreate = 'MONITORING';
          const verb = ogEdgeStakeCreate.action === 'MUTE' ? 'mute'
            : ogEdgeStakeCreate.action === 'CAP' ? 'cap'
              : ogEdgeStakeCreate.action === 'RESCUE' ? 'rescue' : 'double';
          console.log(
            `  OG-EDGE: ${docId} ${side} edge=${ogEdgeStakeCreate.edge}`
            + ` ${ogEdgeStakeCreate.unitsPre}u ${verb} → ${ogEdgeStakeCreate.units}u`,
          );
        }
      }

      // Moneyline mini. After every other size. An 8+ mini at 0.75× up
      // to 1.5× with nobody against is 3u, or 4u when the line has
      // shortened. Somebody against is 2u on a shorten and 0 otherwise.
      // Manual stake and an operator kill stay. The T-15 freeze already
      // returned. A graded ticket is not on this path.
      if (!isOperatorKilled({ _id: docId }, side, null)) {
        mlMiniCreate = applyMlMiniRung({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          side,
          positions,
          steam: steamBookCreate?.mute?.m ?? null,
        });
        if (mlMiniCreate.action === 'STAKE' || mlMiniCreate.action === 'MUTE') {
          peakUnitsApplied = mlMiniCreate.units;
          if (mlMiniCreate.action === 'STAKE' && peakUnitsApplied > 0) {
            hcStakeTierCreate = ML_MINI_STAKE_TIER;
          }
          if (!(peakUnitsApplied > 0)) hcStakeTierCreate = 'MONITORING';
          console.log(
            `  ML-MINI: ${docId} ${side} skill=${mlMiniCreate.skill == null ? '—' : Number(mlMiniCreate.skill).toFixed(1)}`
            + ` against=${mlMiniCreate.against} steam=${mlMiniCreate.steam ?? '—'}`
            + ` ${mlMiniCreate.unitsPre}u → ${mlMiniCreate.units}u`,
          );
        }
      }

      // Spread steam. After the moneyline mini. Skill of 8 or more on
      // this side of the number, at this size of the number, and a
      // shorten of 4.5 or more: the side is 3u. Both shorten rungs are
      // 3u. A smaller move stays on the stake that arrived. Manual stake
      // and an operator kill stay. The T-15 freeze already returned.
      if (!isOperatorKilled({ _id: docId }, side, null)) {
        spreadSteamCreate = applySpreadSteamRung({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          side,
          positions,
          steam: steamBookCreate?.mute?.m ?? null,
        });
        if (spreadSteamCreate.action === 'STAKE') {
          peakUnitsApplied = spreadSteamCreate.units;
          if (peakUnitsApplied > 0) hcStakeTierCreate = SPREAD_STEAM_STAKE_TIER;
          console.log(
            `  SPREAD-STEAM: ${docId} ${side} skill=${spreadSteamCreate.skill == null ? '—' : Number(spreadSteamCreate.skill).toFixed(1)}`
            + ` steam=${spreadSteamCreate.steam ?? '—'}`
            + ` ${spreadSteamCreate.unitsPre}u → ${spreadSteamCreate.units}u`,
          );
        }
      }

      // Total mini. After the spread rung. A mini at 0.75× up to 1.5×
      // with skill of 8 or more on this side of the number, a press edge
      // of 5 or more, and a shorten under 4.5: the side is 3u. A tenth of 4.5 or more, a line
      // moving against, and a press edge under 5 stay. Manual stake and
      // an operator kill stay. The T-15 freeze already returned.
      if (!isOperatorKilled({ _id: docId }, side, null)) {
        totalMiniCreate = applyTotalMiniRung({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          side,
          positions,
          press: pressEvalCreate?.edge ?? null,
          steam: steamBookCreate?.mute?.m ?? null,
        });
        if (totalMiniCreate.action === 'STAKE') {
          peakUnitsApplied = totalMiniCreate.units;
          if (peakUnitsApplied > 0) hcStakeTierCreate = TOTAL_MINI_STAKE_TIER;
          console.log(
            `  TOTAL-MINI: ${docId} ${side} skill=${totalMiniCreate.skill == null ? '—' : Number(totalMiniCreate.skill).toFixed(1)}`
            + ` press=${totalMiniCreate.press ?? '—'} steam=${totalMiniCreate.steam ?? '—'}`
            + ` ${totalMiniCreate.unitsPre}u → ${totalMiniCreate.units}u`,
          );
        }
      }

      // Moneyline press. After the total mini. From 2026-11-17 a wallet
      // already 8 points over the price in that exact band is 4u when the
      // summer edge is 5 or more, and 4u under 5 only when the line has
      // shortened. A flat or missing shorten under 5 is 0. A missing edge
      // stays. A price juicier than −425 stays. Manual stake and an
      // operator kill stay. The T-15 freeze already returned.
      if (!isOperatorKilled({ _id: docId }, side, null)) {
        mlPressCreate = applyMlPressRung({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          side,
          positions,
          odds: stakeOdds ?? odds ?? null,
          steam: steamBookCreate?.mute?.m ?? null,
          edge: waCreateEdge?.edge ?? null,
        });
        if (mlPressCreate.action === 'STAKE' || mlPressCreate.action === 'MUTE') {
          peakUnitsApplied = mlPressCreate.units;
          if (mlPressCreate.action === 'STAKE' && peakUnitsApplied > 0) {
            hcStakeTierCreate = ML_PRESS_STAKE_TIER;
          }
          if (!(peakUnitsApplied > 0)) hcStakeTierCreate = 'MONITORING';
          console.log(
            `  ML-PRESS: ${docId} ${side} ${mlPressCreate.zone} full=${mlPressCreate.full}`
            + ` edge=${mlPressCreate.edge ?? '—'} steam=${mlPressCreate.steam ?? '—'}`
            + ` ${mlPressCreate.unitsPre}u → ${mlPressCreate.units}u`,
          );
        }
      }

      // v13 moneyline. After the press. A market-qualified wallet, nobody
      // qualified against. Edge under 0 is 2 at −150 or shorter, and a
      // longer price stays. Edge 0 up to 10: steam against is 0, flat
      // through a shorten under 4.5 is 4 at −110 or shorter and 2 at +110,
      // pick'em included, 4.5 up to 10 is 0.75, and 10 or more is 4. Edge
      // 10 or more: steam against is 0, then 3 at −150 or shorter and 1.5
      // longer than that. A missing edge, a missing steam on an edge of 0
      // or more, and a price juicier than −425 stay. The price is the
      // book. The dog cap still rules a sized bet: longer than +200 is 0.
      // Manual stake and an operator kill stay. The T-15 freeze
      // already returned. Always evaluate every ML side so the stamp is current.
      // From 2026-11-23 those sizes are retired and the ladder in
      // v13MlPath.js is the size: 4 / 3 / 2.5 / 2 / 1 in every sport, 0 on
      // an edge under 0 or steam against.
      // The half rule, the steam sizes, and the 2 on an edge under 0 are gone.
      // From 2026-11-24 the wallet gate has a second way in, the spread
      // door: a level moneyline count and the trusted spread count ahead
      // by 1 or more on this team, read from the game's spread positions.
      // Spread agreement, the same date: a ladder stake on a moneyline
      // count that is ahead takes 1u more when the spread count is ahead
      // on the team. The spread count ahead by 2 or more with the
      // moneyline count not behind is the wide door: the price size (2 at
      // −110 to −199, 1 elsewhere) on an edge under 0 or no edge number,
      // and on every side the door opened.
      if (marketType === 'ML') {
        const killedCreate = isOperatorKilled({ _id: docId }, side, null);
        v13MlCreate = applyV13MlPath({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          side,
          positions,
          spreadPositions: gameMarketPositions(sport, gameKey, 'SPREAD'),
          odds: stakeOdds ?? odds ?? null,
          steam: steamBookCreate?.mute?.m ?? null,
          edge: waCreateEdge?.edge ?? null,
          killed: killedCreate,
          opened: v13WideOpened,
        });
        if (!killedCreate && (v13MlCreate.action === 'STAKE' || v13MlCreate.action === 'MUTE')) {
          peakUnitsApplied = v13MlCreate.units;
          if (v13MlCreate.action === 'STAKE' && peakUnitsApplied > 0) {
            hcStakeTierCreate = V13_ML_STAKE_TIER;
          }
          if (!(peakUnitsApplied > 0)) hcStakeTierCreate = 'MONITORING';
          console.log(
            `  V13-ML: ${docId} ${side} ${v13MlCreate.action}/${v13MlCreate.reason}`
            + ` zone=${v13MlCreate.zone ?? '—'}`
            + ` edge=${v13MlCreate.edge ?? '—'} steam=${v13MlCreate.steam ?? '—'}`
            + ` against=${v13MlCreate.against}`
            + ` list=${v13MlCreate.list} margin=${v13MlCreate.margin}${v13MlCreate.half ? ' half' : ''}`
            + `${v13MlCreate.door ? ` door=${v13MlCreate.door}` : ''}`
            + `${v13MlCreate.spreadMargin == null ? '' : ` spreadMargin=${v13MlCreate.spreadMargin}`}`
            + `${v13MlCreate.bump > 0 ? ` bump=+${v13MlCreate.bump}u` : ''}${v13WideOpened ? ' opened' : ''}`
            + ` ${v13MlCreate.unitsPre}u → ${v13MlCreate.units}u`,
          );
        }
      }

      // Trusted spread path. Last on a spread, every sport from
      // 2026-11-23. It owns the stake: the trusted count ahead by 1 or
      // more and the wallets' spread records ahead by 2 or more is 3u or
      // 1u by its ladder, and every other side is 0, whatever the rungs
      // before it wrote. A morning with no list is 0. The v12 score is
      // not read. An operator kill stays. The T-15 freeze already
      // returned. Always evaluated so the stamp is current.
      // From 2026-11-24 a ladder stake takes 1u more when the trusted
      // moneyline wallets are ahead on the same team, read from the
      // game's moneyline positions.
      if (marketType === 'SPREAD') {
        const killedCreate = isOperatorKilled({ _id: docId }, side, null);
        trustedSpreadCreate = applyTrustedSpreadPath({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          side,
          positions,
          mlPositions: gameMarketPositions(sport, gameKey, 'ML'),
          odds: stakeOdds ?? odds ?? null,
          line,
          score: scoreV12,
          killed: killedCreate,
        });
        if (trustedSpreadCreate.action === 'STAKE' || trustedSpreadCreate.action === 'MUTE') {
          peakUnitsApplied = trustedSpreadCreate.units;
          hcStakeTierCreate = trustedSpreadCreate.action === 'STAKE' && peakUnitsApplied > 0
            ? TRUSTED_SPREAD_STAKE_TIER
            : 'MONITORING';
          console.log(
            `  LIST-SPREAD: ${docId} ${side} ${trustedSpreadCreate.action}/${trustedSpreadCreate.reason}`
            + ` margin=${trustedSpreadCreate.margin}`
            + ` records=${trustedSpreadCreate.recordLead == null ? '—' : trustedSpreadCreate.recordLead.toFixed(1)}`
            + `${trustedSpreadCreate.mlMargin == null ? '' : ` ml=${trustedSpreadCreate.mlMargin}${trustedSpreadCreate.bump > 0 ? ` bump=+${trustedSpreadCreate.bump}u` : ''}`}`
            + ` ${trustedSpreadCreate.unitsPre}u → ${trustedSpreadCreate.units}u`,
          );
        }
      }

      // Trusted total path. Last on a total, every sport from 2026-11-23.
      // It owns the stake. From TRUSTED_TOTAL_ONE_SIZE_FROM: list wallets
      // ahead by 1 or more and a first-sight steam read under 8% is 2u,
      // 3u with one totals star on the side, 4u with two (none against).
      // From TRUSTED_TOTAL_ALONE_FROM a side below the star rungs whose
      // list wallet is the only tracked wallet on it is 1u.
      // Before it: steam of 1% or more was 3u or 2u by the ladder. Every
      // other side is 0, whatever the rungs before it wrote. A morning
      // with no list is 0. The v12 score is not read. An operator kill
      // stays. The T-15 freeze already returned. Always evaluated so the
      // stamp is current.
      if (marketType === 'TOTAL') {
        const killedCreate = isOperatorKilled({ _id: docId }, side, null);
        trustedTotalCreate = applyTrustedTotalPath({
          units: peakUnitsApplied,
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          side,
          // Every line a wallet holds on the full game, far alts included.
          positions: totalLadderPositions(sport, gameKey, positions),
          odds: stakeOdds ?? odds ?? null,
          killed: killedCreate,
          manualAgainst: manualAgainstCreate,
        });
        if (trustedTotalCreate.action === 'STAKE' || trustedTotalCreate.action === 'MUTE') {
          peakUnitsApplied = trustedTotalCreate.units;
          hcStakeTierCreate = trustedTotalCreate.action === 'STAKE' && peakUnitsApplied > 0
            ? TRUSTED_TOTAL_STAKE_TIER
            : 'MONITORING';
          console.log(
            `  LIST-TOTAL: ${docId} ${side} ${trustedTotalCreate.action}/${trustedTotalCreate.reason}`
            + ` margin=${trustedTotalCreate.margin}`
            + ` steam=${trustedTotalCreate.steam == null ? '—' : trustedTotalCreate.steam.toFixed(1)}`
            + ` against=${trustedTotalCreate.walletsAgainst}`
            + ` records=${trustedTotalCreate.recordLead == null ? '—' : trustedTotalCreate.recordLead.toFixed(1)}`
            + ` ${trustedTotalCreate.unitsPre}u → ${trustedTotalCreate.units}u`,
          );
        }
      }

      // Determine team label for the side.
      //
      // For TOTAL picks: write the canonical "Over <line>" form ONLY when
      // line passes the per-sport plausibility check (real total, not a
      // Polymarket entryLine=1 placeholder). When line is null/garbage,
      // write the BARE 'Over'/'Under' label so LockedPickCard's defensive
      // renderer can synthesize the display from peak.line / closingLine
      // at render time. Burning "Over 1" into team here is a one-way
      // corruption — the renderer trusts non-bare values verbatim.
      let team;
      if (marketType === 'TOTAL') {
        const tot = side === 'over' ? 'Over' : 'Under';
        team = (line != null && isPlausibleLine(line, sport, 'TOTAL'))
          ? `${tot} ${line}`
          : tot;
      } else {
        team = side === 'draw' ? 'Draw' : side === 'home' ? meta.home : meta.away;
      }

      // Build the rich peak fields the dashboard render reads. Without
      // these the card showed "Pistons null / 0 · pinnacle / $null".
      //
      // CRITICAL: only write fields whose values we actually have. Firestore
      // setDoc({merge:true}) treats explicit null as "overwrite to null" —
      // only undefined is skipped. If the browser already wrote
      // peak.line=-3.5 / peak.odds=-105 and we then merge a payload with
      // peak.line=null, we wipe out the good data. Build the snapshot from
      // the always-present fields, then attach line/odds/pinnacleOdds only
      // when non-null so the existing values survive a race.
      const peakStats = buildPeakStatsFromPositions(positions, side, isProvenFn, sport);
      const fairLabel = fairBookLabel(meta.fairBook);
      const peakSnapshot = {
        team: team || side,
        // Capitalized fair-book label (Pinnacle / LowVig / …) — never blank.
        book: fairLabel,
        oddsSource: meta.fairBook || 'pinnacle',
        stars: peakStars,
        units: peakUnitsApplied,
        unitTier: unitTierLabel(peakUnitsApplied),
        sharpCount: peakStats.sharpCount,
        totalInvested: peakStats.totalInvested,
        consensusStrength: peakStats.consensusStrength,
        walletProfile: peakStats.walletProfile,
        // We don't have live EV / criteria pipelines server-side; default
        // these to neutral values so the dashboard's chip row renders
        // (greyed) instead of breaking on undefined. Browser-driven
        // updates (when totalInvested clears the floor) will overwrite
        // with the real numbers.
        evEdge: 0,
        criteriaMet: 0,
        criteria: {
          invested10kPlus: peakStats.totalInvested >= 10000,
          sharps3Plus: peakStats.sharpCount >= 3,
          lineMovingWith: false,
          pinnacleConfirms: false,
          plusEV: false,
          predMarketAligns: false,
        },
        regime: 'PREGAME',
        qualityProxy: 0,
        v8Scoring: { walletDetails, consensusSide: side },
        updatedAt: now,
      };
      if (odds != null) {
        peakSnapshot.odds = odds;
        peakSnapshot.oddsSource = Number.isFinite(ticketPolyPrice)
          ? 'poly_avgPrice'
          : (meta.fairBook || 'pinnacle');
        peakSnapshot.book = Number.isFinite(ticketPolyPrice) ? 'Polymarket' : fairLabel;
        peakSnapshot.instrumentVariant = instrumentVariant;
        if (Number.isFinite(ticketPolyPrice)) peakSnapshot.polyPrice = ticketPolyPrice;
      }
      if (Number.isFinite(tapeOdds) && tapeOdds !== 0) {
        peakSnapshot.pinnacleOdds = tapeOdds;
      } else if (odds != null) {
        peakSnapshot.pinnacleOdds = odds;
      }
      if (line != null) {
        peakSnapshot.line = line;
      }
      // v8_* stamps — required by the dashboard's passesV74DisplayGate
      // for the side to render. Without these, a freshly auto-created
      // side is invisible on the dashboard for ~8 minutes (until the
      // next reconcile pass stamps them). Mirrors the reconcileSide
      // canonical patch so create + reconcile produce identical state.
      const v8Stamps = {
        v8_walletConsensusVersion: WHITELIST_CONSENSUS_VERSION,
        v8_walletConsensusForW: live.forW,
        v8_walletConsensusAgW: live.agW,
        v8_walletConsensusDelta: live.delta,
        v8_walletConsensusQualityForT30: live.qualityForT30,
        v8_walletConsensusQualityAgT30: live.qualityAgT30,
        v8_walletConsensusQualityMargin: live.qualityMargin,
        v8_hcConfFor: live.hcConfFor,
        v8_hcConfAg: live.hcConfAg,
        v8_hcMargin: live.hcMargin,
        v8_hcDominant: live.hcDominant,
        v8_miniHcConfFor: live.miniHcConfFor,
        v8_miniHcConfAg: live.miniHcConfAg,
        v8_miniHcMargin: live.miniHcMargin,
        v8_lockTier: finalTier,
      };
      if (agsRes) {
        // v11 (informational only after v12 cutover; still recorded for
        // historical reports / drift tracking).
        v8Stamps.v8_ags = agsRes.ags;
        v8Stamps.v8_agsTierV11 = agsRes.tier;
        v8Stamps.v8_agsQuintile = agsRes.quintile;
        v8Stamps.v8_agsComponents = agsRes.components;
        v8Stamps.v8_agsProvenForCount = agsRes.provenForCount;
        v8Stamps.v8_agsProvenAgCount = agsRes.provenAgCount;
        v8Stamps.v8_agsCalibrationSource = agsRes.calibrationSource || 'firestore';
        v8Stamps.v8_agsEvaluatedAt = now;
        v8Stamps.v8_agsUnitsMult = agsUnitsMult;
        v8Stamps.v8_agsUnitsBase = (marketType === 'SPREAD' || marketType === 'TOTAL') ? BASE_UNITS_SPREAD_TOTAL : BASE_UNITS_ML;
        v8Stamps.v8_agsUnitsApplied = peakUnitsApplied; // mirrored on finalUnits for the grader
      }
      // v12 (AUTHORITATIVE — v8_agsTier and finalUnits are v12-derived).
      v8Stamps.v8_agsTier = finalTier; // v12 tier (overwrites legacy v11 tier slot)
      v8Stamps.v8_agsV12 = scoreV12;
      v8Stamps.v8_agsV12Tier = finalTier;
      v8Stamps.v8_agsV12Quintile = agsV12Res?.quintile ?? null;
      v8Stamps.v8_agsV12ForCount = agsV12Res?.forCount ?? null;
      v8Stamps.v8_agsV12AgCount = agsV12Res?.agCount ?? null;
      v8Stamps.v8_agsV12ForMean = agsV12Res?.forMean ?? null;
      v8Stamps.v8_agsV12AgMean = agsV12Res?.agMean ?? null;
      v8Stamps.v8_agsV12UnitsRaw = agsV12UnitsRaw; // ladder value pre-odds-cap
      v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;  // post-odds-cap, == finalUnits
      v8Stamps.v8_agsV12CalibrationSource = agsV12Res?.calibrationSource || 'fallback';
      v8Stamps.v8_agsV12EvaluatedAt = now;
      if (q1ForceBypassAgs) {
        v8Stamps.v8_confirmedQ1ForceCreate = true;
      }
      if (unoppForceBypassAgs) {
        v8Stamps.v8_confirmedUnoppForceCreate = true;
      }
      if (usedQ1MetaFallback) {
        v8Stamps.v8_q1MetaFallback = true;
      }
      // v12.1 — product stake tier from the HC margin (going-forward only).
      if (createV121Eligible) {
        v8Stamps.v8_hcStakeTier = hcStakeTierCreate;
        if (hcStakeTierCreate === 'CONFIRMED-Q1') {
          v8Stamps.v8_confirmedQ1Promote = true;
        }
        if (hcStakeTierCreate === 'CONFIRMED-UNOPP') {
          v8Stamps.v8_confirmedUnoppPromote = true;
        }
      }
      // Press ladder stamps (shadow from PRESS_STAMP_FROM, live from PRESS_LADDER_FROM).
      if (pressEvalCreate) {
        Object.assign(v8Stamps, pressStamp(
          pressMirrorForceCreate ? pressMirrorEval(pressEvalCreate, pressMirrorCreate) : pressEvalCreate,
          now,
        ));
        v8Stamps.v8_pressApplied = pressAppliedCreate;
        if (pressEdgeNetPolicyCreate) {
          Object.assign(v8Stamps, pressEdgeNetStamp(pressEdgeNetPolicyCreate));
        }
        if (mlDoorPolicyCreate) Object.assign(v8Stamps, mlDoorSteamStamp(mlDoorPolicyCreate));
        if (top3PolicyCreate?.fires) Object.assign(v8Stamps, top3PickStamp(top3PolicyCreate));
      }
      if (gapPolicyCreate?.fires && !isOperatorKilled({ _id: docId }, side, null)) {
        Object.assign(v8Stamps, gapLeadStamp(gapPolicyCreate));
      }
      if (edgeUnder5Create) Object.assign(v8Stamps, edgeUnder5Stamp(edgeUnder5Create));
      if (t5PolicyCreate) Object.assign(v8Stamps, t5LeadStamp(t5PolicyCreate));
      if (pressUnder5CapCreate) Object.assign(v8Stamps, pressUnder5CapStamp(pressUnder5CapCreate));
      if (t5EdgeBandCreate?.action === 'RESCUE' && movedAgainstCreate?.action !== 'MUTE') {
        Object.assign(v8Stamps, t5EdgeBandStamp(t5EdgeBandCreate));
      }
      if (movedAgainstCreate) Object.assign(v8Stamps, movedAgainstStamp(movedAgainstCreate));
      if (steamBookCreate) Object.assign(v8Stamps, steamBookStamp(steamBookCreate));
      if (ogEdgeStakeCreate) Object.assign(v8Stamps, ogEdgeStakeStamp(ogEdgeStakeCreate));
      if (mlMiniCreate) Object.assign(v8Stamps, mlMiniStamp(mlMiniCreate));
      if (spreadSteamCreate) Object.assign(v8Stamps, spreadSteamStamp(spreadSteamCreate));
      if (totalMiniCreate) Object.assign(v8Stamps, totalMiniStamp(totalMiniCreate));
      if (mlPressCreate) Object.assign(v8Stamps, mlPressStamp(mlPressCreate));
      if (v13MlCreate) Object.assign(v8Stamps, v13MlStamp(v13MlCreate, { now }));
      // Marks the side with the door that opened it. The count's mark sets
      // its results apart from the score's cards. The wide door's mark is
      // sticky: the update pass reads it and keeps the side on the price size.
      if (v13CountOpened) v8Stamps[V13_ML_OPENED_BY_FIELD] = V13_ML_OPENED_BY_COUNT;
      else if (v13WideOpened) v8Stamps[V13_ML_OPENED_BY_FIELD] = V13_ML_DOOR_SPREAD_WIDE;
      if (trustedSpreadCreate) Object.assign(v8Stamps, trustedSpreadStamp(trustedSpreadCreate));
      if (trustedTotalCreate) Object.assign(v8Stamps, trustedTotalStamp(trustedTotalCreate));
      // The trusted list's count on this side, every market, for the record.
      Object.assign(v8Stamps, trustedCountStamp({
        pickDate: TARGET_DATE, sport, market: marketType, side, positions,
      }));
      if (pressMirrorCreate) {
        Object.assign(v8Stamps, pressMirrorStamp(pressMirrorCreate, pressMirrorShapeCreate, now));
        if (pressMirrorForceCreate) v8Stamps.v8_pressMirrorForceCreate = true;
      }
      // EDGE + netCLV + tape — full skill bundle from first write (no rebuild later).
      if (createV121Eligible && Array.isArray(walletDetails) && walletDetails.length > 0) {
        const skillCreate = buildSkillFeatureBundle({
          wd: walletDetails, side, sport, pickDate: TARGET_DATE,
          walletProfiles, sportWinnerBoards, clvLedger,
          winnerAlign: waCreateEdge,
        });
        applySkillFeatureStamps(v8Stamps, skillCreate, now, {
          tapeAction: isTapeSizingLive(TARGET_DATE) ? clvPolicyCreate.action : clvPolicyCreate.action,
          unitsPreTape: (isTapeSizingLive(TARGET_DATE) && Number.isFinite(clvPolicyCreate.unitsPrePolicy))
            ? clvPolicyCreate.unitsPrePolicy
            : null,
          edgeNetSizeAction: edgeNetSizeCreate?.action ?? null,
          unitsPreEdgeNetSize: (edgeNetSizeCreate && Number.isFinite(edgeNetSizeCreate.unitsPrePolicy))
            ? edgeNetSizeCreate.unitsPrePolicy
            : null,
          edgeBandAction: edgeBandSizeCreate?.action ?? null,
          edgeBand: edgeBandSizeCreate?.band ?? null,
          unitsPreEdgeBand: (edgeBandSizeCreate && Number.isFinite(edgeBandSizeCreate.unitsPrePolicy))
            ? edgeBandSizeCreate.unitsPrePolicy
            : null,
          bothE10TapeAction: bothE10Create?.action ?? null,
          unitsPreBothE10: (bothE10Create && Number.isFinite(bothE10Create.unitsPrePolicy))
            ? bothE10Create.unitsPrePolicy
            : null,
          bothE10TapeMode: bothE10Create?.mode ?? null,
          qConv: qConvCreate,
          qConvThr: qConvMuteThr,
          qConvAction: qConvPolicyCreate?.action ?? null,
          unitsPreQConv: (qConvPolicyCreate && Number.isFinite(qConvPolicyCreate.unitsPrePolicy))
            ? qConvPolicyCreate.unitsPrePolicy
            : null,
          bestForTier: bestForCreate.tier,
          nForProven: bestForCreate.nForProven,
          foolsGoldAction: foolsGoldPolicyCreate?.action ?? null,
          unitsPreFoolsGold: (foolsGoldPolicyCreate && Number.isFinite(foolsGoldPolicyCreate.unitsPrePolicy))
            ? foolsGoldPolicyCreate.unitsPrePolicy
            : null,
          flinchFailOpenAction: flinchFailOpenPolicyCreate?.action ?? null,
          unitsPreFlinchFailOpen: (flinchFailOpenPolicyCreate && Number.isFinite(flinchFailOpenPolicyCreate.unitsPrePolicy))
            ? flinchFailOpenPolicyCreate.unitsPrePolicy
            : null,
          maxSr: maxSrCreate,
          maxSrSub4Action: maxSrSub4PolicyCreate?.action ?? null,
          unitsPreMaxSrSub4: (maxSrSub4PolicyCreate && Number.isFinite(maxSrSub4PolicyCreate.unitsPrePolicy))
            ? maxSrSub4PolicyCreate.unitsPrePolicy
            : null,
          nConfirmedFor: nConfirmedCreate,
          noConfirmedAction: noConfirmedPolicyCreate?.action ?? null,
          unitsPreNoConfirmed: (noConfirmedPolicyCreate && Number.isFinite(noConfirmedPolicyCreate.unitsPrePolicy))
            ? noConfirmedPolicyCreate.unitsPrePolicy
            : null,
          leadSR: leadSrCreate,
          forRoiNormMean: forRoiNormCreate,
          topCrowdedAction: topCrowdedPolicyCreate?.action ?? null,
          unitsPreTopCrowded: (topCrowdedPolicyCreate && Number.isFinite(topCrowdedPolicyCreate.unitsPrePolicy))
            ? topCrowdedPolicyCreate.unitsPrePolicy
            : null,
          evDriftAction: evDriftPolicyCreate?.action ?? null,
          unitsPreEvDrift: (evDriftPolicyCreate && Number.isFinite(evDriftPolicyCreate.unitsPrePolicy))
            ? evDriftPolicyCreate.unitsPrePolicy
            : null,
          firstEv: evDriftCreate?.firstEv ?? null,
          currentEv: evDriftCreate?.currentEv ?? null,
          dEv: evDriftCreate?.dEv ?? null,
          nSportConfirmed: nSportConfirmedCreate,
          sportUnlockAction: sportUnlockPolicyCreate?.action ?? null,
          sportUnlockCap: (sportUnlockPolicyCreate && sportUnlockPolicyCreate.maxUnits != null)
            ? sportUnlockPolicyCreate.maxUnits
            : null,
          unitsPreSportUnlock: (sportUnlockPolicyCreate && Number.isFinite(sportUnlockPolicyCreate.unitsPrePolicy))
            ? sportUnlockPolicyCreate.unitsPrePolicy
            : null,
          climateColor: climateCreate?.color ?? null,
          climateActiveA: climateCreate?.activeA ?? null,
          climateActiveAB: climateCreate?.activeAB ?? null,
          climatePctABRoster: climateCreate?.pctABRoster ?? null,
          climateAction: climatePolicyCreate?.action ?? null,
          unitsPreClimate: (climatePolicyCreate && Number.isFinite(climatePolicyCreate.unitsPrePolicy))
            ? climatePolicyCreate.unitsPrePolicy
            : null,
          steamTailAction: steamTailPolicyCreate?.action ?? null,
          unitsPreSteamTail: (steamTailPolicyCreate && Number.isFinite(steamTailPolicyCreate.unitsPrePolicy))
            ? steamTailPolicyCreate.unitsPrePolicy
            : null,
          favJuiceAction: favJuicePolicyCreate?.action ?? null,
          unitsPreFavJuice: (favJuicePolicyCreate && Number.isFinite(favJuicePolicyCreate.unitsPrePolicy))
            ? favJuicePolicyCreate.unitsPrePolicy
            : null,
          unitTierEvSteamAction: unitTierPolicyCreate?.action ?? null,
          unitsPreUnitTierEvSteam: (unitTierPolicyCreate && Number.isFinite(unitTierPolicyCreate.unitsPrePolicy))
            ? unitTierPolicyCreate.unitsPrePolicy
            : null,
          boardShareAction: boardSharePolicyCreate?.action ?? null,
          unitsPreBoardShare: (boardSharePolicyCreate && Number.isFinite(boardSharePolicyCreate.unitsPrePolicy))
            ? boardSharePolicyCreate.unitsPrePolicy
            : null,
          boardShare: boardSharePolicyCreate?.share ?? null,
          boardShareProven: boardSharePolicyCreate?.shareP ?? null,
          stFatAction: stFatPolicyCreate?.action ?? null,
          unitsPreStFat: (stFatPolicyCreate && Number.isFinite(stFatPolicyCreate.unitsPrePolicy))
            ? stFatPolicyCreate.unitsPrePolicy
            : null,
          marketSkillAction: marketSkillPolicyCreate?.action ?? null,
          unitsPreMarketSkill: (marketSkillPolicyCreate && Number.isFinite(marketSkillPolicyCreate.unitsPrePolicy))
            ? marketSkillPolicyCreate.unitsPrePolicy
            : null,
          hardMuteExceptionAction: hardExceptionPolicyCreate?.action ?? null,
          unitsPreHardMuteException: (hardExceptionPolicyCreate && Number.isFinite(hardExceptionPolicyCreate.unitsPrePolicy))
            ? hardExceptionPolicyCreate.unitsPrePolicy
            : null,
          hardMuteExceptionFrom: hardExceptionPolicyCreate?.rescuedFrom ?? null,
          hardAgMuteAction: hardAgPolicyCreate?.action ?? null,
          unitsPreHardAgMute: (hardAgPolicyCreate && Number.isFinite(hardAgPolicyCreate.unitsPrePolicy))
            ? hardAgPolicyCreate.unitsPrePolicy
            : null,
          hardStForRequireAction: hardStForPolicyCreate?.action ?? null,
          unitsPreHardStForRequire: (hardStForPolicyCreate && Number.isFinite(hardStForPolicyCreate.unitsPrePolicy))
            ? hardStForPolicyCreate.unitsPrePolicy
            : null,
          goldStackCapAction: goldStackCapPolicyCreate?.action ?? null,
          unitsPreGoldStackCap: (goldStackCapPolicyCreate && Number.isFinite(goldStackCapPolicyCreate.unitsPrePolicy))
            ? goldStackCapPolicyCreate.unitsPrePolicy
            : null,
          hardUnoppFloorAction: hardUnoppFloorPolicyCreate?.action ?? null,
          unitsPreHardUnoppFloor: (hardUnoppFloorPolicyCreate && Number.isFinite(hardUnoppFloorPolicyCreate.unitsPrePolicy))
            ? hardUnoppFloorPolicyCreate.unitsPrePolicy
            : null,
          formTierAction: formTierPolicyCreate?.action ?? null,
          unitsPreFormTier: (formTierPolicyCreate && Number.isFinite(formTierPolicyCreate.unitsPrePolicy))
            ? formTierPolicyCreate.unitsPrePolicy
            : null,
          formTierFrom: formTierPolicyCreate?.rescuedFrom ?? null,
          formTierTier: formTierPolicyCreate?.tier ?? null,
          formTierForm: formTierPolicyCreate?.form ?? null,
          formTierOppo: formTierPolicyCreate?.oppo ?? null,
          formTierPerfForN: formTierPolicyCreate?.perfForN ?? null,
          formTierPerfAgN: formTierPolicyCreate?.perfAgN ?? null,
          formTierInPressN: formTierPolicyCreate?.inPressN ?? null,
          steamTailReason: steamTailPolicyCreate?.reason ?? null,
          steamTailArriving: steamTailPolicyCreate ? !!steamTailPolicyCreate.steamArriving : null,
          steamTailOnLock: steamTailPolicyCreate ? !!steamTailPolicyCreate.steamOnLock : null,
          steamTailSharpAB: steamTailPolicyCreate ? !!steamTailPolicyCreate.sharpAB : null,
          steamTailBand: steamTailPolicyCreate?.band ?? null,
          ticketHasA: ticketAbCreate.hasA,
          ticketHasAB: ticketAbCreate.hasAB,
          ticketNA: ticketAbCreate.nA,
          ticketNAB: ticketAbCreate.nAB,
          blendTier: hcStakeTierCreate,
          pathBlendPriors,
          sideOdds: odds ?? null,
          stakeUnits: peakUnitsApplied,
          expWinPriors,
          ...pinnTapeFromMeta(gameMeta, { sport, gameKey }, marketType, side, { peak: { line } }, { meta }),
        });
        v8Stamps.v8_winnerAlignAction = null;
        v8Stamps.v8_clvTop2Action = isTapeSizingLive(TARGET_DATE) ? 'PASS' : clvPolicyCreate.action;
      } else {
        v8Stamps.v8_forTop2PctPos = top2Create.top2Pct;
        v8Stamps.v8_forTop2NSkill = top2Create.nForSkill;
        v8Stamps.v8_clvTop2Action = isTapeSizingLive(TARGET_DATE) ? 'PASS' : clvPolicyCreate.action;
        v8Stamps.v8_netMeanPrior = netCreate.netMeanPrior;
        v8Stamps.v8_netClvMeanFor = netCreate.meanFor;
        v8Stamps.v8_netClvMeanAg = netCreate.meanAg;
        v8Stamps.v8_netClvNFor = netCreate.nFor;
        v8Stamps.v8_netClvNAg = netCreate.nAg;
        v8Stamps.v8_tapeScore = tapeCreate;
        v8Stamps.v8_tapeAction = isTapeSizingLive(TARGET_DATE) ? clvPolicyCreate.action : null;
        if (isTapeSizingLive(TARGET_DATE) && Number.isFinite(clvPolicyCreate.unitsPrePolicy)) {
          v8Stamps.v8_unitsPreTape = clvPolicyCreate.unitsPrePolicy;
        }
        const expWinCreate = computeExpectedWin({
          odds: odds ?? null,
          units: peakUnitsApplied,
          tape: tapeCreate,
          edge: waCreateEdge?.edge ?? null,
          lambda: expWinPriors?.lambda ?? EXP_WIN_LAMBDA_FROZEN,
          lambdaN: expWinPriors?.n ?? null,
          source: expWinPriors?.source ?? 'frozen',
        });
        if (expWinCreate) applyExpectedWinStamps(v8Stamps, expWinCreate);
        const tapeCreateCtx = pinnTapeFromMeta(
          gameMeta, { sport, gameKey }, marketType, side, { peak: { line } }, { meta },
        );
        applyTicketTapeStamps(v8Stamps, captureTicketTape({
          pinnGame: tapeCreateCtx.pinnGame,
          marketType: tapeCreateCtx.marketType,
          sideNorm: tapeCreateCtx.sideNorm,
          line: tapeCreateCtx.ticketLine,
          offerOdds: odds ?? null,
          commenceMs: tapeCreateCtx.commenceMs,
          nowMs: now,
        }), {
          nowMs: now,
          hoursUntilGame: hoursUntilMs(tapeCreateCtx.commenceMs, now),
        });
      }
      const hardUnoppFlooredCreate = hardUnoppFloorPolicyCreate?.action === 'FLOOR'
        && Number.isFinite(hardUnoppFloorPolicyCreate.units)
        && hardUnoppFloorPolicyCreate.units > 0;
      const formTierMutedCreate = formTierPolicyCreate?.action === 'MUTE'
        && Number.isFinite(formTierPolicyCreate.unitsPrePolicy)
        && formTierPolicyCreate.unitsPrePolicy > 0;
      const formTierRescuedCreate = formTierPolicyCreate?.action === 'RESCUE'
        && Number.isFinite(formTierPolicyCreate.units)
        && formTierPolicyCreate.units > 0;
      if (isOperatorKilled({ _id: docId }, side, null)) {
        v8Stamps.mutedBy = OPERATOR_MUTED_BY;
        v8Stamps.manualMute = true;
      } else if (trustedSpreadCreate?.action === 'STAKE') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = TRUSTED_SPREAD_RESCUED_BY;
      } else if (trustedSpreadCreate?.action === 'MUTE') {
        v8Stamps.mutedBy = TRUSTED_SPREAD_MUTED_BY;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (trustedTotalCreate?.action === 'STAKE') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = TRUSTED_TOTAL_RESCUED_BY;
      } else if (trustedTotalCreate?.action === 'MUTE') {
        v8Stamps.mutedBy = TRUSTED_TOTAL_MUTED_BY;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (v13MlCreate?.action === 'STAKE') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = V13_ML_RESCUED_BY;
      } else if (v13MlCreate?.action === 'MUTE') {
        v8Stamps.mutedBy = V13_ML_MUTED_BY;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (mlPressCreate?.action === 'STAKE') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = ML_PRESS_RESCUED_BY;
      } else if (mlPressCreate?.action === 'MUTE') {
        v8Stamps.mutedBy = ML_PRESS_MUTED_BY;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (mlMiniCreate?.action === 'STAKE') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = ML_MINI_RESCUED_BY;
      } else if (mlMiniCreate?.action === 'MUTE') {
        v8Stamps.mutedBy = ML_MINI_MUTED_BY;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (spreadSteamCreate?.action === 'STAKE') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = SPREAD_STEAM_RESCUED_BY;
      } else if (totalMiniCreate?.action === 'STAKE') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = TOTAL_MINI_RESCUED_BY;
      } else if (movedAgainstCreate?.action === 'MUTE') {
        v8Stamps.mutedBy = MOVED_AGAINST_MUTED_BY;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (steamBookCreate?.mute?.action === 'MUTE') {
        v8Stamps.mutedBy = SHORT_MOVE_MUTED_BY;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (steamBookCreate?.mid?.mutedBy) {
        v8Stamps.mutedBy = MID_BAND_MUTED_BY;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (cbbV12StakeMuted(sport, TARGET_DATE)) {
        v8Stamps.mutedBy = CBB_MATURE_MUTED_BY;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (favJuicePolicyCreate?.mutedBy && !(peakUnitsApplied > 0)) {
        v8Stamps.mutedBy = favJuicePolicyCreate.mutedBy;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (edgeUnder5Create?.action === 'MUTE') {
        v8Stamps.mutedBy = edgeUnder5Create.mutedBy;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (t5PolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = t5PolicyCreate.mutedBy;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (mlDoorKind(mlDoorPolicyCreate?.action) === 'cut') {
        v8Stamps.mutedBy = mlDoorPolicyCreate.mutedBy;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
      } else if (mlDoorKind(mlDoorPolicyCreate?.action) === 'rescue') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = mlDoorPolicyCreate.rescuedBy;
      } else if (gapPolicyCreate?.action === 'rescue' || gapPolicyCreate?.action === 'boost') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = GAP_LEAD_RESCUED_BY;
      } else if (t5EdgeBandCreate?.action === 'RESCUE') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = T5_EDGE_BAND_RESCUED_BY;
      } else if (top3PolicyCreate?.action === 'rescue' || top3PolicyCreate?.action === 'floor') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = TOP3_PICK_RESCUED_BY;
      } else if (pressAppliedCreate) {
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
        if (v8Stamps.v8_hardUnoppPromote != null) delete v8Stamps.v8_hardUnoppPromote;
        if (peakUnitsApplied > 0) {
          delete v8Stamps.mutedBy;
        } else if (favJuicePolicyCreate?.mutedBy) {
          v8Stamps.mutedBy = favJuicePolicyCreate.mutedBy;
        } else if (pressEdgeNetPolicyCreate?.mutedBy) {
          v8Stamps.mutedBy = pressEdgeNetPolicyCreate.mutedBy;
        } else if (scoreV12 != null && Number.isFinite(scoreV12) && scoreV12 > 0) {
          v8Stamps.mutedBy = (pressEvalCreate?.floorFade?.status === 'VETO' && isFadeFLive(TARGET_DATE))
            ? FADE_F_VETO_MUTED_BY
            : PRESS_GATE_MUTED_BY;
        } else {
          v8Stamps.mutedBy = 'ags-quality-veto';
        }
      } else if (formTierMutedCreate) {
        v8Stamps.mutedBy = formTierPolicyCreate.mutedBy;
        if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
        if (v8Stamps.v8_hardUnoppPromote != null) delete v8Stamps.v8_hardUnoppPromote;
      } else if (formTierRescuedCreate) {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = formTierPolicyCreate.rescuedBy || FORM_PRESS_RESCUED_BY;
      } else if (hardUnoppFlooredCreate) {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = hardUnoppFloorPolicyCreate.flooredBy
          || HARD_UNOPP_FLOORED_BY;
        v8Stamps.v8_hardUnoppPromote = true;
      } else if (hardStForPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = hardStForPolicyCreate.mutedBy;
        if (isHardExceptionRescueStamp(v8Stamps.v8_rescuedBy)) {
          delete v8Stamps.v8_rescuedBy;
        }
      } else if (hardAgPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = hardAgPolicyCreate.mutedBy;
        if (isHardExceptionRescueStamp(v8Stamps.v8_rescuedBy)) {
          delete v8Stamps.v8_rescuedBy;
        }
      } else if (hardExceptionPolicyCreate?.action === 'RESCUE') {
        delete v8Stamps.mutedBy;
        v8Stamps.v8_rescuedBy = hardExceptionPolicyCreate.rescuedBy
          || HARD_MUTE_EXCEPTION_RESCUED_BY;
      } else if (marketSkillPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = marketSkillPolicyCreate.mutedBy;
      } else if (stFatPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = stFatPolicyCreate.mutedBy;
      } else if (boardSharePolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = boardSharePolicyCreate.mutedBy;
      } else if (unitTierPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = unitTierPolicyCreate.mutedBy;
      } else if (favJuicePolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = favJuicePolicyCreate.mutedBy;
      } else if (steamTailPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = steamTailPolicyCreate.mutedBy;
      } else if (evDriftPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = evDriftPolicyCreate.mutedBy;
      } else if (topCrowdedPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = topCrowdedPolicyCreate.mutedBy;
      } else if (noConfirmedPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = noConfirmedPolicyCreate.mutedBy;
      } else if (maxSrSub4PolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = maxSrSub4PolicyCreate.mutedBy;
      } else if (flinchFailOpenPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = flinchFailOpenPolicyCreate.mutedBy;
      } else if (q1FlooredCreate || unoppFlooredCreate) {
        if (v8Stamps.mutedBy != null) delete v8Stamps.mutedBy;
      } else if (foolsGoldPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = foolsGoldPolicyCreate.mutedBy;
      } else if (qConvPolicyCreate?.mutedBy) {
        v8Stamps.mutedBy = qConvPolicyCreate.mutedBy;
      } else if (clvPolicyCreate.mutedBy) {
        v8Stamps.mutedBy = clvPolicyCreate.mutedBy;
      }
      // Health stamp — gives the dashboard a non-undefined health.status
      // immediately. reconcileSide will overwrite next cycle (same shape).
      const flinchMutedCreate = flinchFailOpenPolicyCreate?.action === 'MUTE'
        && Number.isFinite(flinchFailOpenPolicyCreate.unitsPrePolicy)
        && flinchFailOpenPolicyCreate.unitsPrePolicy > 0;
      const maxSrMutedCreate = maxSrSub4PolicyCreate?.action === 'MUTE'
        && Number.isFinite(maxSrSub4PolicyCreate.unitsPrePolicy)
        && maxSrSub4PolicyCreate.unitsPrePolicy > 0;
      const noConfirmedMutedCreate = noConfirmedPolicyCreate?.action === 'MUTE'
        && Number.isFinite(noConfirmedPolicyCreate.unitsPrePolicy)
        && noConfirmedPolicyCreate.unitsPrePolicy > 0;
      const topCrowdedMutedCreate = topCrowdedPolicyCreate?.action === 'MUTE'
        && Number.isFinite(topCrowdedPolicyCreate.unitsPrePolicy)
        && topCrowdedPolicyCreate.unitsPrePolicy > 0;
      const evDriftMutedCreate = evDriftPolicyCreate?.action === 'MUTE'
        && Number.isFinite(evDriftPolicyCreate.unitsPrePolicy)
        && evDriftPolicyCreate.unitsPrePolicy > 0;
      const steamTailMutedCreate = steamTailPolicyCreate?.action === 'MUTE'
        && Number.isFinite(steamTailPolicyCreate.unitsPrePolicy)
        && steamTailPolicyCreate.unitsPrePolicy > 0;
      const favJuiceMutedCreate = favJuicePolicyCreate?.action === 'MUTE'
        && Number.isFinite(favJuicePolicyCreate.unitsPrePolicy)
        && favJuicePolicyCreate.unitsPrePolicy > 0;
      const unitTierMutedCreate = unitTierPolicyCreate?.action === 'MUTE'
        && Number.isFinite(unitTierPolicyCreate.unitsPrePolicy)
        && unitTierPolicyCreate.unitsPrePolicy > 0;
      const boardShareMutedCreate = boardSharePolicyCreate?.action === 'MUTE'
        && Number.isFinite(boardSharePolicyCreate.unitsPrePolicy)
        && boardSharePolicyCreate.unitsPrePolicy > 0;
      const stFatMutedCreate = stFatPolicyCreate?.action === 'MUTE'
        && Number.isFinite(stFatPolicyCreate.unitsPrePolicy)
        && stFatPolicyCreate.unitsPrePolicy > 0;
      const marketSkillMutedCreate = marketSkillPolicyCreate?.action === 'MUTE'
        && Number.isFinite(marketSkillPolicyCreate.unitsPrePolicy)
        && marketSkillPolicyCreate.unitsPrePolicy > 0;
      const hardExceptionRescuedCreate = hardExceptionPolicyCreate?.action === 'RESCUE'
        && Number.isFinite(hardExceptionPolicyCreate.units)
        && hardExceptionPolicyCreate.units > 0;
      const hardAgMutedCreate = hardAgPolicyCreate?.action === 'MUTE'
        && Number.isFinite(hardAgPolicyCreate.unitsPrePolicy)
        && hardAgPolicyCreate.unitsPrePolicy > 0;
      const hardStForMutedCreate = hardStForPolicyCreate?.action === 'MUTE'
        && Number.isFinite(hardStForPolicyCreate.unitsPrePolicy)
        && hardStForPolicyCreate.unitsPrePolicy > 0;
      const createSizeMutedLegacy = formTierMutedCreate || (!formTierRescuedCreate && !hardUnoppFlooredCreate && (hardStForMutedCreate || hardAgMutedCreate || (!hardExceptionRescuedCreate && (marketSkillMutedCreate || stFatMutedCreate || boardShareMutedCreate || unitTierMutedCreate || favJuiceMutedCreate || steamTailMutedCreate || evDriftMutedCreate || topCrowdedMutedCreate || noConfirmedMutedCreate || maxSrMutedCreate || flinchMutedCreate || (!q1FlooredCreate && !unoppFlooredCreate && (
        (foolsGoldPolicyCreate?.action === 'MUTE'
          && Number.isFinite(foolsGoldPolicyCreate.unitsPrePolicy)
          && foolsGoldPolicyCreate.unitsPrePolicy > 0)
        || (qConvPolicyCreate?.action === 'MUTE'
          && Number.isFinite(qConvPolicyCreate.unitsPrePolicy)
          && qConvPolicyCreate.unitsPrePolicy > 0)
        || (!!clvPolicyCreate.mutedBy)
      ))))));
      const createSizeMuted = pressAppliedCreate
        ? peakUnitsApplied === 0
        : createSizeMutedLegacy;
      const healthStamp = {
        status: trustedSpreadCreate?.action === 'MUTE' || trustedTotalCreate?.action === 'MUTE'
          ? 'MUTED'
          : ((trustedSpreadCreate?.action === 'STAKE' || trustedTotalCreate?.action === 'STAKE' || v13MlCreate?.action === 'STAKE' || mlPressCreate?.action === 'STAKE' || mlMiniCreate?.action === 'STAKE' || spreadSteamCreate?.action === 'STAKE' || totalMiniCreate?.action === 'STAKE') && peakUnitsApplied > 0
            ? 'ACTIVE'
            : (v13MlCreate?.action === 'MUTE' || mlPressCreate?.action === 'MUTE' || mlMiniCreate?.action === 'MUTE' ? 'MUTED' : (createSizeMuted ? 'MUTED' : 'ACTIVE'))),
        reasons: [
          ...(pressAppliedCreate && pressEvalCreate?.reason
            ? [`press:${pressMirrorForceCreate ? pressMirrorCreate.reason : pressEvalCreate.reason}`]
            : []),
          ...(formTierPolicyCreate?.reason ? [formTierPolicyCreate.reason] : []),
          ...(hardUnoppFloorPolicyCreate?.reason ? [hardUnoppFloorPolicyCreate.reason] : []),
          ...(hardStForPolicyCreate?.reason ? [hardStForPolicyCreate.reason] : []),
          ...(hardAgPolicyCreate?.reason ? [hardAgPolicyCreate.reason] : []),
          ...(hardExceptionPolicyCreate?.reason ? [hardExceptionPolicyCreate.reason] : []),
          ...(marketSkillPolicyCreate?.reason ? [marketSkillPolicyCreate.reason] : []),
          ...(stFatPolicyCreate?.reason ? [stFatPolicyCreate.reason] : []),
          ...(boardSharePolicyCreate?.reason ? [boardSharePolicyCreate.reason] : []),
          ...(unitTierPolicyCreate?.reason ? [unitTierPolicyCreate.reason] : []),
          ...(favJuicePolicyCreate?.reason ? [favJuicePolicyCreate.reason] : []),
          ...(pressEdgeNetPolicyCreate?.reason ? [pressEdgeNetPolicyCreate.reason] : []),
          ...(edgeUnder5Create?.reason ? [edgeUnder5Create.reason] : []),
          ...(steamTailPolicyCreate?.reason ? [steamTailPolicyCreate.reason] : []),
          ...(evDriftPolicyCreate?.reason ? [evDriftPolicyCreate.reason] : []),
          ...(topCrowdedPolicyCreate?.reason ? [topCrowdedPolicyCreate.reason] : []),
          ...(noConfirmedPolicyCreate?.reason ? [noConfirmedPolicyCreate.reason] : []),
          ...(maxSrSub4PolicyCreate?.reason ? [maxSrSub4PolicyCreate.reason] : []),
          ...(flinchFailOpenPolicyCreate?.reason ? [flinchFailOpenPolicyCreate.reason] : []),
          ...(foolsGoldPolicyCreate?.reason ? [foolsGoldPolicyCreate.reason] : []),
          ...(qConvPolicyCreate?.reason ? [qConvPolicyCreate.reason] : []),
          ...(clvPolicyCreate.reason ? [clvPolicyCreate.reason] : []),
        ],
        walletDelta: live.delta,
        qualityMargin: live.qualityMargin,
        hcMargin: live.hcMargin,
        ags: agsValue,
        currentStars: peakStars,
        evaluatedAt: now,
        syncedBy: 'server-cron',
      };
      // A trusted wallet opened this side. Write it only when the ladder, at
      // the real ticket price, still wants a TRUST stake. Caps that take the
      // units to 0 do not leave a 0u LOCKED card.
      const trustKeepsCreate = isTrustAgsBypass(pressEvalCreate) && peakUnitsApplied > 0;
      if (trustProbeCreate
        && !(Number.isFinite(scoreV12) && scoreV12 > 0)
        && !pressMirrorForceCreate
        && !q1ForceBypassAgs
        && !unoppForceBypassAgs
        && !top3Early.fires
        && mlMiniCreate?.action !== 'STAKE'
        && spreadSteamCreate?.action !== 'STAKE'
        && totalMiniCreate?.action !== 'STAKE'
        && mlPressCreate?.action !== 'STAKE'
        && v13MlCreate?.action !== 'STAKE'
        && trustedTotalCreate?.action !== 'STAKE'
        && !trustKeepsCreate) {
        skipped.push({
          docId, side, reason: 'trust_rung_no_stake',
          rung: pressEvalCreate?.rung || null,
          units: pressEvalCreate?.units ?? 0,
        });
        console.log(
          `  TRUST no stake: ${docId} ${side} (score=${scoreV12 ?? '∅'} · ${pressEvalCreate?.rung || 'none'} ${pressEvalCreate?.units ?? 0}u)`,
        );
        continue;
      }
      const spreadDoorOnly = spreadSteamOpens
        && !top3Early.fires
        && !gapEarly.fires
        && !mlMiniOpens
        && !v13Opens
        && live.forW === 0
        && live.agW === 0
        && live.hcConfFor === 0
        && live.hcConfAg === 0
        && !trustedOnGame;
      if (spreadDoorOnly && (spreadSteamCreate?.action !== 'STAKE' || trustedSpreadCreate?.action === 'MUTE')) {
        skipped.push({ docId, side, reason: 'spread_steam_no_stake' });
        continue;
      }
      const totalDoorOnly = totalMiniOpens
        && !listTotalOpens
        && !top3Early.fires
        && !gapEarly.fires
        && !mlMiniOpens
        && !spreadSteamOpens
        && !v13Opens
        && live.forW === 0
        && live.agW === 0
        && live.hcConfFor === 0
        && live.hcConfAg === 0
        && !trustedOnGame;
      if (totalDoorOnly && (totalMiniCreate?.action !== 'STAKE' || trustedTotalCreate?.action === 'MUTE')) {
        skipped.push({ docId, side, reason: 'total_mini_no_stake' });
        continue;
      }
      // The trusted total path opened this side and the score did not pick
      // it. Written only when the path stakes it at the real ticket price:
      // a juiced or missing price does not leave a 0u LOCKED card.
      if (listTotalForceCreate && trustedTotalCreate?.action !== 'STAKE') {
        skipped.push({ docId, side, reason: 'list_total_no_stake', why: trustedTotalCreate?.reason || null });
        console.log(`  LIST-TOTAL no stake: ${docId} ${side} (${trustedTotalCreate?.reason || 'none'})`);
        continue;
      }
      // The moneyline count opened this side. Written only when the ladder
      // stakes it at the real ticket price: no 0u card for a second side.
      if (v13CountOpened && v13MlCreate?.action !== 'STAKE') {
        skipped.push({ docId, side, reason: 'v13_ml_count_open_no_stake', why: v13MlCreate?.reason || null });
        console.log(`  V13-ML count-open no stake: ${docId} ${side} (${v13MlCreate?.reason || 'none'})`);
        continue;
      }
      if (v13CountOpened) {
        console.log(`  V13-ML count-open stake: ${docId} ${side} ${v13MlCreate.units}u (${v13MlCreate.reason} · margin=${v13MlCreate.margin})`);
      }
      // The moneyline wide door opened this side. Written only when the
      // path stakes it at the real ticket price.
      if (v13WideOpened && v13MlCreate?.action !== 'STAKE') {
        skipped.push({ docId, side, reason: 'v13_ml_wide_door_no_stake', why: v13MlCreate?.reason || null });
        console.log(`  V13-ML wide door no stake: ${docId} ${side} (${v13MlCreate?.reason || 'none'})`);
        continue;
      }
      const pressDoorOnly = pressOpens
        && !top3Early.fires
        && !gapEarly.fires
        && !mlMiniOpens
        && !spreadSteamOpens
        && !totalMiniOpens
        && !v13Opens
        && live.forW === 0
        && live.agW === 0
        && live.hcConfFor === 0
        && live.hcConfAg === 0
        && !trustedOnGame;
      if (pressDoorOnly && mlPressCreate?.action !== 'STAKE') {
        skipped.push({ docId, side, reason: 'ml_press_no_stake' });
        continue;
      }
      const v13DoorOnly = v13Opens
        && !top3Early.fires
        && !gapEarly.fires
        && !mlMiniOpens
        && !spreadSteamOpens
        && !totalMiniOpens
        && !pressOpens
        && live.forW === 0
        && live.agW === 0
        && live.hcConfFor === 0
        && live.hcConfAg === 0
        && !trustedOnGame;
      if (v13DoorOnly && v13MlCreate?.action !== 'STAKE') {
        skipped.push({ docId, side, reason: 'v13_ml_no_stake' });
        continue;
      }
      if (trustProbeCreate && trustKeepsCreate) {
        console.log(
          `  TRUST stake: ${docId} ${side} ${pressEvalCreate.rung} ${peakUnitsApplied}u (score=${scoreV12 ?? '∅'} · ${pressEvalCreate.trust?.rule || 'rung'})`,
        );
      }
      // V12+ ML stake disable — AFTER V12+ rungs and V13. V13 STAKE/MUTE
      // keep their result. Every other ML side → 0u muted with flag marker.
      // Manual stake / operator kill stay. From 2026-11-23 TRUST-G and
      // GAP-LEAD no longer keep a stake here, and a kept STEAM-C stake is 3u.
      const mlStakeDisableCreate = applyV12plusMlStakeDisable({
        market: marketType,
        units: peakUnitsApplied,
        operatorKilled: isOperatorKilled({ _id: docId }, side, null),
        v13Action: v13MlCreate?.action ?? null,
        stakeTier: hcStakeTierCreate,
        pickDate: TARGET_DATE,
        odds: stakeOdds ?? odds ?? null,
      });
      if (mlStakeDisableCreate.applied) {
        peakUnitsApplied = 0;
        peakSnapshot.units = 0;
        peakSnapshot.unitTier = unitTierLabel(0);
        if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = 0;
        if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = 0;
        v8Stamps.mutedBy = V12PLUS_ML_DISABLED_MUTED_BY;
        Object.assign(v8Stamps, mlStakeDisableCreate.marker);
        healthStamp.status = 'MUTED';
        healthStamp.reasons = [
          V12PLUS_ML_DISABLED_REASON,
          ...(healthStamp.reasons || []).filter((r) => r !== V12PLUS_ML_DISABLED_REASON),
        ];
        console.log(
          `  V12PLUS-ML-DISABLED: ${docId} ${side} ${mlStakeDisableCreate.unitsPre}u → 0u muted (${V12PLUS_ML_DISABLED_MUTED_BY})`
          + ` (v13=${v13MlCreate?.action || '∅'})`,
        );
      } else if (mlStakeDisableCreate.resized) {
        // A kept STEAM-C moneyline is 3u from the ladder's first day.
        peakUnitsApplied = mlStakeDisableCreate.units;
        peakSnapshot.units = peakUnitsApplied;
        peakSnapshot.unitTier = unitTierLabel(peakUnitsApplied);
        if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = peakUnitsApplied;
        if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;
        console.log(
          `  STEAM-C ML: ${docId} ${side} ${mlStakeDisableCreate.unitsPre}u → ${peakUnitsApplied}u (kept rung, ladder size)`,
        );
      }
      // Board score on a card written for the first time: the cuts only
      // (a moneyline behind, a spread behind, and a total level or behind
      // are 0, no stake against our card on the other team, 6u on a
      // team). The floor and the rescue come from the
      // reconcile on the next scan. It reads the stake the V12+ disable
      // above left. An operator kill stays.
      let boardCreate = null;
      let earlyMoveCreate = null;
      let stSortCreate = null;
      let mlSkillCreate = null;
      {
        const boardCtxCreate = boardScoreContext({
          sport, gameKey, market: marketType, side,
          own: boardTrustWallets(pressEvalCreate?.trust),
        });
        boardCreate = applyBoardScore({
          pickDate: TARGET_DATE,
          sport,
          market: marketType,
          units: peakUnitsApplied,
          odds: stakeOdds ?? odds ?? null,
          read: boardCtxCreate.read,
          killed: isOperatorKilled({ _id: docId }, side, null),
          created: true,
          oppositeUnits: boardCtxCreate.oppositeUnits,
          peerOpp: boardCtxCreate.peerOpp,
          peerSame: boardCtxCreate.peerSame,
        });
        if (boardCreate.applied) {
          peakUnitsApplied = boardCreate.units;
          peakSnapshot.units = peakUnitsApplied;
          peakSnapshot.unitTier = unitTierLabel(peakUnitsApplied);
          if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = peakUnitsApplied;
          if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;
          if (!(peakUnitsApplied > 0)) {
            hcStakeTierCreate = 'MONITORING';
            if (v8Stamps.v8_hcStakeTier != null) v8Stamps.v8_hcStakeTier = 'MONITORING';
            v8Stamps.mutedBy = BOARD_SCORE_MUTED_BY;
            if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
            healthStamp.status = 'MUTED';
          }
          healthStamp.reasons = [
            `${BOARD_SCORE_REASON}:${boardCreate.reason}`,
            ...(healthStamp.reasons || []),
          ];
          console.log(
            `  BOARD: ${docId} ${side} ${boardCreate.action}/${boardCreate.reason}`
            + ` score=${boardCreate.read?.score == null ? '—' : boardCreate.read.score.toFixed(2)}`
            + ` ${boardCreate.unitsPre}u → ${boardCreate.units}u`,
          );
        }
        if (boardCreate.reason !== 'not_live') Object.assign(v8Stamps, boardScoreStamp(boardCreate));
        // Early move against, last. A new spread or total whose main line
        // moved 1+ against the side at low limits is written at 0. An
        // operator kill stays.
        {
          const tapeEarly = pinnTapeFromMeta(
            gameMeta, { sport, gameKey }, marketType, side, { peak: { line } }, { meta },
          );
          earlyMoveCreate = decideEarlyMove({
            units: peakUnitsApplied,
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            side,
            pinnGame: tapeEarly.pinnGame,
            commenceMs: tapeEarly.commenceMs,
            nowMs: now,
            killed: isOperatorKilled({ _id: docId }, side, null),
          });
          if (earlyMoveMuted(earlyMoveCreate)) {
            peakUnitsApplied = 0;
            peakSnapshot.units = 0;
            peakSnapshot.unitTier = unitTierLabel(0);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = 0;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = 0;
            hcStakeTierCreate = 'MONITORING';
            if (v8Stamps.v8_hcStakeTier != null) v8Stamps.v8_hcStakeTier = 'MONITORING';
            v8Stamps.mutedBy = EARLY_MOVE_MUTED_BY;
            if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
            healthStamp.status = 'MUTED';
            healthStamp.reasons = [
              `${EARLY_MOVE_REASON}:${earlyMoveCreate.reason}`,
              ...(healthStamp.reasons || []),
            ];
            console.log(
              `  EARLY-MOVE: ${docId} ${side} early=${earlyMoveCreate.lo.toFixed(2)} n=${earlyMoveCreate.n}`
              + ` ${earlyMoveCreate.unitsPre}u → 0u`,
            );
          }
          if (earlyMoveCreate.action !== 'EXEMPT') Object.assign(v8Stamps, earlyMoveStamp(earlyMoveCreate));
        }
        // Moneyline skill, last on a new moneyline: 1u more when the
        // skilled wallets are ahead, at most 1u when one or more is
        // against and none is for. It reads the stake the V12+ disable
        // above left. An operator kill stays.
        if (marketType === 'ML') {
          mlSkillCreate = applyMlSkillRung({
            units: peakUnitsApplied,
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            side,
            positions,
            killed: isOperatorKilled({ _id: docId }, side, null),
          });
          if (mlSkillCreate.applied) {
            peakUnitsApplied = mlSkillCreate.units;
            peakSnapshot.units = peakUnitsApplied;
            peakSnapshot.unitTier = unitTierLabel(peakUnitsApplied);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = peakUnitsApplied;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;
            console.log(
              `  ML-SKILL: ${docId} ${side} ${mlSkillCreate.action}/${mlSkillCreate.reason}`
              + ` ${mlSkillCreate.for.length} for / ${mlSkillCreate.against.length} against`
              + ` ${mlSkillCreate.unitsPre}u → ${mlSkillCreate.units}u`,
            );
          }
          if (mlSkillCreate.action !== 'EXEMPT') Object.assign(v8Stamps, mlSkillStamp(mlSkillCreate));
          // Moneyline wallet count, after the skill rule. NBA, NFL, CFB,
          // and NHL: a new moneyline with two or more trusted wallets on
          // the side is at least 3u under the dog cap, and one with fewer
          // is at most 2u. A 0 stays 0. An operator kill stays.
          const mlCountCreate = applyMlWalletCount({
            units: peakUnitsApplied,
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            side,
            positions,
            odds: stakeOdds ?? odds ?? null,
            killed: isOperatorKilled({ _id: docId }, side, null),
          });
          const ladderUnitsCreate = mlSkillCreate.applied ? mlSkillCreate.unitsPre : peakUnitsApplied;
          if (mlCountCreate.applied) {
            peakUnitsApplied = mlCountCreate.units;
            peakSnapshot.units = peakUnitsApplied;
            peakSnapshot.unitTier = unitTierLabel(peakUnitsApplied);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = peakUnitsApplied;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;
            console.log(
              `  ML-COUNT: ${docId} ${side} ${mlCountCreate.action}/${mlCountCreate.reason}`
              + ` ${mlCountCreate.count} trusted for`
              + ` ${mlCountCreate.unitsPre}u → ${mlCountCreate.units}u`,
            );
          }
          if (mlCountCreate.action !== 'EXEMPT') Object.assign(v8Stamps, mlWalletCountStamp(mlCountCreate));
          // Moneyline confirmation, after the skill rule and the wallet
          // count. A new moneyline that is not confirmed, and that the
          // ladder staked under 3.5u before those two, is written at 0 and
          // keeps grading. The NBA is left. An operator kill stays. The
          // lock stage and the path stamps stay as computed, the same as
          // the V12+ disable above.
          const mlConfirmCreate = applyMlConfirm({
            units: peakUnitsApplied,
            ladderUnits: ladderUnitsCreate,
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            side,
            positions,
            killed: isOperatorKilled({ _id: docId }, side, null),
          });
          if (mlConfirmMuted(mlConfirmCreate)) {
            peakUnitsApplied = 0;
            peakSnapshot.units = 0;
            peakSnapshot.unitTier = unitTierLabel(0);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = 0;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = 0;
            v8Stamps.mutedBy = ML_CONFIRM_MUTED_BY;
            if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
            healthStamp.status = 'MUTED';
            healthStamp.reasons = [
              `${ML_CONFIRM_REASON}:${mlConfirmCreate.reason}`,
              ...(healthStamp.reasons || []),
            ];
            console.log(
              `  ML-CONFIRM: ${docId} ${side} ${mlConfirmCreate.tier}`
              + ` trusted ${mlConfirmCreate.trustedFor.length}-${mlConfirmCreate.trustedAgainst.length}`
              + ` skilled ${mlConfirmCreate.skillFor.length}-${mlConfirmCreate.skillAgainst.length}`
              + ` ${mlConfirmCreate.unitsPre}u → 0u`,
            );
          }
          if (mlConfirmCreate.action !== 'EXEMPT') Object.assign(v8Stamps, mlConfirmStamp(mlConfirmCreate));
          // Moneyline agreement press, after the confirmation. A new
          // staked moneyline with two or more trusted wallets on the
          // side and an agreement score of +2 or more is written 1u up,
          // at most 5u, under the dog cap. It does not open a side. An
          // operator kill stays.
          const tapeAgree = pinnTapeFromMeta(
            gameMeta, { sport, gameKey }, marketType, side, { peak: { line } }, { meta },
          );
          const mlAgreeCreate = applyMlAgree({
            units: peakUnitsApplied,
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            side,
            positions,
            odds: stakeOdds ?? odds ?? null,
            pinnGame: tapeAgree.pinnGame,
            commenceMs: tapeAgree.commenceMs,
            nowMs: now,
            killed: isOperatorKilled({ _id: docId }, side, null),
          });
          if (mlAgreePressed(mlAgreeCreate)) {
            peakUnitsApplied = mlAgreeCreate.units;
            peakSnapshot.units = peakUnitsApplied;
            peakSnapshot.unitTier = unitTierLabel(peakUnitsApplied);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = peakUnitsApplied;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;
            console.log(
              `  ML-AGREE: ${docId} ${side} score ${mlAgreeCreate.score}`
              + ` (entry ${mlAgreeCreate.entry}, late ${mlAgreeCreate.late}, line ${mlAgreeCreate.line})`
              + ` ${mlAgreeCreate.unitsPre}u → ${mlAgreeCreate.units}u`,
            );
          }
          if (mlAgreeCreate.action !== 'EXEMPT') Object.assign(v8Stamps, mlAgreeStamp(mlAgreeCreate));
          // Moneyline star sort, after the agreement press. A new staked
          // moneyline whose one trusted wallet is a star in the sport is
          // written 1u up, at most 3u, under the dog cap; one with two or
          // more trusted wallets and a star on the side is written 1u up,
          // at most 5u; one whose one trusted wallet is below its own
          // prices there is written at 0 and keeps grading. The rescue of a 0u card comes from the
          // reconcile on the next scan. An operator kill stays.
          const mlStarCreate = applyMlStar({
            units: peakUnitsApplied,
            ladderUnits: v13MlCreate?.action === 'STAKE' ? (Number(v13MlCreate.units) || 0) : 0,
            boardCut: boardScoreMuted(boardCreate) && !mlConfirmWouldCancel(mlConfirmCreate),
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            side,
            positions,
            odds: stakeOdds ?? odds ?? null,
            created: true,
            killed: isOperatorKilled({ _id: docId }, side, null),
          });
          if (mlStarBoosted(mlStarCreate)) {
            peakUnitsApplied = mlStarCreate.units;
            peakSnapshot.units = peakUnitsApplied;
            peakSnapshot.unitTier = unitTierLabel(peakUnitsApplied);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = peakUnitsApplied;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;
            console.log(
              `  ML-STAR: ${docId} ${side} STRONG ${mlStarCreate.reason}`
              + ` (trusted ${mlStarCreate.trusted}, best level ${mlStarCreate.best})`
              + ` ${mlStarCreate.unitsPre}u → ${mlStarCreate.units}u`,
            );
          } else if (mlStarCancelled(mlStarCreate)) {
            peakUnitsApplied = 0;
            peakSnapshot.units = 0;
            peakSnapshot.unitTier = unitTierLabel(0);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = 0;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = 0;
            v8Stamps.mutedBy = ML_STAR_MUTED_BY;
            if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
            healthStamp.status = 'MUTED';
            healthStamp.reasons = [
              `${ML_STAR_REASON}:${mlStarCreate.reason}`,
              ...(healthStamp.reasons || []),
            ];
            console.log(
              `  ML-STAR: ${docId} ${side} WEAK lone level ${mlStarCreate.lone}`
              + ` ${mlStarCreate.unitsPre}u → 0u`,
            );
          }
          if (mlStarCreate.action !== 'EXEMPT') Object.assign(v8Stamps, mlStarStamp(mlStarCreate));
          // Moneyline pile sort, after the star sort. A new moneyline at
          // 1u to 3u with at most one trusted wallet on the side, not a
          // heavy favorite: with a star on the side that is not the
          // trusted wallet it is written 1u up, at most 4u, under the dog
          // cap; with no star on the side, at exactly 1u or in CS2, it is
          // written at 0 and keeps grading. An operator kill stays.
          const mlSortCreate = applyMlSort({
            units: peakUnitsApplied,
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            side,
            positions,
            odds: stakeOdds ?? odds ?? null,
            killed: isOperatorKilled({ _id: docId }, side, null),
          });
          if (mlSortBoosted(mlSortCreate)) {
            peakUnitsApplied = mlSortCreate.units;
            peakSnapshot.units = peakUnitsApplied;
            peakSnapshot.unitTier = unitTierLabel(peakUnitsApplied);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = peakUnitsApplied;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;
            console.log(
              `  ML-SORT: ${docId} ${side} BOOST ${mlSortCreate.reason}`
              + ` (trusted ${mlSortCreate.trusted}, second-wallet stars ${mlSortCreate.second.length})`
              + ` ${mlSortCreate.unitsPre}u → ${mlSortCreate.units}u`,
            );
          } else if (mlSortCancelled(mlSortCreate)) {
            peakUnitsApplied = 0;
            peakSnapshot.units = 0;
            peakSnapshot.unitTier = unitTierLabel(0);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = 0;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = 0;
            v8Stamps.mutedBy = ML_SORT_MUTED_BY;
            if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
            healthStamp.status = 'MUTED';
            healthStamp.reasons = [
              `${ML_SORT_REASON}:${mlSortCreate.reason}`,
              ...(healthStamp.reasons || []),
            ];
            console.log(
              `  ML-SORT: ${docId} ${side} CANCEL ${mlSortCreate.reason}`
              + ` (trusted ${mlSortCreate.trusted}, no star)`
              + ` ${mlSortCreate.unitsPre}u → 0u`,
            );
          }
          if (mlSortCreate.action !== 'EXEMPT') Object.assign(v8Stamps, mlSortStamp(mlSortCreate));
          // Moneyline consensus tier, last on a new moneyline. NHL, NBA,
          // NFL, CFB, and CS2: a staked side with 4 or more trusted
          // wallets net (no sport filter) is written at least 4u under
          // the dog cap, and a side under +4 that the steps after the
          // ladder lifted to 4u or more is written at 3u. A card the
          // ladder itself sized at 4u or more is left. A 0 stays 0. An
          // operator kill stays.
          const mlConsensusCreate = applyMlConsensus({
            units: peakUnitsApplied,
            ladderUnits: v13MlCreate?.action === 'STAKE' ? (Number(v13MlCreate.units) || 0) : 0,
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            side,
            positions,
            odds: stakeOdds ?? odds ?? null,
            killed: isOperatorKilled({ _id: docId }, side, null),
          });
          if (mlConsensusMoved(mlConsensusCreate)) {
            peakUnitsApplied = mlConsensusCreate.units;
            peakSnapshot.units = peakUnitsApplied;
            peakSnapshot.unitTier = unitTierLabel(peakUnitsApplied);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = peakUnitsApplied;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;
            console.log(
              `  ML-CONSENSUS: ${docId} ${side} ${mlConsensusCreate.action}/${mlConsensusCreate.reason}`
              + ` (trusted ${mlConsensusCreate.for.length}-${mlConsensusCreate.against.length})`
              + ` ${mlConsensusCreate.unitsPre}u → ${mlConsensusCreate.units}u`,
            );
          }
          if (mlConsensusCreate.action !== 'EXEMPT') Object.assign(v8Stamps, mlConsensusStamp(mlConsensusCreate));
        }
        // Spread and total star sort, last on a new spread or total. A
        // staked card with a moneyline star in the sport on the side and
        // none against is written 1u up, at most 4u, under the dog cap
        // and the 6u team cap. A staked card that did not come from the
        // trusted list path and has no star on the side is written at 0
        // and keeps grading. An operator kill stays.
        if (marketType === 'SPREAD' || marketType === 'TOTAL') {
          stSortCreate = applyStSort({
            units: peakUnitsApplied,
            pickDate: TARGET_DATE,
            sport,
            market: marketType,
            side,
            positions: marketType === 'TOTAL' ? totalLadderPositions(sport, gameKey, positions) : positions,
            odds: stakeOdds ?? odds ?? null,
            tier: hcStakeTierCreate,
            listStaked: trustedSpreadCreate?.action === 'STAKE' || trustedTotalCreate?.action === 'STAKE',
            sisterUnits: marketType === 'SPREAD' ? boardScanCard(sport, gameKey, 'ML', side)?.units ?? null : null,
            killed: isOperatorKilled({ _id: docId }, side, null),
          });
          if (stSortBoosted(stSortCreate)) {
            peakUnitsApplied = stSortCreate.units;
            peakSnapshot.units = peakUnitsApplied;
            peakSnapshot.unitTier = unitTierLabel(peakUnitsApplied);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = peakUnitsApplied;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = peakUnitsApplied;
            console.log(
              `  ST-SORT: ${docId} ${side} BOOST ${stSortCreate.reason}`
              + ` (stars ${stSortCreate.stars.length}-${stSortCreate.against.length})`
              + ` ${stSortCreate.unitsPre}u → ${stSortCreate.units}u`,
            );
          } else if (stSortCancelled(stSortCreate)) {
            peakUnitsApplied = 0;
            peakSnapshot.units = 0;
            peakSnapshot.unitTier = unitTierLabel(0);
            if (v8Stamps.v8_agsUnitsApplied != null) v8Stamps.v8_agsUnitsApplied = 0;
            if (v8Stamps.v8_agsV12UnitsApplied != null) v8Stamps.v8_agsV12UnitsApplied = 0;
            v8Stamps.mutedBy = ST_SORT_MUTED_BY;
            if (v8Stamps.v8_rescuedBy != null) delete v8Stamps.v8_rescuedBy;
            healthStamp.status = 'MUTED';
            healthStamp.reasons = [
              `${ST_SORT_REASON}:${stSortCreate.reason}`,
              ...(healthStamp.reasons || []),
            ];
            console.log(
              `  ST-SORT: ${docId} ${side} CANCEL ${stSortCreate.reason}`
              + ` (tier ${hcStakeTierCreate ?? '∅'}, no star)`
              + ` ${stSortCreate.unitsPre}u → 0u`,
            );
          }
          if (stSortCreate.action !== 'EXEMPT') Object.assign(v8Stamps, stSortStamp(stSortCreate));
        }
        // The cards built later in this pass read this one.
        const boardScanKey = `${sport}|${gameKey}|${marketType}`;
        scanCreatedSides.set(boardScanKey, {
          ...(scanCreatedSides.get(boardScanKey) || {}),
          [side]: { superseded: false, v8_trustFor: v8Stamps.v8_trustFor ?? null, v8_trustAg: v8Stamps.v8_trustAg ?? null },
        });
        scanBoardCards.set(`${boardScanKey}|${side}`, {
          units: peakUnitsApplied,
          unitsPre: boardCreate.action === 'EXEMPT' ? peakUnitsApplied : boardCreate.unitsPre,
          // A stake the early move or the star sort took to 0 does not
          // hold the other team's card off the board.
          unitsRule: earlyMoveMuted(earlyMoveCreate) || stSortCancelled(stSortCreate)
            ? 0
            : boardCreate.action === 'EXEMPT' ? peakUnitsApplied : boardCreate.unitsRule,
          rescue: false,
          manual: false,
          team: boardCreate.read?.teamScore ?? null,
        });
      }
      newSides[side] = {
        team: team || side,
        lockStage: 'LOCKED',
        promotedBy,
        promotedAt: now,
        promotedRegime: 'PREGAME',
        contribTier: finalTier,
        // peak + lock both stamped with the same snapshot. The render's
        // lockOddsValid path reads lock.odds; if we only set peak the
        // dashboard would still fall through to `cardOdds = 0` for the
        // first cycle.
        peak: peakSnapshot,
        lock: { ...peakSnapshot, lockedAt: now },
        maxEV: 0,
        maxEVAt: now,
        // Canonical bet size — same source of truth used by grader and dashboard.
        finalUnits: peakUnitsApplied,
        _unitsBeforeTop3: top3PolicyCreate?.unitsBefore ?? null,
        _tierBeforeTop3: top3PolicyCreate?.tierBefore ?? null,
        _unitsBeforeDoor: unitsBeforeDoor,
        _tierBeforeDoor: tierBeforeDoor,
        _unitsBeforeGap: unitsBeforeGap,
        _tierBeforeGap: tierBeforeGap,
        status: 'PENDING',
        result: { outcome: null, profit: null, gradedAt: null },
        // Flag so we know this came from the cron auto-create path.
        cronCreated: true,
        cronCreatedAt: now,
        // CRITICAL: ghost recovery merge:true's onto a side that was earlier
        // superseded in a v12 live side-flip. If we omit these, Firestore
        // keeps superseded:true and Locked Picks hides the brand-new TOP
        // (Phillies ML 2026-07-16 — create logged 5.4u TOP, UI showed nothing).
        superseded: false,
        supersededAt: admin.firestore.FieldValue.delete(),
        supersededReason: admin.firestore.FieldValue.delete(),
        supersededFlipTo: admin.firestore.FieldValue.delete(),
        ...v8Stamps,
        health: healthStamp,
      };
      created.push({
        col, docId, side, route: promotedBy,
        ags: agsValue, agsTotal: agsProvenTotal,
        agsV12: scoreV12, agsV12Tier: finalTier,
        hcStakeTier: hcStakeTierCreate,
        peakStars, peakUnits: peakUnitsApplied, team,
      });
    }
    const beforeTop3 = new Map();
    const beforeRaise = new Map();
    for (const [side, me] of Object.entries(newSides)) {
      beforeTop3.set(side, { units: me._unitsBeforeTop3, tier: me._tierBeforeTop3 });
      beforeRaise.set(side, {
        door: me._unitsBeforeDoor,
        doorTier: me._tierBeforeDoor,
      });
      delete me._unitsBeforeTop3;
      delete me._tierBeforeTop3;
      delete me._unitsBeforeDoor;
      delete me._tierBeforeDoor;
      delete me._unitsBeforeGap;
      delete me._tierBeforeGap;
    }
    for (const side of Object.keys(newSides)) {
      const me = newSides[side];
      const before = beforeTop3.get(side)?.units;
      const tierBefore = beforeTop3.get(side)?.tier;
      const raised = me.v8_hcStakeTier === TOP3_PICK_STAKE_TIER
        && before != null
        && before + 0.001 < Number(me.finalUnits);
      if (!raised) continue;
      const opp = { home: 'away', away: 'home', over: 'under', under: 'over' }[side] || '';
      const other = opp ? newSides[opp] : null;
      const otherBefore = beforeTop3.get(opp)?.units;
      const otherIsRealPick = other && Number(other.finalUnits) > 0 && otherBefore !== 0;
      const otherUnits = Math.max(
        otherIsRealPick ? Number(other.finalUnits) : 0,
        Number(existingSideUnits?.get(`${col}|${docId}|${opp}`)) || 0,
      );
      if (!(otherUnits > 0)) continue;
      if (!(before > 0)) {
        delete newSides[side];
        console.log(`  TOP3 mute: ${docId} ${side} (pick on ${opp} ${otherUnits}u)`);
        continue;
      }
      me.finalUnits = before;
      me.v8_agsV12UnitsApplied = before;
      if (tierBefore) me.v8_hcStakeTier = tierBefore;
      if (me.v8_rescuedBy === TOP3_PICK_RESCUED_BY) delete me.v8_rescuedBy;
      delete me.v8_top3Pick;
      delete me.v8_top3PickUnits;
      delete me.v8_top3PickBestSr;
      delete me.v8_top3PickWallets;
      console.log(`  TOP3 mute: ${docId} ${side} back to ${before}u (pick on ${opp})`);
    }
    for (const side of Object.keys(newSides)) {
      const me = newSides[side];
      const prior = beforeRaise.get(side) || {};
      const doorBefore = Number(prior.door);
      const finalUnits = Number(me.finalUnits);
      const opened = !(doorBefore > 0) && finalUnits > 0;
      const raised = doorBefore > 0 && finalUnits > doorBefore + 0.001;
      if (!opened && !raised) continue;
      // A total the trusted total path staked is the ladder's bet. The
      // path already zeroed the other side, so an older stake stored there
      // (or its units before the path ran) does not drop or shrink it.
      if (me.v8_trustedTotalAction === 'STAKE') continue;
      const opp = { home: 'away', away: 'home', over: 'under', under: 'over' }[side] || '';
      const otherDoor = Number(beforeRaise.get(opp)?.door);
      const stored = Number(existingSideUnits?.get(`${col}|${docId}|${opp}`)) || 0;
      if (!(otherDoor > 0 || stored > 0)) continue;
      if (opened) {
        delete newSides[side];
        console.log(`  OPP mute: ${docId} ${side} (pick on ${opp})`);
        continue;
      }
      me.finalUnits = doorBefore;
      me.v8_agsV12UnitsApplied = doorBefore;
      if (prior.doorTier) me.v8_hcStakeTier = prior.doorTier;
      if (me.v8_rescuedBy === ML_DOOR_RESCUE_BY || me.v8_rescuedBy === GAP_LEAD_RESCUED_BY) {
        delete me.v8_rescuedBy;
      }
      delete me.v8_mlDoorAction;
      delete me.v8_mlDoorReason;
      delete me.v8_mlDoorTiming;
      delete me.v8_mlDoorMargin;
      delete me.v8_unitsPreMlDoor;
      delete me.v8_gapLead;
      delete me.v8_gapLeadAction;
      delete me.v8_gapLeadUnits;
      delete me.v8_gapLeadOurs;
      delete me.v8_gapLeadOther;
      delete me.v8_gapLeadMargin;
      delete me.v8_gapLeadWallets;
      console.log(`  OPP mute: ${docId} ${side} back to ${doorBefore}u (pick on ${opp})`);
    }
    if (Object.keys(newSides).length === 0) continue;

    // One side per market: when PRESS-M built the mirror side, the V12 side
    // it mirrors is written superseded (0u record kept, card hidden) — the
    // same shape the reconcile flip leaves behind on an existing doc.
    {
      const mirrorSide = Object.entries(newSides)
        .find(([, s]) => s.v8_pressMirror?.fires === true && Number(s.finalUnits) > 0);
      if (mirrorSide) {
        for (const [k, s] of Object.entries(newSides)) {
          if (k === mirrorSide[0] || Number(s.finalUnits) > 0) continue;
          s.superseded = true;
          s.supersededAt = now;
          s.supersededReason = PRESS_M_SUPERSEDED_REASON;
          s.supersededFlipTo = mirrorSide[0];
          console.log(`  PRESS-M: ${docId} ${k} written superseded (${PRESS_M_SUPERSEDED_REASON} → ${mirrorSide[0]})`);
        }
      }
    }

    // Both-sides analytical sidecar — purely documentary. Lets us later
    // analyze "we locked side A with AGS=+X; what was side B's AGS?"
    // without rerunning calibration on historical positions. Lives on
    // the doc top-level (NOT inside `sides`), is updated every cycle by
    // the post-reconcile refresh pass below, and is never read by
    // sizing / lock-promote / grader code paths.
    if (docAlready) {
      if (!writes.has(col)) writes.set(col, []);
      writes.get(col).push({
        docId,
        payload: { sides: newSides, lastSyncAt: now },
        mergeSide: true,
      });
      continue;
    }
    const bothSidesAtCreate = computeBothSidesAnalytics(
      positions, marketType, sport, walletProfiles, agsCalibration, isProvenFn, isHcEligibleFn, walletStatsFn, walletPriorStatsFn,
    );
    const docPayload = {
      date: TARGET_DATE,
      sport,
      gameKey,
      away: meta.away,
      home: meta.home,
      commenceTime: meta.commenceTime,
      lockType: 'PREGAME',
      // Doc-level marketType — mirrors the browser's syncSpread/Total
      // payload. The dashboard's BetHistoryPanel and pick-card render
      // both branch on marketType; missing field rendered as "?" before.
      marketType: marketType === 'SPREAD' ? 'spread'
        : marketType === 'TOTAL' ? 'total'
        : 'ml',
      sides: newSides,
      status: 'PENDING',
      result: { awayScore: null, homeScore: null, winner: null },
      source: 'cron-auto-create',
      createdAt: now,
      lastSyncAt: now,
    };
    if (bothSidesAtCreate) {
      docPayload.agsBothSides = { ...bothSidesAtCreate, updatedAt: now };
    }
    if (!writes.has(col)) writes.set(col, []);
    writes.get(col).push({ docId, payload: docPayload });
  }

  if (!dryRun) {
    // Race-safety: existingDocIds is a snapshot from the start of the run.
    // Between then and now the browser may have created the doc with full
    // peak data (line, odds, book, walletProfile, evEdge…). If we batch-set
    // our payload over it, even with merge:true, any explicit null we write
    // (e.g. peak.line=null when Pinnacle has no spread number for the game
    // yet) will clobber the browser's good value — that's exactly the
    // "delete → comes back perfect → later overwritten with null" bug.
    //
    // Per-doc fresh existence check closes the race. We pay one extra read
    // per missing-pick candidate, which is cheap (handful per cycle).
    for (const [col, items] of writes) {
      const filtered = [];
      for (const w of items) {
        const ref = db.collection(col).doc(w.docId);
        const cur = await ref.get();
        if (cur.exists && w.mergeSide) {
          const cd = cur.data() || {};
          const incoming = w.payload.sides || {};
          const kept = {};
          for (const [k, sidePayload] of Object.entries(incoming)) {
            const curSide = cd.sides?.[k];
            if (curSide && !curSide.superseded && Number(curSide.finalUnits) > 0) continue;
            kept[k] = sidePayload;
          }
          if (Object.keys(kept).length === 0) continue;
          w.payload.sides = kept;
          filtered.push(w);
          continue;
        }
        if (cur.exists) {
          // Ghost-doc recovery — if the doc exists but has zero live (non-
          // superseded) sides, treat it as a missing-side candidate and
          // let the merge:true write below repopulate sides. Without this,
          // a doc that lost its side(s) to a writer race is permanently
          // stranded with sides:{} and the LOCKED pick disappears from
          // the dashboard for the rest of the day.
          const cd = cur.data() || {};
          const sideEntries = Object.entries(cd.sides || {});
          const liveSides = sideEntries.filter(([, sd]) => sd && !sd.superseded);
          const isGhost = cd.status !== 'COMPLETED' && liveSides.length === 0;
          if (isGhost) {
            console.warn(`  ↻ Ghost-doc recovery: ${col}/${w.docId} exists with 0 live sides — re-stamping`);
            filtered.push(w);
            continue;
          }
          // Browser (or another writer) beat us to it — leave it alone.
          // Strip from `created` so the cron log doesn't lie about it.
          for (let i = created.length - 1; i >= 0; i--) {
            if (created[i].col === col && created[i].docId === w.docId) {
              skipped.push({ docId: w.docId, col, side: created[i].side, reason: 'race_existed_at_write' });
              created.splice(i, 1);
            }
          }
          continue;
        }
        filtered.push(w);
      }
      if (filtered.length === 0) continue;
      const batch = db.batch();
      for (const w of filtered) {
        batch.set(db.collection(col).doc(w.docId), w.payload, { merge: true });
      }
      await batch.commit();
    }
  }

  return { created, skipped, writes };
}

// ── Main sync logic per side ───────────────────────────────────────────────
/**
 * True when a SPREAD side's lock.odds looks like ML bleed / the -110 default
 * rather than real run-line juice. Peak or live Pinnacle spread odds are the
 * recovery source.
 */
function spreadLockLooksLikeMlBleed(lockOdds, peakOdds, spreadOdds, mlOdds) {
  if (lockOdds == null || !Number.isFinite(lockOdds)) return false;
  // Classic create-time default: lock stamped -110 while peak/spread is not.
  if (lockOdds === -110 && peakOdds != null && peakOdds !== -110) return true;
  if (lockOdds === -110 && spreadOdds != null && spreadOdds !== -110) return true;
  // Lock equals the ML price for this side, but Pinnacle's spread juice differs.
  if (mlOdds != null && lockOdds === mlOdds && spreadOdds != null
      && Math.abs(spreadOdds - mlOdds) >= 20) {
    return true;
  }
  return false;
}

function reconcileSide({ sd, side, pick, mkt, group, walletProfiles, now, force, agsCalibration, isProvenFn, isHcEligibleFn, walletStatsFn, walletPriorStatsFn, gameMeta = null, sportWinnerBoards = null, clvLedger = null, qConvMuteThr = null, pathBlendPriors = null, expWinPriors = null }) {
  const pickDate = pick.date || TARGET_DATE;
  const sport = pick.sport;
  const lockStage = sd.lockStage || null;
  const currentStatus = sd.health?.status || sd.status || pick.status || null;

  // Gate: never touch graded/completed picks.
  if (pick.status === 'COMPLETED' || currentStatus === 'COMPLETED') {
    return { skipped: true, reason: 'completed' };
  }

  // Gate: SHADOW sides with prior lock data are still processed so a
  // recovered pick can re-promote LOCKED → SHADOW → LOCKED in lock-step
  // with live AGS-U each cycle (pre-T-15).
  const isReprommotable = lockStage === 'SHADOW' && (sd.lock || sd.peak);
  const isStakeSide = lockStage === 'LOCKED' || lockStage === 'LEAN' || isReprommotable;

  // Gate: T-15 freeze. Once we're inside 15 min of commenceTime the doc is
  // a record of what was true at lock-in time and never moves again. --force
  // overrides for one-shot stuck-state repairs only.
  // Metric-only sides (opposite / never-locked) also freeze — last stamp sticks.
  let ct = null;
  if (pick.commenceTime != null) {
    if (typeof pick.commenceTime === 'number' && Number.isFinite(pick.commenceTime)) {
      ct = pick.commenceTime > 0 && pick.commenceTime < 1e12
        ? pick.commenceTime * 1000
        : pick.commenceTime;
    } else if (pick.commenceTime?.toMillis) ct = pick.commenceTime.toMillis();
    else if (pick.commenceTime?._seconds) ct = pick.commenceTime._seconds * 1000;
    else if (pick.commenceTime instanceof Date) ct = pick.commenceTime.getTime();
    else if (typeof pick.commenceTime === 'string') ct = new Date(pick.commenceTime).getTime();
  }
  if (ct != null && now >= ct - T_MINUS_15_MIN_MS && !force) {
    if (!isStakeSide) {
      return { skipped: true, reason: 'within_t_minus_15' };
    }
    // T-15 rescue stamp — surface the LOCKED/LEAN side with undefined
    // finalUnits to the caller as a special return code; the caller
    // owns the Firestore write (reconcileSide is intentionally NOT
    // async so it can stay a pure compute function). The rescue patch
    // forces finalUnits=0 + v8_agsTier='FADE' so the grader never sees
    // an undefined-units side; that's the PIT@ATL bug.
    if ((lockStage === 'LOCKED' || lockStage === 'LEAN')
        && (sd.finalUnits == null || !Number.isFinite(sd.finalUnits))) {
      return {
        skipped: true,
        reason: 'within_t_minus_15_needs_rescue',
        rescuePatch: {
          finalUnits: 0,
          v8_agsTier: 'FADE',
          v8_agsV12Tier: 'FADE',
          v8_hcStakeTier: 'FADE',
          v8_agsV12UnitsApplied: 0,
          v8_agsUnitsApplied: 0,
          _frozenFinalUnitsRescue: {
            at: now,
            reason: 'undefined_finalUnits_at_t_minus_15',
            priorLockStage: lockStage,
            priorAgsV12: sd.v8_agsV12 ?? null,
          },
        },
      };
    }
    return { skipped: true, reason: 'within_t_minus_15' };
  }

  // ─── Metric-only pass (non-LOCKED / non-LEAN sides) ────────────────────
  // Opposite sides, monitoring stubs, and never-promoted sides still get the
  // full EDGE / netCLV / Tape stamp so analysis never needs a rebuild.
  // Does NOT touch units, lockStage, health, or stake tier.
  if (!isStakeSide) {
    const liveWdMeta = Array.isArray(group) && group.length > 0
      ? mapPositionsToStakeWalletDetails(group, sport, walletProfiles, mkt)
      : null;
    const frozenWdMeta = sd.peak?.v8Scoring?.walletDetails || sd.lock?.v8Scoring?.walletDetails || null;
    const wdMeta = (liveWdMeta && liveWdMeta.length > 0) ? liveWdMeta : frozenWdMeta;
    if (!Array.isArray(wdMeta) || wdMeta.length === 0 || !isV121Eligible(pickDate)) {
      return { skipped: true, reason: 'not_locked_or_lean' };
    }
    const skill = buildSkillFeatureBundle({
      wd: wdMeta, side, sport, pickDate, walletProfiles, sportWinnerBoards, clvLedger,
    });
    let skillScoreV12 = null;
    if (walletPriorStatsFn && agsCalibration) {
      const aggV12 = aggregateSideV12(wdMeta, side, pick.sport, walletPriorStatsFn);
      if (aggV12) {
        const r = computeAgsV12(aggV12, agsCalibration);
        if (r && Number.isFinite(r.agsV12)) skillScoreV12 = r.agsV12;
      }
    }
    const patch = {};
    const qConvMeta = computeQConv(wdMeta, side, sport, walletProfiles);
    const metaOdds = sd.peak?.odds ?? sd.lock?.odds ?? null;
    applySkillFeatureStamps(patch, skill, now, {
      qConv: qConvMeta,
      qConvThr: qConvMuteThr,
      qConvAction: null, // skill-only path does not resize
      blendTier: sd.v8_hcStakeTier || null,
      pathBlendPriors,
      sideOdds: metaOdds,
      stakeUnits: sd.finalUnits ?? 0,
      expWinPriors,
      ...pinnTapeFromMeta(gameMeta, pick, mkt, side, sd),
    });
    // Diagnostic score on this side (even if never staked) — analysis key.
    if (skillScoreV12 != null) {
      patch.v8_skillAgsV12 = skillScoreV12;
    }
    const scoreDrift = skillScoreV12 != null
      && (sd.v8_skillAgsV12 == null || Math.abs((sd.v8_skillAgsV12 || 0) - skillScoreV12) >= 0.01);
    const tapeGrew = (patch.v8_ticketTapeLog?.length || 0) > ((sd.v8_ticketTapeLog || []).length);
    const drifted = skillStampsDrifted(sd, skill, {
      qConv: qConvMeta,
      blendWr: patch.v8_blendWr,
      expWin: patch.v8_expWin,
    }) || scoreDrift || tapeGrew;
    if (!drifted) {
      return { skipped: true, reason: 'not_locked_or_lean_no_skill_drift' };
    }
    return {
      skipped: false,
      wrote: true,
      patch,
      changes: [
        `SKILL-FEATURES: E=${skill.edge == null ? '—' : Number(skill.edge).toFixed(1)} `
        + `net=${skill.netMeanPrior == null ? '—' : Number(skill.netMeanPrior).toFixed(1)} `
        + `tape=${skill.tape == null ? '—' : Number(skill.tape).toFixed(2)} `
        + `bucket=${skill.edgeNetBucket}`
        + (skillScoreV12 != null ? ` score=${skillScoreV12.toFixed(2)}` : ''),
      ],
      live: null,
      census: {
        skillOnly: true,
        edge: skill.edge,
        net: skill.netMeanPrior,
        tape: skill.tape,
        edgeNetBucket: skill.edgeNetBucket,
        skillAgsV12: skillScoreV12,
        wdCount: wdMeta.length,
        stakeTier: sd.v8_hcStakeTier || null,
        units: sd.finalUnits ?? 0,
      },
      expectedStatus: currentStatus,
      expectedReason: 'skill_features_only',
      expectedTier: null,
      expectedUnits: sd.finalUnits ?? 0,
      expectedLockStage: lockStage,
      lockStageReason: null,
      agsuDemoted: false,
      agsuPromoted: false,
    };
  }

  // Reconstruct live wallet consensus — Δw / Δq / HC margin computed
  // for diagnostic stamping ONLY. AGS-U is the sole decision input.
  const live = computeWalletConsensus(group, side, sport, walletProfiles);

  // ─── AGS-U — recompute from current walletDetails every cycle ─────────
  // Reads frozen walletDetails[] from peak.v8Scoring (fall back to
  // lock.v8Scoring) and aggregates with the HC subset. v12 is now the
  // authoritative gate; v11 is computed in parallel and stamped for
  // back-compat / drift tracking.
  let agsResult = null;
  let agsV12Result = null;
  // ─── v12 SCORE now reads LIVE positions (cron-authoritative) ───────────
  // Previously this read ONLY the create-time-frozen snapshot. In cron-only
  // operation (the browser is read-only in production) that meant the v12
  // score never updated after lock — a 7 AM lock on a single wallet stayed
  // frozen all day while money piled in on the other side (Tampa Bay Rays /
  // LAD 2026-06-15: ELITE +0.99 frozen on 1 wallet, blind to a $17.4K
  // CONFIRMED conviction bet on the Dodgers). HC margin already reconstructs
  // from `group` live every cycle; the SCORE now does too, so both react to
  // the same live truth. Falls back to the frozen snapshot only when the
  // live group is empty (scanner gap / freshness prune wiped it), preserving
  // prior behavior for that edge. The T-15 freeze above still applies, so the
  // last pre-T-15 live re-score is what locks in near game time.
  const liveWd = Array.isArray(group) && group.length > 0
    ? mapPositionsToStakeWalletDetails(group, sport, walletProfiles, mkt)
    : null;
  const frozenWd = sd.peak?.v8Scoring?.walletDetails || sd.lock?.v8Scoring?.walletDetails || null;
  const wd = (liveWd && liveWd.length > 0) ? liveWd : frozenWd;
  if (Array.isArray(wd) && wd.length > 0 && agsCalibration) {
    if (isProvenFn) {
      const agg = aggregateSideProven(wd, side, pick.sport, isProvenFn, isHcEligibleFn, walletStatsFn);
      if (agg) agsResult = computeAgs(agg, agsCalibration);
    }
    if (walletPriorStatsFn) {
      const aggV12 = aggregateSideV12(wd, side, pick.sport, walletPriorStatsFn);
      if (aggV12) agsV12Result = computeAgsV12(aggV12, agsCalibration);
    }
  }
  const agsValueLive = agsResult && Number.isFinite(agsResult.ags) ? agsResult.ags : null;
  const agsTotalProven = agsResult ? (agsResult.provenForCount || 0) + (agsResult.provenAgCount || 0) : 0;
  const scoreV12Live = agsV12Result && Number.isFinite(agsV12Result.agsV12) ? agsV12Result.agsV12 : null;

  // ─── v12 live side-flip detection (cron-authoritative) ─────────────────
  // If THIS side has gone non-positive on live data but the OPPOSITE side is
  // now the live-best with a positive score, the original lock is on the
  // WRONG side — it was locked early (e.g. 7 AM) before the sharp money
  // arrived on the other side. We supersede this side; the same-cycle
  // ghost-recovery + create-missing pass then rebuilds the live-best side
  // from current positions (reusing all the battle-tested side construction).
  // Conservative by design (no flapping): only fires when this side is ≤ 0
  // AND a different side is > 0, and only when we actually have live
  // positions to trust. We're already past the T-15 freeze gate here.
  // ─── PRESS-M — this side as the mirror of a muted V12 side ─────────────
  // Evaluated before the flip so a live mirror is not superseded by the
  // very V12 side it mirrors. Siblings read from the doc (units they carry)
  // and from the same live walletDetails (what their ladder would give).
  let pressMirror = null;
  let pressMirrorShape = null;
  const pressMirrorEligible = isPressMirrorLive(pickDate) && Array.isArray(wd) && wd.length > 0;
  if (pressMirrorEligible && !(Number.isFinite(scoreV12Live) && scoreV12Live > 0)) {
    pressMirrorShape = evaluatePressLadder({
      walletDetails: wd, side, sport: pick.sport, marketType: mkt, walletProfiles, sideOdds: null, steamOn: false,
    });
    pressMirror = evaluatePressMirror({
      shapeEval: pressMirrorShape,
      scoreV12: scoreV12Live,
      siblings: pressMirrorSiblings({
        wd, side, sport: pick.sport, mkt, walletProfiles, walletPriorStatsFn, sideDocs: pick.sides || null,
      }),
    });
  }
  const pressMirrorFires = !!(pressMirror && pressMirror.fires);

  let flipSupersede = false;
  let flipToSide = null;
  if (!pressMirrorFires && liveWd && liveWd.length > 0 && (scoreV12Live == null || scoreV12Live <= 0)) {
    const flipSides = mkt === 'TOTAL' ? ['over', 'under']
      : pick.sport === 'SOC' ? ['away', 'home', 'draw'] : ['away', 'home'];
    let bestOtherScore = -Infinity;
    for (const s of flipSides) {
      if (s === side) continue;
      const aggO = aggregateSideV12(liveWd, s, pick.sport, walletPriorStatsFn);
      const sc = aggO && Number.isFinite(aggO.score) ? aggO.score : null;
      if (sc != null && sc > bestOtherScore) { bestOtherScore = sc; flipToSide = s; }
    }
    if (bestOtherScore > 0) flipSupersede = true;
  }

  // v12 health gate is authoritative: score ≤ 0 → MUTED, score > 0 → ACTIVE.
  // v11 health is computed in parallel only for diagnostic purposes — its
  // result is not consulted for any decision.
  const baseHealth = evaluateBaseHealthV12({ scoreV12: scoreV12Live });
  const baseHealthV11Diagnostic = evaluateBaseHealth({
    ags: agsValueLive,
    agsProvenTotal: agsTotalProven,
    calibration: agsCalibration,
  });

  // Early CONFIRMED slices — may reactivate an AGS-muted side (Action winners
  // with cold featured flat used to stay MUTED/SHADOW forever).
  const confirmedQ1SliceEarly = (isV121Eligible(pickDate) && Array.isArray(wd) && wd.length > 0
    && isConfirmedQ1PromoteLive(pickDate))
    ? computeConfirmedQ1Sized(wd, side, pick.sport, walletProfiles, FLAT_DOLLAR_Q_BY_SPORT,
      q1HardForOpts(wd, side, pick.sport, mkt, pickDate, walletProfiles))
    : {
      qualifies: false, forQ1Sized: 0, bestSize: null, targetUnits: CONFIRMED_Q1_UNITS, wallets: [],
    };
  const confirmedUnoppSliceEarly = (isV121Eligible(pickDate) && Array.isArray(wd) && wd.length > 0
    && isConfirmedUnoppPromoteLive(pickDate))
    ? computeConfirmedUnoppSized(wd, side, pick.sport, walletProfiles, {
      minSize: CONFIRMED_UNOPP_MIN_SIZE,
    })
    : { qualifies: false, forSized: 0, agConfirmed: 0, bestSize: null, wallets: [] };

  // No hysteresis. Whatever evaluateBaseHealthV12 says this cycle is what
  // we write. ACTIVE ↔ MUTED is free to flip every cycle until T-15 —
  // except CONFIRMED-Q1 / UNOPP may force ACTIVE through an AGS mute.
  let appliedStatus = baseHealth.status;
  let appliedReason = baseHealth.reason;
  let mutedByAgs = appliedReason === 'agsv12_mute_below_zero'
                  || appliedReason === 'no_agsv12_signal';
  if (mutedByAgs && !flipSupersede) {
    if (pressMirrorFires) {
      appliedStatus = 'ACTIVE';
      appliedReason = 'press_m_ags_bypass';
      mutedByAgs = false;
    } else if (confirmedQ1BypassesAgsCreateGate(confirmedQ1SliceEarly.qualifies, scoreV12Live)) {
      appliedStatus = 'ACTIVE';
      appliedReason = 'confirmed_q1_ags_bypass';
      mutedByAgs = false;
    } else if (confirmedUnoppBypassesAgsCreateGate(confirmedUnoppSliceEarly.qualifies, scoreV12Live)) {
      appliedStatus = 'ACTIVE';
      appliedReason = 'confirmed_unopp_ags_bypass';
      mutedByAgs = false;
    }
  }

  // Compute tier / stars / units — all derived from the v12 score now.
  const liveTier = agsV12Result ? agsV12Result.tier : 'FADE';
  const liveStars = starsFromTierV12(liveTier);
  const sideOdds = sd.peak?.odds ?? sd.lock?.odds ?? null;
  // Book on the card. sideOdds stays the receipt for the rest of the ladder.
  const stakeOdds = stakePriceOdds({
    stampedOdds: sideOdds,
    bookOnLine: sd.peak?.pinnacleOdds ?? sd.lock?.pinnacleOdds ?? sd.pinnacleOdds ?? null,
    oddsSource: sd.peak?.oddsSource ?? sd.lock?.oddsSource ?? null,
    bookLabel: sd.peak?.book ?? sd.lock?.book ?? null,
  });
  const liveUnits = appliedStatus === 'ACTIVE'
    ? unitsFromAgsV12(scoreV12Live, sideOdds, agsCalibration)
    : 0;
  // Sizing multiplier stamps (informational only; v8_agsUnitsMult is the
  // v11 multiplier, v8_agsV12UnitsRaw is the v12 ladder value pre-cap).
  const agsUnitsMult = agsValueLive != null
    ? agsSizeMultiplier(agsValueLive, agsCalibration)
    : 0;
  const agsV12UnitsRaw = scoreV12Live != null
    ? agsV12SizeMultiplier(scoreV12Live, agsCalibration)
    : 0;
  const liveUnitsPreAgs = (mkt === 'SPREAD' || mkt === 'TOTAL') ? BASE_UNITS_SPREAD_TOTAL : BASE_UNITS_ML;

  // ─── v12.1 HC-margin staking overlay (going-forward) ──────────────────
  // When the pick is on/after V12_1_EFFECTIVE_FROM, the STAKE + product tier
  // come from the HC margin (SUPER/TOP/CONFIRMED/MONITORING) rather than the
  // score quintile. liveTier (score quintile) is preserved as a diagnostic on
  // v8_agsV12Tier; v8_hcStakeTier carries the new product tier and finalUnits
  // reflects the HC-based size. Pre-cutover picks keep the score ladder.
  const v121Eligible = isV121Eligible(pickDate);
  let hcStakeTier = null;
  let finalUnitsApplied = liveUnits;
  if (v121Eligible && appliedStatus === 'ACTIVE' && scoreV12Live != null && scoreV12Live > 0) {
    const hc = hcStakeFromV12({
      scoreV12: scoreV12Live,
      scoreTier: liveTier,
      hcMargin: live.hcMargin,
      miniHcMargin: live.miniHcMargin,
      odds: sideOdds,
      calibration: agsCalibration,
    });
    hcStakeTier = hc.stakeTier;        // SUPER | TOP | MINI | CONFIRMED | MONITORING
    finalUnitsApplied = hc.units;      // odds-capped; MONITORING → 0u
  }

  // ─── v12abc HC-book overlays — TOP boost (pre-retune) + MINI reduction ─
  // Internal wallet-quality slice (proven-$ ROI + featured win-rate), same
  // point-in-time read as RANK-RESCUE. Computed once here; still drives MINI-
  // and legacy TOP+ / legacy Path C. Inert before the SHARP_LIVE_FROM cutover.
  //   • TOP (HC margin 1) + proven-$ backer & mean wr ≥ floor → boost 4u → 5u
  //     ONLY on pre-retune dates (TOP+ ran −9% ROI live; OFF from retune on).
  //   • MINI with NO proven-$ backer → cut 3u → 1u (kept — live MINI- +27%).
  // SUPER / RANK / CONFIRMED / gate-pass MINI / plain TOP sizing are unchanged.
  let sharpQ = null;
  const pathCRetune = isSharpCRetuneLive(pickDate);
  const pathCEdgeNet = isSharpCEdgeNetLive(pickDate);
  if (isSharpRescueLive(pickDate) && appliedStatus === 'ACTIVE'
      && scoreV12Live != null && scoreV12Live > 0) {
    sharpQ = computeSharpQuality(wd, side, pick.sport, walletProfiles, pickDate);
    if (!pathCRetune && hcStakeTier === 'TOP' && sharpQ.provenDollar
        && sharpQ.meanPWr != null && sharpQ.meanPWr >= SHARP_WR_BASE) {
      finalUnitsApplied = Math.round(oddsCap(TOP_BOOST_UNITS, sideOdds) * 100) / 100;
      hcStakeTier = 'TOP+';
    } else if (hcStakeTier === 'MINI' && !sharpQ.provenDollar) {
      finalUnitsApplied = Math.round(oddsCap(MINI_REDUCED_UNITS, sideOdds) * 100) / 100;
      hcStakeTier = 'MINI-';
    }
  }

  // ─── EDGE + netCLV (needed for TOP mute + Path C before RANK/SHARP) ───
  // Winner-align EDGE + causal netMeanPrior are computed once here and reused
  // by TOP NEITHER mute, Path C edge-net rescue, winner-align mute, and tape.
  let winnerAlign = null;
  if (v121Eligible && Array.isArray(wd) && wd.length > 0) {
    winnerAlign = computeWinnerAlign(wd, side, pick.sport, walletProfiles, sportWinnerBoards, pickDate);
  }
  const netLive = computeNetMeanPrior(wd, side, pickDate, clvLedger);
  const edgeNetBucket = edgeNetGateBucket(winnerAlign?.edge ?? null, netLive.netMeanPrior);
  let topEdgeNetMuted = false;
  let sharpEdgeNetBucket = null; // BOTH | ONE | null when Path C doesn't fire

  // ─── TOP / TOP+ EDGE-net overlay (2026-07-19+) ───────────────────────
  // HC still selects TOP/TOP+. If neither EDGE≥5 nor net≥5, mute to 0u.
  // BOTH/ONE keep HC size. Jun1+ CF: TOP NEITHER was −27u / −23% ROI.
  if (pathCEdgeNet && appliedStatus === 'ACTIVE'
      && TOP_EDGE_NET_TIERS.has(hcStakeTier)
      && finalUnitsApplied > 0
      && edgeNetBucket === 'NEITHER'
      && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)) {
    finalUnitsApplied = 0;
    topEdgeNetMuted = true;
  }

  // ─── Manual RANK-promotion override (wallet-rank coalition path) ──────
  // A pick explicitly promoted because the FOR side carried ≥2 top-ranked
  // whitelist wallets (point-in-time) is stamped with `sd.manualStake`. We
  // honor that bet size and tag the stake tier RANK, bypassing the HC sizer
  // — but ONLY while the base v12 signal is still ACTIVE and positive, so a
  // later side-flip or mute still demotes it honestly. Completely inert on
  // any doc that does not carry `manualStake`.
  if (Number.isFinite(sd.manualStake) && sd.manualStake > 0
      && appliedStatus === 'ACTIVE' && scoreV12Live != null && scoreV12Live > 0) {
    finalUnitsApplied = sd.manualStake;
    hcStakeTier = sd.manualStakeTier || 'RANK';
  }

  // ─── RANK-RESCUE: 2-for-0 wallet slice rescues an HC-muted pick ───────
  // When v12a's HC sizer muted a v12-shipped (score>0) pick to 0u but the FOR
  // side is 2-for-0 (≥2 eligible whitelist wallets backing, 0 against), promote
  // it to RANK_RESCUE_UNITS and tag the stake tier RANK. ONLY rescues muted
  // picks — never up-sizes an already-staked pick. manualStake (if present)
  // already set the size above, so we skip when one is in effect.
  //
  // The slice (and sharpQ below) are computed EVERY cycle — not just when a
  // rescue is possible — so the per-side census log always shows exactly what
  // the staking paths saw: how many whitelist wallets were visible, which
  // qualified, and why RANK / SHARP did or didn't fire. This is the audit
  // trail for "were all whitelisted positions counted this cycle?"
  let rankRescued = false;
  const rankSlice = computeRankSlice(wd, side, pick.sport, walletProfiles);
  if (v121Eligible && appliedStatus === 'ACTIVE' && scoreV12Live != null && scoreV12Live > 0
      && finalUnitsApplied === 0
      && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)) {
    if (rankSlice.qualifies) {
      finalUnitsApplied = Math.round(oddsCap(RANK_RESCUE_UNITS, sideOdds) * 100) / 100;
      hcStakeTier = 'RANK';
      rankRescued = true;
    }
  }

  // ─── SHARP-RESCUE / Path C ────────────────────────────────────────────
  // Rescues score>0 picks still at 0u after HC + RANK. Never up-sizes.
  // Edge-net era (2026-07-19+): BOTH→3u SHARP / ONE→1.5u SHARP-LEAN.
  // Legacy: proven-$ + wr + forCount (+ retune chalk skip / PRIME 4u).
  let sharpRescued = false;
  const sharpCensus = sharpQ || computeSharpQuality(wd, side, pick.sport, walletProfiles, pickDate);
  if (isSharpRescueLive(pickDate) && appliedStatus === 'ACTIVE'
      && scoreV12Live != null && scoreV12Live > 0
      && finalUnitsApplied === 0 && !rankRescued
      && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)) {
    if (pathCEdgeNet) {
      sharpEdgeNetBucket = edgeNetBucket;
      if (edgeNetBucket === 'BOTH') {
        finalUnitsApplied = Math.round(oddsCap(SHARP_UNITS, sideOdds) * 100) / 100;
        hcStakeTier = 'SHARP';
        sharpRescued = true;
      } else if (edgeNetBucket === 'ONE') {
        finalUnitsApplied = Math.round(oddsCap(SHARP_LEAN_UNITS, sideOdds) * 100) / 100;
        hcStakeTier = 'SHARP-LEAN';
        sharpRescued = true;
      }
    } else if (!(pathCRetune && isSharpChalk(sideOdds))) {
      const q = sharpCensus;
      if (q.qualifies) {
        const u = q.prime ? SHARP_PRIME_UNITS : SHARP_UNITS;
        finalUnitsApplied = Math.round(oddsCap(u, sideOdds) * 100) / 100;
        hcStakeTier = q.prime ? 'SHARP-PRIME' : 'SHARP';
        sharpRescued = true;
      }
    }
  }

  // ─── CONFIRMED-Q1 promote (2026-08-08+) ───────────────────────────────
  // ≥1 FOR: CONFIRMED × flatDollar Q1 × size≥0.5× → floor 2u (3u if size≥1×).
  // Opposed OK. Upsizes under-floored sides; never downsizes a larger path.
  // Also runs under AGS bypass (score ≤ 0) when the early slice qualifies.
  let confirmedQ1Rescued = false;
  const confirmedQ1Slice = confirmedQ1SliceEarly;
  const q1ScoreOk = scoreV12Live != null && scoreV12Live > 0;
  const q1AgsBypass = confirmedQ1BypassesAgsCreateGate(confirmedQ1Slice.qualifies, scoreV12Live);
  if (isConfirmedQ1PromoteLive(pickDate) && appliedStatus === 'ACTIVE'
      && (q1ScoreOk || q1AgsBypass)
      && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)
      && confirmedQ1Slice.qualifies) {
    const tgt = Math.round(oddsCap(confirmedQ1Slice.targetUnits, sideOdds) * 100) / 100;
    if (finalUnitsApplied < tgt) {
      finalUnitsApplied = tgt;
      hcStakeTier = 'CONFIRMED-Q1';
      confirmedQ1Rescued = true;
    }
  }

  // ─── CONFIRMED-UNOPP promote (2026-08-08+) ────────────────────────────
  // After HC / RANK / SHARP / Q1 leave 0u: ≥1 CONFIRMED FOR sized ≥0.5×
  // and zero CONFIRMED on AG → 1u. Also under AGS bypass (Action winners
  // with cold featured flat). Never up-sizes. Before Path D.
  let confirmedUnoppRescued = false;
  const confirmedUnoppSlice = confirmedUnoppSliceEarly;
  const unoppScoreOk = scoreV12Live != null && scoreV12Live > 0;
  const unoppAgsBypass = confirmedUnoppBypassesAgsCreateGate(
    confirmedUnoppSlice.qualifies, scoreV12Live,
  );
  if (isConfirmedUnoppPromoteLive(pickDate) && appliedStatus === 'ACTIVE'
      && (unoppScoreOk || unoppAgsBypass)
      && finalUnitsApplied === 0 && !rankRescued && !sharpRescued && !confirmedQ1Rescued
      && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)
      && confirmedUnoppSlice.qualifies) {
    finalUnitsApplied = Math.round(oddsCap(CONFIRMED_UNOPP_UNITS, sideOdds) * 100) / 100;
    hcStakeTier = 'CONFIRMED-UNOPP';
    confirmedUnoppRescued = true;
  }

  // ─── PATH-D / DISSENT: v12abcd "d" contribMargin ≤ 0 mute rescue ──────
  // After HC / RANK / SHARP / Q1 / CONFIRMED-UNOPP leave a pick at 0u, rescue when
  // against-side weighted contribution matches or beats FOR (Feature Lab
  // unused signal), on MLB, odds ≤ +200, maxShare < 0.35. Flat 1u. Never up-sizes.
  let pathDRescued = false;
  const pathDSlice = computePathDSlice(wd, side);
  if (isPathDLive(pickDate) && appliedStatus === 'ACTIVE'
      && scoreV12Live != null && scoreV12Live > 0
      && finalUnitsApplied === 0 && !rankRescued && !sharpRescued
      && !confirmedQ1Rescued && !confirmedUnoppRescued
      && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)
      && pick.sport === 'MLB'
      && Number.isFinite(sideOdds) && sideOdds <= PATH_D_MAX_ODDS
      && pathDSlice.qualifies) {
    finalUnitsApplied = Math.round(oddsCap(PATH_D_UNITS, sideOdds) * 100) / 100;
    hcStakeTier = 'DISSENT';
    pathDRescued = true;
  }

  // ─── WINNER-ALIGN — EDGE datapoint + mute / (legacy) size / rescue ────
  // EDGE already computed above (shared with Path C / TOP mute). From
  // TAPE_SIZING_LIVE_FROM: only fadeTop60 mute applies; EDGE size /
  // rescue / Policy E unit effects are frozen. Tape owns sizing after paths.
  // Does NOT flip sides. T-15 freeze locks the last pre-freeze EDGE stamp.
  let winnerMuted = false;
  let winnerRescued = false;
  let winnerSized = false;
  let winnerTopFloored = false;
  let winnerTopCapped = false;
  let winnerTopJunkCut = false;
  let winnerAlignAction = null; // 'mute' | 'size' | 'rescue' | 'top_floor' | 'top_cap' | 'top_junk' | null
  let fadeProvenHold = null;
  const tapeSizingLive = isTapeSizingLive(pickDate);
  const edgeStakeLive = isWinnerAlignEdgeStakeLive(pickDate);
  if (winnerAlign
      && isWinnerAlignLive(pickDate)
      && appliedStatus === 'ACTIVE'
      && scoreV12Live != null && scoreV12Live > 0) {
    const tierNow = hcStakeTier;
    const wa = winnerAlign;

    // 1) MUTE — tape era: fadeTop60 only. Pre-tape: fadeTop60 OR EDGE≤−5.
    // 2026-09-18+: SHARP-LEAN ML with proven $ ≥50 HOLDS through fade.
    const muteToxic = tapeSizingLive
      ? wa.fadeTop60
      : (wa.fadeTop60 || wa.meanBehind5);
    const fadeWouldMute = finalUnitsApplied > 0
      && !!tierNow
      && WINNER_ALIGN_MUTE_TIERS.has(tierNow)
      && !!muteToxic;
    fadeProvenHold = evaluateFadeProvenHoldFromTicket({
      pickDate,
      marketType: mkt,
      path: tierNow,
      fadeWouldMute,
      walletDetails: wd,
      side,
      sport: pick.sport,
      walletProfiles,
    });
    if (fadeWouldMute && !fadeProvenHold.hold) {
      finalUnitsApplied = 0;
      winnerMuted = true;
      winnerAlignAction = 'mute';
    }

    // 2–4) EDGE size / rescue / Top-Winner Policy E — FROZEN once tape ships
    if (edgeStakeLive) {
      // 2) SIZE survivors by path × EDGE
      if (finalUnitsApplied > 0 && wa.hasBoth && tierNow) {
        const e = wa.edge;
        const before = finalUnitsApplied;
        if (WINNER_ALIGN_PATH_A.has(tierNow)) {
          if (e >= WINNER_ALIGN_EDGE10) {
            finalUnitsApplied = 6;
          } else if (e >= WINNER_ALIGN_EDGE5) {
            finalUnitsApplied = Math.min(finalUnitsApplied + 1, 6);
          } else if (e >= WINNER_ALIGN_EDGE3) {
            // keep
          } else if (e >= 0) {
            finalUnitsApplied = Math.max(1, finalUnitsApplied - 1);
          } else {
            finalUnitsApplied = WINNER_ALIGN_BAD_EDGE_CAP;
          }
        } else if (tierNow === 'RANK') {
          if (e >= WINNER_ALIGN_EDGE10) {
            finalUnitsApplied = 6;
          } else if (e >= WINNER_ALIGN_EDGE5) {
            finalUnitsApplied = 4;
          } else if (e < 0) {
            finalUnitsApplied = WINNER_ALIGN_BAD_EDGE_CAP;
          } else {
            finalUnitsApplied = Math.min(finalUnitsApplied, 2);
          }
        } else if (tierNow === 'SHARP' || tierNow === 'SHARP-PRIME' || tierNow === 'SHARP-LEAN') {
          if (e >= WINNER_ALIGN_EDGE10) {
            finalUnitsApplied = 6;
          } else if (e >= WINNER_ALIGN_EDGE5) {
            // keep full
          } else if (e >= WINNER_ALIGN_EDGE3) {
            finalUnitsApplied = Math.min(finalUnitsApplied, 2);
          } else if (e < 0) {
            finalUnitsApplied = WINNER_ALIGN_BAD_EDGE_CAP;
          } else {
            finalUnitsApplied = 1;
          }
        } else if (tierNow === 'DISSENT') {
          if (e >= WINNER_ALIGN_EDGE3) {
            finalUnitsApplied = 1;
          } else if (e < 0) {
            finalUnitsApplied = 0;
          }
        } else if (tierNow === 'WINNER') {
          if (e >= WINNER_ALIGN_EDGE10) {
            finalUnitsApplied = WINNER_ALIGN_RESCUE_E10_UNITS;
          } else if (e >= WINNER_ALIGN_EDGE5) {
            finalUnitsApplied = WINNER_ALIGN_RESCUE_E5_UNITS;
          } else if (e >= WINNER_ALIGN_EDGE3) {
            finalUnitsApplied = WINNER_ALIGN_RESCUE_E3_UNITS;
          } else if (e < 0) {
            finalUnitsApplied = WINNER_ALIGN_BAD_EDGE_CAP;
          }
        }
        if (e < 0
            && finalUnitsApplied > WINNER_ALIGN_BAD_EDGE_CAP
            && WINNER_ALIGN_MUTE_TIERS.has(tierNow)) {
          finalUnitsApplied = WINNER_ALIGN_BAD_EDGE_CAP;
        }
        finalUnitsApplied = Math.round(oddsCap(finalUnitsApplied, sideOdds) * 100) / 100;
        if (Math.abs(finalUnitsApplied - before) >= 0.05) {
          winnerSized = true;
          if (!winnerAlignAction) winnerAlignAction = 'size';
        }
      }

      // 3) RESCUE — still muted, score>0, EDGE≥3 → WINNER @ 6u / 4u / 3u
      if (finalUnitsApplied === 0
          && wa.hasBoth
          && wa.edge >= WINNER_ALIGN_EDGE3
          && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)) {
        const u = wa.edge >= WINNER_ALIGN_EDGE10
          ? WINNER_ALIGN_RESCUE_E10_UNITS
          : wa.edge >= WINNER_ALIGN_EDGE5
            ? WINNER_ALIGN_RESCUE_E5_UNITS
            : WINNER_ALIGN_RESCUE_E3_UNITS;
        finalUnitsApplied = Math.round(oddsCap(u, sideOdds) * 100) / 100;
        hcStakeTier = 'WINNER';
        winnerRescued = true;
        winnerMuted = false;
        winnerAlignAction = 'rescue';
      }

      // 4) TOP-WINNER POLICY E
      if (wa.hasBoth && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)) {
        const e = wa.edge;
        const opposed = wa.topVsTop || (wa.hasTop5Ag && !wa.hasTop5For);

        if (opposed && finalUnitsApplied > WINNER_ALIGN_OPPOSED_CAP) {
          finalUnitsApplied = Math.round(oddsCap(WINNER_ALIGN_OPPOSED_CAP, sideOdds) * 100) / 100;
          winnerTopCapped = true;
          winnerAlignAction = 'top_cap';
        } else if (!opposed) {
          let floor = null;
          if ((wa.eliteUnopp || wa.topUnopp) && e >= WINNER_ALIGN_EDGE5) {
            floor = e >= WINNER_ALIGN_EDGE10
              ? WINNER_ALIGN_RESCUE_E10_UNITS
              : WINNER_ALIGN_RESCUE_E5_UNITS;
          } else if (e >= WINNER_ALIGN_EDGE10 && wa.hasTop5For) {
            floor = WINNER_ALIGN_RESCUE_E10_UNITS;
          }
          if (floor != null && finalUnitsApplied < floor) {
            const wasMuted = finalUnitsApplied <= 0;
            finalUnitsApplied = Math.round(oddsCap(floor, sideOdds) * 100) / 100;
            if (wasMuted) {
              hcStakeTier = 'WINNER';
              winnerRescued = true;
              winnerMuted = false;
            }
            winnerTopFloored = true;
            winnerAlignAction = 'top_floor';
          }
        }

        const tierForJunk = hcStakeTier;
        if (finalUnitsApplied > 0
            && tierForJunk
            && WINNER_ALIGN_JUNK_CUT_TIERS.has(tierForJunk)
            && !wa.hasTop5For
            && e < WINNER_ALIGN_EDGE5) {
          finalUnitsApplied = 0;
          winnerTopJunkCut = true;
          winnerMuted = true;
          winnerAlignAction = 'top_junk';
        } else if (finalUnitsApplied > 0
            && tierForJunk === 'WINNER'
            && !wa.hasTop5For
            && e < WINNER_ALIGN_EDGE3) {
          finalUnitsApplied = 0;
          winnerTopJunkCut = true;
          winnerMuted = true;
          winnerAlignAction = 'top_junk';
        }
      }
    }
  }

  // ─── Size overlay (after paths + fadeTop, before tape) ─────────────────
  // Path A/C EDGE band: v1 mute<5·half 5–10; v2 mute<7·×0.75 7–10·boost≥10;
  //   v3 (2026-08-03+) abs units <7≤1 · 7–11→[2,3] · ≥11→[4,6].
  // Path B RANK only (2026-07-22+): mute E<0 · ×0.75 on 0–7 · HOLD (7,10) ·
  //   boost ≥10 ×1.25 (same boost mult/stamps). DISSENT exempt.
  // Pre-band: BOTH → ×1.25 · ONE hold · NEITHER ×0.5 on MINI/SHARP/CONFIRMED.
  let edgeNetSizePolicy = null;
  let edgeBandSizePolicy = null;
  const skipManualSize = Number.isFinite(sd.manualStake) && sd.manualStake > 0;
  if (appliedStatus === 'ACTIVE' && finalUnitsApplied > 0 && !skipManualSize) {
    if (isEdgeBandApplicable(hcStakeTier, pickDate)) {
      edgeBandSizePolicy = applyEdgeBandSizeOverlay({
        units: finalUnitsApplied,
        tier: hcStakeTier,
        edge: winnerAlign?.edge ?? null,
        odds: sideOdds,
        oddsCapFn: oddsCap,
        unitCap: GLOBAL_UNIT_CAP,
        pickDate,
        solidSourceB: forSideHasSolidSourceB(wd, side, pick.sport, walletProfiles),
      });
      finalUnitsApplied = edgeBandSizePolicy.units;
    } else if (isEdgeNetSizeLive(pickDate)) {
      edgeNetSizePolicy = applyEdgeNetSizeOverlay({
        units: finalUnitsApplied,
        bucket: edgeNetBucket,
        tier: hcStakeTier,
        edge: winnerAlign?.edge ?? null,
        net: netLive.netMeanPrior,
        odds: sideOdds,
        oddsCapFn: oddsCap,
        unitCap: GLOBAL_UNIT_CAP,
      });
      finalUnitsApplied = edgeNetSizePolicy.units;
    }
  }

  // ─── TAPE / CLV unit policy (after paths + edge-net size + winner mute) ─
  // Tape era (2026-07-15+): mute weak / keep mid / boost strong on path units.
  //   tape = 2·(EDGE/10) + 1.5·(netCLV/10); fail-open when unscored.
  // RANK / CONFIRMED-UNOPP / CONFIRMED-Q1 exempt from tape mute.
  // Pre-tape: legacy CLV top2 cancel≤59 / boost≥74 (fail-closed if missing).
  // netLive already computed above (shared with Path C / TOP mute).
  const top2Live = computeForTop2PctPos(wd, side, pickDate, clvLedger);
  const tapeLive = computeTapeScore(winnerAlign?.edge ?? null, netLive.netMeanPrior);
  let clvPolicy;
  let tapePolicy = null;
  let bothE10Policy = null;
  const unitsBeforeClv = finalUnitsApplied;
  if (tapeSizingLive) {
    const rankTapeMuteExempt = (hcStakeTier === 'RANK'
        || hcStakeTier === 'CONFIRMED-UNOPP'
        || hcStakeTier === 'CONFIRMED-Q1')
      && tapeLive != null && tapeLive < TAPE_MUTE_BELOW;
    if (rankTapeMuteExempt) {
      const tapeExemptReason = hcStakeTier === 'CONFIRMED-Q1'
        ? 'confirmed_q1_tape_mute_exempt'
        : (hcStakeTier === 'CONFIRMED-UNOPP'
          ? 'confirmed_unopp_tape_mute_exempt'
          : 'rank_tape_mute_exempt');
      tapePolicy = {
        units: finalUnitsApplied,
        action: 'HOLD',
        reason: tapeExemptReason,
        mutedBy: null,
        unitsPrePolicy: unitsBeforeClv,
      };
    } else {
      tapePolicy = applyTapeUnitPolicy({
        units: finalUnitsApplied,
        odds: sideOdds,
        tape: tapeLive,
        oddsCapFn: oddsCap,
        unitCap: GLOBAL_UNIT_CAP,
      });
    }
    finalUnitsApplied = tapePolicy.units;
    // Skill top floor: BOTH → 5u · ONE (E≥10 xor tape-boost) → 4u
    if (isBothE10TapeBoostLive(pickDate) && finalUnitsApplied > 0) {
      bothE10Policy = applyBothE10TapeFloor({
        units: finalUnitsApplied,
        edge: winnerAlign?.edge ?? null,
        tape: tapeLive,
        odds: sideOdds,
        oddsCapFn: oddsCap,
        unitCap: GLOBAL_UNIT_CAP,
      });
      finalUnitsApplied = bothE10Policy.units;
    }
    // Abs EDGE ladder is authoritative — undo tape/BOTH floors outside band.
    if (!skipManualSize) {
      const edgeAbsReclamp = reclampEdgeAbsAfterTape({
        units: finalUnitsApplied,
        tier: hcStakeTier,
        edge: winnerAlign?.edge ?? null,
        odds: sideOdds,
        oddsCapFn: oddsCap,
        unitCap: GLOBAL_UNIT_CAP,
        pickDate,
      });
      if (edgeAbsReclamp) {
        const priorPre = edgeBandSizePolicy?.unitsPrePolicy;
        finalUnitsApplied = edgeAbsReclamp.units;
        edgeBandSizePolicy = {
          ...edgeAbsReclamp,
          unitsPrePolicy: Number.isFinite(priorPre)
            ? priorPre
            : edgeAbsReclamp.unitsPrePolicy,
        };
      }
    }
    // Diagnostic-only top2 stamp (no unit effect)
    clvPolicy = {
      units: finalUnitsApplied,
      action: 'PASS',
      reason: 'tape_sizing_live',
      mutedBy: null,
      unitsPrePolicy: unitsBeforeClv,
    };
  } else {
    clvPolicy = applyClvTop2UnitPolicy({
      units: finalUnitsApplied,
      odds: sideOdds,
      top2Pct: top2Live.top2Pct,
      oddsCapFn: oddsCap,
      unitCap: GLOBAL_UNIT_CAP,
    });
    finalUnitsApplied = clvPolicy.units;
    if (clvPolicy.action !== 'CANCEL') {
      finalUnitsApplied = Math.min(GLOBAL_UNIT_CAP, finalUnitsApplied);
    }
  }

  // ─── qConv Q1 mute (after tape / EDGE abs) ────────────────────────────
  // Quality×size FOR−AG; mute bottom quintile vs expanding thr.
  // Applies to Path C SHARP* only (Path A + RANK + UNOPP/Q1 exempt).
  // Fail-open if qConv/thr missing. Manual stake exempt. DISSENT exempt.
  const qConvLive = (v121Eligible && Array.isArray(wd) && wd.length > 0)
    ? computeQConv(wd, side, pick.sport, walletProfiles)
    : null;
  let qConvPolicy = null;
  const skipManualQConv = Number.isFinite(sd.manualStake) && sd.manualStake > 0;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualQConv) {
    qConvPolicy = applyQConvMuteOverlay({
      units: finalUnitsApplied,
      qConv: qConvLive,
      thr: qConvMuteThr,
      tier: hcStakeTier,
      pickDate,
    });
    finalUnitsApplied = qConvPolicy.units;
  }

  // ─── FOOLS cancel (final dial after qConv) ────────────────────────────
  // Best proven FOR = FLAT → 0u MUTED. Manual stake exempt. DISSENT exempt.
  const bestForLive = (v121Eligible && Array.isArray(wd) && wd.length > 0)
    ? bestProvenForSide(wd, side, pick.sport, walletProfiles)
    : { tier: null, nForProven: 0, flatRoi: null, walletShort: null };
  let foolsGoldPolicy = null;
  const skipManualFools = Number.isFinite(sd.manualStake) && sd.manualStake > 0;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFools) {
    foolsGoldPolicy = applyFoolsGoldMuteOverlay({
      units: finalUnitsApplied,
      edge: winnerAlign?.edge ?? null,
      bestForTier: bestForLive.tier,
      tier: hcStakeTier,
      pickDate,
    });
    finalUnitsApplied = foolsGoldPolicy.units;
  }

  // ─── CONFIRMED-Q1 hard floor (after mutes) ────────────────────────────
  // Research: never leave Q1×sized at 0u. Restore / size-up even if tape /
  // qConv / EDGE zeroed the path stake. Manual stake exempt. AGS bypass OK.
  let confirmedQ1Floored = false;
  if (isConfirmedQ1PromoteLive(pickDate) && appliedStatus === 'ACTIVE'
      && (q1ScoreOk || q1AgsBypass)
      && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)
      && confirmedQ1Slice.qualifies) {
    const tgt = Math.round(oddsCap(confirmedQ1Slice.targetUnits, sideOdds) * 100) / 100;
    if (finalUnitsApplied < tgt) {
      finalUnitsApplied = tgt;
      hcStakeTier = 'CONFIRMED-Q1';
      confirmedQ1Floored = true;
      confirmedQ1Rescued = true;
    }
  }

  // ─── CONFIRMED-UNOPP hard floor (after mutes) ─────────────────────────
  // Thesis: never leave CONFIRMED×sized×unopposed at 0u after tape / qConv /
  // FOOLS. Does not upsize a live path. Manual stake exempt. AGS bypass OK.
  let confirmedUnoppFloored = false;
  if (isConfirmedUnoppPromoteLive(pickDate) && appliedStatus === 'ACTIVE'
      && (unoppScoreOk || unoppAgsBypass)
      && !(Number.isFinite(sd.manualStake) && sd.manualStake > 0)
      && confirmedUnoppSlice.qualifies) {
    const unoppFloor = applyConfirmedUnoppUnitFloor({
      units: finalUnitsApplied,
      odds: sideOdds,
      unoppResult: confirmedUnoppSlice,
      oddsCapFn: oddsCap,
    });
    if (unoppFloor.floored) {
      finalUnitsApplied = unoppFloor.units;
      hcStakeTier = 'CONFIRMED-UNOPP';
      confirmedUnoppFloored = true;
      confirmedUnoppRescued = true;
    }
  }

  // ─── Flinch / fail-open leftover mute (after Q1/UNOPP restore) ────────
  // Believed-then-cut leftovers + sub-4 FAIL_OPEN → 0u. 4u+ never touched.
  // A/B juice-arriving HOLDs so T can floor/hold; S/T walk is not arriving.
  // Manual stake exempt. Runs before maxSR mute.
  // Tape snap is captured here so leftover sees off→on this cycle; ev-drift
  // and steam-tail reuse the same snap.
  let flinchFailOpenPolicy = null;
  let liveTapeSnap = null;
  let tapeCtxLive = null;
  const skipManualFlinch = Number.isFinite(sd.manualStake) && sd.manualStake > 0;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    tapeCtxLive = pinnTapeFromMeta(gameMeta, pick, mkt, side, sd);
    liveTapeSnap = captureTicketTape({
      pinnGame: tapeCtxLive.pinnGame,
      marketType: tapeCtxLive.marketType,
      sideNorm: tapeCtxLive.sideNorm,
      line: tapeCtxLive.ticketLine,
      offerOdds: sideOdds,
      commenceMs: tapeCtxLive.commenceMs,
      nowMs: now,
    });
    const abLive = countSourceAbOnSide(wd, side, pick.sport, walletProfiles);
    const lifeLive = resolveSteamLifecycle(sd.v8_ticketTapeLog, liveTapeSnap);
    flinchFailOpenPolicy = applyFlinchFailOpenMuteOverlay({
      units: finalUnitsApplied,
      odds: sideOdds,
      edge: winnerAlign?.edge ?? null,
      tapeAction: tapePolicy?.action ?? clvPolicy?.action ?? null,
      tier: hcStakeTier,
      pickDate,
      steamArriving: lifeLive.steamArriving,
      sharpAB: abLive.sharpAB,
    });
    finalUnitsApplied = flinchFailOpenPolicy.units;
  }

  // ─── maxSR sub-4 mute (after flinch, before no-CONFIRMED) ─────────────
  // Remaining sub-4u with max FOR sizeRatio < 1 → 0u. Never resizes /
  // repaths. Missing maxSR → HOLD. 4u+ EXEMPT. Manual stake exempt.
  let maxSrSub4Policy = null;
  const maxSrLive = maxForSizeRatio(frozenWd, side);
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    maxSrSub4Policy = applyMaxSrSub4MuteOverlay({
      units: finalUnitsApplied,
      maxSR: maxSrLive,
      pickDate,
    });
    finalUnitsApplied = maxSrSub4Policy.units;
  }

  // ─── no-CONFIRMED mute (after maxSR) ─────────────────────────────────
  // Remaining tickets with zero CONFIRMED on FOR → 0u. Never resizes /
  // repaths. Manual stake exempt. Date-gated inside the overlay.
  let noConfirmedPolicy = null;
  const nConfirmedLive = countConfirmedOnSide(wd, side, pick.sport, walletProfiles, mkt);
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    noConfirmedPolicy = applyNoConfirmedMuteOverlay({
      units: finalUnitsApplied,
      nConfirmed: nConfirmedLive,
      pickDate,
    });
    finalUnitsApplied = noConfirmedPolicy.units;
  }

  // ─── TOP crowded-conviction mute (after no-CONFIRMED) ────────────────
  // TOP/TOP+ only · A∪A2 · never resizes / repaths · other tiers EXEMPT.
  // Manual stake exempt. Date-gated inside the overlay.
  let topCrowdedPolicy = null;
  const leadSrLive = leadForSizeRatio(frozenWd, side);
  const forRoiNormLive = meanForRoiNorm(frozenWd, side);
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    topCrowdedPolicy = applyTopCrowdedConvictionMuteOverlay({
      units: finalUnitsApplied,
      tier: hcStakeTier,
      leadSR: leadSrLive,
      edge: winnerAlign?.edge ?? null,
      forRoiNormMean: forRoiNormLive,
      pickDate,
    });
    finalUnitsApplied = topCrowdedPolicy.units;
  }

  // ─── Ev-drift × EDGE mute (after crowded, before climate) ────────────
  // EDGE≥15 ∧ first→current dEv ≤ −1.5 → 0u. Any path. Missing Ev fail-open.
  // Live tape capture this cycle so mid-window drift mutes same cycle.
  // Steam-tail (T) is the last size overlay. Manual stake exempt. Date-gated.
  let evDriftPolicy = null;
  let evDriftLive = { firstEv: null, currentEv: null, dEv: null };
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    if (!tapeCtxLive) tapeCtxLive = pinnTapeFromMeta(gameMeta, pick, mkt, side, sd);
    if (!liveTapeSnap) {
      liveTapeSnap = captureTicketTape({
        pinnGame: tapeCtxLive.pinnGame,
        marketType: tapeCtxLive.marketType,
        sideNorm: tapeCtxLive.sideNorm,
        line: tapeCtxLive.ticketLine,
        offerOdds: sideOdds,
        commenceMs: tapeCtxLive.commenceMs,
        nowMs: now,
      });
    }
    evDriftLive = resolveTicketEvDrift(sd.v8_ticketTapeLog, liveTapeSnap);
    evDriftPolicy = applyEvDriftEdgeMuteOverlay({
      units: finalUnitsApplied,
      edge: winnerAlign?.edge ?? null,
      firstEv: evDriftLive.firstEv,
      currentEv: evDriftLive.currentEv,
      dEv: evDriftLive.dEv,
      pickDate,
    });
    finalUnitsApplied = evDriftPolicy.units;
  }

  // ─── Climate turnout CAP (RED → half exposure) ───────────────────────
  // After mutes, before sport unlock. Never mutes to 0. Manual stake exempt.
  // Date-gated inside overlay. Stamps climate + ticket A/B always when live.
  let climatePolicy = null;
  const climateLive = climateForSport(CLIMATE_BY_SPORT, pick.sport);
  const ticketAbLive = ticketAbFeatures({
    walletDetails: wd,
    side,
    sport: pick.sport,
    qBySport: FLAT_DOLLAR_Q_BY_SPORT,
  });
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    climatePolicy = applyClimateTurnoutOverlay({
      units: finalUnitsApplied,
      climateColor: climateLive?.color ?? null,
      pickDate,
    });
    finalUnitsApplied = climatePolicy.units;
  }

  // ─── Sport Confirmed unlock CAP (last CAP before steam-tail) ──────────
  // NFL/CFB only · caps by sport-wide CONFIRMED n · never mutes to 0 ·
  // does not repath · manual stake exempt · date-gated inside overlay.
  let sportUnlockPolicy = null;
  const nSportConfirmedLive = SPORT_CONFIRMED_N_BY_SPORT.get(String(pick.sport).toUpperCase())
    ?? SPORT_CONFIRMED_N_BY_SPORT.get(pick.sport)
    ?? null;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    sportUnlockPolicy = applySportConfirmedUnlockOverlay({
      units: finalUnitsApplied,
      sport: pick.sport,
      nSportConfirmed: nSportConfirmedLive,
      pickDate,
    });
    finalUnitsApplied = sportUnlockPolicy.units;
  }

  // ─── Steam-tail policy T (last size overlay) ──────────────────────────
  // Cut junk 1u · floor A/B arriving → 2u (2026-09-28+ needs HARD+ FOR)
  // · native 2–3u A/B arriving → 4u · steam-confirm 4u and 5.4u+. 5u
  // untouched. Fail-open 4u/fat when steam cannot be observed.
  // Manual stake exempt. Date-gated. Ev-drift upstream.
  let steamTailPolicy = null;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    if (!tapeCtxLive) tapeCtxLive = pinnTapeFromMeta(gameMeta, pick, mkt, side, sd);
    if (!liveTapeSnap) {
      liveTapeSnap = captureTicketTape({
        pinnGame: tapeCtxLive.pinnGame,
        marketType: tapeCtxLive.marketType,
        sideNorm: tapeCtxLive.sideNorm,
        line: tapeCtxLive.ticketLine,
        offerOdds: sideOdds,
        commenceMs: tapeCtxLive.commenceMs,
        nowMs: now,
      });
    }
    steamTailPolicy = applySteamTailPolicyFromTicket({
      units: finalUnitsApplied,
      pickDate,
      walletDetails: wd,
      side,
      sport: pick.sport,
      marketType: mkt,
      walletProfiles,
      existingLog: sd.v8_ticketTapeLog,
      liveSnap: liveTapeSnap,
      hasPinnGame: !!tapeCtxLive.pinnGame,
      unitsPreClimate: (climatePolicy && Number.isFinite(climatePolicy.unitsPrePolicy))
        ? climatePolicy.unitsPrePolicy
        : null,
      unitsPreSportUnlock: (sportUnlockPolicy && Number.isFinite(sportUnlockPolicy.unitsPrePolicy))
        ? sportUnlockPolicy.unitsPrePolicy
        : null,
    });
    finalUnitsApplied = steamTailPolicy.units;
  }

  // ─── Heavy-favorite mute (legacy-chain diagnostic, after steam-tail) ──
  // American odds juicier than -425 → 0u. Press / TRUST / PRESS-M can
  // restake after this; applyFavJuiceLastPublish re-runs after the
  // ladder. Does not change oddsCap or path math. Manual stake exempt.
  let favJuicePolicy = null;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    favJuicePolicy = applyFavJuiceMuteOverlay({
      units: finalUnitsApplied,
      odds: stakeOdds,
      pickDate,
    });
    finalUnitsApplied = favJuicePolicy.units;
  }

  // Unit-tier EV × steam — after fav-juice. Mute EV < −2 no steam;
  // floor 2–<4u → 4u only on arriving / last-hour ≥ 3%, not LEAN/FADE,
  // lock-EV < −1 veto. Steam-on / tiny EV alone is not a yes.
  let unitTierPolicy = null;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    const steamLive = steamInputsForOverlay(liveTapeSnap, sd);
    unitTierPolicy = applyUnitTierEvSteamOverlay({
      units: finalUnitsApplied,
      currentEv: evDriftLive?.currentEv ?? null,
      pickDate,
      lockTier: liveTier,
      ...steamLive,
    });
    finalUnitsApplied = unitTierPolicy.units;
  }

  // Board $ share — after unit-tier. Mute 25–45 always;
  // <25 keep only proven ≥50% (junk-against). Missing details fail-open.
  let boardSharePolicy = null;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    boardSharePolicy = applyBoardShareMuteOverlayFromTicket({
      units: finalUnitsApplied,
      pickDate,
      walletDetails: wd,
      side,
      sport,
      walletProfiles,
    });
    finalUnitsApplied = boardSharePolicy.units;
  }

  // Spread/total fat mute — after board-share. Leftover BOTH any units
  // + arriving ≥4u → 0u. ML exempt. Fail-open if BOTH and arriving both
  // unknown. Manual stake exempt.
  let stFatPolicy = null;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    const steamLiveFat = steamInputsForOverlay(liveTapeSnap, sd);
    stFatPolicy = applyStFatMuteOverlay({
      units: finalUnitsApplied,
      pickDate,
      marketType: mkt,
      bothMode: bothE10Policy?.mode ?? null,
      edge: winnerAlign?.edge ?? null,
      tape: tapeLive,
      steamArriving: steamLiveFat.steamArriving,
    });
    finalUnitsApplied = stFatPolicy.units;
  }

  // Market-skill mute — after st-fat, before odds-cap. ML: mute unless a
  // FOR wallet has sport×ML n≥6 WR≥52. S/T: mute unless qual $ still
  // AGREE and a HARD wallet backs FOR. Never hides wallets from v12.
  // Fail-open when byMarket schema is missing. Manual stake exempt.
  let marketSkillPolicy = null;
  if (v121Eligible && finalUnitsApplied > 0 && !skipManualFlinch) {
    marketSkillPolicy = applyMarketSkillMuteOverlay({
      units: finalUnitsApplied,
      marketType: mkt,
      sport: pick.sport,
      side,
      walletDetails: wd,
      walletProfiles,
      pickDate,
    });
    finalUnitsApplied = marketSkillPolicy.units;
  }

  // HARD mute exception — after last mute, before HARD+ AG mute / odds-cap.
  // 09-24: restore uPre when last mutedBy is tape/maxsr/fools/crowded and a
  // HARD FOR wallet backs the side. tape-weak S/T stays muted.
  // 09-28: 2+ unique HARD+ FOR and 0 HARD+ AG also restores steam-tail /
  // leftover / st-fat / tape-weak S/T at max(uPre, 3) capped at 4.
  // 09-28: S/T 1 HARD+ FOR sized ≥1.5× sport usual / 0 AG restores the same
  // mute set at uPre capped 4 (no 3u floor). ML stays on 1-for / 2-for.
  // Fail-open (keep muted) if byMarket schema is missing. Manual stake exempt.
  let hardExceptionPolicy = null;
  if (v121Eligible && !skipManualFlinch) {
    const lastMute = stackLastMute({
      marketSkillPolicy,
      stFatPolicy,
      boardSharePolicy,
      unitTierPolicy,
      favJuicePolicy,
      steamTailPolicy,
      evDriftPolicy,
      topCrowdedPolicy,
      noConfirmedPolicy,
      maxSrSub4Policy: maxSrSub4Policy,
      flinchFailOpenPolicy,
      foolsGoldPolicy,
      qConvPolicy,
      tapePolicy: tapePolicy?.mutedBy ? tapePolicy : clvPolicy,
    });
    hardExceptionPolicy = applyHardMuteExceptionOverlay({
      units: finalUnitsApplied,
      mutedBy: lastMute.mutedBy,
      unitsPreMute: lastMute.unitsPre,
      marketType: mkt,
      sport: pick.sport,
      side,
      walletDetails: wd,
      walletProfiles,
      pickDate,
    });
    if (hardExceptionPolicy.action === 'RESCUE') {
      finalUnitsApplied = hardExceptionPolicy.units;
    }
  }

  // HARD+ AG mute — after HARD exception, before odds-cap / operator kill.
  // Get out of the way when a HARD wallet is on the other side.
  // Remutes both-sides tickets the exception just put back.
  // Fail-open HOLD if byMarket schema is missing. Manual stake exempt.
  // 4u+ is not exempt.
  let hardAgPolicy = null;
  if (v121Eligible && !skipManualFlinch) {
    hardAgPolicy = applyHardAgMuteOverlay({
      units: finalUnitsApplied,
      marketType: mkt,
      sport: pick.sport,
      side,
      walletDetails: wd,
      walletProfiles,
      pickDate,
    });
    finalUnitsApplied = hardAgPolicy.units;
  }

  // S/T HARD+ FOR require — after HARD+ AG, before odds-cap / operator kill.
  // Spreads/totals with no HARD wallet on our side → 0u.
  // Fail-open HOLD if byMarket schema is missing. Manual stake exempt.
  // 4u+ is not exempt. ML exempt.
  let hardStForPolicy = null;
  if (v121Eligible && !skipManualFlinch) {
    hardStForPolicy = applyHardStForRequireOverlay({
      units: finalUnitsApplied,
      marketType: mkt,
      sport: pick.sport,
      side,
      walletDetails: wd,
      walletProfiles,
      pickDate,
    });
    finalUnitsApplied = hardStForPolicy.units;
  }

  // GOLD-stack size cap — after S/T HARD+ FOR, before odds-cap.
  // Off-stack >4u → 4u. Stack keeps fat. Fail-open HOLD if we cannot
  // judge. Manual stake exempt. Does not mute.
  let goldStackCapPolicy = null;
  if (v121Eligible && !skipManualFlinch) {
    goldStackCapPolicy = applyGoldStackSizeCapOverlay({
      units: finalUnitsApplied,
      marketType: mkt,
      sport: pick.sport,
      side,
      walletDetails: wd,
      walletProfiles,
      pickDate,
    });
    finalUnitsApplied = goldStackCapPolicy.units;
  }

  // HARD+ margin floor — after GOLD cap, before odds-cap / operator kill.
  // Unique HARD margin (FOR−AG) ≥ +1 and ≥1 HARD FOR at ≥1.0× → 2u.
  // Fills MONITORING 0u so v12 can ship size. Manual stake exempt.
  let hardUnoppFloorPolicy = null;
  if (v121Eligible && !skipManualFlinch
      && appliedStatus === 'ACTIVE'
      && scoreV12Live != null && scoreV12Live > 0) {
    const lastMuteFloor = stackLastMute({
      marketSkillPolicy,
      stFatPolicy,
      boardSharePolicy,
      unitTierPolicy,
      favJuicePolicy,
      steamTailPolicy,
      evDriftPolicy,
      topCrowdedPolicy,
      noConfirmedPolicy,
      maxSrSub4Policy: maxSrSub4Policy,
      flinchFailOpenPolicy,
      foolsGoldPolicy,
      qConvPolicy,
      tapePolicy: tapePolicy?.mutedBy ? tapePolicy : clvPolicy,
    });
    hardUnoppFloorPolicy = applyHardUnoppFloorOverlay({
      units: finalUnitsApplied,
      mutedBy: lastMuteFloor.mutedBy,
      unitsPreMute: lastMuteFloor.unitsPre,
      marketType: mkt,
      sport: pick.sport,
      side,
      walletDetails: wd,
      walletProfiles,
      pickDate,
    });
    if (hardUnoppFloorPolicy.action === 'FLOOR') {
      finalUnitsApplied = hardUnoppFloorPolicy.units;
      if (hcStakeTier === 'MONITORING') hcStakeTier = HARD_UNOPP_STAKE_TIER;
    }
  }

  // Form × tier layer — last policy before odds-cap / operator kill.
  // OUT-form performing FOR → 0u; IN-form performing AG → 0u;
  // IN + pressing + 0 performing AG → max(u, 4) capped 5; same cell at 0u
  // from board-share / st-fat / ev-drift-edge → 3u. Manual stake exempt.
  let formTierPolicy = null;
  if (v121Eligible && !skipManualFlinch && appliedStatus === 'ACTIVE') {
    const lastMuteForm = stackLastMute({
      marketSkillPolicy,
      stFatPolicy,
      boardSharePolicy,
      unitTierPolicy,
      favJuicePolicy,
      steamTailPolicy,
      evDriftPolicy,
      topCrowdedPolicy,
      noConfirmedPolicy,
      maxSrSub4Policy: maxSrSub4Policy,
      flinchFailOpenPolicy,
      foolsGoldPolicy,
      qConvPolicy,
      tapePolicy: tapePolicy?.mutedBy ? tapePolicy : clvPolicy,
    });
    const lateMute = hardStForPolicy?.mutedBy || hardAgPolicy?.mutedBy || null;
    formTierPolicy = applyFormTierOverlay({
      units: finalUnitsApplied,
      mutedBy: lateMute || lastMuteForm.mutedBy,
      unitsPreMute: lastMuteForm.unitsPre,
      marketType: mkt,
      sport: pick.sport,
      side,
      walletDetails: wd,
      walletProfiles,
      pickDate,
    });
    if (formTierPolicy.action === 'MUTE') {
      finalUnitsApplied = 0;
    } else if (formTierPolicy.action === 'BOOST' || formTierPolicy.action === 'RESCUE') {
      finalUnitsApplied = formTierPolicy.units;
    }
  }

  // ─── PRESS LADDER — authoritative stake from PRESS_LADDER_FROM ─────────
  // Research (Aug 1 → Oct 5): seasoned wallet sizing up + money with it +
  // no Door-2 wallet against + Door-2 wallet for. Units 1–5 from press size
  // minus a price step. PRESS-X (only gate 3 fails, Door-2 margin ≥1, every
  // Door-2 against under its usual size) = 2u. R6 (two veterans) = 1u. Everything
  // the legacy chain above decided is overridden for live dates; the chain
  // still runs so its diagnostic stamps keep flowing. Manual stake wins.
  // Stamps (v8_press*) are written from PRESS_STAMP_FROM as the shadow /
  // live record even when the ladder is not yet authoritative.
  let pressEval = null;
  let pressApplied = false;
  if (isPressStampLive(pickDate) && Array.isArray(wd) && wd.length > 0) {
    if (!tapeCtxLive) tapeCtxLive = pinnTapeFromMeta(gameMeta, pick, mkt, side, sd);
    if (!liveTapeSnap) {
      liveTapeSnap = captureTicketTape({
        pinnGame: tapeCtxLive.pinnGame,
        marketType: tapeCtxLive.marketType,
        sideNorm: tapeCtxLive.sideNorm,
        line: tapeCtxLive.ticketLine,
        offerOdds: sideOdds,
        commenceMs: tapeCtxLive.commenceMs,
        nowMs: now,
      });
    }
    const steamPress = steamInputsForOverlay(liveTapeSnap, sd);
    // TRUST-G yields the market to PRESS-M: when a sibling carries the mirror
    // shape with no V12 score of its own, the legacy stake goes in as 0 so
    // this side stays at 0u and the mirror builds exactly as it does today
    // (one side per market, no same-cycle overlap through the T-15 freeze).
    const trustMirrorYield = isTrustLive(pickDate) && mkt === 'ML' && finalUnitsApplied > 0
      && isPressMirrorLive(pickDate) && Number.isFinite(scoreV12Live) && scoreV12Live > 0
      && pressMirrorSiblings({
        wd, side, sport: pick.sport, mkt, walletProfiles, walletPriorStatsFn, sideDocs: pick.sides || null,
      }).some((s) => s.shape && !(Number.isFinite(s.scoreV12) && s.scoreV12 > 0));
    pressEval = evaluatePressLadder({
      walletDetails: wd,
      side,
      sport: pick.sport,
      marketType: mkt,
      walletProfiles,
      sideOdds,
      steamOn: isSteamOn(steamPress),
      pickDate,
      // Legacy chain's stake before the ladder overrides — TRUST-G input.
      legacyUnits: trustMirrorYield ? 0 : finalUnitsApplied,
      steam: ladderSteam(liveTapeSnap, sd?.v8_steam || null),
    });
  }
  const pressLive = isPressLadderLive(pickDate);
  let pressMirrorApplied = false;
  if (pressLive && !skipManualFlinch) {
    // TRUST: a TRUST rung ships through the AGS quality mute (agsv12 ≤ 0 /
    // no signal) the same way PRESS-M does. isTrustMRule misses TRUST-T.
    const trustForce = isTrustAgsBypass(pressEval);
    if (trustForce && appliedStatus !== 'ACTIVE' && mutedByAgs) {
      appliedStatus = 'ACTIVE';
      appliedReason = isTrustMRule(pressEval.trust?.rule) ? 'trust_m_ags_bypass' : 'trust_rung_ags_bypass';
      mutedByAgs = false;
    }
    const pressScoreOk = (appliedStatus === 'ACTIVE' && scoreV12Live != null && scoreV12Live > 0)
      || (trustForce && appliedStatus === 'ACTIVE');
    const pressMirrorOk = !pressScoreOk && appliedStatus === 'ACTIVE' && pressMirrorFires;
    const pressUnitsRaw = pressScoreOk && pressEval && pressEval.units > 0
      ? pressEval.units
      : (pressMirrorOk ? PRESS_M_UNITS : 0);
    finalUnitsApplied = pressUnitsRaw > 0
      ? Math.round(oddsCap(pressUnitsRaw, sideOdds) * 100) / 100
      : 0;
    if (!atpMayStake(pick.sport, mkt, pressEval)) finalUnitsApplied = 0;
    if (pressScoreOk) {
      hcStakeTier = finalUnitsApplied > 0 ? pressEval.rung : 'MONITORING';
    } else if (pressMirrorOk) {
      hcStakeTier = finalUnitsApplied > 0 ? PRESS_M_STAKE_TIER : 'MONITORING';
      pressMirrorApplied = finalUnitsApplied > 0;
    }
    // Legacy rescue / floor flags no longer ship or stamp a side.
    confirmedQ1Rescued = false;
    confirmedUnoppRescued = false;
    confirmedQ1Floored = false;
    confirmedUnoppFloored = false;
    rankRescued = false;
    sharpRescued = false;
    pathDRescued = false;
    winnerRescued = false;
    hardUnoppFloorPolicy = null;
    hardExceptionPolicy = null;
    formTierPolicy = null;
    pressApplied = true;
  }

  // Last choke — RANK / EDGE floors cannot publish past the dog cap.
  let oddsCapClamped = false;
  if (finalUnitsApplied > 0 && Number.isFinite(Number(sideOdds))) {
    const capped = Math.round(oddsCap(finalUnitsApplied, sideOdds) * 100) / 100;
    if (capped + 0.001 < finalUnitsApplied) {
      oddsCapClamped = true;
      finalUnitsApplied = capped;
    }
  }

  // Last publish mute — press / TRUST / PRESS-M cannot lock a long
  // favorite. Manual stake exempt. Keeps an earlier MUTE stamp when
  // already 0u.
  if (pressApplied && finalUnitsApplied > 0 && !skipManualFlinch) {
    const favJuiceLast = applyFavJuiceLastPublish({
      units: finalUnitsApplied,
      odds: stakeOdds,
      pickDate,
      priorPolicy: favJuicePolicy,
    });
    finalUnitsApplied = favJuiceLast.units;
    if (favJuiceLast.muted) {
      favJuicePolicy = favJuiceLast.policy;
      hcStakeTier = 'MONITORING';
    }
  }

  // Last size clamp. The ladder has already written the units that would
  // ship, including the odds cap and the favorite-juice mute. Manual stake
  // never entered the ladder, so it is not resized here.
  let pressEdgeNetPolicy = null;
  if (pressApplied && !skipManualFlinch) {
    pressEdgeNetPolicy = applyPressEdgeNetClamp({
      units: finalUnitsApplied,
      pressEdge: pressEval?.edge ?? null,
      netMeanPrior: netLive?.netMeanPrior ?? null,
      pickDate,
      sport: pick.sport,
    });
    if (pressEdgeNetPolicy.action === 'MUTE') {
      finalUnitsApplied = 0;
      hcStakeTier = 'MONITORING';
    }
  }

  // Moneyline door × steam. Runs on the units that would ship, after the
  // odds cap, favorite-juice mute, and press-edge clamp. Manual stake
  // never entered the ladder. Operator kill still wins, below.
  // A never-cut stays when the other side has no season tier 5.
  const t5LeadLive = t5LeadForSide({
    walletDetails: wd, side, sport: pick.sport, asOf: pickDate,
  });
  const oppHasT5Live = t5OppHasT5(t5LeadLive);
  let mlDoorPolicy = null;
  if (pressApplied && !skipManualFlinch) {
    mlDoorPolicy = applyMlDoorSteamPolicy({
      units: finalUnitsApplied,
      opponentUnits: oppositeStakeUnits(side, pick.sides),
      sport: pick.sport,
      marketType: mkt,
      odds: sideOdds,
      pickDate,
      door2For: pressEval?.door2For,
      door2Ag: pressEval?.door2Ag,
      door2Known: !!pressEval && !ML_DOOR_UNCOUNTED_REASONS.has(pressEval.reason),
      tapeLog: sd.v8_ticketTapeLog,
      liveSnap: liveTapeSnap,
      oppHasT5: oppHasT5Live,
      pressGateMuted: finalUnitsApplied === 0
        && !favJuicePolicy?.mutedBy
        && pressEdgeNetPolicy?.action !== 'MUTE'
        && pressEval?.pressFlat !== true
        && Number.isFinite(scoreV12Live) && scoreV12Live > 0
        && !(pressEval?.floorFade?.status === 'VETO' && isFadeFLive(pickDate)),
    });
    finalUnitsApplied = mlDoorPolicy.units;
    if (mlDoorKind(mlDoorPolicy.action) === 'cut') hcStakeTier = 'MONITORING';
    if (mlDoorKind(mlDoorPolicy.action) === 'rescue') hcStakeTier = ML_DOOR_STAKE_TIER;
  }

  let top3Policy = null;
  if (!skipManualFlinch && isTop3PickLive(pickDate)) {
    top3Policy = applyTop3PickRung({
      units: finalUnitsApplied,
      odds: stakeOdds,
      sport: pick.sport,
      market: mkt,
      side,
      pickDate,
      positions: group,
      opponentUnits: oppositeStakeUnits(side, pick.sides),
    });
    if (top3Policy.fires && top3Policy.units > 0 && appliedStatus !== 'ACTIVE') {
      appliedStatus = 'ACTIVE';
      appliedReason = 'top3_pick_ags_bypass';
      mutedByAgs = false;
    }
    if (top3Policy.action === 'floor' || top3Policy.action === 'rescue') {
      finalUnitsApplied = top3Policy.units;
      hcStakeTier = TOP3_PICK_STAKE_TIER;
    }
  }

  let gapPolicy = null;
  if (!skipManualFlinch && isGapLeadLive(pickDate)) {
    gapPolicy = applyGapLeadRescue({
      units: finalUnitsApplied,
      odds: stakeOdds,
      sport: pick.sport,
      market: mkt,
      side,
      pickDate,
      positions: group,
      opponentUnits: oppositeStakeUnits(side, pick.sides),
      pressEdge: pressEval?.edge ?? null,
      confirmedWallets: gapConfirmedWallets(group, walletProfiles, pick.sport),
    });
    if ((gapPolicy.action === 'rescue' || gapPolicy.action === 'boost') && appliedStatus !== 'ACTIVE') {
      appliedStatus = 'ACTIVE';
      appliedReason = 'gap_lead_ags_bypass';
      mutedByAgs = false;
    }
    if (gapPolicy.action === 'rescue' || gapPolicy.action === 'boost') {
      finalUnitsApplied = gapPolicy.units;
      hcStakeTier = GAP_LEAD_STAKE_TIER;
    }
  }

  // Edge under 5, after the gap rung. Manual stake never entered the
  // ladder. Operator kill still wins, below. A stake already at 0 is left
  // alone. From Nov 6 steam on stays, and a missing blend stays. A side
  // this mute already zeroed stays zero through Nov 15. From Nov 16 the
  // mute passes, including a side it zeroed earlier the same day, and the
  // later stake rules size the ladder stake. T-15 still keeps a freeze.
  let edgeUnder5Policy = null;
  if (pressApplied && !skipManualFlinch) {
    const edgeAlreadyOff = (Number(sd.finalUnits) || 0) <= 0
      && (sd.mutedBy === EDGE_UNDER5_MUTED_BY || sd.v8_edgeUnder5Action === 'MUTE');
    edgeUnder5Policy = applyEdgeUnder5Mute({
      units: finalUnitsApplied,
      pressEdge: pressEval?.edge ?? null,
      pickDate,
      sport: pick.sport,
      market: mkt,
      odds: sideOdds,
      gapFires: gapPolicy?.fires === true,
      steamOn: pressEval?.steamOn === true,
      alreadyOff: edgeAlreadyOff,
      oppHasT5: oppHasT5Live,
      blendEdge: blendEdgeForSide({
        walletDetails: wd,
        side,
        sport: pick.sport,
        market: mkt,
        walletProfiles,
        odds: sideOdds,
      }),
    });
    if (edgeUnder5Policy.action === 'MUTE') {
      finalUnitsApplied = 0;
      hcStakeTier = 'MONITORING';
    }
  }

  const operatorKilled = isOperatorKilled(pick, side, sd);
  if (operatorKilled) finalUnitsApplied = 0;
  // Opening-week hold. Manual stake and operator kill still win.
  // The side stays on the doc so grading still records the result.
  const cbbMatureMute = !operatorKilled && !skipManualFlinch
    && cbbV12StakeMuted(pick.sport, pickDate);
  if (cbbMatureMute) {
    finalUnitsApplied = 0;
    hcStakeTier = 'MONITORING';
  }

  // Season tier-5 seats, after press-edge and the top-3 rung. The stake
  // stays where the card put it, then the seat floor/ceiling. A 6/14-day
  // margin with winner-align edge ≥ 11 adds 1u after the band. Odds cap
  // runs after the add. Rescues stay at 1u — the add does not lift them.
  let t5Policy = null;
  if (!skipManualFlinch) {
    let edgeWould = false;
    if (pressEdgeNetPolicy?.action === 'MUTE') {
      const would = applyEdgeUnder5Mute({
        units: pressEdgeNetPolicy.unitsPrePolicy,
        pressEdge: pressEval?.edge ?? null,
        pickDate,
        sport: pick.sport,
        market: mkt,
        odds: sideOdds,
        gapFires: gapPolicy?.fires === true,
        steamOn: pressEval?.steamOn === true,
        oppHasT5: oppHasT5Live,
        blendEdge: blendEdgeForSide({
          walletDetails: wd,
          side,
          sport: pick.sport,
          market: mkt,
          walletProfiles,
          odds: sideOdds,
        }),
      });
      edgeWould = would.action === 'MUTE';
    }
    const fadeZero = pressEval?.floorFade?.status === 'VETO'
      && isFadeFLive(pickDate)
      && pressEdgeNetPolicy?.action !== 'MUTE';
    const agsZero = mutedByAgs === true && pressEdgeNetPolicy?.action !== 'MUTE';
    t5Policy = applyT5Lead({
      units: finalUnitsApplied,
      pickDate,
      odds: sideOdds ?? sd.odds ?? null,
      walletDetails: wd,
      sport: pick.sport,
      side,
      market: mkt,
      steamOn: t5StSteamOn(liveTapeSnap),
      pressEdge: pressEval?.edge ?? null,
      manual: false,
      pressEdgeMuted: pressEdgeNetPolicy?.action === 'MUTE',
      fromRescue: mlDoorKind(mlDoorPolicy?.action) === 'rescue'
        || top3Policy?.action === 'rescue'
        || gapPolicy?.action === 'rescue',
      blocked: operatorKilled
        || cbbMatureMute
        || !!favJuicePolicy?.mutedBy
        || edgeUnder5Policy?.action === 'MUTE'
        || edgeWould
        || mlDoorKind(mlDoorPolicy?.action) === 'cut'
        || fadeZero
        || agsZero,
      winnerAlignEdge: winnerAlign?.edge ?? null,
    });
    if (t5Policy.action !== 'EXEMPT') {
      finalUnitsApplied = t5Policy.units;
      if (finalUnitsApplied > 0 && Number.isFinite(Number(sideOdds))) {
        finalUnitsApplied = Math.round(oddsCap(finalUnitsApplied, sideOdds) * 100) / 100;
      }
      if (t5Policy.action === 'RESCUE' && finalUnitsApplied > 0) {
        if (t5Policy.tier) hcStakeTier = t5Policy.tier;
        if (appliedStatus !== 'ACTIVE') {
          appliedStatus = 'ACTIVE';
          appliedReason = 't5_lead_rescue';
        }
      }
      if (t5Policy.action === 'MUTE') {
        hcStakeTier = 'MONITORING';
      }
    }
  }

  // Press-edge under-5 cap. After the seat, the 1-unit rescue, and the
  // odds cap. Under 5 stops at 1, except two moneylines at 2. Manual
  // stake never entered the ladder. Operator kill and the opening-week
  // hold already zeroed the side.
  let pressUnder5CapPolicy = null;
  if (!skipManualFlinch && !operatorKilled && !cbbMatureMute) {
    pressUnder5CapPolicy = applyPressUnder5Cap({
      units: finalUnitsApplied,
      pressEdge: pressEval?.edge ?? null,
      pickDate,
      market: mkt,
      seatId: t5Policy?.seat?.id ?? null,
      for14: t5Policy?.lead?.for14 ?? 0,
      against: t5Policy?.lead?.a ?? 0,
      ledger: t5Policy?.lead?.ledger === true,
    });
    if (pressUnder5CapPolicy.action !== 'EXEMPT') {
      finalUnitsApplied = pressUnder5CapPolicy.units;
    }
  }
  // Favorite juice again, after every rung that can put units back.
  // Manual stake never entered the ladder. A price juicier than -425
  // ends at 0 on every sport, including one the under-5 cap left at 1u.
  if (!skipManualFlinch && !operatorKilled && finalUnitsApplied > 0) {
    const favJuiceAfter = applyFavJuiceLastPublish({
      units: finalUnitsApplied,
      odds: stakeOdds,
      pickDate,
      priorPolicy: favJuicePolicy,
    });
    if (favJuiceAfter.muted) {
      finalUnitsApplied = 0;
      favJuicePolicy = favJuiceAfter.policy;
      hcStakeTier = 'MONITORING';
    }
  }
  // Tier-5 market-edge rescue. The under-5 cap and the juice have
  // already run, so a 3u stays 3u and a price juicier than -425 stays 0.
  // The next cycle scores it again until the freeze.
  let t5EdgeBandPolicy = null;
  if (!skipManualFlinch && !operatorKilled) {
    t5EdgeBandPolicy = applyT5EdgeBandRescue({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      odds: stakeOdds,
      opponentUnits: oppositeStakeUnits(side, pick.sides),
      t4: { for: trustMarginRead(pressEval?.trust?.mktFor, pressEval?.trust?.mktAg).tFor },
      manual: skipManualFlinch,
      killed: operatorKilled,
      label: t5EdgeBandLabel({
        units: finalUnitsApplied,
        killed: operatorKilled,
        cbb: cbbMatureMute,
        pressApplied,
        favJuice: !!favJuicePolicy?.mutedBy,
        edgeUnder5: edgeUnder5Policy?.action === 'MUTE',
        t5Mute: !!t5Policy?.mutedBy,
        doorCut: mlDoorKind(mlDoorPolicy?.action) === 'cut',
        hole: pressEdgeNetPolicy?.clause === 'hole',
        pressEdgeNet: !!pressEdgeNetPolicy?.mutedBy,
        quality: mutedByAgs,
        market: mkt,
      }),
    });
    if (t5EdgeBandPolicy.action === 'RESCUE') {
      finalUnitsApplied = t5EdgeBandPolicy.units;
      appliedStatus = 'ACTIVE';
      hcStakeTier = T5_EDGE_BAND_STAKE_TIER;
    }
  }
  // Price moved against and the wallet edge is under 3.5. After every
  // rung that can put units back, including the 3u rescue. Manual stake
  // and an operator kill stay. The T-15 freeze already returned.
  let movedAgainstPolicy = null;
  {
    const tapeMoved = pinnTapeFromMeta(gameMeta, pick, mkt, side, sd);
    movedAgainstPolicy = movedAgainstOnSide({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      odds: stakeOdds,
      walletDetails: wd,
      side,
      profiles: walletProfiles,
      manual: skipManualFlinch,
      killed: operatorKilled,
      pinnGame: tapeMoved.pinnGame,
      line: tapeMoved.ticketLine,
      commenceMs: tapeMoved.commenceMs,
      storedSteam: sd?.v8_steam || null,
      polySteam: tapeMoved.polySteam,
      nowMs: now,
    });
    if (movedAgainstPolicy.action === 'MUTE') {
      finalUnitsApplied = 0;
      hcStakeTier = 'MONITORING';
    }
  }
  // Short move under the market edge, then the 10% resize. After the
  // wallet-edge against mute, on the stake about to ship. The two bands
  // do not overlap. Manual stake and an operator kill stay.
  let steamBookPolicy = null;
  {
    const tapeSteam = pinnTapeFromMeta(gameMeta, pick, mkt, side, sd);
    steamBookPolicy = steamBookOnSide({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      odds: stakeOdds,
      side,
      pressEdge: pressEval?.edge,
      mktFor: pressEval?.trust?.mktFor,
      mktAg: pressEval?.trust?.mktAg,
      ceiling: t5Policy?.seat?.ceiling,
      manual: skipManualFlinch,
      killed: operatorKilled,
      hold: pressEval?.rung === TRUST_G_STAKE_TIER,
      pinnGame: tapeSteam.pinnGame,
      line: tapeSteam.ticketLine,
      commenceMs: tapeSteam.commenceMs,
      storedSteam: sd?.v8_steam || null,
      polySteam: tapeSteam.polySteam,
      nowMs: now,
    });
    if (steamBookPolicy.mute.action === 'MUTE') {
      finalUnitsApplied = 0;
      hcStakeTier = 'MONITORING';
    } else if (steamBookPolicy.resize.action === 'BOOST') {
      finalUnitsApplied = steamBookPolicy.units;
    } else if (steamBookPolicy.mid.action === 'ADD' || steamBookPolicy.mid.action === 'CUT') {
      finalUnitsApplied = steamBookPolicy.units;
      if (!(finalUnitsApplied > 0)) hcStakeTier = 'MONITORING';
    }
  }
  // Summer EDGE last among size overlays. Juice still zeros a price
  // juicier than -425. A 10+ stake over 1 and under 3 doubles. A 1u
  // stake at 10+ goes to 0. 5 up to 10 keeps the ladder stake and
  // caps it at 2.5. Under 5, a stake under 3 goes to 0, except a
  // moneyline whose price has shortened. Manual stake and an operator
  // kill stay. The T-15 freeze already returned.
  let ogEdgeStakePolicy = null;
  if (!skipManualFlinch && !operatorKilled) {
    ogEdgeStakePolicy = applyOgEdgeStake({
      units: finalUnitsApplied,
      edge: winnerAlign?.edge ?? null,
      pickDate,
      sport: pick.sport,
      market: mkt,
      move: steamBookPolicy?.mute?.m ?? null,
      odds: sideOdds ?? sd.odds ?? null,
      hold: pressEval?.rung === TRUST_G_STAKE_TIER,
    });
    if (ogEdgeStakePolicy.action === 'MUTE'
        || ogEdgeStakePolicy.action === 'DOUBLE'
        || ogEdgeStakePolicy.action === 'CAP') {
      finalUnitsApplied = ogEdgeStakePolicy.units;
      if (!(finalUnitsApplied > 0)) hcStakeTier = 'MONITORING';
    }
  }
  // Moneyline mini. After every other size. An 8+ mini at 0.75× up to
  // 1.5× with nobody against is 3u, or 4u when the line has shortened.
  // Somebody against is 2u on a shorten and 0 otherwise. Manual stake
  // and an operator kill stay. The T-15 freeze already returned.
  let mlMiniPolicy = null;
  if (!skipManualFlinch && !operatorKilled) {
    mlMiniPolicy = applyMlMiniRung({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      steam: steamBookPolicy?.mute?.m ?? null,
    });
    if (mlMiniPolicy.action === 'STAKE' || mlMiniPolicy.action === 'MUTE') {
      finalUnitsApplied = mlMiniPolicy.units;
      if (mlMiniPolicy.action === 'STAKE' && finalUnitsApplied > 0) {
        hcStakeTier = ML_MINI_STAKE_TIER;
      }
      if (!(finalUnitsApplied > 0)) hcStakeTier = 'MONITORING';
    }
  }
  // Spread steam. After the moneyline mini. Skill of 8 or more on this
  // side of the number, at this size of the number, and a shorten of 4.5
  // or more: the side is 3u. Both shorten rungs are 3u. A smaller move
  // stays on the stake that arrived. Manual stake and an operator kill
  // stay. The T-15 freeze already returned.
  let spreadSteamPolicy = null;
  if (!skipManualFlinch && !operatorKilled) {
    spreadSteamPolicy = applySpreadSteamRung({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      steam: steamBookPolicy?.mute?.m ?? null,
    });
    if (spreadSteamPolicy.action === 'STAKE') {
      finalUnitsApplied = spreadSteamPolicy.units;
      if (finalUnitsApplied > 0) hcStakeTier = SPREAD_STEAM_STAKE_TIER;
    }
  }
  // Total mini. After the spread rung. A mini at 0.75× up to 1.5× with
  // skill of 8 or more on this side of the number, a press edge of 5 or
  // more, and a shorten under 4.5: the side is 3u. A tenth of 4.5 or more, a line moving
  // against, and a press edge under 5 stay. Manual stake and an operator
  // kill stay. The T-15 freeze already returned.
  let totalMiniPolicy = null;
  if (!skipManualFlinch && !operatorKilled) {
    totalMiniPolicy = applyTotalMiniRung({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      press: pressEval?.edge ?? null,
      steam: steamBookPolicy?.mute?.m ?? null,
    });
    if (totalMiniPolicy.action === 'STAKE') {
      finalUnitsApplied = totalMiniPolicy.units;
      if (finalUnitsApplied > 0) hcStakeTier = TOTAL_MINI_STAKE_TIER;
    }
  }
  // Moneyline press. After the total mini. From 2026-11-17 a wallet
  // already 8 points over the price in that exact band is 4u when the
  // summer edge is 5 or more, and 4u under 5 only when the line has
  // shortened. A flat or missing shorten under 5 is 0. A missing edge
  // stays. A price juicier than −425 stays. Manual stake and an operator
  // kill stay. The T-15 freeze already returned.
  let mlPressPolicy = null;
  if (!skipManualFlinch && !operatorKilled) {
    mlPressPolicy = applyMlPressRung({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      odds: sideOdds ?? sd.odds ?? null,
      steam: steamBookPolicy?.mute?.m ?? null,
      edge: winnerAlign?.edge ?? null,
    });
    if (mlPressPolicy.action === 'STAKE' || mlPressPolicy.action === 'MUTE') {
      finalUnitsApplied = mlPressPolicy.units;
      if (mlPressPolicy.action === 'STAKE' && finalUnitsApplied > 0) {
        hcStakeTier = ML_PRESS_STAKE_TIER;
      }
      if (!(finalUnitsApplied > 0)) hcStakeTier = 'MONITORING';
    }
  }
  // v13 moneyline. After the press. A market-qualified wallet, nobody
  // qualified against. Edge under 0 is 2 at −150 or shorter, and a
  // longer price stays. Edge 0 up to 10: steam against is 0, flat
  // through a shorten under 4.5 is 4 at −110 or shorter and 2 at +110,
  // pick'em included, 4.5 up to 10 is 0.75, and 10 or more is 4. Edge
  // 10 or more: steam against is 0, then 3 at −150 or shorter and 1.5
  // longer than that. A missing edge, a missing steam on an edge of 0
  // or more, and a price juicier than −425 stay. The price is the book,
  // the same number fav juice reads. The dog cap still rules a sized bet:
  // longer than +200 is 0. Manual stake and an operator kill
  // stay. The T-15 freeze already returned. Always evaluate every ML side
  // so the stamp is current (PASS/EXEMPT overwrite prior STAKE fields).
  // From 2026-11-23 those sizes are retired and the ladder in v13MlPath.js
  // is the size: 4 / 3 / 2.5 / 2 / 1 in every sport, 0 on an edge under 0
  // or steam against. The half rule, the steam sizes, and the 2 on an edge
  // under 0 are gone. This is the last write to a moneyline stake before
  // the V12+ ML disable. From that date the disable keeps one old rung,
  // STEAM-C at 3u, so the stake is this path's, STEAM-C's 3u, or 0.
  // From 2026-11-24 the wallet gate has a second way in, the spread door:
  // a level moneyline count and the trusted spread count ahead by 1 or
  // more on this team, read from the game's spread positions.
  // Spread agreement, the same date: +1u on a ladder stake when the
  // moneyline count is ahead and the spread count is ahead on the team;
  // the wide door (spread count ahead by 2, moneyline count not behind)
  // is the price size on an edge under 0 or no edge number. A side the
  // wide door opened (v8_v13MlOpenedBy) stays on the price size, and is
  // 0 once the door shuts.
  let v13MlPolicy = null;
  if (mkt === 'ML') {
    v13MlPolicy = applyV13MlPath({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      spreadPositions: gameMarketPositions(pick.sport, pick.gameKey, 'SPREAD'),
      odds: stakeOdds,
      steam: steamBookPolicy?.mute?.m ?? null,
      edge: winnerAlign?.edge ?? null,
      manual: skipManualFlinch,
      killed: operatorKilled,
      opened: sd[V13_ML_OPENED_BY_FIELD] === V13_ML_DOOR_SPREAD_WIDE,
    });
    if (!skipManualFlinch && !operatorKilled
        && (v13MlPolicy.action === 'STAKE' || v13MlPolicy.action === 'MUTE')) {
      finalUnitsApplied = v13MlPolicy.units;
      if (v13MlPolicy.action === 'STAKE' && finalUnitsApplied > 0) {
        hcStakeTier = V13_ML_STAKE_TIER;
      }
      if (!(finalUnitsApplied > 0)) hcStakeTier = 'MONITORING';
    }
  }
  // Trusted spread path. Last on a spread, every sport from 2026-11-23.
  // It owns the stake: the trusted count ahead by 1 or more and the
  // wallets' spread records ahead by 2 or more is 3u or 1u by its
  // ladder, and every other side is 0, whatever the rungs before it
  // wrote. A morning with no list is 0. The line is the ticket's: the
  // lock line, else the peak line. The v12 score is not read. Manual
  // stake and an operator kill stay. The T-15 freeze already returned.
  // Always evaluated so the stamp is current.
  // From 2026-11-24 a ladder stake takes 1u more when the trusted
  // moneyline wallets are ahead on the same team, read from the game's
  // moneyline positions.
  let trustedSpreadPolicy = null;
  if (mkt === 'SPREAD') {
    trustedSpreadPolicy = applyTrustedSpreadPath({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      mlPositions: gameMarketPositions(pick.sport, pick.gameKey, 'ML'),
      odds: stakeOdds,
      line: sd?.lock?.line ?? sd?.peak?.line ?? null,
      score: scoreV12Live,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
    if (trustedSpreadPolicy.action === 'STAKE' || trustedSpreadPolicy.action === 'MUTE') {
      finalUnitsApplied = trustedSpreadPolicy.units;
      hcStakeTier = trustedSpreadPolicy.action === 'STAKE' && finalUnitsApplied > 0
        ? TRUSTED_SPREAD_STAKE_TIER
        : 'MONITORING';
    }
  }

  // Trusted total path. Last on a total, every sport from 2026-11-23. It
  // owns the stake. From TRUSTED_TOTAL_ONE_SIZE_FROM: list wallets ahead
  // by 1 or more and a first-sight steam read under 8% is 2u, 3u with one
  // totals star on the side, 4u with two (none against). From
  // TRUSTED_TOTAL_ALONE_FROM a side below the star rungs whose list
  // wallet is the only tracked wallet on it is 1u. Before it:
  // steam of 1% or more was 3u or 2u by the ladder. Every other side is
  // 0, whatever the rungs before it wrote. A morning with no list is 0.
  // The v12 score is not read. Manual stake and an operator kill stay.
  // The T-15 freeze already returned. Always evaluated so the stamp is
  // current.
  let trustedTotalPolicy = null;
  if (mkt === 'TOTAL') {
    const otherTotalSide = pick.sides?.[{ over: 'under', under: 'over' }[side] || ''];
    trustedTotalPolicy = applyTrustedTotalPath({
      manualAgainst: !!otherTotalSide && !otherTotalSide.superseded
        && Number.isFinite(otherTotalSide.manualStake) && otherTotalSide.manualStake > 0,
      // The side still carries the path's stake from an earlier scan: a
      // read that no longer stakes it is a mute, so the lock units and
      // the health block follow the bet to 0.
      staked: sd.v8_trustedTotalAction === 'STAKE' && Number(sd.finalUnits) > 0,
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      // Every line a wallet holds on the full game, far alts included.
      positions: totalLadderPositions(pick.sport, pick.gameKey, group),
      odds: stakeOdds,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
    if (trustedTotalPolicy.action === 'STAKE' || trustedTotalPolicy.action === 'MUTE') {
      finalUnitsApplied = trustedTotalPolicy.units;
      hcStakeTier = trustedTotalPolicy.action === 'STAKE' && finalUnitsApplied > 0
        ? TRUSTED_TOTAL_STAKE_TIER
        : 'MONITORING';
    }
  }

  // Board score. Last on every moneyline, spread, and total in NHL, NBA,
  // NFL, and CFB from BOARD_SCORE_FROM. It reads each wallet's record on
  // our own graded cards: the best wallet on the card against the best
  // wallet on the other side (the team, both markets, on a spread).
  //   moneyline  ahead: at least 3u, 2u when the paths left it at 0.
  //              behind: 0.
  //   spread     ahead: as the paths left it (no floor and no rescue from
  //              BOARD_SCORE_SPREAD_RAISE_OFF_FROM). behind: 0.
  //   total      ahead: 2u when the paths left it at 0.
  //              level or behind: 0.
  // Then no card is staked against our card on the other team in the
  // sister market, and a moneyline and a spread on one team are at most
  // 6u together. A moneyline is read at the stake the V12+ disable below
  // leaves, and a stake this rule changed is not touched by that step.
  // Manual stake and an operator kill stay. The T-15 freeze already
  // returned. Always evaluated so the stamp is current.
  let boardPolicy = null;
  {
    let boardUnitsIn = finalUnitsApplied;
    if (mkt === 'ML') {
      const afterDisable = applyV12plusMlStakeDisable({
        market: mkt,
        units: finalUnitsApplied,
        operatorKilled,
        manual: skipManualFlinch,
        v13Action: v13MlPolicy?.action ?? null,
        stakeTier: hcStakeTier,
        pickDate,
        odds: stakeOdds,
      });
      if (afterDisable.applied) boardUnitsIn = 0;
      else if (afterDisable.resized) boardUnitsIn = afterDisable.units;
    }
    const boardCtx = boardScoreContext({
      sport: pick.sport,
      gameKey: pick.gameKey,
      market: mkt,
      side,
      own: boardTrustWallets(pressEval?.trust) ?? boardStampWallets(sd),
    });
    boardPolicy = applyBoardScore({
      pickDate,
      sport: pick.sport,
      market: mkt,
      units: boardUnitsIn,
      odds: stakeOdds ?? sideOdds,
      read: boardCtx.read,
      manual: skipManualFlinch,
      killed: operatorKilled,
      canRescue: sd.superseded !== true,
      oppositeUnits: boardCtx.oppositeUnits,
      peerOpp: boardCtx.peerOpp,
      peerSame: boardCtx.peerSame,
      held: boardHeldCard(sd),
    });
    if (boardPolicy.applied) {
      finalUnitsApplied = boardPolicy.units;
      if (boardScoreRescued(boardPolicy)) hcStakeTier = BOARD_SCORE_STAKE_TIER;
      else if (!(finalUnitsApplied > 0)) hcStakeTier = 'MONITORING';
    }
  }
  // Early move against. Last of every size step, on the stake the board
  // score left. A spread or a total whose Pinnacle main line moved 1+
  // points of win probability against the side while the limits were
  // still low is 0. A moneyline is read and stamped and stays. Manual
  // stake and an operator kill stay. The T-15 freeze already returned.
  // Always evaluated so the stamp is current.
  let earlyMovePolicy = null;
  {
    const tapeEarly = pinnTapeFromMeta(gameMeta, pick, mkt, side, sd);
    earlyMovePolicy = decideEarlyMove({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      pinnGame: tapeEarly.pinnGame,
      commenceMs: tapeEarly.commenceMs,
      nowMs: now,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
    if (earlyMoveMuted(earlyMovePolicy)) {
      finalUnitsApplied = 0;
      hcStakeTier = 'MONITORING';
    }
  }
  const earlyMuted = earlyMoveMuted(earlyMovePolicy);
  // Moneyline skill. Last of every size step on a moneyline, from
  // ML_SKILL_FROM. It counts the wallets whose line read on this sport's
  // moneylines clears the bar (trustedList.js), on this side and on the
  // other side. More for than against is 1u more, to at most 5u. One or
  // more against and none for is at most 1u. It does not open a side,
  // rescue a 0, or take a stake to 0. It reads the stake the V12+ disable
  // below leaves, and a stake this rule changed is not touched by that
  // step. Manual stake and an operator kill stay. The T-15 freeze already
  // returned. Always evaluated so the stamp is current.
  let mlSkillPolicy = null;
  if (mkt === 'ML') {
    let skillUnitsIn = finalUnitsApplied;
    const afterDisable = applyV12plusMlStakeDisable({
      market: mkt,
      units: finalUnitsApplied,
      operatorKilled,
      manual: skipManualFlinch,
      v13Action: v13MlPolicy?.action ?? null,
      stakeTier: hcStakeTier,
      pickDate,
      odds: stakeOdds,
      boardKept: boardPolicy?.applied === true,
    });
    if (afterDisable.applied) skillUnitsIn = 0;
    else if (afterDisable.resized) skillUnitsIn = afterDisable.units;
    mlSkillPolicy = applyMlSkillRung({
      units: skillUnitsIn,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
    if (mlSkillPolicy.applied) finalUnitsApplied = mlSkillPolicy.units;
  }
  const mlSkillApplied = mlSkillPolicy?.applied === true;
  // Moneyline wallet count. After the skill rule, from ML_WALLET_COUNT_FROM
  // (mlWalletCount.js). NBA, NFL, CFB, and NHL moneylines: two or more
  // trusted wallets on the side (the count stamped as v8_trustedListFor)
  // is at least 3u under the dog cap, and fewer is at most 2u. It does not
  // open a side, rescue a 0, or take a stake to 0. Like the skill rule it
  // reads the stake the V12+ disable below leaves, and a stake this rule
  // changed is not touched by that step. Manual stake and an operator
  // kill stay. The T-15 freeze already returned. Always evaluated so the
  // stamp is current.
  let mlCountPolicy = null;
  // The ladder stake the confirmation reads: before the skill rule and
  // before this one.
  let mlLadderUnits = null;
  if (mkt === 'ML') {
    let countUnitsIn = finalUnitsApplied;
    if (!mlSkillApplied) {
      const afterDisable = applyV12plusMlStakeDisable({
        market: mkt,
        units: finalUnitsApplied,
        operatorKilled,
        manual: skipManualFlinch,
        v13Action: v13MlPolicy?.action ?? null,
        stakeTier: hcStakeTier,
        pickDate,
        odds: stakeOdds,
        boardKept: boardPolicy?.applied === true,
      });
      if (afterDisable.applied) countUnitsIn = 0;
      else if (afterDisable.resized) countUnitsIn = afterDisable.units;
    }
    mlCountPolicy = applyMlWalletCount({
      units: countUnitsIn,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      odds: stakeOdds,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
    if (mlCountPolicy.applied) {
      mlLadderUnits = mlSkillApplied ? mlSkillPolicy.unitsPre : mlCountPolicy.unitsPre;
      finalUnitsApplied = mlCountPolicy.units;
    }
  }
  const mlCountApplied = mlCountPolicy?.applied === true;
  // A board score rescue the early move took to 0 is not a rescue, and a
  // stake the board score had already cut is the board's mute.
  const boardRescued = !earlyMuted && boardScoreRescued(boardPolicy);
  const boardMuted = boardScoreMuted(boardPolicy);

  // ─── lockStage promote/demote — v12 gate ──────────────────────────────
  // Ship floor: v12 score > 0 (the mute boundary), OR a CONFIRMED-Q1 /
  // CONFIRMED-UNOPP / TRUST rescue that forced through an AGS mute.
  // Computed on full pipeline units BEFORE the V12+ ML stake disable so
  // lockStage matches Nov-18 behavior; units are forced to 0 afterward.
  let appliedLockStage = lockStage;
  let lockStageReason = null;
  const trustShip = appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && isTrustAgsBypass(pressEval);
  // A v13 moneyline stake ships on its own. The v12 score does not have
  // to be positive on the side: the path sizes it, the health block reads
  // ACTIVE, and the lock has to match the bet. Before 2026-11-20 evening
  // this read the pre-v13 status, so a v13 stake on a side the v12 score
  // had muted kept its units and stayed SHADOW, off the board.
  const v13Ships = !operatorKilled
    && finalUnitsApplied > 0
    && v13MlPolicy?.action === 'STAKE';
  // The same for a spread the trusted spread path stakes from 2026-11-22.
  // It does not read the v12 score, so the side it stakes can be one the
  // score muted. Without this the stake keeps its units and stays SHADOW.
  const listSpreadShips = !operatorKilled
    && finalUnitsApplied > 0
    && trustedSpreadPolicy?.action === 'STAKE'
    && (trustedSpreadPolicy?.rule === 'gate' || trustedSpreadPolicy?.rule === 'ladder');
  // And for a total the trusted total path stakes from 2026-11-23.
  const listTotalShips = !operatorKilled
    && finalUnitsApplied > 0
    && trustedTotalPolicy?.action === 'STAKE';
  // A side the board score rescued ships the same way.
  const boardShips = !operatorKilled
    && finalUnitsApplied > 0
    && boardRescued;
  // A path stake the board score took to 0 is still the path's side: the
  // lock stays where the path put it and the side is not superseded for
  // a v12 flip. The card is a 0u record, muted by the board score.
  const boardCutHolds = !operatorKilled
    && boardMuted
    && (v13MlPolicy?.action === 'STAKE'
      || (trustedSpreadPolicy?.action === 'STAKE'
        && (trustedSpreadPolicy?.rule === 'gate' || trustedSpreadPolicy?.rule === 'ladder'))
      || trustedTotalPolicy?.action === 'STAKE');
  // The same for a path stake the early move took to 0.
  const earlyCutHolds = !operatorKilled
    && earlyMuted
    && (v13MlPolicy?.action === 'STAKE'
      || (trustedSpreadPolicy?.action === 'STAKE'
        && (trustedSpreadPolicy?.rule === 'gate' || trustedSpreadPolicy?.rule === 'ladder'))
      || trustedTotalPolicy?.action === 'STAKE');
  const listShips = v13Ships || listSpreadShips || listTotalShips || boardShips || boardCutHolds || earlyCutHolds;
  const passesShipFloor = (
    appliedStatus === 'ACTIVE'
    && scoreV12Live != null
    && scoreV12Live > 0
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && (confirmedQ1Rescued || confirmedUnoppRescued || hardUnoppFloorPolicy?.action === 'FLOOR')
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && pressMirrorApplied
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && (top3Policy?.action === 'rescue' || top3Policy?.action === 'floor' || top3Policy?.fires)
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && (gapPolicy?.action === 'rescue' || gapPolicy?.action === 'boost')
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && t5EdgeBandPolicy?.action === 'RESCUE'
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && t5Policy?.action === 'RESCUE'
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && mlMiniPolicy?.action === 'STAKE'
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && spreadSteamPolicy?.action === 'STAKE'
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && totalMiniPolicy?.action === 'STAKE'
  ) || (
    appliedStatus === 'ACTIVE'
    && finalUnitsApplied > 0
    && mlPressPolicy?.action === 'STAKE'
  ) || listShips || trustShip;
  if (passesShipFloor) {
    if (lockStage !== 'LOCKED') {
      appliedLockStage = 'LOCKED';
      if (scoreV12Live != null && scoreV12Live > 0) lockStageReason = 'agsv12_positive_score';
      else if (mlMiniPolicy?.action === 'STAKE') lockStageReason = 'ml_mini_rung';
      else if (spreadSteamPolicy?.action === 'STAKE') lockStageReason = 'spread_steam_rung';
      else if (totalMiniPolicy?.action === 'STAKE') lockStageReason = 'total_mini_rung';
      else if (v13MlPolicy?.action === 'STAKE') lockStageReason = 'v13_ml_path';
      else if (listSpreadShips) lockStageReason = 'list_spread_path';
      else if (listTotalShips) lockStageReason = 'list_total_path';
      else if (boardShips) lockStageReason = 'board_score_rescue';
      else if (boardCutHolds) lockStageReason = 'board_score_cut';
      else if (earlyCutHolds) lockStageReason = 'early_move_cut';
      else if (mlPressPolicy?.action === 'STAKE') lockStageReason = 'ml_press_rung';
      else if (pressMirrorApplied) lockStageReason = PRESS_M_SUPERSEDED_REASON;
      else if (trustShip) {
        lockStageReason = isTrustMRule(pressEval?.trust?.rule) ? 'trust_m_ags_bypass' : 'trust_rung_ags_bypass';
      } else if (gapPolicy?.action === 'rescue' || gapPolicy?.action === 'boost') lockStageReason = 'gap_lead_ags_bypass';
      else if (t5EdgeBandPolicy?.action === 'RESCUE') lockStageReason = 't5_edge_band_rescue';
      else if (top3Policy?.fires) lockStageReason = 'top3_pick_ags_bypass';
      else if (confirmedQ1Rescued) lockStageReason = 'confirmed_q1_ags_bypass';
      else lockStageReason = 'confirmed_unopp_ags_bypass';
    } else {
      appliedLockStage = 'LOCKED';
    }
  } else {
    if (lockStage !== 'SHADOW') {
      appliedLockStage = 'SHADOW';
      lockStageReason = appliedReason === 'agsv12_mute_below_zero'
        ? 'agsv12_mute_below_zero'
        : 'agsv12_no_signal';
    } else {
      appliedLockStage = 'SHADOW';
    }
  }

  // What the doc currently has stamped (so we can detect a real change).
  const stampedStatus = sd.health?.status || null;
  const stampedTier = sd.v8_lockTier || null;
  const stampedDw = sd.v8_walletConsensusDelta;
  const stampedDq = sd.v8_walletConsensusQualityMargin;
  const stampedHc = sd.v8_hcMargin;
  const stampedConsVer = sd.v8_walletConsensusVersion;
  const stampedLockStage = sd.lockStage || null;

  // Build the patch — only write fields that actually changed (or stale).
  const patch = {};
  let wroteAnything = false;
  const changes = [];

  // Health status / reasons — always overwritten with the current cycle's
  // truth. UI reads `health.status` to decide lock display state.
  const reasons = [];
  if (appliedReason) reasons.push(appliedReason);
  if (pressApplied && pressEval?.reason) {
    reasons.push(`press:${pressMirrorApplied ? pressMirror.reason : pressEval.reason}`);
  }
  if (clvPolicy.reason && !reasons.includes(clvPolicy.reason)) reasons.push(clvPolicy.reason);
  if (tapePolicy?.reason && !reasons.includes(tapePolicy.reason)) reasons.push(tapePolicy.reason);
  if (qConvPolicy?.reason && !reasons.includes(qConvPolicy.reason)) reasons.push(qConvPolicy.reason);
  if (foolsGoldPolicy?.reason && !reasons.includes(foolsGoldPolicy.reason)) reasons.push(foolsGoldPolicy.reason);
  if (flinchFailOpenPolicy?.reason && !reasons.includes(flinchFailOpenPolicy.reason)) reasons.push(flinchFailOpenPolicy.reason);
  if (maxSrSub4Policy?.reason && !reasons.includes(maxSrSub4Policy.reason)) reasons.push(maxSrSub4Policy.reason);
  if (noConfirmedPolicy?.reason && !reasons.includes(noConfirmedPolicy.reason)) reasons.push(noConfirmedPolicy.reason);
  if (topCrowdedPolicy?.reason && !reasons.includes(topCrowdedPolicy.reason)) reasons.push(topCrowdedPolicy.reason);
  if (evDriftPolicy?.reason && !reasons.includes(evDriftPolicy.reason)) reasons.push(evDriftPolicy.reason);
  if (climatePolicy?.reason && !reasons.includes(climatePolicy.reason)) reasons.push(climatePolicy.reason);
  if (sportUnlockPolicy?.reason && !reasons.includes(sportUnlockPolicy.reason)) reasons.push(sportUnlockPolicy.reason);
  if (steamTailPolicy?.reason && !reasons.includes(steamTailPolicy.reason)) reasons.push(steamTailPolicy.reason);
  if (favJuicePolicy?.reason && !reasons.includes(favJuicePolicy.reason)) reasons.push(favJuicePolicy.reason);
  if (pressEdgeNetPolicy?.reason && !reasons.includes(pressEdgeNetPolicy.reason)) reasons.push(pressEdgeNetPolicy.reason);
  if (edgeUnder5Policy?.reason && !reasons.includes(edgeUnder5Policy.reason)) reasons.push(edgeUnder5Policy.reason);
  if (t5Policy?.reason && !reasons.includes(t5Policy.reason)) reasons.push(t5Policy.reason);
  if (mlDoorPolicy?.reason && !reasons.includes(mlDoorPolicy.reason)) reasons.push(mlDoorPolicy.reason);
  if (unitTierPolicy?.reason && !reasons.includes(unitTierPolicy.reason)) reasons.push(unitTierPolicy.reason);
  if (boardSharePolicy?.reason && !reasons.includes(boardSharePolicy.reason)) reasons.push(boardSharePolicy.reason);
  if (stFatPolicy?.reason && !reasons.includes(stFatPolicy.reason)) reasons.push(stFatPolicy.reason);
  if (marketSkillPolicy?.reason && !reasons.includes(marketSkillPolicy.reason)) reasons.push(marketSkillPolicy.reason);
  if (hardExceptionPolicy?.reason && !reasons.includes(hardExceptionPolicy.reason)) reasons.push(hardExceptionPolicy.reason);
  if (hardAgPolicy?.reason && !reasons.includes(hardAgPolicy.reason)) reasons.push(hardAgPolicy.reason);
  if (hardStForPolicy?.reason && !reasons.includes(hardStForPolicy.reason)) reasons.push(hardStForPolicy.reason);
  if (hardUnoppFloorPolicy?.reason && !reasons.includes(hardUnoppFloorPolicy.reason)) reasons.push(hardUnoppFloorPolicy.reason);
  if (formTierPolicy?.reason && !reasons.includes(formTierPolicy.reason)) reasons.push(formTierPolicy.reason);
  if (boardPolicy?.applied) reasons.unshift(`${BOARD_SCORE_REASON}:${boardPolicy.reason}`);
  if (earlyMuted) reasons.unshift(`${EARLY_MOVE_REASON}:${earlyMovePolicy.reason}`);
  // Preserve diagnostic-only badge signals from prior cycles (they don't
  // change status but the UI uses them for chip rendering).
  if (sd.health?.reasons) {
    for (const r of sd.health.reasons) {
      if (['wps_flipped_diag', 'opp_side_stronger_diag'].includes(r) && !reasons.includes(r)) {
        reasons.push(r);
      }
    }
  }
  // CLV/tape/qConv/FOOLS cancel → MUTED.
  const qConvMuted = qConvPolicy?.action === 'MUTE'
    && Number.isFinite(qConvPolicy.unitsPrePolicy)
    && qConvPolicy.unitsPrePolicy > 0;
  const foolsMuted = foolsGoldPolicy?.action === 'MUTE'
    && Number.isFinite(foolsGoldPolicy.unitsPrePolicy)
    && foolsGoldPolicy.unitsPrePolicy > 0;
  const flinchMuted = flinchFailOpenPolicy?.action === 'MUTE'
    && Number.isFinite(flinchFailOpenPolicy.unitsPrePolicy)
    && flinchFailOpenPolicy.unitsPrePolicy > 0;
  const maxSrMuted = maxSrSub4Policy?.action === 'MUTE'
    && Number.isFinite(maxSrSub4Policy.unitsPrePolicy)
    && maxSrSub4Policy.unitsPrePolicy > 0;
  const noConfirmedMuted = noConfirmedPolicy?.action === 'MUTE'
    && Number.isFinite(noConfirmedPolicy.unitsPrePolicy)
    && noConfirmedPolicy.unitsPrePolicy > 0;
  const topCrowdedMuted = topCrowdedPolicy?.action === 'MUTE'
    && Number.isFinite(topCrowdedPolicy.unitsPrePolicy)
    && topCrowdedPolicy.unitsPrePolicy > 0;
  const evDriftMuted = evDriftPolicy?.action === 'MUTE'
    && Number.isFinite(evDriftPolicy.unitsPrePolicy)
    && evDriftPolicy.unitsPrePolicy > 0;
  const steamTailMuted = steamTailPolicy?.action === 'MUTE'
    && Number.isFinite(steamTailPolicy.unitsPrePolicy)
    && steamTailPolicy.unitsPrePolicy > 0;
  const favJuiceMuted = favJuicePolicy?.action === 'MUTE'
    && Number.isFinite(favJuicePolicy.unitsPrePolicy)
    && favJuicePolicy.unitsPrePolicy > 0;
  const unitTierMuted = unitTierPolicy?.action === 'MUTE'
    && Number.isFinite(unitTierPolicy.unitsPrePolicy)
    && unitTierPolicy.unitsPrePolicy > 0;
  const boardShareMuted = boardSharePolicy?.action === 'MUTE'
    && Number.isFinite(boardSharePolicy.unitsPrePolicy)
    && boardSharePolicy.unitsPrePolicy > 0;
  const stFatMuted = stFatPolicy?.action === 'MUTE'
    && Number.isFinite(stFatPolicy.unitsPrePolicy)
    && stFatPolicy.unitsPrePolicy > 0;
  const marketSkillMuted = marketSkillPolicy?.action === 'MUTE'
    && Number.isFinite(marketSkillPolicy.unitsPrePolicy)
    && marketSkillPolicy.unitsPrePolicy > 0;
  const hardExceptionRescued = hardExceptionPolicy?.action === 'RESCUE'
    && Number.isFinite(hardExceptionPolicy.units)
    && hardExceptionPolicy.units > 0;
  const hardAgMuted = hardAgPolicy?.action === 'MUTE'
    && Number.isFinite(hardAgPolicy.unitsPrePolicy)
    && hardAgPolicy.unitsPrePolicy > 0;
  const hardStForMuted = hardStForPolicy?.action === 'MUTE'
    && Number.isFinite(hardStForPolicy.unitsPrePolicy)
    && hardStForPolicy.unitsPrePolicy > 0;
  const hardUnoppFloored = hardUnoppFloorPolicy?.action === 'FLOOR'
    && Number.isFinite(hardUnoppFloorPolicy.units)
    && hardUnoppFloorPolicy.units > 0;
  const formTierMuted = formTierPolicy?.action === 'MUTE'
    && Number.isFinite(formTierPolicy.unitsPrePolicy)
    && formTierPolicy.unitsPrePolicy > 0;
  const formTierRescued = formTierPolicy?.action === 'RESCUE'
    && Number.isFinite(formTierPolicy.units)
    && formTierPolicy.units > 0;
  // Q1 / UNOPP / HARD+ margin floor wins — do not leave health MUTED when units were restored.
  // Later mutes (incl. market-skill) run AFTER those floors, so they still win if they cancelled.
  // HARD hold restores; HARD+ AG remutes if specialists faded us;
  // S/T HARD+ FOR require remutes if no specialist is with us; operator kill still wins.
  const earlyMuteCancelled = marketSkillMuted || stFatMuted || boardShareMuted || unitTierMuted || favJuiceMuted || steamTailMuted || evDriftMuted || topCrowdedMuted || noConfirmedMuted || maxSrMuted || flinchMuted;
  const tapeClvMuted = tapeSizingLive
    ? (tapePolicy?.action === 'MUTE' && unitsBeforeClv > 0)
    : (clvPolicy.action === 'CANCEL' && unitsBeforeClv > 0);
  const lateMuteCancelled = !confirmedQ1Floored && !confirmedUnoppFloored
    && (foolsMuted || qConvMuted || tapeClvMuted);
  const sizeMuted = pressApplied
    ? (operatorKilled || finalUnitsApplied === 0)
    : (operatorKilled
    || formTierMuted
    || (!formTierRescued && !hardUnoppFloored && (hardStForMuted
    || hardAgMuted
    || (!hardExceptionRescued && (earlyMuteCancelled || lateMuteCancelled)))));
  // The board score has the last word on the stake, so it has the last
  // word on the status: a stake it took to 0 is MUTED and a side it
  // rescued is ACTIVE, whatever the paths before it read.
  const healthStatusOut = earlyMuted || boardMuted
    ? 'MUTED'
    : boardShips
      ? 'ACTIVE'
      : trustedSpreadPolicy?.action === 'MUTE' || trustedTotalPolicy?.action === 'MUTE'
    ? 'MUTED'
    : ((trustedSpreadPolicy?.action === 'STAKE' || trustedTotalPolicy?.action === 'STAKE' || v13MlPolicy?.action === 'STAKE' || mlPressPolicy?.action === 'STAKE' || mlMiniPolicy?.action === 'STAKE' || spreadSteamPolicy?.action === 'STAKE' || totalMiniPolicy?.action === 'STAKE') && finalUnitsApplied > 0
      ? 'ACTIVE'
      : (v13MlPolicy?.action === 'MUTE' || mlPressPolicy?.action === 'MUTE' || mlMiniPolicy?.action === 'MUTE'
        ? 'MUTED'
        : (sizeMuted ? 'MUTED' : appliedStatus)));
  patch.health = {
    status: healthStatusOut,
    reasons,
    currentStars: liveStars,
    walletDelta: live.delta,
    qualityMargin: live.qualityMargin,
    hcMargin: live.hcMargin,
    evaluatedAt: now,
    syncedBy: 'server-cron',
    ags: agsResult?.ags ?? null,
    agsV12: agsV12Result?.agsV12 ?? null,
    agsV12Tier: agsV12Result?.tier ?? null,
  };
  // Phase 3 — explicit mutedBy / unmutedBy stamps so the dashboard can
  // distinguish AGS quality-veto mutes from the legacy dw/dq health
  // mutes. Cleared when the gate is no longer firing.
  //
  // v12 cleanup: ALSO clear any lingering legacy `ags-hard-mute` value
  // written by the pre-v12 browser client-stamp path (the UI used to
  // overwrite `mutedBy` from a V11 hard-mute computation, which has been
  // removed but the stale string can still be sitting on a doc that
  // hasn't been visited since v12 went live). Without this clear, a pick
  // that v12 has un-muted to ELITE/5u still gets hidden by the UI's
  // `mutedBy != null` filter — manifesting as "biggest pick of the day
  // missing from the Locked Picks list".
  const LEGACY_UI_MUTE_VALUES = new Set(['ags-quality-veto', 'ags-hard-mute', 'winner_align_fade']);
  const CLV_MUTE_VALUES = new Set(['clv-top2-cancel', 'clv-top2-missing']);
  const TAPE_MUTE_VALUES = new Set(['tape-weak']);
  const QCONV_MUTE_VALUES = new Set(['qconv-q1']);
  const FOOLS_MUTE_VALUES = new Set(['fools-gold-flat']);
  const FLINCH_MUTE_VALUES = new Set(['believed-cut', 'fail-open-sub4']);
  const MAX_SR_MUTE_VALUES = new Set([MAX_SR_SUB4_MUTED_BY]);
  const NO_CONF_MUTE_VALUES = new Set([NO_CONFIRMED_MUTED_BY]);
  const TOP_CROWDED_MUTE_VALUES = new Set([TOP_CROWDED_MUTED_BY]);
  const EV_DRIFT_MUTE_VALUES = new Set([EV_DRIFT_EDGE_MUTED_BY]);
  const STEAM_TAIL_MUTE_VALUES = new Set([STEAM_TAIL_MUTED_BY]);
  const FAV_JUICE_MUTE_VALUES = new Set([FAV_JUICE_MUTED_BY]);
  const UNIT_TIER_MUTE_VALUES = new Set([UNIT_TIER_EV_MUTED_BY]);
  const BOARD_SHARE_MUTE_VALUES = new Set([BOARD_SHARE_MUTED_BY]);
  const ST_FAT_MUTE_VALUES = new Set([ST_FAT_MUTED_BY]);
  const MARKET_SKILL_MUTE_VALUES = new Set([
    ML_MKT_SKILL_MUTED_BY, ST_QUAL_WIPE_MUTED_BY, ST_HARD_SLIP_MUTED_BY,
  ]);
  const HARD_AG_MUTE_VALUES = new Set([HARD_AG_MUTED_BY]);
  const HARD_ST_FOR_MUTE_VALUES = new Set([HARD_ST_FOR_MUTED_BY]);
  const T5_ST_STEAM_MUTE_VALUES = new Set([T5_NO_T5_ST_MUTED_BY]);
  if (movedAgainstPolicy?.action === 'PASS' && sd.mutedBy === MOVED_AGAINST_MUTED_BY) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  // V13 PASS / EXEMPT — drop a leftover mute or rescue marker before the
  // mutedBy chain (stamp fields themselves are overwritten below).
  if (v13MlPolicy && v13MlPolicy.action !== 'STAKE' && v13MlPolicy.action !== 'MUTE') {
    if (sd.mutedBy === V13_ML_MUTED_BY) {
      patch.mutedBy = admin.firestore.FieldValue.delete();
    }
    if (sd.v8_rescuedBy === V13_ML_RESCUED_BY) {
      patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    }
  }
  // Trusted spread PASS / EXEMPT — drop its leftover mute or rescue marker
  // before the mutedBy chain.
  if (trustedSpreadPolicy?.action !== 'STAKE' && trustedSpreadPolicy?.action !== 'MUTE') {
    if (sd.mutedBy === TRUSTED_SPREAD_MUTED_BY) {
      patch.mutedBy = admin.firestore.FieldValue.delete();
    }
    if (sd.v8_rescuedBy === TRUSTED_SPREAD_RESCUED_BY) {
      patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    }
  }
  // The same for the trusted total path.
  if (trustedTotalPolicy?.action !== 'STAKE' && trustedTotalPolicy?.action !== 'MUTE') {
    if (sd.mutedBy === TRUSTED_TOTAL_MUTED_BY) {
      patch.mutedBy = admin.firestore.FieldValue.delete();
    }
    if (sd.v8_rescuedBy === TRUSTED_TOTAL_RESCUED_BY) {
      patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    }
  }
  if (steamBookPolicy?.mute?.action !== 'MUTE' && sd.mutedBy === SHORT_MOVE_MUTED_BY) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  if (!steamBookPolicy?.mid?.mutedBy && sd.mutedBy === MID_BAND_MUTED_BY) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  // The board score no longer cuts or rescues this side — drop its
  // leftover mute or rescue marker before the mutedBy chain.
  if (!boardMuted && sd.mutedBy === BOARD_SCORE_MUTED_BY) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  if (!boardShips && sd.v8_rescuedBy === BOARD_SCORE_RESCUED_BY) {
    patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  }
  // The early move no longer reads against this side — drop its marker
  // before the mutedBy chain.
  if (!earlyMuted && sd.mutedBy === EARLY_MOVE_MUTED_BY) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  // The moneyline confirmation writes its marker again at the end of this
  // pass when it still cancels. A leftover one is dropped here.
  if (sd.mutedBy === ML_CONFIRM_MUTED_BY) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  if (operatorKilled) {
    patch.mutedBy = OPERATOR_MUTED_BY;
    patch.manualMute = true;
  } else if (earlyMuted) {
    patch.mutedBy = EARLY_MOVE_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (boardMuted) {
    patch.mutedBy = BOARD_SCORE_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (boardShips) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = BOARD_SCORE_RESCUED_BY;
  } else if (trustedSpreadPolicy?.action === 'STAKE') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = TRUSTED_SPREAD_RESCUED_BY;
  } else if (trustedSpreadPolicy?.action === 'MUTE') {
    patch.mutedBy = TRUSTED_SPREAD_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (trustedTotalPolicy?.action === 'STAKE') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = TRUSTED_TOTAL_RESCUED_BY;
  } else if (trustedTotalPolicy?.action === 'MUTE') {
    patch.mutedBy = TRUSTED_TOTAL_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (v13MlPolicy?.action === 'STAKE') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = V13_ML_RESCUED_BY;
  } else if (v13MlPolicy?.action === 'MUTE') {
    patch.mutedBy = V13_ML_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (mlPressPolicy?.action === 'STAKE') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = ML_PRESS_RESCUED_BY;
  } else if (mlPressPolicy?.action === 'MUTE') {
    patch.mutedBy = ML_PRESS_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (mlMiniPolicy?.action === 'STAKE') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = ML_MINI_RESCUED_BY;
  } else if (mlMiniPolicy?.action === 'MUTE') {
    patch.mutedBy = ML_MINI_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (spreadSteamPolicy?.action === 'STAKE') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = SPREAD_STEAM_RESCUED_BY;
  } else if (totalMiniPolicy?.action === 'STAKE') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = TOTAL_MINI_RESCUED_BY;
  } else if (movedAgainstPolicy?.action === 'MUTE') {
    patch.mutedBy = MOVED_AGAINST_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (steamBookPolicy?.mute?.action === 'MUTE') {
    patch.mutedBy = SHORT_MOVE_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (steamBookPolicy?.mid?.mutedBy) {
    patch.mutedBy = MID_BAND_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (cbbMatureMute) {
    patch.mutedBy = CBB_MATURE_MUTED_BY;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (favJuicePolicy?.mutedBy && !(finalUnitsApplied > 0)) {
    patch.mutedBy = favJuicePolicy.mutedBy;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (edgeUnder5Policy?.action === 'MUTE') {
    patch.mutedBy = edgeUnder5Policy.mutedBy;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (t5Policy?.mutedBy) {
    patch.mutedBy = t5Policy.mutedBy;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (mlDoorKind(mlDoorPolicy?.action) === 'cut') {
    patch.mutedBy = mlDoorPolicy.mutedBy;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (mlDoorKind(mlDoorPolicy?.action) === 'rescue') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = mlDoorPolicy.rescuedBy;
  } else if (gapPolicy?.action === 'rescue' || gapPolicy?.action === 'boost') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = GAP_LEAD_RESCUED_BY;
  } else if (t5EdgeBandPolicy?.action === 'RESCUE') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = T5_EDGE_BAND_RESCUED_BY;
  } else if (top3Policy?.action === 'rescue' || top3Policy?.action === 'floor') {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = TOP3_PICK_RESCUED_BY;
  } else if (pressApplied) {
    // Press ladder is authoritative: one gate, one reason. Legacy rescue
    // stamps from pre-cutover syncs are cleared so the card reads clean.
    if (finalUnitsApplied > 0) {
      if (sd.mutedBy != null) patch.mutedBy = admin.firestore.FieldValue.delete();
      if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    } else if (favJuicePolicy?.mutedBy) {
      patch.mutedBy = favJuicePolicy.mutedBy;
      if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    } else if (pressEdgeNetPolicy?.mutedBy) {
      patch.mutedBy = pressEdgeNetPolicy.mutedBy;
      if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    } else if (mutedByAgs) {
      patch.mutedBy = 'ags-quality-veto';
      if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    } else if (pressEval?.floorFade?.status === 'VETO' && isFadeFLive(pickDate)) {
      patch.mutedBy = FADE_F_VETO_MUTED_BY;
      if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    } else {
      patch.mutedBy = PRESS_GATE_MUTED_BY;
      if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    }
  } else if (formTierMuted) {
    patch.mutedBy = formTierPolicy.mutedBy;
    if (sd.v8_rescuedBy != null) patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  } else if (formTierRescued) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = formTierPolicy.rescuedBy || FORM_PRESS_RESCUED_BY;
  } else if (hardUnoppFloored) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = hardUnoppFloorPolicy.flooredBy || HARD_UNOPP_FLOORED_BY;
  } else if (hardStForPolicy?.mutedBy) {
    patch.mutedBy = hardStForPolicy.mutedBy;
  } else if (hardAgPolicy?.mutedBy) {
    patch.mutedBy = hardAgPolicy.mutedBy;
  } else if (hardExceptionRescued) {
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = hardExceptionPolicy.rescuedBy
      || HARD_MUTE_EXCEPTION_RESCUED_BY;
  } else if (marketSkillPolicy?.mutedBy) {
    patch.mutedBy = marketSkillPolicy.mutedBy;
  } else if (stFatPolicy?.mutedBy) {
    patch.mutedBy = stFatPolicy.mutedBy;
  } else if (boardSharePolicy?.mutedBy) {
    patch.mutedBy = boardSharePolicy.mutedBy;
  } else if (unitTierPolicy?.mutedBy) {
    patch.mutedBy = unitTierPolicy.mutedBy;
  } else if (favJuicePolicy?.mutedBy) {
    patch.mutedBy = favJuicePolicy.mutedBy;
  } else if (steamTailPolicy?.mutedBy) {
    patch.mutedBy = steamTailPolicy.mutedBy;
  } else if (evDriftPolicy?.mutedBy) {
    patch.mutedBy = evDriftPolicy.mutedBy;
  } else if (topCrowdedPolicy?.mutedBy) {
    patch.mutedBy = topCrowdedPolicy.mutedBy;
  } else if (noConfirmedPolicy?.mutedBy) {
    patch.mutedBy = noConfirmedPolicy.mutedBy;
  } else if (maxSrSub4Policy?.mutedBy) {
    patch.mutedBy = maxSrSub4Policy.mutedBy;
  } else if (flinchFailOpenPolicy?.mutedBy) {
    patch.mutedBy = flinchFailOpenPolicy.mutedBy;
  } else if (confirmedQ1Floored || confirmedUnoppFloored) {
    // Hard floor restored stake — clear any mute stamp so UI shows the ticket.
    if (sd.mutedBy != null || foolsGoldPolicy?.mutedBy || qConvPolicy?.mutedBy) {
      patch.mutedBy = admin.firestore.FieldValue.delete();
    }
  } else if (winnerMuted) {
    patch.mutedBy = 'winner_align_fade';
  } else if (foolsGoldPolicy?.mutedBy) {
    patch.mutedBy = foolsGoldPolicy.mutedBy;
  } else if (qConvPolicy?.mutedBy) {
    patch.mutedBy = qConvPolicy.mutedBy;
  } else if (tapePolicy?.mutedBy) {
    patch.mutedBy = tapePolicy.mutedBy;
  } else if (clvPolicy.mutedBy) {
    patch.mutedBy = clvPolicy.mutedBy;
  } else if (mutedByAgs) {
    patch.mutedBy = 'ags-quality-veto';
  } else if (LEGACY_UI_MUTE_VALUES.has(sd.mutedBy)
      || CLV_MUTE_VALUES.has(sd.mutedBy)
      || TAPE_MUTE_VALUES.has(sd.mutedBy)
      || QCONV_MUTE_VALUES.has(sd.mutedBy)
      || FOOLS_MUTE_VALUES.has(sd.mutedBy)
      || FLINCH_MUTE_VALUES.has(sd.mutedBy)
      || MAX_SR_MUTE_VALUES.has(sd.mutedBy)
      || NO_CONF_MUTE_VALUES.has(sd.mutedBy)
      || TOP_CROWDED_MUTE_VALUES.has(sd.mutedBy)
      || EV_DRIFT_MUTE_VALUES.has(sd.mutedBy)
      || STEAM_TAIL_MUTE_VALUES.has(sd.mutedBy)
      || FAV_JUICE_MUTE_VALUES.has(sd.mutedBy)
      || UNIT_TIER_MUTE_VALUES.has(sd.mutedBy)
      || BOARD_SHARE_MUTE_VALUES.has(sd.mutedBy)
      || ST_FAT_MUTE_VALUES.has(sd.mutedBy)
      || MARKET_SKILL_MUTE_VALUES.has(sd.mutedBy)
      || HARD_AG_MUTE_VALUES.has(sd.mutedBy)
      || HARD_ST_FOR_MUTE_VALUES.has(sd.mutedBy)
      || T5_ST_STEAM_MUTE_VALUES.has(sd.mutedBy)
      || isFormMuteStamp(sd.mutedBy)) {
    // Clear stale mute stamps when no current mute gate is firing.
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  if ((!hardExceptionRescued || hardAgMuted || hardStForMuted || formTierMuted)
      && isHardExceptionRescueStamp(sd.v8_rescuedBy)) {
    patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  }
  if (!formTierRescued && isFormRescueStamp(sd.v8_rescuedBy)) {
    patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  }
  if (!isTop3PickLive(pickDate) && sd.v8_rescuedBy === TOP3_PICK_RESCUED_BY && patch.v8_rescuedBy == null) {
    patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  }
  if (!isTop3PickLive(pickDate) && sd.v8_top3Pick === true) {
    patch.v8_top3Pick = admin.firestore.FieldValue.delete();
    patch.v8_top3PickUnits = admin.firestore.FieldValue.delete();
    patch.v8_top3PickBestSr = admin.firestore.FieldValue.delete();
    patch.v8_top3PickWallets = admin.firestore.FieldValue.delete();
  }
  if (stampedStatus !== healthStatusOut) {
    const statusReason = (pressApplied && finalUnitsApplied === 0 && pressEval?.reason)
      ? `press:${pressEval.reason}`
      : (appliedReason || clvPolicy.reason);
    const reasonNote = statusReason ? ` (${statusReason})` : '';
    changes.push(`status: ${stampedStatus || '∅'} → ${healthStatusOut}${reasonNote}`);
  }

  // Strip any leftover hysteresis counter from older script versions so the
  // doc shape stays clean.
  if (sd.cancelConfirmCount != null) {
    patch.cancelConfirmCount = admin.firestore.FieldValue.delete();
  }

  // v8_walletConsensusVersion + delta + quality + HC restamp.
  // Always restamp on every cycle — keeps Firestore in lock-step with live.
  patch.v8_walletConsensusVersion = WHITELIST_CONSENSUS_VERSION;
  patch.v8_walletConsensusForW = live.forW;
  patch.v8_walletConsensusAgW = live.agW;
  patch.v8_walletConsensusDelta = live.delta;
  patch.v8_walletConsensusQualityForT30 = live.qualityForT30;
  patch.v8_walletConsensusQualityAgT30 = live.qualityAgT30;
  patch.v8_walletConsensusQualityMargin = live.qualityMargin;
  patch.v8_hcConfFor = live.hcConfFor;
  patch.v8_hcConfAg = live.hcConfAg;
  patch.v8_hcMargin = live.hcMargin;
  patch.v8_hcDominant = live.hcDominant;
  patch.v8_miniHcConfFor = live.miniHcConfFor;
  patch.v8_miniHcConfAg = live.miniHcConfAg;
  patch.v8_miniHcMargin = live.miniHcMargin;
  patch.v8_lockTier = liveTier;

  // AGS-Unified v12 — write canonical lockStage every cycle.
  patch.lockStage = appliedLockStage;
  if (lockStageReason) {
    patch.lockStageLastChange = {
      reason: lockStageReason, at: now,
      ags: agsResult?.ags ?? null,
      agsTier: agsResult?.tier ?? null,
      agsV12: agsV12Result?.agsV12 ?? null,
      agsV12Tier: agsV12Result?.tier ?? null,
      provenTotal: agsTotalProven,
      // Diagnostic-only — old gate inputs preserved for v6 report cohort
      // analysis. NOT consulted for any decision.
      dw: live.delta, dq: live.qualityMargin, hcMargin: live.hcMargin,
    };
  }
  if (stampedLockStage !== appliedLockStage) {
    changes.push(`lockStage: ${stampedLockStage || '∅'} → ${appliedLockStage}${lockStageReason ? ` (${lockStageReason})` : ''}`);
  }
  // Promotion route — every active LOCK is 'ags-unified-v12' (the
  // authoritative gate). Overwrite stale legacy values exactly once
  // on first-promote so historical picks migrate cleanly.
  if (passesShipFloor && sd.promotedBy !== 'ags-unified-v12') {
    const stampedPromotedBy = sd.promotedBy || null;
    patch.promotedBy = 'ags-unified-v12';
    changes.push(`promotedBy: ${stampedPromotedBy || '∅'} → ags-unified-v12 (v12=${scoreV12Live == null ? '∅' : scoreV12Live.toFixed(3)}${pressMirrorApplied ? ' · PRESS-M' : ''})`);
  }

  // v11 AGS stamp (informational only — still recorded every cycle so
  // historical reports + drift analysis continue to work, but no longer
  // consulted for any decision).
  if (agsResult) {
    patch.v8_ags = agsResult.ags;
    patch.v8_agsTierV11 = agsResult.tier;
    patch.v8_agsQuintile = agsResult.quintile;
    patch.v8_agsComponents = agsResult.components;
    patch.v8_agsProvenForCount = agsResult.provenForCount;
    patch.v8_agsProvenAgCount = agsResult.provenAgCount;
    patch.v8_agsCalibrationSource = agsResult.calibrationSource || 'firestore';
    patch.v8_agsEvaluatedAt = now;
    patch.v8_agsUnitsMult = agsUnitsMult;
    patch.v8_agsUnitsBase = liveUnitsPreAgs;
    // v8_agsUnitsApplied retained on the v11 logical block but mirrors the
    // authoritative applied units (so legacy consumers reading this field
    // see the same number as finalUnits).
    patch.v8_agsUnitsApplied = finalUnitsApplied;
  } else if (sd.v8_ags != null) {
    patch.v8_ags = admin.firestore.FieldValue.delete();
    patch.v8_agsTierV11 = admin.firestore.FieldValue.delete();
    patch.v8_agsQuintile = admin.firestore.FieldValue.delete();
    patch.v8_agsComponents = admin.firestore.FieldValue.delete();
  }

  // Press ladder stamps — shadow from PRESS_STAMP_FROM, authoritative from
  // PRESS_LADDER_FROM. Written every cycle so the record is day-of.
  if (pressEval) {
    const pressRecord = pressMirrorApplied ? pressMirrorEval(pressEval, pressMirror) : pressEval;
    Object.assign(patch, pressStamp(pressRecord, now));
    patch.v8_pressApplied = pressApplied;
    if (pressEdgeNetPolicy) Object.assign(patch, pressEdgeNetStamp(pressEdgeNetPolicy));
    if (edgeUnder5Policy) Object.assign(patch, edgeUnder5Stamp(edgeUnder5Policy));
    if (t5Policy) Object.assign(patch, t5LeadStamp(t5Policy));
    if (pressUnder5CapPolicy) Object.assign(patch, pressUnder5CapStamp(pressUnder5CapPolicy));
    if (mlDoorPolicy) Object.assign(patch, mlDoorSteamStamp(mlDoorPolicy));
    if (top3Policy?.fires) Object.assign(patch, top3PickStamp(top3Policy));
    else if (sd.v8_top3Pick === true && top3Policy && !top3Policy.fires) {
      patch.v8_top3Pick = admin.firestore.FieldValue.delete();
      patch.v8_top3PickUnits = admin.firestore.FieldValue.delete();
      patch.v8_top3PickBestSr = admin.firestore.FieldValue.delete();
      patch.v8_top3PickWallets = admin.firestore.FieldValue.delete();
    }
    const prevRung = sd.v8_pressRung ?? null;
    const prevUnits = sd.v8_pressUnits ?? null;
    if (prevRung !== pressRecord.rung || prevUnits !== pressRecord.units) {
      changes.push(`PRESS${pressApplied ? '' : ' (shadow)'}: ${prevRung || '∅'}/${prevUnits ?? '∅'}u → ${pressRecord.rung || '∅'}/${pressRecord.units}u (${pressRecord.reason})`);
    }
  }
  if (gapPolicy?.fires && !operatorKilled) Object.assign(patch, gapLeadStamp(gapPolicy));
  if (t5EdgeBandPolicy?.action === 'RESCUE' && movedAgainstPolicy?.action !== 'MUTE') {
    Object.assign(patch, t5EdgeBandStamp(t5EdgeBandPolicy));
  } else if (sd.v8_t5EdgeBand) {
    patch.v8_t5EdgeBand = admin.firestore.FieldValue.delete();
    patch.v8_t5EdgeBandEdge = admin.firestore.FieldValue.delete();
    patch.v8_t5EdgeBandLabel = admin.firestore.FieldValue.delete();
  }
  else if (sd.v8_gapLead === true && gapPolicy && !gapPolicy.fires) {
    patch.v8_gapLead = admin.firestore.FieldValue.delete();
    patch.v8_gapLeadAction = admin.firestore.FieldValue.delete();
    patch.v8_gapLeadUnits = admin.firestore.FieldValue.delete();
    patch.v8_gapLeadOurs = admin.firestore.FieldValue.delete();
    patch.v8_gapLeadOther = admin.firestore.FieldValue.delete();
    patch.v8_gapLeadMargin = admin.firestore.FieldValue.delete();
    patch.v8_gapLeadWallets = admin.firestore.FieldValue.delete();
  }
  if (pressMirror) {
    Object.assign(patch, pressMirrorStamp(pressMirror, pressMirrorShape, now));
    const prevFires = sd.v8_pressMirror?.fires === true;
    if (prevFires !== pressMirrorFires) {
      changes.push(`PRESS-M: ${prevFires ? 'on' : 'off'} → ${pressMirrorFires ? 'on' : 'off'} (${pressMirror.reason})`);
    }
  } else if (sd.v8_pressMirror != null && Number.isFinite(scoreV12Live) && scoreV12Live > 0) {
    // This side became a V12 side — the mirror record no longer applies.
    patch.v8_pressMirror = admin.firestore.FieldValue.delete();
  }

  // v12 AGS stamps — AUTHORITATIVE. v8_agsTier and finalUnits are the
  // single source of truth for the UI tier badge and grader bet size.
  if (agsV12Result) {
    patch.v8_agsTier = agsV12Result.tier;                  // authoritative tier
    patch.v8_agsV12 = agsV12Result.agsV12;
    patch.v8_agsV12Tier = agsV12Result.tier;
    patch.v8_agsV12Quintile = agsV12Result.quintile;
    patch.v8_agsV12ForCount = agsV12Result.forCount;
    patch.v8_agsV12AgCount = agsV12Result.agCount;
    patch.v8_agsV12ForMean = agsV12Result.forMean;
    patch.v8_agsV12AgMean = agsV12Result.agMean;
    patch.v8_agsV12UnitsRaw = agsV12UnitsRaw;              // ladder pre odds-cap
    patch.v8_agsV12UnitsApplied = finalUnitsApplied;       // mirrors finalUnits
    patch.v8_agsV12CalibrationSource = agsV12Result.calibrationSource || 'fallback';
    patch.v8_agsV12EvaluatedAt = now;
    // v12.1 — product stake tier from the HC margin (going-forward). Null
    // for pre-cutover picks so the dashboard/UI fall back to the score tier.
    if (v121Eligible) {
      patch.v8_hcStakeTier = hcStakeTier;
      if (confirmedQ1Rescued || hcStakeTier === 'CONFIRMED-Q1') {
        patch.v8_confirmedQ1Promote = true;
      } else if (sd.v8_confirmedQ1Promote != null) {
        patch.v8_confirmedQ1Promote = admin.firestore.FieldValue.delete();
      }
      if (confirmedUnoppRescued || hcStakeTier === 'CONFIRMED-UNOPP') {
        patch.v8_confirmedUnoppPromote = true;
      } else if (sd.v8_confirmedUnoppPromote != null) {
        patch.v8_confirmedUnoppPromote = admin.firestore.FieldValue.delete();
      }
      if (hardUnoppFloored || hcStakeTier === HARD_UNOPP_STAKE_TIER) {
        patch.v8_hardUnoppPromote = true;
      } else if (sd.v8_hardUnoppPromote != null) {
        patch.v8_hardUnoppPromote = admin.firestore.FieldValue.delete();
      }
    }
    // CANONICAL bet size — grader + dashboard read only this. Under v12.1
    // this is the HC-based size (MONITORING → 0u); pre-cutover it's the ladder.
    patch.finalUnits = finalUnitsApplied;
    // Drift logging.
    const stampedV12 = sd.v8_agsV12;
    const v12Changed = stampedV12 == null
      || !Number.isFinite(stampedV12)
      || Math.abs(stampedV12 - agsV12Result.agsV12) >= 0.01;
    const stampedTierField = sd.v8_agsTier;
    const tierChanged = stampedTierField !== agsV12Result.tier;
    const v12UnitsDrifted = Math.abs((sd.finalUnits ?? 0) - finalUnitsApplied) >= 0.05;
    if (v12Changed || tierChanged || v12UnitsDrifted) {
      const tierNote = v121Eligible ? `${agsV12Result.tier}/${hcStakeTier}` : agsV12Result.tier;
      changes.push(`AGS-v12: ${stampedV12 == null ? '∅' : stampedV12.toFixed(3)} → ${agsV12Result.agsV12.toFixed(3)} (${tierNote} → ${finalUnitsApplied}u, ladder=${agsV12UnitsRaw.toFixed(2)}u)`);
    }
  } else {
    // No v12 result for ANY reason (missing walletDetails, missing
    // walletPriorStatsFn, aggregateSideV12 returned null, etc.). Treat
    // the side as fully unsignaled and stamp a DETERMINISTIC mute so
    // the grader never sees an undefined-units side later.
    //
    // CRITICAL: these stamps are unconditional. The previous version of
    // this branch only cleared `v8_agsV12` if it already existed and
    // only cleared `v8_agsTier` if it already existed — which meant a
    // brand-new side that the browser promoted but the cron's v12 path
    // failed on stayed in limbo (no v12 stamps, no tier, no
    // finalUnits). That's the PIT@ATL bug. Belt-and-suspenders with the
    // T-15 rescue stamp above.
    patch.v8_agsTier = 'FADE';
    patch.v8_agsV12Tier = 'FADE';
    // A tier-5 band rescue can fire on a side with no v12 score. The
    // stake still ships. Every other no-signal side stays at 0.
    if ((t5EdgeBandPolicy?.action === 'RESCUE' && movedAgainstPolicy?.action !== 'MUTE')
        || mlMiniPolicy?.action === 'STAKE'
        || spreadSteamPolicy?.action === 'STAKE'
        || totalMiniPolicy?.action === 'STAKE'
        || mlPressPolicy?.action === 'STAKE'
        || v13MlPolicy?.action === 'STAKE'
        || trustedSpreadPolicy?.action === 'STAKE'
        || trustedTotalPolicy?.action === 'STAKE'
        || boardShips) {
      patch.v8_agsV12UnitsApplied = finalUnitsApplied;
      patch.finalUnits = finalUnitsApplied;
      if (v121Eligible) patch.v8_hcStakeTier = hcStakeTier;
    } else {
      patch.v8_agsV12UnitsApplied = 0;
      patch.finalUnits = 0;
      if (v121Eligible) {
        patch.v8_hcStakeTier = 'FADE';
      } else if (sd.v8_hcStakeTier != null) {
        patch.v8_hcStakeTier = admin.firestore.FieldValue.delete();
      }
    }
    if (sd.v8_agsV12 != null) {
      patch.v8_agsV12 = admin.firestore.FieldValue.delete();
      patch.v8_agsV12Quintile = admin.firestore.FieldValue.delete();
      const kept = (t5EdgeBandPolicy?.action === 'RESCUE' && movedAgainstPolicy?.action !== 'MUTE')
        || mlMiniPolicy?.action === 'STAKE'
        || spreadSteamPolicy?.action === 'STAKE'
        || totalMiniPolicy?.action === 'STAKE'
        || mlPressPolicy?.action === 'STAKE'
        || v13MlPolicy?.action === 'STAKE'
        || trustedSpreadPolicy?.action === 'STAKE'
        || trustedTotalPolicy?.action === 'STAKE'
        || boardShips;
      changes.push(`AGS-v12: ${(sd.v8_agsV12 ?? 0).toFixed?.(3) ?? sd.v8_agsV12} → ∅ (no v12 signal${kept ? `, kept ${finalUnitsApplied}u` : ' — muted'})`);
    } else if (sd.v8_agsTier == null && t5EdgeBandPolicy?.action !== 'RESCUE' && mlMiniPolicy?.action !== 'STAKE' && spreadSteamPolicy?.action !== 'STAKE' && totalMiniPolicy?.action !== 'STAKE' && mlPressPolicy?.action !== 'STAKE' && v13MlPolicy?.action !== 'STAKE' && trustedSpreadPolicy?.action !== 'STAKE' && trustedTotalPolicy?.action !== 'STAKE' && !boardShips) {
      changes.push(`AGS-v12: ∅ → ∅ (no signal — defensively muted to FADE/0u)`);
    }
  }
  if (topEdgeNetMuted) {
    changes.push(
      `TOP-EDGE-NET: NEITHER (E=${winnerAlign?.edge == null ? '—' : Number(winnerAlign.edge).toFixed(1)} `
      + `net=${netLive.netMeanPrior == null ? '—' : Number(netLive.netMeanPrior).toFixed(1)}) → mute 0u`
    );
  }
  if (edgeBandSizePolicy
      && (edgeBandSizePolicy.action === 'MUTE'
        || edgeBandSizePolicy.action === 'BOOST'
        || edgeBandSizePolicy.action === 'HALF'
        || edgeBandSizePolicy.action === 'SOFT'
        || edgeBandSizePolicy.action === 'CAP'
        || edgeBandSizePolicy.action === 'CLAMP')) {
    changes.push(
      `EDGE-BAND: ${edgeBandSizePolicy.band || '—'} ${edgeBandSizePolicy.action} `
      + `E=${winnerAlign?.edge == null ? '—' : Number(winnerAlign.edge).toFixed(1)} `
      + `${edgeBandSizePolicy.unitsPrePolicy}u → ${edgeBandSizePolicy.units}u (${hcStakeTier})`
    );
  }
  if (edgeNetSizePolicy && (edgeNetSizePolicy.action === 'BOOST' || edgeNetSizePolicy.action === 'HALF')) {
    changes.push(
      `EDGE-NET-SIZE: ${edgeNetBucket} ${edgeNetSizePolicy.action} `
      + `${edgeNetSizePolicy.unitsPrePolicy}u → ${edgeNetSizePolicy.units}u (${hcStakeTier})`
    );
  }
  if (tapePolicy?.reason === 'rank_tape_mute_exempt'
      || tapePolicy?.reason === 'confirmed_unopp_tape_mute_exempt'
      || tapePolicy?.reason === 'confirmed_q1_tape_mute_exempt') {
    const who = tapePolicy.reason === 'confirmed_q1_tape_mute_exempt'
      ? 'CONFIRMED-Q1'
      : (tapePolicy.reason === 'confirmed_unopp_tape_mute_exempt' ? 'CONFIRMED-UNOPP' : 'RANK');
    changes.push(`TAPE: ${who} mute-exempt (tape=${tapeLive == null ? '—' : Number(tapeLive).toFixed(2)}) → keep ${unitsBeforeClv}u`);
  }
  if (bothE10Policy?.action === 'FLOOR') {
    changes.push(
      `SKILL-TOP ${bothE10Policy.mode}: E=${winnerAlign?.edge == null ? '—' : Number(winnerAlign.edge).toFixed(1)} `
      + `tape=${tapeLive == null ? '—' : Number(tapeLive).toFixed(2)} `
      + `${bothE10Policy.unitsPrePolicy}u → ${bothE10Policy.units}u (${bothE10Policy.reason})`
    );
  }
  if (qConvPolicy?.action === 'MUTE') {
    changes.push(
      `QCONV-MUTE: qConv=${qConvLive == null ? '—' : Number(qConvLive).toFixed(1)} `
      + `< thr=${qConvMuteThr == null ? '—' : Number(qConvMuteThr).toFixed(1)} `
      + `${qConvPolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (foolsGoldPolicy?.action === 'MUTE') {
    changes.push(
      `FOOLS-MUTE: E=${winnerAlign?.edge == null ? '—' : Number(winnerAlign.edge).toFixed(1)} `
      + `bestFOR=${bestForLive.tier || '—'} nFor=${bestForLive.nForProven} `
      + `${foolsGoldPolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (flinchFailOpenPolicy?.action === 'MUTE') {
    changes.push(
      `FLINCH-MUTE: ${flinchFailOpenPolicy.reason} `
      + `tape=${tapePolicy?.action || clvPolicy?.action || '—'} `
      + `E=${winnerAlign?.edge == null ? '—' : Number(winnerAlign.edge).toFixed(1)} `
      + `${flinchFailOpenPolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (maxSrSub4Policy?.action === 'MUTE') {
    changes.push(
      `MAXSR-MUTE: maxSR=${maxSrLive == null ? '—' : Number(maxSrLive).toFixed(2)} < 1 `
      + `${maxSrSub4Policy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (noConfirmedPolicy?.action === 'MUTE') {
    changes.push(
      `NOCONF-MUTE: nConfirmed=${nConfirmedLive} `
      + `${noConfirmedPolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (topCrowdedPolicy?.action === 'MUTE') {
    changes.push(
      `TOP-CROWDED-MUTE: ${topCrowdedPolicy.reason} `
      + `leadSR=${leadSrLive == null ? '—' : Number(leadSrLive).toFixed(2)} `
      + `E=${winnerAlign?.edge == null ? '—' : Number(winnerAlign.edge).toFixed(1)} `
      + `roiNorm=${forRoiNormLive == null ? '—' : Number(forRoiNormLive).toFixed(1)} `
      + `${topCrowdedPolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (evDriftPolicy?.action === 'MUTE') {
    changes.push(
      `EV-DRIFT-MUTE: E=${winnerAlign?.edge == null ? '—' : Number(winnerAlign.edge).toFixed(1)} `
      + `firstEv=${evDriftLive.firstEv == null ? '—' : Number(evDriftLive.firstEv).toFixed(1)} `
      + `curEv=${evDriftLive.currentEv == null ? '—' : Number(evDriftLive.currentEv).toFixed(1)} `
      + `dEv=${evDriftLive.dEv == null ? '—' : Number(evDriftLive.dEv).toFixed(1)} `
      + `${evDriftPolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (climatePolicy?.action === 'HALF') {
    changes.push(
      `CLIMATE-RED-HALF: ${pick.sport} activeA=${climateLive?.activeA ?? 0} `
      + `${climatePolicy.unitsPrePolicy}u → ${climatePolicy.units}u (${hcStakeTier})`,
    );
  }
  if (sportUnlockPolicy?.action === 'CAP') {
    changes.push(
      `SPORT-UNLOCK-CAP: ${pick.sport} nConfirmed=${nSportConfirmedLive} `
      + `max=${sportUnlockPolicy.maxUnits}u `
      + `${sportUnlockPolicy.unitsPrePolicy}u → ${sportUnlockPolicy.units}u (${hcStakeTier})`
    );
  }
  if (steamTailPolicy?.action === 'MUTE') {
    changes.push(
      `STEAM-TAIL-MUTE: ${steamTailPolicy.reason || 'steam-tail'} `
      + `band=${steamTailPolicy.band || '—'} `
      + `ab=${steamTailPolicy.sharpAB ? 'Y' : 'N'} `
      + `steam=${steamTailPolicy.steamOnLock ? 'ON' : 'off'} `
      + `arriving=${steamTailPolicy.steamArriving ? 'Y' : 'N'} `
      + `${steamTailPolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (steamTailPolicy?.action === 'FLOOR') {
    changes.push(
      `STEAM-TAIL-FLOOR: arriving A/B `
      + `${steamTailPolicy.unitsPrePolicy}u → ${steamTailPolicy.units}u (${hcStakeTier})`
    );
  }
  if (favJuicePolicy?.action === 'MUTE') {
    changes.push(
      `FAV-JUICE-MUTE: odds=${sideOdds == null ? '—' : sideOdds} < ${FAV_JUICE_MUTE_THR} `
      + `${favJuicePolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (boardSharePolicy?.action === 'MUTE') {
    const sharePct = boardSharePolicy.share == null ? '—' : `${(boardSharePolicy.share * 100).toFixed(0)}%`;
    const provenPct = boardSharePolicy.shareP == null ? '—' : `${(boardSharePolicy.shareP * 100).toFixed(0)}%`;
    changes.push(
      `BOARD-SHARE-MUTE: ${boardSharePolicy.reason || 'board-share'} `
      + `share=${sharePct} proven=${provenPct} `
      + `${boardSharePolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (stFatPolicy?.action === 'MUTE') {
    changes.push(
      `ST-FAT-MUTE: ${stFatPolicy.reason || 'st-fat'} `
      + `both=${stFatPolicy.both ? 'Y' : 'N'} `
      + `arriving=${stFatPolicy.steamArriving ? 'Y' : 'N'} `
      + `${stFatPolicy.unitsPrePolicy}u → 0u (${hcStakeTier})`
    );
  }
  if (rankRescued) {
    changes.push(`RANK-RESCUE: 2-for-0 slice promoted HC-muted pick → ${finalUnitsApplied}u`);
  }
  if (oddsCapClamped) {
    changes.push(`ODDS-CAP: long dog clamped to ${finalUnitsApplied}u @ ${sideOdds}`);
  }
  if (confirmedQ1Rescued) {
    changes.push(
      `CONFIRMED-Q1${confirmedQ1Floored ? '/FLOOR' : ''}: forQ1=${confirmedQ1Slice.forQ1Sized} `
      + `bestSize=${confirmedQ1Slice.bestSize ?? '—'}× `
      + `→ ${confirmedQ1Slice.targetUnits}u (${confirmedQ1Slice.wallets.join('+') || '—'})`
    );
  }
  if (confirmedUnoppRescued) {
    changes.push(
      `CONFIRMED-UNOPP${confirmedUnoppFloored ? '/FLOOR' : ''}: forSized=${confirmedUnoppSlice.forSized} `
      + `bestSize=${confirmedUnoppSlice.bestSize ?? '—'}× `
      + `→ ${CONFIRMED_UNOPP_UNITS}u (${confirmedUnoppSlice.wallets.join('+') || '—'})`
    );
  }
  if (hardExceptionPolicy?.action === 'RESCUE') {
    const holdLabel = hardExceptionPolicy.rescuedBy === HARD_TWO_FOR_RESCUED_BY
      ? 'HARD-2FOR'
      : hardExceptionPolicy.rescuedBy === HARD_ST_PRESS_RESCUED_BY
        ? 'HARD-ST-PRESS'
        : 'HARD-HOLD';
    const agBit = (
      hardExceptionPolicy.rescuedBy === HARD_TWO_FOR_RESCUED_BY
      || hardExceptionPolicy.rescuedBy === HARD_ST_PRESS_RESCUED_BY
    )
      ? ` · ${hardExceptionPolicy.hardAgN || 0} AG`
      : '';
    changes.push(
      `${holdLabel}: ${hardExceptionPolicy.rescuedFrom || 'mute'} → ${finalUnitsApplied}u`
      + ` (${hardExceptionPolicy.hardN || 0} HARD FOR${agBit})`
    );
  }
  if (goldStackCapPolicy?.action === 'CAP') {
    const provenPct = goldStackCapPolicy.provenShare != null
      ? `${Math.round(goldStackCapPolicy.provenShare * 100)}%`
      : '—';
    changes.push(
      `GOLD-STACK-CAP: ${goldStackCapPolicy.reason || 'off_stack'} `
      + `hardFor=${goldStackCapPolicy.hardForN} proven=${provenPct} `
      + `${goldStackCapPolicy.unitsPrePolicy}u → ${goldStackCapPolicy.units}u (${hcStakeTier})`
    );
  }
  if (sharpRescued) {
    if (pathCEdgeNet && sharpEdgeNetBucket) {
      changes.push(
        `SHARP-RESCUE/edge-net: ${sharpEdgeNetBucket} `
        + `(E=${winnerAlign?.edge == null ? '—' : Number(winnerAlign.edge).toFixed(1)} `
        + `net=${netLive.netMeanPrior == null ? '—' : Number(netLive.netMeanPrior).toFixed(1)}) `
        + `→ ${hcStakeTier} ${finalUnitsApplied}u`
      );
    } else {
      changes.push(`SHARP-RESCUE: proven-$ → ${hcStakeTier} ${finalUnitsApplied}u`);
    }
  }
  if (pathDRescued) {
    changes.push(
      `PATH-D/DISSENT: contribMargin=${pathDSlice.contribMargin.toFixed(1)} `
      + `maxShare=${pathDSlice.maxShare == null ? '—' : pathDSlice.maxShare.toFixed(3)} `
      + `fo=${pathDSlice.fo} ag=${pathDSlice.ag} → ${PATH_D_UNITS}u`
    );
  }
  // Skill features (EDGE / netCLV / Tape / gate bucket) — full stamp every
  // pre-T-15 cycle so analysis never needs a rebuild. Actions already mutated units.
  if (v121Eligible) {
    const skillLive = buildSkillFeatureBundle({
      wd, side, sport: pick.sport, pickDate, walletProfiles, sportWinnerBoards, clvLedger,
      winnerAlign,
    });
    applySkillFeatureStamps(patch, skillLive, now, {
      tapeAction: tapePolicy?.action ?? clvPolicy?.action ?? null,
      unitsPreTape: (tapeSizingLive && tapePolicy && Number.isFinite(tapePolicy.unitsPrePolicy))
        ? tapePolicy.unitsPrePolicy
        : null,
      edgeNetSizeAction: edgeNetSizePolicy?.action ?? null,
      unitsPreEdgeNetSize: (edgeNetSizePolicy && Number.isFinite(edgeNetSizePolicy.unitsPrePolicy))
        ? edgeNetSizePolicy.unitsPrePolicy
        : null,
      edgeBandAction: edgeBandSizePolicy?.action ?? null,
      edgeBand: edgeBandSizePolicy?.band ?? null,
      unitsPreEdgeBand: (edgeBandSizePolicy && Number.isFinite(edgeBandSizePolicy.unitsPrePolicy))
        ? edgeBandSizePolicy.unitsPrePolicy
        : null,
      bothE10TapeAction: bothE10Policy?.action ?? null,
      unitsPreBothE10: (bothE10Policy && Number.isFinite(bothE10Policy.unitsPrePolicy))
        ? bothE10Policy.unitsPrePolicy
        : null,
      bothE10TapeMode: bothE10Policy?.mode ?? null,
      qConv: qConvLive,
      qConvThr: qConvMuteThr,
      qConvAction: qConvPolicy?.action ?? null,
      unitsPreQConv: (qConvPolicy && Number.isFinite(qConvPolicy.unitsPrePolicy))
        ? qConvPolicy.unitsPrePolicy
        : null,
      bestForTier: bestForLive.tier,
      nForProven: bestForLive.nForProven,
      foolsGoldAction: foolsGoldPolicy?.action ?? null,
      unitsPreFoolsGold: (foolsGoldPolicy && Number.isFinite(foolsGoldPolicy.unitsPrePolicy))
        ? foolsGoldPolicy.unitsPrePolicy
        : null,
      flinchFailOpenAction: flinchFailOpenPolicy?.action ?? null,
      unitsPreFlinchFailOpen: (flinchFailOpenPolicy && Number.isFinite(flinchFailOpenPolicy.unitsPrePolicy))
        ? flinchFailOpenPolicy.unitsPrePolicy
        : null,
      maxSr: maxSrLive,
      maxSrSub4Action: maxSrSub4Policy?.action ?? null,
      unitsPreMaxSrSub4: (maxSrSub4Policy && Number.isFinite(maxSrSub4Policy.unitsPrePolicy))
        ? maxSrSub4Policy.unitsPrePolicy
        : null,
      nConfirmedFor: nConfirmedLive,
      noConfirmedAction: noConfirmedPolicy?.action ?? null,
      unitsPreNoConfirmed: (noConfirmedPolicy && Number.isFinite(noConfirmedPolicy.unitsPrePolicy))
        ? noConfirmedPolicy.unitsPrePolicy
        : null,
      leadSR: leadSrLive,
      forRoiNormMean: forRoiNormLive,
      topCrowdedAction: topCrowdedPolicy?.action ?? null,
      unitsPreTopCrowded: (topCrowdedPolicy && Number.isFinite(topCrowdedPolicy.unitsPrePolicy))
        ? topCrowdedPolicy.unitsPrePolicy
        : null,
      evDriftAction: evDriftPolicy?.action ?? null,
      unitsPreEvDrift: (evDriftPolicy && Number.isFinite(evDriftPolicy.unitsPrePolicy))
        ? evDriftPolicy.unitsPrePolicy
        : null,
      firstEv: evDriftLive?.firstEv ?? null,
      currentEv: evDriftLive?.currentEv ?? null,
      dEv: evDriftLive?.dEv ?? null,
      nSportConfirmed: nSportConfirmedLive,
      sportUnlockAction: sportUnlockPolicy?.action ?? null,
      sportUnlockCap: (sportUnlockPolicy && sportUnlockPolicy.maxUnits != null)
        ? sportUnlockPolicy.maxUnits
        : null,
      unitsPreSportUnlock: (sportUnlockPolicy && Number.isFinite(sportUnlockPolicy.unitsPrePolicy))
        ? sportUnlockPolicy.unitsPrePolicy
        : null,
      climateColor: climateLive?.color ?? null,
      climateActiveA: climateLive?.activeA ?? null,
      climateActiveAB: climateLive?.activeAB ?? null,
      climatePctABRoster: climateLive?.pctABRoster ?? null,
      climateAction: climatePolicy?.action ?? null,
      unitsPreClimate: (climatePolicy && Number.isFinite(climatePolicy.unitsPrePolicy))
        ? climatePolicy.unitsPrePolicy
        : null,
      steamTailAction: steamTailPolicy?.action ?? null,
      unitsPreSteamTail: (steamTailPolicy && Number.isFinite(steamTailPolicy.unitsPrePolicy))
        ? steamTailPolicy.unitsPrePolicy
        : null,
      favJuiceAction: favJuicePolicy?.action ?? null,
      unitsPreFavJuice: (favJuicePolicy && Number.isFinite(favJuicePolicy.unitsPrePolicy))
        ? favJuicePolicy.unitsPrePolicy
        : null,
      unitTierEvSteamAction: unitTierPolicy?.action ?? null,
      unitsPreUnitTierEvSteam: (unitTierPolicy && Number.isFinite(unitTierPolicy.unitsPrePolicy))
        ? unitTierPolicy.unitsPrePolicy
        : null,
      boardShareAction: boardSharePolicy?.action ?? null,
      unitsPreBoardShare: (boardSharePolicy && Number.isFinite(boardSharePolicy.unitsPrePolicy))
        ? boardSharePolicy.unitsPrePolicy
        : null,
      boardShare: boardSharePolicy?.share ?? null,
      boardShareProven: boardSharePolicy?.shareP ?? null,
      stFatAction: stFatPolicy?.action ?? null,
      unitsPreStFat: (stFatPolicy && Number.isFinite(stFatPolicy.unitsPrePolicy))
        ? stFatPolicy.unitsPrePolicy
        : null,
      marketSkillAction: marketSkillPolicy?.action ?? null,
      unitsPreMarketSkill: (marketSkillPolicy && Number.isFinite(marketSkillPolicy.unitsPrePolicy))
        ? marketSkillPolicy.unitsPrePolicy
        : null,
      hardMuteExceptionAction: hardExceptionPolicy?.action ?? null,
      unitsPreHardMuteException: (hardExceptionPolicy && Number.isFinite(hardExceptionPolicy.unitsPrePolicy))
        ? hardExceptionPolicy.unitsPrePolicy
        : null,
      hardMuteExceptionFrom: hardExceptionPolicy?.rescuedFrom ?? null,
      hardAgMuteAction: hardAgPolicy?.action ?? null,
      unitsPreHardAgMute: (hardAgPolicy && Number.isFinite(hardAgPolicy.unitsPrePolicy))
        ? hardAgPolicy.unitsPrePolicy
        : null,
      hardStForRequireAction: hardStForPolicy?.action ?? null,
      unitsPreHardStForRequire: (hardStForPolicy && Number.isFinite(hardStForPolicy.unitsPrePolicy))
        ? hardStForPolicy.unitsPrePolicy
        : null,
      goldStackCapAction: goldStackCapPolicy?.action ?? null,
      unitsPreGoldStackCap: (goldStackCapPolicy && Number.isFinite(goldStackCapPolicy.unitsPrePolicy))
        ? goldStackCapPolicy.unitsPrePolicy
        : null,
      hardUnoppFloorAction: hardUnoppFloorPolicy?.action ?? null,
      unitsPreHardUnoppFloor: (hardUnoppFloorPolicy && Number.isFinite(hardUnoppFloorPolicy.unitsPrePolicy))
        ? hardUnoppFloorPolicy.unitsPrePolicy
        : null,
      formTierAction: formTierPolicy?.action ?? null,
      unitsPreFormTier: (formTierPolicy && Number.isFinite(formTierPolicy.unitsPrePolicy))
        ? formTierPolicy.unitsPrePolicy
        : null,
      formTierFrom: formTierPolicy?.rescuedFrom ?? null,
      formTierTier: formTierPolicy?.tier ?? null,
      formTierForm: formTierPolicy?.form ?? null,
      formTierOppo: formTierPolicy?.oppo ?? null,
      formTierPerfForN: formTierPolicy?.perfForN ?? null,
      formTierPerfAgN: formTierPolicy?.perfAgN ?? null,
      formTierInPressN: formTierPolicy?.inPressN ?? null,
      fadeProvenHoldAction: fadeProvenHold?.action ?? null,
      fadeProvenHoldReason: fadeProvenHold?.reason ?? null,
      fadeProvenShare: fadeProvenHold?.shareP ?? null,
      steamTailReason: steamTailPolicy?.reason ?? null,
      steamTailArriving: steamTailPolicy ? !!steamTailPolicy.steamArriving : null,
      steamTailOnLock: steamTailPolicy ? !!steamTailPolicy.steamOnLock : null,
      steamTailSharpAB: steamTailPolicy ? !!steamTailPolicy.sharpAB : null,
      steamTailBand: steamTailPolicy?.band ?? null,
      ticketHasA: ticketAbLive.hasA,
      ticketHasAB: ticketAbLive.hasAB,
      ticketNA: ticketAbLive.nA,
      ticketNAB: ticketAbLive.nAB,
      blendTier: hcStakeTier,
      pathBlendPriors,
      sideOdds,
      stakeUnits: finalUnitsApplied,
      expWinPriors,
      ...pinnTapeFromMeta(gameMeta, pick, mkt, side, sd),
    });
    patch.v8_winnerAlignAction = winnerAlignAction;
    patch.v8_clvTop2Action = clvPolicy.action;
    if (scoreV12Live != null) patch.v8_skillAgsV12 = scoreV12Live;
    // Force write when schema/gate stamps are new or metrics moved — even if units flat.
    if (skillStampsDrifted(sd, skillLive, {
      tapeAction: tapePolicy?.action ?? null,
      qConv: qConvLive,
      qConvAction: qConvPolicy?.action ?? null,
      foolsGoldAction: foolsGoldPolicy?.action ?? null,
      flinchFailOpenAction: flinchFailOpenPolicy?.action ?? null,
      blendWr: patch.v8_blendWr,
      expWin: patch.v8_expWin,
      maxSrSub4Action: maxSrSub4Policy?.action ?? null,
      noConfirmedAction: noConfirmedPolicy?.action ?? null,
      topCrowdedAction: topCrowdedPolicy?.action ?? null,
      evDriftAction: evDriftPolicy?.action ?? null,
      sportUnlockAction: sportUnlockPolicy?.action ?? null,
      climateAction: climatePolicy?.action ?? null,
      steamTailAction: steamTailPolicy?.action ?? null,
      favJuiceAction: favJuicePolicy?.action ?? null,
      unitTierEvSteamAction: unitTierPolicy?.action ?? null,
      boardShareAction: boardSharePolicy?.action ?? null,
      stFatAction: stFatPolicy?.action ?? null,
      fadeProvenHoldAction: fadeProvenHold?.action ?? null,
      hardMuteExceptionAction: hardExceptionPolicy?.action ?? null,
      hardAgMuteAction: hardAgPolicy?.action ?? null,
      hardStForRequireAction: hardStForPolicy?.action ?? null,
      goldStackCapAction: goldStackCapPolicy?.action ?? null,
      hardUnoppFloorAction: hardUnoppFloorPolicy?.action ?? null,
      formTierAction: formTierPolicy?.action ?? null,
    })
        || (edgeNetSizePolicy && (sd.v8_edgeNetSizeAction || null) !== edgeNetSizePolicy.action)
        || (edgeBandSizePolicy && (sd.v8_edgeBandAction || null) !== edgeBandSizePolicy.action)
        || (bothE10Policy && (
          (sd.v8_bothE10TapeAction || null) !== bothE10Policy.action
          || (sd.v8_bothE10TapeMode || null) !== (bothE10Policy.mode || null)
        ))
        || (qConvPolicy && (sd.v8_qConvAction || null) !== qConvPolicy.action)
        || (foolsGoldPolicy && (sd.v8_foolsGoldAction || null) !== foolsGoldPolicy.action)
        || (flinchFailOpenPolicy && (sd.v8_flinchFailOpenAction || null) !== flinchFailOpenPolicy.action)
        || (maxSrSub4Policy && (sd.v8_maxSrSub4Action || null) !== maxSrSub4Policy.action)
        || (noConfirmedPolicy && (sd.v8_noConfirmedAction || null) !== noConfirmedPolicy.action)
        || (topCrowdedPolicy && (sd.v8_topCrowdedAction || null) !== topCrowdedPolicy.action)
        || (evDriftPolicy && (sd.v8_evDriftAction || null) !== evDriftPolicy.action)
        || (sportUnlockPolicy && (sd.v8_sportUnlockAction || null) !== sportUnlockPolicy.action)
        || (climatePolicy && (sd.v8_climateAction || null) !== climatePolicy.action)
        || (steamTailPolicy && (sd.v8_steamTailAction || null) !== steamTailPolicy.action)
        || (favJuicePolicy && (sd.v8_favJuiceAction || null) !== favJuicePolicy.action)
        || (unitTierPolicy && (sd.v8_unitTierEvSteamAction || null) !== unitTierPolicy.action)
        || (boardSharePolicy && (sd.v8_boardShareAction || null) !== boardSharePolicy.action)
        || (stFatPolicy && (sd.v8_stFatAction || null) !== stFatPolicy.action)
        || (fadeProvenHold && (sd.v8_fadeProvenHoldAction || null) !== fadeProvenHold.action)
        || (hardExceptionPolicy && (sd.v8_hardMuteExceptionAction || null) !== hardExceptionPolicy.action)
        || (hardAgPolicy && (sd.v8_hardAgMuteAction || null) !== hardAgPolicy.action)
        || (hardStForPolicy && (sd.v8_hardStForRequireAction || null) !== hardStForPolicy.action)
        || (goldStackCapPolicy && (sd.v8_goldStackCapAction || null) !== goldStackCapPolicy.action)
        || (hardUnoppFloorPolicy && (sd.v8_hardUnoppFloorAction || null) !== hardUnoppFloorPolicy.action)
        || (formTierPolicy && (sd.v8_formTierAction || null) !== formTierPolicy.action)) {
      changes.push(
        `SKILL-FEATURES: E=${skillLive.edge == null ? '—' : Number(skillLive.edge).toFixed(1)} `
        + `net=${skillLive.netMeanPrior == null ? '—' : Number(skillLive.netMeanPrior).toFixed(1)} `
        + `tape=${skillLive.tape == null ? '—' : Number(skillLive.tape).toFixed(2)} `
        + `bucket=${skillLive.edgeNetBucket}`
        + (edgeBandSizePolicy?.action ? ` band=${edgeBandSizePolicy.action}` : '')
        + (edgeNetSizePolicy?.action ? ` size=${edgeNetSizePolicy.action}` : '')
        + (qConvLive != null ? ` qConv=${Number(qConvLive).toFixed(1)}` : '')
        + (sportUnlockPolicy?.action ? ` unlock=${sportUnlockPolicy.action}` : '')
        + (climatePolicy?.action ? ` climate=${climatePolicy.action}` : '')
        + (qConvPolicy?.action ? ` qConvAct=${qConvPolicy.action}` : '')
        + (bestForLive.tier ? ` bestFOR=${bestForLive.tier}` : '')
        + (foolsGoldPolicy?.action ? ` foolsAct=${foolsGoldPolicy.action}` : '')
        + (flinchFailOpenPolicy?.action ? ` flinchAct=${flinchFailOpenPolicy.action}` : '')
        + (maxSrSub4Policy?.action ? ` maxSrAct=${maxSrSub4Policy.action}` : '')
        + (noConfirmedPolicy?.action ? ` noConfAct=${noConfirmedPolicy.action}` : '')
        + (topCrowdedPolicy?.action ? ` topCrowdAct=${topCrowdedPolicy.action}` : '')
        + (evDriftPolicy?.action ? ` evDriftAct=${evDriftPolicy.action}` : '')
        + (steamTailPolicy?.action ? ` steamTailAct=${steamTailPolicy.action}` : '')
        + (favJuicePolicy?.action ? ` favJuiceAct=${favJuicePolicy.action}` : '')
        + (boardSharePolicy?.action ? ` boardShareAct=${boardSharePolicy.action}` : '')
        + (stFatPolicy?.action ? ` stFatAct=${stFatPolicy.action}` : '')
        + (fadeProvenHold?.action ? ` fadeHold=${fadeProvenHold.action}` : '')
        + (hardExceptionPolicy?.action ? ` hardHold=${hardExceptionPolicy.action}` : '')
        + (hardAgPolicy?.action ? ` hardAg=${hardAgPolicy.action}` : '')
        + (hardStForPolicy?.action ? ` stHardFor=${hardStForPolicy.action}` : '')
        + (goldStackCapPolicy?.action ? ` goldCap=${goldStackCapPolicy.action}` : '')
        + (hardUnoppFloorPolicy?.action ? ` hardUnopp=${hardUnoppFloorPolicy.action}` : '')
        + (formTierPolicy?.action
          ? ` formTier=${formTierPolicy.action}/${formTierPolicy.tier || '—'}/${formTierPolicy.form || '—'}/${formTierPolicy.oppo || '—'}`
          : ''),
      );
    }
    const tapeGrew = (patch.v8_ticketTapeLog?.length || 0) > ((sd.v8_ticketTapeLog || []).length);
    if (tapeGrew) {
      const row = patch.v8_ticketTapeLog[patch.v8_ticketTapeLog.length - 1];
      const added = patch.v8_ticketTapeLog.length - (sd.v8_ticketTapeLog || []).length;
      changes.push(
        `TICKET-TAPE-LOG: +${added} ${row?.gate || 'sample'} n=${patch.v8_ticketTapeLog.length}`
        + (row?.evPct != null ? ` ev=${row.evPct}` : '')
        + (row?.tier ? ` steam=${row.tier}` : ''),
      );
    }
  }
  if (winnerMuted && winnerAlignAction === 'mute') {
    const why = winnerAlign?.fadeTop60
      ? `fadeTop ${winnerAlign.topAg?.toFixed?.(1) ?? winnerAlign.topAg}`
      : `meanEdge ${winnerAlign?.edge?.toFixed?.(1) ?? winnerAlign?.edge}`;
    changes.push(`WINNER-ALIGN MUTE: ${why} → 0u`);
  } else if (fadeProvenHold?.hold) {
    const pct = fadeProvenHold.shareP == null ? '—' : `${(fadeProvenHold.shareP * 100).toFixed(0)}%`;
    changes.push(`FADE-PROVEN HOLD: SHARP-LEAN ML proven=${pct} → pass fade`);
  }
  if (winnerSized) {
    changes.push(
      `WINNER-ALIGN SIZE: edge=${winnerAlign?.edge?.toFixed?.(1) ?? '—'} `
      + `→ ${finalUnitsApplied}u (${hcStakeTier})`
    );
  }
  if (winnerRescued && !winnerTopFloored) {
    changes.push(
      `WINNER-ALIGN RESCUE: edge=${winnerAlign?.edge?.toFixed?.(1) ?? '—'} `
      + `→ ${finalUnitsApplied}u WINNER`
    );
  }
  if (winnerTopCapped) {
    changes.push(
      `TOP-WINNER CAP: ${winnerAlign?.topVsTop ? 'topVsTop' : 'top5 on AG'} `
      + `→ ${finalUnitsApplied}u`
    );
  }
  if (winnerTopFloored) {
    changes.push(
      `TOP-WINNER FLOOR: ${winnerAlign?.eliteUnopp ? 'eliteUnopp' : winnerAlign?.topUnopp ? 'topUnopp' : 'E10+Top5'} `
      + `edge=${winnerAlign?.edge?.toFixed?.(1) ?? '—'} → ${finalUnitsApplied}u`
      + `${hcStakeTier === 'WINNER' ? ' WINNER' : ''}`
    );
  }
  if (winnerTopJunkCut) {
    changes.push(
      `TOP-WINNER JUNK CUT: no Top5 FOR + edge=${winnerAlign?.edge?.toFixed?.(1) ?? '—'} < 5 → 0u`
    );
  }
  // Always persist EDGE diagnostics when they drift — even if units unchanged —
  // so the AGS-U daily report can track margin on every play.
  if (winnerAlign) {
    const prevEdge = sd.v8_winnerAlignEdge;
    const firstWrite = sd.v8_winnerAlignEvaluatedAt == null;
    const edgeDrift = firstWrite
      || (prevEdge == null) !== (winnerAlign.edge == null)
      || (Number.isFinite(prevEdge) && Number.isFinite(winnerAlign.edge)
          && Math.abs(prevEdge - winnerAlign.edge) >= 0.05)
      || (sd.v8_winnerAlignAction || null) !== (winnerAlignAction || null)
      || !!sd.v8_winnerAlignFadeTop60 !== !!winnerAlign.fadeTop60
      || !!sd.v8_winnerAlignMeanBehind5 !== !!winnerAlign.meanBehind5
      || !!sd.v8_winnerAlignHasTop5For !== !!winnerAlign.hasTop5For
      || !!sd.v8_winnerAlignTopUnopp !== !!winnerAlign.topUnopp
      || !!sd.v8_winnerAlignEliteUnopp !== !!winnerAlign.eliteUnopp
      || !!sd.v8_winnerAlignTopVsTop !== !!winnerAlign.topVsTop
      || (sd.v8_winnerAlignForN || 0) !== (winnerAlign.forN || 0)
      || (sd.v8_winnerAlignAgN || 0) !== (winnerAlign.agN || 0)
      || !!sd.v8_winnerAlignHasBoth !== !!winnerAlign.hasBoth;
    if (edgeDrift) {
      changes.push(
        `WINNER-ALIGN EDGE: ${winnerAlign.edge == null ? 'NA' : winnerAlign.edge.toFixed(1)}`
        + ` (for${winnerAlign.forN}/ag${winnerAlign.agN})`
        + ` action=${winnerAlignAction || 'none'}`
      );
    }
  } else if (sd.v8_winnerAlignEdge != null || sd.v8_winnerAlignEvaluatedAt != null) {
    changes.push('WINNER-ALIGN EDGE: clear');
  }
  // finalUnits drift logging — flag any time the canonical bet size changes
  // by ≥0.05u so cycle output makes the change visible.
  // (Skill stamps written above via applySkillFeatureStamps.)
  if (tapeSizingLive && tapePolicy) {
    if (tapePolicy.action === 'MUTE' && unitsBeforeClv > 0) {
      changes.push(
        `TAPE MUTE: tape=${tapeLive ?? '∅'} <${TAPE_MUTE_BELOW} → 0u (was ${unitsBeforeClv}u)`
        + ` edge=${winnerAlign?.edge?.toFixed?.(1) ?? '—'} net=${netLive.netMeanPrior ?? '—'}`,
      );
    } else if (tapePolicy.action === 'BOOST') {
      changes.push(
        `TAPE BOOST: tape=${tapeLive} ≥${TAPE_BOOST_ABOVE} → ${unitsBeforeClv}u → ${finalUnitsApplied}u`
        + ` (×${TAPE_BOOST_MULT}, cap ${GLOBAL_UNIT_CAP})`,
      );
    } else if (tapePolicy.action === 'FAIL_OPEN' && unitsBeforeClv > 0) {
      // quiet — common when opposed skill missing
    }
  } else if (clvPolicy.action === 'CANCEL' && unitsBeforeClv > 0) {
    changes.push(`CLV-TOP2 CANCEL: top2=${top2Live.top2Pct ?? '∅'} ≤${CLV_TOP2_CANCEL_MAX} → 0u (was ${unitsBeforeClv}u)`);
  } else if (clvPolicy.action === 'BOOST') {
    changes.push(`CLV-TOP2 BOOST: top2=${top2Live.top2Pct} ≥${CLV_TOP2_BOOST_MIN} → ${unitsBeforeClv}u → ${finalUnitsApplied}u (cap ${GLOBAL_UNIT_CAP})`);
  } else if (!tapeSizingLive && unitsBeforeClv > 0 && finalUnitsApplied !== unitsBeforeClv) {
    changes.push(`CLV-TOP2 cap: ${unitsBeforeClv}u → ${finalUnitsApplied}u (cap ${GLOBAL_UNIT_CAP})`);
  }


  if (pressEdgeNetPolicy?.action === 'MUTE') {
    const edgeTxt = pressEval?.edge == null ? '—' : Number(pressEval.edge).toFixed(1);
    const netTxt = netLive?.netMeanPrior == null ? '—' : Number(netLive.netMeanPrior).toFixed(1);
    changes.push(
      `PRESS-EDGE-NET: ${pressEdgeNetPolicy.reason} ${pressEdgeNetPolicy.unitsPrePolicy}u → 0u`
      + ` (edge=${edgeTxt} net=${netTxt})`,
    );
  }
  if (edgeUnder5Policy?.action === 'MUTE') {
    const edgeTxt = edgeUnder5Policy.rule === 'blend-steam'
      ? (edgeUnder5Policy.blendEdge == null ? '—' : Number(edgeUnder5Policy.blendEdge).toFixed(1))
      : (pressEval?.edge == null ? '—' : Number(pressEval.edge).toFixed(1));
    const steamTxt = edgeUnder5Policy.steamOn ? ' steam=on' : '';
    changes.push(
      `EDGE-UNDER-5: ${edgeUnder5Policy.unitsPrePolicy}u → 0u (edge=${edgeTxt}${steamTxt})`,
    );
  } else if (edgeUnder5Policy?.action === 'HOLD') {
    changes.push(
      `EDGE-UNDER-5 HOLD: ${edgeUnder5Policy.clause} ${edgeUnder5Policy.units}u`,
    );
  } else if (edgeUnder5Policy?.clause === 'steam-on') {
    const edgeTxt = edgeUnder5Policy.blendEdge == null ? '—' : Number(edgeUnder5Policy.blendEdge).toFixed(1);
    changes.push(`EDGE-UNDER-5 STEAM ON: ${edgeUnder5Policy.units}u (edge=${edgeTxt})`);
  } else if (edgeUnder5Policy?.reason === 'no_t5_against') {
    changes.push(`EDGE-UNDER-5 KEEP: no T5 against ${edgeUnder5Policy.units}u`);
  }
  if (t5Policy?.action === 'BAND') {
    changes.push(
      `T5 SEAT ${t5Policy.seat?.id || ''}: ${t5Policy.lead?.hold ?? '—'}d ${t5Policy.add >= 0 ? '+' : ''}${t5Policy.add}u → ${t5Policy.units}u`,
    );
  } else if (t5Policy?.action === 'RESCUE') {
    changes.push(`T5-LEAD RESCUE: ${t5Policy.reason} → ${t5Policy.units}u`);
  } else if (t5Policy?.action === 'MUTE') {
    changes.push(`T5 NO-T5 S/T STEAM OFF: ${t5Policy.unitsPreEdgeBoost ?? 0}u → 0u`);
  }
  if (t5Policy && t5Policy.action !== 'EXEMPT') {
    if ((t5Policy.edgeBoost || 0) > 0) {
      const edgeTxt = t5Policy.edgeBoostEdge == null ? '—' : Number(t5Policy.edgeBoostEdge).toFixed(1);
      changes.push(
        `T5 EDGE BOOST: ${t5Policy.unitsPreEdgeBoost}u +1 (E=${edgeTxt} ${t5Policy.margin || 'margin'}) → ${t5Policy.units}u`,
      );
    }
    const prevGold = sd.v8_gold === true;
    if (prevGold !== (t5Policy.gold === true)) {
      changes.push(`T5 GOLD: ${prevGold ? 'on' : 'off'} → ${t5Policy.gold ? 'on' : 'off'}`);
    } else if (sd.v8_t5LeadFor14 == null) {
      changes.push(
        `T5 HOLD COUNTS: for14=${t5Policy.lead?.for14 ?? 0} ag14=${t5Policy.lead?.ag14 ?? 0}`
        + ` for6=${t5Policy.lead?.for6 ?? 0} ag6=${t5Policy.lead?.ag6 ?? 0}`,
      );
    }
  }
  if (t5EdgeBandPolicy?.action === 'RESCUE' && movedAgainstPolicy?.action !== 'MUTE') {
    changes.push(
      `T5-EDGE-BAND: ${t5EdgeBandPolicy.label} edge=${Number(t5EdgeBandPolicy.edge).toFixed(1)} → 3u`,
    );
  } else if (sd.v8_t5EdgeBand && finalUnitsApplied === 0) {
    changes.push('T5-EDGE-BAND OFF: back to 0u');
  }
  if (movedAgainstPolicy && movedAgainstPolicy.action !== 'EXEMPT') {
    Object.assign(patch, movedAgainstStamp(movedAgainstPolicy));
    if (movedAgainstPolicy.action === 'MUTE') {
      const edgeTxt = movedAgainstPolicy.edge == null ? '∅' : String(movedAgainstPolicy.edge);
      changes.push(
        `MOVED-AGAINST: M=${movedAgainstPolicy.m} edge=${edgeTxt} n=${movedAgainstPolicy.n} → 0u`,
      );
    }
  } else if (sd.v8_movedAgainstAction != null) {
    patch.v8_movedAgainstAction = admin.firestore.FieldValue.delete();
    patch.v8_movedAgainstReason = admin.firestore.FieldValue.delete();
    patch.v8_movedAgainstM = admin.firestore.FieldValue.delete();
    patch.v8_movedAgainstEdge = admin.firestore.FieldValue.delete();
    patch.v8_movedAgainstN = admin.firestore.FieldValue.delete();
    patch.v8_unitsPreMovedAgainst = admin.firestore.FieldValue.delete();
  }
  if (mlMiniPolicy && (mlMiniPolicy.action === 'STAKE' || mlMiniPolicy.action === 'MUTE')) {
    Object.assign(patch, mlMiniStamp(mlMiniPolicy));
    changes.push(
      `ML-MINI: skill=${mlMiniPolicy.skill == null ? '—' : Number(mlMiniPolicy.skill).toFixed(1)}`
      + ` against=${mlMiniPolicy.against} steam=${mlMiniPolicy.steam ?? '—'}`
      + ` ${mlMiniPolicy.unitsPre}u → ${mlMiniPolicy.units}u`,
    );
  }
  if (spreadSteamPolicy?.action === 'STAKE') {
    Object.assign(patch, spreadSteamStamp(spreadSteamPolicy));
    changes.push(
      `SPREAD-STEAM: skill=${spreadSteamPolicy.skill == null ? '—' : Number(spreadSteamPolicy.skill).toFixed(1)}`
      + ` steam=${spreadSteamPolicy.steam ?? '—'}`
      + ` ${spreadSteamPolicy.unitsPre}u → ${spreadSteamPolicy.units}u`,
    );
  }
  if (totalMiniPolicy?.action === 'STAKE') {
    Object.assign(patch, totalMiniStamp(totalMiniPolicy));
    changes.push(
      `TOTAL-MINI: skill=${totalMiniPolicy.skill == null ? '—' : Number(totalMiniPolicy.skill).toFixed(1)}`
      + ` press=${totalMiniPolicy.press ?? '—'} steam=${totalMiniPolicy.steam ?? '—'}`
      + ` ${totalMiniPolicy.unitsPre}u → ${totalMiniPolicy.units}u`,
    );
  }
  if (mlPressPolicy && (mlPressPolicy.action === 'STAKE' || mlPressPolicy.action === 'MUTE')) {
    Object.assign(patch, mlPressStamp(mlPressPolicy));
    changes.push(
      `ML-PRESS: ${mlPressPolicy.zone} full=${mlPressPolicy.full}`
      + ` steam=${mlPressPolicy.steam ?? '—'}`
      + ` ${mlPressPolicy.unitsPre}u → ${mlPressPolicy.units}u`,
    );
  }
  // Always overwrite the full V13 stamp on every ML side (PASS included)
  // so a prior STAKE cannot leave units/zone/reason behind.
  if (v13MlPolicy) {
    Object.assign(patch, v13MlStamp(v13MlPolicy, { now }));
    if (v13MlPolicy.action === 'STAKE' || v13MlPolicy.action === 'MUTE') {
      changes.push(
        `V13-ML: ${v13MlPolicy.action}/${v13MlPolicy.reason}`
        + ` zone=${v13MlPolicy.zone ?? '—'}`
        + ` edge=${v13MlPolicy.edge ?? '—'} steam=${v13MlPolicy.steam ?? '—'}`
        + ` against=${v13MlPolicy.against}`
        + ` list=${v13MlPolicy.list} margin=${v13MlPolicy.margin}${v13MlPolicy.half ? ' half' : ''}`
        + `${v13MlPolicy.door ? ` door=${v13MlPolicy.door}` : ''}`
        + `${v13MlPolicy.spreadMargin == null ? '' : ` spreadMargin=${v13MlPolicy.spreadMargin}`}`
        + `${v13MlPolicy.bump > 0 ? ` bump=+${v13MlPolicy.bump}u` : ''}`
        + ` ${v13MlPolicy.unitsPre}u → ${v13MlPolicy.units}u`,
      );
    } else if (sd.v8_v13MlAction != null && sd.v8_v13MlAction !== v13MlPolicy.action) {
      changes.push(
        `V13-ML: ${sd.v8_v13MlAction} → ${v13MlPolicy.action}/${v13MlPolicy.reason}`
        + ` (stamp overwrite)`,
      );
    } else if (sd.v8_v13MlAction == null) {
      changes.push(
        `V13-ML: ${v13MlPolicy.action}/${v13MlPolicy.reason} (stamp)`,
      );
    }
  }
  // Always overwrite the full trusted spread stamp on every spread side the
  // path looked at, so a prior STAKE or MUTE cannot leave fields behind.
  if (trustedSpreadPolicy) {
    const spreadStamp = trustedSpreadStamp(trustedSpreadPolicy);
    Object.assign(patch, spreadStamp);
    if (trustedSpreadPolicy.action === 'STAKE' || trustedSpreadPolicy.action === 'MUTE') {
      changes.push(
        `LIST-SPREAD: ${trustedSpreadPolicy.action}/${trustedSpreadPolicy.reason}`
        + ` margin=${trustedSpreadPolicy.margin}`
        + ` records=${trustedSpreadPolicy.recordLead == null ? '—' : trustedSpreadPolicy.recordLead.toFixed(1)}`
        + `${trustedSpreadPolicy.mlMargin == null ? '' : ` ml=${trustedSpreadPolicy.mlMargin}${trustedSpreadPolicy.bump > 0 ? ` bump=+${trustedSpreadPolicy.bump}u` : ''}`}`
        + ` ${trustedSpreadPolicy.unitsPre}u → ${trustedSpreadPolicy.units}u`,
      );
    } else if (spreadStamp.v8_trustedSpreadAction != null
        && sd.v8_trustedSpreadAction !== trustedSpreadPolicy.action) {
      changes.push(
        `LIST-SPREAD: ${sd.v8_trustedSpreadAction ?? '∅'} → ${trustedSpreadPolicy.action}/${trustedSpreadPolicy.reason} (stamp)`,
      );
    }
  }
  // The same for the trusted total stamp on every total side.
  if (trustedTotalPolicy) {
    const totalStamp = trustedTotalStamp(trustedTotalPolicy);
    Object.assign(patch, totalStamp);
    if (trustedTotalPolicy.action === 'STAKE' || trustedTotalPolicy.action === 'MUTE') {
      changes.push(
        `LIST-TOTAL: ${trustedTotalPolicy.action}/${trustedTotalPolicy.reason}`
        + ` margin=${trustedTotalPolicy.margin}`
        + ` steam=${trustedTotalPolicy.steam == null ? '—' : trustedTotalPolicy.steam.toFixed(1)}`
        + ` against=${trustedTotalPolicy.walletsAgainst}`
        + ` records=${trustedTotalPolicy.recordLead == null ? '—' : trustedTotalPolicy.recordLead.toFixed(1)}`
        + ` ${trustedTotalPolicy.unitsPre}u → ${trustedTotalPolicy.units}u`,
      );
    } else if (totalStamp.v8_trustedTotalAction != null
        && (sd.v8_trustedTotalAction !== trustedTotalPolicy.action
          || sd.v8_trustedTotalReason !== trustedTotalPolicy.reason)) {
      changes.push(
        `LIST-TOTAL: ${sd.v8_trustedTotalAction ?? '∅'}/${sd.v8_trustedTotalReason ?? '∅'} → ${trustedTotalPolicy.action}/${trustedTotalPolicy.reason} (stamp)`,
      );
    }
  }
  // Board score stamp: the read on every card from the first live date,
  // every sport, and what the rule did in the pool sports. A change line
  // is logged when the action, the reason, or the units moved, so the
  // other card of a pair reads a current stamp on the next scan.
  if (boardPolicy && boardPolicy.reason !== 'not_live') {
    const boardStamp = boardScoreStamp(boardPolicy);
    Object.assign(patch, boardStamp);
    const moved = ['v8_boardAction', 'v8_boardReason', 'v8_boardUnits', 'v8_boardUnitsRule', 'v8_boardUnitsPre']
      .some((k) => (sd[k] ?? null) !== boardStamp[k]);
    const scoreNote = `score=${boardPolicy.read?.score == null ? '—' : boardPolicy.read.score.toFixed(2)}`
      + `${boardPolicy.read?.paired ? ` team=${boardPolicy.read.teamScore == null ? '—' : boardPolicy.read.teamScore.toFixed(2)}` : ''}`;
    if (boardPolicy.applied && moved) {
      changes.push(
        `BOARD: ${boardPolicy.action}/${boardPolicy.reason} ${scoreNote}`
        + ` ${boardPolicy.unitsPre}u → ${boardPolicy.units}u`,
      );
    } else if (moved) {
      changes.push(
        `BOARD: ${sd.v8_boardAction ?? '∅'}/${sd.v8_boardReason ?? '∅'} → ${boardPolicy.action}/${boardPolicy.reason} ${scoreNote}`
        + `${boardPolicy.shadow ? ` (stamp only: ${boardPolicy.unitsPre}u would be ${boardPolicy.unitsRule}u)` : ' (stamp)'}`,
      );
    }
  }
  // Early move stamp: the read on every moneyline, spread, and total in
  // the five sports from the first live date. A change line is logged
  // when the action or the reason moved.
  if (earlyMovePolicy && earlyMovePolicy.action !== 'EXEMPT') {
    Object.assign(patch, earlyMoveStamp(earlyMovePolicy));
    const loTxt = earlyMovePolicy.lo == null ? '—' : earlyMovePolicy.lo.toFixed(2);
    if (earlyMuted) {
      if (sd.v8_earlyMoveAction !== 'MUTE') {
        changes.push(`EARLY-MOVE: early=${loTxt} n=${earlyMovePolicy.n} ${earlyMovePolicy.unitsPre}u → 0u`);
      }
    } else if ((sd.v8_earlyMoveAction ?? null) !== earlyMovePolicy.action
        || (sd.v8_earlyMoveReason ?? null) !== earlyMovePolicy.reason) {
      changes.push(
        `EARLY-MOVE: ${sd.v8_earlyMoveAction ?? '∅'}/${sd.v8_earlyMoveReason ?? '∅'} → ${earlyMovePolicy.action}/${earlyMovePolicy.reason}`
        + ` early=${loTxt}${earlyMovePolicy.shadow ? ` (stamp only: ${earlyMovePolicy.unitsPre}u would be 0u)` : ' (stamp)'}`,
      );
    }
  } else if (sd.v8_earlyMoveAction != null) {
    patch.v8_earlyMoveAction = admin.firestore.FieldValue.delete();
    patch.v8_earlyMoveReason = admin.firestore.FieldValue.delete();
    patch.v8_earlyMoveLo = admin.firestore.FieldValue.delete();
    patch.v8_earlyMoveHi = admin.firestore.FieldValue.delete();
    patch.v8_earlyMoveN = admin.firestore.FieldValue.delete();
    patch.v8_unitsPreEarlyMove = admin.firestore.FieldValue.delete();
  }
  // Moneyline skill stamp: the count on every moneyline side from the
  // first live date. A change line is logged when the rule moved the
  // stake, or the action, the reason, or the count moved.
  if (mlSkillPolicy && mlSkillPolicy.action !== 'EXEMPT') {
    Object.assign(patch, mlSkillStamp(mlSkillPolicy));
    const hadFor = Array.isArray(sd.v8_mlSkillFor) ? sd.v8_mlSkillFor.length : null;
    const hadAg = Array.isArray(sd.v8_mlSkillAgainst) ? sd.v8_mlSkillAgainst.length : null;
    const countTxt = `${mlSkillPolicy.for.length} for / ${mlSkillPolicy.against.length} against`;
    if (mlSkillApplied) {
      if (sd.v8_mlSkillAction !== mlSkillPolicy.action
          || Number(sd.v8_mlSkillUnits) !== mlSkillPolicy.units
          || Number(sd.v8_unitsPreMlSkill) !== mlSkillPolicy.unitsPre) {
        changes.push(`ML-SKILL: ${mlSkillPolicy.action}/${mlSkillPolicy.reason} ${countTxt} ${mlSkillPolicy.unitsPre}u → ${mlSkillPolicy.units}u`);
      }
    } else if ((sd.v8_mlSkillAction ?? null) !== mlSkillPolicy.action
        || (sd.v8_mlSkillReason ?? null) !== mlSkillPolicy.reason
        || hadFor !== mlSkillPolicy.for.length
        || hadAg !== mlSkillPolicy.against.length) {
      changes.push(
        `ML-SKILL: ${sd.v8_mlSkillAction ?? '∅'}/${sd.v8_mlSkillReason ?? '∅'} → ${mlSkillPolicy.action}/${mlSkillPolicy.reason} ${countTxt}`
        + `${mlSkillPolicy.shadow ? ` (stamp only: ${mlSkillPolicy.unitsPre}u would be ${mlSkillPolicy.unitsRule}u)` : ' (stamp)'}`,
      );
    }
  } else if (sd.v8_mlSkillAction != null) {
    for (const field of ML_SKILL_STAMP_FIELDS) patch[field] = admin.firestore.FieldValue.delete();
  }
  // Moneyline wallet count stamp: the count on every moneyline side from
  // the first live date. A change line is logged when the rule moved the
  // stake, or the action, the reason, or the count moved.
  if (mlCountPolicy && mlCountPolicy.action !== 'EXEMPT') {
    Object.assign(patch, mlWalletCountStamp(mlCountPolicy));
    const hadCount = sd.v8_mlWalletCountFor == null ? null : Number(sd.v8_mlWalletCountFor);
    const countTxt = `${mlCountPolicy.count} trusted for`;
    if (mlCountApplied) {
      if (sd.v8_mlWalletCountAction !== mlCountPolicy.action
          || Number(sd.v8_mlWalletCountUnits) !== mlCountPolicy.units
          || Number(sd.v8_unitsPreMlWalletCount) !== mlCountPolicy.unitsPre) {
        changes.push(`ML-COUNT: ${mlCountPolicy.action}/${mlCountPolicy.reason} ${countTxt} ${mlCountPolicy.unitsPre}u → ${mlCountPolicy.units}u`);
      }
    } else if ((sd.v8_mlWalletCountAction ?? null) !== mlCountPolicy.action
        || (sd.v8_mlWalletCountReason ?? null) !== mlCountPolicy.reason
        || hadCount !== mlCountPolicy.count) {
      changes.push(
        `ML-COUNT: ${sd.v8_mlWalletCountAction ?? '∅'}/${sd.v8_mlWalletCountReason ?? '∅'} → ${mlCountPolicy.action}/${mlCountPolicy.reason} ${countTxt}`
        + `${mlCountPolicy.shadow ? ` (stamp only: ${mlCountPolicy.unitsPre}u would be ${mlCountPolicy.unitsRule}u)` : ' (stamp)'}`,
      );
    }
  } else if (sd.v8_mlWalletCountAction != null) {
    for (const field of ML_WALLET_COUNT_STAMP_FIELDS) patch[field] = admin.firestore.FieldValue.delete();
  }
  // The trusted list's count on this side, every market, for the record.
  // Written when it is new or the margin moved.
  {
    const countStamp = trustedCountStamp({
      pickDate, sport: pick.sport, market: mkt, side, positions: group,
    });
    if (countStamp.v8_trustedListMargin != null) {
      Object.assign(patch, countStamp);
      const hadFor = Array.isArray(sd.v8_trustedListFor) ? sd.v8_trustedListFor.length : null;
      const hadAg = Array.isArray(sd.v8_trustedListAgainst) ? sd.v8_trustedListAgainst.length : null;
      if (hadFor !== countStamp.v8_trustedListFor.length || hadAg !== countStamp.v8_trustedListAgainst.length) {
        changes.push(
          `LIST: ${hadFor ?? '∅'} for / ${hadAg ?? '∅'} against → `
          + `${countStamp.v8_trustedListFor.length} for / ${countStamp.v8_trustedListAgainst.length} against`,
        );
      }
    }
  }
  if (ogEdgeStakePolicy && ogEdgeStakePolicy.action !== 'EXEMPT') {
    Object.assign(patch, ogEdgeStakeStamp(ogEdgeStakePolicy));
    if (ogEdgeStakePolicy.action === 'MUTE'
        || ogEdgeStakePolicy.action === 'DOUBLE'
        || ogEdgeStakePolicy.action === 'CAP'
        || ogEdgeStakePolicy.action === 'RESCUE') {
      const verb = ogEdgeStakePolicy.action === 'MUTE' ? 'mute'
        : ogEdgeStakePolicy.action === 'CAP' ? 'cap'
          : ogEdgeStakePolicy.action === 'RESCUE' ? 'rescue' : 'double';
      changes.push(
        `OG-EDGE: edge=${ogEdgeStakePolicy.edge} ${ogEdgeStakePolicy.unitsPre}u ${verb} → ${ogEdgeStakePolicy.units}u`,
      );
    }
  }
  if (steamBookPolicy && (steamBookPolicy.mute.action !== 'EXEMPT' || steamBookPolicy.resize.action !== 'EXEMPT')) {
    Object.assign(patch, steamBookStamp(steamBookPolicy));
    if (steamBookPolicy.mute.action === 'MUTE') {
      changes.push(
        `SHORT-MOVE: M=${steamBookPolicy.mute.m} edge=${steamBookPolicy.mute.edge} → 0u`,
      );
    } else if (steamBookPolicy.resize.action === 'BOOST') {
      changes.push(
        `STEAM-10: M=${steamBookPolicy.resize.m} ${steamBookPolicy.resize.unitsPrePolicy}u → ${steamBookPolicy.units}u`,
      );
    } else if (steamBookPolicy.mid.action === 'ADD' || steamBookPolicy.mid.action === 'CUT') {
      const verb = steamBookPolicy.mid.action === 'ADD' ? '+1u' : '−1u';
      changes.push(
        `MID-BAND: M=${steamBookPolicy.mid.m} edge=${steamBookPolicy.mid.edge}`
        + ` ${steamBookPolicy.mid.unitsPrePolicy}u ${verb} → ${steamBookPolicy.units}u`,
      );
    }
  } else if (sd.v8_shortMoveAction != null || sd.v8_steamTenAction != null || sd.v8_midBandAction != null) {
    patch.v8_shortMoveAction = admin.firestore.FieldValue.delete();
    patch.v8_shortMoveReason = admin.firestore.FieldValue.delete();
    patch.v8_shortMoveM = admin.firestore.FieldValue.delete();
    patch.v8_shortMoveEdge = admin.firestore.FieldValue.delete();
    patch.v8_shortMoveLead = admin.firestore.FieldValue.delete();
    patch.v8_unitsPreShortMove = admin.firestore.FieldValue.delete();
    patch.v8_steamTenAction = admin.firestore.FieldValue.delete();
    patch.v8_steamTenM = admin.firestore.FieldValue.delete();
    patch.v8_unitsPreSteamTen = admin.firestore.FieldValue.delete();
    patch.v8_steamTenUnits = admin.firestore.FieldValue.delete();
    patch.v8_midBandAction = admin.firestore.FieldValue.delete();
    patch.v8_midBandReason = admin.firestore.FieldValue.delete();
    patch.v8_midBandM = admin.firestore.FieldValue.delete();
    patch.v8_midBandEdge = admin.firestore.FieldValue.delete();
    patch.v8_unitsPreMidBand = admin.firestore.FieldValue.delete();
    patch.v8_midBandUnits = admin.firestore.FieldValue.delete();
  }
  if (pressUnder5CapPolicy?.capped) {
    const edgeTxt = pressUnder5CapPolicy.edge == null
      ? '—'
      : Number(pressUnder5CapPolicy.edge).toFixed(1);
    const ceilTxt = pressUnder5CapPolicy.capUnits === 2 ? ', ml ceiling 2' : '';
    changes.push(
      `PRESS-UNDER-5 CAP: ${pressUnder5CapPolicy.unitsPrePolicy}u → ${pressUnder5CapPolicy.units}u (edge=${edgeTxt}${ceilTxt})`,
    );
  }

  if (Number.isFinite(sd.finalUnits) && Math.abs(sd.finalUnits - finalUnitsApplied) >= 0.05) {
    changes.push(`finalUnits: ${sd.finalUnits}u → ${finalUnitsApplied}u`);
  } else if (sd.finalUnits == null) {
    changes.push(`finalUnits backfill: ${finalUnitsApplied}u`);
  }

  // ── Descriptive peak stats refresh (display-only, every cycle authoritative).
  // Background: peak.{sharpCount, totalInvested, consensusStrength, walletProfile}
  // are the fields the locked-pick card renders ("$77.9K · 100% Pistons ·
  // 2 sharps backing"). Without this block they get frozen at lock-in
  // time — and if the doc was created during a JSON-load race or before
  // sharp_action_positions had been written for this game, those fields
  // stamp as 0 / 0 / 50% / LEAN and never recover. The browser's
  // peakShouldWrite gate only fires when units/stars rise, not when
  // descriptive stats were initialized broken-empty.
  //
  // Mirrors the v8_* re-stamp contract — recompute from live positions
  // every cycle pre-T-15 so the locked-pick card always shows current
  // wallet-stack reality. Skipped when the live group is empty AND we
  // have prior good data, so a hiccupping position scan never wipes a
  // healthy peak. Lock-time snapshot is also backfilled when detected as
  // broken-empty (totalInvested=0 ∧ sharpCount=0); legitimate frozen
  // lock snapshots with real $$$ at lock-in are preserved untouched.
  const groupHasPositions = Array.isArray(group) && group.length > 0;
  const priorPeakHadMoney = (sd.peak?.totalInvested ?? 0) > 0;
  const skipDescriptiveRefresh = !groupHasPositions && priorPeakHadMoney;
  if (!skipDescriptiveRefresh) {
    const peakStats = buildPeakStatsFromPositions(group || [], side, isProvenFn, sport);
    const peakSharpCountChanged = (sd.peak?.sharpCount ?? 0) !== peakStats.sharpCount;
    const peakInvestedChanged = (sd.peak?.totalInvested ?? 0) !== peakStats.totalInvested;
    const peakMoneyPctChanged = (sd.peak?.consensusStrength?.moneyPct ?? 50) !== peakStats.consensusStrength.moneyPct;
    const peakWalletPctChanged = (sd.peak?.consensusStrength?.walletPct ?? 50) !== peakStats.consensusStrength.walletPct;
    const peakGradeChanged = (sd.peak?.consensusStrength?.grade || 'LEAN') !== peakStats.consensusStrength.grade;
    const peakDrifted = peakSharpCountChanged || peakInvestedChanged
      || peakMoneyPctChanged || peakWalletPctChanged || peakGradeChanged;
    if (peakDrifted) {
      patch.peak = {
        ...(patch.peak || {}),
        sharpCount: peakStats.sharpCount,
        totalInvested: peakStats.totalInvested,
        consensusStrength: peakStats.consensusStrength,
        // Merge walletProfile — preserve any browser-written keys
        // (e.g. proPnLSum) the cron doesn't compute itself.
        walletProfile: { ...(sd.peak?.walletProfile || {}), ...peakStats.walletProfile },
        updatedAt: now,
      };
      const beforeMoney = Math.round(sd.peak?.totalInvested || 0).toLocaleString();
      const afterMoney = peakStats.totalInvested.toLocaleString();
      const beforePct = sd.peak?.consensusStrength?.moneyPct ?? '∅';
      const afterPct = peakStats.consensusStrength.moneyPct;
      changes.push(
          `peakStats: ${sd.peak?.sharpCount ?? '∅'}/$${beforeMoney}/${beforePct}% → `
        + `${peakStats.sharpCount}/$${afterMoney}/${afterPct}%`,
      );
    }
    // Lock backfill — only when stuck-empty (race condition at write time).
    // True frozen lock snapshots (with real $$$ at lock-in) are preserved.
    const lockStuckEmpty = (sd.lock?.totalInvested ?? 0) === 0
      && (sd.lock?.sharpCount ?? 0) === 0
      && peakStats.totalInvested > 0;
    if (lockStuckEmpty) {
      patch.lock = {
        ...(patch.lock || {}),
        sharpCount: peakStats.sharpCount,
        totalInvested: peakStats.totalInvested,
        consensusStrength: peakStats.consensusStrength,
        walletProfile: { ...(sd.lock?.walletProfile || {}), ...peakStats.walletProfile },
      };
      changes.push(
          `lockStats backfill: 0/$0/50% → `
        + `${peakStats.sharpCount}/$${peakStats.totalInvested.toLocaleString()}/${peakStats.consensusStrength.moneyPct}%`,
      );
    }
  }

  // ── Fair-odds backfill when lock/peak were created with no quote ─────────
  // Odds API dropped Pinnacle for some cycles; cascade now fills history via
  // LowVig/etc. Re-stamp missing odds pre-T-15 so cards aren't stuck at 0.
  {
    const metaKey = `${sport}|${pick.gameKey}`;
    const meta = gameMeta?.get?.(metaKey) || null;
    const liveFair = mkt === 'SPREAD'
      ? (side === 'home'
        ? (meta?.spreadCurrent?.homeOdds ?? meta?.spreadOpener?.homeOdds)
        : (meta?.spreadCurrent?.awayOdds ?? meta?.spreadOpener?.awayOdds))
      : mkt === 'TOTAL'
        ? mainTotalOdds(meta, side)
        : mlOddsFromMeta(meta, side);
    const fairLabel = fairBookLabel(
      mkt === 'SPREAD' ? (meta?.fairSpreadBook || meta?.fairBook)
        : (meta?.fairBook || (Number.isFinite(liveFair) && !meta?.mlOdds ? 'polymarket' : null)),
    );
    if (Number.isFinite(liveFair) && liveFair !== 0) {
      const lockMissing = !Number.isFinite(sd.lock?.odds) || sd.lock.odds === 0;
      const peakMissing = !Number.isFinite(sd.peak?.odds) || sd.peak.odds === 0;
      if (lockMissing || peakMissing) {
        const oddsSource = meta?.fairBook
          || (meta?.mlOdds ? 'pinnacle_history' : 'polymarket');
        if (lockMissing) {
          patch.lock = {
            ...(patch.lock || {}),
            odds: liveFair,
            pinnacleOdds: liveFair,
            book: fairLabel,
            oddsSource,
          };
        }
        if (peakMissing) {
          patch.peak = {
            ...(patch.peak || {}),
            odds: liveFair,
            pinnacleOdds: liveFair,
            book: fairLabel,
            oddsSource,
            updatedAt: now,
          };
        }
        changes.push(`fairOdds backfill: ${liveFair} (${fairLabel})`);
      }
    }

    // TOTAL line/odds — wallet instrument (mirrors SPREAD repair below).
    // Only backfill when lock/peak line is missing or junk (≤1). Never rewrite
    // a real vault entryLine (7.5/8.5) onto live sportsbook MAIN (9.5).
    if (mkt === 'TOTAL' && pick.status !== 'COMPLETED') {
      const fillLine = mainTotalLine(meta);
      const fillOdds = mainTotalOdds(meta, side);
      const fairLabelTot = fairBookLabel(meta?.fairTotalBook || meta?.fairBook);
      if (Number.isFinite(fillLine) && isPlausibleLine(fillLine, sport, 'TOTAL')) {
        const dir = side === 'under' ? 'Under' : 'Over';
        const teamLabel = `${dir} ${fillLine}`;
        const lockLn = sd.lock?.line;
        const peakLn = sd.peak?.line;
        const lockJunk = Number.isFinite(lockLn) && !isPlausibleLine(lockLn, sport, 'TOTAL');
        const peakJunk = Number.isFinite(peakLn) && !isPlausibleLine(peakLn, sport, 'TOTAL');
        const lockLineMissing = !Number.isFinite(lockLn) || lockJunk;
        const peakLineMissing = !Number.isFinite(peakLn) || peakJunk;
        if (lockLineMissing) {
          patch.lock = {
            ...(patch.lock || {}),
            line: fillLine,
            team: teamLabel,
            ...(Number.isFinite(fillOdds) ? {
              odds: fillOdds,
              pinnacleOdds: (side === 'under'
                ? (meta?.totalCurrent?.underOdds ?? meta?.totalOpener?.underOdds)
                : (meta?.totalCurrent?.overOdds ?? meta?.totalOpener?.overOdds)) ?? fillOdds,
              book: (meta?.bestOver || meta?.bestUnder)?.book || fairLabelTot,
            } : {}),
          };
          changes.push(`totalLine backfill: ${fillLine}`);
        }
        if (peakLineMissing) {
          patch.peak = {
            ...(patch.peak || {}),
            line: fillLine,
            team: teamLabel,
            updatedAt: now,
            ...(Number.isFinite(fillOdds) ? {
              odds: fillOdds,
              pinnacleOdds: (side === 'under'
                ? (meta?.totalCurrent?.underOdds ?? meta?.totalOpener?.underOdds)
                : (meta?.totalCurrent?.overOdds ?? meta?.totalOpener?.overOdds)) ?? fillOdds,
              book: (meta?.bestOver || meta?.bestUnder)?.book || fairLabelTot,
            } : {}),
          };
          changes.push(`totalPeakLine backfill: ${fillLine}`);
        }
        // Odds-only repair when line already set but create burned -110 / 0.
        // Skip when stamped line is a wallet alt ≠ MAIN — Poly odds are correct.
        const stampedLn = Number.isFinite(patch.lock?.line) ? patch.lock.line
          : (Number.isFinite(sd.lock?.line) ? sd.lock.line
            : (Number.isFinite(sd.peak?.line) ? sd.peak.line : null));
        const isWalletAlt = Number.isFinite(stampedLn) && Number.isFinite(fillLine)
          && Math.abs(stampedLn - fillLine) > 0.051;
        const lockOdds = Number.isFinite(sd.lock?.odds) ? sd.lock.odds : null;
        const peakOdds = Number.isFinite(sd.peak?.odds) ? sd.peak.odds : null;
        if (!isWalletAlt && Number.isFinite(fillOdds) && !lockLineMissing
            && (lockOdds == null || lockOdds === -110 || lockOdds === 0)) {
          patch.lock = {
            ...(patch.lock || {}),
            odds: fillOdds,
            pinnacleOdds: (side === 'under'
              ? meta?.totalCurrent?.underOdds
              : meta?.totalCurrent?.overOdds) ?? fillOdds,
          };
          changes.push(`totalOdds repair: ${lockOdds} → ${fillOdds} (main)`);
        }
        if (!isWalletAlt && Number.isFinite(fillOdds) && !peakLineMissing
            && (peakOdds == null || peakOdds === -110 || peakOdds === 0)) {
          patch.peak = {
            ...(patch.peak || {}),
            odds: fillOdds,
            pinnacleOdds: (side === 'under'
              ? meta?.totalCurrent?.underOdds
              : meta?.totalCurrent?.overOdds) ?? fillOdds,
            updatedAt: now,
          };
        }
      }
    }
  }

  // ── Instrument restamp: ticket = vault Poly, tape = same-line books ──
  // Fixes STL@CHC +1.5 lock.odds=+270 while Action sat at 55¢ → −124.
  if (pick.status !== 'COMPLETED' && Array.isArray(group) && group.length
      && (mkt === 'SPREAD' || mkt === 'TOTAL' || mkt === 'ML')) {
    const instMetaKey = `${sport}|${pick.gameKey}`;
    const instMeta = gameMeta?.get?.(instMetaKey) || null;
    const stampedLn = Number.isFinite(patch.lock?.line) ? patch.lock.line
      : (Number.isFinite(sd.lock?.line) ? sd.lock.line
        : (Number.isFinite(sd.peak?.line) ? sd.peak.line : null));
    const inst = resolveInstrument({
      family: mkt, side, positions: group, meta: instMeta, stampedLine: stampedLn, sport,
    });
    const lockOddsNow = Number.isFinite(patch.lock?.odds) ? patch.lock.odds
      : (Number.isFinite(sd.lock?.odds) ? sd.lock.odds : null);
    const ticket = coherentTicket(inst, {
      stampedLine: stampedLn,
      stampedOdds: lockOddsNow,
    }).odds ?? ticketAmerican(inst, lockOddsNow);
    // ATP / CS2 / LoL: a locked American is the stake. Do not restamp it
    // from the live Polymarket fill. A missing stamp can still be filled once.
    const booklessStakeSealed = mkt === 'ML'
      && isBooklessMlSport(sport)
      && Number.isFinite(lockOddsNow)
      && lockOddsNow !== 0;
    if (!booklessStakeSealed && Number.isFinite(ticket) && ticket !== 0) {
      const lineChanged = Number.isFinite(inst.line)
        && (stampedLn == null || Math.abs(stampedLn - inst.line) > 0.051);
      const oddsChanged = lockOddsNow !== ticket;
      if (lineChanged || oddsChanged) {
        patch.lock = {
          ...(patch.lock || sd.lock || {}),
          ...(Number.isFinite(inst.line) ? { line: inst.line } : {}),
          odds: ticket,
          pinnacleOdds: Number.isFinite(inst.tape?.now) ? inst.tape.now
            : (sd.lock?.pinnacleOdds ?? null),
          book: 'Polymarket',
          oddsSource: 'poly_avgPrice',
          instrumentVariant: inst.variant,
          polyPrice: inst.ticket.polyPrice,
        };
        if (sd.peak) {
          patch.peak = {
            ...(patch.peak || sd.peak || {}),
            ...(Number.isFinite(inst.line) ? { line: inst.line } : {}),
            odds: ticket,
            pinnacleOdds: Number.isFinite(inst.tape?.now) ? inst.tape.now
              : (sd.peak?.pinnacleOdds ?? null),
            updatedAt: now,
          };
        }
        changes.push(
          `instrument ticket: ${lockOddsNow ?? '∅'} → ${ticket}`
          + ` (${inst.family} ${inst.variant}`
          + (Number.isFinite(inst.line) ? ` ${inst.line}` : '')
          + (Number.isFinite(inst.tape?.now) ? `; tape ${inst.tape.now}` : '')
          + ')',
        );
      }
    }
  }

  // ── SPREAD instrument repair (wallet entryLine vs sportsbook main) ─────
  // Pre-T-15: one wallet on an alt rewrites lock/peak onto that number.
  // Two or more wallets stay on the book main so an alt cannot freeze.
  if (pick.status !== 'COMPLETED' && mkt === 'SPREAD' && Array.isArray(group) && group.length) {
    const metaKey = `${sport}|${pick.gameKey}`;
    const meta = gameMeta?.get?.(metaKey) || null;
    const pinnLine = side === 'home'
      ? (meta?.spreadCurrent?.homeLine ?? meta?.spreadOpener?.homeLine)
      : (meta?.spreadCurrent?.awayLine ?? meta?.spreadOpener?.awayLine);
    const walletLine = consensusLine(group, side, sport, 'SPREAD');
    const multiWallet = walletsOnSide(group, side) > 1 && Number.isFinite(pinnLine);
    const targetLine = multiWallet ? pinnLine : walletLine;
    const lockLn = Number.isFinite(sd.lock?.line) ? sd.lock.line
      : (Number.isFinite(sd.peak?.line) ? sd.peak.line : null);
    if (Number.isFinite(targetLine)
        && (lockLn == null || Math.abs(lockLn - targetLine) > 0.051)) {
      const walletOdds = consensusOddsFromPoly(group, side, targetLine);
      const pinnOdds = side === 'home'
        ? (meta?.spreadCurrent?.homeOdds ?? meta?.spreadOpener?.homeOdds)
        : (meta?.spreadCurrent?.awayOdds ?? meta?.spreadOpener?.awayOdds);
      const lineMatchesPinn = Number.isFinite(pinnLine)
        && Math.abs(targetLine - pinnLine) <= 0.051;
      const repairOdds = lineMatchesPinn && Number.isFinite(pinnOdds) ? pinnOdds : walletOdds;
      if (Number.isFinite(repairOdds) && repairOdds !== 0) {
        patch.lock = {
          ...(patch.lock || sd.lock || {}),
          line: targetLine,
          odds: repairOdds,
          pinnacleOdds: Number.isFinite(pinnOdds) && lineMatchesPinn
            ? pinnOdds
            : (sd.lock?.pinnacleOdds ?? null),
          book: lineMatchesPinn ? 'Pinnacle' : 'Polymarket',
          oddsSource: lineMatchesPinn ? 'pinnacle_main' : 'poly_avgPrice',
        };
        if (sd.peak) {
          patch.peak = {
            ...(patch.peak || sd.peak || {}),
            line: targetLine,
            odds: repairOdds,
            updatedAt: now,
          };
        }
        changes.push(
          `spreadInstrument repair: line ${lockLn ?? '∅'} → ${targetLine}`
          + ` odds → ${repairOdds}`
          + (multiWallet ? ' (multi-wallet main)' : (lineMatchesPinn ? ' (wallet=book main)' : ' (wallet alt / Poly)')),
        );
      }
    }
  }

  // Pre-T-15 TOTAL: rewrite MAIN-stamped tickets onto the vault entryLine
  // (SEA Over 8.5 @ Poly while books moved to 9.5). Mirrors SPREAD repair.
  if (pick.status !== 'COMPLETED' && mkt === 'TOTAL' && Array.isArray(group) && group.length) {
    const metaKey = `${sport}|${pick.gameKey}`;
    const meta = gameMeta?.get?.(metaKey) || null;
    const pinnLine = mainTotalLine(meta);
    const walletLine = consensusLine(group, side, sport, 'TOTAL');
    const multiWallet = walletsOnSide(group, side) > 1 && Number.isFinite(pinnLine);
    const targetLine = multiWallet ? pinnLine : walletLine;
    const lockLn = Number.isFinite(sd.lock?.line) ? sd.lock.line
      : (Number.isFinite(sd.peak?.line) ? sd.peak.line : null);
    if (Number.isFinite(targetLine)
        && (lockLn == null || Math.abs(lockLn - targetLine) > 0.051)) {
      const walletOdds = consensusOddsFromPoly(group, side, targetLine);
      const pinnOdds = mainTotalOdds(meta, side);
      const lineMatchesPinn = Number.isFinite(pinnLine)
        && Math.abs(targetLine - pinnLine) <= 0.051;
      const repairOdds = lineMatchesPinn && Number.isFinite(pinnOdds) ? pinnOdds : walletOdds;
      if (Number.isFinite(repairOdds) && repairOdds !== 0) {
        const dir = side === 'under' ? 'Under' : 'Over';
        patch.lock = {
          ...(patch.lock || sd.lock || {}),
          line: targetLine,
          team: `${dir} ${targetLine}`,
          odds: repairOdds,
          pinnacleOdds: Number.isFinite(pinnOdds) && lineMatchesPinn
            ? pinnOdds
            : (sd.lock?.pinnacleOdds ?? null),
          book: lineMatchesPinn ? 'Pinnacle' : 'Polymarket',
          oddsSource: lineMatchesPinn ? 'pinnacle_main' : 'poly_avgPrice',
        };
        if (sd.peak) {
          patch.peak = {
            ...(patch.peak || sd.peak || {}),
            line: targetLine,
            team: `${dir} ${targetLine}`,
            odds: repairOdds,
            updatedAt: now,
          };
        }
        changes.push(
          `totalInstrument repair: line ${lockLn ?? '∅'} → ${targetLine}`
          + ` odds → ${repairOdds}`
          + (multiWallet ? ' (multi-wallet main)' : (lineMatchesPinn ? ' (wallet=book main)' : ' (wallet alt / Poly)')),
        );
      }
    }
  }

  // ── SPREAD lock-odds repair (ML bleed / -110 default) ───────────────────
  // Real incident 2026-07-09 Braves -1.5: create stamped lock.odds=-110
  // (ML chalk / TOTAL-style default) while peak later correctly held +139
  // retail / +144 Pinnacle spread juice. Pre-T-15, rewrite lock from the
  // best available spread source so Locked / CLV / payout match the ticket.
  // Skip when lock.line is a wallet alt (≠ Pinnacle main) — Poly odds are
  // the correct ticket price for that instrument.
  if (pick.status !== 'COMPLETED' && mkt === 'SPREAD') {
    const metaKey = `${sport}|${pick.gameKey}`;
    const meta = gameMeta?.get?.(metaKey) || null;
    const pinnLine = side === 'home'
      ? (meta?.spreadCurrent?.homeLine ?? meta?.spreadOpener?.homeLine)
      : (meta?.spreadCurrent?.awayLine ?? meta?.spreadOpener?.awayLine);
    const stampedLine = Number.isFinite(patch.lock?.line) ? patch.lock.line
      : (Number.isFinite(sd.lock?.line) ? sd.lock.line
        : (Number.isFinite(sd.peak?.line) ? sd.peak.line : null));
    const isWalletAlt = Number.isFinite(stampedLine) && Number.isFinite(pinnLine)
      && Math.abs(stampedLine - pinnLine) > 0.051;
    const spreadOdds = side === 'home'
      ? (meta?.spreadCurrent?.homeOdds ?? meta?.spreadOpener?.homeOdds)
      : (meta?.spreadCurrent?.awayOdds ?? meta?.spreadOpener?.awayOdds);
    const mlOdds = side === 'home' ? meta?.mlOdds?.home : meta?.mlOdds?.away;
    const peakOdds = Number.isFinite(sd.peak?.odds) ? sd.peak.odds : null;
    const lockOdds = Number.isFinite(patch.lock?.odds) ? patch.lock.odds
      : (Number.isFinite(sd.lock?.odds) ? sd.lock.odds : null);
    const stampedLineForPoly = Number.isFinite(stampedLine) ? stampedLine : null;
    const polyOdds = Array.isArray(group) && group.length
      ? consensusOddsFromPoly(group, side, stampedLineForPoly)
      : null;
    const repairFrom = isWalletAlt
      ? (Number.isFinite(polyOdds) && polyOdds !== 0 ? polyOdds
        : (peakOdds != null && peakOdds !== -110 ? peakOdds : null))
      : ((Number.isFinite(spreadOdds) && spreadOdds !== -110)
        ? spreadOdds
        : (Number.isFinite(polyOdds) && polyOdds !== 0 ? polyOdds
          : (peakOdds != null && peakOdds !== -110 ? peakOdds : null)));
    if (repairFrom != null
        && !(Number.isFinite(polyOdds) && polyOdds !== 0)
        && spreadLockLooksLikeMlBleed(lockOdds, peakOdds, spreadOdds, mlOdds)) {
      const pinnSpread = Number.isFinite(spreadOdds) ? spreadOdds : repairFrom;
      const fairLabel = fairBookLabel(meta?.fairBook || meta?.fairSpreadBook);
      patch.lock = {
        ...(patch.lock || {}),
        odds: repairFrom,
        pinnacleOdds: pinnSpread,
        book: sd.lock?.book && sd.lock.book !== 'Pinnacle'
          ? sd.lock.book
          : fairLabel,
        oddsSource: meta?.fairBook || meta?.fairSpreadBook || sd.lock?.oddsSource || null,
      };
      // Keep peak.pinnacleOdds on the spread number too when it was ML-bleed.
      if (sd.peak?.pinnacleOdds === -110 || sd.peak?.pinnacleOdds === mlOdds) {
        patch.peak = {
          ...(patch.peak || {}),
          pinnacleOdds: pinnSpread,
          ...(peakOdds === -110 || peakOdds === mlOdds ? { odds: repairFrom } : {}),
          updatedAt: now,
        };
      }
      changes.push(
        `spreadOdds repair: lock ${lockOdds ?? '∅'} → ${repairFrom}`
        + ` (was ML-bleed/default; pinn spread ${pinnSpread})`,
      );
    }
  }

  // ── v12 peak/lock refresh (stars/units/unitTier/team) ───────────────────
  // The browser's pre-v12 syncPickToFirebase wrote peak.stars/units/unitTier
  // from v9's decideLockStage. When v12 disagrees (e.g. Nationals 2026-06-01
  // is v12=ELITE/5u but v9 was FADE/0u with peak.stars=1), the UI's display
  // gate / sizing fallbacks can hide or misrender the pick. Mirror cron's
  // authoritative v12 values into peak/lock every cycle so legacy-created
  // picks always render at their true v12 size. Skip COMPLETED picks (peak/
  // lock are frozen-at-grade-time records the dashboard depends on).
  if (pick.status !== 'COMPLETED' && agsV12Result && passesShipFloor) {
    const v12Stars = starsFromTierV12(agsV12Result.tier);
    const v12UnitTier = unitTierLabel(liveUnits);
    const sideTeam = side === 'away'
      ? pick.away
      : side === 'home'
        ? pick.home
        : null;
    const peakTeamCanonical = mkt === 'TOTAL'
      ? (sd.peak?.team || (side === 'over' ? 'Over' : 'Under'))
      : (sd.peak?.team || sideTeam || side);
    const peakStarsDrifted = (sd.peak?.stars ?? 0) !== v12Stars;
    const peakUnitsDrifted = Math.abs((sd.peak?.units ?? 0) - liveUnits) >= 0.05;
    const peakTierDrifted = (sd.peak?.unitTier || null) !== v12UnitTier;
    const peakTeamMissing = sd.peak?.team == null && peakTeamCanonical != null;
    if (peakStarsDrifted || peakUnitsDrifted || peakTierDrifted || peakTeamMissing) {
      patch.peak = {
        ...(patch.peak || {}),
        stars: v12Stars,
        units: liveUnits,
        unitTier: v12UnitTier,
        team: peakTeamCanonical,
        updatedAt: now,
      };
      changes.push(`v12 peak refresh: stars ${sd.peak?.stars ?? '∅'}→${v12Stars} · units ${sd.peak?.units ?? '∅'}→${liveUnits} · tier ${sd.peak?.unitTier ?? '∅'}→${v12UnitTier}`);
    }
    const lockStarsDrifted = (sd.lock?.stars ?? 0) !== v12Stars;
    const lockUnitsDrifted = Math.abs((sd.lock?.units ?? 0) - liveUnits) >= 0.05;
    const lockTierDrifted = (sd.lock?.unitTier || null) !== v12UnitTier;
    const lockTeamMissing = sd.lock?.team == null && peakTeamCanonical != null;
    if (lockStarsDrifted || lockUnitsDrifted || lockTierDrifted || lockTeamMissing) {
      patch.lock = {
        ...(patch.lock || {}),
        stars: v12Stars,
        units: liveUnits,
        unitTier: v12UnitTier,
        team: peakTeamCanonical,
      };
      changes.push(`v12 lock refresh: stars ${sd.lock?.stars ?? '∅'}→${v12Stars} · units ${sd.lock?.units ?? '∅'}→${liveUnits}`);
    }
  }

  if (stampedConsVer !== WHITELIST_CONSENSUS_VERSION) {
    changes.push(`consVer: ${stampedConsVer ?? '∅'} → ${WHITELIST_CONSENSUS_VERSION}`);
  }
  if (stampedDw !== live.delta) changes.push(`dw: ${stampedDw ?? '∅'} → ${live.delta}`);
  if (stampedDq !== live.qualityMargin) changes.push(`dq: ${stampedDq ?? '∅'} → ${live.qualityMargin}`);
  if (stampedHc !== live.hcMargin) changes.push(`HC_m: ${stampedHc ?? '∅'} → ${live.hcMargin}`);
  if (stampedTier && stampedTier !== liveTier) changes.push(`tier: ${stampedTier} → ${liveTier}`);

  // ─── PRESS-M flip — this V12 side sits at 0u and the other side has the
  // ladder shape (money + seasoned press + no Door-2 against) with no live
  // doc of its own. Supersede this side so the doc goes ghost and the
  // create-missing pass builds the mirror side at 1u this cycle; while that
  // mirror side carries units this side stays superseded (one side per
  // market). The 0u record on this side is untouched.
  let mirrorFlipTo = null;
  let mirrorHold = false;
  if (pressMirrorEligible && pressLive && Number.isFinite(scoreV12Live) && scoreV12Live > 0
      && finalUnitsApplied === 0 && !operatorKilled && !skipManualFlinch) {
    const sibs = pressMirrorSiblings({
      wd, side, sport: pick.sport, mkt, walletProfiles, walletPriorStatsFn, sideDocs: pick.sides || null,
    });
    const mirrorLive = sibs.find((s) => s.docLive && s.stakedUnits > 0
      && pick.sides?.[s.side]?.v8_pressRung === PRESS_M_STAKE_TIER) || null;
    const anyUnits = sibs.some((s) => s.stakedUnits > 0 || s.ladderUnits > 0);
    if (mirrorLive) {
      // The mirror side already carries PRESS-M units — this side stays hidden.
      mirrorHold = true;
      mirrorFlipTo = mirrorLive.side;
    } else if (!anyUnits) {
      // A sibling with the shape and no V12 score: either it has no live doc
      // (create-missing builds it once this doc goes ghost) or it is a stake
      // side the reconcile promotes itself this cycle.
      const sibStakeSide = (k) => {
        const d = pick.sides?.[k];
        return !!d && (d.lockStage === 'LOCKED' || d.lockStage === 'LEAN'
          || (d.lockStage === 'SHADOW' && (d.lock || d.peak)));
      };
      const target = sibs.find((s) => s.shape
        && !(Number.isFinite(s.scoreV12) && s.scoreV12 > 0)
        && (!s.docLive || sibStakeSide(s.side)));
      if (target) mirrorFlipTo = target.side;
    }
  }

  // ─── v12 live side-flip — supersede the wrong side ─────────────────────
  // Mark this side superseded so the main loop can demote the doc to "ghost"
  // and let createMissingLockedPicks rebuild the live-best side this cycle.
  // The FADE/0u stamps from the mute path above still write alongside, so
  // the grader/record see an honest 0u faded side until it's superseded.
  // A side the v13 moneyline path or the trusted spread path stakes is not
  // the wrong side: it is not superseded for a v12 flip, and a supersede
  // it already carries clears.
  if (flipSupersede && !listShips && !sd.superseded) {
    patch.superseded = true;
    patch.supersededAt = now;
    patch.supersededReason = 'v12_live_side_flip';
    patch.supersededFlipTo = flipToSide;
    changes.push(`superseded: live side-flip → ${flipToSide} (this side ${scoreV12Live == null ? '∅' : scoreV12Live.toFixed(2)} ≤ 0)`);
  } else if (mirrorFlipTo && !sd.superseded) {
    patch.superseded = true;
    patch.supersededAt = now;
    patch.supersededReason = PRESS_M_SUPERSEDED_REASON;
    patch.supersededFlipTo = mirrorFlipTo;
    changes.push(`superseded: PRESS-M mirror → ${mirrorFlipTo} (this V12 side ${scoreV12Live.toFixed(2)} at 0u; shape on ${mirrorFlipTo})`);
  } else if ((!flipSupersede || listShips) && !mirrorFlipTo && !mirrorHold && appliedLockStage === 'LOCKED' && sd.superseded) {
    // Money flipped back onto this side — clear the stale supersede so the
    // Locked list can show it again. Without this, a SHADOW+superseded side
    // that re-scores > 0 stays invisible forever even at TOP units.
    patch.superseded = false;
    patch.supersededAt = admin.firestore.FieldValue.delete();
    patch.supersededReason = admin.firestore.FieldValue.delete();
    patch.supersededFlipTo = admin.firestore.FieldValue.delete();
    changes.push('superseded: cleared (live side re-locked)');
  }

  // V12+ ML stake disable — LAST step, after V12+ rungs and V13. V13
  // STAKE/MUTE keep their result. Every other ML → 0u muted with flag
  // marker. Manual stake / operator kill stay. Never raises a stake.
  // Spreads/totals skip. lockStage and policy stamps stay as computed.
  // From 2026-11-23 TRUST-G and GAP-LEAD no longer keep a moneyline stake
  // here, and a kept STEAM-C stake is 3u under the dog cap: the stake is
  // the V13 path's, STEAM-C's 3u, or 0.
  // A moneyline stake the board score changed was sized on what this step
  // leaves, so it is the last word and this step does not touch it. The
  // same for a stake the moneyline skill rule or the moneyline wallet
  // count changed.
  const mlStakeDisable = applyV12plusMlStakeDisable({
    market: mkt,
    units: finalUnitsApplied,
    operatorKilled,
    manual: skipManualFlinch,
    v13Action: v13MlPolicy?.action ?? null,
    stakeTier: hcStakeTier,
    pickDate,
    odds: stakeOdds,
    boardKept: boardPolicy?.applied === true || mlSkillApplied || mlCountApplied,
  });
  if (mlStakeDisable.preservedBy === 'board' && finalUnitsApplied > 0
      && sd[V12PLUS_ML_STAKE_DISABLED_FIELD] === true) {
    // The board score staked a moneyline an earlier scan had zeroed here.
    patch[V12PLUS_ML_STAKE_DISABLED_FIELD] = admin.firestore.FieldValue.delete();
    patch[V12PLUS_ML_STAKE_DISABLED_REASON_FIELD] = admin.firestore.FieldValue.delete();
    patch[V12PLUS_ML_UNITS_PRE_FIELD] = admin.firestore.FieldValue.delete();
  }
  if (mlStakeDisable.applied) {
    const unitsPreDisable = mlStakeDisable.unitsPre;
    finalUnitsApplied = 0;
    patch.finalUnits = 0;
    patch.v8_agsUnitsApplied = 0;
    patch.v8_agsV12UnitsApplied = 0;
    patch.mutedBy = V12PLUS_ML_DISABLED_MUTED_BY;
    if (!patch.health) patch.health = {};
    patch.health = {
      ...patch.health,
      status: 'MUTED',
      reasons: [
        V12PLUS_ML_DISABLED_REASON,
        ...((patch.health.reasons || []).filter((r) => r !== V12PLUS_ML_DISABLED_REASON)),
      ],
    };
    Object.assign(patch, mlStakeDisable.marker);
    patch.peak = {
      ...(sd.peak || {}),
      ...(patch.peak || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
    patch.lock = {
      ...(sd.lock || {}),
      ...(patch.lock || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
    changes.push(
      `V12PLUS-ML-DISABLED: ${unitsPreDisable}u → 0u muted (${V12PLUS_ML_DISABLED_MUTED_BY})`
      + ` (v13=${v13MlPolicy?.action || '∅'})`,
    );
  } else if (mlStakeDisable.resized) {
    // A kept STEAM-C moneyline is 3u from the ladder's first day, under the
    // dog cap. The lock and peak units follow the bet.
    const unitsPreKeep = mlStakeDisable.unitsPre;
    finalUnitsApplied = mlStakeDisable.units;
    patch.finalUnits = finalUnitsApplied;
    patch.v8_agsUnitsApplied = finalUnitsApplied;
    patch.v8_agsV12UnitsApplied = finalUnitsApplied;
    patch.peak = {
      ...(sd.peak || {}),
      ...(patch.peak || {}),
      units: finalUnitsApplied,
      unitTier: unitTierLabel(finalUnitsApplied),
    };
    patch.lock = {
      ...(sd.lock || {}),
      ...(patch.lock || {}),
      units: finalUnitsApplied,
      unitTier: unitTierLabel(finalUnitsApplied),
    };
    changes.push(`STEAM-C ML: ${unitsPreKeep}u → ${finalUnitsApplied}u (kept rung, ladder size)`);
  }

  // Moneyline confirmation — after every other size step, from
  // ML_CONFIRM_FROM (mlConfirm.js). A moneyline that is not CONFIRMED by
  // the trusted lead or the skilled wallets, and that the ladder staked
  // under 3.5u before the skill rule and the wallet count, is 0. The NBA
  // is left. It never
  // opens a side or adds a unit. Manual stake and an operator kill stay.
  // The T-15 freeze already returned. The lock stage, the path stamps,
  // and the board score's read of this card stay as computed, so nothing
  // else on the board moves: the card is a 0u record that keeps grading.
  // Always evaluated so the stamp is current.
  let mlConfirmPolicy = null;
  if (mkt === 'ML') {
    mlConfirmPolicy = applyMlConfirm({
      units: finalUnitsApplied,
      ladderUnits: mlCountApplied
        ? mlLadderUnits
        : (mlSkillApplied ? mlSkillPolicy.unitsPre : finalUnitsApplied),
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
  }
  if (mlConfirmMuted(mlConfirmPolicy)) {
    finalUnitsApplied = 0;
    patch.finalUnits = 0;
    patch.v8_agsUnitsApplied = 0;
    patch.v8_agsV12UnitsApplied = 0;
    patch.mutedBy = ML_CONFIRM_MUTED_BY;
    if (sd.v8_rescuedBy != null || typeof patch.v8_rescuedBy === 'string') {
      patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    }
    const confirmReason = `${ML_CONFIRM_REASON}:${mlConfirmPolicy.reason}`;
    patch.health = {
      ...(patch.health || {}),
      status: 'MUTED',
      reasons: [
        confirmReason,
        ...((patch.health?.reasons || []).filter((r) => r !== confirmReason)),
      ],
    };
    patch.peak = {
      ...(sd.peak || {}),
      ...(patch.peak || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
    patch.lock = {
      ...(sd.lock || {}),
      ...(patch.lock || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
  }
  // Moneyline confirmation stamp: the counts on every moneyline side from
  // the first live date. A change line is logged when the rule took the
  // stake, or the action, the reason, or the tier moved.
  if (mlConfirmPolicy && mlConfirmPolicy.action !== 'EXEMPT') {
    Object.assign(patch, mlConfirmStamp(mlConfirmPolicy));
    const confirmTxt = `${mlConfirmPolicy.tier}`
      + ` trusted ${mlConfirmPolicy.trustedFor.length}-${mlConfirmPolicy.trustedAgainst.length}`
      + ` skilled ${mlConfirmPolicy.skillFor.length}-${mlConfirmPolicy.skillAgainst.length}`;
    if (mlConfirmMuted(mlConfirmPolicy)) {
      if (sd.v8_mlConfirmAction !== 'CANCEL' || Number(sd.finalUnits) > 0) {
        changes.push(`ML-CONFIRM: ${confirmTxt} ${mlConfirmPolicy.unitsPre}u → 0u muted (${ML_CONFIRM_MUTED_BY})`);
      }
    } else if ((sd.v8_mlConfirmAction ?? null) !== mlConfirmPolicy.action
        || (sd.v8_mlConfirmReason ?? null) !== mlConfirmPolicy.reason
        || (sd.v8_mlConfirmTier ?? null) !== mlConfirmPolicy.tier) {
      changes.push(
        `ML-CONFIRM: ${sd.v8_mlConfirmAction ?? '∅'}/${sd.v8_mlConfirmReason ?? '∅'} → ${mlConfirmPolicy.action}/${mlConfirmPolicy.reason} ${confirmTxt}`
        + `${mlConfirmPolicy.shadow ? ` (stamp only: ${mlConfirmPolicy.unitsPre}u would be 0u)` : ' (stamp)'}`,
      );
    }
  } else if (sd.v8_mlConfirmAction != null) {
    for (const field of ML_CONFIRM_STAMP_FIELDS) patch[field] = admin.firestore.FieldValue.delete();
  }

  // Moneyline agreement press — after the confirmation, from
  // ML_AGREE_FROM (mlAgree.js). Three reads of whether sharp money agreed
  // with the side after our trusted wallets got on it: the fair-book tape
  // in the 30 minutes after their entry, a trusted wallet arriving in the
  // last hour, and the tape over the 3 hours into the freeze. A staked
  // moneyline with two or more trusted wallets on the side (the count
  // stamped as v8_trustedListFor) and a score of +2 or more gets 1u
  // more, to at most 5u, under the dog cap. It does not open a side,
  // rescue a 0, or lower a stake. NBA, NHL, CBB, CFB, and NFL. Manual
  // stake and an operator kill stay. The T-15 freeze already returned.
  // Always evaluated so the stamp is current: a press the reads no
  // longer back falls away on the next scan, and the lock follows the
  // bet.
  let mlAgreePolicy = null;
  if (mkt === 'ML') {
    const tapeAgree = pinnTapeFromMeta(gameMeta, pick, mkt, side, sd);
    mlAgreePolicy = applyMlAgree({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      odds: stakeOdds,
      pinnGame: tapeAgree.pinnGame,
      commenceMs: ct ?? tapeAgree.commenceMs,
      nowMs: now,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
  }
  const mlAgreeApplied = mlAgreePressed(mlAgreePolicy);
  if (mlAgreeApplied) {
    finalUnitsApplied = mlAgreePolicy.units;
    patch.finalUnits = finalUnitsApplied;
    patch.v8_agsUnitsApplied = finalUnitsApplied;
    patch.v8_agsV12UnitsApplied = finalUnitsApplied;
  }
  // Moneyline agreement stamp: the three reads on every five-sport
  // moneyline side from the first live date. A change line is logged when
  // the rule moved the stake, or the action, the reason, the tier, or one
  // of the three reads moved.
  if (mlAgreePolicy && mlAgreePolicy.action !== 'EXEMPT') {
    Object.assign(patch, mlAgreeStamp(mlAgreePolicy));
    const agreeTxt = `score ${mlAgreePolicy.score}`
      + ` (entry ${mlAgreePolicy.entry}, late ${mlAgreePolicy.late}, line ${mlAgreePolicy.line})`
      + ` ${mlAgreePolicy.count} trusted for`;
    if (mlAgreeApplied) {
      if (sd.v8_mlAgreeAction !== 'PRESS'
          || Number(sd.v8_mlAgreeUnits) !== mlAgreePolicy.units
          || Number(sd.v8_unitsPreMlAgree) !== mlAgreePolicy.unitsPre) {
        changes.push(`ML-AGREE: ${agreeTxt} ${mlAgreePolicy.unitsPre}u → ${mlAgreePolicy.units}u`);
      }
    } else if (mlAgreeStampMoved(sd, mlAgreePolicy)) {
      changes.push(
        `ML-AGREE: ${sd.v8_mlAgreeAction ?? '∅'}/${sd.v8_mlAgreeReason ?? '∅'} → ${mlAgreePolicy.action}/${mlAgreePolicy.reason} ${agreeTxt}`
        + `${mlAgreePolicy.shadow ? ` (stamp only: ${mlAgreePolicy.unitsPre}u would be ${mlAgreePolicy.unitsRule}u)` : ' (stamp)'}`,
      );
    }
  } else if (sd.v8_mlAgreeAction != null) {
    for (const field of ML_AGREE_STAMP_FIELDS) patch[field] = admin.firestore.FieldValue.delete();
  }

  // Moneyline star sort — after the agreement press, from ML_STAR_FROM
  // (mlStar.js). It sorts the moneylines with at most one trusted wallet
  // on the side by that wallet's level in the sport: its graded
  // moneyline results there against the prices it paid, in luck swings,
  // on 30 or more bets.
  //   A card on the board at 0u with a star on the side (level 2 or
  //   more, trusted or not) and no star against is 3u under the dog cap,
  //   at -425 through +200, when nothing is staked against it: not the
  //   other side of the moneyline and not the spread on the other team.
  //   A staked card whose one trusted wallet is a star, with no star
  //   against, gets 1u more, to at most 3u, under the dog cap.
  //   A staked card with two or more trusted wallets and a star on the
  //   side gets 1u more, to at most 5u, under the dog cap, on top of the
  //   agreement press.
  //   A staked card whose one trusted wallet is below its own prices in
  //   the sport is 0 and keeps grading.
  // It comes after them because the rescue acts on what the steps above
  // took to 0: the V12+ disable, the v13 mute, the board score, the confirmation.
  // It does not open a side the board does not show: the lock stage
  // stays as computed, and a SHADOW or superseded side is not rescued.
  // Manual stake and an operator kill stay. The T-15 freeze already
  // returned. Always evaluated so the stamp is current: a rescue or a
  // boost the positions no longer back falls away on the next scan, and
  // the lock follows the bet.
  // From 2027-01-01 those four moves record only (ML_STAR_STAKES off) and
  // one narrower move is live: the star + net rescue. A card at 0 the
  // ladder left at 0, with a star on the side, none against, and the
  // trusted wallets net for it by 1 or more (no sport filter), is 2u
  // under the dog cap, in NHL, NBA, NFL, CFB, and CS2, with the same
  // board, pick-against, and new-card guards. The consensus tier below
  // leaves a card it opened at that size.
  // From 2027-01-02 the same rescue reopens, at the same 2u, a card the
  // ladder staked and the board score muted, under the same star and net
  // test. The board score mutes it again on the next scan and this step
  // reopens it after, for as long as the read holds.
  let mlStarPolicy = null;
  if (mkt === 'ML') {
    const sideOffBoard = patch.superseded === true
      || (sd.superseded === true && patch.superseded !== false);
    mlStarPolicy = applyMlStar({
      units: finalUnitsApplied,
      // The ladder's own stake: the star + net rescue opens a card the ladder left at 0...
      ladderUnits: v13MlPolicy?.action === 'STAKE' ? (Number(v13MlPolicy.units) || 0) : 0,
      // ...and, from ML_STAR_NET_REOPEN_FROM, a ladder stake the board
      // score muted this scan, when the board is the only step in its
      // way: not one the confirmation would have cancelled at a stake.
      boardCut: boardMuted && !mlConfirmWouldCancel(mlConfirmPolicy),
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      odds: stakeOdds,
      opponentUnits: mlStarOpponentUnits(pick.sport, pick.gameKey, side, pick.sides),
      shipping: appliedLockStage === 'LOCKED' && !sideOffBoard,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
  }
  const mlStarRescue = mlStarRescued(mlStarPolicy);
  const mlStarBoost = mlStarBoosted(mlStarPolicy);
  const mlStarCancel = mlStarCancelled(mlStarPolicy);
  if (mlStarRescue || mlStarBoost) {
    finalUnitsApplied = mlStarPolicy.units;
    patch.finalUnits = finalUnitsApplied;
    patch.v8_agsUnitsApplied = finalUnitsApplied;
    patch.v8_agsV12UnitsApplied = finalUnitsApplied;
  }
  if (mlStarRescue) {
    // The card is a play again: the mute marker of the step that took it
    // to 0 comes off, the health reads ACTIVE, and it shows as every
    // other staked moneyline does.
    appliedStatus = 'ACTIVE';
    hcStakeTier = ML_STAR_STAKE_TIER;
    patch.v8_hcStakeTier = ML_STAR_STAKE_TIER;
    patch.mutedBy = admin.firestore.FieldValue.delete();
    patch.v8_rescuedBy = ML_STAR_RESCUED_BY;
    const starReason = `${ML_STAR_REASON}:rescue`;
    patch.health = {
      ...(patch.health || {}),
      status: 'ACTIVE',
      reasons: [
        starReason,
        ...((patch.health?.reasons || []).filter((r) => r !== starReason
          && r !== V12PLUS_ML_DISABLED_REASON
          && !String(r).startsWith(`${ML_CONFIRM_REASON}:`))),
      ],
    };
    if (patch[V12PLUS_ML_STAKE_DISABLED_FIELD] === true || sd[V12PLUS_ML_STAKE_DISABLED_FIELD] === true) {
      patch[V12PLUS_ML_STAKE_DISABLED_FIELD] = admin.firestore.FieldValue.delete();
      patch[V12PLUS_ML_STAKE_DISABLED_REASON_FIELD] = admin.firestore.FieldValue.delete();
      patch[V12PLUS_ML_UNITS_PRE_FIELD] = admin.firestore.FieldValue.delete();
    }
  } else if (mlStarCancel) {
    finalUnitsApplied = 0;
    patch.finalUnits = 0;
    patch.v8_agsUnitsApplied = 0;
    patch.v8_agsV12UnitsApplied = 0;
    patch.mutedBy = ML_STAR_MUTED_BY;
    if (sd.v8_rescuedBy != null || typeof patch.v8_rescuedBy === 'string') {
      patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    }
    const starReason = `${ML_STAR_REASON}:${mlStarPolicy.reason}`;
    patch.health = {
      ...(patch.health || {}),
      status: 'MUTED',
      reasons: [
        starReason,
        ...((patch.health?.reasons || []).filter((r) => r !== starReason)),
      ],
    };
    patch.peak = {
      ...(sd.peak || {}),
      ...(patch.peak || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
    patch.lock = {
      ...(sd.lock || {}),
      ...(patch.lock || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
  }
  if (!mlStarRescue && sd.v8_rescuedBy === ML_STAR_RESCUED_BY && typeof patch.v8_rescuedBy !== 'string') {
    // A rescue from an earlier scan that no longer holds: its marker goes.
    patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
  }
  if (!mlStarCancel && (sd.mutedBy === ML_STAR_MUTED_BY || sd.mutedBy === ML_STAR_HOLD_MUTED_BY)
      && typeof patch.mutedBy !== 'string') {
    // The same for a cancel, or a rescue held at the write, from an earlier scan.
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  // Moneyline star stamp: the class and the levels on every moneyline
  // side from the first live date. A change line is logged when the rule
  // moved the stake, or the action, the reason, or the class moved.
  if (mlStarPolicy && mlStarPolicy.action !== 'EXEMPT') {
    Object.assign(patch, mlStarStamp(mlStarPolicy));
    const starTxt = `${mlStarPolicy.cls ?? 'no class'}`
      + ` trusted ${mlStarPolicy.trusted}`
      + ` stars ${mlStarPolicy.for.length}-${mlStarPolicy.against.length}`
      + ` (best ${mlStarPolicy.best ?? '∅'}, lone ${mlStarPolicy.lone ?? '∅'})`;
    if (mlStarPolicy.applied) {
      if (sd.v8_mlStarAction !== mlStarPolicy.action
          || Number(sd.v8_mlStarUnits) !== mlStarPolicy.units
          || Number(sd.v8_unitsPreMlStar) !== mlStarPolicy.unitsPre) {
        changes.push(`ML-STAR: ${mlStarPolicy.action} ${starTxt} ${mlStarPolicy.unitsPre}u → ${mlStarPolicy.units}u`);
      }
    } else if (mlStarStampMoved(sd, mlStarPolicy)) {
      changes.push(
        `ML-STAR: ${sd.v8_mlStarAction ?? '∅'}/${sd.v8_mlStarReason ?? '∅'} → ${mlStarPolicy.action}/${mlStarPolicy.reason} ${starTxt}`
        + `${mlStarPolicy.shadow ? ` (stamp only: ${mlStarPolicy.unitsPre}u would be ${mlStarPolicy.unitsRule}u)` : ' (stamp)'}`,
      );
    }
  } else if (sd.v8_mlStarAction != null) {
    for (const field of ML_STAR_STAMP_FIELDS) patch[field] = admin.firestore.FieldValue.delete();
  }

  // Moneyline pile sort — after the star sort, from ML_SORT_FROM
  // (mlSort.js). It reads the stake the star sort leaves. The pile is a
  // moneyline at 1u through 3u with at most one trusted wallet on the
  // side that is not a heavy favorite (-201 or heavier).
  //   A star on the side that is not the one trusted wallet, and no star
  //   against: 1u more, to at most 4u, under the dog cap. A star rescue
  //   at 3u is one of these.
  //   No star on the side, and the stake is exactly 1u or the sport is
  //   CS2: 0, and the card keeps grading.
  // Everything else is left. Manual stake and an operator kill stay. The
  // T-15 freeze already returned. Always evaluated so the stamp is
  // current: a boost or a cancel the positions no longer back falls away
  // on the next scan, and the lock follows the bet.
  let mlSortPolicy = null;
  if (mkt === 'ML') {
    mlSortPolicy = applyMlSort({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      odds: stakeOdds,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
  }
  const mlSortBoost = mlSortBoosted(mlSortPolicy);
  const mlSortCancel = mlSortCancelled(mlSortPolicy);
  if (mlSortBoost) {
    finalUnitsApplied = mlSortPolicy.units;
    patch.finalUnits = finalUnitsApplied;
    patch.v8_agsUnitsApplied = finalUnitsApplied;
    patch.v8_agsV12UnitsApplied = finalUnitsApplied;
  } else if (mlSortCancel) {
    finalUnitsApplied = 0;
    patch.finalUnits = 0;
    patch.v8_agsUnitsApplied = 0;
    patch.v8_agsV12UnitsApplied = 0;
    patch.mutedBy = ML_SORT_MUTED_BY;
    if (sd.v8_rescuedBy != null || typeof patch.v8_rescuedBy === 'string') {
      patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    }
    const sortReason = `${ML_SORT_REASON}:${mlSortPolicy.reason}`;
    patch.health = {
      ...(patch.health || {}),
      status: 'MUTED',
      reasons: [
        sortReason,
        ...((patch.health?.reasons || []).filter((r) => r !== sortReason)),
      ],
    };
    patch.peak = {
      ...(sd.peak || {}),
      ...(patch.peak || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
    patch.lock = {
      ...(sd.lock || {}),
      ...(patch.lock || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
  }
  if (!mlSortCancel && sd.mutedBy === ML_SORT_MUTED_BY && typeof patch.mutedBy !== 'string') {
    // A cancel from an earlier scan that no longer holds: its marker goes.
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  // Moneyline pile sort stamp: the group and what the rule did on every
  // moneyline side from the first live date. A change line is logged when
  // the rule moved the stake, or the action, the reason, or the group moved.
  if (mlSortPolicy && mlSortPolicy.action !== 'EXEMPT') {
    Object.assign(patch, mlSortStamp(mlSortPolicy));
    const sortTxt = `${mlSortPolicy.group ?? 'no group'}`
      + ` trusted ${mlSortPolicy.trusted}`
      + ` stars ${mlSortPolicy.stars.length}-${mlSortPolicy.against.length}`
      + ` (second-wallet ${mlSortPolicy.second.length})`;
    if (mlSortPolicy.applied) {
      if (sd.v8_mlSortAction !== mlSortPolicy.action
          || Number(sd.v8_mlSortUnits) !== mlSortPolicy.units
          || Number(sd.v8_unitsPreMlSort) !== mlSortPolicy.unitsPre) {
        changes.push(`ML-SORT: ${mlSortPolicy.action}/${mlSortPolicy.reason} ${sortTxt} ${mlSortPolicy.unitsPre}u → ${mlSortPolicy.units}u`);
      }
    } else if (mlSortStampMoved(sd, mlSortPolicy)) {
      changes.push(
        `ML-SORT: ${sd.v8_mlSortAction ?? '∅'}/${sd.v8_mlSortReason ?? '∅'} → ${mlSortPolicy.action}/${mlSortPolicy.reason} ${sortTxt}`
        + `${mlSortPolicy.shadow ? ` (stamp only: ${mlSortPolicy.unitsPre}u would be ${mlSortPolicy.unitsRule}u)` : ' (stamp)'}`,
      );
    }
  } else if (sd.v8_mlSortAction != null) {
    for (const field of ML_SORT_STAMP_FIELDS) patch[field] = admin.firestore.FieldValue.delete();
  }

  // Moneyline consensus tier — last on every moneyline, from
  // ML_CONSENSUS_FROM (mlConsensus.js). It reads the stake the pile sort
  // leaves and the trusted wallets on each side of the live moneyline
  // positions with no sport filter: every wallet trusted on this
  // morning's moneyline list counts, whatever it has bet in the sport.
  // NHL, NBA, NFL, CFB, and CS2. 4u and up has two doors: the ladder
  // sized the card there itself, or the net is +4 or more.
  //   UP    +4 or more net, on a staked card: at least 4u under the dog
  //         cap.
  //   HOLD  Under +4 net, at 4u or more, and the ladder itself staked
  //         the side under 4u (the board score, the wallet count, the
  //         agreement press, the star sort, or the pile sort lifted it):
  //         3u.
  //   Everything else is left, a ladder-sized 4u or 5u card included.
  // It does not open a side, rescue a 0, or take a stake to 0. Manual
  // stake and an operator kill stay. The T-15 freeze already returned.
  // Always evaluated so the stamp is current: a move the positions no
  // longer back falls away on the next scan, and the lock follows the
  // bet.
  let mlConsensusPolicy = null;
  if (mkt === 'ML') {
    mlConsensusPolicy = applyMlConsensus({
      units: finalUnitsApplied,
      // The ladder's own stake, the number the card carries as v8_v13MlUnits.
      ladderUnits: v13MlPolicy?.action === 'STAKE' ? (Number(v13MlPolicy.units) || 0) : 0,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      positions: group,
      odds: stakeOdds,
      manual: skipManualFlinch,
      killed: operatorKilled,
      // A card the star + net rescue opened this scan stays at its size.
      rescued: mlStarRescue,
    });
  }
  const mlConsensusApplied = mlConsensusMoved(mlConsensusPolicy);
  if (mlConsensusApplied) {
    finalUnitsApplied = mlConsensusPolicy.units;
    patch.finalUnits = finalUnitsApplied;
    patch.v8_agsUnitsApplied = finalUnitsApplied;
    patch.v8_agsV12UnitsApplied = finalUnitsApplied;
  }
  // Moneyline consensus stamp: the count and what the rule did on every
  // moneyline side from the first live date. A change line is logged when
  // the rule moved the stake, or the action, the reason, or the count moved.
  if (mlConsensusPolicy && mlConsensusPolicy.action !== 'EXEMPT') {
    Object.assign(patch, mlConsensusStamp(mlConsensusPolicy));
    const consensusTxt = `trusted ${mlConsensusPolicy.for.length}-${mlConsensusPolicy.against.length}`
      + ` (net ${mlConsensusPolicy.margin >= 0 ? '+' : ''}${mlConsensusPolicy.margin})`;
    if (mlConsensusApplied) {
      if (sd.v8_mlConsensusAction !== mlConsensusPolicy.action
          || Number(sd.v8_mlConsensusUnits) !== mlConsensusPolicy.units
          || Number(sd.v8_unitsPreMlConsensus) !== mlConsensusPolicy.unitsPre) {
        changes.push(`ML-CONSENSUS: ${mlConsensusPolicy.action}/${mlConsensusPolicy.reason} ${consensusTxt} ${mlConsensusPolicy.unitsPre}u → ${mlConsensusPolicy.units}u`);
      }
    } else if (mlConsensusStampMoved(sd, mlConsensusPolicy)) {
      changes.push(
        `ML-CONSENSUS: ${sd.v8_mlConsensusAction ?? '∅'}/${sd.v8_mlConsensusReason ?? '∅'} → ${mlConsensusPolicy.action}/${mlConsensusPolicy.reason} ${consensusTxt}`
        + `${mlConsensusPolicy.shadow ? ` (stamp only: ${mlConsensusPolicy.unitsPre}u would be ${mlConsensusPolicy.unitsRule}u)` : ' (stamp)'}`,
      );
    }
  } else if (sd.v8_mlConsensusAction != null) {
    for (const field of ML_CONSENSUS_STAMP_FIELDS) patch[field] = admin.firestore.FieldValue.delete();
  }

  // Spread and total star sort — last on every spread and total, from
  // ST_SORT_FROM (stSort.js). It reads the stake the steps before leave
  // and the moneyline star levels of the wallets holding this market.
  //   A star on the side and none against, on a staked card: 1u more, to
  //   at most 4u, under the dog cap. A spread and the moneyline on the
  //   same team stay at or under the 6u team cap.
  //   No star on the side, and the stake did not come from the trusted
  //   list path (today: a board score rescue): 0, and the card keeps
  //   grading.
  // Everything else is left. A star never opens a card at 0. Manual stake
  // and an operator kill stay. The T-15 freeze already returned. Always
  // evaluated so the stamp is current: a boost or a cancel the positions
  // no longer back falls away on the next scan, and the lock follows the
  // bet.
  let stSortPolicy = null;
  if (mkt === 'SPREAD' || mkt === 'TOTAL') {
    stSortPolicy = applyStSort({
      units: finalUnitsApplied,
      pickDate,
      sport: pick.sport,
      market: mkt,
      side,
      // A total reads every line a wallet holds on the full game, as its path does.
      positions: mkt === 'TOTAL' ? totalLadderPositions(pick.sport, pick.gameKey, group) : group,
      odds: stakeOdds,
      tier: hcStakeTier,
      listStaked: trustedSpreadPolicy?.action === 'STAKE' || trustedTotalPolicy?.action === 'STAKE',
      sisterUnits: mkt === 'SPREAD' ? boardScanCard(pick.sport, pick.gameKey, 'ML', side)?.units ?? null : null,
      manual: skipManualFlinch,
      killed: operatorKilled,
    });
  }
  const stSortBoost = stSortBoosted(stSortPolicy);
  const stSortCancel = stSortCancelled(stSortPolicy);
  if (stSortBoost) {
    finalUnitsApplied = stSortPolicy.units;
    patch.finalUnits = finalUnitsApplied;
    patch.v8_agsUnitsApplied = finalUnitsApplied;
    patch.v8_agsV12UnitsApplied = finalUnitsApplied;
  } else if (stSortCancel) {
    finalUnitsApplied = 0;
    patch.finalUnits = 0;
    patch.v8_agsUnitsApplied = 0;
    patch.v8_agsV12UnitsApplied = 0;
    patch.mutedBy = ST_SORT_MUTED_BY;
    if (sd.v8_rescuedBy != null || typeof patch.v8_rescuedBy === 'string') {
      patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
    }
    const stReason = `${ST_SORT_REASON}:${stSortPolicy.reason}`;
    patch.health = {
      ...(patch.health || {}),
      status: 'MUTED',
      reasons: [
        stReason,
        ...((patch.health?.reasons || []).filter((r) => r !== stReason)),
      ],
    };
    patch.peak = {
      ...(sd.peak || {}),
      ...(patch.peak || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
    patch.lock = {
      ...(sd.lock || {}),
      ...(patch.lock || {}),
      units: 0,
      unitTier: unitTierLabel(0),
    };
  }
  if (!stSortCancel && sd.mutedBy === ST_SORT_MUTED_BY && typeof patch.mutedBy !== 'string') {
    // A cancel from an earlier scan that no longer holds: its marker goes.
    patch.mutedBy = admin.firestore.FieldValue.delete();
  }
  // Spread and total star sort stamp: the group and what the rule did on
  // every spread and total side from the first live date. A change line
  // is logged when the rule moved the stake, or the action, the reason,
  // or the group moved.
  if (stSortPolicy && stSortPolicy.action !== 'EXEMPT') {
    Object.assign(patch, stSortStamp(stSortPolicy));
    const stTxt = `${stSortPolicy.group ?? 'no group'}`
      + ` stars ${stSortPolicy.stars.length}-${stSortPolicy.against.length}`
      + ` ${stSortPolicy.listPath ? 'list path' : `tier ${hcStakeTier ?? '∅'}`}`;
    if (stSortPolicy.applied) {
      if (sd.v8_stSortAction !== stSortPolicy.action
          || Number(sd.v8_stSortUnits) !== stSortPolicy.units
          || Number(sd.v8_unitsPreStSort) !== stSortPolicy.unitsPre) {
        changes.push(`ST-SORT: ${stSortPolicy.action}/${stSortPolicy.reason} ${stTxt} ${stSortPolicy.unitsPre}u → ${stSortPolicy.units}u`);
      }
    } else if (stSortStampMoved(sd, stSortPolicy)) {
      changes.push(
        `ST-SORT: ${sd.v8_stSortAction ?? '∅'}/${sd.v8_stSortReason ?? '∅'} → ${stSortPolicy.action}/${stSortPolicy.reason} ${stTxt}`
        + `${stSortPolicy.shadow ? ` (stamp only: ${stSortPolicy.unitsPre}u would be ${stSortPolicy.unitsRule}u)` : ' (stamp)'}`,
      );
    }
  } else if (sd.v8_stSortAction != null) {
    for (const field of ST_SORT_STAMP_FIELDS) patch[field] = admin.firestore.FieldValue.delete();
  }

  // The bet size is finalUnits. A v13 or trusted spread stake or mute
  // rewrites the lock and peak units to that number so the review snapshot
  // matches the bet.
  // Odds and the line stay. Manual stake and an operator kill stay.
  if (!skipManualFlinch && !operatorKilled
      && (v13MlPolicy?.action === 'STAKE' || v13MlPolicy?.action === 'MUTE'
        || trustedSpreadPolicy?.action === 'STAKE' || trustedSpreadPolicy?.action === 'MUTE'
        || trustedTotalPolicy?.action === 'STAKE' || trustedTotalPolicy?.action === 'MUTE'
        || boardPolicy?.applied === true
        || mlSkillApplied
        || mlCountApplied
        // A moneyline the skill rule or the wallet count sized on an
        // earlier scan and no longer does: the lock follows the bet.
        || sd.v8_mlSkillAction === 'ADD' || sd.v8_mlSkillAction === 'CAP'
        || sd.v8_mlWalletCountAction === 'FLOOR' || sd.v8_mlWalletCountAction === 'CAP'
        || earlyMuted
        // A moneyline the confirmation cancelled on an earlier scan and
        // no longer does: the lock follows the bet back up.
        || sd.v8_mlConfirmAction === 'CANCEL'
        // A moneyline the agreement press raised, or raised on an earlier
        // scan and no longer does: the lock follows the bet.
        || mlAgreeApplied
        || sd.v8_mlAgreeAction === 'PRESS'
        // A moneyline the star sort rescued, raised, or cancelled, or
        // did on an earlier scan and no longer does: the lock follows
        // the bet.
        || mlStarRescue || mlStarBoost || mlStarCancel
        || sd.v8_mlStarAction === 'RESCUE' || sd.v8_mlStarAction === 'BOOST'
        || sd.v8_mlStarAction === 'CANCEL'
        // The same for the pile sort's boost and cancel.
        || mlSortBoost || mlSortCancel
        || sd.v8_mlSortAction === 'BOOST' || sd.v8_mlSortAction === 'CANCEL'
        // The same for the consensus tier's move up and hold.
        || mlConsensusApplied
        || sd.v8_mlConsensusAction === 'UP' || sd.v8_mlConsensusAction === 'HOLD'
        // The same for the spread and total star sort.
        || stSortBoost || stSortCancel
        || sd.v8_stSortAction === 'BOOST' || sd.v8_stSortAction === 'CANCEL')) {
    const lockNow = Number(patch.lock?.units ?? sd.lock?.units);
    const peakNow = Number(patch.peak?.units ?? sd.peak?.units);
    if (lockNow !== finalUnitsApplied || peakNow !== finalUnitsApplied) {
      const tier = unitTierLabel(finalUnitsApplied);
      patch.peak = {
        ...(sd.peak || {}),
        ...(patch.peak || {}),
        units: finalUnitsApplied,
        unitTier: tier,
      };
      patch.lock = {
        ...(sd.lock || {}),
        ...(patch.lock || {}),
        units: finalUnitsApplied,
        unitTier: tier,
      };
      changes.push(`lock units: ${Number.isFinite(lockNow) ? lockNow : '∅'} → ${finalUnitsApplied} (matches the bet)`);
    }
  }

  wroteAnything = changes.length > 0 || stampedStatus !== appliedStatus;

  // Persist the refreshed live snapshot so peak.v8Scoring no longer carries
  // the stale create-time wallet set. This hardens the cron-only fallback:
  // on a future empty-group cycle we fall back to the LAST GOOD live snapshot
  // instead of the original (often single-wallet) create-time freeze.
  //
  // Refresh whenever the live bag differs from the stamped peak — not only
  // when units/status change. A no-change FOOLS cycle used to leave
  // peak.walletDetails frozen without a later-arriving Action CONFIRMED
  // Tier A (phi_laa …4417bc), so Map/Vault/audit read a dead bag.
  if (liveWd && liveWd.length > 0) {
    const liveSig = liveWd
      .map((w) => `${String(w.wallet || '').toLowerCase()}|${w.side}|${Math.round(Number(w.invested) || 0)}`)
      .sort()
      .join(';');
    const stamped = frozenWd || [];
    const stampedSig = stamped
      .map((w) => `${String(w.wallet || '').toLowerCase()}|${w.side}|${Math.round(Number(w.invested) || 0)}`)
      .sort()
      .join(';');
    if (liveSig !== stampedSig) {
      patch.peak = {
        ...(patch.peak || {}),
        v8Scoring: { walletDetails: liveWd, consensusSide: side },
        updatedAt: now,
      };
      if (!wroteAnything) {
        wroteAnything = true;
        changes.push('peak.v8Scoring.walletDetails: live bag refresh');
      }
    } else if (wroteAnything) {
      // Units/status already changing — keep bag in lock-step with this write.
      patch.peak = {
        ...(patch.peak || {}),
        v8Scoring: { walletDetails: liveWd, consensusSide: side },
        updatedAt: now,
      };
    }
  }

  return {
    skipped: false,
    wrote: wroteAnything,
    patch,
    changes,
    live,
    // Whitelist census — what the staking paths actually saw this cycle.
    // Printed for EVERY evaluated side (even no-change cycles) so cron logs
    // are a complete audit trail of position visibility. `wdSource` exposes
    // whether the score ran on live positions or the create-time freeze —
    // 'frozen' on a game with known live money means positions are being
    // lost upstream (scan gap / stale prune / mis-graded doc).
    census: {
      wdCount: Array.isArray(wd) ? wd.length : 0,
      wdSource: (liveWd && liveWd.length > 0) ? 'live' : (frozenWd && frozenWd.length > 0 ? 'frozen' : 'none'),
      forW: live.forW,
      agW: live.agW,
      hcMargin: live.hcMargin,
      rank: rankSlice,
      rankRescued,
      sharp: sharpCensus,
      sharpRescued,
      sharpEdgeNetBucket,
      topEdgeNetMuted,
      edgeNetBucket,
      confirmedUnopp: confirmedUnoppSlice,
      confirmedUnoppRescued,
      pathD: pathDSlice,
      pathDRescued,
      winnerAlign: winnerAlign ? {
        edge: winnerAlign.edge,
        forN: winnerAlign.forN,
        agN: winnerAlign.agN,
        hasBoth: winnerAlign.hasBoth,
        topUnopp: winnerAlign.topUnopp,
        eliteUnopp: winnerAlign.eliteUnopp,
        topVsTop: winnerAlign.topVsTop,
        action: winnerAlignAction,
        edgeStakeLive,
        tapeSizingLive,
      } : null,
      tape: {
        score: tapeLive,
        net: netLive.netMeanPrior,
        action: tapePolicy?.action ?? null,
      },
      qConv: {
        value: qConvLive,
        thr: qConvMuteThr,
        action: qConvPolicy?.action ?? null,
      },
      foolsGold: {
        bestForTier: bestForLive.tier,
        nForProven: bestForLive.nForProven,
        action: foolsGoldPolicy?.action ?? null,
      },
      winnerRescued,
      score: scoreV12Live,
      stakeTier: hcStakeTier,
      units: finalUnitsApplied,
    },
    expectedStatus: appliedStatus,
    expectedReason: appliedReason,
    expectedTier: liveTier,
    expectedUnits: liveUnits,
    stakeUnits: finalUnitsApplied,
    // The card as the board score left it, for the other cards of this
    // game sized later in the scan. A side superseded this scan is off
    // the board.
    board: (patch.superseded === true || (sd.superseded === true && patch.superseded !== false))
      ? { units: 0, unitsPre: 0, unitsRule: 0, rescue: false, manual: false, team: null }
      : {
        units: appliedLockStage === 'SHADOW' ? 0 : finalUnitsApplied,
        unitsPre: boardPolicy?.action === 'EXEMPT' ? finalUnitsApplied : (boardPolicy?.unitsPre ?? finalUnitsApplied),
        // A stake the early move or the spread and total star sort took to
        // 0 does not hold the other team's card off the board.
        unitsRule: earlyMuted || stSortCancel
          ? 0
          : boardPolicy?.action === 'EXEMPT' ? finalUnitsApplied : (boardPolicy?.unitsRule ?? finalUnitsApplied),
        rescue: !earlyMuted && !stSortCancel && boardPolicy?.rescue === true,
        manual: skipManualFlinch,
        team: boardPolicy?.read?.teamScore ?? null,
      },
    expectedLockStage: appliedLockStage,
    lockStageReason,
    agsuDemoted: stampedLockStage === 'LOCKED' && appliedLockStage === 'SHADOW',
    agsuPromoted: stampedLockStage === 'SHADOW' && appliedLockStage === 'LOCKED',
  };
}

async function main() {
  const db = initFirebase();
  const now = Date.now();
  console.log(`\n=== syncPickStateAuthoritative — ${TARGET_DATE} ===`);
  console.log(`Mode: ${DRY_RUN ? 'DRY RUN (no writes)' : 'WRITE'}${FORCE ? ' · FORCE (bypass T-15)' : ''}`);
  console.log(`V12PLUS_ML_DISABLED: ${isV12plusMlDisabled() ? 'ON (non-V13 ML → 0u muted; V13 STAKE/MUTE kept)' : 'OFF'}`);
  console.log(`now=${new Date(now).toISOString()}\n`);

  // Load wallet profiles — prefer committed data/wallet-profiles.json (same
  // artefact grade→export writes). Falls back to Firestore if stale/missing
  // or if walletProfilesMeta says Firestore is newer (failed git push).
  const { map: walletProfiles, source: profilesSource } = await loadWalletProfilesMap(db);
  console.log(`Loaded ${walletProfiles.size} sharpWalletProfiles (source=${profilesSource})`);
  FLAT_DOLLAR_Q_BY_SPORT = buildFlatDollarQBySport(walletProfiles);
  {
    const q1n = [...FLAT_DOLLAR_Q_BY_SPORT.entries()]
      .map(([sp, m]) => `${sp}:${[...m.values()].filter((q) => q === 1).length}`)
      .join(' ');
    console.log(`flatDollar Q by sport (Q1 counts): ${q1n || '—'}`);
  }
  SPORT_CONFIRMED_N_BY_SPORT = buildSportConfirmedCounts(walletProfiles);
  {
    const unlockN = [...SPORT_CONFIRMED_N_BY_SPORT.entries()]
      .map(([sp, c]) => `${sp}:${c}`)
      .join(' ');
    console.log(
      `sport unlock Confirmed n (gate ${isSportUnlockGateLive(TARGET_DATE) ? 'LIVE' : 'off'} `
      + `from ${SPORT_UNLOCK_GATE_FROM}): ${unlockN || '—'}`,
    );
  }
  const sportWinnerBoards = buildSportWinnerBoards(walletProfiles, TARGET_DATE);
  console.log(
    `Sport winner boards: ${sportWinnerBoards.size} sports (Top-${WINNER_ALIGN_TOP_N} + elite≥${WINNER_ALIGN_ELITE_WR})`
    + ` · WR=${isEdgeSportWrBlendLive(TARGET_DATE) ? '70%B/30%A' : 'Source A'}`,
  );

  // Load AGS-U calibration + build the proven / HC-eligible predicates.
  // AGS-U v12 is the SOLE decision input — drives lock/mute/sizing for every
  // pick. v11 predicates + walletStatsFn are still built so the v11 score
  // can be computed in parallel for diagnostic stamping and the daily report.
  const agsCalibration = await loadAgsCalibration(db);
  const isProvenFn = buildIsProvenFn(walletProfiles);
  const isHcEligibleFn = buildIsHcEligibleFn(walletProfiles);
  const walletStatsFn = buildWalletStatsFn(walletProfiles); // v11 — drives dWinnerCtPreA
  const walletPriorStatsFn = buildWalletPriorStatsFn(walletProfiles); // v12 — drives quality formula
  console.log(`AGS-U calibration: source=${agsCalibration.source} sampleSize=${agsCalibration.sampleSize ?? '?'} computedAt=${agsCalibration.computedAt ?? '?'}`);
  if (agsCalibration.quintiles) {
    const q = agsCalibration.quintiles;
    console.log(`AGS-U v11 quintiles:   q20=${q.q20?.toFixed?.(2) ?? '?'}(MUTE) q60=${q.q60?.toFixed?.(2) ?? '?'}(LOCK) q80=${q.q80?.toFixed?.(2) ?? '?'}(PREMIUM) q90=${q.q90?.toFixed?.(2) ?? '?'}(ELITE)`);
  }
  const v12Q = agsCalibration.v12Quintiles || AGS_V12_FALLBACK_CALIBRATION.v12Quintiles;
  const v12Src = agsCalibration.v12Quintiles ? agsCalibration.source : 'fallback';
  console.log(`AGS-U v12 quintiles:   q20=${v12Q.q20.toFixed(3)}(WEAK→LEAN) q40=${v12Q.q40.toFixed(3)}(LEAN→LOCK) q60=${v12Q.q60.toFixed(3)}(LOCK→PREMIUM) q80=${v12Q.q80.toFixed(3)}(PREMIUM→ELITE)  source=${v12Src}  (positive-only; score≤0 → FADE/muted)`);

  // Causal CLV skill ledger — materialised by exportWalletProfiles after
  // gradeSharpActions (clvSkillLedger/current). Was a full GRADED collection
  // scan (~22k reads) on every sync cycle → July 2026 cost cliff. Grades only
  // land on the grade cron (~every 2h overnight), so a cached doc is correct
  // for causal as-of sizing (events with date < pickDate only).
  console.log(`Loading CLV skill ledger (${CLV_LEDGER_COLLECTION}/${CLV_LEDGER_DOC_ID})…`);
  let clvLedger = new Map();
  try {
    const ledgerDoc = await db.collection(CLV_LEDGER_COLLECTION).doc(CLV_LEDGER_DOC_ID).get();
    if (ledgerDoc.exists) {
      const data = ledgerDoc.data() || {};
      // Gzipped since 2026-11-29 (scripts/lib/clvLedgerStore.js); the
      // document written before that still reads as it did.
      const ledgerSource = unpackClvLedgerDoc(data);
      clvLedger = hydrateClvLedger(ledgerSource);
      if (ledgerSource?.unpackError) {
        console.warn(`[clv] stored ledger could not be opened (fail-open): ${ledgerSource.unpackError}`);
      }
      const updated = data.updatedAt?.toDate?.()?.toISOString?.() || data.generatedAt || '?';
      console.log(
        `CLV skill ledger: ${clvLedger.size} wallets · ${data.eventCount ?? '?'} events`
        + ` · cached (since ${data.since || CLV_HIST_FROM}) · updated ${updated}`
        + (isTapeSizingLive(TARGET_DATE)
          ? ` · TAPE sizing LIVE (mute<${TAPE_MUTE_BELOW} / boost≥${TAPE_BOOST_ABOVE} ×${TAPE_BOOST_MULT} / cap ${GLOBAL_UNIT_CAP}u) · EDGE stake FROZEN`
          : ` · CLV-top2 (cancel≤${CLV_TOP2_CANCEL_MAX} / boost≥${CLV_TOP2_BOOST_MIN} / cap ${GLOBAL_UNIT_CAP}u)`)
        + (isEdgeBandAbsLive(TARGET_DATE)
          ? ` · EDGE abs bands LIVE (<7≤${EDGE_BAND_ABS_LT7_CAP}u · 7–11→[${EDGE_BAND_ABS_MID_MIN_U},${EDGE_BAND_ABS_MID_MAX_U}] · ≥11→[${EDGE_BAND_ABS_HI_MIN_U},${EDGE_BAND_ABS_HI_MAX_U}])`
          : ''),
      );
    } else {
      console.warn(
        `[clv] ${CLV_LEDGER_COLLECTION}/${CLV_LEDGER_DOC_ID} missing — TAPE/netCLV fail-open until exportWalletProfiles --write-clv-ledger runs`,
      );
    }
  } catch (err) {
    console.warn(`[clv] failed to load cached ledger (fail-open): ${err.message}`);
  }

  // Moved-against edge. Graded Source B bets, rebuilt with wallet profiles.
  // A missing file leaves the edge missing, so a price that moved against
  // goes to 0. Flat and a shorten never read it.
  try {
    movedAgainstLedger = loadMovedAgainstLedger(join(__dirname, '../data/moved-against-ledger.json'));
    console.log(
      `Moved-against ledger: ${movedAgainstLedger.bets.size} wallets · ${movedAgainstLedger.betCount} bets`
      + ` · from ${MOVED_AGAINST_FROM} · mute when M<0 and edge < 3.5`
      + (movedAgainstLedger.generatedAt ? ` · ${movedAgainstLedger.generatedAt}` : ''),
    );
  } catch (err) {
    movedAgainstLedger = emptyMovedAgainstLedger();
    console.warn(`[moved-against] ledger failed to load (edge missing): ${err.message}`);
  }
  console.log(
    `Steam book: from ${STEAM_BOOK_FROM} · mute 0≤M<4.5 when press edge < 5 and no tier-5 lead`
    + ` · +1u / −1u when 4.5≤M<10 · 1.5× when M≥10`,
  );

  // Season tier-5 books. Rebuilt by exportWalletProfiles with the grade.
  // Missing ledger fail-closes the seat band and the rescue.
  try {
    const t5Snap = await db.collection(T5_LEDGER_COLLECTION).get();
    const t5Docs = t5Snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setT5SeasonLedger(hydrateT5SeasonLedger(t5Docs));
    const starts = t5Docs
      .filter((d) => d.part == null || d.part === 0)
      .map((d) => `${d.sport || d.id} ${d.seasonStart || '?'}`)
      .join(', ');
    console.log(`T5 season ledger: ${t5Docs.length} docs${starts ? ` · ${starts}` : ''}`);
  } catch (err) {
    setT5SeasonLedger(null);
    console.warn(`[t5] season ledger unavailable (seat band and rescue stay off): ${err.message}`);
  }

  // qConv Q1 mute thr — expanding bottom quintile of prior staked A/B/C.
  let qConvMuteThr = null;
  if (isQConvMuteLive(TARGET_DATE)) {
    console.log(`Loading qConv mute threshold (${QCONV_STATE_COLLECTION}/${QCONV_STATE_DOC_ID})…`);
    const qThr = await loadQConvMuteThreshold(db, walletProfiles, TARGET_DATE, { dryRun: DRY_RUN });
    qConvMuteThr = qThr.thr;
    console.log(
      `qConv Q1 mute LIVE: thr=${qConvMuteThr == null ? '—' : Number(qConvMuteThr).toFixed(2)}`
      + ` · nPriors=${qThr.n} · source=${qThr.source}`
      + ` · lookback≥${qThr.lookbackFrom} · fail-open if qConv missing`,
    );
  } else {
    console.log(`qConv Q1 mute: not live before ${QCONV_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }

  if (isFoolsGoldMuteLive(TARGET_DATE)) {
    console.log(
      `FOOLS mute LIVE: best proven FOR=FLAT → 0u MUTED`
      + ` · from ${FOOLS_GOLD_MUTE_FROM} · Path A/B/C + CONFIRMED-UNOPP`,
    );
  } else {
    console.log(`FOOLS mute: not live before ${FOOLS_GOLD_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isFlinchFailOpenMuteLive(TARGET_DATE)) {
    console.log(
      `Flinch/fail-open leftover mute LIVE: still <4u AND (odds-capped native-4u OR tape BOOST OR E≥10 OR FAIL_OPEN) → 0u`
      + ` · from ${FLINCH_FAIL_OPEN_MUTE_FROM} · 4u+ never touched`,
    );
  } else {
    console.log(`Flinch/fail-open leftover mute: not live before ${FLINCH_FAIL_OPEN_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isMaxSrSub4MuteLive(TARGET_DATE)) {
    console.log(
      `maxSR sub-4 mute LIVE: still <4u AND max FOR sizeRatio < 1 → 0u`
      + ` · from ${MAX_SR_SUB4_MUTE_FROM} · 4u+ / missing-SR never touched · after flinch`,
    );
  } else {
    console.log(`maxSR sub-4 mute: not live before ${MAX_SR_SUB4_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isNoConfirmedMuteLive(TARGET_DATE)) {
    console.log(
      `no-CONFIRMED mute LIVE: zero CONFIRMED on FOR → 0u`
      + ` · from ${NO_CONFIRMED_MUTE_FROM} · after maxSR · no resize`,
    );
  } else {
    console.log(`no-CONFIRMED mute: not live before ${NO_CONFIRMED_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isTopCrowdedMuteLive(TARGET_DATE)) {
    console.log(
      `TOP crowded-conviction mute LIVE: TOP/TOP+ AND (leadSR≥3 OR EDGE<10 OR (roiNorm≥42∧leadSR≥2)) → 0u`
      + ` · from ${TOP_CROWDED_MUTE_FROM} · after no-CONFIRMED · other tiers untouched`,
    );
  } else {
    console.log(`TOP crowded-conviction mute: not live before ${TOP_CROWDED_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isEvDriftEdgeMuteLive(TARGET_DATE)) {
    console.log(
      `Ev-drift × EDGE mute LIVE: EDGE≥${EV_DRIFT_EDGE_MIN} AND dEv≤${EV_DRIFT_DEV_MAX} AND currentEv<${EV_DRIFT_CURRENT_MAX} → 0u`
      + ` · from ${EV_DRIFT_EDGE_MUTE_FROM} · before climate · missing Ev fail-open · mutedBy=${EV_DRIFT_EDGE_MUTED_BY}`,
    );
  } else {
    console.log(`Ev-drift × EDGE mute: not live before ${EV_DRIFT_EDGE_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isSteamTailPolicyLive(TARGET_DATE)) {
    console.log(
      `Steam-tail policy T LIVE: cut junk ≤1u · floor A/B arriving → 2u · native 2–3u A/B arriving → 4u · 4u and 5.4u+ need A/B steam on at lock · 5u untouched`
      + ` · from ${STEAM_TAIL_POLICY_FROM} · last size overlay · steam unobserved fail-open fat/4u · mutedBy=${STEAM_TAIL_MUTED_BY}`,
    );
  } else {
    console.log(`Steam-tail policy T: not live before ${STEAM_TAIL_POLICY_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isFavJuiceMuteLive(TARGET_DATE)) {
    console.log(
      `Heavy-favorite mute LIVE: american odds < ${FAV_JUICE_MUTE_THR} → 0u`
      + ` · from ${FAV_JUICE_MUTE_FROM} · last publish after press / TRUST / PRESS-M`
      + ` · no resize · mutedBy=${FAV_JUICE_MUTED_BY}`,
    );
  } else {
    console.log(`Heavy-favorite mute: not live before ${FAV_JUICE_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isStFatMuteLive(TARGET_DATE)) {
    console.log(
      `Spread/total fat mute LIVE: leftover BOTH any units + arriving ≥4u → 0u on SPREAD/TOTAL`
      + ` · ML exempt · after board-share · from ${ST_FAT_MUTE_FROM} · mutedBy=${ST_FAT_MUTED_BY}`,
    );
  } else {
    console.log(`Spread/total fat mute: not live before ${ST_FAT_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isMarketSkillMuteLive(TARGET_DATE)) {
    console.log(
      `Market-skill mute LIVE: ML FOR n≥${ML_SKILL_MIN_N} WR≥${ML_SKILL_MIN_WR}`
      + ` · S/T qual$ AGREE + HARD n≥${ST_HARD_MIN_N} WR≥${ST_HARD_MIN_WR} $ROI≥${ST_HARD_MIN_DOLLAR_ROI}`
      + ` · from ${MARKET_SKILL_MUTE_FROM} · after st-fat · no resize / no flip`
      + ` · fail-open if byMarket schema missing`,
    );
  } else {
    console.log(`Market-skill mute: not live before ${MARKET_SKILL_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isHardMuteExceptionLive(TARGET_DATE)) {
    console.log(
      `HARD mute exception LIVE: last mute tape-weak/maxsr-sub4/fools-gold-flat/top-crowded`
      + ` + ≥1 HARD FOR → restore uPre · tape-weak S/T stays muted`
      + ` · from ${HARD_MUTE_EXCEPTION_FROM} · after last mute · rescuedBy=${HARD_MUTE_EXCEPTION_RESCUED_BY}`
      + ` · fail-open (keep muted) if byMarket schema missing · no resize / no flip`,
    );
  } else {
    console.log(`HARD mute exception: not live before ${HARD_MUTE_EXCEPTION_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isHardTwoForExceptionLive(TARGET_DATE)) {
    if (isHardTwoForMarginLive(TARGET_DATE)) {
      console.log(
        `HARD 2+ FOR / margin≥+1 exception LIVE: unique HARD FOR ≥2 and (FOR−AG) ≥ 1`
        + ` → restore steam-tail / leftover / st-fat / tape-weak (incl S/T) at`
        + ` max(uPre, ${HARD_TWO_FOR_FLOOR_U}) capped ${HARD_TWO_FOR_CAP_U}u`
        + ` · 2-1 HOLD · 2-2 stays muted`
        + ` · binary 0 AG ${HARD_TWO_FOR_EXCEPTION_FROM} until ${HARD_TWO_FOR_MARGIN_FROM}`
        + ` · margin from ${HARD_TWO_FOR_MARGIN_FROM} · rescuedBy=${HARD_TWO_FOR_RESCUED_BY}`
        + ` · skip ev-drift / fav-juice / unstamped 0u / fade`,
      );
    } else {
      console.log(
        `HARD 2+ FOR / 0 AG exception LIVE: unique HARD FOR ≥2 and HARD AG = 0`
        + ` → restore steam-tail / leftover / st-fat / tape-weak (incl S/T) at`
        + ` max(uPre, ${HARD_TWO_FOR_FLOOR_U}) capped ${HARD_TWO_FOR_CAP_U}u`
        + ` · from ${HARD_TWO_FOR_EXCEPTION_FROM} · rescuedBy=${HARD_TWO_FOR_RESCUED_BY}`
        + ` · skip ev-drift / fav-juice / unstamped 0u / fade`,
      );
    }
  } else {
    console.log(`HARD 2+ FOR exception: not live before ${HARD_TWO_FOR_EXCEPTION_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isHardStPressExceptionLive(TARGET_DATE)) {
    console.log(
      `HARD S/T press exception LIVE: SPREAD/TOTAL unique HARD FOR ≥1 sized`
      + ` ≥${HARD_ST_PRESS_MIN_SR}× sport usual and HARD AG = 0`
      + ` → restore steam-tail / leftover / st-fat / tape-weak (incl S/T) at`
      + ` uPre capped ${HARD_ST_PRESS_CAP_U}u (no 3u floor)`
      + ` · from ${HARD_ST_PRESS_EXCEPTION_FROM} · rescuedBy=${HARD_ST_PRESS_RESCUED_BY}`
      + ` · skip ML / board-share / ev-drift / fav-juice / unstamped 0u / fade`,
    );
  } else {
    console.log(`HARD S/T press exception: not live before ${HARD_ST_PRESS_EXCEPTION_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isHardAgMuteLive(TARGET_DATE)) {
    if (isHardAgMarginLive(TARGET_DATE)) {
      console.log(
        `HARD+ AG mute LIVE: HARD AG ≥1 and margin (FOR−AG) ≤ 0 → 0u`
        + ` · 2-1 HOLD · 1-1 MUTE · GOLD stays FOR-only`
        + ` · binary any-AG ${HARD_AG_MUTE_FROM} until ${HARD_AG_MARGIN_FROM}`
        + ` · margin from ${HARD_AG_MARGIN_FROM} · after HARD exception · mutedBy=${HARD_AG_MUTED_BY}`
        + ` · fail-open HOLD if byMarket schema missing · 4u+ not exempt · no resize / no flip`,
      );
    } else {
      console.log(
        `HARD+ AG mute LIVE: ≥1 HARD wallet on the other side → 0u`
        + ` · from ${HARD_AG_MUTE_FROM} · after HARD exception · mutedBy=${HARD_AG_MUTED_BY}`
        + ` · fail-open HOLD if byMarket schema missing · 4u+ not exempt · no resize / no flip`,
      );
    }
  } else {
    console.log(`HARD+ AG mute: not live before ${HARD_AG_MUTE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isHardStForRequireLive(TARGET_DATE)) {
    console.log(
      `S/T HARD+ FOR require LIVE: SPREAD/TOTAL needs ≥1 HARD FOR → else 0u`
      + ` · from ${HARD_ST_FOR_REQUIRE_FROM} · after HARD+ AG · mutedBy=${HARD_ST_FOR_MUTED_BY}`
      + ` · ML exempt · fail-open HOLD if byMarket schema missing · 4u+ not exempt · no resize / no flip`,
    );
  } else {
    console.log(`S/T HARD+ FOR require: not live before ${HARD_ST_FOR_REQUIRE_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isGoldStackSizeCapLive(TARGET_DATE)) {
    console.log(
      `GOLD-stack size cap LIVE: off-stack >${GOLD_STACK_SIZE_CAP}u → ${GOLD_STACK_SIZE_CAP}u`
      + ` · stack (HARD+ FOR only · proven ≥75%) keeps fat`
      + ` · from ${GOLD_STACK_SIZE_CAP_FROM} · after S/T HARD+ FOR · cappedBy=${GOLD_STACK_SIZE_CAPPED_BY}`
      + ` · fail-open HOLD if stack cannot be judged · no mute / no flip`,
    );
  } else {
    console.log(`GOLD-stack size cap: not live before ${GOLD_STACK_SIZE_CAP_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isHardUnoppFloorLive(TARGET_DATE)) {
    console.log(
      `HARD+ margin floor LIVE: unique HARD margin (FOR−AG) ≥ +1 and ≥1 HARD FOR sized ≥${HARD_UNOPP_MIN_SR}× → ${HARD_UNOPP_FLOOR_U}u`
      + ` · fills MONITORING 0u and listed leftover / steam-tail / market-skill / board-share`
      + ` · from ${HARD_UNOPP_FLOOR_FROM} · after GOLD-stack · flooredBy=${HARD_UNOPP_FLOORED_BY}`
      + ` · skip ev-drift / fav-juice / fade / ev-lt2 / hard-ag · fail-open HOLD if schema missing`,
    );
  }
  if (isFormTierLive(TARGET_DATE)) {
    console.log(
      `FORM×TIER layer LIVE: performing FOR (PROVEN/ESTABLISHED/RISING on sport book) read through own form`
      + ` · OUT form → 0u (${FORM_OUT_MUTED_BY}) · IN-form performing AG → 0u (${FORM_CONTESTED_MUTED_BY})`
      + ` · IN + pressing ≥${FORM_PRESS_MIN_SR}× + 0 performing AG → max(u, ${FORM_BOOST_FLOOR_U}) cap ${FORM_BOOST_CAP_U} (${FORM_PRESS_BOOSTED_BY})`
      + ` · same cell at 0u from board-share / st-fat / ev-drift-edge → ${FORM_RESCUE_U}u (${FORM_PRESS_RESCUED_BY})`
      + ` · from ${FORM_TIER_FROM} · last policy before operator kill · fail-open HOLD if schema missing`,
    );
  } else {
    console.log(`FORM×TIER layer: not live before ${FORM_TIER_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isPressLadderLive(TARGET_DATE)) {
    console.log(
      `PRESS LADDER LIVE: authoritative stake · gate = money ≥60% + seasoned (n≥15) press ≥1.5× + 0 Door-2 against + ≥1 Door-2 for`
      + ` · band ≥3× 5/4/3u · 2–3× ${PRESS_BAND_4_UNITS.join('/')}u · 1.5–2× 3/2/1u by price step (clean / moved edge≥0 / moved edge<0) · dog cap: implied <${Math.round(PRESS_DOG_IMPLIED_MAX * 100)}% → ${PRESS_DOG_UNITS}u`
      + ` · PRESS-X Door-2 margin ≥1 with every Door-2 against under size → ${PRESS_X_UNITS}u steam off / ${PRESS_X_UNITS_STEAM_ON}u steam on · PRESS-N deep-book (n≥50) press with no Door-2 either side → ${PRESS_N_UNITS_CLEAN}u clean / ${PRESS_N_UNITS_MOVED}u moved · PRESS-U same shape with no press → ${PRESS_U_UNITS}u · STEAM-C steam on with proven wallets net against, all under size, no press against → ${STEAM_C_UNITS}u · R6 two veterans ≥1.0× no press → ${R6_UNITS}u · score ≤0 or gate fail → 0u (${PRESS_GATE_MUTED_BY})`
      + ` · from ${PRESS_LADDER_FROM} · legacy chain runs for stamps only · manual stake wins`,
    );
    if (isPressEdgeNetLive(TARGET_DATE)) {
      console.log(
        `PRESS-EDGE-NET LIVE: after the ladder, odds cap and fav-juice, units ≥ ${PRESS_EDGE_NET_MIN_UNITS}`
        + ` with press edge in [0, ${PRESS_EDGE_NET_HOLE_MAX}) → 0u`
        + ` · press edge < 0 and net ≤ ${PRESS_EDGE_NET_BAD} → 0u`
        + ` · favorites with a healthier close record stay · press edge ≥ ${PRESS_EDGE_NET_HOLE_MAX} stays`
        + ` · under ${PRESS_EDGE_NET_MIN_UNITS}u stays · missing edge or net fails open on that clause`
        + ` · mutedBy=${PRESS_EDGE_NET_MUTED_BY} · from ${PRESS_EDGE_NET_FROM} · manual stake and operator kill win`,
      );
    } else {
      console.log(`PRESS-EDGE-NET: not live before ${PRESS_EDGE_NET_FROM} (TARGET_DATE=${TARGET_DATE})`);
    }
    if (typeof TARGET_DATE === 'string' && TARGET_DATE >= T5_LEAD_FROM) {
      console.log(
        `T5 SEAT BAND LIVE: after press-edge and top-3 · 14-day lead 3–6 · 6-day lead 2–5 · not-yet-6 2–3 · no T5 or no lead 1–2`
        + ` · GOLD = 14-day T5 and nobody T5 against, staked only`
        + ` · +1u on a 6/14-day held-count margin when winnerAlignEdge ≥ 11 · ceiling does not eat the add`
        + ` · odds cap after the add · press-edge zeros come back at 1u on a 6/14-day lead or with no T5 either side`
        + ` · a T5 that has not held 6 days stays muted · edge-under-5 and ml-door-never stay on when the other side has no T5`
        + ` · from ${T5_LEAD_FROM} · manual / fav-juice / operator kill / T-15 still win`,
      );
    } else {
      console.log(`T5 SEAT BAND: not live before ${T5_LEAD_FROM} (TARGET_DATE=${TARGET_DATE})`);
    }
    if (isSteamSLive(TARGET_DATE)) {
      console.log(
        `STEAM-S LIVE: steam on + no press either side + biggest AG 1.0–1.5× + seasoned AG ≥ seasoned FOR (≥1 seasoned AG) + money FOR 20–60% + implied ≥40% → ${STEAM_S_UNITS}u (${STEAM_S_STAKE_TIER}) · from ${STEAM_S_FROM}`,
      );
    }
    if (isSoloQLive(TARGET_DATE)) {
      console.log(
        `SOLO-Q LIVE: zero wallets against + steam off + implied 50–60% + (every FOR under 0.75× usual, or biggest FOR 1.0–1.5× from a wallet with a hot sport last-10 ≥8 decided ≥70%) → 1u (${SOLO_Q_STAKE_TIER}) · from ${SOLO_Q_FROM}`,
      );
    }
    if (isFadeFLive(TARGET_DATE)) {
      console.log(
        `FADE-F LIVE: exactly one floor wallet (n≥15, WR≤45) in the market + career losing streak ≥3 + under 1.5× usual + floor side implied <65% → against us at 0u = ${FADE_F_UNITS}u (${FADE_F_STAKE_TIER}); for us = 0u whatever rung (${FADE_F_VETO_MUTED_BY}); staked sides keep their stake · from ${FADE_F_FROM}`,
      );
    }
    if (isTrustLive(TARGET_DATE)) {
      console.log(
        `TRUST LIVE: wallet trust status (tier ≥${TRUST_TIER_MIN} on running edge vs own prices + last-10 form ON, per wallet × sport) stamped FOR/AG on every side (v8_trust*)`
        + ` · TRUST-G: moneyline at gate_fail + legacy V12 stake > 0 + tier-${TRUST_G_TIER} form-ON wallet for under ${TRUST_G_RATIO_MAX}×`
        + (isTrustGPriceLive(TARGET_DATE)
          ? ` on the moneyline book → ${TRUST_G_SWEET_UNITS}u from ${TRUST_G_SWEET_MIN} through ${TRUST_G_SWEET_MAX}, ${TRUST_G_SHORT_V13_UNITS}u shorter than ${TRUST_G_SWEET_MIN}, any other price stays 0`
          : ` → ${TRUST_G_UNITS}u from ${TRUST_G_SWEET_MIN} through ${TRUST_G_SWEET_MAX} when steam has shortened, ${TRUST_G_SHORT_UNITS}u shorter than ${TRUST_G_SWEET_MIN}`)
        + ` (${TRUST_G_STAKE_TIER}, every sport)`
        + ` · gated ML floor: staked moneyline rung other than TRUST-G + trusted wallet for + implied ${Math.round(ML_FLOOR_IMPLIED_MIN * 100)}–${Math.round(ML_FLOOR_IMPLIED_MAX * 100)}% → ≥${ML_FLOOR_UNITS}u (oddsCap still rules)`
        + ` · TRUST-S: spread with a wallet trusted in this sport's spread market for + none against + implied ${Math.round(TRUST_S_IMPLIED_MIN * 100)}–${Math.round(TRUST_S_IMPLIED_MAX * 100)}% → ${TRUST_S_UNITS}u, ${TRUST_S_PRESS_UNITS}u with conviction or two trusted for (${TRUST_S_STAKE_TIER}); a trusted wallet against vetoes the spread`
        + ` · TRUST-T: total with ${TRUST_T_MIN_FOR}+ wallets trusted in this sport's totals market for + none against → ${TRUST_T_UNITS}u, ${TRUST_T_PRESS_UNITS}u at implied ≤${Math.round(TRUST_T_PRESS_IMPLIED_MAX * 100)}% (${TRUST_T_STAKE_TIER}); exactly one trusted wallet for → 0u; trusted wallets both sides → 0u`
        + ` · a wallet holding both sides of the same spread/total is a self-hedge and is netted out of both lists before TRUST-S/T read (+hedge_<wallet>)`
        + ` · TRUST-M: market-book trusted margin (for − against) ≥ ${TRUST_M_MARGIN}, or +1 with conviction (ticket ≥ ${TRUST_M_CONVICTION_RATIO}× usual or trusted $ margin ≥ $${TRUST_M_DOLLAR_MARGIN / 1000}k), goes through FADE-F / TRUST-S/T vetoes, the TRUST-T lone mute and the AGS quality mute (trust_m_ags_bypass); stakes a 0u moneyline at ${TRUST_M_ML_UNITS}u (trust_m_ml_for_…) and floors a 0u spread / total at ${TRUST_M_FLOOR_UNITS}u (trust_m_floor_…); trusted wallets' open tickets survive the ${30}-min freshness prune · TRUST-M sizing: margin ≥ ${TRUST_M_MARGIN} floors every staked side at ${TRUST_M_STRONG_FLOOR_UNITS}u in every market, over the caps (+trust_m_floor${TRUST_M_STRONG_FLOOR_UNITS}_m…); margin +1 ceils at ${TRUST_M_PLUS1_CEIL_UNITS}u, HC or not (+trust_m_ceil${TRUST_M_PLUS1_CEIL_UNITS}_m1)`
        + ` · a TRUST rung (TRUST-G/S/T, including trust_t, which is not a trust_m token) ships through an AGS score that is not > 0 on create and on reconcile (trust_rung_ags_bypass). Create keeps a game that has a trusted wallet when Door-2 and HC are both zero, then writes the side only if that rung still has units at the ticket price`
        + ` · spreads cap ${SPREAD_CAP_UNITS}u, totals cap ${ST_CAP_UNITS}u · gated moneyline rungs flagged v8_trustLift (shadow) · from ${TRUST_FROM}`,
      );
    } else {
      console.log(`TRUST: not live before ${TRUST_FROM} (TARGET_DATE=${TARGET_DATE})`);
    }
    if (isPressMirrorLive(TARGET_DATE)) {
      console.log(
        `PRESS-M LIVE: V12 side at 0u + other side money ≥60% + seasoned press ≥1.5× + 0 Door-2 against (Door-2 for either way) + own score ≤0`
        + ` → other side ${PRESS_M_UNITS}u (${PRESS_M_STAKE_TIER}) · never while any sibling carries units · V12 side superseded (${PRESS_M_SUPERSEDED_REASON}) while the mirror is live · from ${PRESS_M_FROM}`,
      );
    } else {
      console.log(`PRESS-M: not live before ${PRESS_M_FROM} (TARGET_DATE=${TARGET_DATE})`);
    }
  } else if (isPressStampLive(TARGET_DATE)) {
    console.log(`PRESS LADDER shadow: stamping v8_press* only; authoritative from ${PRESS_LADDER_FROM} (TARGET_DATE=${TARGET_DATE})`);
  } else {
    console.log(`PRESS LADDER: not live before ${PRESS_LADDER_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (!isHardUnoppFloorLive(TARGET_DATE)) {
    console.log(`HARD+ margin floor: not live before ${HARD_UNOPP_FLOOR_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  console.log(
    `Door 2 Proven bag v${WHITELIST_VERSION} from ${WHITELIST_FROM}: Source B n≥${PROVEN_B_MIN_N}`
    + ` WR≥${PROVEN_B_MIN_WR} $ROI>${PROVEN_B_MIN_DOLLAR_ROI} · A-only cannot be Proven`
    + ` · FLAT not assigned · rescues do not grant CONFIRMED`,
  );
  if (isConfirmedQ1PromoteLive(TARGET_DATE)) {
    console.log(
      `CONFIRMED-Q1 promote LIVE: CONFIRMED × flatDollar Q1 × size≥${CONFIRMED_Q1_MIN_SIZE}× `
      + `→ ${CONFIRMED_Q1_UNITS}u (${CONFIRMED_Q1_PRESS_UNITS}u if size≥1×) · opposed OK`
      + ` · from ${CONFIRMED_Q1_FROM} · hard floor after mutes`,
    );
  } else {
    console.log(`CONFIRMED-Q1 promote: not live before ${CONFIRMED_Q1_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }
  if (isConfirmedUnoppPromoteLive(TARGET_DATE)) {
    console.log(
      `CONFIRMED-UNOPP promote LIVE: CONFIRMED × size≥${CONFIRMED_UNOPP_MIN_SIZE}× × unopposed → ${CONFIRMED_UNOPP_UNITS}u`
      + ` · from ${CONFIRMED_UNOPP_FROM} · after SHARP / before DISSENT · hard floor after mutes`,
    );
  } else {
    console.log(`CONFIRMED-UNOPP promote: not live before ${CONFIRMED_UNOPP_FROM} (TARGET_DATE=${TARGET_DATE})`);
  }

  // Path × EDGE blend WR priors — expanding tier WR before TARGET_DATE.
  console.log(`Loading path blend priors (${BLEND_STATE_COLLECTION}/${BLEND_STATE_DOC_ID})…`);
  const pathBlendPriors = await loadPathBlendPriors(db, TARGET_DATE, { dryRun: DRY_RUN });
  console.log(
    `blend WR priors: nStaked=${pathBlendPriors.n} · source=${pathBlendPriors.source}`
    + ` · baseWr=${(100 * pathBlendPriors.baseWr).toFixed(1)}%`
    + ` · lookback≥${pathBlendPriors.lookbackFrom} · weights path=${0.35}/edge=${0.65}`,
  );
  console.log(`Loading expected-win λ (${EXP_WIN_STATE_COLLECTION}/${EXP_WIN_STATE_DOC_ID})…`);
  const expWinPriors = await loadExpectedWinLambda(db, TARGET_DATE, { dryRun: DRY_RUN });
  console.log(
    `expected-win λ: ${expWinPriors.lambda.toFixed(4)} · source=${expWinPriors.source}`
    + ` · hot n=${expWinPriors.n}`
    + (expWinPriors.wr != null ? ` · hot WR ${(100 * expWinPriors.wr).toFixed(1)}%` : '')
    + (expWinPriors.impl != null ? ` vs impl ${(100 * expWinPriors.impl).toFixed(1)}%` : '')
    + ` · lookback≥${expWinPriors.lookbackFrom} · frozen=${EXP_WIN_LAMBDA_FROZEN}`,
  );

  // Load today's positions (live wallet activity) from Firestore.
  // (Could also read from public/sharp_positions.json but Firestore stays
  // closer to truth post-writeSharpActions.)
  const posSnap = await db.collection('sharp_action_positions')
    .where('date', '==', TARGET_DATE)
    .get();
  const rawPositions = [];
  posSnap.forEach(d => rawPositions.push({ _id: d.id, ...d.data() }));

  // Live consensus only uses open PENDING rows. EXITED is stamped by
  // writeSharpActions when a scanned wallet no longer holds the asset;
  // GRADED is post-settle. Both must stay out of HC / RANK / AGS.
  let prunedClosed = 0;
  const openOnly = rawPositions.filter((p) => {
    const st = p.status || 'PENDING';
    if (st === 'PENDING') return true;
    prunedClosed++;
    return false;
  });
  if (prunedClosed > 0) {
    console.log(`  ↳ pruned ${prunedClosed} non-PENDING position(s) (EXITED/GRADED/other)`);
  }

  // ── Exclusion list (same as writeSharpActions + Sharp Flow UI) ──────────
  // MM + clear-trader wallets land in sharp_intel_excluded_wallets.json.
  // writeSharpActions skips them on *new* writes, but PENDING docs written
  // before a wallet was flagged (or re-merged via whitelist recovery) can
  // linger and still drive RANK / HC / AGS. Drop them here so staking
  // census matches the live card filter.
  let excludedSet = null;
  try {
    const exclPath = join(PUBLIC, 'sharp_intel_excluded_wallets.json');
    if (existsSync(exclPath)) {
      const excl = JSON.parse(readFileSync(exclPath, 'utf8'));
      const xs = Array.isArray(excl?.excluded) ? excl.excluded : [];
      if (xs.length > 0) {
        excludedSet = new Set(xs.map((a) => String(a || '').toLowerCase()).filter(Boolean));
      }
    }
  } catch (err) {
    console.warn('WARNING: failed to load sharp_intel_excluded_wallets.json — exclusion filter skipped:', err.message);
  }
  let prunedExcluded = 0;
  const rawAfterExclusion = excludedSet
    ? openOnly.filter((p) => {
        const w = String(p.wallet || '').toLowerCase();
        if (w && excludedSet.has(w)) { prunedExcluded++; return false; }
        return true;
      })
    : openOnly;
  if (prunedExcluded > 0) {
    console.log(`  ↳ pruned ${prunedExcluded} excluded wallet position(s) (MM/trader list)`);
  }

  // ── Stale-position freshness filter ────────────────────────────────────
  // Safety net for wallets that were NOT successfully scanned this cycle
  // (API failure / rate limit). True closes are stamped EXITED by
  // writeSharpActions via scanHeartbeat (asset absent after ok fetch) and
  // already filtered above. Freshness only covers scanner silence.
  //
  // 2026-05-10 — widened from 90s → 30 min. The original 90s window
  // assumed every wallet gets re-scanned every cycle. In reality the
  // Polymarket feed is rate-limited and noisy: wallets that didn't trade
  // this cycle simply don't reappear, even when still holding. The 90s
  // window treated silence as exit and demoted LOCKED picks pre-T-15.
  // See docs/CLOSED_POSITIONS.md.
  //
  // 2026-08-30 — scan-board exempt. Action reads sharp_positions*.json.
  // If a ticket is still on that board, freshness must NOT drop it from
  // staking math (Tier A CONFIRMED invisible → FOOLS FLAT-only mute).
  const loadPosJson = (name) => {
    try {
      const p = join(PUBLIC, name);
      if (!existsSync(p)) return null;
      return JSON.parse(readFileSync(p, 'utf8'));
    } catch (err) {
      console.warn(`WARNING: failed to load ${name}:`, err.message);
      return null;
    }
  };
  const scanPosFiles = [
    { data: loadPosJson('sharp_positions.json'), mkt: 'ML' },
    { data: loadPosJson('sharp_spread_positions.json'), mkt: 'SPREAD' },
    { data: loadPosJson('sharp_total_positions.json'), mkt: 'TOTAL' },
  ];
  const scanSoftKeys = collectScanSoftKeys(scanPosFiles);

  const tsMs = (p) => {
    const ts = p.updatedAt;
    if (!ts) return 0;
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts._seconds === 'number') return ts._seconds * 1000;
    if (ts instanceof Date) return ts.getTime();
    return 0;
  };
  const maxUpdatedMs = rawAfterExclusion.reduce((m, p) => Math.max(m, tsMs(p)), 0);
  const FRESHNESS_WINDOW_MS = 30 * 60 * 1000; // 30 min — see comment above (was 90s pre-2026-05-10)
  let prunedStale = 0;
  let keptByScanBoard = 0;
  let keptByTrust = 0;
  const pruneCandidates = [];
  const positionsFresh = maxUpdatedMs > 0
    ? rawAfterExclusion.filter(p => {
        const t = tsMs(p);
        if (t === 0) return true; // missing updatedAt — keep, can't judge
        const fresh = t >= maxUpdatedMs - FRESHNESS_WINDOW_MS;
        if (fresh) return true;
        if (scanSoftKeys.has(positionSoftKey(p))) {
          keptByScanBoard++;
          return true;
        }
        // TRUST-M: a trusted wallet's still-PENDING ticket stays in the bag
        // — the wallet scans on its own cadence, and the trusted margin must
        // not disappear because another wallet scanned later (Bills +3.5,
        // 2026-10-11: a T5 $75k FOR ticket pruned → margin +3 fell to +1 → veto).
        if (isTrustedPositionWallet(walletProfiles, p.wallet, p.sport, p.marketType)) {
          keptByTrust++;
          return true;
        }
        prunedStale++;
        pruneCandidates.push({
          id: p._id || null,
          wallet: p.wallet || null,
          asset: p.asset != null && p.asset !== '' ? String(p.asset) : '',
          sport: p.sport || null,
          marketType: p.marketType || null,
          gameKey: p.gameKey || null,
          side: p.side || null,
        });
        return false;
      })
    : rawAfterExclusion;
  if (keptByTrust > 0) {
    console.log(`  ↳ kept ${keptByTrust} stale-but-trusted-wallet position(s) (TRUST-M margin parity)`);
  }
  if (prunedStale > 0) {
    console.log(`  ↳ pruned ${prunedStale} stale position(s) outside ${FRESHNESS_WINDOW_MS/60000}min of latest scan (${new Date(maxUpdatedMs).toISOString()})`);
  }
  if (keptByScanBoard > 0) {
    console.log(`  ↳ kept ${keptByScanBoard} stale-but-on-scan-board position(s) (Action/v12 feed parity)`);
  }
  // The live bag above is unchanged. The list is only for the post-sync
  // held check, which refreshes updatedAt when Polymarket still shows it.
  try {
    const n = writePruneCandidates(pruneCandidatePath(join(__dirname, '..')), {
      date: TARGET_DATE,
      candidates: pruneCandidates,
    });
    console.log(`  ↳ saved ${n} prune candidate(s) for the held check`);
  } catch (err) {
    console.warn('WARNING: prune candidate list was not saved:', err.message);
  }

  // ── Rehydrate missing Action-board proven tickets into the live bag ───
  // Firestore can miss a CONFIRMED Tier A that Action still shows (EXITED
  // race, write lag, mis-prune). Seed from the same JSON Action reads so
  // v12 / FOOLS / HC cannot stake blind to Tier A money.
  const scanBoardProven = collectScanBoardProvenPositions({
    posFiles: scanPosFiles,
    walletProfiles,
    excludedSet,
    date: TARGET_DATE,
    polyData: (() => {
      try {
        return JSON.parse(readFileSync(join(PUBLIC, 'polymarket_data.json'), 'utf8'));
      } catch { return null; }
    })(),
  });
  const { positions, added: hydratedAdded } = mergeScanBoardIntoLive(
    positionsFresh,
    scanBoardProven,
  );
  if (hydratedAdded > 0) {
    console.log(`  ↳ hydrated ${hydratedAdded} scan-board proven position(s) missing from Firestore live set`);
  }

  const groups = buildPositionGroupsFromFirestore(positions);
  scanPositionGroups = groups;
  console.log(`Loaded ${positions.length} sharp_action_positions in ${groups.size} game-market clusters`);
  const morning = await loadMorningRanks(db, TARGET_DATE, { write: !DRY_RUN });
  console.log(`SPREAD-STEAM book: ${morning.spreadSteam ?? 0} wallets`);
  console.log(`EARLY MOVE mute: ${TARGET_DATE >= earlyMoveFrom()
    ? `stakes ${earlyMoveStakes() ? 'ON' : 'OFF (stamp only)'}`
    : 'not live'} from ${earlyMoveFrom()}`);
  if (isMlSkillLive(TARGET_DATE, 'ML')) {
    const bySport = Object.entries(morning.mlSkillSports || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([sport, n]) => `${sport} ${n}`)
      .join(', ');
    console.log(`ML SKILL: ${morning.mlSkillWallets ?? 0} wallets with a sport read over the bar${bySport ? ` (${bySport})` : ''}`
      + ` · stakes ${mlSkillStakes() ? 'ON' : 'OFF (stamp only)'} from ${mlSkillFrom()}`);
    if (!(morning.mlSkillWallets > 0)) {
      console.warn('ML SKILL: the list carries no sport read. The rule moves no moneyline stake this scan.');
    }
  }
  console.log(`ML WALLET COUNT: ${isMlWalletCountLive(TARGET_DATE, 'ML')
    ? `stakes ${mlWalletCountStakes() ? 'ON' : 'OFF (stamp only)'}`
    : 'not live'} from ${mlWalletCountFrom()}`);
  console.log(`ML CONFIRM: ${isMlConfirmLive(TARGET_DATE, 'ML')
    ? `stakes ${mlConfirmStakes() ? 'ON' : 'OFF (stamp only)'}`
    : 'not live'} from ${mlConfirmFrom()}`);
  console.log(`ML AGREE: ${isMlAgreeLive(TARGET_DATE, 'ML', 'NBA')
    ? `stakes ${mlAgreeStakes() ? 'ON' : 'OFF (stamp only)'}`
    : 'not live'} from ${mlAgreeFrom()}`);
  if (isMlStarLive(TARGET_DATE, 'ML')) {
    console.log(`ML STAR: ${morning.mlStarWallets ?? 0} wallets with a level, ${morning.mlStarOver ?? 0} wallet-sports at a star`
      + ` · stakes ${mlStarStakes() ? 'ON' : 'OFF (stamp only)'} from ${mlStarFrom()}`
      + ` · star + net rescue ${isMlStarNetRescueLive(TARGET_DATE)
        ? (mlStarNetRescue() ? 'ON (2u)' : 'OFF (stamp only)')
        : 'not read'} from ${mlStarNetRescueFrom()}`
      + ` · board-cut reopen ${isMlStarNetReopenLive(TARGET_DATE)
        ? (mlStarNetRescue() && mlStarNetReopen() ? 'ON (2u)' : 'OFF (stamp only)')
        : 'not read'} from ${mlStarNetReopenFrom()}`);
    if (!(morning.mlStarWallets > 0)) {
      console.warn('ML STAR: the list carries no star level. The rule moves no moneyline stake this scan.');
    }
  } else {
    console.log(`ML STAR: not live from ${mlStarFrom()}`);
  }
  console.log(`ML SORT: ${isMlSortLive(TARGET_DATE, 'ML')
    ? `stakes ${mlSortStakes()
      ? `ON (boost ${mlSortBoostOn() ? 'on' : 'off'}, cancel ${mlSortCancelOn() ? 'on' : 'off'})`
      : 'OFF (stamp only)'}`
    : 'not live'} from ${mlSortFrom()}`);
  console.log(`ML CONSENSUS: ${isMlConsensusLive(TARGET_DATE, 'ML')
    ? `stakes ${mlConsensusStakes()
      ? `ON (up ${mlConsensusUpOn() ? 'on' : 'off'}, hold ${mlConsensusHoldOn() ? 'on' : 'off'})`
      : 'OFF (stamp only)'}`
    : 'not live'} from ${mlConsensusFrom()}`);
  console.log(`ST SORT: ${isStSortLive(TARGET_DATE, 'SPREAD')
    ? `stakes ${stSortStakes()
      ? `ON (boost ${stSortBoostOn() ? 'on' : 'off'}, cancel ${stSortCancelOn() ? 'on' : 'off'})`
      : 'OFF (stamp only)'}`
    : 'not live'} from ${stSortFrom()}`);
  if (isBoardScoreLive(TARGET_DATE)) {
    console.log(`BOARD SCORE book: ${morning.boardSource}, ${morning.boardWallets ?? 0} wallets on ${morning.boardSides ?? '—'} board sides`
      + ` · stakes ${boardScoreStakes() ? 'ON' : 'OFF (stamp only)'} from ${boardScoreFrom()}`
      + ` · spread raise ${boardSpreadRaises(TARGET_DATE) ? 'ON' : `OFF from ${boardSpreadRaiseOffFrom()}`}`);
    if (!(morning.boardWallets > 0)) {
      console.warn('BOARD SCORE book is empty. The rule sizes nothing new this scan and holds what it already did.');
    }
  }
  if (morning.trustedSource !== 'not_live') {
    console.log(`TRUSTED list: ${morning.trustedSource}, ML ${morning.trustedMl ?? 0} · spread ${morning.trustedSpread ?? 0} · total ${morning.trustedTotal ?? 0} wallets`
      + ` · profitable on 10+ bets in a sport: ML ${morning.countingMl ?? 0} · spread ${morning.countingSpread ?? 0}`
      + ` · spread records: ${morning.recordsSpread ?? 0} wallets`
      + ` · total sport records: ${morning.recordsTotalSport ?? 0} wallets, ${morning.listTotalSport ?? 0} up`
      + ` · total path ${trustedTotalOneSize(TARGET_DATE) ? `one size from ${trustedTotalOneSizeFrom()}, star ladder ${trustedTotalStarLadder(TARGET_DATE) ? 'ON' : 'OFF'}, lone wallet ${trustedTotalAlone(TARGET_DATE) ? '1u' : '2u'}` : 'steam ladder'}`);
    if (isSportDoorLive(TARGET_DATE)) {
      const bySport = Object.entries(morning.sportDoorSports || {})
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([sport, n]) => `${sport} ${n}`)
        .join(', ');
      console.log(`SPORT DOOR: ${morning.sportDoor ?? 0} wallets through, ${morning.sportDoorAdded ?? 0} the list had not trusted`
        + `${bySport ? ` (${bySport})` : ''}`);
    }
    if (morning.trustedMl > 0 && !(morning.recordsTotalSport > 0)) {
      console.warn('TRUSTED list carries no totals sport records. The trusted total path stakes no total this scan.');
    }
    if (morning.trustedMl > 0 && !(morning.recordsSpread > 0)) {
      console.warn('TRUSTED list carries no spread records. The trusted spread path passes this scan and the older spread rungs keep their stakes.');
    }
    if (!(morning.trustedMl > 0)) {
      console.warn('TRUSTED list did not build. v13 moneylines read the tier book and the trusted spread path passes this scan.');
    }
  }
  console.log(`TOTAL-MINI book: ${morning.totalMini ?? 0} wallets`);
  if (morning.source !== 'not_live') {
    const bets = morning.bets == null ? '?' : morning.bets;
    console.log(`TOP3-PICK ranks: ${morning.source}, ${morning.seats} top-3 seats from ${bets} bets since ${morning.since}`);
    console.log(`GAP-LEAD books: ${morning.source}, ${morning.gapWallets} wallets with 5+ market bets since ${morning.since}`);
  }
  const scanUFCKeys = new Set();
  for (const gk of groups.keys()) {
    const [sp, key] = gk.split('|');
    if (sp === 'UFC' && key) scanUFCKeys.add(key);
  }
  let polyUFCKeys = new Set();
  try {
    const poly = JSON.parse(readFileSync(join(PUBLIC, 'polymarket_data.json'), 'utf8'));
    polyUFCKeys = new Set(Object.keys(poly.UFC || {}));
  } catch { /* poly already logged in loadGameMetadata */ }
  const liveUFCKeys = new Set([...scanUFCKeys, ...polyUFCKeys]);

  // Needed by reconcileSide (spread lock-odds repair) AND createMissingLockedPicks.
  // Must load before the reconcile loop — TDZ crash if declared later
  // (2026-07-09: ReferenceError: Cannot access 'gameMeta' before initialization).
  const gameMeta = loadGameMetadata();
  console.log(`Loaded metadata for ${gameMeta.size} games (commenceTime + odds source)`);

  const scrubbedTotals = scrubNonFullGameTotals(groups, gameMeta);
  if (scrubbedTotals > 0) {
    console.log(`  ↳ scrubbed ${scrubbedTotals} non-full-game / far-alt TOTAL position(s) (F5, team total, 1H, …)`);
    let farLineKept = 0;
    for (const rows of farLineTotalsByGroup.values()) farLineKept += rows.length;
    if (farLineKept > 0) {
      console.log(`  ↳ ${farLineKept} of them full-game on a far line: off the board, counted by the trusted total path`);
    }
  }
  const scrubbedSides = scrubNonFullGameSides(groups, gameMeta);
  if (scrubbedSides > 0) {
    console.log(`  ↳ scrubbed ${scrubbedSides} period ML/spread position(s) (1Q/4Q/1H/2H, …)`);
  }

  // Load today's pick docs.
  const collections = ['sharpFlowPicks', 'sharpFlowSpreads', 'sharpFlowTotals'];
  const collectionWrites = new Map(); // colName → [{ docId, sideKey, patch }]
  const existingDocIds = new Set();   // `${col}|${docId}` of every existing pick (for create-missing pass)
  const stats = {
    examined: 0,
    skipped_not_locked: 0,
    skipped_completed: 0,
    skipped_t15: 0,
    wrote: 0,
    status_changes: 0,
    agsu_demoted_to_shadow: 0,
    agsu_promoted_to_locked: 0,
    agsu_hard_muted: 0,
    no_change: 0,
    created_missing: 0,
    ags_both_sides_refreshed: 0,
  };
  const changeLog = [];
  const censusLog = [];   // whitelist-visibility audit — one row per evaluated side, every cycle

  // Helper — extract commenceTime ms across all the storage shapes Firestore
  // returns (Timestamp, number, _seconds, Date, ISO string). Identical to
  // the path inside reconcileSide so the T-15 freeze gate matches per-side
  // and per-doc behaviour exactly.
  const commenceMs = (val) => {
    if (val == null) return null;
    if (typeof val === 'number') return val;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val._seconds === 'number') return val._seconds * 1000;
    if (val instanceof Date) return val.getTime();
    if (typeof val === 'string') return new Date(val).getTime();
    return null;
  };

  // Sport-day climate — live PENDING ∪ Locked-card FORs (sticky through tip).
  // Matches analysis: Sharp A on a 1pm lock counts for the whole sport-day.
  const todayPickDocsForClimate = []; // { col, pick }
  for (const col of collections) {
    const snap = await db.collection(col).where('date', '==', TARGET_DATE).get();
    for (const docSnap of snap.docs) {
      todayPickDocsForClimate.push({ col, pick: { _id: docSnap.id, ...docSnap.data() } });
    }
  }
  // Board score: today's cards by game and market, so a moneyline and a
  // spread on the same game can read each other.
  scanPickDocs = new Map();
  scanCreatedSides = new Map();
  scanBoardCards = new Map();
  for (const { col, pick } of todayPickDocsForClimate) {
    if (!pick?.sport || !pick?.gameKey) continue;
    const boardMkt = col === 'sharpFlowSpreads' ? 'SPREAD' : col === 'sharpFlowTotals' ? 'TOTAL' : 'ML';
    scanPickDocs.set(`${pick.sport}|${pick.gameKey}|${boardMkt}`, pick);
  }
  // Climate is a size overlay. Never let it kill lock create / reconcile.
  // 2026-08-30: unscoped walletProfiles here aborted the writer for the day.
  try {
    refreshClimateBySport({
      groups,
      pickDocs: todayPickDocsForClimate.map((x) => x.pick),
      walletProfiles,
    });
    const climateSummary = [...CLIMATE_BY_SPORT.entries()]
      .map(([sp, c]) => `${sp}:${c.color}(A${c.activeA}/AB${c.activeAB}/${c.pctABRoster}%)`)
      .join(' ');
    console.log(
      `climate turnout (gate ${isClimateTurnoutGateLive(TARGET_DATE) ? 'LIVE' : 'off'} `
      + `from ${CLIMATE_TURNOUT_GATE_FROM}; RED→×${0.5}; live∪locked): ${climateSummary || '—'}`,
    );
  } catch (err) {
    CLIMATE_BY_SPORT = new Map();
    console.warn(
      'WARNING: refreshClimateBySport failed — climate CAP skipped this cycle; lock writes continue:',
      err?.message || err,
    );
  }

  // Track docs that exist but have NO live (non-superseded) sides — "ghost"
  // docs. Without this guard, createMissingLockedPicks skips these docs
  // (because the docId is in existingDocIds) and the cron can never recover
  // them. Real-world incident 2026-05-09: Thunder ATS doc showed
  // sides:{} after a writer race; the cron silently skipped it for hours
  // and the LOCKED pick disappeared from the dashboard right before tip.
  const ghostDocIds = new Set();
  // Sides a PRESS-M flip left superseded — the create-missing pass must not
  // rebuild them while it adds the mirror side (`${col}|${docId}|${side}`).
  const pressMirrorSkipSides = new Set();
  const existingSideKeys = new Set();
  const existingSideUnits = new Map();
  const existingManualSides = new Set();
  // Stake as loaded, before this cycle's patches. The write below uses it
  // to drop a door / gap / top-3 side when the other side is already a play.
  const loadedPlay = new Map();
  for (const { col, pick } of todayPickDocsForClimate) {
      const mkt = col === 'sharpFlowSpreads' ? 'SPREAD' : col === 'sharpFlowTotals' ? 'TOTAL' : 'ML';
      const sides = pick.sides || {};
      // A doc is "ghost" if it has zero sides at all OR every side is
      // superseded (and not COMPLETED — a graded pick can have only
      // superseded sides legitimately). We let createMissingLockedPicks
      // re-evaluate by NOT adding it to existingDocIds.
      const sideEntries = Object.entries(sides);
      const liveSides = sideEntries.filter(([, sd]) => sd && !sd.superseded);
      for (const [k, sd] of sideEntries) {
        loadedPlay.set(`${col}|${pick._id}|${k}`, {
          units: sd && !sd.superseded && Number(sd.finalUnits) > 0 ? Number(sd.finalUnits) : 0,
          press: Number(sd?.v8_pressUnits) > 0 ? Number(sd.v8_pressUnits) : 0,
          rescuedBy: typeof sd?.v8_rescuedBy === 'string' ? sd.v8_rescuedBy : null,
        });
        const stakeable = sd && !sd.superseded && (
          sd.lockStage === 'LOCKED'
          || sd.lockStage === 'LEAN'
          || (sd.lockStage === 'SHADOW' && (sd.lock || sd.peak))
        );
        if (stakeable) {
          existingSideKeys.add(`${col}|${pick._id}|${k}`);
          const u = Number(sd.finalUnits);
          if (u > 0 && sd.lockStage !== 'SHADOW') existingSideUnits.set(`${col}|${pick._id}|${k}`, u);
          if (Number.isFinite(sd.manualStake) && sd.manualStake > 0) existingManualSides.add(`${col}|${pick._id}|${k}`);
        }
        if (sd && sd.superseded && sd.supersededReason === PRESS_M_SUPERSEDED_REASON) {
          pressMirrorSkipSides.add(`${col}|${pick._id}|${k}`);
        }
      }
      // An exited false doubleheader is not an empty doc to rebuild.
      // Ghost recovery was minting 2026-09-24_MLB_sdp_lad__2 back onto
      // tonight's board after we retired last night's $525 Dodgers ticket.
      const retired = pick.status === 'EXITED'
        || pick.lastAction === 'remove_false_doubleheader';
      const isGhost = !retired && pick.status !== 'COMPLETED' && liveSides.length === 0;
      if (isGhost) {
        ghostDocIds.add(`${col}|${pick._id}`);
        console.warn(`  ⚠ GHOST doc detected: ${col}/${pick._id} (${sideEntries.length} side(s), 0 live) — will let createMissingLockedPicks rebuild`);
      } else {
        existingDocIds.add(`${col}|${pick._id}`);
      }
      if (pick.status !== 'COMPLETED') {
        const meta = gameMeta.get(`${pick.sport}|${pick.gameKey}`) || {};
        const namePatch = {};
        const away = cleanStoredTeam(pick.away, meta.away);
        const home = cleanStoredTeam(pick.home, meta.home);
        if (away) namePatch.away = away;
        if (home) namePatch.home = home;
        for (const [sideKey, sd] of Object.entries(sides)) {
          if (!sd) continue;
          const fallback = sideKey === 'away' ? (away || meta.away) : sideKey === 'home' ? (home || meta.home) : null;
          const team = cleanStoredTeam(sd.team, fallback);
          const peakTeam = cleanStoredTeam(sd.peak?.team, fallback);
          const lockTeam = cleanStoredTeam(sd.lock?.team, fallback);
          if (team) namePatch[`sides.${sideKey}.team`] = team;
          if (peakTeam) namePatch[`sides.${sideKey}.peak.team`] = peakTeam;
          if (lockTeam) namePatch[`sides.${sideKey}.lock.team`] = lockTeam;
        }
        if (Object.keys(namePatch).length && !DRY_RUN) {
          await db.collection(col).doc(pick._id).update(namePatch);
          if (away) pick.away = away;
          if (home) pick.home = home;
          console.log(`  ↳ props name: ${col}/${pick._id} ${namePatch.away || pick.away} @ ${namePatch.home || pick.home}`);
        }
        const storedMs = commenceMs(pick.commenceTime);
        const freshMs = commenceMs(meta.commenceTime);
        const adopted = adoptedCommenceMs({
          status: pick.status, storedMs, freshMs, nowMs: now,
        });
        if (adopted != null) {
          const reopen = commenceMoveReopensLock(storedMs, adopted, now);
          pick.commenceTime = adopted;
          const timePatch = { commenceTime: adopted };
          if (reopen) {
            for (const [sideKey, sd] of Object.entries(sides)) {
              if (!sd || sd.status === 'COMPLETED') continue;
              if (sd.v8_ticketSealedAt != null) {
                delete sd.v8_ticketSealedAt;
                timePatch[`sides.${sideKey}.v8_ticketSealedAt`] = admin.firestore.FieldValue.delete();
              }
              if (sd.v8_lockBestAtT15 != null) {
                delete sd.v8_lockBestAtT15;
                timePatch[`sides.${sideKey}.v8_lockBestAtT15`] = admin.firestore.FieldValue.delete();
              }
            }
          }
          if (!DRY_RUN) await db.collection(col).doc(pick._id).update(timePatch);
          const fromIso = Number.isFinite(storedMs) ? new Date(storedMs).toISOString() : 'none';
          console.log(
            `  ↳ start moved: ${col}/${pick._id} ${fromIso} → ${new Date(adopted).toISOString()}`
            + (reopen ? ' (lock reopened)' : ''),
          );
        }
      }
      if (liveUFCKeys.size
          && String(pick.sport || '').toUpperCase() === 'UFC'
          && pick.status !== 'COMPLETED'
          && isUFCFlipAlias(pick.gameKey, { preferred: liveUFCKeys })) {
        const aliasPatch = {};
        for (const [sideKey, sd] of Object.entries(sides)) {
          if (!sd || sd.superseded || sd.status === 'COMPLETED') continue;
          aliasPatch[sideKey] = {
            superseded: true,
            supersededReason: 'ufc_flip_alias',
            supersededAt: now,
          };
        }
        if (Object.keys(aliasPatch).length && !DRY_RUN) {
          await db.collection(col).doc(pick._id).set(
            { sides: aliasPatch, lastWriteAt: now, lastAction: 'ufc_flip_alias' },
            { merge: true },
          );
          console.log(
            `  ↳ UFC flip alias ${col}/${pick._id} ${pick.gameKey}`
            + ` → ${canonicalUFCKey(pick.gameKey, { preferred: liveUFCKeys })}`,
          );
        }
        continue;
      }
      // Track sides reconcile superseded THIS cycle (v12 live side-flip) so we
      // can demote the doc to ghost below and rebuild the better side now.
      const newlySuperseded = new Set();
      for (const [sideKey, sd] of Object.entries(sides)) {
        if (!sd) continue;
        stats.examined++;
        const groupKey = `${pick.sport}|${pick.gameKey}|${mkt}`;
        const group = groups.get(groupKey) || [];
        const result = reconcileSide({
          sd, side: sideKey, pick, mkt, group, walletProfiles, now,
          force: FORCE,
          agsCalibration, isProvenFn, isHcEligibleFn, walletStatsFn, walletPriorStatsFn,
          gameMeta, sportWinnerBoards, clvLedger, qConvMuteThr, pathBlendPriors, expWinPriors,
        });
        if (!result.skipped && Number.isFinite(result.stakeUnits)) {
          sd.finalUnits = result.stakeUnits;
        }
        if (!result.skipped && result.board) {
          scanBoardCards.set(`${pick.sport}|${pick.gameKey}|${mkt}|${sideKey}`, result.board);
        }
        if (result.skipped) {
          if (result.reason === 'not_locked_or_lean' || result.reason === 'not_locked_or_lean_no_skill_drift') {
            stats.skipped_not_locked++;
          } else if (result.reason === 'completed') stats.skipped_completed++;
          else if (result.reason === 'within_t_minus_15') {
            stats.skipped_t15++;
            // One-shot ticket seal. From 2026-09-19: lock = the pending hero.
            // Spreads and totals keep that number and take the best American
            // on it. Flagged stays the vault/Poly peak. A notified Poly
            // receipt is still replaced by a book on the same number.
            // A number that already came from the shop stays put.
            const wantBestLock = isT15BestLockLive(pick.date || TARGET_DATE);
            const canSeal = !DRY_RUN && !sd.v8_ticketSealedAt && sd.peak
              && (sd.lockStage === 'LOCKED' || sd.lockStage === 'LEAN'
                || Number(sd.finalUnits) > 0);
            if (canSeal) {
              const peak = sd.peak || {};
              const lock = sd.lock || {};
              const flagged = sd.flagged && typeof sd.flagged === 'object'
                ? sd.flagged
                : flaggedSnapshotFromPeakLock(peak, lock);
              const pinnGame = gameMeta.get(`${pick.sport}|${pick.gameKey}`)?.pinnGame || null;
              const alreadySent = sd.lockAlertSentAt != null || !!sd.lockAlertMessageId;
              const lockIsPoly = /poly/i.test(`${lock.oddsSource || ''} ${lock.book || ''}`);
              const best = wantBestLock
                ? bestAvailableTicket({
                  pinnGame,
                  marketType: mkt,
                  side: sideKey,
                  flagged,
                })
                : null;
              const bestIsBook = !!(best
                && best.source === 't15_best_available'
                && !/poly/i.test(best.book || ''));
              // A notified receipt can still take a book on the same number.
              // A walk onto a different number after the push stays off —
              // the hero already moved, and the lock freezes that number.
              const alertShopped = lockIsT15Shop(lock);
              const useBest = wantBestLock && bestIsBook && !alertShopped
                && (Number.isFinite(best.line) || Number.isFinite(best.odds))
                && (!alreadySent || (lockIsPoly && notifiedLineHolds(best, lock)));
              // Tennis / CS2 / LoL have no book. The live Polymarket board is
              // the T-15 price. After first pitch that board is the match, so
              // a late cycle keeps the receipt instead of an in-play print.
              const metaNow = gameMeta.get(`${pick.sport}|${pick.gameKey}`) || null;
              const boardProb = sideKey === 'away' ? metaNow?.polyAwayProb
                : sideKey === 'draw' ? metaNow?.polyDrawProb
                : sideKey === 'home' ? metaNow?.polyHomeProb
                : null;
              const livePoly = booklessT15Shop({
                sport: pick.sport,
                marketType: mkt,
                boardProb,
              });
              const commence = commenceMs(pick.commenceTime);
              const pregame = !(Number.isFinite(commence) && now >= commence);
              const useLive = pregame && wantBestLock && !!livePoly && !alertShopped
                && (!alreadySent || (lockIsPoly && notifiedLineHolds(livePoly, lock)));
              const shop = useLive ? livePoly : (useBest ? best : null);
              const sealPatch = (alertShopped || (alreadySent && !shop))
                ? {
                  v8_ticketSealedAt: sd.v8_ticketSealedAt || now,
                  ...(wantBestLock ? { v8_lockBestAtT15: true, flagged } : {}),
                  lock: { ...lock, sealedAt: now },
                }
                : {
                  v8_ticketSealedAt: sd.v8_ticketSealedAt || now,
                  ...(wantBestLock ? { v8_lockBestAtT15: true, flagged } : {}),
                  lock: {
                    ...lock,
                    line: shop
                      ? (Number.isFinite(shop.line) ? shop.line : (lock.line ?? peak.line ?? null))
                      : (peak.line ?? lock.line ?? null),
                    odds: shop ? shop.odds : (peak.odds ?? lock.odds ?? null),
                    pinnacleOdds: shop
                      ? (shop.pinnacleOdds ?? lock.pinnacleOdds ?? peak.pinnacleOdds ?? null)
                      : (peak.pinnacleOdds ?? lock.pinnacleOdds ?? null),
                    team: shop && Number.isFinite(shop.line)
                      ? (lockTicketTeamLabel({
                        marketType: mkt,
                        side: sideKey,
                        line: shop.line,
                        fallbackTeam: peak.team || lock.team || null,
                      }) || peak.team || lock.team || null)
                      : (peak.team ?? lock.team ?? null),
                    book: shop ? (shop.book ?? lock.book ?? null)
                      : (peak.book ?? lock.book ?? null),
                    oddsSource: shop ? (shop.oddsSource ?? 't15_best_available')
                      : (peak.oddsSource ?? lock.oddsSource ?? null),
                    books: shop && shop.book === 'Polymarket'
                      ? [{ name: 'Polymarket', odds: shop.odds, line: null, sharp: true }]
                      : snapshotBookRail({
                        pinnGame,
                        marketType: mkt,
                        side: sideKey,
                        ticketLine: shop && Number.isFinite(shop.line)
                          ? shop.line
                          : (peak.line ?? lock.line ?? null),
                      }),
                    sealedAt: now,
                  },
                };
              const ref = db.collection(col).doc(pick._id);
              const wroteSeal = await db.runTransaction(async (tx) => {
                const freshSnap = await tx.get(ref);
                const freshSd = freshSnap.data()?.sides?.[sideKey] || {};
                if (freshSd.v8_ticketSealedAt || lockIsT15Shop(freshSd.lock)) return false;
                tx.set(ref, {
                  sides: { [sideKey]: sealPatch },
                  lastWriteAt: now,
                  lastAction: 'ticket_seal_at_t15',
                }, { merge: true });
                return true;
              });
              console.log(
                wroteSeal
                  ? (`  🔒 T-15 SEAL: ${col}/${pick._id} ${sideKey}`
                    + (useLive
                      ? ` — receipt ${lock.odds ?? '∅'} → board ${livePoly.odds} (Polymarket)`
                      : useBest
                      ? ` — flagged ${flagged.odds ?? '∅'}/${flagged.line ?? '∅'} → lock ${best.odds ?? '∅'}/${best.line ?? '∅'} (${best.book || 'best'})`
                      : alreadySent
                        ? ` — kept notified lock ${lock.odds ?? '∅'}/${lock.line ?? '∅'}`
                        : ` — lock ${lock.odds ?? '∅'}/${lock.line ?? '∅'} → peak ${peak.odds ?? '∅'}/${peak.line ?? '∅'}`))
                  : `  🔒 T-15 SEAL skipped ${col}/${pick._id} ${sideKey} — alert already wrote the shop`,
              );
            }
          } else if (result.reason === 'within_t_minus_15_needs_rescue') {
            // T-15 rescue write — reconcileSide flagged an undefined
            // finalUnits on a LOCKED/LEAN side at freeze. Stamp the
            // deterministic 0u/FADE mute so the grader doesn't mark
            // the pick tracked=true. See PIT@ATL bug 2026-06-07.
            stats.skipped_t15++;
            if (!DRY_RUN && result.rescuePatch) {
              const ref = db.collection(col).doc(pick._id);
              await ref.set(
                { sides: { [sideKey]: result.rescuePatch }, lastWriteAt: now, lastAction: 'finalUnits_rescue_at_freeze' },
                { merge: true },
              );
              console.warn(`  ↻ T-15 RESCUE: ${col}/${pick._id} ${sideKey} — forced finalUnits=0 + v8_agsTier=FADE (undefined at freeze)`);
            }
          }
          continue;
        }
        if (result.census) {
          censusLog.push({ col, docId: pick._id, side: sideKey, census: result.census });
        }
        if (!result.wrote) {
          stats.no_change++;
          continue;
        }
        if (result.agsuDemoted) stats.agsu_demoted_to_shadow++;
        if (result.agsuPromoted) stats.agsu_promoted_to_locked++;
        if (result.expectedReason === 'agsv12_mute_below_zero') stats.agsu_hard_muted++;
        if (result.changes.some(c => c.startsWith('status:'))) stats.status_changes++;
        stats.wrote++;
        changeLog.push({
          col, docId: pick._id, side: sideKey, sport: pick.sport,
          team: sd.peak?.team || (sideKey === 'away' ? pick.away : sideKey === 'home' ? pick.home : sideKey),
          changes: result.changes,
          live: result.live,
          expectedLockStage: result.expectedLockStage,
          expected: { status: result.expectedStatus, reason: result.expectedReason, tier: result.expectedTier, units: result.expectedUnits },
        });
        if (result.patch?.superseded === true) {
          newlySuperseded.add(sideKey);
          if (result.patch.supersededReason === PRESS_M_SUPERSEDED_REASON) {
            pressMirrorSkipSides.add(`${col}|${pick._id}|${sideKey}`);
          }
        } else if (result.patch?.superseded === false) {
          pressMirrorSkipSides.delete(`${col}|${pick._id}|${sideKey}`);
        }
        // Build write payload — always merge: true on the side.
        if (!collectionWrites.has(col)) collectionWrites.set(col, []);
        collectionWrites.get(col).push({
          docId: pick._id,
          payload: {
            sides: { [sideKey]: result.patch },
            lastSyncAt: now,
          },
        });
      }

      // ── Same-cycle v12 side-flip → ghost demotion ─────────────────────
      // If reconcile superseded the last live side(s) this cycle, the doc now
      // carries 0 live sides. Remove it from existingDocIds so the
      // create-missing pass (which runs AFTER the supersede writes commit)
      // rebuilds the live-best side from current positions THIS cycle, instead
      // of leaving the game with no pick for a full cron cycle.
      if (pick.status !== 'COMPLETED' && newlySuperseded.size > 0) {
        const remainingLive = liveSides.filter(([k]) => !newlySuperseded.has(k));
        if (remainingLive.length === 0 && existingDocIds.has(`${col}|${pick._id}`)) {
          existingDocIds.delete(`${col}|${pick._id}`);
          ghostDocIds.add(`${col}|${pick._id}`);
          const mirrorFlip = [...newlySuperseded].some((k) => pressMirrorSkipSides.has(`${col}|${pick._id}|${k}`));
          console.warn(`  ↻ ${mirrorFlip ? 'PRESS-M flip' : 'v12 side-flip'}: ${col}/${pick._id} — superseded [${[...newlySuperseded].join(', ')}]; create-missing will add the ${mirrorFlip ? 'mirror' : 'live-best'} side this cycle`);
        }
      }

      // ── Both-sides analytical sidecar refresh ─────────────────────────
      // Independent of reconcileSide. Documents both sides' AGS / HC
      // margin / Δw / Δq into doc-level `agsBothSides` every cycle
      // pre-T-15 so we can later analyze the side we DIDN'T pick. NEVER
      // consulted by lock-promote / sizing / grader paths — purely an
      // analytical record. Skipped post-T-15 (matches per-side freeze)
      // and on graded picks (already final).
      const ct = commenceMs(pick.commenceTime);
      const isFrozen = ct != null && now >= ct - T_MINUS_15_MIN_MS && !FORCE;
      const isCompleted = pick.status === 'COMPLETED';
      if (!isFrozen && !isCompleted) {
        const groupKey = `${pick.sport}|${pick.gameKey}|${mkt}`;
        const group = groups.get(groupKey) || [];
        const stamps = computeBothSidesAnalytics(
          group, mkt, pick.sport, walletProfiles, agsCalibration, isProvenFn, isHcEligibleFn, walletStatsFn, walletPriorStatsFn,
          { sportWinnerBoards, clvLedger, pickDate: pick.date || TARGET_DATE },
        );
        if (stamps) {
          stats.ags_both_sides_refreshed++;
          if (!collectionWrites.has(col)) collectionWrites.set(col, []);
          collectionWrites.get(col).push({
            docId: pick._id,
            payload: {
              agsBothSides: { ...stamps, updatedAt: now },
              lastSyncAt: now,
            },
          });
        }
      }
  }

  // Print change log.
  console.log(`\n── Per-side changes ──`);
  if (changeLog.length === 0) {
    console.log(`  (no changes — every pick already in canonical state)`);
  }
  for (const c of changeLog) {
    console.log(`\n${c.sport} ${c.col.replace('sharpFlow', '').toUpperCase()} ${c.team} (${c.docId} / ${c.side})`);
    if (c.live) {
      console.log(`  Live:     dw=${c.live.delta} dq=${c.live.qualityMargin} HC_m=${c.live.hcMargin} (HC ${c.live.hcConfFor}/${c.live.hcConfAg})`);
    }
    console.log(`  Expected: lockStage=${c.expectedLockStage || '∅'} · status=${c.expected.status}${c.expected.reason ? ` · ${c.expected.reason}` : ''} tier=${c.expected.tier} units=${c.expected.units}`);
    console.log(`  Changes:  ${c.changes.join(', ')}`);
  }

  // ── Whitelist census — the "were all whitelisted positions counted?" audit.
  // One line per evaluated side EVERY cycle (including no-change cycles):
  //   wd     = positions visible to the score (source: live | frozen | none)
  //   wl     = CONFIRMED/FLAT whitelist wallets for-against
  //   rank   = RANK-eligible (CONFIRMED/FLAT/WR50, ≥8 in-sport picks) backing-against
  //            [✓ marks a fired 2-for-0 rescue]
  //   sharp$ = best FOR-backer dollarRoi / mean picks.wr (proven-$ path inputs)
  //   →      = resulting stake tier + units this cycle
  // A 'frozen' wd source on a game with live money, or a rank slice that
  // undercounts wallets visible on the site, means positions are being lost
  // upstream (scan gap / stale prune / mis-graded position doc).
  console.log(`\n── Whitelist census (${censusLog.length} side(s)) ──`);
  for (const c of censusLog) {
    const cs = c.census;
    if (cs.skillOnly) {
      console.log(
        `  ${c.col.replace('sharpFlow', '').toUpperCase()} ${c.docId}/${c.side}: `
        + `SKILL-ONLY wd=${cs.wdCount} `
        + `E=${cs.edge == null ? '—' : Number(cs.edge).toFixed(1)} `
        + `net=${cs.net == null ? '—' : Number(cs.net).toFixed(1)} `
        + `tape=${cs.tape == null ? '—' : Number(cs.tape).toFixed(2)} `
        + `bucket=${cs.edgeNetBucket || '—'} `
        + `score=${cs.skillAgsV12 == null ? '—' : cs.skillAgsV12.toFixed(2)}`
      );
      continue;
    }
    const rankMark = cs.rankRescued ? ' ✓RESCUED' : (cs.rank?.qualifies ? ' (qualifies)' : '');
    const sharpRoi = Number.isFinite(cs.sharp?.maxQRoi) ? `${cs.sharp.maxQRoi.toFixed(1)}%` : '—';
    const sharpWr = cs.sharp?.meanPWr != null ? cs.sharp.meanPWr.toFixed(1) : '—';
    const sharpMark = cs.sharpRescued ? ' ✓RESCUED' : '';
    const unoppMark = cs.confirmedUnoppRescued
      ? ' ✓RESCUED'
      : (cs.confirmedUnopp?.qualifies ? ' (qualifies)' : '');
    const cm = cs.pathD?.contribMargin;
    const ms = cs.pathD?.maxShare;
    const pathDMark = cs.pathDRescued ? ' ✓RESCUED' : (cs.pathD?.qualifies ? ' (qualifies)' : '');
    console.log(
      `  ${c.col.replace('sharpFlow', '').toUpperCase()} ${c.docId}/${c.side}: `
      + `wd=${cs.wdCount}(${cs.wdSource}) wl=${cs.forW}-${cs.agW} hc=${cs.hcMargin} `
      + `rank=${cs.rank?.backing ?? '—'}-${cs.rank?.against ?? '—'}${rankMark} `
      + `sharp$=${sharpRoi}/wr${sharpWr}${sharpMark} `
      + `unopp=${cs.confirmedUnopp?.forSized ?? '—'}/${cs.confirmedUnopp?.agConfirmed ?? '—'}${unoppMark} `
      + `dissent=cm${cm == null ? '—' : cm.toFixed(1)}/ms${ms == null ? '—' : ms.toFixed(2)}${pathDMark} `
      + `→ ${cs.stakeTier || '∅'} ${cs.units}u (score=${cs.score == null ? '∅' : cs.score.toFixed(3)})`
    );
  }

  // Apply writes (unless dry run). Merge per-side patches into a single
  // payload per docId — Firestore batches keep only the LAST set() on a
  // given ref, so two sides of the same pick (home + away) would clobber
  // each other unless we coalesce up front.
  if (!DRY_RUN) {
    for (const [col, writes] of collectionWrites) {
      // Coalesce per-doc payloads. CRITICAL: we MUST NOT include `sides: {}`
      // in the final payload when there are no per-side patches for a doc.
      // Firestore's set({sides:{}}, {merge:true}) does NOT no-op the empty
      // map — it WIPES the entire `sides` field. That's how every doc with
      // an agsBothSides-only refresh ended up as a "ghost" (sides:{}) every
      // single cron cycle. Verified empirically 2026-05-09.
      const merged = new Map(); // docId → coalesced payload
      for (const w of writes) {
        const cur = merged.get(w.docId) || { lastSyncAt: 0 };
        if (w.payload.sides && Object.keys(w.payload.sides).length > 0) {
          if (!cur.sides) cur.sides = {};
          Object.assign(cur.sides, w.payload.sides);
        }
        // Doc-level analytical sidecar — last-write wins across the cycle.
        if (w.payload.agsBothSides) cur.agsBothSides = w.payload.agsBothSides;
        if ((w.payload.lastSyncAt || 0) > cur.lastSyncAt) cur.lastSyncAt = w.payload.lastSyncAt;
        merged.set(w.docId, cur);
      }
      // A door, gap, or top-3 side does not ship beside a side that already
      // has a ladder stake. Two ladder stakes are left as they are. Two
      // rung-only sides opened together are left as they are.
      const rungRescue = new Set([ML_DOOR_RESCUE_BY, GAP_LEAD_RESCUED_BY, TOP3_PICK_RESCUED_BY, T5_EDGE_BAND_RESCUED_BY]);
      const oppOf = { home: 'away', away: 'home', over: 'under', under: 'over' };
      const describe = (docId, side, patch) => {
        const loaded = loadedPlay.get(`${col}|${docId}|${side}`) || { units: 0, press: 0, rescuedBy: null };
        const press = patch && Number.isFinite(Number(patch.v8_pressUnits))
          ? Number(patch.v8_pressUnits)
          : loaded.press;
        const rescuedBy = patch && Object.prototype.hasOwnProperty.call(patch, 'v8_rescuedBy')
          ? (typeof patch.v8_rescuedBy === 'string' ? patch.v8_rescuedBy : null)
          : loaded.rescuedBy;
        const units = patch && Number.isFinite(Number(patch.finalUnits))
          ? Number(patch.finalUnits)
          : loaded.units;
        const board = rescuedBy === BOARD_SCORE_RESCUED_BY;
        // A star rescue is a rung too, whatever press the ladder stamped
        // on the card before the step that took it to 0.
        const star = rescuedBy === ML_STAR_RESCUED_BY;
        const pure = board || star || (rescuedBy !== TRUSTED_TOTAL_RESCUED_BY && (patch?.v8_t5EdgeBand === true || (!(press > 0) && (
          rungRescue.has(rescuedBy)
          || patch?.v8_mlDoorAction === 'rescue'
          || patch?.v8_gapLeadAction === 'rescue'
          || patch?.v8_gapLeadAction === 'boost'
          || patch?.v8_top3Pick === true
        ))));
        return { units, pure, board, star };
      };
      for (const [docId, payload] of merged) {
        const present = new Set(Object.keys(payload.sides || {}));
        const prefix = `${col}|${docId}|`;
        for (const key of loadedPlay.keys()) {
          if (key.startsWith(prefix)) present.add(key.slice(prefix.length));
        }
        const info = new Map([...present].map((side) => [side, describe(docId, side, payload.sides?.[side])]));
        const shipping = [...info.entries()].filter(([, d]) => d.units > 0);
        if (shipping.length < 2) continue;
        const ladder = shipping.filter(([, d]) => !d.pure);
        const rungs = shipping.filter(([, d]) => d.pure);
        if (!ladder.length || !rungs.length) continue;
        if (!payload.sides) payload.sides = {};
        for (const [side, described] of rungs) {
          const patch = payload.sides[side] || (payload.sides[side] = {});
          patch.finalUnits = 0;
          patch.v8_agsV12UnitsApplied = 0;
          patch.v8_agsUnitsApplied = 0;
          patch.v8_hcStakeTier = 'MONITORING';
          patch.v8_rescuedBy = admin.firestore.FieldValue.delete();
          patch.v8_mlDoorAction = 'hold';
          patch.v8_mlDoorReason = 'pick_against';
          if (described.board) {
            // A board score rescue sized before the other side took a
            // ladder stake this scan. The stamp follows the bet to 0.
            patch.v8_boardAction = 'PASS';
            patch.v8_boardRule = 'PASS';
            patch.v8_boardReason = 'ahead_pick_against';
            patch.v8_boardUnits = 0;
            patch.v8_boardUnitsRule = 0;
            patch.v8_boardApplied = false;
            patch.mutedBy = BOARD_SCORE_MUTED_BY;
            if (patch.health) patch.health = { ...patch.health, status: 'MUTED' };
            if (patch.lock) patch.lock = { ...patch.lock, units: 0, unitTier: unitTierLabel(0) };
            if (patch.peak) patch.peak = { ...patch.peak, units: 0, unitTier: unitTierLabel(0) };
            if (patch.v8_stSortAction === 'BOOST') {
              // The star sort's boost of that rescue goes with it.
              patch.v8_stSortAction = 'PASS';
              patch.v8_stSortReason = 'no_stake';
              patch.v8_stSortUnits = 0;
              patch.v8_unitsPreStSort = 0;
            }
          }
          if (described.star) {
            // A star rescue sized before the other side took a ladder
            // stake this scan. The stamp and the card follow the bet to 0.
            patch.v8_mlStarAction = 'PASS';
            patch.v8_mlStarReason = 'strong_pick_against';
            patch.v8_mlStarUnits = 0;
            patch.mutedBy = ML_STAR_HOLD_MUTED_BY;
            patch.health = { ...(patch.health || {}), status: 'MUTED' };
            patch.lock = { ...(patch.lock || {}), units: 0, unitTier: unitTierLabel(0) };
            patch.peak = { ...(patch.peak || {}), units: 0, unitTier: unitTierLabel(0) };
            if (patch.v8_mlSortAction === 'BOOST') {
              // The pile sort's boost of that rescue goes with it.
              patch.v8_mlSortAction = 'PASS';
              patch.v8_mlSortReason = 'no_stake';
              patch.v8_mlSortUnits = 0;
              patch.v8_unitsPreMlSort = 0;
            }
          }
          if (patch.v8_mlConsensusAction === 'UP' || patch.v8_mlConsensusAction === 'HOLD') {
            // The consensus tier's size on a rung held here goes with it.
            patch.v8_mlConsensusReason = patch.v8_mlConsensusAction === 'UP' ? 'four_plus_no_stake' : 'under_four_no_stake';
            patch.v8_mlConsensusAction = 'PASS';
            patch.v8_mlConsensusUnits = 0;
            patch.v8_unitsPreMlConsensus = 0;
          }
          const opp = oppOf[side];
          console.log(`  OPP hold: ${col}/${docId} ${side} (pick on ${opp})`);
        }
      }
      const docPayloads = [...merged.entries()].map(([docId, payload]) => ({ docId, payload }));
      const BATCH_SIZE = 400;
      for (let i = 0; i < docPayloads.length; i += BATCH_SIZE) {
        const chunk = docPayloads.slice(i, i + BATCH_SIZE);
        const batch = db.batch();
        for (const w of chunk) {
          const ref = db.collection(col).doc(w.docId);
          batch.set(ref, w.payload, { merge: true });
        }
        await batch.commit();
      }
      const sideCount = writes.length;
      const docCount = docPayloads.length;
      console.log(`\nWrote ${sideCount} side(s) across ${docCount} doc(s) to ${col}`);
    }
  }

  // ── Create-missing pass ────────────────────────────────────────────────
  // Scan every (sport|gameKey|mkt) group of sharp_action_positions and
  // write a fresh pick doc for any side that passes the v7.5 floor but
  // doesn't have an existing doc. Closes the "browser-only writer" gap.
  // gameMeta already loaded above (shared with reconcileSide).
  console.log(`\n── Create-missing pass ──`);
  const cm = await createMissingLockedPicks({
    db, groups, walletProfiles, agsCalibration, isProvenFn, isHcEligibleFn,
    walletStatsFn, walletPriorStatsFn,
    existingDocIds, gameMeta, now,
    dryRun: DRY_RUN, force: FORCE,
    sportWinnerBoards,
    clvLedger,
    qConvMuteThr,
    pathBlendPriors,
    expWinPriors,
    skipSides: pressMirrorSkipSides,
    existingSideKeys,
    existingSideUnits,
    existingManualSides,
  });
  stats.created_missing = cm.created.length;
  if (cm.created.length === 0) {
    console.log(`  No missing locked picks to create.`);
  } else {
    for (const c of cm.created) {
      const agsLabel = c.ags != null ? c.ags.toFixed(2) : '∅';
      const stakeLabel = c.hcStakeTier ? ` stake=${c.hcStakeTier}` : '';
      console.log(`  + ${c.col.replace('sharpFlow', '').toUpperCase()} ${c.docId} / ${c.side} (${c.team}) — route=${c.route}  AGS-U=${agsLabel} (proven=${c.agsTotal})  stars=${c.peakStars} units=${c.peakUnits}u${stakeLabel}`);
    }
  }
  if (cm.skipped.length > 0) {
    const reasonCounts = cm.skipped.reduce((m, s) => { m[s.reason] = (m[s.reason] || 0) + 1; return m; }, {});
    console.log(`  Skipped: ${Object.entries(reasonCounts).map(([r, n]) => `${r}=${n}`).join(', ')}`);
    const q1Skips = cm.skipped.filter((s) => String(s.reason || '').startsWith('q1_force'));
    for (const s of q1Skips.slice(0, 12)) {
      console.log(`    Q1-force skip: ${s.docId}${s.side ? `/${s.side}` : ''} reason=${s.reason}`);
    }
  }

  console.log(`\n── Summary ──`);
  console.log(`  Sides examined:           ${stats.examined}`);
  console.log(`  Skipped (not locked/lean):${stats.skipped_not_locked}`);
  console.log(`  Skipped (completed):      ${stats.skipped_completed}`);
  console.log(`  Skipped (T-15 freeze):    ${stats.skipped_t15}`);
  console.log(`  No change needed:         ${stats.no_change}`);
  console.log(`  Wrote canonical state:    ${stats.wrote}`);
  console.log(`    of which status flips:  ${stats.status_changes}`);
  console.log(`    AGS-U → SHADOW (hidden): ${stats.agsu_demoted_to_shadow}`);
  console.log(`    AGS-U → LOCKED (shown):  ${stats.agsu_promoted_to_locked}`);
  console.log(`    AGS-U hard mutes (q20):  ${stats.agsu_hard_muted}`);
  console.log(`  Created-missing pass:     ${stats.created_missing} new pick doc(s)`);
  console.log(`  agsBothSides refreshed:   ${stats.ags_both_sides_refreshed} doc(s) (analytical sidecar)`);
  console.log(`\n${DRY_RUN ? '[DRY RUN] No writes performed.' : 'Done.'}\n`);
}

main().catch(err => { console.error('Fatal:', err); process.exit(1); });
