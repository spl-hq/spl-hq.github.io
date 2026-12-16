/**
 * SPL HQ — backend part mod_signin.js: 🔐 sign in with Google or an emailed code, and claim your team (Mike 12/15, ported from
 * MAFFL HQ's mod_signin). Evaluated inside logic.js's scope (see PARTS), so it uses the core's helpers by plain name.
 * Passphrases retired 12/16 (logic.js passOn_): a phone stays signed in only while its team has a linked email (auth_).
 *  · Google: the app sends the phone to Google's own sign-in page (a full-page trip, no popup: Home-Screen apps on iPhone break
 *    popups) and Google sends it back with an ID token. Google's tokeninfo endpoint checks the signature and expiry; we check it
 *    was made for our client ID, the email is verified, the nonce is this phone's, and it's used once.
 *  · Email code: 6 digits, 10 minutes, one use, 5 tries. Only a peppered hash is kept, in the script cache. Sent from the ops
 *    Gmail (the backend runs as it), at most 3 per address an hour and 40 an hour league-wide.
 *  · A linked email signs straight in (Owners "logins": lower case, comma-separated, up to 4 per team). An email that isn't
 *    linked yet claims a team: with an invite link from the Ops desk (one code per team, 14 days) or the address already on file
 *    for that team (Owners "email", from Settings), it links at once; otherwise the claim waits on the Ops desk (🙋 Team claims).
 *  · Never in the Log or the repo: email addresses, codes, invite codes (only peppered hashes live in the Sheet/cache).
 */
var GOOGLE_CLIENT_ID = prop_("GOOGLE_CLIENT_ID") || "861896524966-3eql9t63klb55qk4k2j0m4mc4kh7firk.apps.googleusercontent.com"; // SPL HQ's own Google web client (Mike 12/15: its own setup, not MAFFL's). Not a secret. Empty = Google sign-in off, emailed codes still work.
var SIGNIN_DESK_URL = APP_URL + "#ops"; // 🛠️ Ops desk → 🔐 Sign-in (live since 12/15)
var LOGINS_MAX = 4, INVITE_DAYS = 14, CODE_MIN = 10, CODE_TRIES = 5, CODES_PER_EMAIL = 3, CODES_PER_HOUR = 40, CLAIMS_OPEN_MAX = 30, SIGNIN_PER_HOUR = 300;

function emailNorm_(e) { e = String(e || "").trim().toLowerCase(); return e.length <= 120 && /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e) ? e : ""; }
function emList_(s) { return String(s || "").toLowerCase().split(/[,;\s]+/).filter(String); }
function loginsOf_(o) { return emList_(o && o.logins); }
function onFile_(o) { return emList_(o && o.email); }
function ownerById_(id) { return owners_().filter(function (o) { return o.owner === String(id || ""); })[0] || null; }
function ownerByLogin_(email) { return owners_().filter(function (o) { return loginsOf_(o).indexOf(email) >= 0; })[0] || null; }
function ownerSet_(id, patch) { // one Owners row, written whole (setRow_ keeps the row cache honest)
  var list = owners_(), i = -1; list.forEach(function (o, k) { if (o.owner === id) i = k; }); if (i < 0) return null;
  var o = list[i]; Object.keys(patch).forEach(function (k) { o[k] = patch[k]; }); setRow_("Owners", i, o); return o;
}
function rand_(n) { var s = ""; while (s.length < n) s += Utilities.getUuid().replace(/-/g, ""); return s.slice(0, n); } // UUIDs come from a secure random source
function siMailLeft_() { try { return MailApp.getRemainingDailyQuota(); } catch (e) { return 0; } }
function siKey_(what) { return hmac_(what, pepper_()); }
function siBusy_() { // league-wide cap on sign-in calls (no token yet, so no per-owner limit): plenty for 12 owners
  var c = CacheService.getScriptCache(), k = "sih:" + Math.floor(Date.now() / 3.6e6), n = Number(c.get(k) || 0);
  if (n >= SIGNIN_PER_HOUR) return true; c.put(k, String(n + 1), 3700); return false;
}

// ---------------------------------------------------------------- the one entry point (doPost → here, before any token check)
function signin_(b) {
  if (siBusy_()) return { ok: false, error: "Sign-in is busy right now. Try again in a little while." };
  firstSeed_(); // before anything can link a new email (👋 first sign-in emails)
  if (b.action === "codesend") return codeSend_(b);
  if (b.action === "claimpeek") return claimPeek_(b);
  if (b.action === "claimstatus") return claimStatus_(b);
  var id;
  if (b.action === "claim") { id = ticketGet_(b.ticket); if (!id) return { ok: false, again: true, error: "That took too long. Sign in again." }; }
  else if (b.action === "gsignin" || b.action === "codecheck") { id = b.action === "gsignin" ? googleCheck_(b) : codeCheck_(b); if (!id.ok) return id; }
  else return { ok: false, error: "unknown action" };
  return afterId_(id, b);
}
// Who is this email? Linked → in. Invite link → link + in. A team picked whose email on file matches → link + in.
// A team picked otherwise → a claim for the Ops desk. No team yet → the app asks which team is theirs (ticket, 30 min).
function afterId_(id, b) {
  var o = ownerByLogin_(id.email);
  if (o) return signInAs_(o, id.how, id.email, "linked");
  var inv = b.invite ? inviteOwner_(b.invite) : null;
  if (inv) { linkEmail_(inv, id.email, id.how, "invite"); return signInAs_(ownerById_(inv.owner), id.how, id.email, "invite"); }
  var pick = b.owner ? ownerById_(b.owner) : null;
  if (pick) {
    if (onFile_(pick).indexOf(id.email) >= 0) { linkEmail_(pick, id.email, id.how, "onfile"); return signInAs_(ownerById_(pick.owner), id.how, id.email, "onfile"); }
    return claimOpen_(pick, id);
  }
  return { ok: false, needTeam: true, ticket: ticketPut_(id), email: id.email, inviteBad: !!b.invite };
}
function signInAs_(o, how, email, via) {
  if (!o) return { ok: false, error: "Unknown owner" };
  var patch = { last_seen: new Date() }; if (!o.salt) patch.salt = Utilities.getUuid(); // never had a passphrase: the token needs a salt
  o = ownerSet_(o.owner, patch);
  log_("login", o.owner + " · " + (how === "google" ? "google" : "email code"));
  try { firstIn_(o, email, how, via); } catch (e) { log_("firstin_error", String(e)); } // never blocks a sign-in
  return { ok: true, token: token_(o), me: pub_(o), myAnswers: myAnswers_(o.owner), how: how };
}
function linkEmail_(o, email, how, via) {
  var other = ownerByLogin_(email); if (other && other.owner !== o.owner) throw new Error("That email already signs in as " + other.name + ".");
  var l = loginsOf_(o); if (l.indexOf(email) < 0) { if (l.length >= LOGINS_MAX) l.shift(); l.push(email); }
  ownerSet_(o.owner, { logins: l.join(", ") });
  log_("login_link", o.owner + " · " + how + " · " + via); // no address in the Log
  if (via !== "approved") mail_("SPL HQ · " + o.name + " signs in with " + (how === "google" ? "Google" : "an emailed code") + " now",
    o.name + " (" + o.team + ") linked " + email + (via === "invite" ? " from your invite link." : via === "onfile" ? ", the email on file in his settings." : ".") +
    "\n\nNot him? 🛠️ Ops desk → 🔐 Sign-in → Unlink: " + APP_URL + "#ops");
}

// ---------------------------------------------------------------- Google
function googleCheck_(b) {
  if (!GOOGLE_CLIENT_ID) return { ok: false, error: "Google sign-in isn't set up yet. Use an emailed code." };
  var t = String(b.credential || "");
  if (t.length > 4096 || !/^[\w-]+\.[\w-]+\.[\w-]*$/.test(t)) return { ok: false, error: "That Google sign-in didn't come through. Try again." };
  var c = CacheService.getScriptCache(), used = "gid:" + hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t)).slice(0, 40);
  if (c.get(used)) return { ok: false, error: "That Google sign-in was already used. Tap Sign in with Google again." };
  var r = null; try { r = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(t), { muteHttpExceptions: true }); } catch (e) {}
  if (!r) return { ok: false, error: "Couldn't reach Google. Try again." };
  if (r.getResponseCode() !== 200) return { ok: false, error: "Google didn't accept that sign-in. Try again." };
  var p = {}; try { p = JSON.parse(r.getContentText()); } catch (e) { return { ok: false, error: "Google sent back something odd. Try again." }; }
  if (p.aud !== GOOGLE_CLIENT_ID || (p.iss !== "accounts.google.com" && p.iss !== "https://accounts.google.com")) return { ok: false, error: "That sign-in wasn't for SPL HQ." };
  if (!b.nonce || String(p.nonce || "") !== String(b.nonce)) return { ok: false, error: "That Google sign-in didn't match this phone. Try again." };
  if (!(Number(p.exp) * 1000 > Date.now())) return { ok: false, error: "That Google sign-in ran out. Try again." };
  if (String(p.email_verified) !== "true") return { ok: false, error: "Google hasn't verified that email. Use an emailed code instead." };
  var email = emailNorm_(p.email); if (!email) return { ok: false, error: "Google didn't share an email. Use an emailed code instead." };
  c.put(used, "1", 3600);
  return { ok: true, email: email, how: "google" };
}

// ---------------------------------------------------------------- emailed code
function codeKey_(email) { return siKey_("ek:" + email).slice(0, 32); }
function codeSend_(b) {
  var email = emailNorm_(b.email); if (!email) return { ok: false, error: "That email doesn't look right." };
  var c = CacheService.getScriptCache(), ek = codeKey_(email), n = Number(c.get("ecn:" + ek) || 0), all = Number(c.get("ecall") || 0);
  if (n >= CODES_PER_EMAIL) return { ok: false, error: "We've sent " + CODES_PER_EMAIL + " codes to that email in the last hour. Use the newest one, or wait a bit." };
  if (all >= CODES_PER_HOUR || siMailLeft_() < 20) return { ok: false, error: "Email codes are paused for a bit. Try again later, or use Sign in with Google." };
  var code = ("00000" + (parseInt(rand_(12), 16) % 1000000)).slice(-6), exp = Date.now() + CODE_MIN * 6e4;
  c.put("ec:" + ek, JSON.stringify({ h: siKey_("ec:" + email + ":" + code), n: 0, exp: exp }), CODE_MIN * 60);
  c.put("ecn:" + ek, String(n + 1), 3600); c.put("ecall", String(all + 1), 3600);
  MailApp.sendEmail(email, "Your SPL HQ code: " + code,
    code + " is your SPL HQ sign-in code. It works once, for the next " + CODE_MIN + " minutes.\n\nGo back to SPL HQ and type it in.\n\n" +
    "Didn't ask for a code? You can ignore this email. Nobody gets in without it.", { name: "SPL HQ" });
  log_("code_sent", "email code"); // no address in the Log
  return { ok: true, minutes: CODE_MIN };
}
function codeCheck_(b) {
  var email = emailNorm_(b.email), code = String(b.code || "").replace(/\D/g, "");
  if (!email) return { ok: false, error: "That email doesn't look right." };
  if (code.length !== 6) return { ok: false, error: "Type the 6-digit code from the email." };
  var c = CacheService.getScriptCache(), ek = codeKey_(email), s = null;
  try { s = JSON.parse(c.get("ec:" + ek) || "null"); } catch (e) {}
  if (!s || !(s.exp > Date.now())) return { ok: false, error: "That code ran out. Send a new one." };
  if (s.n >= CODE_TRIES) { c.remove("ec:" + ek); return { ok: false, error: "Too many wrong tries. Send a new code." }; }
  if (s.h !== siKey_("ec:" + email + ":" + code)) {
    s.n++; var left = CODE_TRIES - s.n;
    if (left <= 0) c.remove("ec:" + ek); else c.put("ec:" + ek, JSON.stringify(s), Math.max(1, Math.ceil((s.exp - Date.now()) / 1000)));
    return { ok: false, error: left > 0 ? "That code didn't match. " + left + (left === 1 ? " try" : " tries") + " left." : "Too many wrong tries. Send a new code." };
  }
  c.remove("ec:" + ek); // one use
  return { ok: true, email: email, how: "email" };
}

// ---------------------------------------------------------------- claim your team
// A verified email with no team yet gets a ticket (30 min) so the app can ask which team is theirs without signing in again.
function ticketPut_(id) { var t = rand_(32); CacheService.getScriptCache().put("tk:" + t, JSON.stringify({ email: id.email, how: id.how }), 1800); return t; }
function ticketGet_(t) { if (!/^[a-f0-9]{32}$/.test(String(t || ""))) return null; try { return JSON.parse(CacheService.getScriptCache().get("tk:" + t) || "null"); } catch (e) { return null; } }
function claimKeyHash_(key) { return siKey_("ck:" + key).slice(0, 40); }
function claimRows_() { return rows_("Claims"); }
function claimOpen_(o, id) {
  var key = rand_(40), kh = claimKeyHash_(key), list = claimRows_(), at = -1;
  list.forEach(function (r, i) { if (at < 0 && r.status === "PENDING" && r.owner === o.owner && String(r.email) === id.email) at = i; });
  if (at >= 0) { var r = list[at], ks = String(r.key_hash || "").split(" ").filter(String).slice(-2); ks.push(kh); r.key_hash = ks.join(" "); setRow_("Claims", at, r); } // another phone, same claim
  else {
    if (list.filter(function (r) { return r.status === "PENDING"; }).length >= CLAIMS_OPEN_MAX) return { ok: false, error: "Mike has a pile of claims to get through. Text him." };
    append_("Claims", ["C" + Date.now().toString(36).toUpperCase(), new Date(), o.owner, id.email, id.how, "PENDING", "", "", kh]);
    log_("claim", o.owner + " · open");
    var cache = CacheService.getScriptCache(), sent = Number(cache.get("claimmail") || 0); // ops hears right away (10 emails an hour at most; the desk shows every one)
    if (sent < 10) { cache.put("claimmail", String(sent + 1), 3600);
      mail_("SPL HQ · " + id.email + " claims " + o.team, id.email + " signed in with " + (id.how === "google" ? "Google" : "an emailed code") + " and says they're " + o.name + " (" + o.team + ").\n\n" +
        "If that's right: 🛠️ Ops desk → 🔐 Sign-in → 🙋 Team claims → Approve. They're in the next time they open the app.\n" + SIGNIN_DESK_URL); }
  }
  return { ok: false, pending: true, key: key, owner: o.owner, team: o.team };
}
function claimStatus_(b) {
  var key = String(b.key || ""); if (!/^[a-f0-9]{40}$/.test(key)) return { ok: false, gone: true };
  var kh = claimKeyHash_(key), list = claimRows_(), at = -1;
  list.forEach(function (r, i) { if (at < 0 && String(r.key_hash || "").split(" ").indexOf(kh) >= 0) at = i; });
  if (at < 0) return { ok: false, gone: true, error: "That claim isn't open anymore. Sign in again." };
  var c = list[at], o = ownerById_(c.owner) || {};
  if (c.status === "PENDING") return { ok: false, pending: true, owner: c.owner, team: o.team };
  if (c.status === "DENIED") return { ok: false, denied: true, error: "Mike said that claim wasn't right. Text him." };
  c.key_hash = String(c.key_hash || "").split(" ").filter(function (k) { return k && k !== kh; }).join(" "); setRow_("Claims", at, c); // each phone's key works once
  return signInAs_(ownerById_(c.owner), String(c.how || "email"), emailNorm_(c.email), "approved");
}

// ---------------------------------------------------------------- invite links (Ops desk → 📨 Invite)
// One code per team, kept as a peppered hash + expiry in Owners "invite". A new invite replaces the old one. Whoever opens the
// link and signs in (Google or email) gets that team, so ops sends it only to that owner.
function inviteHash_(code) { return siKey_("inv:" + String(code || "").toUpperCase()).slice(0, 40); }
function inviteMake_(o) {
  var code = rand_(12).toUpperCase(), exp = new Date(Date.now() + INVITE_DAYS * 864e5);
  ownerSet_(o.owner, { invite: inviteHash_(code) + "|" + exp.toISOString() });
  return { code: code, expires: exp.toISOString() };
}
function inviteOwner_(code) {
  code = String(code || "").toUpperCase(); if (!/^[A-F0-9]{12}$/.test(code)) return null;
  var h = inviteHash_(code);
  return owners_().filter(function (o) { var p = String(o.invite || "").split("|"); return p[0] === h && new Date(p[1]).getTime() > Date.now(); })[0] || null;
}
function claimPeek_(b) { var o = inviteOwner_(b.invite); return o ? { ok: true, owner: o.owner, name: o.name, team: o.team } : { ok: false, error: "That invite link ran out. Text Mike for a new one." }; }

// ---------------------------------------------------------------- Ops desk (🔐 Sign-in section)
function signDesk_() {
  var logins = {}, invites = {}; owners_().forEach(function (o) { var l = loginsOf_(o); if (l.length) logins[o.owner] = l;
    var p = String(o.invite || "").split("|"); if (p[1] && new Date(p[1]).getTime() > Date.now()) invites[o.owner] = p[1]; });
  var claims = claimRows_().filter(function (r) { return r.status === "PENDING"; })
    .map(function (r) { var o = ownerById_(r.owner) || {}; return { id: String(r.claim_id), owner: r.owner, name: o.name || r.owner, team: o.team || "", email: String(r.email), how: r.how, ts: r.ts }; });
  return { ok: true, google: !!GOOGLE_CLIENT_ID, logins: logins, invites: invites, claims: claims };
}
function signAct_(me, b) {
  firstSeed_(); // an approval links an email: seed first so only new people count
  if (b.op === "claimok" || b.op === "claimno") {
    var list = claimRows_(), at = -1; list.forEach(function (r, i) { if (String(r.claim_id) === String(b.target)) at = i; });
    if (at < 0) return { ok: false, error: "That claim is gone. Refresh." };
    var c = list[at]; if (c.status !== "PENDING") return { ok: false, error: "Already " + String(c.status).toLowerCase() + "." };
    var o = ownerById_(c.owner); if (!o) return { ok: false, error: "Unknown owner" };
    if (b.op === "claimok") { var other = ownerByLogin_(String(c.email));
      if (other && other.owner !== o.owner) return { ok: false, error: "That email already signs in as " + other.name + ". Unlink it there first." };
      linkEmail_(o, String(c.email), String(c.how || "email"), "approved"); }
    c.status = b.op === "claimok" ? "APPROVED" : "DENIED"; c.decided_ts = new Date(); c.decided_by = me.owner; setRow_("Claims", at, c);
    log_("claim", c.owner + " · " + (b.op === "claimok" ? "approved" : "denied") + " by " + me.owner);
    return signDesk_();
  }
  var o2 = ownerById_(b.target); if (!o2) return { ok: false, error: "Unknown owner" };
  if (b.op === "invite") {
    var inv = inviteMake_(o2); log_("invite", me.owner + " → " + o2.owner);
    var r = signDesk_(); r.made = { owner: o2.owner, name: o2.name, team: o2.team, code: inv.code, expires: inv.expires, phone: String(o2.phone || "") }; return r; // the code is shown once, to ops
  }
  if (b.op === "unlink") { // take an email off a team and sign that team's phones out (with no email left, the team claims again)
    var em = emailNorm_(b.email), l = loginsOf_(o2); if (!em || l.indexOf(em) < 0) return { ok: false, error: "That email isn't on " + o2.name + "'s team." };
    ownerSet_(o2.owner, { logins: l.filter(function (x) { return x !== em; }).join(", "), tokv: rand_(8) });
    log_("login_unlink", me.owner + " → " + o2.owner);
    return signDesk_();
  }
  return { ok: false, error: "claimok, claimno, invite or unlink" };
}

// ---------------------------------------------------------------- 👋 first sign-in emails (Mike 12/16: "email me upon each person's first login")
// One email to Mike, the first time each PERSON (each email address) signs in, never to anyone else. Counted per person, not per team,
// so a second person on a shared team gets their own email. Script property FIRST_SIGNIN = { peppered hash of the email: ISO time }
// (no addresses kept). The first time it runs it records everyone already linked as "before", so people who were in before this
// shipped (Mike) don't set it off. Mike's own sign-ins are recorded but never emailed. Sent from the ops Gmail to the email(s) Mike
// signs in with (Owners "logins"); ops inbox only if Mike has none.
var FIRSTIN_TO = "murello";
function firstKey_(email) { return siKey_("fs:" + email).slice(0, 24); }
function firstSeed_() {
  if (prop_("FIRST_SIGNIN")) return;
  var m = {}; owners_().forEach(function (o) { loginsOf_(o).forEach(function (e) { m[firstKey_(e)] = "before"; }); });
  setProp_("FIRST_SIGNIN", JSON.stringify(m));
}
function firstIn_(o, email, how, via) {
  email = emailNorm_(email); if (!o || !email) return false;
  firstSeed_();
  var m = jsonProp_("FIRST_SIGNIN", {}), k = firstKey_(email); if (m[k]) return false;
  m[k] = new Date().toISOString(); setProp_("FIRST_SIGNIN", JSON.stringify(m));
  log_("first_signin", o.owner + " · " + (how === "google" ? "google" : "email code")); // no address in the Log
  if (o.owner === FIRSTIN_TO) return false;
  var mike = ownerById_(FIRSTIN_TO), to = mike ? loginsOf_(mike).join(",") : ""; if (!to) to = opsEmails_();
  if (!to || siMailLeft_() <= 5) return false;
  var people = Object.keys(m).length, teams = owners_().filter(function (x) { return loginsOf_(x).length; }).length;
  var when = Utilities.formatDate(new Date(), "America/New_York", "EEE, MMM d 'at' h:mm a") + " ET";
  var path = { invite: "an invite link from the Ops desk", onfile: "the email on file for that team (in right away)",
    approved: "your approval on the Ops desk", linked: "an email already linked to that team" }[via] || "";
  MailApp.sendEmail(to, "SPL HQ · " + o.name + " just signed in for the first time",
    o.name + " (" + o.team + ") just signed in to SPL HQ for the first time.\n\n" +
    "When: " + when + "\nHow: " + (how === "google" ? "Sign in with Google" : "an emailed code") + "\nEmail: " + email + "\n" +
    (path ? "Got in with: " + path + "\n" : "") +
    "\nPeople signed in so far: " + people + " · teams with someone in: " + teams + " of " + owners_().length + "\n\n" +
    "See what they open and tap: " + APP_URL + "#usage\n\n" +
    "You get one of these per person, the first time only.", { name: "SPL HQ" });
  return true;
}
