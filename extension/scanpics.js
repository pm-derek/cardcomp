// Scan pictures for the confirm-wins queue (Derek, 2026-12-15: "i want to see the image of what was scanned, the text
// doesnt help because im not sure the text is correct").
// Two places a picture can come from:
//  1. This computer's scans: the reader keeps every frame it read in IndexedDB "cardcomp-recog" for 30 days (local only).
//     The card is cut out of the frame by the box the model reported.
//  2. scan-pics/YYYY-MM-DD/<lot start ms>-<seller>.jpg in the private log repo: a small picture of the card, saved for
//     wins only, by this file (desktop wins) and by the phone app (phone/bridge.js). From 2026-12-15 on.
// scanPics(wins): wins = [{k, seller, from, to}] (ms) -> {ok, pics: {k: [{at, src, img}]}}. Read-only.
// scanPicSave(rec): on a logged win, saves the newest picture of the card read during that lot (one write per win).
const SP_DIR = "scan-pics", SP_H = 420, SP_Q = 0.78;
const spPad = (n) => String(n).padStart(2, "0");
const spDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${spPad(d.getMonth() + 1)}-${spPad(d.getDate())}`; };
const spSlug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9_]+/g, "-").slice(0, 40).replace(/^-|-$/g, "");
async function spB64(blob) {
  const b = new Uint8Array(await blob.arrayBuffer()); let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
// The card out of a frame: the model's box (thousandths of the frame) plus a margin, at most SP_H tall; whole frame
// (scaled down) when there is no usable box.
async function spCut(img, box) {
  const bmp = await createImageBitmap(await (await fetch(img)).blob());
  let l = 0, t = 0, r = 1000, b = 1000;
  if (Array.isArray(box) && box.length === 4) {
    const v = box.map((x) => Math.max(0, Math.min(1000, +x || 0)));
    if (v[2] - v[0] >= 30 && v[3] - v[1] >= 30) {
      const mx = (v[2] - v[0]) * 0.06, my = (v[3] - v[1]) * 0.06;
      l = Math.max(0, v[0] - mx); t = Math.max(0, v[1] - my); r = Math.min(1000, v[2] + mx); b = Math.min(1000, v[3] + my);
    }
  }
  const sx = l / 1000 * bmp.width, sy = t / 1000 * bmp.height, sw = (r - l) / 1000 * bmp.width, sh = (b - t) / 1000 * bmp.height;
  const z = Math.min(1, SP_H / sh), w = Math.max(1, Math.round(sw * z)), h = Math.max(1, Math.round(sh * z));
  const c = new OffscreenCanvas(w, h); c.getContext("2d").drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  return c.convertToBlob({ type: "image/jpeg", quality: SP_Q });
}
// This computer's reads in a window, newest last: [{at, img (frame), box}]. A zoomed re-read is already the card.
function spLocal(from, to, seller) {
  return new Promise((res) => {
    let r; try { r = indexedDB.open("cardcomp-recog"); } catch (_) { res([]); return; }
    r.onupgradeneeded = () => { try { r.transaction.abort(); } catch (_) {} };   // never create the reader's database here
    r.onerror = () => res([]);
    r.onsuccess = () => {
      const db = r.result, out = [];
      if (!db.objectStoreNames.contains("lots")) { db.close(); res([]); return; }
      const tx = db.transaction("lots", "readonly"), c = tx.objectStore("lots").openCursor(IDBKeyRange.bound(from, to));
      c.onsuccess = () => {
        const cur = c.result; if (!cur) return;
        const rec = cur.value || {};
        if (!seller || !rec.seller || String(rec.seller).toLowerCase() === String(seller).toLowerCase()) {
          const frames = rec.frames || [], reads = rec.reads || [];
          // a lot's record can hold the pre-start reads too (recog-bg concatenates them), so read numbers repeat: the k-th frame
          // with a number goes with the k-th read of that number (2026-12-15: a Starmie V picture said "read as Charizard VMAX")
          const seenF = {}, readOf = (fr, zoom) => { const key = fr.n + "|" + zoom, k = seenF[key] = (seenF[key] || 0) + 1;
            return reads.filter((x) => x && x.n === fr.n && x.src !== "cardsight" && !!x.zoom === zoom && !x.error)[k - 1]; };
          for (const fr of frames) {
            if (!fr || !fr.img) continue;
            const zoom = fr.trigger === "zoom", rd = readOf(fr, zoom);
            if (!zoom && frames.some((g) => g && g.img && g.trigger === "zoom" && g.n === fr.n && Math.abs((+g.at || 0) - (+fr.at || 0)) < 30000)) continue;   // its zoom is the better picture
            if (rd && rd.read && rd.read.card_visible === false) continue;
            out.push({ at: +fr.at || +rec.at || +cur.key || 0, seller: rec.seller || "", img: fr.img, box: zoom ? null : rd && rd.read ? rd.read.box : null, n: rd && rd.read ? String(rd.read.name || "").slice(0, 60) : "" });   // n: what this frame was read as, so the queue can say which picture shows which card
          }
        }
        cur.continue();
      };
      tx.oncomplete = () => { db.close(); res(out.sort((a, b) => a.at - b.at)); };
      tx.onerror = () => { db.close(); res(out); };
    };
  });
}
async function scanPics(wins, deps) {
  deps = deps || {};
  const get = deps.fetch || fetch, tok = deps.token != null ? deps.token : await token();
  wins = (wins || []).filter((w) => w && w.k && +w.from > 0 && +w.to >= +w.from).slice(0, 12);
  const pics = {}, failed = [];
  for (const w of wins) {
    pics[w.k] = [];
    for (const x of (await spLocal(+w.from, +w.to, w.seller)).slice(-3)) {
      try { pics[w.k].push({ at: x.at, src: "desktop", n: x.n || "", img: "data:image/jpeg;base64," + await spB64(await spCut(x.img, x.box)) }); } catch (_) {}
    }
  }
  if (tok) {
    const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
    const base = `https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/${SP_DIR}/`, days = new Map();
    for (const w of wins) for (const t of [+w.from, +w.to]) days.set(spDay(t), null);
    for (const day of days.keys()) {
      try {
        const r = await get(`${base}${day}?ref=${LOG.branch}`, { headers: hdr, cache: "no-store" });
        if (r.status === 404) { days.set(day, []); continue; }
        if (!r.ok) throw new Error(String(r.status));
        days.set(day, (await r.json()).filter((f) => f && f.type === "file" && /^\d{13}-[\w-]*\.jpg$/.test(f.name)).map((f) => f.name));
      } catch (_) { days.set(day, []); failed.push(day); }
    }
    for (const w of wins) {
      for (const [day, names] of days) for (const name of names || []) {
        const ms = +name.slice(0, 13), who = name.slice(14, -4);
        if (ms < +w.from || ms > +w.to || (w.seller && who && who !== spSlug(w.seller))) continue;
        try {
          const r = await get(`${base}${day}/${name}?ref=${LOG.branch}`, { headers: Object.assign({}, hdr, { Accept: "application/vnd.github.raw" }), cache: "no-store" });
          if (!r.ok) throw new Error(String(r.status));
          pics[w.k].push({ at: ms, src: "saved", img: "data:image/jpeg;base64," + await spB64(await r.blob()) });
        } catch (_) { failed.push(day + "/" + name); }
      }
      pics[w.k].sort((a, b) => a.at - b.at);
    }
  }
  return { ok: true, pics, failed, token: !!tok };
}
// Which wins have a picture, counts only (no picture is cut or sent), so the queue can put them first (Derek, 2026-12-15:
// "i also am only really able to confirm wins easily if there is a picture"). One pass over this computer's frames for the
// whole span, one listing per day of saved pictures from 2026-12-15 on. -> {ok, has: {k: n}}
const SP_FROM = Date.UTC(2026, 11, 15);
async function scanHas(wins, deps) {
  deps = deps || {};
  const get = deps.fetch || fetch, tok = deps.token != null ? deps.token : await token();
  wins = (wins || []).filter((w) => w && w.k && +w.from > 0 && +w.to >= +w.from).slice(0, 400);
  const has = {}; for (const w of wins) has[w.k] = 0;
  if (!wins.length) return { ok: true, has };
  const lo = Math.min(...wins.map((w) => +w.from)), hi = Math.max(...wins.map((w) => +w.to));
  const fits = (w, at, who) => at >= +w.from && at <= +w.to && (!w.seller || !who || who === spSlug(w.seller));
  for (const x of await spLocal(lo, hi, "")) for (const w of wins) if (fits(w, x.at, x.seller ? spSlug(x.seller) : "")) has[w.k]++;
  if (tok && hi >= SP_FROM) {
    const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
    const base = `https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/${SP_DIR}/`, days = new Set();
    for (let t = Math.max(lo, SP_FROM) - 86400000; t <= hi + 86400000; t += 86400000) days.add(spDay(t));
    for (const day of days) {
      try {
        const r = await get(`${base}${day}?ref=${LOG.branch}`, { headers: hdr, cache: "no-store" });
        if (!r.ok) continue;
        for (const f of await r.json()) {
          if (!f || f.type !== "file" || !/^\d{13}-[\w-]*\.jpg$/.test(f.name)) continue;
          const ms = +f.name.slice(0, 13), who = f.name.slice(14, -4);
          for (const w of wins) if (fits(w, ms, who)) has[w.k]++;
        }
      } catch (_) {}
    }
  }
  return { ok: true, has };
}
// A desktop win: keep the newest picture read during its lot (a phone win is saved by the phone app). Once per lot:
// the side panel and a CardComp tab both log it.
const SP_SAVED = new Set();
async function scanPicSave(rec, deps) {
  deps = deps || {};
  if (!rec || !rec.me || !rec.sold || rec.src === "phone" || !(+rec.startedAt > 0)) return null;
  const st = +rec.startedAt, id = st + "|" + (rec.seller || "");
  if (SP_SAVED.has(id)) return null; SP_SAVED.add(id);
  const tok = deps.token != null ? deps.token : await token(); if (!tok) return null;
  // the picture of the card that sold: one read as the card logged (tapped / opened) or the scan's read, else the newest from
  // inside the lot, else the newest (2026-12-15: a Starmie V win showed the Charizard VMAX shown before it)
  const base = (n) => String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const want = new Set([rec.card && rec.card.n, rec.recog && rec.recog.read && rec.recog.read.name].map(base).filter(Boolean));
  const all = await spLocal(st - 120000, +rec.at || Date.now(), rec.seller);
  const x = all.filter((f) => f.n && want.has(base(f.n))).pop() || all.filter((f) => (f.at || 0) >= st - 5000).pop() || all.pop(); if (!x) return null;
  const blob = await spCut(x.img, x.box);
  const path = `${SP_DIR}/${spDay(st)}/${st}-${spSlug(rec.seller) || "seller"}.jpg`;
  const r = await (deps.fetch || fetch)(`https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/${path}`, {
    method: "PUT", headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
    body: JSON.stringify({ message: "scan picture " + (rec.seller || ""), content: await spB64(blob), branch: LOG.branch }),
  });
  return r.ok || r.status === 422 ? path : null;   // 422: already saved
}
if (typeof module !== "undefined") module.exports = { scanPics, scanHas, scanPicSave, spCut, spSlug, spDay };
