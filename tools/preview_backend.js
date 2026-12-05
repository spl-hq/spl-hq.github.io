// 🖥️📱 Local preview backend (Mike 11/29): the real backend (logic.js + parts) on the smoke test's mocked Apps Script + ESPN, served on :8766.
// Run: node tools/preview_backend.js & python3 tools/preview_shots.py OUT home,match,team desk,phone  (signs in as Mike; screenshots any screen)
const fs = require("fs"), path = require("path"), http = require("http");
const ROOT = process.argv[2] || path.join(__dirname, ".."); const smoke = fs.readFileSync(path.join(ROOT, "tests/backend_smoke.js"), "utf8");
const head = smoke.slice(0, smoke.indexOf("// 1 · no cookies")).replace(/__dirname/g, JSON.stringify(path.join(ROOT, "tests")));
const env = new Function("require", head + "\nreturn { makeEnv, espnOk };")(require);
// 🗓️ The test league's schedule (mod_sched): 4 teams, 14 weeks + 2 playoff weeks; Wk 1–12 final, 13 being played. POST /schedule applies.
const SCHED = []; let gid = 1; const PAIRS = [[[1, 2], [3, 4]], [[1, 3], [2, 4]], [[1, 4], [2, 3]]];
for (let wk = 1; wk <= 16; wk++) (PAIRS[wk % 3]).forEach(([h, a]) => SCHED.push({ id: gid++, matchupPeriodId: wk, playoffTierType: wk > 14 ? "WINNERS_BRACKET" : "NONE",
  winner: wk < 13 ? "HOME" : "UNDECIDED", home: { teamId: h, totalPoints: wk <= 13 ? 80 + (gid * 7) % 50 + .4 : 0 }, away: { teamId: a, totalPoints: wk <= 13 ? 75 + (gid * 11) % 50 + .2 : 0 } }));
// 🛠️ Fix a team (mod_fix): 4 test teams with full rosters + lineup slots (Week 13).
const PL = ["Josh Allen|1|0", "Bijan Robinson|2|2", "Saquon Barkley|2|2", "Ja'Marr Chase|3|4", "CeeDee Lamb|3|4", "Sam LaPorta|4|6", "Puka Nacua|3|23", "Eagles D/ST|16|16", "Jake Elliott|5|17",
  "Jared Goff|1|20", "Rachaad White|2|20", "Jayden Reed|3|20", "Dalton Kincaid|4|20", "Tank Dell|3|21"];
const ELIG = { 1: [0, 7, 20, 21], 2: [2, 3, 23, 7, 20, 21], 3: [4, 3, 5, 23, 7, 20, 21], 4: [6, 5, 23, 7, 20, 21], 5: [17, 20, 21], 16: [16, 20, 21] };
const ROS = id => PL.map((x, i) => { const [n, pos, slot] = x.split("|"); return { playerId: id * 100 + i, lineupSlotId: +slot, playerPoolEntry: { lineupLocked: i < 3, rosterLocked: false,
  player: { id: id * 100 + i, fullName: id === 3 ? n : n.split(" ")[0] + " " + ["", "A", "B", "C", "D"][id] + n.split(" ").slice(1).join(" ").toLowerCase(), defaultPositionId: +pos, eligibleSlots: ELIG[pos],
    injuryStatus: i === 4 ? "QUESTIONABLE" : "ACTIVE", stats: [{ scoringPeriodId: 13, statSourceId: 0, appliedTotal: 3 + (i * 7.3) % 25 }] } } }; });
const espnPrev = (url, o) => {
  if (/1115796811/.test(url) && /mRoster/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ scoringPeriodId: 13, status: { currentMatchupPeriod: 13, latestScoringPeriod: 13 },
    settings: { name: "My 2026 League", rosterSettings: { lineupSlotCounts: { 0: 1, 2: 2, 4: 2, 6: 1, 23: 1, 16: 1, 17: 1, 20: 7, 21: 1 }, positionLimits: {} } },
    teams: [1, 2, 3, 4].map(id => ({ id, location: ["", "Reeling", "Farrington's", "Bad Attitude", "Fluff"][id], nickname: ["", "RaMPaGe", "FREELANCERS", "Gang", "Muffins"][id], owners: id === 3 ? ["{XYZ}"] : ["{OTHER}"], roster: { entries: ROS(id) } })) }) };
  if (/1115796811/.test(url) && o && o.method === "post" && /\/schedule$/.test(url)) { JSON.parse(o.payload).forEach(r => { const g = SCHED.find(x => x.id === r.id); if (r.home) g.home = r.home; if (r.away) g.away = r.away; });
    return { getResponseCode: () => 200, getContentText: () => "{}" }; }
  if (/1115796811/.test(url) && /mMatchupScore/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ status: { currentMatchupPeriod: 13 },
    settings: { name: "Testing MAFFL HQ", scheduleSettings: { matchupPeriodCount: 14 } }, schedule: SCHED,
    teams: [1, 2, 3, 4].map(id => ({ id, location: ["", "Reeling", "Farrington's", "Bad Attitude", "Fluff"][id], nickname: ["", "RaMPaGe", "FREELANCERS", "Gang", "Muffins"][id], owners: id === 3 ? ["{XYZ}"] : ["{O}"] })) }) };
  return env.espnOk(url, o);
};
const e = env.makeEnv({ ESPN_S2: "abc", SWID: "XYZ", ESPN_WRITES: "on" }, espnPrev);
e.M.menuCheck(); const phrase = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[0]) || [])[1];
const mike = e.post({ action: "login", pin: phrase });
const joeP = e.post({ action: "issue", token: mike.token, owner: "reilly" }).phrase; const joe = e.post({ action: "login", pin: joeP });
fs.writeFileSync("/tmp/splhq_preview_tokens.json", JSON.stringify({ mike: { token: mike.token, me: mike.me }, joe: { token: joe.token, me: joe.me } }));
http.createServer((req, res) => { let b = ""; req.on("data", c => b += c); req.on("end", () => {
  let out; try { const u = new URL(req.url, "http://x");
    out = req.method === "POST" ? e.post(JSON.parse(b)) : e.get(Object.fromEntries(u.searchParams)); } catch (x) { out = { ok: false, error: String(x) }; }
  res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }); res.end(JSON.stringify(out)); }); })
  .listen(8766, () => console.log("backend on 8766"));
