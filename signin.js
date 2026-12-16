// SPL HQ · 🔐 Sign in with Google or an emailed code, and claim your team (Mike 12/15, ported from MAFFL HQ's lab; live 12/15 on
// Mike's "ok it works for lab site. ready for it on the main site too"). Loaded by index.html and the 🧪 lab copy (../signin.js),
// before the app's own script. siBoot() runs just before the first
// render: it reads Google's answer or an invite link out of the address bar and swaps in the new sign-in screen and the
// Ops desk 🔐 Sign-in section. Same file for live and lab: SI_LAB keeps the lab's own keys (spl_lab_si_*), its "(lab)" title and 🧪 tag.
// Backend: backend/mod_signin.js (gsignin, codesend, codecheck, claim, claimstatus, claimpeek; signdesk + signact for ops).
//  · Google is a full-page trip to Google's own page and back (no popup: a Home-Screen app on iPhone can't open one).
//  · Passphrases still work: "Have a passphrase? Use it" opens the old screen, request form included.
/* global SCREENS, OWNERS, ME, $, esc, toast, store, api, authed, setMe:writable, go, render, back, opsSec, opsBadge, isOps */
"use strict";
var SI_GOOGLE_ID = "861896524966-3eql9t63klb55qk4k2j0m4mc4kh7firk.apps.googleusercontent.com"; // SPL HQ's own Google web client ID (Google Auth Platform → Clients). Not a secret. Empty = Google button hidden.
var SI_LAB = /\/lab\//.test(location.pathname), SI_KEY = SI_LAB ? "spl_lab_si_" : "spl_si_";
var SI = { claim: "", peek: null, gret: null, email: "", ticket: "", inviteBad: false, claimBad: "", step: "home", msg: "", r: null, pass: false };

function siRand(n) { var a = new Uint8Array(n); window.crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
function siLs(k, v) { try { if (v === undefined) return localStorage.getItem(SI_KEY + k); if (v === null) localStorage.removeItem(SI_KEY + k); else localStorage.setItem(SI_KEY + k, v); } catch (e) { return null; } }
function siOwner(id) { return OWNERS.filter(function (o) { return o.id === id; })[0] || { id: id, name: id, team: id }; }
var SI_GLOGO = '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true" style="vertical-align:-3px;margin-right:8px"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>';

// ---------- 🗄️ League records after sign-in (12/16; Mike: "please put everything behind login", option 1; lab first, live on Mike's "Switch live").
// The app's league-data.js / player-history.js come from the league server's `records` action (backend/mod_records.js), signed-in only,
// and are kept on this phone (spl_c_rec_*: signOut wipes spl_c_*). First open after sign-in waits for the copy, then reloads once;
// after that the phone's copy draws at once and a newer one is fetched in the background (dataCheck → siRecCheck).
var SI_REC = true, SI_RK = SI_LAB ? "spl_lab_c_rec_" : "spl_c_rec_", SI_RECP = {};
function siRecLs(k, v) { try { if (v === undefined) return localStorage.getItem(SI_RK + k); localStorage.setItem(SI_RK + k, v); return true; } catch (e) { return v === undefined ? null : false; } }
function siRecObj(p) { var t = siRecLs(p); if (!t) return null; try { return JSON.parse(t); } catch (e) { return null; } }
function siRecPull(p) { // → "new" | "same" | "" (didn't load)
  if (SI_RECP[p]) return SI_RECP[p];
  if (!store("token")) return Promise.resolve("");
  var have = siRecLs(p) ? siRecLs(p + "_g") || "" : "";
  return SI_RECP[p] = authed("records", { part: p, have: have }).then(function (r) {
    SI_RECP[p] = null; if (r && r.ok && r.same) return "same";
    if (!r || !r.ok || !r.data || typeof r.data !== "object") return "";
    return siRecLs(p, JSON.stringify(r.data)) && siRecLs(p + "_g", r.gen || "") ? "new" : "";
  }, function () { SI_RECP[p] = null; return ""; });
}
function siRecBar(on) {
  var b = document.getElementById("siRecBar");
  if (!on) { if (b) b.remove(); return; }
  if (b) return; b = document.createElement("div"); b.id = "siRecBar"; b.setAttribute("role", "status"); b.textContent = "📚 Loading the league records…";
  b.style.cssText = "position:fixed;left:50%;top:calc(10px + env(safe-area-inset-top));transform:translateX(-50%);z-index:60;padding:8px 14px;border-radius:12px;background:var(--card,#222);color:var(--ink,#fff);box-shadow:0 4px 18px rgba(0,0,0,.25);font-weight:600";
  document.body.appendChild(b);
}
function siRecFirst() { // signed in with no copy yet: fetch it, then reload once so every screen draws from it
  if (!SI_REC || window.LEAGUE_DATA || SI.recFirst || !store("token")) return; SI.recFirst = 1; siRecBar(true);
  siRecPull("ld").then(function (x) {
    if (x === "new") { location.reload(); return; }
    SI.recFirst = 0; siRecBar(false); toast("Couldn't load the league records. Close and reopen SPL HQ to try again.");
  });
}
function siRecCheck() { return siRecPull("ld").then(function (x) { return x === "new"; }); } // dataCheck: true = a newer copy is on the phone
function siRecPH(ok, bad) { // player-history.js, from the phone's copy or the league server
  setTimeout(function () {
    if (window.PLAYER_HISTORY) return ok();
    var o = siRecObj("ph"); if (o) { window.PLAYER_HISTORY = o; ok(); siRecPull("ph"); return; } // newer copy, if any, is used next open
    siRecPull("ph").then(function (x) { var o2 = x === "new" && siRecObj("ph"); if (o2) { window.PLAYER_HISTORY = o2; ok(); } else if (bad) bad(); });
  }, 0);
}
if (SI_REC) { var siRecLD = siRecObj("ld"); if (siRecLD) window.LEAGUE_DATA = siRecLD; }

// ---------- boot: called from the app's script right before its first render()
function siBoot() {
  var h = location.hash.slice(1), q = null;
  if (h) try { q = new URLSearchParams(h); } catch (e) { q = null; }
  if (q && (q.get("id_token") || (q.get("error") && q.get("state")))) SI.gret = { token: q.get("id_token") || "", state: q.get("state") || "", error: q.get("error") || "" };
  else if (q && /^[A-Fa-f0-9]{12}$/.test(q.get("claim") || "")) SI.claim = q.get("claim").toUpperCase();
  if (SI.gret || SI.claim) try { history.replaceState(null, "", location.pathname + location.search + "#signin"); } catch (e) { location.hash = "signin"; }
  else if (!store("token") && siLs("claimkey")) try { history.replaceState(null, "", location.pathname + location.search + "#signin"); SI.step = "check"; } catch (e) {}
  var oldIn = SCREENS.signin, oldAfter = SCREENS.signin.after;
  SCREENS.signin = function (a) { if (SI.pass) return oldIn(a); if (ME && !SI.gret && !SI.claim) return SCREENS.you(); return '<div id="siBox">' + siDraw() + '</div>'; };
  SCREENS.signin.after = function (a) {
    if (SI.pass) { if (oldAfter) oldAfter(a); var v = $("#view"); if (v && v.firstElementChild) v.insertAdjacentHTML("beforeend", '<p style="text-align:center"><button class="btn ghost" onclick="siPassOff()">‹ Back to Google / emailed code</button></p>'); return; }
    if (!$("#siBox")) return;
    siWire(); siResume();
  };
  var oldOps = SCREENS.ops, oldOpsAfter = SCREENS.ops.after;
  SCREENS.ops = function (a) {
    var html = oldOps(a); if (!ME || !isOps()) return html;
    var sec = opsSec("signin", SI_LAB ? "🔐 Sign-in (lab)" : "🔐 Sign-in", "opsSi", '<p class="muted">Loading…</p>', "…");
    var at = html.search(/<details[^>]*data-k="owners"/), end = at < 0 ? -1 : html.indexOf("</details>", at);
    return end < 0 ? html + sec : html.slice(0, end + 10) + sec + html.slice(end + 10);
  };
  SCREENS.ops.after = function (a) { if (oldOpsAfter) oldOpsAfter(a); if ($("#opsSi")) siDeskLoad(); };
  if (SI_REC) { var siOldSetMe = setMe; setMe = function () { var x = siOldSetMe.apply(this, arguments); setTimeout(siRecFirst, 0); return x; }; if (ME) siRecFirst(); }
  if (!SI_LAB) return;
  var tag = document.createElement("div"); tag.textContent = "🧪 Lab"; tag.setAttribute("aria-hidden", "true");
  tag.style.cssText = "position:fixed;left:8px;bottom:calc(74px + env(safe-area-inset-bottom));z-index:50;font:700 11px var(--mono,monospace);padding:3px 7px;border-radius:8px;background:var(--gold,#e0b84f);color:#111;opacity:.85;pointer-events:none";
  document.body.appendChild(tag);
}
window.siPassOff = function () { SI.pass = false; SI.step = "home"; SI.msg = ""; render(); };

// ---------- screens (drawn into #siBox; SI.step says which)
function siPaint(step, msg) { SI.step = step; SI.msg = msg || ""; var b = $("#siBox"); if (!b) { go("signin"); return; } b.innerHTML = siDraw(); siWire(); var v = $("#view"); if (v) v.scrollTop = 0; }
function siCard(title, sub, body) { return '<h2>' + title + '</h2>' + (sub ? '<p class="muted" style="margin:-6px 0 12px">' + sub + '</p>' : '') + '<div class="card">' + body + '</div>'; }
function siErrP() { return '<p id="siErr" role="alert" class="coral" style="min-height:1.2em;margin:10px 0 0;font-size:14px">' + esc(SI.msg) + '</p>'; }
function siWait(t) { return '<h2>Sign in</h2><div class="card"><p class="muted" style="margin:0">' + esc(t) + '</p></div>'; }
function siDraw() {
  var s = SI.step, p = SI.peek;
  if (s === "wait") return siWait(SI.msg || "One moment…");
  if (s === "check") return siWait("Checking your claim…");
  if (s === "home") return back("home", "Home") + siCard(p ? "Claim " + esc(p.team) : "Sign in", p ? esc(p.name) + "'s team" : "",
      '<p style="margin:0 0 14px">' + (p ? "Sign in with the Google account or email you want to use for SPL HQ from now on." : "Sign in once on this phone. New here? Sign in, then pick your team, and Mike checks it's yours.") + '</p>' +
      (SI_GOOGLE_ID ? '<p style="margin:0 0 10px"><button class="btn ghost" id="siG" style="width:100%">' + SI_GLOGO + 'Sign in with Google</button></p>' : '') +
      '<p style="margin:0"><button class="btn ghost" id="siE" style="width:100%">✉️ Email me a code</button></p>' + siErrP() +
      '<p class="muted" style="font-size:13px;margin:12px 0 0">On iPhone, add the app to your Home Screen first (Share → Add to Home Screen), then sign in there.</p>') +
    '<p style="text-align:center"><button class="btn ghost" id="siP">Have a passphrase? Use it ›</button></p>';
  if (s === "email") return siCard("Email me a code", "We'll email you a 6-digit code.",
      '<label class="eyebrow" for="siMail">Your email</label><input type="text" id="siMail" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="120" value="' + esc(SI.email) + '">' + siErrP() +
      '<div class="row" style="margin-top:12px;gap:8px"><button class="btn ghost" id="siBack" style="flex:1">Back</button><button class="btn" id="siSend" style="flex:2">Send my code</button></div>');
  if (s === "code") return siCard("Type your code", 'We emailed a code to <b>' + esc(SI.email) + '</b>. It works for 10 minutes.',
      '<label class="eyebrow" for="siCode">6-digit code</label><input type="text" id="siCode" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength="6" style="font:700 22px var(--mono);letter-spacing:.3em;text-align:center">' +
      '<p class="muted" style="font-size:13px;margin:8px 0 0">Not there? Check spam, or the Promotions tab in Gmail.</p>' + siErrP() +
      '<p style="margin-top:12px"><button class="btn" id="siGo" style="width:100%">Sign in</button></p>' +
      '<p style="text-align:center;margin:12px 0 0;font-size:14px"><a href="javascript:void 0" id="siNew">Send a new code</a> · <a href="javascript:void 0" id="siOther">Use a different email</a></p>');
  if (s === "teams") return siCard("Which team is yours?", (SI.inviteBad ? "That invite link ran out, so pick your team. " : "") + "Signed in as " + esc(SI.email),
      OWNERS.slice().sort(function (a, b) { return a.team.localeCompare(b.team); }).map(function (o) {
        return '<button class="btn ghost" data-siown="' + esc(o.id) + '" style="display:block;width:100%;text-align:left;margin:0 0 8px"><b>' + esc(o.team) + '</b><br><small class="muted">' + esc(o.name) + '</small></button>'; }).join("") +
      '<p style="text-align:center;margin:8px 0 0"><a href="javascript:void 0" id="siBack">Start over</a></p>');
  if (s === "confirm") { var o = siOwner(SI.pick); return siCard("Claim " + esc(o.team) + "?", esc(o.name) + "'s team",
      '<p style="margin:0">If Mike has ' + esc(SI.email) + ' on file for this team, you\'re in right away. If not, he checks it\'s you first.</p>' + siErrP() +
      '<div class="row" style="margin-top:12px;gap:8px"><button class="btn ghost" id="siNo" style="flex:1">Back</button><button class="btn" id="siYes" style="flex:2">Claim it</button></div>'); }
  if (s === "pending") { var t = SI.r && (SI.r.team || siOwner(SI.r.owner).team) || "your team"; return siCard("Almost there", "",
      '<p style="margin:0">Mike checks that <b>' + esc(t) + '</b> is yours, then you\'re in. He gets a heads-up now.</p>' +
      '<p class="muted" style="font-size:13px">This phone remembers. Open SPL HQ again later and you\'ll be signed in once he says yes.</p>' + siErrP() +
      '<p style="margin-top:12px"><button class="btn" id="siChk" style="width:100%">Check again</button></p>' +
      '<p style="text-align:center;margin:12px 0 0;font-size:14px"><a href="javascript:void 0" id="siOver">Not your team? Start over</a></p>'); }
  return siWait("One moment…");
}
function siWire() {
  var s = SI.step, on = function (id, f) { var el = $("#" + id); if (el) el.onclick = f; };
  if (s === "home") { on("siG", siGoogle); on("siE", function () { siPaint("email"); }); on("siP", function () { SI.pass = true; render(); }); }
  if (s === "email") {
    var m = $("#siMail"); setTimeout(function () { if (m) m.focus(); }, 50);
    on("siBack", function () { siPaint("home"); });
    m.onkeydown = function (ev) { if (ev.key === "Enter") $("#siSend").click(); };
    on("siSend", function () {
      var v = m.value.trim(); if (!/^\S+@\S+\.\S+$/.test(v)) { siErr("Type your email"); return; }
      SI.email = v; siBusy("siSend", true, "Sending…");
      api("codesend", { email: v }).then(function (r) { if (r.ok) siPaint("code"); else { siBusy("siSend", false, "Send my code"); siErr(r.error || "Didn't send"); } })
        .catch(function (e) { siBusy("siSend", false, "Send my code"); siErr(e.message); });
    });
  }
  if (s === "code") {
    var c = $("#siCode"); setTimeout(function () { if (c) c.focus(); }, 50);
    var goC = function () { var v = c.value.replace(/\D/g, ""); if (v.length !== 6) { siErr("Type the 6 digits from the email"); return; }
      if (goC.busy) return; goC.busy = 1; siBusy("siGo", true, "Signing in…");
      api("codecheck", { email: SI.email, code: v, invite: SI.claim }).then(function (r) { goC.busy = 0;
        if (!r.ok && !r.needTeam && !r.pending) { siBusy("siGo", false, "Sign in"); siErr(r.error || "That didn't work"); c.select(); return; } siAfter(r); })
        .catch(function (e) { goC.busy = 0; siBusy("siGo", false, "Sign in"); siErr(e.message); }); };
    on("siGo", goC); c.oninput = function () { siErr(""); if (c.value.replace(/\D/g, "").length === 6) goC(); };
    c.onkeydown = function (ev) { if (ev.key === "Enter") goC(); };
    on("siNew", function () { api("codesend", { email: SI.email }).then(function (r) { toast(r.ok ? "New code sent ✓" : (r.error || "Didn't send")); }).catch(function (e) { toast(e.message); }); });
    on("siOther", function () { siPaint("email"); });
  }
  if (s === "teams") {
    on("siBack", function () { siPaint("home"); });
    document.querySelectorAll("[data-siown]").forEach(function (b) { b.onclick = function () { SI.pick = b.dataset.siown; siPaint("confirm"); }; });
  }
  if (s === "confirm") {
    on("siNo", function () { siPaint("teams"); });
    on("siYes", function () { siPaint("wait", "Claiming " + siOwner(SI.pick).team + "…");
      api("claim", { ticket: SI.ticket, owner: SI.pick }).then(function (r) { if (r.again) { siPaint("home", r.error); return; } siAfter(r); })
        .catch(function (e) { siPaint("confirm", e.message); }); });
  }
  if (s === "pending") {
    on("siChk", function () { siBusy("siChk", true, "Checking…"); siClaimCheck(true); });
    on("siOver", function () { siLs("claimkey", null); siPaint("home"); });
  }
}
function siErr(m) { var e = $("#siErr"); if (e) e.textContent = m || ""; }
function siBusy(id, on, label) { var b = $("#" + id); if (!b) return; b.disabled = on; if (label) b.textContent = label; }

// ---------- Google: full-page trip there and back
function siGoogle() {
  var st = { state: siRand(16), nonce: siRand(16), invite: SI.claim, at: Date.now() };
  if (siLs("gs", JSON.stringify(st)) === null && !siLs("gs")) { siErr("This phone blocked the sign-in. Try Email me a code."); return; }
  var backTo = location.origin + location.pathname.replace(/index\.html$/, "");
  location.href = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({ client_id: SI_GOOGLE_ID, redirect_uri: backTo, response_type: "id_token",
    scope: "openid email profile", nonce: st.nonce, state: st.state, prompt: "select_account" }).toString();
}
function siGoogleBack() {
  var g = SI.gret, st = null; SI.gret = null; try { st = JSON.parse(siLs("gs") || "null"); } catch (e) {} siLs("gs", null);
  if (st && st.invite) SI.claim = st.invite;
  var then = function (f) { (SI.claim ? siPeek() : Promise.resolve()).then(f); };
  if (!st || st.state !== g.state || Date.now() - st.at > 30 * 6e4) { then(function () { siPaint("home", "That Google sign-in didn't start on this phone. Try again."); }); return; }
  if (g.error || !g.token) { then(function () { siPaint("home", g.error === "access_denied" ? "" : "Google didn't sign you in. Try again, or use Email me a code."); }); return; }
  siPaint("wait", "Signing you in…");
  api("gsignin", { credential: g.token, nonce: st.nonce, invite: st.invite || "" }).then(function (r) { then(function () { siAfter(r); }); })
    .catch(function (e) { then(function () { siPaint("home", e.message); }); });
}

// ---------- after Google or a code: in, pick your team, waiting on Mike, or an error
function siAfter(r) {
  if (r.ok && r.token) { siIn(r); return; }
  if (r.needTeam) { SI.ticket = r.ticket; SI.email = r.email || SI.email; SI.inviteBad = !!r.inviteBad; siPaint("teams"); return; }
  if (r.pending) { if (r.key) siLs("claimkey", r.key); SI.r = r; siPaint("pending"); return; }
  siPaint("home", r.error || "That didn't work. Try again.");
}
function siIn(r) {
  siLs("claimkey", null); siLs("gs", null); SI.claim = ""; SI.peek = null; SI.step = "home";
  store("token", r.token); setMe(r); toast("Welcome, " + r.me.name + "!"); go("home");
}
function siClaimCheck(tapped) {
  var k = siLs("claimkey"); if (!k) { siPaint("home"); return; }
  if (!tapped) siPaint("check");
  api("claimstatus", { key: k }).then(function (r) {
    if (r.ok && r.token) { siIn(r); return; }
    if (r.pending) { SI.r = r; siPaint("pending", tapped ? "Not yet. Mike hasn't approved it." : ""); return; }
    siLs("claimkey", null); siPaint("home", r.error || "That claim isn't open anymore. Sign in again.");
  }).catch(function (e) { SI.r = SI.r || null; siPaint("pending", e.message); });
}
function siPeek() {
  if (!SI.claim) return Promise.resolve(null);
  return api("claimpeek", { invite: SI.claim }).then(function (r) { SI.peek = r.ok ? { owner: r.owner, name: r.name, team: r.team } : null; if (!r.ok) SI.claimBad = r.error; return SI.peek; }).catch(function () { return null; });
}
function siResume() { // something to finish when the screen opens: Google's answer, an invite link, a claim waiting on Mike
  if (SI.gret) { siGoogleBack(); return; }
  if (SI.claim && !SI.peek && SI.step === "home") { siPaint("wait", "Opening your invite…");
    siPeek().then(function (p) { if (p && ME && ME.owner === p.owner) { SI.claim = ""; go("home"); return; } // already signed in as that team
      if (!p) { SI.claim = ""; siPaint("home", SI.claimBad || "That invite link didn't work. Sign in, then pick your team."); } else siPaint("home"); }); return; }
  if (SI.step === "check" && siLs("claimkey") && !store("token")) siClaimCheck(false);
}

// ---------- 🛠️ Ops desk → 🔐 Sign-in: team claims, who signs in with what, invite links, unlink
var SID = null;
function siDeskLoad() { authed("signdesk").then(function (r) { if (!r.ok) throw new Error(r.error || "Didn't load"); SID = r; siDeskDraw();
    authed("records", { part: "ld", peek: 1 }).then(function (x) { if (x && x.ok && SID) { SID.recSrc = x.src; siDeskDraw(); } }).catch(function () {});
    authed("robotkey").then(function (x) { if (x && x.ok && SID) { SID.rk = x; siDeskDraw(); } }).catch(function () {}); }) // 🔑 ops only
  .catch(function (e) { var el = $("#opsSi"); if (el) el.innerHTML = '<p class="coral">' + esc(e.message) + '</p>'; opsBadge("opsSi", "error", "stale"); }); }
function siDeskDraw(made) {
  var el = $("#opsSi"); if (!el || !SID) return;
  var linked = OWNERS.filter(function (o) { return (SID.logins[o.id] || []).length; }).length, cl = SID.claims || [];
  opsBadge("opsSi", cl.length ? cl.length + " claim" + (cl.length > 1 ? "s" : "") + " waiting" : linked + " of " + OWNERS.length + " linked", cl.length ? "confirm" : "ok");
  var h = '<p class="muted" style="font-size:13px;margin:0 0 10px">Google sign-in: ' + (SID.google ? '<b>on</b>' : '<b>off</b> (no client ID yet). Emailed codes work.') + ' Passphrases keep working too.</p>';
  if (SID.recSrc) h += '<p class="muted" style="font-size:13px;margin:0 0 10px">📚 League records: ' + (SID.recSrc === "private" ? "<b>from the private repo</b> (spl-hq-data) ✓" : SID.recSrc === "public-newer" ? "<b>from the public site</b> for now: its copy is newer, because the robots still run there." : "<b>from the public site</b>. The league server's GitHub key can't read spl-hq-data yet.") + "</p>";
  // 🔑 12/16: the ledger answers only the ledger robot once it sends this key. Copy button only: the key never shows on screen (screenshots).
  if (SID.rk) h += '<p class="muted" style="font-size:13px;margin:0 0 10px">🔑 Ledger robot key: ' + (SID.rk.usedAt ? '<b>in use</b> ✓ The ledger answers only the robot now.' :
    '<b>not in spl-hq-data yet</b>. Copy it and add it there as the ROBOT_KEY secret.') + ' <button class="btn ghost" id="siRkC" style="padding:4px 10px;font-size:12px">Copy key</button></p>';
  if (made) { var link = location.origin + location.pathname.replace(/index\.html$/, "") + "#claim=" + made.code,
    msg = made.name + ", here's your SPL HQ sign-in link. Open it on your phone and sign in with Google or your email. It works for 14 days:\n\n" + link;
    h += '<div class="card" style="border-color:var(--lime);margin:0 0 10px"><div class="eyebrow">📨 Invite for ' + esc(made.team) + '</div><p style="font-size:13px;margin:0 0 8px">Send this to ' + esc(made.name) + ' only: whoever opens it and signs in gets the team. Shown once.</p>' +
      '<input type="text" id="siInvL" readonly value="' + esc(link) + '"><div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap"><button class="btn" id="siInvC">Copy link</button>' +
      '<a class="btn ghost" href="sms:' + esc(made.phone || "") + '&body=' + encodeURIComponent(msg) + '">💬 Text it</a></div></div>'; }
  if (cl.length) h += '<div class="eyebrow gold">🙋 Team claims</div>' + cl.map(function (c) {
    return '<div class="card" style="margin:0 0 8px"><b>' + esc(c.team) + '</b> <span class="muted">(' + esc(c.name) + ')</span><p style="font-size:13px;margin:4px 0 8px">' + esc(c.email) + ' · ' + (c.how === "google" ? "Google" : "emailed code") + '</p>' +
      '<div class="row" style="gap:8px"><button class="btn" data-sicl="claimok" data-id="' + esc(c.id) + '">Approve</button><button class="btn ghost" data-sicl="claimno" data-id="' + esc(c.id) + '">Not theirs</button></div></div>'; }).join("");
  h += '<div class="eyebrow" style="margin-top:6px">👥 Teams</div>' + OWNERS.map(function (o) {
    var l = SID.logins[o.id] || [], inv = SID.invites[o.id];
    return '<div style="padding:8px 0;border-top:1px solid var(--line)"><div class="row" style="justify-content:space-between;gap:8px"><span><b>' + esc(o.team) + '</b> <small class="muted">' + esc(o.name) + '</small></span>' +
      '<button class="chip" data-siinv="' + esc(o.id) + '">📨 ' + (inv ? "New invite" : "Invite") + '</button></div>' +
      '<div style="font-size:13px;margin-top:4px">' + (l.length ? l.map(function (e) { return esc(e) + ' <a href="javascript:void 0" data-siun="' + esc(o.id) + '" data-em="' + esc(e) + '" class="coral">unlink</a>'; }).join(" · ") : '<span class="muted">No email linked yet</span>') +
      (inv ? ' <span class="muted">· invite open until ' + esc(new Date(inv).toLocaleDateString(undefined, { month: "short", day: "numeric" })) + '</span>' : '') + '</div></div>'; }).join("");
  el.innerHTML = h;
  if ($("#siRkC")) $("#siRkC").onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(SID.rk.key) : Promise.reject()).then(function () { toast("Robot key copied"); }, function () { toast("Couldn't copy. Try again in Chrome."); }); };
  if ($("#siInvC")) $("#siInvC").onclick = function () { var i = $("#siInvL"); i.select(); (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).then(function () { toast("Link copied"); }, function () { document.execCommand("copy"); toast("Link copied"); }); };
  var act = function (b, body, ok) { b.disabled = true; authed("signact", body).then(function (r) { if (!r.ok) throw new Error(r.error); SID = r; siDeskDraw(r.made); if (ok) toast(ok); })
    .catch(function (e) { b.disabled = false; toast(e.message); }); };
  el.querySelectorAll("[data-sicl]").forEach(function (b) { b.onclick = function () { act(b, { op: b.dataset.sicl, target: b.dataset.id }, b.dataset.sicl === "claimok" ? "Approved: they're in next time they open the app" : "Turned down"); }; });
  el.querySelectorAll("[data-siinv]").forEach(function (b) { b.onclick = function () { var o = siOwner(b.dataset.siinv);
    if (SID.invites[o.id] && !confirm("Make a new invite for " + o.team + "? The old link stops working.")) return; act(b, { op: "invite", target: o.id }); }; });
  el.querySelectorAll("[data-siun]").forEach(function (b) { b.onclick = function () { var o = siOwner(b.dataset.siun);
    if (!confirm("Take " + b.dataset.em + " off " + o.team + "? Every phone signed in as " + o.team + " gets signed out. " + o.name + " can sign back in with a passphrase or another linked email.")) return; act(b, { op: "unlink", target: o.id, email: b.dataset.em }, "Unlinked"); }; });
}
