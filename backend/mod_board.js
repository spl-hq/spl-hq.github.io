/**
 * SPL HQ — backend part mod_board.js (📣 commish announcements + 🔑 passphrase requests; Mike 11/29, MAFFL parity #2 + #3).
 * Evaluated by logic.js (parts_) inside the core's own scope: every function and var here is callable by plain name from every
 * other file. Pushing it = deploying it. Bump VERSION in logic.js with any change here. Keep under ~90 KB.
 *
 * 📣 Board tab: one row per announcement. Joe (or Mike) posts from the Commish desk → one line in league chat, an email to every owner
 * who has announcements on (on by default), and a card on every owner's Home until it comes down (`until`, or Take it down).
 * The cards ride on the votes read the Home screen already makes (votes_().board), so Home needs no extra call.
 *
 * 🔑 Requests tab: an owner who lost his passphrase or got a new phone asks from the sign-in screen (no sign-in needed, so it's
 * rate-limited and only takes a known owner id + a short note). Ops gets an email and a gold line on the Ops desk → 🔑 Passphrases.
 * Making the owner a new passphrase there closes his request by itself; ✕ dismisses one by hand.
 */
var BOARD_DAYS = [1, 3, 7, 14], BOARD_NEW_H = 48; // stays on Home for N days; "Needs you" for the first 48 h

function pubPost_(r) {
  return { id: String(r.bid), ts: r.ts, by: String(r.by), title: String(r.title), body: String(r.body || ""), until: r.until ? new Date(r.until).toISOString() : "", fresh: Date.now() - new Date(r.ts).getTime() < BOARD_NEW_H * 36e5 };
}
function boardLive_() {
  return rows_("Board").filter(function (r) { return r.status === "on" && Date.now() < new Date(r.until).getTime(); }).reverse().slice(0, 5).map(pubPost_);
}
function announce_(me, b) {
  var title = clip_(b.title, 140).trim(), body = clip_(b.body, 1500).trim(), days = BOARD_DAYS.indexOf(Number(b.days)) >= 0 ? Number(b.days) : 7;
  if (title.length < 3) return { ok: false, error: "Give it a headline first." };
  var now = new Date(), id = "A" + Date.now().toString(36).toUpperCase(), until = new Date(now.getTime() + days * 864e5);
  append_("Board", [id, now, me.owner, title, body, until, "on", now]);
  botPost_("league", "📣 " + me.name + ": " + title + (body ? " · " + body : ""), id);
  owners_().forEach(function (o) { if (o.owner !== me.owner) notify_(o.owner, "announce", "📣 " + title, (body ? body + "\n\n" : "") + "From " + me.name + ". It's on your Home screen in SPL HQ."); });
  log_("announce", id + " " + me.owner + " · " + title);
  return { ok: true, id: id, board: boardLive_() };
}
function announceOff_(me, b) {
  var id = String(b.id || ""), all = rows_("Board"), idx = -1; all.forEach(function (r, i) { if (String(r.bid) === id) idx = i; });
  if (idx < 0) return { ok: false, error: "Announcement not found" };
  var r = all[idx]; r.status = "off"; r.updated_ts = new Date(); setRow_("Board", idx, r); log_("announceoff", id + " " + me.owner);
  return { ok: true, board: boardLive_() };
}

// ---------------------------------------------------------------- 🔑 Passphrase requests (no sign-in: asked from the sign-in screen)
function passReq_(b) {
  var id = String(b.owner || ""), o = owners_().filter(function (x) { return x.owner === id; })[0];
  if (!o) return { ok: false, error: "Pick your name first." };
  var c = CacheService.getScriptCache(), hk = "preq:" + Math.floor(Date.now() / 3.6e6), n = Number(c.get(hk) || 0), ok = "preq:" + id;
  if (c.get(ok)) return { ok: true, again: true }; // already asked in the last 6 h: Mike has it
  if (n >= 10) return { ok: false, error: "Lots of requests this hour. Text Mike or Joe instead." };
  c.put(hk, String(n + 1), 3700); c.put(ok, "1", 6 * 3600);
  var note = clip_(b.note, 200).trim();
  append_("Requests", ["R" + Date.now().toString(36).toUpperCase(), new Date(), id, note, "open", "", ""]);
  mail_("SPL HQ · " + o.name + " needs a passphrase", o.name + " (" + o.team + ") asked for a new passphrase from the sign-in screen." + (note ? "\n\nNote: " + note : "") +
    "\n\nCheck it's really him (text him), then 🛠️ Ops desk → 🔑 Passphrases → " + (o.pin_hash ? "Reset" : "Make one") + ": " + APP_URL + "#ops\nMaking one signs out his old phones and closes the request.");
  log_("passreq", id);
  return { ok: true };
}
function passReqs_() {
  return rows_("Requests").filter(function (r) { return r.status === "open"; }).map(function (r) { return { id: String(r.rid), ts: r.ts, owner: String(r.owner), note: String(r.note || "") }; });
}
function passReqClose_(owner, by, id) { // issue_ closes the owner's open requests; ✕ closes one by id
  var n = 0; rows_("Requests").forEach(function (r, i) {
    if (r.status !== "open" || (id ? String(r.rid) !== id : String(r.owner) !== owner)) return;
    r.status = id ? "dismissed" : "done"; r.done_ts = new Date(); r.done_by = by; setRow_("Requests", i, r); n++;
  });
  return n;
}
function reqDone_(me, b) { var n = passReqClose_("", me.owner, String(b.id || "")); return n ? { ok: true, requests: passReqs_() } : { ok: false, error: "Request not found" }; }
