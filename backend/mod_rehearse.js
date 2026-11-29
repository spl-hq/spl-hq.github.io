/**
 * SPL HQ — backend part mod_rehearse.js (🎭 draft-night rehearsal: 12 bot owners load-test the SPL Draft room; Mike 11/29).
 * Evaluated by logic.js (parts_) inside the core's own scope. Pushing it = deploying it. Bump VERSION in logic.js with any change here.
 *
 * Why: the day 12 owners are all in the draft room (picks, stars, trades, chat, every phone polling) is the heaviest load SPL HQ sees.
 * How: ops taps Start on the Ops desk. The backend opens (or reuses) a REHEARSAL SPL Draft, mints 12 short-lived bot tokens (cache only,
 * 20 min, never written anywhere) and then, in ~40 s steps the Ops phone keeps asking for, sends this web app the traffic 12 phones would:
 * every bot reads the board every 4 s, trades every 10 s, a few sit in chat; bots star players, chat in a private "rehearsal" room, pick
 * when they're on the clock (some "fall asleep" so the clock lapses their turn and they pick late), and offer + accept a few pick trades
 * (left for a commish to ✅ stamp). Requests go out in parallel (UrlFetchApp.fetchAll) to this script's own URL, so they are real, separate
 * executions fighting for the same Sheet, lock and quotas. Bots: no emails (QUIET_), no rate limit, an allow-list of actions, rehearsal
 * drafts only, stars on w 99 (never the real list), chat only in "rehearsal". Report (latency, busy, errors per action) → Ops desk + Log.
 * Stop = tokens deleted, the bots' open offers withdrawn. The rehearsal draft stays open for a look; wipe it from Ops desk → 🗓️ Drafts.
 */
var RH_BOTS_MIN = 20, RH_SLEEPY = 0.15; // share of bot turns that "fall asleep" (lapse, then pick late)
var BOT_OK = { drafts: 1, trades: 1, splpool: 1, chat: 1, chatsend: 1, draftpick: 1, homemark: 1, homeget: 1, offer: 1, respond: 1 };
function botAuth_(t) {
  if (!/^bot~/.test(String(t || ""))) return null;
  var id = CacheService.getScriptCache().get("bot:" + t); if (!id) return null;
  var o = owners_().filter(function (x) { return x.owner === id; })[0]; if (!o) return null;
  var b = {}; Object.keys(o).forEach(function (k) { b[k] = o[k]; }); b.role = "owner"; b._bot = true; b.email = ""; return b;
}
function botGate_(b) {
  if (!BOT_OK[b.action]) return "Bots can't " + b.action + ".";
  if (b.action === "chatsend" && b.room !== "rehearsal") return "Bots chat in the rehearsal room only.";
  if (b.action === "homemark") { var it = Array.isArray(b.items) ? b.items : [b]; if (it.some(function (x) { return !x || x.kind !== "star" || Number(x.w) !== 99; })) return "Bots star on w 99 only."; }
  if (b.action === "draftpick") { var f = findDraft_(String(b.id || "")); if (!f || f.row.mode !== "test") return "Bots pick in rehearsals only."; }
  if (b.action === "offer" && (((b.give || {}).players || []).length || ((b.get || {}).players || []).length)) return "Bots trade picks only.";
  return "";
}
function rhGet_() { var c = CacheService.getScriptCache().get("rh:state"); return c ? JSON.parse(c) : null; }
function rhPut_(st) { CacheService.getScriptCache().put("rh:state", JSON.stringify(st), RH_BOTS_MIN * 60); }
function rhUrl_() { return prop_("EXEC_URL") || ScriptApp.getService().getUrl(); }
// op: start · step · stop · last. secs/ticks size one step (the Ops phone calls step again until it stops).
function rehearse_(me, b) {
  var op = String(b.op || "last"), st = rhGet_();
  if (op === "last") return { ok: true, running: !!st, state: st ? rhPub_(st) : null, last: parseJ_(prop_("REHEARSAL_LAST") || "null") };
  if (op === "start") {
    if (st) return { ok: true, running: true, state: rhPub_(st) };
    var season = SEASON + 1, d = draftRows_().filter(function (x) { return x.kind === "spl" && x.mode === "test" && x.status === "open"; })[0], id;
    if (d) id = d.draft_id; else {
      var ord = OWNER_SEED.map(function (o) { return o[0]; }).sort(function () { return Math.random() - 0.5; });
      var o = draftOpen_(me, { kind: "spl", mode: "test", season: season, order: ord, note: "🎭 Draft-night rehearsal" }); if (!o.ok) return o; id = o.id;
    }
    var c = CacheService.getScriptCache(), toks = {};
    OWNER_SEED.forEach(function (o) { var t = "bot~" + o[0] + "~" + Utilities.getUuid().replace(/-/g, "").slice(0, 20); c.put("bot:" + t, o[0], RH_BOTS_MIN * 60); toks[o[0]] = t; });
    // Fast clock for the run (so lapses happen inside a few minutes); the commish can change it from the room.
    var f = findDraft_(id), ck = splClk_(f.row); ck.r1 = 30; ck.rest = 20; ck.grace = 5; ck.skip = true; ck.paused = false; ck.start = Date.now(); ck.left = null; splClkSave_(f, ck);
    st = { id: id, toks: toks, t0: Date.now(), by: me.owner, steps: 0, tick: 0, pool: [], pickAt: {}, asleep: {}, offers: [], stats: { n: 0, busy: 0, err: 0, picks: 0, late: 0, batches: [], act: {}, errs: [] } };
    rhPut_(st); log_("rehearsal", "start " + id + " by " + me.owner);
    botPost_("rehearsal", "🎭 Draft-night rehearsal started by " + me.name + ": 12 bot owners in the room.", id);
    return { ok: true, running: true, state: rhPub_(st) };
  }
  if (!st) return { ok: false, error: "No rehearsal running. Start one." };
  if (op === "stop") return rhStop_(me, st);
  if (op !== "step") return { ok: false, error: "Unknown op" };
  var secs = Math.max(1, Math.min(50, Number(b.secs) || 40)), maxTicks = Math.max(1, Math.min(60, Number(b.ticks) || secs)), t0 = Date.now(), url = rhUrl_();
  var ids = Object.keys(st.toks), last = null;
  for (var i = 0; i < maxTicks && Date.now() - t0 < secs * 1000; i++) {
    var tk = st.tick++, reqs = [], tags = [];
    var add = function (who, body, tag) { body.token = st.toks[who]; reqs.push({ url: url, method: "post", contentType: "text/plain;charset=utf-8", payload: JSON.stringify(body), muteHttpExceptions: true, followRedirects: true }); tags.push(tag); };
    ids.forEach(function (who, j) {
      if ((tk + j) % 4 === 0) add(who, { action: "drafts" }, "drafts");
      if ((tk + j) % 10 === 0) add(who, { action: "trades" }, "trades");
      if (j < 4 && (tk + j) % 8 === 0) add(who, { action: "chat", room: "league" }, "chat");
      if ((tk + 3 * j) % 30 === 0 && st.pool.length) { var p = st.pool[Math.floor(Math.random() * Math.min(60, st.pool.length))]; add(who, { action: "homemark", kind: "star", w: 99, id: p[1], on: Math.random() < 0.8 ? 1 : 0, html: "", at: Date.now() }, "star"); }
      if (Math.random() < 0.02) add(who, { action: "chatsend", room: "rehearsal", text: ["Who's next?", "Good pick.", "Reach.", "Clock's ticking 👀", "Trade?"][Math.floor(Math.random() * 5)] }, "chatsend");
    });
    if (tk === 0 || !st.pool.length) add(ids[0], { action: "splpool", y: SEASON }, "splpool");
    if (last && last.status === "open") rhPicks_(st, last, add);
    if (last && last.status === "open" && (st.bt || 0) - (st.tradeAt || 0) > 25000) { st.tradeAt = st.bt || 0; rhTrade_(st, last, add); }
    var t1 = Date.now(), res = []; try { res = UrlFetchApp.fetchAll(reqs); } catch (e) { st.stats.errs.push("fetchAll: " + String(e.message || e).slice(0, 120)); st.stats.err += reqs.length; }
    st.stats.batches.push(Date.now() - t1); if (st.stats.batches.length > 400) st.stats.batches.shift();
    res.forEach(function (r, k) {
      var tag = tags[k], a = st.stats.act[tag] = st.stats.act[tag] || { n: 0, ms: [], busy: 0, err: 0 }, body = null; a.n++; st.stats.n++;
      try { body = JSON.parse(r.getContentText()); } catch (e) { body = null; }
      if (!body || r.getResponseCode() >= 400) { a.err++; st.stats.err++; if (st.stats.errs.length < 12) st.stats.errs.push(tag + ": HTTP " + r.getResponseCode() + " " + String(r.getContentText() || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) + " (if this is a Google sign-in page: set Script property EXEC_URL to the web app's /exec URL)"); return; }
      if (body._ms != null) { a.ms.push(body._ms); if (a.ms.length > 300) a.ms.shift(); }
      if (body._lw != null && !/^(drafts|trades|chat|splpool)$/.test(tag)) { var L = st.stats.lw = st.stats.lw || []; L.push(body._lw); if (L.length > 300) L.shift(); } // writes: time waiting for the lock
      if (Array.isArray(body._rc)) { st.stats.rh = (st.stats.rh || 0) + body._rc[0]; st.stats.rm = (st.stats.rm || 0) + body._rc[1]; st.stats.rms = (st.stats.rms || 0) + body._rc[2]; }
      if (body.busy) { a.busy++; st.stats.busy++; return; }
      if (!body.ok && !/Refreshing|is gone|isn't open|on the clock/.test(body.error || "")) { a.err++; st.stats.err++; if (st.stats.errs.length < 12) st.stats.errs.push(tag + ": " + String(body.error).slice(0, 100)); }
      if (tag === "drafts" && body.ok) last = (body.drafts || []).filter(function (x) { return x.id === st.id; })[0] || last;
      if (tag === "splpool" && body.ok) st.pool = (body.players || []).slice(0, 300).map(function (p) { return [p[0], p[1], p[2], p[3]]; });
      if ((tag === "pick" || tag === "late") && body.ok) { st.stats.picks++; if (tag === "late") st.stats.late++; if (body.draft) last = body.draft; }
      if (tag === "offer" && body.ok && body.offer) st.offers.push(body.offer.id);
    });
    var wait = 1000 - (Date.now() - t1); if (wait > 0) Utilities.sleep(wait);
    st.bt = (st.bt || 0) + Math.max(1000, Date.now() - t1); // bot time: real time, at least 1 s a round (the round sleeps up to 1 s)
  }
  st.steps++; rhPut_(st);
  return { ok: true, running: true, state: rhPub_(st), draft: last ? { status: last.status, picks: last.picks.length, of: last.turns.length } : null };
}
// Bots on the clock pick after 2-8 s (some fall asleep and let it lapse); late bots come back 3-10 s after their turn lapses.
function rhPicks_(st, d, add) {
  var gone = {}; d.cells.forEach(function (c) { if (c.player) gone[pn_(c.player)] = 1; });
  var best = function () { for (var i = 0; i < st.pool.length; i++) if (!gone[pn_(st.pool[i][1])]) { gone[pn_(st.pool[i][1])] = 1; return st.pool[i]; } return [0, "Bot Player " + Math.floor(Math.random() * 1e5), "WR", "FA"]; };
  // Seconds of real time (st.bt), not loop rounds (11/29 run: a round took ~5 s under load, so "2-8 rounds" meant 10-40 s and only 3 picks in 1.6 min).
  var go = function (cell, tag) { var key = d.id + ":" + (cell.n - 1), now = st.bt || 0;
    if (st.pickAt[key] == null) { st.pickAt[key] = now + 1000 * (tag === "late" ? 3 + Math.floor(Math.random() * 8) : 2 + Math.floor(Math.random() * 7)); if (tag === "pick" && Math.random() < RH_SLEEPY) st.asleep[key] = 1; }
    if (now < st.pickAt[key] || (tag === "pick" && st.asleep[key] && now < st.pickAt[key] + 45000)) return; // asleep: the clock lapses him first (≤ 35 s); 45 s = wakes if the clock is paused
    var p = best(); add(cell.owner, { action: "draftpick", id: d.id, k: cell.n - 1, choice: { player: p[1], pos: p[2], tm: p[3], pid: p[0] } }, tag); st.pickAt[key] = now + 6000; };
  if (d.at) go(d.at, "pick");
  (d.late || []).slice(0, 3).forEach(function (c) { go(c, "late"); });
}
// Now and then two bots swap picks from this draft: one offers, the other accepts on the next round of this (a commish stamps it, or not).
function rhTrade_(st, d, add) {
  var open = function (o) { return d.cells.filter(function (c) { return c.owner === o && !c.skip && !c.player && (!d.at || c.n > d.at.n + 3); }); };
  var ids = Object.keys(st.toks), a = ids[Math.floor(Math.random() * ids.length)], bb = ids[(ids.indexOf(a) + 1 + Math.floor(Math.random() * 10)) % ids.length];
  var pa = open(a)[0], pb = open(bb)[1]; if (!pa || !pb) return;
  add(a, { action: "offer", to: bb, give: { players: [], picks: [d.season + "-R" + pa.r + "-" + pa.orig] }, get: { players: [], picks: [d.season + "-R" + pb.r + "-" + pb.orig] }, note: "🎭 Rehearsal bot" }, "offer");
  var waiting = (st.offers || []).slice(-1)[0]; if (waiting) { var tr = offers_().filter(function (r) { return r.offer_id === waiting && r.status === "PROPOSED"; })[0];
    if (tr && st.toks[tr.to]) add(tr.to, { action: "respond", id: waiting, decision: "accept" }, "respond"); }
}
// Why a run "needs a look", in words (11/29: the card said "Needs a look" with 0 busy and 0 errors; it was the slow 12-at-once batch).
function rhWhy_(r) { var w = [], pk = (r.act || {}).pick;
  if (r.err) w.push(r.err + " call(s) failed"); if (r.busy) w.push(r.busy + " call(s) got \"server busy\"");
  if ((r.batchP95 || 0) > 8000) w.push("12 phones at once waited " + Math.round(r.batchP95 / 100) / 10 + " s on a slow round (aim: under 8 s)");
  if (pk && (pk.p95 || 0) > 5000) w.push("a pick took " + Math.round(pk.p95 / 100) / 10 + " s to land (aim: under 5 s)");
  return w; }
function pctl_(a, q) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; }
function rhPub_(st) {
  var S = st.stats, act = {}; Object.keys(S.act).forEach(function (k) { var a = S.act[k]; act[k] = { n: a.n, p50: pctl_(a.ms, 0.5), p95: pctl_(a.ms, 0.95), max: pctl_(a.ms, 1), busy: a.busy, err: a.err }; });
  return { id: st.id, t0: st.t0, secs: Math.round((Date.now() - st.t0) / 1000), steps: st.steps, n: S.n, busy: S.busy, err: S.err, picks: S.picks, late: S.late,
    batchP50: pctl_(S.batches, 0.5), batchP95: pctl_(S.batches, 0.95), batchMax: pctl_(S.batches, 1), act: act, errs: S.errs.slice(0, 12),
    lockP50: pctl_(S.lw || [], 0.5), lockP95: pctl_(S.lw || [], 0.95),
    cache: (S.rh || 0) + (S.rm || 0) ? { hits: S.rh || 0, reads: S.rm || 0, ms: S.rm ? Math.round(S.rms / S.rm) : 0 } : null };
}
function rhStop_(me, st) {
  var c = CacheService.getScriptCache(); Object.keys(st.toks).forEach(function (o) { c.remove("bot:" + st.toks[o]); }); c.remove("rh:state");
  var n = 0; offers_().forEach(function (r, i) { if (r.status === "PROPOSED" && /Rehearsal bot/.test(String(r.note || ""))) { r.status = "WITHDRAWN"; r.reason = "Rehearsal over"; r.updated_ts = new Date(); delete r.giveO; delete r.getO; setRow_("Offers", i, r); n++; } });
  var rep = rhPub_(st); rep.ended = new Date().toISOString(); rep.by = me.owner; rep.withdrawn = n;
  rep.why = rhWhy_(rep); rep.verdict = rep.why.length ? "watch" : "ok";
  setProp_("REHEARSAL_LAST", JSON.stringify(rep)); log_("rehearsal", "stop " + st.id + " · " + rep.n + " requests, " + rep.busy + " busy, " + rep.err + " errors, " + rep.picks + " picks, batch p95 " + rep.batchP95 + " ms");
  return { ok: true, running: false, last: rep };
}
