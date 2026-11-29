/**
 * SPL HQ — backend part mod_spldraft.js (the SPL Draft room, on the off-season draft engine in mod_drafts.js).
 * Evaluated by logic.js (parts_) inside the core's own scope: every function and var here is callable by plain name from
 * every other file, and this file can use every core helper. Pushing it = deploying it. Bump VERSION in logic.js with any
 * change here (parts are cached under VERSION). Keep under ~90 KB.
 *
 * The SPL Draft (constitution §B, §F, §J): 17 rounds, snake, 12 slots in Slot Draft order. When the commish opens it the board is
 * built once and stored with the draft (plus the pick clock, below):
 *   · each cell's owner = the pick ledger (Picks tab) for that season/round/original owner, so traded picks land with their new owner;
 *   · a Franchise Tag costs the tagging owner's ORIGINAL 1st-round pick (every year of the tag) → that cell is skipped ("tag");
 *   · keepers fill each team's last empty cells (packet: "keepers fill each team's empty late-round slots") → skipped ("keeper").
 * Keepers come from gold Keeper_Contracts.csv on main (active, with KP for the draft season), i.e. after Signing Day's ledger run.
 * Every other cell is a turn. A pick = one player (from ESPN's player pool, or typed in when ESPN doesn't list him).
 * Noise control: league chat gets the open, each finished round and the end (not 190 posts); no on-the-clock emails at all (Mike 11/29:
 * everyone is in the room), the room carries it.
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
// ⏱️ The pick clock (Mike 11/29: "add the clock for all to see"; the league's rule): 2 min in round 1, 1 min after. Time's up → a short grace
// (10 s), then the turn LAPSES: the next pick opens, and the late owner can still pick his lapsed turn any time (either can pick). The backend
// keeps the clock; phones only draw it. Stored in the draft's order JSON as `clock`:
//   { r1, rest, grace (seconds), skip (lapse when time's up; off = overtime counts up, nobody is skipped), paused, start (ms: this turn's
//     clock started), left (ms to the deadline when paused; null = full time), lapsed: [cell index] }.
// Reads apply lapses virtually (by the time now); every write materializes them first (splClkRun_), so reads and writes agree.
// A new draft opens PAUSED: the commish starts the clock from the room (🎛️ controls).
var SPL_CLK = { r1: 120, rest: 60, grace: 10, skip: true };
function splClk_(d) { var o = parseJ_(d.order), c = (o && o.clock) || {};
  return { r1: c.r1 != null ? Number(c.r1) : SPL_CLK.r1, rest: c.rest != null ? Number(c.rest) : SPL_CLK.rest, grace: c.grace != null ? Number(c.grace) : SPL_CLK.grace,
    skip: c.skip != null ? !!c.skip : SPL_CLK.skip, paused: c.paused != null ? !!c.paused : true, start: Number(c.start) || new Date(d.ts).getTime() || Date.now(),
    left: c.left == null ? null : Number(c.left), lapsed: Array.isArray(c.lapsed) ? c.lapsed.map(Number) : [] }; }
function splLim_(ck, k) { return (Math.floor(k / 12) === 0 ? ck.r1 : ck.rest) * 1000; }
// The turn on the clock: the first turn not picked and not lapsed (null = none left).
function splPtr_(turnAt, filled, ck) { var lp = {}; ck.lapsed.forEach(function (k) { lp[k] = 1; }); for (var i = 0; i < turnAt.length; i++) if (!filled[turnAt[i]] && !lp[turnAt[i]]) return turnAt[i]; return null; }
// Lapse every turn whose time + grace is over (only while running and skip is on). Mutates ck; returns the pointer.
function splClkRun_(ck, turnAt, filled, now) {
  var ptr = splPtr_(turnAt, filled, ck);
  if (ck.paused || !ck.skip || ck.r1 <= 0 || ck.rest <= 0) return ptr;
  for (var guard = 0; ptr != null && guard < 250; guard++) {
    var due = ck.start + splLim_(ck, ptr) + ck.grace * 1000; if (now < due) break;
    ck.lapsed.push(ptr); ck.start = due; ptr = splPtr_(turnAt, filled, ck);
  }
  return ptr;
}
function splState_(s, d) {
  var raw = d.cellsA || [], turnAt = [], led = splLed_(s.season), isTurn = {}, filled = {};
  raw.forEach(function (c, k) { if (!c[2]) { turnAt.push(k); isTurn[k] = 1; } });
  s.cells = raw.map(function (c, k) { return { n: k + 1, r: Math.floor(k / 12) + 1, p: k % 12 + 1, owner: c[0], orig: c[1], skip: c[2], player: c[3] || "" }; });
  // Each pick fills the cell it names (choice.k); older picks (no k) fill the next open turn in order, as before.
  s.picks.forEach(function (p) { var k = p.choice && p.choice.k != null ? Number(p.choice.k) : null;
    if (k == null || !isTurn[k] || filled[k]) { k = null; for (var i = 0; i < turnAt.length; i++) if (!filled[turnAt[i]]) { k = turnAt[i]; break; } }
    if (k == null) return; filled[k] = 1; p.k = k;
    var c = s.cells[k]; c.owner = p.owner; c.player = p.choice.player; c.pos = p.choice.pos || ""; c.tm = p.choice.tm || ""; c.by = p.by; });
  // 🔁 Turns not used yet follow the live pick ledger (Mike 11/29): a pick trade stamped mid-draft moves the cell by itself.
  turnAt.forEach(function (k) { if (filled[k]) return; var o = led[s.cells[k].r + ":" + s.cells[k].orig]; if (o) s.cells[k].owner = o; });
  s.rounds = SPL_ROUNDS; s.turnAt = turnAt; s.turns = turnAt.map(function (k) { return s.cells[k].owner; });
  var ck = splClk_(d), now = Date.now(), ptr = s.status === "open" ? splClkRun_(ck, turnAt, filled, now) : null;
  s._ck = ck; s._filled = filled;
  s.at = ptr != null ? s.cells[ptr] : null; s.clock = s.at ? s.at.owner : null;
  s.late = s.status === "open" ? ck.lapsed.filter(function (k, i, a) { return !filled[k] && a.indexOf(k) === i; }).map(function (k) { return s.cells[k]; }) : [];
  if (s.status === "open") { var lim = ptr != null ? splLim_(ck, ptr) : 0;
    s.clk = { r1: ck.r1, rest: ck.rest, grace: ck.grace, skip: ck.skip, paused: ck.paused, lim: lim, now: now,
      ends: ck.paused ? null : ck.start + lim, left: ck.paused ? (ck.left == null ? lim : ck.left) : null }; }
  return s;
}
// Save the clock back into the draft row (order JSON keeps seeds + cells).
function splClkSave_(f, ck) { var r = cleanRow_(f.row), o = parseJ_(r.order) || {};
  o.clock = { r1: ck.r1, rest: ck.rest, grace: ck.grace, skip: ck.skip, paused: ck.paused, start: ck.start, left: ck.left, lapsed: ck.lapsed.filter(function (k, i, a) { return a.indexOf(k) === i; }) };
  r.order = JSON.stringify(o); r.updated_ts = new Date(); setRow_("Drafts", f.idx, r); }
// 🎯 A pick on the SPL board. Who may pick which cell: the owner on the clock (his turn), an owner with a lapsed turn (that one, any time),
// or a commish for anyone (b.k names the cell; default = the turn on the clock). Picking the turn on the clock starts the next turn's clock.
function splPick_(me, b, desk, f, s) {
  var ptr = s.at ? s.at.n - 1 : null, late = s.late.map(function (c) { return c.n - 1; }), k = b.k != null && b.k !== "" ? Number(b.k) : null;
  if (k == null) { if (s.clock === me.owner) k = ptr; else { var ml = s.late.filter(function (c) { return c.owner === me.owner; })[0]; k = ml ? ml.n - 1 : desk ? ptr : null; } }
  if (k == null) return { ok: false, error: oName_(s.clock) + " is on the clock." };
  if (k !== ptr && late.indexOf(k) < 0) return { ok: false, error: "That pick isn't open any more. Refreshing.", stale: true };
  var cell = s.cells[k]; if (cell.owner !== me.owner && !desk) return { ok: false, error: oName_(s.clock) + " is on the clock." };
  if (b.n != null && Number(b.n) !== s.picks.length + 1) return { ok: false, error: "Someone just picked. Refreshing.", stale: true };
  var c = splChoice_(b), err = splCheck_(s, cell.owner, c); if (err) return { ok: false, error: err };
  c.k = k; var n = s.picks.length + 1, now = new Date();
  append_("DraftPicks", [s.id, n, cell.owner, JSON.stringify(c), now, me.owner, k === ptr ? "" : "late"]);
  var ck = s._ck; if (k === ptr) { ck.start = now.getTime(); ck.left = null; }
  var done = n === s.turns.length;
  f = findDraft_(s.id); if (done) { var r = cleanRow_(f.row); r.status = "done"; r.updated_ts = now; setRow_("Drafts", f.idx, r); } else splClkSave_(f, ck);
  var st = splAfterPick_(s, k);
  if (k !== ptr) botPost_("league", "⏰ " + (s.mode === "test" ? "🧪 " : "") + "Late pick: " + oName_(cell.owner) + " takes " + c.player + " at " + cell.r + "." + (cell.p < 10 ? "0" : "") + cell.p + (me.owner !== cell.owner ? " (entered by " + me.name + ")" : "") + ".", s.id);
  if (done) botPost_("league", "🏁 " + (s.mode === "test" ? "🧪 Rehearsal " : "") + "The " + s.season + " SPL Draft is in the books. Every board: SPL HQ → League → Drafts.", s.id);
  log_("draftpick", s.id + " #" + n + " k" + k + " " + cell.owner + " " + JSON.stringify(c) + " by " + me.owner);
  return { ok: true, draft: st };
}
// 🎛️ Commish clock controls (Mike 11/29: "easy pause switch", "resetting timers, quick change of timer duration"):
// op = pause · resume (= start) · reset (this turn gets full time) · add (+secs, default 30) · skip (lapse this turn now) · set {r1, rest, grace, skip}.
function splClock_(me, b) {
  var f = findDraft_(String(b.id || "")); if (!f || f.row.kind !== "spl") return { ok: false, error: "Draft not found" };
  var s = draftState_(f.row, rows_("DraftPicks")); if (s.status !== "open") return { ok: false, error: "This draft is " + s.status + "." };
  var ck = s._ck, now = Date.now(), ptr = s.at ? s.at.n - 1 : null, lim = ptr != null ? splLim_(ck, ptr) : 0, op = String(b.op || ""), say = "";
  var leftNow = function () { return ck.paused ? (ck.left == null ? lim : ck.left) : ck.start + lim - now; };
  if (op === "pause") { if (!ck.paused) { ck.left = leftNow(); ck.paused = true; say = "⏸️ Draft paused by " + me.name + "."; } }
  else if (op === "resume") { if (ck.paused) { var l = ck.left == null ? lim : ck.left; ck.start = now - (lim - l); ck.left = null; ck.paused = false; say = "▶️ Clock running (" + me.name + ")."; } }
  else if (op === "reset") { ck.start = now; ck.left = null; }
  else if (op === "add") { var add = Math.max(5, Math.min(600, Number(b.secs) || 30)) * 1000; if (ck.paused) ck.left = (ck.left == null ? lim : ck.left) + add; else ck.start += add; }
  else if (op === "skip") { if (ptr == null) return { ok: false, error: "No one is on the clock." }; ck.lapsed.push(ptr); ck.start = now; ck.left = null; say = "⏭️ " + oName_(s.clock) + "'s turn passed (he can still pick it). Next up: " + oName_(splNext_(s, ck)) + "."; }
  else if (op === "set") {
    var sec = function (v, lo, hi, d) { v = Math.round(Number(v)); return isNaN(v) ? d : Math.max(lo, Math.min(hi, v)); };
    var l0 = leftNow(); ck.r1 = sec(b.r1, 10, 900, ck.r1); ck.rest = sec(b.rest, 10, 900, ck.rest); ck.grace = sec(b.grace, 0, 120, ck.grace); if (b.skip != null) ck.skip = !!b.skip;
    var lim2 = ptr != null ? splLim_(ck, ptr) : 0; if (b.restart) { ck.start = now; ck.left = null; } else if (ck.paused) ck.left = Math.min(l0, lim2); else ck.start = now - (lim2 - Math.min(l0, lim2));
  } else return { ok: false, error: "Unknown clock control" };
  splClkSave_(f, ck);
  if (say) botPost_("league", (s.mode === "test" ? "🧪 " : "") + say, s.id);
  log_("draftclock", s.id + " " + op + " by " + me.owner);
  return { ok: true, draft: draftState_(findDraft_(s.id).row, rows_("DraftPicks")) };
}
function splNext_(s, ck) { var t = splPtr_(s.turnAt, s._filled, ck); return t != null ? s.cells[t].owner : ""; }
// After undo: the turn back on the clock gets full time (the undone cell is open again; a lapsed one stays lapsed).
function splUndone_(id) { var f = findDraft_(id); if (!f) return; var ck = splClk_(f.row); ck.start = Date.now(); ck.left = null; splClkSave_(f, ck); }
// The season of the SPL Draft that's open now (live first, else a rehearsal while trades are in test mode), or 0. Its picks stay tradeable during the draft (rules_),
// and a picks-only trade of its picks is a draft-day trade (mod_trades: the commish stamps it, no clock, no vetoes).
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
// After a pick: a round summary when that pick completes its round (a late pick can be the one that does).
function splAfterPick_(s, k) {
  var st = draftState_(findDraft_(s.id).row, rows_("DraftPicks")), cell = st.cells[k], rs = st.cells.filter(function (c) { return c.r === cell.r; });
  if (rs.every(function (c) { return c.player; })) {
    botPost_("league", "📝 " + (s.mode === "test" ? "🧪 " : "") + s.season + " SPL Draft · Round " + cell.r + ": " + rs.map(function (c) { return oName_(c.owner) + " " + (c.skip ? "🔒" : "") + (c.player || "?"); }).join(" · ") + (st.at ? ". On the clock: " + oName_(st.clock) + " (" + st.at.r + "." + (st.at.p < 10 ? "0" : "") + st.at.p + ")." : ""), s.id);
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
