# SPL HQ ↔ ESPN: what we can and can't do

_For the Joe conversation. Started 2026-11-26 (Mike: "be crystal clear on how this interacts with ESPN")._

## The one rule that decides it
SPL HQ writes to ESPN the same way ESPN's own website does: as the League Manager, with the LM's cookie. So **anything Joe can click
in ESPN's LM Tools, the app can do too**, once we've captured the exact call ESPN's site sends (do the action once on the test
league with the browser's network log open, copy it). What ESPN itself can't do, no app can make it do.

Today: reads come from the real league (19583); writes go only to the test league (1115796811, shared with MAFFL since 12/5) until Joe signs off.

## Proven (works on the test league today)
| What | How | Used for |
|---|---|---|
| Read everything | league, rosters, scores, schedule, settings, history | standings, Match, reel cards, history robot |
| Trades | one LM trade call, several players both ways, executes at once | approved app trades → ESPN |
| Add / drop any player on any team | LM free-agent call | the roster mirror |
| **Edit head-to-head matchups** | one LM `POST …/schedule` with the changed games (`[{id, home:{teamId,…}, away:{teamId,…}}]`), read back | 🗓️ Schedule: season write, Shoot Out week, playoff weeks, one-week fixes. **Proven 11/29 11:23 PM:** Mike's app swapped test-league Week 14 (Mike @ Al, Glenn @ Joe), ESPN's own League Schedule page showed it. |
| **Team names (and very likely divisions)** | `POST …/leagues/<id>/teams`, body = a list `[{"id":"3","name":"Al test 2"}]` (id as a string); 200 + the updated team (incl. `divisionId`) | Captured 11/29 from ESPN's own Teams and Divisions page in Mike's Chrome (rename + rename back, both 200). Not wired into the app yet. **Divisions:** ESPN allows changes only until the league has drafted, so the test league (drafted) can't show it; capture on the 2027 league after the rollover, before the ESPN draft load (Divisional Draft → ESPN divisions → then the SPL Draft load). Team→division is probably `{id, divisionId}` on this same call; creating/naming divisions is probably a league settings save (unconfirmed). |
| Draft board → rosters | the same LM add, one player per call, ESPN read first (built 11/27; to prove after ESPN's 2027 rollover) | SPL Draft room: each pick + keeper onto the owner's ESPN team |

## ESPN's LM Tools can do it, call not captured yet (to prove on the test league)
_ESPN's LM Tools menu as of 11/29 (Mike's Chrome, test league): Edit Managers + Invitations · Assign LM Powers · Draft Recap · Reset Draft ·
Edit League Settings · Edit Scoring Settings · **Edit Teams and Divisions** ("change team names and division configuration") · Delete League ·
Adjust Scoring · Edit Roster Settings · Roster Moves · Trade Review · Budget Summary (FAAB) · Edit Schedule settings · Edit Head-to-Head
Schedule · Transaction Counter · League Manager Poll. Anything here can be captured the same way: do it once in Chrome with the network
log on, then replay it from the backend. Divisions are not ruled out; they're the next capture._
| What | Why we'd want it | Notes |
|---|---|---|
| **Edit head-to-head matchups** (Edit H2H Schedule → switch teams) | Seed 3 picks its Week 15 opponent, Seed 1 picks Week 16 (constitution G; ESPN's fixed bracket can't), Shoot Out pairings, any week's schedule | **Built 11/29 (backend v0.32, 🗓️ Schedule on both desks):** `POST …/schedule` with the changed games (`[{id, home:{teamId, adjustment, adjustmentReason}, away:{…}}]`, the same rows MAFFL proved for score adjustments 11/25), read back. If ESPN refuses that shape it tries again with `matchupPeriodId` + `playoffTierType` (a refusal changes nothing) and remembers the winner (`ESPN_SCHED_SHAPE`). **First real test = Mike's demo on the test league.** If both are refused: capture ESPN's own Edit Schedule save (desktop, network log) and pin it. Still unknown: playoff-round games. |
| **Schedule settings** (playoff bracket, seeding tiebreaker, season length) | set up each season from the app | |
| **Adjust scoring** (add/subtract points for a team in a week) | penalties, rulings, stat fixes | standings update by themselves; the game shows an asterisk |
| **Edit rosters after lock** | commish fixes | |
| Draft order / settings, keeper draft rounds | Slot Draft result → ESPN draft order; keepers as picks in their round | keeper rounds need a manually set order; changing the order afterwards wipes them |
| Divisions | Divisional Draft result → ESPN | |
| Trade veto threshold / review window | match the constitution (C1: 6 vetoes, ESPN has 8) | a settings call |
| League message | post rulings or results to ESPN's league page | |

## Tried and refused
| What | What happened | Likely reason |
|---|---|---|
| ~~Rename a team~~ | **Not refused after all (11/29 capture):** our 11/26 guess `PUT …/teams/<id>` was the wrong call. | See "Proven" below. |

## ESPN can't, so SPL HQ owns it
Keeper contracts and the cap · traded future picks (the pick ledger) · the league veto vote as the constitution runs it · choose-your-opponent
(the app runs the pick, then writes the matchup) · the off-season drafts (Divisional, Slot, Shoot Out) · history before ESPN's records.

## What we ask Joe
1. LM access for the app on the real league (already in his 📋 Questions as "ESPN co-commish").
2. Which writes he wants automatic vs. "app tells Joe, Joe clicks": trades, playoff matchups, score adjustments, draft order.
