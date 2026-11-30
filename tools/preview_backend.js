// 🖥️📱 Local preview backend (Mike 11/29): the real backend (logic.js + parts) on the smoke test's mocked Apps Script + ESPN, served on :8766.
// Run: node tools/preview_backend.js & python3 tools/preview_shots.py OUT home,match,team desk,phone  (signs in as Mike; screenshots any screen)
const fs = require("fs"), path = require("path"), http = require("http");
const ROOT = process.argv[2] || path.join(__dirname, ".."); const smoke = fs.readFileSync(path.join(ROOT, "tests/backend_smoke.js"), "utf8");
const head = smoke.slice(0, smoke.indexOf("// 1 · no cookies")).replace(/__dirname/g, JSON.stringify(path.join(ROOT, "tests")));
const env = new Function("require", head + "\nreturn { makeEnv, espnOk };")(require);
const e = env.makeEnv({ ESPN_S2: "abc", SWID: "XYZ" }, env.espnOk);
e.M.menuCheck(); const phrase = (/\n([A-Z]+-[A-Z]+-\d{3})\n/.exec(e.alerts[0]) || [])[1];
const mike = e.post({ action: "login", pin: phrase });
const joeP = e.post({ action: "issue", token: mike.token, owner: "reilly" }).phrase; const joe = e.post({ action: "login", pin: joeP });
fs.writeFileSync("/tmp/splhq_preview_tokens.json", JSON.stringify({ mike: { token: mike.token, me: mike.me }, joe: { token: joe.token, me: joe.me } }));
http.createServer((req, res) => { let b = ""; req.on("data", c => b += c); req.on("end", () => {
  let out; try { const u = new URL(req.url, "http://x");
    out = req.method === "POST" ? e.post(JSON.parse(b)) : e.get(Object.fromEntries(u.searchParams)); } catch (x) { out = { ok: false, error: String(x) }; }
  res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }); res.end(JSON.stringify(out)); }); })
  .listen(8766, () => console.log("backend on 8766"));
