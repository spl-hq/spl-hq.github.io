// Release notes for the release robot (.github/workflows/release.yml), from the newest RELEASES entry in index.html.
// node tools/release_notes.js            → markdown notes
// node tools/release_notes.js --version  → just the app version
"use strict";
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const R = new Function("return " + /var RELEASES = (\[[\s\S]*?\n\]);/.exec(html)[1])(), r = R[0];
const be = (/var VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(root, "backend", "logic.js"), "utf8")) || [])[1];
if (process.argv.includes("--version")) { console.log(r.v); process.exit(0); }
const who = { all: "everyone", desk: "commish desk", ops: "ops" };
console.log("**SPL HQ v" + r.v + "** · " + r.d + " · backend v" + be + "\n");
console.log(r.items.length ? r.items.map(i => "- **" + i.t + "** (" + who[i.who] + "): " + i.s).join("\n") : "- Fixes and polish.");
console.log("\nOwners see this under 🆕 What's new in the app. Engineering log: docs/STATUS.md → Recently shipped.");
