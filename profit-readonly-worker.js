/**
 * ec-dashboard 蝦皮淨利表 — 唯讀 API（Cloudflare Worker）
 *
 *   GET /profit?shop=好麻吉&month=2026-12&half=first   一份報表的全部商品
 *   GET /status?month=2026-12                          某月四個通路、三種期間各有沒有報表
 *
 * 只讀 Firestore 的 profits collection；沒有任何寫入。戰情室那支（yc-warroom-readonly）是另一支、另一把金鑰。
 *
 * 環境變數：
 *   PROFIT_API_KEY       Secret，至少 32 個字元。呼叫端放在 X-API-Key 標頭
 *   FIREBASE_PROJECT_ID  yc-dashboard-9aa6c
 *
 * 🔴 #381 上鎖時這支要改成帶機器人帳號的憑證，否則會收到 403（API 回 UPSTREAM_DENIED）。
 * 🔴 repo 這份是留底，改了不會自動部署，要由 Kelly 貼到 Cloudflare。
 * 🔴 不重算任何金額：數字都是儀表板產生報表時存下來的。欄位改名或新增時，ROW_FIELDS 與 PROFIT_API.md 要一起改。
 */
const SHOPS = {
  '好麻吉': ['好麻吉', '生活好麻吉', 'shopee-ohmg'],
  '玩樂': ['玩樂', '玩樂盒子', 'shopee-wanle'],
  '森之旅': ['森之旅', 'shopee-senzhi'],
  '維克': ['維克', '維克生活', 'shopee-vic'],
};
const HALVES = { first: '上半月', second: '下半月', full: '整月' };
const RAW_REPORTS = ['蝦皮商品清單', '商品銷售排行', '蝦皮廣告報表'];

// [API 欄位, 報表欄位, 型別]
const ROW_FIELDS = [
  ['productIds', 'shopeeIds', 'ids'],
  ['code', 'code', 'str'],
  ['name', 'name', 'str'],
  ['quantity', 'qty', 'num'],
  ['revenue', 'rev', 'num'],
  ['grossProfit', 'gross', 'num'],
  ['adSpend', 'adsFee', 'num'],
  ['platformFee', 'platFee', 'num'],
  ['netProfit', 'pureProfit', 'num'],
  ['netProfitRate', 'pureRate', 'num'],
  ['adSpendRate', 'adsPct', 'num'],
  ['targetRoi', 'targetROI', 'num'],
  ['directRoi', 'directROI', 'num'],
  ['roi', 'roi', 'num'],
  ['roiDiff', 'roiDiff', 'num'],
  ['clicks', 'clicks', 'num'],
  ['dailyBudget', 'dayBudget', 'num'],
  ['stock', 'stock', 'num'],
  ['prevRevenue', 'prevRev', 'num'],
  ['prevAdSpend', 'prevAdsFee', 'num'],
  ['revenueGrowthRate', 'growthRate', 'num'],
  ['hasSalesRecord', 'fromMobic', 'bool'],
];

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (e) {
      console.error('[profit-api]', e);
      if (e instanceof ApiError) return fail(e.status, e.code, e.message);
      return fail(500, 'INTERNAL', '內部錯誤');
    }
  },
};

class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

async function handle(request, env) {
  if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED', '只接受 GET');
  if (typeof env.PROFIT_API_KEY !== 'string' || env.PROFIT_API_KEY.length < 32 || !env.FIREBASE_PROJECT_ID) {
    return fail(500, 'NOT_CONFIGURED', '伺服器尚未設定完成');
  }
  if (!(await sameKey(request.headers.get('X-API-Key') || '', env.PROFIT_API_KEY))) {
    return fail(401, 'UNAUTHORIZED', '金鑰錯誤或沒有提供');
  }
  const url = new URL(request.url);
  const q = url.searchParams;
  if (url.pathname === '/profit') return getProfit(env, needShop(q), needMonth(q), needHalf(q));
  if (url.pathname === '/status') return getStatus(env, needMonth(q));
  return fail(404, 'NOT_FOUND', '沒有這個路徑，可用 /profit、/status');
}

// ── 參數 ──
function needShop(q) {
  const v = (q.get('shop') || '').trim();
  const id = Object.keys(SHOPS).find(k => SHOPS[k].includes(v));
  if (!id) throw new ApiError(400, 'BAD_SHOP', 'shop 要是：' + Object.keys(SHOPS).join('、'));
  return id;
}
function needMonth(q) {
  const m = /^(20\d{2})[-/](0[1-9]|1[0-2])$/.exec((q.get('month') || '').trim());
  if (!m) throw new ApiError(400, 'BAD_MONTH', 'month 格式是 YYYY-MM，例如 2026-12');
  return m[1] + '-' + m[2];
}
function needHalf(q) {
  const v = (q.get('half') || '').trim();
  if (!Object.prototype.hasOwnProperty.call(HALVES, v)) throw new ApiError(400, 'BAD_HALF', 'half 要是 first（上半月）、second（下半月）或 full（整月）');
  return v;
}
async function sameKey(a, b) {
  const h = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

// ── 端點 ──
async function getProfit(env, shop, month, half) {
  const r = await firestore(env, '/profits/' + encodeURIComponent(docId(shop, month, half)) + '?prettyPrint=false');
  const query = { shop, month, half, halfName: HALVES[half] };
  if (r.status === 404) {
    return json({ error: { code: 'REPORT_NOT_FOUND', message: '這一期還沒有淨利表' }, query, missingReports: ['淨利表'] }, 404);
  }
  const doc = await body(r);
  const f = doc.fields || {};
  const values = f.built && f.built.arrayValue && (f.built.arrayValue.values || []);
  if (!values) throw new ApiError(502, 'BAD_REPORT', '這份報表的格式無法辨識');
  const totals = { revenue: 0, grossProfit: 0, adSpend: 0, platformFee: 0, netProfit: 0 };
  const rows = values.map(v => {
    const src = v.mapValue && v.mapValue.fields;
    if (!src) throw new ApiError(502, 'BAD_REPORT', '這份報表有無法辨識的商品列');
    const row = {};
    for (const [to, from, type] of ROW_FIELDS) row[to] = pick(src[from], type);
    for (const k in totals) totals[k] += row[k] || 0;
    return row;
  });
  const ads = adsReport(f.storeAds);
  return json({
    query,
    period: { label: pick(f.period, 'str'), days: pick(f.days, 'num') },
    reportSavedAt: iso(pick(f.ts, 'num')),
    cloudUpdatedAt: doc.updateTime || null,
    platformFeeRate: pick(f.rate, 'num'),
    count: rows.length,
    totals,
    adsReport: ads,
    missingReports: ads.status === 'missing' ? ['蝦皮廣告報表'] : [],
    rawReports: { available: false, names: RAW_REPORTS, note: '原始報表目前沒有保存，無法提供' },
    rows,
  });
}

async function getStatus(env, month) {
  const base = 'projects/' + env.FIREBASE_PROJECT_ID + '/databases/(default)/documents/profits/';
  const want = [];
  for (const shop of Object.keys(SHOPS)) for (const half of Object.keys(HALVES)) want.push({ shop, half, name: base + docId(shop, month, half) });
  // batchGet 是「一次讀多份」，用 POST 送清單，但不會寫入。只取時間欄位，不下載商品。
  const list = await body(await firestore(env, ':batchGet?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ documents: want.map(w => w.name), mask: { fieldPaths: ['ts', 'storeAds'] } }),
  }));
  const found = new Map(), answered = new Set();
  for (const x of list) {
    if (x.found) { found.set(x.found.name, x.found); answered.add(x.found.name); }
    if (x.missing) answered.add(x.missing);
  }
  if (want.some(w => !answered.has(w.name))) throw new ApiError(502, 'INCOMPLETE', '資料庫沒有回完整，請稍後再試');
  const reports = want.map(w => {
    const d = found.get(w.name), f = (d && d.fields) || {};
    return {
      shop: w.shop, half: w.half, halfName: HALVES[w.half], available: !!d,
      reportSavedAt: d ? iso(pick(f.ts, 'num')) : null,
      cloudUpdatedAt: d ? d.updateTime || null : null,
      adsReport: d ? adsReport(f.storeAds) : null,
    };
  });
  return json({ month, count: reports.filter(r => r.available).length, reports });
}

// ── Firestore ──
// 要跟 js/firebase.js 的 toDocId 一致：「ec|通路|YYYY/MM|half」，斜線換成 __
function docId(shop, month, half) { return 'ec|' + shop + '|' + month.replace('-', '__') + '|' + half; }

async function firestore(env, path, init) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + env.FIREBASE_PROJECT_ID + '/databases/(default)/documents' + path;
  try {
    return await fetch(url, Object.assign({ signal: AbortSignal.timeout(20000) }, init));
  } catch (e) {
    console.error('[profit-api] firestore', e);
    throw new ApiError(504, 'UPSTREAM_TIMEOUT', '資料庫沒有回應，請稍後再試');
  }
}
async function body(r) {
  if (r.ok) return r.json();
  console.error('[profit-api] firestore HTTP', r.status);
  if (r.status === 429) throw new ApiError(503, 'QUOTA', '資料庫今天的用量已滿，請在台灣時間下午 4 點後再試');
  if (r.status === 401 || r.status === 403) throw new ApiError(502, 'UPSTREAM_DENIED', '資料庫拒絕讀取，請通知儀表板管理員');
  throw new ApiError(502, 'UPSTREAM', '資料庫讀取失敗，請稍後再試');
}

// ── 轉換 ──
function pick(v, type) {
  if (type === 'ids') {
    const a = v && v.arrayValue && v.arrayValue.values;
    return a ? a.map(x => String(x.stringValue !== undefined ? x.stringValue : x.integerValue !== undefined ? x.integerValue : x.doubleValue)) : [];
  }
  if (!v) return null;
  if (type === 'str') return v.stringValue === undefined ? null : v.stringValue;
  if (type === 'bool') return v.booleanValue === undefined ? null : v.booleanValue;
  const raw = v.integerValue !== undefined ? v.integerValue : v.doubleValue;
  if (raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
function iso(ms) { return ms ? new Date(ms).toISOString() : null; }
// 產生報表時有沒有傳蝦皮廣告報表。較舊的報表沒有這個紀錄 ⇒ unknown，不猜。
function adsReport(v) {
  const f = v && v.mapValue && v.mapValue.fields;
  if (!f) return { status: 'unknown', storeAdSpend: null };
  if (f.noFile && f.noFile.booleanValue) return { status: 'missing', storeAdSpend: null };
  return { status: 'included', storeAdSpend: pick(f.spend, 'num') };
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
function fail(status, code, message) { return json({ error: { code, message } }, status); }
