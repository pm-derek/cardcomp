// Rules from CLAUDE.md that a machine can check, so a session that misses the rule gets an error instead of a merge.
// Each failure says what to do instead. No network. Run: node scripts/rules-check.js   (exits 1 on any failure)
// To add one: a correction you'd otherwise write into CLAUDE.md as "never X" goes here as a check with a fix-it message.
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const fails = [];
const fail = (rule, where, fix) => fails.push(`✗ ${rule}\n    at  ${where}\n    fix ${fix}`);

// app code the rules apply to (index.html, the phone bridge, the recog UI, the extension)
function codeFiles(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) codeFiles(p, out); else if (/\.(js|html)$/.test(e.name)) out.push(p);
  }
  return out;
}
const FILES = ["index.html", "phone/bridge.js", ...codeFiles("recog"), ...codeFiles("extension")];
// a line's code without a whole-line comment or a trailing " // ..." comment (good enough for these rules)
const codeOf = (line) => (/^\s*(\/\/|\*|\/\*)/.test(line) ? "" : line.replace(/\s\/\/\s.*$/, ""));
function eachCodeLine(fn) {
  for (const f of FILES) read(f).split("\n").forEach((l, i) => { const c = codeOf(l); if (c) fn(f, i + 1, c); });
}

// 1. Search goes through msq(): ms.search() returns only storeFields (now none), so fields vanish on the search path.
eachCodeLine((f, n, c) => {
  if (/\bms\.search\(/.test(c) && !/function msq\(/.test(c))
    fail("ms.search() called directly", `${f}:${n}`,
      "call msq(query, opts) instead: it looks each hit up in BY_ID so every card field is there (CLAUDE.md, 'Search results come from CARDS').");
});

// 2. Break-even is bidForProfit(price, 0, ctx). bidForMargin(price, 0) also keeps the min profit, so b/e read $0.25 low (2026-10-31).
eachCodeLine((f, n, c) => {
  if (/\bbidForMargin\([^,()]+(\([^()]*\))?[^,()]*,\s*0\s*[,)]/.test(c))
    fail("break-even computed with bidForMargin(…, 0)", `${f}:${n}`,
      "use bidForProfit(price, 0, ctx) (= npOf(price, ctx)) for break-even; bidForMargin keeps the min profit per card.");
});

// read a top-level const literal (Set, object or array) out of index.html
const APP = read("index.html");
function constOf(name) {
  const m = new RegExp(`const ${name}\\s*=\\s*`).exec(APP);
  if (!m) throw new Error(`const ${name} not found in index.html`);
  let i = m.index + m[0].length, depth = 0, q = null;
  for (let j = i; j < APP.length; j++) {
    const ch = APP[j];
    if (q) { if (ch === "\\") j++; else if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'" || ch === "`") q = ch;
    else if (ch === "/" && APP[j + 1] === "/") j = APP.indexOf("\n", j);
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch)) depth--;
    else if (ch === ";" && depth === 0) return vm.runInNewContext(`(${APP.slice(i, j)})`, { Set });
  }
  throw new Error(`could not read const ${name}`);
}
const DATA = JSON.parse(read("data.json"));

// 3. Every English Pokemon rarity in the catalog has been decided: full art (CHASE_EN) or reviewed as not full art.
//    CLAUDE.md: "New Pokémon rarities silently miss until added here". This list is today's catalog minus CHASE_EN.
const REVIEWED_NOT_CHASE = new Set([
  "", "Promo", "Common", "Uncommon", "Rare", "Rare Holo", "Holo Rare", "Double Rare", "Classic Collection",
  "Rare Holo EX", "Rare Holo ex", "Rare Holo GX", "Rare Holo V", "Rare Holo VMAX", "Rare Holo VSTAR",
  "Holo Rare V", "Holo Rare VMAX", "Holo Rare VSTAR", "Rare BREAK", "Rare Prime", "Rare ACE", "Rare Ace", "ACE SPEC Rare",
  "Rare Shining", "Rare Shiny", "Shiny Rare", "Rare Shiny GX", "Radiant Rare", "Rare Prism Star", "Prism Rare",
  "Secret Rare", "Black White Rare", "Futuristic Rare", "Pikachu Rare",
]);
const CHASE_EN = constOf("CHASE_EN");
const newRarity = {};
for (const c of DATA.cards) {
  if ((c.game || "pkmn") !== "pkmn" || (c.lang || "en") !== "en" || c.sealed) continue;
  const r = c.r || "";
  if (!CHASE_EN.has(r) && !REVIEWED_NOT_CHASE.has(r)) (newRarity[r] = newRarity[r] || []).push(`${c.n} (${c.s})`);
}
for (const [r, cards] of Object.entries(newRarity))
  fail(`new English rarity "${r}" is in neither CHASE_EN nor REVIEWED_NOT_CHASE (${cards.length} cards, e.g. ${cards.slice(0, 2).join(", ")})`,
    "data.json",
    `if its art runs past the frame (Ultra Rare and above, not Double Rare), add "${r}" to CHASE_EN in index.html; otherwise add it to REVIEWED_NOT_CHASE in scripts/rules-check.js.`);

// 4. The EN -> JP set maps point at sets that exist. CLAUDE.md: "re-verify when TCGplayer renames a JP group".
const jpNames = new Set(), jpCodes = new Set();
for (const c of DATA.cards) if (c.lang === "jp") { if (c.s) jpNames.add(c.s); if (c.c) jpCodes.add(String(c.c).toLowerCase()); }
for (const [en, names] of Object.entries(constOf("EN_TO_JP_NAMES")))
  for (const jp of names) if (!jpNames.has(jp))
    fail(`EN_TO_JP_NAMES["${en}"] names JP set "${jp}", which data.json does not have`, "index.html EN_TO_JP_NAMES",
      "find the JP group's current TCGplayer name (run 'Refresh prices' with the find input) and update the map; a renamed group silently empties that EN search in JP mode.");
for (const [en, codes] of Object.entries(constOf("EN_TO_JP")))
  for (const code of codes) if (!jpCodes.has(String(code).toLowerCase()))
    fail(`EN_TO_JP["${en}"] names JP code "${code}", which data.json does not have`, "index.html EN_TO_JP",
      "check the JP set's code in data.json (field c) and update the map, or drop the code if the set is not released yet.");

// 8. One bid model for the phone and the desktop (Derek, 2026-12-25: "for mobile bidding and desktop bidding, it should be exactly
//    the same, same logic"; from 2026-12-12 the phone had quietly bid off the list price and the desktop off market + 4%).
{
  const model = /\/\/BIDMODEL-BEGIN[\s\S]*?\/\/BIDMODEL-END/.exec(APP);
  if (!model) fail("the bid model block is gone", "index.html //BIDMODEL-BEGIN .. //BIDMODEL-END", "keep saleOf, bidForMargin, wholeBid and bidForProfit between the markers.");
  else {
    const code = model[0].replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const dev = /document\s*\.\s*body|classList|innerWidth|matchMedia|userAgent|WN_EXT|__phone|\bAndroid\b|["'`.]phone\b|ontouch/.exec(code);
    if (dev) fail(`the bid model looks at the device: "${dev[0]}"`, "index.html, the BIDMODEL block", "the phone and the desktop bid the same: put a difference between them in the layout, never in the bid.");
    if (/sheetList\s*\(/.test(code)) fail("a bid is built on the list price", "index.html, the BIDMODEL block", "bids start from market x the dial (sellPct); the list price is an ask, not what a card sells for.");
  }
  for (const fn of ["saleOf", "saleAt", "npOf", "bidForMargin", "bidForProfit", "wholeBid", "sellPct", "lossPct", "minProfit"]) {
    const re = new RegExp(`(?:function\\s+${fn}\\s*\\(|(?:const|let|var)\\s+${fn}\\s*=|(?:^|[^.=\\w])${fn}\\s*=[^=>])`, "gm");
    const n = (APP.match(re) || []).length, b = (read("phone/bridge.js").match(re) || []).length;
    if (n !== 1 || b) fail(`${fn} is defined ${n} time(s) in the app and ${b} in the phone bridge`, "index.html / phone/bridge.js", "one definition, in the BIDMODEL block; the phone calls the app's.");
  }
}

// 5. The auction log and purchase ledger stay in the private pm-derek/cardcomp-data repo, never in this public one.
const { execSync } = require("child_process");
const tracked = execSync("git ls-files", { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const PRIVATE_FILES = /(^|\/)(live|payments|pricecheck|ri)\.json$/;
for (const f of tracked) {
  if (PRIVATE_FILES.test(f))
    fail(`private data file ${f} is committed`, f, "this file belongs in pm-derek/cardcomp-data (private). Remove it from this repo.");
  else if (/\.(json|jsonl|csv)$/.test(f) && f !== "data.json" && /"(winner|bidsSent)"\s*:/.test(read(f)))
    fail(`${f} looks like auction log rows (winner / bidsSent: usernames and purchases)`, f,
      "keep log rows in pm-derek/cardcomp-data (private); for test fixtures, use made-up rows without usernames.");
}

// 7. Nothing private reaches this PUBLIC repo (project rule: no costs, profit, payouts, balances, orders, buyer names, auction
//    logs, tokens or Pull Sheet scripts here). Every tracked file is scanned on every pull request, new ones included:
//    a. secrets: full-length tokens and keys, and files that hold them
//    b. business files by name (the private cardcomp-data repo's files, Pull Sheet / Apps Script code)
//    c. business exports by their header (purchases export, TCGplayer order list, payouts, pricing export, budget)
//    d. personal email addresses (test data uses example.com)
const SECRET_RX = [
  [/\bgh[pousr]_[A-Za-z0-9]{36}\b/, "a GitHub token"], [/\bgithub_pat_[A-Za-z0-9_]{60,}/, "a GitHub fine-grained token"],
  [/\bsk-ant-[A-Za-z0-9_-]{40,}/, "an Anthropic API key"], [/\bAKIA[0-9A-Z]{16}\b/, "an AWS key"], [/\bxox[abpr]-[0-9A-Za-z-]{20,}/, "a Slack token"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"], [/\bAIza[0-9A-Za-z_-]{35}\b/, "a Google API key"],
];
const PRIVATE_NAME_RX = /(^|\/)(\.clasprc\.json|\.clasp\.json|\.env(\..*)?|credentials\.json|.*\.(jks|keystore|p12|pem|gs)|log-\d{4}-\d{2}-\d{2}\.json|(purchases|budget|locations-open)\.(json|csv)|phone-reads\/.*|phone-dumps\/.*|scan-pics\/.*)$/i;
const EXPORT_HEADERS = [
  [/^Key,Won,Won At,Seller/m, "a CardComp purchases export (costs per win)"],
  [/Order #.*Buyer Name|Buyer Name.*Order #/, "a TCGplayer order list export (buyer names, order totals)"],
  [/Payment Initiated On|Estimated Transfer Arrival/, "TCGplayer payouts"],
  [/^TCGplayer Id,Product Line,Set Name/m, "a TCGplayer pricing export (your listings and prices)"],
  [/"planToClose"|"safe"\s*:\s*\d/, "the Sales Tracker's budget numbers"],
];
const EMAIL_RX = /[A-Za-z0-9._%+-]+@(gmail|googlemail|yahoo|hotmail|outlook|icloud|me|aol|proton|protonmail)\.(com|me)\b/i;
for (const f of tracked) {
  if (PRIVATE_NAME_RX.test(f)) { fail(`private file ${f} is committed`, f, "this kind of file holds business data or secrets: it belongs in pm-derek/cardcomp-data (private) or nowhere. Remove it."); continue; }
  if (/\.(png|jpe?g|gif|webp|ico|apk|jar|zip|woff2?)$/i.test(f)) continue;
  let text; try { text = read(f); } catch (_) { continue; }
  for (const [rx, what] of SECRET_RX) if (rx.test(text)) fail(`${f} contains ${what}`, f, "remove it, revoke it (it is public now), and keep keys in the extension's Options page / chrome.storage.local only.");
  if (f !== "data.json" && /\.(csv|tsv|json|jsonl|txt)$/i.test(f))
    for (const [rx, what] of EXPORT_HEADERS) if (rx.test(text)) fail(`${f} looks like ${what}`, f, "keep business exports in pm-derek/cardcomp-data or the project files; tests use small made-up rows written inside the check script.");
  const em = EMAIL_RX.exec(text);
  if (em) fail(`${f} contains a personal email address`, f, "use name@example.com in tests and docs; real addresses stay out of this public repo.");
}

// 6. The auction log is read in small pieces, never all at once (2026-12-15: the log reached 108 MB and one-shot reads failed
//    silently over Chrome's 64 MB message limit; 2026-12-16, PR 180: an automatic purchases send read the whole log in 14-day
//    windows 90 s after every load and froze CardComp and the scans live). Two parts:
//    a. Functions that walk the whole log run only from Derek's click (export purchases) or opening Confirm wins. Any other
//       caller, or one on a timer, fails.
//    b. A ~100 MB synthetic log (made-up rows) behind a fake GitHub API and a relay that refuses any message over 64 MB, like
//       Chrome: the load-time read (syncLots) and one export window both fit, and the load-time read stays short.
const WHOLE_LOG_CALLERS = {      // function -> the only functions allowed to call it
  exportRead: ["cqLoadLog", "purchasesBuild"],
  cqLoadLog: ["cqOpen"],         // opening Confirm wins
  purchasesBuild: ["exportPurchases", "purchasesSync"],
  purchasesSync: [],             // automatic sends are off until a light way exists (PR 181)
  exportPurchases: ["dashWire"],    // the dashboard's "export purchases" button
};
{
  const lines = APP.split("\n");
  const enclosing = (i) => { for (let j = i; j >= 0; j--) { const m = /^\s*(?:async\s+)?function\s+(\w+)\s*\(/.exec(lines[j]); if (m) return m[1]; } return "(top level)"; };
  for (const [fn, allowed] of Object.entries(WHOLE_LOG_CALLERS)) {
    lines.forEach((l, i) => {
      const c = codeOf(l); if (!c || !new RegExp(`\\b${fn}\\s*\\(`).test(c) || new RegExp(`function\\s+${fn}\\s*\\(`).test(c)) return;
      const by = enclosing(i);
      if (!allowed.includes(by))
        fail(`${fn}() is called from ${by}()`, `index.html:${i + 1}`,
          `${fn} reads the whole auction log (100+ MB in 14-day windows). Run it only from a click or opening Confirm wins. If this caller is really needed, load-test it with section 6b on the 100 MB log and add it to WHOLE_LOG_CALLERS in scripts/rules-check.js.`);
      else if (/\b(setTimeout|setInterval|requestIdleCallback)\s*\(/.test(c))
        fail(`${fn}() is called on a timer`, `index.html:${i + 1}`, "whole-log reads run on Derek's action only (PR 180 froze the page reading the log 90 s after load).");
    });
  }
  lines.forEach((l, i) => { const c = codeOf(l);
    if (/type\s*:\s*"cardcomp-log-read"/.test(c) && enclosing(i) !== "syncLots")
      fail("cardcomp-log-read is sent outside syncLots", `index.html:${i + 1}`, "send the log read through syncLots(since), which keeps the load-time read to a few days.");
  });
}
async function logSizeCheck() {
  const LIMIT = 64 * 1024 * 1024, DAY = 86400000, NOW = Date.now();
  // ~100 MB: 120 day files of ~0.88 MB. Each row carries a made-up room list (the part that made the real log big).
  const users = {}; for (let i = 0; i < 300; i++) users["viewer" + i] = { leads: i % 3, joins: 1, min: 12 };
  const files = {};
  for (let d = 0; d < 120; d++) {
    const t0 = NOW - d * DAY, rows = [];
    for (let k = 0; k < 75; k++) rows.push({ v: 2, title: "Singles #" + k, final: 5, bids: 3, winner: "buyer" + (k % 9), me: k % 5 === 0, seller: "seller" + (d % 4),
      startedAt: t0 - k * 60000 - 30000, at: t0 - k * 60000, hist: [{ t: 3, u: "buyer1", a: 2 }], room: users,
      card: k % 5 === 0 ? { id: "sv1-1", n: "Made-up Card", cond: "NM", market: 4, condMarket: 4, label: "tap" } : undefined });
    files["log-" + new Date(t0).toISOString().slice(0, 10) + ".json"] = JSON.stringify(rows);
  }
  const total = Object.values(files).reduce((s, t) => s + t.length, 0);
  const resp = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body, text: async () => JSON.stringify(body) });
  const fakeFetch = async (url) => {
    const name = decodeURIComponent(/\/contents\/([^?]*)/.exec(String(url))[1]);
    if (name === "") return resp(200, Object.keys(files).map((n) => ({ name: n })));
    const f = files[name]; return f ? resp(200, { sha: "s", size: f.length, content: Buffer.from(f).toString("base64") }) : resp(404, {});
  };
  const ctx = vm.createContext({ console: { warn() {}, log() {} }, fetch: fakeFetch, setTimeout: () => 0, clearTimeout() {}, btoa, atob, unescape, escape, encodeURIComponent, decodeURIComponent, Date, JSON, Math, Promise, Object, Array, Set, Map, Error,
    chrome: { runtime: { lastError: null }, storage: { local: { get: (k, cb) => Promise.resolve().then(() => cb([].concat(k).includes("ghToken") ? { ghToken: "t" } : {})), set: (o, cb) => cb && Promise.resolve().then(cb) } } } });
  vm.runInContext(read("extension/store.js") + "\n;this.S = { readLog };", ctx);
  const relay = (reply) => { const n = Buffer.byteLength(JSON.stringify(reply)); if (n > LIMIT) throw new Error(`message of ${(n / 1048576).toFixed(0)} MB is over Chrome's 64 MB limit`); return n; };
  // the mock has teeth: the raw log does not fit through the relay in one message
  let refused = false; try { relay(Object.values(files)); } catch (_) { refused = true; }
  if (!(total > 95 * 1048576 && refused)) fail("log size test is not testing anything", "scripts/rules-check.js section 6b", `the synthetic log is ${(total / 1048576).toFixed(0)} MB and the relay ${refused ? "refused" : "passed"} it whole; it must be ~100 MB and refused.`);
  // the app's load-time read, as syncLots picks it: a browser with no lots, and one whose newest lot is an hour old
  const src = /function syncLots\(since\)\{[\s\S]*?\n\}/.exec(APP);
  if (!src) { fail("syncLots not found", "index.html", "section 6b runs the app's load-time read; update the check if syncLots moved."); return; }
  for (const newest of [0, NOW - 3600000]) {
    const sent = [], app = vm.createContext({ Date, Math, String, localStorage: { getItem: () => null, setItem() {} }, loadLots: () => (newest ? [{ at: newest }] : []), extPost: (m) => sent.push(m) });
    vm.runInContext("let LOTS_SYNCED=false, LOTS_SINCE=0, LOTS_FIRST=false; const LOTS_SYNC_AT=\"k\";\n" + src[0] + "\nsyncLots();", app);
    const since = sent[0] && sent[0].since, days = since ? (NOW - since) / DAY : Infinity;
    if (!(days <= 21.01)) { fail(`the load-time log read goes back ${days.toFixed(0)} days`, "index.html syncLots", "keep the load-time read to 21 days at most (3 days past this browser's newest lot); older lots come from Confirm wins and the export, on Derek's click."); continue; }
    try { const r = await ctx.S.readLog(since); const n = relay(r);
      if (!r.ok || !r.rows.length) fail("the load-time log read returned nothing on the synthetic log", "extension/store.js readLog", "readLog(since) must return the rows from since on.");
      else if (n > 8 * 1048576) fail(`the load-time log read sends ${(n / 1048576).toFixed(1)} MB`, "extension/store.js readSlim", "keep rows slim (no room list): the load-time read should be a few MB at most.");
    } catch (e) { fail("the load-time log read does not fit through Chrome", "extension/store.js readLog / index.html syncLots", e.message); }
  }
  // one export window as cqLoadLog / purchasesBuild ask for it
  for (const fn of ["cqLoadLog", "purchasesBuild"]) {
    const m = new RegExp(`function ${fn}\\([\\s\\S]*?WIN=(\\d+)\\*86400000`).exec(APP);
    if (!m || +m[1] > 14) { fail(`${fn} reads the log in windows over 14 days (or the window was not found)`, `index.html ${fn}`, "read the log in 14-day windows (exportRead(since, until)), each tested here under 64 MB."); continue; }
    try { relay(await ctx.S.readLog(NOW - +m[1] * DAY, NOW + DAY)); }
    catch (e) { fail(`one ${fn} window does not fit through Chrome`, "extension/store.js readSlim", e.message); }
  }
  return total;
}

// 9. CLAUDE.md stays short: every session reads all of it, and it once grew to 281,000 characters of dated notes.
{ const md = read("CLAUDE.md"), size = [...md].length;
  if (size > 30000) fail(`CLAUDE.md is ${size} characters (limit 30,000)`, "CLAUDE.md", "move the detail into the area's file in docs/notes/; keep only rules that apply to every change.");
  const named = new Set((md.match(/docs\/[\w./-]+\.md/g) || []));
  for (const f of named) if (!fs.existsSync(path.join(ROOT, f))) fail(`CLAUDE.md points at ${f}, which does not exist`, "CLAUDE.md", "fix the path or restore the file.");
  for (const f of fs.readdirSync(path.join(ROOT, "docs/notes"))) if (!named.has("docs/notes/" + f)) fail(`docs/notes/${f} is not in CLAUDE.md`, "CLAUDE.md, Where to read", "add a row saying when to read it, or nobody will."); }

logSizeCheck().then((total) => {
  if (fails.length) { console.log(fails.join("\n\n")); console.log(`\n${fails.length} rule check(s) failed`); process.exit(1); }
  console.log(`rules-check: 9 rules ok (log reads tested on a ${(total / 1048576).toFixed(0)} MB made-up log)`);
}, (e) => { console.log("rules-check crashed: " + e.stack); process.exit(1); });
