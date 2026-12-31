# Stake paths & unit sizing (production)

_Status: **LIVE** · stack `v12abcde` + **tape** (2026-07-15) + **EDGE/net Path C** (2026-07-19) + **EDGE band size on A/C** (2026-07-20; **mute&lt;7 / ×0.75** from 2026-07-22)_  
_Code: `scripts/syncPickStateAuthoritative.js` · HC ladder: `src/lib/ags.js` (`agsV12HcStake`) · tape: `src/lib/walletClvSkill.js`_  
_Related: [`TAPE_SIZING.md`](./TAPE_SIZING.md) · [`SKILL_FEATURES.md`](./SKILL_FEATURES.md) · [`WINNER_ALIGN_IMPLEMENTATION.md`](./WINNER_ALIGN_IMPLEMENTATION.md) · **[`HARD_AND_PROVEN_WEEK_2026-09-26.md`](./HARD_AND_PROVEN_WEEK_2026-09-26.md)** (HARD+ overlays + Door 2 Proven, 2026-09-24…26)_

---

## TRUSTED TOTAL PATH, ONE SIZE AND THE STAR LADDER — 2u on every count-ahead total with a steam read under 8%, 3u with one totals star, 4u with two, from 2026-12-31

_Code: `src/lib/trustedTotalPath.js` (`trustedTotalOneSize`, `trustedTotalRung`) · wired in `scripts/syncPickStateAuthoritative.js` (startup log line and comments only; the two path calls and the side-opening call already pass the pick date) · tests `src/lib/trustedTotalPath.test.js` · research `research/skill/362a_rule_review.py` (every live rule), `363a_total_gate.py` (the period the ladder was built on against the live days, and the replay), `364a_total_strong.py` (moneyline star and skilled-wallet labels), `366a_total_stars.py` / `366b_earlier.py` / `367a_two_stars.py` (totals stars) · live-function replays `research/skill/365a_parity.mjs`, `369a_parity.mjs`_

**The change (Dale's call, 2026-12-31).** A total where the list wallets are ahead by 1 or more and the first-sight steam read is under 8% is **2u**. The 1% steam floor, the 3u unopposed rung, and the records test on an opposed side are gone. The stamp reads `v8_trustedTotalAction = STAKE`, `v8_trustedTotalReason = ahead_read`, `v8_trustedTotalRung = 2`.

| Stake | Cell | Reason stamp |
| --- | --- | --- |
| 2u | count ahead by 1 or more, steam read under 8% (flat, against, or shortened; opposed or not) | `ahead_read` |
| 3u | the 2u cell with one totals star on the side and none on the other | `ahead_read_star` |
| 4u | the 2u cell with two or more totals stars on the side and none on the other | `ahead_read_two_stars` |
| 0 | count not ahead | `behind`, `not_ahead`, `no_list_wallet` |
| 0 | no first-sight steam read | `no_open_read` |
| 0 (1u rung, stamped only) | steam 8% or more, no list wallet on the other side | `heavy_steam_stamp_only` |
| 0 | steam 8% or more with a list wallet on the other side | `heavy_steam_opposed` |
| 0 | no price, juicier than −425, a manual stake on the other side | `no_price`, `juice`, `manual_against` |

**What does not change.** The count gate, the no-read zero, the 8% rung, the price checks, the side-opening rule (the path opens and locks a side it stakes), and the mute of a side the path staked on an earlier scan and no longer stakes. After the path: the board score (NHL / NBA / NFL / CFB totals read level or behind → 0), the early move mute, and the star sort (+1u on a staked total with a moneyline star on the side; a list-path stake with no star is left). Manual stake, operator kill, and the T-15 freeze win as before. A pick dated before 2026-12-31 still reads the steam ladder below.

**Evidence** (research step 363). Count ahead by 1 or more, flat 1u. The period the ladder was built on (`t49_sides.json`, NBA / NFL / CFB / NHL / CBB, Sep 1 → Nov 21, 2,934 sides, fair price plus 2.2 points of vig) against the cards since (Nov 23 → Dec 30, 637 graded total cards, lock price):

| First-sight steam | Built on | Live | Both |
| --- | --- | --- | --- |
| 1% up to 8% (the old gate) | 110-71, +27.1u | 68-66, −1.5u | 178-137 |
| under 1% (the old gate's zero) | 109-111, −10.7u | 74-52, +19.9u | 183-163 |
| the two together | 219-182, +16.4u (54.6%) | 142-118, +18.3u (54.6%) | 361-300, +2.5 swings |
| no read (still 0) | 128-156, −35.5u | 46-59, −16.8u | 174-215 |
| 8% or more (still 0) | 26-17, +4.9u | 12-9, +1.6u | 38-26 |

The old gate by period: 6-1 · 41-27 · 63-43 built on (Sep, Oct, Nov 1–21), then live 38-29 · 12-9 · 13-14 · 5-14 (Nov 23–Dec 12, Dec 13–18, 19–24, 25–30). Under 1%: 6-8 · 43-33 · 60-70, then 39-35 · 7-3 · 17-9 · 11-5. By sport, old gate | under 1%: NBA 35-21 | 45-42 built on, 15-20 | 34-17 live · CFB 41-18 | 32-35, then 4-5 | 2-4 · CBB 10-9 | 14-12, then 30-20 | 30-27 · NHL 17-16 | 6-3, then 13-16 | 3-2 · NFL 7-7 | 12-19, then 6-5 | 5-2.

| Ladder cell, any read under 8% | Built on | Live |
| --- | --- | --- |
| No tracked wallet against (the 3u rung) | 65-43 | 30-35 |
| Opposed, records ahead by 1 or more (the 2u rung) | 82-71 | 75-60 |
| Opposed, records short (0) | 72-68 | 37-23 |

No steam split and no cell was ahead in both periods. The whole group was, at the same win rate.

**Replay on the live total book** (`363a_total_gate.py`, Nov 23 → Dec 30, the board score applied from Dec 1 and the early move mute from Dec 8; the replay of the ladder as it is matches the book as it ran on 637 of 637 cards):

| Total book | Cards | Record | Units | By period | Worst day |
| --- | --- | --- | --- | --- | --- |
| As it ran | 98 (2.6 a day) | 53-45 | +7.5u on 231u | +7.3 · +10.3 · −5.8 · −4.3 | −11.2u |
| One size, 2u | 181 (4.9 a day) | 100-81 | +26.9u on 362u | +16.7 · +7.9 · +1.1 · +1.1 | −10.0u |

Better on 19 days, worse on 11. By sport the change is NBA +14.5u · CBB +5.8u · CFB +3.8u · NFL −2.1u · NHL −2.6u. Totals the path staked and then pulled when a new wallet took the middle read under 1% went 8-0; those pulls end.

**The shipped function on those cards** (`365a_parity.mjs`). With no date it gives the stamped ladder reason on 637 of 637. With the one-size date it gives the replay's stake on 637 of 637: 260 sides staked before the price check and the cuts, against 111.

**The star ladder (Dale's call, 2026-12-31).** A totals star is a wallet at level 1.5 or more (`TRUSTED_TOTAL_STAR_LEVEL`) on its own totals in the sport: the sport record the list already carries (`trustedSportRecord('TOTAL', …)`, the sum of won minus price over the root of the summed price variance, 10 or more graded totals in the sport dated before the morning). Trusted or not, up in units or not. On a side the one size stakes, with no totals star on the other side, one star is 3u and two or more is 4u. A star opens nothing: a side with the count level or behind, no read, or 8% steam stays at 0 whatever stars are on it. The stars on both sides are stamped on every total the path looks at (`v8_trustedTotalStars`, `v8_trustedTotalStarsAgainst`). The star sort's +1u for a moneyline star still runs after the path, to its own 4u cap.

Research steps 366 and 367. The count-ahead group with a read under 8%, totals stars on the side and none against, flat 1u; the earlier column is the period before the path with the wallets on each side rebuilt from their tickets:

| Totals stars on the side | Earlier, Sep 1 → Nov 21 | Live, before the cuts | Live, the one-size book after the cuts |
| --- | --- | --- | --- |
| None | 147-123, +9.8u | 68-62, +2.5u | 49-47, −1.8u |
| One | 50-38, +7.6u | 43-43, −1.4u | 28-23, +4.0u |
| Two or more | 9-5, +2.9u | 12-7, +4.6u | 12-6, +5.6u |

Two or more after the cuts by period: 6-3 · 1-0 · 3-1 · 2-2. By sport: CBB 5-3 · NBA 4-2 · NFL 2-0 · NHL 1-0 · CFB 0-1. At stricter bars two stars still led (level 2 on 10+: 5-2 then 7-2; level 1.5 on 20+: 3-1 then 9-6); at level 1.0 it did not (14-9 then 19-21). A star on the other side is not a cut (9-15 earlier, 8-4 live).

| Total book, Nov 23 → Dec 30, cuts kept | Units | By period | Worst day |
| --- | --- | --- | --- |
| As it ran | +7.5u on 231u | +7.3 · +10.3 · −5.8 · −4.3 | −11.2u |
| One size, 2u | +26.9u on 362u | +16.7 · +7.9 · +1.1 · +1.1 | −10.0u |
| One size and the star ladder | +42.0u on 443u | +21.9 · +8.5 · +6.9 · +4.7 | −11.0u |

CBB alone: as it ran 38 cards, 24-14, +17.1u on 99u (its 3u cards 12-11, +0.5u on 69u; its 2u cards 12-3, +16.6u on 30u); one size 97 cards, 56-41, +22.9u on 194u.

The wallets themselves: a wallet that reached level 1.5 on 10+ totals in a sport went 1,068-1,023 on its later totals there (CBB 197-176, NHL 97-74, NBA 457-450, NFL 81-80, CFB 236-243). The level does not carry far on a wallet's own tickets; the lift is on our count-ahead cards.

`369a_parity.mjs`: the shipped function gives the replay's stake on 637 of 637 cards with the research star counts (155 sides at 2u, 86 at 3u, 19 at 4u before the price check and the cuts), and the one size on 637 of 637 with the ladder switched off.

**What is not proven about the ladder.** Two stars is 33 cards over both periods. One star did not beat no star on the live cards before the cuts, and is the rung to drop first. Outside the count-ahead group two stars went 3-11. The bar was picked after six versions were read. The research level is built from each wallet's tickets and the live one from the list's graded bets: the sum of levels on a side agrees within 0.5 on 438 of 637 cards (correlation 0.89) and the live sum runs lower (+0.99 against +1.28), so the live ladder will reach 3u and 4u on somewhat fewer cards than the replay.

**Ladder rollback.** Env `TRUSTED_TOTAL_STAR_LADDER=0`, or `TRUSTED_TOTAL_STAR_LADDER_DEFAULT = false`. Every staked total is 2u on the next scan.

**Moneyline star and skilled wallets** (research step 364, the 260 group cards, flat 1u). These do not pick the stronger totals, and the path does not size on them:

| Label on the side | With it | Without it |
| --- | --- | --- |
| A moneyline star in the sport, none against | 18-20, −2.6u | 123-94, +24.1u |
| A totals star at the moneyline bar (level 2+ on 30+ of its totals in the sport) | 9-8, +0.9u | — |
| A skilled wallet for, none against | 33-39, −8.3u | skilled against, none for: 35-12, +22.3u |
| Count ahead by 1 · 2 · 3 or more | 72-62 · 33-26 · 37-30 | — |

The star sort's +1u still lands on a staked total with a moneyline star. On the group after the cuts that is 25 cards, 14-11, +2.5u on 25u (NBA 5-1, CBB 6-9).

**What is not proven.** The one size was read on the same 38 days it was replayed on, and three quarters of the gain is the NBA. On the period the ladder was built on, path only, one size is 219-182, +32.7u on 802u (+3.7 · +35.8 · −6.8) against the ladder's 81-42, +79.4u on 304u, and that is the period the ladder was fitted to. The group is about 2.5 luck swings over both periods and was 16-19 on Dec 25–30. Total stake rises by about 57%. The replay applies the board score and the early move mute only from the dates they have stamps, and does not add the star sort's +1u. The skilled-wallet list was read off the moneyline card stamps of Dec 19–30 and applied to the whole window.

**Rollback.** Env `TRUSTED_TOTAL_ONE_SIZE=0` on the sync workflows, or `TRUSTED_TOTAL_ONE_SIZE_DEFAULT = false`. The steam ladder sizes again on the next scan. `TRUSTED_TOTAL_ONE_SIZE_FROM` (constant or env, `YYYY-MM-DD`) moves the first date.

**Merge day.** On the first scan after the merge a pending total the steam ladder staked at 3u goes to 2u unless it carries a totals star, a count-ahead total the 1% floor held at 0 is staked at 2u to 4u if the board score and the early move leave it, and a staked total with stars goes to 3u or 4u, unless it is inside T-15.

---

## BOARD SCORE, SPREAD RAISE OFF — the board score no longer raises a spread, from 2026-12-31

_Code: `src/lib/boardScore.js` (`boardSpreadRaises`, `applyBoardScore`) · wired in `scripts/syncPickStateAuthoritative.js` (startup log line only; the rule call is unchanged) · tests `src/lib/boardScore.test.js` · research `research/skill/358a_board_scorecard.py` (the designed window against the live days) · live-function replay `research/skill/360a_parity.mjs`_

**The change (Dale's call, 2026-12-31).** On a spread the board score read as ahead (the team read), the stake stays as the trusted spread path left it. There is no 3u floor and no 1u rescue. The stamp reads `v8_boardAction = PASS`, `v8_boardReason = ahead_no_raise`.

**What does not change.** The spread cut (team read behind → 0), the split guard, the 6u team cap, and every moneyline and total action. The read is still stamped on every spread. Manual stake, operator kill, and the T-15 freeze win as before.

**Knock-on.** The spread and total star sort (`stSort.js`) boosts a staked spread with a moneyline star on the side. A spread the board used to rescue is now at 0, and a star never rescues a card at 0, so that boost no longer lands on a board rescue. Its cancel of a no-star spread rescue has nothing left to cancel on spreads; it still runs on totals.

**Evidence** (research step 358; NHL / NBA / NFL / CFB). The window the rule was designed on (Oct 20 → Nov 30, the 1,755 graded cards the shipped module matched) against the days it ran live (Dec 1 → Dec 29, the stamps on 1,019 graded sides). Every graded side the rule read as ahead, flat 1u at the card price:

| Market | Designed on | Live | Win rate |
| --- | --- | --- | --- |
| Moneyline | 141-92, +44.6u | 87-58, +15.3u | 60.5% → 60.0% |
| Spread (team read) | 95-64, +26.6u | 21-34, −15.6u | 59.7% → 38.2% |
| Total | 92-59, +27.7u | 31-37, −7.7u | 60.9% → 45.6% |

Spread ahead by period: 69-45 · 26-19 designed, then live 9-8 · 2-6 · 6-7 · 4-13 (Dec 1–12, 13–18, 19–24, 25–29). By sport, designed → live: NBA 26-10 → 7-12 · NHL 17-12 → 10-9 · NFL 12-10 → 3-9 · CFB 40-32 → 1-4. Dec 30 added 0-3.

| Spread action | Designed on | Live |
| --- | --- | --- |
| Rescue, as staked | 65-42, +20.3u on 107u | 15-23, −10.9u on 39u |
| Floor, the units added | 21-13, +8.9u on 46u | 0-4, −7.0u on 7u |
| Cut, the stake removed (kept) | 25-28, −19.7u on 132u | 12-11, +5.1u on 62u |

**The live function on the December cards** (`360a_parity.mjs`, 268 graded pool-sport spread sides Dec 1 → Dec 30, each card's stamped read and ladder stake). With the rollback on it reproduces the stamped rule on 268 of 268. With the raise off, 49 rescues and 7 floors become `PASS` at the ladder's stake and no other rule changes. On the book as it ran: **+19.9u on 48u less stake** (+2.1 · +2.5 · +1.2 · +14.1 by period, the last one Dec 25–30), better on 17 days, worse on 7, worst day −1.4u. Most of that is already live: from 2026-12-29 the star sort cancels a spread rescue with no star (14-22, −9.3u on 36u of the rescues above). What this change adds on top is the floor (0-4, −7.0u) and the star-boosted rescues (0-2, −4.0u on 4u since Dec 29), about six cards a month.

**What is not proven.** The live window is 30 days and 58 ahead spreads. It shows the designed result did not carry to spreads; it does not show ahead spreads will keep losing at this rate. The replay reads each card at its last stored state and does not rebuild the split guard or the team cap, so a card those took to 0 is counted at the stake it ended with.

**Rollback.** Env `BOARD_SCORE_SPREAD_RAISE=1` on the sync workflows, or `BOARD_SCORE_SPREAD_RAISE_DEFAULT = true`. The floor and the rescue come back on the next scan. `BOARD_SCORE_SPREAD_RAISE_OFF_FROM` (constant or env, `YYYY-MM-DD`) moves the first date.

**Merge day.** A spread the board raised earlier on the merge date goes back to the ladder's stake on the first scan after the merge, unless it is inside T-15. A moneyline on the other team that was waiting behind that spread settles one scan later.

---

## SPREAD AND TOTAL STAR SORT — staked spreads and totals sorted by the moneyline star on the side, last step, from 2026-12-29

_Code: `src/lib/stSort.js` (rule, star read, stamp) · the star level in `src/lib/trustedList.js` (`mlStarLevel`) · wired in `scripts/syncPickStateAuthoritative.js` (reconcile + create, last on a spread or a total; the write guard that drops a board rescue drops its boost with it) · `src/lib/boardScore.js` (`boardStoredCard`: a rescue this rule cancelled does not hold the other team's card) · tests `src/lib/stSort.test.js` · research `research/skill/344a_st_levels.py`, `344b_st_gates.py`, `344d_earlier.py`, `344e_sport.py` · live-function replay `research/skill/345b_parity.mjs`_

**Why.** Staked spreads and totals as they ran, Nov 20 – Dec 27: 121-103, +18.0u on 487.5u (spreads 70-59, +12.7u on 264u; totals 51-44, +5.2u on 223u). Dale's call on Dec 29: lean into the star on spreads and totals the way the moneyline pile sort does.

**The rule.** A star is a wallet holding the card's own market (this spread, or this total on any line of the full game) whose **moneyline** level in the sport is 2 or more on the morning list, trusted or not. A wallet holding both sides counts on neither. Every sport a spread or total card is written in.

| Group | Card | What happens |
| --- | --- | --- |
| STAR | Staked, a star on the side, no star against | **+1u**, to at most 4u, under the dog cap. On a spread, the moneyline on the same team plus the spread stay at or under the 6u team cap. Never lowers a stake |
| NO_STAR | Staked, no star on the side, and the stake did not come from the trusted list path (stake tier `LIST-SPREAD` / `LIST-TOTAL`). Today that is a board score rescue | **0**, and the card keeps grading |
| NO_STAR | Staked by the trusted list path, no star on the side | Left |
| BOTH | A star on the side and a star against | Left |
| — | A card at 0 | Left. A star never opens a card |

**Order.** Last on a spread and on a total, after the trusted list path, the board score, and the early move mute, because it reads the stake they leave. A new card is written with the boost or the cancel. When the write guard drops a board rescue because the other side took a ladder stake in the same scan, the boost goes with it. A rescue this rule cancelled reads as no stake to the board score's split guard, so it does not take the other team's moneyline down with it.

**What always wins.** Manual stake, operator kill, and the T-15 freeze. A morning the list did not build, or carries no level, moves nothing (`EXEMPT`, no stamp). Moneylines are not read.

**Where it came from (staked spreads and totals as they ran, Nov 20 – Dec 12 | Dec 13 – 18 | Dec 19 – 24 | Dec 25 – 27).**

| Pile | Cards | Record | Units | By period |
| --- | --- | --- | --- | --- |
| A moneyline star on the side, none against | 30 | 24-6 | +29.5u on 62u | +23.4 / +6.1 / 0.0 / 0.0 |
| List path, no star: spreads | 71 | 40-31 | +14.3u on 181u | +17.1 / +2.7 / −3.1 / −2.5 |
| List path, no star: totals | 52 | 27-25 | −1.7u on 133u | −2.9 / +5.0 / −1.8 / −2.0 |
| Other paths, no star | 71 | 30-41 | −24.1u on 111.5u | −6.7 / −3.3 / −4.2 / −10.0 |
| — of those, board score rescues | 59 | 24-35 | −18.6u on 84u | −1.2 / −3.3 / −4.2 / −10.0 |

The star cards: spreads 11-3, totals 13-3; NBA 7-1, CBB 6-2, CFB 3-1, NFL 5-1, NHL 3-1; 13 on the spread list path, 7 on the total list path, 10 board rescues (8-2). The live function on the 1,199 graded spread and total sides gives the replay's answer on every card (`345b_parity.mjs`):

| | Cards | Nov 20 – Dec 12 | Dec 13 – 18 | Dec 19 – 24 | Dec 25 – 27 | Era |
| --- | --- | --- | --- | --- | --- | --- |
| Boost +1u, 4u at most | 28 (22-6) | +10.4u | +3.3u | 0.0u | +1.1u | +14.7u on 28u more |
| Cancel | 71 (30-41) | +6.7u | +3.3u | +4.2u | +10.0u | +24.1u on 111.5u less |
| Both | 99 | +17.0u | +6.5u | +4.2u | +11.1u | +38.8u on 83.5u less staked |

+18.0u on 487.5u becomes +56.8u on 404u. Better on 20 days, worse on 10; the change's worst day −1.8u. By market: spread boost 12 cards (9-3) +5.3u, spread cancel 44 (19-25) +12.2u on 55.5u less; total boost 16 (13-3) +9.5u, total cancel 27 (11-16) +11.9u on 56u less. 18 boosts end at 3u, 6 at 2u, 4 at 4u.

**What is not proven.** The piles were read on the same cards the rule was replayed on: 30 star cards and 71 cancel cards over 38 days. Twelve of the 71 came from paths that last staked a spread or a total on Nov 21 (SPREAD-STEAM, TRUST-S, STEAM-C, PRESS, TOTAL-MINI); the 59 board score rescues (from Dec 1) were level through Dec 12 (12-12) and are 12-23 since, so the cancel that still fires is a Dec 13 – 27 result. The earlier book (Oct 6 – Nov 19) had two star cards and says nothing. The replay's levels were rebuilt from the wallets' own tickets with the same 30-bet, level-2 bar, not read from each morning's list, and the live level still carries the tickets stored at 50 cents. The replay did not apply the 6u team cap, so a live spread boost can be smaller. What was tested and did not carry, and is not in the rule: a star built on spread bets (next spread bets 59-66) or on total bets (181-161, all of it baseball; 37-43 since Nov 20); two or more trusted wallets on the side (spread sides 90-79 against 80-87 with one and 118-99 with none); the star as a rescue of a card at 0 (67-79 on the sides we did not stake). The scan script wiring was checked statically and by tests of the rule; it was not run end to end against the live database.

**Stamps.** On every spread and total side the rule reads. `v8_stSortAction` (BOOST / CANCEL / PASS) · `v8_stSortReason` (`star`, `no_star`, `list_path_left`, `star_both_sides`, `no_stake`, `boost_at_cap`, `boost_*` / `cancel_*` + `manual_stake`, `operator_kill`, `stamp_only`) · `v8_stSortGroup` (STAR / BOTH / NO_STAR) · `v8_stSortStars` (the stars on the side) · `v8_stSortUnits` · `v8_unitsPreStSort`. A cancelled card carries `mutedBy: st-sort` and the health reason `st_sort:no_star`.

**Rollback.** Set env `ST_SORT_STAKES=0` on the sync workflows, or `ST_SORT_STAKES_DEFAULT = false`. The group keeps stamping and no stake moves. One half alone: `ST_SORT_BOOST=0` or `ST_SORT_CANCEL=0` (or the `_DEFAULT` constants).

---

## MONEYLINE PILE SORT — the 1u to 3u single-wallet moneylines sorted by the star on the side, last step, from 2026-12-29

_Code: `src/lib/mlSort.js` (rule, stamp) · the star level and the trusted count in `src/lib/trustedList.js` (`mlStarSideLevels`, `mlStarLevel`, `trustedSideCount`) · wired in `scripts/syncPickStateAuthoritative.js` (reconcile + create, after the star sort; the write guard that drops a star rescue drops its boost with it) · tests `src/lib/mlSort.test.js` · research `research/skill/341a_pile.py`, `341b_pile2.py`, `342a_reprice.py`, `343a_sort_live.py` · live-function replay `research/skill/343b_parity.mjs`_

**Why.** Staked moneylines Nov 20 – Dec 27 under today's rules (press, star sort, two-plus boost): 282-160, +223.4u on 1,102u (20.3%). The cards at 1u to 3u are 355 of the 442 and 69% of the stake: 214-141, +110.1u on 764u (14.4%). The cards over 3u: 62-19, +111.0u on 335u (33.1%). Dale's call on Dec 29: sort that pile, boost some, leave some, cancel some.

**The rule.** The pile is a moneyline staked 1u through 3u after the star sort, with at most one trusted wallet on the side (`v8_trustedListFor`), that is not a heavy favorite (−201 or heavier). A star is a level of 2 or more in the sport on the morning list, trusted or not; a star on both sides of a game counts on neither. Every sport a moneyline card is written in.

| Group | Card | What happens |
| --- | --- | --- |
| SECOND_STAR | A star on the side that is not the one trusted wallet, and no star against | **+1u**, to at most 4u, under the dog cap. Never lowers a stake. A star rescue at 3u is one of these, so it becomes 4u |
| NO_STAR | No star on the side, and the stake is exactly 1u | **0**, and the card keeps grading |
| NO_STAR | No star on the side, and the sport is CS2 | **0** at any pile stake, and the card keeps grading |
| NO_STAR | No star on the side, 1.5u to 3u, not CS2 | Left |
| LONE_STAR | The one trusted wallet on the side is the star and no other star is on it | Left |
| — | Two or more trusted wallets, a heavy favorite, a stake under 1u or over 3u, no price | Left |

**Order.** Last on a moneyline, after the star sort, because it reads the stake that step leaves, the rescue included. A new card is written with the boost or the cancel. When the write guard drops a star rescue because the other side took a ladder stake in the same scan, the boost goes with it.

**What always wins.** Manual stake, operator kill, and the T-15 freeze. A morning the list did not build, or carries no level, moves nothing (`EXEMPT`, no stamp). Spreads and totals are not read.

**Where it came from (the pile by what is behind the card, today's units, Nov 20 – Dec 12 | Dec 13 – 18 | Dec 19 – 24 | Dec 25 – 27).**

| Pile group | Cards | Record | Units | By period |
| --- | --- | --- | --- | --- |
| Single wallet + a second-wallet star | 61 | 40-21 | +64.5u on 151u | +68.6 / −6.0 / +2.6 / −0.6 |
| Two-plus, no agreement | 44 | 25-19 | +22.4u on 112u | +25.1 / −7.3 / +7.1 / −2.5 |
| Two-plus + agreement (all dogs at the cap) | 5 | 3-2 | +6.0u on 11u | |
| Single wallet, itself the star | 52 | 27-25 | +10.0u on 129u | +7.4 / +4.7 / −2.1 / 0.0 |
| Single wallet, no star | 96 | 50-46 | +17.0u on 166u | −4.9 / +7.0 / +12.9 / +2.1 |
| — of those, at 1u or CS2 | 37 | 13-24 | −16.7u on 44.5u | −11.4 / −3.0 / −1.4 / −1.0 |
| — the rest | 59 | 37-22 | +33.7u on 121u | +6.4 / +10.0 / +14.2 / +3.1 |
| Heavy favorite | 97 | 69-28 | −9.8u on 196u | −8.2 / +3.8 / −4.8 / −0.6 |

Those groups took a star on either price basis (step 341). The live function reads the level the morning list carries; on the 1,709 graded moneyline cards it gives the live-definition replay's answer on every card (`343b_parity.mjs`), and differs from the step 341 groups on one card:

| | Cards | Nov 20 – Dec 12 | Dec 13 – 18 | Dec 19 – 24 | Dec 25 – 27 | Era |
| --- | --- | --- | --- | --- | --- | --- |
| Boost +1u, 4u at most | 43 (28-15) | +12.4u | −2.0u | +0.8u | −0.2u | +11.0u on 42u more |
| Cancel | 37 (13-24) | +11.4u | +3.0u | +1.4u | +1.0u | +16.7u on 44.5u less |
| Both | 80 | +23.7u | +1.0u | +2.2u | +0.8u | +27.7u on 2.5u less staked |

Moneyline return 20.3% → 22.8%. Better on 18 days, worse on 8. The book's worst day −14.4u → −13.4u. 35 boosts end at 4u, 6 at 3u, and 2 under the dog cap.

**What is not proven.** The groups were read on the same cards the rule was replayed on. The boost is a Nov 20 – Dec 12 result: its cards are 3-5 since Dec 13; 35 of the 43 are 3u rescues (26-9) and the 2u ones are 2-5. Most of those stars have levels built on tickets stored at 50 cents. With those tickets repriced at the book's fair price on file (step 342, not shipped) the star rule stakes 47 rescues instead of 111, the boost is 22 cards, 12-10, +0.8u on 21u, and the cancel is 41 cards, 17-24, +12.5u on 48.5u less. The top of the pile has not led since Dec 13 (the three upper groups 11-17, −11.7u on 72u; the lower ones 52-32, +22.9u on 158u), which is why only the one losing pocket is cancelled: cancelling the whole no-star group would have cost 17.0u and the whole lone-star group 10.0u. On the earlier book (Oct 6 – Nov 19, research trusted counts, no star level there) single-wallet CS2 was 2-10, −17.1u on 23u; single-wallet 1u cards outside heavy favorites were 23-24, +0.1u on 47u, so the 1u cancel rests on the current book only. A cancel of no-star pick'em prices failed there (19-18, +6.7u) and is not in the rule. A 1u cap on heavy favorites failed there too (75-18, +16.6u on 232u) and is not in the rule. The scan script wiring was checked statically and by tests of the rule; it was not run end to end against the live database.

**Stamps.** On every moneyline side the rule reads. `v8_mlSortAction` (BOOST / CANCEL / PASS) · `v8_mlSortReason` (`second_star`, `one_unit`, `sport`, `no_star_left`, `lone_star`, `two_plus`, `heavy_favorite`, `under_pile`, `over_pile`, `no_stake`, `no_price`, `boost_star_against`, `boost_at_cap`, `boost_*` / `cancel_*` + `manual_stake`, `operator_kill`, `stamp_only`) · `v8_mlSortGroup` (SECOND_STAR / LONE_STAR / NO_STAR) · `v8_mlSortSecond` (the stars that are not the trusted wallet) · `v8_mlSortUnits` · `v8_unitsPreMlSort`. A cancelled card carries `mutedBy: ml-sort` and the health reason `ml_sort:one_unit` or `ml_sort:sport`.

**Rollback.** Set env `ML_SORT_STAKES=0` on the sync workflows, or `ML_SORT_STAKES_DEFAULT = false`. The group keeps stamping and no stake moves. One half alone: `ML_SORT_BOOST=0` or `ML_SORT_CANCEL=0` (or the `_DEFAULT` constants).

---

## MONEYLINE STAR SORT — single-wallet moneylines sorted by the wallet's level in the sport, from 2026-12-28

_Code: `src/lib/mlStar.js` (rule, stamp) · the level in `src/lib/trustedList.js` (`starLevels`, `mlStarLevel`, `mlStarSideLevels`, stored on the morning list as `stars`, list version 8) · wired in `scripts/syncPickStateAuthoritative.js` (reconcile + create, after the agreement press; the write guard that keeps a rung off a game with a ladder stake on the other side) · tests `src/lib/mlStar.test.js` · research `research/skill/326a_stars.py` … `326g_peer.py` · live-function replay `research/skill/326h_parity.py`, `326h_parity.mjs`_

**The level.** A wallet's level in a sport is how far its graded moneyline results there sit above the prices it paid, in luck swings: the sum of (won − price) over the root of the summed price × (1 − price), on 30 or more bets dated before the morning. Every wallet with a level is stored on the morning list, trusted or not. A **star** is a level of 2 or more.

**The rule.** Moneylines with at most one trusted wallet on the side (the wallet count's count, `v8_trustedListFor`), every sport a moneyline card is written in.

| Class | Card | What happens |
| --- | --- | --- |
| STRONG, at 0u | On the board, a star on the side (trusted or not), no star against, price −425 through +200, nothing staked against it | **3u**, under the dog cap (`oddsCap.js`: +121 to +150 → 2.5u, +151 to +199 → 1.5u, +200 → 1u) |
| STRONG, staked | The one trusted wallet on the side is a star, no star against | **+1u**, to at most 3u, under the dog cap. Never lowers a stake |
| ORDINARY | Every other staked card | Left. The wallet count's 2u cap still holds it on NBA / NFL / CFB / NHL |
| WEAK | Staked, and the one trusted wallet on the side is below its own prices in the sport (level under 0 on 30 or more bets) | **0**, and the card keeps grading |
| TWO-PLUS STAR | Staked, two or more trusted wallets on the side, and a star on the side (trusted or not) | **+1u**, to at most 5u, under the dog cap, on top of the agreement press. Never lowers a stake |

A star on both sides of a game counts on neither. On a moneyline with two or more trusted wallets the only thing read is the star boost: a star against does not hold it, a weak wallet among the trusted does not cancel it, and a two-plus card at 0 is not rescued. A two-plus card with no star is left to the wallet count and the agreement press.

**Order.** After the agreement press (only the pile sort runs after it, on the stake this step leaves), because the rescue acts on cards the steps before it took to 0 (the V12+ disable, the v13 mute, the board score, the confirmation). The rescue reads a card that is already on the board: lock stage LOCKED and not superseded. It does not open a side the board never showed, and the lock stage stays as computed. "Nothing staked against it" is the other side of the moneyline and the spread card on the other team; when the other side takes a ladder stake in the same scan, the write guard drops the rescue. A new card is written with the boost or the cancel, and its rescue comes from the reconcile on the next scan. A rescued card carries `v8_rescuedBy: ml-star` and the `V13-ML` stake tier, so it shows and alerts at T-15 as every other staked moneyline does. The positions move until T-15, so a rescue or a boost can arrive on one scan and leave on the next, and the lock units follow the bet both ways.

**What always wins.** Manual stake, operator kill, and the T-15 freeze. A morning the list did not build, or carries no level, moves nothing (`EXEMPT`, no stamp). The first scan after the merge rebuilds the morning list once, because the list version moved to 8.

**Where it came from (graded moneyline cards, Nov 20 – Dec 27, under today's rules, levels walked forward).** Through Dec 19 a star on a side is read from the card's wallet stamps and from its own tickets first seen 15 minutes or more before the start; from Dec 20 the levels are frozen at Dec 19.

| | Record | Units |
| --- | --- | --- |
| 0u, at most one trusted wallet, a star on the side, none against (flat 1u) | 70-49 | +15.7u on 119u |
| Every other 0u card of that kind (flat 1u) | 388-322 | −38.9u on 710u |
| One trusted wallet, staked, that wallet a star | 17-8 | +22.3u on 60u |
| One trusted wallet, staked, ordinary | 75-46 | +17.9u on 256u |
| One trusted wallet, staked, below its own prices | 3-4 | −7.6u on 17u |

Units the rule adds, the live function on those 1,709 cards (same answer as the research replay on every card before the two guards below):

| | Cards | Nov 20 – Dec 12 | Dec 13 – 18 | Dec 19 – 24 | Dec 25 – 27 | Era |
| --- | --- | --- | --- | --- | --- | --- |
| Rescue at 3u | 111 (68-43) | +36.3u | +2.6u | +3.1u | +4.3u | +46.3u on 296u |
| Boost +1u | 14 (8-6) | +2.4u | 0 | −0.5u | −1.0u | +0.9u on 13u |
| Weak to 0 | 7 (3-4) | −1.4u | +9.0u | 0 | 0 | +7.6u on 17u less |
| All three | | +37.2u | +11.6u | +2.6u | +3.3u | +54.7u on 292u more staked |

The rule's own worst day is −12.3u; the book's worst day stays −14.0u. About 3 rescues and 8u more staked a day. The replay had no lock-stage guard and no spread guard: those two hold 3 of its 114 rescues (the held cards went 2-1, +2.0u).

**The two-plus star boost (research step 327, same cards and levels).** Staked moneylines with two or more trusted wallets, today's units: a star on the side 26-8, +39.7u on 92u; no star 58-27, +61.6u on 238u. On every graded two-plus side the gap is about one luck swing, the same before and after Dec 12. The live function on the 1,709 cards, taking the stake after the agreement press, gives the replay's answer on every card:

| | Cards | Nov 20 – Dec 12 | Dec 13 – 18 | Dec 19 – 24 | Dec 25 – 27 | Era |
| --- | --- | --- | --- | --- | --- | --- |
| Two-plus star +1u | 29 (23-6) | +4.6u | +3.0u | +1.6u | −0.1u | +9.1u on 27.5u |

Worst day −1.0u; up on 12 days, down on 6. 11 cards end at 5u. 11 star wallets are behind it, all at or above .500 on those cards. With the level taken at the wallet's average price, which is what the morning list stores, it is 23 cards, 17-6, +5.4u on 22u (+3.2u, +0.6u, +1.6u, −0.1u). Not proven: 29 cards, read on the days the bar was set on; NBA is 12-6. The count of stars is not used: two trusted stars on one side is 4 staked cards (3-1), and two trusted wallets at a level of 1 or more were no better than one (21-14, +9.8u on 100u). A weak trusted wallet on a two-plus card did not hurt it (13-2), so there is no two-plus cancel. The agreement score did not sort the single-wallet classes: strong was 20-7 / 30-22 / 19-13 with the score for, at 0, and against; ordinary staked was 18-18 / 40-15 / 14-5.

**What is not proven.** The levels and the bar of 2 were read on the same cards the rule was replayed on. 3u is Dale's call: the return per unit held from 1u (18%) to 3u (16%), and the worst rescue day went from −5.0u to −13.0u. Rescued favorites (−425 to −121) were flat: 31-16, −1.0u at 3u. Where the star is the one trusted wallet the rescue was 35-27, +10.2u at 3u and −5.7u in Nov 20 – Dec 12; where no trusted wallet is on the side it was 35-17, +38.0u. 62 of the 114 rescue cards are CBB. The boost and the cancel rest on the class records, not on their own replay (14 and 7 cards). The live list takes the level at the wallet's average price; the research took it at the first-seen price. At the average price the rescue is 69-45, +44.5u at 3u and the weak set is 2-2, −3.3u on 4 cards. The scan script wiring was checked statically and by tests of the rule; it was not run end to end against the database before the merge.

**Stamps.** On every moneyline side the rule reads. `v8_mlStarAction` (RESCUE / BOOST / CANCEL / PASS) · `v8_mlStarReason` (`strong`, `weak`, `ordinary`, `two_plus`, `no_star`, `star_against`, `strong_star_against`, `strong_at_max`, `two_plus_star`, `two_plus_at_max`, `strong_price_out`, `strong_no_price`, `strong_pick_against`, `strong_off_board`, `strong_new_card`, `*_manual_stake`, `*_operator_kill`, `*_stamp_only`) · `v8_mlStarClass` (STRONG / ORDINARY / WEAK) · `v8_mlStarTrusted` · `v8_mlStarLone` (the one trusted wallet's level) · `v8_mlStarBest` (the best level on the side) · `v8_mlStarFor` · `v8_mlStarAgainst` (the stars) · `v8_mlStarUnits` · `v8_unitsPreMlStar`. A cancelled card carries `mutedBy: ml-weak-record`; a rescue dropped at the write carries `mutedBy: ml-other-side`.

**Rollback.** Set env `ML_STAR_STAKES=0` on the sync workflows, or `ML_STAR_STAKES_DEFAULT = false`. The class keeps stamping and no stake moves. The two-plus boost alone: env `ML_STAR_TWO_PLUS=0`, or `ML_STAR_TWO_PLUS_DEFAULT = false`; two-plus cards then stamp `two_plus` as before.

---

## MONEYLINE AGREEMENT PRESS — 1u more on two-plus moneylines with an agreement score of +2, from 2026-12-28

_Code: `src/lib/mlAgree.js` (reads, rule, stamp) · count in `src/lib/trustedList.js` (`trustedSideCount`, the `v8_trustedListFor` count) · wired in `scripts/syncPickStateAuthoritative.js` (reconcile + create, after the confirmation) · tests `src/lib/mlAgree.test.js` · research `research/skill/321a_in.py` … `322b_twoplus.py` · live-function replay `research/skill/323a_parity.py`, `323b_parity.mjs`_

**The reads.** Three reads of whether sharp money agreed with the side after our trusted wallets got on it. Each is +1, 0, or −1, and the score is the three added up. The trusted wallets the reads follow are the ones the confirmation counts: trusted on this morning's moneyline list, holding one side only.

- **Entry:** the fair-book moneyline tape (`pinnacle_history.json`, `history`) in the 30 minutes after each trusted wallet on the side was first seen (`firstSeen` on its position), in points of no-vig win probability, averaged over those wallets. +0.4 or more is +1, −0.4 or lower is −1. An entry under 30 minutes old is not read.
- **Late:** a trusted wallet first seen on the side from 60 to 15 minutes before the start is +1. One on the other side in that window is −1. Both is 0.
- **Line:** the same tape from 3h15 before the start to now. +1.0 point or more is +1, −1.0 or lower is −1.

**The rule.** A staked moneyline with two or more trusted wallets on the side (the wallet-count rule's count below, `v8_trustedListFor`) and a score of +2 or more gets 1u more, to at most 5u, held under the dog cap (`oddsCap.js`: +121 to +150 → 2.5u, +151 to +199 → 1.5u, +200 → 1u). NBA, NHL, CBB, CFB, and NFL. Everything else stays: a one-wallet moneyline is not pressed whatever its score, and a score against the side cancels nothing.

**Order.** After the wallet count and the confirmation; only the star sort above runs after it. It does not open a side, rescue a 0, or lower a stake. The reads move until T-15, so a press can arrive on one scan and leave on the next, and the lock units follow the bet both ways. Most presses arrive inside the last hour, because the late read and most of the line read are only there then. Lock alerts do not go out again on a press.

**What always wins.** Manual stake, operator kill, and the T-15 freeze. A morning the list did not build, or carries no sport read, moves nothing (`EXEMPT`, no stamp), and so does a card with no start time. The board score's team cap (moneyline + spread on one team at most 6u, the spread trims) reads the pressed stake.

**Where it came from (five-sport staked moneylines, Nov 20 – Dec 27, sized as the wallet-count rule sizes them, score read at the last scan before T-15).**

| | Record | Units |
| --- | --- | --- |
| Two or more for, score +2 or more | 22-4 | +48.7u on 76u |
| Two or more for, score under +2 | 51-24 | +44.3u on 220u |
| One or none for, score +2 or more | 8-4 | +0.7u on 21u |
| One or none for, score under +2 | 84-46 | +44.9u on 245u |

Units the press adds, the live function on those cards (same answer as the research replay on all 243):

| Last scan at | Cards | Nov 20 – Dec 12 | Dec 13 – 18 | Dec 19 – 24 | Dec 25 – 27 | Era |
| --- | --- | --- | --- | --- | --- | --- |
| T-15 | 20 (18-2) | +6.7u | +3.8u | +1.7u | −0.1u | +12.1u on 20u |
| T-20 | 21 (18-3) | +5.7u | +3.8u | +1.7u | −0.1u | +11.1u on 21u |
| T-26 | 18 (14-4) | +3.5u | +1.8u | +1.7u | −0.8u | +6.1u on 18u |

Scans run about 11 minutes apart, so the last one before the freeze lands anywhere from T-15 to T-26. The press is worth less the earlier it lands.

**What is not proven.** The score was built on Oct 31 – Dec 19, so only Dec 20 – 27 is unseen: 5-2, +1.6u. It rests on about 20 cards. The first version of this rule (never merged) pressed every CONFIRMED moneyline with the score to at least 3u; on Dec 20 – 27 that went 5-5, −1.4u, it lifted one-wallet moneylines over the 2u cap, and it had no dog cap. On one-wallet moneylines no read sorted the cards (score +2 or more 7-3, +1 18-16, 0 34-17, −1 or less 9-1). A score against the side did not mark losers (−2 or less 4-3; −1 or less 31-13), so there is no cancel. On two-plus moneylines the line read alone (28-6) is at least as strong as the score and the late read against the side (6-7) is the one weak cell; both are stamped and watched, not used.

**Stamps.** On every five-sport moneyline side. `v8_mlAgreeAction` (PRESS / PASS) · `v8_mlAgreeReason` (`agree`, `below`, `agree_under_two`, `agree_dog_cap`, `agree_no_stake`, `agree_at_max`, `agree_manual_stake`, `agree_operator_kill`, `agree_stamp_only`) · `v8_mlAgreeScore` · `v8_mlAgreeEntry` · `v8_mlAgreeLate` · `v8_mlAgreeLine` · `v8_mlAgreeEntryMove` · `v8_mlAgreeEntryN` · `v8_mlAgreeLineMove` · `v8_mlAgreeLateFor` · `v8_mlAgreeLateAgainst` · `v8_mlAgreeTier` · `v8_mlAgreeFor` (trusted wallets on the side that count in the sport) · `v8_mlAgreeUnits` · `v8_unitsPreMlAgree`. The two moves are as of the last scan that changed a read, the tier, or the action.

**Rollback.** Set env `ML_AGREE_STAKES=0` on the sync workflows, or `ML_AGREE_STAKES_DEFAULT = false`. The reads keep stamping and no stake moves.

---

## MONEYLINE WALLET COUNT — NBA / NFL / CFB / NHL moneylines sized by trusted wallets on the side, from 2026-12-27

_Code: `src/lib/mlWalletCount.js` (rule, stamp) · count in `src/lib/trustedList.js` (`trustedSideCount`, the `v8_trustedListFor` count) · wired in `scripts/syncPickStateAuthoritative.js` (reconcile + create, after the skill rule, before the V12+ disable and the confirmation) · tests `src/lib/mlWalletCount.test.js` · research `research/skill/319k_cap_replay.py` … `319r_one_wallet_sweep.py`_

**The count.** Wallets trusted on this morning's moneyline list, with 10 or more bets in the sport and up in units there, on this side of the live moneyline positions. A wallet on both sides counts on its larger ticket. It is the count every card already carries as `v8_trustedListFor`.

**The rule.** NBA, NFL, CFB, and NHL moneylines that are staked:

| Trusted wallets on the side | Stake |
| --- | --- |
| Two or more | at least 3u, held under the dog cap (`oddsCap.js`: +121 to +150 → 2.5u, +151 to +199 → 1.5u, +200 → 1u) |
| One or none | at most 2u |

It does not open a side, rescue a 0, or take a stake to 0. Spreads and totals are not read. CBB, tennis, CS2, soccer, and every other sport are read, stamped, and left.

**Shipped with it: the skill rule's stakes are off.** `ML_SKILL_STAKES_DEFAULT = false` in `mlSkillRung.js`, every sport. The skill count keeps stamping, and the confirmation below still reads the skilled wallets. On the staked book the skill rule's moves were worth +2.6u Dec 19 – 24 and −6.2u Dec 25 – 26.

**Order.** After the skill rule, on the stake the V12+ disable leaves, and a stake this rule changed is not touched by that step. The confirmation runs after it and still reads the ladder stake from before this rule, so what it cancels does not change.

**What always wins.** Manual stake, operator kill, and the T-15 freeze. A morning the list did not build moves nothing (`EXEMPT`, no stamp). The count moves during the day, so a card can be capped on one scan and floored on the next until T-15.

**Where it came from (staked cards, Nov 20 – Dec 26, as staked at the lock price).**

| | Record |
| --- | --- |
| Two or more for, every market | 134-80, +76.2u on 522u (32% of the stake, 61% of the profit) |
| One or none for, every market | 333-236, +48.0u on 1,108u |
| These four sports, moneylines, two or more for | 67-31, +58.1u on 263u |
| These four sports, moneylines, one or none, staked over 2u | 22-19, −12.7u on 138u |

Replayed on the book as it ran (skill rule off, cap 2u, floor 3u under the dog cap), change against what was staked:

| Nov 20 – Dec 12 | Dec 13 – 18 | Dec 19 – 24 | Dec 25 – 26 | Era | Worst day |
| --- | --- | --- | --- | --- | --- |
| +6.7u | +1.4u | +2.3u | +5.2u | +15.6u, on 33u less staked (108 cards moved) | −14.0u against −16.7u |

A floor that ignored the dog cap replayed at +22.6u over the era and +4.8u from Dec 13; under the cap it is +15.6u and +8.9u. It was shipped under the cap so a long underdog does not carry 3u.

**What is not proven.** Two or more against one is about 1.5 luck swings on moneylines, under the usual bar. The four sports were chosen on the same cards (the cap acts on 41 of them). The floor's gain is from before Dec 13: since then two-or-more moneylines in these sports are 23-19, +1.0u on 124u. In CBB and tennis a large one-wallet moneyline held up, which is why those sports are left; CBB's record leaned on one wallet that stopped betting Dec 16. No single stamp sorted the one-wallet moneylines (260 tested, `319r`); the count of older-system trust-ON wallets on the side (`v8_trustCounts.forOn` ≥ 2) is the one lead and is being watched, not used. This is Dale's call as a risk rule: the top sizes are for plays more than one trusted wallet is on.

**Stamps.** `v8_mlWalletCountAction` (FLOOR / CAP / PASS) · `v8_mlWalletCountReason` (`two_plus`, `under_two`, `two_plus_at_floor`, `under_two_at_cap`, and `two_plus_` / `under_two_` + `sport_left`, `manual_stake`, `operator_kill`, `no_stake`, `stamp_only`) · `v8_mlWalletCountFor` · `v8_mlWalletCountUnits` · `v8_unitsPreMlWalletCount`.

**Rollback.** Set env `ML_WALLET_COUNT_STAKES=0` on the sync workflows, or `ML_WALLET_COUNT_STAKES_DEFAULT = false`. The count keeps stamping and no stake moves. The skill rule's stakes come back with `ML_SKILL_STAKES=1` or `ML_SKILL_STAKES_DEFAULT = true`.

---

## MONEYLINE CONFIRMATION — cancel on unconfirmed moneylines under 3.5u, last step, from 2026-12-22

_Code: `src/lib/mlConfirm.js` (tiers, rule, stamp) · counts in `src/lib/trustedList.js` (`mlConfirmSideCount`) · wired in `scripts/syncPickStateAuthoritative.js` (reconcile + create, after the skill rule and the V12+ disable) · tests `src/lib/mlConfirm.test.js` · research `research/skill/306a_prep.py` … `308a_sports.py` · live-function replay `research/skill/309a_parity.mjs`_

**The counts.** Both from the live moneyline positions on the game, home and away rows only. A wallet holding both sides counts on neither (the skill rule and the trusted count stamp take its larger ticket; this rule does not).

- **Trusted lead:** wallets trusted on this morning's moneyline list on the side, minus those on the other side. Any sport. The wallet does not need 10 bets or a profit in the sport, and a sport-door wallet is not one. This is not `v8_trustedListMargin` (profitable in the sport) or `v8_v13MlMargin` (10+ bets there, door wallets in).
- **Skilled:** wallets with a sport read over the bar in this sport, the wallets `mlSkillRung.js` counts.

**The tiers.** FOR is a trusted lead of 2 or more, or more skilled wallets for than against. AGAINST is a trusted lead under 0, or a skilled wallet against with none for. CONFIRMED is a FOR and no AGAINST. OPPOSED is an AGAINST and no FOR. PLAIN is the rest.

**The rule.** A staked moneyline that is not CONFIRMED, and that the ladder staked under 3.5u before the skill rule, goes to 0 (`mutedBy: ml-unconfirmed`, health MUTED). The NBA is read, stamped, and left. A CONFIRMED moneyline stays, and so does one the ladder staked at 3.5u or more. Spreads and totals are not read.

**Order.** After every other size step, the skill rule and the V12+ disable included. It never opens a side or adds a unit. The lock stage, the path stamps, and the board score's read of the card stay as computed, so no other card moves because this one was cancelled. The card is a 0u record and keeps grading.

**What always wins.** Manual stake, operator kill, and the T-15 freeze. A morning the list did not build, or carries no sport read, moves nothing (`EXEMPT`, no stamp). The counts move during the day, so a card can be cancelled on one scan and staked on the next until T-15.

**Where it came from (staked moneylines, counts before T-15, stakes as the book runs with the skill rule).**

| | Not confirmed, under 3.5u | Every other moneyline |
| --- | --- | --- |
| Jul 12 – Oct 5 | 125-120, −6.3u on 456u | 115-48, +102.4u on 711u |
| Oct 6 – Nov 19 | 102-74, +7.7u on 342u | 122-69, +72.1u on 618u |
| Nov 20 – Dec 20 | 151-106, −19.1u on 392u | 174-91, +150.1u on 774u |

The cancelled cards are flat, not losers: they win about as often as their prices need. The gain is in return on units and win rate, not in profit every period (Oct 6 – Nov 19 gives up 7.7u). The NBA is the exception by sport (not confirmed, under 3.5u: 45-21, +26.4u on 135u), so it is left: with the NBA left, Oct 6 – Nov 19 is +85.1u on 1,226u for the whole book against +78.8u on 1,474u as run, and Nov 20 – Dec 20 is +202.2u on 1,228u against +170.7u on 1,578u.

**What it costs and where it is thin.** The rule was found on these same cards. Tennis, CS2, and LoL have no sport read, so only a trusted lead of 2 confirms there and most of their cards go (tennis not confirmed under 3.5u was 47-26, +11.6u on 98u). Inside the cancelled group, edge under 5 was +33.4u on 522u and edge 5 or more was −42.7u on 621u; that split was not used. Review the cancelled cards' unstaked record after 30 days, by sport, by `v8_winnerAlignEdge`, and by first lock time.

**Stamps.** `v8_mlConfirmAction` (CANCEL / PASS) · `v8_mlConfirmReason` (`confirmed`, `plain`, `opposed`, and `plain_` / `opposed_` + `sport_left`, `ladder_stake`, `manual_stake`, `operator_kill`, `no_stake`, `stamp_only`) · `v8_mlConfirmTier` · `v8_mlConfirmTrustedFor` · `v8_mlConfirmTrustedAgainst` · `v8_mlConfirmLead` · `v8_mlConfirmSkillFor` · `v8_mlConfirmSkillAgainst` · `v8_mlConfirmLadderUnits` · `v8_mlConfirmUnits` · `v8_unitsPreMlConfirm`.

**Rollback.** Set env `ML_CONFIRM_STAKES=0` on the sync workflows, or `ML_CONFIRM_STAKES_DEFAULT = false`. The counts keep stamping and no stake moves.

---

## EARLY MOVE AGAINST — mute on spreads and totals, after the board score, from 2026-12-08

_Code: `src/lib/earlyMoveMute.js` (read, rule, stamp) · wired in `scripts/syncPickStateAuthoritative.js` (reconcile + create, after the board score) · tests `src/lib/earlyMoveMute.test.js` · research `research/skill/283a_against.py` · live-function replay `research/skill/284a_replay.mjs`, `284b_parity.py`_

**The read.** Pinnacle's main line for the market, from `public/pinnacle_history.json` (`spreadHistory` / `totalHistory` rows with `isMain`, plus the main line as it stands now), up to now or T-15. Each print with a limit becomes one number for the side, in points of win probability: 100 × the side's no-vig share of the two prices, adjusted for the line by the sport's value of a point (spread: NBA 3.3, NFL 2.8, CFB 2.4, CBB 3.6, NHL 0 · total: NBA 2.2, NFL 3.0, CFB 2.3, CBB 2.3, NHL 16). A step from one print to the next is **early** when the limit on the print it starts from is under 80% of the limit on the newest print. `v8_earlyMoveLo` is the sum of the early steps, `v8_earlyMoveHi` the rest. Positive is toward our side. Fewer than 3 prints with a limit is no read.

**Start date (Dale's call, 2026-12-08 evening).** Merged with a 2026-12-09 start and moved to the 2026-12-08 slate the same evening, so that night's cards not yet inside T-15 were read too.

**The rule.** A staked spread or total in NHL, NBA, NFL, CFB, or CBB with an early move of −1.0 or lower goes to 0 (`mutedBy: early-move-against`, health MUTED). Everything else stays. A moneyline is read and stamped and never changed. No read is not a move against.

**Order.** Last size step, on the stake the board score left. A path stake it takes to 0 keeps its lock as a 0u record, the same as a board score cut. A card it muted does not hold the other team's card off the board (`boardStoredCard`).

**What always wins.** Manual stake, operator kill, and the T-15 freeze. The read is against the limit in force now, so early in the day, before Pinnacle raises limits, nothing reads as early. A card can carry a stake in the morning and go to 0 when the limits go up. When the read stops being against, the mute clears on the next scan.

**Where it came from (staked spreads and totals, Oct 31 – Dec 7).**

| | Early move 1+ against | The rest |
| --- | --- | --- |
| Research read | 27-42, −43.8u on 165u | 88-72, +24.1u on 385.2u |
| This module, on the file saved before each lock | 26-38, −35.0u on 149.5u | 89-76, +15.3u on 400.8u |
| v13 period, this module | 17-20, −11.3u on 88u | 45-32, +18.9u on 194.8u |

The whole book with this module's mute: +111.6u on 1,003u against +76.5u on 1,152.5u as run, drawdown 32.5u against 54.7u. The v13 period: +85.1u on 544.5u against +73.8u on 632.5u.

**What it costs and where it is thin.** The rule was found on these same cards. Totals carry most of it (5-15, −25.3u on 48u). Spreads are 21-23, −9.7u on 101.5u, and the trusted spread path's muted cards were 14-11, +4.5u on 61u, so the mute gives those up. Staked moneylines with the same read were 50-31, +26.8u on 178.5u, which is why they are left.

**Stamps.** `v8_earlyMoveAction` (MUTE / PASS) · `v8_earlyMoveReason` (`against`, `not_against`, `no_tape`, `moneyline_left`, `manual_stake`, `operator_kill`, `against_no_stake`, `against_stamp_only`) · `v8_earlyMoveLo` · `v8_earlyMoveHi` · `v8_earlyMoveN` · `v8_unitsPreEarlyMove`.

**Rollback.** Set env `EARLY_MOVE_STAKES=0` on the sync workflows, or `EARLY_MOVE_STAKES_DEFAULT = false`. The read keeps stamping and no stake moves.

---

## BOARD SCORE — last sizing step on NHL / NBA / NFL / CFB, from 2026-12-01

_Code: `src/lib/boardScore.js` (score, read, rule) · book built in `scripts/lib/morningRankCache.js` (`ensureBoardScoreBook`, `morningRank/board`) · wired in `scripts/syncPickStateAuthoritative.js` (reconcile + create) · tests `src/lib/boardScore.test.js` · replay `research/skill/263b_replay_module.mjs`_

**The score.** A wallet's own record on our board. History is every side we stored in `sharpFlowPicks`, `sharpFlowSpreads`, and `sharpFlowTotals`, every sport, dated 2026-10-06 or later and before the card's date, graded WIN or LOSS, not superseded, priced at the lock price (else the peak price). Each wallet stamped for that side (`v8_trustFor`, first six) gets 100 × (won − the price's implied chance). A wallet's score is the sum over its sides divided by (sides + 20). Same-day results never count.

**The read on a card.** Best score among our wallets (0 when none is scored) minus the best score among theirs. Neither side scored → no read, no change. **Behind** is under −0.50. **Level** is −0.50 up to +3.19. **Ahead** is +3.19 or more. Moneylines and totals use the card's own read. Spreads use the **team read**: our wallets on the spread plus the same team's moneyline, plus the wallets against the other team's moneyline, set against the reverse. A sister card counts only when it is on our board and not superseded.

**The rule.** It runs after every ladder, cap, mute, and the V12+ ML disable, on NHL, NBA, NFL, and CFB only. From 2026-12-29 a spread or total rescue with no moneyline star on the side is taken back to 0 by the spread and total star sort (`stSort.js`, top of this file).

| Market | Ahead | Level | Behind |
| --- | --- | --- | --- |
| Moneyline | at least 3u · a 0 goes to 2u | no change | 0 |
| Spread (team read) | to 2026-12-30: at least 3u · a 0 goes to 1u. From 2026-12-31: no change (spread raise off, top of this file) | no change | 0 |
| Total | a 0 goes to 2u | 0 | 0 |

**Sizes changed on 2026-12-01 (Dale's call, rule version 2, `v8_boardVersion`).** The rule went live that morning with every rescue at 1u and a 1u cap on a spread behind and a total level or behind. On the test the rescues earned +66.9u on 343u (+19.5%, both halves) and the capped cards lost 18.5u on 107u, so the same day moneyline and total rescues went to 2u and the capped cards went to 0. The spread rescue stayed 1u because its evidence is the thinnest.

A 0 is not raised when the price is juicier than −425, there is no price, the side is superseded, or the ladders staked the other side of the same market (even when this rule then cut that stake).

**Split guard.** A moneyline and a spread on opposite teams in one game never both carry a stake. A ladder stake beats a rescue from this rule, then the higher team score wins, and a tie keeps the moneyline. The loser goes to 0. A manual stake on the other card always wins.

**Team cap.** Moneyline plus spread on one team is at most 6u. The spread is trimmed first.

**What always wins.** Manual stake, operator kill, and the T-15 freeze. The rule never touches a manual or killed card and never runs inside T-15.

**Order and timing.** Moneyline docs reconcile first, then spreads, then totals. A card reads its sister card as sized this scan when it has been, else from its stamps. A card sized after its sister never ships against it in the same scan (`split_wait`, 0 this scan) and settles on the next. A brand-new card takes cuts only when it is created; a raise arrives on the next scan. A scan with no book sizes nothing new and holds what the rule already did (`no_book_held`). A moneyline the rule changed is left alone by the V12+ ML disable.

**Constants (`src/lib/boardScore.js`).** `BOARD_SCORE_FROM = '2026-12-01'` (env `BOARD_SCORE_FROM` overrides) · `BOARD_SCORE_SINCE = '2026-10-06'` · `BOARD_SCORE_K = 20` · `BOARD_SCORE_BEHIND_CUT = -0.5` · `BOARD_SCORE_AHEAD_CUT = 3.19` · `BOARD_SCORE_WALLETS_READ = 6` · `BOARD_SCORE_RESCUE_UNITS = { ML: 2, SPREAD: 1, TOTAL: 2 }` · `BOARD_SCORE_FLOOR_UNITS = 3` · `BOARD_SCORE_CAP_UNITS = 0` (0 mutes; above 0 it is a cap) · `BOARD_SCORE_RULE_VERSION = 2` · `BOARD_SCORE_TEAM_CAP_UNITS = 6` · `BOARD_SCORE_JUICE_ODDS = -425` · `BOARD_SCORE_DOG_CAP = false` · `BOARD_SCORE_SPORTS`.

**Rollback.** Set env `BOARD_SCORE_STAKES=0` on the sync workflows, or `BOARD_SCORE_STAKES_DEFAULT = false`. The read keeps stamping and no stake moves (`v8_boardShadow`).

**Stamps.** `v8_boardScore` · `v8_boardTeamScore` · `v8_boardOwnGroup` · `v8_boardTeamGroup` · `v8_boardGroup` (the one the rule used) · `v8_boardPaired` · `v8_boardBestFor` · `v8_boardBestAg` · `v8_boardAction` (`PASS` · `HOLD` · `RESCUE` · `FLOOR` · `MUTE` · `SPLIT` · `TRIM` · `EXEMPT`; `CAP` only on the first hours of 2026-12-01) · `v8_boardReason` · `v8_boardUnitsPre` (what the ladders sized) · `v8_boardUnitsRule` (after the per-market rule) · `v8_boardUnits` (final) · `v8_boardApplied` · `v8_boardVersion`. The read is stamped on every sport; only the four pool sports are sized. A raise from 0 shows stake tier `BOARD`, `rescuedBy = board-score`. A cut to 0 shows `mutedBy = board-score`, keeps its lock stage, and is not superseded, so the other side is not opened by it.

**Dog cap is off for this rule, as tested.** The tested plan put rescues and 3u floors on dogs past the house cap (+121 to +150 ≤ 2.5, +151 to +199 ≤ 1.5, +200 ≤ 1, longer 0). `BOARD_SCORE_DOG_CAP = true` turns the house cap on for them. On the test that cost 55.3u at the 2u moneyline rescue (+228.1u → +172.8u on 1,310.5u): 36 moneyline rescues on dogs past +150 went 17-19, +52.5u on 72u, and a few long prices carried it.

**Evidence** (Oct 20 → Nov 30, NHL / NBA / NFL / CFB, 1,766 cards, in-sample; research plan `research/skill/265a_plan_v2.py`, the shipped module in production order `265b_replay_module.mjs`). As run: **282-211-3, +27.0u on 1,117.8u (+2.4%)**, 26.6u a day, worst day −22.6u, drawdown 63.3u. With the rule: **389-255-4, +228.1u on 1,380.5u (+16.5%)**, 32.9u a day, worst day −14.6u, drawdown 14.6u. The shipped module matches the research plan on all 1,766 cards from the second scan (8 cards wait one scan for a sister card the rule is muting). Oct 20 → Nov 19: +132.1u on 948.5u against +10.3u on 788.5u. Nov 20 on: +96.1u on 432.0u against +16.7u on 329.3u. Units by group: ahead 31% → 77%, level 35% → 23%, behind 34% → 0. No card ended staked against another of ours and no team-game ended over 6u. Most of the lift is rescues (351 of them), which also add cards: 648 staked against 496. NFL is the one sport that does worse (+9.7u on 136.0u → +2.6u on 170.0u). Moneyline rescue profit is almost all NBA, and total rescues lose in NBA. The cuts, groups, and K were set on this same window. The replay sizes each card once at its stored state, so it does not measure what the price was when a rescue would have gone out.

The first sizes (every rescue 1u, 1u caps; `263b_replay_module.mjs`): 431-312-4, +156.3u on 1,236.5u (+12.6%), 29.4u a day, drawdown 18.0u.

---

## TRUSTED LIST — v13 moneyline gate, the spread path, and the total path, from 2026-11-20

_Code: `src/lib/trustedList.js` (the list) · `src/lib/v13MlPath.js` (moneyline) · `src/lib/trustedSpreadPath.js` (spread) · `src/lib/trustedTotalPath.js` (total) · built in `scripts/lib/morningRankCache.js` · wired in `scripts/syncPickStateAuthoritative.js` (create + reconcile) · tests `src/lib/trustedList.test.js`, `trustedSpreadPath.test.js`, `trustedTotalPath.test.js`, `v13MlPath.test.js`, `v13MlStamp.test.js`_

**The list.** Every morning each wallet gets one score per market (ML, SPREAD, TOTAL) from graded bets dated before that morning. Two parts, both in points of edge per bet. **Price:** how far the Pinnacle fair line moved toward the wallet after it was first seen, with the average move for that market, first-sight edge, and price taken out; learned on moneylines and spreads in every sport, counted from 8 taped bets, half weight at 25, then scaled by how much of it has shown up in that market's own line moves. **Results:** the wallet's win rate against its own prices in that market, minus the market's average wallet, shrunk by how much lasting wallet-to-wallet spread the market has shown. A wallet is rated at 8 bets in the market or a kept price read. Its standing is the share of earlier rated NHL / NBA / NFL / CFB scores in that market below its own. **Standing of 0.80 or more is trusted.** One bet is one wallet, game, and market (the largest ticket); the same two teams more than a day apart are two games.

**Profitable in the sport and market (2026-11-20 evening, Dale's call).** A trusted wallet counts on a side only where it has **10 or more graded bets in that sport and that market** before the morning and is **up in units on them** (1 unit a bet at its own prices). `TRUSTED_SPORT_MIN_BETS = 10`. The list stores the sports where each trusted wallet passes (`sports` on each row of `morningRank/trusted`, `listVersion` 2), and `trustedSideCount` reads the sport on the position, then the sport of the pick. Why: the moneyline score is the line read alone (the fitted weight on results has been 0 on moneylines every morning checked), so 28 of the 80 trusted moneyline wallets on Nov 20 had losing moneyline records, and a 4u Nuggets stake rested on one of them (18-25 on NBA moneylines). This applies to every side that reads the list: moneylines in every sport, NBA / NFL / CFB spreads, and the count stamps. On Nov 20 it left 51 of 80 moneyline wallets and 41 of 51 spread wallets counting in at least one sport.

**What the requirement cost on the test** (Oct 6 → Nov 19, shipped functions, `research/skill/47_replay_profit.mjs`, `47_all_sports.mjs`, `48_counts_bets.mjs`; in-sample). Core-four moneyline board: **91-55, +49.4u on 382.5u** (+4.1 · +17.7 · +27.6), against 126-61, +98.9u on 525.8u on the line read alone and 136-88, +26.3u on 527.5u as it ran; the tier book at v13 sizes replays at 78-46, +59.6u on 327.0u (−4.8 · +1.9 · +62.4). Stamped steam only: 52-27, +25.0u on 200.0u. Moneylines outside the core four: **76-60, −25.1u on 356.5u** (+8.4 · +1.7 · −35.3), against +5.1u on 499.5u on the line read alone and +26.7u on 350.0u on the tier book. Spread board: **78-62, +19.1u on 305.0u** (+3.2 · +9.7 · +6.3), against 84-67, +17.7u on 325.0u. The wallets' own core-four moneyline bets on days they count: 429-403, +1.1 points against their prices, −18.5u; trusted wallets that do not pass: 813-656, +3.4 points, +76.8u. On NBA / NFL / CFB spreads the requirement sorts the right way: 587-447, +5.3 points, +124.9u against 429-358, +3.1 points, +65.2u. Past moneyline profit has not predicted the next moneyline bet on this data; the requirement is the definition Dale wants for the word, not a tested improvement on moneylines.

**Half stake on moneylines for trusted wallets that are down in units (2026-11-20 evening, Dale's call).** Moneylines read two counts. The **wide** count is every trusted wallet with 10 or more graded moneyline bets in the sport, up or down (`played` on each list row, `listVersion` 3, `trustedSideCount({ wide: true })`). The **profitable** count is the ones that are up (`sports`). A side has to be **ahead by 1 on the wide count** to fire, so a wallet that is down counts for a side and against one. Ahead on the profitable count too → the full v13 size. **Ahead on the wide count only → half the size**, to the nearest quarter unit, never under 0.25 (`v13HalfStake`: 4 → 2, 3 → 1.5, 2 → 1, 1.5 → 0.75, 0.75 → 0.5), after the dog cap. A trusted wallet with under 10 bets in the sport still counts on neither. Stamp `v8_v13MlHalf`; `v8_v13MlWallets` / `Against` / `Margin` are the wide count; `v8_trustedListFor` / `Against` / `Margin` stay the profitable count. Spreads are unchanged: profitable wallets only.

Why: the top-fifth wallets the profit rule dropped did at least as well on their own moneyline bets as the ones it kept (Oct 6 → Nov 19, every sport: dropped 1318-1049, +3.1 points, +143.5u; kept 656-575, +1.0 points, −7.3u; gap 1.5 luck swings; `research/skill/51_dropped_vs_kept.mjs`). Inside the dropped group the wallets with 10 or more bets and down in units were flat on their own bets (668-579, +0.6 points, −0.6u) and the ones with under 10 bets carried it (650-470, +5.8 points, +144.1u); Dale kept the 10-bet requirement anyway. On the board (`research/skill/54_half_live.mjs`, shipped function, missing steam read as flat, in-sample): every sport **210-125, +61.1u on 772.5u** (+7.5 · +36.2 · +17.5) against 167-115, +24.2u on 739.0u on the profit rule alone; core four **109-51, +83.0u on 368.5u** (−1.4 · +35.6 · +48.8) against +49.4u on 382.5u; other sports **101-74, −21.9u on 404.0u** against −25.1u on 356.5u (tennis −23.0u, CS2 −14.8u, soccer +18.2u). The half stakes alone: 61-31, +23.1u on 127.0u. The profit-rule stakes this now blocks because down wallets were against: 18-21, −13.8u on 93.5u. Stamped steam only, every sport: 94-47, +38.9u on 322.3u. The same sides at full size would have been +84.7u on 898.3u.

**Where it is built.** `ensureTrustedList` in the morning cache. The first scan of a date reads every graded position with its price tape (its own read, separate from the skill books), builds the list, and stores the trusted wallets in `morningRank/trusted` (`asOf`, `listVersion`, about 55 KB with the spread records and the totals sport records). Later scans read that document. Every grade run rebuilds it. A row dated that morning or later is never read. A failed read, a failed build, or an empty list leaves the list empty and logs a warning: moneylines then read the tier book as before, and the spread path passes.

**The count.** On one game and market: trusted wallets that are profitable in that sport and market on this side, minus the same on the other side, from the live positions. A wallet on both sides counts once, on its larger ticket.

**v13 moneyline (every sport).** The wallet gate is the wide count (trusted, 10 or more moneyline bets in the sport): **ahead by 1 or more** fires, at half size when the profitable count is not also ahead. Zones and sizes are unchanged (edge under 0 → 2u at −150 or shorter; edge 0–10 by steam → 4 / 2 / 0.75 / 4, steam against 0; edge 10+ → 3u at −150 or shorter, 1.5u longer; juice past −425 and a missing edge / steam / price pass; dog cap after). New PASS reasons `no_trusted_wallet`, `trusted_not_ahead`. Stamps `v8_v13MlList` (`trusted` | `tier`) and `v8_v13MlMargin`. A morning with no list stays on the tier book (confirmed, then tier 4+ form ON, nobody qualified against). The four-sport limit on this gate was lifted the day before go-live on Dale's call; the list itself is unchanged, and NHL / NBA / NFL / CFB scores still set the standing. V12+ ML disable is unchanged: a v13 PASS is 0u.

**Moneyline ladder, from 2026-11-23 (`V13_ML_LADDER_FROM`, Dale's call).** The sizes in the paragraph above are retired from that date. The wallet gate is unchanged (ahead by 1 on the wide count). The half rule, the steam sizes (4 / 0.75), and the 2u on an edge under 0 are gone. Steam is read one way: a move against is 0, and a missing steam is not a move against. A missing edge, a missing price, juice past −425, and an edge under 0 pass (`edge_under`), and the V12+ ML disable makes a pass 0u. **Every sport, edge 0 or more (Dale's call, 2026-11-23; the cells were fit on NHL, NBA, NFL, CFB):** **4u** at −110 to −199 with profitable wallets ahead and edge 5 up to 10 (`band_lead_edge5`); **3u** the same with edge 0 up to 5 (`band_lead`); **2.5u** longer than −110 with profitable wallets ahead (`plus_lead`); **2u** at −110 to −199 with profitable wallets not ahead (`band`); **1u** at −200 to −425 (`heavy_favorite`), on an edge of 10 or more at any price (`edge10`), and longer than −110 with profitable wallets not ahead (`plus`). Profitable wallets ahead is the profitable count ahead by 1. The dog cap still rules (+121 to +150 ≤ 2.5, +151 to +199 ≤ 1.5, +200 ≤ 1, longer 0). On a morning with no list the tier book opens the side and it sizes as profitable wallets not ahead. `v8_v13MlHalf` is always false on the ladder; `v8_v13MlZone` is `band` / `plus` / `heavy`.

**Moneyline spread door, from 2026-11-24 (`V13_ML_SPREAD_DOOR_FROM`, Dale's call).** The wallet gate has a second way in. When the wide moneyline count is **level** (no trusted moneyline wallet on the game, or as many on one side as the other) and the **trusted spread count is ahead by 1 or more on the same team**, the side goes to the ladder. The spread count is the one the spread ladder reads (`trustedSideCount({ market: 'SPREAD' })`: trusted spread wallets that are up in units on spreads in the sport, this team's spread minus the other team's), on the game's spread positions (`spreadPositions`, the sync's `gameMarketPositions(sport, gameKey, 'SPREAD')`). Nothing else changes: edge under 0, a missing edge or price, and juice past −425 pass; steam against is 0; the sizes and the dog cap are the ladder's, and the size still reads the profitable moneyline count (so a door side is usually 2u at −110 to −199 and 1u elsewhere). A moneyline count that is behind stays shut, and a count that is ahead does not read the door. **The door sizes a side that is on the board; it does not open one** (`v13OpensSide` is unchanged). Stamps `v8_v13MlDoor` (`spread` or null), `v8_v13MlSpreadMargin`, `v8_v13MlSpreadWallets`; `v8_v13MlMargin` stays the moneyline count (0 on a door side). Replay with this code, board cards at the lock price with the ladder sizes, NHL / NBA / NFL / CFB / CBB, Oct 6–Nov 22: the ladder alone 123-63, +76.1u on 355u; with the door 144-72, +83.9u on 396u; the door's own plays 21-9, +7.9u on 41u (+4.6u Oct 6–28, +3.3u from Oct 29). In-sample, 30 plays: favorites at −110 or shorter were 13-7, +0.4u on 31u, and the longer prices 8-2, +7.5u on 10u.

**The moneyline count opens the card, from 2026-11-24 (`V13_ML_COUNT_OPENS_FROM`, Dale's call).** Before this a moneyline side reached the ladder only when the v12 score (or a trust probe, top-3, gap lead) put a card on the board, and a second side was never added to a game that already had a card. Now the create pass opens a moneyline side when the **trusted wide count and the profitable count are each ahead by 1 or more** on it (`v13CountOpensSide`) and **no other side of the game is a live staked play** (another moneyline side of the game, stored or built in the same pass, or the other team's spread). It passes the score gate (`promotedBy` `v13-count-open`) and it is added to a doc that already holds the other side. **Nothing about the size changes: the ladder sizes it like any card** (edge under 0, a missing edge or price, and juice pass; steam against is 0; 4 / 3 / 2.5 / 1 and the dog cap). The side is written only when the ladder stakes it at the ticket price (`v13_ml_count_open_no_stake` otherwise), and it carries `v8_v13MlOpenedBy` = `count` so its results can be read apart. A manual stake on the other side keeps it shut. The competing-play check is read when the side is created, not on later scans. Every sport, on a morning the list built. Evidence, Oct 6–Nov 22, moneyline sides with no card and both counts ahead, graded at the wallets' median price because no card price exists: NHL / NBA / NFL / CFB / CBB 58-34, +19.8u at 1u (+6.0u Oct 6–28, +13.9u from Oct 29); at the ladder's lead sizes (3 / 2.5 / 1) and a price 1.5 points worse, +41.0u on 214u, worst day −8.0u. Other sports 55-30, +7.6u at 1u. NFL was 3-8 and −200 to −425 was 11-6, −1.7u. A count of +2 or more was no better than +1. In-sample; the edge and steam gates could not be replayed on these sides, so the live count will be smaller.

**Moneyline spread agreement, from 2026-11-24 (`V13_ML_SPREAD_AGREE_FROM`, Dale's call, second change that day).** Two rules read the same trusted spread count on the team as the door above. From this date the count is read and stamped on every moneyline side, not only a level one. **(1) The bump.** A ladder stake on a moneyline count that is **ahead** takes **+1u** when the spread count is ahead by 1 or more (`v8_v13MlBump` = 1). It is added after the dog cap, so the sizes become 5 / 4 / 3.5 / 3 / 2, and under the cap 3.5 / 2.5 / 2. A side the ladder does not stake (edge under 0, steam against, juice, a dog past +200) gets nothing, and a side either door let in does not take it. **(2) The wide door (`v8_v13MlDoor` = `spread2`).** When the spread count is ahead by **2 or more** and the moneyline count is **not behind**, a side with an **edge under 0 or no edge number** is staked at the price size: **2u** at −110 to −199 (`spread2_band`), **1u** at −200 to −425 (`spread2_heavy`), **1u** longer than −110 (`spread2_plus`). Juice past −425 and a missing price still pass, steam against is still 0, and the dog cap still rules. The profitable moneyline count is not read and there is no bump. On an edge of 0 or more nothing changes: the ladder (with the bump) or the level door sizes the side. **The wide door opens a side** (`v13SpreadWideOpensSide`, create pass): a moneyline side with at least one position that the score did not pick, or the second side of a doc that is already on the board, is created with `promotedBy` `v13-spread-door` (score gate only) and the sticky marker `v8_v13MlOpenedBy` = `spread2`, and only when the path stakes it at the ticket price (`v13_ml_wide_door_no_stake` otherwise). A side with that marker is **always the price size** while the door holds, whatever its edge becomes, and is a pass (`spread_door_shut`) once the spread count falls under 2 or the moneyline count falls behind. A trust-probe side is not marked and sizes like any card. Replay with this code, the ladder sizes at the lock price, NHL / NBA / NFL / CFB / CBB, Oct 6–Nov 22: before 144-72, +83.9u on 396u (+21.2%); after **166-77, +114.7u on 475u (+24.1%)**, Oct 6–28 57-24, +48.8u, from Oct 29 109-53, +65.9u, worst day −5.1u (was −5.9u). The bump's added unit alone: 35-11, +14.0u on 46u (+5.6u then +8.4u). The wide door's plays: 22-5, +16.7u on 33u (+4.4u then +12.4u, worst day −2.0u), of which sides it opened 15-4, +9.3u on 23u and sides already on a card 7-1, +7.4u on 10u. In-sample, and the wide door is 27 plays. The opened sides were graded at the wallets' median price, since no card price exists for them. Live Nov 19–23 as run: staked moneylines with the spread count ahead 5-1; wide-door sides 4-1.

**One old rung still stakes a moneyline from that date: STEAM-C, at 3u (Dale's call).** `applyV12plusMlStakeDisable` takes the pick date and the price. From 2026-11-23 TRUST-G and GAP-LEAD no longer keep a moneyline stake when the path passes. STEAM-C still does, and whatever it arrived at (the 2u rung, or that after the old boosts and cuts) is written as **3u** (`V12PLUS_ML_STEAM_C_UNITS`), under the dog cap, and 0 past −425. A STEAM-C side the old chain already took to 0 stays 0. A path STAKE or MUTE on the same side wins. A moneyline stake is the path's stake, STEAM-C's 3u, or 0. Manual stake, operator kill, and the T-15 freeze still win. Spreads and totals are not read by either change.

Replay (in-sample; Oct 6 → Nov 21, board sides at the lock price, `research/skill/99_ml_list_parts.mjs`; wallets first seen 15 or more minutes before the start). Core four, list ahead and price −425 to +200: as shipped 124-59, +82.1u on 414.0u (+19.8%), halves +35.9 · +46.2, worst day −9.0; **the ladder 112-52, +84.0u on 319.0u (+26.3%)**, halves +38.6 · +45.3, worst day −5.9, deepest dip −10.2. Cells at 1u: −110 to −199 with profitable wallets ahead 30-8, +13.2u (edge 5–10 20-3, +10.9u; edge 0–5 10-5, +2.3u, second half −0.3u); the same band without them 14-6, +3.8u (first half −1.9u); longer than −110 with them 16-13, +6.9u, without 7-5, +3.7u; −200 to −425 18-5, +1.5u; edge 10+ 27-15, +0.3u; edge under 0 or steam against 39-47, −8.8u. +151 to +199 at the 1.5u cap went 0-6. Sides the list was ahead on that never reached the board, at the wallets' average price: band with profitable wallets ahead 18-8, +4.4u; band without 26-20, −1.3u; plus with 19-18, +8.7u; plus without 21-37, −10.3u. Other sports on the same gate: as shipped 106-74, −19.7u on 419.2u; flat 1u 98-70, +3.2u on 168.0u; the ladder there −21.7u on 247.5u (−110 to −199 with profitable wallets ahead 7-13; CS2 −24.8u on 71.5u, ATP −17.5u on 52.5u). Dale put the ladder on every sport with that number in front of him. Soccer alone: shipped +21.8u on 154.2u, the ladder +16.2u on 80.0u, 1u +7.8u on 63.0u. Old rungs kept when the path passed: TRUST-G 50-48, −10.1u on 234u; GAP-LEAD 3-7, −4.8u; STEAM-C 11-4, +16.6u on 36u (kept, at 3u; the 3u size was not replayed). The cells and the cuts at 5 and 10 were chosen on this window.

**Trusted spread path, every sport, from 2026-11-23.** Runs last on a spread and owns the stake: what the rungs before it wrote is replaced, so no older rung stakes a spread on its own. Two numbers from this morning's list and the positions on the game. **Count**: trusted spread wallets profitable in this sport on this side, minus the same on the other side. **Records**: every wallet with 10 or more graded spread bets has a record; the records on this side added up, minus the other side. **The gate is the count ahead by 1 or more and the records ahead by 2 or more. Outside the gate the side is 0.** Inside it:

| Stake | Cell | Reason stamp |
|---|---|---|
| 3u | price shorter than +100, records ahead by 4 or more | `records_4` |
| 1u | price shorter than +100, records ahead by 2 up to 4 | `records_2` |
| 1u | price +100 or longer, line of 7 points or under | `plus_short_line` |
| 0 | price +100 or longer, line over 7 points (laying or taking), or no line | `plus_long_line`, `plus_no_line` |
| 0 | no price, or juicier than −425 | `no_price`, `juice` |

A morning with no list, or a list with no records, is 0 on every spread (`no_list`, `no_records`). The v12 score is not read; the sync locks a side the path stakes so the board shows it. Tier `LIST-SPREAD`, `v8_rescuedBy=list-spread`, `mutedBy=list-spread`, stamps `v8_trustedSpread*` (rule `ladder`, plus `v8_trustedSpreadLine`), `v8_unitsPreTrustedSpread`. The line is the ticket's: the lock line, else the peak line. Manual stake, operator kill, and the T-15 freeze win. Code: `src/lib/trustedSpreadPath.js`.

**Moneyline bump on a spread ladder stake, from 2026-11-24 (`TRUSTED_SPREAD_ML_BUMP_FROM`, Dale's call).** A side the ladder stakes takes **1u more when the trusted moneyline wallets are ahead on the same team**: 3u → 4u, 1u → 2u (`plus_short_line` included). The moneyline count is the wide count the moneyline ladder's gate reads (`trustedSideCount({ market: 'ML', wide: true })`: trusted moneyline wallets with 10 or more graded moneyline bets in the sport, up or down, this team minus the other team), ahead by 1 or more, on the game's moneyline positions (`mlPositions`, the sync's `gameMarketPositions(sport, gameKey, 'ML')`). A count that is level or behind leaves the stake as the ladder set it. The gate does not read the moneyline: a side the ladder leaves at 0 stays 0. The reason stamp is unchanged; stamps `v8_trustedSpreadMlMargin`, `v8_trustedSpreadMlWallets`, `v8_trustedSpreadBump` (1 or 0). Replay with this code, board cards at the lock price, NHL / NBA / NFL / CFB / CBB, Oct 6–Nov 22: the ladder 75-43, +62.3u on 216u (+26.7u Oct 6–28, +35.6u from Oct 29); with the bump +78.4u on 251u (+29.7u, +48.7u), worst day −3.0u. The 35 bumped stakes went 26-9: +32.7u on 65u at the ladder size, +48.8u on 100u bumped. In-sample: the first half is 5 bets (4-1), and ladder stakes with the moneyline count **behind** also won (21-10, +18.8u on 53u) while level was 28-24, +10.8u on 98u, so agreement is not a clean order.

Earlier dates read the rule of their day. 2026-11-22, NBA, NFL, and CFB only: the same gate, 3u with the count ahead by 2 and the records ahead by 4 at a price shorter than +100, 2u for the rest of the gate at a short price, 1u at +100 or longer; no price, juice, a morning with no list, and every other sport stayed on the stake that arrived (rule `gate`). 2026-11-20 and 21: ahead by 3 or more at a price shorter than +100 on a positive v12 score was at least 2u, behind was 0, everything else stayed (rule `ahead_3`).

Replay (in-sample; Oct 6 → Nov 21, the shipped function on every board side at the lock price and lock line, `research/skill/101_ladder_replay.mjs`; wallets first seen 15 or more minutes before the start). NBA, NFL, CFB board, 595 sides, 45 days: as it ran 78-76, −17.9u on 353.0u; the 2026-11-22 ladder 80-52, +61.6u on 253.0u (+24.3%); **this ladder 74-42, +62.1u on 214.0u (+29.0%)**, halves +26.7 · +35.4, worst day −3.1, deepest dip −4.1. Cells at 1u: short price with records ahead by 4 or more 34-15, +17.0u; short price with records 2 up to 4 23-18, +2.7u (second half +0.2u); plus price on a line of 7 or under 17-9, +8.5u; plus price on a line over 7 6-10, −3.8u. Stakes the path took to 0, at the size that ran: 51-61, −41.3u on 261.8u. Every sport's board, 688 sides: as it ran 85-82, −20.4u on 376.5u; this ladder 75-43, +62.3u on 216.0u. NHL had 2 gate sides on the board (1-1) and CBB had none, so those spreads are nearly all 0 under this rule; the older rungs there ran 5-6, −5.2u on 20.5u (NHL) and 2-0, +2.6u on 3.0u (CBB). Gate sides that never reached the board plus Sep 10 → Oct 5, at the Pinnacle fair price plus 2 cents: the 2026-11-22 ladder 46-39, +2.4u on 145u; this ladder 43-27, +18.9u on 112u, first half −2.1u. The cells were chosen looking at both sets: 217 gate sides in all. A fifth cell, 0 when the price moved against by a cent, was tested and left out: it was measured to the closing price, and the sync's own move number flagged 1 of those 20 sides.

**Trusted total path, every sport, from 2026-11-23 (`TRUSTED_TOTAL_FROM`, Dale's call).** Runs last on a total and owns the stake: what the rungs before it wrote is replaced, so no older rung stakes a total on its own. It does not read the trusted standing (trusted totals bets were 194-209, −20.6u against their own prices; that count is still stamped for the record). It reads four things from this morning's list and the positions on the game. **Count**: a list wallet has 10 or more graded totals bets in this sport before the morning and is up in units on them at its own prices; list wallets on this side minus list wallets on the other side. **Records**: every wallet with 10 or more graded totals bets in this sport has a sport record, its results there against its own prices (wins minus the sum of its prices, over the luck in that many bets); the records on this side added up, minus the other side. **Steam**: how far the price had shortened since the open when each wallet on this side was first seen, in percent (`sinceOpenPct` on the `first` row of the position's ticket tape, written before the start); the middle wallet's number, the lower one of two. **Against**: every tracked wallet on the other side, on the list or not. A wallet on both sides counts once, on its larger ticket.

**From 2026-12-31 the ladder below is replaced by one size (`TRUSTED_TOTAL_ONE_SIZE_FROM`; see TRUSTED TOTAL PATH, ONE SIZE at the top): count ahead by 1 or more and a steam read under 8% is 2u.** A pick dated before that reads this ladder.

**The gate is the count ahead by 1 or more and steam of 1% or more. Outside the gate the side is 0.** Inside it:

| Stake | Cell | Reason stamp |
|---|---|---|
| 3u | steam 1% up to 8%, no tracked wallet on the other side | `unopposed` |
| 2u | steam 1% up to 8%, wallets on the other side, records ahead by 1 or more | `opposed_records_ahead` |
| 0 | steam 1% up to 8%, wallets on the other side, records ahead by under 1 | `opposed_records_short` |
| 0 (1u rung, stamped only) | steam 8% or more, no list wallet on the other side | `heavy_steam_stamp_only` |
| 0 | steam 8% or more with a list wallet on the other side | `heavy_steam_opposed` |
| 0 | count not ahead | `behind`, `not_ahead`, `no_list_wallet` |
| 0 | no first-sight steam read, or steam under 1% | `no_open_read`, `not_shortened` |
| 0 | no price, or juicier than −425 | `no_price`, `juice` |
| 0 | a manual stake on the other side of the game | `manual_against` |

The 1u rung is one constant: `TRUSTED_TOTAL_HEAVY_STAKES = false` stamps `v8_trustedTotalRung = 1` and leaves the side at 0; `true` stakes it (reason `heavy_steam`). A morning with no list, or a list with no totals sport records, is 0 on every total (`no_list`, `no_records`). The v12 score is not read. **The path opens the side itself** (`trustedTotalOpensSide`): the create pass builds a side the score did not pick, adds it to a doc that already holds the other side, and skips it when the real ticket price is juiced or missing (`list_total_no_stake`); reconcile locks a side the path stakes (`list_total_path`) and a v12 flip does not supersede it. Only one side of a game can pass the gate. The read is live until the T-15 freeze: a wallet arriving on the other side takes a 3u side to 2u or 0, and a side the path staked on an earlier scan and no longer stakes is written as a mute so the lock units follow the bet. Tier `LIST-TOTAL`, `promotedBy=list-total` on a side it opened, `v8_rescuedBy=list-total`, `mutedBy=list-total`, stamps `v8_trustedTotal*` (action, reason, units, rung, margin, wallets, against, wallets for and against, records, steam, steam reads, odds), `v8_unitsPreTrustedTotal`. Manual stake, operator kill, and the T-15 freeze win. Code: `src/lib/trustedTotalPath.js`; the sport records are `sportRecords` on `morningRank/trusted` (`listVersion` 5, every wallet with a record, trusted or not).

What the older code no longer does on a total from that date: every rung that wrote a totals stake (press ladder, TRUST rungs, TOTAL-MINI, top-3, gap lead, tier-5 band, the boosts and cuts) is still evaluated and stamped, and its number is `v8_unitsPreTrustedTotal`; the stake is the path's. The create pass's older "pick on the other side" drop and the write pass's OPP hold do not drop or shrink a side the path staked.

Replay (in-sample; the shipped functions on every graded game side with the morning's sport records rebuilt each day, wallets first seen 15 or more minutes before the start, 1 unit at the closing fair price, `research/skill/147_totals_ladder_js_replay.mjs`; the shipped rung matches the research rung of step 146 on 6,378 of 6,432 sides). NBA, NFL, CFB, NHL, CBB, Sep → Nov 21: **as staked 81-42, +97.7u on 304u (+32.1%)**, 43 days, worst day −4.9u. Cells at 1u: 3u rung 42-16, +23.9u (halves +19.7 · +4.2); 2u rung 39-26, +12.9u (+3.8 · +9.1); the stamped 1u rung 21-11, +7.8u (−0.9 · +8.8); count ahead and opposed with records short 31-28, +2.3u; heavy steam with a list wallet against 7-7, −0.2u; count ahead with steam under 1% 109-120, −10.5u; count ahead with no steam read 164-183, −16.2u. MLB (Aug → Oct): 40-21, +44.4u on 137u; 3u rung 12-3, 2u rung 28-18, 1u rung 3-3. The rung lines were drawn after seeing both samples. By sport on the research ladder with the 1u rung staked (step 146): CFB 43-16, +70.9u; NBA 29-15, +24.2u; CBB 10-7, +6.8u; NFL 6-4, +4.2u; **NHL 13-11, −2.9u**. On the board at the card price since Oct 6 the 3u rung was 15-5 and the 2u rung 15-12; 87 of 140 ladder sides were not board picks, which is why the path opens its own sides. What it replaces: staked board totals off the ladder were +13.5u on 198.5u (97 sides, halves +17.0 · −3.5).

**Every side.** `v8_trustedListFor`, `v8_trustedListAgainst`, `v8_trustedListMargin` on every moneyline side in every sport, and on every NHL / NBA / NFL / CFB spread and total side.

**Evidence before the profit requirement, Oct 6 → Nov 19, the functions as first shipped on the lists the morning build would have produced each day** (`research/skill/35_replay.mjs`, `39_gate_check.mjs`). Halves cut Oct 16 / Oct 28. All in-sample. The rows with the requirement are in the paragraph above.

| Cell | Record | Units | Windows |
|------|--------|-------|---------|
| Trusted wallets' own ML bets, 1u | 1242-1059 | +58.2u | −8.1 · +42.9 · +23.5 |
| Trusted wallets' own spread bets, 1u | 1055-861 | +173.7u | +0.3 · +76.6 · +96.8 |
| ML board, v13 sizes, list ahead (shipped gate) | 126-61 | +98.9u on 525.8u | −1.7 · +39.6 · +61.0 |
| ML board, same sizes, list not ahead | 119-91 | +6.4u on 517.8u | +4.1 · −16.5 · +18.8 |
| ML board as it ran | 136-88 | +26.3u on 527.5u | −19.2 · +27.9 · +17.5 |
| Spread board as it ran | 70-63 | −1.2u on 290.5u | +3.2 · +6.2 · −10.6 |
| Spread board with the path | 84-67 | +17.7u on 325.0u | +0.6 · +16.9 · +0.2 |
| Spread rescues and floors (new 2u) | 21-10 | +20.0u on 62.0u | 0.0 · +5.6 · +14.4 |
| Spread stakes the path zeroes, as they ran | 5-6 | −0.8u on 25.5u | +2.5 · −5.1 · +1.8 |
| Every two-sided NBA/NFL/CFB spread, list behind, 1u | 193-243 | −56.8u | −2.6 · −27.7 · −26.5 |

**Outside NHL / NBA / NFL / CFB the moneyline gate is not proven** (`research/skill/40_all_sports.mjs`, 642 graded board sides, steam stamped on 167). Trusted wallets' own moneyline bets there: 732-565, +78.0u, +2.0 points against their prices, all three windows green; rated but not trusted 3215-2755, +39.0u, +0.4 points. On the board at v13 sizes, missing steam read as flat: tier book gate 86-54, +26.7u on 350.0u; trusted list ahead 114-74, +5.1u on 499.5u (+7.9 · −1.8 · −1.1). Stamped sides only: tier 27-20, +2.5u on 116.0u; list 35-16, +17.7u on 130.5u. Soccer list +19.8u on 182.0u (tier +30.6u on 201.5u); CS2 list −15.8u on 117.0u (tier +2.3u on 49.0u); ATP list −4.8u on 83.5u (tier −10.3u on 45.0u). The list behind at 1u flat: 37-59, −19.0u.

**Sport door, moneylines outside NHL / NBA / NFL / CFB, from 2026-11-25 (`SPORT_DOOR_FROM`, Dale's call; `listVersion` 6).** The list's standing is set on NHL, NBA, NFL, and CFB bets and its price read needs a sharp-book line, so a wallet that only bets CS2, UFC, tennis, LoL, CBB, soccer, MLB, or WNBA never got a standing. The door is a second way onto the moneyline count in those sports only. The four standing sports, spreads, and totals do not read it.

- **The read (house CLV).** For a wallet's bet first seen before the start: the first-sight price of the **last other tracked wallet** on the same market (`conditionId`) before the start, turned to the wallet's side by `asset`, minus the wallet's own first-sight price. That later ticket has to be first seen more than 60 seconds after the wallet's. Prices from 2¢ to 98¢ only. A wallet stored at a flat 0.50 on 90% of 10 or more rows is left out both as a bettor and as a close (today that is `11f1d2`). Each read is held to ±10 points. Our own tape only; no outside pull.
- **The score.** Per wallet and sport, from its moneyline and spread bets dated before the morning: `average read × reads / (reads + 25)`.
- **The bar.** `SPORT_DOOR_MIN_READS = 12` reads in that sport and a score of **+0.45 points or better** (`SPORT_DOOR_BAR = 0.0045`). At 12 reads that takes an average of +1.39 points; at 20, +1.01; at 30, +0.82; at 50, +0.68; at 100, +0.56.
- **What it does.** A wallet through the door in a sport counts on that sport's moneylines exactly as a trusted wallet does. The second gate is unchanged: 10 or more graded moneylines in the sport to count on the wide count, and up in units on them to count on the profitable count. Sizes, zones, caps, the −425 mute, manual stakes, operator kill, and the T-15 freeze are unchanged.
- **Where it lives.** `houseTape`, `houseRead`, `sportDoors` in `src/lib/trustedList.js`. The morning cache reads four more fields (`conditionId`, `asset`, `firstSeen`, `commenceTime`) and stores a `doors` array in `morningRank/trusted`. Scan log line `SPORT DOOR: …`. Stamps on non-standing moneyline sides: `v8_sportDoorFor`, `v8_sportDoorAgainst` (wallets counted on the wide count that the list does not trust).

Why (in-sample, wallets' own next moneyline bets at the price they paid, 1u each, `research/skill/236a_clv_levels.py`, `237a_optimal.py`): a point of house CLV on a bet is worth about 0.75 points of win rate in the five sports (±0.20), and a point of past sport house CLV shows up as 0.72 on the next bet. Score at the bar or better, 12+ reads: five sports (ATP, CS2, LoL, UFC, CBB) **149-128, +5.0u, +1.1 points (±2.8)**, 11 wallets; every sport outside the four **365-297, +48.8u, +3.3 points (±1.8)**. Score under −0.25: 552-461, −45.1u in the five sports. Sport profit did not carry to the next bet and is not part of the bar. The sharp-book read shows no trend in these sports.

**Not proven on our cards.** Replay at lock odds and ladder stakes, Oct 6 → Nov 23 (`research/skill/238b_cards_shipped.py`), five sports: live list 54-48, −39.0u on 159.5u; with the door 59-55, −36.5u on 185.5u. Cards the door adds 11-11, −4.4u on 40.0u; cards it takes away (a door wallet on the other side) 6-4, −5.7u on 16.0u. 22 and 10 cards. Soccer has no sides in the board file used and was not replayed. MLB and soccer graded records look tilted toward winners, so read gaps between groups there, not raw records.

On the live graded positions the morning of Nov 25 (`research/skill/238c_live_doors.mjs`, read-only): 23 wallets through, 12 the list had not trusted. New on the count: CS2 `7381c0` `806c4a` `4b7df1` `9214c2` `24029c` `a155d6`; UFC `621848`; soccer `0cd77e` `733c1a` `a0cff6` `767ff5`; MLB `4c8ed9` `0cd77e`. No new wallet in tennis, LoL, or CBB. The library's list matches the research list on the same data, 28 of 28 wallet-sports.

The ML rows in the table read a missing steam stamp as flat (steam is stamped on every side from Nov 15). Read strictly, where a missing steam passes, the shipped gate is 69-35, +31.9u on 282.8u. The spread mute rests on the wide sample, not on the 11 stakes it would have zeroed.

---

## PRESS LADDER — authoritative stake from 2026-10-06

_Code: `src/lib/pressLadderOverlay.js` · wired in `scripts/syncPickStateAuthoritative.js` (create + reconcile) · tests `tests/testPressLadderOverlay.mjs`_

From `PRESS_LADDER_FROM = 2026-10-06` the press ladder is the **only** thing that sets `finalUnits` and `v8_hcStakeTier` on a side. AGS v12 still selects the side (`score > 0` or 0u). The legacy chain below (Paths A–E, EDGE, tape, qConv, FOOLS, flinch, climate, steam-tail, HARD+, form×tier) keeps running and keeps writing its stamps as diagnostics, and its unit decision is overwritten right before the odds-cap choke. Manual stake (`manualStake`) still wins. Operator kill still wins. **Heavy-favorite last-publish mute** (american odds juicier than −425 → 0u, `mutedBy=fav-juice`) still wins after the ladder — PRESS / TRUST / PRESS-M cannot lock those long favorites. **Press-edge / net clamp** (`PRESS_EDGE_NET_FROM = 2026-10-25`) is the last size cut after that mute. T-15 freeze unchanged.

**Inputs (all day-of, from the live sync):** `wd` = live hydrated wallet details on the side (`mapPositionsToStakeWalletDetails`), each wallet's `sizeRatio` = this bet ÷ that wallet's **sport-local** mean graded stake (`stakeSizeRatio`), the wallet's sport book `bySport[sport].positions` (`n`, `wr`, `dollarRoi`) from `data/wallet-profiles.json`, Door 2 = `isConfirmedSportRec` (n≥6 · WR≥55 · $ROI>3), Pinnacle side odds, steam from the ticket tape (`isSteamOn`).

**Gate (all four):**

| # | Gate | Rule |
|---|------|------|
| 1 | Money | FOR dollars ÷ all dollars on the market **≥ 60%** |
| 2 | Seasoned press | ≥1 FOR wallet with sport `n ≥ 15` and `sizeRatio ≥ 1.5×` |
| 3 | No Door-2 against | 0 Door-2 wallets on the other side |
| 4 | Door-2 for | ≥1 Door-2 wallet on our side |

**Ladder (gate passes):** band from the largest press — `≥3.0× → 5` · `≥2.0× → 4` · else `3`. Price step — **0** when clean (no steam, not a heavy ML favorite ≥ 60% implied), **−1** when moved and edge ≥ 0, **−2** when moved and edge < 0. Edge = mean WR of FOR wallets with `n ≥ 10` minus implied (ML) or 52.4 (spread / total). Units = band − step (floor 1u) for bands 5 and 3: **5 / 4 / 3u** and **3 / 2 / 1u**. **Band 4 (2–3×) is cut to 2 / 1 / 2u** (2026-10-09; `PRESS_BAND_4_UNITS`): clean 19-17 −0.5% on the Aug 1 → Oct 5 re-run, moved edge ≥ 0 4-6 −18%, moved edge < 0 17-5 +4.9%. **Dog cap** (2026-10-09): a side priced **under 50% implied** on any market type is **1u** whatever the band (`PRESS_DOG_IMPLIED_MAX`, `PRESS_DOG_UNITS`; reason suffix `_dog_cap`; no price → no cap): PRESS dogs were 18-21 −11.6% flat, 135u → −15.5u, clean band 3 under .50 5-11. Odds cap applies after. Stamp tier **`PRESS`**.

**R6 rung (gate 2 fails):** no seasoned press, but **≥2** seasoned FOR wallets at `sizeRatio ≥ 1.0×`, 0 Door-2 against, money ≥ 60% → **2u**, tier **`PRESS-R6`** (1u at launch 2026-10-06; 2u from the 2026-10-07 sizing audit, 20-9 +27.9% on the Aug 1 → Oct 5 re-run). Removed if 60 stamped plays are negative.

**PRESS-X rung (only gate 3 fails; 2026-10-06 midday):** gates 1, 2, 4 pass, Door-2 margin (for − against) **≥ +1**, and **every** Door-2 against wallet is betting **under 1.0×** its own sport-local usual size → **3u with steam off / 2u with steam on**, tier **`PRESS-X`**, no price step (2u flat at launch; split 2026-10-07 on the audit: steam off 13-3 +46.5%, steam on 5-2 +0.5%). Research on the 99 gate-3-only failures: 18-5 +32.5% (P2 +33.5%, P3 +31.5%), fourteen lead pressers; tied/negative margin −2.4%; against at/over normal size −4.8%; thin against (under 15 bets) −32.4% overall but 4-2 inside this shape, so it is allowed and watched. Stamps `v8_pressDissenters`. Judged in the stamp record like R6.

**PRESS-N rung (gate 4 fails with nothing informed either side; 2026-10-06 afternoon):** money ≥ 60%, seasoned press ≥ 1.5×, **zero** Door-2 FOR and **zero** Door-2 against, and the biggest presser's sport book has **≥ 50 bets** → **3u clean and moved** (moved = steam on or heavy ML favourite; still stamped as price step 1), tier **`PRESS-N`** (2u clean / 1u moved at launch; clean 3u from the 2026-10-07 audit on 43-21 +27.4%; moved raised to 3u 2026-10-09 on 23-11 +8.0%). Research: 66-32 +20.6% flat, positive in all three periods (P1 +20.7%, P2 +13.3%, P3 +26.7%), 21 lead pressers, +20.5% without the largest; clean 42-18 +32.7%, moved 24-14 +1.6%; presser with 30-49 bets 10-11 −25.0% and 15-29 bets 11-7 +6.2%, which is why the depth line is in the rule. Unit-weighted +25.2%. Same promotion/removal contract as R6.

**PRESS-U rung (gate 2 fails, 2026-10-06 afternoon):** money ≥ 60%, Door-2 FOR ≥ 1, Door-2 margin **≥ +1**, every Door-2 against wallet **under 1.0×** its usual size, and **no** seasoned press → **2u flat**, tier **`PRESS-U`** (1u at launch; 2u from 2026-10-09 on 18-11 +11.9%). Research: 18-11 +11.9% on 29 plays (P2 5-5 −15.5%, P3 13-6 +26.4%); directional, not period-confirmed, and the no-press control (against at/over 1.0×) was 8-6 +8.2%, so the undersize test is unproven without a press. Shipped at 1u on the R6 contract: promote to 2u after 60 stamped plays with positive flat ROI, remove if 60 are negative. Stamps `v8_pressDissenters`.

**STEAM-C rung (the market overrules a small dissent, 2026-10-06 evening):** Pinnacle steam **on** toward this side (the same `isSteamOn` input the price step reads: tier steam/gold or tape steam-on at lock), **≥ 1** Door-2 against wallet, Door-2 margin **≤ 0**, every Door-2 against wallet **under 1.0×** its usual size, and **no** seasoned press against (AG wallet with n ≥ 15 at ≥ 1.5×). **No money gate.** → **2u flat**, tier **`STEAM-C`** (1u at launch; 2u from the 2026-10-07 audit: 57-27 +31.6%, +18.5pp, every half-month positive, both sides of .50 positive). Research on the steam era (Aug 19 → Oct 5, 2,352 sides at 0u): 57-27 +31.6% flat, positive in all four half-months (+16.8 · +51.5 · +28.6 · +21.3), ML 27-14 / spread 8-3 / total 22-10, steam already-on 27-14 / arriving 30-13, 28 of 39 days positive, p 0.0001 vs the 0u pile; the same wallet shape with steam off is 134-167 −17.6%, and steam toward a side the proven wallets are FOR is negative (Door-2 margin ≥ +1 with steam 88-101 −16.0%). A Door-2 against at/over 1.0× (43-49 −3.5%) or a seasoned press against (35-41 −6.4%) kills it. Steam is a lock-time input, so the rung fires on the cycle steam turns on (already-on at first flag, arriving at T-60 / T-15) and the T-15 freeze settles it. Removed if 60 stamped plays are negative. Stamps `v8_pressDissenters` and `v8_pressSteamOn`.

**PRESS-M rung (the mirror of a muted V12 side, 2026-10-07):** the V12 side of a market sits at **0u** under the ladder and the **other** side carries the ladder shape — money **≥ 60%**, seasoned (n ≥ 15) press **≥ 1.5×**, **zero** Door-2 against (Door-2 FOR either way) — while its own v12 score is ≤ 0 or no-signal → that other side is staked **1u flat**, tier **`PRESS-M`**. One side per market: the mirror never fires while any sibling side carries units (ladder or manual), and the V12 side is written `superseded: true, supersededReason: press_m_mirror` (0u record intact, card hidden) for as long as the mirror carries units; when the mirror drops to 0u it is superseded by the normal v12 side-flip and the V12 side comes back. Mechanics: on an existing doc the V12 side's reconcile supersedes itself, the doc goes ghost and the create-missing pass builds the mirror side (`v8_pressMirrorForceCreate`, `promotedBy = ags-unified-v12`, `lockStageReason = press_m_mirror`); a mirror side that already has a stake-side doc promotes itself in reconcile (`appliedReason = press_m_ags_bypass`). Research Aug 1 → Oct 5 on the 96 0u V12 sides whose opposite side had this shape: V12 side 30-66 flat; the mirror 66-30 +20.4% (P1 13-7 · P2 23-13 · P3 30-10), 36 distinct pressers, no Door-2 either side 36-14, full PRESS shape 30-16; the same gates without the V12 mute (money alone 156-145, press without money 36-37, unseasoned press 33-22) did not separate. Other-side lock odds in the backtest were approximated (ML 1 − implied + 2.25% vig, spreads/totals −110); W-L exact. Same contract as R6: promote to 2u after 60 stamped plays with positive flat ROI, remove if 60 are negative. Stamps `v8_pressMirror {fires, v12Side, v12Score, siblingStaked, shapeRung, shapeUnits, reason, at}`; `v8_pressRung = PRESS-M`, `v8_pressUnits = 1` on the staked side.

**STEAM-S rung (the market overrules a seasoned wallet's ordinary bet, 2026-10-07):** Pinnacle steam **on** toward this side (the same `isSteamOn` input STEAM-C reads, already-on or arriving), **no** seasoned press on either side (gate 2 fails and no AG wallet with n ≥ 15 at ≥ 1.5×), **≥ 1** AG wallet with the biggest AG at **1.0–1.5×** its usual (a normal-size bet, not a press and not dust), seasoned (n ≥ 15) wallets **AG ≥ FOR** with **≥ 1** seasoned AG, money FOR **20–60%**, and implied win % **≥ 40%** (fail-closed when the side has no odds) → **2u flat**, tier **`STEAM-S`** (1u at launch; 2u from the 2026-10-07 audit, 17-5 +45.5% on the live-row re-run, 27-6 in its research). Sits after STEAM-C and R6 in the ladder (money < 60% here, so it never overlaps a money-gated rung). Research on the steam era (Aug 19 → Oct 5, every V12 side): 27-6 +55.2% flat (P2 10-2 · P3 17-4), positive in all four half-months, 0u part 19-5 +48.5%, ML 11-3 / spread 5-2 / total 11-1, MLB 20-4 / other 7-2, steam already-on 14-5 / arriving 13-1; the same wallet shape with steam off is 18-28 −24.4%; the AG under 1.0× is 8-5 with the 0u part 4-4 (STEAM-C's wallet); when our seasoned wallets outnumber theirs (margin ≥ 1) steam confirming the lean is 45-36 with the 0u part 25-27, so the rung stops at even; a ladder-rejected pressed side with steam toward it is 17-36, so the no-press-FOR line is part of the rule. One wallet (…4b912c) is the seasoned AG on 17 of the 30 open plays; without it 12-1. Removed if 60 stamped plays are negative. Stamps `v8_pressDissenters` (the seasoned AG wallets), `v8_pressVeterans`, `v8_pressSteamOn`, `v8_pressRung = STEAM-S`, `v8_pressReason = steam_s_seas<F>v<A>_ag<ratio>x_money<pct>_steam_on`.

**SOLO-Q rung (the quiet unopposed favourite, 2026-10-07):** **zero** wallets against, Pinnacle steam **off** toward this side (same `isSteamOn` input, negated), implied win % in **[50%, 60%)** (fail-closed when the side has no odds), and the FOR side is either **dust** (every FOR wallet under **0.75×** its usual; an unknown size ratio counts as dust, as in the research) or **one ordinary bet** (biggest FOR at **1.0–1.5×**) from a wallet whose sport last-10 is **hot** (`bySport[sport].form.actionL10`, ≥ 8 decided, ≥ 70% won) → **1u flat**, tier **`SOLO-Q`**. Sits after STEAM-S. The money gate passes trivially on an unopposed side (money share 1.0), so every money-gated rung keeps precedence; a seasoned press FOR is PRESS / PRESS-N land and never reaches this rung (biggest FOR < 1.5× by construction). Research on the steam era (Aug 19 → Oct 5, all 590 unopposed V12 sides): 61-26 +31.1% flat (0u part 59-25 +31.3%), P2 22-10 · P3 39-16, every half-month positive, 7 of 8 weeks positive, max drawdown 4.0u, calibration +17pp; ML 18-4 / spread 18-9 / total 25-13; MLB 29-9, football/hockey/WNBA 29-16; without the two busiest wallets 40-15; dust 47-23, ordinary + hot 14-3; Door-2 FOR ≥ 1 inside it 25-5 (the tier-up candidate). Every neighbour fails: steam ON 10-10, implied 60–70% 18-16, 40–50% 15-35 −41.9%, the light band (0.75–1×) 9-15, the ordinary bet without hot form 7-15, a single dust wallet against 33-28. Why: price comes first on the unopposed book (under 50% implied is 60-109 −28% and loses in every era and sport), steam toward a lonely side is the market catching up (50%+ with steam ON 40-34, OFF 147-94), and form matters only where the wallet actually bet. The one control against it: the pre-steam weeks (Aug 1–18, no steam tape) were 19-23 for the shape. Same contract as R6: promote to 2u after 60 stamped plays with positive flat ROI, remove if 60 are negative. Stamps `v8_pressVeterans` (the FOR wallets named by the shape), `v8_pressDissenters = []`, `v8_pressSteamOn = false`, `v8_pressRung = SOLO-Q`, `v8_pressReason = solo_q_<dust|ordinary_hot>_for<ratio>x_imp<pct>_steam_off_unopposed`.

**FADE-F (the lone streaking loser, 2026-10-07) — a rescue rung and a veto over the whole ladder.** A **floor wallet** is the mirror of Door 2: sport book **n ≥ 15 at WR ≤ 45**. A market is a **FLOOR-FADE** market when **exactly one** floor wallet is in it (either side), it is on a **career losing streak ≥ 3** (every `bySport[*].form.recentAction` row merged by date, pushes skipped, trailing losses counted — computed client-side from the existing profile export), it bet **under 1.5×** its usual (fail-closed when the size ratio is unknown), and **its side** is priced **under 65% implied** (fail-closed when the side has no odds; the floor side's implied is `1 − ours` when it is against us). Then: **the floor wallet is against us and no rung fired → 2u flat, tier `FADE-F`** (1u at launch; 2u from the 2026-10-07 audit, 29-14 +24.0%) (reason `fade_f_floor_against_<wallet>_n<n>_wr<wr>_streak<k>_<ratio>x_floor<pct>`); **the floor wallet is on our side → 0u whatever rung fired** (reason `fade_f_veto_of_<rung|none>:floor_for_…`, `mutedBy = fade-f-veto`); **a side the ladder already staked keeps its rung and units** (the staked part of the shape is 3-4; the lift is in the 0u part). Steam is not an input. Research, market level (Source B walk-forward, Apr 19 → Oct 4, 340 clean two-sided markets): the floor side is **89-251 (26.2%, −12.5pp vs price)**; fading it is **+18.0% at the inferred price** and **70-139 +22.9% at the other side's real paid odds** (209 markets with both prices); every period negative for the floor side; **+61.4u over 24 weeks, 3 losing weeks, worst −3.3u**; the same wallet shape with streak 0–2 is 557-634 **−1.0pp** (the streak is the signal); monotone in the streak (≥2 −9.0, ≥3 −12.5, ≥5 −15.0pp); best at .50–.65 (37-60), the .65+ cap holds (8-2 the other way); CFB is the one sport where it fails (10-14). On V12 sides (Aug 1 → Oct 5, every side staked or not): **pick against the floor side 34-19 +17.9%**, 0u part **31-15 +24.2%** (steam era 22-14 +9.7%, pre-steam 9-1, steam off 23-8 +42.2%, steam on 8-7), staked part 3-4; the control without the streak (pick against a floor wallet that is not streaking) is 119-96 +0.9%, 0u part 99-82. **Pick is the floor side 17-33 −33.2%** (0u 16-29, staked 1-4 −3.4u: PRESS phi_laa W, sfg_tex L, lva_nyl L; PRESS-R6 nym_wsh L, tbr_atl L); control 109-107 −3.5%, staked 15-8. The sport-local-streak variant is weaker (BOOST 0u 32-19 +15.7%, VETO 21-29 −19.1%), so the career streak is the rule. 0u BOOST rows by upstream mute: none 12-4, ags-quality-veto 7-1 (these stay at 0u — the v12 score ≤ 0 gate is upstream of the ladder and unchanged), fools-gold-flat 2-4, tape-weak 2-2, steam-tail 2-0, believed-cut 2-0, ev-drift-edge 0-2; by sport MLB 19-6, CFB 6-4, NFL 2-3, WNBA 3-0, NHL 1-0, SOC 0-1, UFC 0-1; roughly 5 rescues a week. Removed if 60 stamped plays are negative; the veto is reviewed against its own 60. Stamps `v8_pressFloorFade = { status: BOOST|VETO|null, wallet, dir, n, wr, streak, ratio, floorImplied, reason }` on every evaluated side (so the read is on record where the policy did nothing), `v8_pressRung = FADE-F` / `v8_pressReason` on a rescue, `v8_pressRung = null`, `v8_pressUnits = 0` and the veto reason on a veto.

**Sizing audit (2026-10-07, Aug 1 → Oct 5, every V12 side, the ladder re-run on the live wallet rows with the live oddsCap):** the staked book was 437-224, flat +19.2%, 1,165u → +199u (+17.1% per unit), maxDD −28.7u. Yardstick: PRESS band 3 clean, 3u for 31-22 +8.9% flat (Kelly 11%). Rungs above that per unit were re-sized: STEAM-C 1u → 2u (57-27 +31.6%, Kelly 29%, 4/4 halves), PRESS-N clean 2u → 3u (43-21 +27.4%), PRESS-X 2u → 3u steam off / 2u steam on (13-3 +46.5% / 5-2 +0.5%), STEAM-S 1u → 2u (17-5 +45.5%), PRESS-R6 1u → 2u (20-9 +27.9%), FADE-F 1u → 2u (29-14 +24.0%). Left alone: PRESS-U 1u (18-11 +11.9%), SOLO-Q 1u (77-46 +17.5%, P1 19-22), PRESS-M 1u, PRESS band 5 clean 5u (15-6 +40.8%). Open on the PRESS side (proposed, not shipped): PRESS at implied < .50 is 18-21 −11.6% flat (135u → −15.5u) and PRESS ML favourites at implied ≥ .60 are 50-18 +0.8% (148u → −1.9u); sizing both at 1u would have been 459u → +72.6u against 636u → +60.4u with maxDD −16u instead of −28u. Band 4 (2–3×) 40-28 −1.3% is a watch. The 60-play removal contract stays on every rung; locked sides keep the units they were sealed with.

**Re-audit (2026-10-09, historical records + live Oct 6–8):** live staked book 10-7, 32u → −0.1u on 17 plays (2u level 3-5; 0u pile 27-25). Shipped from the record review: PRESS band 4 cut to 2 / 1 / 2u, PRESS dog cap (implied < .50 → 1u), PRESS-N 3u clean and moved, PRESS-U 2u. Still open from the same review (records, not shipped): STEAM-C 57-27 → 3u, SOLO-Q 77-46 → 2u, PRESS-M 66-30 → 2u, PRESS band 5 step 2 20-9 −2.1% → 1u, band 3 step 1 5-4 → 1u, PRESS-X 13-3 / 5-2 → 1u flat, PRESS-R6 20-9 → 1u, STEAM-S 17-5 → 1u, FADE-F 29-14 → 1u, PRESS ML favourites ≥ .60 implied 50-18 +0.8% → 1u. Shrinkage note: the rung records are in-sample (each rung was found by searching the same window); at k = 50 plays of prior weight the small rungs shrink to +3.5% (PRESS-X), +3.7% (R6), +6.8% (STEAM-S), +5.6% (FADE-F), while STEAM-C holds +16% and PRESS-N clean +11%.

**TRUST layer (2026-10-09) — wallet trust status, TRUST-G, the ML floor, TRUST-S, TRUST-T, the spread/total cap.** Every Source B wallet carries a **trust status per sport** (`profile.bySport[sport].trust`, rebuilt nightly by `exportWalletProfiles.js` from its graded positions at their own entry prices; `src/lib/walletTrustStatus.js`): running edge = WR − mean price over all decided bets; **tier** 0 under 10 bets, then 5 / 4 / 3 / 2 / 1 at edge ≥ +8 / +4 / 0 / −4 / below; **peak** = best tier held, **FALLEN** while below it until regained; **form** = last-10 wins − Σ price ≥ 0 (ON by default under 5); status **UNPROVEN · STABLE_ON · REGAINED_ON · FALLEN_ON · STABLE_OFF · FALLEN_OFF**, bookkeeping once per day before that day's bets. A wallet is **trusted** at tier ≥ 4 with form ON (STABLE_ON or REGAINED_ON). The same machine per sport × market is stamped as `byMarket[market].trust` (shadow). On every evaluated side the ladder writes `v8_trustGate` (a trusted wallet is FOR), `v8_trustGateWallets`, `v8_trustAgTrusted`, `v8_trustCounts {forOn, forOff, agOn, agOff}`, `v8_trustFor` / `v8_trustAg` (wallet, status, tier, n), `v8_trustMktGate` / `v8_trustMktFor` / `v8_trustMktAg` (market-level), `v8_trustLift`, `v8_trustRule`. Evidence, live book Jun 1 → Oct 9 at lock odds: **moneylines with a trusted wallet FOR 120-60 (66.7%, +21.1%, 554u → +116.7u) vs 259-217 (54.4%, +2.2%) without one (p = .023)**; MLB ML 81-37 vs 172-167 (p = .003); every month ≥ 60.5%; during the Sep 14 → Oct 9 drawdown 29-13 +21.2u vs 25-31 −31.0u. Spreads + totals 97-94 vs 198-195 (p = .95) at the sport level and the totals market-level status inverted (52-62) — **no gate on spreads or totals**, shadow only. Rules, all from `TRUST_FROM`: **(1) TRUST-G rescue, 3u (4u inside the floor window), moneyline only** — the ladder left the side at `gate_fail` (0u), the legacy chain would have staked it (`legacyUnits` > 0, the pre-ladder `finalUnitsApplied`), and a trusted wallet is FOR → `v8_pressRung = TRUST-G`, reason `trust_g_for_<wallets>_legacy<u>u:gate_fail:…`. Retro Aug 1 → Oct 5 cell: 34-21 61.8% +12.3% (every one a gate_fail); by implied .40–.50 6-3, .50–.55 6-4, .55–.60 7-0, .60–.65 7-3 — 26-10 across .40–.65. Shipped at 1u midday 2026-10-09 and raised the same evening to `TRUST_G_UNITS = 3`; inside the gated floor window it rides rule (2) to 4u (rule `trust_g+ml_floor`, reason gains `+ml_floor4_gate_<wallets>`). `oddsCap` at the call site still trims long dogs (+121 → 2.5u, +151 → 1.5u, +200 → 1u), which is where the cell was 8-11 outside .40–.65. TRUST-G yields the market to PRESS-M (when a sibling carries the mirror shape with no V12 score, the legacy stake goes in as 0). FADE-F VETO stays a veto. **(2) Gated ML floor** (narrowed and raised the same evening) — a staked moneyline rung (TRUST-G included) **with a trusted wallet FOR** and the side's implied in **[.50, .65)** is raised to **`ML_FLOOR_UNITS = 4`** (reason `+ml_floor4_gate_<wallets>`). Why the gate and the window: on the actual ML book Jun 1 → Oct 9 by implied band, the blanket 3u floor shipped at midday replayed **−36u** (the 169 sub-3u plays at ≥ .50 were 90-79, −6.4% as staked; every stake size under 3u lost as a group, every size from 3u up won — the sizing was already informative). Inside the window with the gate the picture inverts: gate ON at .50–.65 is **76-24 (+18pp vs price)**, every month ≥ +11pp except October, MLB 58-19; the sub-3u part is **20-4** (as staked +16.6u, at 3u +38u); gate OFF at the same prices is 36-48 in the sub-3u part (−20u → −51u floored). Under .50 the price is the edge and the gate adds nothing (gate ON 12-15, gate OFF 51-49 +6pp among sub-3u plays), so the PRESS dog cap stands there; at .65+ the book loses with or without the gate (gate ON 26-13 but −8pp vs price). Replay: 3u floor in the gated window +168.3u, **4u +186.7u**, 5u +205.7u, all at the same −33u max drawdown vs +143.8u as staked; 4u was the call. `oddsCap` at the call site still rules. **(3) TRUST-S and the caps** (spreads, 2026-10-09 evening) — spreads read the wallet's status in **this sport's spread market** (`byMarket.SPREAD.trust`; the sport-level ML gate applied to spreads is 31-29, −12.4u). A wallet trusted in the spread market **AGAINST** vetoes the side to 0u (reason `trust_s_veto_ag_<wallets>:…`; board 16-20 with a FOR too, 26-30 alone, staked 3-6 −6.9u). **Clean-trusted** (≥ 1 trusted FOR, 0 trusted AG) at implied **[.50, .70)** stakes `TRUST_S_UNITS = 2`, `TRUST_S_PRESS_UNITS = 2.5` with conviction (a trusted FOR wallet at ≥ 1.5× its usual) or two trusted FOR; a clean-trusted dog (< .50) stakes `TRUST_S_DOG_UNITS = 1` only with that add-on. A 0u side gets `v8_pressRung = TRUST-S` (reason `trust_s_for_<wallets>[_conv][_x2]_win2u:…`); a ladder-staked side under the target rises to it and keeps its rung (`+trust_s_for_…`). Sides without a trusted FOR keep their ladder stake. Spreads cap at `SPREAD_CAP_UNITS = 2.5` (`+sp_cap2.5`), totals at `ST_CAP_UNITS = 2` (`+st_cap2`). Evidence — staked book Jun 3 → Oct 8 (174): 90-84 −9.3u; clean-trusted 38-27 **+14.8u**, the rest 52-54 −16.6u; sizing carried no information (3u/4u/5u all negative). Board Aug 1 → Oct 5 (671 sides): clean-trusted at .50–.70 **57-32 (64%, +9.4pp)**, .50–.55 alone 40-21; conviction 25-9, two FOR 10-4; clean dogs 20-29; pretender-only FOR (tier 1–3) 85-121. Rule replay on the board: 82-63, +41.3u, ROI +15%, maxDD −11.9u vs −12.9u / −24.1u as staked. Thin spot: September is 60% of the clean-trusted sides and all of the board profit; the staked series is positive in four of five months. **(5) TRUST-T** (totals, 2026-10-09 night) — totals read the wallet's status in **this sport's totals market** (`byMarket.TOTAL.trust`) and separate on **agreement**, not on one wallet. **Exactly one trusted FOR** (no trusted AG) → **0u** whatever the ladder said (reason `trust_t_lone_<wallet>:…`, rule `trust_t_lone`). **Trusted wallets on both sides** → 0u (`trust_t_veto_ag_<wallets>:…`). **≥ `TRUST_T_MIN_FOR` = 2 trusted FOR and 0 trusted AG** stakes **`TRUST_T_UNITS` = 2.5**, **`TRUST_T_PRESS_UNITS` = 3 at implied ≤ `TRUST_T_PRESS_IMPLIED_MAX` = .50**; a 0u side gets `v8_pressRung = TRUST-T` (reason `trust_t_for_<wallets>_x<n>[_conv][_dog]<u>u:…`), a ladder-staked side under the target rises to it and keeps its rung, one above it comes down to it (`+tt_cap<u>`); these consensus stakes sit above the 2u totals cap by design. Conviction is stamped in the reason, not sized. Sides without a trusted FOR keep their ladder stake under `ST_CAP_UNITS = 2`. Evidence — the wallets' own totals bets Aug 1 → Oct 5: lone trusted **163-187 (−3.4pp)**, consensus **143-99 (59.1%, z 2.7)**, consensus at ≤ .50 **84-49 (+16.0pp, z 3.7)**, consensus above .50 59-50 (−0.4pp); whole season consensus 231-157 (z 3.6), ≤ .50 130-82 (z 4.1). Board Aug 1 → Oct 5 (1,033 total sides): lone 128-150 −25.2u flat, consensus 44-33 +10.6u, consensus ≤ .50 20-11 (+17pp), consensus with a trusted AG 22-15 (the no-AG condition costs ~16u and was kept by call). Our staked totals Jun 1 → Oct 8 (410): lone-trusted **48-61, −78.4u, negative every month**; everything without a trusted FOR 153-143 +53.7u; consensus 4-1. Neither conviction (lone 27-31 board) nor price ≤ .50 (lone 52-73) rescues a lone wallet. Replay: staked book −20.0u → **+15.8u** (maxDD −45.5u → −22.9u); board −19.4u → **+24.0u** (ROI +6.2%, Sep → +26.2u). Thin spot: consensus on our board is 76 of 77 MLB and 70 of 77 September; fall sports carry 2–5 totals-trusted wallets each (rule dormant there); NBA carries 9 from last season (own bets 87-51, 63%) and is the forward test. The lone mute is the robust half (109 staked plays over five months, 278 board sides, 350 own bets, one direction). **Hedge netting (2026-10-12)** — a wallet holding positions on **both sides of the same spread or total** is hedging or middling its own bet, not disagreeing with another trusted wallet; `netHedgedTrusted` drops it from both the FOR and AG lists before TRUST-S / TRUST-T read veto, consensus and lone (reason gains `+hedge_<wallet>`, rule `trust_hedge`). Oct 9–10 two vetoes fired on self-hedges (…767ff5 on iowa_wash under, …eeabaf on tex_okla spread); after netting those sides fall back to their ladder read. **(4) Lift (shadow)** — `v8_trustLift = true` on a staked moneyline rung with a trusted wallet FOR (retro ladder YES · gate YES 26-7 78.8% +37%; ladder YES · gate NO 48-18 72.7%); no units move on it yet. Trusted wallets as of 2026-10-09: MLB 32, SOC 31, NBA 21, NFL 15, CFB 14, NHL 12, WNBA 7, UFC 5. Same 60-play review contract as every rung.

**Press-edge / net clamp (2026-10-25) — last size cut, after the ladder, the odds cap and fav-juice.** On the units that would actually ship, two cells go to **0u** (`mutedBy = press-edge-net`, `v8_hcStakeTier = MONITORING`, ladder rung and `v8_pressUnits` stay on the stamp so the read is what the ladder wanted). Live card Oct 6–25: **press edge in [0, 5) at ≥ 2u** was 23-31, −35.0u, and still −20.2u with a healthy close record (`press_edge_0_5`); **press edge under 0 and net ≤ −8 at ≥ 2u** was 7-14, −25.6u, and none of those plays are in the first cell (`press_edge_neg_bad_net`). A favorite whose close record is better than −8 stays. Press edge of 5 or more stays, including a bad close record. Under 2u stays. Edge is compared at the stamped tenth (`v8_pressEdge`). A missing edge fails the hole clause open; a missing net fails the closer clause open. Manual stake and operator kill still win. Stamps `v8_pressEdgeNetAction`, `v8_pressEdgeNetReason`, `v8_pressEdgeNetClause`, `v8_unitsPrePressEdgeNet`.

**Otherwise 0u.** `health.status = MUTED`, `mutedBy = press-gate` (`fav-juice` when the last-publish mute zeroed a long favorite; `press-edge-net` when the clamp zeroed a 2u+ side; `fade-f-veto` when FADE-F zeroed the side; `ags-quality-veto` when the v12 score is ≤ 0), `v8_hcStakeTier = MONITORING`.

**Stamps (every cycle from `PRESS_STAMP_FROM = 2026-10-06`, live from the 2026-10-06 midday cycle):** `v8_pressGate {money, seasPress, noDoor2Ag, door2For, pass}` · `v8_pressMoneyShare` · `v8_pressDoor2Ag` · `v8_pressDoor2For` · `v8_pressPresser {wallet, ratio, n, wr}` · `v8_pressVeterans[]` · `v8_pressDissenters[]` · `v8_pressBand` · `v8_pressPriceStep` · `v8_pressEdge` · `v8_pressSteamOn` · `v8_pressHeavyFav` · `v8_pressRung` · `v8_pressUnits` · `v8_pressReason` · `v8_pressAt` · `v8_pressApplied` (true when the ladder set the stake).

**Retired for live dates:** Q1 / UNOPP / HARD+ floors and rescues, RANK / SHARP / DISSENT / WINNER rescues, EDGE band, EDGE/net, tape dial, qConv, FOOLS, flinch, maxSR, no-CONFIRMED, TOP-crowded, Ev-drift, climate, sport unlock, steam-tail, unit-tier, board share, st-fat, market-skill, HARD exception / AG / S-T require, GOLD stack cap, form×tier. Their stamps still write; their units do not ship. **Fav-juice stays live** as the last publish mute after the ladder.

**Research basis:** V12 sides Aug 1 → Oct 5, 2026, day-of wallet state. Door-2-anchored BASE 213 sides +8.3% ROI (P2 +3.7, P3 +16.1), ladder +75.9u on 639u, OOS Aug 1 – Sep 10 +5.7u / 325u; with R6 at 1u 244 plays, +82.0u / 670u. Caveats recorded in the press-ladder critique: no clean holdout, top-3 presser wallets carry 85u of 154u, 60% MLB.

---

## Where we are (2026-07-22) — legacy chain, diagnostic for 2026-10-06+

| Layer | Role | Live rule |
|-------|------|-----------|
| **AGS v12** | Side select | `score > 0` or no stake |
| **Paths A–D + Q1 / UNOPP** | Who + base u | HC → RANK → SHARP/LEAN → **CONFIRMED-Q1 @ 2–3u** → **CONFIRMED-UNOPP @ 1u** → DISSENT |
| **TOP NEITHER mute** | Hard kill | TOP/TOP+ with E&lt;5 **and** net&lt;5 → **0u** |
| **FadeTop** | Toxic AG | top AG WR ≥ 60 beating FOR → **0u** · **2026-09-18+ SHARP-LEAN ML proven ≥50% HOLDS** (continues to tape / leftover / steam-tail / board-share) |
| **EDGE band size** | A/C dial | E&lt;7 → **0u** · 7–10 → ×**0.75** · ≥10 → ×**1.25** · **RANK/DISSENT/CONFIRMED-UNOPP exempt** |
| **EDGE/net size** | Soft dial (non–A/C) | BOTH ×**1.25** · ONE hold · NEITHER ×**0.5** on remaining soft tiers · **RANK exempt** |
| **Tape** | Near-final dial | `&lt;0` mute (except **RANK** / **CONFIRMED-UNOPP**) · mid hold · `≥2.89` ×**1.35** · fail-open if missing |
| **qConv Q1 mute** | Near-final mute (2026-08-03+; Path A+RANK+UNOPP/Q1 exempt) | Path C SHARP* · `qConv <` expanding Q1 of prior staked → **0u** · fail-open if missing |
| **FOOLS-gold mute** | Final mute (2026-08-05+) | Path A/B/C + CONFIRMED-UNOPP · best proven FOR = **FLAT** → **0u MUTED** · fail-open if bestFOR missing · DISSENT/manual exempt |
| **Flinch / fail-open leftover mute** | Last mute (2026-08-19+) | Still **&lt;4u** AND (odds-capped native-4u path **or** tape BOOST **or** E≥10 **or** FAIL_OPEN) → **0u** · **4u+ never touched** · **A/B arriving HOLDs** (2026-09-09+) · Q1/UNOPP floors cannot revive |
| **Sport Confirmed unlock CAP** | Absolute last (2026-08-29+) | **NFL / CFB only** · sport-wide CONFIRMED n → max u (&lt;5→1 · 5–9→2 · 10–14→3 · ≥15→full) · CAP only · deep sports EXEMPT |
| **HARD+ last steps** | Overlay (2026-09-24…26) | Market-skill · HARD exception · HARD+ AG mute · S/T HARD+ FOR require · see week memo |
| **Who-floor HARD+ FOR** | Q1 / T arriving (2026-09-28+) | Q1 and lean arriving 1→2 need ≥1 HARD+ FOR · fail-open if we cannot judge · mid 4u boost unchanged |
| **GOLD-stack 4u cap** | Last size choke (2026-09-26+) | Off-stack **>4u → 4u**. Stack (HARD+ FOR only · proven ≥75%) keeps 5–6u. Fail-open if we cannot judge. |
| **Proven bag** | Who v12 scores (2026-09-26) | Source B n≥6 WR≥55 $ROI>3 · A-only out · FLAT gone · **2026-10-05:** HARD+ v12 presence and market-prior quality **rolled back**. Hydrate / no-CONFIRMED / v11 / v12 quality are Door 2 sport book only. HARD+ is overlay (floor / mute-exception / AG / S/T require / Action Top). HC / Q1 / UNOPP / unlock / Action stay Door 2. |
| **T-15** | Freeze | No further rewrite |

**Paths pick who. EDGE band sizes A/C. Tape dials size. qConv cuts the Path C Q1 tail (Path A + RANK + UNOPP/Q1 exempt). FOOLS cancels FLAT-led. Leftover mute cancels believed-then-cut stubs and sub-4 FAIL_OPEN. CONFIRMED-UNOPP fills sized unopposed CONFIRMED left at 0u, including after mutes — leftover mute still wins after that restore.**

Skill metrics (EDGE / netCLV / Tape / bucket) stamp every pre–T-15 cycle — see [`SKILL_FEATURES.md`](./SKILL_FEATURES.md).

---

## End-to-end pipeline (every pre–T-15 sync)

```
1. AGS v12 score
   └─ score ≤ 0 → FADE / muted → 0u  (stop)

2. Path A — HC margin ladder          → SUPER/TOP/MINI/CONFIRMED/MONITORING
   └─ overlays: MINI- (no proven-$) · TOP+ (legacy pre-retune only)
   └─ TOP/TOP+ EDGE-net hard mute: NEITHER → 0u

3. If still 0u → Path B RANK rescue   → RANK @ 4u
   └─ **2026-09-19+** eligible wallet = CONFIRMED/FLAT/WR50 **and** Action n≥8 (featured n only if Action book is empty)
4. If still 0u → Path C SHARP rescue  → SHARP @ 3u (BOTH) / SHARP-LEAN @ 1.5u (ONE)
5. CONFIRMED-Q1 (2026-08-08+) → floor **2u** (3u if size≥1×)
   └─ ≥1 FOR: CONFIRMED × flatDollar Q1 × **sport-local** size≥0.5 · **opposed OK** · hard floor after mutes
   └─ **2026-09-28+** also needs ≥1 HARD+ FOR (sport×market). Q1 answers WHO; HARD+ is the board. Fail-open if we cannot judge.
6. If still 0u → CONFIRMED-UNOPP → 1u
   └─ ≥1 live CONFIRMED FOR **sport-local** size ≥ 0.5 · zero CONFIRMED on AG · **hard floor after mutes**
7. If still 0u → Path D DISSENT       → DISSENT @ 1u  (MLB only)

7. Winner-align fadeTop≥60 mute       → 0u if toxic AG top WR
   └─ **2026-09-18+** SHARP-LEAN **ML** proven $ ≥50% → HOLD (do not mute; later filters still run)
   └─ missing proven $ is not an exception · SPREAD/TOTAL and Path A/RANK/SHARP still fade
   └─ EDGE size / WINNER rescue / Policy E  → FROZEN (no unit effect)

8. EDGE band size (Path A/C, 2026-07-20+)
   └─ 2026-07-22+: EDGE < 7 or missing → 0u · 7 ≤ E < 10 → ×0.75 · E ≥ 10 → ×1.25
   └─ 2026-07-20..21: EDGE < 5 or missing → 0u · 5 ≤ E < 10 → ×0.5 · E ≥ 10 → ×1.25
   └─ RANK / DISSENT / CONFIRMED-UNOPP exempt → legacy EDGE/net soft size (step 8b)

8b. EDGE/net size overlay (soft) — only when EDGE band did not apply
   └─ BOTH → path × 1.25 (≤6u)
   └─ ONE  → hold
   └─ NEITHER → ×0.5 on MINI / MINI- / SHARP* / CONFIRMED
   └─ RANK / DISSENT / null → hold (RANK never shrunk here)
   └─ missing EDGE and net → fail-open (hold)

9. Tape mute / hold / boost
   └─ RANK / CONFIRMED-UNOPP exempt from tape mute only (still boosts)

10. qConv Q1 mute (2026-08-03+; Path A + RANK + UNOPP/Q1 exempt)
   └─ qConv = Σ sizeRatio×(WR−50) FOR − AG
   └─ thr = expanding Q1 of prior staked A/B/C (Jun15+)
   └─ Path C SHARP* only · below thr → 0u
   └─ Path A (SUPER/TOP/MINI/…) + RANK exempt · fail-open if missing · DISSENT/manual exempt

11. FOOLS-gold mute (2026-08-05+)     → 0u if FLAT-led
11b. Q1 / UNOPP hard floor after mutes
     └─ **2026-09-28+** Q1 floor / AGS bypass skipped when HARD+ FOR = 0
11c. Flinch / fail-open leftover mute (2026-08-19+)
     └─ still <4u AND (native-4u plus-money OR tape BOOST OR E≥10 OR FAIL_OPEN) → 0u
     └─ 4u+ EXEMPT · unflagged tickets HOLD at exact incoming units
     └─ A/B arriving (off→on) HOLD · no-steam / already-on still MUTE
     └─ **2026-09-28+** S/T arriving = juiceSteam only (walk paint is not steamOn)
     └─ **2026-09-28+** lean arriving 1→2 needs ≥1 HARD+ FOR else 0u (`arriving_no_hard_for`). Mid 2–3u→4u unchanged.
     └─ mutedBy=believed-cut | fail-open-sub4
12. Odds cap + global 6u cap (already applied on path/tape; mute is 0u)
12b. Sport Confirmed unlock CAP (2026-08-29+) — **NFL / CFB only**
     └─ sport-wide CONFIRMED count gates max publishable units
     └─ <5 → 1u · 5–9 → 2u · 10–14 → 3u · ≥15 → full ladder
     └─ CAP only (never mute to 0) · after all mutes · MLB/deep sports EXEMPT
12c. Board $ share mute (2026-09-17+)
     └─ mute 25–45 · <25 keep only proven ≥50% · missing details fail-open
     └─ mutedBy=board-share
12d. Spread/total fat mute (2026-09-17+) — **SPREAD / TOTAL only**
     └─ leftover BOTH (EDGE≥10 ∧ tape BOOST) any current units → 0u
     └─ arriving (off→on) and units ≥4 → 0u
     └─ ML exempt · BOTH reason wins if both fire · fail-open if both unknown
     └─ mutedBy=st-fat
12e. no-CONFIRMED (2026-08-23+) then **market-skill** (2026-09-24+)
     └─ ML: ≥1 FOR sport×ML B `n≥6 WR≥52` else 0u
     └─ S/T: qual$ AGREE + HARD slip (`n≥4 WR≥62 $ROI≥10`) else 0u
     └─ mutedBy=no-confirmed | ml-mkt-skill | st-qual-wipe | st-hard-slip
12f. HARD mute-exception (2026-09-24+) — restore listed mutes if ≥1 HARD FOR
     └─ tape-weak **S/T stays muted** · rescuedBy=hard-mkt-hold
     └─ **2026-10-04+** 1-HARD restore needs that HARD FOR sized **≥1.0×** (0.18× stays muted)
     └─ **2026-09-28+** 2+ unique HARD+ FOR and 0 HARD+ AG also restores steam-tail / leftover / st-fat / tape-weak S/T
     └─ **2026-09-29+** 2+ unique HARD+ FOR and margin (FOR−AG) ≥ +1 (2-1 HOLDs, 2-2 stays muted)
     └─ **2026-10-04+** 2-for also needs ≥1 of those HARD+ FOR sized **≥1.0×**
     └─ size = max(uPre, 3) capped 4u · unique wallets not duplicate listings
     └─ skip ev-drift / fav-juice / unstamped 0u / fade · rescuedBy=hard-2for-hold
     └─ **2026-09-28+** S/T 1 HARD+ FOR sized ≥1.5× sport usual and 0 HARD+ AG restores the same mute set at uPre capped 4u (no 3u floor)
     └─ ML stays on 1-for / 2-for · skip board-share · 2-for still wins when ≥2 HARD · rescuedBy=hard-st-press-hold
12g. HARD+ AG mute (2026-09-25+) — ≥1 HARD on the other side → 0u · mutedBy=hard-ag
     └─ **2026-09-29+** mute only when HARD AG ≥1 **and** margin (FOR−AG) ≤ 0
     └─ 2-1 / 3-2 HOLD · 1-1 / 0-1 / 1-2 MUTE · GOLD stays FOR-only
12h. S/T HARD+ FOR require (2026-09-26+) — SPREAD/TOTAL needs ≥1 HARD FOR else 0u
     └─ **2026-10-04+** that HARD FOR must be sized **≥1.0×** (lights remute)
     └─ ML exempt · 4u+ not exempt · mutedBy=st-hard-for
12i. GOLD-stack size cap (2026-09-26+) — off-stack >4u → 4u
     └─ stack (HARD+ FOR only · proven ≥75%) keeps fat
     └─ fail-open HOLD if we cannot judge · cappedBy=gold-stack-cap
12j. HARD+ margin floor (2026-09-30+) — unique HARD margin (FOR−AG) ≥ +1 and ≥1 HARD FOR at ≥1.0× → 2u
     └─ fills MONITORING / unstamped 0u so v12 ships size · also leftover / steam-tail / market-skill / **board-share**
     └─ 1-0 / 2-0 / 2-1 qualify · 1-1 / 0-1 / 1-2 stay 0u · live ≥2u not resized
     └─ skip ev-drift / fav-juice / fade / operator / ev-lt2 / hard-ag · flooredBy=hard-unopp-hold
     └─ MONITORING promote tier HARD-UNOPP · fail-open HOLD if schema missing
13. T-15 → freeze
```

Rescues **never up-size** an already-staked Path A ticket — they only fill `0u` holes. The HARD+ margin floor also fills unstamped MONITORING `0u` and bumps live lean `<2u` to `2u`.

---

## Cutover dates

| Date | What went live |
|------|----------------|
| **2026-06-15** | Path A HC stake tiers (`v12.1`) |
| **2026-06-26** | Path C SHARP rescue (+ MINI- cut; TOP+ boost on) |
| **2026-07-12** | Path C retune · Path D · Path E winner-align (EDGE stake era) |
| **2026-07-15** | **Tape sizing** · EDGE stake overrides **frozen** |
| **2026-07-19** | **Path C = EDGE/net two-gate** · **TOP NEITHER hard mute** · **board-wide BOTH×1.25 / NEITHER×0.5** · **RANK tape-mute exempt** · proven-$ Path C retired |
| **2026-07-20** | **EDGE band size on Path A/C** — mute E&lt;5 · half 5–10 · boost ≥10 ×1.25 · RANK/DISSENT exempt (replaces BOTH/NEITHER soft size on A/C) |
| **2026-07-22** | **EDGE band v2** — mute E&lt;7 · ×0.75 on 7–10 · boost ≥10 ×1.25 (cuts the 5–7 poison slice; mid slightly less shrunk) |
| **2026-08-03** | **EDGE abs bands** on A/C · **qConv Q1 mute** on A/B/C (after tape) |
| **2026-08-16** | **CONFIRMED-UNOPP hard floor after mutes** — tape/qConv/FOOLS cannot leave qualifying unopposed CONFIRMED at 0u · qConv no longer mutes UNOPP |
| **2026-08-16** | **Stake size = sport-local volume** — Path A HC / mini-HC, Q1, and UNOPP use invested / this wallet's usual in that sport (same as locked-card "Size vs usual"). Model `v8_sizeRatio` is fallback only. AGS features stay on model size. |
| **2026-08-19** | **Flinch / fail-open leftover mute** — still &lt;4u AND (odds-capped native RANK/TOP/SUPER **or** tape BOOST leftover **or** E≥10 leftover **or** tape FAIL_OPEN) → **0u**. 4u+ never touched. Native 3u RANK/TOP favorites without those flags stay. After Q1/UNOPP restore so those floors cannot revive a stub. |
| **2026-09-09** | **Leftover A/B arriving HOLD** — leftover mute skips when Source A/B CONFIRMED and steam arrived (off→on). No-steam / already-on leftover still 0u. Later mutes (maxSR, ev-drift, T) still run. **Policy T native 2–3u A/B arriving → 4u.** 1u arriving stays floor 2u. Climate/unlock shrink not restacked. |
| **2026-09-28** | **S/T walk is not steamOn** — main-line walk still paints on the card (`lineWalkPts` / `+6.5 → +4.5`) but cannot set arriving, Policy T floor/boost/4u-confirm, or leftover arriving-HOLD. `juiceSteam` = 3%+ drop on the first-write pin while \|main−pin\| < 0.5. ML steam unchanged. Juice-stable S/T unchanged. |
| **2026-09-28** | **Who-floor HARD+ FOR** — Q1 floor / AGS bypass and Policy T lean arriving 1→2 need ≥1 HARD+ FOR on this sport×market. Do not invent 2u on a board GOLD would refuse. Fail-open if we cannot judge. Mid arriving 2–3u→4u, UNOPP 1u fill, and S/T last-step remute unchanged. |
| **2026-09-28** | **HARD 2+ FOR / 0 AG hold** — unique HARD+ FOR ≥2 and HARD+ AG = 0 restores steam-tail / leftover / st-fat / tape-weak (incl S/T) at max(uPre, 3) capped 4u. Skip ev-drift / fav-juice / unstamped 0u / fade. Unique wallets, not duplicate listings. |
| **2026-09-28** | **HARD S/T press hold** — SPREAD/TOTAL unique HARD+ FOR ≥1 sized ≥1.5× sport usual and HARD+ AG = 0 restores the same mute set at uPre capped 4u (no 3u floor). ML stays on 1-for / 2-for. Skip board-share / ev-drift / fav-juice / unstamped / fade. 2-for still wins when ≥2 HARD. |
| **2026-08-29** | **Sport Confirmed unlock CAP** — NFL / CFB only. Sport-wide CONFIRMED count gates max units: &lt;5→1u · 5–9→2u · 10–14→3u · ≥15→full. Absolute last after mutes. CAP only (never mute). MLB / SOC / deep sports untouched. |
| **2026-09-18** | **Fade proven-$ hold** — SHARP-LEAN ML with proven $ share ≥50% skips fadeTop mute and continues to the next filter. Missing proven still fades. SPREAD/TOTAL and SUPER/TOP/MINI/RANK/SHARP still fade. |
| **2026-09-19** | **Source B lock** — v12 quality + RANK n read Action first (featured n only if Action is empty). T−15 scan-drop stays PENDING for grade. |
| **2026-09-24** | **Market-skill mute** — ML FOR n≥6 WR≥52 · S/T qual$ + HARD slip. **HARD mute-exception** after. |
| **2026-09-25** | **HARD+ AG mute** — HARD wallet on the other side → 0u. |
| **2026-09-29** | **HARD+ unique-wallet margin** — AG mute only when HARD AG ≥1 and (FOR−AG) ≤ 0. 2-1 HOLD, 1-1 MUTE. 2-for rescue if ≥2 HARD FOR and margin ≥ +1. GOLD stays FOR-only. S/T press stays 0 AG. Binary any-AG remains on 09-25…09-28 tickets. |
| **2026-09-30** | **HARD+ margin floor** — unique HARD margin (FOR−AG) ≥ +1 and ≥1 HARD FOR sized ≥1.0× sport usual publishes 2u (MONITORING / listed leftover / steam-tail / market-skill). 1-1 stays 0u. Skip ev-drift / fav-juice / fade. `flooredBy=hard-unopp-hold`. |
| **2026-10-01** | **HARD+ margin floor punches board-share** — same ≥+1 × ≥1.0× 2u floor restores `mutedBy=board-share` (25–45% all-$ FOR). Steelers ML hole. Ev-lt2 / fav-juice / fade / hard-ag still skip. |
| **2026-10-01** | **HARD+ floor 2+ FOR lean** — ≥2 unique HARD FOR each sized ≥0.5× also clears the size gate (Steelers 0.87× / 0.96×). 1 HARD FOR still needs ≥1.0×. |
| **2026-10-02** | **HARD+ floor lean 2-for rolled back** — size-clear is ≥1 HARD FOR at ≥1.0× only. Steelers-shaped 0.87× / 0.96× stays 0u. |
| **2026-10-02** | **HARD+ floor board-share punches through** — `mutedBy=board-share` restores at ≥+1 × ≥1.0×. Lean 2-for stays rolled back. Ev-lt2 / fav-juice / fade / hard-ag still skip. |
| **2026-09-26** | **S/T HARD+ FOR require** — spreads/totals need ≥1 HARD FOR. |
| **2026-09-26** | **Door 2 Proven** — Source B n≥6 WR≥55 $ROI>3. A-only cannot be Proven. FLAT not assigned. See [`HARD_AND_PROVEN_WEEK_2026-09-26.md`](./HARD_AND_PROVEN_WEEK_2026-09-26.md). |
| **2026-10-02** | **HARD+ market Proven carve** — Door 2 **or** HARD+ on this ticket market for hydrate / no-CONFIRMED / v11 Proven bag. Fail-closed if market missing. Does **not** sport-confirm HARD+ (v12 quality, HC, Q1, UNOPP, unlock, Action, GOLD proven $, calibration unchanged). |
| **2026-10-02** | **HARD+ market v12 quality** — HARD+ specialists score v12 quality from **this market book** (n + ROI), not the sport rollup. Missing market fail-closed. HC / Q1 / UNOPP / unlock / Action / GOLD / calibration isProven stay Door 2. Overlays still mute/size after. |
| **2026-10-03** | **HARD+ market prior wins Door 2 sport rollup** — if HARD+ on this ticket market, v12 quality uses that market book even when the wallet is sport CONFIRMED. CONFIRMED and not HARD+ here stays sport. |
| **2026-10-04** | **HARD+ full-size gate** — mute-exception 1-for / 2-for and S/T HARD+ FOR require need ≥1 HARD FOR sized **≥1.0×** sport usual. Floor already had this bar. Lights (0.18× / 0.08×) stay muted — do not treat them as the Source B ≥1.0× 74% book. Size unknown is not full. |
| **2026-10-05** | **HARD+ v12 feed rolled back** — hydrate / no-CONFIRMED / v11 Proven / v12 quality are Door 2 sport book only. HARD+-only wallets do not count in v12. Door 2 + HARD+ uses the **sport** rollup, not the market book. Overlays unchanged. |
| **2026-10-20** | **Fav-juice last publish after press** — american odds juicier than −375 → 0u after PRESS / TRUST / PRESS-M. The ladder can still size those sides in stamps; they do not lock. Manual / operator / T-15 unchanged. |
| **2026-09-26** | **GOLD-stack 4u cap** — off-stack tickets cannot publish above 4u. EDGE + tape can still fatten the stack to 6u. Ball State ML hole. |
| **2026-09-19** | **Featured → Action union** — a shipped featured lock that Source B missed is merged onto Their Action so the result counts. Do not hide Featured to paper over the miss. |
| **2026-08-12** | **qConv Q1 mute** scoped to Path C only (Path A + RANK exempt; UNOPP later exempt 08-16) |
| **2026-08-05** | **FOOLS-gold mute** — best proven FOR=FLAT → 0u (after qConv); briefly 1u clamp then restored |
| **2026-08-08** | **CONFIRMED-UNOPP promote** — CONFIRMED × size≥0.5× × unopposed → 1u (after SHARP / before DISSENT) · FOOLS back to hard 0u cancel |

---

## Path A — HC model (primary book)

**What it is:** High-conviction wallet margin. Count CONFIRMED wallets that are *sized up* on our side vs against.

**Definitions**
- **Full HC wallet:** `whitelistTier = CONFIRMED` and **sport-local** size ≥ 1.5 (`HC_RATIO`)
- **Mini-HC wallet:** `CONFIRMED` and **sport-local** `1.0 ≤ size < 1.5` (`HC_MINI_FLOOR`)
- Size = invested / this wallet's usual in that sport (same as the locked card). Model `v8_sizeRatio` is fallback only. AGS `dHcSizeRatio` still uses model size.
- **hcMargin** = (# full-HC FOR) − (# full-HC AG)
- **miniHcMargin** = same for mini-HC band
- Requires `agsV12 score > 0` and score tier **≠ WEAK** (WEAK → MONITORING 0u)

### Path A unit ladder (before overlays / tape)

| Condition | Tier | Base u | UI label |
|-----------|------|-------:|----------|
| hcMargin **== 2** | `SUPER` | **6** | MAX PLAY |
| hcMargin **== 1** | `TOP` | **4** | TOP PICK |
| hcMargin **≥ 3** | `CONFIRMED` | **1** | CONFIRMED (late pile-on → small) |
| hcMargin ≤ 0, miniHcMargin ≥ 1 | `MINI` | **3** | STRONG |
| else | `MONITORING` | **0** | watch only |
| score ≤ 0 | `FADE` | **0** | muted |

Then **oddsCap** (see below).

### Path A overlays

| Starting tier | Gate | Result | Notes |
|---------------|------|--------|-------|
| `TOP` | proven-$ + mean FOR wr ≥ 50 | `TOP+` @ 5u | **OFF from 2026-07-12** |
| `MINI` | no proven-$ backer | `MINI-` @ **1u** | kept |
| `TOP` / `TOP+` | EDGE/net **NEITHER** | **0u** hard mute | from 2026-07-19 |

**Proven-$ backer:** ≥1 FOR wallet with `positions.dollarRoi ≥ 10%` on ≥8 settled positions.

---

## Path B — RANK (2-for-0 whitelist rescue)

**What it is:** When HC leaves the pick at **0u**, rescue if the whitelist stack is one-sided.

**Qualifies when**
- `score > 0`, still `0u` after Path A (+ overlays)
- ≥ **2** eligible wallets FOR, **0** AGAINST
- Eligible wallet: `whitelistTier ∈ {CONFIRMED, FLAT, WR50}` and sport featured `picks.n ≥ 8`

| Tier | Units |
|------|------:|
| `RANK` | **4u** → oddsCap |

**Skill exemptions (2026-07-19+):** RANK is **not** shrunk by EDGE/net NEITHER soft size, and is **not** muted by tape `&lt; 0` (still eligible for tape boost). Jun1+ CF: RANK NEITHER stayed ~+11% ROI.

Does **not** up-size SUPER/TOP/MINI already staked.

---

## Path C — SHARP (EDGE / netCLV rescue door)

**What it is:** When A and B leave **0u**, rescue from wallet skill signals.

**Live from 2026-07-19** (replaces proven-$ / SHARP-PRIME Path C):

| Gate | Tier | Units |
|------|------|------:|
| EDGE ≥ 5 **and** netCLV ≥ 5 | `SHARP` | **3u** |
| Exactly one of those | `SHARP-LEAN` | **1.5u** |
| Neither | — | **0u** |

Requires `score > 0`, still `0u`, not RANK-rescued. Then oddsCap + soft size + tape. Never up-sizes A/B.

**Legacy** (2026-06-26 … 2026-07-18): proven-$ + mean `picks.wr` + forCount. Historical tickets keep those stamps.

---

## Path D — DISSENT (contrib-margin rescue)

**Qualifies when**
- `score > 0`, still `0u` after A/B/C  
- **MLB only** · odds ≤ **+200**  
- `contribMargin ≤ 0` · max FOR share **&lt; 0.35**

| Tier | Units |
|------|------:|
| `DISSENT` | **1u** → oddsCap |

Live from **2026-07-12**. Not in the soft-NEITHER shrink set (hold through edge-net size).

---

## Path E — WINNER / winner-align (historical stake era)

**2026-07-12 … 2026-07-14:** EDGE mute/size/rescue + Policy E could change units.  
**2026-07-15+:** EDGE still stamped; **fadeTop≥60 mute only**; EDGE size/rescue/Policy E **frozen**.

---

## EDGE band size — Path A/C (2026-07-20+)

Runs **after** paths + fadeTop, **before** tape. Does not change path tier — only units.

Applies to: `SUPER` · `TOP` · `TOP+` · `MINI` · `MINI-` · `CONFIRMED` · `SHARP` · `SHARP-PRIME` · `SHARP-LEAN`

### Live (2026-07-22+)

| EDGE | Action | Units |
|------|--------|-------|
| missing or **&lt; 7** | **MUTE** | **0u** |
| **7 ≤ E &lt; 10** | **SOFT** | path × **0.75** |
| **≥ 10** | **BOOST** | path × **1.25** (≤6u, oddsCap) |

### Legacy (2026-07-20 … 2026-07-21)

| EDGE | Action | Units |
|------|--------|-------|
| missing or **&lt; 5** | **MUTE** | **0u** |
| **5 ≤ E &lt; 10** | **HALF** | path × **0.5** |
| **≥ 10** | **BOOST** | path × **1.25** (≤6u, oddsCap) |

**Exempt:** `RANK` (Path B) · `DISSENT` (Path D) — keep base path size (then tape).

Jun15+ CF (actual units): mute&lt;7 · keep 7–10 · boost≥10 lifts the book vs mute&lt;5·half 5–10 — the 5–7 slice was the poison (−36% ROI). Thresholds can regress; monitor live.

Stamps: `v8_edgeBandAction` (`MUTE` \| `SOFT` \| `HALF` \| `BOOST` \| `HOLD` \| `EXEMPT` \| `PASS`) · `v8_edgeBand` (`LT7` \| `LT5` \| `MID` \| `GE10` \| `MISSING`) · `v8_unitsPreEdgeBand`

This **replaces** BOTH/NEITHER soft size on A/C (no double boost).

---

## EDGE/net size overlay (2026-07-19+)

Runs **after** paths + fadeTop, **before** tape — **only when EDGE band did not apply** (non–A/C tiers). Does not change path tier — only units.

| Bucket | Action | Applies to |
|--------|--------|------------|
| **BOTH** (E≥5 & net≥5) | path × **1.25** (≤6u, oddsCap) | staked tiers not on EDGE band |
| **ONE** | hold | all |
| **NEITHER** | path × **0.5** | `MINI`… (legacy; A/C now on EDGE band) |
| **NEITHER** | hold | `RANK`, `DISSENT`, untiered |
| no EDGE **and** no net | fail-open hold | all |

**TOP/TOP+ NEITHER** is already **0u** upstream (hard mute).

Stamps: `v8_edgeNetSizeAction` (`BOOST` \| `HALF` \| `HOLD` \| `PASS`) · `v8_unitsPreEdgeNetSize`

---

## Tape — final size modifier (2026-07-15+)

```
EDGE   = mean(FOR sport WR) − (mean(AG) ?? 50)
netCLV = mean(FOR causal %+CLV) − (mean(AG) ?? 62)
tape   = 2·(EDGE/10) + 1.5·(netCLV/10)
```

| Tape | Action | Units |
|------|--------|-------|
| missing | **FAIL_OPEN** | keep post–edge-net units |
| **&lt; 0** | **MUTE** → 0u | except **RANK** → HOLD |
| mid | **HOLD** | unchanged |
| **≥ 2.89** | **BOOST** | × **1.35**, oddsCap, ≤ **6u** |

**Skill top floors (2026-07-21+):** BOTH (E≥10 ∧ tape boost) → **≥5u** · ONE (exactly one) → **≥4u** (oddsCap, ≤6).

Details: [`TAPE_SIZING.md`](./TAPE_SIZING.md).

---

## How every final unit size is reached

| Situation | Path | After EDGE band / soft | After tape | Final |
|-----------|------|------------------------|------------|------:|
| TOP, EDGE 3 (any net) | 4u | band MUTE (&lt;7) | — | **0u** |
| TOP, EDGE 6 | 4u | band MUTE (5–7 cut) | — | **0u** |
| TOP, EDGE 7 | 4u | band ×0.75 → 3u | hold | **3u** |
| TOP, EDGE 12, tape mid | 4u | band ×1.25 → 5u | hold | **5u** |
| TOP, NEITHER (pre-band) | 4u | hard mute | — | **0u** |
| MINI, EDGE 4 | 3u | band MUTE | — | **0u** |
| RANK, tape &lt; 0 | 4u | exempt | mute-exempt HOLD | **4u** |
| RANK, tape ≥2.89 | 4u | exempt | ×1.35 | **5.4u** |
| SHARP, EDGE 12, tape mid | 3u | band ×1.25 → 3.75u | hold | **3.75u** |
| SHARP, EDGE 12, tape ≥2.89 | 3u | band → 3.75u | ×1.35 → 5.06 → BOTH floor | **5u–6u** |
| SHARP-LEAN, EDGE 2 (net≥5) | 1.5u | band MUTE | — | **0u** |
| Any, fadeTop≥60 | Nu | — | — | **0u** |

### Odds caps

| American odds | Max units |
|---------------|----------:|
| ≥ +200 | 1.0 |
| ≥ +151 | 1.5 |
| +121 … +150 | 2.5 |
| **≤ +120** (incl. all favorites) | uncapped by odds (still ≤ **6u** global) |

---

## Unit cheat sheet (base → possible finals)

| Tier | Base u | After soft size + tape (typical) |
|------|-------:|----------------------------------|
| SUPER | 6 | 0 (tape mute) · 6 (hold/boost-capped) |
| TOP | 4 | 0 (NEITHER or tape) · 4 · **5** (BOTH) · **5.4** (tape boost) |
| MINI | 3 | 0 · **1.5** (NEITHER half) · 3 · **~5** (BOTH+boost) |
| MINI- | 1 | 0 · **0.5** · 1 · **1.35** |
| CONFIRMED | 1 | 0 · **0.5** · 1 · **1.35** |
| RANK | 4 | 4 (tape-mute exempt) · **5.4** (boost) |
| SHARP | 3 | 0 · **1.5** · **3.75** · **~5** |
| SHARP-LEAN | 1.5 | 0 · **0.75** · **1.875** · **~2.5** |
| DISSENT | 1 | 0 · 1 · **1.35** |
| MONITORING / FADE | 0 | 0 |

---

## Key stamps (Firestore)

| Field | Meaning |
|-------|---------|
| `v8_hcStakeTier` | Path tier |
| `finalUnits` | Canonical stake |
| `v8_edgeNetBucket` | `BOTH` \| `ONE` \| `NEITHER` |
| `v8_edgeNetSizeAction` | `BOOST` \| `HALF` \| `HOLD` \| `PASS` |
| `v8_unitsPreEdgeNetSize` | Units before soft size |
| `v8_tapeScore` / `v8_tapeAction` | Tape + `MUTE\|HOLD\|BOOST\|FAIL_OPEN` |
| `v8_unitsPreTape` | Units entering tape (after soft size) |
| `v8_winnerAlignEdge` / `v8_netMeanPrior` | EDGE / netCLV |
| `mutedBy` | `winner_align_fade` · `tape-weak` · `believed-cut` · `fail-open-sub4` · `board-share` · `st-fat` · … |

Full schema: [`SKILL_FEATURES.md`](./SKILL_FEATURES.md).

---

## Display grouping (UI / report)

| Display | Paths | Typical u |
|---------|-------|-----------|
| MAX PLAY | SUPER | 6 |
| TOP PICK | TOP, TOP+ | 4–5.4 |
| SHARP PLAY | RANK, SHARP, SHARP-LEAN, SHARP-PRIME, WINNER | 0.75–6 |
| STRONG | MINI | 1.5–5 |
| LEAN | CONFIRMED, MINI-, DISSENT | 0.5–1.35 |

---

## Evidence snapshot (Jun1+ actual staked CF)

| Policy | Tickets/day | PnL | ROI |
|--------|------------:|----:|----:|
| Path only | ~9.7 | +43u | 3.4% |
| Tape alone | ~7.0 | +103u | 10.5% |
| Soft gate on tape (shipped intent) | ~7.0 | +114u | 11.9% |

Soft stack ≈ **+11u / +1.4pp ROI** on top of live tape with **flat daily ticket count**.

---

## Operator checklist

1. Score must be **> 0** or nothing stakes.  
2. Read **`v8_hcStakeTier` + `finalUnits` + `v8_edgeNetBucket` + `v8_edgeNetSizeAction` + `v8_tapeAction`**.  
3. `0u` + `tape-weak` = tape skip (RANK should not get this).  
4. `0u` + TOP tier + bucket NEITHER = intentional TOP mute.  
5. `HALF` = soft NEITHER shrink — ticket stays on the board at half size.  
6. Missing tape → fail-open; missing both EDGE and net → soft-size fail-open.  
7. Deploy `main` so fetch cron runs this SHA; restamp pre–T-15 ACTIVE; graded/T-15 frozen keep old units.
