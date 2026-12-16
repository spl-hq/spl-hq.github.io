// Smoke test for backend/logic.js with mocked Apps Script services. Run: node tests/backend_smoke.js
// Required before every backend push (CLAUDE.md). Exits non-zero on any failure.
"use strict";
const fs = require("fs"), path = require("path");
const srcLive = fs.readFileSync(path.join(__dirname, "..", "backend", "logic.js"), "utf8");
// 🔒 Live runs ESPN read-only (Mike 12/16); the suite turns the lock off to exercise the write paths, and one block below checks the lock.
const src = srcLive.replace("var ESPN_READ_ONLY = true;", "var ESPN_READ_ONLY = false;");
// The backend core loads its parts (backend/mod_*.js) from GitHub main at runtime; here they come from the working tree.
const parts = {}; fs.readdirSync(path.join(__dirname, "..", "backend")).filter(f => /^mod_\w+\.js$/.test(f))
  .forEach(f => { parts[f.replace(/\.js$/, "")] = fs.readFileSync(path.join(__dirname, "..", "backend", f), "utf8"); });
let partFetches = 0;
// 🛠️ WS7 GitHub + Pages fakes: robots' runs, workflow dispatches, the live app vs main.
const GH = { runs: {}, dispatched: [], code: 200, live: "0.14", main: "0.14", exp: "2027-11-26 12:00:00 UTC" };
const iso = h => new Date(Date.now() - h * 3.6e6).toISOString();
const ghRun = (h, conclusion, event) => ({ created_at: iso(h), status: "completed", conclusion: conclusion || "success", event: event || "schedule", html_url: "https://github.com/run/" + h });
const ghFetch = (url, o) => {
  const J = (v) => ({ getResponseCode: () => GH.code, getContentText: () => JSON.stringify(v), getAllHeaders: () => ({}) });
  if (/\/commits\?/.test(url)) return J(GH.commits || []);
  const cm = /\/commits\/(\w+)$/.exec(url); if (cm) return J({ files: [{ filename: "data/Trade_Log.csv", additions: 2, deletions: 0 }] });
  if (/\/actions\/runs\/\d+\/jobs/.test(url)) return J({ jobs: [{ steps: [{ name: "Set up job", conclusion: "success" }, { name: "Run python3 tools/ledger_sync.py", conclusion: "failure" }] }] });
  const d = /actions\/workflows\/([\w.-]+)\/(runs|dispatches)/.exec(url);
  if (d && d[2] === "dispatches") { GH.dispatched.push(d[1]); GH.dispUrl = url; return { getResponseCode: () => 204, getContentText: () => "", getAllHeaders: () => ({}) }; }
  const runs = GH.runs[d[1]] || [ghRun(1)];
  return { getResponseCode: () => GH.code, getContentText: () => JSON.stringify({ workflow_runs: runs }), getAllHeaders: () => ({ "GitHub-Authentication-Token-Expiration": GH.exp }) };
};
let fails = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

function makeEnv(props, espn, srcOver) {
  if (!("PASS_ON" in props)) props.PASS_ON = "1"; // 🔐 most tests sign in with passphrases; live has them retired (signin_check covers that)
  const sheets = {}, mails = [], cache = {}, alerts = [];
  const mkSheet = (name) => ({ name, rows: [], appendRow(r) { this.rows.push(r); }, setFrozenRows() {}, deleteRow(i) { this.rows.splice(i - 1, 1); },
    getRange(r, c, nr, nc) { const s = this; return { setValues(v) { v.forEach((vr, j) => { const row = (s.rows[r - 1 + j] || []).slice(); vr.forEach((x, i) => { row[c - 1 + i] = x; }); s.rows[r - 1 + j] = row; }); } }; },
    getLastColumn() { return this.rows[0] ? this.rows[0].length : 0; },
    getLastRow() { return this.rows.length; }, getName() { return this.name; },
    getDataRange() { const s = this; return { getValues() { return s.rows.map(r => r.slice()); } }; } });
  sheets.Sheet1 = mkSheet("Sheet1");
  const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = mkSheet(n)), getSheets: () => Object.values(sheets),
    deleteSheet: s => { delete sheets[s.name]; }, getName: () => "SPL HQ App" };
  const G = {
    SpreadsheetApp: { getActive: () => ss, flush: () => {}, getUi: () => ({ alert: m => { alerts.push(m); } }) },
    ContentService: { createTextOutput: t => ({ t, setMimeType() { return this; } }), MimeType: { JSON: "json" } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: { formatDate: (d) => new Date(d).toISOString().slice(0, 16).replace("T", " "), getUuid: () => require("crypto").randomUUID(), sleep: () => {}, newBlob: (t, ty, n) => ({ t, n }), zip: (b, n) => ({ zip: n, files: b.map(x => x.n) }),
      computeHmacSha256Signature: (t, k) => Array.from(require("crypto").createHmac("sha256", k).update(t).digest()).map(b => b > 127 ? b - 256 : b) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; },
      getAll: ks => { const o = {}; ks.forEach(k => { if (cache[k] != null) o[k] = cache[k]; }); return o; }, putAll: (o) => { Object.assign(cache, o); } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
    MailApp: { getRemainingDailyQuota: () => 99, sendEmail: (to, s, b) => mails.push(typeof to === "object" ? { to: to.to, s: to.subject, b: to.body, att: to.attachments, cc: to.cc, replyTo: to.replyTo } : { to, s, b }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => "spl.hq.ops@gmail.com" }) },
    ScriptApp: { getService: () => ({ getUrl: () => "https://script.google.com/macros/s/TEST/exec" }) },
    UrlFetchApp: { fetch: (url, o) => { const m = /raw\.githubusercontent\.com\/spl-hq\/spl-hq\.github\.io\/main\/backend\/(mod_\w+)\.js/.exec(url);
      if (m) { partFetches++; return { getResponseCode: () => 200, getContentText: () => parts[m[1]] }; }
      if (/api\.github\.com/.test(url)) return ghFetch(url, o);
      if (/spl-hq\.github\.io\/\?|main\/index\.html/.test(url)) { const v = /raw\.githubusercontent/.test(url) ? GH.main : GH.live; return { getResponseCode: () => 200, getContentText: () => 'var APP_VERSION = "' + v + '";' }; }
      const g = /raw\.githubusercontent\.com\/spl-hq\/spl-hq(?:\.github\.io|-data)\/main\/data\/([\w.]+)\?/.exec(url); // gold CSVs: test fixtures (the real gold is private since 12/16)
      if (g) return { getResponseCode: () => 200, getContentText: () => fs.readFileSync(path.join(__dirname, "fixtures", "data", g[1]), "utf8") };
      return espn(url, o); },
      // 🎭 rehearsal: parallel calls to this web app = nested doPost calls here
      fetchAll: reqs => reqs.map(r => { const t = M.doPost({ postData: { contents: r.payload } }).t; return { getResponseCode: () => 200, getContentText: () => t }; }) }
  };
  const M = {};
  new Function(...Object.keys(G), "M", srcOver || src)(...Object.values(G), M);
  const out = r => JSON.parse(r.t);
  return { M, sheets, mails, alerts, props, cache, bust: () => Object.keys(cache).filter(k => /^[gr]:/.test(k)).forEach(k => delete cache[k]), get: p => out(M.doGet({ parameter: p })), post: b => out(M.doPost({ postData: { contents: JSON.stringify(b) } })) };
}
const espnOk = (url) => {
  if (/kona_player_info/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ players: [
    { player: { id: 1, fullName: "Bijan Robinson", defaultPositionId: 2, proTeamId: 1, draftRanksByRankType: { PPR: { rank: 1 } },
      stats: [{ seasonId: 2026, statSourceId: 0, statSplitTypeId: 0, scoringPeriodId: 0, appliedTotal: 312.44, appliedAverage: 18.38, stats: { "210": 17 } }, { seasonId: 2026, statSourceId: 1, statSplitTypeId: 0, appliedTotal: 999 }] } },
    { player: { id: 2, fullName: "Ja'Marr Chase", defaultPositionId: 3, proTeamId: 4, draftRanksByRankType: { PPR: { rank: 2 } } } },
    { player: { id: 3, fullName: "Some Kicker", defaultPositionId: 5, proTeamId: 4, draftRanksByRankType: { PPR: { rank: 3 } } } }] }) };
  if (/proTeamSchedules/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ settings: { proTeams: [{ id: 2, proGamesByScoringPeriod: { 12: [{ homeProTeamId: 2, awayProTeamId: 21, date: 1 }] } }] } }) };
  const lid = /leagues\/(\d+)/.exec(url)[1];
  const pl = (name, pos, team, slot, pts) => ({ lineupSlotId: slot, acquisitionType: "DRAFT", playerPoolEntry: { appliedStatTotal: pts, player: { fullName: name, defaultPositionId: pos, proTeamId: team,
    stats: [{ scoringPeriodId: 12, statSourceId: 0, appliedTotal: pts, stats: { 53: 5, 58: 7, 42: 80 } }, { scoringPeriodId: 0, statSourceId: 0, appliedTotal: pts * 10, appliedAverage: pts }] } } });
  const roster = { entries: [pl("Josh Allen", 1, 2, 0, 24.5), pl("Bench Guy", 3, 21, 20, 3)] };
  const roster2 = { entries: [pl("Omarion Hampton", 2, 24, 2, 12), pl("Chris Olave", 3, 18, 4, 9)] };
  if (lid === "19583" && /mMatchupScore|mRoster/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({
    scoringPeriodId: 12, status: { currentMatchupPeriod: 12 }, settings: { scheduleSettings: { matchupPeriodCount: 14 } },
    teams: [{ id: 1, name: "Bad Attitude Gang", record: { overall: { wins: 9, losses: 3 } }, roster }, { id: 2, name: "Reilly's RaMPaGe", record: { overall: { wins: 8, losses: 4 } }, roster: roster2 }],
    schedule: [{ matchupPeriodId: 12, winner: "UNDECIDED", home: { teamId: 1, totalPoints: 24.5, rosterForCurrentScoringPeriod: roster }, away: { teamId: 2, totalPoints: 20, rosterForCurrentScoringPeriod: roster } },
               { matchupPeriodId: 11, home: { teamId: 1 }, away: { teamId: 2 } }] }) };
  const body = lid === "19583"
    ? { scoringPeriodId: 13, status: { currentMatchupPeriod: 12 }, settings: { name: "SPL", scheduleSettings: { divisions: [{ id: 0, name: "East Coast" }] } },
        teams: [{ id: 1, name: "Bad Attitude Gang", divisionId: 0, playoffSeed: 1, record: { overall: { wins: 9, losses: 3, pointsFor: 1500.44 } } },
                { id: 2, name: "Reeling RaMPaGe", divisionId: 0, playoffSeed: 2, record: { overall: { wins: 8, losses: 4, pointsFor: 1400 } } }] }
    : { settings: { name: "Testing MAFFL HQ" }, teams: [{ id: 1 }, { id: 2 }] };
  return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body) };
};

// 1 · no cookies → setup message, still answers
let e = makeEnv({}, espnOk);
let h = e.get({ action: "health" });
ok(h.ok && h.version && h.espnRead.ok === false && h.espnRead.setup === true, "health without cookies reports SETUP");
ok(h.healthy === false, "not healthy without ESPN");

// 2 · cookies → both leagues read
e = makeEnv({ ESPN_S2: "abc", SWID: "XYZ" }, espnOk);
h = e.get({ action: "health", fresh: "1" });
ok(h.espnRead.ok && h.espnRead.teams === 2 && h.espnRead.name === "SPL", "reads SPL 19583");
ok(h.espnTest.ok && h.espnTest.name === "Testing MAFFL HQ", "reads test league");
ok(h.healthy === true, "healthy with Sheet + ESPN");
ok(h.espnWrites === false, "ESPN writes off");

// 3 · standings
const sg = e.get({ action: "standings" });
ok(!sg.ok && sg.auth && Array.isArray(sg.teams) && sg.teams.length === 0, "standings: no public GET (12/16, signed-in only)");

// 4 · setup check seeds owners + bootstraps Mike's passphrase (shown once)
e.M.menuCheck();
ok(e.sheets.Owners && e.sheets.Owners.rows.length === 13, "12 owners seeded");
const phrase = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[0]) || [])[1];
ok(!!phrase, "Mike's passphrase shown in the setup alert");
e.M.menuCheck(); const phrase2 = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[1]) || [])[1];
ok(e.sheets.Owners.rows.length === 13 && phrase2, "second check before Mike signs in: no dupes, fresh passphrase");
ok(!e.post({ action: "login", pin: phrase }).ok, "the missed passphrase no longer works");
ok(!JSON.stringify(e.sheets.Owners.rows).includes(phrase2), "passphrase never stored in plain text");

// 5 · sign-in
let r = e.post({ action: "login", pin: "wrong-wrong-111" });
ok(!r.ok, "wrong passphrase refused");
r = e.post({ action: "login", pin: phrase2.toLowerCase().replace(/-/g, " ") });
ok(r.ok && r.me.owner === "murello" && /ops/.test(r.me.role), "Mike signs in (case/dashes ignored)");
const mike = r.token;
const s = e.post({ action: "standings", token: mike });
ok(s.ok && s.teams.length === 2 && s.teams[0].div === "East Coast" && s.teams[0].pf === 1500.4, "standings shape");
ok(e.post({ action: "standings" }).auth, "standings POST without a sign-in → refused");
e.M.menuCheck(); ok(!/passphrase/.test(e.alerts[2]), "after Mike signs in, setup check leaves his passphrase alone");
ok(e.post({ action: "me", token: "murello.bogus" }).auth === true, "bad token refused");
ok(e.post({ action: "answers", items: [{ qid: "x", choice: "y" }] }).auth === true, "answers need sign-in");

// 6 · Mike issues Joe a passphrase from the desk; Joe signs in
r = e.post({ action: "issue", token: mike, owner: "reilly" });
ok(r.ok && /^[A-Z]+-[A-Z]+-\d{3}$/.test(r.phrase), "issue Joe's passphrase");
const joePhrase = r.phrase;
r = e.post({ action: "login", pin: joePhrase });
ok(r.ok && r.me.name === "Joe" && r.me.role === "commish", "Joe signs in as commish");
const joe = r.token;
r = e.post({ action: "answers", token: joe, items: [{ qid: "pick_years", question: "How many?", choice: "2 seasons", note: "=SUM(A1)" }, { qid: "bad id!", choice: "x" }] });
ok(r.ok && r.saved === 1 && r.myAnswers.pick_years.choice === "2 seasons", "Joe's answers saved under his name");
ok(e.sheets.Answers.rows[1][1] === "reilly" && e.sheets.Answers.rows[1][5] === "'=SUM(A1)", "who from token + formula guard");
ok(e.mails.some(m => /Joe answered 1 question/.test(m.s)), "emails ops on answers");
r = e.post({ action: "me", token: joe });
ok(r.ok && r.myAnswers.pick_years, "Joe sees his earlier answers");

// 7 · re-issue signs the old phone out
const amit = (() => { e.post({ action: "issue", token: mike, owner: "patel" }); return null; })();
r = e.post({ action: "login", pin: "x" }); // noise
const plain = e.post({ action: "issue", token: joe, owner: "reilly" });
ok(plain.ok && e.post({ action: "me", token: joe }).auth === true, "new passphrase signs old phones out");

const joeP = e.post({ action: "issue", token: mike, owner: "reilly" }).phrase; const joeTok = e.post({ action: "login", pin: joeP }).token; const joe2 = () => joeTok;
// 8 · roles
const p2 = e.post({ action: "issue", token: mike, owner: "glen" }).phrase;
const glen = e.post({ action: "login", pin: p2 }).token;
ok(e.post({ action: "desk", token: glen }).ok === false, "regular owner can't open the desk");
ok(e.post({ action: "issue", token: glen, owner: "reilly" }).ok === false, "regular owner can't issue passphrases");
r = e.post({ action: "desk", token: mike });
ok(r.ok && r.owners.length === 12 && r.answers.length === 1 && r.owners.filter(o => o.hasPass).length === 4, "desk shows owners + answers");
ok(!JSON.stringify(r).includes("pin_hash") && !JSON.stringify(r).includes("salt"), "desk never leaks hashes");

// 9 · feedback
r = e.post({ action: "feedback", token: glen, mood: "👍 Good", note: "nice" });
ok(r.ok && e.sheets.Feedback.rows[1][1] === "glen", "feedback saved under the signed-in owner");
ok(e.post({ action: "nope", token: mike }).ok === false, "unknown action refused");
h = e.get({ action: "health", fresh: "1" });
ok(h.owners === 12 && h.signedUp === 4, "health counts owners with passphrases");

// 10 · Match + Team from ESPN (signed in)
r = e.post({ action: "week", token: glen });
ok(r.ok && r.week === 12 && r.games.length === 1 && r.games[0].home.owner === "murello" && r.games[0].away.owner === "reilly", "week: one game, owners matched by team name");
ok(r.games[0].home.players[0].n === "Josh Allen" && r.games[0].home.players[0].opp === "vs PHI" && r.games[0].home.players[1].slot === "BE", "week: lineup order, opponent, bench");
ok(e.post({ action: "week" }).auth === true, "week needs sign-in");
r = e.post({ action: "rosters", token: glen });
ok(r.ok && r.teams.length === 2 && r.teams[0].players[0].sp === 245 && r.teams[0].players[0].avg === 24.5 && r.teams[1].owner === "reilly", "rosters: season points + owners");

// 11 · chat
r = e.post({ action: "chatsend", token: glen, room: "league", text: "=1+1 trash talk" });
ok(r.ok && e.sheets.Chat.rows[1][4] === "'=1+1 trash talk", "league message saved, formula-guarded");
ok(!e.post({ action: "chatsend", token: glen, room: "dm:murello,reilly", text: "hi" }).ok, "can't post in someone else's DM");
ok(!e.post({ action: "chatsend", token: glen, room: "dm:reilly,glen", text: "hi" }).ok, "DM room ids must be sorted");
ok(e.post({ action: "chatsend", token: glen, room: "dm:glen,reilly", text: "trade?" }).ok, "DM to Joe");
r = e.post({ action: "chat", token: joe2(), room: "dm:glen,reilly" });
ok(r.ok && r.msgs.length === 1 && r.msgs[0].who === "glen" && r.rooms.length === 2, "Joe reads the DM + sees both rooms");
r = e.post({ action: "chat", token: mike, room: "dm:glen,reilly" });
ok(!r.ok, "Mike can't read Glen and Joe's DM");
r = e.post({ action: "chat", token: mike });
ok(r.ok && r.rooms.length === 1 && r.rooms[0].room === "league", "Mike sees only the league room");
const mid = e.sheets.Chat.rows[1][0];
ok(!e.post({ action: "chatdel", token: e.post({ action: "login", pin: (e.post({ action: "issue", token: mike, owner: "smith" })).phrase }).token, id: mid }).ok, "can't delete someone else's message");
ok(e.post({ action: "chatdel", token: mike, id: mid }).ok, "commish deletes a league message");
ok(e.post({ action: "chat", token: glen, room: "league" }).msgs[0].del === true, "deleted shows as deleted");

// 12 · trade center: offer → accept → approve (no self-approval), picks move, chat cards
let t = e.post({ action: "trades", token: mike });
ok(t.ok && t.mode === "test" && t.rules.pickYearsFrom === "commish" && t.seasons.join() === "2027,2028" && t.picks.length === 2 * 12 * 17 && t.picks.every(p => p.owner === p.original), "pick seasons follow Joe's answer (2 seasons): 2027 + 2028 seeded");
ok(t.rules.contracts === "travels" && t.rules.contractsFrom === "default", "contracts travel by default");
r = e.post({ action: "offer", token: mike, to: "reilly", give: { players: [{ n: "Josh Allen" }], picks: ["2027-R1-murello"] }, get: { players: [{ n: "Chris Olave" }] }, note: "let's deal" });
ok(r.ok && r.offer.status === "PROPOSED", "Mike offers Allen + his 2027 1st for Olave");
const tid = r.offer.id;
ok(e.post({ action: "offer", token: mike, to: "reilly", give: { players: [{ n: "Chris Olave" }] }, get: { picks: ["2027-R2-reilly"] } }).error.includes("isn't on Mike"), "can't give a player you don't have");
ok(e.post({ action: "offer", token: mike, to: "reilly", give: { picks: ["2027-R1-glen"] }, get: { picks: ["2027-R2-reilly"] } }).error.includes("doesn't own"), "can't give a pick you don't own");
ok(e.post({ action: "offer", token: mike, to: "reilly", give: { picks: [] }, get: { picks: ["2027-R2-reilly"] } }).ok === false, "both sides need something");
ok(e.post({ action: "offer", token: mike, to: "reilly", give: { players: [{ n: "Josh Allen" }], picks: ["2027-R1-murello"] }, get: { players: [{ n: "Chris Olave" }] } }).dup === true, "double-tap returns the same offer");
ok(e.post({ action: "respond", token: glen, id: tid, decision: "accept" }).ok === false, "only Joe can answer");
ok(e.sheets.Chat.rows.some(r => r[3] === "hq" && r[2] === "dm:murello,reilly" && r[6] === tid), "offer card posted in the DM");
r = e.post({ action: "respond", token: joeTok, id: tid, decision: "accept" });
ok(r.ok && r.offer.status === "ACCEPTED", "Joe accepts");
ok(e.mails.some(m => /trade in review/.test(m.s)), "ops emailed: trade in review");
ok(e.post({ action: "tradeact", token: glen, id: tid, decision: "approve" }).error === "Commish only", "owners can't approve");
ok(e.post({ action: "tradeact", token: glen, id: tid, decision: "approve" }).error === "Commish only", "owners can't approve");
r = e.post({ action: "desk", token: joeTok }); ok(r.ok && r.review.length === 1, "trade shows on the commish desk");
ok(r.review[0].lock === "" && e.post({ action: "desk", token: mike }).review[0].lock === "", "Mike↔Joe trade: both may act (no neutral commish)");
// Joe is in it too: neither commish can approve their own → make Glen a commish? No: Mike vs Joe trades need a third. Use a Glen↔Joe trade for approval.
const g = e.post({ action: "offer", token: glen, to: "reilly", give: { picks: ["2027-R3-glen"] }, get: { picks: ["2027-R2-reilly"] } });
ok(g.ok, "Glen offers a pick swap to Joe");
e.post({ action: "respond", token: joeTok, id: g.offer.id, decision: "accept" });
ok(e.post({ action: "tradeact", token: joeTok, id: g.offer.id, decision: "approve" }).error.includes("You're in this trade"), "Joe can't approve his own trade with Glen");
ok(e.post({ action: "tradeact", token: mike, id: g.offer.id, decision: "negate" }).error.includes("reason"), "negate needs a reason");
r = e.post({ action: "tradeact", token: mike, id: g.offer.id, decision: "approve" });
ok(r.ok, "Mike approves Glen↔Joe");
t = e.post({ action: "trades", token: glen });
ok(t.picks.find(p => p.pid === "2027-R2-reilly").owner === "glen" && t.picks.find(p => p.pid === "2027-R3-glen").owner === "reilly", "picks moved on approval");
ok(t.offers.find(o => o.id === g.offer.id).espn === "none", "pick-only trade: nothing for ESPN");
ok(e.sheets.Chat.rows.some(r => r[2] === "league" && /Trade done \(/.test(r[4])), "league chat announces it");
r = e.post({ action: "tradeact", token: joeTok, id: tid, decision: "approve" });
ok(r.ok && e.sheets.Chat.rows.some(x => /commish-to-commish trade, approved by Joe/.test(x[4])), "Mike↔Joe trade: approvable, flagged to the league");
// counter
// 🏷️ trade block
r = e.post({ action: "blockset", token: mike, player: "Josh Allen", on: true, note: "=need a WR" });
ok(r.ok && r.block.length === 1 && r.block[0].owner === "murello" && !/^=/.test(r.block[0].note), "block: list a player, note formula-guarded");
ok(e.post({ action: "blockset", token: mike, player: "Chris Olave", on: true }).error.includes("isn't on your"), "block: only your own players");
ok(e.post({ action: "blockset", token: mike, player: "Josh Allen", on: true, note: "WR2" }).block.length === 1, "block: re-listing updates the row");
ok(e.post({ action: "trades", token: glen }).block[0].n === "Josh Allen", "block: the league sees it on trades");
ok(e.post({ action: "blockset", token: mike, player: "Josh Allen", on: false }).block.length === 0, "block: take him off");
const c1 = e.post({ action: "offer", token: glen, to: "reilly", give: { picks: ["2027-R4-glen"] }, get: { players: [{ n: "Omarion Hampton" }] } });
const c2 = e.post({ action: "offer", token: joeTok, to: "glen", counterOf: c1.offer.id, give: { players: [{ n: "Chris Olave" }] }, get: { picks: ["2027-R4-glen", "2027-R5-glen"] } });
ok(c2.ok && e.post({ action: "trades", token: glen }).offers.find(o => o.id === c1.offer.id).reason === "Countered", "counter declines the original");
ok(e.post({ action: "respond", token: glen, id: c2.offer.id, decision: "withdraw" }).ok === false, "only the sender withdraws");
ok(e.post({ action: "respond", token: joeTok, id: c2.offer.id, decision: "withdraw" }).ok, "Joe withdraws his counter");
// WS1 · Joe's view: Mike is read-only on trades Joe isn't in, until they've waited BACKUP_WAIT_H on Joe
const sm = e.post({ action: "login", pin: e.post({ action: "issue", token: mike, owner: "smith" }).phrase }).token;
const b1 = e.post({ action: "offer", token: glen, to: "smith", give: { picks: ["2027-R6-glen"] }, get: { picks: ["2027-R6-smith"] } });
e.post({ action: "respond", token: sm, id: b1.offer.id, decision: "accept" });
ok(/backup after 48 h/.test(e.post({ action: "tradeact", token: mike, id: b1.offer.id, decision: "approve" }).error), "Mike can't approve Glen↔Smith yet: Joe's call");
r = e.post({ action: "desk", token: mike }); ok(/Joe's call/.test(r.review.find(o => o.id === b1.offer.id).lock) && r.backupWaitH === 48, "desk tells Mike why it's locked");
ok(e.post({ action: "desk", token: joeTok }).review.find(o => o.id === b1.offer.id).lock === "", "Joe can act on it");
ok(/Joe's call/.test(e.post({ action: "trades", token: mike }).offers.find(o => o.id === b1.offer.id).lock), "trades feed carries the lock (reel card count)");
const oc = e.sheets.Offers.rows[0].indexOf("updated_ts"), orow = e.sheets.Offers.rows.find(x => x[0] === b1.offer.id); orow[oc] = new Date(Date.now() - 49 * 36e5); e.bust();
ok(e.post({ action: "tradeact", token: mike, id: b1.offer.id, decision: "approve" }).ok, "after 48 h Mike steps in as backup");
// 12b · ⏳ trade review + 🚫 owner vetoes + 📏 drops + 🗳️ league votes (Mike 11/28)
{ const tok = id => e.post({ action: "login", pin: e.post({ action: "issue", token: mike, owner: id }).phrase }).token;
  const six = ["farrington", "chappie", "hoosier", "patel", "salerno", "moyer"].map(tok);
  const chatHas = re => e.sheets.Chat.rows.some(r => r[2] === "league" && re.test(r[4]));
  ok(/to drop/.test(e.post({ action: "offer", token: mike, to: "reilly", give: { players: [{ n: "Bench Guy" }] }, get: { picks: ["2027-R13-reilly"] }, drops: [{ n: "Nobody" }] }).error), "a drop has to be on your roster");
  ok(/can't be a drop/.test(e.post({ action: "offer", token: mike, to: "reilly", give: { players: [{ n: "Bench Guy" }] }, get: { picks: ["2027-R13-reilly"] }, drops: [{ n: "Bench Guy" }] }).error), "a player in the trade can't also be the drop");
  const v = e.post({ action: "offer", token: mike, to: "reilly", give: { picks: ["2027-R12-murello"] }, get: { picks: ["2027-R12-reilly"] } });
  e.post({ action: "respond", token: joeTok, id: v.offer.id, decision: "accept" });
  let tv = e.post({ action: "trades", token: glen }).offers.find(o => o.id === v.offer.id);
  ok(tv.status === "ACCEPTED" && tv.reviewEnds && tv.vetoes.length === 0 && tv.vetoNeed === 6, "accepted = on the trade wire with a review end");
  ok(Math.abs(new Date(tv.reviewEnds) - Date.now() - 24 * 36e5) < 6e4, "in season the review runs 24 h");
  ok(chatHas(/Trade in review/), "league chat: trade in review");
  ok(e.post({ action: "tradeveto", token: mike, id: v.offer.id, on: true }).error === "You're in this trade.", "traders can't veto");
  ok(e.post({ action: "tradeveto", token: glen, id: v.offer.id, on: true }).vetoes.length === 1 && chatHas(/Veto vote on the Mike ⇄ Joe trade: Glen/), "first veto opens the vote in league chat");
  ok(e.post({ action: "me", token: joeTok }).review === 1, "veto vote on a Mike ⇄ Joe trade counts for Joe (no neutral commish)");
  ok(e.post({ action: "tradeveto", token: glen, id: v.offer.id, on: false }).vetoes.length === 0, "a veto can be taken back");
  six.slice(0, 5).forEach(t => e.post({ action: "tradeveto", token: t, id: v.offer.id, on: true }));
  ok(e.post({ action: "trades", token: glen }).offers.find(o => o.id === v.offer.id).status === "ACCEPTED", "5 vetoes: still alive");
  ok(e.post({ action: "tradeveto", token: six[5], id: v.offer.id, on: true }).status === "VETOED" && chatHas(/vetoed by the league \(6 vetoes\)/), "6th veto kills it");
  ok(e.post({ action: "trades", token: mike }).picks.find(p => p.pid === "2027-R12-murello").owner === "murello", "vetoed: nothing moves");
  const v2 = e.post({ action: "offer", token: glen, to: "smith", give: { picks: ["2027-R13-glen"] }, get: { picks: ["2027-R13-smith"] } });
  e.post({ action: "respond", token: sm, id: v2.offer.id, decision: "accept" });
  e.post({ action: "tradeveto", token: six[0], id: v2.offer.id, on: true });
  ok(e.post({ action: "me", token: joeTok }).review === 1, "a veto vote Joe can rule on counts on his Desk button");
  const H = e.sheets.Offers.rows[0], row = e.sheets.Offers.rows.find(x => x[0] === v2.offer.id); row[H.indexOf("review_ends")] = new Date(Date.now() - 6e4); e.bust();
  const t2 = e.post({ action: "trades", token: glen });
  ok(t2.offers.find(o => o.id === v2.offer.id).status === "APPROVED" && t2.picks.find(p => p.pid === "2027-R13-glen").owner === "smith", "review over, 1 veto: it goes through by itself");
  ok(chatHas(/Trade done: Glen gets/), "league chat: trade done");
  ok(e.post({ action: "tradeveto", token: six[1], id: v2.offer.id, on: true }).ok === false, "no vetoes after it's done");
  // 🗳️ league votes
  ok(e.post({ action: "voteopen", token: glen, title: "Bring back the Shoot Out" }).error === "Commish only", "owners can't open a vote");
  const mv = e.post({ action: "voteopen", token: joeTok, kind: "rule", days: 3, title: "Bring back the Shoot Out in 2027", detail: "Week 14, $20 buy-in." });
  ok(mv.ok && chatHas(/League vote: “Bring back the Shoot Out in 2027”.*7 Yes/), "Joe opens a rule vote: league chat");
  ok(e.post({ action: "mvote", token: glen, id: mv.id, choice: "Maybe" }).ok === false, "only Yes / No / Abstain");
  ok(e.post({ action: "mvote", token: glen, id: mv.id, choice: "Yes" }).matter.mine === "Yes", "Glen votes Yes");
  let mm = e.post({ action: "mvote", token: glen, id: mv.id, choice: "No" }).matter;
  ok(mm.tally.No === 1 && mm.tally.Yes === 0 && mm.who === null, "a vote can change until it closes; names hidden from owners while open");
  ok(e.post({ action: "votes", token: joeTok }).open[0].who.glen === "No", "the commish sees who voted what");
  six.forEach(t => e.post({ action: "mvote", token: t, id: mv.id, choice: "Yes" }));
  const idea = e.post({ action: "ruleidea", token: sm, title: "Raise FAAB to $300", detail: "More bidding fun." });
  ok(idea.ok && chatHas(/Rule idea from Matt: “Raise FAAB to \$300”/), "💡 an owner's rule idea goes to league chat");
  ok(e.post({ action: "me", token: joeTok }).review === 1, "…and onto Joe's Desk number");
  ok(e.post({ action: "voteopen", token: joeTok, id: idea.id, decline: true }).ok === false, "declining an idea needs a reason");
  ok(e.post({ action: "voteopen", token: joeTok, id: idea.id, kind: "rule", days: 7 }).ok && e.post({ action: "votes", token: sm }).open.length === 2, "Joe puts the idea to a vote");
  const MH = e.sheets.Matters.rows[0], mrow = e.sheets.Matters.rows.find(x => x[0] === mv.id); mrow[MH.indexOf("closes")] = new Date(Date.now() - 6e4); e.bust();
  const vs = e.post({ action: "votes", token: glen }), closed = vs.past.find(m => m.id === mv.id);
  ok(closed && closed.status === "closed" && /^Passed: 6 Yes/.test(closed.result) === false && /^Failed: 6 Yes \(7 needed\)/.test(closed.result) && closed.who.glen === "No", "closed: 6 Yes isn't 7, names show");
  ok(chatHas(/Vote closed: “Bring back the Shoot Out in 2027” · Failed/), "league chat: result");
  ok(e.post({ action: "mvote", token: glen, id: mv.id, choice: "Yes" }).ok === false, "no votes after it closes");
  ok(e.post({ action: "votepractice", token: joeTok }).ok === false && e.post({ action: "votepractice", token: mike }).ok && e.post({ action: "votepractice", token: mike }).ok === false, "ops opens the practice vote once");
  ok(e.get({ action: "ledger" }).votes.length === 1 && e.get({ action: "ledger" }).votes[0].yes === 6, "closed votes go to the ledger robot (practice stays out)");
}

// 12c · 📋 Q&A with Joe: questions live in the Sheet, Mike asks / parks / closes / re-asks from the Ops desk (Mike 11/28)
{ ok(e.post({ action: "qa", token: glen }).error === "Commish only", "owners don't see the Q&A");
  let q = e.post({ action: "qa", token: mike });
  ok(q.ok && q.questions.length === 22 && q.questions.filter(x => x.status === "open").length === 4 && q.questions[0].qid === "trade_process", "first read seeds the shipped questions (4 open, trade_process first)");
  ok(e.post({ action: "qa", token: mike }).questions.length === 22, "seeded once");
  ok(e.post({ action: "me", token: joeTok }).questions.map(x => x.qid).join() === "trade_process,history_gaps,espn_writes,rules_rewrite", "Joe's open questions ride on me, in order");
  ok(e.post({ action: "me", token: glen }).questions.length === 0, "owners get none");
  ok(e.post({ action: "qsave", token: joeTok, q: "Is the deadline Week 11?" }).error === "Ops only", "only ops asks");
  const nq = e.post({ action: "qsave", token: mike, q: "Is the trade deadline still Week 11?", why: "ESPN says Nov 25.", choices: "Yes, No, It moved" });
  ok(nq.ok && e.post({ action: "me", token: joeTok }).questions.find(x => x.qid === nq.qid).choices.length === 3, "Mike asks a new one: Joe sees it with its choices");
  e.post({ action: "answers", token: joeTok, items: [{ qid: nq.qid, question: "Is the trade deadline still Week 11?", choice: "It moved", note: "Week 12 now" }] });
  q = e.post({ action: "qa", token: mike }); ok(q.answers.some(a => a.qid === nq.qid && a.who === "reilly" && a.role === "commish" && a.note === "Week 12 now"), "Mike sees Joe's answer");
  const a1 = q.questions.find(x => x.qid === nq.qid).asked;
  ok(e.post({ action: "qset", token: mike, qid: nq.qid, op: "again" }).ok && e.post({ action: "qa", token: mike }).questions.find(x => x.qid === nq.qid).asked >= a1, "ask again moves asked");
  ok(e.post({ action: "qset", token: mike, qid: nq.qid, op: "close", note: "Fixed in the calendar" }).ok && !e.post({ action: "me", token: joeTok }).questions.some(x => x.qid === nq.qid), "closed: off Joe's list");
  ok(e.post({ action: "qset", token: mike, qid: "first_wish", op: "open" }).ok && e.post({ action: "qset", token: mike, qid: "first_wish", op: "top" }).ok && e.post({ action: "me", token: joeTok }).questions[0].qid === "first_wish", "a parked one comes back, to the top");
  ok(e.post({ action: "qset", token: mike, qid: "first_wish", op: "park" }).ok && e.post({ action: "me", token: joeTok }).questions.length === 4, "parked again");
  ok(e.post({ action: "qsave", token: mike, q: "Later: playoff money?", status: "parked" }).ok && e.post({ action: "me", token: joeTok }).questions.length === 4, "save for later: Joe doesn't see it yet");
}

// wipe
ok(e.post({ action: "wipetrades", token: joeTok }).ok === false, "only ops wipes");
ok(e.post({ action: "wipetrades", token: mike }).ok && e.post({ action: "trades", token: mike }).offers.length === 0, "ops wipes test trades + reseeds picks");

// 13 · settings + contacts + opt-in emails
r = e.post({ action: "settings", token: glen });
ok(r.ok && r.handle === "Glen" && r.notify.announce === true && r.notify.received === false, "settings defaults: handle = short name, announcements on");
ok(e.post({ action: "savesettings", token: glen, email: "not-an-email", notify: {} }).ok === false, "bad email refused");
ok(e.post({ action: "savesettings", token: glen, handle: "Mike", email: "", notify: {} }).error.includes("taken"), "handles are unique");
r = e.post({ action: "savesettings", token: glen, handle: "Muffins", email: "glen@example.com, karina@example.com", phone: "(412) 555-0123", notify: { received: true, chat: true } });
ok(r.ok && r.handle === "Muffins" && r.email === "glen@example.com, karina@example.com" && r.phone === "4125550123" && r.notify.received && !r.notify.announce, "settings saved (2 emails, phone digits)");
ok(e.post({ action: "contacts" }).auth === true, "contacts need sign-in");
r = e.post({ action: "contacts", token: mike });
ok(r.ok && r.owners.find(o => o.owner === "glen").phone === "4125550123", "signed-in owners see contacts");
let before = e.mails.length;
e.post({ action: "offer", token: mike, to: "glen", give: { picks: ["2027-R9-murello"] }, get: { picks: ["2027-R9-glen"] } });
ok(e.mails.length === before + 1 && /Trade offer from Mike/.test(e.mails[e.mails.length - 1].s) && /glen@example.com/.test(e.mails[e.mails.length - 1].to), "Glen emailed: offer received");
before = e.mails.length;
e.post({ action: "chatsend", token: mike, room: "dm:glen,murello", text: "check your offers" });
e.post({ action: "chatsend", token: mike, room: "dm:glen,murello", text: "again" });
ok(e.mails.length === before + 1, "DM email once per 30 min");
before = e.mails.length;
e.post({ action: "chatsend", token: joeTok, room: "league", text: "hey @Muffins look" });
ok(e.mails.length === before + 1 && /Joe mentioned you/.test(e.mails[e.mails.length - 1].s), "@Muffins in league chat emails Glen");
// division rooms + @ Mentions (v0.18): Glen (North) sees the North room, Joe (East Coast) can't post there; the tag lands in Glen's mentions
ok(e.post({ action: "chat", token: glen }).div.room === "div:north", "Glen's division room is North");
ok(!e.post({ action: "chatsend", token: joeTok, room: "div:north", text: "hi" }).ok, "Joe can't post in the North room");
ok(e.post({ action: "chatsend", token: glen, room: "div:north", text: "North rules" }).ok, "Glen posts in his division room");
r = e.post({ action: "chat", token: glen });
ok(r.handles.glen === "Muffins" && r.mentions.some(m => m.who === "reilly" && m.room === "league"), "chat returns handles + Glen's @ mentions");
ok(!e.post({ action: "chat", token: joeTok }).mentions.some(m => /Muffins/.test(m.text)), "Joe's mentions don't include Glen's tag");

// 14 · ledger feed for the robot
let L = e.get({ action: "ledger" });
ok(L.ok && L.mode === "test" && L.picks.length === 2 * 12 * 17 && Array.isArray(L.trades), "ledger feed: picks + approved trades + rules");
ok(!JSON.stringify(L).includes("let's deal") && !JSON.stringify(L).includes("@example.com"), "ledger feed carries no notes or contacts");
// Joe answers "Contract resets" → rule flips
e.post({ action: "answers", token: joeTok, items: [{ qid: "keeper_travels", question: "q", choice: "Contract resets" }] });
ok(e.get({ action: "ledger" }).rules.contracts === "resets", "contract rule follows Joe's answer");

// 15 · 🗓️ off-season drafts (WS3): Divisional Draft + Slot Draft
const pete = e.post({ action: "login", pin: e.post({ action: "issue", token: mike, owner: "sikora" }).phrase }).token;
const hoos = e.post({ action: "login", pin: e.post({ action: "issue", token: mike, owner: "hoosier" }).phrase }).token;
const owen = e.post({ action: "login", pin: e.post({ action: "issue", token: mike, owner: "salerno" }).phrase }).token;
ok(e.post({ action: "draftopen", token: glen, kind: "div", order: ["murello", "salerno", "chappie", "hoosier"] }).error === "Commish only", "owners can't open a draft");
ok(/4 different owners/.test(e.post({ action: "draftopen", token: joeTok, kind: "div", order: ["murello", "murello", "chappie", "hoosier"] }).error), "div order needs 4 different owners");
r = e.post({ action: "draftopen", token: joeTok, kind: "div", mode: "test", season: 2027, order: ["murello", "salerno", "chappie", "hoosier"] });
ok(r.ok, "Joe opens a rehearsal Divisional Draft (2025's order)");
const dv = r.id;
ok(e.post({ action: "draftopen", token: joeTok, kind: "div", mode: "test", season: 2027, order: ["murello", "salerno", "chappie", "hoosier"] }).ok === false, "one open rehearsal per draft");
let D = e.post({ action: "drafts", token: glen }).drafts.find(x => x.id === dv);
ok(D && D.clock === "murello" && D.turns.join() === "murello,salerno,chappie,hoosier,hoosier,chappie,salerno,murello", "snake: the team who goes 4th also goes 5th");
ok(e.sheets.Chat.rows.some(x => x[6] === dv && /Rehearsal: The 2027 Divisional Draft is open/.test(x[4])), "league chat announces the draft");
ok(/Mike is on the clock/.test(e.post({ action: "draftpick", token: owen, id: dv, choice: { pick: "reilly", into: "salerno" } }).error), "can't pick out of turn");
ok(/already in/.test(e.post({ action: "draftpick", token: mike, id: dv, choice: { pick: "salerno", into: "murello" } }).error), "founders are already placed");
r = e.post({ action: "draftpick", token: mike, id: dv, n: 1, choice: { pick: "reilly", into: "murello" } });
ok(r.ok && r.draft.divs.murello.join() === "murello,reilly" && r.draft.clock === "salerno", "Mike takes Joe into his division");
ok(e.post({ action: "draftpick", token: mike, id: dv, n: 1, choice: { pick: "glen", into: "murello" } }).stale === true, "double tap: stale pick refused");
r = e.post({ action: "draftpick", token: owen, id: dv, choice: { pick: "glen", into: "chappie" } });
ok(r.ok && r.draft.assigned.chappie === 1, "Owen assigns Glen to Drew's division");
r = e.post({ action: "draftpick", token: joeTok, id: dv, choice: { pick: "farrington", into: "murello" } });
ok(r.ok && r.draft.divs.murello.length === 3 && e.sheets.Chat.rows.some(x => /Drew assigns Al to Mike's division \(entered by Joe\)/.test(x[4])), "commish enters Drew's pick (Drew isn't signed up yet)");
ok(/one each/.test(e.post({ action: "draftpick", token: hoos, id: dv, choice: { pick: "patel", into: "chappie" } }).error), "only one owner assigned into a division");
ok(/full/.test(e.post({ action: "draftpick", token: hoos, id: dv, choice: { pick: "patel", into: "murello" } }).error), "full division refused");
r = e.post({ action: "draftpick", token: hoos, id: dv, choice: { pick: "patel", into: "hoosier" } }); ok(r.ok && r.draft.clock === "hoosier", "Hoos #4, and goes again (4th also goes 5th)");
r = e.post({ action: "draftpick", token: hoos, id: dv, choice: { pick: "moyer", into: "hoosier" } }); ok(r.ok && r.draft.clock === "chappie", "Hoos #5");
ok(e.post({ action: "draftundo", token: glen, id: dv }).error === "Commish only", "owners can't undo");
ok(e.post({ action: "draftundo", token: joeTok, id: dv }).ok && e.post({ action: "drafts", token: glen }).drafts.find(x => x.id === dv).clock === "hoosier", "commish undoes the last pick");
e.post({ action: "draftpick", token: hoos, id: dv, choice: { pick: "moyer", into: "hoosier" } });
r = e.post({ action: "draftpick", token: joeTok, id: dv, choice: { pick: "smith", into: "chappie" } }); ok(r.ok, "Drew #6");
r = e.post({ action: "draftpick", token: owen, id: dv, choice: { pick: "bucher", into: "salerno" } }); ok(r.ok && r.draft.clock === "murello", "Owen #7");
ok(/full/.test(e.post({ action: "draftpick", token: mike, id: dv, choice: { pick: "sikora", into: "murello" } }).error), "Mike's division is full: he must assign");
r = e.post({ action: "draftpick", token: mike, id: dv, choice: { pick: "sikora", into: "salerno" } });
ok(r.ok && r.draft.status === "done" && r.draft.clock === null && Object.values(r.draft.divs).every(x => x.length === 3), "last pick fills the last slot: 4 divisions of 3");
ok(e.sheets.Chat.rows.some(x => /2027 Divisional Draft is done/.test(x[4])), "done posted");
// slot draft
const order12 = ["murello", "salerno", "moyer", "glen", "patel", "reilly", "chappie", "hoosier", "farrington", "bucher", "smith", "sikora"];
ok(/12 different/.test(e.post({ action: "draftopen", token: mike, kind: "slot", order: order12.slice(0, 11) }).error), "slot order needs all 12");
r = e.post({ action: "draftopen", token: mike, kind: "slot", mode: "test", order: order12 }); ok(r.ok, "Mike opens a rehearsal Slot Draft");
const sd = r.id;
ok(e.post({ action: "draftpick", token: mike, id: sd, choice: { slot: 13 } }).ok === false, "slots are 1–12");
ok(e.post({ action: "draftpick", token: mike, id: sd, choice: { slot: 1 } }).ok, "Mike takes slot 1");
ok(/taken/.test(e.post({ action: "draftpick", token: owen, id: sd, choice: { slot: 1 } }).error), "taken slot refused");
r = e.post({ action: "draftpick", token: owen, id: sd, choice: { slot: 12 } }); ok(r.ok && r.draft.slots[12] === "salerno", "Owen takes 12 (the 12/13 turn)");
ok(e.post({ action: "draftwipe", token: joeTok }).error === "Ops only", "only ops clears rehearsals");
L = e.get({ action: "ledger" });
ok(L.drafts.length === 1 && L.drafts[0].kind === "div" && L.drafts[0].mode === "test" && L.drafts[0].divs.salerno.join() === "salerno,glen,bucher,sikora".split(",").filter(x=>x!=="glen").join(), "ledger feed carries finished drafts");
r = e.post({ action: "draftwipe", token: mike }); ok(r.ok && r.cleared === 2 && e.post({ action: "drafts", token: mike }).drafts.length === 0, "ops clears rehearsals");
// 15a · 🎯 Shoot Out Draft (Appendix Three): Rule 1 pairs fixed, best seed left picks, last two auto-paired
ok(/two Rule 1/.test(e.post({ action: "draftopen", token: joeTok, kind: "shootout", mode: "test", season: 2026, order: order12, fixed: [["murello", "salerno"], ["salerno", "moyer"]] }).error), "an owner can't be in two Rule 1 matchups");
r = e.post({ action: "draftopen", token: joeTok, kind: "shootout", mode: "test", season: 2026, order: order12, fixed: [["salerno", "moyer", "East within 1 game + 50"]] });
ok(r.ok, "commish opens a rehearsal Shoot Out Draft with one Rule 1 matchup");
const so = r.id;
D = e.post({ action: "drafts", token: glen }).drafts.find(x => x.id === so);
ok(D.season === 2026 && D.clock === "murello" && D.turns.length === 5 && D.pairs.length === 1 && D.fixed[0].why, "Mike (seed 1) is up; 5 picks for the 10 unmatched");
ok(e.sheets.Chat.rows.some(x => x[6] === so && /Rule 1 matchups.*Owen vs/.test(x[4])), "league hears the Rule 1 matchups");
ok(/already has a Week 14 opponent/.test(e.post({ action: "draftpick", token: mike, id: so, choice: { opp: "moyer" } }).error), "Rule 1 teams can't be picked");
r = e.post({ action: "draftpick", token: mike, id: so, choice: { opp: "sikora" } }); ok(r.ok && r.draft.clock === "glen", "Mike picks Pete; Glen (next unmatched seed) is up");
ok(/Glen is on the clock/.test(e.post({ action: "draftpick", token: owen, id: so, choice: { opp: "patel" } }).error), "Rule 1 teams don't choose");
e.post({ action: "draftpick", token: glen, id: so, choice: { opp: "smith" } });
e.post({ action: "draftpick", token: joeTok, id: so, choice: { opp: "reilly" } }); // patel picks Joe (entered by Joe)
r = e.post({ action: "draftpick", token: joeTok, id: so, choice: { opp: "bucher" } }); // chappie picks bucher → hoosier vs farrington auto
ok(r.ok && r.draft.status === "done" && r.draft.pairs.length === 6 && r.draft.pairs[5].join() === "hoosier,farrington,last two", "last two are paired automatically and the draft closes");
ok(e.sheets.Chat.rows.some(x => x[6] === so && /Shoot Out, Week 14: .*Hoos vs Al/.test(x[4])), "league gets the Week 14 card");
ok(e.post({ action: "draftundo", token: joeTok, id: so }).ok && e.post({ action: "drafts", token: mike }).drafts.find(x => x.id === so).clock === "chappie", "undo takes back the auto pair with the pick before it");
L = e.get({ action: "ledger" }); ok(L.drafts.length === 0, "an open shoot out isn't in the ledger");
e.post({ action: "draftpick", token: joeTok, id: so, choice: { opp: "hoosier" } });
L = e.get({ action: "ledger" }); ok(L.drafts.length === 1 && L.drafts[0].kind === "shootout" && L.drafts[0].pairs.length === 6 && L.drafts[0].fixed.length === 1, "ledger feed carries the Shoot Out pairs");
e.post({ action: "draftwipe", token: mike });
r = e.post({ action: "settings", token: glen }); ok(r.notify.draft === false || r.notify.draft === true, "draft notify key exists");
ok(e.post({ action: "settings", token: owen }).notify.draft === true, "on-the-clock emails on by default");

// 15a2 · 📝 SPL Draft room (mod_spldraft): board from the pick ledger + keepers, 17-round snake, one player per turn
r = e.post({ action: "splpool", token: glen }); ok(r.ok && r.players.length === 2 && r.players[0][1] === "Bijan Robinson", "player pool: ESPN PPR ranks, no kickers");
r = e.post({ action: "draftopen", token: joeTok, kind: "spl", mode: "test", season: 2027, order: order12 }); ok(r.ok, "commish opens a rehearsal SPL Draft");
const sp = r.id;
D = e.post({ action: "drafts", token: glen }).drafts.find(x => x.id === sp);
const kc = D.cells.filter(c => c.skip === "keeper");
ok(D.cells.length === 204 && D.rounds === 17 && kc.length === 10 && D.turns.length === 194, "204 cells, the 10 carried 2027 keepers skip theirs: 194 turns");
const mk = kc.filter(c => c.owner === "murello").map(c => c.r);
ok(mk.length === 2 && mk.every(r => r >= 16), "Mike's 2 keepers fill his last two picks (rounds 16–17)");
ok(D.cells[12].orig === order12[11] && D.cells[23].orig === order12[0], "snake: round 2 runs 12 → 1");
ok(D.clock === D.cells[0].owner && D.at.n === 1, "the owner of pick 1 (per the pick ledger) is on the clock");
ok(e.sheets.Chat.rows.some(x => x[6] === sp && /10 keepers and 0 Franchise Tag/.test(x[4])), "league hears the board is set");
const tok = { murello: mike, salerno: owen, glen, hoosier: hoos, reilly: joeTok };
const pick = (pl, extra) => e.post(Object.assign({ action: "draftpick", token: joeTok, id: sp, choice: { player: pl, pos: "RB", tm: "ATL" } }, extra || {}));
ok(/is gone .*keeper/.test(pick("Brock Bowers").error), "a keeper can't be drafted");
r = pick("Bijan Robinson"); ok(r.ok && r.draft.cells[0].player === "Bijan Robinson" && r.draft.picks.length === 1, "commish enters pick 1");
ok(/is gone \(R1\.1/.test(pick("bijan  robinson").error), "same player twice refused (names normalized)");
{ const up = e.post({ action: "drafts", token: mike }).drafts.find(x => x.id === sp).clock, other = up === "glen" ? owen : glen;
  ok(/on the clock/.test(e.post({ action: "draftpick", token: other, id: sp, choice: { player: "X Y" } }).error), "can't pick out of turn"); }
for (let i = 2; i <= 12; i++) pick("Player " + i);
ok(e.sheets.Chat.rows.some(x => x[6] === sp && /SPL Draft · Round 1: .*Bijan Robinson/.test(x[4])) && !e.sheets.Chat.rows.some(x => x[6] === sp && /pick 2:/.test(x[4])), "one chat post per round, not per pick");
ok(e.post({ action: "draftundo", token: joeTok, id: sp }).ok && e.post({ action: "drafts", token: mike }).drafts.find(x => x.id === sp).picks.length === 11, "undo works on the SPL board");
// 🔁 Draft-day pick trades (Mike 11/29): picks-only trade of this draft's picks = 10-minute review; once approved, the board moves by itself
{ const D1 = e.post({ action: "drafts", token: mike }).drafts.find(x => x.id === sp), who = ["murello", "salerno", "glen", "hoosier"];
  const cA = D1.cells.find(c => c.r === 3 && !c.skip && c.owner === "murello"), cB = D1.cells.find(c => c.r === 4 && !c.skip && c.owner === "glen");
  const pidOf = c => "2027-R" + c.r + "-" + c.orig;
  ok(/already used/.test(e.post({ action: "offer", token: mike, to: "glen", give: { picks: [pidOf(D1.cells.find(c => c.r === 1 && c.owner === "murello" && c.player))] }, get: { picks: [pidOf(cB)] } }).error || ""), "a pick already used on the board can't be traded");
  const of = e.post({ action: "offer", token: mike, to: "glen", give: { picks: [pidOf(cA)] }, get: { picks: [pidOf(cB)] } });
  ok(of.ok, "Mike offers his round 3 for Glen's round 4 mid-draft");
  const ac = e.post({ action: "respond", token: glen, id: of.offer.id, decision: "accept" });
  ok(ac.ok && ac.offer.status === "ACCEPTED", "Glen accepts");
  ok(e.sheets.Chat.rows.some(x => /Draft-day trade: .*Waiting on the commish's stamp/.test(x[4])), "league chat: draft-day trade, waiting on the commish's stamp");
  ok(/don't get vetoes/.test(e.post({ action: "tradeveto", token: owen, id: of.offer.id, on: true }).error || ""), "no vetoes on a draft-day trade");
  e.post({ action: "trades", token: owen });
  ok(e.post({ action: "drafts", token: owen }).drafts.find(x => x.id === sp).cells[cA.n - 1].owner === "murello", "nothing moves until the commish stamps it");
  ok(e.post({ action: "tradeact", token: joeTok, id: of.offer.id, decision: "approve" }).ok, "Joe stamps it");
  ok(e.sheets.Chat.rows.some(x => /Trade done \(stamped by Joe\)/.test(x[4])), "league hears it was stamped");
  const D2 = e.post({ action: "drafts", token: owen }).drafts.find(x => x.id === sp);
  ok(D2.cells[cA.n - 1].owner === "glen" && D2.cells[cB.n - 1].owner === "murello" && D2.turns[D2.turnAt.indexOf(cA.n - 1)] === "glen", "the board follows the pick ledger: both cells moved, turns too"); }
r = e.post({ action: "splpool", token: glen, y: 2026 }); ok(r.ok && r.statsYear === 2026 && r.players[0][5] === 312.4 && r.players[0][6] === 18.4 && r.players[0][7] === 17, "player pool carries last season's points, per game, games");
// ⏱️ The pick clock (Mike 11/29): opens paused; time's up + grace → the turn lapses, the next pick opens, the late owner can still pick
{ let D3 = e.post({ action: "drafts", token: mike }).drafts.find(x => x.id === sp);
  ok(D3.clk && D3.clk.paused && D3.clk.r1 === 120 && D3.clk.rest === 60 && D3.clk.grace === 10 && D3.clk.skip, "clock: 2:00 round 1, 1:00 after, 10 s grace, opens paused");
  ok(/Commish only/.test(e.post({ action: "draftclock", token: owen, id: sp, op: "pause" }).error), "only the commish runs the clock");
  ok(e.post({ action: "draftclock", token: joeTok, id: sp, op: "resume" }).ok, "commish starts the clock");
  D3 = e.post({ action: "drafts", token: mike }).drafts.find(x => x.id === sp);
  ok(!D3.clk.paused && D3.clk.ends > Date.now() + 115000, "running: round 1 turn gets 2:00");
  const row = e.sheets.Drafts.rows.findIndex(r => r[0] === sp), O = JSON.parse(e.sheets.Drafts.rows[row][6]);
  O.clock.start = Date.now() - 131000; e.sheets.Drafts.rows[row][6] = JSON.stringify(O); e.bust(); // 2:00 + 10 s grace + 1 s ago
  const was = D3.at; D3 = e.post({ action: "drafts", token: mike }).drafts.find(x => x.id === sp);
  ok(D3.late.length === 1 && D3.late[0].n === was.n && D3.at.n !== was.n, "time's up + grace: the turn lapses, the next pick opens");
  ok(e.post({ action: "draftpick", token: joeTok, id: sp, k: D3.at.n - 1, choice: { player: "Next Guy", pos: "WR" } }).ok, "the next pick opens: its turn can be picked");
  const lp = e.post({ action: "draftpick", token: joeTok, id: sp, k: was.n - 1, choice: { player: "Late Guy", pos: "RB" } });
  ok(lp.ok && lp.draft.cells[was.n - 1].player === "Late Guy" && lp.draft.cells[was.n - 1].owner === was.owner && !lp.draft.late.length, "the lapsed turn can still be picked (for its owner)");
  ok(e.sheets.Chat.rows.some(x => /Late pick: .*Late Guy/.test(x[4])), "league hears it was a late pick");
  ok(/isn't open|Refreshing/.test(e.post({ action: "draftpick", token: joeTok, id: sp, k: 150, choice: { player: "Far Ahead" } }).error || ""), "a turn that isn't open can't be picked");
  ok(e.post({ action: "draftclock", token: joeTok, id: sp, op: "pause" }).draft.clk.paused, "⏸️ pause");
  let c = e.post({ action: "draftclock", token: joeTok, id: sp, op: "add", secs: 30 }).draft.clk; ok(c.paused && c.left > c.lim, "+30 s while paused");
  c = e.post({ action: "draftclock", token: joeTok, id: sp, op: "set", r1: 90, rest: 45, grace: 0, skip: false }).draft.clk; ok(c.rest === 45 && c.grace === 0 && !c.skip, "change the timers + skip off");
  const before = e.post({ action: "drafts", token: mike }).drafts.find(x => x.id === sp).at.n;
  ok(e.post({ action: "draftclock", token: joeTok, id: sp, op: "skip" }).draft.at.n !== before, "⏭️ skip passes the turn now");
  ok(e.post({ action: "draftclock", token: mike, id: sp, op: "reset" }).ok && e.post({ action: "draftclock", token: mike, id: sp, op: "resume" }).ok, "ops resets + resumes"); }
e.post({ action: "draftwipe", token: mike });

// 🎭 Draft-night rehearsal (mod_rehearse): 12 bot owners, real calls to the web app, report on the Ops desk
{ ok(/Ops only/.test(e.post({ action: "rehearse", token: joeTok, op: "start" }).error), "rehearsal: ops only");
  let R = e.post({ action: "rehearse", token: mike, op: "start" }); ok(R.ok && R.running && R.state.id, "ops starts a rehearsal (opens a rehearsal SPL Draft)");
  const mails0 = e.mails.length, chat0 = e.sheets.Chat.rows.length;
  for (let i = 0; i < 6; i++) R = e.post({ action: "rehearse", token: mike, op: "step", secs: 50, ticks: 12 });
  ok(R.ok && R.state.n > 100 && R.state.act.drafts && R.state.act.trades, "bots hit drafts + trades (" + R.state.n + " requests)");
  ok(R.state.err === 0 && R.state.busy === 0, "no errors, no busy (" + JSON.stringify(R.state.errs) + ")");
  ok(R.state.picks >= 1 && R.draft.picks === R.state.picks, "bots pick when they're on the clock (" + R.state.picks + "; time stands still here, so a sleepy bot can stall the run)");
  ok(R.state.act.drafts.p50 != null, "server time per call measured");
  ok(e.mails.length === mails0, "bots email nobody");
  ok(!e.sheets.Chat.rows.slice(chat0).some(x => x[2] !== "rehearsal"), "everything the bots set off stays in the rehearsal room (no league chat, no DMs)");
  const stars = (e.sheets.HomeCards || { rows: [] }).rows.filter(x => x[1] === "star"); ok(stars.length > 0 && stars.every(x => Number(x[2]) === 99), "bot stars stay off the real list (w 99)");
  ok(/rehearsal room only/.test(e.post({ action: "chatsend", token: "bot~x", room: "league", text: "hi" }).error || "") || /sign in/.test(e.post({ action: "chatsend", token: "bot~x", room: "league", text: "hi" }).error || ""), "a made-up bot token gets nowhere");
  ok(!JSON.stringify(R).includes("bot~"), "bot tokens never leave the backend");
  R = e.post({ action: "rehearse", token: mike, op: "stop" }); ok(R.ok && !R.running && R.last && R.last.verdict, "stop: report saved (" + (R.last && R.last.verdict) + ")");
  ok(e.post({ action: "rehearse", token: mike, op: "last" }).last.n > 100, "Ops desk reads the last report"); }
e.post({ action: "draftwipe", token: mike });

// 15b · 🔒 Keeper Signing Day: scenarios + declarations (mod_keepers)
r = e.post({ action: "kplans", token: mike, season: 2027, plans: [{ name: "Keep both", signs: [{ player: "Bench Guy", term: 2 }] }, { name: "=Cut Bowers", cuts: ["C2025-murello-bowers"] }, {}, {}, {}, {}] });
ok(r.ok && r.plans.length === 5 && r.plans[2].name === "Plan C" && r.plans[4].name === "Plan E", "scenarios saved (max 5, named)");
r = e.post({ action: "keepers", token: mike, season: 2027 }); ok(r.ok && r.plans[1].name === "=Cut Bowers" && e.sheets.KeeperPlans.rows[1][2].indexOf("=Cut") > 0, "scenarios follow the sign-in (formula-guarded in the Sheet)");
ok(e.post({ action: "kdeclare", token: mike, signs: [] }).error === "Signing Day isn't open.", "no declaring before Signing Day opens");
ok(e.post({ action: "kwindow", token: glen, op: "open", mode: "test" }).ok === false, "owners can't open Signing Day");
r = e.post({ action: "kwindow", token: mike, op: "open", mode: "test", season: 2027, closes: "2099-09-01" }); ok(r.ok && r.window.status === "open", "desk opens a rehearsal Signing Day");
ok(e.sheets.Chat.rows.some(x => /Rehearsal: 2027 Keeper Signing Day is open/.test(x[4])), "league chat hears it's open");
r = e.post({ action: "kdeclare", token: mike, check: true, signs: [{ player: "Josh Allen", term: 1 }] });
ok(r.ok && !r.valid && r.kp === 18 && r.errors.some(x => /over the 10 KP cap by 8/.test(x)), "check: Allen (R1 = 10) on top of Bowers 5 + Shough 3 is over the cap");
r = e.post({ action: "kdeclare", token: mike, check: true, signs: [{ player: "Chris Olave", term: 1 }, { player: "Nobody Atall", term: 1 }] });
ok(r.errors.some(x => /Olave: contract just ran out/.test(x)) && r.errors.some(x => /Nobody Atall isn't on your ESPN roster/.test(x)), "no extensions + must be on your roster");
r = e.post({ action: "kdeclare", token: mike, signs: [{ player: "Josh Allen", term: 1 }] }); ok(!r.ok && /over the 10 KP cap/.test(r.error), "over-cap declaration refused");
r = e.post({ action: "kdeclare", token: mike, cuts: ["C2025-murello-bowers"], signs: [{ player: "Bench Guy", term: 2 }] });
ok(r.ok && r.kp === 7.5 && r.items.cuts[0].pen["2027"] === 2.5 && r.items.signs[0].kp["2028"] === 3 && r.items.keep[0].player === "Tyler Shough", "terminate Bowers (−2.5) + sign Bench Guy 2-yr (2 → 3): 7.5 KP");
ok(e.sheets.Chat.rows.some(x => /🧪 Mike declared his 2027 keepers: Tyler Shough \(3\), 🆕 Bench Guy 2-yr \(2\) · ✂️ terminated Brock Bowers \(−2.5 penalty\) · 7.5 of 10 KP/.test(x[4])), "declaration posted to league chat");
r = e.post({ action: "kdeclare", token: mike, signs: [{ player: "Bench Guy", term: 1, tag: true }, { player: "Josh Allen", term: 1 }] }); ok(!r.ok && /4 keepers|over the 10/.test(r.error), "three keeper max / cap hold on a change");
r = e.post({ action: "kdeclare", token: mike, signs: [{ player: "Bench Guy", term: 3, tag: true }] });
ok(r.ok && r.items.signs[0].kp["2028"] === "F" && r.items.firstLost && r.kp === 10, "Franchise Tag: year-one KP, then F years, no 1st");
ok(e.sheets.Chat.rows.some(x => /Mike changed his 2027 keepers/.test(x[4])), "a change says so");
ok(e.post({ action: "kdeclare", token: glen, owner: "murello", signs: [] }).ok === false, "owners can't declare for someone else");
r = e.post({ action: "keepers", token: glen }); ok(r.decls.length === 1 && r.decls[0].owner === "murello" && r.decls[0].kp === 10 && r.window.mode === "test", "everyone sees the board (latest declaration only)");
ok(e.get({ action: "ledger" }).keepers.length === 0, "nothing final while open");
r = e.post({ action: "kwindow", token: joeTok, op: "close" }); ok(r.ok && r.window.status === "closed" && r.window.done, "commish closes Signing Day");
ok(e.sheets.Chat.rows.some(x => /🏁 🧪 Rehearsal 2027 Signing Day is done \(closed by Joe\): 1 of 12 declared/.test(x[4])), "results posted once");
L = e.get({ action: "ledger" }); ok(L.keepers.length === 1 && L.keepers[0].status === "final" && L.keepers[0].mode === "test" && L.keepers[0].items.signs[0].tag, "ledger feed carries final declarations");
ok(e.post({ action: "kdeclare", token: mike, signs: [] }).error === "Signing Day isn't open.", "closed = no more changes");
ok(e.post({ action: "kwindow", token: joeTok, op: "wipe" }).error === "Ops only", "only ops wipes a rehearsal");
r = e.post({ action: "kwindow", token: mike, op: "wipe" }); ok(r.ok && r.wiped === 1 && e.get({ action: "ledger" }).keepers.length === 0 && !e.post({ action: "keepers", token: mike }).window, "ops wipes the rehearsal");

// 15c · 🔒 declaring opens by itself when the off-season starts (Season_Calendar 2027 offseason = Feb 15)
{ const realNow = Date.now; Date.now = () => Date.parse("2027-03-01T15:00:00Z");
  try { const k = makeEnv({}, espnOk); k.M.menuCheck(); const kp = k.post({ action: "issue", token: (() => { const m = /\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(k.alerts[0]); return k.post({ action: "login", pin: m[1] }).token; })(), owner: "glen" }).phrase;
    const kg = k.post({ action: "login", pin: kp }).token, w = k.post({ action: "keepers", token: kg }).window;
    ok(w && w.auto && w.mode === "live" && w.status === "open" && w.season === 2027, "off-season start opens live declaring by itself");
    k.get({ action: "ledger" }); k.get({ action: "ledger" });
    ok(k.sheets.Chat.rows.filter(x => /off-season is here: 2027 keeper declaring is open/.test(x[4])).length === 1, "…and tells the league once");
  } finally { Date.now = realNow; } }
ok(!e.post({ action: "keepers", token: mike }).window, "before the off-season: nothing open");

// 5b · 🔥 reel reactions (WS4)
r = e.post({ action: "react", token: glen, key: "2026-12:slate", emoji: "🔥" }); ok(r.ok && r.on && r.reacts["🔥"].join() === "glen", "Glen reacts 🔥");
e.post({ action: "react", token: owen, key: "2026-12:slate", emoji: "🔥" }); e.post({ action: "react", token: owen, key: "2026-12:high", emoji: "😂" });
r = e.post({ action: "reacts", token: mike, keys: ["2026-12:slate", "2026-12:high", "nope"] });
ok(r.ok && r.reacts["2026-12:slate"]["🔥"].length === 2 && r.reacts["2026-12:high"]["😂"][0] === "salerno" && !r.reacts.nope, "everyone sees reactions by card");
r = e.post({ action: "react", token: glen, key: "2026-12:slate", emoji: "🔥" }); ok(r.ok && !r.on && r.reacts["🔥"].join() === "salerno", "tap again takes it back");
ok(e.post({ action: "react", token: glen, key: "2026-12:slate", emoji: "💩" }).ok === false, "only the reel's emojis");
ok(e.post({ action: "react", token: glen, key: "=HYPERLINK(1)", emoji: "🔥" }).ok === false, "bad card keys refused");
ok(e.post({ action: "react", key: "2026-12:slate", emoji: "🔥" }).ok === false, "signed-in only");

// 5c · 🗳️ votes (Game of the Week + quizzes): one per owner, locked, results only after you vote
r = e.post({ action: "social", token: glen, refs: ["quiz:2026-11"] }); ok(r.ok && r.votes["quiz:2026-11"].total === 0 && !r.votes["quiz:2026-11"].counts, "no results before you vote");
r = e.post({ action: "vote", token: owen, ref: "quiz:2026-11", choice: "patel" }); ok(r.ok && r.votes["quiz:2026-11"].mine === "patel" && r.votes["quiz:2026-11"].counts.patel === 1, "Owen votes and sees results");
ok(/can't be changed/.test(e.post({ action: "vote", token: owen, ref: "quiz:2026-11", choice: "glen" }).error), "votes are locked");
r = e.post({ action: "social", token: glen, refs: ["quiz:2026-11"], keys: ["2026-12:slate"] }); ok(r.votes["quiz:2026-11"].total === 1 && !r.votes["quiz:2026-11"].counts && r.reacts["2026-12:slate"], "Glen sees a count but not the split until he votes");
ok(/closed/.test(e.post({ action: "vote", token: glen, ref: "gotw:2026-2", choice: "a~b" }).error), "Game of the Week closes Thursday");
ok(e.post({ action: "react", token: glen, key: "2026-12:awards", emoji: "🏆" }).ok, "series trays: 🏆 allowed");


// 6b · 🏈 WS5: 4-team test league mirrors 4 SPL rosters; approved demo trades execute on ESPN (test league only) + read back
{
  const SPL = { "Bad Attitude Gang": [1, 2], "Reilly's RaMPaGe": [3, 4], "Farrington's FREELANCERS": [5], "Fluff Muffins": [6], "Tijuana Trojans": [7] };
  const NAMES = { 1: "Josh Allen", 2: "Bijan Robinson", 3: "Chris Olave", 4: "Sam LaPorta", 5: "Derrick Henry", 6: "Puka Nacua", 7: "Smith Guy", 9: "Junk One", 10: "Junk Two" };
  const T = { 1: [9], 2: [], 3: [10, 3], 4: [] }; // test league before the mirror (team 3 = Mike's SWID)
  const posts = []; let rejectTrades = false; const NAMES_T = {};
  const ent = id => ({ playerId: id, lineupSlotId: 20, playerPoolEntry: { player: { id, fullName: NAMES[id], defaultPositionId: 2, proTeamId: 2, stats: [] } } });
  const mock = (url, o) => {
    const res = (code, b) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(b) });
    if (o && o.method === "put") {
      const tid = +/teams\/(\d+)$/.exec(url)[1], b = JSON.parse(o.payload); posts.push(b);
      if (b.name.length > 24) return res(400, { messages: ["Team name too long"] });
      NAMES_T[tid] = b.name; return res(200, {});
    }
    if (o && o.method === "post") {
      ok(/lm-api-writes.*leagues\/1115796811\/transactions\/$/.test(url), "write goes only to the test league (" + url.split("/leagues/")[1] + ")");
      const b = JSON.parse(o.payload); posts.push(b);
      if (b.type !== "FREEAGENT" && b.type !== "ROSTER" && rejectTrades) return res(409, { messages: ["Roster limit"] });
      // real ESPN 11/28: an LM FREEAGENT call with no ADD is refused. The mock takes drop-only moves only as a ROSTER move.
      if (b.items.every(i => i.type === "DROP") && b.type !== "ROSTER") return res(409, { messages: ["TransactionType FREEAGENT may only contain one item for MoveType: ADD."] });
      const where = id => Object.keys(T).find(k => T[k].includes(id));
      for (const it of b.items) {
        if (it.type === "ADD" && where(it.playerId)) return res(409, { messages: ["Player already rostered"] });
        if (it.type === "DROP" || it.type === "TRADE") T[it.fromTeamId] = T[it.fromTeamId].filter(x => x !== it.playerId);
        if (it.type === "ADD" || it.type === "TRADE") T[it.toTeamId].push(it.playerId);
      }
      return res(200, { status: "EXECUTED" });
    }
    const lid = /leagues\/(\d+)/.exec(url)[1];
    if (lid === "19583") return res(200, { scoringPeriodId: 13, settings: { name: "SPL" }, teams: Object.keys(SPL).map((n, i) => ({ id: i + 1, name: n, roster: { entries: SPL[n].map(ent) } })) });
    return res(200, { scoringPeriodId: 13, settings: { name: "Testing MAFFL HQ" }, teams: [4, 3, 2, 1].map(id => ({ id, name: NAMES_T[id] || "Test " + id, owners: id === 3 ? ["{XYZ}"] : ["{OTHER}"], roster: { entries: T[id].map(ent) } })) });
  };
  const w = makeEnv({ ESPN_S2: "abc", SWID: "XYZ" }, mock);
  w.M.menuCheck(); const mp = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(w.alerts[0]) || [])[1];
  const wm = w.post({ action: "login", pin: mp }).token;
  const wj = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "reilly" }).phrase }).token;
  const ws = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "smith" }).phrase }).token;
  ok(w.post({ action: "testleague", token: wj }).ok === false, "test league desk is ops only");
  let d = w.post({ action: "testleague", token: wm });
  const byO = o => d.teams.find(x => x.owner === o);
  ok(d.ok && d.teams.length === 4 && byO("murello").teamId === 3 && byO("reilly").teamId === 1 && byO("farrington").teamId === 2 && byO("glen").teamId === 4, "4 test teams: Mike's own ESPN team = Mike, then Joe, Al, Glen by id");
  ok(byO("reilly").drops === 1 && byO("reilly").moves === 1 && byO("reilly").adds === 1 && byO("reilly").match === 0 && byO("murello").drops === 1 && byO("murello").adds === 2, "mirror plan: drop the unwanted, move SPL players sitting on another test team, add the rest");
  ok(d.writes === false && w.post({ action: "mirror", token: wm, owner: "reilly", step: "drops" }).ok === false && posts.length === 0, "writes off: nothing sent");
  ok(w.post({ action: "espnwrites", token: wj, on: true }).ok === false, "only ops flips the ESPN switch");
  ok(w.post({ action: "espnwrites", token: wm, on: true }).writes === true, "Mike turns ESPN writes on");
  ["murello", "reilly", "farrington", "glen"].forEach(o => w.post({ action: "mirror", token: wm, owner: o, step: "names" }));
  ok(!Object.keys(NAMES_T).length && !posts.some(b => b.name) && w.post({ action: "testleague", token: wm }).teams.every(t => !("rename" in t)), "test team names stay as ESPN has them: no rename write, nothing flagged");
  posts.length = 0;
  ["drops", "moves"].forEach(st => ["murello", "reilly", "farrington", "glen"].forEach(o => w.post({ action: "mirror", token: wm, owner: o, step: st })));
  ok(T[1].includes(3) && posts.some(b => b.type === "TRADE_PROPOSAL" && b.items[0].playerId === 3 && b.items[0].fromTeamId === 3 && b.items[0].toTeamId === 1), "Olave moved Mike's test team → Joe's by LM trade (no waivers)");
  let last; ["murello", "reilly", "farrington", "glen"].forEach(o => { last = w.post({ action: "mirror", token: wm, owner: o, step: "adds" }); });
  ok(last.ok && last.left === 0 && last.match === 1, "mirror step reads back what's left");
  d = w.post({ action: "testleague", token: wm });
  ok(d.teams.every(x => x.match === x.want && x.drops === 0 && x.adds === 0), "after the mirror every test team matches its SPL roster");
  ok(posts.every(b => b.isLeagueManager === true && b.executionType === "EXECUTE" && b.memberId === "{XYZ}") && posts.filter(b => b.type === "FREEAGENT" || b.type === "ROSTER").every(b => b.items.length === 1), "commish moves, one player per add/drop");
  const dropPosts = posts.filter(b => b.items.every(i => i.type === "DROP"));
  ok(dropPosts.length === 3 && dropPosts[0].isActingAsTeamOwner === true && dropPosts[0].type === "FREEAGENT" && dropPosts[1].type === "ROSTER" && dropPosts[2].type === "ROSTER" && w.props.ESPN_DROP_SHAPE === "roster",
    "drop-only: ESPN refuses (409) → next shape; the one that works is remembered and goes first next time");
  ok(w.sheets.EspnLog.rows.length === posts.length + 1, "every write logged");
  // Demo trade: Mike's Allen for Joe's Olave → Joe accepts → Joe approves (commish-to-commish) → ESPN moves it, read back
  let o = w.post({ action: "offer", token: wm, to: "reilly", give: { players: [{ n: "Josh Allen", id: 1 }] }, get: { players: [{ n: "Chris Olave" }] } });
  ok(o.ok && o.offer.give.players[0].id === 1, "offers keep the ESPN player id");
  w.post({ action: "respond", token: wj, id: o.offer.id, decision: "accept" });
  const before = posts.length;
  ok(w.post({ action: "tradeact", token: wj, id: o.offer.id, decision: "approve" }).ok, "Joe approves the demo trade");
  const tp = posts[before];
  ok(posts.length === before + 1 && tp.type === "TRADE_PROPOSAL" && tp.items.length === 2 && tp.items.every(i => i.type === "TRADE") && tp.expirationDate === null && tp.isActingAsTeamOwner === false, "one LM trade write, both players, MAFFL's exact body");
  ok(T[1].includes(1) && T[3].includes(3), "players moved on the test league");
  let off = w.post({ action: "trades", token: wm }).offers.find(x => x.id === o.offer.id);
  ok(off.espn === "done" && /test league/.test(off.espnNote), "read back: done on ESPN");
  ok(w.sheets.Chat.rows.some(x => x[2] === "league" && /done on ESPN \(test league\)/.test(x[4])), "league card says it's done on ESPN");
  // ESPN refuses → Do-on-ESPN step with ESPN's reason, never retried
  rejectTrades = true;
  o = w.post({ action: "offer", token: wj, to: "murello", give: { players: [{ n: "Sam LaPorta" }] }, get: { players: [{ n: "Bijan Robinson" }] } });
  w.post({ action: "respond", token: wm, id: o.offer.id, decision: "accept" });
  const b2 = posts.length; w.post({ action: "tradeact", token: wm, id: o.offer.id, decision: "approve" });
  off = w.post({ action: "trades", token: wm }).offers.find(x => x.id === o.offer.id);
  ok(posts.length === b2 + 1 && off.espn === "todo" && /409.*Roster limit/.test(off.espnNote), "ESPN refuses: one try, Do-on-ESPN step with the reason");
  ok(w.post({ action: "desk", token: wj }).espn.some(x => x.id === o.offer.id), "it lands on the commish desk's Do on ESPN list");
  // a team not in the test league: nothing sent
  rejectTrades = false;
  o = w.post({ action: "offer", token: ws, to: "reilly", give: { players: [{ n: "Smith Guy" }] }, get: { players: [{ n: "Chris Olave" }] } });
  ok(o.ok, "Matt offers (not a test-league team)");
  w.post({ action: "respond", token: wj, id: o.offer.id, decision: "accept" }); const b3 = posts.length;
  ok(w.post({ action: "tradeact", token: wm, id: o.offer.id, decision: "approve" }).ok && posts.length === b3, "Matt isn't a test team: approved, nothing sent to ESPN");
  ok(w.post({ action: "trades", token: wm }).offers.find(x => x.id === o.offer.id).espn === "test", "…and nothing owed (test mode)");
  // 🎲 Test trade Al → Glen made on the Ops desk: offer + accept in their names, Mike approves, ESPN moves it
  ok(w.post({ action: "testtrade", token: wj }).ok === false, "test trades are ops only");
  const tt = w.post({ action: "testtrade", token: wm, shape: "1for1" });
  ok(tt.ok && tt.stage === "accepted" && tt.from === "farrington" && tt.to === "glen" && tt.sends === "Derrick Henry" && tt.gets === "Puka Nacua", "test trade: Al sends Henry, Glen sends Puka, accepted in Glen's name");
  ok(w.sheets.Chat.rows.some(x => x[2] === "dm:farrington,glen" && /🧪 Test trade/.test(x[4])), "DM card says it's a test trade");
  ok(w.post({ action: "testtrade", token: wm, shape: "1for1" }).ok === false, "players already in an open trade aren't reused");
  const b4 = posts.length;
  ok(w.post({ action: "tradeact", token: wm, id: tt.id, decision: "approve" }).ok && posts.length === b4 + 1 && T[4].includes(5) && T[2].includes(6), "Mike approves → one LM trade on ESPN, Henry on Glen's test team, Puka on Al's");
  const tp2 = w.post({ action: "testtrade", token: wm, shape: "pick" });
  ok(tp2.ok && /R\d+/.test(tp2.gets) && tp2.stage === "accepted", "player-for-a-pick shape");
  // 📝 SPL Draft board → ESPN (test league): proven LM adds, read ESPN first, never re-add, no team = skipped
  Object.assign(NAMES, { 21: "Rookie A", 22: "Rookie B", 23: "Rookie C" });
  const ord = ["reilly", "murello", "smith", "farrington", "glen", "chappie", "sikora", "hoosier", "patel", "salerno", "moyer", "bucher"];
  const dr = w.post({ action: "draftopen", token: wm, kind: "spl", mode: "test", season: 2027, order: ord }).id;
  const dp = (pl, pid) => w.post({ action: "draftpick", token: wm, id: dr, choice: { player: pl, pos: "RB", tm: "BUF", pid } });
  const p0 = posts.length; dp("Rookie A", 21); dp("Rookie B", 22); dp("Rookie C", 23);
  ok(posts.length === p0, "rehearsal picks don't write to ESPN by themselves");
  ok(w.post({ action: "draftespnsync", token: ws, id: dr }).ok === false, "only the desk loads the board");
  let es = w.post({ action: "draftespnsync", token: wm, id: dr });
  ok(es.ok && es.sent === 2 && T[1].includes(21) && T[3].includes(22) && es.status.noTeam >= 1, "Joe's + Mike's picks added to their test teams; Matt has no test team");
  ok(es.fails.some(f => /no ESPN id/.test(f)), "keepers ESPN can't find are flagged, not guessed");
  const p1 = posts.length; es = w.post({ action: "draftespnsync", token: wm, id: dr });
  ok(es.ok && posts.length === p1 && es.status.on === 2, "second load re-reads ESPN: nothing re-added");
  ok(w.post({ action: "draftespn", token: wj, id: dr }).status.on === 2, "desk sees the ESPN status");
}
// 6 · ESPN 401 surfaces as an error, not a crash
e = makeEnv({ ESPN_S2: "abc", SWID: "{XYZ}" }, () => ({ getResponseCode: () => 401, getContentText: () => "" }));
h = e.get({ action: "health" });
ok(h.ok && h.espnRead.ok === false && /401/.test(h.espnRead.error), "ESPN 401 reported");

// 🛠️ WS7 · ops robots: watchdog, backup, alerts, desk feed
{
  const signMike = (w) => { w.M.menuCheck(); const ph = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(w.alerts[w.alerts.length - 1]) || [])[1]; return w.post({ action: "login", pin: ph }).token; };
  const reset = () => { GH.runs = {}; GH.dispatched = []; GH.code = 200; GH.live = GH.main = "0.14"; };
  // lazy tick: no trigger yet → a health ping runs it once
  reset(); let w = makeEnv({ ESPN_S2: "abc", SWID: "{X}", GH_TOKEN: "t" }, espnOk);
  w.get({ action: "health", fresh: "1" });
  ok(JSON.parse(w.props.OPS_TICK).by === "lazy", "no trigger: the health ping runs the tick");
  const backups = w.mails.filter(m => /^SPL HQ backup/.test(m.s));
  ok(backups.length === 1 && backups[0].to === "spl.hq.ops@gmail.com" && backups[0].att[0].zip && backups[0].att[0].files.includes("Owners.csv"), "daily backup zip mailed to the ops account only");
  ok(!w.mails.some(m => /needs a look/.test(m.s)), "all green: no alert");
  w.get({ action: "health", fresh: "1" }); ok(w.mails.filter(m => /^SPL HQ backup/.test(m.s)).length === 1, "second ping within 70 min: no second tick / backup");
  // watchdog: ledger 5 h late + history 30 h late → run by hand once each; card lines (chained) left alone
  reset(); GH.runs["ledger-sync.yml"] = [ghRun(5, "success", "workflow_dispatch")]; GH.runs["espn-history.yml"] = [ghRun(30)]; GH.runs["card-lines.yml"] = [ghRun(200)];
  w.M.tick();
  ok(GH.dispatched.join() === "ledger-sync.yml,espn-history.yml", "watchdog runs the robots GitHub's schedule skipped (" + GH.dispatched.join() + ")");
  ok(/\/repos\/spl-hq\/spl-hq-data\/actions\//.test(GH.dispUrl || ""), "the data robots run in spl-hq-data (12/16)");
  ok(JSON.parse(w.props.OPS_WATCHDOG).length === 2 && JSON.parse(w.props.OPS_TICK).by === "trigger", "watchdog log kept; tick by trigger");
  ok(w.sheets.Log.rows.some(r => r[1] === "watchdog"), "watchdog logged in the Log tab");
  GH.runs["ledger-sync.yml"] = [{ created_at: iso(0.1), status: "in_progress", event: "workflow_dispatch" }, ghRun(5)]; GH.dispatched = [];
  GH.runs["espn-history.yml"] = [ghRun(0.1, "success", "workflow_dispatch")];
  w.M.tick(); ok(GH.dispatched.length === 0, "never re-runs a robot that's running or just ran");
  // a failing robot: one email when it breaks, none while it stays broken, "all clear" when fixed
  const n0 = w.mails.length; GH.runs["ledger-sync.yml"] = [ghRun(1, "failure")];
  w.M.tick(); const al = w.mails.slice(n0).filter(m => /needs a look/.test(m.s));
  ok(al.length === 1 && /Ledger sync failed/.test(al[0].b) && GH.dispatched.length === 0, "robot failure → one alert email, no blind retry");
  w.M.tick(); ok(w.mails.slice(n0).filter(m => /needs a look/.test(m.s)).length === 1, "still failing: no repeat email");
  GH.runs["ledger-sync.yml"] = [ghRun(0.5)]; w.M.tick();
  ok(w.mails.slice(n0).some(m => /all clear/.test(m.s)), "fixed → all clear email");
  // no GH_TOKEN: can't run late robots → says so
  reset(); let w2 = makeEnv({ ESPN_S2: "abc", SWID: "{X}" }, espnOk); GH.runs["ledger-sync.yml"] = [ghRun(9)];
  w2.M.tick(); ok(GH.dispatched.length === 0 && w2.mails.some(m => /needs a look/.test(m.s) && /add GH_TOKEN/.test(m.b)), "no GH_TOKEN: late robot → alert asks for the token");
  // Pages stuck on an old app for > 1 h
  reset(); GH.live = "0.13"; w2.props.OPS_PAGES = JSON.stringify({ same: false, since: iso(2) }); w2.M.tick();
  ok(w2.mails.some(m => /Pages serves app v0\.13 but main is v0\.14/.test(m.b)), "Pages behind main for 2 h → alert");
  // ESPN cookie age: first seen now; a new cookie restarts the clock
  ok(/\|/.test(w2.props.ESPN_S2_SEEN), "cookie first-seen date recorded");
  w2.props.ESPN_S2_SEEN = w2.props.ESPN_S2_SEEN.split("|")[0] + "|" + iso(24 * 340); reset(); w2.M.tick();
  ok(w2.mails.some(m => /ESPN cookies are 340 days old/.test(m.b)), "old ESPN cookies → refresh alert");
  w2.props.ESPN_S2 = "new"; w2.M.tick(); ok(JSON.parse(JSON.stringify(w2.props.ESPN_S2_SEEN)).split("|")[1] > iso(1), "new cookies restart the clock");
  // desk feed: ops only
  reset(); const wm = signMike(w);
  const joeT = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "reilly" }).phrase }).token;
  ok(w.post({ action: "opsx", token: joeT }).ok === false, "opsx is ops only");
  let x = w.post({ action: "opsx", token: wm });
  ok(x.ok && x.robots.list.length === 7 && x.robots.tokenExp === GH.exp && x.sheet.limit === 10000000 && x.cookie.set && x.tick.at, "Ops desk feed: robots, token expiry, sheet size, cookie, tick");
  const nb = w.mails.length; x = w.post({ action: "opsx", token: wm, run: "backup" });
  ok(x.did && x.did.sentAt && w.mails.length === nb + 1, "Back up now sends one");
  x = w.post({ action: "opsx", token: wm, run: "tick" }); ok(x.did && x.did.ok && JSON.parse(w.props.OPS_TICK).by === "desk", "Run checks now from the desk");
  // 🔎 robot pages (Mike 11/28): what each robot is and what it did each run
  w.M.tick(); { const jl = JSON.parse(w.props.OPS_TICKLOG); ok(jl.length >= 2 && jl[0].by === "trigger" && "t" in jl[0] && "v" in jl[0] && jl[1].by === "desk", "tick journal: one line per run (trigger + desk), trades/votes counted"); }
  ok(x.jobs.length === 8 && x.robots.list[0].icon, "desk feed lists the backend robots + icons");
  ok(w.post({ action: "oprobot", token: joeT, id: "ledger-sync.yml" }).ok === false, "robot pages are ops only");
  { const t1 = new Date(Date.now() - 2 * 3.6e6), t2 = new Date(Date.now() - 4 * 3.6e6);
    GH.runs["ledger-sync.yml"] = [{ id: 11, created_at: t1.toISOString(), run_started_at: t1.toISOString(), updated_at: new Date(t1.getTime() + 50e3).toISOString(), status: "completed", conclusion: "success", event: "schedule", html_url: "u1" },
      { id: 12, created_at: t2.toISOString(), run_started_at: t2.toISOString(), updated_at: new Date(t2.getTime() + 40e3).toISOString(), status: "completed", conclusion: "failure", event: "workflow_dispatch", html_url: "u2" }];
    GH.commits = [{ sha: "abcdef1234567890", commit: { message: "Ledger sync: picks, trades, keeper contracts, drafts", committer: { date: new Date(t1.getTime() + 30e3).toISOString() } } }];
    const rp = w.post({ action: "oprobot", token: wm, id: "ledger-sync.yml", fresh: 1 });
    ok(rp.ok && rp.robot.does && rp.runs.length === 2 && rp.runs[0].secs === 50 && rp.runs[0].how === "schedule", "robot page: plain-English job + each run (when, how it started, how long)");
    ok(rp.runs[0].commits.length === 1 && rp.runs[0].commits[0].files[0].f === "data/Trade_Log.csv" && rp.runs[0].commits[0].files[0].a === 2, "a run that pushed shows what it changed (+/- per file)");
    ok(rp.runs[1].failStep === "Run python3 tools/ledger_sync.py" && rp.runs[1].commits.length === 0, "a failed run names the step that broke");
    GH.commits = []; GH.dispatched = [];
    ok(w.post({ action: "opsx", token: wm, run: "robot", file: "ledger-sync.yml" }).did.ok && GH.dispatched.join() === "ledger-sync.yml" && JSON.parse(w.props.OPS_HANDRUN)[0].by === "murello", "Run now dispatches the robot and remembers it was by hand");
    ok(w.post({ action: "opsx", token: wm, run: "robot", file: "nope.yml" }).did.ok === false, "Run now: unknown robot refused");
    const jp = w.post({ action: "oprobot", token: wm, id: "tick" });
    ok(jp.ok && jp.job.name === "Hourly watchdog" && jp.journal.length >= 2 && Array.isArray(jp.log), "backend robot page: job + tick journal + its Log lines"); }
  { const mm = w.post({ action: "me", token: wm }), jm = w.post({ action: "me", token: joeT }), joeOpen = jm.questions.filter(q => !jm.myAnswers[q.qid]).length;
    ok(mm.joeDesk && mm.joeDesk.owner === "reilly" && mm.joeDesk.q === joeOpen && mm.joeDesk.n === joeOpen + jm.review && jm.joeDesk === null, "ops' me carries Joe's Desk number as Joe sees it (" + (mm.joeDesk && mm.joeDesk.n) + ")"); }
  // 👋 welcome tour replay: ops only; one owner, then everyone; "me" hands each owner the newest stamp that applies
  ok(w.post({ action: "tour", token: joeT, target: "*" }).ok === false, "tour replay is ops only");
  ok(w.post({ action: "me", token: joeT }).tour === "", "no tour stamp until ops replays it");
  ok(w.post({ action: "tour", token: wm, target: "nobody" }).ok === false, "tour replay needs a real owner");
  x = w.post({ action: "tour", token: wm, target: "reilly" }); const st1 = w.post({ action: "me", token: joeT }).tour;
  ok(x.ok && /^T\d+$/.test(st1) && w.post({ action: "me", token: wm }).tour === "", "replay for one owner stamps only him");
  x = w.post({ action: "tour", token: wm, target: "*" }); const st2 = w.post({ action: "me", token: wm }).tour;
  ok(x.ok && x.n > 0 && /^T\d+$/.test(st2) && w.post({ action: "me", token: joeT }).tour === st2, "replay for everyone stamps every owner");
  // 👀 usage: any owner posts what he opened/tapped; ops reads it; first open emails ops once; typed junk is dropped
  const t0 = Date.now(), nm = w.mails.length;
  x = w.post({ action: "track", token: joeT, ev: [{ k: "open", w: "app", t: t0 - 9000 }, { k: "view", s: "home", n: 42, t: t0 - 8000 }, { k: "tap", w: "Keepers", s: "team", t: t0 - 5000 }, { k: "view", s: "team", n: 30, t: t0 - 4000 }, { k: "evil", w: "x" }, { k: "tap", w: "=HYPERLINK(1)", s: "home" }] });
  ok(x.ok && x.n === 5, "track stores the known kinds only");
  ok(w.mails.length === nm + 1 && /Joe just opened/.test(w.mails[nm].s), "first open emails ops");
  w.post({ action: "track", token: joeT, ev: [{ k: "open", w: "app" }] }); ok(w.mails.length === nm + 1, "…only once");
  ok(w.post({ action: "usage", token: joeT }).ok === false, "usage is ops only");
  x = w.post({ action: "usage", token: wm }); const uj = x.owners.filter(u => u.owner === "reilly")[0];
  ok(x.ok && uj && uj.opens === 2 && uj.min === 1.2 && uj.taps === 2 && uj.screens[0].s === "home" && uj.tapped.some(t => t.w === "team · Keepers") && x.never.some(o => o.owner === "glen"), "Ops desk usage: visits, minutes, top screens + taps, never opened");
  ok(w.sheets.Usage.rows.some(r => r[3] === "'=HYPERLINK(1)"), "usage rows are formula-guarded");
  x = w.post({ action: "usage", token: wm, raw: 1 });
  ok(x.ok && x.rows.length >= 4 && x.rows.every(r => typeof r[0] === "number" && /^[ovt]$/.test(r[2])) && x.people.some(p => p.owner === "glen") && x.people.some(p => p.ops), "Usage page: raw rows + everyone, ops flagged");
  ok(w.post({ action: "usage", token: joeT, raw: 1 }).ok === false, "raw usage is ops only too");
  { const U = w.sheets.Usage.rows, yd = new Date(Date.now() - 5 * 3.6e6 - 864e5); yd.setUTCHours(17);
    U.splice(1, 0, [new Date(Date.now() - 200 * 864e5), "reilly", "open", "app", "", 0]); U.push([new Date(yd.getTime() + 5 * 3.6e6), "reilly", "view", "", "match", 300]);
    delete w.props.USAGE_DIGEST; const nd = w.mails.length; w.M.tick();
    ok(!U.some(r => r[0] instanceof Date && r[0].getTime() < Date.now() - 150 * 864e5), "usage robot trims rows past 120 days");
    const late = new Date(Date.now() - 5 * 3.6e6).getUTCHours() >= 7;
    ok(!late || w.mails.slice(nd).some(m => /who was in yesterday/.test(m.s) && /Joe: .*5 min.*match 5m/.test(m.b)), "morning digest of yesterday's visits (after 7 AM ET)"); }
  // 🍂 season phase: desk-only switch, public read, chat line on the off-season flip, never flips by itself
  ok(w.get({ action: "phase" }).phase.phase === "season", "phase starts as season");
  { const gT = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "glen" }).phrase }).token;
    ok(w.post({ action: "setphase", token: gT, phase: "offseason" }).ok === false && w.get({ action: "phase" }).phase.phase === "season", "owners can't flip the phase"); }
  x = w.post({ action: "setphase", token: wm, phase: "bogus" }); ok(x.ok === false, "setphase rejects a bad phase");
  const flips = () => (w.sheets.Chat ? w.sheets.Chat.rows : []).filter(r => /off-season is open/.test(r[4])).length;
  x = w.post({ action: "setphase", token: wm, phase: "offseason", season: 2027 });
  ok(x.ok && x.phase.phase === "offseason" && x.phase.by === "murello", "ops flips to the off-season");
  ok(w.get({ action: "phase" }).phase.phase === "offseason" && w.post({ action: "me", token: joeT }).phase.phase === "offseason", "every phone reads it (GET + me)");
  ok(flips() === 1, "flip posts one line to league chat");
  ok(w.post({ action: "setphase", token: wm, phase: "offseason" }).same === true && flips() === 1, "flipping again is a no-op");
  x = w.post({ action: "setphase", token: wm, phase: "season" }); ok(x.ok && w.get({ action: "phase" }).phase.phase === "season" && flips() === 1, "back to the season, quietly");
  GH.code = 401; x = w.post({ action: "opsx", token: wm, run: "tick" });
  ok(/401/.test(x.robots.list[0].error), "GitHub token refused shows on the desk");
  reset();
}

// 6h · 🏠 Saved / Done follow the sign-in (mod_home)
{
  const e = makeEnv({ ESPN_S2: "abc", SWID: "{X}" }, espnOk); e.M.menuCheck(); const mike = e.post({ action: "login", pin: (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[e.alerts.length - 1]) || [])[1] }).token;
  let x = e.post({ action: "homemark", token: mike, kind: "pin", w: 11, id: "p3", on: 1, html: "<div class=\"dcard\">=SUM(A1)</div>", at: 1000 });
  ok(x.ok, "save a card");
  e.post({ action: "homemark", token: mike, kind: "pin", w: 11, id: "p3", on: 1, html: "<div>v2</div>", at: 2000 });
  x = e.post({ action: "homeget", token: mike });
  ok(x.ok && x.cards.length === 1 && x.cards[0].html === "<div>v2</div>" && x.cards[0].w === 11, "re-saving the same card updates it, no dupes");
  e.post({ action: "homemark", token: mike, kind: "clr", w: 11, id: "aw", on: 1, html: "<div>aw</div>", at: Date.now() });
  e.post({ action: "homemark", token: mike, kind: "clr", w: 2, id: "old", on: 1, html: "x", at: Date.now() - 40 * 864e5 });
  e.post({ action: "homemark", token: mike, kind: "pin", w: 11, id: "p3", on: 0 });
  x = e.post({ action: "homeget", token: mike });
  ok(x.cards.length === 1 && x.cards[0].id === "aw", "unsave removes it; Done older than 30 days is trimmed");
  ok(!e.post({ action: "homemark", token: mike, kind: "bogus", w: 1, id: "a", on: 1 }).ok, "unknown kind refused");
  ok(e.post({ action: "homeget", token: "murello.bogus" }).auth === true, "needs sign-in");
  x = e.post({ action: "homemark", token: mike, items: [{ kind: "pin", w: 12, id: "a", on: 1, html: "a" }, { kind: "pin", w: 12, id: "b", on: 1, html: "b" }, { kind: "pin", w: 12, id: "a", on: 0 }] });
  ok(x.ok && x.n === 3 && e.post({ action: "homeget", token: mike }).cards.filter(c => c.kind === "pin").map(c => c.id).join() === "b", "a batch applies in order");
  e.post({ action: "homemark", token: mike, kind: "clr", w: 11, id: "aw", on: 0 });
}

// 6i · 📣 Announcements + 🔑 passphrase requests (mod_board)
{
  const e = makeEnv({ ESPN_S2: "abc", SWID: "{X}" }, espnOk); e.M.menuCheck(); const mike = e.post({ action: "login", pin: (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[e.alerts.length - 1]) || [])[1] }).token;
  const tok = id => e.post({ action: "login", pin: e.post({ action: "issue", token: mike, owner: id }).phrase }).token;
  const joe = tok("reilly"), glen = tok("glen");
  e.post({ action: "savesettings", token: glen, email: "glen@example.com", notify: { announce: true } });
  ok(e.post({ action: "announce", token: glen, title: "Hi all" }).error === "Commish only", "owners can't announce");
  ok(!e.post({ action: "announce", token: joe, title: "x" }).ok, "announcement needs a headline");
  const m0 = e.mails.length;
  let x = e.post({ action: "announce", token: joe, title: "=Draft is Aug 29", body: "State College, noon.", days: 3 });
  ok(x.ok && x.board.length === 1 && x.board[0].fresh && /=Draft is Aug 29$/.test(x.board[0].title), "Joe posts an announcement (live on the board)");
  ok(e.sheets.Board.rows[1][3] === "'=Draft is Aug 29", "announcement text is formula-guarded in the Sheet");
  ok(e.sheets.Chat.rows.some(r => r[3] === "hq" && /📣 Joe: =Draft is Aug 29 · State College/.test(r[4])), "announcement posted in league chat");
  ok(e.mails.slice(m0).some(m => m.to === "glen@example.com" && /📣 =Draft is Aug 29/.test(m.s)), "owners with announcements on get the email");
  x = e.post({ action: "votes", token: glen });
  ok(x.ok && x.board.length === 1 && x.board[0].by === "reilly" && x.boardDays.join() === "1,3,7,14", "the board rides on the votes read Home makes");
  x = e.post({ action: "announceoff", token: mike, id: x.board[0].id });
  ok(x.ok && x.board.length === 0 && e.post({ action: "votes", token: glen }).board.length === 0, "take it down (Mike, from Joe's view)");
  e.sheets.Board.rows.push(["AOLD", new Date(Date.now() - 9 * 864e5), "reilly", "Old", "", new Date(Date.now() - 2 * 864e5), "on", new Date()]); // past its days
  ok(e.post({ action: "votes", token: glen }).board.length === 0, "expired announcements drop off Home");
  // passphrase requests: no sign-in, known owners only, one per 6 h, ops emailed, closed by making a new one
  const m1 = e.mails.length;
  ok(!e.post({ action: "passreq", owner: "nobody" }).ok, "passphrase request needs a real owner");
  x = e.post({ action: "passreq", owner: "smith", note: "new phone" });
  ok(x.ok && !x.again && e.sheets.Requests.rows.length === 2, "owner asks from the sign-in screen (no token)");
  ok(e.mails.slice(m1).some(m => /Matt needs a passphrase/.test(m.s) && /new phone/.test(m.b) && /#ops/.test(m.b)), "ops emailed with the note + desk link");
  ok(e.post({ action: "passreq", owner: "smith" }).again === true && e.sheets.Requests.rows.length === 2, "asking twice in 6 h doesn't pile up");
  e.post({ action: "passreq", owner: "moyer" });
  x = e.post({ action: "desk", token: mike });
  ok(x.requests.length === 2 && x.requests[0].owner === "smith" && x.requests[0].note === "new phone", "requests on the Ops desk");
  ok(e.post({ action: "desk", token: joe }).requests.length === 0, "Joe's desk doesn't carry them");
  e.post({ action: "issue", token: mike, owner: "smith" });
  x = e.post({ action: "desk", token: mike }); ok(x.requests.length === 1 && x.requests[0].owner === "moyer", "making a new passphrase closes his request");
  ok(e.post({ action: "reqdone", token: joe, id: x.requests[0].id }).error === "Ops only", "only ops dismisses");
  x = e.post({ action: "reqdone", token: mike, id: x.requests[0].id }); ok(x.ok && x.requests.length === 0, "✕ dismisses one");
}
// ⚡ Shared row cache (logic.js rcRead_): reads come from cache, writes bump the tab's generation, Dates survive
{ const e = makeEnv({ ESPN_S2: "abc", SWID: "{X}" }, espnOk); e.M.menuCheck(); const mike = e.post({ action: "login", pin: (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[e.alerts.length - 1]) || [])[1] }).token;
  e.post({ action: "chatsend", token: mike, room: "league", text: "first" }); e.post({ action: "chat", token: mike, room: "league" });
  const g0 = e.cache["g:Chat"];
  ok(Object.keys(e.cache).some(k => /^r:Owners:/.test(k)) && Object.keys(e.cache).some(k => /^r:Chat:/.test(k)), "hot tabs land in the row cache");
  const cs = e.post({ action: "chatsend", token: mike, room: "league", text: "cache check" });
  ok(cs.ok && g0 && e.cache["g:Chat"] !== g0, "a write bumps the tab's generation");
  ok(e.post({ action: "chat", token: mike, room: "league" }).msgs.some(m => m.text === "cache check"), "next read sees the write (no stale rows)");
  const k = Object.keys(e.cache).find(x => x === "r:Chat:" + e.cache["g:Chat"] + ":0");
  ok(k && /\{"\$d":\d+\}/.test(e.cache[k]), "Dates kept as {$d} in the cache");
  ok(e.post({ action: "me", token: mike }).ok, "sign-in check works from cached Owners"); }

// 6z · 🗓️ Schedule (mod_sched): swap teams between games → one LM POST /schedule (test league only), read back; locks + guards
{
  // test league: 4 teams; Week 12 final, Week 13 in progress, Week 14 open (2 games each)
  const S = [
    { id: 21, matchupPeriodId: 12, winner: "HOME", home: { teamId: 1, totalPoints: 100 }, away: { teamId: 2, totalPoints: 90 } },
    { id: 22, matchupPeriodId: 12, winner: "AWAY", home: { teamId: 3, totalPoints: 80 }, away: { teamId: 4, totalPoints: 95 } },
    { id: 31, matchupPeriodId: 13, winner: "UNDECIDED", home: { teamId: 1, totalPoints: 30 }, away: { teamId: 3, totalPoints: 22 } },
    { id: 32, matchupPeriodId: 13, winner: "UNDECIDED", home: { teamId: 2, totalPoints: 10 }, away: { teamId: 4, totalPoints: 12 } },
    { id: 41, matchupPeriodId: 14, winner: "UNDECIDED", playoffTierType: "NONE", home: { teamId: 1, adjustment: 2.5, adjustmentReason: "ruling" }, away: { teamId: 4 } },
    { id: 42, matchupPeriodId: 14, winner: "UNDECIDED", playoffTierType: "NONE", home: { teamId: 2 }, away: { teamId: 3 } }];
  const posts = []; let refuseMin = false, lie = false;
  const mock = (url, o) => {
    const res = (code, b) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(b) });
    if (o && o.method === "post") {
      ok(/lm-api-writes.*leagues\/1115796811\/schedule$/.test(url), "schedule write goes only to the test league's /schedule");
      const b = JSON.parse(o.payload); posts.push(b);
      if (refuseMin && !("matchupPeriodId" in b[0])) return res(400, { messages: ["bad shape"] });
      if (!lie) b.forEach(r => { const g = S.find(x => x.id === r.id); if (r.home) g.home = Object.assign({}, r.home); if (r.away) g.away = Object.assign({}, r.away); });
      return res(200, {});
    }
    return res(200, { scoringPeriodId: 13, status: { currentMatchupPeriod: 13, latestScoringPeriod: 13 }, settings: { name: "Testing MAFFL HQ", scheduleSettings: { matchupPeriodCount: 14 } },
      teams: [1, 2, 3, 4].map(id => ({ id, name: "Test " + id, owners: id === 3 ? ["{XYZ}"] : ["{OTHER}"], roster: { entries: [] } })), schedule: JSON.parse(JSON.stringify(S)) });
  };
  const w = makeEnv({ ESPN_S2: "abc", SWID: "XYZ" }, mock);
  w.M.menuCheck(); const mp = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(w.alerts[0]) || [])[1];
  const wm = w.post({ action: "login", pin: mp }).token;
  const wj = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "reilly" }).phrase }).token;
  const ws = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "smith" }).phrase }).token;
  ok(w.post({ action: "sched", token: ws }).ok === false, "schedule is commish/ops only");
  let d = w.post({ action: "sched", token: wj });
  const st = k => d.weeks.find(x => x.wk === k).state;
  ok(d.ok && d.cur === 13 && d.teams.find(t => t.id === 3).owner === "murello" && st(12) === "locked" && st(13) === "live" && st(14) === "open", "Joe reads the schedule: Wk 12 locked, 13 live, 14 open; Mike's ESPN team = Mike");
  const base = wk => d.games.filter(g => g.wk === wk).map(g => g.id + ":" + (g.home == null ? "-" : g.home) + ":" + (g.away == null ? "-" : g.away));
  // swap: Wk 14 1v4, 2v3 → 1v3, 2v4
  const swap = { action: "schedsave", token: wj, week: 14, base: base(14), games: [{ id: 41, home: 1, away: 3 }, { id: 42, home: 2, away: 4 }] };
  ok(/writes are off/.test(w.post(swap).error) && !posts.length, "writes off: nothing sent");
  w.post({ action: "espnwrites", token: wm, on: true });
  ok(/two games/.test(w.post(Object.assign({}, swap, { games: [{ id: 41, home: 1, away: 3 }, { id: 42, home: 3, away: 4 }] })).error), "a team can't be in two games");
  ok(/stay in it/.test(w.post(Object.assign({}, swap, { games: [{ id: 41, home: 1, away: 3 }, { id: 42, home: 2, away: 9 }] })).error), "teams can't come or go");
  ok(/in the books/.test(w.post(Object.assign({}, swap, { week: 12, base: base(12), games: [{ id: 21, home: 1, away: 3 }, { id: 22, home: 2, away: 4 }] })).error), "a week with a final game is locked");
  let r = w.post(Object.assign({}, swap, { week: 13, base: base(13), games: [{ id: 31, home: 1, away: 2 }, { id: 32, home: 3, away: 4 }] }));
  ok(r.live === true && !posts.length, "the week in progress needs an explicit OK");
  ok(w.post(Object.assign({}, swap, { base: ["41:1:2", "42:4:3"] })).stale === true, "refused when ESPN changed since the phone loaded it");
  refuseMin = true; r = w.post(swap);
  ok(r.ok && r.after === "Mike @ Joe · Glen @ Al", "Joe swaps Week 14 → ESPN, read back ✓ (" + r.after + ")");
  ok(posts.length === 2 && !("matchupPeriodId" in posts[0][0]) && posts[1][0].matchupPeriodId === 14 && w.props.ESPN_SCHED_SHAPE === "full", "refused shape → next shape; the one that works is remembered");
  ok(posts[1].length === 2 && posts[1].find(x => x.id === 41).home.adjustment === 2.5 && posts[1].find(x => x.id === 41).away.teamId === 3, "only changed games sent; a team keeps its own adjustment");
  ok(S.find(x => x.id === 41).away.teamId === 3 && S.find(x => x.id === 42).away.teamId === 4, "ESPN's Week 14 changed");
  ok(w.post(swap).stale === true, "a double tap can't apply twice: ESPN changed since the phone loaded it");
  d = w.post({ action: "sched", token: wm });
  r = w.post(Object.assign({}, swap, { token: wm, base: base(14), games: [{ id: 41, home: 1, away: 4 }, { id: 42, home: 2, away: 3 }] }));
  ok(r.wait > 0 && !r.ok && posts.length === 2, "⏳ a second save inside 8 s comes back { wait } (the app re-sends it); nothing sent");
  delete w.cache["eg:sched:14"];
  ok(w.post(Object.assign({}, swap, { token: wm, base: base(14), games: [{ id: 41, home: 1, away: 3 }, { id: 42, home: 2, away: 4 }] })).same === true, "no changes: nothing sent");
  lie = true; r = w.post(Object.assign({}, swap, { token: wm, base: base(14), games: [{ id: 41, home: 3, away: 1 }, { id: 42, home: 2, away: 4 }] }));
  ok(r.ok === false && r.espn === "mismatch", "ESPN says 200 but reads back different → flagged, not trusted");
  const tab = w.sheets.Schedule.rows;
  ok(tab.length === 3 && tab[1][7] === "done" && tab[2][7] === "mismatch" && w.sheets.EspnLog.rows.filter(x => x[2] === "schedule").length === 3, "every save on the Schedule tab + every write in the ESPN log");
  ok(!(w.sheets.Chat && w.sheets.Chat.rows.some(x => /schedule change/.test(x[4]))), "test league: nothing posted to league chat");
  ok(w.post({ action: "sched", token: wm }).log.length === 2, "the desk shows the change history");
}

// 6z2 · 📅 Season plan (mod_sched): the app's own generator (index.html <seasonGen>) → plansave (rule check) → Joe approves → planwrite
{
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const genSrc = html.slice(html.indexOf("// <seasonGen>"), html.indexOf("// </seasonGen>"));
  const seasonGen = new Function(genSrc + "\nreturn seasonGen;")();
  const SEED = [["reilly","Reeling RaMPaGe"],["murello","Bad Attitude Gang"],["farrington","Farrington's FREELANCERS"],["glen","Fluff Muffins"],["chappie","BlaKK BoCCes"],["sikora","The Gunz"],
    ["hoosier","Hoosier's Dynamos"],["patel","Cheater's Streakers"],["salerno","Ween's Machine"],["moyer","Kimble's Finast"],["bucher","Los Beasters Big Sky"],["smith","Tijuana Trojans"]];
  const divs = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11]].map(d => d.map(i => SEED[i][0]));
  let okAll = true; for (let k = 0; k < 40; k++) { if (!seasonGen(divs, k % 2 ? "wk4" : "shootout")) okAll = false; }
  ok(okAll, "the app's generator builds a season every time (40 tries, both formats)");
  const g = seasonGen(divs, "shootout");
  // a 12-team league = the real SPL at launch: WRITE_LEAGUE = READ_LEAGUE, live mode
  const live = src.replace("var WRITE_LEAGUE = 1115796811;", "var WRITE_LEAGUE = 19583;").replace('var TRADE_MODE = "test";', 'var TRADE_MODE = "live";');
  const S = []; let id = 100, finalW1 = false; const posts = [];
  for (let wk = 1; wk <= 14; wk++) for (let i = 0; i < 6; i++) S.push({ id: id++, matchupPeriodId: wk, winner: "UNDECIDED", playoffTierType: "NONE", home: { teamId: i + 1 }, away: { teamId: i + 7 } });
  const mock = (url, o) => {
    const res = (code, b) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(b) });
    if (o && o.method === "post") { ok(/leagues\/19583\/schedule$/.test(url), "season write → /schedule"); const b = JSON.parse(o.payload); posts.push(b);
      b.forEach(r => { const x = S.find(y => y.id === r.id); x.home = r.home; x.away = r.away; }); return res(200, {}); }
    if (finalW1) S.filter(x => x.matchupPeriodId === 1).forEach(x => { x.winner = "HOME"; });
    return res(200, { scoringPeriodId: 1, status: { currentMatchupPeriod: 1 }, settings: { name: "SPL", scheduleSettings: { matchupPeriodCount: 14 } },
      teams: SEED.map((t, i) => ({ id: i + 1, name: t[1], owners: ["{O" + i + "}"], record: { overall: {} }, roster: { entries: [] } })), schedule: JSON.parse(JSON.stringify(S)) });
  };
  const w = makeEnv({ ESPN_S2: "abc", SWID: "XYZ", ESPN_WRITES: "on" }, mock, live);
  w.M.menuCheck(); const mp = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(w.alerts[0]) || [])[1];
  const wm = w.post({ action: "login", pin: mp }).token;
  const wj = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "reilly" }).phrase }).token;
  const ws = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "smith" }).phrase }).token;
  let d = w.post({ action: "sched", token: wm });
  ok(d.ok && d.ready.ok === true && d.plans.length === 0, "12-team league, nothing played: ready for a season write");
  ok(w.post({ action: "plansave", token: ws, season: 2026, fmt: "shootout", divs, weeks: g.weeks }).ok === false, "only the commish desk keeps a plan");
  const broken = JSON.parse(JSON.stringify(g.weeks)); broken[5][0] = [broken[5][0][0], broken[5][1][0]];
  ok(/twice|bad game/.test(w.post({ action: "plansave", token: wm, season: 2026, fmt: "shootout", divs, weeks: broken }).error), "the backend's rule check refuses a broken season");
  const noDiv = JSON.parse(JSON.stringify(g.weeks)); noDiv.pop(); noDiv.push(g.weeks[0]);
  ok(/should meet twice|never plays/.test(w.post({ action: "plansave", token: wm, season: 2026, fmt: "shootout", divs, weeks: noDiv }).error || ""), "…and one that breaks the division rule");
  let r = w.post({ action: "plansave", token: wm, season: 2026, fmt: "shootout", divs, weeks: g.weeks });
  ok(r.ok && r.plans[0].status === "draft", "Mike keeps the generated season → waits on Joe");
  ok(/approves it first/.test(w.post({ action: "planwrite", token: wm, pid: r.pid }).error), "no ESPN write before Joe's OK");
  r = w.post({ action: "planok", token: wj, pid: r.pid }); ok(r.ok && r.plans[0].status === "approved" && r.plans[0].approvedBy === "reilly", "Joe approves");
  const pid = r.plans[0].pid;
  ok(w.mails.some(m => /Joe approved the 2026 schedule/.test(m.s)), "ops hears Joe approved it");
  r = w.post({ action: "planwrite", token: wj, pid });
  ok(r.ok && r.plans[0].status === "written" && posts.length === 1 && posts[0].length > 0, "one ESPN call writes the season (" + (r.changed || 0) + " games changed), read back ✓");
  const tOf = {}; SEED.forEach((t, i) => { tOf[t[0]] = i + 1; });
  ok(g.weeks.every((wk, i) => wk.every(p => S.some(x => x.matchupPeriodId === i + 1 && x.home.teamId === tOf[p[0]] && x.away.teamId === tOf[p[1]]))), "ESPN's 14 weeks now match the plan game for game, home and away");
  ok(w.sheets.Schedule.rows.slice(-1)[0][7] === "done" && w.sheets.Chat.rows.some(x => /2026 schedule is set/.test(x[4])), "Schedule tab row + one league chat line (live)");
  ok(/Already on ESPN/.test(w.post({ action: "planwrite", token: wj, pid }).error), "a written season can't be sent twice");
  finalW1 = true; d = w.post({ action: "sched", token: wm });
  ok(d.ready.ok === false && /started/.test(d.ready.why), "once a game is final, season writes are closed (preseason only)");
  // test league (4 teams): plans can be built and approved, but ESPN can't take a 12-team season
  const t = makeEnv({ ESPN_S2: "abc", SWID: "XYZ", ESPN_WRITES: "on" }, (u) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ status: { currentMatchupPeriod: 13 }, settings: {}, teams: [1, 2, 3, 4].map(i => ({ id: i, name: "T" + i, owners: [] })), schedule: [] }) }));
  t.M.menuCheck(); const tm = t.post({ action: "login", pin: (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(t.alerts[0]) || [])[1] }).token;
  ok(/4 teams/.test(t.post({ action: "sched", token: tm }).ready.why), "test league: says why a season write can't go there");
}

// 6z2b · 🏈 ESPN controls + 🛠️ Fix a team (mod_fix): LM lineup / add / drop / trade on the write league, read back; past-deadline override
{
  const P = (id, name, pos, slots, slot, extra) => Object.assign({ playerId: id, lineupSlotId: slot, playerPoolEntry: { lineupLocked: false, rosterLocked: false,
    player: { id, fullName: name, defaultPositionId: pos, eligibleSlots: slots, stats: [] } } }, extra || {});
  const R = { 1: [P(101, "Qb One", 1, [0, 7, 20, 21], 0), P(102, "Rb One", 2, [2, 3, 23, 7, 20, 21], 2), P(103, "Rb Two", 2, [2, 3, 23, 7, 20, 21], 20)],
              2: [P(201, "Qb Two", 1, [0, 7, 20, 21], 0), P(202, "Wr Two", 3, [4, 3, 5, 23, 7, 20, 21], 4)], 3: [], 4: [] };
  R[1][2].playerPoolEntry.rosterLocked = true; // Rb Two's game has started
  const posts = []; let refuse = null;
  const mock = (url, o) => {
    const res = (code, b) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(b) });
    if (o && o.method === "post") {
      ok(/lm-api-writes.*leagues\/1115796811\/transactions\/$/.test(url), "fix writes go only to the test league's /transactions/");
      const b = JSON.parse(o.payload); posts.push(b);
      if (refuse && refuse(b)) return res(409, { messages: ["Trade deadline has passed"] });
      b.items.forEach(it => {
        const from = it.fromTeamId || b.teamId, to = it.toTeamId;
        if (it.type === "LINEUP") R[b.teamId].find(e => e.playerId === it.playerId).lineupSlotId = it.toLineupSlotId;
        if (it.type === "DROP") R[from] = R[from].filter(e => e.playerId !== it.playerId);
        if (it.type === "ADD") R[to].push(P(it.playerId, "Free " + it.playerId, 3, [4, 3, 23, 20, 21], 20));
        if (it.type === "TRADE") { const e = R[from].find(x => x.playerId === it.playerId); R[from] = R[from].filter(x => x !== e); e.lineupSlotId = 20; R[to].push(e); } });
      return res(200, {});
    }
    if (/kona_player_info/.test(url)) { ok(/x-fantasy-filter/i.test(Object.keys((o && o.headers) || {}).join()), "free-agent search sends ESPN's filter header");
      return res(200, { players: [{ id: 901, status: "FREEAGENT", player: { id: 901, fullName: "Free Agent Guy", defaultPositionId: 3 } }, { id: 902, status: "WAIVERS", player: { id: 902, fullName: "Other Name", defaultPositionId: 2 } }] }); }
    return res(200, { scoringPeriodId: 13, status: { currentMatchupPeriod: 13, latestScoringPeriod: 13 },
      settings: { name: "My 2026 League", rosterSettings: { lineupSlotCounts: { 0: 1, 2: 1, 4: 1, 23: 1, 20: 6, 21: 1 } }, tradeSettings: { deadlineDate: 0 } },
      teams: [1, 2, 3, 4].map(id => ({ id, name: "Test " + id, owners: id === 1 ? ["{XYZ}"] : ["{OTHER}"], roster: { entries: JSON.parse(JSON.stringify(R[id])) } })) });
  };
  const w = makeEnv({ ESPN_S2: "abc", SWID: "XYZ", ESPN_WRITES: "on" }, mock);
  w.M.menuCheck(); const mp = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(w.alerts[0]) || [])[1];
  const wm = w.post({ action: "login", pin: mp }).token;
  const wj = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "reilly" }).phrase }).token;
  const ws = w.post({ action: "login", pin: w.post({ action: "issue", token: wm, owner: "smith" }).phrase }).token;
  ok(w.post({ action: "fix", token: ws }).ok === false && w.post({ action: "espnhub", token: ws }).ok === false, "Fix a team + ESPN controls are commish/ops only");
  const hub = w.post({ action: "espnhub", token: wj });
  ok(hub.ok && hub.league === 1115796811 && hub.writes === true && hub.can.some(c => /Fix a team/.test(c[1])), "Joe's 🏈 ESPN controls: where writes go, switch, what the app can do");
  ok(w.post({ action: "espnlog", token: wj }).ok, "Joe can open 📜 Every ESPN write");
  let d = w.post({ action: "fix", token: wj, team: 1 });
  ok(d.ok && d.sp === 13 && d.teams.find(t => t.id === 1).owner === "murello" && d.slots.map(s => s.name).join() === "QB,RB,WR,FLEX" && d.roster.length === 3, "Joe reads Mike's test team: Week 13, slots, roster");
  const fx = (b, tok) => w.post(Object.assign({ action: "fixdo", token: tok || wj, team: 1, sp: d.sp, sig: d.sig }, b));
  ok(/can't play WR/.test(fx({ act: "move", items: [{ pid: 101, to: 4 }] }).error) && !posts.length, "a QB can't go to WR; nothing sent");
  ok(/Too many players at FLEX/.test(fx({ act: "move", items: [{ pid: 102, to: 23 }, { pid: 103, to: 23 }] }).error), "slot counts are checked");
  let r = fx({ act: "move", items: [{ pid: 102, to: 20 }, { pid: 103, to: 2 }], note: "ruling" });
  ok(r.ok && posts[0].type === "ROSTER" && posts[0].isLeagueManager && posts[0].memberId === "{XYZ}" && posts[0].items.length === 2 && posts[0].items[1].toLineupSlotId === 2, "swap Rb One ⇄ Rb Two: one LM lineup move, read back ✓");
  ok(fx({ act: "drop", pid: 102 }).stale === true && posts.length === 1, "the old view is refused (ESPN changed since): a double tap can't apply twice");
  delete w.cache["eg:fix:1"]; d = w.post({ action: "fix", token: wj, team: 1 });
  ok(/game has started/.test(fx({ act: "drop", pid: 103 }).error), "a player whose game started can't be dropped");
  r = fx({ act: "drop", pid: 102 });
  ok(r.ok && posts[1].items[0].type === "DROP" && !R[1].some(e => e.playerId === 102), "drop: LM ROSTER drop, read back ✓");
  d = w.post({ action: "fix", token: wj, team: 1 });
  ok(fx({ act: "add", pid: 901, name: "Free Agent Guy" }).wait > 0 && posts.length === 2, "⏳ a second write on the same team inside 8 s waits (the app re-sends it)");
  delete w.cache["eg:fix:1"]; d = w.post({ action: "fix", token: wj, team: 1 });
  const found = w.post({ action: "fixfind", token: wj, q: "free agent" });
  ok(found.ok && found.players.length === 1 && found.players[0].pid === 901, "free-agent search by name");
  r = fx({ act: "add", pid: 901, name: "Free Agent Guy" });
  ok(r.ok && posts[2].type === "FREEAGENT" && posts[2].items[0].toTeamId === 1 && R[1].some(e => e.playerId === 901), "add: LM free-agent add (no waivers), read back ✓");
  delete w.cache["eg:fix:1"]; d = w.post({ action: "fix", token: wj, team: 1 });
  let o = w.post({ action: "fix", token: wj, team: 2 });
  r = fx({ act: "trade", other: 2, osig: o.sig, give: [901], get: [202] });
  ok(r.ok && posts[3].type === "TRADE_PROPOSAL" && posts[3].executionType === "EXECUTE" && R[1].some(e => e.playerId === 202) && R[2].some(e => e.playerId === 901), "🤝 commish trade: one TRADE_PROPOSAL + EXECUTE, read back ✓");
  delete w.cache["eg:fix:1"]; d = w.post({ action: "fix", token: wj, team: 1 }); o = w.post({ action: "fix", token: wj, team: 2 });
  refuse = b => b.type === "TRADE_PROPOSAL";
  r = fx({ act: "trade", other: 2, osig: o.sig, give: [202], get: [901] });
  ok(!r.ok && r.deadline === true && /Nothing changed/.test(r.error), "past the deadline ESPN refuses: the app offers the override");
  ok(/Give the reason/.test(fx({ act: "tradeover", other: 2, osig: o.sig, give: [202], get: [901] }).error), "the override needs a reason");
  delete w.cache["eg:fix:1"]; const n0 = posts.length;
  r = fx({ act: "tradeover", other: 2, osig: o.sig, give: [202], get: [901], note: "Joe's ruling" });
  ok(r.ok && posts.length === n0 + 4 && R[2].some(e => e.playerId === 202) && R[1].some(e => e.playerId === 901), "override: 2 drops + 2 adds, players where they belong");
  const lg = w.sheets.EspnLog.rows.map(x => x[2]);
  ok(lg.filter(k => k === "fix-override").length === 4 && lg.includes("fix-move") && lg.includes("fix-trade"), "every fix write is in the EspnLog (kind fix-…)");
  w.props.ESPN_WRITES = "off"; delete w.cache["eg:fix:1"]; d = w.post({ action: "fix", token: wj, team: 1 });
  ok(/writes are off/.test(fx({ act: "drop", pid: 202 }).error), "writes off: nothing sent");
}

// 6z3 · 📨 Desk nudge (mod_nudge): Mike previews + sends Joe one email of what's waiting on his desk
{
  const n = makeEnv({ ESPN_S2: "abc", SWID: "XYZ" }, espnOk);
  n.M.menuCheck(); const nm = n.post({ action: "login", pin: (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(n.alerts[0]) || [])[1] }).token;
  const nj = n.post({ action: "login", pin: n.post({ action: "issue", token: nm, owner: "reilly" }).phrase }).token;
  ok(n.post({ action: "nudge", token: nj }).ok === false, "nudge: ops only");
  n.post({ action: "savesettings", token: nm, email: "mike@example.com", notify: {} });
  let d = n.post({ action: "nudge", token: nm });
  ok(d.ok && d.owner === "reilly" && d.items.n === d.items.qs.length && d.items.qs.length > 0 && d.email === "" && d.auto === false, "nudge peek: Joe, his open questions, no email yet, auto off");
  d = n.post({ action: "nudge", token: nm, op: "preview", note: "Got 2 minutes? <b>hi</b>", news: [{ t: "📈 Series lead chart", s: "new", go: "rivalry" }] });
  ok(d.ok && /questions? from Mike/.test(d.subject) && /Mike has \d+ questions? for you/.test(d.html) && /#joe/.test(d.html) && /Series lead chart/.test(d.html) && /&lt;b&gt;hi/.test(d.html) && !/<b>hi/.test(d.html), "nudge preview: subject + questions + deep link + what's new, note escaped");
  const m0 = n.mails.length;
  ok(/no email/.test(n.post({ action: "nudge", token: nm, op: "send" }).error) && n.mails.length === m0, "nudge send: no address on file → asks for one, nothing sent");
  d = n.post({ action: "nudge", token: nm, op: "send", to: "joe@example.com", save: true, alerts: true });
  ok(d.ok && d.sent && n.mails.length === m0 + 1 && n.mails[m0].to === "joe@example.com" && /Waiting on your desk/.test(n.mails[m0].s), "nudge sent to the typed address");
  ok(n.mails[m0].cc === "mike@example.com" && n.mails[m0].replyTo === "mike@example.com", "Mike CC'd + reply-to on every nudge");
  d = n.post({ action: "nudge", token: nm });
  ok(d.email === "joe@example.com" && d.alertsOn === true && d.last && d.last.how === "desk", "address saved to Joe's Settings + desk alerts on + last nudge kept");
  ok(n.post({ action: "nudge", token: nm, op: "send" }).again === true && n.mails.length === m0 + 1, "a second send within hours asks first");
  ok(n.post({ action: "nudge", token: nm, op: "send", again: true }).sent && n.mails.length === m0 + 2, "…and sends when Mike says so");
  ok(!JSON.stringify(n.props).includes("joe@example.com"), "address lives in the Owners tab only, not script properties");
  ok(n.post({ action: "nudge", token: nm, op: "auto", on: true }).auto === true, "auto nudge switch");
}

// 7 · size limit for the loader cache
ok(src.length < 90000, "logic.js under 90 KB (" + src.length + ")");
Object.keys(parts).forEach(n => ok(parts[n].length < 90000, n + ".js under 90 KB (" + parts[n].length + ")"));
ok(partFetches > 0, "core loaded its parts (" + Object.keys(parts).join(", ") + ")");

// Parts share one scope: two top-level functions with the same name silently overwrite each other
// (11/29: mod_keepers' csv_ parser replaced the backup's csv_ writer and the Sheet backup failed).
// 🔒 ESPN read-only lock (Mike 12/16): with the shipped logic.js nothing writes to ESPN, even with the Ops switch property on
{
  ok(/var ESPN_READ_ONLY = true;/.test(srcLive), "logic.js ships with ESPN read-only");
  const e = makeEnv({ ESPN_S2: "abc", SWID: "{X}", ESPN_WRITES: "on" }, espnOk, srcLive); e.M.menuCheck();
  const mike = e.post({ action: "login", pin: (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[e.alerts.length - 1]) || [])[1] }).token;
  const r = e.post({ action: "espnwrites", token: mike, on: true });
  ok(r.ok === false && /read-only/.test(r.error) && r.writes === false, "read-only: the Ops switch can't turn ESPN writes on");
  ok(e.post({ action: "espnwrites", token: mike, on: false }).writes === false, "read-only: switching off still works");
}
{ const seen = {}, dup = [];
  [["logic", src]].concat(Object.keys(parts).map(k => [k, parts[k]])).forEach(([f, t]) =>
    (t.match(/^function [A-Za-z0-9_$]+/gm) || []).forEach(m => { const n = m.slice(9); if (seen[n]) dup.push(n + " (" + seen[n] + " + " + f + ")"); else seen[n] = f; }));
  ok(!dup.length, "no function name defined twice across backend parts" + (dup.length ? ": " + dup.join(", ") : "")); }
console.log(fails ? "\n" + fails + " FAILED" : "\nall passed"); process.exit(fails ? 1 : 0);
