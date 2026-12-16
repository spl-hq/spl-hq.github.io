/**
 * SPL HQ — backend LOGIC (core). Loaded at runtime by the stable loader (backend/Code.gs) from GitHub main.
 * Ship a backend change = edit this file + bump VERSION + push to main. Live within ~5 minutes, no redeploy.
 * Plan: docs/SPL_REEL_PLAN.md · rules: CLAUDE.md · ops: docs/OPS_RUNBOOK.md
 *
 * Contract with the loader: this file runs as the body of `function (M) { ... }` and must export doGet, doPost,
 * menuCheck and tick on M (bottom). Keep it and every backend/mod_*.js part under ~90 KB (CacheService limit; see parts_).
 * Rules: no secrets in the repo (cookies live in Script properties); every Sheet write is formula-guarded;
 * ESPN writes only ever go to WRITE_LEAGUE.
 */
var VERSION = "0.41.0";
var SEASON = 2026;
var READ_LEAGUE = 19583;        // real SPL league: read-only (rosters, standings, schedule, history)
var WRITE_LEAGUE = 1115796811;  // "My 2026 League": shared ESPN sandbox with MAFFL (12/5; 1722387564 closed 12/2). The ONLY league the backend may write to until launch
var ESPN_WRITES = false;        // code default: off. Ops turns writes on/off from the Ops desk (Script property ESPN_WRITES = "on"); test league only
var ESPN_READ_ONLY = true;      // Mike 12/16: ESPN is read-only (test league included) until Mike and Joe sign off; beats the Ops desk switch. Set false to allow writes again
// 🔁 Trade center. TRADE_MODE "test" = demo trades: nothing is owed on ESPN and Ops can wipe them all. "live" after Joe signs off.
// Defaults until Joe answers the in-app questions: 2027 picks only, 17 rounds, contracts travel with the player, commish approves.
var TRADE_MODE = "test";
var PICK_ROUNDS = 17, FIRST_PICK_SEASON = SEASON + 1;
// League rules the app runs on come from Joe's answers in the app (League → Questions), with these defaults until he answers.
var PICK_YEARS_OF = { "Next season only": 1, "2 seasons": 2, "3 seasons": 3, "No limit": 3 };
// Latest answer from either commish (Joe or Mike) wins; the Answers tab keeps every answer with who gave it.
function joeAnswer_(qid) { var cm = {}; owners_().forEach(function (o) { if (isRole_(o, "commish")) cm[o.owner] = 1; });
  var a = null; rows_("Answers").forEach(function (r) { if (cm[r.who] && r.qid === qid && r.choice) a = String(r.choice); }); return a; }
function rules_() {
  var py = joeAnswer_("pick_years"), kt = joeAnswer_("keeper_travels"), n = PICK_YEARS_OF[py] || 1, seasons = [];
  for (var i = 0; i < n; i++) seasons.push(FIRST_PICK_SEASON + i);
  var od = typeof splOpen_ === "function" ? splOpen_() : 0; if (od && seasons.indexOf(od) < 0) seasons.unshift(od); // the SPL Draft on now: its picks trade in the room
  return { pickSeasons: seasons, pickYearsFrom: py ? "commish" : "default", contracts: /resets/i.test(kt || "") ? "resets" : "travels", contractsFrom: kt ? "commish" : "default" };
}
var APP_URL = "https://spl-hq.github.io/";
// 📥 Desks + roles (WS1, Mike 11/26). Joe (commish) runs the Commish desk. Mike (ops + commish) sees it as "Joe's view", read-only,
// except where the rules need him: trades Joe is in (no self-approval) and backup once a trade has waited BACKUP_WAIT_H on Joe.
var BACKUP_WAIT_H = 48;
var MAX_FAILS_PER_HOUR = 30; // league-wide wrong passphrases before sign-in pauses for the hour (signed-in phones keep working)

// Owners (names + teams only; contacts never live here). Seeded into the Owners tab by "Run setup check".
// role: owner | commish | ops (comma list). Joe = commissioner; Mike = co-commish + ops.
var OWNER_SEED = [
  ["reilly","Joe","Reeling RaMPaGe","commish"],["murello","Mike","Bad Attitude Gang","ops,commish"],
  ["farrington","Al","Farrington's FREELANCERS","owner"],["glen","Glen","Fluff Muffins","owner"],
  ["chappie","Drew","BlaKK BoCCes","owner"],["sikora","Pete","The Gunz","owner"],
  ["hoosier","Hoos","Hoosier's Dynamos","owner"],["patel","Amit","Cheater's Streakers","owner"],
  ["salerno","Owen","Ween's Machine","owner"],["moyer","Rich","Kimble's Finast","owner"],
  ["bucher","Seth","Los Beasters Big Sky","owner"],["smith","Matt","Tijuana Trojans","owner"]];

// Passphrases: two football words + 3 digits (GRONK-PISTOL-427, ~6 million). Case, spaces, dashes don't matter.
var WORDS_A = ["GRONK","BLITZ","PISTOL","HAIL","WILDCAT","SHOTGUN","NICKEL","DIME","REDZONE","AUDIBLE","SPIKE","LAMBEAU",
  "PYLON","STIFFARM","JUKE","SACK","PICKSIX","ONSIDE","FLEAFLICKER","BOOTLEG","FROZEN","TUNDRA","PRIMETIME","TURKEY",
  "GRIDIRON","TOUCHBACK","FUMBLE","WAIVER","BYEWEEK","SLEEPER","HANDCUFF","FLEX","STACK","BOOM","BUST","BULLDOZER",
  "TRUCK","HURDLE","BLINDSIDE","GOALLINE","HASHMARK","HUDDLE","ENDZONE","BOMB","COUNTER","CHAINGANG","DRAWPLAY",
  "FAIRCATCH","FIRSTDOWN","HAILMARY","HOTROUTE","JUMBO","LATERAL","PLAYBOOK","POCKET","QBSNEAK","REVERSE","ROOKIE",
  "SCRAMBLE","SNAP","SWEEP","TAILGATE","TRICKPLAY","WISHBONE","ZEBRA","SIDELINE","NITTANY","BEAVER","HAPPYVALLEY"];
var WORDS_B = ["HAMMER","TORNADO","EXPRESS","RAMPAGE","CANNON","THUNDER","STAMPEDE","LIGHTNING","BULLDOG","MACHINE",
  "ROCKET","BLIZZARD","GRIZZLY","HURRICANE","JACKPOT","WRECKER","DYNAMO","FURY","STALLION","TITAN","VORTEX","COMET",
  "AVALANCHE","RHINO","TANK","SPARTAN","VIKING","OUTLAW","MAVERICK","BANDIT","PANTHER","COBRA","FALCON","GLADIATOR",
  "JUGGERNAUT","DAGGER","HAYMAKER","SLINGSHOT","BRAWLER","FIREBALL","SNOWPLOW","GOLIATH","BISON","BRONCO","BUZZSAW",
  "CYCLONE","DRAGON","EAGLE","EARTHQUAKE","FREIGHTTRAIN","GHOST","HAWK","JAGUAR","KRAKEN","LION","MAMMOTH","MUSTANG",
  "PHANTOM","PIRATE","RAPTOR","SHARK","STORM","TIGER","TOMAHAWK","TYPHOON","WOLF","WOLVERINE","YETI"];

// ---------------------------------------------------------------- HTTP
function doGet(e) {
  SH_ = {}; ROWS_ = {}; rcReset_(); // fresh memo per request
  var p = (e && e.parameter) || {};
  try {
    if (p.action === "health") { var hh = health_(p.fresh === "1"); maybeTick_(); return json(hh); } // no tick trigger yet? the health pings drive it (mod_ops)
    // 🔒 12/16 (Mike: "put everything behind login"): standings are a signed-in POST now; the ledger answers only the ledger robot once it
    // has sent its key (ledgerGate_, mod_records). teams: [] keeps an old app's Home from breaking until it updates.
    if (p.action === "standings") return json({ ok: false, auth: true, error: "Sign in to see the standings.", teams: [] });
    if (p.action === "ledger") { var lg = typeof ledgerGate_ === "function" ? ledgerGate_(p) : null; return json(lg || ledger_()); }
    if (p.action === "phase") return json({ ok: true, phase: phase_() }); // 🍂 season / off-season switch (mod_ops), public so every phone + robot can read it
    return json({ ok: true, app: "SPL HQ", version: VERSION });
  } catch (err) { return json({ ok: false, error: String(err && err.message || err) }); }
  finally { genCommit_(); }
}

// Body is sent as text/plain JSON (avoids a CORS preflight from GitHub Pages).
// Sign-in: {action:"login", pin} → device token. Every other POST carries {token}.
var READS = { records: 1, standings: 1, robotkey: 1, signdesk: 1, testleague: 1, me: 1, desk: 1, week: 1, rosters: 1, chat: 1, trades: 1, settings: 1, contacts: 1, drafts: 1, splpool: 1, reacts: 1, social: 1, opsx: 1, oprobot: 1, keepers: 1, track: 1, usage: 1, votes: 1, qa: 1, homeget: 1, rehearse: 1, sched: 1, espnhub: 1, fix: 1, fixfind: 1 }; // never wait on the script lock (opsx takes it itself when it runs the tick)
var WRITES = { signact: 1, fixdo: 1, schedsave: 1, plansave: 1, planok: 1, planwrite: 1, setphase: 1, answers: 1, feedback: 1, chatsend: 1, chatdel: 1, issue: 1, offer: 1, respond: 1, tradeact: 1, savesettings: 1, draftpick: 1, draftopen: 1, draftespnsync: 1, react: 1, vote: 1, kplans: 1, kdeclare: 1, blockset: 1, tradeveto: 1, tradedrops: 1, mvote: 1, ruleidea: 1, voteopen: 1, qsave: 1, qset: 1, homemark: 1, draftclock: 1, announce: 1, announceoff: 1, reqdone: 1 }; // rate-limited per owner
var SIGNIN_ = { gsignin: {}, codecheck: {}, claim: {}, claimstatus: {}, codesend: { nolock: 1 }, claimpeek: { nolock: 1 } };
var BOT_T0_ = 0, T0_ = 0, LW_ = 0;
function doPost(e) {
  SH_ = {}; ROWS_ = {}; rcReset_(); LATER_ = null; LW_ = 0; T0_ = Date.now(); BOT_T0_ = 0; if (typeof QUIET_ !== "undefined") QUIET_ = false;
  var b = {};
  try { b = JSON.parse((e && e.postData && e.postData.contents) || "{}"); } catch (err) { return json({ ok: false, error: "bad json" }); }
  var lock = null;
  try {
    if ((b.action === "login" || b.action === "passreq") && !passOn_()) return json({ ok: false, retired: true, error: PASS_RETIRED_MSG }); // 🔐 passphrases retired 12/16
    if (b.action === "login") { lock = LockService.getScriptLock(); try { lock.waitLock(20000); lockMark_("login", "?"); } catch (x) { lock = null; return json({ ok: false, busy: true, error: "The league server is busy. Try again in a few seconds." }); } return json(login_(b.pin)); }
    if (SIGNIN_[b.action]) { // 🔐 Google / emailed code / claim your team (mod_signin): no token yet. Codes + peeks only read or mail; the rest can write Owners/Claims
      if (typeof signin_ !== "function") return json({ ok: false, error: "That sign-in isn't ready yet. Use your passphrase." });
      if (!SIGNIN_[b.action].nolock) { lock = LockService.getScriptLock(); try { lock.waitLock(20000); lockMark_(b.action, "?"); } catch (x) { lock = null; return json({ ok: false, busy: true, error: "The league server is busy. Try again in a few seconds." }); } }
      return json(signin_(b)); }
    if (b.action === "passreq") return json(passReq_(b)); // 🔑 asked from the sign-in screen, no token (mod_board: rate-limited, known owners only)
    var me = auth_(b.token) || botAuth_(b.token); if (!me) return json({ ok: false, auth: true, error: "Please sign in again." });
    if (me._bot) { var gate = botGate_(b); if (gate) return json({ ok: false, error: gate }); QUIET_ = true; BOT_T0_ = T0_; } // 🎭 rehearsal bots (mod_rehearse)
    if (WRITES[b.action] && !me._bot && !rate_(me.owner)) return json({ ok: false, error: "Slow down a little: too many sends this hour." });
    if (!READS[b.action]) { lock = LockService.getScriptLock(); LATER_ = []; var tl = Date.now(); try { lock.waitLock(20000); LW_ = Date.now() - tl; lockMark_(b.action, me.owner); } catch (x) { lock = null; busyLog_(b.action, me.owner, Date.now() - tl); return json({ ok: false, busy: true, error: "The league server is busy. Try again in a few seconds." }); } }
    var desk = isRole_(me, "commish") || isRole_(me, "ops");
    switch (b.action) {
      case "standings": return json(standings_()); // 📊 ESPN standings, signed-in only since 12/16 (was a public GET)
      case "robotkey": return json(isRole_(me, "ops") && typeof robotKeyInfo_ === "function" ? robotKeyInfo_() : { ok: false, error: "Ops only" }); // 🔑 ledger robot key (mod_records)
      case "records":  return json(typeof records_ === "function" ? records_(me, b) : { ok: false, error: "Not ready yet" }); // 🔒 league records, signed-in only (mod_records)
      case "me":       return json({ ok: true, me: pub_(me), myAnswers: myAnswers_(me.owner), tour: tourStampOf_(me.owner), handles: handles_(), phase: phase_(), review: reviewCount_(me), questions: desk ? openQs_() : [], joeDesk: isRole_(me, "ops") ? joeDesk_() : null });
      case "setphase": return json(desk ? setPhase_(me, b) : { ok: false, error: "Commish only" }); // 🍂 Joe or Mike flips the off-season (mod_ops)
      case "tour":     return json(isRole_(me, "ops") ? tourReset_(me, b) : { ok: false, error: "Ops only" }); // 👋 replay the welcome tour (mod_ops)
      case "answers":  return json(saveAnswers_(me, b));
      case "feedback": return json(saveFeedback_(me, b));
      case "desk":     return json(desk ? desk_(me) : { ok: false, error: "Commish only" });
      case "issue":    return json(!passOn_() ? { ok: false, retired: true, error: "Passphrases are retired. Send an invite link from 🔐 Sign-in instead." } : desk ? issue_(me, b.owner) : { ok: false, error: "Commish only" });
      case "week":     return json(week_(b.week));
      case "rosters":  return json(rosters_());
      case "chat":     return json(chat_(me, b));
      case "chatsend": return json(chatSend_(me, b));
      case "chatdel":  return json(chatDel_(me, b));
      case "trades":   return json(trades_(me));
      case "settings": return json(settings_(me));
      case "savesettings": return json(saveSettings_(me, b));
      case "contacts": return json(contacts_());
      case "offer":    return json(offer_(me, b));
      case "respond":  return json(respond_(me, b));
      case "blockset": return json(blockSet_(me, b));
      case "tradeact": return json(desk ? tradeAct_(me, b) : { ok: false, error: "Commish only" });
      case "tradeveto": return json(tradeVeto_(me, b));   // 🚫 owners not in the trade (mod_trades)
      case "tradedrops": return json(tradeDrops_(me, b)); // 📏 pick the drop that makes room (mod_trades)
      case "qa":       return json(desk ? qa_(me) : { ok: false, error: "Commish only" }); // 📋 Q&A with Joe (mod_qa)
      case "qsave":    return json(isRole_(me, "ops") ? qSave_(me, b) : { ok: false, error: "Ops only" });
      case "qset":     return json(isRole_(me, "ops") ? qSet_(me, b) : { ok: false, error: "Ops only" });
      case "homeget":  return json(homeGet_(me));        // 🏠 your ⭐ Saved + ✓ Done cards, any phone (mod_home)
      case "homemark": return json(homeMark_(me, b));
      case "votes":    return json(votes_(me));           // 🗳️ league votes + rule ideas (mod_votes)
      case "mvote":    return json(mvote_(me, b));
      case "ruleidea": return json(ruleIdea_(me, b));
      case "voteopen": return json(desk ? voteOpen_(me, b) : { ok: false, error: "Commish only" });
      case "votepractice": return json(isRole_(me, "ops") ? votePractice_(me) : { ok: false, error: "Ops only" });
      case "drafts":   return json(drafts_(me));
      case "splpool":  return json(splPool_(b));
      case "reacts":   return json(reacts_(b.keys));
      case "react":    return json(react_(me, b));
      case "social":   return json(social_(me, b));
      case "vote":     return json(vote_(me, b));
      case "keepers":  return json(keepers_(me, b));
      case "kplans":   return json(kplans_(me, b));
      case "kdeclare": return json(kdeclare_(me, b, desk));
      case "kwindow":  return json(!desk ? { ok: false, error: "Commish only" } : b.op === "wipe" && !isRole_(me, "ops") ? { ok: false, error: "Ops only" } : kwindow_(me, b));
      case "draftpick": return json(draftPick_(me, b, desk));
      case "draftopen": return json(desk ? draftOpen_(me, b) : { ok: false, error: "Commish only" });
      case "draftundo": return json(desk ? draftUndo_(me, b) : { ok: false, error: "Commish only" });
      case "draftclock": return json(desk ? splClock_(me, b) : { ok: false, error: "Commish only" }); // ⏱️ pause/resume/reset/+30/skip/set (mod_spldraft)
      case "rehearse": return json(isRole_(me, "ops") ? rehearse_(me, b) : { ok: false, error: "Ops only" }); // 🎭 draft-night rehearsal (mod_rehearse)
      case "draftcancel": return json(desk ? draftCancel_(me, b) : { ok: false, error: "Commish only" });
      case "draftespn": return json(desk ? draftEspn_(me, b) : { ok: false, error: "Commish only" });
      case "draftespnsync": return json(desk ? splEspnSync_(me, b) : { ok: false, error: "Commish only" });
      case "draftwipe": return json(isRole_(me, "ops") ? draftWipe_(me) : { ok: false, error: "Ops only" });
      case "sched":    return json(desk ? sched_(me) : { ok: false, error: "Commish only" });        // 🗓️ the write league's schedule (mod_sched)
      case "schedsave": return json(desk ? schedSave_(me, b) : { ok: false, error: "Commish only" }); // 🗓️ save a week → ESPN, read back (mod_sched)
      case "plansave": return json(desk ? planSave_(me, b) : { ok: false, error: "Commish only" });   // 📅 keep a generated season (mod_sched)
      case "planok":   return json(desk ? planOk_(me, b) : { ok: false, error: "Commish only" });     // ✅ Joe approves it
      case "planwrite": return json(desk ? planWrite_(me, b) : { ok: false, error: "Commish only" }); // 🏈 every week → ESPN, read back
      case "testleague": return json(isRole_(me, "ops") ? testDesk_() : { ok: false, error: "Ops only" });
      case "mirror":   return json(isRole_(me, "ops") ? mirror_(me, b) : { ok: false, error: "Ops only" });
      case "espnlog":  return json(desk ? espnLog_(b) : { ok: false, error: "Commish only" });          // 📜 every ESPN write (Joe too, 12/5)
      case "espnhub":  return json(desk ? espnHub_(me) : { ok: false, error: "Commish only" });          // 🏈 ESPN controls (mod_fix)
      case "fix":      return json(desk ? fix_(me, b) : { ok: false, error: "Commish only" });             // 🛠️ a team's lineup for a week (mod_fix)
      case "fixfind":  return json(desk ? fixFind_(me, b) : { ok: false, error: "Commish only" });         // 🛠️ free-agent search
      case "fixdo":    return json(desk ? fixDo_(me, b) : { ok: false, error: "Commish only" });           // 🛠️ lineup / add / drop / trade → ESPN, read back
      case "espnwrites": return json(isRole_(me, "ops") ? espnSwitch_(me, b) : { ok: false, error: "Ops only" });
      case "testtrade": return json(isRole_(me, "ops") ? testTrade_(me, b) : { ok: false, error: "Ops only" }); // 🎲 (mod_trades)
      case "wipetrades": return json(isRole_(me, "ops") ? wipeTrades_(me) : { ok: false, error: "Ops only" });
      case "opsx":     return json(isRole_(me, "ops") ? opsx_(me, b) : { ok: false, error: "Ops only" });
      case "oprobot":  return json(isRole_(me, "ops") ? oprobot_(me, b) : { ok: false, error: "Ops only" }); // 🔎 one robot's page (mod_ops)
      case "track":    return json(track_(me, b)); // 👀 what owners open + tap (mod_usage)
      case "usage":    return json(isRole_(me, "ops") ? usage_(me, b) : { ok: false, error: "Ops only" });
      case "announce": return json(desk ? announce_(me, b) : { ok: false, error: "Commish only" }); // 📣 (mod_board)
      case "announceoff": return json(desk ? announceOff_(me, b) : { ok: false, error: "Commish only" });
      case "nudge":    return json(isRole_(me, "ops") ? nudge_(me, b) : { ok: false, error: "Ops only" }); // 📨 desk nudge email (mod_nudge)
      case "signdesk": return json(desk ? signDesk_() : { ok: false, error: "Commish only" }); // 🔐 team claims, linked emails, invites (mod_signin)
      case "signact":  return json(desk ? signAct_(me, b) : { ok: false, error: "Commish only" });
      case "reqdone":  return json(isRole_(me, "ops") ? reqDone_(me, b) : { ok: false, error: "Ops only" }); // 🔑 dismiss a passphrase request
      default:         return json({ ok: false, error: "unknown action" });
    }
  } catch (err) { return json({ ok: false, error: String(err && err.message || err) }); }
  finally { genCommit_(); if (lock) lock.releaseLock(); runLater_(); }
}

function json(o) { if (BOT_T0_ && o && typeof o === "object") { o._ms = Date.now() - BOT_T0_; o._rc = [RC_.h, RC_.m, RC_.ms]; o._lw = LW_; } return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ---------------------------------------------------------------- Sheet helpers
var HEADS = {
  Owners:   ["owner", "name", "team", "role", "pin_hash", "salt", "issued_ts", "issued_by", "last_seen", "handle", "email", "phone", "notify", "logins", "invite", "tokv"], // logins/invite/tokv: 🔐 mod_signin
  Answers:  ["ts", "who", "qid", "question", "choice", "note", "source"],
  Feedback: ["ts", "who", "kind", "mood", "note", "where"],
  Log:      ["ts", "kind", "detail"],
  Chat:     ["msg_id", "ts", "room", "owner", "text", "deleted", "ref"],
  Offers:   ["offer_id", "ts", "from", "to", "give", "get", "note", "status", "updated_ts", "reason", "by", "mode", "espn", "counter_of", "espn_note", "review_ends", "drops", "challenge_ts"],
  Picks:    ["pid", "season", "round", "original", "owner", "updated_ts", "via"],
  Drafts:   ["draft_id", "ts", "kind", "season", "mode", "status", "order", "note", "by", "updated_ts"],
  DraftPicks: ["draft_id", "n", "owner", "choice", "ts", "by", "note"],
  Reactions: ["ts", "key", "owner", "emoji"],
  EspnLog:  ["ts", "by", "kind", "ref", "items", "code", "msg"],
  DraftEspn: ["draft_id", "n", "owner", "player", "pid", "team_id", "status", "msg", "ts", "by"],
  Votes:     ["ts", "ref", "owner", "choice"],
  Block:     ["owner", "player", "pos", "tm", "note", "on", "ts", "updated_ts"],
  Ballots:   ["ts", "ref", "owner", "choice"],
  Questions: ["qid", "ts", "by", "q", "why", "choices", "status", "ord", "asked_ts", "note", "updated_ts"],
  HomeCards: ["owner", "kind", "w", "id", "at", "html", "ts"],
  Matters:   ["mid", "ts", "by", "kind", "title", "detail", "status", "opens", "closes", "opened_by", "updated_ts", "result", "note"],
  Board:     ["bid", "ts", "by", "title", "body", "until", "status", "updated_ts"],
  Requests:  ["rid", "ts", "owner", "note", "status", "done_ts", "done_by"],
  Schedule:  ["sid", "ts", "by", "league", "week", "before", "after", "espn", "msg", "note"],
  Claims:    ["claim_id", "ts", "owner", "email", "how", "status", "decided_ts", "decided_by", "key_hash"], // 🔐 team claims (mod_signin)
  SchedPlans: ["pid", "ts", "by", "season", "status", "fmt", "divs", "weeks", "note", "approved_by", "approved_ts", "written_by", "written_ts", "espn", "updated_ts"]
};
// ⚡ Per-request memo (one backend run = one request): a tab is opened and read once, not once per helper (auth_, rules_, desk_ …
// each re-read Owners/Answers). Any write through append_/setRow_/dirty_ drops the tab's memo, so reads after a write are fresh.
var SH_ = {}, ROWS_ = {};
function dirty_(name) { delete ROWS_[name]; DIRTY_[name] = 1; rcBump_(name); }
// ⚡ Shared row cache (Mike 11/29 draft-night rehearsal: a board read spent ~2 s just opening Sheet tabs, 12 phones at once). The hot tabs'
// rows live in CacheService under a per-tab generation: every write (dirty_) bumps it right away and again at the end of the request after
// SpreadsheetApp.flush() (genCommit_, called by doPost/doGet/tick/menuCheck), so no phone reads rows older than the last finished write.
// A tab this request already wrote reads the Sheet itself. Rows expire after RC_TTL s, so a hand edit in the Sheet shows within 2 min.
// Dates survive the round trip ({$d: ms}). Too big (> RC_MAXCH chunks) = no cache for that tab, just the Sheet as before.
var RC_TABS = { Owners: 1, Answers: 1, Chat: 1, Offers: 1, Picks: 1, Drafts: 1, DraftPicks: 1, Reactions: 1, Votes: 1, Block: 1, Ballots: 1, Questions: 1, HomeCards: 1, Matters: 1 };
var RC_TTL = 120, RC_CH = 30000, RC_MAXCH = 12, GEN_ = null, DIRTY_ = {}, RC_ = { h: 0, m: 0, ms: 0 };
function rcReset_() { GEN_ = null; DIRTY_ = {}; RC_ = { h: 0, m: 0, ms: 0 }; }
function rcBump_(name) { if (!RC_TABS[name]) return; var g = Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
  try { CacheService.getScriptCache().put("g:" + name, g, 21600); if (GEN_) GEN_[name] = g; } catch (e) {} }
function genCommit_() { var t = Object.keys(DIRTY_); if (!t.length) return; try { SpreadsheetApp.flush(); } catch (e) {} t.forEach(rcBump_); DIRTY_ = {}; }
function rcEnc_(v) { return v.map(function (r) { return r.map(function (x) { return Object.prototype.toString.call(x) === "[object Date]" ? { $d: x.getTime() } : x; }); }); }
function rcDec_(v) { return v.map(function (r) { return r.map(function (x) { return x && typeof x === "object" && x.$d != null ? new Date(x.$d) : x; }); }); }
function rcRead_(name) {
  var c = null, g = null, base = "";
  if (RC_TABS[name] && !DIRTY_[name]) try {
    c = CacheService.getScriptCache();
    if (!GEN_) { var ks = Object.keys(RC_TABS), got = c.getAll(ks.map(function (k) { return "g:" + k; })) || {}; GEN_ = {}; ks.forEach(function (k) { if (got["g:" + k]) GEN_[k] = got["g:" + k]; }); }
    g = GEN_[name]; if (!g) { rcBump_(name); g = GEN_[name]; }
    base = "r:" + name + ":" + g;
    var want = [base + ":n"]; for (var i = 0; i < 4; i++) want.push(base + ":" + i);
    var hit = c.getAll(want) || {}, n = Number(hit[base + ":n"] || 0);
    if (n > 0) { var more = []; for (var j = 4; j < n; j++) more.push(base + ":" + j); if (more.length) { var h2 = c.getAll(more) || {}; Object.keys(h2).forEach(function (k) { hit[k] = h2[k]; }); }
      var parts = []; for (var q = 0; q < n; q++) { if (hit[base + ":" + q] == null) { parts = null; break; } parts.push(hit[base + ":" + q]); }
      if (parts) { RC_.h++; return rcDec_(JSON.parse(parts.join(""))); } }
  } catch (e) { c = null; }
  var t0 = Date.now(), v = sheet_(name).getDataRange().getValues(); RC_.m++; RC_.ms += Date.now() - t0;
  if (c && g) try { var s = JSON.stringify(rcEnc_(v)), m = Math.ceil(s.length / RC_CH) || 1;
    if (m <= RC_MAXCH) { var put = {}; for (var x = 0; x < m; x++) put[base + ":" + x] = s.slice(x * RC_CH, (x + 1) * RC_CH); put[base + ":n"] = String(m); c.putAll(put, RC_TTL); } } catch (e) {}
  return v;
}
function sheet_(name) {
  if (SH_[name]) return SH_[name];
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name); sh.appendRow(HEADS[name]); sh.setFrozenRows(1);
    var blank = ss.getSheetByName("Sheet1"); if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  }
  var h = HEADS[name], have = sh.getLastColumn ? sh.getLastColumn() : h.length;
  if (have && have < h.length) sh.getRange(1, have + 1, 1, h.length - have).setValues([h.slice(have)]); // new columns get their header
  return (SH_[name] = sh);
}
function rows_(name) {
  if (!ROWS_[name]) ROWS_[name] = rcRead_(name);
  var v = ROWS_[name].slice(), h = v.shift();
  return v.map(function (r) { var o = {}; h.forEach(function (k, i) { o[k] = r[i]; }); return o; });
}
// ⚡ A write keeps this request's memo of the tab (no Sheet re-read for the rest of the request; 11/29 rehearsal: a pick re-read the
// tabs it had just written, ~0.5 s each, while holding the lock). The memo gets the values as written (safe_ applied).
function memoSet_(name, i, row) { var m = ROWS_[name]; DIRTY_[name] = 1; rcBump_(name); if (!m) return;
  row = row.map(function (v) { return v == null ? "" : typeof v === "string" ? safe_(v) : v; });
  if (i == null) m.push(row); else if (m[i + 1]) { var r = m[i + 1].slice(); row.forEach(function (v, k) { r[k] = v; }); m[i + 1] = r; } else delete ROWS_[name]; }
function setRow_(name, idx, obj) { // idx = 0-based data row (row idx+2 in the Sheet)
  var sh = sheet_(name), h = HEADS[name]; memoSet_(name, idx, h.map(function (k) { return obj[k]; }));
  sh.getRange(idx + 2, 1, 1, h.length).setValues([h.map(function (k) { var v = obj[k]; return typeof v === "string" ? safe_(v) : (v == null ? "" : v); })]);
}
function safe_(s) { s = String(s == null ? "" : s); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function clip_(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b-\u001f]/g, "").slice(0, n); }
function append_(name, row) { memoSet_(name, null, row); sheet_(name).appendRow(row.map(function (v) { return typeof v === "string" ? safe_(v) : v; })); }
// 🚦 Who holds the script lock (Mike 12/1: "getting a ton" of "server is busy"). Every holder stamps itself in the cache; a write that
// gives up after 20 s logs what it waited behind (Log kind "busy", at most one a minute), so the Ops desk Log names the culprit.
function lockMark_(what, who) { try { CacheService.getScriptCache().put("lockh", JSON.stringify({ what: what, who: who || "", at: Date.now() }), 600); } catch (e) {} }
function busyLog_(action, who, waited) {
  try { var c = CacheService.getScriptCache(); if (c.get("busylog")) return; c.put("busylog", "1", 60);
    var h = JSON.parse(c.get("lockh") || "null");
    append_("Log", [new Date(), "busy", clip_(who + " " + action + " gave up after " + Math.round(waited / 1000) + " s · lock held by " + (h ? h.what + (h.who ? " (" + h.who + ")" : "") + " for " + Math.round((Date.now() - h.at) / 1000) + " s" : "unknown"), 500)]);
  } catch (e) {}
}
function log_(kind, detail) { try { later_("Log", [new Date(), kind, clip_(detail, 500)]); } catch (e) {} }
// ⚡ Appends nothing in this request reads back (Log lines, HQ chat posts) wait until the write lock is released (doPost → runLater_),
// so the next owner's pick isn't queued behind them. appendRow is safe without the lock. Outside a locked write: written right away.
var LATER_ = null;
function later_(name, row) { if (LATER_) LATER_.push([name, row]); else append_(name, row); }
function runLater_() { var L = LATER_; LATER_ = null; if (!L || !L.length) return; L.forEach(function (x) { try { append_(x[0], x[1]); } catch (e) {} }); genCommit_(); }
function rate_(who) {
  var c = CacheService.getScriptCache(), k = "rate:" + who + ":" + Math.floor(Date.now() / 3.6e6), n = Number(c.get(k) || 0);
  if (n >= 150) return false; c.put(k, String(n + 1), 3700); return true;
}
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, v); }
function opsEmails_() {
  var list = [Session.getEffectiveUser().getEmail()], extra = prop_("OPS_EMAIL");
  if (extra) list = list.concat(String(extra).split(/[,\s]+/));
  return list.filter(function (x, i, a) { return x && a.indexOf(x) === i; }).join(",");
}
function mail_(subject, body) {
  try { if (MailApp.getRemainingDailyQuota() > 5) MailApp.sendEmail(opsEmails_(), subject, body); } catch (e) { log_("mail_error", String(e)); }
}

// ---------------------------------------------------------------- Owners, passphrases, device tokens
function hex_(bytes) { return bytes.map(function (b) { return ("0" + ((b + 256) % 256).toString(16)).slice(-2); }).join(""); }
function hmac_(text, key) { return hex_(Utilities.computeHmacSha256Signature(text, key)); }
function pepper_() { // secret in Script properties, made on first use. NEVER rotate casually: it invalidates every passphrase and phone.
  var k = prop_("PIN_PEPPER"); if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); setProp_("PIN_PEPPER", k); } return k;
}
function normPin_(pin) { return String(pin || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
function hash_(salt, pin) { return "h2:" + hmac_(salt + ":" + normPin_(pin), pepper_()); }
// tokv (🔐 mod_signin Unlink) signs a team's phones out without touching its passphrase; empty = the same token as before.
function token_(o) { return o.owner + "." + hmac_("tok:" + o.salt + (o.tokv ? ":" + o.tokv : "") + ":" + o.owner, pepper_()).slice(0, 40); }
function newPhrase_() {
  var a = WORDS_A[Math.floor(Math.random() * WORDS_A.length)], b = WORDS_B[Math.floor(Math.random() * WORDS_B.length)];
  return a + "-" + b + "-" + (100 + Math.floor(Math.random() * 900));
}
function owners_() { return rows_("Owners"); }
function seedOwners_() {
  var have = {}; owners_().forEach(function (o) { have[o.owner] = 1; }); var added = 0;
  OWNER_SEED.forEach(function (r) { if (!have[r[0]]) { append_("Owners", [r[0], r[1], r[2], r[3], "", "", "", "", ""]); added++; } });
  return added;
}
function isRole_(o, r) { return String(o.role || "").split(/[,\s]+/).indexOf(r) >= 0; }
function isBackup_(o) { return isRole_(o, "ops"); } // Mike: commish powers only as backup on Joe's desk
// What's on this commish's plate (the number on his 📥 Desk button, with his open questions): trades under a veto vote he could rule on,
// trades left to do on ESPN by hand, and owners' 💡 rule ideas waiting on him. Routine trades in review don't count: they go through by themselves.
function reviewCount_(me) {
  if (!isRole_(me, "commish") || isRole_(me, "ops")) return 0;
  var n = offers_().filter(function (r) { return (r.status === "ACCEPTED" && r.challenge_ts && !deskLock_(me, r)) || (r.status === "APPROVED" && r.espn === "todo"); }).length;
  return n + rows_("Matters").filter(function (m) { return m.status === "idea"; }).length;
}
// 📥 Joe's Desk number as Joe sees it (Mike 11/28: "Joe's view should show a 4 on the desk icon"): his unanswered open questions
// (answered = his latest answer newer than when it was asked) + his reviewCount_. For the ops account's "Joe's view".
function joeDesk_() {
  var id = (commishIds_() || [])[0], o = owners_().filter(function (x) { return x.owner === id; })[0]; if (!o) return null;
  var mine = myAnswers_(id), q = openQs_().filter(function (x) { var a = mine[x.qid]; return !(a && (!x.asked || !a.ts || new Date(a.ts) >= new Date(x.asked))); }).length;
  var rv = reviewCount_(o); return { owner: id, name: o.name, q: q, review: rv, n: q + rv };
}
// Why `me` can't approve/negate this trade right now ("" = can act).
function deskLock_(me, r) {
  if (!(isRole_(me, "commish") || isRole_(me, "ops"))) return "Commish only";
  var byId = {}; owners_().forEach(function (o) { byId[o.owner] = o; });
  var desk = function (id) { var o = byId[id]; return o && (isRole_(o, "commish") || isRole_(o, "ops")); };
  var mine = r.from === me.owner || r.to === me.owner;
  if (mine && !(desk(r.from) && desk(r.to))) return "You're in this trade: the other commish approves it.";
  if (!isBackup_(me) || mine) return "";
  if (typeof draftDay_ === "function" && r.giveO && draftDay_(r)) return ""; // draft-day pick trade: whichever commish is in the room stamps it
  if (isRole_(me, "ops") && /^🧪 Test trade made on the Ops desk/.test(String(r.note || ""))) return ""; // 🎲 ops' own test trades: no wait
  var primaryIn = [r.from, r.to].some(function (id) { var o = byId[id]; return o && isRole_(o, "commish") && !isBackup_(o); });
  if (primaryIn) return "";
  var h = (Date.now() - new Date(r.updated_ts || r.ts).getTime()) / 36e5;
  return h >= BACKUP_WAIT_H ? "" : "Joe's call. You can step in as backup after " + BACKUP_WAIT_H + " h (" + Math.ceil(BACKUP_WAIT_H - h) + " h to go).";
}
function pub_(o) { return { owner: o.owner, name: o.name, team: o.team, role: String(o.role || "owner") }; }
// 🔐 Passphrases retired 12/16 (Mike: "remove the passphrase and go to google and email code approach"). Owners sign in with Google or an
// emailed code, and a phone counts as signed in only while its team has a linked email, so passphrase-only phones (Joe's) are signed out.
// Undo without a deploy: Script property PASS_ON = 1 brings passphrase sign-in, requests and the desk's issue button back.
var PASS_RETIRED_MSG = "Passphrases are retired. Sign in with Google or an emailed code.";
function passOn_() { return prop_("PASS_ON") === "1"; }
function linked_(o) { return !!String((o && o.logins) || "").trim(); }
function auth_(token) {
  var t = String(token || ""), id = t.split(".")[0]; if (!id || t.indexOf(".") < 0) return null;
  var pass = passOn_();
  var o = owners_().filter(function (x) { return x.owner === id && x.salt && (linked_(x) || (pass && x.pin_hash)); })[0];
  return o && token_(o) === t ? o : null;
}
function login_(pin) {
  var c = CacheService.getScriptCache(), fk = "fails:" + Math.floor(Date.now() / 3.6e6), fails = Number(c.get(fk) || 0);
  if (fails >= MAX_FAILS_PER_HOUR) return { ok: false, error: "Sign-in is paused for a bit (too many wrong passphrases). Try again within the hour." };
  if (normPin_(pin).length < 6) return { ok: false, error: "Type your passphrase, like GRONK-PISTOL-427." };
  var list = owners_(), hit = -1;
  list.forEach(function (o, i) { if (hit < 0 && o.pin_hash && o.salt && hash_(o.salt, pin) === o.pin_hash) hit = i; });
  if (hit < 0) {
    c.put(fk, String(fails + 1), 3700);
    if (fails + 1 === MAX_FAILS_PER_HOUR) mail_("SPL HQ · sign-in paused", "30 wrong passphrases this hour; sign-in is paused until the hour turns. Signed-in phones keep working.");
    return { ok: false, error: "That passphrase didn't match. Check it and try again." };
  }
  var o = list[hit]; o.last_seen = new Date(); setRow_("Owners", hit, o);
  log_("login", o.owner);
  return { ok: true, token: token_(o), me: pub_(o), myAnswers: myAnswers_(o.owner) };
}
function issue_(by, ownerId) {
  var list = owners_(), idx = -1; list.forEach(function (o, i) { if (o.owner === ownerId) idx = i; });
  if (idx < 0) return { ok: false, error: "Unknown owner" };
  var o = list[idx], phrase = newPhrase_();
  o.salt = Utilities.getUuid(); o.pin_hash = hash_(o.salt, phrase); o.issued_ts = new Date(); o.issued_by = by.owner;
  setRow_("Owners", idx, o);
  log_("issue", by.owner + " → " + o.owner); try { passReqClose_(o.owner, by.owner); } catch (e) {} // 🔑 closes his open requests (mod_board)
  return { ok: true, owner: o.owner, name: o.name, phrase: phrase };
}

// ---------------------------------------------------------------- Questions for the commish + feedback
function saveAnswers_(me, b) {
  var who = me.owner;
  var items = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
  items = items.filter(function (it) { return it && /^[a-z0-9_]{1,30}$/.test(String(it.qid || "")) && (String(it.choice || "").trim() || String(it.note || "").trim()); });
  if (!items.length) return { ok: false, error: "Nothing to save yet: pick an answer or write a note." };
  var now = new Date(), lines = [];
  items.forEach(function (it) {
    var q = clip_(it.question, 300), c = clip_(it.choice, 200), n = clip_(it.note, 2000);
    append_("Answers", [now, who, String(it.qid), q, c, n, "app"]);
    lines.push("• " + q + "\n  → " + (c || "—") + (n ? "\n  “" + n + "”" : ""));
  });
  log_("answers", who + " answered " + items.length);
  mail_("SPL HQ · " + me.name + " answered " + items.length + " question" + (items.length > 1 ? "s" : ""),
    lines.join("\n\n") + "\n\nAll answers: the app's Ops desk, or the Answers tab in the SPL HQ App Sheet.\n" + APP_URL + "#ops");
  return { ok: true, saved: items.length, myAnswers: myAnswers_(who) };
}
function saveFeedback_(me, b) {
  var note = clip_(b.note, 2000), mood = clip_(b.mood, 20), kind = /^(idea|bug|like|question)$/.test(b.kind) ? b.kind : "idea";
  if (!note.trim() && !mood) return { ok: false, error: "Write a note first." };
  append_("Feedback", [new Date(), me.owner, kind, mood, note, clip_(b.where, 60)]);
  mail_("SPL HQ · feedback from " + me.name + (mood ? " (" + mood + ")" : ""), note + "\n\n" + APP_URL + "#ops");
  return { ok: true };
}
function myAnswers_(who) {
  var out = {}; rows_("Answers").forEach(function (r) { if (r.who === who) out[r.qid] = { choice: r.choice, note: r.note, ts: r.ts }; }); return out;
}
function desk_(me) {
  tradeTick_();
  var latest = {}, total = 0;
  rows_("Answers").forEach(function (r) { total++; latest[r.who + ":" + r.qid] = { who: r.who, qid: r.qid, choice: r.choice, note: r.note, ts: r.ts }; });
  var fb = rows_("Feedback").slice(-20).reverse().map(function (r) { return { who: r.who, kind: r.kind, mood: r.mood, note: r.note, ts: r.ts }; });
  var owners = owners_().map(function (o) { return { owner: o.owner, name: o.name, team: o.team, role: String(o.role || "owner"), hasPass: !!o.pin_hash, linked: linked_(o),
    issued: o.issued_ts || null, lastSeen: o.last_seen || null }; });
  var offs = rows_("Offers").map(function (r) { r.giveO = parseJ_(r.give); r.getO = parseJ_(r.get); return pub_offer_(r); });
  return { ok: true, total: total, answers: Object.keys(latest).map(function (k) { return latest[k]; }), feedback: fb, owners: owners, mode: TRADE_MODE,
    review: offers_().filter(function (r) { return r.status === "ACCEPTED"; }).map(function (r) { var o = pub_offer_(r); o.lock = deskLock_(me, r); return o; }),
    backupWaitH: BACKUP_WAIT_H, espn: offs.filter(function (o) { return o.status === "APPROVED" && o.espn === "todo"; }),
    recent: offs.filter(function (o) { return o.status === "APPROVED" || o.status === "NEGATED"; }).reverse().slice(0, 10),
    passOn: passOn_(), requests: isRole_(me, "ops") && passOn_() ? passReqs_() : [] }; // 🔑 passphrase requests (mod_board; none since 12/16)
}

// ---------------------------------------------------------------- Health (uptime monitor keyword: "healthy":true)
function health_(fresh) {
  var c = CacheService.getScriptCache(), hit = fresh ? null : c.get("health"); if (hit) return JSON.parse(hit);
  var out = { ok: true, version: VERSION, season: SEASON, at: new Date().toISOString(), sheet: false, mailLeft: null, espnWrites: false };
  try { var ss = SpreadsheetApp.getActive(); out.sheet = !!ss; out.sheetName = ss.getName(); out.tabs = ss.getSheets().map(function (s) { return s.getName(); }); } catch (e) { out.sheetError = String(e); }
  try { out.mailLeft = MailApp.getRemainingDailyQuota(); } catch (e) {}
  try { out.espnWrites = writesOn_(); } catch (e) {}
  out.espnRead = espnCheck_(READ_LEAGUE);
  out.espnTest = espnCheck_(WRITE_LEAGUE);
  out.opsEmail = !!prop_("OPS_EMAIL");
  try { var os = owners_(); out.owners = os.length; out.signedUp = os.filter(function (o) { return linked_(o) || (passOn_() && o.pin_hash); }).length; } catch (e) {}
  out.healthy = out.sheet && out.espnRead.ok;
  try { c.put("health", JSON.stringify(out), 300); } catch (e) {}
  return out;
}
function menuCheck() {
  SH_ = {}; ROWS_ = {}; rcReset_();
  var added = seedOwners_(), boot = "";
  var mike = owners_().filter(function (o) { return o.owner === "murello"; })[0];
  // Until Mike has signed in once, every setup check makes him a fresh passphrase (the alert is easy to close by accident).
  if (mike && !passOn_() && !linked_(mike)) boot = "\n\n🔐 Sign in at " + APP_URL + " with Google or an emailed code, using the email on Mike's Owners row.";
  else if (mike && passOn_() && (!mike.pin_hash || !mike.last_seen)) { var r = issue_({ owner: "setup" }, "murello"); boot = "\n\n🔑 Mike's passphrase (write it down now):\n" + r.phrase + "\n\nSign in at " + APP_URL + "\nMissed it? Run this check again: it makes a new one until you've signed in."; }
  var h = health_(true);
  var line = function (x) { return x.ok ? "✅ " + x.name + " (" + x.teams + " teams)" : "❌ " + x.error; };
  SpreadsheetApp.getUi().alert("SPL HQ logic v" + VERSION +
    "\n\nSheet: " + (h.sheet ? "✅ " + h.sheetName : "❌") + (added ? " · added " + added + " owners" : "") +
    "\nESPN · SPL " + READ_LEAGUE + " (read): " + line(h.espnRead) +
    "\nESPN · test " + WRITE_LEAGUE + ": " + line(h.espnTest) +
    "\nEmails left today: " + h.mailLeft + boot);
}
function tick() { // hourly Apps Script trigger (runbook §4b): watchdog, backup, checks, alerts (mod_ops) + Signing Day clock (mod_keepers) + usage + trade review + votes; one journal line per run (Ops desk)
  SH_ = {}; ROWS_ = {}; rcReset_(); var o = null, x = {};
  try { o = ops_tick_("trigger"); } catch (e) { o = { error: String(e) }; log_("tick_error", String(e)); }
  try { keepAnnounce_(); keepFinalize_(""); } catch (e) { x.k = "err"; log_("kfinal_error", String(e)); }
  try { var u = usageTick_() || {}; if (u.trimmed) x.ut = u.trimmed; if (u.digest) x.ud = u.digest; } catch (e) { x.u = "err"; log_("usage_error", String(e)); }
  try { x.t = tradeTick_(); x.v = votesTick_(); } catch (e) { x.t = "err"; log_("review_error", String(e)); }
  try { var nd = nudgeTick_(); if (nd) x.nd = nd; } catch (e) { log_("nudge_error", String(e)); }
  try { tickJournal_("trigger", o, x); } catch (e) {}
  genCommit_();
}

// ---------------------------------------------------------------- parts: the rest of the backend, in this same scope
// logic.js is the CORE (config, routing, Sheet helpers, sign-in, questions, health). The other parts live next to it as
// backend/mod_*.js and are evaluated HERE, inside this function scope, so every function stays callable by plain name across
// files. Why: Apps Script caches a file only under ~95 KB and logic.js had reached 83 KB (MAFFL hit the same wall at 91 KB;
// this is its pattern, WS6). Each part is cached 30 min under VERSION (bump VERSION when you change any part; all parts in one cache call, misses fetched in parallel) with a 6-hour
// last-good copy; a part that won't compile is skipped for its last good copy and ops is emailed (once an hour).
var REPO = "spl-hq/spl-hq.github.io";
var PARTS = ["mod_espn", "mod_social", "mod_trades", "mod_drafts", "mod_spldraft", "mod_ops", "mod_keepers", "mod_usage", "mod_votes", "mod_qa", "mod_home", "mod_rehearse", "mod_board", "mod_sched", "mod_nudge", "mod_fix", "mod_signin", "mod_records"];
function compiles_(src) { try { new Function(src); return true; } catch (e) { return false; } }
function badPush_(name, r) {
  if (!r || r.getResponseCode() !== 200) return; var c = CacheService.getScriptCache(); if (c.get("badpush_" + name)) return; c.put("badpush_" + name, "1", 3600);
  mail_("SPL HQ: backend/" + name + ".js on main doesn't compile", "The backend is running the last good copy of " + name + ".js (kept 6 hours). Revert or fix the last push to backend/" + name + ".js.");
}
function parts_() { // one cache call for all parts; misses fetched in parallel (was 12 calls in a row on every request, 12 fetches in a row on a miss)
  var c = CacheService.getScriptCache(), keys = PARTS.map(function (p) { return "part_" + p + "@" + VERSION; }), got = c.getAll ? (c.getAll(keys) || {}) : {}, miss = [];
  PARTS.forEach(function (p, i) { if (got[keys[i]] == null && !c.getAll) got[keys[i]] = c.get(keys[i]); if (got[keys[i]] == null) miss.push(i); });
  if (miss.length) {
    var res = []; try { res = UrlFetchApp.fetchAll(miss.map(function (i) { return { url: "https://raw.githubusercontent.com/" + REPO + "/main/backend/" + PARTS[i] + ".js?t=" + Date.now(), muteHttpExceptions: true }; })); }
    catch (e) { res = miss.map(function (i) { try { return UrlFetchApp.fetch("https://raw.githubusercontent.com/" + REPO + "/main/backend/" + PARTS[i] + ".js?t=" + Date.now(), { muteHttpExceptions: true }); } catch (x) { return null; } }); }
    miss.forEach(function (i, j) { var p = PARTS[i], r = res[j], src = null;
      if (r && r.getResponseCode() === 200 && compiles_(r.getContentText())) { src = r.getContentText(); if (src.length < 95000) { c.put(keys[i], src, 1800); c.put("part_last_" + p, src, 21600); } }
      else { src = c.get("part_last_" + p); if (!src) throw new Error("Couldn't load " + p + ".js (" + (r ? r.getResponseCode() : "network") + ")"); badPush_(p, r); }
      got[keys[i]] = src; });
  }
  var out = keys.map(function (k) { return got[k]; });
  return out.join("\n;\n");
}
eval(parts_()); // direct eval at the top level of this scope: the parts' functions and vars join it

// ---------------------------------------------------------------- exports for the loader
M.VERSION = VERSION; M.doGet = doGet; M.doPost = doPost; M.menuCheck = menuCheck; M.tick = tick;
