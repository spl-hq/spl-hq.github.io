/**
 * SPL HQ — backend part mod_sched.js (🗓️ Schedule: the app edits the head-to-head schedule, ESPN follows; Mike 11/29).
 * Evaluated by logic.js (parts_) inside the core's own scope: every function and var here is callable by plain name from every
 * other file. Pushing it = deploying it. Bump VERSION in logic.js with any change here. Keep under ~90 KB.
 *
 * Mike 11/29 (second pass): the schedule is a ONE-TIME preseason load, not week-by-week management. ① 📅 Season plan: after the
 * Divisional Draft the app builds the whole regular season from the divisions (the app generates; 🎲 shuffle again), Joe looks it
 * over and approves, then one tap writes every week to ESPN (SchedPlans tab). ② Two in-season adjustments: the Shoot Out week (pairs
 * from the Shoot Out Draft) and the playoffs (SPL seeds + Seed 3 / Seed 1 picks; ESPN's bracket can't). ③ A plain week editor stays
 * as the fallback for a one-off fix. All three write through the same call.
 * Week editor: swaps teams between games (ESPN's own "Edit H2H Schedule → switch teams" model) or flips home/away. The save goes to
 * ESPN as one LM `POST …/schedule` call with every changed game (the endpoint MAFFL proved 11/25 for score adjustments: same rows,
 * new team ids, each team keeps its own adjustment), then ESPN is read back and the week compared game by game.
 * Shoot Out pairings (Week 14) load into the same editor from the Shoot Out Draft, so the draft's result reaches ESPN in one tap.
 *
 * Guards: writes only ever go to WRITE_LEAGUE (the test league until launch) through espnPost_ (writes switch, EspnLog);
 * a week with a final game is locked; the week in progress needs an explicit "live" OK; the save carries the week as the phone saw
 * it and is refused if ESPN changed since; one save per week per minute; no retries (a 400/409 = refused, nothing changed, so the
 * second body shape below is not a retry of a write that landed). Every save is a row on the Schedule tab (before/after/ESPN result).
 * Live (WRITE_LEAGUE = READ_LEAGUE, after launch): one line in league chat, an email to the owners whose opponent changed, and the
 * ESPN history robot is asked to re-pull so Up next follows right away.
 */
var SCHED_SHAPES = ["min", "full"]; // min: {id, home, away} (MAFFL's proven adjustment rows) · full: + matchupPeriodId + playoffTierType

function schedGames_(d) {
  return (d.schedule || []).map(function (g) {
    var side = function (x) { return x && x.teamId != null ? { t: Number(x.teamId), pts: Number(x.totalPoints) || 0, adj: Number(x.adjustment) || 0, why: String(x.adjustmentReason || "") } : null; };
    return { id: Number(g.id), wk: Number(g.matchupPeriodId), tier: String(g.playoffTierType || "NONE"), home: side(g.home), away: side(g.away),
      final: !!g.winner && g.winner !== "UNDECIDED" };
  }).filter(function (g) { return g.wk > 0 && (g.home || g.away); });
}
function schedLoad_() {
  var d = espn_(WRITE_LEAGUE, "view=mMatchupScore&view=mTeam&view=mSettings&view=mStatus"), map = teamMap_(d), ss = (d.settings || {}).scheduleSettings || {};
  return { d: d, map: map, games: schedGames_(d), cur: Number((d.status || {}).currentMatchupPeriod) || 1, reg: Number(ss.matchupPeriodCount) || 14,
    teams: (d.teams || []).slice().sort(function (a, b) { return a.id - b.id; }).map(function (t) { return { id: t.id, team: teamName_(t), owner: map[t.id] || "" }; }) };
}
// A week's state: locked (has a final game or is behind the current week), live (in progress), open.
function schedWeekState_(L, wk) {
  var gs = L.games.filter(function (g) { return g.wk === wk; });
  if (gs.some(function (g) { return g.final; }) || wk < L.cur) return "locked";
  return wk === L.cur ? "live" : "open";
}
// One LM write for any set of changed games (rows carry _wk/_tier for the second shape). Refused (400/409) = nothing changed on ESPN, so the
// next shape is not a retry of a write that landed; anything else stops. The shape that works is remembered (ESPN_SCHED_SHAPE).
function schedPush_(me, rows, ref) {
  var body = function (shape) { return rows.map(function (r) { var o = { id: r.id }; if (r.home) o.home = r.home; if (r.away) o.away = r.away;
    if (shape === "full") { o.matchupPeriodId = r._wk; o.playoffTierType = r._tier; } return o; }); };
  var known = prop_("ESPN_SCHED_SHAPE"), order = (known ? [known] : []).concat(SCHED_SHAPES.filter(function (x) { return x !== known; })), w = null, used = "";
  for (var i = 0; i < order.length; i++) {
    used = order[i]; w = espnPost_("schedule", ref, body(used), me.owner, "/schedule");
    if (w.ok || !(w.code === 400 || w.code === 409)) break;
  }
  return { w: w, used: used };
}
function schedKey_(g) { return g.id + ":" + (g.home ? g.home.t : "-") + ":" + (g.away ? g.away.t : "-"); }

// {action:"sched"} → the write league's whole schedule + the last schedule changes.
function sched_(me) {
  var L = schedLoad_(), weeks = {};
  L.games.forEach(function (g) { weeks[g.wk] = 1; });
  var log = []; try { log = rows_("Schedule").slice(-25).reverse().map(function (r) { return { ts: r.ts, by: String(r.by), week: Number(r.week), before: String(r.before), after: String(r.after), espn: String(r.espn), msg: String(r.msg || ""), note: String(r.note || "") }; }); } catch (e) {}
  return { ok: true, league: WRITE_LEAGUE, live: WRITE_LEAGUE === READ_LEAGUE, name: (L.d.settings || {}).name || "", writes: writesOn_(), cur: L.cur, reg: L.reg, teams: L.teams,
    weeks: Object.keys(weeks).map(Number).sort(function (a, b) { return a - b; }).map(function (w) { return { wk: w, state: schedWeekState_(L, w) }; }),
    games: L.games.map(function (g) { return { id: g.id, wk: g.wk, tier: g.tier, home: g.home ? g.home.t : null, away: g.away ? g.away.t : null, hp: g.home ? g.home.pts : 0, ap: g.away ? g.away.pts : 0, final: g.final }; }),
    log: log, ready: planReady_(L), plans: plans_(), season: SEASON };
}

// {action:"schedsave", week, games:[{id, home, away}], base:["id:home:away", …], live:true?, note}
function schedSave_(me, b) {
  var wk = Number(b.week), want = Array.isArray(b.games) ? b.games : [], note = clip_(b.note, 200).trim();
  if (!(wk >= 1 && wk <= 25)) return { ok: false, error: "Pick a week first." };
  if (!writesOn_()) return { ok: false, error: "ESPN writes are off. Mike turns them on: 🛠️ Ops desk → 🏈 Test league." };
  var c = CacheService.getScriptCache(), gk = "schedsave:" + wk; if (c.get(gk)) return { ok: false, error: "Week " + wk + " was just saved. Give it a minute, then refresh." };
  var L = schedLoad_(), now = L.games.filter(function (g) { return g.wk === wk; }), st = schedWeekState_(L, wk);
  if (!now.length) return { ok: false, error: "ESPN has no Week " + wk + " games yet (playoff weeks appear once ESPN seeds them)." };
  if (st === "locked") return { ok: false, error: "Week " + wk + " is in the books: a final game can't be moved." };
  if (st === "live" && b.live !== true) return { ok: false, live: true, error: "Week " + wk + " is being played right now. Saving moves live scores with the teams." };
  var base = (Array.isArray(b.base) ? b.base : []).map(String).sort().join("|");
  if (base !== now.map(schedKey_).sort().join("|")) return { ok: false, stale: true, error: "ESPN's Week " + wk + " changed since you opened it. Refresh and try again." };
  // The new week: same games, same teams, each team once, nobody plays himself.
  var byId = {}; now.forEach(function (g) { byId[g.id] = g; });
  var seen = {}, rows = [], next = [], bad = "";
  if (want.length !== now.length) bad = "Week " + wk + " has " + now.length + " games on ESPN.";
  want.forEach(function (x) {
    var g = byId[Number(x && x.id)], h = x && x.home != null ? Number(x.home) : null, a = x && x.away != null ? Number(x.away) : null;
    if (bad) return; if (!g) { bad = "A game isn't on ESPN's Week " + wk + "."; return; }
    if (h == null && a == null) { bad = "A game has no teams."; return; }
    if (h != null && h === a) { bad = "A team can't play itself."; return; }
    [h, a].forEach(function (t) { if (t != null) { if (seen[t]) bad = "A team is in two games."; seen[t] = 1; } });
    next.push({ id: g.id, home: h, away: a });
  });
  var was = {}; now.forEach(function (g) { [g.home, g.away].forEach(function (s) { if (s) was[s.t] = s; }); });
  if (!bad && Object.keys(seen).sort().join() !== Object.keys(was).sort().join()) bad = "Every team that plays Week " + wk + " has to stay in it, once.";
  if (bad) return { ok: false, error: bad };
  var side = function (t) { var s = was[t]; return t == null ? undefined : { teamId: t, adjustment: s ? s.adj : 0, adjustmentReason: s ? s.why : "" }; };
  next.forEach(function (x) { var g = byId[x.id]; if ((g.home ? g.home.t : null) === x.home && (g.away ? g.away.t : null) === x.away) return;
    var r = { id: x.id }; if (x.home != null) r.home = side(x.home); if (x.away != null) r.away = side(x.away); r._wk = wk; r._tier = g.tier; rows.push(r); });
  if (!rows.length) return { ok: true, same: true, msg: "No changes to save." };
  c.put(gk, "1", 60); // before the write: a double tap never sends twice
  var nm = function (t) { var x = L.teams.filter(function (y) { return y.id === t; })[0]; return x ? (x.owner ? oName_(x.owner) : x.team) : "Team " + t; };
  var pairs = function (gs) { return gs.map(function (g) { var h = g.home && g.home.t != null ? g.home.t : g.home, a = g.away && g.away.t != null ? g.away.t : g.away; return h != null && a != null ? nm(a) + " @ " + nm(h) : nm(h != null ? h : a) + " (bye)"; }).join(" · "); };
  var P = schedPush_(me, rows, "Wk " + wk), w = P.w, used = P.used;
  // Read back: ESPN's Week N now has to be exactly the new week.
  var back = [], match = false; try { back = schedGames_(espn_(WRITE_LEAGUE, "view=mMatchupScore")).filter(function (g) { return g.wk === wk; });
    var got = {}; back.forEach(function (g) { got[g.id] = [g.home ? g.home.t : null, g.away ? g.away.t : null].join(); });
    match = next.every(function (x) { return got[x.id] === [x.home, x.away].join(); }); } catch (e) {}
  if (w.ok && match) setProp_("ESPN_SCHED_SHAPE", used);
  var res = w.ok && match ? "done" : w.ok ? "mismatch" : "refused", before = pairs(now), after = pairs(next.map(function (x) { return { home: x.home, away: x.away }; }));
  append_("Schedule", ["S" + Date.now().toString(36).toUpperCase(), new Date(), me.owner, WRITE_LEAGUE, wk, before, after, res, clip_(w.ok ? (match ? "read back ✓ (" + used + ")" : "ESPN said OK but shows something else") : "ESPN said " + w.code + ": " + w.msg, 300), note]);
  log_("schedsave", "Wk " + wk + " " + res + " by " + me.owner + " · " + after);
  if (res === "done" && WRITE_LEAGUE === READ_LEAGUE) { // live: the league hears about it; Up next follows
    var moved = {}; rows.forEach(function (r) { [r.home, r.away].forEach(function (s) { if (s) moved[s.teamId] = 1; }); });
    botPost_("league", "🗓️ Week " + wk + " schedule change by " + oName_(me.owner) + ": " + pairs(next.filter(function (x) { return moved[x.home] || moved[x.away]; }).map(function (x) { return { home: x.home, away: x.away }; })) + (note ? " · " + note : ""), "sched:" + wk);
    Object.keys(moved).forEach(function (t) { var o = L.map[t]; if (o && o !== me.owner) notify_(o, "announce", "🗓️ Your Week " + wk + " opponent changed", "New Week " + wk + " matchups: " + after + (note ? "\n\n" + note : "") + "\n\nSet by " + oName_(me.owner) + " in SPL HQ."); });
    try { var ch = CacheService.getScriptCache(); ch.remove("wk_" + wk); ch.remove("curwk"); } catch (e) {}
    try { if (prop_("GH_TOKEN")) gh_("/actions/workflows/espn-history.yml/dispatches", { ref: "main" }); } catch (e) {}
  }
  if (res === "done") return { ok: true, week: wk, after: after, games: back.map(function (g) { return { id: g.id, home: g.home ? g.home.t : null, away: g.away ? g.away.t : null }; }) };
  return { ok: false, espn: res, error: res === "mismatch" ? "ESPN took it but Week " + wk + " reads back different. Check ESPN (LM Tools → Edit Schedule) and fix it there; the 📜 ESPN write log has the details." :
    "ESPN refused the change (" + w.code + (w.msg ? ": " + w.msg : "") + "). Nothing changed on ESPN. Set it there by hand: LM Tools → Edit Schedule → Week " + wk + "." };
}

// ---------------------------------------------------------------- 📅 Season plan (preseason, one time). SchedPlans tab, one row per plan.
// status: draft → approved → written (or replaced by a newer plan for the season). weeks = JSON [[ [home, away] × 6 ] × regular weeks],
// owner ids; divs = JSON [[3 owner ids] × 4]; fmt "shootout" (Week 14 = placeholder until the Shoot Out Draft) or "wk4" (Week 4 = random
// cross-division games, the July 2025 vote). The app generates; the backend checks the shape and the SPL rules before keeping one.
var PLAN_RULES = { teams: 12, divs: 4, perDiv: 3 };
function plans_() {
  var out = []; try { out = rows_("SchedPlans").filter(function (r) { return r.status !== "replaced"; }).slice(-3).reverse().map(function (r) {
    return { pid: String(r.pid), ts: r.ts, by: String(r.by), season: Number(r.season), status: String(r.status), fmt: String(r.fmt), divs: parseJ_(r.divs) || [], weeks: parseJ_(r.weeks) || [],
      note: String(r.note || ""), approvedBy: String(r.approved_by || ""), approvedTs: r.approved_ts || "", writtenBy: String(r.written_by || ""), writtenTs: r.written_ts || "", espn: String(r.espn || "") }; }); } catch (e) {}
  return out;
}
// Can ESPN take a season write? The write league needs all 12 SPL owners, one team each, and every regular-season week still unplayed.
function planReady_(L) {
  var own = {}, why = "";
  L.teams.forEach(function (t) { if (t.owner) own[t.owner] = (own[t.owner] || 0) + 1; });
  if (L.teams.length !== PLAN_RULES.teams) why = "ESPN's " + (WRITE_LEAGUE === READ_LEAGUE ? "SPL league" : "test league") + " has " + L.teams.length + " teams; a season schedule needs all 12 owners" + (WRITE_LEAGUE === READ_LEAGUE ? "." : " (writes go to the real league at launch).");
  else if (Object.keys(own).length !== 12 || Object.keys(own).some(function (o) { return own[o] > 1; })) why = "Not every ESPN team matches one SPL owner (Owner Registry).";
  else if (L.games.some(function (g) { return g.wk <= L.reg && g.final; })) why = "ESPN's season has started: a season write is preseason only. Use the Shoot Out / playoffs / week fixes.";
  return { ok: !why, why: why, espnSeason: SEASON };
}
function planCheck_(divs, weeks, fmt) {
  var ids = {}; OWNER_SEED.forEach(function (r) { ids[r[0]] = 1; });
  if (!Array.isArray(divs) || divs.length !== 4 || divs.some(function (d) { return !Array.isArray(d) || d.length !== 3; })) return "Four divisions of three, please.";
  var dv = {}, n = 0; divs.forEach(function (d, i) { d.forEach(function (o) { if (ids[o] && dv[o] == null) { dv[o] = i; n++; } }); });
  if (n !== 12) return "The divisions need all 12 owners, once each.";
  if (!Array.isArray(weeks) || weeks.length !== 14) return "A season is 14 regular-season weeks.";
  var key = function (a, b) { return a < b ? a + "|" + b : b + "|" + a; }, cnt = {}, home = {}, bad = "";
  weeks.forEach(function (w, i) { var seen = {};
    if (bad) return; if (!Array.isArray(w) || w.length !== 6) { bad = "Week " + (i + 1) + " needs 6 games."; return; }
    w.forEach(function (p) { var h = String((p || [])[0]), a = String((p || [])[1]);
      if (dv[h] == null || dv[a] == null || h === a) { bad = "Week " + (i + 1) + " has a bad game."; return; }
      if (seen[h] || seen[a]) { bad = "Week " + (i + 1) + ": someone plays twice."; return; } seen[h] = seen[a] = 1;
      cnt[key(h, a)] = (cnt[key(h, a)] || 0) + 1; home[h] = (home[h] || 0) + 1; }); });
  if (bad) return bad;
  var all = Object.keys(dv);
  for (var i = 0; i < 12; i++) for (var j = i + 1; j < 12; j++) { var a = all[i], b = all[j], c = cnt[key(a, b)] || 0;
    if (dv[a] === dv[b] && c !== 2) return oName_(a) + " and " + oName_(b) + " (same division) should meet twice, not " + c + ".";
    if (dv[a] !== dv[b] && c < 1) return oName_(a) + " never plays " + oName_(b) + "."; }
  return "";
}
function planSave_(me, b) {
  var season = Number(b.season) || SEASON + 1, fmt = b.fmt === "wk4" ? "wk4" : "shootout", divs = b.divs, weeks = b.weeks;
  var why = planCheck_(divs, weeks, fmt); if (why) return { ok: false, error: why };
  var all = rows_("SchedPlans"); all.forEach(function (r, i) { if (Number(r.season) === season && (r.status === "draft" || r.status === "approved")) { r.status = "replaced"; r.updated_ts = new Date(); setRow_("SchedPlans", i, r); } });
  var pid = "P" + Date.now().toString(36).toUpperCase(), now = new Date();
  append_("SchedPlans", [pid, now, me.owner, season, "draft", fmt, JSON.stringify(divs), JSON.stringify(weeks), clip_(b.note, 200), "", "", "", "", "", now]);
  log_("planSave", pid + " " + season + " " + fmt + " by " + me.owner);
  if (isRole_(me, "ops")) owners_().forEach(function (o) { if (isRole_(o, "commish") && !isRole_(o, "ops")) try { notify_(o.owner, "commish", "🗓️ The " + season + " schedule is ready for your OK",
    oName_(me.owner) + " built the " + season + " regular season from the divisions. Look it over and approve it: SPL HQ → 📥 Desk → 🗓️ Schedule → 📅 Season (" + APP_URL + "#sched=season). Nothing goes to ESPN until you approve and someone taps Write."); } catch (e) {} });
  return { ok: true, pid: pid, plans: plans_() };
}
function planFind_(pid) { var all = rows_("SchedPlans"), i = -1; all.forEach(function (r, k) { if (String(r.pid) === pid) i = k; }); return i < 0 ? null : { r: all[i], i: i }; }
// {pid, op: approve | unapprove}
function planOk_(me, b) {
  var f = planFind_(String(b.pid || "")); if (!f) return { ok: false, error: "That plan is gone. Refresh." };
  var r = f.r; if (r.status === "written") return { ok: false, error: "Already on ESPN." }; if (r.status === "replaced") return { ok: false, error: "A newer plan replaced this one." };
  if (b.op === "unapprove") { r.status = "draft"; r.approved_by = ""; r.approved_ts = ""; }
  else { r.status = "approved"; r.approved_by = me.owner; r.approved_ts = new Date(); }
  r.updated_ts = new Date(); setRow_("SchedPlans", f.i, r); log_("planOk", r.pid + " " + (b.op || "approve") + " by " + me.owner);
  if (b.op !== "unapprove" && !isRole_(me, "ops")) try { mail_("SPL HQ · Joe approved the " + r.season + " schedule", "Joe approved the " + r.season + " season schedule (" + r.pid + "). Write it to ESPN from 🗓️ Schedule: " + APP_URL + "#sched"); } catch (e) {}
  return { ok: true, plans: plans_() };
}
// {pid}: every regular-season week onto ESPN in one call. Each plan game keeps ESPN's game id when the same two teams already meet that
// week; the rest take that week's other ids in order. Read back every week. ESPN's divisions are set separately (LM Tools → Divisions).
function planWrite_(me, b) {
  var f = planFind_(String(b.pid || "")); if (!f) return { ok: false, error: "That plan is gone. Refresh." };
  var r = f.r; if (r.status !== "approved") return { ok: false, error: r.status === "written" ? "Already on ESPN." : "Joe approves it first." };
  if (Number(r.season) !== SEASON) return { ok: false, error: "ESPN is still on the " + SEASON + " season. The " + r.season + " schedule goes on after ESPN's rollover." };
  if (!writesOn_()) return { ok: false, error: "ESPN writes are off. Mike turns them on: 🛠️ Ops desk → 🏈 Test league." };
  var c = CacheService.getScriptCache(); if (c.get("planwrite")) return { ok: false, error: "Just sent. Give it a minute, then refresh." };
  var L = schedLoad_(), rd = planReady_(L); if (!rd.ok) return { ok: false, error: rd.why };
  var weeks = parseJ_(r.weeks) || [], tOf = {}; L.teams.forEach(function (t) { if (t.owner) tOf[t.owner] = t.id; });
  var rows = [], want = {}, bad = "";
  weeks.forEach(function (w, i) { var wk = i + 1, gs = L.games.filter(function (g) { return g.wk === wk; }).sort(function (x, y) { return x.id - y.id; });
    if (bad) return; if (gs.length !== w.length) { bad = "ESPN's Week " + wk + " has " + gs.length + " games, the plan has " + w.length + "."; return; }
    var pairs = w.map(function (p) { return [tOf[p[0]], tOf[p[1]]]; }), free = gs.slice(), place = [];
    pairs.forEach(function (p) { var hit = free.filter(function (g) { return g.home && g.away && ((g.home.t === p[0] && g.away.t === p[1]) || (g.home.t === p[1] && g.away.t === p[0])); })[0];
      if (hit) { free.splice(free.indexOf(hit), 1); place.push([hit, p]); } else place.push([null, p]); });
    place.forEach(function (x) { if (!x[0]) x[0] = free.shift(); var g = x[0], p = x[1]; want[g.id] = p.join();
      if (g.home && g.away && g.home.t === p[0] && g.away.t === p[1]) return;
      rows.push({ id: g.id, home: { teamId: p[0], adjustment: 0, adjustmentReason: "" }, away: { teamId: p[1], adjustment: 0, adjustmentReason: "" }, _wk: wk, _tier: g.tier }); }); });
  if (bad) return { ok: false, error: bad };
  c.put("planwrite", "1", 60);
  var w = rows.length ? schedPush_(me, rows, "Season " + r.season).w : { ok: true, code: 200, msg: "" }, match = false;
  try { var back = schedGames_(espn_(WRITE_LEAGUE, "view=mMatchupScore")), got = {}; back.forEach(function (g) { got[g.id] = [g.home ? g.home.t : "", g.away ? g.away.t : ""].join(); });
    match = Object.keys(want).every(function (id) { return got[id] === want[id]; }); } catch (e) {}
  var res = w.ok && match ? "done" : w.ok ? "mismatch" : "refused";
  if (res === "done") { r.status = "written"; r.written_by = me.owner; r.written_ts = new Date(); }
  r.espn = res + (w.ok ? "" : " " + w.code); r.updated_ts = new Date(); setRow_("SchedPlans", f.i, r);
  append_("Schedule", ["S" + Date.now().toString(36).toUpperCase(), new Date(), me.owner, WRITE_LEAGUE, 0, "", "The " + r.season + " season (" + rows.length + " games changed)", res, clip_(w.ok ? (match ? "read back ✓" : "ESPN said OK but shows something else") : "ESPN said " + w.code + ": " + w.msg, 300), r.pid]);
  log_("planWrite", r.pid + " " + res + " by " + me.owner);
  if (res === "done" && WRITE_LEAGUE === READ_LEAGUE) { botPost_("league", "🗓️ The " + r.season + " schedule is set: SPL HQ → Match shows your games. Division rivals open and close the season.", "sched:season");
    try { if (prop_("GH_TOKEN")) gh_("/actions/workflows/espn-history.yml/dispatches", { ref: "main" }); } catch (e) {} }
  if (res === "done") return { ok: true, changed: rows.length, plans: plans_() };
  return { ok: false, espn: res, plans: plans_(), error: res === "mismatch" ? "ESPN took it but some weeks read back different. Check ESPN and the 📜 ESPN write log." : "ESPN refused the season (" + w.code + (w.msg ? ": " + w.msg : "") + "). Nothing changed on ESPN." };
}
