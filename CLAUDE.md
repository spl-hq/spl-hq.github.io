# SPL HQ — rules for Claude (read first, every session)

SPL HQ is a phone-first app for Joe Reilly's State Penn League (SPL), served by GitHub Pages at
**https://spl-hq.github.io/** with a Google Apps Script backend bound to the "SPL HQ App" Sheet
(owned by `spl.hq.ops@gmail.com`). Plan and decision journal: `docs/SPL_REEL_PLAN.md`. Reel cards: `docs/SPL_REEL_SERIES.md` (no Pulse: the cards are the update). Ops: `docs/OPS_RUNBOOK.md`.
Status log: `docs/STATUS.md`. Modeled on MAFFL HQ's REEL (`maffl-commish/maffl`), but SPL's own repo, data and rules.

## Who decides
- **Joe** (commissioner) owns the league's rules, rulings and trade approvals.
- **Mike** (co-commish, ops) owns the infrastructure and directs the build. He works from his phone a lot,
  in voice-memo style: consolidate his input, don't pepper him with questions, he'll correct you.

## How work ships
- **Claude pushes straight to `main`** from chat (Mike, 11/25). Say "PR first" in a chat to get a pull request instead.
- **Pushing `backend/logic.js` or any `backend/mod_*.js` part = deploying the backend** (the loader picks it up within 5 minutes).
  Before any backend push: `node --check` on every backend file and `node tests/backend_smoke.js` must pass. Bump `VERSION` in
  logic.js with ANY backend change, parts included (parts are cached under VERSION). CI (`checks.yml`) re-runs all of it plus
  `tests/app_check.js` on every push: a red run on main is an alarm (it's already live), on a PR it's a gate.
- `backend/Code.gs` is the loader pasted into Apps Script by hand. Change it only when unavoidable, and tell Mike
  to re-paste + Deploy → Manage deployments → ✏️ → New version.
- Before any app push: syntax-check the inline script, and screenshot at **390 px** (iPhone, Home Screen standalone) and at **~1440 px** (desktop mode: only wide + mouse; phones must never change). Signed-in screens: `node tools/preview_backend.js` + `python3 tools/preview_shots.py`.
- **Versions (Mike 11/29, Joe is in now): every ship is numbered.** Any `index.html` change → raise `APP_VERSION` (semver: patch = fix/polish,
  minor = a new thing owners can see) **and** add the release on top of `RELEASES` (same file; owner-facing words; `items: []` for a quiet fix)
  **and** bump the `sw.js` cache name. Any backend change → raise `VERSION` in logic.js. `tests/version_check.js` (CI) fails a push that skips one.
  **🆕 New tags:** a new thing owners can see gets a `RELEASES` item (`id`, `who`: all · desk · ops, `t`, `s`, `go` = its screen) and `nw("id")` next
  to its entry point (desk section title, tile, button). It reads NEW (gold) until that owner opens its screen or 21 days pass; seen marks
  follow the sign-in (mod_home kind `seen`). **NEW tags are off** (`NEW_TAGS = false`, Mike 12/1: back on case by case once more owners are in). Settings no longer links What's new (Mike 12/1: announcements and tours do that job); `#new` still exists. The 🏷️ release robot tags `vX.Y.Z` +
  `backend-vX.Y.Z` and writes the GitHub Release from `RELEASES[0]`, so a broken ship can be found and rolled back by tag.
- Log every ship in `docs/STATUS.md` → Recently shipped (newest on top, dated). Record decisions in the plan's §0 journal.
- **Use the app to manage the app**: questions for Joe, feedback, ops status and approvals belong in the app
  (Sheet-backed), not in side channels. Questions for Joe live in the Sheet (`mod_qa.js`): Mike asks / parks / closes / re-asks them on the
  Ops desk (📋 Q&A with Joe); never add them to code.

## Automated upkeep (Mike 11/25)
The site keeps itself current: anything that changes with the season gets a robot, not a reminder. Every robot is a GitHub Action
(since 12/16 the data robots, their `tools/` and `data/` live in the **private repo spl-hq-data**, with the ESPN_S2/SWID/CLAUDE_CODE_OAUTH_TOKEN
secrets; this repo keeps only Checks + Release tags; the copies of tools/ and data/ here are stale until they're removed)
or the Apps Script backend, is safe to re-run, shows its last run on the 🛠️ Ops desk, and fails loudly (GitHub emails the org owner
on a failed Action; backend problems email ops). When you add data that goes stale, add its robot in the same change.
**Watchdog** (`backend/mod_ops.js`, hourly Apps Script `tick`): reads every robot's runs from GitHub (`GH_TOKEN`), runs one GitHub's schedule skipped, daily Sheet backup to the ops inbox, Pages/cookie/token/Sheet checks, emails ops on change; 🤖 card on the Ops desk. **New robot = add it to `ROBOTS` in mod_ops.js in the same change** (with `icon`, plain-English `does`/`when`/`reads`/`writes` and its commit message prefix `msg`, so its 🔎 robot page can say what each run did; a backend robot goes in `JOBS` and reports into the tick journal).
Backend tick also processes trades whose review is over and closes league votes (`tradeTick_`, `votesTick_`; every trades/desk/votes read does too), and runs the 👀 usage upkeep (first-open email, 7 AM recap, 120-day trim; `mod_usage.js`). Current robots: `checks.yml` (CI: backend syntax/size + smoke test + app check + version check on every push); `release.yml` (🏷️ new app/backend version → git tag + GitHub Release from `RELEASES[0]`, no commits); `build-data.yml` (any push touching `data/` → rebuild `league-data.js`); `espn-history.yml` (daily: ESPN finals → `data/SPL_Matchups.csv`, games still to play → `data/SPL_Schedule.csv` → `league-data.js`); `espn-archive.yml` (weekly + on script/registry change: everything ESPN keeps about past seasons → `data/ESPN_Draft_Boards.csv`, `ESPN_Season_Teams.csv`, `ESPN_Season_Rosters.csv`, `ESPN_Transactions.csv`, report `docs/ESPN_ARCHIVE_REPORT.md`); `card-lines.yml` (after each history pull: Claude writes the reel card lines for the newest final week → `data/Card_Lines.json`, once per week; nothing without `CLAUDE_CODE_OAUTH_TOKEN`);
`ledger-sync.yml` (every 2 h: backend `?action=ledger` → `data/Draft_Pick_Ownership.csv`, `data/Trade_Log.csv`, keeper contracts follow
traded players in `data/Keeper_Contracts.csv`, finished drafts (Divisional, Slot, Shoot Out) → `data/Offseason_Drafts.csv`, the finished live SPL Draft board → `data/Draft_Picks.csv` (rows marked `app <id>`), closed league votes → `data/League_Votes.csv`, final Signing Day declarations → `data/Keeper_Declarations.csv` + new contracts/terminations in `data/Keeper_Contracts.csv` (live only); test mode / rehearsals write `data/test/` instead). League rules the robots and app follow
(pick seasons, contracts travel/reset) come from Joe's answers in the app via backend `rules_()`; defaults until he answers.
Never hand-edit robot-written gold: fix at the source (the app) and let the robot copy it.

## Hard rules
- **Public repo = public data.** Never commit emails, phone numbers, payment handles, cookies, tokens or passphrases.
  Owner contacts live only in the Sheet. ESPN cookies live only in Apps Script Script properties + GitHub secrets.
- **ESPN writes go only to `WRITE_LEAGUE`** (test league 1115796811, a 6-team ESPN sandbox shared with MAFFL HQ since 12/5; the old 1722387564 closed 12/2) until launch. Joe signed off in the app 11/29 (`espn_writes`: "Yes, make Mike co-commish"); switch `WRITE_LEAGUE` to 19583 only at launch (after the 2026 season), once Mike's team is LM there, and only when Mike says go. `READ_LEAGUE` 19583 is the
  real SPL league: read-only. No retries on writes (a retry can apply twice); always read back. A write inside 8 s of the last one on the same key comes back `{ wait }` from `espnGuard_` (mod_espn) and the app re-sends it (`authed`): that's a queue, not a retry, since the server sent nothing.
- **Gold vs derived.** One authoritative CSV per fact in `data/` (gold, hand-edited or robot-appended). Anything
  generated from it (JS data files, embedded arrays) is derived: regenerated, never hand-edited, with a provenance header.
- **Owner Registry is the join key.** Resolve names by lookup against `data/SPL_Owner_Registry.csv` aliases, never fuzzy.
- Static history data is embedded in the app; the app may call **its own** backend. No other runtime fetches
  (no CDNs, no web fonts, no third-party APIs from the browser).
- Every Sheet write is formula-guarded (`safe_`). Every user string rendered in the app is escaped (`esc`).
- **Every Sheet write goes through `append_` / `setRow_` or calls `dirty_(tab)`**: hot tabs are served from a shared row cache (`rcRead_` in logic.js) and `dirty_` is what invalidates it. A new entry point (trigger, menu, doGet action) ends with `genCommit_()`. Hand edits in the Sheet show within 2 min.
- Structural layout changes (tabs, navigation, page architecture) need Mike's OK. Content inside existing elements doesn't.
- Keep each backend file under ~90 KB (Apps Script cache limit). The backend is split MAFFL-style: `logic.js` (core) evaluates
  `PARTS` (`mod_espn`, `mod_social`, `mod_trades`, `mod_drafts`, `mod_spldraft`, `mod_ops`, `mod_keepers`, `mod_usage`, `mod_votes`, `mod_qa`, `mod_home`, `mod_rehearse`, `mod_board`, `mod_sched`, `mod_nudge`, `mod_fix`) in its own scope; new areas get their own `mod_*.js` + a PARTS entry.

## Look and feel — "Nittany" (Penn State blue + white, Mike 11/25; replaced Stadium Lights)
Nittany Navy `#041E42` (header bar, headings feel) · Beaver Blue `#1E407C` (buttons, accents, wins, your stuff) ·
Pugh Blue `#96BEE6` (small accents on navy) · White cards on `#F2F5FA` · Text `#0B1F3A` · Muted `#5D6E89` · Line `#D6DFEC` ·
Gold `#B88A2E` (Needs you, keeper tags, champions) · Red `#C8102E` (injuries, alerts only).
**Limestone gray layer** (Mike 11/26): page canvas `#E8EAED`, lines `#D9DCE0`, muted text `#5F666D`, tab bar `#F7F8F9` (inactive `#7A8288`),
Limestone `#A2AAAD` rule under the header. Gray = structure; blue = anything you tap, win or own. Lives in the "Limestone" block at the very end of `<style>` (delete it to revert).
The theme lives in the "Nittany" block at the end of the `<style>` (CSS variables `--lime` = Beaver Blue, `--night` = white).
Headings condensed uppercase 800; numbers monospace. Bottom tabs: Home · Match (+ standings at the bottom) · Team (GM desk: roster, trades, keepers) · Chat · League (🗓️ Drafts row on top, then the league tiles). SPL crest top-left → Home, and the Home tab's icon is the same tiny crest (Mike 11/27). **Desktop** (wide + mouse only, Mike 11/29): tabs become a left sidebar with Quick links, Home is a board of every card, Match puts standings beside the game; desktop CSS lives in the "🖥️ Desktop mode" block at the end of `<style>`, per-screen rules key off `#view.v-<screen>`.
**Never say "reel" to owners** (Mike 11/27): the cards live on **Home** ("your Home screen"). "Reel" stays in code, comments and docs only; the card-lines robot is told the same.
Icons sit on Nittany Navy.
**Layout frame:** `body` is a full-height flex column (header · `main#view` scrolls · tab bar). Never `position:fixed` a bar over a scrolling page and never scroll `window`: scroll `#view` (iOS Home Screen apps float fixed bars and tint the status bar otherwise). Never park anything (even hidden/translated) under the status bar: iOS blurs whatever sits there. Hidden overlays use `display:none`. The frame height is set by the small fit script at the top of `<body>` (Home Screen apps under-report the height by the status bar); don't replace it with 100vh/100dvh.

## Layout
```
index.html            the app (single page, hash routes: #home #standings #rivalry #offseason #droom=ID #feedback …; desks #desk #ops #joe #usage #sched #fix behind the header Desk button; #new = 🆕 What's new; ops gets pills 🛠️ Ops desk · 📥 Commish (Joe) · 👀 Usage)
manifest.json sw.js   Home Screen install + offline cache (never caches the backend)
icons/                app icons
backend/Code.gs       loader pasted into Apps Script (rare changes)
backend/logic.js      backend core: config, routing, Sheet helpers, sign-in, questions, health; loads the parts (pushed = deployed)
backend/mod_*.js      backend parts: espn (reads + guarded writes), social (chat, reactions, votes, settings), trades, drafts (engine), spldraft (SPL Draft board + player pool), ops (watchdog, backup, robot status, 🍂 season/off-season switch), keepers (Signing Day), usage (👀 who opens/taps what), votes (🗳️ SPL Owners Votes, rule ideas, the ballot box trade vetoes use), qa (📋 Q&A with Joe: questions live in the Sheet, Mike runs them from the Ops desk), home (🏠 ⭐ Saved + ✓ Done cards follow the sign-in), rehearse (🎭 draft-night rehearsal: 12 bot owners load-test a rehearsal SPL Draft from the Ops desk), board (📣 commish announcements + 🔑 passphrase requests from the sign-in screen), sched (🗓️ schedule: 📅 the season built once preseason from the divisions → Joe approves → one LM `POST /schedule` for every week (SchedPlans tab); 🎯 Shoot Out + 🏆 playoff weeks + ✏️ one-week fixes through the same call; read back; Schedule tab = every write), fix (🏈 ESPN controls on both desks: what the app can do on ESPN + latest writes; 🛠️ Fix a team `#fix`: LM lineup / add / drop, commish trade, past-deadline drops + adds with a required reason; one write, read back, EspnLog kinds `fix-*`. Rule: ESPN's Recent Activity must match what happened) (pushed = deployed)
tests/                backend_smoke.js (mocked Apps Script, loads the parts from the working tree) · app_check.js (inline scripts compile) · version_check.js (RELEASES + version bumps)
docs/MAFFL_PARITY.md  WS6: what to port MAFFL → SPL and hand back SPL → MAFFL
data/                 gold: Keeper_Contracts, Owner Registry, SPL_Matchups (robot), Draft_Picks, SPL_Rulebook.md,
                      Season_Calendar, Season_Results_Manual, Trivia (🧠 lore cards; record cards are computed), Offseason_Drafts (robot), Keeper_Declarations (robot), SPL_Schedule (robot), Card_Lines.json (robot),
                      Keeper_Matrix_History + Packet_Trade_Notes (Packet transcriptions), GM_Report_2025 (Glen's report), ESPN_*.csv (archive robot) (any change → build-data.yml rebuilds league-data.js + player-history.js)
league-data.js        DERIVED from data/ by tools/build_data.py (never hand-edit)
player-history.js     DERIVED too (drafts 2006+, keeper matrices, final rosters); loaded only when a player file opens
docs/                 plan, runbook, status
```
