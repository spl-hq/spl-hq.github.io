# SPL REEL card series: the catalog

Last updated: 2026-11-26 (chat) · v1.1 (card facelift) · Owner: Mike (ops), Joe (league calls)

Source of truth for the SPL reel, built on MAFFL REEL's science (`maffl-commish/maffl` → `_ops/docs/REEL_SERIES.md` v2.1,
`CARD_LINES_RECIPE.md`). **There is no Pulse** (Mike 11/26): the cards are the weekly update. The app follows this page
(`index.html` → `SERIES`, `TRAYS`, `BUDGET`, `DROP_H`, `weekCards()`). Add a series here first, then build it.

## The weekly rhythm (drops, ET)

A drop goes out at its slot, counted from the Tuesday after the week's games (2026: Week 1 → Tue Sep 15), and is then kept.
The robots run ~6:17 AM (ESPN history pull → card lines), so the Edition opens at 7 AM. Off-season: no waiting.

| When | Drop | What | Cards |
|---|---|---|---|
| TUE 7 AM | 🗞️ The Edition | The week just went final | 🏁 Your result · 📣 The week · 🏅 Week awards · ⭐ Power 3 · 📊 The table |
| TUE 5 PM | 🎯 Play | Vote + one quiz on that week | 🗳️ Game of the Week · 🧠 Quiz |
| WED 7 AM | 🗄️ Vault | History, one bite | ⚔️ Rivalry of the week · 💰 Keeper economy · 🔒 Your keepers |
| THU 5 PM | ⏭️ Preview | The coming week | ⏭️ Up next · 📅 This week in SPL history |
| ANYTIME | ⚡ Instant | As it happens | Trade offers, commish queue, questions, drafts, 🧮 your live game, 🏟️ live scoreboard, 📰 trade wire, 🎟️ pick wire, 💸 cap impact, 🔒 Signing Day, 💬 chat |

**Order:** ⚡ Needs you first (can't be swiped), then newest drop first; inside a drop **you → league → play → vault**.
Live cards (your game, scoreboard, draft rooms) lead; **the Edition owns Tuesday** (Edition + Play lead until the Vault drops Wed 7 AM); season-long digests with no time of their own (trades so far, picks on the move, keeper economy, your keepers) always sit at the back (Mike 12/1).
**Budget per week:** you 7 · league 10 · play 3 · vault 4 (off-season: 3 · 4 · 2 · 6). The issue is the newest finished week whose
Edition has dropped; until Tuesday 7 AM last week's issue stays up. Testers pin "now" with localStorage `spl_now` (ms).

## Card anatomy (every card, same order)

1. **Tag row:** who it's for (your team tag, or the SPL stamp) + the series eyebrow: emoji · name · Week N.
2. **Hero:** a number (183.1), a matchup (two scores), or a headline (2 lines max). Never a paragraph.
3. **Story:** one or two sentences. This is where the robot's line goes (card lines); without it, a plain fact.
4. **Detail:** up to 5 rows.
5. **One action:** at most one button, to the place the card is about.
6. **Reactions:** shared (league) cards only, with the series' own tray. Your own cards don't get them. Play cards get votes instead.

## The card kit (v1.1 facelift, after MAFFL REEL's faces)

Build faces from these parts (`index.html` → card kit), not from plain key/value rows:
- **Avatar** `av(owner)`: initials circle (registry full name); yours has the gold ring. Every owner on a card gets one.
- **Score bug** `bug(a, b)`: two rows (avatar · name · record · score), the winner/leader washed gold with a blue score. Results and live games.
- **Mini bugs** in a 2-column grid: the live scoreboard (your game ringed gold).
- **Matchup** `vs2(a, …, b)`: two big avatars with the rivalry grade between them (Up next, Rivalry of the week with the series W–L under each).
- **Tiles** `tile(label, number, owner, sub)`: 2-column stat tiles (Week awards, The week's hot/cold, history records).
- **Chips** `chips([...])`: the 2–4 supporting facts under a story (rank move, streak, series, season high). Blue = good for you, red = bad, gold = notable.
- **Bars** `hbars()` (who holds how much: keeper economy, most active traders) and **meter** `meter(v, max)` (your KP vs the 10 cap, your share of a live game).
- **Ranked rows** (Power 3, Mike 11/28): big rank numeral · avatar · name + ▲▼ · record, a one-line take under the name, then three tiles: Form · Points · Next. **Table**: W–L + PF columns with the playoff cut as a dashed gold line.
- **Wire rows**: pick tickets (`'27 R2`) or trade pairs with avatars and arrows. **Quote** + byline for chat.
A card with empty space under its content is missing a part: add chips or tiles, don't pad with text.

## Rules

1. One fact, one card. The week's top score lives on 🏅 Week awards only (📣 The week shows margins, the live scoreboard is live only).
2. Quizzes ask about what no other card shows (luckiest win / unluckiest loss).
3. League cards never say "you" in the headline; your angle is a highlighted row or a line under it.
4. Every card fits one phone screen at 390 px.
5. Published words don't change: a week's card lines are written once and kept.
6. Votes: one per owner, locked once cast, results only after you vote (or once it closes). Game of the Week closes Thursday 5 PM.
7. Every card links where it can: games → rivalry or Match, tables → Standings, keepers → Team.
8. No rule explanations on cards. Everyone knows the rules.

## The catalog

### ⚡ Needs you
(📋 Questions for Joe live in the Commish desk inbox, not the reel: v0.13.5.)

| Series | id | Audience | Drop | Lives | Writer |
|---|---|---|---|---|---|
| 🔑 Sign in | `signin` | guests | Instant | Until signed in | data |
| 🔁 Trade offer | `offer` | me | Instant | Until answered | data |
| 📥 Trades to approve | `review` | commish | Instant | Until decided | data |
| ⏱️ On the clock | `dclock` | me | Instant | Until you pick | data |
| 🔒 Signing Day (last 3 days) | `signing` | me | Instant | Until the day | data (Season_Calendar) |
| 🔒 Declare your keepers | `kdecl` | me | Instant | While Signing Day is open + you haven't declared | backend (KeeperDecl) |

### You
| Series | id | Drop | Lives | Writer | Notes |
|---|---|---|---|---|---|
| 🧮 Your game · live | `live` | Instant (games on) | While live | data | Score bar hero, who's left, your best player. |
| 🏁 Your result | `result` | Edition | Until next issue | data + robot `result` line | Score box hero; rank move; all-time series vs him. |
| ⏭️ Up next | `next` | Preview | Until next issue | data + robot `next` line | Next opponent hero, record + form, rivalry grade, series; then the two weeks after (Shoot Out / playoff spot). |
| 💸 Cap impact | `cap` | Instant | 14 days | data | A trade moved a keeper contract: 2027 KP in/out. |
| 🔒 Signing Day | `signing` | Instant (off-season) | Until the day | data | Countdown, KP committed, x of 3. |
| 💬 League chat | `chat` | Instant | Until read | data | |
| 🔒 Your 2027 keepers | `keepers` | Vault | Until next issue | data | |
| ✅ Your keepers are in | `kdecl` | Instant | While Signing Day is open | backend | Your declaration (keep / 🆕 / 🏷️ / ✂️), total KP, Change them. |

### League
| Series | id | Drop | Writer | Tray | Notes |
|---|---|---|---|---|---|
| 🏟️ Scoreboard · live | `slate` | Instant (games on) | data | 🔥 😱 🥱 👏 🤡 | Live week only. |
| 📋 Signing Day board → 🏁 results | `kboard` | Instant (each declaration) | backend | 💸 🤑 🤡 👀 🔥 | Who's in + their keepers while open; results for 14 days after close. |
| 📣 The week | `headline` | Edition | robot `headline`/`hot`/`cold` | 🔥 😂 🤯 🤡 💀 | Never the top score. Winners by margin. |
| 🏅 Week awards | `awards` | Edition | data | 🏆 🧠 🔥 😬 👏 | Four tiles: High score · Coach of the Week (biggest jump over his own average) · Low score · Biggest climb in the table (or the league average). No margins: 📣 The week owns them. |
| ⭐ Power 3 | `power5` (id kept for reactions) | Edition | robot `power3` takes (else the sharpest fact) + Form · Points · Next tiles | 📈 😤 🙏 👀 🔥 | Your row highlighted, or "You: #7" under it. |
| 📊 The table | `table` | Edition | data | 📈 😤 🙏 👀 🔥 | From gold games through the week; rank moves. |
| 📰 Trade wire | `wire` | Instant | data | 💸 🤑 🤡 👀 🔥 | 7 days. |
| ⏳ On the trade wire | `onwire` | Instant | data | 💸 🤑 🤡 👀 🔥 | Accepted trade in review (24 h / 72 h off-season): sides, drops, countdown, vetoes so far, 🚫 Veto button for owners not in it. Until it goes through or dies. |
| 🗳️ SPL Owners Vote | `vote` | Instant | interactive | — | Joe publishes it from his desk. **Needs you** until you vote (Yes / No / Abstain on the card); after that it shows the tally. Until it closes. |
| 🗳️ Vote result | `voteres` | Instant | data | — | 3 days after a vote closes. |
| 🎟️ Pick trade wire | `pickwire` | Instant | data | 💸 🤑 🤡 👀 🔥 | Every pick that's changed hands. |
| 📰 Trade wire · season | `wireseason` | Instant | data | 💸 🤑 🤡 👀 🔥 | Count + most active. |
| 🗓️ Drafts live / done | `dlive` / `ddone` | Instant | data | | Divisional, Slot, Shoot Out drafts (+ ⏱️ `dclock` needs-you). Not the SPL Draft: everyone's in the room (Mike 11/27). |

### Play
| Series | id | Drop | Lives | Notes |
|---|---|---|---|---|
| 🗳️ Game of the Week | `gotw` | Play | Vote closes Thu 5 PM | Three curated games: ⏱️ thriller, 😱 upset, 💥 shootout (🔨 beatdown as a fallback). |
| 🧠 Quiz | `quiz` | Play | Until next issue | One a week. Even weeks: who won with the lowest score; odd: who lost with the highest. One shot. |
| 🧠 SPL Trivia | `trivia` | Own clock: Wed 7 AM (+ Sat 7 AM off-season) | Until the next one | League history as a question; the fun fact is the reveal. Deck = `data/Trivia.csv` (lore) + record cards rebuilt from the games (`build_data.py`). Reshuffles each pass. Ribbon 🧠 SPL Trivia (🔥 Hall of Shame for the roast cards: harsh ribbing welcome, Mike 11/28). One shot. |

### Vault
| Series | id | Drop | Tray | Notes |
|---|---|---|---|---|
| ⚔️ Rivalry of the week | `rivalry` | Vault | 🔥 😤 😂 👀 💀 | Next week's biggest rivalry (size score) (not the Shoot Out week). |
| 📅 This week in SPL history | `history` | Preview | 👀 😂 🔥 🤯 🫡 | Next week's number in past seasons: record score, closest ever. |
| 💰 Keeper economy | `economy` | Vault | 💸 🤑 🤡 👀 🔥 | Contracts running into next season. |

## Rivalry cast (was: rivalry grade)

Every rivalry gets a personality from the shape of its history, read from a's side, first match wins (`rivalryGrade` in index.html):
🩸 Blood Feud (30+ games, series within 3) · 🦃 Thanksgiving Uncle (30+ games) · 🎄 December Daddy (up 2+ in the playoffs) · 👻 December Ghost
(down 2+) · 🏠 Landlord (wins 65%+) · 💸 Paying Rent (loses 65%+) · 🪙 Coin Flip (within 1) · ✉️ Pen Pals (no story yet). Shared cards use the
neutral `title` ("Pete collects rent from Mike"). 🔥/🧊 on a streak of 4+. A hidden size score (extra meetings, how even, playoff meetings)
still picks Rivalry of the week.

## Card lines (the robot)

`card-lines.yml` → `tools/card_lines.py` → gold `data/Card_Lines.json` (SPL's version of MAFFL's `CARD_LINES_RECIPE.md`).
Claude writes, from gold only: `league.headline/hot/cold`, `owners.<id>.result/next`, `power3` (a ≤ 80-char take per team). Lines ≤ 110 characters, the
one angle the numbers don't show, never the top score in the headline, never "you" on shared cards. Written once per week
and kept. Needs the GitHub secret `CLAUDE_CODE_OAUTH_TOKEN`; without it the cards show plain facts.

## Not yet
🗳️ **Trade veto vote** (waiting on Joe's `veto_vote` answer): every accepted trade lands as a card on every uninvolved owner's reel (vote veto, comment, react) + league chat; 24 h in season, 6 vetoes kill it. It'll be a Needs-you card for the 9 uninvolved owners, on the same Votes tab.

From MAFFL's catalog: 📊 Commish polls · 📣 Commish alert (reel + chat) · ⏰ Key date lead window · 📈 Records watch (Fri) · 💸 What would you pay? ·
👋 Meet the owner · @handles tappable on cards · Coach of the Week from optimal lineups (needs box scores in the robot).
