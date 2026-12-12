// RECOG experiment: CardSight vs Claude on the same frames, rematched through TODAY's autoMatch and catalog (2026-12-12).
// recog-score-log.js scores the picks made live; this re-runs both logged readings (CardSight's with its set taken from
// releaseName when setName says "Checklist") so a matcher fix counts for both. No picture match (that ran live only).
// Usage: node scripts/recog-rematch.js <cardcomp-data dir> [since YYYY-MM-DD]
const fs = require("fs"), path = require("path"), http = require("http");
let chromium; try { ({ chromium } = require("playwright")); } catch (_) { ({ chromium } = require("/opt/node22/lib/node_modules/playwright")); }
const ROOT = path.resolve(__dirname, ".."), dir = process.argv[2], since = process.argv[3] || "";
if (!dir) { console.log("usage: node scripts/recog-rematch.js <cardcomp-data dir> [since YYYY-MM-DD]"); process.exit(1); }
const rows = fs.readdirSync(dir).filter((f) => /^log-\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(4, 14) >= since).sort()
  .flatMap((f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).map((r) => Object.assign(r, { day: f.slice(4, 14) })); } catch (_) { return []; } });
const rd = (x) => { const d = x && x.read; return d && d.name ? { card_visible: true, name: d.name, number: d.number || "", total: d.total || "", rarity: d.rarity || "", finish: d.finish || "", stamp: d.stamp || "",
  set: d.set || "", language: d.lang || "en", confidence: d.conf || 0 } : null; };
const pairs = [];
for (const r of rows) {
  const g = r.recog, c = r.card; if (!g || !g.alt || !c || !c.id || c.multi) continue;
  const cl = [g, g.alt].find((x) => (x.src || "claude") === "claude"), cs = [g, g.alt].find((x) => x.src === "cardsight"); if (!cl || !cs) continue;
  const top = ((cs.cs || {}).top || [])[0] || {}, csr = rd(cs);
  if (csr && /^checklist$/i.test(csr.set)) csr.set = top.rel || "";
  pairs.push({ truth: c.id, day: r.day, cl: rd(cl), cs: csr, short: cl.short || 0, model: "claude-" + (cl.model || "sonnet-5-5"), clms: cl.ms || 0, csms: cs.ms || 0 });
}
const srv = http.createServer((req, res) => { const u = decodeURIComponent(req.url.split("?")[0]), p = path.join(ROOT, u.replace(/^\/+/, "") || "index.html");
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": p.endsWith(".json") ? "application/json" : p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }); fs.createReadStream(p).pipe(res); });
srv.listen(0, "127.0.0.1", async () => {
  const b = await chromium.launch(), page = await b.newPage();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await page.goto("http://127.0.0.1:" + srv.address().port + "/index.html");
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  const res = await page.evaluate((pairs) => pairs.map((p) => { const one = (r, o) => { if (!r) return null; const m = autoMatch(r, o); return { st: m.strength, sug: m.suggestion || "", top: m.cards.slice(0, 12).map((c) => c.id) }; };
    return { cl: one(p.cl, { short: p.short, model: p.model }), cs: one(p.cs, { model: "cardsight" }) }; }), pairs);
  await b.close(); srv.close();
  const v = (m, t) => !m ? "no answer" : m.sug === t ? "right" : m.sug ? "wrong" : m.top.includes(t) ? "listed" : "missed";
  const med = (a) => { a = a.filter(Boolean).sort((x, y) => x - y); return a.length ? (a[a.length >> 1] / 1000).toFixed(1) + " s" : "-"; };
  console.log(`${pairs.length} lots read by both, rematched with today's matcher`);
  for (const k of ["cl", "cs"]) {
    const n = {}; let st = 0, sw = 0, agree = 0;
    pairs.forEach((p, i) => { const m = res[i][k], x = v(m, p.truth); n[x] = (n[x] || 0) + 1; if (m && m.st === "strong") { st++; if (m.sug !== p.truth) sw++; } });
    console.log(`  ${k === "cl" ? "Claude   " : "CardSight"} right ${n.right || 0} · listed ${n.listed || 0} · wrong ${n.wrong || 0} · missed ${n.missed || 0} · no answer ${n["no answer"] || 0} · sure ${st}, wrong ${sw} · median ${med(pairs.map((p) => k === "cl" ? p.clms : p.csms))}`);
  }
  // CardSight first, sure only when Claude agrees (2026-12-12): how the shown picks would have looked
  let agreeR = 0, agreeN = 0, dis = 0, disClRight = 0;
  pairs.forEach((p, i) => { const a = res[i].cs, c = res[i].cl; if (!a || !a.sug || !c) return;
    if (c.sug === a.sug) { agreeN++; if (a.sug === p.truth) agreeR++; } else if (c.sug) { dis++; if (c.sug === p.truth) disClRight++; } });
  console.log(`  both pick the same card ${agreeN} (right ${agreeR}) · Claude picks another ${dis} (Claude right on ${disClRight})`);
});
