// PRICECHECK: a price round with no one looking (Derek, 2026-12-22: "autonomously make that update without my intervention but
// if there's any risk tag me in"). This file decides nothing about prices and sends nothing to TCGplayer. It does two things:
//  1. Once a day, when a switch on the Price update page is on (the full round, or only the new-card price curve), it opens that page in a background tab with a ticket. The
//     page does the round with its own rules (update-core.js puAutoPlan), one try a day, whatever happens.
//  2. When the page leaves a round's record in chrome.storage.local (puRound), it files it in the PRIVATE repo cardcomp-data:
//     price-rounds/<time>.json (every price sent and every card held, for put-back and analysis) and price-rounds/latest.json
//     (counts and the reason of a stop, no rows). Prices never go in the public repo.
//  3. It files auto.json there: is the switch on, when the last run began and ended, and the last runs' reports (names, prices, counts). The Sales
//     Tracker reads it every hour and e-mails Derek, and only Derek (2026-12-31: "an email alert each time the update happens"). A run that never ended,
//     or a day with none, shows there too: silence would look like success.
// No message starts a round: only the alarm, and only with a switch on (puAuto.on / puAuto.curve, set by a click on the page).
const PA_REPO = { owner: "pm-derek", repo: "cardcomp-data", branch: "main", dir: "price-rounds" };
const PA_DAY = (ms) => new Date(ms).toLocaleDateString("en-CA");   // this computer's day
const paGet = (k) => new Promise((res) => chrome.storage.local.get(k, (x) => res(x || {})));
const paSet = (o) => new Promise((res) => chrome.storage.local.set(o, res));

/** True when a round should start now: switch on, the hour reached, none tried today. */
function paDue(auto, last, now) {
  if (!auto || (auto.on !== true && auto.curve !== true)) return false;   // curve: the new-card price curve's own switch
  const hr = Number.isInteger(auto.hour) && auto.hour >= 0 && auto.hour <= 23 ? auto.hour : 6;
  if (new Date(now).getHours() < hr) return false;
  if (last && last.at && now - Date.parse(last.at) < 20 * 3600e3) return false;   // never two rounds within 20 hours, whatever the hour is set to
  return !(last && last.at && PA_DAY(Date.parse(last.at)) === PA_DAY(now));
}

async function paTick(now) {
  const x = await paGet(["puAuto", "puAutoLast"]);
  if (!paDue(x.puAuto, x.puAutoLast, now)) return false;
  // today's try is spent before the tab opens: a round that dies midway is not tried again until tomorrow
  await paSet({ puAutoLast: { at: new Date(now).toISOString(), res: "started" }, puMailStart: new Date(now).toISOString(), puAutoGo: { at: now } });
  chrome.tabs.create({ url: chrome.runtime.getURL("pricing/update.html#auto"), active: false }, () => void chrome.runtime.lastError);
  return true;
}

async function paPut(path, text, message) {
  const tok = await token();
  if (!tok) return "no GitHub token (options page)";
  const api = `https://api.github.com/repos/${PA_REPO.owner}/${PA_REPO.repo}/contents/${PA_REPO.dir}/${path}`;
  const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
  for (let attempt = 0; attempt < 2; attempt++) {
    let sha;
    const g = await fetch(`${api}?ref=${PA_REPO.branch}&t=${Date.now()}`, { headers: hdr, cache: "no-store" });
    if (g.ok) sha = (await g.json()).sha; else if (g.status !== 404) return "GitHub GET " + g.status;
    const body = { message, branch: PA_REPO.branch, content: b64enc(text) };
    if (sha) body.sha = sha;
    const p = await fetch(api, { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, hdr), body: JSON.stringify(body) });
    if (p.ok) return "";
    if (p.status !== 409 && p.status !== 422) return "GitHub PUT " + p.status;
  }
  return "GitHub PUT conflict";
}

/** A record the page left: only its own shape is filed (numbers and short text), under a name made here. */
function paClean(r) {
  if (!r || r.v !== 1 || !(Date.parse(r.at) > 0)) return null;
  const sku = (s) => /^\d{1,12}$/.test(String(s)), usd = (n) => typeof n === "number" && n > 0 && n <= 50000;
  const sent = [], held = [];
  // one odd row refuses the whole record: nothing half-right is written to the repo
  if ((r.sent != null && !Array.isArray(r.sent)) || (r.held != null && !Array.isArray(r.held)) || (r.sent || []).length > 6000 || (r.held || []).length > 6000) return null;
  for (const x of r.sent || []) { if (!(Array.isArray(x) && sku(x[0]) && usd(x[1]) && usd(x[2]))) return null; sent.push([String(x[0]), x[1], x[2]]); }
  for (const x of r.held || []) { if (!(Array.isArray(x) && sku(x[0]) && usd(x[1]) && usd(x[2]))) return null; held.push([String(x[0]), x[1], x[2], String(x[3] || "").replace(/[^\w %$.,:'-]/g, "").slice(0, 80)]); }
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return { v: 1, at: new Date(Date.parse(r.at)).toISOString(), auto: r.auto === true, kind: r.kind === "curve" || r.kind === "console" ? r.kind : "", stop: String(r.stop || "").slice(0, 300), quiet: r.quiet === true,
    moved: n(r.moved), up: n(r.up), down: n(r.down), upUsd: n(r.upUsd), downUsd: n(r.downUsd), sent, held };
}

/** One run's report, only its own shape: numbers and short plain text. An odd card is left out, and the counts still say how many there were. */
function paRun(r) {
  if (!r || !(Date.parse(r.at) > 0) || !/^(sent|nothing|stopped)$/.test(r.state)) return null;
  const n = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0), t = (s, k) => String(s == null ? "" : s).replace(/[\u0000-\u001f<>]/g, " ").replace(/https?:|www\./gi, "").slice(0, k);
  return { at: new Date(Date.parse(r.at)).toISOString(), kind: r.kind === "full" ? "full" : "curve", state: r.state, why: t(r.why, 300), mid: r.mid === true, n: n(r.n), up: n(r.up), upUsd: n(r.upUsd), down: n(r.down), downUsd: n(r.downUsd),
    value: n(r.value), wait: n(r.wait), risky: n(r.risky), cards: (Array.isArray(r.cards) ? r.cards : []).slice(0, 20).filter((c) => Array.isArray(c) && c[2] > 0 && c[3] > 0)
      .map((c) => [t(c[0], 80), t(c[1], 40), n(c[2]), n(c[3]), n(c[4]), n(c[5]), (Array.isArray(c[6]) ? c[6] : []).slice(0, 6).map((f) => t(f, 60))]) };
}
/** auto.json from what storage holds, or null while there is nothing to tell (never switched on). since: when the switch last went on. curve: the daily prices' own switch, which the evening e-mail goes by. */
function paMailOf(x) {
  const a = x.puAuto || {}, on = a.on === true || a.curve === true, iso = (s) => (Date.parse(s) > 0 ? new Date(Date.parse(s)).toISOString() : "");
  const runs = (Array.isArray(x.puMailRuns) ? x.puMailRuns : []).slice(-6).map(paRun).filter(Boolean);
  if (!on && !runs.length && !x.puMailFiled) return null;
  return { v: 1, on, curve: a.curve === true, hour: Number.isInteger(a.hour) && a.hour >= 0 && a.hour <= 23 ? a.hour : 6, since: on ? iso(x.puMailSince) : "", started: iso(x.puMailStart), done: iso(x.puMailDone), runs };
}

let PA_BUSY = Promise.resolve();
const PA_MAIL = ["puAuto", "puMailRuns", "puMailStart", "puMailDone", "puMailSince", "puMailFiled"];
/** Files auto.json when it changed since it was last filed. Tried again every 30 minutes until GitHub takes it. */
function paMail() {
  PA_BUSY = PA_BUSY.then(async () => {
    let x = await paGet(PA_MAIL); const on = !!x.puAuto && (x.puAuto.on === true || x.puAuto.curve === true);
    if (on !== !!x.puMailSince) { x = Object.assign(x, { puMailSince: on ? new Date().toISOString() : "" }); await paSet({ puMailSince: x.puMailSince }); }
    const m = paMailOf(x), text = m && JSON.stringify(m);
    if (!m || text === x.puMailFiled) return;
    if (!await paPut("auto.json", text, "Automatic prices: state for the e-mail")) await paSet({ puMailFiled: text });
  }).catch(() => {});
  return PA_BUSY;
}


function paFile() {
  PA_BUSY = PA_BUSY.then(async () => {
    const x = await paGet(["puRound"]), r = paClean(x.puRound);
    if (!x.puRound) return;
    if (!r) { await new Promise((res) => chrome.storage.local.set({ puRoundErr: { at: new Date().toISOString(), why: "the round's record had something odd in it and was not saved" } }, res)); await new Promise((res) => chrome.storage.local.remove("puRound", res)); return; }
    const name = r.at.slice(0, 16).replace(/[:T]/g, "-") + (r.kind ? "-" + r.kind : "") + (r.auto ? "-auto" : "") + ".json";
    const sum = Object.assign({}, r, { file: r.sent.length || r.held.length ? name : "", sent: r.sent.length, held: r.held.length });
    let err = r.sent.length || r.held.length ? await paPut(name, JSON.stringify(r), "Price round " + r.at.slice(0, 16)) : "";
    if (!err) err = await paPut("latest.json", JSON.stringify(sum), "Price round " + r.at.slice(0, 16) + " (summary)");
    // kept for the next start of the worker when GitHub can't be reached (the page's own Put back does not depend on this)
    if (!err) { const now = await paGet(["puRound"]); if (now.puRound && now.puRound.at === x.puRound.at) await new Promise((res) => chrome.storage.local.remove("puRound", res)); }
    await paSet({ puRoundErr: err ? { at: new Date().toISOString(), why: err } : null });
  }).catch(() => {});
  return PA_BUSY;
}

if (typeof chrome !== "undefined" && chrome.alarms) {
  chrome.alarms.get("pu-auto", (a) => { if (!a || a.periodInMinutes !== 30) chrome.alarms.create("pu-auto", { delayInMinutes: 3, periodInMinutes: 30 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === "pu-auto") { paTick(Date.now()).catch(() => {}); paFile(); paMail(); } });
}
if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch, area) => { if (area !== "local") return; if (ch.puRound && ch.puRound.newValue) paFile(); if (ch.puAuto || ch.puMailRuns || ch.puMailStart || ch.puMailDone) paMail(); });
if (typeof module !== "undefined" && module.exports) module.exports = { paDue, paClean, paRun, paMailOf };
