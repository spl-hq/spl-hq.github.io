/**
 * SPL HQ — backend part mod_fix.js: 🏈 ESPN controls (what the app can do on ESPN + recent writes) and 🛠️ Fix a team
 * (League Manager lineup / add / drop, commish trade, past-deadline drops + adds) on WRITE_LEAGUE.
 * Ported from MAFFL HQ (mod_sched.js v0.77–v0.88, Mike 12/5: "replicate it here"). Evaluated by logic.js (parts_) in the core's scope.
 * Pushing it = deploying it; bump VERSION in logic.js with any change here. Keep under ~90 KB.
 *
 * Rules (MAFFL APP_DESIGN §10h, carried over 12/5):
 *  · ESPN's Recent Activity must match what really happened: a trade is an ESPN trade, a lineup change a lineup move, an add/drop an
 *    add/drop. The one exception is a trade past ESPN's trade deadline (ESPN refuses even the LM): the desk may move the same players as
 *    LM drops + adds, says ESPN will show drops/adds, requires a reason, checks no game has started first, stops at the first refusal.
 *  · Writes only to WRITE_LEAGUE (the test league until launch) through espnPost_ (writes switch, EspnLog). One write per call, never
 *    retried; the phone's roster must match ESPN ("sig"), so a double tap can't apply twice; ⏳ espnGuard_ queues a second write inside 8 s;
 *    every write is read back.
 *  · Captured calls (MAFFL, test league 12/4): all POST …/transactions/ with isLeagueManager, executionType EXECUTE:
 *    add = FREEAGENT [{playerId, ADD, toTeamId}] (skips waivers, lands on the bench) · lineup = ROSTER [{playerId, LINEUP, from/toLineupSlotId}]
 *    (works on a locked week) · drop = ROSTER [{playerId, DROP, fromTeamId}] (ESPN refuses once his game started) ·
 *    trade = TRADE_PROPOSAL [{playerId, TRADE, fromTeamId, toTeamId}] (proven 11/25).
 */

// What SPL HQ can do on ESPN. status: live (on, used) · built (on, waiting for its first real use) · next (planned) · no (not doing)
var ESPN_CAN = [
  ["🔁", "Approved trades → ESPN", "live", "Trades approved in the app move on ESPN by themselves, roster drops included"],
  ["🗓️", "Matchups (schedule)", "built", "Season build, Shoot Out week, playoff weeks, one-week fixes (same call MAFFL proved 12/5)"],
  ["🗓️", "SPL Draft → ESPN", "built", "The finished draft board goes to ESPN in one batch"],
  ["🛠️", "Fix a team (lineup, add, drop)", "built", "For Joe's rulings; a locked week's lineup too"],
  ["🤝", "Commish trade", "built", "Fix a team → Trade: goes through at once, no review"],
  ["💰", "FAAB budgets", "next", "Read + ± $ per team (MAFFL captured it 12/3)"],
  ["🏁", "Playoff plan", "next", "Seeds from ESPN → the playoff weeks, one tap (waits on Joe's playoff rules)"],
  ["✏️", "Team names", "no", "Owners rename on ESPN"]];
function espnHub_(me) {
  var log = []; try { log = rows_("EspnLog").slice(-10).reverse().map(function (r) { var c = Number(r.code);
    return { ts: r.ts, by: String(r.by || ""), kind: String(r.kind || ""), ref: String(r.ref || ""), ok: c >= 200 && c < 300, code: r.code, msg: String(r.msg || "") }; }); } catch (e) {}
  return { ok: true, can: ESPN_CAN, league: WRITE_LEAGUE, live: WRITE_LEAGUE === READ_LEAGUE, writes: writesOn_(), log: log };
}

// ---------------------------------------------------------------- 🛠️ Fix a team
function fixLoad_(sp) {
  var d = espn_(WRITE_LEAGUE, "view=mRoster&view=mTeam&view=mSettings&view=mStatus" + (sp ? "&scoringPeriodId=" + sp : "")), st = d.status || {};
  var cur = Number(st.latestScoringPeriod) || Number(st.currentMatchupPeriod) || Number(d.scoringPeriodId) || 1, map = teamMap_(d);
  return { d: d, sp: Number(sp) || cur, cur: cur, counts: (((d.settings || {}).rosterSettings) || {}).lineupSlotCounts || {},
    teams: (d.teams || []).slice().sort(function (a, b) { return a.id - b.id; }).map(function (t) {
      return { id: t.id, team: teamName_(t), abbrev: t.abbrev || "", owner: map[t.id] || "", entries: ((t.roster || {}).entries) || [] }; }) };
}
function fixRoster_(F, teamId) {
  var t = F.teams.filter(function (x) { return x.id === Number(teamId); })[0]; if (!t) return null;
  var ok = {}; Object.keys(F.counts).forEach(function (s) { if (Number(F.counts[s]) > 0) ok[s] = 1; });
  return t.entries.map(function (e) { var ppe = e.playerPoolEntry || {}, pl = ppe.player || {}, stt = (pl.stats || []).filter(function (x) { return x.scoringPeriodId === F.sp && x.statSourceId === 0; })[0];
    return { pid: e.playerId || pl.id, name: pl.fullName || "?", pos: POS[pl.defaultPositionId] || "", slot: e.lineupSlotId,
      elig: (pl.eligibleSlots || []).filter(function (x) { return ok[x] && x !== 20 && x !== 21; }), locked: !!ppe.lineupLocked, rlocked: !!ppe.rosterLocked,
      pts: stt ? Math.round(stt.appliedTotal * 100) / 100 : null, inj: pl.injuryStatus && pl.injuryStatus !== "ACTIVE" ? String(pl.injuryStatus).replace(/_/g, " ").toLowerCase() : "" }; });
}
function fixSig_(ros) { return ros.map(function (r) { return r.pid + ":" + r.slot; }).sort().join("|"); }
function fixWho_(t) { return t.owner ? oName_(t.owner) : t.team; }
// {action:"fix", team?, sp?} → the write league's teams, lineup slots, weeks, and one team's roster for that week (read-only).
function fix_(me, b) {
  var F = fixLoad_(Number(b.sp) || 0), ros = b.team ? fixRoster_(F, b.team) : null;
  var slots = Object.keys(F.counts).map(Number).filter(function (s) { return Number(F.counts[s]) > 0 && s !== 20 && s !== 21; })
    .sort(function (a, c) { return SLOT_ORDER.indexOf(a) - SLOT_ORDER.indexOf(c); }).map(function (s) { return { id: s, name: SLOT[s] || String(s), n: Number(F.counts[s]) }; });
  var tdl = Number((((F.d.settings || {}).tradeSettings) || {}).deadlineDate) || 0;
  return { ok: true, league: WRITE_LEAGUE, live: WRITE_LEAGUE === READ_LEAGUE, name: (F.d.settings || {}).name || "", writes: writesOn_(), sp: F.sp, cur: F.cur, slots: slots,
    deadline: tdl || null, teams: F.teams.map(function (t) { return { id: t.id, team: t.team, abbrev: t.abbrev, owner: t.owner }; }),
    team: b.team ? Number(b.team) : null, roster: ros, sig: ros ? fixSig_(ros) : "" };
}
// {action:"fixfind", q} → free agents / waiver players whose name matches (ESPN's 400 most-rostered available players).
function fixFind_(me, b) {
  var q = norm_(String(b.q || "")); if (q.length < 2) return { ok: false, error: "Type at least 2 letters of the name." };
  var f = { players: { filterStatus: { value: ["FREEAGENT", "WAIVERS"] }, limit: 400, sortPercOwned: { sortPriority: 1, sortAsc: false } } };
  var d = espn_(WRITE_LEAGUE, "view=kona_player_info", { "x-fantasy-filter": JSON.stringify(f) });
  return { ok: true, players: (d.players || []).filter(function (p) { return norm_((p.player || {}).fullName || "").indexOf(q) >= 0; }).slice(0, 10)
    .map(function (p) { var pl = p.player || {}; return { pid: p.id || pl.id, name: pl.fullName, pos: POS[pl.defaultPositionId] || "", status: String(p.status || "").toLowerCase() }; }) };
}
// {action:"fixdo", team, sp, sig, act: move|add|drop|trade, items:[{pid, to}] (move: 1 or 2) · pid (add/drop) · other, osig, give, get (trade), note}
function fixDo_(me, b) {
  var act = String(b.act || ""), note = clip_(String(b.note || ""), 200).trim();
  if (act === "tradeover") return fixTradeOver_(me, b);
  if (!writesOn_()) return { ok: false, error: "ESPN writes are off. Mike turns them on: 🛠️ Ops desk → 🏈 Test league." };
  var F = fixLoad_(Number(b.sp) || 0), ros = fixRoster_(F, b.team), t = F.teams.filter(function (x) { return x.id === Number(b.team); })[0];
  if (!ros) return { ok: false, error: "Pick a team." };
  if (String(b.sig || "") !== fixSig_(ros)) return { ok: false, stale: true, error: "That roster changed on ESPN since you opened it. Refresh and try again." };
  var by = {}; ros.forEach(function (r) { by[r.pid] = r; });
  var nm = function (pid) { return (by[pid] || {}).name || "Player " + pid; }, who = fixWho_(t);
  var tx = { isLeagueManager: true, teamId: t.id, scoringPeriodId: F.sp, executionType: "EXECUTE", isActingAsTeamOwner: false, skipTransactionCounters: false }, what = "", check;
  if (act === "move") {
    var items = (Array.isArray(b.items) ? b.items : []).slice(0, 2), next = {}; ros.forEach(function (r) { next[r.pid] = r.slot; });
    if (!items.length) return { ok: false, error: "Nothing to move." };
    for (var i = 0; i < items.length; i++) { var it = items[i], r = by[Number(it.pid)], to = Number(it.to);
      if (!r) return { ok: false, error: "A player isn't on " + who + "'s roster." };
      if (to !== 20 && to !== 21 && r.elig.indexOf(to) < 0) return { ok: false, error: r.name + " can't play " + (SLOT[to] || to) + "." };
      next[r.pid] = to; }
    var used = {}; Object.keys(next).forEach(function (p) { used[next[p]] = (used[next[p]] || 0) + 1; });
    var over = Object.keys(used).filter(function (s) { return s !== "20" && s !== "21" && used[s] > Number(F.counts[s] || 0); })[0];
    if (over != null) return { ok: false, error: "Too many players at " + (SLOT[over] || over) + ". Move someone out of that slot in the same change." };
    tx.type = "ROSTER"; tx.memberId = swid_(); tx.items = items.map(function (x) { return { playerId: Number(x.pid), type: "LINEUP", fromLineupSlotId: by[Number(x.pid)].slot, toLineupSlotId: Number(x.to) }; });
    what = items.map(function (x) { return nm(Number(x.pid)) + " → " + (SLOT[Number(x.to)] || x.to); }).join(", ");
    check = function (r2) { var m = {}; r2.forEach(function (x) { m[x.pid] = x.slot; }); return items.every(function (x) { return m[Number(x.pid)] === Number(x.to); }); };
  } else if (act === "drop") {
    var dp = by[Number(b.pid)]; if (!dp) return { ok: false, error: "That player isn't on " + who + "'s roster." };
    if (dp.rlocked) return { ok: false, error: "ESPN won't drop " + dp.name + " this week: his game has started." };
    tx.type = "ROSTER"; tx.memberId = swid_(); tx.items = [{ playerId: dp.pid, type: "DROP", fromTeamId: t.id }]; what = "drop " + dp.name;
    check = function (r2) { return !r2.some(function (x) { return x.pid === dp.pid; }); };
  } else if (act === "add") {
    var pid = Number(b.pid); if (!pid) return { ok: false, error: "Pick a player to add." };
    if (F.teams.some(function (x) { return x.entries.some(function (e) { return e.playerId === pid; }); })) return { ok: false, error: "That player is already on a roster." };
    tx.type = "FREEAGENT"; tx.items = [{ playerId: pid, type: "ADD", toTeamId: t.id }]; what = "add " + clip_(String(b.name || ("player " + pid)), 60);
    check = function (r2) { return r2.some(function (x) { return x.pid === pid; }); };
  } else if (act === "trade") {
    var o = F.teams.filter(function (x) { return x.id === Number(b.other); })[0]; if (!o || o.id === t.id) return { ok: false, error: "Pick the other team." };
    var oros = fixRoster_(F, o.id), oby = {}; oros.forEach(function (r) { oby[r.pid] = r; });
    if (String(b.osig || "") !== fixSig_(oros)) return { ok: false, stale: true, error: "The other roster changed on ESPN since you opened it. Refresh and try again." };
    var give = (Array.isArray(b.give) ? b.give : []).map(Number), get = (Array.isArray(b.get) ? b.get : []).map(Number);
    if (!give.length && !get.length) return { ok: false, error: "Pick at least one player." };
    if (give.some(function (p) { return !by[p]; }) || get.some(function (p) { return !oby[p]; })) return { ok: false, error: "A player isn't on the roster he's traded from." };
    tx.type = "TRADE_PROPOSAL"; tx.memberId = swid_(); tx.expirationDate = null; tx.comment = "SPL HQ commish" + (note ? ": " + note : "");
    tx.items = give.map(function (p) { return { playerId: p, type: "TRADE", fromTeamId: t.id, toTeamId: o.id }; }).concat(get.map(function (p) { return { playerId: p, type: "TRADE", fromTeamId: o.id, toTeamId: t.id }; }));
    what = "trade with " + fixWho_(o) + ": " + (give.map(function (p) { return by[p].name; }).join(", ") || "nothing") + " ⇄ " + (get.map(function (p) { return oby[p].name; }).join(", ") || "nothing");
    check = function (r2) { var mine = {}; r2.forEach(function (x) { mine[x.pid] = 1; }); return get.every(function (p) { return mine[p]; }) && give.every(function (p) { return !mine[p]; }); };
  } else return { ok: false, error: "Unknown move." };
  var gd = espnGuard_("fix:" + t.id); if (gd) return gd; // ⏳ before the write
  var ref = who + " · wk " + F.sp + ": " + what + (note ? " · " + note : "");
  var w = espnPost_("fix-" + act, clip_(ref, 300), tx, me.owner), match = false;
  try { match = check(fixRoster_(fixLoad_(F.sp), t.id) || []); } catch (e) {}
  if (w.ok && match) return { ok: true, msg: what };
  if (w.ok) return { ok: false, espn: "mismatch", error: "ESPN took it but reads back different. Check the team on ESPN." };
  // Past the trade deadline ESPN refuses a trade even from the LM: the app offers the rare drops + adds override (fixTradeOver_).
  var tdl = Number((((F.d.settings || {}).tradeSettings) || {}).deadlineDate) || 0;
  var dl = act === "trade" && (/deadline/i.test(w.msg) || (tdl > 0 && Date.now() > tdl));
  return { ok: false, espn: "refused", deadline: dl, error: "ESPN refused (" + w.code + ")" + (w.msg ? ": " + w.msg : "") + ". Nothing changed." };
}
// act "tradeover" {team, other, give, get, sig, osig, note (required)}: past-deadline override. Checks every player can be dropped (game not
// started) first, then drops each from his team and adds each to the other (LM moves, no waivers). Stops at the first refusal and says
// exactly what is done and what isn't.
function fixTradeOver_(me, b) {
  var note = clip_(String(b.note || ""), 200).trim();
  if (!writesOn_()) return { ok: false, error: "ESPN writes are off. Mike turns them on: 🛠️ Ops desk → 🏈 Test league." };
  if (!note) return { ok: false, error: "Give the reason: ESPN will show drops and adds, not a trade, so the log has to say why." };
  var F = fixLoad_(Number(b.sp) || 0), A = F.teams.filter(function (x) { return x.id === Number(b.team); })[0], O = F.teams.filter(function (x) { return x.id === Number(b.other); })[0];
  if (!A || !O || A.id === O.id) return { ok: false, error: "Pick both teams." };
  var ra = fixRoster_(F, A.id), ro = fixRoster_(F, O.id);
  if (String(b.sig || "") !== fixSig_(ra) || String(b.osig || "") !== fixSig_(ro)) return { ok: false, stale: true, error: "A roster changed on ESPN since you opened it. Refresh and try again." };
  var ba = {}, bo = {}; ra.forEach(function (r) { ba[r.pid] = r; }); ro.forEach(function (r) { bo[r.pid] = r; });
  var give = (b.give || []).map(Number), get = (b.get || []).map(Number);
  if (!give.length && !get.length) return { ok: false, error: "Pick at least one player." };
  if (give.some(function (p) { return !ba[p]; }) || get.some(function (p) { return !bo[p]; })) return { ok: false, error: "A player isn't on the roster he's moving from." };
  var locked = give.map(function (p) { return ba[p]; }).concat(get.map(function (p) { return bo[p]; })).filter(function (r) { return r.rlocked; });
  if (locked.length) return { ok: false, error: "ESPN won't drop " + locked.map(function (r) { return r.name; }).join(", ") + " until his game is over this week. Try again after." };
  var gd = espnGuard_("fix:" + A.id); if (gd) return gd;
  var base = { isLeagueManager: true, scoringPeriodId: F.sp, executionType: "EXECUTE", isActingAsTeamOwner: false, skipTransactionCounters: false };
  var steps = [], fail = "", why = fixWho_(A) + " ⇄ " + fixWho_(O) + " · deadline override · " + note;
  var run = function (label, tx) { if (fail) return; var w = espnPost_("fix-override", clip_(label + " · " + why, 300), Object.assign({}, base, tx), me.owner);
    if (w.ok) steps.push(label); else fail = label + " (ESPN " + w.code + (w.msg ? ": " + w.msg : "") + ")"; };
  give.forEach(function (p) { run("drop " + ba[p].name, { teamId: A.id, type: "ROSTER", memberId: swid_(), items: [{ playerId: p, type: "DROP", fromTeamId: A.id }] }); });
  get.forEach(function (p) { run("drop " + bo[p].name, { teamId: O.id, type: "ROSTER", memberId: swid_(), items: [{ playerId: p, type: "DROP", fromTeamId: O.id }] }); });
  give.forEach(function (p) { run("add " + ba[p].name + " to " + fixWho_(O), { teamId: O.id, type: "FREEAGENT", items: [{ playerId: p, type: "ADD", toTeamId: O.id }] }); });
  get.forEach(function (p) { run("add " + bo[p].name + " to " + fixWho_(A), { teamId: A.id, type: "FREEAGENT", items: [{ playerId: p, type: "ADD", toTeamId: A.id }] }); });
  return fail ? { ok: false, partial: true, error: "Stopped at " + fail + ". Done so far: " + (steps.join(", ") || "nothing") + ". Finish the rest on ESPN: LM Tools → Roster Moves." }
    : { ok: true, msg: "moved as drops + adds: " + steps.join(", ") };
}
