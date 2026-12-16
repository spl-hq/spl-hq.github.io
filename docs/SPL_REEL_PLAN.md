# SPL HQ — REEL Plan (v0.4, 2026-11-25)

**This repo copy is the master** from 11/25 on (the Claude Project keeps an older snapshot). Record every decision in §0.

Building SPL HQ as a REEL-style app (owner sign-in, ESPN link, trades with automatic ESPN moves, chat), modeled on MAFFL HQ's REEL
(`maffl-commish/maffl` → `_ops/docs/REEL.md`, `APP_DESIGN.md`, `REEL_OPERATIONS.md`, `REEL_SERIES.md`, `TRADE_CENTER_DESIGN.md`).

## 0. Decisions (newest on top)
- 2026-12-16 · **🔐 Passphrases retired** (Mike: "remove the passphrase and go to google and email code approach", and sign Joe out so he
  experiences it). Passphrase-only phones signed out; undo is Script property PASS_ON = 1.
- 2026-12-16 · **🔒 Standings and the ledger behind sign-in** (Mike's "put everything behind login"): standings need a sign-in; the ledger
  answers only the ledger robot, by a key the backend makes and ops copy into spl-hq-data (one paste, then automatic).
- 2026-12-16 · **🤖 The data robots run in the private repo spl-hq-data** (Mike: "Start now" on adding their keys; he added ESPN_S2, SWID,
  CLAUDE_CODE_OAUTH_TOKEN there). This repo keeps Checks + Release tags. The league server prefers the private copy of the records. The league
  records, gold and robot tools were then removed from this public repo (they stay in its git history until Mike chooses a wipe).
- 2026-12-16 · **🗄️ The app loads league records only from the league server after sign-in, live** (Mike: "Switch live", after the lab
  "loaded fine" and the Ops desk showed the private repo). Google app published (Mike: "ok published!"). Public files come off once the robots
  run from spl-hq-data.
- 2026-12-16 · **🔐 New sign-in goes live; passphrases stay as the backup** (Mike: "ok it works for lab site. ready for it on the main site
  too"). One `signin.js` at the root serves live and lab. Google app stays in Testing for now with Mike + Joe as test users (Mike: "i added joe
  as a test user"); publishing (privacy page ready at `privacy.html`) comes later. League records: private repo `spl-hq-data` + backend
  `records` action, to be served only after sign-in (Mike: option 1, "Make it").
- 2026-12-16 · **🔒 Signed out = the sign-in screen only** (Mike: "you can see spl hq page without a sign in. thats a problem. please put
  everything behind login."). Live + lab: every screen sends a signed-out phone to Sign in; tabs, Desk and back buttons hidden (v0.43.2).
  Not covered, said to Mike: the repo is public, so `league-data.js`, `player-history.js` and `data/*.csv` can still be read directly, and the
  backend GETs `standings`/`ledger` need no token. Truly private = league data served by the backend after sign-in (bigger job, his call).
- 2026-12-16 · **🔐 Sign in with Google or an emailed code, and claim your team: built in a 🧪 lab copy first** (Mike: bring over MAFFL HQ's
  Google / email code + select-your-team sign-in; Google: "Its own setup", a separate SPL HQ Google client, not MAFFL's). Live stays on
  passphrases until Mike tries the lab and says yes. Claude's calls: the lab is generated from index.html (`tools/make_lab.js`, CI fails a stale
  one) so it never drifts, and keeps its own phone sign-in (`spl_lab_*`) so testing can't sign the live app out or in as someone else;
  passphrases stay as the backup; a claim without an invite or an email on file waits for Mike's approval; unlinking an email bumps that team's
  token version (`tokv`), signing every phone on that team out; no email addresses, codes or invite codes in the Log or the repo.
- 2026-12-08 · **🗄️ The Shoot Out is retired; its draft room is archived** (Joe in league chat: shoot out nixed, random Week 4 opponents drawn from a hat, ESPN schedule correct; Mike: "archive the whole shootout draft room"). Settles `shoot_out`. Claude's calls: park it behind `SHOOTOUT = false` rather than delete (a revival is one line, and the 2022–24 seasons keep their Week 14 history); the schedule builder's special week is Week 4 random only; rulebook §K stays as history, marked out of date.
- 2026-12-05 · **🏈 ESPN controls + 🛠️ Fix a team** (Mike: proceed with the MAFFL port). Both desks get 🏈 ESPN controls (where writes go, the switch, what SPL HQ can do on ESPN, the latest writes, doors to Fix a team / Schedule / 📜 Every ESPN write, which Joe can now open too). 🛠️ Fix a team (`#fix`, new part `mod_fix.js`): any team's lineup for any week, tap-to-swap (a locked week too), → Bench, Drop, add a free agent, 🤝 commish trade at once; past ESPN's trade deadline the only fallback is LM drops + adds with a required reason (MAFFL rule: ESPN's Recent Activity must match what happened). Writes land on the test league until launch. Not doing: team renames (owners do it on ESPN).
- 2026-12-05 · **ESPN test league = MAFFL's sandbox 1115796811** (Mike: "a shared sandbox with MAFFL"). The old 1722387564 closed 12/2. 4 of its 6 teams map to Mike, Joe, Al, Glen (Mike's own team first, then by id); the 12-team season write still waits for ESPN's 2027 rollover on the real league. **⏳ Write queue** ported from MAFFL v0.88: a schedule save inside 8 s of the last one waits and re-sends itself. **Next, ported from MAFFL's 12/2–12/5 work:** 🏈 ESPN controls hub on the desks → 🛠️ Fix a team (LM lineup / add / drop, commish trade, past-deadline drops+adds) → 💰 FAAB budgets → 🏁 postseason plan (SPL seeds; needs Joe's `playoff_rules`) → 🔔 icon badge → 🔔 push (Mike first, then Joe; owners at launch; sent at the event, not only on the hourly tick). Rule carried over: ESPN's Recent Activity must match what really happened.
- 2026-12-01 · **Home order: the Edition owns Tuesday; season digests never lead** (Mike: the trades-so-far card "should not be in the first slot, especially on a Tuesday"). Live now → Edition + Play (Tue 7 AM to Wed 7 AM) → newest first → undated digests last.
- 2026-12-01 · **No NEW tags, no What's new in Settings, welcome tour replay = Ops desk only** (Mike). New things get highlighted by a tour or an announcement (chat/card) when needed; NEW tags come back case by case once more owners are in (`NEW_TAGS` switch).
- 2026-12-01 · **2027 constitution drafts live in the app** (Mike OK'd the tab): League → Constitution → 📝 2027 draft, Joe + Mike only, gold `data/SPL_Constitution_2027_Draft.md`. Joe marks it up through the Q&A (`constitution_draft`); the Winter Meeting vote (7 Yes) swaps it into the rulebook and the tab goes away.
- 2026-12-01 · **📨 Desk nudge: the app emails Joe what's waiting on him** (Mike: Joe came in once and hasn't been back; wants an email that both shows the app can reach him on its own and brings him back in). Claude's calls: built from real desk data only (Mike's open questions, trades/rule ideas, a schedule to OK) + what's new since his last visit, never a canned blast; nothing waiting and nothing new = nothing to send; Mike previews then sends by hand; replies go to Mike's own email when it's in his Settings; Joe's address lives only in the Owners tab (typed once on the card, optionally saved to his Settings with his desk alerts turned on); the auto nudge exists but stays off until Mike turns it on (2+ days waiting, 3 days away, max weekly, daytime ET).
- 2026-11-29 · **The schedule is a one-time preseason load; only the Shoot Out week and the playoffs change in season** (Mike, same night; supersedes the week-by-week framing below). After the Divisional Draft the app builds the season from the divisions on SPL's own template (division rivals early + late, everyone else once), randomized; Joe reviews and approves; then one "write it to ESPN" tap. Claude's calls: the app generates and Joe can only shuffle (no hand-editing the season grid; one-off fixes use ✏️ One week); the special week (Week 14 Shoot Out vs Week 4 random cross-division) is a choice in the builder until Joe answers `shoot_out`; playoff seeds come from the app's table (division winners 1–4, best other record 5, most points 6) and Seed 3 / Seed 1 picks are entered by the commish for now (owners picking in the app = next).
- 2026-11-29 · **⚔️ Rivalry cast, not letter grades** (Mike didn't like A/B/C/D; picked "the cast" over TV-slot or heat tiers). The label says what kind of rivalry it is (Blood Feud, Thanksgiving Uncle, December Daddy/Ghost, Landlord/Paying Rent, Coin Flip, Pen Pals); the hidden size score still ranks Rivalry of the week. One-sided labels go neutral on league cards.
- 2026-11-29 · **🗓️ The app owns the schedule; ESPN follows** (Mike: "it's a pain in ESPN… if we can own it on the app, awesome"). Claude's calls: one editor on both desks (Joe + Mike), on whatever league ESPN writes go to (the test league until launch, so the demo is the real thing); swap model = ESPN's own "switch teams" (tap, tap; same game flips home/away), no free-form pairing; weeks with a final game are locked, the week in progress needs a second OK; save = one ESPN call + read back, never a retry; Shoot Out pairs load into the editor for a check rather than writing straight from the draft room. League chat + owner emails only once it's the real league.
- 2026-11-29 · **🆕 NEW tags for Joe + numbered releases** (Mike: "give Joe new tags for things as I release them… tighter on version control"). One owner-facing list (`RELEASES` in index.html) drives the NEW tags, Settings → What's new and the GitHub Release notes; NEW lasts until that owner opens it or 21 days, per sign-in. Every ship bumps its version (CI enforces) and gets a git tag, so "what changed since Joe last looked" and "roll back to yesterday" both have an answer. Still straight to main (no staging site yet: say "PR first" for anything risky).
- 2026-11-29 · **Joe's first answers (in the app, 10:22 PM)**: ① `trade_process` **That's it** (his note: 72 h off-season review = what the app and constitution D.2 already do; challenge vote stays ≥ 24 h) ② `espn_writes` **Yes, make Mike co-commish** = Joe's sign-off for app writes on the real SPL league. Writes stay on the test league until launch (after the 2026 season) **and** Mike's team is LM on 19583; then `WRITE_LEAGUE` → 19583 with a read-back check ③ `history_gaps` **he'll share his 2019 SPL Drive with Mike** → Claude sweeps it into `data/` ④ `rules_rewrite` **Yes, draft it** → `docs/SPL_CONSTITUTION_2027_DRAFT.md` (Draft 1). Rulebook batch (`playoff_rules`, `money_rules`, `late_adds`) unparked + new `shoot_out` question for the draft.
- 2026-11-29 · **🖥️ Desktop level 2 built right away** (Mike: "keep going"): sidebar tabs + quick links, Home as a board of every card (hover ⭐/✓), Match with standings beside it. Phone layout untouched.
- 2026-11-29 · **🖥️ Desktop mode = same site, not a second one** (Mike, after Joe's first visit came from a computer). It switches on only for a wide screen with a mouse (`(min-width:900px) and (hover:hover) and (pointer:fine)`), so phones never change. Level 1 shipped (v0.35.0: wider column, aligned header/tabs, hover, Home keys, Esc). Level 2 (sidebar tabs + multi-column pages) is OK'd in principle; build it when 👀 Usage shows real desktop use. Every app push now also gets a desktop screenshot (~1440 px) next to the 390 px one.
- **2026-11-29 · A Home card never scrolls inside; it cuts content to fit one screen** (Mike). Each card marks its nice-to-haves with
  `data-cut` (1 = first to go); `fitCards()` tightens, then cuts, per phone. Inner scroll only as a last resort on a very short screen.
- **2026-11-29 · League chat is where trades get reviewed; Team → Trades is only the owner's own** (Mike): pending, closed, historic.
  Vetoes happen on the trade post in league chat (the Home card keeps its veto too; Joe's desk keeps Approve now / Negate). League chat icon = SPL crest.
- **2026-11-29 · Chat room header is sticky; app posts carry no "SPL HQ" label** (Mike). The gold-bordered centered bubble is the marker for
  automated posts; the room's ‹ Chats stays on screen (sticky inside #view, not fixed) plus edge-swipe back.
- **2026-11-29 · Desk = three pills; Usage is its own page; 🎯 Needs you retired** (Mike: it duplicated the sections; wants as much
  telemetry as possible with filters, top users, top pages). Ops pills: 🛠️ Ops desk · 📥 Commish (Joe) · 👀 Usage. Counting runs on the
  phone from raw rows so filters are instant; ops excluded by default.
- **2026-11-29 · Draft night reads from a shared row cache** (Mike's first rehearsal: board reads ~2 s, a pick ~7 s under 12 phones). Claude's call:
  cache Sheet rows (not whole responses) so the clock, lapses and the pick ledger still compute fresh on every read; invalidate by per-tab generation
  on every write, double-bumped after flush. Hand edits in the Sheet show within 2 min. Rule added to CLAUDE.md: Sheet writes go through `append_`/`setRow_`/`dirty_`.

- **2026-11-29 · Announcements + passphrase requests next; draft → ESPN waits for the rollover** (Mike: "let's build now"). Board → ESPN load
  was already built 11/27 (proven LM add, one batch from the desk); it can only be proven once ESPN rolls 19583/test to 2027, so it waits.
  League votes (v0.28) already covered "commish polls". Claude's calls: announcements are Home cards + chat + email (no separate pinned-chat
  feature); they ride on the votes read; requests need no sign-in but only email Mike, who checks by text before making a passphrase.

- **2026-11-29 · SPL Draft pick clock on; commish runs it from the room; draft night gets a load rehearsal** (Mike: "build the draft night
  rehearsal. Also, add the clock for all to see… easy pause switch for ops+commish… easy draft room controls"). The clock runs the league's rule
  (2:00 / 1:00 / 10 s grace → next pick opens, late owner can still pick) with a "just count over" switch in case Joe wants no skipping (his
  answer still pending on the Q&A); timers are the commish's to change live. Claude's calls: a draft opens paused (the commish starts it);
  undo gives the turn full time; the rehearsal runs inside the backend against itself (no secrets leave Google) and is driven by the Ops phone.

- **2026-11-29 · Draft-room pick trades are instant: the commish stamps them** (Mike: "just a commish awareness, he stamps, changes are made").
  No review clock, no vetoes for a picks-only trade of the open SPL Draft's picks; either commish may stamp one he isn't in. Supersedes the
  10-minute review from this morning.

- **2026-11-29 · SPL Draft: no on-the-clock emails; the pick clock waits on Joe** (Mike). Emails are for the other drafts only. The league's
  SPL Draft clock today: **2 min in round 1, 1 min every round after; if an owner doesn't pick, a 10-second pause, then the next pick opens and
  either owner can pick.** Not built: Mike asks Joe (Ops desk → 📋 Q&A) whether the app should run that clock. Draft-room pick trades: see the stamp entry above.

- **2026-11-29 · SPL Draft room: pick trades in the room, board follows the ledger, ⭐ queue** (Mike: "trading of picks accounted for and easy",
  "players need a bit more info… don't crowd it", "a queue? or star a player, then a filter"). Claude's calls: stars *are* the queue (no separate
  ordered queue: the ⭐ filter in ESPN rank order + the top star on your clock card); one extra line per player ('26 points, per game, where he went);
  draft-day pick trades: see the stamp entry above.
  No auto-pick from the list (the commish still enters a pick for an absent owner).
- **2026-11-29 · Throwback cards name the players, not just the owners** (Mike). Every past game on the card shows its score, and each team is remembered by its first SPL Draft pick that year (or its best keeper). No weekly player scores on file, so "headliner" = draft capital, not who scored that week.

- **2026-11-28 · 🧠 SPL Trivia cards** (Mike: "fun facts that turn into a question to post the league"). A Home card asks the
  question; answering reveals the fact. One new card every Wednesday 7 AM, plus Saturday in the off-season; same card for everyone,
  one shot, "x of y got it right". Deck = lore (gold `data/Trivia.csv`, hand-edited, frozen-in-time facts) + record cards computed by
  `tools/build_data.py` on every rebuild (lowest/highest score, titles, runner-ups, playoff wins, streaks, closest final…), so a broken
  record changes its card by itself (build-data.yml is its robot). New lore card = a new CSV row.

- **2026-11-28 · Rules → Constitution; dates live only on the SPL Calendar** (Mike). Constitution §B is now a pointer to the calendar;
  its pick-trading windows moved to §D (picks trade only in the Off-Season). §D is flagged incomplete: the full trade rules
  (review process, trade exceptions) get written in when Joe shares his latest files. **Before trades go live:** the app must
  block draft picks in in-season trades (today `mod_trades.js` doesn't check the phase), and `BLOCK_DEADLINE` gets turned on.

- **2026-11-28 · Ops desk = Needs you first, then groups; every robot has a page** (Mike). One 🤖 System & robots section (health + robots + app);
  tap any robot (GitHub or backend) for what it does and what it did each run. Joe's view on Mike's phone shows Joe's Desk number exactly as Joe sees it.
  A new robot needs its plain-English `does/when/reads/writes` + commit `msg` in `ROBOTS` (mod_ops.js), or a `JOBS` entry for a backend one.

- **2026-11-28 · Saved/Done are per owner, not per phone** (Mike): stored in the Sheet (`HomeCards`, mod_home), synced on every swipe and every Home open. The phone keeps a copy for speed and offline.

- 2026-11-28 · **Cards from the past announce their type first** (Mike). A throwback/history card leads with a full-width ribbon (📼 Throwback)
  before the stamp and eyebrow, looks different (old-paper card), and every year on it is a tag you can't miss. Reuse the ribbon (`flag`) for any card type
  that isn't about this week.

- 2026-11-28 · **Questions for Joe are a running Q&A run from the Ops desk** (Mike). They live in the Sheet, not code: Mike asks, parks, closes
  (with a note), re-asks and follows up; Joe's Desk number counts what he hasn't answered.

- 2026-11-28 · **ESPN drop-only writes use a shape ladder** (Claude, from Mike's 409 screenshot): ESPN refuses an LM FREEAGENT call with no ADD.
  Drops now try LM-acting-as-owner, then a ROSTER move, then the old shape; a 400/409 = refused, nothing changed, so the next shape isn't a retry.
  The winner is remembered (`ESPN_DROP_SHAPE`). If all three are refused: capture ESPN's own LM drop call (desktop, LM Tools) and pin it.
- 2026-11-28 · **🎲 Test trades on the Ops desk** (Mike: "generate test trades for Al and Glen"): ops makes a random trade in two demo owners'
  names, already accepted, quiet (no owner emails); ops may Approve now on those without Joe's 48 h backup wait.
- 2026-11-28 · **Trades run by the rulebook, not by Joe** (Mike): 24 h review in season (72 h off-season), owners not in it veto, 6 kills it,
  otherwise it goes through by itself; Joe steps in only if needed. Vetoes are public (Claude's call, in Joe's `trade_process` question).
  Roster-legal trades: drops chosen with the trade, rechecked at the end (supersedes the 11/28 "open" note). **League votes are owned by the app:**
  Joe publishes an SPL Owners Vote from his desk → league chat + Home card; Yes/No/Abstain; 💡 rule ideas from owners go to chat + Joe, who
  decides what goes to a vote (Claude's call on Mike's "button or chat?": both: the button posts into chat). A practice vote to feel it out.
  Joe confirms the whole process via `trade_process`.

- 2026-11-28 · **Questions = Mike's standing channel to Joe** ("Questions from the Ops Manager"; questions come on and off as we go). Joe's Desk
  button counts open questions + trades waiting on him. **Open: roster-legal trades** (a trade that leaves a team over the roster limit needs a
  drop before ESPN will process it) — Mike raised it; proposal in chat 11/28, not decided.

- 2026-11-28 · **History and Draft boards link both ways** (Mike). Each season shows its draft's highlights (computed from the boards, no robot) and opens its board; eras list their boards; boards link back to their season.

- 2026-11-28 · **Joe's day-one questions = history gaps, ESPN writes (with the test-league demo), the 2027 rulebook** (Mike). `first_wish` and
  `veto_vote` parked; `espn_lm` retired for `espn_writes`. Supersedes the 11/27 day-one three.

- 2026-11-28 · **Rules gets an owner-facing 📱 App or ESPN tab** (Mike): a who-does-what matrix for owners (lineups/FAAB/live scores = ESPN; trades,
  votes, picks, keepers, drafts, chat = app; standings and the SPL Draft = both). Not the old commish conflict list (those are Joe's questions).

- 2026-11-28 · **No ⚖️ vs ESPN tab; constitution gaps are Joe's questions** (Mike). The tab was for Mike + Joe while building, never for owners. The rulebook
  needs a 2027 rewrite that accounts for the app (trades, keepers, drafts, playoff picks run here); Mike takes that to Joe. Open items live as questions
  in the "rulebook rewrite" batch (rules_rewrite, playoff_rules, money_rules, late_adds), parked until Mike moves them into Joe's queue (Q_ORDER).
  Supersedes the earlier "Rules = rulebook + vs ESPN" line.

- 2026-11-28 · **Off-season is a switch Joe (or Mike) flips, never automatic or date-based** (Mike). Replaces the auto flip on SPL Bowl final. A 🍂 *Switch to off-season* button on both the 📥 Commish desk and the 🛠️ Ops desk writes one phase setting to the Sheet (who, when); every phone reads it from the backend on open/refresh, so no code push at flip time: the off-season layouts ship ahead of time, dormant. The desk only *nudges* when the SPL Bowl is final. Confirm step, a *Back to the season* undo, an ops-only preview, one chat line + Home card when it flips; robots read the same setting. Per-tab plan below accepted (Mike: "I like this").
- 2026-11-28 · **No off-season button for owners: the whole site formats itself for the off-season** (Mike). The League hero card is gone. When `seasonPhase()` = offseason (SPL Bowl final, robot-driven, nobody flips a switch), each tab's own content changes. First cut, for Mike to correct: **Home** cards turn to the off-season (next event + countdown, Signing Day, draft orders, trade/keeper news; no matchup cards). **Match** shows the final season recap (champion, final standings, playoff bracket) instead of a live matchup. **Team** leads with keepers (contracts, KP, Signing Day plan) and picks owned, then roster. **Chat** unchanged. **League** Drafts row leads with the next draft and its date; Info's SPL Calendar shows the off-season timeline.
- 2026-11-28 · **League tab order: Info · Drafts · The league** (Mike, same morning: Info on top).
- 2026-11-28 · **League tab = Drafts · The league · Info, no scrolling** (Mike). Info holds SPL Calendar + Rules. Compact one-line tiles (icon left, title + short sub, no wrapping) so the tab fits an iPhone on landing. The off-season no longer re-sorts the tiles (the off-season hero card already leads).
- 2026-11-28 · **No pick ledger fix tool** (Mike). Reconcile pre-app pick trades or mistakes as needed, by hand in the Sheet Picks tab; no formal desk tool. Replaces the 11/25–26 "Pick ledger fix on the Commish desk / Joe's" call.
- 2026-11-28 · **💡 Ideas lives in your settings, not League** (Mike). League is league stuff only; feedback is a personal action, so it's a card on the You/settings screen (tap your initials).
- 2026-11-28 · **Usage tracking is first-party, not Google Analytics** (Mike asked for GA + seeing what Joe clicks; Claude's call, Mike can overrule). GA would break the no-third-party-scripts rule, gets blocked by Safari/ad blockers, and can't say *who*; our sign-in already does. Owners' screens + taps go to the Sheet (`Usage`), read on the Ops desk, recapped by email.
- 2026-11-28 · **Trade block + roster rows say how you got him** (Mike). Rows: Avg + position rank, no season totals; the acquisition line names the round/year, keeper year of term, or waiver/trade date. Trade block: owners flag players (+ note), league sees it everywhere trades live, chat gets one line. Open past the deadline for now (test mode, Joe preview); gate with the deadline at launch.
- 2026-11-28 · **Era 2019–21 = The NFL.com Experiment; Mike + Pete = the 2006 expansion** (Mike). History gaps: Claude sweeps Mike's Gmail attachments first, then one short ask goes to Joe (`HISTORY_NEEDS.md` top + app question `history_gaps`).
- 2026-11-28 · **Power 5 → Power 3** (Mike): three teams. Paragraph write-ups read as a blob, so each team gets one take line + Form · Points · Next tiles (robot writes the take).
- 2026-11-28 · **League lore lives on History, by era** (Mike). Rules = rulebook + vs ESPN only; dates = SPL Calendar; "how the league got here" = eras + milestones on History from gold `data/League_Timeline.csv` (era names are Mike's to rename).
- 2026-11-27 · **Player files read as a career, not a log** (Mike): tiles + a per-season cost bar (MAFFL's auction-price chart, on SPL's KP scale) + folding owner stints. A keeper deal belongs to whoever signed it; later holders show it as "came over with his deal".

- 2026-11-27 · **Chat: @mentions everywhere, division rooms, no owner-made groups** (Mike asked; group call was Claude's). Ported MAFFL REEL's
  @ work: composer @ picker, tappable @Handles, an @ Mentions tab. Owners named on cards are tappable @Handles → that owner's team page
  (💬 Message, ⚔️ Rivalry). Groups: every owner automatically gets **their division's room** (membership read from ESPN, so it follows the
  Divisional Draft by itself), the same shape as MAFFL's tier rooms (MAFFL never had owner-made groups). Custom groups skipped: in a trade
  league with a veto vote, private multi-owner rooms invite "who's colluding" questions, and DMs already cover the private side. Easy to add later.

- 2026-11-27 · **No Home cards for the SPL Draft** (Mike): everyone is in the draft room and it's done in 2-3 hours, so no on-the-clock / live / done card cycle. Divisional, Slot and Shoot Out drafts keep theirs (spread out over days, that's where the cards earn their keep).
- 2026-11-27 · **Joe's desk is the clean one; the Ops desk is the workshop** (Mike). Commish desk = real league controls only (drafts incl. ESPN
  load, Signing Day, trades, questions, pick fixes) in folding sections; rehearsals, robots, watchdog, test league and tour stay on the Ops desk.
- 2026-11-27 · **Test league team names stay as ESPN has them** (Mike): the mirror only moves players.
- 2026-11-27 · **Drafting in the app means the app loads ESPN** (Mike), **in one batch after the draft** (Mike, same day: not pick by pick). The
  desk's "Load into ESPN" puts every pick and keeper onto the owner's ESPN team with the LM add; re-runnable to finish/repair. Test league until Joe signs off; then `WRITE_LEAGUE` = 19583.
  Open question to prove on the test league after ESPN's 2027 rollover: whether ESPN accepts LM adds before its own draft is marked done; if
  not, capture ESPN's offline-draft-results call and switch the loader to it (same desk button).
- 2026-11-27 · **Commish controls live on the desks, not in the rooms** (Mike). Open / undo / cancel / ESPN load for every draft = the 🗓️ Drafts
  card on the Commish desk (Joe) and Ops desk (Mike). Rooms are for drafting (the commish may still enter a pick for an owner there).
- 2026-11-27 · **▦ Grid board** (Mike): the SPL Draft room shows the board like the league's Google Sheet (slots × rounds, colored by position).

- 2026-11-27 · **Keeper declaring opens when the off-season starts** (Mike), by itself from the calendar, and stays open until Signing Day
  closes it. No commish step needed; rehearsals and a commish close still work. Plans + the 3-year outlook are always on the keepers card.

- 2026-11-27 · **League tab = Drafts first** (Mike). A row of draft buttons (SPL Draft, Divisional, Slot, Shoot Out) always in the same spot so
  owners can get back into a room; Standings move to the bottom of Match; Trades + Keepers tiles go (the GM desk on Team has both).
- 2026-11-27 · **SPL Draft room** (Mike: "let's build it"). The board is frozen when the commish opens the draft (pick ledger + keepers + tags);
  later fixes are commish picks/undo, not a rebuild. Player pool = ESPN's PPR draft ranks (read-only), with a typed-in fallback. Chat gets
  round summaries only; emails throttle to one per owner per 30 min. The finished live board becomes gold in `Draft_Picks.csv` via the
  ledger robot, so next year's keeper prices read it like any other season. ESPN's offline draft is keyed by the commish until a write is proven.

- 2026-11-27 · **Launch after the 2026 season; off-season mode is automatic** (Mike). Show Joe now; the league starts using SPL HQ once the 2026
  SPL Bowl is final, running the whole 2027 off-season (Divisional, Slot, Signing Day, then the SPL Draft) and the 2027 season. Nothing new
  is introduced to owners mid-season (`LIVE_SEASON` = 2027 gates in-season owner prompts; desks see them now for rehearsals). The app reads
  its phase from gold (season · Shoot Out window · off-season = no games left on ESPN) and re-arranges League/Home itself.
- 2026-11-27 · **Shoot Out Draft on the draft engine** (Appendix Three). Rule 1 pairs computed by the app and confirmed by the commish (the
  tiebreaks the app can't see stay his call), then best-seed-first picks, last two auto-paired. Week 14 on ESPN is set by the commish until
  the `/schedule` write is captured (same call as Seed 3).

- 2026-11-27 · **Keepers v2** (Mike). Your keepers = three slots under one cap summary; details live in sheets, not stacked cards.
  Mine · Market · League switch inside the GM desk's Keepers. Other teams' keepers are read-only (no planning for them). Declaring
  shows a confirm that it goes to the league + the commish and can change until close. New: the **keeper market** (every keepable
  player league-wide at or under a KP price) for off-season shopping.

- 2026-11-27 · **History sources** (Mike). ESPN is pulled by a robot for everything it kept (2006–2026, except empty 2020–21). The SPL Packet is
  transcribed once into gold (`Draft_Picks.csv` for SPL rounds 2019+, `Keeper_Matrix_History.csv`, `Packet_Trade_Notes.csv`). SPL rounds come from
  the Packet boards, not ESPN (keepers were keyed in as ESPN picks). 2020 (NFL.com) gaps get filled from Glen's power rankings.
- 2026-11-27 · **📇 Player files** (Mike). Any player is tappable (Team roster, trade grid) → a sheet: who has him now + this season,
  keeper status for next season, and his SPL paper trail from gold (drafts, keeper contracts, terminations, trades in the app).
  Grows with the data: older draft boards (2019–2025, SPL Packet) go into `data/Draft_Picks.csv` and show up with no app change.
  Team tab header is now a compact desk header (team, record, rank, division, streak, next game); no big blue team card.
- 2026-11-27 · **No "reel" on the site; Home tab = the crest** (Mike). Owners only ever hear "Home" / "your Home screen"; "reel" stays
  internal (code, docs). The Home tab's 🏠 is now a tiny SPL crest, matching the header crest (both go Home). Tour gets a 2nd welcome
  card, "It all lands on Home": your move up top (Shoot Out / Slot / Divisional picks, trade offers, keepers), every week of the season,
  polls + trivia, off-season too. The Home stop keeps only how to use it (scroll, swipe, Saved/Done).
- 2026-11-27 · **👋 Welcome tour, first visit only** (Mike, after MAFFL REEL's one-tour version). Once per owner (per phone), the first
  time they land on a tab's front screen signed in: a welcome card, then 8 stops across the tabs (Desk stop only for desk owners). Replay
  from You → Show me around again; Ops desk → 👋 Welcome tour: for me now, or for one owner / everyone on their next open (backend stamp
  in Script property `TOUR_STAMPS`, handed back by `me`). No per-tab tips: one tour. Nothing goes stale, so no robot.
- 2026-11-26 · **🧢 GM desk = the Team tab** (Mike). An owner's roster, trades and keepers are one desk with a 3-way bar
  (🏈 Roster · 🔁 Trades · 🔒 Keepers) on top of each page, each with a live status line; the Team tab stays lit across all three.
  No owner pill rows: other teams sit behind an 👀 Other teams picker. League → Keepers on your own team lands at the same desk.
- 2026-11-26 · **Show the last copy, then refresh** (Mike: load times). App shell is cached-first (update check covers new versions);
  Home/Match/rosters/standings draw from the phone's last answer and refresh behind. Live actions (trades, desk, votes) always fetch.
- 2026-11-26 · **Keeper calculator → Signing Day declarations in the app** (Mike: "love the scenarios that turn into declare keepers… posts to
  league message board, hits owner cards"). Up to 3 named plans per owner, saved with the sign-in (private until declared). Declaring = the
  official Signing Day act: the backend re-prices from gold + the ESPN roster, enforces 10 KP / three keepers / one tag, posts to league chat
  and the reel; changeable until close; no declaration = carried contracts stand. A desk role opens/closes the window (rehearsal or live); it
  also closes by itself after its date. Final declarations → ledger robot → contracts (live) / `data/test/` (rehearsal). Joe still owns the
  rules: anything the constitution leaves open goes to his 📋 Questions.

- 2026-11-26 · **WS7: the backend watches the robots** (Mike: ops ready before Joe). GitHub's cron never fired on this repo, so an hourly
  Apps Script `tick` (`mod_ops.js`) reads the robots' runs via the GitHub API (`GH_TOKEN`, Actions-only token) and runs late ones; alerts email
  ops on change only; failures are never retried blindly. Sheet backup = daily CSV zip to the ops inbox (no new Google scopes, no loader
  re-paste) over a Drive copy (needs Drive scope + re-paste) or a GitHub artifact (public repo). UptimeRobot stays the one outside watcher.
- 2026-11-26 · **WS6: parity is a living doc + port by priority** (`docs/MAFFL_PARITY.md`). Backend now splits into `mod_*.js` parts the way MAFFL
  does (no loader change); CI runs on every push (alarm on main, gate on PRs). MAFFL-only systems (credits, dues, Survivor, tiers, Ghost,
  auction cards, headline pick) are not ported. SPL → MAFFL items are batched for a MAFFL chat when REEL wakes (this side can't push there).
- 2026-11-26 · **No Pulse: the cards are the update** (Mike). The reel follows MAFFL REEL's card science (REEL_SERIES v2.1): series,
  drops, weekly budget, card anatomy, one fact one card, reactions on shared cards only (per-series trays), votes on play cards (one,
  locked, results after you vote). Catalog: `docs/SPL_REEL_SERIES.md`. Claude writes card lines only (`card-lines.yml`), once per week,
  kept. Supersedes the WS4 Pulse entry below.
- 2026-11-26 · **Commish questions are desk inbox items, not reel cards** (Mike). The reel is for the league; Joe's to-dos live on the Commish desk,
  with the open count on the header Desk button.
- 2026-11-26 · **Mike's answers in the app (pending Joe's OK):** traded keeper contracts travel as-is; only next season's picks trade; Divisional Draft
  as the app runs it; Al = James Farrington; trades go to a **league veto vote run in the app** (league chat entry + a card in every owner's reel:
  vote, comment, react), Joe ↔ Mike trades included (auto after the window). Questions for Joe rebaselined to what's still his call; retired
  questions keep their qids. Supersedes the 11/25 "commish approves every trade" default once Joe confirms `veto_vote`.
- 2026-11-26 · **Limestone gray joins the Nittany theme** (Mike). Gray carries structure (canvas, lines, labels, tab bar, header rule);
  blue stays the action/ownership color. Kept as a separate override block so it can be tuned or removed without touching Nittany.
- 2026-11-26 · **WS5: a 4-team test league, not 12** (Mike). The test league's 4 teams mirror Mike, Joe, Al and Glen's real SPL rosters (Mike's own ESPN
  team = Mike, by his SWID). ESPN writes are a switch on the Ops desk (Script property, off by default) and can only reach `WRITE_LEAGUE`. Mirroring is
  run by Mike from the Ops desk (on demand, to set up and to reset after demos), not a scheduled robot: the test league only changes when someone
  writes to it. A trade write is one POST, never retried, then read back; anything short of "every player moved" becomes a Do-on-ESPN step with
  ESPN's reason. Practice trades never write to the real league, and real trades never write to the test league.
- 2026-11-26 · **Header = identity + desk only** (Mike). Avatar = initials from the registry full name and opens settings directly; no role shown
  anywhere. No connection pill unless offline/unreachable ("Live" belongs on Match/Roster, tied to ESPN). Offline: only chat queues (it never
  reached the backend, so sending later can't double-post); trades, picks, drafts and settings refuse offline rather than queue, since a
  late-arriving offer or pick could land on a changed board.
- 2026-11-26 · **WS4: the Reel.** Reactions on league cards only (personal cards stay private). The Weekly Pulse is written by a robot from gold
  only (no ESPN call, no invented facts) and published automatically every Tuesday, no review step (Mike: the site maintains itself); Claude
  writes it when `CLAUDE_CODE_OAUTH_TOKEN` is set, else a template edition, so the reel never goes empty. Claude's card lines come from the
  Pulse (one line per owner → 🎙️ card), not a separate robot. Rivalry grade measures how big a rivalry is, not who's winning it. Upcoming
  pairings come from a daily robot (`data/SPL_Schedule.csv`), not a live call, so Up next works offline. "Drops/series timing" = cards are keyed
  by week (done/save per week) and the Pulse lands Tuesday; no separate drop clock for now.
- 2026-11-26 · **WS3: one draft engine for every off-season draft.** Divisional + Slot ship first (backend `Drafts`/`DraftPicks`); the SPL Draft room and the Shoot Out Draft reuse the same engine with their own config. Orders are computed in the app from ESPN history and **confirmed by the commish when he opens a draft** (he can reorder), so an unclear bracket never blocks a draft. Rehearsals (`mode` test) run any time on the last finished season's order. A commish may enter a pick for any owner (recorded and posted as "entered by"). Divisional Draft reading (4 founders, each starts a division; full division must assign; one assigned-in per division) goes to Joe as a 📋 question. Gold: `data/Offseason_Drafts.csv` (robot-written).
- 2026-11-26 · **WS2 League screens built from gold.** Rulebook text lives in `data/SPL_Rulebook.md` (amend there; the 2023 docx conversion stays as the archive). History + GM Rankings are *derived* from ESPN games (no hand-kept standings); missing seasons go in `Season_Results_Manual.csv`. GM Rankings are our career table until Glen shares his formula. Dates the commish sets go in `Season_Calendar.csv`.
- 2026-11-26 · **Desks behind the login, not in League** (Mike, WS1). Header Desk button for desk roles only. Joe (commish) sees the Commish desk only; Mike (ops + commish) gets the Ops desk plus Joe's Commish desk as "Joe's view", read-only except trades Joe is in and backup after `BACKUP_WAIT_H` = 48 h (default until Joe answers otherwise). Pick ledger fixes are Joe's. Questions live inside the desk.
- 2026-11-25 · **League history = ESPN 19583, 2006–2026** in gold `data/SPL_Matchups.csv` (robot-written). Missing: 2004–05 (pre-ESPN) and 2020–21 (no scores on ESPN). Ask Joe/Glen for those seasons' results to backfill by hand.
- 2026-11-25 · **Theme: "Nittany"** (Penn State blue + white) replaces Stadium Lights (black/neon). Supersedes the wireframe doc's theme choice.
- 2026-11-25 · **Trade center v1 in test mode** with defaults until Joe answers: 2027 picks only (17 rounds), contracts travel with the player, commish approves every trade, no self-approval (Joe ↔ Mike trades: either approves, flagged). Live pick ledger = Sheet Picks tab (export to gold `Draft_Pick_Ownership.csv` comes with the ledger robot).
- 2026-11-25 · **Home = the REEL feed**, same mechanics as MAFFL (swipe ← done / → save, Saved/Done buckets, Undo, needs-you cards locked, caught-up end card). SPL card series start from live ESPN + keeper data; drops, reactions and Claude card lines follow MAFFL REEL_SERIES once the trade center is in.
- 2026-11-25 · **Joe gets a real login** (Mike), same as every owner will: passphrase made on the Ops desk, texted by Mike, device token on the phone. No `#joe` shortcut or name picker. Roles live in the Owners tab (`role`: owner / commish / ops).
- 2026-11-25 · **Full service: Claude pushes straight to `main`** (Mike). No Claude Code prompts / GitHub Desktop step. "PR first" on request.
- 2026-11-25 · **The app manages the app.** Questions for Joe, feedback and ops status live in the app (League → 📋 Questions, 💡 Ideas, 🛠️ Ops desk), Sheet-backed, emailed to ops. v0.1 shipped.
- 2026-11-25 · **Accounts created.** GitHub org `spl-hq` (repo renamed to `spl-hq.github.io`, site `https://spl-hq.github.io/`); league Google account `spl.hq.ops@gmail.com` with Sheet "SPL HQ App" + Apps Script "SPL HQ Backend". Work the league Google account in its own Chrome profile (Apps Script breaks with several Google accounts signed in).
- 2026-11-25 · **Read real, write test.** One cookie pair (Mike's ESPN login) reaches every league Mike is in. `READ_LEAGUE` = **19583** (real SPL: rosters, standings, schedule, history; read-only, from day one). `WRITE_LEAGUE` = **1722387564** (test league; the only league the backend will write to). Demo trades run in the test league; flipping `WRITE_LEAGUE` to 19583 needs Joe's sign-off + Mike as LM there. Option: a robot mirrors the 12 SPL rosters into the test league (commish adds) so demo trades use real SPL players.
- 2026-11-25 · **Prove it on the test league first.** Test league **1722387564** ("Testing MAFFL HQ", where MAFFL's write experiments ran; Mike is LM). Joe is made co-commish there for the demo.
- 2026-11-25 · **Standings are in.** Owning trades means SPL HQ competes with ESPN a bit; standings (and live Match) are allowed in the app. Supersedes Brief §2 "build only what ESPN cannot show".
- 2026-11-25 · **Runtime fetches allowed for the app's own backend.** Static history data stays embedded; the app may call its backend (identity, trades, chat, ESPN).
- 2026-11-25 · **Mike owns the infrastructure; Joe owns the league.** Supersedes Brief §7 ("repo under Joe's account", "Mike is helping, not adopting").
  - Joe = rules authority, commish decisions (trade approvals, announcements, rulings).
  - Mike = co-commish on the site + ops owner (robots, connectors, accounts, deploys). Mike's espn_s2/SWID drive all ESPN reads and writes.
- 2026-11-25 · **Two desks.** Joe's 📥 Commish desk (approvals, rulings, announcements) and Mike's 🛠️ Ops desk (is the system healthy, is Joe's desk flowing). Mike also sees Joe's queue and can act as backup.
- 2026-11-25 · **No self-approval.** Joe approves trades Mike is in; Mike approves trades Joe is in; everything else goes to Joe by default, with Mike as backup after a set wait.
- 2026-11-25 · **One app from day one.** No classic site + separate app (MAFFL's cutover debt). Keepers, Draft, History, GM Rankings, Rules are League screens inside the app.

## 1. Why SPL fits REEL
An SPL trade moves three asset types, and ESPN tracks only one:
- **Players** → ESPN (commish trade write, proven on MAFFL 11/25: `POST …/transactions/`, `EXECUTE`, read back).
- **Draft picks** → SPL ledger (ESPN's offline draft holds none of it).
- **Keeper contracts** → SPL ledger (ESPN keepers are off; KP, years, escalators live in Keeper_Contracts.csv).
Flow: owners agree in the app → the commish approves → the robot executes the player leg on ESPN + reads it back, and commits the pick/contract ledger.

## 2. Accounts and ownership

| Thing | Plan |
|---|---|
| GitHub | Org **`spl-hq`**, Mike owner (via `maffl-commish`), Joe added as a second owner after the demo. Repo **`spl-hq.github.io`** → `https://spl-hq.github.io/`. |
| Google | **`spl.hq.ops@gmail.com`** owns Sheet "SPL HQ App" + Apps Script "SPL HQ Backend" (own Chrome profile). Joe shared as Sheet editor later. |
| ESPN | Reads SPL 19583; writes test league 1115796811 (MAFFL's sandbox, 12/5) until sign-off. Cookies `ESPN_S2` + `SWID` (Mike's) in Script properties + GitHub secrets. Expire ~yearly. |
| Claude robot token | `CLAUDE_CODE_OAUTH_TOKEN` from Mike's subscription (card lines, later). |
| Uptime monitor | UptimeRobot polls `?action=health` for `"healthy":true`. |
| Secrets | Never in the repo. Contacts live only in the Sheet. |

Shared test league caution: MAFFL's backend also writes to 1115796811 (6 teams). Don't run MAFFL write experiments while demoing SPL, and the 🪞 mirror rewrites 4 of its rosters.

## 3. Roles
Owners tab gets a `role` column: **owner** (trade, chat, react, vote, settings) · **commish** (Joe + Mike: approve/negate trades not their own, rulings, pins, announcements, passphrases) · **ops** (Mike: Ops desk, robots, seed/test tools, kill switches `ESPN_WRITES`, `OWNER_EMAILS`, `APP_MODE`).

## 4. The two desks
**📥 Commish desk (Joe; Mike can see it):** To do (trades to approve, passphrase requests, rulings), Do-on-ESPN steps (only if a write fails), Log, Announcements.
**🛠️ Ops desk (Mike):** Joe's queue + nudge, robots, connectors (ESPN, GitHub token, email quota, Sheet size), ESPN write log + kill switch, app health, feedback, Joe's answers. **v0.1 built**: health + answers + feedback.

## 5. What gets built (port vs new)

| MAFFL piece | SPL |
|---|---|
| `Code.gs` loader | ✅ ported (`backend/Code.gs`) |
| `logic.js` core (passphrase + device tokens, formula guards, health) | v0.1 has health/answers/feedback/standings; sign-in next, with `role` |
| `mod_social.js` (chat, DMs, reactions, polls) | Port |
| `mod_espn.js` (reads, write guard) | Reads ✅ (19583 + test); writes later, guarded to `WRITE_LEAGUE` |
| `mod_desk.js` | Split: commish desk + ops desk |
| `mod_trades.js` | **Rewrite**: players + picks + keeper contracts; cap check |
| `daily.js` | Later; strip MAFFL-only parts; standings |
| Mock + regression + CI | Smoke test ✅; CI next |
| `credit-sync` robot | Becomes `ledger-sync`: approved trade → `Draft_Pick_Ownership.csv` + `Keeper_Contracts.csv` |
| App | ✅ shell in Stadium Lights; port card anatomy, matchup + player screens later |

New gold: `Draft_Pick_Ownership.csv` (season, round, original_owner_id, current_owner_id, trade_id). Keeper_Contracts.csv gains a traded-contract event.
SPL-only: pick-your-opponent playoff pick → ESPN `/schedule` write; keeper deadline + cap-impact cards; pick trade wire; Slot/Divisional draft-day cards.

## 6. Build order
1. ✅ Accounts. ⬜ UptimeRobot after deploy.
2. ✅ Foundation v0.1 (app shell, loader, logic, Questions, Ideas, Ops desk, standings). ⬜ Mike deploys the web app → `API_URL`.
3. Static League screens: Keepers, Draft, History/GM Rankings, Rules (data already gathered in the Claude Project).
4. Sign-in + both desks + chat. ESPN reads: rosters, Match.
5. ✅ Trade center on the test league (v0.13: mirror + ESPN trade write) → ⬜ demo to Joe (`docs/SPL_DEMO_SCRIPT.md`).
6. Joe signs off → `WRITE_LEAGUE` = 19583.
7. Reel robots + playoff-pick write (2027 season).
8. ✅ WS4 Reel cards (v0.12–0.13): series catalog + drops + budget, Edition/Play/Vault/Preview cards, votes, reactions, card-lines robot, Up next + rivalry grade, pick wire, cap impact, Signing Day.
9. WS3 off-season in the app: ✅ Divisional + Slot draft rooms (v0.11) · ✅ SPL Draft room (v0.22) · ✅ Keeper declarations (v0.17) · ✅ Shoot Out Draft (v0.21) · ✅ off-season mode (v0.21) · ⬜ ESPN `/schedule` write (Shoot Out + Seed 3).

## 8. Open (asked in the app: League → 📋 Questions)
ESPN co-commish · test-league demo · traded keeper contracts · pick seasons · trade approval + review window · key dates · chat · Al vs James Farrington · Divisional Draft rules · Joe's #1 wish.
