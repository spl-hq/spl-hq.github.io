// Version check (Mike 11/29: "we'll need to get a bit tighter on version control" now that Joe is using it).
// Run: node tests/version_check.js [BASE_SHA]   (CI passes the commit before the push / the PR base)
//  1. index.html: APP_VERSION = RELEASES[0].v; RELEASES newest first, versions only go up, dates are YYYY-MM-DD, item ids unique,
//     every item says who sees it and opens a screen that exists.
//  2. Against BASE: an index.html change must raise APP_VERSION and change sw.js's cache name (or phones keep the old app);
//     a backend logic.js / mod_*.js change must raise VERSION in logic.js (parts are cached under VERSION).
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process"), root = path.join(__dirname, "..");
let fails = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const vnum = v => String(v).split(".").reduce((a, x) => a * 1000 + (+x || 0), 0);
const appV = t => (/var APP_VERSION = "([^"]+)"/.exec(t) || [])[1];
const swV = t => (/var CACHE = "([^"]+)"/.exec(t) || [])[1];
const beV = t => (/var VERSION = "([^"]+)"/.exec(t) || [])[1];
const read = f => fs.readFileSync(path.join(root, f), "utf8");

const html = read("index.html"), av = appV(html);
const m = /var RELEASES = (\[[\s\S]*?\n\]);/.exec(html);
ok(!!av && /^\d+\.\d+\.\d+$/.test(av), "APP_VERSION is x.y.z (" + av + ")");
ok(!!m, "RELEASES list found");
let R = []; try { R = new Function("return " + m[1])(); } catch (e) { ok(false, "RELEASES parses: " + e.message); }
if (R.length) {
  ok(R[0].v === av, "APP_VERSION = RELEASES[0].v (" + R[0].v + ")");
  ok(R.every((r, i) => !i || vnum(r.v) < vnum(R[i - 1].v)), "RELEASES newest first, every version higher than the one below");
  ok(R.every(r => /^\d{4}-\d{2}-\d{2}$/.test(r.d) && Array.isArray(r.items)), "every release has a date (YYYY-MM-DD) and items");
  const ids = [].concat(...R.map(r => r.items.map(i => i.id)));
  ok(ids.length === new Set(ids).size, "release item ids are unique (" + ids.length + ")");
  const screens = new Set((html.match(/SCREENS\.(\w+) = function/g) || []).map(x => x.split(".")[1].split(" ")[0]));
  R.forEach(r => r.items.forEach(i => ok(["all", "desk", "ops"].includes(i.who) && i.t && i.s && screens.has(i.go), "v" + r.v + " · " + i.id + ": who/title/blurb set, opens #" + i.go)));
}

const base = process.argv[2];
if (base && !/^0+$/.test(base)) {
  let changed = [];
  try { changed = cp.execSync("git diff --name-only " + base + " HEAD", { cwd: root }).toString().split("\n").filter(Boolean); }
  catch (e) { console.log("(no diff against " + base + ": " + String(e.message).split("\n")[0] + "; skipping bump checks)"); changed = null; }
  const old = f => { try { return cp.execSync("git show " + base + ":" + f, { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch (e) { return ""; } };
  if (changed) {
    if (changed.includes("index.html")) {
      const ov = appV(old("index.html"));
      ok(!ov || vnum(av) > vnum(ov), "index.html changed → APP_VERSION went up (" + ov + " → " + av + ")");
      ok(swV(read("sw.js")) !== swV(old("sw.js")), "index.html changed → sw.js cache name changed (" + swV(old("sw.js")) + " → " + swV(read("sw.js")) + ")");
    }
    if (changed.some(f => /^backend\/(logic|mod_\w+)\.js$/.test(f))) {
      const ov = beV(old("backend/logic.js")), nv = beV(read("backend/logic.js"));
      ok(!ov || vnum(nv) > vnum(ov), "backend changed → VERSION in logic.js went up (" + ov + " → " + nv + ")");
    }
    console.log("(compared with " + base.slice(0, 7) + ": " + changed.length + " files)");
  }
}
console.log(fails ? "\n" + fails + " FAILED" : "\nall passed"); process.exit(fails ? 1 : 0);
