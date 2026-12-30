// CardComp auto-recognition: every scan of this computer, saved to the private repo (RECOG experiment;
// `node scripts/strip-recog.js` removes this folder).
// Why (Derek, 2026-12-29): a score that counts only the scans he tapped a card on overstates accuracy. "I immediately
// rescan within a second ... if we dont consider those in the 'denominator' of a %, then we're oversetating our accuracy",
// then "full court press ... if we need more data, then lets save more scans". The auction log keeps one reading per lot,
// so rescans and scans he gave up on were invisible on the desktop. This computer already keeps every lot it read for
// 30 days (IndexedDB "cardcomp-recog": every frame, every reading including rescans, what CardComp matched, what he
// tapped or opened). This file copies each of those records, oldest first, into
//   desk-scans/YYYY-MM-DD/<lot key>-<seller>.json     on branch "frames" of pm-derek/cardcomp-data (private)
// with each frame cut down to the card (SU_H px tall). One file, one write per lot, a few lots a minute while Chrome
// is open; the lots already on this computer go up first. Nothing reads these files but the scoring scripts, and the
// logs on main do not grow. Stops by itself at SU_UNTIL (a fixed date, never load time). Read-only for everything else:
// nothing here bids, prices, or changes a lot record.
const SU_DIR = "desk-scans", SU_BRANCH = "frames", SU_REPO = { owner: "pm-derek", repo: "cardcomp-data" };
const SU_H = 448, SU_Q = 0.72;
const SU_UNTIL = Date.parse("2027-02-01T08:00:00Z");   // end of Jan 31, Pacific
const SU_QUIET = 10 * 60e3;      // a lot is copied 10 minutes after it started: its outcome (tap, win) is in by then
const SU_BATCH = 6;              // lots per run (one run a minute)
const SU_MARK = "recogScanUpAt"; // chrome.storage.local: key of the newest lot copied
const suPad = (n) => String(n).padStart(2, "0");
const suDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${suPad(d.getMonth() + 1)}-${suPad(d.getDate())}`; };
const suSlug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9_]+/g, "-").slice(0, 40).replace(/^-|-$/g, "");
function suB64(bytes) {
  let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
// The card out of a frame: the reading's box (thousandths of the frame) plus a margin, at most SU_H tall. No usable box
// (nothing read, a failed read, CardSight alone): the whole frame, scaled down. -> { img: base64 JPEG, cut: [l, t, r, b] }
async function suCut(img, box) {
  const bmp = await createImageBitmap(await (await fetch(img)).blob());
  let l = 0, t = 0, r = 1000, b = 1000;
  if (Array.isArray(box) && box.length === 4) {
    const v = box.map((x) => Math.max(0, Math.min(1000, +x || 0)));
    if (v[2] - v[0] >= 30 && v[3] - v[1] >= 30) {
      const mx = (v[2] - v[0]) * 0.1, my = (v[3] - v[1]) * 0.1;
      l = Math.max(0, v[0] - mx); t = Math.max(0, v[1] - my); r = Math.min(1000, v[2] + mx); b = Math.min(1000, v[3] + my);
    }
  }
  const sx = l / 1000 * bmp.width, sy = t / 1000 * bmp.height, sw = (r - l) / 1000 * bmp.width, sh = (b - t) / 1000 * bmp.height;
  const z = Math.min(1, SU_H / sh), w = Math.max(1, Math.round(sw * z)), h = Math.max(1, Math.round(sh * z));
  const c = new OffscreenCanvas(w, h); c.getContext("2d").drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  const blob = await c.convertToBlob({ type: "image/jpeg", quality: SU_Q });
  return { img: suB64(new Uint8Array(await blob.arrayBuffer())), cut: [l, t, r, b].map(Math.round) };
}
// The record as it is saved: everything the lot record holds, with each frame's picture replaced by the cut-down card.
// A frame goes with the k-th Claude reading of its number (a lot can hold pre-start readings too, so numbers repeat).
async function suRecord(rec) {
  const reads = rec.reads || [], seen = {}, frames = [];
  for (const fr of rec.frames || []) {
    if (!fr) continue;
    const zoom = fr.trigger === "zoom", key = fr.n + "|" + zoom, k = seen[key] = (seen[key] || 0) + 1;
    const rd = reads.filter((x) => x && x.n === fr.n && x.src !== "cardsight" && !!x.zoom === zoom && !x.error)[k - 1];
    const out = Object.assign({}, fr); delete out.img;
    if (fr.img) { try { Object.assign(out, await suCut(fr.img, zoom ? null : rd && rd.read ? rd.read.box : null)); } catch (e) { out.cutError = String(e && e.message || e).slice(0, 80); } }
    frames.push(out);
  }
  return Object.assign({ v: 1 }, rec, { frames });
}
function suNext(db, after, before, n) {
  return new Promise((res) => {
    const out = [];
    let range; try { range = IDBKeyRange.bound(after, before, true, true); } catch (_) { res(out); return; }
    const tx = db.transaction("lots", "readonly"), c = tx.objectStore("lots").openCursor(range);
    c.onsuccess = () => { const cur = c.result; if (!cur || out.length >= n) return; out.push(cur.value); cur.continue(); };
    tx.oncomplete = () => res(out); tx.onerror = () => res(out);
  });
}
// One run: up to SU_BATCH lots after the mark, oldest first. A lot is done when GitHub has it (or already had it: 422);
// any other answer stops the run without moving the mark, and the next run tries the same lot again.
let suBusy = false;
async function suTick(deps) {
  deps = deps || {};
  const now = deps.now || Date.now();
  if (now >= SU_UNTIL || suBusy) return { ok: true, sent: 0, why: now >= SU_UNTIL ? "ended" : "busy" };
  suBusy = true;
  try {
    const tok = deps.token != null ? deps.token : (typeof token === "function" ? await token() : "");
    if (!tok) return { ok: false, sent: 0, why: "no token" };
    const get = (k) => new Promise((res) => chrome.storage.local.get([k], (r) => res((r || {})[k])));
    const mark = +(await get(SU_MARK)) || 0;
    const lots = await suNext(await recogDb(), mark, now - SU_QUIET, SU_BATCH);
    let sent = 0;
    for (const rec of lots) {
      if (typeof rec.key !== "number") continue;
      if ((rec.reads || []).length) {
        const body = JSON.stringify(await suRecord(rec));
        const path = `${SU_DIR}/${suDay(rec.key)}/${rec.key}-${suSlug(rec.seller) || "seller"}.json`;
        const r = await (deps.fetch || fetch)(`https://api.github.com/repos/${SU_REPO.owner}/${SU_REPO.repo}/contents/${path}`, {
          method: "PUT", headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
          body: JSON.stringify({ message: "desk scan " + (rec.seller || ""), content: suB64(new TextEncoder().encode(body)), branch: SU_BRANCH }),
        });
        if (!r.ok && r.status !== 422) return { ok: false, sent, why: "GitHub " + r.status };
        sent++;
      }
      await new Promise((res) => chrome.storage.local.set({ [SU_MARK]: rec.key }, res));
    }
    return { ok: true, sent, left: lots.length === SU_BATCH };
  } catch (e) { return { ok: false, sent: 0, why: String(e && e.message || e) }; }
  finally { suBusy = false; }
}
if (typeof chrome !== "undefined" && chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.get("recog-scan-up", (a) => { if (!a) chrome.alarms.create("recog-scan-up", { delayInMinutes: 1, periodInMinutes: 1 }); });
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === "recog-scan-up") suTick().catch(() => {}); });
}
