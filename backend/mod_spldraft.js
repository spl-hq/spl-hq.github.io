/**
 * SPL HQ — backend part mod_spldraft.js (the SPL Draft room, on the off-season draft engine in mod_drafts.js).
 * Evaluated by logic.js (parts_) inside the core's own scope: every function and var here is callable by plain name from
 * every other file, and this file can use every core helper. Pushing it = deploying it. Bump VERSION in logic.js with any
 * change here (parts are cached under VERSION). Keep under ~90 KB.
 *
 * The SPL Draft (constitution §B, §F, §J): 17 rounds, snake, 12 slots in Slot Draft order. When the commish opens it the board is
 * built once and stored with the draft:
 *   · each cell's owner = the pick ledger (Picks tab) for that season/round/original owner, so traded picks land with their new owner;
 *   · a Franchise Tag costs the tagging owner's ORIGINAL 1st-round pick (every year of the tag) → that cell is skipped ("tag");
 *   · keepers fill each team's last empty cells (packet: "keepers fill each team's empty late-round slots") → skipped ("keeper").
 * Keepers come from gold Keeper_Contracts.csv on main (active, with KP for the draft season), i.e. after Signing Day's ledger run.
 * Every other cell is a turn. A pick = one player (from ESPN's player pool, or typed in when ESPN doesn't list him).
 * Noise control: league chat gets the open, each finished round and the end (not 190 posts); on-the-clock emails go out at most
 * once per 30 minutes per owner (notify_ room throttle), the Home card + room carry the rest.
 */
var SPL_ROUNDS = 17;
// Board cells: [owner, original owner, skip ("" | "keeper" | "tag"), keeper/tag player]. Index = overall pick − 1.
function splCells_(season, slots) {
  var S = String(season), led = {}; seedPicks_().forEach(function (p) { if (Number(p.season) === season) led[p.round + ":" + p.original] = p.owner; });
  var cells = [];
  for (var r = 1; r <= SPL_ROUNDS; r++) for (var i = 0; i < 12; i++) { var orig = slots[r % 2 ? i : 11 - i]; cells.push([led[r + ":" + orig] || orig, orig, "", ""]); }
  var cs = []; try { cs = contracts_().filter(function (c) { return c.status === "active" && c.kp[S] != null; }); } catch (e) { cs = []; }
  cs.filter(function (c) { return c.tag; }).forEach(function (c) { // the tag eats the owner's own 1st, wherever it sits now
    for (var k = 0; k < 12; k++) if (cells[k][1] === c.owner && !cells[k][2]) { cells[k][2] = "tag"; cells[k][3] = c.player; break; } });
  var by = {}; cs.forEach(function (c) { (by[c.owner] = by[c.owner] || []).push(c.player); });
  Object.keys(by).forEach(function (o) { var left = by[o].slice();
    for (var k = cells.length - 1; k >= 0 && left.length; k--) if (cells[k][0] === o && !cells[k][2]) { cells[k][2] = "keeper"; cells[k][3] = left.shift(); } });
  return cells;
}
// 🔁 Picks traded after the board opened (Mike 11/29: "trading of picks accounted for and easy"): every turn not yet used follows the
// live pick ledger (Picks tab) at read time, so a pick trade approved mid-draft moves that cell on the board by itself. A used turn keeps
// the owner who made the pick (checkSide_ refuses trading a used pick: splUsed_).
function splLed_(season) { var led = {}; try { rows_("Picks").forEach(function (p) { if (Number(p.season) === Number(season)) led[p.round + ":" + p.original] = p.owner; }); } catch (e) {} return led; }
function splState_(s, d) {
  var cells = d.cellsA || [], turnAt = [], led = splLed_(s.season);
  cells.forEach(function (c, k) { if (!c[2]) turnAt.push(k); });
  turnAt.forEach(function (k, i) { var c = cells[k], p = s.picks[i], o = p ? p.owner : led[(Math.floor(k / 12) + 1) + ":" + c[1]]; if (o && o !== c[0]) cells[k] = [o, c[1], c[2], c[3]]; });
  s.rounds = SPL_ROUNDS; s.turns = turnAt.map(function (k) { return cells[k][0]; }); s.turnAt = turnAt;
  s.cells = cells.map(function (c, k) { var r = Math.floor(k / 12) + 1; return { n: k + 1, r: r, p: k % 12 + 1, owner: c[0], orig: c[1], skip: c[2], player: c[3] || "" }; });
  s.picks.forEach(function (p, i) { var c = s.cells[turnAt[i]]; if (c) { c.player = p.choice.player; c.pos = p.choice.pos || ""; c.tm = p.choice.tm || ""; c.by = p.by; } });
  s.clock = s.status === "open" ? s.turns[s.picks.length] || null : null;
  s.at = s.status === "open" ? s.cells[turnAt[s.picks.length]] || null : null;
  return s;
}
// The season of the SPL Draft that's open now (live first, else a rehearsal while trades are in test mode), or 0. Its picks stay tradeable during the draft (rules_),
// and a picks-only trade of its picks gets the draft-day review (mod_trades: DRAFT_REVIEW_MIN).
function splOpen_() { var live = 0, test = 0; try { draftRows_().forEach(function (d) { if (d.kind === "spl" && d.status === "open") { if (d.mode === "live") live = Number(d.season); else test = Number(d.season); } }); } catch (e) {} return live || (TRADE_MODE === "test" ? test : 0); }
// Is this pick (season-R<round>-<original owner>) already used on an SPL Draft board (picked, a keeper's slot or the tag's 1st)? Error text or "".
// Rehearsal boards count only while trades are in test mode (a forgotten rehearsal never blocks a real trade).
function splUsed_(row) {
  var y = Number(row.season), r = Number(row.round), msg = "";
  draftRows_().forEach(function (d) { if (msg || d.kind !== "spl" || Number(d.season) !== y || !(d.status === "open" || (d.mode === "live" && d.status === "done")) || (d.mode === "test" && TRADE_MODE !== "test")) return;
    var st = draftState_(d, rows_("DraftPicks")), c = st.cells.filter(function (x) { return x.r === r && x.orig === row.original; })[0];
    if (c && (c.skip || c.player)) msg = "The " + y + " round " + r + " pick (" + oName_(row.original) + "'s) is already used on the " + (d.mode === "test" ? "rehearsal " : "") + "board (" + (c.skip === "keeper" ? "keeper " + c.player : c.skip === "tag" ? "Franchise Tag" : c.player) + ")."; });
  return msg;
}
function splTaken_(s, name) { var n = pn_(name); return s.cells.filter(function (c) { return c.player && pn_(c.player) === n; })[0] || null; }
function splCheck_(s, who, c) {
  if (!c.player) return "Pick a player.";
  var t = splTaken_(s, c.player); if (t) return c.player + " is gone (" + (t.skip === "keeper" ? oName_(t.owner) + "'s keeper" : t.skip === "tag" ? oName_(t.orig) + "'s Franchise Tag" : "R" + t.r + "." + t.p + ", " + oName_(t.owner)) + ").";
  return "";
}
function splChoice_(b) { var c = b.choice || {}; return { player: clip_(c.player, 60).trim(), pos: clip_(c.pos, 5).trim().toUpperCase(), tm: clip_(c.tm, 4).trim().toUpperCase(), pid: Number(c.pid) || null }; }
// After a pick: a round summary when a round finishes (or the draft does).
function splAfterPick_(s, n) {
  var st = draftState_(findDraft_(s.id).row, rows_("DraftPicks")), cell = st.cells[st.turnAt[n - 1]], next = st.cells[st.turnAt[n]];
  if (!next || next.r !== cell.r) {
    var rs = st.cells.filter(function (c) { return c.r === cell.r; });
    botPost_("league", "📝 " + (s.mode === "test" ? "🧪 " : "") + s.season + " SPL Draft · Round " + cell.r + ": " + rs.map(function (c) { return oName_(c.owner) + " " + (c.skip ? "🔒" : "") + (c.player || "?"); }).join(" · ") + (next ? ". Round " + next.r + " is on: " + oName_(next.owner) + " picks." : ""), s.id);
  }
  return st;
}
// 🧑‍🤝‍🧑 The player pool: ESPN's draft ranks (PPR), cached 6 h. Read-only, the real league.
// Each player also carries last season's line (Mike 11/29: "stats last year"): SPL-scored fantasy points (ESPN's appliedTotal for this
// league's scoring) and points per game, for `y` = the season before the draft (the app sends it). Row: [id, name, pos, team, rank, pts, ppg, gp].
function splPool_(b) {
  var y = Math.floor(Number((b || {}).y) || SEASON); if (y < 2018 || y > SEASON + 1) y = SEASON;
  try {
    return cacheJson_("splpool" + y, 21600, function () {
      var f = { players: { filterStatus: { value: ["FREEAGENT", "WAIVERS", "ONTEAM"] }, filterSlotIds: { value: [0, 2, 4, 6, 16, 23] }, limit: 450,
        sortDraftRanks: { sortPriority: 100, sortAsc: true, value: "PPR" },
        filterStatsForExternalIds: { value: [y] }, filterStatsForSourceIds: { value: [0] }, filterStatsForSplitTypeIds: { value: [0] } } };
      var d = espn_(READ_LEAGUE, "view=kona_player_info", { "X-Fantasy-Filter": JSON.stringify(f) });
      var r1 = function (v) { return v == null || isNaN(v) ? null : Math.round(v * 10) / 10; };
      var list = (d.players || []).map(function (e) { var pl = e.player || e, rk = ((pl.draftRanksByRankType || {}).PPR || {}).rank;
        var st = (pl.stats || []).filter(function (x) { return Number(x.seasonId) === y && x.statSourceId === 0 && (x.statSplitTypeId === 0 || x.statSplitTypeId == null) && !x.scoringPeriodId; })[0] || null;
        var gp = st && st.stats && st.stats["210"] != null ? Math.round(st.stats["210"]) : null; // 210 = games played
        var ppg = st ? (st.appliedAverage != null ? st.appliedAverage : gp ? st.appliedTotal / gp : null) : null;
        return { id: pl.id || e.id, n: pl.fullName || "", pos: POS[pl.defaultPositionId] || "", tm: PRO[pl.proTeamId] || "FA", rk: rk || 999, pts: st ? r1(st.appliedTotal) : null, ppg: r1(ppg), gp: gp }; })
        .filter(function (p) { return p.n && p.pos && p.pos !== "K" && p.pos !== "P"; }).sort(function (a, b) { return a.rk - b.rk; });
      return { ok: true, at: new Date().toISOString(), season: SEASON, statsYear: y, withStats: list.filter(function (p) { return p.pts != null; }).length,
        players: list.map(function (p) { return [p.id, p.n, p.pos, p.tm, p.rk, p.pts, p.ppg, p.gp]; }) };
    });
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
// Ledger: the finished board, one row per cell (picks + keepers + tags), for tools/ledger_sync.py → Draft_Picks.csv.
function splLedger_(s) { return s.cells.map(function (c) { return { r: c.r, p: c.p, n: c.n, owner: c.owner, orig: c.orig, skip: c.skip, player: c.player || "", pos: c.pos || "", tm: c.tm || "", by: c.by || "" }; }); }

// 🏈 Board → ESPN (Mike 11/27: "if we use the app to draft, it gets loaded into ESPN"). The proven LM add (the roster mirror's call):
// each drafted player and each keeper goes onto his owner's ESPN team. Writes only reach WRITE_LEAGUE (test league until Joe signs off;
// there only the 4 demo owners have a team). Never a blind retry: every sync reads ESPN first and only adds players who aren't already on
// that team; one POST per player; every attempt is logged in DraftEspn (and EspnLog). One batch after the draft (Mike 11/27: "batch, not one
// at a time"): the desk's "Load into ESPN" works through the whole board, 25 players per call, and can be run again to finish/repair.
// ESPN's own "offline draft results" call isn't captured yet; if ESPN refuses adds before its draft is marked done, the desk shows ESPN's reason.
function splEspnTargets_(s) {
  return s.cells.filter(function (c) { return c.player && c.skip !== "tag"; }).map(function (c) { return { n: c.n, owner: c.owner, player: c.player, keeper: c.skip === "keeper", pid: null }; });
}
function splPid_(t, s) {
  if (!t.keeper) { var p = s.picks.filter(function (x) { return pn_(x.choice.player) === pn_(t.player); })[0]; if (p && p.choice.pid) return Number(p.choice.pid); }
  var P = splPool_(); if (!P.ok) return null; var hit = P.players.filter(function (x) { return pn_(x[1]) === pn_(t.player); })[0]; return hit ? Number(hit[0]) : null;
}
function splEspnLog_(id, t, status, teamId, msg, by) { append_("DraftEspn", [id, t.n, t.owner, t.player, t.pid || "", teamId || "", status, clip_(msg, 200), new Date(), by || ""]); }
function splEspnStatus_(id, total) {
  var last = {}; rows_("DraftEspn").forEach(function (r) { if (r.draft_id === id) last[r.n] = r; });
  var ks = Object.keys(last).map(function (k) { return last[k]; });
  return { total: total, on: ks.filter(function (r) { return r.status === "on"; }).length, failed: ks.filter(function (r) { return r.status === "fail"; }).map(function (r) { return { n: Number(r.n), player: r.player, owner: r.owner, msg: r.msg }; }),
    noTeam: ks.filter(function (r) { return r.status === "noteam"; }).length, last: ks.length ? ks.map(function (r) { return r.ts; }).sort().slice(-1)[0] : null, writes: writesOn_(), league: WRITE_LEAGUE, real: WRITE_LEAGUE === READ_LEAGUE };
}
function splEspnSync_(me, b, one) {
  var f = findDraft_(String(b.id || "")); if (!f) return { ok: false, error: "Draft not found" };
  var s = draftState_(f.row, rows_("DraftPicks")); if (s.kind !== "spl") return { ok: false, error: "Only the SPL Draft loads into ESPN." };
  if (!writesOn_()) return { ok: false, error: "ESPN writes are off (Ops desk → 🏈 Test league)." };
  var all = splEspnTargets_(s), todo = one ? all.filter(function (t) { return t.n === one; }) : all;
  var tl = testLeague_(), team = {}, where = {}; tl.teams.forEach(function (t) { if (t.owner) team[t.owner] = t; t.players.forEach(function (p) { where[p.id] = t; }); });
  var sw = swid_(), sent = 0, ok = 0, left = 0, fails = [];
  todo.forEach(function (t) {
    var tm = team[t.owner]; if (!tm) { if (!one) splEspnLog_(s.id, t, "noteam", "", "No ESPN team for " + oName_(t.owner) + " in league " + WRITE_LEAGUE, me.owner); return; }
    t.pid = splPid_(t, s); if (!t.pid) { splEspnLog_(s.id, t, "fail", tm.id, "No ESPN player id (typed-in name not found in ESPN's pool)", me.owner); fails.push(t.player + ": no ESPN id"); return; }
    if (where[t.pid] && where[t.pid].id === tm.id) { splEspnLog_(s.id, t, "on", tm.id, "already on " + tm.team, me.owner); ok++; return; }
    if (where[t.pid]) { splEspnLog_(s.id, t, "fail", tm.id, "On " + where[t.pid].team + " in ESPN: move him first", me.owner); fails.push(t.player + ": on " + where[t.pid].team); return; }
    if (sent >= 25) { left++; return; }
    var r = espnPost_("draft-add", s.id + "#" + t.n, { isLeagueManager: true, teamId: tm.id, type: "FREEAGENT", memberId: sw, scoringPeriodId: tl.sp, executionType: "EXECUTE", items: [{ playerId: t.pid, type: "ADD", toTeamId: tm.id }] }, me.owner);
    sent++; splEspnLog_(s.id, t, r.ok ? "sent" : "fail", tm.id, r.ok ? "added (reading back)" : "ESPN said " + r.code + (r.msg ? ": " + r.msg : ""), me.owner); if (!r.ok) fails.push(t.player + ": " + (r.msg || r.code));
  });
  if (sent) { var back = testLeague_(), on = {}; back.teams.forEach(function (t) { t.players.forEach(function (p) { on[p.id] = t.id; }); });
    todo.forEach(function (t) { var tm = team[t.owner]; if (tm && t.pid && on[t.pid] === tm.id && !(where[t.pid] && where[t.pid].id === tm.id)) { splEspnLog_(s.id, t, "on", tm.id, "on " + tm.team + " (read back)", me.owner); ok++; } }); }
  log_("draftespn", s.id + " sent " + sent + " on " + ok + " fail " + fails.length + " left " + left + " by " + me.owner);
  return { ok: true, sent: sent, on: ok, left: left, fails: fails.slice(0, 10), status: splEspnStatus_(s.id, all.length) };
}
function draftEspn_(me, b) { // desk read: the ESPN load status of an SPL Draft
  var f = findDraft_(String(b.id || "")); if (!f) return { ok: false, error: "Draft not found" };
  var s = draftState_(f.row, rows_("DraftPicks")); return { ok: true, status: splEspnStatus_(s.id, splEspnTargets_(s).length) };
}
