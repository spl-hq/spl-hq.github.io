// App check: every inline <script> in index.html compiles, plus sw.js and league-data.js. Run: node tests/app_check.js
// Runs in CI (.github/workflows/checks.yml). A syntax error in the inline script = a blank app on every owner's phone.
"use strict";
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
let fails = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g; let m, i = 0;
while ((m = re.exec(html))) { i++; const line = html.slice(0, m.index).split("\n").length;
  try { new Function(m[1]); ok(true, "index.html inline script #" + i + " (line " + line + ")"); }
  catch (e) { ok(false, "index.html inline script #" + i + " (line " + line + "): " + e.message); } }
ok(i > 0, "found inline scripts (" + i + ")");
// 🧪 the lab copy (lab/index.html, built by tools/make_lab.js) + its sign-in script, and the lab is current with index.html
const lab = fs.readFileSync(path.join(root, "lab", "index.html"), "utf8"); let j = 0; re.lastIndex = 0;
while ((m = re.exec(lab))) { j++; try { new Function(m[1]); } catch (e) { ok(false, "lab/index.html inline script #" + j + ": " + e.message); } }
ok(j === i, "lab/index.html inline scripts compile (" + j + ")");
try { new Function(fs.readFileSync(path.join(root, "signin.js"), "utf8")); ok(true, "signin.js (live + lab sign-in)"); } catch (e) { ok(false, "signin.js: " + e.message); }
try { require("child_process").execFileSync(process.execPath, [path.join(root, "tools", "make_lab.js"), "--check"], { stdio: "pipe" }); ok(true, "lab/index.html is current (tools/make_lab.js --check)"); }
catch (e) { ok(false, "lab/index.html is out of date: run node tools/make_lab.js"); }
["sw.js"].forEach(  // league-data.js + player-history.js live in the private spl-hq-data since 12/16 (checked there by tests/data_check.js)
  f => { try { new Function(fs.readFileSync(path.join(root, f), "utf8")); ok(true, f); } catch (e) { ok(false, f + ": " + e.message); } });
console.log(fails ? "\n" + fails + " FAILED" : "\nall passed"); process.exit(fails ? 1 : 0);
