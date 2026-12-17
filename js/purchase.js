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
const AppRef = () => window.App || {};   // 不在載入當下抓：轉接視窗可能在 App 建好之前就載入這支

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

export const poSheetSummary = s => ({ id: s.id, title: s.title || '', named: !!s.named, date: s.date || '', bo: s.bo || '', savedAt: s.savedAt || '',
  count: s.count || 0, pcs: s.pcs || 0, orders: s.orders || 0, amount: s.amount || 0 });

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

  // 6) 叫貨單（舊 data\sheets\{id}.json）→ po_misc/sheet_{id}＋索引 sheets_index（列表只讀索引）
  const sheetIdx = {};
  for (const name of Object.keys(files).filter(n => /^sheets\/[0-9_]+\.json$/.test(n)).sort()) {
    const s = parse(name, null);
    if (!s || !s.id) continue;
    docs.push(...poKvPlan('sheet_' + s.id, s, at));
    sheetIdx[s.id] = poSheetSummary(s);
  }
  if (Object.keys(sheetIdx).length) { docs.push(...poKvPlan('sheets_index', sheetIdx, at)); report.sheets = Object.keys(sheetIdx).length; }

  // 7) 倍率修改紀錄（settings-history.log，一行一筆）→ 字串陣列
  if (files['settings-history.log'] != null) {
    const lines = String(files['settings-history.log']).replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim() !== '');
    docs.push(...poKvPlan('settings_log', lines, at));
    report.settings_log = lines.length;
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
  const u = AppRef().currentUser;
  if (!u || u.role !== 'admin') throw new Error('只有管理員可以匯入');
  if (AppRef().isReadOnly && AppRef().isReadOnly()) throw new Error('唯讀帳號不能匯入');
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

/* =====================================================================================================
 * 舊畫面的 /api/* 轉接（purchase/app.html 的 bridge.js 把 fetch('/api/…') 轉來這裡：window.__poApi(req)）
 *   req = { method, path, query, headers:{小寫}, body: 字串 | Blob | null }
 *   回傳 { status, type, body }；body 是字串（JSON）或 ArrayBuffer。
 *   每支照舊 server.ps1 同名路由的行為寫（行號註在旁邊），只是存檔改寫雲端。
 * ===================================================================================================== */
const DEFAULT_SETTINGS = { presets: { '星期一': { '爆品': 1.8, 'A級': 1.6, '其他': 0.8 }, '星期四': { '爆品': 1.2, 'A級': 1.1, '其他': 0 } },
  active: 'auto', newDays: 30, roundUnit: 10, minGap: 5, weights: { w3: 0.4, w10: 0.3, w30: 0.3 }, sourceDir: '', mapFiles: [] };
const PERM_DEFS = { order: '叫貨／產生 1688 下單檔', master: '改商品母表', log: '改叫貨紀錄／訂單號／叫貨單', send: '傳倉儲後台／傳麥頭／上傳下單檔', admin: '管理員（全部權限＋帳號管理）' };
const pad2 = n => String(n).padStart(2, '0');
const nowStr = (sec) => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + (sec ? ':' + pad2(d.getSeconds()) : ''); };
const ymd = (d = new Date()) => d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
class PoErr extends Error { constructor(msg, status) { super(msg); this.status = status || 500; } }
const fail = (msg, status) => { throw new PoErr(msg, status); };

// ---- 登入者 → 舊系統權限（舊 Get-NeedPerm / Has-Perm） ----
function poMe() {
  const u = AppRef().currentUser;
  if (!u) return null;
  const ro = !!(AppRef().isReadOnly && AppRef().isReadOnly());
  const perms = u.role === 'admin' ? ['admin'] : ro ? [] : ['order', 'master', 'log', 'send'];
  return { user: u.username || '', name: u.name || u.username || '', perms, local: false, ro };
}
const hasPerm = (me, k) => !!me && (me.perms.includes('admin') || me.perms.includes(k));
function needPerm(m, p) {
  if (m === 'GET') {
    if (p === '/api/users' || p === '/api/activity') return 'admin';
    if (p.startsWith('/api/marks/') || p.startsWith('/api/backoffice/') || p.startsWith('/api/orderfile')) return 'send';
    return '';
  }
  if (p === '/api/me/password') return '';
  if (p.startsWith('/api/users/') || p === '/api/clearall' || p === '/api/restore-last') return 'admin';
  if (p.startsWith('/api/master/')) return 'master';
  if (p.startsWith('/api/orderlog/') || p.startsWith('/api/sheets/')) return 'log';
  if (p.startsWith('/api/marks/') || p.startsWith('/api/backoffice/') || p.startsWith('/api/orderfile') || p.startsWith('/api/usale/')) return 'send';
  return 'order';
}

// ---- 熱資料快取：母表、叫貨紀錄、商品列表各開一個整個 collection 的訂閱（進叫貨頁才開、之後一直開著） ----
const HOT = {};
function hot(col) {
  if (HOT[col]) return HOT[col];
  const h = HOT[col] = { data: null, ready: null, err: null, unsub: null };
  h.ready = new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error('讀取叫貨資料逾時（' + col + '）')), 30000);
    h.unsub = cp().subscribe(col, null, (all, meta) => {
      h.data = all;
      if (!meta.fromCache) { clearTimeout(to); res(); }
    }, e => { h.err = e; clearTimeout(to); rej(e); });
  });
  h.ready.catch(() => { delete HOT[col]; try { h.unsub && h.unsub(); } catch (e) {} });
  return h;
}
async function hotData(col) { const h = hot(col); await h.ready; return h.data || {}; }
async function masterAll() {
  const all = await hotData('po_master');
  const out = { map: {}, edits: {}, loc: {}, wh: {}, names: {} };
  Object.keys(all).sort().forEach(id => { for (const k of Object.keys(out)) Object.assign(out[k], all[id][k] || {}); });
  return out;
}
async function orderLog() {   // 依 seq 排好的列陣列，每列多帶 _doc（批次文件 id）
  const all = await hotData('po_orderlog');
  const rows = [];
  for (const [docId, d] of Object.entries(all)) for (const r of Object.values(d.rows || {})) rows.push(Object.assign({}, r, { _doc: docId }));
  rows.sort((a, b) => (a.seq - b.seq) || String(a.id).localeCompare(String(b.id)));
  return rows;
}
const olOut = r => { const o = Object.assign({}, r); delete o._doc; delete o.seq; return o; };
async function itemsDoc() {
  const all = await hotData('po_items');
  const m = all.meta;
  if (!m || m.cleared || !m.shards) return null;
  const items = [];
  for (let i = 0; i < m.shards; i++) { const s = all['s' + i]; if (!s) fail('商品列表少了第 ' + i + ' 片，請重新整理'); items.push(...(s.items || [])); }
  return { importedAt: m.importedAt || '', report: m.report || [], items };
}
// 整批換掉商品列表（匯入、刪品項、復原都走這裡）
async function itemsPut(inv) {
  const docs = [];
  if (!inv) { docs.push({ col: 'po_items', id: 'meta', data: { schema: 1, cleared: true, importedAt: '', report: null, shards: 0, count: 0 } }); }
  else {
    const parts = []; let cur = [], curB = 0;
    for (const x of inv.items) { const b = poBytes(x) + 1; if (cur.length && curB + b > PO_DOC_MAX - 4096) { parts.push(cur); cur = []; curB = 0; } cur.push(x); curB += b; }
    if (cur.length) parts.push(cur);
    parts.forEach((p, i) => docs.push({ col: 'po_items', id: 's' + i, data: { schema: 1, part: i, items: p } }));
    // meta 最後寫：同一批（writeBatch）一起生效，讀的人不會看到 meta 指到還沒寫的片
    docs.push({ col: 'po_items', id: 'meta', data: { schema: 1, importedAt: inv.importedAt || '', report: inv.report || [], shards: parts.length, count: inv.items.length } });
  }
  const r = await cp().putDocs(docs);
  if (!(r && r.ok)) fail('寫入被擋下（唯讀帳號或本機防護），沒有存', 403);
  const h = HOT.po_items; if (h && h.data) docs.forEach(d => { h.data[d.id] = d.data; });
}
// 寫熱資料（母表、叫貨紀錄）：寫成功後馬上把同樣的改動套到本機快取。
//   訂閱的新快照可能晚一點才到；不先套，緊接著的讀取（例如改完單號馬上重抓叫貨紀錄）會讀到舊值。快照到了會整份蓋過，以雲端為準。
async function hotWrite(col, id, pairs) {
  await writeOk(cp().writePaths(col, id, pairs));
  const h = HOT[col]; if (!h || !h.data) return;
  const D = cp().DELETE;
  const docData = h.data[id] = Object.assign({}, h.data[id] || {});
  for (const [segs, v] of pairs) {
    let o = docData;
    for (let i = 0; i < segs.length - 1; i++) { const k = segs[i]; o[k] = (o[k] && typeof o[k] === 'object') ? Object.assign({}, o[k]) : {}; o = o[k]; }
    const last = segs[segs.length - 1];
    if (v === D) delete o[last]; else o[last] = (v && typeof v === 'object') ? JSON.parse(JSON.stringify(v)) : v;
  }
}

// ---- 冷資料 KV（po_misc） ----
async function kvGet(key, def) { const v = await poReadKv(key, 'server'); return v === undefined ? def : v; }
async function kvPut(key, value) {
  const r = await cp().putDocs(poKvPlan(key, value, nowStr(true)));
  if (!(r && r.ok)) fail('寫入被擋下（唯讀帳號或本機防護），沒有存', 403);
}
// 改 KV 物件裡的一個欄位：文件只有一片就只寫那一格（多人同時改不互蓋）；切片了就整份讀改寫
async function kvField(key, field, value) {
  const h = await cp().getDoc('po_misc', key, 'server');
  const D = cp().DELETE;
  if (!h.exists || ((!h.data.parts || h.data.parts === 1) && h.data.v !== null && !h.data.spill)) {
    const pairs = [[['v', field], value === undefined ? D : value]];
    if (!h.exists) pairs.unshift([['schema'], 1], [['key'], key], [['parts'], 1]);
    await writeOk(cp().writePaths('po_misc', key, pairs));
    return;
  }
  const v = await kvGet(key, {});
  if (value === undefined) delete v[field]; else v[field] = value;
  await kvPut(key, v);
}
async function writeOk(p) { const r = await p; if (!(r && r.ok)) fail('寫入被擋下（唯讀帳號或本機防護），沒有存', 403); return r; }

// ---- 叫貨紀錄寫入：pairs 依批次文件分組，一份文件一次 writePaths ----
async function olWrite(byDoc) {
  for (const [docId, pairs] of Object.entries(byDoc)) if (pairs.length) await hotWrite('po_orderlog', docId, pairs);
}
async function olAdd(batch, at, newRows) {
  if (!newRows.length) return;
  if (!poKeyOk(batch) || batch.includes('/')) fail('批次名稱不合法：' + batch);
  const rows = await orderLog();
  let seq = rows.reduce((m, r) => Math.max(m, Number(r.seq) || 0), -1);
  const all = await hotData('po_orderlog');
  const pairs = [];
  if (!all[batch]) pairs.push([['schema'], 1], [['batch'], batch], [['at'], at]);
  for (const r of newRows) pairs.push([['rows', r.id], Object.assign({}, r, { seq: ++seq })]);
  await hotWrite('po_orderlog', batch, pairs);
}

// ---- 叫貨單（舊 Save-Sheet，server.ps1:270） ----
async function saveSheet(bo) {
  if (!bo) return null;
  const rows = (await orderLog()).filter(r => r.bo != null && String(r.bo) === bo && r.status !== '取消');
  if (!rows.length) return null;
  const M = await masterAll(); const inv = await itemsDoc();
  const iv = {}; (inv ? inv.items : []).forEach(x => { iv[x.bc] = x; });
  const d0s = String(rows[0].at || '').slice(0, 10); const d0 = /^\d{4}-\d{2}-\d{2}$/.test(d0s) ? new Date(d0s.replace(/-/g, '/')) : new Date();
  const items = rows.map(r => {
    const x = iv[r.bc]; const nv = M.names[r.bc];
    const pr = parseFloat(r.price) || 0;
    return { bc: String(r.bc), name: String(r.name || ''), style: x ? String(x.style || '') : (nv && nv.length > 1 ? String(nv[1]) : ''),
      size: x ? String(x.size || '') : (nv && nv.length > 2 ? String(nv[2]) : ''), pcs: parseInt(r.pcs) || 0, pack: parseInt(r.pack) || 0, qty: parseInt(r.qty) || 0,
      spec: String(r.spec || ''), wh: String(r.wh || ''), seller: String(r.seller || ''), order1688: String(r.order1688 || ''), price: String(r.price || ''),
      amount: Math.round(pr * (parseInt(r.qty) || 0) * 100) / 100, ono: String(r.ono || ''), offer: String(r.offer || ''), at: String(r.at || '') };
  });
  const id = ymd(d0) + '_' + bo;
  const sh = { id, title: (d0.getMonth() + 1) + '/' + d0.getDate() + ' 叫貨數', date: d0.getFullYear() + '-' + pad2(d0.getMonth() + 1) + '-' + pad2(d0.getDate()), bo,
    savedAt: nowStr(), count: items.length, pcs: items.reduce((s, i) => s + i.pcs, 0),
    orders: new Set(items.map(i => i.order1688).filter(Boolean)).size, amount: Math.round(items.reduce((s, i) => s + i.amount, 0) * 100) / 100, items };
  const old = await kvGet('sheet_' + id, null);
  if (old && old.named) { sh.title = String(old.title); sh.named = true; }
  await kvPut('sheet_' + id, sh);
  await kvField('sheets_index', id, poSheetSummary(sh));
  return sh;
}

// ---- uSale 匯出的 xlsx 是 ZIP64 格式（本機標頭的大小欄寫 FFFFFFFF），SheetJS 0.18.5 會照那個數字配 4 GB 記憶體而失敗
//   （錯誤訊息「Array buffer allocation failed」）。這裡照中央目錄的真實大小，把檔案重新排成一般 zip：壓縮資料原封不動、不解壓。
//   不是 ZIP64 的檔案原樣回傳。純函式：輸入 ArrayBuffer，輸出 ArrayBuffer。
export function poZip64Fix(ab) {
  const dv = new DataView(ab); const u8 = new Uint8Array(ab); const n = ab.byteLength;
  if (n < 30 || dv.getUint32(0, true) !== 0x04034b50) return ab;
  let eocd = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return ab;
  let cnt = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
  let zip64 = false;
  if ((cnt === 0xffff || cdOff === 0xffffffff) && eocd >= 20 && dv.getUint32(eocd - 20, true) === 0x07064b50) {
    const z = Number(dv.getBigUint64(eocd - 12, true));
    if (dv.getUint32(z, true) !== 0x06064b50) throw new Error('Excel 檔案的 ZIP64 結尾讀不懂');
    cnt = Number(dv.getBigUint64(z + 32, true)); cdOff = Number(dv.getBigUint64(z + 48, true)); zip64 = true;
  }
  const ents = [];
  let p = cdOff;
  for (let k = 0; k < cnt; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Excel 檔案的目錄讀不懂');
    const e = { flags: dv.getUint16(p + 8, true), method: dv.getUint16(p + 10, true), time: dv.getUint16(p + 12, true), date: dv.getUint16(p + 14, true),
      crc: dv.getUint32(p + 16, true), csize: dv.getUint32(p + 20, true), usize: dv.getUint32(p + 24, true), off: dv.getUint32(p + 42, true) };
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    e.name = u8.slice(p + 46, p + 46 + nl);
    for (let x = p + 46 + nl; x + 4 <= p + 46 + nl + xl;) {
      const id = dv.getUint16(x, true), sz = dv.getUint16(x + 2, true);
      if (id === 0x0001) {
        let q = x + 4; zip64 = true;
        if (e.usize === 0xffffffff) { e.usize = Number(dv.getBigUint64(q, true)); q += 8; }
        if (e.csize === 0xffffffff) { e.csize = Number(dv.getBigUint64(q, true)); q += 8; }
        if (e.off === 0xffffffff) { e.off = Number(dv.getBigUint64(q, true)); q += 8; }
      }
      x += 4 + sz;
    }
    ents.push(e); p += 46 + nl + xl + cl;
  }
  // 本機標頭寫 FFFFFFFF 也算要轉
  if (!zip64 && !ents.some(e => dv.getUint32(e.off + 18, true) === 0xffffffff)) return ab;
  if (ents.some(e => e.csize >= 0xffffffff || e.usize >= 0xffffffff)) throw new Error('Excel 檔案太大（超過 4 GB），讀不了');
  let total = 22;
  ents.forEach(e => { total += 30 + e.name.length + e.csize + 46 + e.name.length; });
  const out = new ArrayBuffer(total); const o = new DataView(out); const ob = new Uint8Array(out);
  let w = 0; const locOff = [];
  ents.forEach(e => {
    const nl = dv.getUint16(e.off + 26, true), xl = dv.getUint16(e.off + 28, true);
    const ds = e.off + 30 + nl + xl;
    locOff.push(w);
    o.setUint32(w, 0x04034b50, true); o.setUint16(w + 4, 20, true); o.setUint16(w + 6, e.flags & 0x0800, true); o.setUint16(w + 8, e.method, true);
    o.setUint16(w + 10, e.time, true); o.setUint16(w + 12, e.date, true); o.setUint32(w + 14, e.crc, true); o.setUint32(w + 18, e.csize, true);
    o.setUint32(w + 22, e.usize, true); o.setUint16(w + 26, e.name.length, true); o.setUint16(w + 28, 0, true);
    ob.set(e.name, w + 30); ob.set(u8.subarray(ds, ds + e.csize), w + 30 + e.name.length);
    w += 30 + e.name.length + e.csize;
  });
  const cd = w;
  ents.forEach((e, i) => {
    o.setUint32(w, 0x02014b50, true); o.setUint16(w + 4, 20, true); o.setUint16(w + 6, 20, true); o.setUint16(w + 8, e.flags & 0x0800, true);
    o.setUint16(w + 10, e.method, true); o.setUint16(w + 12, e.time, true); o.setUint16(w + 14, e.date, true); o.setUint32(w + 16, e.crc, true);
    o.setUint32(w + 20, e.csize, true); o.setUint32(w + 24, e.usize, true); o.setUint16(w + 28, e.name.length, true);
    o.setUint32(w + 42, locOff[i], true); ob.set(e.name, w + 46);
    w += 46 + e.name.length;
  });
  o.setUint32(w, 0x06054b50, true); o.setUint16(w + 8, ents.length, true); o.setUint16(w + 10, ents.length, true);
  o.setUint32(w + 12, w - cd, true); o.setUint32(w + 16, cd, true);
  return out;
}

// ---- 匯入 uSale「商品列表」Excel（舊 Import-Inventory，server.ps1:83；Excel 改用瀏覽器的 SheetJS 讀） ----
const XLSX_ = () => window.XLSX || fail('Excel 讀取元件還沒載入，請稍等再試');
async function importInventory(file, fileName, fileTime) {
  const need = ['品項條碼', '商品名稱', '可用庫存', '未到貨', '3日銷售數', '10日銷售數', '30日銷售數', '商品標籤', '建立時間'];
  const wb = XLSX_().read(poZip64Fix(await file.arrayBuffer()), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX_().utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  const headers = (aoa[0] || []).map(h => String(h == null ? '' : h).trim());
  const name = fileName.replace(/\.[^.]+$/, '').replace(/^\d{8}_\d{6}_/, '');
  const miss = need.filter(k => !headers.includes(k));
  if (miss.length) fail(name + ' 缺少欄位：' + miss.join('、'));
  const recs = [];
  for (let i = 1; i < aoa.length; i++) {
    const h = {}; let empty = true;
    headers.forEach((k, j) => { const v = aoa[i][j]; const s = v == null ? '' : String(v).trim(); if (s !== '') empty = false; if (k !== '' || !(k in h)) h[k] = s; });
    if (!empty) recs.push(h);
  }
  const num = s => { const t = String(s).trim(); if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null; return parseFloat(t); };
  const items = [], seen = {};
  let cnt = 0, stopped = 0, warn = 0;
  for (const r of recs) {
    const bc = r['品項條碼'] || ''; const flags = [];
    if (`${r['商品名稱'] || ''} ${r['樣式'] || ''} ${r['尺寸'] || ''}`.includes('【C】')) { stopped++; continue; }
    if (!bc) flags.push('缺條碼'); else if (!/^[A-Za-z]{1,3}\d{1,4}-\d{1,3}$/.test(bc)) flags.push('條碼格式異常');
    if (bc && seen[bc]) flags.push(`條碼重複（亦見於 ${seen[bc]}）`); else if (bc) seen[bc] = name;
    const n = {};
    for (const k of ['可用庫存', '需求', '未到貨', '3日銷售數', '10日銷售數', '30日銷售數']) {
      const v = r[k] == null ? '' : r[k];
      if (v === '') n[k] = 0; else { const x = num(v); if (x == null || x < 0) { flags.push(`${k} 數值異常(${v})`); n[k] = 0; } else n[k] = x; }
    }
    const tag = String(r['商品標籤'] || '');
    let g;
    if (/kelly|inna/i.test(tag)) g = '爆品'; else if (tag.includes('A級')) g = 'A級'; else if (tag.trim() === '') g = '其他'; else { g = '其他'; flags.push(`未知標籤（${tag}），暫列其他`); }
    if (flags.length) warn++;
    const cost = '存貨成本' in r ? num(r['存貨成本']) : null, saleCost = '銷售成本' in r ? num(r['銷售成本']) : null;
    items.push({ bc, pid: r['商品編號'] == null ? null : r['商品編號'], name: r['商品名稱'], style: r['樣式'] == null ? null : r['樣式'], size: r['尺寸'] == null ? null : r['尺寸'], grade: g,
      avail: n['可用庫存'], demand: n['需求'], inbound: n['未到貨'], s3: n['3日銷售數'], s10: n['10日銷售數'], s30: n['30日銷售數'],
      tag, srcFile: name, created: r['建立時間'] || '', cost, saleCost, flags: flags.join('；') });
    cnt++;
  }
  const gc = { '爆品': 0, 'A級': 0, '其他': 0 }; items.forEach(x => { gc[x.grade]++; });
  const asOf = fileTime ? new Date(fileTime) : new Date();
  const asOfS = asOf.getFullYear() + '-' + pad2(asOf.getMonth() + 1) + '-' + pad2(asOf.getDate()) + ' ' + pad2(asOf.getHours()) + ':' + pad2(asOf.getMinutes());
  const report = [{ file: fileName.replace(/^\d{8}_\d{6}_/, ''), grade: `爆品 ${gc['爆品']}／A級 ${gc['A級']}／其他 ${gc['其他']}`, asOf: asOfS,
    ageDays: Math.floor((Date.now() - asOf.getTime()) / 86400000), rows: recs.length, imported: cnt, stopped, warnings: warn }];
  const payload = { importedAt: nowStr(true), report, items };
  await itemsPut(payload);
  return payload;
}

// ---- 路由 ----
const J = (o, status) => ({ status: status || 200, type: 'application/json; charset=utf-8', body: JSON.stringify(o) });
const notYet = p => fail('這個功能還在搬家中，暫時請用舊的叫貨系統（' + p + '）', 501);
const ROUTES = [];
const route = (m, re, fn) => ROUTES.push({ m, re, fn });

route('GET', /^\/api\/state$/, async () => {
  const [settings, inventory, overrides, M, mapmeta] = await Promise.all([kvGet('settings', DEFAULT_SETTINGS), itemsDoc(), kvGet('overrides', {}), masterAll(), kvGet('mapmeta', {})]);
  return J({ settings, inventory, overrides, map: { loadedAt: mapmeta.loadedAt || '', files: mapmeta.files || [], map: M.map, loc: M.loc, wh: M.wh, names: M.names }, edits: M.edits });
});
route('POST', /^\/api\/settings$/, async (q) => {   // server.ps1:1460
  const req = q.json; const old = await kvGet('settings', DEFAULT_SETTINGS);
  for (const day of ['星期一', '星期四']) for (const g of ['爆品', 'A級', '其他']) { const v = Number(req.presets?.[day]?.[g]); if (!(v >= 0 && v <= 20)) fail(`倍率超出範圍：${day} ${g}=${req.presets?.[day]?.[g]}`); }
  if (!['auto', '星期一', '星期四'].includes(String(req.active))) fail('未知模式：' + req.active);
  const nd = parseInt(req.newDays); if (!(nd >= 0 && nd <= 365)) fail('新品天數需在 0–365');
  const ru = 'roundUnit' in req ? parseInt(req.roundUnit) : 10; if (!(ru >= 1 && ru <= 1000)) fail('進位單位需在 1–1000');
  const mg = 'minGap' in req ? Number(req.minGap) : 5; if (!(mg >= 0 && mg <= 1000)) fail('門檻需在 0–1000');
  Object.assign(old, { presets: req.presets, active: String(req.active), newDays: nd, roundUnit: ru, minGap: mg });
  if (req.sourceDir) old.sourceDir = req.sourceDir;
  await kvPut('settings', old);
  const p = req.presets;
  const line = `${nowStr(true)}\t模式=${req.active} 星期一[爆品=${p['星期一']['爆品']} A級=${p['星期一']['A級']} 其他=${p['星期一']['其他']}] 星期四[爆品=${p['星期四']['爆品']} A級=${p['星期四']['A級']} 其他=${p['星期四']['其他']}] 新品天數=${nd} 進位=${ru} 門檻=${mg}　（${q.me.name}）`;
  const log = await kvGet('settings_log', []); log.push(line); await kvPut('settings_log', log.slice(-500));
  return J(old);
});
route('GET', /^\/api\/history$/, async () => J({ lines: (await kvGet('settings_log', [])).slice(-30) }));
route('POST', /^\/api\/override$/, async (q) => {   // server.ps1:1477
  const bc = String(q.json.bc || ''); if (!poKeyOk(bc)) fail('缺少品項條碼');
  const v = q.json.qty;
  if (v == null || String(v) === '') await kvField('overrides', bc, undefined);
  else { const n = parseInt(v); if (!(n >= 0)) fail('叫貨數不可為負'); await kvField('overrides', bc, n); }
  return J(await kvGet('overrides', {}));
});
route('POST', /^\/api\/override\/clear$/, async () => { await kvPut('overrides', {}); return J({}); });
route('POST', /^\/api\/confirm$/, async (q) => {   // server.ps1:1484（人工確認.csv 只是本機紀錄，網頁版改記在 confirmed）
  const bc = String(q.json.bc || ''); const M = await masterAll();
  const e = M.map[bc]; if (!e) fail(`找不到 ${bc} 的建議規格`);
  const ok = !!q.json.ok; const sh = poShardOf(bc); const at = nowStr();
  if (ok) {
    await hotWrite('po_master', sh, [[['map', bc, 'pending'], false], [['map', bc, 'src'], '人工確認']]);
    await kvField('confirmed', bc, { spec: e.spec, link: e.link, at, by: q.me.user });
  } else {
    await kvField('confirmed', bc, { rejected: true, spec: e.spec, at, by: q.me.user });
    await hotWrite('po_master', sh, [[['map', bc], cp().DELETE]]);
  }
  return J({ ok: true, bc, confirmed: ok, note: '' });
});
route('POST', /^\/api\/master\/edit$/, async (q) => {   // server.ps1:1655
  const req = q.json; const bc = String(req.bc || '').trim(); if (!bc) fail('缺少品項條碼'); if (!poKeyOk(bc)) fail('品項條碼不合法');
  const allowed = ['wh', 'loc', 'link', 'spec', 'seller', 'status', 'note', 'pack', 'host', 'onote', 'err'];
  const f = req.fields || {};
  if ('pack' in f && f.pack != null) { const pk = Number(f.pack); if (!/^\s*\d+\s*$/.test(String(f.pack)) || pk < 1 || pk > 10000) fail('一包幾件要填 1 以上的整數'); }
  const M = await masterAll();
  const row = {}; Object.entries(M.edits[bc] || {}).forEach(([k, v]) => { if (k !== 'at' && k !== 'by') row[k] = v; });
  for (const [k, v0] of Object.entries(f)) {
    if (!allowed.includes(k)) fail('不能修改的欄位：' + k);
    if (v0 == null) { delete row[k]; continue; }
    let v = String(v0).trim();
    if (k === 'link' && v) {
      const m1 = v.match(/1688\.com\/.*?offer\/(\d{6,})/) || v.match(/[?&]offerId=(\d{6,})/);
      if (m1) v = `https://detail.1688.com/offer/${m1[1]}.html`;
      else fail(`連結要填 1688 商品網址（detail.1688.com/offer/…），這個不是：${v}\n微信叫貨、客製化等請把狀態改成「另外下單」，說明寫在備註`);
    }
    if (k === 'spec' && v && !/[＋＆](?![^（(【]*[）)】])/.test(v)) {
      v = v.split(/\s*[;；]\s*/).filter(s => s.trim()).map(s => s.trim().replace(/^([^:：\s]{1,12})\s*[:：]\s*/, '$1: ')).join('; ');
    }
    row[k] = v;
  }
  const has = Object.keys(row).length > 0;
  if (has) { row.at = nowStr(); row.by = q.me.user; }
  await hotWrite('po_master', poShardOf(bc), [[['edits', bc], has ? row : cp().DELETE]]);
  if (has) delete row.by;
  return J({ ok: true, bc, row: has ? row : null });
});
route('POST', /^\/api\/map\/reload$/, async () => fail('「重讀對照表」要讀桌面上的 Excel，網頁版做不到；母表請直接在「商品母表」頁改', 501));
route('GET', /^\/api\/files$/, async () => J({ dir: '', files: [] }));
route('POST', /^\/api\/import$/, async () => fail('網頁版不能直接讀電腦裡的檔案，請按「選擇檔案」上傳', 501));
route('POST', /^\/api\/upload$/, async (q) => {   // server.ps1:1446
  const fn = decodeURIComponent(q.headers['x-file-name'] || '').split(/[\\/]/).pop();
  if (!/\.(xlsx|xls)$/i.test(fn)) fail('請選 Excel 檔（.xlsx）');
  if (!q.body || typeof q.body.arrayBuffer !== 'function' || q.body.size < 100) fail('檔案沒有完整上傳，請再試一次');
  const ft = parseInt(q.headers['x-file-time'] || '') || q.body.lastModified || Date.now();
  const r = await importInventory(q.body, fn, ft);
  return J({ ok: true, importedAt: r.importedAt, report: r.report, count: r.items.length });
});
route('POST', /^\/api\/items\/remove$/, async (q) => {   // server.ps1:1798
  const del = new Set((q.json.bcs || []).map(String)); if (!del.size) fail('沒有勾選任何品項');
  const inv = await itemsDoc(); if (!inv) fail('目前沒有匯入的資料');
  const before = inv.items.length; inv.items = inv.items.filter(x => !del.has(String(x.bc)));
  await itemsPut(inv);
  const ov = await kvGet('overrides', {}); let ch = false; del.forEach(b => { if (b in ov) { delete ov[b]; ch = true; } }); if (ch) await kvPut('overrides', ov);
  return J({ ok: true, removed: before - inv.items.length });
});
route('POST', /^\/api\/clearall$/, async () => {   // server.ps1:1808：先備份（po_misc/clear_backup）再清
  const inv = await itemsDoc(); const ov = await kvGet('overrides', {});
  const at = nowStr(true);
  if (inv) await kvPut('clear_backup', { at, items: inv, overrides: ov });
  await itemsPut(null); await kvPut('overrides', {});
  return J({ ok: true, backup: inv ? '雲端備份 ' + at : '' });
});
route('POST', /^\/api\/restore-last$/, async (q) => {   // server.ps1:1815
  const b = await kvGet('clear_backup', null); if (!b || !b.items) fail('找不到可以復原的清除備份');
  const nOv = Object.keys(b.overrides || {}).length;
  const info = { ok: true, when: String(b.at).slice(5, 16).replace('-', '/'), items: (b.items.items || []).length, overrides: nOv, importedAt: String(b.items.importedAt || '') };
  if (q.json && q.json.dry) return J(info);
  const cur = await itemsDoc(); if (cur) await kvPut('restore_prev', { at: nowStr(true), items: cur, overrides: await kvGet('overrides', {}) });
  await itemsPut(b.items); if (b.overrides) await kvPut('overrides', b.overrides);
  return J(info);
});
route('GET', /^\/api\/orderinfo$/, async () => J(await kvGet('orderinfo', { note: '麥頭請幫我貼在外箱，如需改價，再麻煩幫我改謝謝', wh: {} })));
route('POST', /^\/api\/orderinfo$/, async (q) => {
  const whs = {}; Object.entries(q.json.wh || {}).forEach(([k, v]) => { whs[k] = { name: String(v.name || ''), phone: String(v.phone || ''), address: String(v.address || '') }; });
  const oi = { note: String(q.json.note || ''), wh: whs }; await kvPut('orderinfo', oi); return J(oi);
});
route('GET', /^\/api\/quick\/specs$/, async () => {   // server.ps1:1635
  const lines = await kvGet('orders1688', []); const os = {};
  for (const l of lines) {
    const c = l.split('\t'); if (c.length < 10 || !c[2] || !c[6]) continue;
    const o = (os[c[2]] = os[c[2]] || {}); const d = String(c[9]).slice(0, 10);
    const e = (o[c[6]] = o[c[6]] || { n: 0, d: '', p: '', t: c[5] }); e.n++; if (d > e.d) { e.d = d; e.p = c[3]; }
  }
  const specs = {}, titles = {};
  for (const [o, m] of Object.entries(os)) { specs[o] = Object.entries(m).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => [k, v.n, v.d, v.p]); titles[o] = String(Object.values(m)[0].t); }
  return J({ ok: true, specs, titles });
});

// 叫貨紀錄
route('GET', /^\/api\/orderlog$/, async () => J((await orderLog()).map(olOut)));
route('POST', /^\/api\/orderlog\/update$/, async (q) => {   // server.ps1:1707
  const req = q.json; const ids = new Set((req.ids || []).map(String)); const f = req.fields || {};
  for (const k of Object.keys(f)) if (!['order1688', 'status', 'note', 'price'].includes(k)) fail('不能修改：' + k);
  const ol = await orderLog();
  const fg = !!req.fillGroup && 'order1688' in f;
  const grp = new Set(); if (fg && f.order1688) ol.forEach(r => { if (ids.has(r.id)) grp.add(r.batch + '|' + r.ono); });
  const by = {}; let n = 0;
  for (const r of ol) {
    const hit = ids.has(r.id); const gHit = !hit && grp.has(r.batch + '|' + r.ono) && !r.order1688;
    if (!hit && !gHit) continue;
    const ch = {};
    for (const [k, v] of Object.entries(f)) { if (gHit && k !== 'order1688') continue; ch[k] = String(v == null ? '' : v).trim(); }
    const after = Object.assign({}, r, ch);
    if (f.order1688 && after.status === '已產生下單檔' && !('status' in f)) ch.status = '已下單';
    if ('order1688' in f) ch.matched = after.order1688 ? '手動' : '';
    (by[r._doc] = by[r._doc] || []).push(...Object.entries(ch).map(([k, v]) => [['rows', r.id, k], v]));
    n++;
  }
  await olWrite(by);
  return J({ ok: true, updated: n });
});
route('POST', /^\/api\/orderlog\/delete$/, async (q) => {
  const ids = new Set((q.json.ids || []).map(String)); const by = {}; let n = 0;
  for (const r of await orderLog()) if (ids.has(r.id)) { (by[r._doc] = by[r._doc] || []).push([['rows', r.id], cp().DELETE]); n++; }
  await olWrite(by);
  return J({ ok: true, removed: n });
});
route('POST', /^\/api\/orderlog\/addorder$/, async (q) => {   // server.ps1:1681
  const x = {}; for (const k of ['bc', 'name', 'qty', 'wh', 'link', 'seller', 'spec', 'order1688']) x[k] = q.json[k] == null ? '' : String(q.json[k]);
  const on = x.order1688.replace(/\s+/g, '');
  if (!x.bc || !on) fail('要有品項條碼和訂單號');
  if (/^\d+$/.test(on) && !/^\d{10,25}$/.test(on)) fail('1688 訂單號通常是 19 位數字，請再確認一下');
  if (on.length > 25) fail('訂單號太長了');
  const d = new Date(); const bid = '手動填單_' + ymd(d);
  const id = '手動填單_' + ymd(d) + '_' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) + '_' + String(d.getMilliseconds()).padStart(3, '0') + '_' + x.bc;
  const om = x.link.match(/offer\/(\d+)/); const qn = parseInt(x.qty) || 0;
  await olAdd(bid, nowStr(), [{ id, batch: bid, at: nowStr(), ono: '手動填單', wh: x.wh, bc: x.bc, name: x.name, pcs: qn, pack: 1, qty: qn, spec: x.spec, offer: om ? om[1] : '',
    seller: x.seller, order1688: on, price: '', status: '已下單', note: '叫貨頁手動填單號', matched: '手動', by: q.me.user }]);
  return J({ ok: true, id });
});
route('POST', /^\/api\/orderlog\/manual$/, async (q) => {   // server.ps1:1697
  const d = new Date(); const at = nowStr(); const bid = '另外下單_' + ymd(d) + '_' + pad2(d.getHours()) + pad2(d.getMinutes());
  const add = []; let i = 0;
  for (const x of q.json.rows || []) {
    if (!x.bc || !(parseInt(x.qty) > 0)) continue; i++;
    const om = String(x.link || '').match(/offer\/(\d+)/);
    add.push({ id: `${bid}-${i}`, batch: bid, at, ono: '另外下單', wh: String(x.wh || ''), bc: String(x.bc), name: String(x.name || ''), pcs: parseInt(x.qty), pack: 1, qty: parseInt(x.qty),
      spec: '', offer: om ? om[1] : '', seller: String(x.seller || ''), order1688: '', price: '', status: '已產生下單檔', note: '另外下單' + (x.note ? '：' + x.note : ''), matched: '', by: q.me.user });
  }
  await olAdd(bid, at, add);
  return J({ ok: true, added: i, batch: bid });
});

// 叫貨單
route('GET', /^\/api\/sheets$/, async () => J({ ok: true, sheets: Object.values(await kvGet('sheets_index', {})).sort((a, b) => String(b.id).localeCompare(String(a.id))) }));
route('GET', /^\/api\/sheets\/([0-9_]+)$/, async (q, m) => { const s = await kvGet('sheet_' + m[1], null); if (!s) fail('找不到這張叫貨單'); return J(s); });
route('POST', /^\/api\/sheets\/rename$/, async (q) => {
  const sid = String(q.json.id || ''); if (!/^[0-9_]+$/.test(sid)) fail('叫貨單編號不對');
  const nm = String(q.json.title || '').trim(); if (!nm) fail('名稱不能空白'); if (nm.length > 60) fail('名稱太長（最多 60 字）');
  const s = await kvGet('sheet_' + sid, null); if (!s) fail('找不到這張叫貨單');
  s.title = nm; s.named = true; await kvPut('sheet_' + sid, s); await kvField('sheets_index', sid, poSheetSummary(s));
  return J({ ok: true, id: sid, title: nm });
});
route('POST', /^\/api\/sheets\/build$/, async (q) => { const sv = await saveSheet(String(q.json.bo || '')); if (!sv) fail('這個後台單號沒有叫貨紀錄'); return J({ ok: true, id: sv.id, count: sv.count }); });

// 帳號：網頁版用儀表板的帳號，叫貨系統不再自己管帳號
route('GET', /^\/api\/me$/, async (q) => J({ user: q.me.user, name: q.me.name, perms: q.me.perms, local: false, admin: hasPerm(q.me, 'admin'), hasUsers: true,
  dashboard: true, defs: Object.entries(PERM_DEFS).map(([k, t]) => ({ k, t })) }));
route('GET', /^\/api\/users$/, async () => J({ users: [] }));
route(/^POST$/, /^\/api\/(users\/save|users\/delete|me\/password)$/, async () => fail('帳號、密碼請到儀表板的「帳號管理」改', 501));
route('GET', /^\/api\/activity$/, async () => J({ lines: [] }));

// 1688 規格檢查結果、新規格提醒（寫入端是書籤，P4 才搬）
route('GET', /^\/api\/check\/results$/, async () => J(await kvGet('offercheck', {})));
route('GET', /^\/api\/check\/newspecs$/, async () => J({ list: (await kvGet('offer_newspecs', [])).filter(x => !x.ack) }));
route('GET', /^\/api\/check\/todo$/, async () => {
  const t = await kvGet('check_todo', null); if (!t) return J({ items: [] });
  const res = await kvGet('offercheck', {});
  const left = (t.items || []).filter(x => !(res[x.offer] && String(res[x.offer].at) >= String(t.at)));
  return J({ at: t.at, mode: t.mode, total: (t.items || []).length, items: left });
});
route('POST', /^\/api\/check\/todo$/, async (q) => { await kvPut('check_todo', { at: nowStr(), mode: String(q.json.mode || ''), items: q.json.items || [] }); return J({ ok: true, n: (q.json.items || []).length }); });
route('POST', /^\/api\/check\/ack$/, async (q) => {
  const ids = new Set((q.json.ids || []).map(String)); const l = await kvGet('offer_newspecs', []);
  l.forEach(x => { if (ids.has(String(x.id))) x.ack = true; }); await kvPut('offer_newspecs', l); return J({ ok: true });
});

/* ---------- 1688 批量下單檔（舊 /api/export1688，server.ps1:1520～1633＋Split-1688Xls:438） ----------
 * po1688Build：純函式（不讀不寫雲端），算出 Excel 每一列與要寫進叫貨紀錄的列；測試時可以拿舊批次重跑逐列比對。
 *   req＝畫面送來的 { rows, memos }；orderinfo＝收貨資料；now＝Date（測試時固定）。
 */
const SPLIT_PLUS = /\s*＋\s*(?![^（(【]*[）)】])/, SPLIT_AND = /\s*＆\s*(?![^（(【]*[）)】])/;
const SPEC_PARTS = /\s*;\s+|\s*；\s*|\s+\/\s+|\s+(?=[^\s:：;；]{1,12}:\s)/;
const specParts = s => String(s == null ? '' : s).split(SPEC_PARTS).map(p => p.replace(/^[^:：]{1,12}:\s+/, '').trim()).filter(Boolean);
const offerOf = l => { const m = String(l == null ? '' : l).match(/offer\/(\d+)/i); return m ? m[1] : ''; };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const pcsOf = x => has(x, 'pcs') ? (parseInt(x.pcs) || 0) : (parseInt(x.qty) || 0);
// 照舊 PowerShell Sort-Object（Windows 繁中：英數在前、中文依筆畫、不分大小寫）。
//   Chrome 的中文排序把中文放在英文前面（offer123 會排到最後），所以先切成「英數段／中文段」一段一段比：類型不同英數在前，同類型才交給 Collator。
const zhColl = new Intl.Collator('zh-Hant-TW', { sensitivity: 'accent' });
const zhRuns = s => String(s).match(/[\x00-\x7f]+|[^\x00-\x7f]+/g) || [];
const zhCmp = (a, b) => {
  const x = zhRuns(a), y = zhRuns(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const ax = x[i].charCodeAt(0) < 128, bx = y[i].charCodeAt(0) < 128;
    if (ax !== bx) return ax ? -1 : 1;
    const c = zhColl.compare(x[i], y[i]); if (c) return c;
  }
  return x.length - y.length;
};
export function po1688Build(req, orderinfo, now) {
  const oi = orderinfo || { note: '', wh: {} };
  const items = (req.rows || []).filter(x => Number(x.qty) > 0).map(x => Object.assign({}, x, { wh: x.wh || '未指定' }))
    .sort((a, b) => zhCmp(String(a.wh), String(b.wh)) || zhCmp(String(a.seller || ''), String(b.seller || '')) || zhCmp(String(a.bc), String(b.bc)));
  if (!items.length) fail('沒有可以匯出的品項（要有叫貨數且 1688 規格已確定）');
  const addr = oi.wh || {};
  const missing = [...new Set(items.map(x => String(x.wh)))].sort(zhCmp).filter(w => !addr[w] || !addr[w].address);
  if (missing.length) fail('這些倉庫還沒填收貨地址：' + missing.join('、'));
  const stamp = pad2(now.getMonth() + 1) + pad2(now.getDate()) + '-' + pad2(now.getHours()) + pad2(now.getMinutes());
  // 同一個倉庫＋同一個賣家用同一個訂單號
  const sellerNo = {}; let k = 0;
  for (const it of items) {
    if (!it.seller) { const o = offerOf(it.link); it.seller = o ? 'offer' + o : ''; }
    const s = it.wh + '|' + it.seller; if (!has(sellerNo, s)) sellerNo[s] = stamp + '-' + String(++k).padStart(3, '0');
  }
  const onoOf = x => sellerNo[x.wh + '|' + x.seller];
  const memoBy = {}, memoOno = {};
  const memoPush = (o, t) => { (memoBy[o] = memoBy[o] || []).push(t); };
  for (const m of (req.memos || []).filter(m => m && m.host)) {
    const h = items.find(x => x.bc === m.host); if (!h) continue;
    const o = onoOf(h); memoOno[String(m.bc)] = [o, h]; memoPush(o, '另加（沒有連結，請一起出貨）：' + String(m.text));
  }
  for (const it of items) {
    const on = String(it.onote == null ? '' : it.onote).trim(); if (!on) continue;
    const o = onoOf(it); const pc = pcsOf(it);
    if (/\{(數量|合計)\}/.test(on)) {
      let tot = 0; for (const x of items) if (onoOf(x) === o && String(x.link) === String(it.link) && String(x.spec) === String(it.spec)) tot += pcsOf(x);
      memoPush(o, on.split('{數量}').join(String(pc)).split('{合計}').join(String(tot)));
    } else memoPush(o, `${on}（${pc} 件）`);
  }
  // 隨機款（＋）平均拆；組合款（＆）每個規格都下全部數量
  let xr = [];
  for (const it of items) {
    const sps = String(it.spec == null ? '' : it.spec).split(SPLIT_PLUS).filter(s => s.trim());
    if (sps.length <= 1) {
      const cps = String(it.spec == null ? '' : it.spec).split(SPLIT_AND).filter(s => s.trim());
      if (cps.length > 1) { cps.forEach(cp => xr.push(Object.assign({}, it, { spec: cp }))); continue; }
      xr.push(it); continue;
    }
    const q = parseInt(it.qty) || 0, n = sps.length, base = Math.floor(q / n), rem = q % n;
    for (let j = 0; j < n; j++) { const qj = base + (j < rem ? 1 : 0); if (qj <= 0) continue; xr.push(Object.assign({}, it, { spec: sps[j], qty: qj })); }
  }
  // 同訂單＋同商品＋同規格 → 合併一列，備註寫各款數量
  const mg = new Map();
  for (const it of xr) {
    const gk = `${onoOf(it)}|${offerOf(it.link) || String(it.link)}|${specParts(it.spec).join('|')}`;
    if (!mg.has(gk)) mg.set(gk, []); mg.get(gk).push(it);
  }
  xr = [];
  for (const [gk, g] of mg) {
    if (g.length === 1) { xr.push(g[0]); continue; }
    const c = Object.assign({}, g[0], { qty: g.reduce((s, x) => s + (parseInt(x.qty) || 0), 0), bc: g.map(x => String(x.bc)).join('+') });
    xr.push(c);
    const mt = g.map(x => { const lb = (has(x, 'style') && String(x.style).trim()) ? String(x.style).trim() : (has(x, 'rawName') && String(x.rawName).trim()) ? String(x.rawName).trim() : String(x.name); return lb + '*' + pcsOf(x); }).join(' ');
    memoPush(gk.split('|')[0], mt);
  }
  const rows = xr.map(it => {
    const parts = specParts(it.spec);
    const sp1 = parts.length >= 3 ? parts.join(';') : parts.length ? parts[0] : '';
    const sp2 = parts.length === 2 ? parts[1] : '';
    const ono = onoOf(it); const a = addr[String(it.wh)];
    let ad = String(a.address).trim(), pv = '', ct = '', ds = '', dt = ad;
    const am = ad.match(/^\s*(\S+?(省|自治区|市))\s*(\S+?(市|自治州|地区|盟))\s*(\S+?(区|县|市|旗))\s*(.*)$/);
    if (am) {
      pv = am[1]; ct = am[3]; ds = am[5]; dt = am[7].trim();
      for (const w of [pv, pv.replace(/省$/, ''), ct, ds]) if (w) dt = dt.split(w).join(' ');
      dt = dt.replace(/\s+/g, ' ').trim();
      const sm = dt.match(/^(\S+?(街道|镇|乡))\s+\1\s*(.*)$/); if (sm) dt = sm[1] + sm[3];
      dt = dt.replace(/\s+/g, '');
      ad = `${pv} ${ct} ${ds} ${dt}`;
    }
    let nt = String(oi.note == null ? '' : oi.note);
    if (memoBy[ono]) nt = (nt + '｜' + memoBy[ono].join('；')).replace(/^｜+/, '');
    return [ono, `${it.bc} ${it.name}`.trim(), parseInt(it.qty) || 0, sp1, sp2, String(a.name || ''), String(a.phone || ''), pv, ct, ds, dt, pv ? '' : ad, nt, offerOf(it.link) || String(it.link), '0'];
  });
  // 叫貨紀錄
  const bid = '1688批量下單_' + ymd(now) + '_' + pad2(now.getHours()) + pad2(now.getMinutes());
  const at = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) + ' ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes());
  const log = []; let i = 0;
  for (const it of items) {
    i++;
    log.push({ id: `${bid}-${i}`, batch: bid, at, ono: onoOf(it), wh: String(it.wh), bc: String(it.bc), name: has(it, 'rawName') ? String(it.rawName) : String(it.name),
      pcs: pcsOf(it), pack: has(it, 'pack') ? (parseInt(it.pack) || 0) : 1, qty: parseInt(it.qty) || 0, spec: String(it.spec == null ? '' : it.spec), offer: offerOf(it.link),
      seller: String(it.seller), order1688: '', price: '', status: '已產生下單檔', note: has(it, 'onote') ? String(it.onote == null ? '' : it.onote).trim() : '', matched: '' });
  }
  for (const m of req.memos || []) {
    const mo = memoOno[String(m.bc)]; if (!mo) continue; i++;
    log.push({ id: `${bid}-${i}`, batch: bid, at, ono: mo[0], wh: String(mo[1].wh), bc: String(m.bc), name: String(m.rawName == null ? '' : m.rawName), pcs: parseInt(m.pcs) || 0, pack: 1,
      qty: parseInt(m.qty) || 0, spec: '', offer: '', seller: String(mo[1].seller), order1688: '', price: '', status: '已產生下單檔', note: `掛單：跟 ${m.host} 同一張訂單（寫在備註）`, matched: '', host: String(m.host) });
  }
  // 一份最多 50 列，同一個訂單號不拆開（Split-1688Xls）
  const max = 50; let chunks = [rows];
  if (rows.length > max) {
    const groups = []; let prev = null, cur = null;
    rows.forEach(r => { if (r[0] !== prev || !cur) { cur = []; groups.push(cur); prev = r[0]; } cur.push(r); });
    chunks = []; let ch = [];
    for (const g of groups) {
      if (ch.length && ch.length + g.length > max) { chunks.push(ch); ch = []; }
      for (const r of g) { if (ch.length >= max) { chunks.push(ch); ch = []; } ch.push(r); }
    }
    if (ch.length) chunks.push(ch);
  }
  return { bid, at, rows, chunks, log, orders: Object.keys(sellerNo).length, memos: Object.keys(memoOno).length };
}
let tplCache = null;
export async function po1688Xls(rows) {
  if (!tplCache) { const r = await fetch(new URL('../purchase/1688-template.xls', import.meta.url)); if (!r.ok) fail('讀不到 1688 下單檔範本'); tplCache = await r.arrayBuffer(); }
  const X = XLSX_(); const wb = X.read(new Uint8Array(tplCache), { type: 'array', cellStyles: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  rows.forEach((r, i) => r.forEach((v, j) => {
    if (j !== 2 && String(v) === '') return;
    ws[X.utils.encode_cell({ r: i + 1, c: j })] = j === 2 ? { t: 'n', v: Number(v) } : { t: 's', v: String(v) };   // 舊版前面加 ' 讓 Excel 當文字：這裡直接存文字
  }));
  ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: 14 } });
  return X.write(wb, { bookType: 'biff8', type: 'array' });
}
const b64 = ab => { const u = new Uint8Array(ab); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
function download(name, ab) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ab], { type: 'application/vnd.ms-excel' })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
}
let last1688At = 0;
route('POST', /^\/api\/export1688$/, async (q) => {
  if (last1688At && Date.now() - last1688At < 90000) { const t = new Date(last1688At); fail(`剛剛 ${pad2(t.getHours())}:${pad2(t.getMinutes())}:${pad2(t.getSeconds())} 才產生過一份下單檔，為了避免重複，這次沒有產生。檔案已經在「下載」資料夾裡了；如果真的要再產生，請等 1 分半後再按。`); }
  const oi = await kvGet('orderinfo', { note: '', wh: {} });
  const now = new Date();
  const b = po1688Build(q.json, oi, now);
  // 別人（或別台電腦）90 秒內也產生過 → 一樣擋（舊版只擋同一台）
  const recent = (await orderLog()).some(r => String(r.batch).startsWith('1688批量下單_') && (now - new Date(String(r.at).replace(' ', 'T'))) < 90000 && r.batch !== b.bid);
  if (recent) fail('90 秒內已經有人產生過一份下單檔，為了避免重複，這次沒有產生。請先到叫貨紀錄看一下。');
  last1688At = Date.now();
  const files = [];
  const N = b.chunks.length;
  for (let k = 0; k < N; k++) files.push({ name: N > 1 ? `${b.bid}_第${k + 1}份共${N}份.xls` : `${b.bid}.xls`, ab: await po1688Xls(b.chunks[k]) });
  // 先寫叫貨紀錄（寫不進去就不給檔案，避免下了單卻沒紀錄），再存檔案給「上傳下單檔」書籤用、再下載
  await olAdd(b.bid, b.at, b.log.map(r => Object.assign(r, { by: q.me.user })));
  // 下單檔只留最新一批（舊系統留在「下單檔」資料夾；雲端不留歷史，免得越存越多）
  const data = {}; files.forEach(f => { data[f.name] = b64(f.ab); });
  await kvPut('orderfiles_data', data);
  await kvPut('orderfiles', { batch: b.bid.replace('1688批量下單_', ''), at: b.at, files: files.map(f => f.name), up: {} });
  files.forEach(f => download(f.name, f.ab));
  return J({ ok: true, file: '已下載到「下載」資料夾：' + files[0].name, rows: b.rows.length, orders: b.orders, memos: b.memos, parts: N });
});
route('GET', /^\/api\/orderfiles$/, async () => {
  const of = await kvGet('orderfiles', null); if (!of) return J({ batch: '', files: [] });
  return J({ batch: of.batch, files: of.files.map(n => ({ name: n, at: String(of.at).slice(5).replace('-', '/'), up: (of.up || {})[n] || '' })) });
});
route('GET', /^\/api\/orderfile$/, async (q) => {
  const m = String(q.query).match(/[?&]name=([^&]+)/); const nm = m ? decodeURIComponent(m[1]) : '';
  if (!/^1688批量下單_[0-9_]+(_小份\d+共\d+|_第\d+份共\d+份|_補單\d*)?\.xls$/.test(nm)) fail('檔名不對');
  const all = await kvGet('orderfiles_data', {}); if (!all[nm]) fail('找不到這個下單檔（雲端只留最新一批）');
  const bin = atob(all[nm]); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return { status: 200, type: 'application/vnd.ms-excel', body: u.buffer };
});
route('POST', /^\/api\/orderfile\/up$/, async (q) => {
  const of = await kvGet('orderfiles', null); if (!of) fail('找不到下單檔清單');
  of.up = of.up || {}; of.up[String(q.json.name)] = (() => { const d = new Date(); return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); })();
  await kvPut('orderfiles', of); return J({ ok: true });
});

/* ---------- 傳 1688 訂單號（舊 /api/orderlog/match，server.ps1:1728） ----------
 * 輸入：1688 匯出的 Excel／CSV，或書籤／貼上產生的 tsv（一行一筆，\t 分隔，第 1 欄是訂單號）。
 * 依 商品 ID＋規格＋數量 自動把 1688 訂單號填進叫貨紀錄。比對規則、分數、順序照舊。
 */
let T2S = null;
async function t2sLoad() {
  if (!T2S) { const m = await import(new URL('../purchase/t2s.js', import.meta.url).href); T2S = new Map(); for (let i = 0; i < m.PO_T2S.length; i += 2) T2S.set(m.PO_T2S[i], m.PO_T2S[i + 1]); }
  return T2S;
}
// 舊 Norm-Spec：繁轉簡（同一支 Windows 函式產生的對照表）→ 小寫 → 只留字母數字
export const poNormSpec = (s, t2s) => Array.from(String(s == null ? '' : s), c => t2s.get(c) || c).join('').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
// [datetime]::TryParse 的常見格式：2026-12-17 09:43、2026/12/17 9:43:05
const tParse = s => {
  const m = String(s == null ? '' : s).trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime() : null;
};
async function bodyText(b) { if (b == null) return ''; if (typeof b === 'string') return b; if (b.text) return await b.text(); if (b instanceof ArrayBuffer) return new TextDecoder().decode(b); return String(b); }
async function bodyBuf(b) { if (b == null) return new ArrayBuffer(0); if (typeof b === 'string') return new TextEncoder().encode(b).buffer; if (b.arrayBuffer) return await b.arrayBuffer(); return b; }
route('POST', /^\/api\/orderlog\/match$/, async (q) => {
  let fn = decodeURIComponent(q.headers['x-file-name'] || '').split(/[\\/]/).pop(); if (!fn) fn = '1688書籤.tsv';
  const L = [], rawLines = [], closedSet = new Set();
  const pick = (h, keys) => { for (const k of keys) for (const x of h) if (x && x.includes(k)) return x; return null; };
  let hdr = null, recs = [];
  if (/\.(xlsx|xls|csv)$/i.test(fn)) {
    const buf = await bodyBuf(q.body); if (buf.byteLength < 10) fail('檔案是空的');
    const isCsv = /\.csv$/i.test(fn);
    const wb = isCsv ? XLSX_().read(new TextDecoder('utf-8').decode(buf).replace(/^﻿/, ''), { type: 'string', raw: true }) : XLSX_().read(poZip64Fix(buf), { type: 'array' });
    const aoa = XLSX_().utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
    hdr = (aoa[0] || []).map(h => String(h == null ? '' : h).trim());
    recs = aoa.slice(1).map(r => { const h = {}; hdr.forEach((k, j) => { h[k] = String(r[j] == null ? '' : r[j]).trim(); }); return h; }).filter(h => Object.values(h).some(v => v !== ''));
  } else {
    const txt = await bodyText(q.body); if (txt.length < 10) fail('檔案是空的');
    for (const ln of txt.replace(/^﻿/, '').split(/\r?\n/)) {
      const c = ln.split('\t');
      if (c.length >= 10 && /^\d{10,}$/.test(c[0])) {
        rawLines.push(ln);
        if (c.length >= 11 && /关闭|關閉/.test(c[10])) { closedSet.add(c[0]); continue; }
        L.push({ order: c[0], offer: c[2], price: c[3], qty: c[4], sku: c[6], time: c[9], co: c[7] !== c[5] ? c[7] : '', ww: (c[8] !== c[6] && c[8].length <= 40) ? c[8] : '' });
      }
    }
  }
  if (hdr) {
    const hO = pick(hdr, ['订单编号', '订单号', '訂單編號', '訂單號']), hOf = pick(hdr, ['Offer ID', 'offerId', '商品ID', '货品ID', '商品编号', '货号ID']), hLk = pick(hdr, ['链接', '連結', 'URL', 'url']);
    const hS = pick(hdr, ['规格', 'SKU', '型号', '货品属性', '规格属性', '規格']), hQ = pick(hdr, ['数量', '采购数量', '數量']), hP = pick(hdr, ['单价', '單價']), hT = pick(hdr, ['创建时间', '下单时间', '订单创建', '下單時間']);
    if (!hO) fail('看不懂這個檔案：找不到「订单编号」欄。欄位有：' + hdr.join('、'));
    for (const r of recs) {
      let of = hOf ? r[hOf] : ''; if (!of && hLk) { const m = String(r[hLk]).match(/offer\/(\d+)/); if (m) of = m[1]; }
      const o = String(r[hO]).replace(/^[ '\t]+|[ '\t]+$/g, ''); if (!o) continue;
      L.push({ order: o, offer: String(of).replace(/\D/g, ''), price: hP ? r[hP] : '', qty: hQ ? r[hQ] : '', sku: hS ? r[hS] : '', time: hT ? r[hT] : '' });
    }
  }
  if (!L.length && !closedSet.size) fail('檔案裡沒有讀到任何 1688 訂單');
  const t2s = await t2sLoad(); const N = s => poNormSpec(s, t2s);
  // 讀到的明細存進 orders1688（「過去下過的規格」用）
  if (rawLines.length) {
    try {
      const have = new Set(); const cur = await kvGet('orders1688', []);
      for (const l0 of cur) { const c0 = String(l0).split('\t'); if (c0.length >= 2) have.add(c0[0] + '|' + c0[1]); }
      const add = []; for (const l0 of rawLines) { const c0 = l0.split('\t'); const k = c0[0] + '|' + c0[1]; if (!have.has(k)) { have.add(k); add.push(c0.slice(0, 10).join('\t')); } }
      if (add.length) await kvPut('orders1688', cur.concat(add));
    } catch (e) { console.warn('[叫貨] orders1688 沒有存到', e); }
  }
  const src = await orderLog(); const ol = src.map(r => Object.assign({}, r));
  const sellerWW = await kvGet('seller_ww', {});
  const used = new Set(), cand = [];
  let nClosed = 0;
  for (const r of ol) if (r.order1688 && closedSet.has(String(r.order1688)) && r.status !== '取消') {
    r.note = (String(r.note == null ? '' : r.note) + '｜1688 交易关闭 ' + r.order1688).replace(/^｜+/, ''); r.order1688 = ''; r.price = ''; r.matched = ''; if (r.status === '已下單') r.status = '已產生下單檔'; nClosed++;
  }
  const taken = {}; for (const r of ol) if (r.order1688 && r.offer) { const k = r.order1688 + '|' + r.offer; taken[k] = (taken[k] || 0) + 1; }
  L.forEach((x, li) => { const k = x.order + '|' + x.offer; if (taken[k] > 0) { taken[k]--; used.add(li); } });
  ol.forEach((r, ri) => {
    if (r.order1688 || r.status === '取消' || !r.offer) return;
    const subSpecs = String(r.spec == null ? '' : r.spec).split(/\s*[＋＆]\s*(?![^（(【]*[）)】])/).filter(s => s.trim()); const isMix = subSpecs.length > 1;
    let partSets = subSpecs.map(ss => ss.split(/\s*[;；]\s*|\s+\/\s+/).map(p => N(p.replace(/^[^:：]{1,12}[:：]\s*/, ''))).filter(Boolean));
    if (!partSets.length) partSets = [[]];
    const t0 = tParse(r.at) ?? -8.64e15;
    L.forEach((x, li) => {
      if (String(x.offer) !== String(r.offer)) return;
      const tx = tParse(x.time); if (tx != null && tx < t0 - 120000) return;   // 下單檔產生之前的舊訂單不算
      const ns = N(x.sku); let sc = 0;
      for (const ps of partSets) { let hit = 0; for (const p of ps) if (ns.includes(p)) hit++; const s1 = ps.length ? hit / ps.length : 0.5; if (s1 > sc) sc = s1; }
      if (!isMix && (parseInt('0' + String(x.qty == null ? '' : x.qty).replace(/\D/g, ''), 10) === (parseInt(r.qty) || 0))) sc += 0.5;
      const gap = tx != null ? Math.abs(tx - t0) / 60000 : 99999;
      cand.push({ ri, li, sc, gap });
    });
  });
  const done = new Set(); let n = 0;
  cand.sort((a, b) => (b.sc - a.sc) || (a.gap - b.gap));
  for (const c of cand) {
    if (done.has(c.ri) || used.has(c.li) || c.sc < 0.5) continue;
    const r = ol[c.ri], x = L[c.li];
    r.order1688 = x.order; if (x.price) r.price = String(x.price).replace(/[^\d.]/g, ''); if (r.status === '已產生下單檔') r.status = '已下單'; r.matched = '自動配對 ' + c.sc.toFixed(1);
    const sw = x.offer ? sellerWW[x.offer] : null;
    r.ww = x.ww ? x.ww : (sw ? String(sw.ww || '') : ''); r.co = x.co ? x.co : (sw ? String(sw.co || '') : '');
    done.add(c.ri); used.add(c.li); n++;
  }
  // 掛單（沒有商品 ID）→ 跟同一批、同一張訂單的主商品拿一樣的訂單號
  const gOrd = {}; for (const r of ol) if (/^\d{10,}$/.test(r.order1688 || '') && r.offer && r.status !== '取消') gOrd[r.batch + '|' + r.ono] = r.order1688;
  for (const r of ol) { if (r.order1688 || r.offer || r.status === '取消') continue; const g = gOrd[r.batch + '|' + r.ono]; if (g) { r.order1688 = g; if (r.status === '已產生下單檔') r.status = '已下單'; r.matched = '跟同訂單主商品'; n++; } }
  // 同一列合併下單的品 → 大家拿一樣的訂單號
  const nsp = s => specParts(s).join('|');
  const mOrd = {}; for (const r of ol) if (/^\d{10,}$/.test(r.order1688 || '') && r.offer && r.status !== '取消') mOrd[`${r.batch}|${r.ono}|${r.offer}|${nsp(r.spec)}`] = r.order1688;
  for (const r of ol) { if (r.order1688 || !r.offer || r.status === '取消') continue; const g = mOrd[`${r.batch}|${r.ono}|${r.offer}|${nsp(r.spec)}`]; if (g) { r.order1688 = g; if (r.status === '已產生下單檔') r.status = '已下單'; r.matched = '合併同一列'; n++; } }
  // 只寫有變的欄位
  const by = {};
  ol.forEach((r, i) => {
    const o = src[i];
    for (const k of ['order1688', 'price', 'status', 'matched', 'note', 'ww', 'co']) {
      if (!(k in r) && !(k in o)) continue;
      if (String(r[k] == null ? '' : r[k]) !== String(o[k] == null ? '' : o[k]) || (k in r) !== (k in o)) (by[r._doc] = by[r._doc] || []).push([['rows', r.id, k], r[k] == null ? '' : r[k]]);
    }
  });
  await olWrite(by);
  // 這次讀到、旺旺看起來正常的 → 更新 商品→賣家 對照
  let chg = false; for (const x of L) if (x.ww && x.co && x.offer) { sellerWW[x.offer] = { co: x.co, ww: x.ww }; chg = true; }
  if (chg) await kvPut('seller_ww', sellerWW);
  const left = ol.filter(r => !r.order1688 && r.status !== '取消').length;
  let tmin = Infinity; for (const x of L) { const tx = tParse(x.time); if (tx != null && tx < tmin) tmin = tx; }
  const miss = [];
  if (tmin !== Infinity) for (const r of ol) {
    if (r.order1688 || r.status === '取消') continue; const t0 = tParse(r.at); if (t0 == null || t0 < tmin - 300000) continue;
    const why = /交易关闭/.test(String(r.note || '')) ? '1688 訂單已關閉' : (!r.spec && r.offer) ? '沒有規格' : '1688 找不到這筆（可能沒下到單）';
    miss.push(`${r.bc}：${why}`);
  }
  return J({ ok: true, lines: L.length, matched: n, left, closed: closedSet.size, unmatchedClosed: nClosed, missing: miss });
});

/* ---------- 傳倉儲後台、傳麥頭（舊 server.ps1:1281～1360；P4 的書籤會用到） ---------- */
const hasProp = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);
route('GET', /^\/api\/backoffice\/pending$/, async (q) => {
  const mm = String(q.query || '').match(/(?:^\?|&)since=(\d{4}-\d{2}-\d{2})/); const since = mm ? mm[1] : '';
  let ol = (await orderLog()).filter(r => (r.order1688 || (since && String(r.at) >= since)) && r.status !== '取消' && !(hasProp(r, 'bo') && r.bo)).map(r => Object.assign({}, r));
  const M = await masterAll(); const inv = await itemsDoc();
  const iv = {}; (inv ? inv.items : []).forEach(x => { iv[String(x.bc)] = x; });
  if (since) {
    const ovs = await kvGet('overrides', null);
    ol = ol.filter(r => { const has = ovs && hasProp(ovs, String(r.bc)); return r.order1688 || (hasProp(iv, String(r.bc)) && !(has && (parseInt(ovs[r.bc]) || 0) <= 0)); });
    if (ovs) for (const r of ol) if (hasProp(ovs, String(r.bc)) && (parseInt(ovs[r.bc]) || 0) > 0) r.pcs = parseInt(ovs[r.bc]);
  }
  const gm = new Map(); for (const r of ol) { if (!gm.has(r.batch)) gm.set(r.batch, []); gm.get(r.batch).push(r); }
  let groups = [...gm].map(([batch, g]) => ({ batch, at: g[0].at, items: g.map(r => {
    const x = iv[String(r.bc)]; const nv = M.names[r.bc] ? [].concat(M.names[r.bc]) : null;
    return { id: r.id, bc: r.bc, name: r.name, style: x ? String(x.style == null ? '' : x.style) : (nv && nv.length > 1 ? String(nv[1]) : ''), size: x ? String(x.size == null ? '' : x.size) : (nv && nv.length > 2 ? String(nv[2]) : ''),
      pcs: parseInt(r.pcs) || 0, order: String(r.order1688 == null ? '' : r.order1688), wh: String(r.wh == null ? '' : r.wh), url: r.offer ? `https://detail.1688.com/offer/${r.offer}.html` : '', spec: String(r.spec == null ? '' : r.spec) };
  }) }));
  // 所有待傳的批次合併成「一張」叫貨單
  if (groups.length > 1) {
    const ats = groups.map(g => String(g.at)).sort();
    let atTxt = ats[0]; for (const a of ats.slice(1)) atTxt += '、' + a.replace(/^\d{4}-\d{2}-\d{2} /, '');
    groups = [{ batch: groups.map(g => g.batch).join('＋'), at: atTxt, items: groups.flatMap(g => g.items) }];
  }
  for (const g of groups) { const t = tParse(String(g.at).slice(0, 10)); const d = t != null ? new Date(t) : new Date(); g.note = `${d.getMonth() + 1}/${d.getDate()} 叫貨數`; }
  return J({ ok: true, batches: groups });
});
route('POST', /^\/api\/backoffice\/done$/, async (q) => {
  const ids = new Set((q.json.ids || []).map(String)); const bo = String(q.json.orderId == null ? '' : q.json.orderId);
  const by = {}; let n = 0;
  for (const r of await orderLog()) if (ids.has(String(r.id))) { (by[r._doc] = by[r._doc] || []).push([['rows', r.id, 'bo'], bo]); n++; }
  await olWrite(by);
  let sv = null; try { sv = await saveSheet(bo); } catch (e) { console.warn('[叫貨] 叫貨單沒存到', e); }
  // 這一輪已存成叫貨單 → 手動改的叫貨數清掉（先備份），下一輪從系統算的數字重新開始
  if (n > 0) { try { const ov = await kvGet('overrides', {}); await kvPut('overrides_backup', { at: nowStr(), bo, overrides: ov }); await kvPut('overrides', {}); } catch (e) { console.warn('[叫貨] 叫貨數沒清掉', e); } }
  return J({ ok: true, marked: n, sheet: sv ? sv.id : '' });
});
route('GET', /^\/api\/marks\/pending$/, async () => {
  let ol = (await orderLog()).filter(r => /^\d{10,}$/.test(String(r.order1688 || '')) && r.status !== '取消' && hasProp(r, 'bo') && r.bo && !/^test/.test(String(r.bo)) && !(hasProp(r, 'mk') && r.mk));
  // 只傳「這一輪」：最新一張倉儲後台叫貨單，加上同一天叫貨的其他叫貨單
  const nums = ol.map(r => String(r.bo)).filter(s => /^-?\d+$/.test(s)).map(Number);
  if (nums.length) {
    const boMax = String(Math.max(...nums));
    const days = ol.filter(r => String(r.bo) === boMax).map(r => String(r.at).slice(0, 10)).sort(); const day = days[days.length - 1] || '';
    ol = ol.filter(r => String(r.bo) === boMax || (day && String(r.at).startsWith(day) && /^\d+$/.test(String(r.bo))));
  }
  const sw = await kvGet('seller_ww', {}); const mi = await markIndex();
  const gm = new Map(); for (const r of ol) { const k = String(r.order1688); if (!gm.has(k)) gm.set(k, []); gm.get(k).push(r); }
  const list = [...gm].map(([order, g]) => {
    let ww = '', co = ''; for (const r of g) if (r.ww) { ww = r.ww; co = r.co; break; }
    if (!ww) for (const r of g) { const x = sw[String(r.offer)]; if (x) { ww = x.ww; co = x.co; break; } }
    return { order, ww, co, bo: String(g[0].bo), at: String(g[0].at), items: g.map(r => `${r.bc} ${r.name}`), png: has(mi, order) };   // 麥頭圖：倉儲後台書籤下載時存上雲端的那份
  });
  const ats = ol.map(r => String(r.at)).sort();
  const bInfo = ol.length ? { bo: [...new Set(ol.map(r => String(r.bo)))].sort().join('、#'), from: ats[0], to: ats[ats.length - 1] } : null;
  return J({ ok: true, v: 2, batch: bInfo, msg: '你好刚刚有下单 麻烦安排改价(如果不需要改价，可自动略过讯息)唛头也再麻烦帮忙安排贴在外箱(如果无法协助张贴唛头 可略过此讯息) 以往有安排独立包装的商品，再麻烦了 谢谢', orders: list });
});
route('POST', /^\/api\/marks\/done$/, async (q) => {
  const os = new Set((q.json.orders || []).map(String)); const now = nowStr(); const by = {}; let n = 0;
  for (const r of await orderLog()) if (os.has(String(r.order1688))) { (by[r._doc] = by[r._doc] || []).push([['rows', r.id, 'mk'], now]); n++; }
  await olWrite(by);
  // 傳完的麥頭圖清掉（文件留著、內容清空），索引拿掉
  const mi = await markIndex(); for (const o of os) if (has(mi, o)) { try { await kvPut('mark_' + o, { name: '', at: now, b64: '' }); await kvField('marks_index', o, undefined); } catch (e) { } }
  try { const lg = await kvGet('marks_sent_log', []); lg.push([now, [...os].join(','), String(q.json.note == null ? '' : q.json.note), q.me.user].join('\t')); await kvPut('marks_sent_log', lg.slice(-500)); } catch (e) { }
  return J({ ok: true, marked: n });
});

/* ---------- 麥頭圖（倉儲後台書籤下載時順便存一份上雲端，💬 傳麥頭書籤從雲端拿） ----------
 *   po_misc/mark_{訂單號}＝{ name, at, b64 }；索引 po_misc/marks_index＝{ 訂單號: 存的時間 }。傳完（marks/done）把圖清成空的、索引拿掉。
 */
async function markIndex() { return await kvGet('marks_index', {}); }
route('POST', /^\/api\/marks\/png\/(\d{10,})$/, async (q, m) => {
  const buf = await bodyBuf(q.body); if (buf.byteLength < 100) fail('麥頭圖是空的');
  if (buf.byteLength > 450 * 1024) fail('麥頭圖太大（超過 450 KB）');
  await kvPut('mark_' + m[1], { name: m[1] + '.png', at: nowStr(), b64: b64(buf) });
  await kvField('marks_index', m[1], nowStr());
  return J({ ok: true });
});
route('GET', /^\/api\/marks\/png\/(\d{10,})$/, async (q, m) => {
  const f = await kvGet('mark_' + m[1], null);
  if (!f || !f.b64) {   // 雲端沒有（倉儲後台書籤沒抓到）→ 小幫手開著的話，拿這台電腦下載資料夾裡的
    let r = null; try { r = await helperFetch('/h/marks/png/' + m[1]); } catch (e) { }
    if (r && r.ok) return { status: 200, type: 'image/png', body: await r.arrayBuffer() };
    fail('雲端找不到這張麥頭（倉儲後台書籤下載麥頭時會存一份上來）' + (r ? '，這台電腦的下載資料夾也沒有' : '；也可以打開叫貨小幫手，從下載資料夾拿'), 404);
  }
  const bin = atob(f.b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return { status: 200, type: 'image/png', body: u.buffer };
});

/* ---------- 🔍 檢查 1688 書籤回報（舊 /api/check/result，server.ps1:880） ---------- */
route('POST', /^\/api\/check\/result$/, async (q) => {
  const req = q.json; const o = String(req.offer == null ? '' : req.offer); if (!/^\d{6,}$/.test(o)) fail('缺少 offer');
  const now = nowStr(); req.at = now;
  await kvField('offercheck', o, req);   // 一個商品一格，不整份重寫
  const names = req.skus && typeof req.skus === 'object' ? Object.keys(req.skus) : [];
  let nw = [];
  if (names.length && !req.err) {
    const kn = await kvGet('offer_skus_known', {}); const nm = x => String(x).replace(/\s+/g, '');
    if (has(kn, o)) {
      const old = new Set([].concat(kn[o] || []).map(nm));
      nw = names.filter(x => !old.has(nm(x)));
      if (nw.length) {
        const nl = await kvGet('offer_newspecs', []);
        const d = new Date(); const stamp = ymd(d) + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
        nl.push({ id: `${o}-${stamp}`, offer: o, at: now, names: nw, bcs: [].concat(req.bcs || []), ack: false });
        await kvPut('offer_newspecs', nl);
        await kvField('offer_skus_known', o, [].concat(kn[o] || []).concat(nw));
      }
    } else await kvField('offer_skus_known', o, names);
  }
  return J({ ok: true, newSpecs: nw.length });
});

/* ---------- 書籤轉接視窗（?po-relay=1） ----------
 * 書籤跑在 1688、倉儲後台的頁面上，讀不到儀表板的登入，也不能直接叫這裡的程式。
 * 所以書籤先 window.open 一個小的儀表板視窗（登入跟主視窗共用），用 postMessage 把 /api 要求送過來，這裡照叫貨頁同一支 poApi 處理再回傳。
 * 只收下面這幾個網站送來的訊息；回覆只送回原來那個視窗（e.source、e.origin）。
 */
export const PO_BMV = { ord: 3, bo: 8, us: 3, up: 3, mk: 4, ck: 2 };   // 🔴 要跟 purchase/app.html 的 BMV 一樣（書籤內容改了兩邊一起 +1）
const RELAY_ORIGINS = [/^https:\/\/([a-z0-9-]+\.)*1688\.com$/, /^https:\/\/playbox-admin-playbox-a-s-projects\.vercel\.app$/, /^https:\/\/ec\.mallbic\.com$/];
const relayOriginOk = o => RELAY_ORIGINS.some(re => re.test(o)) || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o));
// 轉接只放行書籤真的會叫的路由（purchase/app.html 各 BOOKMARKLET 裡的 LF(...)）；其他（全部清除、改母表…）一律 403。
// 🔴 書籤多叫一支新路由，要加在這裡。
export const PO_RELAY_ALLOW = [
  ['GET', /^\/api\/bmver$/],
  ['POST', /^\/api\/orderlog\/match$/],                                   // 📥 傳 1688 訂單
  ['GET', /^\/api\/backoffice\/pending$/], ['POST', /^\/api\/backoffice\/(done|master)$/],   // 📤 傳到倉儲後台
  ['GET', /^\/api\/marks\/pending$/], ['POST', /^\/api\/marks\/done$/],     // 💬 傳麥頭
  ['GET', /^\/api\/marks\/png\/\d+$/], ['POST', /^\/api\/marks\/png\/\d+$/],
  ['GET', /^\/api\/orderfiles$/], ['GET', /^\/api\/orderfile$/], ['POST', /^\/api\/orderfile\/up$/],   // 📤 上傳下單檔
  ['POST', /^\/api\/usale\/beat$/],                                       // 🔁 uSale 自動匯出
  ['GET', /^\/api\/check\/todo$/], ['POST', /^\/api\/check\/result$/],      // 🔍 檢查 1688
];
export const poRelayAllowed = (method, path) => { const m = String(method || 'GET').toUpperCase(); return PO_RELAY_ALLOW.some(([mm, re]) => mm === m && re.test(path)); };
let relayOn = false;
export function poRelayStart() {
  if (relayOn) return; relayOn = true;
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#0f172a;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;font:15px sans-serif;text-align:center;padding:16px';
  let n = 0, lastPath = '';
  const draw = () => {
    const me = poMe();
    if (!me) { box.remove(); return; }   // 還沒登入：把登入畫面露出來
    box.innerHTML = `<div style="font-size:28px">🔗</div><b>叫貨系統連線視窗</b><div>書籤正在用這個視窗跟叫貨系統連線（${esc(me.name)}）</div>`
      + `<div style="color:#fbbf24">書籤跑完之前請不要關掉</div><div style="color:#94a3b8;font-size:12px">已處理 ${n} 個要求${lastPath ? '：' + esc(lastPath) : ''}</div>`;
    if (!box.isConnected) document.body.appendChild(box);
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  setInterval(draw, 1500); draw();
  window.addEventListener('message', async (e) => {
    const d = e.data; if (!d || d.poRelay !== 1 || !e.source) return;
    if (!relayOriginOk(e.origin)) { console.warn('[叫貨轉接] 不接受這個網站的要求：' + e.origin); return; }
    const reply = msg => { try { e.source.postMessage(Object.assign({ poRelay: 1 }, msg), e.origin); } catch (x) { } };
    if (d.op === 'ping') { const me = poMe(); reply({ op: 'pong', state: me ? 'ready' : 'login', user: me ? me.name : '' }); return; }
    if (d.op !== 'api') return;
    n++; lastPath = String(d.method || 'GET') + ' ' + String(d.path || ''); draw();
    let r;
    if (!poRelayAllowed(d.method, String(d.path || ''))) { console.warn('[叫貨轉接] 書籤不能叫這個功能：' + lastPath); reply({ op: 'res', id: d.id, ...J({ error: '書籤不能使用這個功能（' + lastPath + '），請到儀表板的叫貨頁操作' }, 403) }); return; }
    try { r = await poApi({ method: d.method, path: String(d.path || ''), query: String(d.query || ''), headers: d.headers || {}, body: d.body }); }
    catch (x) { r = J({ error: x.message || String(x) }, 500); }
    reply({ op: 'res', id: d.id, status: r.status, type: r.type, body: r.body });
  });
}

/* ---------- 倉儲後台母表比對（舊 tools/bo_compare.ps1＋server.ps1 Import-Map 裡倉儲後台那幾段；P5 改在網頁算） ----------
 * 📤 傳到倉儲後台書籤讀後台母表（只讀）→ POST /api/backoffice/master → 比對：
 *   補 1688 連結（叫貨系統沒有對照的品 → 待確認建議，src＝倉儲後台）、補儲位（在售、沒儲位的）、
 *   連結相同＋訂單下過這個規格＋樣式尺寸對得上 → 待確認轉確定（src＝自動確定）、列出連結不同的。
 * 純函式 poBoCompare 照 bo_compare.ps1 逐段翻（PowerShell 的雜湊表不分大小寫：條碼、規格的查表這裡也不分）。
 * 跟舊版的差別：舊版還會讀本機「1688對照_自動確定.csv」只為了不重複列；這裡改看母表裡已經是「自動確定」的。
 */
export function poBoCompare(products, d, t2s) {
  const Simp = s => { if (!s) return ''; return Array.from(String(s), c => t2s.get(c) || c).join('').toLowerCase().replace(/號/g, '号').replace(/[橘桔]/g, '橙'); };
  const lc = o => { const m = new Map(); for (const [k, v] of Object.entries(o || {})) { const q = k.toLowerCase(); if (!m.has(q)) m.set(q, v); } return m; };
  const map = lc(d.map), names = lc(d.names), whMap = lc(d.wh), locMap = lc(d.loc), edits = lc(d.edits);
  const stock = new Map(); for (const r of d.items || []) stock.set(String(r.bc).toLowerCase(), r);
  const byOrder = new Map(), skuOf = new Map();
  for (const l of d.orders1688 || []) {
    const c = String(l).split('\t'); if (c.length < 10 || !c[2]) continue;
    if (!byOrder.has(c[0])) byOrder.set(c[0], []); byOrder.get(c[0]).push({ offer: c[2], sku: c[6], title: c[5] });
    if (!skuOf.has(c[2])) skuOf.set(c[2], new Map()); const sk = skuOf.get(c[2]); const kq = String(c[6] == null ? '' : c[6]).toLowerCase(); if (!sk.has(kq)) sk.set(kq, c[6]);
  }
  const crit = '0123456789一二三四五六七八九十单双大中小高低长短男女儿童';
  const SpecFits = (spec, style, size) => {
    const sp2 = Simp(spec).replace(/\s/g, ''); if (!sp2) return false;
    const parts = [String(style == null ? '' : style), String(size == null ? '' : size)].flatMap(x => x.split(/[\s/／,，]+/))
      .map(x => Simp(x).replace(/[()（）\[\]【】]/g, '')).filter(x => x && !['f', '单个', '均码', '一般', '单包'].includes(x));
    if (!parts.length) return true;
    for (const pt of parts) {
      const ch = Array.from(pt).filter(x => x !== '色' && x !== '款' && x !== '.' && x !== '*'); if (!ch.length) continue;
      const h = ch.filter(x => sp2.includes(x)).length; if (h / ch.length < 0.5) return false;
    }
    const want = Simp(String(style == null ? '' : style) + String(size == null ? '' : size)).replace(/\s/g, '');
    for (const x of want) if (crit.includes(x) && !sp2.includes(x)) return false;
    return true;
  };
  const OfferOf = m => { const x = m && String(m.link || '').match(/offer\/(\d+)/i); return x ? x[1] : ''; };
  const linkOut = [], autoOut = [], conf = [], locOut = []; const stat = {}; const S = k => { stat[k] = 1 + (stat[k] | 0); };
  const seen = new Set();
  for (const p of products) {
    const bc = String(p.barcode == null ? '' : p.barcode).trim(); if (!/^[A-Z]{1,2}\d{1,4}-\d{1,3}$/i.test(bc)) { S('後台條碼格式怪'); continue; }
    const bk = bc.toLowerCase(); if (seen.has(bk)) continue; seen.add(bk);
    const inStock = stock.has(bk); const nm = names.get(bk);
    const style = nm ? nm[1] : String(p.style == null ? '' : p.style), size = nm ? nm[2] : String(p.size == null ? '' : p.size);
    let ourWh = String(whMap.get(bk) == null ? '' : whMap.get(bk)); const ed = edits.get(bk); if (ed && ed.wh) ourWh = String(ed.wh);
    const lm = locMap.get(bk); const st = stock.get(bk);
    if (inStock && p.location && !(lm && lm.st !== '倉儲後台') && !(st && st.loc)) locOut.push({ bc, loc: p.location });
    if (!ourWh && p.warehouse) { S('補倉庫'); if (inStock) S('補倉庫(在售)'); }
    const u = String(p.orderUrl == null ? '' : p.orderUrl); let bof = '', how = '', mm;
    if ((mm = u.match(/offer\/(\d+)/i))) { bof = mm[1]; how = '商品連結'; }
    else if ((mm = u.match(/orderId=(\d+)/i))) {
      const lines = byOrder.get(mm[1]) || []; const ofs = [...new Set(lines.map(x => x.offer))].sort();
      if (ofs.length === 1) { bof = ofs[0]; how = '舊訂單'; }
      else if (ofs.length > 1) {
        let best = null, bs = 0; const nt = Simp(String(p.name == null ? '' : p.name).replace(/【[^】]*】/g, '')).replace(/\s/g, '');
        for (const o of ofs) {
          const t = Simp(lines.find(x => x.offer === o).title).replace(/\s/g, ''); let h = 0;
          for (let i = 0; i < nt.length - 1; i++) if (t.includes(nt.substr(i, 2))) h++;
          const sc = nt.length > 1 ? h / (nt.length - 1) : 0; if (sc > bs) { bs = sc; best = o; }
        }
        if (bs >= 0.5) { bof = best; how = '舊訂單(多商品挑標題)'; } else S('後台連結:舊訂單多商品對不出');
      } else S('後台連結:舊訂單不在三個月內');
    } else if (u) S('後台連結:其他格式');
    if (!bof) continue; S('後台有可用連結');
    let m = map.get(bk); if (m && (m.src === '倉儲後台' || String(m.reason == null ? '' : m.reason).includes('原：倉儲後台'))) m = null;
    const of = OfferOf(m); const pend = !!(m && m.pending); const sk = skuOf.get(bof);
    if (!m) {
      let spec = String(p.spec1688 == null ? '' : p.spec1688);
      if (!spec && sk && sk.size === 1) spec = [...sk.values()][0];
      if (!spec && sk) { const fit = [...sk.values()].filter(x => SpecFits(x, style, size)); if (fit.length === 1) spec = fit[0]; }
      linkOut.push({ bc, link: `https://detail.1688.com/offer/${bof}.html`, spec, note: `倉儲後台母表的下單連結（${how}）` + (spec ? '' : '；規格請自己填') });
      S('補連結'); if (inStock) S('補連結(在售)');
    } else if (pend) {
      if (of === bof) {
        const ok = m.spec && sk && sk.has(String(m.spec).toLowerCase()) && SpecFits(m.spec, style, size);
        if (ok) { autoOut.push({ bc, offer: bof, spec: m.spec, name: nm ? nm.join('｜') : '', note: `倉儲後台連結相同＋訂單下過此規格＋樣式尺寸對得上（${m.src}）` }); S('待確認→可轉確定'); if (inStock) S('待確認→可轉確定(在售)'); }
        else S('待確認:連結同但規格不確定');
      } else { conf.push({ '品項條碼': bc, '類型': '待確認建議和後台不同', '叫貨系統連結': m.link, '叫貨系統規格': m.spec, '後台連結': `https://detail.1688.com/offer/${bof}.html`, '後台原始連結': u, '在售': inStock }); S('待確認:和後台不同'); }
    } else {
      if (of && of !== bof) { conf.push({ '品項條碼': bc, '類型': '已確定但和後台不同', '叫貨系統連結': m.link, '叫貨系統規格': m.spec, '後台連結': `https://detail.1688.com/offer/${bof}.html`, '後台原始連結': u, '在售': inStock }); S('已確定:和後台不同'); }
      else S('已確定:和後台一致');
    }
  }
  const oldAuto = ((d.boSync && d.boSync.auto) || []).filter(Boolean);
  const have = new Set(oldAuto.map(x => String(x.bc).toLowerCase()));
  for (const [k, v] of map) if (v && v.src === '自動確定') have.add(k);   // 代替舊版的 1688對照_自動確定.csv
  const add = autoOut.filter(x => x.name && !have.has(x.bc.toLowerCase()));
  const sync = { syncedAt: d.now || '', links: linkOut, locs: locOut, auto: [...oldAuto, ...add], conflicts: conf, stat };
  return { sync, add, stat };
}
// 把比對結果套進母表（照 Import-Map：補連結只補「沒有對照或原本就是倉儲後台建議」的、按過「不對」的同規格不補；自動確定只動待確認、連結規格一模一樣的；儲位只補沒有的）
export function poBoApply(sync, d) {
  const pairsByShard = {}; const put = (bc, path, v) => { (pairsByShard[poShardOf(bc)] = pairsByShard[poShardOf(bc)] || []).push([path, v]); };
  const conf = d.confirmed || {}; const map = Object.assign({}, d.map); const n = { link: 0, auto: 0, loc: 0 };
  const rejSame = (bc, spec) => conf[bc] && conf[bc].rejected && conf[bc].spec === spec;
  for (const r of sync.links) {
    const cur = map[r.bc]; if (!/offer\/\d+/.test(r.link)) continue;
    if (cur && !(cur.src === '倉儲後台' && cur.pending)) continue;
    if (rejSame(r.bc, r.spec)) continue;
    const e = { link: r.link, spec: r.spec, title: '', seller: '', ww: '', price: '', src: '倉儲後台', pending: true, reason: String(r.note || ''), alt: '' };
    if (!cur || JSON.stringify(cur) !== JSON.stringify(e)) { put(r.bc, ['map', r.bc], e); n.link++; }
    map[r.bc] = e;
  }
  for (const r of sync.auto) {
    const cur = map[r.bc]; if (!cur || !cur.pending) continue;
    if (conf[r.bc] && conf[r.bc].rejected) continue;
    if (cur.spec !== r.spec || !new RegExp('offer/' + r.offer + '\\b').test(String(cur.link || ''))) continue;
    const e = Object.assign({}, cur, { pending: false, reason: `自動確定（原：${cur.src}）：${r.note || ''}`, src: '自動確定' });
    put(r.bc, ['map', r.bc], e); map[r.bc] = e; n.auto++;
  }
  for (const r of sync.locs) {
    const cur = (d.loc || {})[r.bc];
    if (cur && cur.st !== '倉儲後台') continue;
    if (cur && cur.loc === r.loc) continue;
    put(r.bc, ['loc', r.bc], { loc: r.loc, st: '倉儲後台' }); n.loc++;
  }
  return { pairsByShard, n };
}
route('POST', /^\/api\/backoffice\/master$/, async (q) => {
  const pr = (q.json && q.json.products) || []; if (!Array.isArray(pr) || pr.length < 100) fail('後台母表資料太少，沒有更新');
  const [t2s, M, inv, orders1688, boSync, confirmed] = await Promise.all([t2sLoad(), masterAll(), itemsDoc(), kvGet('orders1688', []), kvGet('bo_sync', null), kvGet('confirmed', {})]);
  const now = nowStr();
  const r = poBoCompare(pr, { map: M.map, names: M.names, wh: M.wh, loc: M.loc, edits: M.edits, items: inv ? inv.items : [], orders1688, boSync, now }, t2s);
  await kvPut('backoffice_master', { syncedAt: now, products: pr });
  await kvPut('bo_sync', r.sync);
  const ap = poBoApply(r.sync, { map: M.map, loc: M.loc, confirmed });
  for (const [sh, pairs] of Object.entries(ap.pairsByShard)) for (let i = 0; i < pairs.length; i += 400) await hotWrite('po_master', sh, pairs.slice(i, i + 400));
  const s = r.stat;
  const msg = `後台母表 ${pr.length} 筆已同步：新轉確定 ${ap.n.auto} 筆、新連結建議 ${s['補連結'] | 0} 筆、連結和後台不同 ${(s['待確認:和後台不同'] | 0) + (s['已確定:和後台不同'] | 0)} 筆`;
  try { const h = await kvGet('master_history', []); h.push(now + '\t' + msg); await kvPut('master_history', h.slice(-500)); } catch (e) { }
  const detail = [`新增自動確定=${r.add.length}`, `補儲位=${r.sync.locs.length}`, `在系統品項=${inv ? inv.items.length : 0}`, ...Object.entries(s).map(([k, v]) => `${k}=${v}`)];
  return J({ ok: true, msg, detail, applied: ap.n });
});

/* ---------- 叫貨小幫手（P5，tools/po-helper/po-helper.ps1，跑在使用者電腦 localhost:8081） ----------
 * 儀表板是公開的，知蝦／莫筆克金鑰與電腦裡的檔案不能放上來，所以這幾個功能交給小幫手：
 *   知蝦（/h/zhixia/*）、庫存警示（/h/stockalert*）、下載資料夾的 uSale 商品列表（/h/usale/*）、麥頭圖（/h/marks/png/*）。
 * 知蝦每日推薦、庫存警示、追蹤的店、庫存行情：小幫手讀到就存一份上雲端（內容有變才寫），小幫手沒開時顯示雲端那份＋提示。
 * 新品選品（/api/zhixia/newpick 等）還留在舊叫貨系統。
 */
export const PO_HELPER = 'http://localhost:8081';
const HELPER_DOWN = '這個功能要先打開「叫貨小幫手」（雙擊 ec-dashboard\\tools\\po-helper\\啟動叫貨小幫手.cmd，視窗開著就好）';
async function helperFetch(path, opt) {
  const o = opt || {}; const c = new AbortController(); const t = setTimeout(() => c.abort(), o.timeout || 20000);
  try {
    return await fetch(PO_HELPER + path, { method: o.method || 'GET', cache: 'no-store', signal: c.signal,
      headers: o.body != null ? { 'Content-Type': 'text/plain' } : undefined, body: o.body != null ? JSON.stringify(o.body) : undefined });
  } catch (e) { throw new PoErr(HELPER_DOWN, 503); } finally { clearTimeout(t); }
}
async function helperJson(path, opt) {
  const r = await helperFetch(path, opt); let j = null; try { j = await r.json(); } catch (e) { }
  if (!r.ok) fail((j && j.error) || ('叫貨小幫手回應失敗（' + r.status + '）'), r.status >= 500 ? 502 : r.status);
  return j;
}
// 讀小幫手，成功就把結果存一份雲端（內容不同才寫）；小幫手沒開就回雲端那份（off＝小幫手沒開）
async function helperCached(key, path, pick) {
  try {
    const j = await helperJson(path, { timeout: 120000 });
    const keep = pick ? pick(j) : j;
    try { const old = await kvGet(key, null); if (JSON.stringify(old && old.v) !== JSON.stringify(keep)) await kvPut(key, { at: nowStr(), v: keep }); } catch (e) { console.warn('[叫貨小幫手] 雲端備份寫不進去', key, e); }
    return { j, off: false };
  } catch (e) {
    if (!(e instanceof PoErr) || e.status !== 503) throw e;
    const c = await kvGet(key, null); return { j: c ? c.v : null, off: true, at: c ? c.at : '' };
  }
}
const ZX_PASS = /^\/api\/zhixia\/(tools|call|cats|rank|shop\/search|shop\/add|shop\/remove|shop\/items|stockmkt|stockkw|daily\/run)$/;
route('GET', /^\/api\/zhixia\/status$/, async () => J(await helperJson('/h/zhixia/status')));
route('POST', ZX_PASS, async (q) => J(await helperJson(q.path.replace('/api/', '/h/'), { method: 'POST', body: q.json || {}, timeout: 600000 })));
route('POST', /^\/api\/zhixia\/newpick$/, async () => fail('新品選品還在舊的叫貨系統，請到舊系統查', 501));
route('GET', /^\/api\/zhixia\/daily$/, async () => {
  const r = await helperCached('zhixia_daily_cache', '/h/zhixia/daily', j => ({ status: j.status, reco: j.reco }));
  if (!r.j) fail(HELPER_DOWN, 503);
  const out = { ok: true, status: r.j.status, reco: r.j.reco };
  if (r.off && out.status) out.status = Object.assign({}, out.status, { offline: `叫貨小幫手沒開，顯示雲端備份（${r.at}）` });
  return J(out);
});
route('GET', /^\/api\/zhixia\/(shops|stockmkt)$/, async (q, m) => {
  const r = await helperCached('zhixia_' + m[1] + '_cache', '/h/zhixia/' + m[1], j => j.data);
  if (!r.j) fail(HELPER_DOWN, 503);
  return J({ ok: true, data: r.j, offline: r.off });
});
route('GET', /^\/api\/stockalert$/, async () => {
  const r = await helperCached('stockalert_cache', '/h/stockalert');
  if (!r.j) return J({ ok: true, file: '', updated: '', total: 0, count: 0, soldOut: 0, alerts: [], reason: HELPER_DOWN });
  return J(r.off ? Object.assign({}, r.j, { offline: true, note: `叫貨小幫手沒開，顯示雲端備份（${r.at}）` }) : r.j);
});
route('GET', /^\/api\/stockalert\/refresh$/, async () => {
  try { return J(await helperJson('/h/stockalert/refresh')); }
  catch (e) { if (e instanceof PoErr && e.status === 503) return J({ state: 'none' }); throw e; }
});
route('POST', /^\/api\/stockalert\/refresh$/, async () => J(await helperJson('/h/stockalert/refresh', { method: 'POST', body: {} })));

/* ---------- uSale 自動匯入（照 server.ps1 Auto-Import）：叫貨頁每分鐘問一次 /api/inv/stamp 時順便看小幫手的下載資料夾 ----------
 * 下載資料夾最新的「各倉_商品列表」比目前的商品列表新、而且 15 秒內沒在變 → 從小幫手拿檔案 → 照「選擇檔案」同一支 importInventory 匯入。
 * 結果記在 po_misc/auto_import（舊系統 data/auto_import.json 同形狀＋by）；同一個檔案失敗過就不再試（重新整理才會再試）。
 */
let autoBusy = null, autoChk = 0, autoDone = '', autoFail = '';
async function autoImportTick(me) {
  if (autoBusy) return autoBusy;
  if (Date.now() - autoChk < 30000) return; autoChk = Date.now();
  autoBusy = (async () => {
    let lt; try { lt = await helperJson('/h/usale/latest'); } catch (e) { return; }   // 小幫手沒開：不自動匯入
    const f = lt && lt.file; if (!f || f.name === autoFail) return;
    const key = f.name + '|' + f.mtime; if (key === autoDone) return;
    if (f.ageSec < 15) return;   // 可能還在下載
    const cur = await itemsDoc(); const r0 = cur && cur.report && cur.report[0];
    if (r0) {
      if (r0.file === f.name) { autoDone = key; return; }
      const d = new Date(f.mtime); const fs = ymd(d).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3') + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      if (r0.asOf && fs <= r0.asOf) return;   // 不比現在的新
    }
    try {
      const resp = await helperFetch('/h/usale/file?name=' + encodeURIComponent(f.name), { timeout: 120000 });
      if (!resp.ok) { let j = null; try { j = await resp.json(); } catch (e) { } throw new Error((j && j.error) || ('小幫手讀不到檔案（' + resp.status + '）')); }
      const blob = await resp.blob();
      const r = await importInventory(blob, f.name, f.mtime); autoDone = key;
      await kvPut('auto_import', { at: nowStr(true), file: f.name, count: r.items.length, ok: true, msg: `自動匯入 ${f.name}：${r.items.length} 筆`, by: me ? me.user : '' });
    } catch (e) {
      autoFail = f.name;
      try { await kvPut('auto_import', { at: nowStr(true), file: f.name, ok: false, msg: '自動匯入失敗：' + (e.message || e), by: me ? me.user : '' }); } catch (x) { }
    }
  })().finally(() => { autoBusy = null; });
  return autoBusy;
}
route('GET', /^\/api\/inv\/stamp$/, async (q) => {
  if (!q.me.ro && hasPerm(q.me, 'order')) await autoImportTick(q.me);
  const all = await hotData('po_items');
  const [auto, beat] = await Promise.all([kvGet('auto_import', null), kvGet('usale_beat', null)]);
  return J({ importedAt: all.meta && !all.meta.cleared ? all.meta.importedAt : '', auto, beat });
});
// 🔁 uSale 自動匯出書籤（ec.mallbic.com，走轉接小視窗）回報心跳（舊 server.ps1:1269）
route('POST', /^\/api\/usale\/beat$/, async (q) => {
  const b = q.json || {}; const s = v => String(v == null ? '' : v).slice(0, 200);
  await kvPut('usale_beat', { at: nowStr(true), state: s(b.state), next: s(b.next), msg: s(b.msg), by: q.me.user });
  return J({ ok: true });
});

// 其他頁先給空資料（新品選品、每日自動新品還在舊系統），畫面不會壞
route('GET', /^\/api\/bmver$/, async () => J(PO_BMV));
route('GET', /^\/api\/newpick$/, async () => { const np = await kvGet('newpicks', {}); return J({ settings: np.settings || {}, items: np.items || [], have: [] }); });
route('GET', /^\/api\/auto$/, async () => J({ settings: {}, date: '', today: '', dates: [], stat: null, picks: [], beat: null, suggest: [], diag: [] }));

export async function poApi(req) {
  const method = String(req.method || 'GET').toUpperCase(); const path = String(req.path || '');
  try {
    const me = poMe(); if (!me) fail('請先登入儀表板', 401);
    const need = needPerm(method, path);
    if (method === 'POST' && me.ro) fail('唯讀帳號不能修改叫貨資料', 403);
    if (need && !hasPerm(me, need)) fail(`你沒有「${PERM_DEFS[need]}」的權限，請找管理員開通`, 403);
    const r = ROUTES.find(x => (x.m instanceof RegExp ? x.m.test(method) : x.m === method) && x.re.test(path));
    if (!r) return notYet(method + ' ' + path);
    let json = {};
    if (method === 'POST' && typeof req.body === 'string' && req.body.trim().startsWith('{')) json = JSON.parse(req.body);
    return await r.fn({ method, path, query: req.query || '', headers: req.headers || {}, body: req.body, json, me }, path.match(r.re));
  } catch (e) {
    if (!(e instanceof PoErr)) console.error('[叫貨] ' + method + ' ' + path, e);
    return J({ error: e.message || String(e) }, e.status || 500);
  }
}

Object.assign(window, { __poApi: poApi, __poBuildFromOld: poBuildFromOld, __poImportOld: poImportOld, __poReadMaster: poReadMaster, __poReadKv: poReadKv, __poShardOf: poShardOf });
