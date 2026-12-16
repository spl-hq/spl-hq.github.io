// Builds lab/index.html (the 🧪 test copy at spl-hq.github.io/lab/) from index.html. Run: node tools/make_lab.js   (--check: fail if lab is stale)
// The lab is the live app with its own sign-in on the phone (signin.js is shared with live since 12/15; lab/*.js can add test-only parts). It talks to the live
// backend (real data), but keeps its own sign-in on the phone (keys spl_lab_*), so signing in or out here leaves the live app alone.
// Paths point one folder up; no service worker of its own. signin.js?v= must be its content hash (checked below), in index.html and here.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "index.html"), "utf8");
const sub = (s, from, to, n) => { const c = s.split(from).length - 1; if (n != null && c !== n) throw new Error("make_lab: expected " + n + "× " + JSON.stringify(from) + ", found " + c); return s.split(from).join(to); };
const siv = crypto.createHash("sha1").update(fs.readFileSync(path.join(root, "signin.js"))).digest("hex").slice(0, 10);
// index.html loads signin.js?v=<its content hash> (live since 12/15): a stale stamp would keep phones on an old copy, so fail here.
if (src.split("<script src=\"signin.js?v=" + siv + "\"></script>").length !== 2) throw new Error("make_lab: index.html must load signin.js?v=" + siv + " (the hash of signin.js): update the stamp in index.html");
let s = src;
s = sub(s, 'localStorage.getItem("spl_" + k)', 'localStorage.getItem("spl_lab_" + k)', 1);
s = sub(s, 'localStorage.setItem("spl_" + k,', 'localStorage.setItem("spl_lab_" + k,', 1);
s = sub(s, 'k.indexOf("spl_c_") === 0', 'k.indexOf("spl_lab_c_") === 0', 1);
s = sub(s, "<title>SPL HQ</title>", '<title>SPL HQ · Lab</title>\n<meta name="robots" content="noindex">', 1);
s = sub(s, 'href="manifest.json"', 'href="../manifest.json"', 1);
s = s.replace(/(src|href)="icons\//g, '$1="../icons/');
// 🗄️ records after sign-in (12/16): the lab gets league-data.js / player-history.js from the league server (signin.js SI_REC), not the site
s = sub(s, '<script src="league-data.js"></script>', "<!-- 🗄️ lab: league records come from the league server after sign-in (signin.js) -->", 1);
s = sub(s, '<script src="signin.js?v=', '<script src="../signin.js?v=', 1);
s = sub(s, 'sc.src = "player-history.js"', 'sc.src = "../player-history.js"', 1);
s = sub(s, 'new URL("league-data.js", location.href)', 'new URL("../league-data.js", location.href)', 1);
s = sub(s, 'if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});', "// 🧪 lab: no service worker of its own", 1);
if (/(src|href)="(?!\.\.\/|https?:|#|javascript:|sms:|tel:|mailto:|signin\.js)[\w-]+\.(png|js|json|css)/.test(s.replace(/'[^'\n]*'/g, ""))) throw new Error("make_lab: a relative asset path wasn't rewritten");
const out = "<!-- 🧪 SPL HQ LAB: built from index.html by tools/make_lab.js. Don't edit by hand; edit index.html or lab/signin.js and rebuild. -->\n" + s;
const dest = path.join(root, "lab", "index.html");
if (process.argv.includes("--check")) {
  const cur = fs.existsSync(dest) ? fs.readFileSync(dest, "utf8") : "";
  if (cur !== out) { console.log("FAIL lab/index.html is out of date: run node tools/make_lab.js"); process.exit(1); }
  console.log("ok   lab/index.html matches index.html"); process.exit(0);
}
fs.writeFileSync(dest, out); console.log("wrote lab/index.html (" + out.length + " bytes)");
