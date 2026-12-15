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

// 5. The auction log and purchase ledger stay in the private pm-derek/cardcomp-data repo, never in this public one.
const { execSync } = require("child_process");
const tracked = execSync("git ls-files", { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const PRIVATE_FILES = /(^|\/)(live|payments|pricecheck)\.json$/;
for (const f of tracked) {
  if (PRIVATE_FILES.test(f))
    fail(`private data file ${f} is committed`, f, "this file belongs in pm-derek/cardcomp-data (private). Remove it from this repo.");
  else if (/\.(json|jsonl|csv)$/.test(f) && f !== "data.json" && /"(winner|bidsSent)"\s*:/.test(read(f)))
    fail(`${f} looks like auction log rows (winner / bidsSent: usernames and purchases)`, f,
      "keep log rows in pm-derek/cardcomp-data (private); for test fixtures, use made-up rows without usernames.");
}

if (fails.length) { console.log(fails.join("\n\n")); console.log(`\n${fails.length} rule check(s) failed`); process.exit(1); }
console.log("rules-check: 5 rules ok");
