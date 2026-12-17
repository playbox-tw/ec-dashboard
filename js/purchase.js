/* js/purchase.js — 叫貨系統（2026-12 從本機「元創叫貨系統」搬進來；設計書 docs/plan-purchase-order.md）
 *
 * 跟 profit.js 一樣【不靜態 import】：進「採購 → 叫貨」頁時由 js/pages/purchase.js 的 __ensurePurchase() 動態載入，
 *   沒用到叫貨的人開站不多下載、不多讀雲端。
 *
 * ── 資料（全部走 window.__cloudPurchase，firebase.js；只准 po_* collection）──────────────────────────
 *   熱資料（常改、要逐格寫，多人同時改不互蓋）：
 *     po_master/s00…s15   商品母表，依條碼雜湊分 16 片（poShardOf）：
 *                         { schema:1, map:{條碼:{link,spec,title,seller,ww,price,src}}, edits:{條碼:{欄位…,at,by}},
 *                           loc:{條碼:{loc,st}}, wh:{條碼:倉}, names:{條碼:[品名,款式,尺寸]} }
 *                         有效值＝map 套上 edits（同舊系統）。改母表只寫 ['edits',條碼,欄位]。
 *     po_orderlog/{批次}  叫貨紀錄，一批一份：{ schema:1, batch, at, rows:{ 列id:{…舊欄位…, seq} } }，改一列只寫 ['rows',id,欄位]。
 *     po_items/meta + s0…  目前匯入的商品列表：meta { importedAt, report, shards }，s{i} { items:[…] }（每次匯入整批換掉）。
 *   其他（冷資料，整份讀寫）：po_misc/{key}，太大自動切成 {key}~0、{key}~1…（poKvPlan），讀的時候拼回來。
 *     key 對應舊系統 data\ 底下的檔名（去掉 .json）：settings、overrides、mapmeta、seller_ww、offercheck、offer_skus_known、
 *     confirmed、orderinfo、check_todo、bo_sync、newpicks、backoffice_master、orders1688（一行一筆的字串陣列，欄位用 \t 分隔）…
 *
 * ── Firestore 限制 ────────────────────────────────────────────────────────────
 *   單一文件 ≤ 1 MiB（這裡每份上限抓 PO_DOC_MAX＝700 KB，用 UTF-8 位元組量）；陣列不能直接裝陣列（orders1688 改存字串）；
 *   欄位名不能是空字串、不能是 __xx__（poKeyOk 擋）。
 */
const App = window.App;

export const PO_SHARDS = 16;
export const PO_DOC_MAX = 700 * 1024;
const enc = new TextEncoder();
export const poBytes = v => enc.encode(JSON.stringify(v)).length;

// FNV-1a 32 位元 → 0..PO_SHARDS-1；條碼一律轉大寫去空白後算（同一個條碼永遠同一片）
export function poShardOf(bc) {
  const s = String(bc || '').trim().toUpperCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return 's' + String(h % PO_SHARDS).padStart(2, '0');
}
// 比對用：物件 key 排序後序列化（Firestore 讀回來的欄位順序跟寫進去的不一定一樣）
export function poCanon(v) {
  if (Array.isArray(v)) return '[' + v.map(poCanon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + poCanon(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
// Firestore 存不下的形狀：回傳第一個問題的描述，沒問題回 ''
export function poFsProblem(v, path = '', inArr = false) {
  if (v === undefined) return path + ' 是 undefined';
  if (typeof v === 'number' && !Number.isFinite(v)) return path + ' 不是有效數字';
  if (Array.isArray(v)) {
    if (inArr) return path + ' 陣列裡又有陣列';
    for (let i = 0; i < v.length; i++) { const p = poFsProblem(v[i], path + '[' + i + ']', true); if (p) return p; }
    return '';
  }
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) {
      if (!poKeyOk(k)) return path + ' 欄位名不合法 ' + JSON.stringify(k);
      const p = poFsProblem(v[k], path + '.' + k, false); if (p) return p;
    }
  }
  return '';
}
export const poKeyOk = k =>typeof k === 'string' && k !== '' && !/^__.*__$/.test(k);

/* ---------- KV：po_misc/{key}（太大就切片） ---------- */
// 回傳要寫的文件清單 [{col:'po_misc', id, data}]。物件依 key 平均切、陣列依順序切。
export function poKvPlan(key, value, at) {
  const whole = { schema: 1, key, at: at || '', parts: 1, v: value };
  if (poBytes(whole) <= PO_DOC_MAX) return [{ col: 'po_misc', id: key, data: whole }];
  const isArr = Array.isArray(value);
  // 物件裡單一欄位就超過上限（例：backoffice_master.products 陣列）⇒ 那個欄位另存成子 key「{key}.{欄位}」，head 記 spill
  if (!isArr && value && typeof value === 'object') {
    const spill = Object.keys(value).filter(k => value[k] && typeof value[k] === 'object' && poBytes(value[k]) > PO_DOC_MAX - 4096);
    if (spill.length) {
      const rest = Object.assign({}, value); spill.forEach(k => { delete rest[k]; });
      const docs = poKvPlan(key, rest, at);
      docs[0].data.spill = spill;
      spill.forEach(k => docs.push(...poKvPlan(key + '.' + k, value[k], at)));
      return docs;
    }
  }
  const entries = isArr ? value.map((v, i) => [i, v]) : Object.entries(value || {});
  const chunks = [];
  let cur = [], curBytes = 0;
  for (const e of entries) {
    const b = poBytes(e) + 2;
    if (cur.length && curBytes + b > PO_DOC_MAX - 4096) { chunks.push(cur); cur = []; curBytes = 0; }
    cur.push(e); curBytes += b;
  }
  if (cur.length) chunks.push(cur);
  const docs = [{ col: 'po_misc', id: key, data: { schema: 1, key, at: at || '', parts: chunks.length, isArr, v: null } }];
  chunks.forEach((c, i) => docs.push({
    col: 'po_misc', id: key + '~' + i,
    data: { schema: 1, key, part: i, v: isArr ? c.map(e => e[1]) : Object.fromEntries(c) },
  }));
  return docs;
}
// 從文件組回值：head＝po_misc/{key} 的 data，parts＝[po_misc/{key}~i 的 data…]
export function poKvJoin(head, parts) {
  if (!head) return undefined;
  if (!head.parts || head.parts === 1 && head.v !== null) return head.v;
  const ps = (parts || []).slice().sort((a, b) => a.part - b.part);
  if (ps.length !== head.parts || ps.some((p, i) => p.part !== i)) throw new Error('叫貨資料 ' + head.key + ' 切片不完整（' + ps.length + '/' + head.parts + '）');
  if (head.isArr) return ps.flatMap(p => p.v || []);
  return Object.assign({}, ...ps.map(p => p.v || {}));
}

/* ---------- 從舊系統 data\ 的檔案產生全部文件（純函式；不讀不寫雲端） ---------- */
// files：{ 'map1688.json': 文字, 'master_edits.json': 文字, 'orderlog.json': 文字, 'items.json': 文字, 'orders1688.tsv': 文字, … }
// 回傳 { docs:[{col,id,data}], report:{…}, problems:[…] }
export const PO_KV_FILES = ['settings', 'overrides', 'seller_ww', 'offercheck', 'offer_skus_known', 'confirmed', 'orderinfo',
  'check_todo', 'bo_sync', 'newpicks', 'backoffice_master'];
export function poBuildFromOld(files, opts = {}) {
  const at = opts.at || '';
  const problems = [];
  const parse = (name, def) => {
    const t = files[name];
    if (t == null) { problems.push('缺檔案 ' + name); return def; }
    try { return JSON.parse(String(t).replace(/^﻿/, '')); } catch (e) { problems.push(name + ' 讀不懂：' + e.message); return def; }
  };
  const docs = [];
  const report = {};

  // 1) 母表
  const m = parse('map1688.json', {}) || {};
  const edits = parse('master_edits.json', {}) || {};
  const shards = {};
  const sh = id => (shards[id] = shards[id] || { schema: 1, map: {}, edits: {}, loc: {}, wh: {}, names: {} });
  const put = (part, obj) => {
    for (const [bc, v] of Object.entries(obj || {})) {
      if (!poKeyOk(bc)) { problems.push('條碼不合法，略過：' + JSON.stringify(bc)); continue; }
      sh(poShardOf(bc))[part][bc] = v;
    }
  };
  put('map', m.map || {}); put('loc', m.loc || {}); put('wh', m.wh || {}); put('names', m.names || {}); put('edits', edits);
  for (let i = 0; i < PO_SHARDS; i++) sh('s' + String(i).padStart(2, '0'));
  for (const [id, data] of Object.entries(shards)) {
    const b = poBytes(data);
    if (b > PO_DOC_MAX) problems.push('母表 ' + id + ' 太大（' + Math.round(b / 1024) + ' KB）');
    docs.push({ col: 'po_master', id, data });
  }
  report.master = { map: Object.keys(m.map || {}).length, edits: Object.keys(edits).length, loc: Object.keys(m.loc || {}).length,
    wh: Object.keys(m.wh || {}).length, names: Object.keys(m.names || {}).length,
    maxShardKB: Math.max(...Object.values(shards).map(d => Math.round(poBytes(d) / 1024))) };
  docs.push(...poKvPlan('mapmeta', { loadedAt: m.loadedAt || '', files: m.files || [] }, at));

  // 2) 叫貨紀錄：一批一份
  const ol = parse('orderlog.json', []) || [];
  const rows = Array.isArray(ol) ? ol : (ol.rows || []);
  const batches = {};
  rows.forEach((r, seq) => {
    const b = String(r.batch || '（無批次）');
    if (!poKeyOk(b) || b.includes('/')) { problems.push('批次名稱不合法：' + b); return; }
    if (!poKeyOk(String(r.id || ''))) { problems.push('列 id 不合法：' + JSON.stringify(r.id)); return; }
    const d = (batches[b] = batches[b] || { schema: 1, batch: b, at: r.at || '', rows: {} });
    if (d.rows[r.id]) problems.push('叫貨紀錄 id 重複：' + r.id);
    d.rows[r.id] = Object.assign({}, r, { seq });
    if ((r.at || '') < d.at) d.at = r.at;
  });
  for (const [b, d] of Object.entries(batches)) {
    if (poBytes(d) > PO_DOC_MAX) problems.push('叫貨紀錄批次 ' + b + ' 太大');
    docs.push({ col: 'po_orderlog', id: b, data: d });
  }
  report.orderlog = { rows: rows.length, batches: Object.keys(batches).length };

  // 3) 商品列表
  const it = parse('items.json', null);
  if (it) {
    const items = it.items || [];
    const parts = [];
    let cur = [], curB = 0;
    for (const x of items) { const b = poBytes(x) + 1; if (cur.length && curB + b > PO_DOC_MAX - 4096) { parts.push(cur); cur = []; curB = 0; } cur.push(x); curB += b; }
    if (cur.length) parts.push(cur);
    docs.push({ col: 'po_items', id: 'meta', data: { schema: 1, importedAt: it.importedAt || '', report: it.report || null, shards: parts.length, count: items.length } });
    parts.forEach((p, i) => docs.push({ col: 'po_items', id: 's' + i, data: { schema: 1, part: i, items: p } }));
    report.items = { count: items.length, shards: parts.length };
  }

  // 4) 其他 JSON 檔 → KV
  for (const k of PO_KV_FILES) {
    if (files[k + '.json'] == null) continue;
    const v = parse(k + '.json', null);
    if (v == null) continue;
    docs.push(...poKvPlan(k, v, at));
    report[k] = poKvPlan(k, v, at).length + ' 份';
  }

  // 5) 1688 訂單明細（TSV，一行一筆）→ 字串陣列
  if (files['orders1688.tsv'] != null) {
    const lines = String(files['orders1688.tsv']).replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim() !== '');
    docs.push(...poKvPlan('orders1688', lines, at));
    report.orders1688 = { lines: lines.length };
  }

  // 檢查：每份都不超過上限、id 不重複、Firestore 存得下（陣列不能直接裝陣列、欄位名不能空白或 __x__、不能有 undefined）
  const seen = new Set();
  for (const d of docs) {
    const bad = poFsProblem(d.data);
    if (bad) problems.push(d.col + '/' + d.id + ' 存不進 Firestore：' + bad);
    const key = d.col + '/' + d.id;
    if (seen.has(key)) problems.push('文件重複：' + key);
    seen.add(key);
    const b = poBytes(d.data);
    if (b > PO_DOC_MAX) problems.push(key + ' 超過上限（' + Math.round(b / 1024) + ' KB）');
  }
  report.docs = docs.length;
  report.totalKB = Math.round(docs.reduce((s, d) => s + poBytes(d.data), 0) / 1024);
  return { docs, report, problems };
}

/* ---------- 從雲端讀回（給比對、也給頁面用） ---------- */
const cp = () => {
  const c = window.__cloudPurchase;
  if (!c) throw new Error('雲端還沒連上（__cloudPurchase 不存在）');
  return c;
};
export async function poReadMaster(mode) {
  const out = { map: {}, edits: {}, loc: {}, wh: {}, names: {} };
  for (let i = 0; i < PO_SHARDS; i++) {
    const r = await cp().getDoc('po_master', 's' + String(i).padStart(2, '0'), mode);
    if (r.fromCache && mode === 'server') throw new Error('母表讀到快取，不算數');
    if (!r.exists) continue;
    for (const k of Object.keys(out)) Object.assign(out[k], r.data[k] || {});
  }
  return out;
}
export async function poReadKv(key, mode) {
  const h = await cp().getDoc('po_misc', key, mode);
  if (!h.exists) return undefined;
  let v = h.data.v;
  if (h.data.parts > 1 || h.data.v === null) {
    const parts = [];
    for (let i = 0; i < h.data.parts; i++) {
      const p = await cp().getDoc('po_misc', key + '~' + i, mode);
      if (!p.exists) throw new Error('叫貨資料 ' + key + ' 少了第 ' + i + ' 片');
      parts.push(p.data);
    }
    v = poKvJoin(h.data, parts);
  }
  for (const k of h.data.spill || []) {
    const sub = await poReadKv(key + '.' + k, mode);
    if (sub === undefined) throw new Error('叫貨資料 ' + key + '.' + k + ' 不見了');
    v[k] = sub;
  }
  return v;
}

/* ---------- 匯入舊系統資料（只限管理員；Console：__poImportOld(files) 先預覽，{commit:true} 才寫） ---------- */
// files 同 poBuildFromOld；commit 後逐份讀回比對位元組數。
export async function poImportOld(files, { commit = false } = {}) {
  const u = App.currentUser;
  if (!u || u.role !== 'admin') throw new Error('只有管理員可以匯入');
  if (App.isReadOnly && App.isReadOnly()) throw new Error('唯讀帳號不能匯入');
  const plan = poBuildFromOld(files, { at: new Date().toISOString() });
  if (!commit) return { preview: true, report: plan.report, problems: plan.problems };
  if (plan.problems.length) throw new Error('有問題，沒有寫入：\n' + plan.problems.join('\n'));
  const r = await cp().putDocs(plan.docs);
  if (!(r && r.ok)) return { ok: false, why: '寫入被擋下（唯讀或本機防護）' };
  const bad = [];
  for (const d of plan.docs) {
    const back = await cp().getDoc(d.col, d.id, 'server');
    if (!back.exists || poCanon(back.data) !== poCanon(d.data)) bad.push(d.col + '/' + d.id);
  }
  return { ok: bad.length === 0, written: plan.docs.length, readbackBad: bad, report: plan.report };
}

Object.assign(window, { __poBuildFromOld: poBuildFromOld, __poImportOld: poImportOld, __poReadMaster: poReadMaster, __poReadKv: poReadKv, __poShardOf: poShardOf });
