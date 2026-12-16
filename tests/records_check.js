// 🔒 League records behind sign-in (mod_records). Run: node tests/records_check.js
// Uses the smoke test's mocked Apps Script (lines before its first test), so it runs the real logic.js + parts from the working tree.
"use strict";
const fs = require("fs"), path = require("path");
const smoke = fs.readFileSync(path.join(__dirname, "backend_smoke.js"), "utf8");
const head = smoke.slice(0, smoke.indexOf("let e = makeEnv({}, espnOk);"));
const H = new Function("require", "__dirname", "process", head.replace(/^"use strict";/m, "") + "\nreturn { makeEnv, espnOk };")(require, __dirname, process);
let fails = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

// raw GitHub, faked: the public repo serves made-up records (the real ones left this repo 12/16; no league data in a public test);
// the private repo answers PRIV.code with PRIV.body
const PRIV = { code: 404, body: "", calls: 0, auth: "" }, PUB = { calls: 0 };
const FAKE = {
  "league-data.js": "// test\nvar LEAGUE_DATA = " + JSON.stringify({ generated: "2026-12-16T00:00+00:00", owners: Array.from({ length: 12 }, (_, i) => ({ id: "o" + i, name: "Owner " + i })) }) + ";\n",
  "player-history.js": "// test\nvar PLAYER_HISTORY = " + JSON.stringify({ d: Array.from({ length: 150 }, (_, i) => [2020, "Player " + i]) }) + ";\n"
};
const net = (url, o) => {
  let m = /raw\.githubusercontent\.com\/spl-hq\/spl-hq-data\/main\/([\w.-]+)\?/.exec(url);
  if (m) { PRIV.calls++; PRIV.auth = ((o && o.headers) || {}).Authorization || ""; return { getResponseCode: () => PRIV.code, getContentText: () => PRIV.body }; }
  m = /raw\.githubusercontent\.com\/spl-hq\/spl-hq\.github\.io\/main\/((?:league-data|player-history)\.js)\?/.exec(url);
  if (m) { PUB.calls++; return { getResponseCode: () => 200, getContentText: () => FAKE[m[1]] }; }
  return H.espnOk(url, o);
};
const signIn = e => { e.M.menuCheck(); const p = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[0]) || [])[1]; return e.post({ action: "login", pin: p }).token; };

// 1 · no GH_TOKEN: public copy, signed-in only
let e = H.makeEnv({}, net), t = signIn(e);
ok(!!t, "Mike signs in");
let r = e.post({ action: "records", part: "ld" });
ok(!r.ok && r.auth, "no sign-in → no records");
r = e.post({ action: "records", part: "ld", token: "murello.nope" });
ok(!r.ok && r.auth, "a made-up token → no records");
r = e.post({ action: "records", part: "ld", token: t });
ok(r.ok && r.src === "public" && r.data && Array.isArray(r.data.owners) && r.data.owners.length === 12 && r.data.generated, "league data comes back (12 owners, build stamp)");
ok(PRIV.calls === 0, "no GitHub key → private repo not tried");
const gen = r.gen;
ok(/^[0-9a-f]{8}-[0-9a-z]+$/.test(gen), "a build stamp (gen)");
const before = PUB.calls;
r = e.post({ action: "records", part: "ld", token: t, have: gen });
ok(r.ok && r.same && !r.data && r.gen === gen, "phone already has it → same, no data sent");
ok(PUB.calls === before, "second call from the cache, no fetch");
r = e.post({ action: "records", part: "ld", token: t, have: "old" });
ok(r.ok && !r.same && r.data && r.data.owners.length === 12, "older copy on the phone → fresh data, still from cache");
r = e.post({ action: "records", part: "ld", token: t, peek: 1 });
ok(r.ok && r.peek && !r.data && r.src === "public" && r.gen === gen, "peek (Ops desk) → where from, no data");
r = e.post({ action: "records", part: "ph", token: t });
ok(r.ok && r.data && Array.isArray(r.data.d) && r.data.d.length > 100, "player files come back");
r = e.post({ action: "records", part: "x", token: t });
ok(!r.ok && /Unknown/.test(r.error), "unknown part refused");

// 2 · GH_TOKEN set, private repo answers the same file → private copy, with the key
PRIV.code = 200; PRIV.body = FAKE["league-data.js"];
e = H.makeEnv({ GH_TOKEN: "ghp_test" }, net); t = signIn(e);
r = e.post({ action: "records", part: "ld", token: t });
ok(r.ok && r.src === "private" && r.data.owners.length === 12, "private repo when the league server's key can read it and it matches");
// 2b · the robots write spl-hq-data since 12/16: the private copy wins even when the public one differs (it's the stale one now)
PRIV.body = 'var LEAGUE_DATA = {"generated":"private-new","owners":[{"id":"x"}]};';
e = H.makeEnv({ GH_TOKEN: "ghp_test" }, net); t = signIn(e);
r = e.post({ action: "records", part: "ld", token: t });
ok(r.ok && r.src === "private" && r.data.generated === "private-new", "private copy wins over a different public one");
ok(PRIV.auth === "token ghp_test", "the key goes with the private fetch");

// 3 · GH_TOKEN set, private repo says no → public copy
PRIV.code = 404; PRIV.calls = 0;
e = H.makeEnv({ GH_TOKEN: "ghp_test" }, net); t = signIn(e);
r = e.post({ action: "records", part: "ld", token: t });
ok(r.ok && r.src === "public" && PRIV.calls === 1 && r.data.owners.length === 12, "private repo refuses → this repo's copy");

// 5 · 🔑 the ledger robot's key (12/16): open until the robot first sends it, then the ledger answers only the key
e = H.makeEnv({}, net); t = signIn(e);
ok(e.get({ action: "ledger" }).ok, "ledger: no key yet → still answers (the robot keeps working mid-switch)");
const rk = e.post({ action: "robotkey", token: t });
ok(rk.ok && /^[0-9a-f]{64}$/.test(rk.key) && !rk.usedAt, "ops get the robot key (made by the league server), not used yet");
ok(e.post({ action: "robotkey" }).auth, "robot key needs a sign-in");
ok(e.get({ action: "ledger", key: rk.key }).ok, "the robot's call with the key → ledger");
ok(!!e.post({ action: "robotkey", token: t }).usedAt, "the desk sees the robot used it");
let lg = e.get({ action: "ledger" });
ok(!lg.ok && lg.auth && !lg.picks, "after that, no key → refused, nothing in it");
ok(!e.get({ action: "ledger", key: "nope" }).ok, "a wrong key → refused");
ok(e.get({ action: "ledger", key: rk.key }).ok && e.post({ action: "robotkey", token: t }).key === rk.key, "same key keeps working");

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed"); process.exit(fails ? 1 : 0);
