// SPL HQ backend part: 🔒 league records behind sign-in (Mike 12/15: "please put everything behind login" → option 1: the app's league
// records come from the league server, for signed-in phones only, not from public files).
//   records {part: "ld" | "ph", have?} → { ok, part, gen, src, data } or { ok, part, gen, src, same: true } when the phone already has gen.
//   records {part, peek: 1} → { ok, part, gen, src } (the Ops desk shows src: private repo or public site).
//   ld = league-data.js (LEAGUE_DATA), ph = player-history.js (PLAYER_HISTORY).
// Source, first that answers: the private repo spl-hq/spl-hq-data (made 12/15) with the league server's GitHub key (Script property
// GH_TOKEN; it needs Contents: read on spl-hq-data), then this public repo's own copy (until the records leave it). Cached 10 min,
// chunked (CacheService keeps 100 KB per key). Signed-in only: the route sits in logic.js READS, after auth_.
var REC_FILES = { ld: "league-data.js", ph: "player-history.js" };
var REC_PRIVATE = "spl-hq/spl-hq-data";
var REC_TTL = 600, REC_CHUNK = 90000;

function recHash_(s) { // FNV-1a, 32 bit, as 8 hex: a build stamp for "have I got this one?" (not security)
  var h = 0x811c9dc5;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
  return ("0000000" + h.toString(16)).slice(-8) + "-" + s.length.toString(36);
}

function recFetch_(file) {
  // The robots write spl-hq-data since 12/16, so the private copy wins; this public repo's old copy is only the fallback when the private
  // one can't be read (no key, or GitHub down). (12/16 morning, before the move, a differing public copy won: src "public-newer".)
  var t = prop_("GH_TOKEN"), tries = [], got = {};
  if (t) tries.push({ url: "https://raw.githubusercontent.com/" + REC_PRIVATE + "/main/" + file, headers: { Authorization: "token " + t }, src: "private" });
  tries.push({ url: "https://raw.githubusercontent.com/" + REPO + "/main/" + file, headers: {}, src: "public" });
  for (var i = 0; i < tries.length && !got.private; i++) {
    var r = null;
    try { r = UrlFetchApp.fetch(tries[i].url + "?t=" + Date.now(), { headers: tries[i].headers, muteHttpExceptions: true }); } catch (e) { r = null; }
    if (r && r.getResponseCode() === 200) {
      var txt = r.getContentText(), a = txt.indexOf("{"), b = txt.lastIndexOf("}");
      if (a >= 0 && b > a) got[tries[i].src] = txt.slice(a, b + 1);
    }
  }
  if (got.private) return { json: got.private, src: "private" };
  if (got.public) return { json: got.public, src: "public" };
  return null;
}

function recGet_(part) { // { json, gen, src } from cache, else fetched + cached
  var c = CacheService.getScriptCache(), k = "rec:" + part + ":", head = null;
  try { head = JSON.parse(c.get(k + "h") || "null"); } catch (e) { head = null; }
  if (head && head.n) {
    var keys = []; for (var i = 0; i < head.n; i++) keys.push(k + i);
    var got = c.getAll(keys), parts = [];
    for (var j = 0; j < keys.length; j++) { if (got[keys[j]] == null) { parts = null; break; } parts.push(got[keys[j]]); }
    if (parts) return { json: parts.join(""), gen: head.gen, src: head.src };
  }
  var f = recFetch_(REC_FILES[part]); if (!f) return null;
  var gen = recHash_(f.json), put = {}, n = Math.ceil(f.json.length / REC_CHUNK);
  for (var p = 0; p < n; p++) put[k + p] = f.json.slice(p * REC_CHUNK, (p + 1) * REC_CHUNK);
  try { c.putAll(put, REC_TTL); c.put(k + "h", JSON.stringify({ n: n, gen: gen, src: f.src }), REC_TTL); } catch (e) {}
  return { json: f.json, gen: gen, src: f.src };
}

function records_(me, b) {
  var part = String((b && b.part) || "");
  if (!REC_FILES[part]) return { ok: false, error: "Unknown records part" };
  var g = recGet_(part);
  if (!g) return { ok: false, error: "The league records didn't load. Try again in a minute." };
  if (b.peek) return { ok: true, part: part, gen: g.gen, src: g.src, peek: true }; // 🛠️ Ops desk: where the records come from, no data
  if (b.have && b.have === g.gen) return { ok: true, part: part, gen: g.gen, src: g.src, same: true };
  var data; try { data = JSON.parse(g.json); } catch (e) { return { ok: false, error: "The league records didn't load. Try again in a minute." }; }
  return { ok: true, part: part, gen: g.gen, src: g.src, data: data };
}

// 🔑 The ledger robot's key (12/16). GET ?action=ledger feeds the ledger-sync robot in spl-hq-data (picks, trades, keepers, votes), not
// phones. The backend makes the key itself (Script property ROBOT_KEY); ops copy it from the sign-in desk into spl-hq-data's ROBOT_KEY
// secret. Until the robot has once called with it, calls without it still work (so the robot never breaks mid-switch); after that they're
// refused. ROBOT_KEY_USED = when the robot last used it (shown on the desk). Change the key: delete both properties, copy the new one.
function robotKey_() {
  var k = prop_("ROBOT_KEY");
  if (!k) { k = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ""); setProp_("ROBOT_KEY", k); }
  return k;
}
function ledgerGate_(p) {
  var used = prop_("ROBOT_KEY_USED");
  if (p && p.key && String(p.key) === robotKey_()) {
    if (!used || (Date.now() - new Date(used).getTime()) > 3.6e6) setProp_("ROBOT_KEY_USED", new Date().toISOString());
    return null;
  }
  return used ? { ok: false, auth: true, error: "The ledger answers the league's robot only." } : null;
}
function robotKeyInfo_() { return { ok: true, key: robotKey_(), usedAt: prop_("ROBOT_KEY_USED") || null }; }
