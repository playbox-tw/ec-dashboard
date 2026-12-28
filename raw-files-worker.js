/**
 * ec-dashboard 蝦皮上傳原始檔 — 保存與唯讀 API（Cloudflare Worker，名稱 yc-raw-files）
 *
 * 儀表板（要 X-Upload-Key）
 *   POST /check                               檢查上傳碼
 *   PUT  /upload/{batch}/{slot}/{file|table}  存一個檔（原始檔，或解析後的 JSON）
 *   POST /commit/{batch}                      整批都傳完才登記；登記了才讀得到
 * 讀取端（要 X-API-Key，只有 GET）
 *   GET  /raw?shop=&month=YYYY-MM&half=       某一期最新一批的檔案清單與歷次版本（可加 &batch=）
 *   GET  /raw/table?batch=&slot=              解析後的全部列（JSON）
 *   GET  /raw/file?batch=&slot=               原始檔
 *   GET  /status?month=YYYY-MM                四個通路 × 三種期間各有沒有
 *
 * 設定：KV 綁定 RAW_KV；Secret：RAW_UPLOAD_KEY（至少 16 字元）、RAW_API_KEY（至少 32 字元），兩把不可以相同。
 *
 * 🔴 每次上傳都是新的一批，不覆蓋、不刪除舊的。
 * 🔴 上傳碼只存在同事自己的瀏覽器，不可以寫進 repo 或 Firestore。#381 上鎖後改用登入憑證。
 * 🔴 免費版 CPU 10ms：這支不解析大檔，解析在瀏覽器做好。
 */
const SHOPS = {
  '好麻吉': ['好麻吉', '生活好麻吉', 'shopee-ohmg'],
  '玩樂': ['玩樂', '玩樂盒子', 'shopee-wanle'],
  '森之旅': ['森之旅', 'shopee-senzhi'],
  '維克': ['維克', '維克生活', 'shopee-vic'],
};
const HALVES = { first: '上半月', second: '下半月', full: '整月' };
const TYPES = { productList: '蝦皮商品清單', salesRanking: '商品銷售排行', adsReport: '蝦皮廣告報表', selectionAds: '選品廣告清單', groupAds: '廣告群組' };
const REQUIRED = ['productList', 'salesRanking', 'adsReport'];
const SLOT_RE = /^(productList|salesRanking|adsReport|selectionAds|groupAds-([1-9]|[1-3]\d))$/;
const BATCH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_FILE = 10 * 1024 * 1024, MAX_TABLE = 20 * 1024 * 1024, MAX_COMMIT = 64 * 1024, MAX_FILES = 40;
const TIME_TOP = 9999999999999;

class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export default {
  async fetch(request, env) {
    const cors = corsFor(request, env);
    try {
      return await handle(request, env, cors);
    } catch (e) {
      if (e instanceof ApiError) return json({ error: { code: e.code, message: e.message } }, e.status, cors);
      console.error('[raw-files]', e);
      return json({ error: { code: 'INTERNAL', message: '內部錯誤或儲存空間額度已滿，請稍後再試' } }, 500, cors);
    }
  },
};

async function handle(request, env, cors) {
  const url = new URL(request.url), path = url.pathname, q = url.searchParams, method = request.method;
  const isUpload = path === '/check' || path.startsWith('/upload/') || path.startsWith('/commit/');
  if (method === 'OPTIONS') return new Response(null, { status: isUpload && cors ? 204 : 403, headers: cors || {} });
  const up = env.RAW_UPLOAD_KEY, rd = env.RAW_API_KEY;
  if (!env.RAW_KV || typeof up !== 'string' || up.length < 16 || typeof rd !== 'string' || rd.length < 32 || up === rd) {
    throw new ApiError(500, 'NOT_CONFIGURED', '伺服器尚未設定完成');
  }
  if (isUpload) {
    if (!(await sameKey(request.headers.get('X-Upload-Key') || '', up))) throw new ApiError(401, 'BAD_UPLOAD_KEY', '上傳碼不正確');
    if (path === '/check' && method === 'POST') return json({ ok: true }, 200, cors);
    let m = /^\/upload\/([^/]+)\/([^/]+)\/(file|table)$/.exec(path);
    if (m && method === 'PUT') return putObject(request, env, cors, needBatch(m[1]), needSlot(m[2]), m[3]);
    m = /^\/commit\/([^/]+)$/.exec(path);
    if (m && method === 'POST') return commit(request, env, cors, needBatch(m[1]));
    throw new ApiError(405, 'METHOD_NOT_ALLOWED', '不支援這個操作');
  }
  if (method !== 'GET') throw new ApiError(405, 'METHOD_NOT_ALLOWED', '只接受 GET');
  if (!(await sameKey(request.headers.get('X-API-Key') || '', rd))) throw new ApiError(401, 'UNAUTHORIZED', '金鑰錯誤或沒有提供');
  if (path === '/raw') return getRaw(env, needShop(q.get('shop')), needMonth(q.get('month')), needHalf(q.get('half')), q.get('batch'));
  if (path === '/raw/table') return getObject(env, needBatch(q.get('batch')), needSlot(q.get('slot')), 'table');
  if (path === '/raw/file') return getObject(env, needBatch(q.get('batch')), needSlot(q.get('slot')), 'file');
  if (path === '/status') return getStatus(env, needMonth(q.get('month')));
  throw new ApiError(404, 'NOT_FOUND', '沒有這個路徑，可用 /raw、/raw/table、/raw/file、/status');
}

// ── 參數 ──
function needShop(v) {
  v = String(v || '').trim();
  const id = Object.keys(SHOPS).find(k => SHOPS[k].includes(v));
  if (!id) throw new ApiError(400, 'BAD_SHOP', 'shop 要是：' + Object.keys(SHOPS).join('、'));
  return id;
}
function needMonth(v) {
  const m = /^(20\d{2})[-/](0[1-9]|1[0-2])$/.exec(String(v || '').trim());
  if (!m) throw new ApiError(400, 'BAD_MONTH', 'month 格式是 YYYY-MM，例如 2026-12');
  return m[1] + '-' + m[2];
}
function needHalf(v) {
  v = String(v || '').trim();
  if (!Object.prototype.hasOwnProperty.call(HALVES, v)) throw new ApiError(400, 'BAD_HALF', 'half 要是 first、second 或 full');
  return v;
}
function needBatch(v) { if (!BATCH_RE.test(String(v || ''))) throw new ApiError(400, 'BAD_BATCH', 'batch 格式不對'); return v; }
function needSlot(v) { if (!SLOT_RE.test(String(v || ''))) throw new ApiError(400, 'BAD_SLOT', 'slot 不對'); return v; }
async function sameKey(a, b) {
  const h = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

// ── 寫入 ──
const objKey = (batch, slot, kind) => 'f|' + batch + '|' + slot + '|' + kind;
const manPrefix = (month, shop, half) => 'm|' + month + '|' + (shop ? shop + '|' + half + '|' : '');

async function readBody(request, max) {
  const len = Number(request.headers.get('Content-Length'));
  if (len > max) throw new ApiError(413, 'TOO_LARGE', '檔案太大');
  const buf = await request.arrayBuffer();
  if (buf.byteLength > max) throw new ApiError(413, 'TOO_LARGE', '檔案太大');
  if (!buf.byteLength) throw new ApiError(400, 'EMPTY', '檔案是空的');
  return buf;
}
async function putObject(request, env, cors, batch, slot, kind) {
  const buf = await readBody(request, kind === 'file' ? MAX_FILE : MAX_TABLE);
  const want = Number(request.headers.get('X-Bytes'));
  if (want !== buf.byteLength) throw new ApiError(400, 'SIZE_MISMATCH', '檔案沒有傳完整');
  await env.RAW_KV.put(objKey(batch, slot, kind), buf);
  return json({ ok: true, bytes: buf.byteLength }, 200, cors);
}
async function commit(request, env, cors, batch) {
  let b;
  try { b = JSON.parse(new TextDecoder().decode(await readBody(request, MAX_COMMIT))); }
  catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(400, 'BAD_COMMIT', '登記內容無法辨識'); }
  const shop = needShop(b && b.shop), month = needMonth(b.month), half = needHalf(b.half);
  if (!Array.isArray(b.files) || !b.files.length || b.files.length > MAX_FILES) throw new ApiError(400, 'BAD_COMMIT', '沒有檔案或檔案太多');
  const seen = new Set();
  const files = b.files.map(f => {
    const slot = needSlot(f && f.slot);
    if (seen.has(slot)) throw new ApiError(400, 'BAD_COMMIT', '檔案重複');
    seen.add(slot);
    return { slot, type: slot.split('-')[0], typeName: TYPES[slot.split('-')[0]], name: text(f.name, 200), period: text(f.period, 60), bytes: count(f.bytes), rows: count(f.rows), sha256: /^[0-9a-f]{64}$/.test(f.sha256) ? f.sha256 : null };
  });
  const now = Date.now();
  const man = { batch, shop, month, half, halfName: HALVES[half], uploadedAt: new Date(now).toISOString(), uploadedBy: text(b.uploadedBy, 60), reportSavedAt: count(b.reportSavedAt) ? new Date(b.reportSavedAt).toISOString() : null, files };
  // 時間倒過來放在 key 裡 ⇒ 列出來第一筆就是最新的
  await env.RAW_KV.put(manPrefix(month, shop, half) + String(TIME_TOP - now).padStart(13, '0') + '|' + batch, JSON.stringify(man), { metadata: { at: man.uploadedAt, t: [...new Set(files.map(f => f.type))] } });
  return json({ ok: true, batch, uploadedAt: man.uploadedAt }, 200, cors);
}
function text(v, max) { return typeof v === 'string' && v ? v.slice(0, max) : null; }
function count(v) { return Number.isSafeInteger(v) && v >= 0 && v < 8e15 ? v : null; }

// ── 讀取 ──
async function listAll(env, prefix) {
  const out = [];
  let cursor;
  do {
    const r = await env.RAW_KV.list({ prefix, cursor });
    out.push(...r.keys);
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  return out;
}
const missingOf = types => REQUIRED.filter(t => !types.includes(t)).map(t => TYPES[t]);

async function getRaw(env, shop, month, half, batch) {
  const keys = await listAll(env, manPrefix(month, shop, half));
  const query = { shop, month, half, halfName: HALVES[half] };
  const pickKey = batch ? keys.find(k => k.name.endsWith('|' + needBatch(batch))) : keys[0];
  if (!pickKey) {
    return json({ error: { code: 'RAW_NOT_FOUND', message: batch ? '這一期沒有這個版本' : '這一期沒有保存原始檔' }, query, missingReports: missingOf([]) }, 404);
  }
  const man = await env.RAW_KV.get(pickKey.name, 'json');
  if (!man) throw new ApiError(503, 'NOT_READY', '剛上傳完還沒準備好，請一分鐘後再試');
  const types = man.files.map(f => f.type);
  return json({
    query, batch: man.batch, uploadedAt: man.uploadedAt, uploadedBy: man.uploadedBy, reportSavedAt: man.reportSavedAt,
    fileCount: man.files.length,
    files: man.files.map(f => Object.assign({}, f, {
      tableUrl: '/raw/table?batch=' + man.batch + '&slot=' + f.slot, fileUrl: '/raw/file?batch=' + man.batch + '&slot=' + f.slot,
    })),
    missingReports: missingOf(types),
    versions: keys.map(k => ({ batch: k.name.split('|').pop(), uploadedAt: (k.metadata || {}).at || null })),
  });
}
async function getObject(env, batch, slot, kind) {
  const body = await env.RAW_KV.get(objKey(batch, slot, kind), 'stream');
  if (!body) throw new ApiError(404, 'FILE_NOT_FOUND', '找不到這個檔案；剛上傳的話請一分鐘後再試');
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (kind === 'table') headers['Content-Type'] = 'application/json; charset=utf-8';
  else { headers['Content-Type'] = 'application/octet-stream'; headers['Content-Disposition'] = 'attachment'; }
  return new Response(body, { status: 200, headers });
}
async function getStatus(env, month) {
  const keys = await listAll(env, manPrefix(month)), latest = {}, n = {};
  for (const k of keys) {
    const p = k.name.split('|'), id = p[2] + '|' + p[3];
    if (!latest[id]) latest[id] = { batch: p[5], meta: k.metadata || {} };
    n[id] = (n[id] || 0) + 1;
  }
  const items = [];
  for (const shop of Object.keys(SHOPS)) for (const half of Object.keys(HALVES)) {
    const id = shop + '|' + half, x = latest[id];
    items.push({ shop, half, halfName: HALVES[half], available: !!x, uploadedAt: x ? x.meta.at || null : null, batch: x ? x.batch : null, versions: n[id] || 0, missingReports: missingOf(x ? x.meta.t || [] : []) });
  }
  return json({ month, count: items.filter(i => i.available).length, items });
}

// ── 回應 ──
// 只有儀表板網址可以從瀏覽器上傳；讀取端不開放瀏覽器跨網域
function corsFor(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin || origin !== (env.ALLOWED_ORIGIN || 'https://playbox-tw.github.io')) return null;
  return { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Methods': 'PUT, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Upload-Key, X-Bytes', 'Access-Control-Max-Age': '86400' };
}
function json(obj, status = 200, cors) {
  return new Response(JSON.stringify(obj), { status, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, cors || {}) });
}
