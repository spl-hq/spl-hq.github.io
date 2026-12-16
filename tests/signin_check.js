// 🔐 Sign-in check (mod_signin: Google, emailed codes, claim your team, invites, unlink). Run: node tests/signin_check.js
// Uses the smoke test's mocked Apps Script (lines before its first test), so it runs the real logic.js + parts from the working tree.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const smoke = fs.readFileSync(path.join(__dirname, "backend_smoke.js"), "utf8");
let head = smoke.slice(0, smoke.indexOf("let e = makeEnv({}, espnOk);"));
// the smoke mock has no computeDigest: add SHA-256 (as signed bytes, like Apps Script)
head = head.replace("computeHmacSha256Signature:", 'DigestAlgorithm: { SHA_256: "sha256" }, computeDigest: (a, t) => Array.from(require("crypto").createHash(a).update(t).digest()).map(b => b > 127 ? b - 256 : b),\n      computeHmacSha256Signature:');
if (!/computeDigest/.test(head)) throw new Error("couldn't patch the smoke mock");
const H = new Function("require", "__dirname", "process", head.replace(/^"use strict";/m, "") + "\nreturn { makeEnv, espnOk, ok, fails: () => fails };")(require, __dirname, process);
let fails = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

// Google's tokeninfo endpoint, faked: tokens are "a.<base64url json>.c"
const G = { calls: 0, code: 200 };
const gtok = p => "a." + Buffer.from(JSON.stringify(p)).toString("base64url") + ".c";
const espn = (url, o) => {
  if (/oauth2\.googleapis\.com\/tokeninfo/.test(url)) { G.calls++; const t = decodeURIComponent(/id_token=([^&]+)/.exec(url)[1]);
    return { getResponseCode: () => G.code, getContentText: () => Buffer.from(t.split(".")[1], "base64url").toString() }; }
  return H.espnOk(url, o);
};
const CID = "test-client.apps.googleusercontent.com";
const e = H.makeEnv({ GOOGLE_CLIENT_ID: CID }, espn);
e.M.menuCheck();
const phrase = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[0]) || [])[1];
const mike = e.post({ action: "login", pin: phrase }).token;
ok(!!mike, "Mike signs in with his passphrase (unchanged)");
const owners = () => { const r = e.sheets.Owners.rows, h = r[0]; return r.slice(1).map(x => { const o = {}; h.forEach((k, i) => o[k] = x[i]); return o; }); };
const lastCode = () => { const m = e.mails[e.mails.length - 1]; return { to: m.to, code: (/^(\d{6}) is your SPL HQ/.exec(m.b) || [])[1] }; };

// passphrase token unchanged by the tokv change: a me call works
ok(e.post({ action: "me", token: mike }).ok, "existing passphrase token still works");

// --- emailed code, no team yet → needTeam → claim (desk) → approve → claimstatus signs in
let r = e.post({ action: "codesend", email: "Glen@Example.com " });
ok(r.ok && lastCode().to === "glen@example.com" && lastCode().code, "code emailed to the normalized address");
const c1 = lastCode().code;
r = e.post({ action: "codecheck", email: "glen@example.com", code: c1 === "000000" ? "111111" : "000000" });
ok(!r.ok && /4 tries left/.test(r.error), "wrong code: tries left");
r = e.post({ action: "codecheck", email: "glen@example.com", code: c1 });
ok(!r.ok && r.needTeam && /^[a-f0-9]{32}$/.test(r.ticket), "right code, no team yet → pick your team (ticket)");
ok(!e.post({ action: "codecheck", email: "glen@example.com", code: c1 }).ok, "a code works once");
const tk = r.ticket;
r = e.post({ action: "claim", ticket: tk, owner: "glen" });
ok(!r.ok && r.pending && /^[a-f0-9]{40}$/.test(r.key) && r.team === "Fluff Muffins", "claim waits on the desk");
const key = r.key;
ok(e.mails.some(m => /claims Fluff Muffins/.test(m.s)), "ops emailed about the claim");
ok(!JSON.stringify(e.sheets.Log ? e.sheets.Log.rows : []).includes("glen@example.com"), "no email address in the Log");
r = e.post({ action: "claimstatus", key });
ok(r.pending && !r.token, "claimstatus: still pending");
let d = e.post({ action: "signdesk", token: mike });
ok(d.ok && d.claims.length === 1 && d.claims[0].owner === "glen", "desk sees the claim");
ok(!e.post({ action: "signdesk", token: (() => { const o = e.post({ action: "issue", token: mike, owner: "smith" }); return e.post({ action: "login", pin: o.phrase }).token; })() }).ok, "an owner can't read the sign-in desk");
d = e.post({ action: "signact", token: mike, op: "claimok", target: d.claims[0].id });
ok(d.ok && d.claims.length === 0 && (d.logins.glen || []).includes("glen@example.com"), "approve links the email");
r = e.post({ action: "claimstatus", key });
ok(r.ok && r.token && r.me.owner === "glen", "claimstatus after approval signs in");
const glenTok = r.token;
ok(e.post({ action: "me", token: glenTok }).ok, "Glen's token works (no passphrase)");
ok(!e.post({ action: "claimstatus", key }).ok, "a claim key works once");

// --- linked email signs straight in next time
e.post({ action: "codesend", email: "glen@example.com" });
r = e.post({ action: "codecheck", email: "glen@example.com", code: lastCode().code });
ok(r.ok && r.token === glenTok, "linked email → straight in, same token");

// --- email on file (Settings) links at once
const pi = owners().findIndex(o => o.owner === "patel"), ec = e.sheets.Owners.rows[0].indexOf("email");
e.sheets.Owners.rows[pi + 1][ec] = "amit@example.com"; e.bust();
e.post({ action: "codesend", email: "amit@example.com" });
r = e.post({ action: "codecheck", email: "amit@example.com", code: lastCode().code });
r = e.post({ action: "claim", ticket: r.ticket, owner: "patel" });
ok(r.ok && r.token && r.me.owner === "patel", "email on file → linked + in without the desk");

// --- invite link
d = e.post({ action: "signact", token: mike, op: "invite", target: "bucher" });
ok(d.ok && /^[A-F0-9]{12}$/.test(d.made.code) && d.invites.bucher, "invite made (code shown once)");
ok(!JSON.stringify(e.sheets.Owners.rows).includes(d.made.code), "invite code isn't stored in the Sheet");
const inv = d.made.code;
r = e.post({ action: "claimpeek", invite: inv.toLowerCase() });
ok(r.ok && r.owner === "bucher", "claimpeek names the team");
ok(!e.post({ action: "claimpeek", invite: "ABCDEF123456" }).ok, "a made-up invite fails");

// --- Google with the invite
const nonce = "n" + crypto.randomBytes(8).toString("hex");
const good = { aud: CID, iss: "https://accounts.google.com", nonce, exp: Math.floor(Date.now() / 1000) + 600, email_verified: "true", email: "Seth.Test@Example.com" };
ok(!e.post({ action: "gsignin", credential: gtok(Object.assign({}, good, { aud: "other" })), nonce }).ok, "Google token for another app refused");
ok(!e.post({ action: "gsignin", credential: gtok(good), nonce: "wrong" }).ok, "Google nonce mismatch refused");
ok(!e.post({ action: "gsignin", credential: gtok(Object.assign({}, good, { email_verified: "false" })), nonce }).ok, "unverified Google email refused");
ok(!e.post({ action: "gsignin", credential: gtok(Object.assign({}, good, { exp: 5 })), nonce }).ok, "expired Google token refused");
const gt = gtok(good);
r = e.post({ action: "gsignin", credential: gt, nonce, invite: inv });
ok(r.ok && r.token && r.me.owner === "bucher" && r.how === "google", "Google + invite → Seth's team, signed in");
ok(!e.post({ action: "gsignin", credential: gt, nonce }).ok, "a Google token works once");
ok(owners().find(o => o.owner === "bucher").logins === "seth.test@example.com", "Google email linked in lower case");
const sethTok = r.token;

// --- the same email can't sign in as two teams
d = e.post({ action: "signact", token: mike, op: "invite", target: "moyer" });
e.post({ action: "codesend", email: "seth.test@example.com" });
r = e.post({ action: "codecheck", email: "seth.test@example.com", code: lastCode().code, invite: d.made.code });
ok(r.ok && r.me.owner === "bucher", "an already-linked email stays on its own team (invite ignored)");

// --- unlink signs that team's phones out; others unaffected
d = e.post({ action: "signact", token: mike, op: "unlink", target: "bucher", email: "seth.test@example.com" });
ok(d.ok && !d.logins.bucher, "unlink removes the email");
ok(!e.post({ action: "me", token: sethTok }).ok, "unlinked team's phone is signed out");
ok(e.post({ action: "me", token: glenTok }).ok && e.post({ action: "me", token: mike }).ok, "other phones stay signed in");

// --- deny
e.post({ action: "codesend", email: "rando@example.com" });
r = e.post({ action: "codecheck", email: "rando@example.com", code: lastCode().code });
r = e.post({ action: "claim", ticket: r.ticket, owner: "reilly" });
d = e.post({ action: "signdesk", token: mike });
e.post({ action: "signact", token: mike, op: "claimno", target: d.claims.find(c => c.owner === "reilly").id });
const den = e.post({ action: "claimstatus", key: r.key });
ok(!den.ok && den.denied, "denied claim says so, no token");
ok(!owners().find(o => o.owner === "reilly").logins, "denied email isn't linked");

// --- limits
for (let i = 0; i < 2; i++) e.post({ action: "codesend", email: "lim@example.com" });
e.post({ action: "codesend", email: "lim@example.com" });
ok(/last hour/.test(e.post({ action: "codesend", email: "lim@example.com" }).error || ""), "3 codes per email an hour");
e.post({ action: "codesend", email: "tries@example.com" });
for (let i = 0; i < 5; i++) e.post({ action: "codecheck", email: "tries@example.com", code: "999999" === lastCode().code ? "888888" : "999999" });
ok(/Send a new/.test(e.post({ action: "codecheck", email: "tries@example.com", code: lastCode().code }).error || ""), "5 wrong tries burn the code");
ok(/doesn't look right/.test(e.post({ action: "codesend", email: "not an email" }).error), "bad email refused");
ok(!e.post({ action: "claim", ticket: "nope", owner: "glen" }).ok, "claim needs a real ticket");

// --- No script property: the built-in SPL HQ client ID is used, so a token made for another client is refused
const e2 = H.makeEnv({}, espn);
ok(/wasn't for SPL HQ/.test(e2.post({ action: "gsignin", credential: gt, nonce }).error), "no property → built-in SPL HQ client ID, other apps refused");

// --- 🔐 Passphrases retired (Mike 12/16). Script property PASS_ON = 1 is the undo.
{
  const P = { GOOGLE_CLIENT_ID: CID, PASS_ON: "1" }, x = H.makeEnv(P, espn);
  const rowsOf = () => { const r = x.sheets.Owners.rows, h = r[0]; return r.slice(1).map(y => { const o = {}; h.forEach((k, i) => o[k] = y[i]); return o; }); };
  const setCell = (id, col, v) => { const r = x.sheets.Owners.rows, ci = r[0].indexOf(col), row = r.find(y => y[0] === id); row[ci] = v; };
  const codeX = () => { const m = x.mails[x.mails.length - 1]; return (/^(\d{6}) is your SPL HQ/.exec(m.b) || [])[1]; };
  x.M.menuCheck();
  const mk = x.post({ action: "login", pin: (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(x.alerts[0]) || [])[1] }).token;
  const jp = x.post({ action: "issue", token: mk, owner: "reilly" }).phrase, jt = x.post({ action: "login", pin: jp }).token;
  ok(!!mk && !!jt, "retired setup: Mike and Joe on passphrases");
  setCell("murello", "email", "mike@example.com"); setCell("reilly", "email", "joe@example.com");
  const viaCode = (em, id) => { x.post({ action: "codesend", email: em }); const c = x.post({ action: "codecheck", email: em, code: codeX() });
    return c.needTeam ? x.post({ action: "claim", ticket: c.ticket, owner: id }) : c; };
  let q = viaCode("mike@example.com", "murello");
  ok(q.ok && q.me.owner === "murello", "Mike links his on-file email by code + picking his team");
  P.PASS_ON = "";
  ok(x.post({ action: "me", token: mk }).ok, "retired: a linked team's phone stays signed in");
  q = x.post({ action: "me", token: jt });
  ok(!q.ok && q.auth, "retired: a passphrase-only phone (Joe) is signed out");
  ok(x.post({ action: "login", pin: jp }).retired, "retired: passphrase sign-in refused");
  ok(x.post({ action: "passreq", owner: "reilly" }).retired, "retired: passphrase requests refused");
  ok(x.post({ action: "issue", token: mk, owner: "glen" }).retired, "retired: the desk can't make passphrases");
  const dk = x.post({ action: "desk", token: mk });
  ok(dk.ok && dk.passOn === false && dk.owners.find(o => o.owner === "murello").linked && !dk.owners.find(o => o.owner === "reilly").linked, "retired: desk shows who's linked");
  q = viaCode("joe@example.com", "reilly");
  ok(q.ok && q.me.owner === "reilly" && rowsOf().find(o => o.owner === "reilly").logins === "joe@example.com", "retired: Joe signs in with his on-file email + picks his team, in at once (no approval)");
  ok(x.post({ action: "me", token: q.token }).ok, "retired: Joe's new sign-in works");
  // 👋 first sign-in emails (Mike 12/16): one per person, to Mike only
  const firsts = () => x.mails.filter(m => /just signed in for the first time/.test(m.s));
  ok(firsts().length === 1 && firsts()[0].to === "mike@example.com" && /^SPL HQ · Joe just signed in/.test(firsts()[0].s), "first sign-in: one email, to Mike's linked email only, about Joe");
  ok(/Reeling RaMPaGe/.test(firsts()[0].b) && /Email: joe@example\.com/.test(firsts()[0].b) && /emailed code/.test(firsts()[0].b) && /#usage/.test(firsts()[0].b), "first sign-in email says who, team, how, email + links Usage");
  ok(!x.mails.some(m => /Mike just signed in/.test(m.s)), "no first sign-in email about Mike himself");
  q = viaCode("joe@example.com", "reilly");
  ok(q.ok && firsts().length === 1, "Joe signing in again: no second email");
  ok(!JSON.stringify(x.sheets.Log.rows).includes("joe@example.com") && !String(x.props.FIRST_SIGNIN || "").includes("@"), "no addresses in the Log or the first-sign-in record");
  // a second person on a team that already has someone linked: claim → Mike approves → in, and their own first email
  x.post({ action: "codesend", email: "joe2@example.com" });
  let c2 = x.post({ action: "codecheck", email: "joe2@example.com", code: codeX() });
  ok(c2.needTeam, "second person: picks a team");
  c2 = x.post({ action: "claim", ticket: c2.ticket, owner: "reilly" });
  ok(!c2.ok && c2.pending && c2.team === "Reeling RaMPaGe", "second person on a linked team: claim waits on Mike (not locked out)");
  ok(firsts().length === 1, "no first sign-in email while the claim waits");
  const dd = x.post({ action: "signdesk", token: mk }), cl = dd.claims.find(c => c.owner === "reilly");
  x.post({ action: "signact", token: mk, op: "claimok", target: cl.id });
  const in2 = x.post({ action: "claimstatus", key: c2.key });
  ok(in2.ok && in2.me.owner === "reilly" && rowsOf().find(o => o.owner === "reilly").logins === "joe@example.com, joe2@example.com", "second person approved: both emails sign in as the team");
  ok(firsts().length === 2 && /joe2@example\.com/.test(firsts()[1].b) && /approval/.test(firsts()[1].b), "second person gets their own first sign-in email");
  ok(x.post({ action: "me", token: q.token }).ok, "the first person stays signed in");
  x.alerts.length = 0; x.M.menuCheck();
  ok(!/[A-Z]+-[A-Z]+-\d{3}/.test(x.alerts[0] || ""), "retired: the setup check makes no passphrase");
  P.PASS_ON = "1";
  ok(x.post({ action: "login", pin: jp }).ok, "PASS_ON = 1 brings passphrases back (undo)");
}

// --- 👋 people already linked when this ships don't set it off (seeded as "before")
{
  const y = H.makeEnv({ GOOGLE_CLIENT_ID: CID }, espn); y.M.menuCheck(); const r0 = y.sheets.Owners.rows, h0 = r0[0];
  const set = (id, col, v) => { r0.find(z => z[0] === id)[h0.indexOf(col)] = v; };
  set("murello", "logins", "mike@example.com"); set("reilly", "email", "joe@example.com"); y.bust();
  const code = () => (/^(\d{6}) is your SPL HQ/.exec(y.mails[y.mails.length - 1].b) || [])[1];
  y.post({ action: "codesend", email: "mike@example.com" });
  ok(y.post({ action: "codecheck", email: "mike@example.com", code: code() }).ok, "seed: Mike (linked before) signs in");
  y.post({ action: "codesend", email: "joe@example.com" });
  let t = y.post({ action: "codecheck", email: "joe@example.com", code: code() });
  t = y.post({ action: "claim", ticket: t.ticket, owner: "reilly" });
  const f = y.mails.filter(m => /for the first time/.test(m.s));
  ok(t.ok && f.length === 1 && f[0].to === "mike@example.com" && /^SPL HQ · Joe/.test(f[0].s), "seed: only Joe's first sign-in is emailed, to Mike");
}

console.log(fails ? "\n" + fails + " FAILED" : "\nall passed"); process.exit(fails ? 1 : 0);
