// Intake page, Part 1 (Derek, 2026-12-20: steps 1-5 of his 14-step batch intake). Runs in the extension page.
// Part 1 reads only, from TCGplayer (the one-button push of 2026-12-22 below is the page's single Scan & Identify write): the Scan & Identify batch list, a batch's export and its not-identified count, through a
// background Seller Portal tab (the requests run there, as the page's own would; inAllowed in intake-core.js lists the
// only four). Writes only to the Pull Sheet (its web app, same URL + key as Price update): batchcheck writes nothing,
// batchsave replaces Batch Import after backing it up. Shown with textContent only.
// Part 2 (2026-12-21, Derek picked "Yes, with the guards"): step 4 reads the Staged export and has the sheet put it in
// Calculate! (stagedsave); step 5 reads the batch Upload tab (intakeupload) and, after his review and a countdown, does his
// steps 12-14 in a background Pricing tab: Clear Staged (only when Staged holds exactly the reviewed batch, a copy saved
// first), upload the priced file with its copies (TCGplayer's own converter, puTcgUpload), Move to Live (this upload only),
// then reads Live for the new prices and copies.
(() => {
  const PORTAL = "https://sellerportal.tcgplayer.com/scan-identify";
  const STALE_MS = 15 * 60e3;
  const $ = (id) => document.getElementById(id);
  const get = (k) => new Promise((res) => chrome.storage.local.get(k, (x) => res(x || {})));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const usd = (v) => "$" + (Number(v) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const when = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  let S = { cfg: null, tab: null, batch: null, csv: "", cards: [], flags: [], unid: 0, at: 0, bins: {}, busy: false, mixOpen: {}, cw: {}, cwLast: 0, cwOpen: false, cwSel: {}, cwAnchor: 0 };

  document.querySelectorAll("button.q").forEach((b) => {
    b.setAttribute("aria-expanded", "false");
    b.onclick = () => { const h = $(b.dataset.help), on = h.hidden; h.hidden = !on; b.setAttribute("aria-expanded", String(on)); };
  });

  // ---- where the time goes (Derek, 2026-12-22: "the intake process is way too slow"): display only ----
  const TM = { sheet: {}, tcg: 0, n: 0, steps: {}, runs: [], inside: 0 };
  const OPN = { batchcheck: "check", batchsave: "save", stagedsave: "Get Staged", intakerun: "file", intakeupload: "read upload", intakesent: "Send marks" };
  const dur = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? s + " s" : Math.floor(s / 60) + " m " + (s % 60) + " s"; };
  function tmReset() { TM.sheet = {}; TM.tcg = 0; TM.n = 0; TM.steps = {}; TM.runs = []; TM.inside = 0; tmPaint(); }
  // The sheet's own step times for "File this batch" (2026-12-23: file took 3 m 44 s of a 4 m 23 s batch): [[seconds since the
  // run began, step]] become seconds per step. Filing is one call per question the sheet asks plus the one that files, and
  // each starts over, so steps add up across the calls and each call's length is shown (2026-12-23, second line: five steps
  // named 1 m 47 s of 4 m 1 s). "outside the steps" = the call's time the sheet did not tick: opening the spreadsheet, the
  // checks before the run, the trip there and back. Numbers and plain words only, shown as text.
  function tmSteps(r, ms) {
    TM.runs.push(ms);
    if (!r || !Array.isArray(r.ticks)) return;
    let last = 0;
    const add = (what, sec) => { TM.steps[what] = (TM.steps[what] || 0) + sec; TM.inside += sec; };
    if (Number(r.pre) > 0 && Number(r.pre) < 900) add("Listing History check", Number(r.pre));
    r.ticks.slice(0, 60).forEach((t) => {
      const at = Number(t && t[0]), what = String(t && t[1] || "").replace(/[^\w .,:+()!\/&-]/g, "").slice(0, 60);
      if (!isFinite(at) || at < last || at > 900 || !what) return;
      add(what, at - last); last = at;
    });
  }
  function tmPaint() {
    const e = $("took"); if (!e) return;
    const ops = Object.keys(TM.sheet), sh = ops.reduce((a, k) => a + TM.sheet[k], 0);
    e.hidden = !(sh || TM.tcg);
    const steps = Object.keys(TM.steps).map((k) => [k, TM.steps[k]]).filter((x) => x[1] >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const runMs = TM.runs.reduce((a, x) => a + x, 0), out = Math.round(runMs / 1000 - TM.inside);
    e.textContent = "Waiting so far on this batch: " + dur(sh + TM.tcg) + ". Pull Sheet " + dur(sh) + (ops.length ? " in " + TM.n + " call" + (TM.n === 1 ? "" : "s") + " (" + ops.map((k) => (OPN[k] || k) + " " + dur(TM.sheet[k])).join(", ") + ")" : "") + " · TCGplayer " + dur(TM.tcg) + "." +
      (steps.length ? " Inside file" + (TM.runs.length > 1 ? " (" + TM.runs.length + " calls: " + TM.runs.map(dur).join(", ") + ")" : "") + ": " + steps.map((x) => x[0] + " " + dur(x[1] * 1000)).join(", ") +
        (out >= 2 ? ", outside the steps " + dur(out * 1000) : "") + "." : "");
  }
  // ---- costs after Send (2026-12-23; Derek, 2026-12-22: "cut this intake time in half"): the sheet's cost matching and Shipped Log fill
  // took about 80 s inside every filing and change no price, so the filing leaves them ("costs":"later") and this asks for
  // them once the batch is Live. Left undone (tab closed, no Send), the page asks on its next load after 20 minutes, and the
  // sheet does them itself with the next filing after 12 hours. Shown as text; nothing here touches TCGplayer.
  const costsDue = () => { try { return Number(localStorage.getItem("inCostsDue")) || 0; } catch (_) { return 0; } };
  const costsMark = () => { try { if (!costsDue()) localStorage.setItem("inCostsDue", String(Date.now())); } catch (_) { /* the sheet's own mark stands */ } };
  // The sheet's line can end with "... then run this again" about an old Purchases tab: under a finished Send that must not
  // read as "send again", so that part is reworded here.
  const costsText = (t) => { t = String(t || "").replace(/\s+/g, " "); const i = t.search(/ (Purchases tab's newest|No Purchases tab|CardComp purchases:)/);
    return (i < 0 ? t : t.slice(0, i) + " Your Purchases list is out of date: press export purchases on CardComp's dashboard when you can (nothing to do on this page).").slice(0, 600); };
  let COSTS = false;
  async function costsRun() {
    if (COSTS || !costsDue()) return;
    COSTS = true;
    const e = $("costs"), t0 = Date.now();
    if (e) { e.hidden = false; e.className = "note dim"; e.textContent = "Matching costs in your Pull Sheet (in the background, about a minute; the batch is not waiting on it)…"; }
    let r;
    try { r = await sheet0({ op: "intakecosts" }); } catch (x) { r = { ok: false, why: x.message }; }
    COSTS = false;
    if (r && r.ok) {
      try { localStorage.removeItem("inCostsDue"); } catch (_) { /* asked again next time, harmless */ }
      if (e) e.textContent = "Costs matched in the background (" + dur(Date.now() - t0) + "). " + costsText(r.costs);
      return;
    }
    if (e) { if ($("tdet")) $("tdet").open = true; e.className = "note warn"; e.textContent = "Costs not matched yet (" + String(r && r.why || "no answer").slice(0, 200) + "). Nothing else is affected: it runs again with your next batch, or use Costs & sales > Fill everything in the Pull Sheet."; }
  }
  async function tcgTimed(f) { const t0 = Date.now(); try { return await f(); } finally { TM.tcg += Date.now() - t0; tmPaint(); } }

  // ---- Pull Sheet ----
  async function sheet(body) {
    const t0 = Date.now(), op = String(body && body.op || "price");
    try { const r = await sheet0(body); if (op === "intakerun") tmSteps(r, Date.now() - t0); return r; } finally { TM.sheet[op] = (TM.sheet[op] || 0) + Date.now() - t0; TM.n++; tmPaint(); }
  }
  async function sheet0(body) {
    let r;
    if (!PU_URL_RX.test(String(S.cfg.puUrl || ""))) return { ok: false, why: "the saved Pull Sheet address isn't a web app address: set it again on the Price update page" };
    try {
      r = await fetch(S.cfg.puUrl, { method: "POST", credentials: "include", redirect: "follow", cache: "no-store",
        headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(Object.assign({ key: S.cfg.puKey }, body)) });
    } catch (e) { return { ok: false, why: "couldn't reach the Pull Sheet (" + e.message + ")" }; }
    const t = await r.text();
    try { return JSON.parse(t); } catch (_) {
      return { ok: false, why: "Google answered with a page, not the Pull Sheet (HTTP " + r.status + "): signed out of Google, several Google accounts in this Chrome, or the web app needs a New version deployed." };
    }
  }

  // ---- TCGplayer, through a background Seller Portal tab ----
  function portalTab() {
    if (S.tab) return new Promise((res) => chrome.tabs.get(S.tab, (t) => { if (chrome.runtime.lastError || !t || !/^https:\/\/sellerportal\.tcgplayer\.com\//i.test(t.url || "")) { S.tab = null; res(portalTab()); } else res(S.tab); }));
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PORTAL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Seller Portal"));
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); rej(new Error("the Seller Portal didn't load in 60 s")); }, 60000);
        function on(id, info, t) {
          if (id !== tab.id || info.status !== "complete") return;
          chrome.tabs.onUpdated.removeListener(on); clearTimeout(stop);
          if (!/^https:\/\/sellerportal\.tcgplayer\.com\/scan-identify/i.test(t.url || "")) { chrome.tabs.remove(tab.id); return rej(new Error("the Seller Portal went to " + (t.url || "another page") + " (signed out?)")); }
          S.tab = tab.id; res(tab.id);
        }
        chrome.tabs.onUpdated.addListener(on);
      });
    });
  }
  window.addEventListener("pagehide", () => { if (S.tab) chrome.tabs.remove(S.tab, () => void chrome.runtime.lastError); });

  /** One read from ql-api, run inside the Seller Portal tab. Refuses anything not in inAllowed. */
  async function ql(method, path, body) {
    const url = QL + path;
    if (!inAllowed(method, url)) throw new Error("not an allowed read: " + method + " " + path);
    return portalFetch(method, url, body);
  }
  /** The one request that changes Scan & Identify: push these scans of this batch to STAGED (never Live), at their listing
   *  price, as the page's own Push button sends it (Derek's capture of batch 81). Called from one place, goRun. */
  async function qlPush(batchId, ids) {
    const url = QL + "batch/" + batchId + "/push/staged";
    if (!inPushAllowed("POST", url) || !Array.isArray(ids) || !ids.length || ids.length > 2000 || !ids.every((x) => Number.isInteger(x) && x > 0)) throw new Error("not an allowed push");
    return portalFetch("POST", url, { batchItemIds: ids, overwritePrices: false, pricingOption: "listingPrice" });
  }
  /** The other request that changes Scan & Identify: the CONDITION of scans of this batch, as TCGplayer's own page sends it when
   *  he changes one there (Derek, 2027-01-01). Never the card, never Staged or Live. Called from one place, condRun. */
  async function qlCond(batchId, updates) {
    const url = QL + "batch/" + batchId + "/update-items-with-version", body = inCondBody(updates);
    if (!inCondAllowed("POST", url) || !body) throw new Error("not an allowed condition change");
    return portalFetch("POST", url, body);
  }
  async function portalFetch(method, url, body) {
    const tabId = await portalTab();
    const out = await tcgTimed(() => chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", args: [{ method, url, body: body == null ? null : JSON.stringify(body) }],
      func: async (a) => {
        try {
          const r = await fetch(a.url, { method: a.method, credentials: "include", cache: "no-store",
            headers: a.body != null ? { "content-type": "application/json" } : {}, body: a.body != null ? a.body : undefined });
          return { status: r.status, text: await r.text() };
        } catch (e) { return { status: 0, text: String(e && e.message || e) }; }
      } }));
    const r = out && out[0] && out[0].result;
    if (!r) throw new Error("the Seller Portal tab gave no answer");
    if (r.status === 401 || r.status === 403) throw new Error("TCGplayer refused (HTTP " + r.status + "): sign in to the Seller Portal in this Chrome, then try again");
    if (r.status !== 200) throw new Error("TCGplayer answered HTTP " + r.status + (r.status ? "" : " (" + r.text + ")"));
    return r.text;
  }
  const json = (t, what) => { try { return JSON.parse(t); } catch (_) { throw new Error(what + " wasn't readable"); } };

  // ---- step 1: batches ----
  $("list").onclick = async () => {
    $("list").disabled = true; $("lst").textContent = "Reading your batches…";
    try {
      const r = json(await ql("POST", "search/batch/summaries", { pageIndex: 0, pageSize: 15, sortBy: "CreatedAt", isAscending: false, filters: [] }), "the batch list");
      const list = (r && r.batchSummaries) || [];
      const tb = $("batches").tBodies[0]; tb.replaceChildren();
      for (const b of list) {
        if (!(Number(b.id) > 0)) continue;
        const tr = el("tr", "pickme");
        tr.append(el("td", "", String(b.name || b.id)), el("td", "", b.createdAt ? when(b.createdAt) : ""),
          el("td", "n", String(b.totalItemCount || 0)), el("td", "n" + (b.unidentifiedItemsCount ? " warn" : ""), String(b.unidentifiedItemsCount || 0)),
          el("td", "n", usd(b.totalPrice)));
        tr.onclick = () => {
          if (S.busy || CD || CDC || CDRUN) {   // never switch batches under a running step or a countdown, and say so (Derek, 2026-12-21: a tap during "Checking Live" did nothing and the old batch's messages stayed)
            $("lst").textContent = ""; $("lst").append(el("span", "warn", "Still working on batch " + (S.batch ? S.batch.name : "") + " (see the step below): wait for it to finish, then tap the batch again."));
            return; }
          { const u = unsentGet();
            if (u && Number(b.id) !== u.id && !(SWAP && SWAP.id === Number(b.id) && Date.now() - SWAP.at < 15000)) {
              SWAP = { id: Number(b.id), at: Date.now() };
              $("lst").textContent = ""; $("lst").append(el("span", "err", "Batch " + (u.name || "") + " is filed but NOT sent to TCGplayer yet (red box above). Send it first, or tap this batch again to switch anyway."));
              $("unsentbox").scrollIntoView({ block: "center" }); return; }
            SWAP = null; }
          $("lst").textContent = "Batch " + String(b.name || b.id) + ".";
          [...tb.rows].forEach((x) => x.classList.remove("on")); tr.classList.add("on"); pick({ id: Number(b.id), name: String(b.name || b.id) }); };
        tb.append(tr);
      }
      $("batches").hidden = !tb.rows.length;
      $("lst").textContent = tb.rows.length ? "Tap your batch." : "No batches found.";
    } catch (e) { $("lst").textContent = ""; $("lst").append(el("span", "err", e.message)); }
    $("list").disabled = false;
  };

  // A batch filed in the Pull Sheet but not sent yet (Derek, 2026-12-27: "i forgot to send to tcgplayer and then i
  // proceeded to try and do a new intake"). Remembered in localStorage inUnsent {id, name, as, at} from "filed" until
  // Send reaches the sheet's "moving" mark (from there the Live check owns it) or the sheet says it was sent. While it
  // stands: a box on this page and Home, a "Leave site?" question on closing or leaving, and another batch needs a
  // second tap. Display and a question only: it never sends, files or clears anything.
  const unsentGet = () => { try { const u = JSON.parse(localStorage.getItem("inUnsent") || "null"); return u && typeof u === "object" && u.at ? u : null; } catch (_) { return null; } };
  const unsentPut = (as) => { try { localStorage.setItem("inUnsent", JSON.stringify({ id: S.batch ? Number(S.batch.id) || 0 : 0, name: S.batch ? String(S.batch.name).slice(0, 80) : "", as: String(as || "").slice(0, 40), at: Date.now() })); } catch (_) { /* the page still asks while it is open (S.up) */ } unsentPaint(); };
  const unsentDrop = () => { try { localStorage.removeItem("inUnsent"); } catch (_) { /* shown until dismissed */ } unsentPaint(); };
  let SWAP = null;   // {id, at}: the other batch tapped once while one waits to be sent
  function unsentPaint() {
    const box = $("unsentbox"); if (!box) return;
    const u = unsentGet(); box.replaceChildren(); box.hidden = !u; if (!u) return;
    box.append(el("b", "", "Batch " + (u.name || "(no name)") + " is filed" + (u.as ? " as batch " + u.as : "") + " but NOT sent to TCGplayer."),
      el("span", "", " Its cards are not for sale yet. Finish it before starting another batch."));
    const bar = el("div", "bar lb");
    const go = el("button", "primary", "Finish it: read the upload"), no = el("button", "", "It's handled, hide this");
    go.onclick = () => {
      if (S.busy || CD) return;
      if (S.batch && u.id && Number(S.batch.id) !== Number(u.id)) { $("lst").textContent = ""; $("lst").append(el("span", "err", "Tap batch " + (u.name || "") + " in the list first: the page is on another batch.")); $("lst").scrollIntoView({ block: "center" }); return; }
      if (!S.batch && u.id) { $("s2").hidden = true; S.batch = { id: u.id, name: u.name }; document.querySelectorAll(".bname").forEach((x) => { x.textContent = "batch " + u.name; }); }
      $("rdup").scrollIntoView({ block: "center" }); $("rdup").click();
    };
    no.onclick = unsentDrop;
    bar.append(go, no); box.append(bar);
  }
  window.addEventListener("storage", (e) => { if (e.key === "inUnsent") unsentPaint(); });
  window.addEventListener("beforeunload", (e) => { if (unsentGet() || S.up) { e.preventDefault(); e.returnValue = ""; } });

  // Steps 4-6 belong to one batch: picking another one forgets what they read (the sheet checks the batch again too).
  function resetLater() {
    S.staged = null; S.up = null; ANS = { prompts: {}, asks: {} }; KEPT = null; FIXED = false;
    $("sst").textContent = ""; $("sst").className = ""; $("s3").hidden = true;
    ["gst", "fst", "ust"].forEach((id) => { $(id).textContent = ""; $(id).className = "dim"; });
    ["sttiles", "stdiff", "ask", "fixw", "uptiles", "upflagw", "mvw"].forEach((id) => { $(id).hidden = true; });
    $("flog").replaceChildren(); ulogClear(); $("looked").checked = false; paintUp();
  }
  function pick(b) {
    if (S.batch && S.batch.id !== b.id) { resetLater(); tmReset(); }
    S.batch = b; $("s2").hidden = false;
    document.querySelectorAll(".bname").forEach((x) => { x.textContent = "batch " + b.name; });
    try { S.bins = (JSON.parse(localStorage.getItem("inBins") || "{}")[b.id]) || {}; } catch (_) { S.bins = {}; }
    S.where = null;
    S.mixOpen = {}; S.cw = {}; S.cwSel = {}; S.cwAnchor = 0; S.cwLast = 0; S.cwUnsure = false; S.cwOpen = false; $("cdst").textContent = "";
    $("fix").href = PORTAL + "/batch/" + b.id;
    read();
  }
  // The question a kind of mix-up asks: [what the scan says, the question, order]. Scanned AS the special version first (few cards, the
  // price is the special's), then "could it be the special?". Display only: which cards get which kind is the Pull Sheet's call.
  const MIXQ = {
    first: ["Scanned as 1st Edition", "1st Edition stamp on each?", 1], shadowless: ["Scanned as Shadowless", "No shadow right of the picture?", 1],
    classic: ["Scanned as a Classic Collection reprint", "25th / 30th stamp on each?", 1], ball: ["Scanned with a Ball pattern", "Right pattern on each (Master Ball or Poke Ball)?", 1],
    wc: ["World Championship deck card", "Different back and printed signature?", 1], stamp: ["Scanned as a stamped or special version", "Does each really have it?", 1],
    set: ["Same card printed in more than one set", "Set symbol matches the set?", 2], twin: ["A promo and a set card look the same", "Card number and promo star match?", 2],
    nofirst: ["Scanned as Unlimited", "No 1st Edition stamp on any?", 3], shadow: ["Base Set, scanned as the regular print", "Shadow right of the picture on each? (none = Shadowless)", 3],
    classicalt: ["Scanned as the original", "No 25th / 30th stamp on any? (a stamped reprint exists)", 3], ballalt: ["Scanned as plain reverse holo", "No Poke Ball or Master Ball pattern on any?", 3],
    variant: ["A special version of the card exists", "Is each the plain one? (the special is named on the card)", 3], other: ["Often scanned as a look-alike", "Compare each with the real card", 4],
  };
  const MIX_SHOW = 6;
  const mixGet = () => { let m = null; try { m = JSON.parse(localStorage.getItem("inMixOk") || "{}")[S.batch && S.batch.id]; } catch (_) { /* none */ } m = m && typeof m === "object" ? m : {}; return { ok: m.ok && typeof m.ok === "object" ? m.ok : {}, fix: m.fix && typeof m.fix === "object" ? m.fix : {}, seen: m.seen && typeof m.seen === "object" ? m.seen : {} }; };
  const mixPut = (m) => { try { const all = JSON.parse(localStorage.getItem("inMixOk") || "{}"); const ids = Object.keys(all); if (ids.length > 40) delete all[ids[0]]; all[S.batch.id] = m; localStorage.setItem("inMixOk", JSON.stringify(all)); } catch (_) { /* a note only */ } };
  const binsSave = () => { try { const all = JSON.parse(localStorage.getItem("inBins") || "{}"); all[S.batch.id] = S.bins; localStorage.setItem("inBins", JSON.stringify(all)); } catch (_) { /* kept until the tab closes */ } };

  // ---- step 2: read + check ----
  async function read() {
    if (S.busy) return; S.busy = true; S.where = null;   // a new read asks the box again
    $("s2").hidden = false; $("s3").hidden = true; $("again").disabled = true; $("save").disabled = true; $("go").disabled = true;
    $("rst").textContent = "Reading batch " + S.batch.name + "…"; $("rst").className = "dim";
    // what's on screen always belongs to S.batch: a read that fails leaves nothing of the batch before it
    Object.assign(S, { csv: "", cards: [], flags: [], unid: 0, at: 0, cardsFor: null, pics: {}, cwLast: 0 });
    $("b3").tBodies[0].replaceChildren(); $("flags").replaceChildren(); $("mxg").replaceChildren(); $("mxwrap").hidden = true; $("b3wrap").hidden = true;
    try {
      const id = S.batch.id;
      const info = json(await ql("GET", "batch/" + id), "the batch");
      const text = await ql("POST", "search/batch/" + id + "/matched-items/export", { q: "" });
      const p = inParse(text);
      if (p.why) throw new Error("the export: " + p.why);
      $("rst").textContent = "Checking it in your Pull Sheet…";
      const r = await sheet({ op: "batchcheck", csv: text });
      if (!r.ok) throw new Error("the Pull Sheet: " + r.why);
      // pictures for the review lists: one more read of the scan list. Looking only: a failure leaves the rows as text.
      let pics = {};
      if ((r.flags || []).length) { try { pics = inPics(id, await Promise.race([matchedAll(id), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 8000))])); } catch (_) { pics = {}; } }
      S.pics = pics;
      Object.assign(S, { csv: text, cards: p.cards, flags: r.flags || [], unid: Number(info.unidentifiedCount) || 0, at: Date.now(), cardsFor: id });
      // a bin choice for a card that is no longer bin 3 (or gone) is dropped
      const b3 = new Set(p.cards.filter((c) => c.bin === "3").map((c) => String(c.seq))), all = new Set(p.cards.map((c) => String(c.seq)));
      Object.keys(S.bins).forEach((k) => { if (!b3.has(String(k)) && !/^(bin[12]|pin)$/.test(k) && !(/^x\d+$/.test(k) && all.has(k.slice(1)))) delete S.bins[k]; });
      S.cw = inCondClean(p.cards, S.cw);   // his condition choices stay across a read; the ones the batch now has are done
      $("rst").textContent = "Read " + new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) + "."; $("rst").className = "ok";
      paint();
    } catch (e) { $("rst").textContent = e.message; $("rst").className = "err"; }
    $("again").disabled = false; S.busy = false;
    if (S.cardsFor === S.batch.id) paint();   // again, now that nothing is running: the buttons open
  }
  $("again").onclick = () => S.batch && read();

  // the two pictures large, side by side, while the mouse is on them (Derek, 2027-01-01: "Instead of clicking to expand the view,
  // I want to mouse over to see it"). Enter or a click still opens them for the keyboard; Esc, a click or scrolling puts them away.
  let picBy = "", picQuiet = null;   // how the large view was opened ("hover" or "tap"); where the mouse sat when a scroll closed it
  function picShow(c, box, by) {
    picHide(); picBy = by || "tap";
    const ov = el("div", "picov"); ov.id = "picov";
    const cap = el("div", "picc"); cap.append(el("b", "", c.name), el("span", "", [c.set + " " + c.num, c.printing, c.cond].filter(Boolean).join(" · ")));
    const row = el("div", "picr");
    box.querySelectorAll("figure").forEach((f) => {
      const fg = el("figure", ""), im = document.createElement("img"), src = f.querySelector("img");
      if (!src) return;   // a scan photo that didn't load has no large view
      im.referrerPolicy = "no-referrer"; im.alt = src.alt; im.src = src.src;
      fg.append(im, el("figcaption", "", src.alt === "scan" ? "Your scan" : "Matched to (TCGplayer's picture)")); row.append(fg);
    });
    ov.append(cap, row); ov.classList.add("hov"); document.body.append(ov);   // never takes the mouse, so leaving the small pictures always closes it
  }
  function picHide() { const o = document.getElementById("picov"); if (o) o.remove(); }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") picHide(); });
  // The large pictures cover the page and let the mouse through, so while they are up a click anywhere but the small pictures only
  // puts them away: it can never reach a button or a tick he cannot see. Scrolling puts them away too.
  document.addEventListener("click", (e) => { if (document.getElementById("picov") && !(e.target.closest && e.target.closest(".crpic"))) { picHide(); e.preventDefault(); e.stopPropagation(); } }, true);
  // a scroll puts it away and it stays away until the mouse itself moves: the next row sliding under a still mouse must not black out the page
  let mx = -1, my = -1;
  document.addEventListener("mousemove", (e) => { mx = e.clientX; my = e.clientY; }, true);
  document.addEventListener("scroll", () => { if (document.getElementById("picov")) picQuiet = { x: mx, y: my }; picHide(); }, true);
  const picStill = (e) => !!picQuiet && e.clientX === picQuiet.x && e.clientY === picQuiet.y;
  let CDC = null;   // the countdown before condition changes are sent
  let CDR = null;   // the Conditions rows as drawn for this read
  let CDRUN = false;   // condition changes are being sent and checked
  const condOff = () => locked() || !!CDC || CDRUN || !S.batch || S.bins.pin === "1" || S.cardsFor !== S.batch.id;
  let GATE = () => {};   // step 3's buttons, set again when the spot arrives
  let SUM = () => {};   // step 3's one-line summary, drawn again when the spot arrives
  function paint() {
    picHide();   // the rows are redrawn: a large view whose small pictures are gone would never hear the mouse leave
    if (!S.batch) { $("s2").hidden = true; $("s3").hidden = true; return; }   // "Start the next batch": nothing picked yet
    const C = S.cards, by = {}; C.forEach((c) => { by[c.seq] = c; });
    $("bname").textContent = "Batch " + S.batch.name + " · " + C.length + " scans";
    const pos = inPositions(C, S.bins, topNow()), tot = inTotals(C, S.bins);
    const b3 = C.filter((c) => c.bin === "3");
    const flags = S.flags.filter((f) => by[f.seq] && inBin(by[f.seq], S.bins) !== "out");   // undecided bin 3 cards show, to help decide
    const tile = (k, v) => { const t = el("div", "tile"); t.append(el("div", "k", k), el("div", "v", v)); return t; };
    $("tiles").replaceChildren(tile("Cards kept", String(tot.cards)), tile("Listing value", usd(tot.value)),
      tile("Common mix-ups", String(flags.filter((f) => f.mix).length)), tile("To look at", String(flags.filter((f) => !f.mix).length)),
      tile("Bin 3", String(b3.length)), tile("Not identified", String(S.unid)));
    // which bins go into this intake (Derek, 2027-01-01): both unless he unticks one; shown when the batch has cards in both
    const inBins = ["1", "2"].filter((b) => C.some((c) => c.bin === b)), bp = $("binpick"); const pinned = S.bins.pin === "1";
    ["1", "2"].forEach((b) => { if (inSkip(S.bins, b) && !inBins.includes(b) && !pinned) delete S.bins["bin" + b]; });   // a left-out bin with no cards left is no choice any more
    bp.hidden = inBins.length < 2 && !inBins.some((b) => inSkip(S.bins, b)); bp.replaceChildren();
    if (!bp.hidden) {
      bp.append(el("span", "dim", "In this intake:"));
      for (const b of inBins) {
        const n = C.filter((c) => c.bin === b).reduce((k, c) => k + c.qty, 0), lab = el("label", "tick" + (inSkip(S.bins, b) ? " off" : "")), x = el("input"); x.type = "checkbox"; x.checked = !inSkip(S.bins, b); x.disabled = locked() || pinned; x.dataset.bin = b;
        x.onchange = () => { if (locked() || pinned || S.cardsFor !== S.batch.id) return paint(); if (x.checked) delete S.bins["bin" + b]; else S.bins["bin" + b] = "out"; binsSave(); paint(); };
        lab.append(x, el("span", "", "Bin " + b + " · " + n + " card" + (n === 1 ? "" : "s") + (inSkip(S.bins, b) ? " · left out" : ""))); bp.append(lab);
      }
      const skipped = inBins.filter((b) => inSkip(S.bins, b));
      if (pinned) bp.append(el("span", "dim", "This batch was pushed with these bins, so they can't change now."));
      if (skipped.length) bp.append(el("span", "warn", "Bin " + skipped.join(" and ") + " is not pushed, saved or listed. Rescan those cards as their own batch later."));
    }
    const blk = blkOf(S.bins), blk0 = inBlock(C, S.bins, S.unid);   // unsent condition changes are said in the Conditions bar, not above the list
    $("block").hidden = !blk0; $("block").className = "callout" + (S.unid ? " stop" : ""); $("block").textContent = blk0;

    // bin 3
    $("b3wrap").hidden = !b3.length; $("b3n").textContent = b3.length ? "(" + b3.length + ")" : "";
    const tb3 = $("b3").tBodies[0]; tb3.replaceChildren();
    for (const c of b3.slice().sort((a, b) => a.seq - b.seq)) {
      const tr = el("tr"), cell = el("td"), wrap = el("span", "pick");
      [["1", "Bin 1"], ["2", "Bin 2"], ["out", "Leave out"]].forEach(([v, t]) => {
        const lab = el("label", S.bins[c.seq] === v ? "on" : ""), r = el("input");
        r.type = "radio"; r.name = "b" + c.seq; r.checked = S.bins[c.seq] === v;
        r.disabled = locked() || inSkip(S.bins, v);
        r.onchange = () => { if (locked() || S.cardsFor !== S.batch.id) return paint(); S.bins[c.seq] = v; binsSave(); paint(); };
        lab.append(r, document.createTextNode(t)); wrap.append(lab);
      });
      cell.append(wrap);
      tr.append(el("td", "n", String(c.seq)), el("td", "", c.name), el("td", "", c.set + " · " + c.num), el("td", "", c.cond + " " + c.printing),
        el("td", "n", usd(c.price)), cell, el("td", "n", pos[c.seq] ? "Bin " + inBin(c, S.bins) + " #" + pos[c.seq] : "–"));
      tb3.append(tr);
    }
    // Bin 3 on top (Derek, 2026-12-30): the kept pile goes on its bin's stack as it is, instead of card by card at scan spots
    const sv3 = b3Saved();
    $("b3top").checked = b3Top(); $("b3top").disabled = locked();
    $("b3how").textContent = (b3Top()
      ? "Keep the pile in the order it came out of bin 3 and lay it face up on top of the stack. The last bin 3 card scanned becomes #1."
      : "Off: each bin 3 card goes back at its own scan spot in the stack.") +
      // the spots on screen follow how the batch was SAVED, never a switch flipped afterwards (review, 2026-12-30)
      (sv3 !== undefined && sv3 !== b3Top() ? " This batch is saved with the pile " + (sv3 ? "on top" : "at scan spots") + ", and the spots shown follow that. Save again (step 3) to change it." : "");

    // Common mix-ups, then the other checks (Derek, 2026-12-26). Redrawn 2026-12-27 ("way too text-heavy ... too hard to skim", "the
    // overflagging for base and unlimited seems like it will be a problem"): one question a KIND of check with its cards under it, so 12
    // Unlimited cards are one question and one tap, not 12 rows of sentences. The sheet says which kind (f.mk); a script without it gives
    // one group with its sentences. Ticks are a note for Derek only (localStorage inMixOk): nothing here changes a card or blocks a step.
    const cardRow = (f, note, tags) => {
      const c = by[f.seq], bin = inBin(c, S.bins), r = el("div", "cr");
      const where = el("div", "crw"), card = el("div", "crc");
      where.append(el("b", "", pos[c.seq] ? "#" + pos[c.seq] : "–"), el("span", bin ? "" : "warn", bin ? "Bin " + bin : "Bin 3"));
      where.title = "from the front of its bin · scan " + c.seq;
      card.append(el("b", "", c.name), el("span", "dim", [c.set + " " + c.num, c.printing, c.cond].filter(Boolean).join(" · ")));
      if (note) card.append(el("span", "crn", note));
      (tags || []).forEach((t) => card.append(el("span", "tag", t)));
      r.dataset.seq = c.seq; r.dataset.bin = bin ? "Bin " + bin : "Bin 3 (choose)"; r.dataset.pos = pos[c.seq] ? "#" + pos[c.seq] : "";
      r.append(where);
      const pc = (S.pics || {})[c.seq];
      if (pc && (pc.scan || pc.cat)) {
        // your scan beside TCGplayer's picture of the card it was matched to; a picture that won't load is taken out
        const box = el("button", "crpic"); box.type = "button"; box.setAttribute("aria-label", "Your scan and the card it was matched to, large while the mouse is on them");
        [[pc.scan, "scan"], [pc.cat, "matched"]].forEach(([u, lab]) => {
          if (!u) return;
          const fg = el("figure", ""), im = document.createElement("img");
          im.loading = "lazy"; im.referrerPolicy = "no-referrer"; im.alt = lab;
          // the scan is fetched signed in and says so when it can't load (2026-12-30: only the stock picture showed); the catalog picture is a plain one
          if (lab === "scan") ccScanInto(im, u); else { im.src = u; im.onerror = () => { fg.remove(); if (!box.querySelector("img, .noscan")) { box.remove(); r.classList.remove("haspic"); } }; }
          fg.append(im, el("figcaption", "", lab)); box.append(fg);
        });
        // a real mouse only: a finger has no hover, and its made-up "mouse left" would close the view just before the tap landed on what was under it (review, 2027-01-01)
        const over = (e) => { if (e.pointerType !== "mouse" || picStill(e) || (document.getElementById("picov") && picBy === "hover")) return; picQuiet = null; picShow(c, box, "hover"); };
        box.onpointerenter = over; box.onpointermove = over;
        box.onpointerleave = (e) => { if (e.pointerType === "mouse" && picBy === "hover") picHide(); };
        // a tap, Enter or Space opens it and the next one closes it; a mouse click while it is up from the mouse leaves it be
        box.onclick = (e) => { e.stopPropagation(); if (!document.getElementById("picov")) picShow(c, box, "tap"); else if (picBy === "tap") picHide(); };
        r.append(box); r.classList.add("haspic");
      }
      r.append(card, el("div", "crp", c.price ? usd(c.price) : "no price"));
      return r;
    };
    // Conditions (Derek, 2027-01-01: scan a few piles in one go, then set each pile's condition here instead of ticking
    // cards in Scan & Identify). One quiet line until he opens it. Choices are kept on the page (S.cw) until the gold
    // button sends them; nothing here changes TCGplayer by itself.
    {
      // off: nothing here can be picked while a step runs, after a push, during the countdown or while changes are being sent and checked
      const want = inCondClean(C, S.cw), nw = Object.keys(want).length, pinned = S.bins.pin === "1", off = locked() || pinned || !!CDC || CDRUN;
      const mix = inCondMix(C, S.bins, want), short = (k) => IN_COND_SHORT[k] || k;
      $("cdwrap").hidden = !C.length;
      $("cdline").textContent = mix.line + (nw ? " after your " + nw + " change" + (nw === 1 ? "" : "s") : "");
      $("cdwarn").hidden = !mix.warn; $("cdwarn").textContent = mix.warn;
      // the same card in two conditions: he pulls by sifting to the first copy he sees, so this is the one to avoid
      const tw = inCondTwins(C, S.bins, want), tb = $("cdtw"); tb.hidden = !tw.length; tb.replaceChildren();
      if (tw.length) {
        tb.append(el("b", "", tw.length === 1 ? "The same card is in this batch in two conditions" : tw.length + " cards are in this batch in two conditions"),
          el("p", "note", "When you pull, the first copy you reach may be the wrong condition. Leave one copy out (rescan it with another batch), or give both the same condition."));
        for (const t of tw) {
          const row = el("div", "twr"); row.append(el("b", "", t.name), el("span", "dim", [t.set + " " + t.num, t.printing].filter(Boolean).join(" · ")));
          for (const c of t.cards) {
            const one = el("span", "twc"), b = el("button", "sm", "Leave this copy out"); b.type = "button"; b.disabled = off; b.dataset.out = c.seq;
            b.onclick = () => { if (condOff()) return; if (c.bin === "3") S.bins[c.seq] = "out"; else S.bins["x" + c.seq] = "out"; binsSave(); paint(); };
            one.append(el("span", "tag", short(inCondOf(c, want))), el("span", "", (pos[c.seq] ? "#" + pos[c.seq] + " in Bin " + inBin(c, S.bins) : "Bin 3") + " · scan " + c.seq), b); row.append(one);
          }
          tb.append(row);
        }
      }
      // single cards he left out here, with a way back
      const outs = C.filter((c) => S.bins["x" + c.seq] === "out"), ob = $("cdout"); ob.hidden = !outs.length; ob.replaceChildren();
      if (outs.length) {
        ob.append(el("span", "dim", "Left out of this intake:"));
        for (const c of outs) {
          const b = el("button", "sm", "Put back"); b.type = "button"; b.disabled = off; b.dataset.back = c.seq;
          b.onclick = () => { if (condOff()) return; delete S.bins["x" + c.seq]; binsSave(); paint(); };
          ob.append(el("span", "twc", ""), el("span", "", c.name + " · " + short(c.cond) + " · scan " + c.seq), b);
        }
        ob.append(el("span", "warn", "Take " + (outs.length === 1 ? "it" : "them") + " out of the stack. Not pushed, saved or listed."));
      }
      const dd = $("cdd"); dd.open = !!S.cwOpen;
      // The rows are built once per read and kept: only each row's condition cell is redrawn when he picks. Nothing above the list
      // appears or goes when he picks (the red box, the left-out line, the button and the status all sit below it, the button bar
      // stuck to the bottom of the window), and every row has its height from the start, so the list never moves under the mouse.
      // Several cards at once (Derek, 2027-01-01: "i need to be able to quickly select multiple cards at once. could be a shift
      // click like on spreadsheets"): a click on a row ticks it, Shift+click ticks every card from the last ticked one to this
      // one, and the buttons in the bar at the bottom give all the ticked cards one condition. It replaces the "also the N
      // scanned after" button, which gave wrong piles when he marked several piles before sending. Ticking sends nothing.
      const list = $("cdl"), canPick = (c) => inCondCan(c) && inBin(c, S.bins) !== "out";
      Object.keys(S.cwSel).forEach((q) => { const c = by[q]; if (!S.cwOpen || off || !c || !canPick(c)) delete S.cwSel[q]; });
      if (!S.cwSel[S.cwAnchor]) S.cwAnchor = 0;   // Shift+click only ever runs from a row he can see ticked
      const pick = (seq, shift) => {
        if (condOff()) return;
        const ok = C.filter(canPick).map((c) => c.seq).sort((a, b) => a - b);
        if (ok.indexOf(seq) < 0) return;
        if (shift && S.cwAnchor && ok.indexOf(S.cwAnchor) >= 0 && S.cwAnchor !== seq) { const lo = Math.min(seq, S.cwAnchor), hi = Math.max(seq, S.cwAnchor); ok.forEach((q) => { if (q >= lo && q <= hi) S.cwSel[q] = 1; }); }
        else if (S.cwSel[seq]) delete S.cwSel[seq]; else S.cwSel[seq] = 1;
        S.cwAnchor = S.cwSel[seq] ? seq : 0; paint();
      };
      const setSel = (cond) => {
        if (condOff() || IN_CONDS.indexOf(cond) < 0) return;
        const o = Object.assign({}, S.cw); Object.keys(S.cwSel).forEach((q) => { o[q] = cond; });
        S.cw = inCondClean(C, o); S.cwSel = {}; S.cwAnchor = 0; S.cwUnsure = false; $("cdst").textContent = ""; paint();
      };
      if (!S.cwOpen) { list.replaceChildren(); CDR = null; }
      else {
        const sorted = C.slice().sort((a, b) => a.seq - b.seq);
        const key = [S.batch.id, S.at, Object.keys(S.pics || {}).length, JSON.stringify(S.bins), topNow()].join("|");
        if (!CDR || CDR.key !== key) {
          CDR = { key, cells: {} }; list.replaceChildren();
          for (const c of sorted) {
            const r = cardRow({ seq: c.seq }), cell = el("div", "crp cdc"), out = inBin(c, S.bins) === "out"; r.replaceChild(cell, r.lastChild);
            r.querySelector(".crc .dim").textContent = [c.set + " " + c.num, c.printing].filter(Boolean).join(" · ");   // the condition is the control on the right
            r.querySelector(".crw span").textContent = "scan " + c.seq + (out ? " · left out" : "");   // every message here names the scan number
            if (out) r.classList.add("outc");
            const tick = document.createElement("input"); tick.type = "checkbox"; tick.className = "cdk"; tick.dataset.tick = c.seq; tick.setAttribute("aria-label", "Select " + c.name + ", scan " + c.seq);
            r.querySelector(".crw").prepend(tick);
            r.addEventListener("mousedown", (e) => { if (e.shiftKey && !e.target.closest("select")) e.preventDefault(); });   // Shift+click must not select the page's text
            r.addEventListener("click", (e) => { if (e.target.closest("select, button, a")) return; pick(c.seq, e.shiftKey); });   // a click on the tick box itself: paint() sets the box from his selection
            CDR.cells[c.seq] = { r, cell, tick }; list.append(r);
          }
        }
        for (const c of sorted) {
          const { r, cell, tick } = CDR.cells[c.seq], now = inCondOf(c, want), out = inBin(c, S.bins) === "out"; cell.replaceChildren();
          r.classList.toggle("chg", !!want[c.seq]); r.classList.toggle("sel", !!S.cwSel[c.seq]); r.classList.toggle("pk", !off && canPick(c));
          tick.checked = !!S.cwSel[c.seq]; tick.disabled = off || !canPick(c);
          // two copies in one scan, or a condition outside the five: said on the row, never sent
          if (!inCondCan(c)) { cell.append(el("span", "dim", (c.qty !== 1 ? c.qty + " copies · " : "") + (IN_COND_SHORT[c.cond] || c.cond) + " · change in Scan & Identify")); continue; }
          const sel = el("select"); sel.setAttribute("aria-label", "Condition of " + c.name); sel.dataset.cond = c.seq; sel.disabled = off || out;
          IN_CONDS.forEach((k) => { const o = el("option", "", k); o.value = k; o.selected = k === now; sel.append(o); });
          sel.onchange = () => {
            if (condOff()) return paint();
            if (S.cwSel[c.seq] && Object.keys(S.cwSel).length > 1) { setSel(sel.value); const a2 = list.querySelector('select[data-cond="' + c.seq + '"]'); if (a2) a2.focus(); return; }   // a pick on a ticked row is a pick for all the ticked rows
            S.cw = inCondFill(C, S.cw, c.seq, sel.value, false, S.bins);
            S.cwLast = c.seq; S.cwUnsure = false; $("cdst").textContent = ""; paint();
            const again = list.querySelector('select[data-cond="' + c.seq + '"]'); if (again) again.focus();
          };
          if (want[c.seq]) cell.append(el("span", "dim", "was " + short(c.cond)));
          cell.append(sel);
        }
      }
      // the ticked cards: one row of buttons in the bar at the bottom of the window, in reach wherever he is in the list
      const nsel = Object.keys(S.cwSel).length, sb = $("cdsel"); sb.hidden = !nsel;
      if (nsel) {
        // the scans it covers are named, so one stray tick far up the list shows before he picks
        const qs = Object.keys(S.cwSel).map(Number).sort((a, b) => a - b);
        $("cdseln").textContent = nsel + " selected (scan " + qs[0] + (nsel > 1 ? " to " + qs[nsel - 1] : "") + "): set to";
        sb.querySelectorAll("button[data-set]").forEach((b) => { b.disabled = off; b.onclick = () => setSel(b.dataset.set); });
        $("cdselx").onclick = () => { S.cwSel = {}; S.cwAnchor = 0; paint(); };
      }
      $("cdbar").hidden = !nw && !$("cdst").textContent && !nsel;
      $("cdgo").hidden = !nw; $("cdundo").hidden = !nw; $("cdgo").disabled = locked() || pinned || CDRUN; $("cdundo").disabled = off;
      if (!CDC) $("cdgo").textContent = "Change " + nw + " condition" + (nw === 1 ? "" : "s") + " in Scan & Identify";
      $("cdpin").hidden = !pinned || !S.cwOpen;
    }
    const mixes = flags.filter((f) => f.mix && by[f.seq]), rest = flags.filter((f) => !f.mix && by[f.seq]);
    // a card sits in ONE group: the cards that share the same set of checks (a Base Set Unlimited holo asks three things; asking them
    // in three lists showed it three times). The group asks its questions once, the cards follow.
    const groups = Object.create(null);
    for (const f of mixes) {
      if (!by[f.seq]) continue;
      const mk0 = Array.isArray(f.mk) ? f.mk.filter((m) => Array.isArray(m) && typeof m[0] === "string").slice(0, 8) : [];
      const mk = (mk0.length ? mk0 : [["other", String(f.mix).split("; ").join(" · ")]]).map((m) => [Object.hasOwn(MIXQ, m[0]) ? m[0] : "other", String(m[1] || "").slice(0, 160)]);
      mk.sort((x, y) => MIXQ[x[0]][2] - MIXQ[y[0]][2] || (x[0] < y[0] ? -1 : 1));
      const k = [...new Set(mk.map((m) => m[0]))].join("+");
      (groups[k] = groups[k] || { kinds: k.split("+"), cards: [] }).cards.push({ f, note: mk.map((m) => m[1]).filter(Boolean).join(" · ") });
    }
    const price = (x) => (by[x.f.seq] || {}).price || 0, ord = (k) => Math.min(...groups[k].kinds.map((q) => MIXQ[q][2]));
    const keys = Object.keys(groups).sort((a, b) => (ord(a) - ord(b)) || (Math.max(...groups[b].cards.map(price)) - Math.max(...groups[a].cards.map(price))));
    // A check belongs to a CARD, not to a group (Derek, 2027-01-01: "once i validate cards, they sdhoulnt show up again if i
    // 're-read' the batch (which ahppens after i fix those cards on tcgp)"). What he checked is kept per scan as the card it
    // was then (TCGplayer's id for card + condition + printing, its name, set and number) and the questions it was asked. After
    // Read again the same card stays checked; a scan that is now another card, condition or printing, or is asked something
    // new, shows again. A "wrong" mark is kept the same way, so a card he fixed is no longer marked wrong and asks to be checked.
    const mo = mixGet(), sig = (k) => groups[k].cards.map((x) => x.f.seq).sort((a, b) => a - b).join(",");
    const kOf = {}; keys.forEach((k) => groups[k].cards.forEach((x) => { kOf[x.f.seq] = k; }));
    const cs = (seq) => { const c = by[seq] || {}; return [c.name, c.set, c.num, c.printing, kOf[seq]].join("|"); };   // not the condition (or the id, which holds it): a mix-up is about which card it is, and the page's own condition change must not un-check a pile
    let moved = false;   // a tick from before this change becomes checks on its cards, once
    Object.keys(mo.ok).forEach((k) => { if (groups[k] && mo.ok[k] === sig(k)) { groups[k].cards.forEach((x) => { if (!mo.fix[x.f.seq]) mo.seen[x.f.seq] = cs(x.f.seq); }); delete mo.ok[k]; moved = true; } });
    if (moved) mixPut({ ok: mo.ok, fix: mo.fix, seen: Object.assign({}, mo.seen) });
    Object.keys(mo.seen).forEach((q) => { if (!kOf[q] || mo.seen[q] !== cs(q)) delete mo.seen[q]; });
    Object.keys(mo.fix).forEach((q) => { if (!kOf[q] || (mo.fix[q] !== 1 && mo.fix[q] !== cs(q))) delete mo.fix[q]; });
    const isDone = (k) => groups[k].cards.some((x) => mo.seen[x.f.seq]) && groups[k].cards.every((x) => mo.seen[x.f.seq] || mo.fix[x.f.seq]);
    const nfix = mixes.filter((f) => mo.fix[f.seq]).length, nok = keys.filter(isDone).length;
    $("mxwrap").hidden = !mixes.length; $("mxn").textContent = "(" + mixes.length + (mixes.length === 1 ? " card" : " cards") + " in " + keys.length + (keys.length === 1 ? " group)" : " groups)");
    $("mxsum").textContent = (nok ? nok + " of " + keys.length + " groups checked. " : "Cards that share the same checks are one group: look at them, then tick the group. ") +
      (nfix ? nfix + " card(s) marked wrong: fix them in Scan & Identify, then Read again." : "Tap a card that is wrong to mark it. Nothing is changed for you.");
    $("mxsum").className = "note" + (nfix ? " warn" : "");
    $("mxg").replaceChildren(...keys.map((k) => {
      const G = groups[k], g = G.cards.slice().sort((a, b) => price(b) - price(a)), done = isDone(k), box = el("div", "mxg" + (done ? " done" : "")), head = el("div", "mxh"), ttl = el("div", "mxq");
      const wrong = g.filter((x) => mo.fix[x.f.seq]).length, had = done ? 0 : g.filter((x) => mo.seen[x.f.seq]).length, same = g.length > 1 && g[0].note && g.every((x) => x.note === g[0].note);
      box.dataset.k = k;
      G.kinds.forEach((q) => ttl.append(el("b", "", MIXQ[q][1])));
      ttl.append(el("span", "dim", (G.kinds.length === 1 ? MIXQ[G.kinds[0]][0] + " · " : "") + g.length + (g.length === 1 ? " card" : " cards") + (same ? " · " + g[0].note : "") + (wrong ? " · " + wrong + " marked wrong" : "") + (had ? " · " + had + " already checked" : "")));
      const btn = el("button", "sm mxok", done ? "✓ Checked · undo" : (wrong === g.length ? "Marked wrong" : (wrong || had ? "The rest look right" : (g.length === 1 ? "Looks right" : "All look right"))));
      btn.disabled = !done && wrong === g.length;   // nothing left to call right: fix them in Scan & Identify, then Read again
      btn.onclick = () => {
        const m = mixGet(); delete m.ok[k];
        G.cards.forEach((x) => { if (done) delete m.seen[x.f.seq]; else if (!mo.fix[x.f.seq]) m.seen[x.f.seq] = cs(x.f.seq); });
        mixPut(m); paint();
      };
      head.append(ttl, btn); box.append(head);
      g.splice(0, g.length, ...g.filter((x) => mo.fix[x.f.seq] || !mo.seen[x.f.seq]));   // checked cards leave; the ones marked wrong stay in sight
      if (!g.length) return box;
      const open = done || S.mixOpen[k] || g.length <= MIX_SHOW + 1, list = el("div", "crl");
      (open ? g : g.slice(0, MIX_SHOW)).forEach((x) => {
        const r = cardRow(x.f, same ? "" : x.note, x.f.rest ? String(x.f.rest).split("; ") : []);
        if (mo.fix[x.f.seq]) { r.classList.add("fix"); r.querySelector(".crp").append(el("span", "tag bad", "wrong")); }
        r.tabIndex = 0; r.setAttribute("role", "button"); r.title = "Tap if this card was scanned wrong";
        const tog = () => { const m = mixGet(); if (mo.fix[x.f.seq]) delete m.fix[x.f.seq]; else m.fix[x.f.seq] = cs(x.f.seq); mixPut(m); paint(); };
        r.onclick = tog; r.onkeydown = (e) => { if (e.target === r && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); tog(); } };
        list.append(r);
      });
      box.append(list);
      if (!open) { const more = el("button", "sm", "show " + (g.length - MIX_SHOW) + " more"); more.onclick = () => { S.mixOpen[k] = 1; paint(); }; box.append(more); }
      return box;
    }));
    $("fln").textContent = "(" + rest.length + ")";
    $("flags").replaceChildren(...rest.map((f) => cardRow(f, "", String(f.rest || f.why || "").split("; ").filter(Boolean))));
    if (!rest.length) $("flags").append(el("div", "dim", "Nothing to look at."));

    // step 3
    $("s3").hidden = false;
    whereSync(blk);
    SUM = () => {
      $("savesum").textContent = blk ? "Can't go yet: " + blk
        : "Saves " + tot.cards + " card(s) to Batch Import" + (tot.out ? " (" + tot.out + " cop" + (tot.out === 1 ? "y" : "ies") + " left out)" : "") + ", pushes them to Staged (only if Staged is empty), checks the copies and files the batch. Nothing goes Live until you press Send in step 6.";
    }; SUM();
    GATE = () => {   // the gold button waits for the spot: a pick he has not seen is never sent as his answer (review, 2027-01-01)
      const finding = !!S.where && (S.where.state === "load" || S.where.state === "wait");
      $("save").disabled = !!blk || locked(); $("go").disabled = !!blk || locked() || finding;
    }; GATE();
    document.querySelectorAll("button[data-all]").forEach((b) => { b.disabled = locked() || inSkip(S.bins, b.dataset.all); });
  }
  // ---- where the batch goes in the box (2027-01-01): asked from the Pull Sheet once per count + condition, read only ----
  // S.where = { key, state: "load" | "ok" | "none", w, pick, note }. pick = a batch number as text, or "new".
  const WHERE_WAIT = 25000;
  function whereSync(blk) {
    const box = $("where"), ask = blk ? null : inWhereAsk(S.cards, S.bins);
    box.hidden = false;   // always there in step 3, so the gold button under it never moves
    if (!ask) { const h = el("div", "wh"); h.append(el("b", "", "Where it goes")); box.replaceChildren(h, el("span", "dim", "Shown once the batch above can go.")); return; }
    const key = S.batch.id + "|" + ask.n + "|" + ask.conds.join("|") + "|" + ask.sig;
    if (!S.where || S.where.key !== key || S.where.state === "wait") {
      // never asked mid-run: the pick in use stays as it is, and a batch still being read is asked about once the read is done
      if (locked()) { if (!S.where) S.where = { key, state: "wait" }; wherePaint(ask); return; }
      const me = S.where = { key, state: "load" };
      // a sheet that is slow to answer never holds the button: after 25 s the sheet's own question comes back instead
      setTimeout(() => { if (S.where !== me || me.state !== "load") return; me.state = "none"; me.note = "The Pull Sheet is slow to say where this goes, so it will ask the batch number when it files."; wherePaint(ask); SUM(); GATE(); }, WHERE_WAIT);
      sheet({ op: "intakewhere", conds: ask.conds, n: ask.n, cards: ask.cards }).then((r) => {
        if (S.where !== me || me.state !== "load") return;   // the count or the batch changed while it ran, or it took too long
        const w = inWhereRead(r, ask.n);
        if (w) { me.state = "ok"; me.w = w; me.pick = w.options.length ? String(w.options[0].batch) : "new"; }
        else { me.state = "none"; me.note = r && r.why === "unknown request" ? "Your Pull Sheet's script is older than this page, so it will ask the batch number when it files." : "The Pull Sheet didn't say where this goes" + (r && r.why ? " (" + String(r.why).slice(0, 90) + ")" : "") + ". It will ask the batch number when it files."; }
        wherePaint(ask); SUM(); GATE();
      });
    }
    wherePaint(ask);
  }
  function wherePaint(ask) {
    const box = $("where"), W = S.where; if (!W) return;
    const head = el("div", "wh"); head.append(el("b", "", "Where it goes"), el("span", "", ask.n + " card" + (ask.n === 1 ? "" : "s") + " · " + ask.conds.join(" + ")));
    box.replaceChildren(head);
    if (W.state === "load" || W.state === "wait") { box.append(el("span", "dim", "Finding the spot in your box…")); return; }
    if (W.state !== "ok") { box.append(el("span", "dim", W.note || "The Pull Sheet will ask the batch number when it files.")); return; }
    const w = W.w, row = (pick, rec) => {
      const lab = el("label", W.pick === pick ? "on" : ""), x = el("input"); x.type = "radio"; x.name = "where"; x.value = pick; x.checked = W.pick === pick; x.disabled = locked();
      x.onchange = () => { if (locked()) return wherePaint(ask); W.pick = pick; wherePaint(ask); SUM(); };
      const ln = el("span", "", inWhereLine(w, pick)); ln.title = ln.textContent; lab.append(x, ln); if (rec) lab.append(el("span", "rec", "Suggested")); return lab;
    };
    w.options.slice(0, 2).forEach((o, i) => box.append(row(String(o.batch), i === 0)));
    box.append(row("new", !w.options.length));
    if (w.why && !w.options.length) box.append(el("span", "warn", w.why.charAt(0).toUpperCase() + w.why.slice(1) + "."));
    else if (!w.options.length) box.append(el("span", "dim", "No older batch " + (ask.conds.length === 1 ? "of " + ask.conds[0] + " cards" : "these mixed cards may share") + " has room in its column."));
  }
  // only a spot found for the batch on screen, with the cards it has now, is ever used as an answer
  const whereNow = () => { const a = S.batch && S.where && S.where.state === "ok" ? inWhereAsk(S.cards, S.bins) : null;
    return a && S.where.key === S.batch.id + "|" + a.n + "|" + a.conds.join("|") + "|" + a.sig ? S.where : null; };

  // a step is running, or the one button's chain is between steps: bins and step 3 stay as they were when it started
  function locked() { return !!(S.busy || S.chain); }
  /** What stops step 3: the batch's own reasons, then condition choices that are not in Scan & Identify yet. */
  function blkOf(bins) {
    const n = Object.keys(inCondClean(S.cards, S.cw)).length;
    return inBlock(S.cards, bins, S.unid) || (n ? n + " condition change" + (n === 1 ? " is" : "s are") + " not in Scan & Identify yet: press the gold button under Conditions, or Undo." : "");
  }
  // Bin 3 pile on top of the stack: on unless he switched it off (kept in this browser)
  function b3Top() { try { return localStorage.getItem("inB3Top") !== "0"; } catch (_) { return true; } }
  $("b3top").onchange = () => { if (locked()) return paint(); try { localStorage.setItem("inB3Top", $("b3top").checked ? "1" : "0"); } catch (_) { /* stays on */ } paint(); };
  /** What a save asks of the sheet for bin 3, and the check that the sheet did it: an older script ignores b3top and would
   *  file the pile at its scan spots while this page shows it on top. */
  // how THIS batch was last saved from this browser (true = pile on top); undefined = not saved here yet
  function b3Saved() { try { const m = JSON.parse(localStorage.getItem("inB3Mode") || "{}"); return S.batch && typeof m[S.batch.id] === "boolean" ? m[S.batch.id] : undefined; } catch (_) { return undefined; } }
  function b3Mark(id, on) { try { const m = JSON.parse(localStorage.getItem("inB3Mode") || "{}"); const ks = Object.keys(m); if (ks.length > 60) delete m[ks[0]]; m[id] = !!on; localStorage.setItem("inB3Mode", JSON.stringify(m)); } catch (_) { /* the switch stands */ } }
  function topNow() { const sv = b3Saved(); return sv !== undefined ? sv : b3Top(); }
  /** After a save: note how the sheet filed the pile. An older script ignores b3top and has ALREADY saved at scan spots, so
   *  the page says so, shows scan spots and turns the switch off; it never shows spots the sheet didn't file. -> true when old. */
  function b3After(id, b3, r) {
    const old = !!(b3.want && r.moved !== b3.want);
    b3Mark(id, !!b3.want && !old);
    if (old) { try { localStorage.setItem("inB3Top", "0"); } catch (_) { /* this batch is marked anyway */ } }
    return old;
  }
  function b3Ask(bins) { const kept = Object.keys(inSaveBins(S.cards, bins)).length; return b3Top() && kept ? { b3top: true, want: kept } : { want: 0 }; }
  const B3_OLD = "Your Pull Sheet's script is older than this page and can't put the bin 3 pile on top, so this batch is saved with bin 3 cards at their scan spots. The switch is now off and the spots shown are scan spots.";

  document.querySelectorAll("button[data-all]").forEach((b) => {
    b.onclick = () => { if (locked() || S.cardsFor !== S.batch.id) return; S.cards.filter((c) => c.bin === "3").forEach((c) => { S.bins[c.seq] = b.dataset.all; }); binsSave(); paint(); };
  });

  // ---- Conditions: send his choices to Scan & Identify (Derek, 2027-01-01: "I think it's okay for the intake page to change
  // conditions on my behalf in a way that's really easy"). On his button, after a countdown he can cancel, before anything is
  // pushed: the batch must still read as reviewed, each scan is sent with the version TCGplayer has now, TCGplayer's answer
  // must confirm every one, and the batch is read again so what is on screen is what Scan & Identify holds.
  const COND_WAIT = window.__inCondWait || 5, COND_GAP = window.__inCondGap || 1500;
  $("cdd").addEventListener("toggle", async () => {
    if ($("cdd").open === !!S.cwOpen) return;
    S.cwOpen = $("cdd").open; paint();
    // the scans beside the cards help find where a pile starts: one read of the scan list, looking only
    if (S.cwOpen && S.batch && S.cardsFor === S.batch.id && !Object.keys(S.pics || {}).length && !S.busy) {
      const id = S.batch.id;
      try { const pics = inPics(id, await Promise.race([matchedAll(id), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 8000))])); if (S.batch && S.batch.id === id && S.cardsFor === id) { S.pics = pics; paint(); } } catch (_) { /* rows stay text */ }
    }
  });
  $("cdundo").onclick = () => {
    if (locked() || CDC || CDRUN) return;
    const unsure = S.cwUnsure; S.cw = {}; S.cwSel = {}; S.cwAnchor = 0; S.cwLast = 0; S.cwUnsure = false; $("cdst").textContent = ""; paint();
    if (unsure) read();   // changes were sent and not all shown: what Scan & Identify holds is read fresh before step 3 opens
  };
  $("cdgo").onclick = () => {
    const say = (t, c) => { $("cdst").textContent = t; $("cdst").className = c || "dim"; };
    if (CDC) { clearInterval(CDC.t); CDC = null; say("Cancelled. Nothing was changed."); paint(); return; }
    if (locked() || CD || CDRUN || !S.batch || S.cardsFor !== S.batch.id || S.bins.pin === "1") return;
    if (!Object.keys(inCondClean(S.cards, S.cw)).length) return;
    if (Date.now() - S.at > STALE_MS) return say("Read more than 15 minutes ago: press Read again first.", "err");
    let n = COND_WAIT; const id = S.batch.id, at = S.at;
    const tick = () => { $("cdgo").textContent = "Cancel (changing in " + n + "…)"; };
    say("");
    CDC = { t: setInterval(() => {
      n--; if (n > 0) return tick();
      clearInterval(CDC.t); CDC = null;
      if (!S.batch || S.batch.id !== id || S.cardsFor !== id || S.at !== at || locked()) { say("Stopped: the batch was read again or changed during the countdown. Nothing was changed.", "err"); paint(); return; }
      condRun();
    }, 1000) };
    paint(); tick();   // the pickers lock for the countdown: what he confirmed is what goes
  };
  const COND_MAX_ONE = 200;
  async function condRun() {
    const say = (t, c) => { $("cdst").textContent = t; $("cdst").className = c || "dim"; };
    const batch = S.batch, id = batch.id, want = inCondClean(S.cards, S.cw), total = Object.keys(want).length;
    if (!total || locked() || CDRUN || S.bins.pin === "1") return;
    let sent = false, why = "";
    CDRUN = true; S.busy = true; S.cwLast = 0; S.cwSel = {}; S.cwAnchor = 0;
    try {
      paint(); ["again", "list", "go", "save"].forEach((x) => { $(x).disabled = true; });
      if (pushMarkAt(id)) throw new Error("this page pushed this batch to Staged at " + clock(pushMarkAt(id)) + ", so its conditions can't change here any more.");
      await navigator.locks.request("pu-apply", { ifAvailable: true }, async (lock) => {
        if (!lock) throw new Error("a Price update or a Send is running right now.");
        say("Reading the batch again…");
        if ((await ql("POST", "search/batch/" + id + "/matched-items/export", { q: "" })) !== S.csv) throw new Error("the batch changed since you reviewed it: press Read again and look it over.");
        const plan = inCondPlan(S.cards, want, await matchedAll(id));
        if (plan.why) throw new Error(plan.why + ".");
        say("Changing " + nf(plan.updates.length) + " condition" + (plan.updates.length === 1 ? "" : "s") + " in Scan & Identify…");
        sent = true;
        // all at once first (TCGplayer's call takes a list); if it won't take a list, the batch is read again and what is left
        // goes one scan at a time, the way its own page was seen to send it
        let left = plan.updates, soft = "";
        for (let i = 0; i < left.length && !soft; i += 50) {
          const part = left.slice(i, i + 50);
          try { soft = inCondDone(json(await qlCond(id, part), "TCGplayer's answer"), part); } catch (e) { soft = e.message; }
        }
        if (soft) {
          // only "I don't take this request" or an answer that leaves scans out leads to one at a time: sign-in, too many requests and
          // server trouble stop here
          const http = /HTTP (\d+)/.exec(soft);
          if (http && [400, 404, 405, 413, 422].indexOf(Number(http[1])) < 0) throw new Error(soft);
          if (/refused \d+ of/.test(soft)) throw new Error(soft + ".");
          say("Checking what changed…");
          const items = await matchedAll(id), by = {}; items.forEach((it) => { by[Number(it && it.sequenceId)] = it; });
          const nowCards = S.cards.map((c) => { const it = by[c.seq]; return it && want[c.seq] && it.condition === want[c.seq] ? Object.assign({}, c, { cond: it.condition, id: String(it.productConditionId) }) : c; });
          const p2 = inCondPlan(nowCards, want, items);
          left = p2.updates || [];
          if (p2.why && p2.why !== "no condition to change") throw new Error(p2.why + ".");
          if (left.length > COND_MAX_ONE) throw new Error("TCGplayer didn't take the changes as a list, and " + nf(left.length) + " one at a time is too many for this page: change them in Scan & Identify.");
          for (let i = 0; i < left.length; i++) {
            say("Changing one at a time: " + (i + 1) + " of " + left.length + "…");
            const one = [left[i]], w1 = inCondDone(json(await qlCond(id, one), "TCGplayer's answer"), one);
            if (w1) { const c = S.cards.find((x) => by[x.seq] && Number(by[x.seq].batchItemId) === left[i].batchItemId); throw new Error(w1 + (c ? " (scan " + c.seq + ", " + c.name + ")" : "") + "."); }
          }
        }
      });
    } catch (e) { why = e.message; }
    if (!sent) { S.busy = false; CDRUN = false; ["again", "list"].forEach((x) => { $(x).disabled = false; }); say("Stopped: " + why + " Nothing was changed.", "err"); paint(); return; }
    // what Scan & Identify holds now decides, not the answers above. Its list can lag a moment: look at the export a few times, then
    // read the batch in full once.
    try {
      say("Reading the batch again to check…");
      for (let i = 0; i < 6 && !why; i++) {
        const p = inParse(await ql("POST", "search/batch/" + id + "/matched-items/export", { q: "" }));
        if (p.cards && !Object.keys(inCondClean(p.cards, want)).length) break;
        await new Promise((res) => setTimeout(res, COND_GAP));
      }
    } catch (_) { /* the full read below says what it can */ }
    S.busy = false; ["again", "list"].forEach((x) => { $(x).disabled = false; });
    $("sst").textContent = "";   // a Batch Import saved before this no longer matches the batch
    if (S.batch === batch) await read();
    CDRUN = false;
    if (S.batch !== batch) { paint(); return; }
    const leftN = S.cardsFor === id ? Object.keys(inCondClean(S.cards, S.cw)).length : -1;
    S.cwUnsure = leftN !== 0;
    if (leftN === 0) say("✓ " + nf(total) + " condition" + (total === 1 ? "" : "s") + " changed in Scan & Identify. The batch is read fresh: prices and ids follow the new conditions.", "ok");
    else if (leftN < 0) say("The changes were sent" + (why ? ", then it stopped: " + why : "") + ", but the batch couldn't be read again. Press Read again to see what Scan & Identify holds.", "err");
    else say((why ? "Stopped: " + why + " " : "") + nf(total - leftN) + " of " + nf(total) + " changed. " + nf(leftN) + " still show the old condition: they keep your choice here, so press the button again, or change them in Scan & Identify.", "err");
    paint();
  }

  // ---- step 3: save ----
  $("save").onclick = async () => {
    if (locked() || !S.batch || S.cardsFor !== S.batch.id) return;
    const blk = blkOf(S.bins);
    if (blk) { $("sst").textContent = blk; $("sst").className = "err"; return; }
    if (Date.now() - S.at > STALE_MS) { $("sst").textContent = "Read more than 15 minutes ago: press Read again first (you may have fixed cards since)."; $("sst").className = "err"; return; }
    $("save").disabled = true; $("sst").textContent = "Writing Batch Import…"; $("sst").className = "dim";
    const b3 = b3Ask(S.bins);
    const forSheet = inSheetCsv(S.csv, S.cards, S.bins);
    if (S.bins.pin === "1") { $("sst").textContent = "This batch was already pushed to Staged. Use the gold button to go on with it."; $("sst").className = "err"; $("save").disabled = false; return; }
    if (forSheet == null) { $("sst").textContent = "Stopped: the left-out bin's cards couldn't be marked in the batch. Press Read again."; $("sst").className = "err"; $("save").disabled = false; return; }
    const r = await sheet(Object.assign({ op: "batchsave", csv: forSheet, bins: inSaveBins(S.cards, S.bins), batch: S.batch.name, sid: String(S.batch.id) }, b3.b3top ? { b3top: true } : {}));
    if (!r.ok) { $("sst").textContent = "Not saved: " + r.why; $("sst").className = "err"; $("save").disabled = false; return; }
    if (b3After(S.batch.id, b3, r)) { $("sst").textContent = "Saved. " + B3_OLD + " Next: push to Staged in Scan & Identify."; $("sst").className = "err"; $("save").disabled = false; paint(); return; }
    $("sst").className = "ok";
    $("sst").textContent = "✓ Batch Import holds batch " + S.batch.name + ": " + r.rows + " scans" + (r.kept ? ", " + r.kept + " bin 3 kept" + (r.moved ? " on top of the stack" : "") : "") +
      (r.left ? ", " + r.left + " scan" + (r.left === 1 ? "" : "s") + " left out" : "") + (r.backedUp ? ". The " + r.backedUp + " row(s) it held are in Batch Import backup." : ".") +
      " Next: push to Staged in Scan & Identify.";
    $("save").disabled = false; paint();   // the spots now follow how it was saved
  };

  // ---- step 3, one button (Derek, 2026-12-21: "some of these steps don't require me ... couldn't 3, 4, and 5 be merged
  // together?"; decision card "Yes, one button"): save to Batch Import, push the kept scans to Staged, Get Staged, File.
  // The push is the only thing here that changes TCGplayer, and only Staged: it runs on his click, only when Staged is
  // empty, only for the batch exactly as he reviewed it, and its own report must say every card landed in Staged.
  const PUSH_GAP = window.__inPushGap || 1500, PUSH_LOOKS = 80;
  async function matchedAll(id) {
    const all = [];
    for (let page = 1; page <= 30; page++) {
      const r = json(await ql("POST", "search/batch/" + id + "/matched-items", { page, pageSize: 100, q: "", sortColumn: "sequenceId", sortDirection: "desc" }), "the batch's scans");
      const rs = (r && r.results) || []; all.push(...rs);
      const total = Number(r && (r.totalResults != null ? r.totalResults : r.meta && r.meta.totalCount));
      if (!rs.length || !(total > all.length)) return all;
    }
    throw new Error("the batch has more scans than this page reads (3,000)");
  }
  // A push this page asked for is remembered for 30 minutes (per scan batch, written before the request goes out), so a second
  // press, a reload or another tab never pushes again while Staged is still empty: TCGplayer fills Staged some seconds later.
  const PUSH_HOLD = 30 * 60e3;
  const pushMarks = () => { try { const m = JSON.parse(localStorage.getItem("inPushAt") || "{}"); return m && typeof m === "object" ? m : {}; } catch (_) { return {}; } };
  const pushMarkAt = (id) => { const t = Number(pushMarks()[id]) || 0; return Date.now() - t < PUSH_HOLD ? t : 0; };
  const pushMark = (id) => { const m = pushMarks(), now = Date.now(); Object.keys(m).forEach((k) => { if (now - Number(m[k]) > PUSH_HOLD) delete m[k]; }); m[id] = now; localStorage.setItem("inPushAt", JSON.stringify(m)); };
  const clock = (t) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  async function goRun() {
    if (locked() || CD || !S.batch || S.cardsFor !== S.batch.id) return;
    const say = (t, c) => { $("sst").textContent = t; $("sst").className = c || "dim"; };
    const BINS = JSON.parse(JSON.stringify(S.bins));   // the choices as they are now, for the plan, the save and the check
    const blk = blkOf(BINS);
    if (blk) return say(blk, "err");
    if (Date.now() - S.at > STALE_MS) return say("Read more than 15 minutes ago: press Read again first (you may have fixed cards since).", "err");
    const batch = S.batch, id = batch.id;
    let sent = false, skip = false, saved = false, saving = false;
    const free = () => { S.busy = false; ["again", "list", "getst", "file"].forEach((x) => { $(x).disabled = false; }); paint(); };
    S.busy = true; S.chain = true; ["go", "save", "again", "list", "getst", "file"].forEach((x) => { $(x).disabled = true; }); paint();
    try {
      if (pendingRound()) throw new Error("a price update is still waiting to be logged (Price update page: Check Live again).");
      if (liveBg) { say("Waiting for the last batch to show on Live first (can take a few minutes)…"); await liveDone(); }
      await navigator.locks.request("pu-apply", { ifAvailable: true }, async (lock) => {
        if (!lock) throw new Error("a Price update or another Send is running right now.");
        say("Reading the batch again…");
        const info = json(await ql("GET", "batch/" + id), "the batch");
        if (Number(info.unidentifiedCount) > 0) throw new Error(info.unidentifiedCount + " scan(s) are not identified now: press Read again.");
        if ((await ql("POST", "search/batch/" + id + "/matched-items/export", { q: "" })) !== S.csv) throw new Error("the batch changed since you reviewed it: press Read again and look it over.");
        const plan = inPushPlan(S.cards, BINS, await matchedAll(id));
        const mark = pushMarkAt(id);
        say("Reading Staged…");
        const st = await readStaged();
        if (st.length) {
          const chk = inStagedCheck(st, S.cards, BINS);
          if ((chk.block || chk.diff.length) && mark) throw new Error("Staged holds " + nf(st.length) + " card(s) that are not exactly this batch, and this page pushed the batch at " + clock(mark) + ", so the push may still be landing. Don't push and don't clear Staged: wait a minute, then press Get Staged in step 4.");
          if (chk.block || chk.diff.length) throw new Error("Staged isn't empty: it holds " + nf(st.length) + " card(s) that are not exactly this batch. Finish or clear what's in Staged on TCGplayer's Pricing page first.");
          skip = true;   // exactly this batch is already there (pushed by hand, or by an earlier try): don't push again
        } else if (mark) throw new Error("this page already pushed this batch at " + clock(mark) + " and Staged doesn't show it yet. Don't push again: wait a minute, then press Get Staged in step 4. (If Staged still reads empty after 10 minutes, look up 2 or 3 of the cards in your Live inventory before doing anything else.)");
        else if (plan.why) throw new Error(plan.pushed ? plan.why + " and Staged is empty, so the batch may already be Live. Look up 2 or 3 of its cards in your Live inventory first. Only if they are NOT there (you cleared Staged yourself), push it in Scan & Identify, then press Get Staged in step 4." : plan.why + ".");
        say("Writing Batch Import…");
        // push:true = the sheet refuses, writing nothing, a scan batch that already went to Live (or whose Send never reported back)
        saving = true;
        const b3 = b3Ask(BINS);
        const forSheet = inSheetCsv(S.csv, S.cards, BINS);
        if (forSheet == null) throw new Error("the left-out bin's cards couldn't be marked in the batch: press Read again.");
        const r = await sheet(Object.assign({ op: "batchsave", csv: forSheet, bins: inSaveBins(S.cards, BINS), batch: batch.name, sid: String(id) }, skip ? {} : { push: true }, b3.b3top ? { b3top: true } : {}));
        if (!r.ok) throw new Error("the Pull Sheet said no: " + r.why + (/[.!?]$/.test(r.why) ? "" : "."));
        saved = true;
        if (b3After(id, b3, r)) throw new Error(B3_OLD + " Press the button again to go on that way.");
        if (skip) return;
        if (r.pushOk !== true) throw new Error("your Pull Sheet's script is older than this page, so it can't check this batch before a push: paste the newest script and deploy a New version, or push in Scan & Identify yourself and press Get Staged.");
        const pre = json(await ql("POST", "batch/" + id + "/push/presale-summary", { isPushAll: true }), "the pre-push check");
        if (pre.presaleEnabled || Number(pre.presaleBatchItems) > 0) throw new Error("this batch has presale cards: push it in Scan & Identify yourself, then press Get Staged in step 4.");
        // the last looks before the one write: the batch still reads as reviewed, Staged is still empty, no push is on record
        if ((await ql("POST", "search/batch/" + id + "/matched-items/export", { q: "" })) !== S.csv) throw new Error("the batch changed while this ran: press Read again and look it over.");
        if ((await readStaged()).length) throw new Error("Staged was filled just now by something else.");
        if (pushMarkAt(id)) throw new Error("another tab of this page pushed this batch just now: press Get Staged in step 4.");
        if (!plan.ids.every((x) => Number.isInteger(x) && x > 0)) throw new Error("a scan has no usable id.");
        say("Pushing " + nf(plan.ids.length) + " card(s) to Staged…");
        pushMark(id); sent = true;
        // from here this batch's bins are settled: the ticks lock, so the other bin can't be run from the same batch by ticking
        // it later (review, 2027-01-01: that would send cards to Live that the sheet never filed). He rescans it as its own batch.
        S.bins.pin = "1"; binsSave();
        const pushId = Number(json(await qlPush(id, plan.ids), "the push").batchPushId);
        if (!(pushId > 0)) throw new Error("TCGplayer didn't say the push started.");
        let d = null;
        for (let i = 0; i < PUSH_LOOKS; i++) {
          await new Promise((res) => setTimeout(res, PUSH_GAP));
          d = json(await ql("GET", "batch/" + id + "/push/" + pushId), "the push's progress");
          if (d && d.pushComplete === true) break;
        }
        const why = inPushDone(d, plan.ids.length);
        if (why) throw new Error(why + ".");
      });
    } catch (e) {
      say("Stopped: " + e.message + (sent ? " The push to Staged had started, so DON'T push again: press Get Staged in step 4, which says exactly what Staged holds. Nothing was filed and nothing is Live."
        : saved ? " Batch Import is saved; nothing was pushed." : saving ? " Nothing was pushed (Batch Import may or may not have been saved)." : " Nothing was saved or pushed."), "err");
      S.chain = false; free();
      return;
    }
    free();   // S.chain stays set: bins and step 3 stay locked until the chain ends
    say("✓ Batch Import saved. " + (skip ? "Staged already held exactly this batch, so nothing was pushed." : "Pushed to Staged.") + " Checking Staged…", "ok");
    if (S.batch !== batch) { S.chain = false; paint(); return; }
    const got = await stagedRun(skip ? 1 : 20, BINS, !skip);
    if (!got) {
      S.chain = false; paint();
      say("✓ Batch Import saved" + (skip ? "" : " and the batch pushed to Staged") + ", but the Staged check stopped (see step 4). Nothing was filed and nothing is Live. Don't push again and don't clear Staged.", "warn");
      return;
    }
    say("✓ Batch Import saved, " + (skip ? "Staged already held this batch" : "pushed to Staged") + ", Calculate! filled. Filing…", "ok");
    await fileStart();
    S.chain = false; paint();
    if (/^✓/.test($("fst").textContent)) say("✓ Saved, " + (skip ? "already in Staged" : "pushed to Staged") + ", checked and filed. Look over step 6, then Send.", "ok");
    else say("✓ Saved, " + (skip ? "already in Staged" : "pushed to Staged") + " and checked. Step 5 needs you (below).", "ok");
  }
  $("go").onclick = () => { goRun(); };

  // ---- step 4: Staged -> Calculate! (reads TCGplayer, writes the sheet) ----
  const STAGED_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadStagedInventoryExportCSV?type=Pricing";
  const LIVE_URL = "https://store.tcgplayer.com/Admin/Pricing/DownloadMyExportCSV?type=Pricing";
  const PRICING_URL = "https://store.tcgplayer.com/admin/pricing";
  const COUNTDOWN = 5;
  const LIVE_WAIT0 = [8000, 10, 30000];   // first look, more looks, gap (Live lags a move)
  async function readPx(url, what, quiet) {   // quiet: the background Live readout is not time you wait
    const tm = quiet ? (f) => f() : tcgTimed;
    const r = await tm(() => fetch(url, { credentials: "include", cache: "no-store", signal: quiet ? AbortSignal.timeout(90000) : undefined }));
    if (!r.ok) throw new Error("couldn't read " + what + " (HTTP " + r.status + ")");
    const p = inPxRows(await tm(() => r.text()), what);
    if (p.why) throw new Error(p.why);
    return p.rows;
  }
  const readStaged = () => readPx(STAGED_URL, "the Staged export");
  const nf = (n) => Number(n).toLocaleString("en-US");
  const tile = (k, v) => { const t = el("div", "tile"); t.append(el("div", "k", k), el("div", "v", v)); return t; };
  // a price update that went Live but isn't logged yet reads Calculate!: never replace it under it
  const pendingRound = () => { try { return !!JSON.parse(localStorage.getItem("puPend") || "null"); } catch (_) { return false; } };

  /** Get Staged: reads Staged, checks it against the batch, has the sheet put it in Calculate!. -> true when it did.
   *  tries > 1 (right after this page's own push): Staged's export can trail the push by a few seconds, so look again. */
  // own = called right after this page's own push: Staged's export can trail the push, and it must then hold exactly the batch
  async function stagedRun(tries, bins, own) {
    bins = bins || S.bins;
    if (S.busy) return false;
    let done = false;
    S.busy = true; $("getst").disabled = true; $("gst").className = "dim"; $("gst").textContent = "Reading Staged…";
    $("stdiff").hidden = true; S.staged = null; S.up = null; paintUp();
    try {
      if (pendingRound()) throw new Error("a price update is still waiting to be logged (Price update page: Check Live again). Getting Staged replaces Calculate!, which that log reads. Nothing was changed.");
      let raw, px, st, chk;
      for (let i = 0; i < (tries || 1); i++) {
        if (i) await new Promise((r) => setTimeout(r, PUSH_GAP));
        const r0 = await fetch(STAGED_URL, { credentials: "include", cache: "no-store" });
        if (!r0.ok) throw new Error("couldn't read the Staged export (HTTP " + r0.status + ")");
        raw = await r0.text(); px = inPxRows(raw, "the Staged export");
        if (px.why) throw new Error(px.why);
        st = px.rows; chk = inStagedCheck(st, S.cards, bins);
        if (!chk.block && !(own && chk.diff.length)) break;
      }
      $("sttiles").hidden = false;
      $("sttiles").replaceChildren(tile("Cards in Staged", nf(chk.cards)), tile("Copies", nf(chk.copies)), tile("Batch keeps", chk.batch == null ? "(sheet checks)" : nf(chk.batch)), tile("Listing value", usd(chk.value)));
      const tb = $("stdiff").tBodies[0]; tb.replaceChildren();
      chk.diff.slice(0, 40).forEach((d) => { const tr = el("tr"); tr.append(el("td", "", d.id), el("td", "n", String(d.batch)), el("td", "n warn", String(d.staged))); tb.append(tr); });
      $("stdiff").hidden = !chk.diff.length;
      if (own && (chk.block || chk.diff.length)) throw new Error("Staged doesn't show the batch exactly as pushed yet (" + nf(chk.copies) + " copies in Staged, the batch keeps " + (chk.batch == null ? "?" : nf(chk.batch)) +
        (chk.diff.length ? "; " + chk.diff.length + " card(s) differ, listed below" : "") + "). Don't push again and don't clear Staged: wait a minute and press Get Staged. If it still differs then, a card was changed or refused: fix that card in Scan & Identify, Clear Staged and start step 3 again.");
      if (chk.block) throw new Error(chk.block);
      $("gst").textContent = "Putting it in Calculate!…";
      const r = await sheet({ op: "stagedsave", csv: raw, batch: S.batch ? S.batch.name : "" });
      if (!r.ok) throw new Error("the Pull Sheet: " + r.why);
      S.staged = st;
      $("gst").className = "ok";
      $("gst").textContent = "✓ Calculate! holds Staged" + (r.batch ? " for batch " + r.batch : "") + ": " + nf(r.rows) + " cards, " + nf(r.copies) + " copies" + (chk.diff.length ? " (" + chk.diff.length + " card(s) differ from the scan: step 5 will ask you to pair them)" : "") + ". Next: step 5, File this batch." + (r.note ? " Note: " + r.note : "");
      done = true;
    } catch (e) { $("gst").className = "err"; $("gst").textContent = e.message; }
    S.busy = false; $("getst").disabled = false;
    return done;
  }
  $("getst").onclick = () => { stagedRun(1); };

  // ---- step 5: File the batch = New batch (2) run in the Pull Sheet, its questions asked here ----
  // The sheet answers "ask" (a question, nothing written yet), "stopped" (its message, maybe Fix Intake rows) or "filed".
  let WHERE_SENT = null;   // the spot sent as the batch answer in this filing, to check what the sheet then did
  let ANS = { prompts: {}, asks: {} }, KEPT = null, FIXED = false;   // KEPT: the answers of the run that stopped at Fix Intake, sent again with the pairings
  const FIX_ACTS = ["Use staged row", "Remove from batch", "Leave"];
  const flog = (t, cls) => $("flog").append(el("li", cls || "", t));
  const showMsgs = (msgs) => (msgs || []).forEach((m) => {
    const lines = (m.lines || []).filter((l) => !/^Next: |"Run Notes" tab$/.test(l));
    flog([m.title].concat(lines).filter(Boolean).join(" · "), /⛔/.test(m.title) ? "err" : /⚠/.test(m.title) ? "warn" : "");
    (m.details || []).slice(0, 40).forEach((d) => flog(d, "dim"));
  });
  function showAsk(a) {
    const box = $("ask"); box.replaceChildren(el("b", "", a.title));
    (a.lines || []).forEach((l) => box.append(el("div", "", l)));
    const bar = el("div", "bar");
    const go = (fn) => { fn(); box.hidden = true; fileRun(); };
    if (a.kind === "text") {
      const inp = el("input"); inp.type = "text"; inp.inputMode = "numeric"; inp.maxLength = 5; inp.placeholder = "blank = new batch"; inp.id = "askin";
      const b = el("button", "main", "OK"); b.id = "askok";
      b.onclick = () => { const v = inp.value.trim(); if (!/^\d{0,5}$/.test(v)) { inp.focus(); return; } go(() => { ANS.prompts[a.id] = v; }); };
      inp.onkeydown = (e) => { if (e.key === "Enter") b.click(); };
      bar.append(inp, b);
    } else (a.options || []).forEach((o) => {
      const b = el("button", o === "YES" || o === "OK" ? "main" : "", o === "YES" ? "Yes" : o === "OK" ? "OK" : o === "NO" ? "No" : "Stop"); b.dataset.ans = o;
      b.onclick = () => { if (o === "CANCEL") { box.hidden = true; ANS = { prompts: {}, asks: {} }; $("fst").className = "dim"; $("fst").textContent = "Stopped: nothing was added."; return; } go(() => { ANS.asks[a.id] = o; }); };
      bar.append(b);
    });
    box.append(bar); box.hidden = false;
    const f = box.querySelector("input"); if (f) f.focus();
  }
  function showFix(fix) {
    const tb = $("fixt").tBodies[0]; tb.replaceChildren();
    fix.rows.forEach((r) => {
      const tr = el("tr"); tr.dataset.seq = String(r[2]);
      const act = el("select"); FIX_ACTS.forEach((x) => { const o = el("option", "", x); o.value = x; act.append(o); }); act.value = FIX_ACTS.indexOf(r[0]) >= 0 ? r[0] : "Leave";
      const st = el("select"); const none = el("option", "", "(pick a Staged row)"); none.value = ""; st.append(none);
      fix.options.forEach((x) => { const o = el("option", "", x); o.value = x; st.append(o); }); st.value = fix.options.indexOf(r[4]) >= 0 ? r[4] : "";
      const a = el("td"), b = el("td"); a.append(act); b.append(st);
      tr.append(el("td", "n", String(r[2])), el("td", "", r[3]), el("td", r[1] === "Sure" ? "" : "warn", r[1]), a, b); tb.append(tr);
    });
    $("fixn").textContent = "(" + fix.rows.length + ")"; $("fixw").hidden = false;
  }
  async function fileRun(fixes) {
    if (S.busy) return;
    S.busy = true; $("file").disabled = true; $("fixgo").disabled = true; $("fst").className = "dim"; $("fst").textContent = "Filing in the Pull Sheet (up to a few minutes)…";
    const sent = ANS;
    const r = await sheet(fixes ? { op: "intakerun", answers: ANS, fixes, costs: "later" } : { op: "intakerun", answers: ANS, costs: "later" });
    if (r && r.ok && r.state === "filed" && r.costsDue === true) costsMark();
    if (fixes) FIXED = true;
    S.busy = false; $("file").disabled = false; $("fixgo").disabled = false;
    if (!r.ok) {
      ANS = { prompts: {}, asks: {} }; $("fst").className = "err";
      $("fst").textContent = r.why === "unknown request" ? "Your Pull Sheet's script is older than this page: paste the newest script and deploy a New version."
        : /couldn't reach|no answer|timed out/i.test(r.why) ? "No answer from the Pull Sheet. It may still be running: wait 2 minutes, then press File this batch again (a batch already filed is not filed twice)."
        : "the Pull Sheet: " + r.why;
      return;
    }
    if (r.state === "ask") {
      if (FIXED) { $("flog").replaceChildren(); $("fixw").hidden = true; showMsgs(r.msgs); }   // the pairings are applied to Batch Import; the question comes after
      // the batch question is answered with the spot he picked in step 3, once; if the sheet asks it again, he answers it himself
      const W = whereNow();
      if (W && r.ask.kind === "text" && /^Intake batch( #|$)/.test(String(r.ask.id)) && !(r.ask.id in ANS.prompts) && !WHERE_SENT) {
        WHERE_SENT = { w: W.w, pick: W.pick }; ANS.prompts[r.ask.id] = W.pick === "new" ? "" : String(W.pick);
        return fileRun();
      }
      $("fst").textContent = FIXED ? "Pairings applied. One question before the cards are added:" : "One question first (nothing is written yet):"; showAsk(r.ask); return;
    }
    ANS = { prompts: {}, asks: {} }; $("flog").replaceChildren(); $("fixw").hidden = true;
    KEPT = r.state === "stopped" && r.fix && !r.filed ? sent : null;
    showMsgs(r.msgs);
    if (r.note) flog(r.note, "warn");
    if (r.state === "filed") {
      $("fst").className = "ok"; $("fst").textContent = "✓ " + (r.again ? "Already filed" : "Filed") + " as batch " + String(r.as).replace(/^0+(?=\d)/, "") + ". Reading the upload…";
      if (r.again) (r.where || []).forEach((l) => flog(l));
      // the sheet numbers the block itself: say so plainly when that is not the spot shown in step 3
      if (WHERE_SENT && !r.again && !inWhereFiled(WHERE_SENT.w, WHERE_SENT.pick, r.as)) flog("⚠ Filed as " + String(r.as).replace(/^0+(?=\d)/, "") + ", which is not the spot shown in step 3 (" + inWhereLine(WHERE_SENT.w, WHERE_SENT.pick).split(" · ").slice(0, 3).join(", ") + "). Use the numbers on this line: they are what the sheet wrote.", "warn");
      unsentPut(String(r.as).replace(/^0+(?=\d)/, ""));
      $("rdup").click();
      return;
    }
    $("fst").className = "err";
    $("fst").textContent = r.filed ? "The cards are in Locations, but the upload wasn't built. Press File this batch again." : r.fix ? "Stopped: nothing added. Pair the cards below, then Apply and file." : "Stopped: nothing was added.";
    if (r.fix && !r.filed) showFix(r.fix);
  }
  const fileStart = () => { $("ask").hidden = true; ANS = { prompts: {}, asks: {} }; FIXED = false; WHERE_SENT = null; return fileRun(); };
  $("file").onclick = () => { fileStart(); };
  $("fixgo").onclick = () => {
    const fixes = [...$("fixt").tBodies[0].rows].map((tr) => { const s = tr.querySelectorAll("select"); return { seq: tr.dataset.seq, action: s[0].value, staged: s[1].value }; });
    const bad = fixes.find((f) => f.action === "Use staged row" && !f.staged);
    if (bad) { $("fst").className = "err"; $("fst").textContent = "Scan #" + bad.seq + ": pick its Staged row, or choose Remove from batch."; return; }
    ANS = KEPT || { prompts: {}, asks: {} }; fileRun(fixes);
  };

  // ---- step 6: the batch upload -> Clear Staged, upload, Move to Live (after review + countdown) ----
  let CD = null;
  // Step 6 says one plain thing first (Derek, 2026-12-27: "it feels like a console log that a human wouldn't read"): what is happening, or
  // how it ended and whether anything is his to do. Every line still goes to #ulog, folded under it. A stop stays up until the next run.
  let RES = "", RWARN = [];
  function resPaint(t, cls) {
    const nm = S.batch ? "Batch " + S.batch.name : "This batch", set = (st, h, x) => { RES = st; $("sres").hidden = false; $("sres").dataset.st = st; $("sresh").textContent = h; $("srest").textContent = x; $("snext").hidden = st !== "done" && st !== "sentwarn"; };
    if (cls === "err") return set("stop", "Stopped", String(t).replace(/^Stopped( before Move to Live was asked)?: /, ""));
    if (RES === "stop") return;
    if (cls === "warn") { RWARN.push(String(t)); $("udet").open = true; if (RES === "done" || RES === "sentwarn") set("sentwarn", nm + " is sent, but look at this", RWARN.join(" ")); else set("warn", "Look at this", RWARN.join(" ")); return; }
    if (/^Done here/.test(t)) {
      if (RWARN.length) return set("sentwarn", nm + " is sent, but look at this", RWARN.join(" "));   // a warning during the run is never folded under a green "sent"
      return set("done", nm + " is sent", "TCGplayer took it. Nothing more for you to do: the line at the top of the page turns to a ✓ once Live shows the cards (a few minutes).");
    }
    if (/^Check only: nothing was sent/.test(t)) return set("ok", "Check passed. Nothing was sent.", "TCGplayer reads every card and copy exactly as the upload. Press Send when you are ready.");
    if (/^Cancelled/.test(t)) return set("ok", "Cancelled", "Nothing was sent.");
    if (RES === "done" || RES === "sentwarn" || RES === "warn") return;
    set("work", S.sending ? "Sending " + nm.replace(/^B/, "b") + "…" : "Checking…", String(t).replace(/…$/, ""));
  }
  function ulogClear() { $("ulog").replaceChildren(); RES = ""; RWARN = []; $("sres").hidden = true; $("sresh").textContent = ""; $("srest").textContent = ""; $("snext").hidden = true; $("udet").open = false; }
  function ulog(t, cls) { $("ulog").append(el("li", cls || "", t)); resPaint(t, cls); }
  // "Start the next batch": a clean page (Derek: "some information from the previous intake still persists"). The sent batch stays as its
  // one line at the top; its Live check runs on. Nothing is read or sent by this.
  $("snext").onclick = () => {
    if (S.busy || S.sending || CD) return;
    resetLater(); tmReset(); ulogClear();
    Object.assign(S, { batch: null, csv: "", cards: [], flags: [], unid: 0, at: 0, cardsFor: null, bins: {}, mixOpen: {}, where: null });
    document.querySelectorAll(".bname").forEach((x) => { x.textContent = ""; });
    $("flags").replaceChildren(); $("mxg").replaceChildren(); $("mxwrap").hidden = true; $("b3").tBodies[0].replaceChildren(); $("b3wrap").hidden = true;
    paint(); scrollTo(0, 0); $("list").click();
  };
  function lockUp(on) { S.busy = on; ["getst", "rdup", "updry", "list", "again", "save", "go", "file", "fixgo"].forEach((id) => { $(id).disabled = on; }); if (!on) paintUp(); }
  window.addEventListener("beforeunload", (e) => { if (S.busy && CD == null && S.sending) { e.preventDefault(); e.returnValue = ""; } });
  const bakGet = () => { try { return JSON.parse(localStorage.getItem("inStagedBak") || "null"); } catch (_) { return null; } };
  // the strip under the top bar: this batch beside what is Live now (display only)
  const mixItems = (U) => U.items.map((i) => ({ sku: i.id, line: i.line, market: i.mk, dl: i.dl, price: i.p, qty: i.q }));
  function paintUp() {
    const U = S.up;
    if (self.MIX) MIX.next("batch", S.batch && S.batch.name ? "Batch " + S.batch.name : "This batch", U ? mixItems(U) : null);
    $("bakdl").hidden = !bakGet();
    const ready = !!U && (!U.flags.length || $("looked").checked);
    $("updry").disabled = S.busy || !U; if (!CD) $("upgo").disabled = S.busy || !ready;
    if (!U) { $("upplan").textContent = ""; return; }
    $("upplan").textContent = ready ? "Send clears Staged (it holds exactly this batch), uploads these " + nf(U.items.length) + " cards (" + nf(U.copies) + " copies, " + usd(U.value) + ") and moves them to Live."
      : "Tick that you've looked at the " + U.flags.length + " flagged price(s) to send.";
  }
  $("looked").onchange = paintUp;

  $("rdup").onclick = async () => {
    if (S.busy) return;
    S.up = null; $("uptiles").hidden = true; $("upflagw").hidden = true; $("looked").checked = false; ulogClear();
    $("ust").className = "dim"; $("ust").textContent = "Reading the upload and Staged…"; $("rdup").disabled = true;
    try {
      $("mvw").hidden = true; $("mvchk").checked = false; $("mvgo").disabled = true; S.mvPrint = "";
      const r = await sheet({ op: "intakeupload" });
      if (!r.ok && r.moving && r.print) { S.mvPrint = String(r.print); S.mvIds = Array.isArray(r.ids) ? r.ids.map(String) : []; $("mvw").hidden = false; }
      if (!r.ok && r.sent) unsentDrop();   // the sheet has this batch as sent or moving: nothing is waiting for Send
      if (!r.ok) throw new Error("the Pull Sheet: " + r.why);
      if (!r.print) throw new Error("your Pull Sheet's script is older than this page: paste the newest script and deploy a New version.");
      const st = await readStaged();
      if (!st.length) throw new Error("Staged is empty: this batch may already be Live (check the Pricing page), or push it to Staged again.");
      const U = inUploadPlan(r.head, r.rows, st);
      if (U.why) throw new Error("not sent: " + U.why + ". Press Get Staged again if you pushed again.");
      Object.assign(U, { tab: r.tab, rows: r.rows, staged: st, at: Date.now(), print: String(r.print) });
      S.up = U;
      $("uptiles").hidden = false;
      $("uptiles").replaceChildren(tile("Cards", nf(U.items.length)), tile("Copies", nf(U.copies)), tile("Listing value", usd(U.value)), tile("To look at", String(U.flags.length)));
      const tb = $("upflags").tBodies[0]; tb.replaceChildren();
      U.flags.forEach((i) => { const tr = el("tr"); tr.append(el("td", "", i.name), el("td", "", i.set + " · " + i.num), el("td", "", i.cond), el("td", "n", String(i.q)), el("td", "n", i.mk ? usd(i.mk) : "none"), el("td", "n", usd(i.p)), el("td", "warn", i.flag)); tb.append(tr); });
      $("upfn").textContent = "(" + U.flags.length + ")"; $("upflagw").hidden = !U.flags.length;
      $("ust").className = "ok"; $("ust").textContent = "✓ " + r.tab + " matches Staged card for card and copy for copy.";
    } catch (e) { $("ust").className = "err"; $("ust").textContent = e.message; }
    $("rdup").disabled = false; paintUp();
  };

  function pricingTab() {
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PRICING_URL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Pricing page"));
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); rej(new Error("the Pricing page didn't load in 60 s")); }, 60000);
        function on(id, info, t) {
          if (id !== tab.id || info.status !== "complete") return;
          chrome.tabs.onUpdated.removeListener(on); clearTimeout(stop);
          if (!/^https:\/\/store\.tcgplayer\.com\/admin\/pricing\/?(\?|#|$)/i.test(t.url || "")) { chrome.tabs.remove(tab.id); return rej(new Error("the Pricing page went to " + (t.url || "another page") + " (signed out?)")); }
          setTimeout(() => res(tab.id), 1500);
        }
        chrome.tabs.onUpdated.addListener(on);
      });
    });
  }
  async function inPage(tabId, func, arg) {
    const out = await tcgTimed(() => chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func, args: [arg] }));
    const r = out && out[0] && out[0].result;
    if (!r) throw new Error("the Pricing page gave no answer");
    return r;
  }

  // The Live readout of the last Send. It keeps the "pu-apply" lock until it ends, exactly as when Send waited for it.
  // Every readout is saved (localStorage inLiveLog) before it starts and when it ends, so one that failed, found
  // something to look at, or never finished (tab closed) is shown in a red box here and on the Home page until
  // you clear it, and Send waits for that. st: "checking" | "ok" | "look".
  let liveBg = null;
  // An unreadable list is itself something to look at (it may have held an open check): it reads as one open entry,
  // and your tick on it writes a clean list.
  const LIVE_BAD = () => [{ k: 1, name: "(unknown)", st: "look", text: "the saved list of Live checks could not be read, so an earlier check may be missing. Look at your last batch on the Pricing page.", ack: "" }];
  const liveLog = () => { try { const a = JSON.parse(localStorage.getItem("inLiveLog") || "[]"); return Array.isArray(a) ? a.filter((x) => x && typeof x === "object" && x.k) : LIVE_BAD(); } catch (_) { return LIVE_BAD(); } };
  const liveSave = (a) => { try { localStorage.setItem("inLiveLog", JSON.stringify(a.slice(-20))); return true; } catch (_) { return false; } };
  const liveDrop = (k) => liveSave(liveLog().filter((x) => x.k !== k));
  function livePut(k, patch) {
    const a = liveLog(), i = a.findIndex((x) => x.k === k);
    if (i < 0) a.push(Object.assign({ k }, patch)); else Object.assign(a[i], patch);
    if (i >= 0 && a[i].st === "ok") { delete a[i].before; delete a[i].expect; }
    return liveSave(a);
  }
  /** Readouts that still need you: not acknowledged, and not "ok". `running` = a readout of this page is going. */
  const liveOpen = () => liveLog().filter((x) => x && x.st !== "ok" && !x.ack && !(x.st === "checking" && liveBg && x.k === liveNow));
  let liveNow = 0;
  async function livePaint(mineHeld) {
    // mineHeld: this page holds the lock itself and runs no readout, so a "checking" entry is an unfinished one
    let held = false;
    if (!mineHeld) try { held = ((await navigator.locks.query()).held || []).some((l) => l.name === "pu-apply"); } catch (_) {}
    // "checking" while something holds the lock = a readout (here or in another tab) is still going: not a problem yet
    const open = liveOpen().filter((x) => !(x.st === "checking" && held));
    const box = $("livebox"); box.replaceChildren(); box.hidden = !open.length;
    if (!open.length) return;
    box.append(el("b", "", open.length === 1 ? "A batch you sent needs a look before the next Send." : open.length + " batches you sent need a look before the next Send."));
    open.forEach((x) => {
      const d = el("div", "lb");
      d.append(el("div", "", "Batch " + x.name + " (sent " + new Date(x.k).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + "): "
        + (x.st === "checking" ? "the check that Live shows it never finished (the page was closed or reloaded). The batch was sent to Live; this page doesn't know whether every card shows." : x.text)));
      const bar = el("div", "bar"), again = el("button", "sm", "Check Live again"), ack = el("button", "sm", "I've looked at it on TCGplayer");
      again.disabled = !x.expect || !!liveBg || S.busy;
      again.onclick = () => {
        if (liveBg || S.busy) return;
        again.disabled = true; let busy = false;
        const end = () => { if (liveBg === w) liveBg = null; if (!busy) livePaint(); };
        const w = liveBg = navigator.locks.request("pu-apply", { ifAvailable: true }, async (lock) => {
          if (!lock) { busy = true; again.disabled = false; again.textContent = "Busy: another page is working. Try again in a minute."; return; }
          await liveWatch(String(x.name), x.before || {}, x.expect, x.k, [0, 0, 0]);
        }).then(end, end);
      };
      ack.onclick = () => { if (livePut(x.k, { ack: new Date().toISOString() })) livePaint(); else ack.textContent = "Couldn't save that (browser storage is full or blocked). Try again."; };
      bar.append(again, ack); d.append(bar); box.append(d);
    });
  }
  // also when the lock may have changed hands with no storage event (a tab closed mid-check)
  window.addEventListener("storage", (e) => { if (e.key === "inLiveLog") livePaint(); });
  window.addEventListener("focus", () => livePaint()); document.addEventListener("visibilitychange", () => livePaint());
  setInterval(() => { if (!S.sending) livePaint(); }, 15000);
  async function liveWatch(name, before, expect, k, wait) {
    const mine = {}; Object.keys(expect).forEach((id) => { mine[id] = before[id] || 0; });   // only this batch's cards are kept
    k = k || Date.now(); liveNow = k;
    const li = el("li", "", "Batch " + name + ": checking Live… (TCGplayer can take a few minutes)");
    $("livebg").hidden = false; $("livebg").append(li);
    const put = (t, cls, st, more) => {
      const saved = !st || livePut(k, Object.assign({ st, text: t }, more || {}));
      li.textContent = "Batch " + name + ": " + t + (saved ? "" : " (This result could not be saved in the browser: keep this tab open and look at the batch on the Pricing page.)"); li.className = saved ? cls || "" : "warn";
      if (st) livePaint();
    };
    try {
      // a check that once saw more copies than the batch added is never closed by a later check: only by your tick
      const was = liveLog().find((x) => x.k === k), ov = !!(was && was.ov);
      if (!livePut(k, { name, st: "checking", text: "", before: mine, expect, ack: "" })) li.className = "warn";
      const LIVE_WAIT = wait || window.__puLiveWait || LIVE_WAIT0;
      await new Promise((r) => setTimeout(r, LIVE_WAIT[0]));
      for (let i = 0; ; i++) {
        const c = inLiveCheck(await readPx(LIVE_URL, "the Live export", true), mine, expect);
        if (!c.off.length) {
          const over = c.over.length ? " Look at: " + c.over.slice(0, 6).map((o) => o.id + " has " + o.total + " on Live, expected " + o.q).join(", ") + (c.over.length > 6 ? ", …" : "") + ". More copies than the batch added." : "";
          if (c.over.length) put("✓ All " + nf(c.all) + " cards are Live at their new price with their copies added." + over, "warn", "look", { ov: true });
          else if (ov) put("All " + nf(c.all) + " cards show the expected copies now, but an earlier check saw more copies than the batch added. Look at the batch on the Pricing page.", "warn", "look");
          else put("✓ All " + nf(c.all) + " cards are Live at their new price with their copies added.", "ok", "ok");
          return; }
        if (i >= LIVE_WAIT[1]) { put(nf(c.took) + " of " + nf(c.all) + " show on Live. Not showing: " + c.off.slice(0, 6).map((o) => o.id + " wants " + usd(o.want) + " x" + o.q + ", Live " + (o.live == null ? "none" : usd(o.live) + " x" + o.total)).join(", ") + (c.off.length > 6 ? ", …" : "") + ". Look at them on the Pricing page (a copy that sold since the Send also reads as short).", "warn", "look"); return; }
        put("Live shows " + nf(c.took) + " of " + nf(c.all) + " so far…");
        await new Promise((r) => setTimeout(r, LIVE_WAIT[2]));
      }
    } catch (e) { try { put("couldn't check Live (" + e.message + "). The batch was moved: look at it on the Pricing page.", "warn", "look"); } catch (_) {} }
    finally { if (liveNow === k) liveNow = 0; }
  }
  // wait for the last readout, then one more turn so its lock is really let go
  async function liveDone() { const w = liveBg; if (!w) return; await w; if (liveBg === w) liveBg = null; await new Promise((r) => setTimeout(r, 60)); }
  function sendRun(dry) {
    lockUp(true); S.sending = !dry;
    if (liveBg) ulog("Waiting for the last batch to show on Live first (can take a few minutes)…");
    return liveDone().then(() => navigator.locks.request("pu-apply", { ifAvailable: true }, async (lock) => {
      if (!lock) { ulog("Stopped: another page is working right now (a Price update, or an Intake tab still checking Live). Nothing was sent. Try again in a minute.", "err"); S.sending = false; lockUp(false); return; }
      // inside the lock no readout can be running, so one still marked "checking" never finished
      const open = dry ? [] : liveLog().filter((x) => x && x.st !== "ok" && !x.ack);
      if (open.length) {
        ulogClear();
        ulog("Stopped: batch " + open.map((x) => x.name).join(", ") + " was sent earlier and its Live check needs a look first (red box at the top of this page). Nothing was sent.", "err");
        S.sending = false; lockUp(false); livePaint(true); return;
      }
      await sendLocked(dry);
      const w = liveBg; if (w) { await w; if (liveBg === w) liveBg = null; }
    }));
  }
  async function sendLocked(dry) {
    ulogClear();
    const U = S.up;
    let tabId = null, tabP = null, cleared = false, stagedId = 0, moved = false, lk = 0, lname = "";
    const fail = (why) => ulog("Stopped: " + why + (cleared && !moved ? (stagedId ? " The priced batch is in Staged (upload " + stagedId + ") and nothing went Live. Press Read the upload, then Send again."
      : " Staged was cleared and the batch is NOT in Staged. Do ONE of these, not both: on the Pricing page import \"Download what Staged held\" to Staged, or push the batch again in Scan & Identify. Then Get Staged.") : ""), "err");
    try {
      if (!U) return fail("read the upload first.");
      if (Date.now() - U.at > 30 * 60e3) return fail("the upload was read more than 30 minutes ago: press Read the upload again.");
      // Staged, Live and the Pricing tab are independent reads: asked together, checked in the same order as before
      ulog("Reading Staged and Live, opening the Pricing page in a background tab…");
      tabP = pricingTab(); tabP.catch(() => {});
      const [st, lv0] = await Promise.all([readStaged(), readPx(LIVE_URL, "the Live export")]);
      if (!inStagedSame(st, U.staged)) return fail("Staged changed since you read the upload (" + nf(st.length) + " cards now). Press Read the upload again.");
      const before = {}; lv0.forEach((r) => { before[r.id] = r.total; });
      tabId = await tabP;
      const d = new Date(), p2 = (x) => ("0" + x).slice(-2);
      const filename = "CardComp intake " + U.tab.replace(/^Upload /, "") + " " + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + p2(d.getMinutes()) + ".csv";
      ulog("TCGplayer reads the " + nf(U.items.length) + " cards…");
      const cv = await inPage(tabId, puTcgConvert, { csv: inUploadCSV(U.rows) });
      if (!cv.ok) return fail(cv.why + ".");
      const probs = inCheckConverted(cv.list, U.expect);
      if (probs.length) return fail("TCGplayer read the upload differently, so nothing was sent: " + probs.join("; ") + ".");
      ulog("TCGplayer reads all " + nf(cv.list.length) + " cards exactly as the upload: prices and copies.", "ok");
      if (dry) { ulog("Check only: nothing was sent to TCGplayer.", "ok"); return; }
      // what Staged held, kept before clearing: the Staged export as read (TCGplayer imports it back as is)
      const raw = await (await fetch(STAGED_URL, { credentials: "include", cache: "no-store" })).text();
      const rr = inPxRows(raw, "the Staged export");
      if (rr.why || !inStagedSame(rr.rows, U.staged)) return fail("Staged changed just now. Nothing was sent.");
      localStorage.setItem("inStagedBak", JSON.stringify({ at: new Date().toISOString(), tab: U.tab, text: raw })); paintUp();
      ulog("Saved what Staged holds (Download what Staged held). Clearing Staged…");
      const cl = await inPage(tabId, inTcgClear, {});
      if (!cl.ok) {   // TCGplayer said no: Staged is most likely as it was. Look before putting anything back.
        let same = false; try { same = inStagedSame(await readStaged(), U.staged); } catch (_) { same = false; }
        if (same) { ulog("Stopped: " + cl.why + ". Staged still holds the batch as you pushed it and nothing was sent. Press Read the upload, then Send again.", "err"); return; }
        cleared = true; return fail(cl.why + ".");
      }
      cleared = true;
      let left = U.staged;
      for (let i = 0; i < 4 && left.length; i++) { if (i) await new Promise((r) => setTimeout(r, 2000)); left = await readStaged(); }
      if (left.length) return fail("Staged still holds " + nf(left.length) + " card(s) after Clear Staged. Nothing was uploaded.");
      ulog("Uploading the priced batch to Staged…");
      const up = await inPage(tabId, puTcgUpload, { list: cv.list, filename });
      if (up.staged || up.ok) stagedId = up.id;
      if (!up.ok) { stagedId = up.staged ? up.id : 0; return fail(up.why + "."); }
      if (up.refused.length) {
        // never leave part of the batch in Staged: take this upload back out
        const why = "TCGplayer refused " + up.refused.length + " card(s) (" + up.refused.slice(0, 5).join(", ") + "), so it was NOT moved to Live.";
        const rb = await inPage(tabId, inTcgRollback, { id: up.id });
        if (!rb.ok) return fail(why + " Taking the upload back out of Staged failed too (" + rb.why + "): on the Pricing page, Clear Staged before anything else.");
        stagedId = 0;
        return fail(why + " The upload was taken back out of Staged. Fix those cards in Scan & Identify, then push the batch again.");
      }
      ulog("Staged " + nf(up.count) + " cards.");
      let mm = ["not read"];
      for (let i = 0; i < 4 && mm.length; i++) { if (i) await new Promise((r) => setTimeout(r, 3000)); mm = inStagedExact(await readStaged(), U.expect); }
      if (mm.length) return fail("Staged doesn't match the upload, so it was NOT moved to Live: " + mm.join("; ") + ".");
      // The sheet notes "moving" before the move and "live" after: a batch it has noted is never handed over again, so
      // the same cards can't go to Live twice (a second push, a second click, a page that closed mid-move).
      // It also keeps what Live held before and what this Send adds, so "did it go Live?" is answered by Live, not by memory.
      const mk = await sheet({ op: "intakesent", print: U.print, state: "moving", live: Object.keys(U.expect).map((id) => [id, before[id] || 0, U.expect[id].q, Math.round(U.expect[id].p * 100)]) });
      if (!mk.ok) return fail("your Pull Sheet couldn't note this Send (" + mk.why + "), so it was NOT moved to Live.");
      ulog("Moving to Live…");
      // From here that Staged file must never be imported again, and nothing may say "nothing went Live": the upload is
      // in Staged or on its way to Live, even if the Pricing tab closes or this page dies before the answer.
      const unsent0 = unsentGet(); moved = true; unsentDrop();   // from here the sheet's mark and the Live check own this batch
      try { localStorage.removeItem("inStagedBak"); } catch (_) { /* stays */ }
      paintUp();
      // the Live check is owed from here: saved before the move, so a tab closed during the move still leaves it open
      lk = Date.now(); lname = S.batch && S.batch.name ? String(S.batch.name) : "this batch";
      { const m0 = {}; Object.keys(U.expect).forEach((id) => { m0[id] = before[id] || 0; }); livePut(lk, { name: lname, st: "checking", text: "", before: m0, expect: U.expect, ack: "" }); }
      let mv;
      try { mv = await inPage(tabId, puTcgMove, { id: up.id }); } catch (x) { mv = { ok: false, why: "the Pricing tab gave no answer (" + x.message + ")" }; }
      if (!mv.ok && mv.pre) {
        // The page's own checks stopped it before it asked TCGplayer anything: the upload is still in Staged, not moving.
        const un = await sheet({ op: "intakesent", print: U.print, state: "notsent" }).catch(() => ({ ok: false }));
        S.up = null; paintUp(); liveDrop(lk); lk = 0;   // nothing was moved: no Live check is owed
        if (unsent0) { try { localStorage.setItem("inUnsent", JSON.stringify(unsent0)); } catch (_) { /* the stop below says it */ } unsentPaint(); }   // still filed, still not sent
        ulog("Stopped before Move to Live was asked: " + mv.why + ". The priced batch is in Staged (upload " + stagedId + ") and nothing went Live. " + (un.ok ? "Press Read the upload, then Send again." : "Press Read the upload: this page will check Live before it lets this batch be sent again."), "err");
        return;
      }
      if (!mv.ok) {
        // Whatever TCGplayer answered (an error page can come back while the move still runs), only Live can say whether
        // the copies arrived. The sheet's mark stays; "Read the upload" checks Live itself after 15 minutes.
        moved = true; S.up = null; paintUp(); liveDrop(lk); lk = 0;   // the sheet's "moving" mark and Check Live (step 6) own this case
        ulog("Stopped: " + mv.why + ". It is NOT clear whether the batch went Live. Don't push the batch again and don't move it by hand. Wait 10 minutes, press Read the upload, and this page will check Staged and Live and tell you.", "err");
        return;
      }
      moved = true; S.up = null;
      const lv = await sheet({ op: "intakesent", print: U.print, state: "live" });
      if (!lv.ok) ulog("Your Pull Sheet couldn't note that this batch is Live (" + lv.why + "). It will ask you to confirm before this batch can be sent again.", "warn");
      try { if (self.MIX) { MIX.next("batch", "", null); MIX.sent("batch", S.batch && S.batch.name ? "Batch " + S.batch.name : "The last batch", mixItems(U)); } } catch (_) { /* display only */ }
      ulog("Moved to Live: " + nf(mv.res.update) + " updated" + (mv.res.error.length ? ", " + mv.res.error.length + " error(s): " + mv.res.error.slice(0, 3).join("; ") : "") + ".", mv.res.error.length ? "warn" : "ok");
      // The batch is Live and the sheet knows. Whether TCGplayer's export shows it yet is only a readout, so it runs
      // after this page is free again. The next Send (and Price update, through the lock) still waits for it.
      ulog("Done here. The check that Live shows it runs below: you can look over the next batch meanwhile.", "ok");
      const k9 = lk; lk = 0;
      liveBg = liveWatch(lname, before, U.expect, k9);
      if (lv.ok) costsRun();   // not awaited: bookkeeping in the sheet, after its "live" mark
    } catch (e) { fail(e.message + "."); }
    finally {
      // moved, but the run stopped before the Live check could start
      if (lk) { livePut(lk, { st: "look", text: "the Send stopped right after Move to Live, so Live was not checked. Press Check Live again." }); livePaint(true); }
      // the tab may still be opening when an early check stops the run: close it whenever it arrives
      if (tabP) tabP.then((id) => chrome.tabs.remove(id, () => void chrome.runtime.lastError), () => {});
      S.sending = false; lockUp(false);
    }
  }

  $("updry").onclick = () => { if (!S.busy && S.up) sendRun(true); };
  if (costsDue() && Date.now() - costsDue() > 20 * 60e3) setTimeout(() => { if (!S.busy && !S.sending) costsRun(); }, 4000);
  livePaint(); unsentPaint();
  $("upgo").onclick = () => {
    if (CD) { clearInterval(CD.t); $("upgo").textContent = "Send to TCGplayer"; CD = null; lockUp(false); ulog("Cancelled. Nothing was sent."); return; }
    if (S.busy || !S.up || (S.up.flags.length && !$("looked").checked)) return;
    lockUp(true); $("upgo").disabled = false; ulogClear();
    let k = COUNTDOWN;
    $("upgo").textContent = "Sending in " + k + "… (tap to cancel)";
    CD = { t: setInterval(() => {
      k--;
      if (k > 0) { $("upgo").textContent = "Sending in " + k + "… (tap to cancel)"; return; }
      clearInterval(CD.t); CD = null; $("upgo").textContent = "Send to TCGplayer"; $("upgo").disabled = true;
      S.busy = false; sendRun(false);
    }, 1000) };
  };
  $("mvchk").onchange = () => { $("mvgo").disabled = !$("mvchk").checked || S.busy; };
  $("mvgo").onclick = async () => {
    if (S.busy || !$("mvchk").checked || !S.mvPrint) return;
    $("mvgo").disabled = true; S.busy = true;
    const say = (t, c) => { $("ust").className = c; $("ust").textContent = t; };
    try {
      // Live answers, not memory: the sheet compares these copies with what Live held before the Send.
      say("Reading Live…", "dim");
      const want = {}; (S.mvIds || []).forEach((id) => { want[id] = 1; });
      const now = (await readPx(LIVE_URL, "the Live export")).filter((r) => want[r.id]).map((r) => [r.id, r.total]);
      say("Reading Staged…", "dim");
      const staged = (await readStaged()).map((r) => [r.id, r.add, Math.round(r.price * 100)]);   // prices too: the batch pushed again holds scan prices, not the upload's
      const r = await sheet({ op: "intakesent", print: S.mvPrint, state: "notlive", now, staged });
      if (r.ok) { $("mvw").hidden = true; say("Live shows none of the new copies and the upload is still waiting, so that Send did not go through. Press Read the upload.", "dim"); }
      else if (r.went) { $("mvw").hidden = true; say(r.why, "ok"); }
      else say("the Pull Sheet: " + r.why, "err");
    } catch (x) { say("Couldn't check Live: " + x.message, "err"); }
    S.busy = false; $("mvgo").disabled = !$("mvchk").checked;
  };
  $("bakdl").onclick = () => {
    const b = bakGet(); if (!b) return;
    const a = el("a"); a.href = URL.createObjectURL(new Blob([b.text], { type: "text/csv" }));
    a.download = "Staged before intake " + b.at.slice(0, 16).replace(/[T:]/g, "-") + ".csv"; document.body.append(a); a.click(); a.remove();
  };

  (async () => {
    S.cfg = await get(["puUrl", "puKey"]);
    if (!S.cfg.puUrl || !S.cfg.puKey) { $("setup").hidden = false; return; }
    $("flow").hidden = false;
  })();
})();
