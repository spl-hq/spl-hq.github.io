/**
 * SPL HQ — backend part mod_sched.js (🗓️ Schedule: the app edits the head-to-head schedule, ESPN follows; Mike 11/29).
 * Evaluated by logic.js (parts_) inside the core's own scope: every function and var here is callable by plain name from every
 * other file. Pushing it = deploying it. Bump VERSION in logic.js with any change here. Keep under ~90 KB.
 *
 * Mike: "schedule management for the league, it's a pain to do it in ESPN, so let's own it in the app." Joe or Mike opens a week,
 * swaps teams between games (ESPN's own "Edit H2H Schedule → switch teams" model) or flips home/away, and saves. The save goes to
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
function schedKey_(g) { return g.id + ":" + (g.home ? g.home.t : "-") + ":" + (g.away ? g.away.t : "-"); }

// {action:"sched"} → the write league's whole schedule + the last schedule changes.
function sched_(me) {
  var L = schedLoad_(), weeks = {};
  L.games.forEach(function (g) { weeks[g.wk] = 1; });
  var log = []; try { log = rows_("Schedule").slice(-25).reverse().map(function (r) { return { ts: r.ts, by: String(r.by), week: Number(r.week), before: String(r.before), after: String(r.after), espn: String(r.espn), msg: String(r.msg || ""), note: String(r.note || "") }; }); } catch (e) {}
  return { ok: true, league: WRITE_LEAGUE, live: WRITE_LEAGUE === READ_LEAGUE, name: (L.d.settings || {}).name || "", writes: writesOn_(), cur: L.cur, reg: L.reg, teams: L.teams,
    weeks: Object.keys(weeks).map(Number).sort(function (a, b) { return a - b; }).map(function (w) { return { wk: w, state: schedWeekState_(L, w) }; }),
    games: L.games.map(function (g) { return { id: g.id, wk: g.wk, tier: g.tier, home: g.home ? g.home.t : null, away: g.away ? g.away.t : null, hp: g.home ? g.home.pts : 0, ap: g.away ? g.away.pts : 0, final: g.final }; }),
    log: log };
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
  var body = function (shape) { return rows.map(function (r) { var o = { id: r.id }; if (r.home) o.home = r.home; if (r.away) o.away = r.away;
    if (shape === "full") { o.matchupPeriodId = r._wk; o.playoffTierType = r._tier; } return o; }); };
  var known = prop_("ESPN_SCHED_SHAPE"), order = (known ? [known] : []).concat(SCHED_SHAPES.filter(function (x) { return x !== known; })), w = null, used = "";
  for (var i = 0; i < order.length; i++) {
    used = order[i]; w = espnPost_("schedule", "Wk " + wk, body(used), me.owner, "/schedule");
    if (w.ok || !(w.code === 400 || w.code === 409)) break; // refused = nothing changed → the next shape isn't a retry; anything else: stop
  }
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
    Object.keys(moved).forEach(function (t) { var o = L.map[t]; if (o && o !== me.owner) notify_(o, "sched", "🗓️ Your Week " + wk + " opponent changed", "New Week " + wk + " matchups: " + after + (note ? "\n\n" + note : "") + "\n\nSet by " + oName_(me.owner) + " in SPL HQ."); });
    try { var ch = CacheService.getScriptCache(); ch.remove("wk_" + wk); ch.remove("curwk"); } catch (e) {}
    try { if (prop_("GH_TOKEN")) gh_("/actions/workflows/espn-history.yml/dispatches", { ref: "main" }); } catch (e) {}
  }
  if (res === "done") return { ok: true, week: wk, after: after, games: back.map(function (g) { return { id: g.id, home: g.home ? g.home.t : null, away: g.away ? g.away.t : null }; }) };
  return { ok: false, espn: res, error: res === "mismatch" ? "ESPN took it but Week " + wk + " reads back different. Check ESPN (LM Tools → Edit Schedule) and fix it there; the 📜 ESPN write log has the details." :
    "ESPN refused the change (" + w.code + (w.msg ? ": " + w.msg : "") + "). Nothing changed on ESPN. Set it there by hand: LM Tools → Edit Schedule → Week " + wk + "." };
}
