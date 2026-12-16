// The Pull Sheet pulls CardComp purchases by itself (Derek, 2026-12-15: "instead of manually loading purchases into pull
// sheets ... we can automatically push it in now"). CardComp builds the same CSV as "export purchases" and sends it here;
// this writes it to purchases.csv in the PRIVATE cardcomp-data repo, only when it changed (or once a day). The Pull Sheet's
// Fill everything and intake read that file into the Purchases tab. Writes that one file and nothing else.
const PU_FILE = { owner: "pm-derek", repo: "cardcomp-data", branch: "main", path: "purchases.csv" };
const PU_HEAD = "Key,Won,Won At,Seller,Card,Number,Set,Language,Printing,Condition,Label,Price,Coupon,Cost,Ship Share,";
const PU_MAX = 8 * 1024 * 1024;
const puState = () => new Promise((res) => { try { chrome.storage.local.get("purchState", (x) => res((x && x.purchState) || {})); } catch (_) { res({}); } });
const puSetState = (s) => new Promise((res) => { try { chrome.storage.local.set({ purchState: s }, res); } catch (_) { res(); } });
async function puSig(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function puB64(s) {   // UTF-8 safe, in chunks (a few hundred KB)
  const b = new TextEncoder().encode(s); let out = "";
  for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(out);
}
async function purchasesSave(csv, rows, deps) {
  deps = deps || {};
  if (typeof csv !== "string" || !csv.startsWith(PU_HEAD)) return { ok: false, why: "not a CardComp purchases file" };
  if (csv.length > PU_MAX) return { ok: false, why: "too large" };
  const lines = csv.split("\n").length - 1;
  if (lines < 1) return { ok: false, why: "no wins in it" };
  const tok = deps.token != null ? deps.token : await token();
  if (!tok) return { ok: false, why: "no GitHub token (extension options)" };
  const get = deps.fetch || fetch, now = deps.now || Date.now();
  const sig = await puSig(csv), st = deps.state || await puState();
  if (st.sig === sig && now - (st.at || 0) < 24 * 3600e3) return { ok: true, unchanged: true, rows: lines };
  const api = `https://api.github.com/repos/${PU_FILE.owner}/${PU_FILE.repo}/contents/${PU_FILE.path}`;
  const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
  for (let attempt = 0; attempt < 2; attempt++) {
    let sha;
    const g = await get(`${api}?ref=${PU_FILE.branch}&t=${now}`, { headers: hdr, cache: "no-store" });
    if (g.ok) sha = (await g.json()).sha; else if (g.status !== 404) return { ok: false, why: "GitHub GET " + g.status };
    const body = { message: `CardComp purchases: ${lines} rows`, branch: PU_FILE.branch, content: puB64(csv) };
    if (sha) body.sha = sha;
    const p = await get(api, { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, hdr), body: JSON.stringify(body) });
    if (p.ok) { const s = { sig, at: now, rows: lines }; if (!deps.state) await puSetState(s); else Object.assign(deps.state, s); return { ok: true, rows: lines }; }
    if (p.status !== 409 && p.status !== 422) return { ok: false, why: "GitHub PUT " + p.status };
  }
  return { ok: false, why: "GitHub PUT conflict" };
}
if (typeof module !== "undefined") module.exports = { purchasesSave, PU_HEAD };
