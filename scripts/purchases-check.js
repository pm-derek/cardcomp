// extension/purchases.js: the purchases CSV -> purchases.csv in cardcomp-data (the Pull Sheet pulls it). Mocked GitHub.
const assert = require("assert");
global.crypto = global.crypto || require("crypto").webcrypto;
global.btoa = global.btoa || ((s) => Buffer.from(s, "binary").toString("base64"));
const { purchasesSave, PU_HEAD } = require("../extension/purchases.js");
let fails = 0; const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) fails++; };
const csv = PU_HEAD + "Product ID,SKU,SKUs (printing),Flag,Card ID,Market at buy,NM market at buy,Listing,Lot #\nsellerA|1|2,2026-12-14,2026-12-14T10:00:00Z,sellerA,Pikachu ∙ é,58,Base Set,en,Unlimited,NM,fixed,5.00,0.00,5.00,0.25,42382,1,NM:1,,base1-58,6.00,6.00,$1 start #3,3";
function gh(opts) {
  const calls = []; let sha = opts.sha, body = null, putN = 0;
  const f = async (url, o) => { calls.push([o && o.method || "GET", url]);
    if (!o || !o.method) return sha ? { ok: true, status: 200, json: async () => ({ sha }) } : { ok: false, status: 404 };
    putN++; if (opts.conflictOnce && putN === 1) return { ok: false, status: 409 };
    body = JSON.parse(o.body); sha = "s" + putN; return { ok: true, status: 200 }; };
  return { f, calls, body: () => body };
}
(async () => {
  ok((await purchasesSave("hello", 1, { token: "t", fetch: async () => { throw new Error("no"); }, state: {} })).why === "not a CardComp purchases file", "refuses anything that is not the purchases CSV");
  ok((await purchasesSave(csv, 1, { token: "", state: {} })).why.includes("token"), "no token: says so, writes nothing");
  const st = {}, g = gh({});
  let r = await purchasesSave(csv, 1, { token: "t", fetch: g.f, state: st, now: 1000 });
  const b = g.body();
  ok(r.ok && r.rows === 1 && b && b.branch === "main" && !b.sha && Buffer.from(b.content, "base64").toString("utf8") === csv, "writes purchases.csv to main, UTF-8 intact (" + JSON.stringify(r) + ")");
  ok(g.calls.every((c) => /\/repos\/pm-derek\/cardcomp-data\/contents\/purchases\.csv/.test(c[1])), "only ever the one file in the private repo");
  const n = g.calls.length;
  r = await purchasesSave(csv, 1, { token: "t", fetch: g.f, state: st, now: 2000 });
  ok(r.ok && r.unchanged && g.calls.length === n, "the same file again: nothing sent");
  r = await purchasesSave(csv, 1, { token: "t", fetch: g.f, state: st, now: 1000 + 25 * 3600e3 });
  ok(r.ok && !r.unchanged && g.body().sha, "after a day it is sent again (with the file's sha), so the Pull Sheet sees a fresh date");
  const g2 = gh({ sha: "x", conflictOnce: true });
  r = await purchasesSave(csv + "\n", 2, { token: "t", fetch: g2.f, state: {}, now: 5 });
  ok(r.ok && g2.calls.filter((c) => c[0] === "PUT").length === 2, "a sha conflict is read again and retried once");
  console.log(fails ? `${fails} failed` : "all passed"); process.exit(fails ? 1 : 0);
})();
