/**
 * SPL HQ — backend part mod_nudge.js (📨 Desk nudge, Mike 12/1).
 * Evaluated by logic.js (parts_) inside the core's own scope. Pushing it = deploying it. Bump VERSION in logic.js with any change here.
 */

// Mike 12/1: "Joe came in that one time and hasn't really shown up since… an email that showcases how he could get inbound
// communications… 'your Ops Manager has six questions waiting'… it serves a couple purposes": ① show Joe the app can email him when
// something lands on his desk, ② a light nudge to come back in. One HTML email, built from what is actually waiting on that owner's
// desk right now (unanswered questions, trades/rule ideas he rules on, a season schedule waiting for his OK) + what's new in the app
// since he was last in (the app sends its RELEASES items; the backend can't read index.html). Nothing waiting = nothing to send.
// Ops desk → 📨 Desk nudge: Preview (the exact email, on Mike's phone) → Send. The address is the owner's own Settings email; if he
// hasn't set one, Mike types it once and can save it to his Settings (Owners tab, never the repo) and turn his desk alerts on.
// 🤖 Auto nudge (off until Mike turns it on): the hourly tick sends the same email when something has waited NUDGE_WAIT_H, he hasn't
// opened the app in NUDGE_IDLE_D days and the last nudge was NUDGE_EVERY_D+ days ago. Daytime ET only.
var NUDGE_GAP_H = 6, NUDGE_WAIT_H = 48, NUDGE_IDLE_D = 3, NUDGE_EVERY_D = 7;

function hx_(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function nudgeState_() { return jsonProp_("NUDGE", { auto: false, last: {} }); }
function nudgeSave_(s) { setProp_("NUDGE", JSON.stringify(s)); }
function nudgeWho_(id) {
  var list = owners_(), o = id ? list.filter(function (x) { return x.owner === id; })[0] : null;
  return o || list.filter(function (x) { return isRole_(x, "commish") && !isRole_(x, "ops"); })[0] || null;
}
// Last time this owner had the app open (Usage tab), else his last sign-in.
function lastIn_(o) {
  var t = o.last_seen ? new Date(o.last_seen).getTime() : 0;
  try { rows_("Usage").forEach(function (r) { if (r.who === o.owner && r.ts) t = Math.max(t, new Date(r.ts).getTime()); }); } catch (e) {}
  return t ? new Date(t) : null;
}
// What's waiting on this owner's desk. oldest = when the oldest waiting thing landed (the auto nudge waits NUDGE_WAIT_H on it).
function nudgeItems_(o) {
  var desk = isRole_(o, "commish") || isRole_(o, "ops"), out = { qs: [], trades: 0, ideas: 0, plan: null, oldest: null };
  if (!desk) return out;
  var seen = function (t) { t = t ? new Date(t) : null; if (t && (!out.oldest || t < out.oldest)) out.oldest = t; };
  var mine = myAnswers_(o.owner);
  openQs_().forEach(function (x) { var a = mine[x.qid]; if (a && (!x.asked || !a.ts || new Date(a.ts) >= new Date(x.asked))) return; out.qs.push(x.q); seen(x.asked || x.ts); });
  if (isRole_(o, "commish") && !isRole_(o, "ops")) {
    out.ideas = rows_("Matters").filter(function (m) { if (m.status !== "idea") return false; seen(m.ts); return true; }).length;
    out.trades = Math.max(0, reviewCount_(o) - out.ideas);
    if (out.trades) seen(new Date(Date.now() - 36e5));
    try { var p = rows_("SchedPlans").filter(function (r) { return r.status === "draft"; }).pop(); if (p) { out.plan = { season: Number(p.season) }; seen(p.ts); } } catch (e) {}
  }
  out.n = out.qs.length + out.trades + out.ideas + (out.plan ? 1 : 0);
  return out;
}
function plural_(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
// The email. from = the ops owner sending it (his name goes on the questions: "Mike has 4 questions for you").
function nudgeMail_(o, from, it, news, note) {
  var first = String(o.name || o.owner).split(" ")[0], fromN = String(from && from.name || "Your Ops Manager").split(" ")[0], bits = [];
  if (it.qs.length) bits.push(plural_(it.qs.length, "question") + " from " + fromN);
  if (it.trades) bits.push(plural_(it.trades, "trade") + " to rule on");
  if (it.ideas) bits.push(plural_(it.ideas, "rule idea"));
  if (it.plan) bits.push("the " + it.plan.season + " schedule");
  var subject = it.n ? "📥 Waiting on your desk: " + bits.join(" · ") : news.length ? "🆕 New in SPL HQ since you were in" : "";
  if (!subject) return null;
  var navy = "#041E42", blue = "#1E407C", gold = "#B88A2E", muted = "#5F666D", line = "#D9DCE0";
  var btn = function (href, t) { return '<a href="' + hx_(APP_URL + href) + '" style="display:inline-block;background:' + blue + ';color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:10px 16px;border-radius:10px">' + hx_(t) + '</a>'; };
  var row = function (icon, title, sub, href, cta, list) {
    return '<tr><td style="padding:14px 0;border-top:1px solid ' + line + '"><div style="font-size:16px;font-weight:800;color:' + navy + '">' + icon + ' ' + hx_(title) + '</div>' +
      (sub ? '<div style="font-size:13px;color:' + muted + ';margin-top:3px">' + hx_(sub) + '</div>' : '') +
      (list && list.length ? '<ol style="margin:8px 0 0 20px;padding:0;font-size:14px;color:#0B1F3A">' + list.map(function (q) { return '<li style="margin:4px 0">' + hx_(clip_(q, 140)) + '</li>'; }).join("") + '</ol>' : '') +
      '<div style="margin-top:10px">' + btn(href, cta) + '</div></td></tr>'; };
  var rows = "";
  if (it.qs.length) rows += row("📋", fromN + " has " + plural_(it.qs.length, "question") + " for you", "Tap an answer; a note is optional. Each one moves the 2027 rulebook along.", "#joe", "Answer them →", it.qs.slice(0, 8));
  if (it.trades) rows += row("🤝", plural_(it.trades, "trade") + " waiting on your call", "", "#desk", "Open your desk →");
  if (it.ideas) rows += row("💡", plural_(it.ideas, "rule idea") + " from owners", "Put it to a league vote or set it aside.", "#desk", "See " + (it.ideas === 1 ? "it" : "them") + " →");
  if (it.plan) rows += row("🗓️", "The " + it.plan.season + " schedule is ready for your OK", "Built from the divisions. Approve it and it goes onto ESPN in one shot.", "#sched", "Review it →");
  var newBlock = news.length ? '<tr><td style="padding:16px 0 4px;border-top:1px solid ' + line + '"><div style="font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:' + gold + '">🆕 New since you were last in</div>' +
    news.slice(0, 5).map(function (n) { return '<div style="margin-top:10px"><a href="' + hx_(APP_URL + "#" + (n.go || "new")) + '" style="color:' + blue + ';font-weight:700;text-decoration:none">' + hx_(n.t) + '</a><div style="font-size:13px;color:' + muted + '">' + hx_(clip_(n.s, 160)) + '</div></div>'; }).join("") + '</td></tr>' : "";
  var noteBlock = note ? '<tr><td style="padding:0 0 14px"><div style="border-left:3px solid ' + gold + ';padding:6px 12px;font-size:15px;color:#0B1F3A;font-style:italic">' + hx_(note).replace(/\n/g, "<br>") + '</div><div style="font-size:12px;color:' + muted + ';margin-top:4px">— ' + hx_(fromN) + '</div></td></tr>' : "";
  var html = '<div style="background:#E8EAED;padding:20px 10px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border-collapse:separate">' +
    '<tr><td style="background:' + navy + ';padding:16px 20px;border-bottom:3px solid #A2AAAD"><div style="color:#96BEE6;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">SPL HQ · Commish desk</div>' +
    '<div style="color:#fff;font-size:22px;font-weight:800;margin-top:4px">' + (it.n ? "📥 " + (bits.length === 1 ? bits[0] : plural_(it.n, "thing") + " waiting on you") : "🆕 What's new") + '</div></td></tr>' +
    '<tr><td style="padding:18px 20px 6px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%">' +
    '<tr><td style="padding:0 0 12px;font-size:15px;color:#0B1F3A">' + hx_(first) + ',</td></tr>' + noteBlock + rows + newBlock +
    '<tr><td style="padding:20px 0 6px;border-top:1px solid ' + line + ';text-align:center">' + btn(it.n ? "#desk" : "#new", "Open SPL HQ") + '</td></tr></table></td></tr>' +
    '<tr><td style="padding:14px 20px 18px;background:#F7F8F9;font-size:12px;color:' + muted + ';line-height:1.5">This email came from SPL HQ itself. The app can let you know like this whenever something lands on your desk: a new question, a trade that needs your call, a schedule to approve. Turn those on or off in SPL HQ → your initials → Settings.</td></tr>' +
    '</table></div>';
  var text = first + ",\n\n" + (note ? note + "\n— " + fromN + "\n\n" : "") + (it.n ? "Waiting on your desk in SPL HQ: " + bits.join(", ") + ".\n" : "") +
    (it.qs.length ? "\n" + it.qs.slice(0, 8).map(function (q, i) { return (i + 1) + ". " + clip_(q, 140); }).join("\n") + "\n\nAnswer: " + APP_URL + "#joe\n" : "") +
    (news.length ? "\nNew since you were last in:\n" + news.slice(0, 5).map(function (n) { return "• " + n.t; }).join("\n") + "\n" : "") + "\nOpen SPL HQ: " + APP_URL + (it.n ? "#desk" : "#new");
  return { subject: "SPL HQ · " + subject, html: html, text: text };
}
function cleanNews_(news) {
  return (Array.isArray(news) ? news : []).slice(0, 5).map(function (n) { return { t: clip_(n && n.t, 80), s: clip_(n && n.s, 200), go: String(n && n.go || "new").replace(/[^a-z0-9=@!_-]/gi, "").slice(0, 30) }; }).filter(function (n) { return n.t; });
}
// Ops: op = peek (who, address on file, what's waiting, last in, last nudge, auto) · preview · send · auto (on/off).
function nudge_(me, b) {
  b = b || {}; var o = nudgeWho_(b.owner); if (!o) return { ok: false, error: "No commish found." };
  var st = nudgeState_(), it = nudgeItems_(o), li = lastIn_(o), news = cleanNews_(b.news);
  var base = { ok: true, owner: o.owner, name: o.name, email: String(o.email || ""), alertsOn: !!notifyOf_(o).commish, lastIn: li ? li.toISOString() : "",
    items: { qs: it.qs, trades: it.trades, ideas: it.ideas, plan: it.plan, n: it.n }, cc: nudgeCc_({ to: String(o.email || "") }, me), last: st.last[o.owner] || null, auto: !!st.auto,
    desks: owners_().filter(function (x) { return isRole_(x, "commish") && !isRole_(x, "ops"); }).map(function (x) { return { owner: x.owner, name: x.name }; }) };
  if (b.op === "auto") { st.auto = !!b.on; nudgeSave_(st); log_("nudge", "auto " + (st.auto ? "on" : "off") + " by " + me.owner); base.auto = st.auto; return base; }
  if (!b.op || b.op === "peek") return base;
  var m = nudgeMail_(o, me, it, news, clip_(b.note, 600).trim());
  if (!m) return { ok: false, error: "Nothing's waiting on " + o.name + "'s desk and nothing new to show him, so there's nothing to send." };
  if (b.op === "preview") { base.subject = m.subject; base.html = m.html; return base; }
  if (b.op !== "send") return { ok: false, error: "Unknown op" };
  var to = String(b.to || o.email || "").split(/[,;\s]+/).filter(Boolean)[0] || "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { ok: false, error: o.email ? "That email doesn't look right." : o.name + " has no email in his Settings yet. Type it in first." };
  var prev = st.last[o.owner]; if (prev && !b.again && (Date.now() - new Date(prev.at).getTime()) / 36e5 < NUDGE_GAP_H) return { ok: false, again: true, error: o.name + " got one " + ago_(prev.at) + ". Send another anyway?" };
  if (MailApp.getRemainingDailyQuota() <= 10) return { ok: false, error: "Out of emails for today (Google's daily limit). Try tomorrow." };
  var opt = { to: to, subject: m.subject, htmlBody: m.html, body: m.text, name: "SPL HQ" }; nudgeCc_(opt, me);
  MailApp.sendEmail(opt);
  if (b.save || b.alerts) { var list = owners_(), i = -1; list.forEach(function (x, k) { if (x.owner === o.owner) i = k; });
    if (i >= 0) { var r = list[i]; if (b.save && !r.email) r.email = to; if (b.alerts) { var n = notifyOf_(r); n.commish = true; r.notify = JSON.stringify(n); } setRow_("Owners", i, r); } }
  st.last[o.owner] = { at: new Date().toISOString(), by: me.owner, n: it.n, subject: m.subject, how: "desk" }; nudgeSave_(st);
  log_("nudge", o.owner + " · " + it.n + " waiting · by " + me.owner);
  base.last = st.last[o.owner]; base.sent = true; return base;
}
// Mike 12/1: "when any nudge goes out, make sure I'm CCed". Every ops owner's Settings email is CC'd (desk sends and 🤖 auto alike);
// the sender's is also the reply-to, so Joe's reply lands with Mike. Falls back to the ops inbox if no ops owner has an email set.
function nudgeCc_(opt, from) {
  var first = function (o) { return String(o && o.email || "").split(/[,;\s]+/)[0] || ""; }, to = String(opt.to).toLowerCase();
  var cc = owners_().filter(function (x) { return isRole_(x, "ops"); }).map(first).filter(function (e, i, a) { return e && a.indexOf(e) === i && e.toLowerCase() !== to; });
  if (!cc.length) cc = String(opsEmails_() || "").split(",").filter(function (e) { return e && e.toLowerCase() !== to; });
  if (cc.length) opt.cc = cc.join(",");
  var rt = first(from) || cc[0]; if (rt) opt.replyTo = rt;
  return opt.cc || "";
}
function ago_(ts) { var h = (Date.now() - new Date(ts).getTime()) / 36e5; return h < 1 ? Math.max(1, Math.round(h * 60)) + " min ago" : Math.round(h) + " h ago"; }
// 🤖 Hourly (tick): the auto nudge. Returns what it did for the tick journal.
function nudgeTick_() {
  var st = nudgeState_(); if (!st.auto) return "";
  var hr = Number(Utilities.formatDate(new Date(), "America/New_York", "H")); if (hr < 9 || hr > 19) return "";
  var from = owners_().filter(function (x) { return isRole_(x, "ops"); })[0] || null, sent = 0;
  owners_().filter(function (x) { return isRole_(x, "commish") && !isRole_(x, "ops") && x.email; }).forEach(function (o) {
    var prev = st.last[o.owner]; if (prev && (Date.now() - new Date(prev.at).getTime()) / 864e5 < NUDGE_EVERY_D) return;
    var it = nudgeItems_(o); if (!it.n || !it.oldest || (Date.now() - it.oldest.getTime()) / 36e5 < NUDGE_WAIT_H) return;
    var li = lastIn_(o); if (li && (Date.now() - li.getTime()) / 864e5 < NUDGE_IDLE_D) return;
    if (prev && li && li < new Date(prev.at) && prev.n === it.n) return; // he hasn't been in since the last one and nothing changed: don't pile on
    var m = nudgeMail_(o, from, it, [], ""); if (!m || MailApp.getRemainingDailyQuota() <= 10) return;
    var opt = { to: String(o.email).split(/[,;\s]+/)[0], subject: m.subject, htmlBody: m.html, body: m.text, name: "SPL HQ" }; nudgeCc_(opt, from);
    MailApp.sendEmail(opt); sent++;
    st.last[o.owner] = { at: new Date().toISOString(), by: "robot", n: it.n, subject: m.subject, how: "auto" }; log_("nudge", o.owner + " · " + it.n + " waiting · auto");
  });
  if (sent) nudgeSave_(st);
  return sent ? String(sent) : "";
}
