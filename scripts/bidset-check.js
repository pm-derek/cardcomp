// node scripts/bidset-check.js: the shared bid settings file (extension/bidset.js), with a made-up GitHub
const path = require("path"), B = require(path.join(__dirname, "..", "extension", "bidset.js"));
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? "  ok   " : "  FAIL ") + m); };
const S = (o) => Object.assign({ sellpct: 100, losspct: 1, tgtmargin: 10, tgtprofit: 0, minprofit: 0.25, speed: true, autotier: true, chan: "low", mult: { NM: 1, LP: 0.9, MP: 0.7, HP: 0.5, DMG: 0.3 } }, o || {});
const file = (at, s) => ({ v: 1, at, s: S(s) }), T = (h) => `2026-12-25T${h}:00:00.000Z`;
function hub(start, conflict) {   // one file with a sha; writes need the current sha
  const h = { text: start === undefined ? null : typeof start === "string" ? start : JSON.stringify(start), sha: 1, puts: 0, urls: [] };
  h.fetch = async (url, o) => {
    if (/\/repos\/pm-derek\/cardcomp-data$/.test(url)) return h.blind ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => ({}) };
    h.urls.push((o && o.method || "GET") + " " + url.split("?")[0]);
    if (!o || !o.method) return h.text == null ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => ({ content: Buffer.from(h.text).toString("base64").replace(/(.{60})/g, "$1\n"), sha: "s" + h.sha }) };
    const b = JSON.parse(o.body); h.puts++;
    if (conflict && h.puts === 1) { h.text = JSON.stringify(conflict); h.sha++; return { ok: false, status: 409 }; }
    if (h.text != null && b.sha !== "s" + h.sha) return { ok: false, status: 409 };
    h.text = Buffer.from(b.content, "base64").toString(); h.sha++; return { ok: true, status: 200 };
  };
  return h;
}
(async () => {
  let h = hub(), r = await B.bidsetGet({ token: "t", fetch: h.fetch }); ok(!r.ok && r.none, "no file yet: says so, nothing made up");
  r = await B.bidsetSave(file(T(10), { sellpct: 97 }), { token: "t", fetch: h.fetch }); const g = await B.bidsetGet({ token: "t", fetch: h.fetch });
  ok(r.ok && g.ok && g.set.s.sellpct === 97 && g.set.at === T(10), "a save reads back the same");
  ok(h.urls.every((u) => u.endsWith("/repos/pm-derek/cardcomp-data/contents/bid-settings.json")), "only bid-settings.json in the private repo is touched");
  r = await B.bidsetSave(file(T("09"), { sellpct: 105 }), { token: "t", fetch: h.fetch }); ok(!r.ok && r.newer && JSON.parse(h.text).s.sellpct === 97, "an older change never replaces a newer one");
  const p = h.puts; r = await B.bidsetSave(file(T(10), { sellpct: 97 }), { token: "t", fetch: h.fetch }); ok(r.ok && r.unchanged && h.puts === p, "the same settings are not written twice");
  h = hub(file(T("08")), file(T(12), { sellpct: 90 })); r = await B.bidsetSave(file(T(11), { sellpct: 99 }), { token: "t", fetch: h.fetch }); ok(!r.ok && r.newer && JSON.parse(h.text).s.sellpct === 90, "another screen saved in between with a newer change: that one stays");
  h = hub("not json"); r = await B.bidsetGet({ token: "t", fetch: h.fetch }); ok(r.ok && r.set === null, "an unreadable file gives no settings (the app keeps its own)");
  const wrong = [{ sellpct: 111 }, { sellpct: "100" }, { sellpct: NaN }, { losspct: -1 }, { tgtmargin: 61 }, { minprofit: 51 }, { speed: 1 }, { chan: "all" }, { mult: { NM: 1 } }, { mult: { NM: 2, LP: 1, MP: 1, HP: 1, DMG: 1 } }];
  ok(wrong.every((w) => B.bidsetCheck(file(T(10), w)) === null) && B.bidsetCheck({ v: 2, at: T(10), s: S() }) === null && B.bidsetCheck({ v: 1, at: "x", s: S() }) === null && B.bidsetCheck(null) === null, `${wrong.length + 3} odd files are refused whole`);
  ok(!("evil" in B.bidsetCheck(file(T(10), { evil: 1 })).s), "unknown fields are dropped");
  h = hub(file(T("08"))); r = await B.bidsetSave(file(T(11), { sellpct: 300 }), { token: "t", fetch: h.fetch }); ok(!r.ok && !h.puts, "an out-of-range setting is never written");
  h = hub(); h.blind = true; let err = ""; await B.bidsetGet({ token: "t", fetch: h.fetch }).then((x) => { err = JSON.stringify(x); }, (e) => { err = e.message; }); ok(/cannot read cardcomp-data/.test(err), "a token that cannot see the repo is not taken for \"no file yet\" (" + err + ")");
  ok(B.bidsetCheck(file(new Date(Date.now() + 3 * 864e5).toISOString())) === null, "a file dated days ahead is refused: it would beat every later change");
  r = await B.bidsetGet({ token: "", fetch: h.fetch }); ok(!r.ok && /token/.test(r.why), "no GitHub token: says so");
  // the app keeps its own copy of the check (it never trusts the relay): both must agree
  const html = require("fs").readFileSync(path.join(__dirname, "..", "index.html"), "utf8"), a = html.indexOf("const BIDSET_NUM="), b = html.indexOf("function bidsetNow()");
  const cut = html.slice(a, b).replace(/let BIDSET=[\s\S]*?\n/, "").replace(/try\{ BIDSET[\s\S]*?\n/, ""), app = new Function(cut + "; return bidsetClean;")();
  ok([{}, ...wrong].every((w) => JSON.stringify(app(file(T(10), w))) === JSON.stringify(B.bidsetCheck(file(T(10), w)))), "the app and the extension accept and refuse the same files");
  console.log(bad ? bad + " FAILED" : "all ok"); process.exit(bad ? 1 : 0);
})();
