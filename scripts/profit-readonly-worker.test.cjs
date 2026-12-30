// 淨利表唯讀 API 測試：node scripts/profit-readonly-worker.test.cjs。假資料、攔截 fetch，不連網、不碰雲端。
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = process.env.EC_ROOT || path.resolve(__dirname, '..');
const WORKER = process.env.WORKER || path.join(ROOT, 'profit-readonly-worker.js');
const src = fs.readFileSync(WORKER, 'utf8');
const profit = fs.readFileSync(path.join(ROOT, 'js/profit.js'), 'utf8');
const firebase = fs.readFileSync(path.join(ROOT, 'js/firebase.js'), 'utf8');
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (a, m) => { assert.ok(a, m); n++; };

const enc = v => v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: Number.isFinite(v) ? v : String(v) })
  : Array.isArray(v) ? { arrayValue: v.length ? { values: v.map(enc) } : {} }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const row = (i, o) => Object.assign({ code: 'F' + i, name: '商品' + i, shopeeIds: ['1234567890' + i], qty: 2, rev: 1000.5, gross: 400, adsFee: 50, platFee: 235, pureProfit: 115,
  pureRate: 0.115, adsPct: 0.05, targetROI: null, directROI: 3, roi: 4, roiDiff: null, clicks: 20, dayBudget: 3.3, stock: 9, prevRev: null, prevAdsFee: 0, growthRate: null, fromMobic: true,
  analysis: 'x', analysisLabel: '減300', testTags: [{ label: '低效廣告' }], growthAnalysis: null, note: '內部備註' }, o);
const report = (built, o) => ({ updateTime: '2026-12-16T08:00:00Z', fields: enc(Object.assign({ built, period: '2026/12/01 – 2026/12/15', days: 15, rate: 0.235, ts: 1797400000000, storeAds: { spend: 70, n: 1 } }, o)).mapValue.fields });

const KEY = 'k'.repeat(40), ENV = { PROFIT_API_KEY: KEY, FIREBASE_PROJECT_ID: 'fake' };
let calls = [], reply;
globalThis.fetch = async (u, init) => { calls.push({ u: String(u), method: (init && init.method) || 'GET', body: init && init.body }); return reply(String(u), init); };
const R = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
console.error = () => {};

(async () => {
  const w = (await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))).default;
  const go = async (p, o = {}) => { calls = []; const r = await w.fetch(new Request('https://x.test' + p, { method: o.method || 'GET', headers: o.key === null ? {} : { 'X-API-Key': o.key || KEY } }), o.env || ENV); return { s: r.status, h: r.headers, j: await r.json() }; };
  const P = '/profit?shop=' + encodeURIComponent('好麻吉') + '&month=2026-12&half=first';

  // 金鑰、方法、設定：任何一個不對，都不可以碰資料庫
  reply = () => { throw new Error('不該連線'); };
  for (const [o, s] of [[{ key: null }, 401], [{ key: 'wrong' }, 401], [{ key: KEY + 'x' }, 401], [{ method: 'POST' }, 405], [{ method: 'DELETE' }, 405],
    [{ env: { FIREBASE_PROJECT_ID: 'fake' } }, 500], [{ env: { PROFIT_API_KEY: 'short', FIREBASE_PROJECT_ID: 'fake' }, key: 'short' }, 500]]) {
    eq((await go(P, o)).s, s, JSON.stringify(o)); eq(calls.length, 0, '不連線');
  }
  // 參數
  for (const [p, c] of [['/profit?month=2026-12&half=first', 'BAD_SHOP'], ['/profit?shop=momo&month=2026-12&half=first', 'BAD_SHOP'], ['/profit?shop=../app/main&month=2026-12&half=first', 'BAD_SHOP'],
    [P.replace('2026-12', '2026-13'), 'BAD_MONTH'], [P.replace('2026-12', '2026-1'), 'BAD_MONTH'], [P.replace('first', 'H1'), 'BAD_HALF'], [P.replace('first', 'toString'), 'BAD_HALF'], ['/status', 'BAD_MONTH'], ['/', 'NOT_FOUND']]) {
    eq((await go(p)).j.error.code, c, p); eq(calls.length, 0, '不連線 ' + p);
  }

  // 正常報表：828 筆全部回來
  const built = Array.from({ length: 828 }, (_, i) => row(i));
  built[1] = row(1, { shopeeIds: [], rev: 0, pureRate: null, growthRate: NaN, targetROI: 5.25, pureProfit: -50, fromMobic: false });
  reply = () => R(report(built));
  let r = await go(P);
  eq(r.s, 200, '200'); eq(r.j.count, 828, '筆數'); eq(r.j.rows.length, 828, '不截斷');
  eq([r.j.period, r.j.platformFeeRate, r.j.reportSavedAt, r.j.cloudUpdatedAt], [{ label: '2026/12/01 – 2026/12/15', days: 15 }, 0.235, new Date(1797400000000).toISOString(), '2026-12-16T08:00:00Z'], '期間與時間');
  eq(r.j.rows[0], { productIds: ['12345678900'], code: 'F0', name: '商品0', quantity: 2, revenue: 1000.5, grossProfit: 400, adSpend: 50, platformFee: 235, netProfit: 115, netProfitRate: 0.115, adSpendRate: 0.05,
    targetRoi: null, directRoi: 3, roi: 4, roiDiff: null, clicks: 20, dailyBudget: 3.3, stock: 9, prevRevenue: null, prevAdSpend: 0, revenueGrowthRate: null, hasSalesRecord: true }, '一列逐欄');
  eq([r.j.rows[1].productIds, r.j.rows[1].netProfitRate, r.j.rows[1].revenueGrowthRate, r.j.rows[1].targetRoi, r.j.rows[1].hasSalesRecord], [[], null, null, 5.25, false], '空值、NaN');
  const sum = k => built.reduce((a, x) => a + x[k], 0);
  eq(r.j.totals, { revenue: sum('rev'), grossProfit: sum('gross'), adSpend: sum('adsFee'), platformFee: sum('platFee'), netProfit: sum('pureProfit') }, '合計');
  eq([r.j.adsReport, r.j.missingReports, r.j.rawReports.available], [{ status: 'included', storeAdSpend: 70 }, [], false], '廣告報表');
  ok(!JSON.stringify(r.j).includes('內部備註') && !JSON.stringify(r.j).includes('減300'), '不帶備註與標籤');
  eq([r.h.get('Cache-Control'), r.h.get('Access-Control-Allow-Origin')], ['no-store', null], '標頭');
  eq(calls.length, 1, '只讀一份'); eq(calls[0].method, 'GET', 'GET');

  // 文件 id 跟儀表板同一條規則
  const m = firebase.match(/const toDocId = (k => k\.replace\([^\n]+\));/); ok(m, '找得到 toDocId');
  ok(/function lsKey\(shop,month,half\)\{return`ec\|\$\{shop\}\|\$\{month\}\|\$\{half\}`;\}/.test(profit), 'lsKey 沒變');
  eq(decodeURIComponent(new URL(calls[0].u).pathname.split('/').pop()), eval(m[1])('ec|好麻吉|2026/12|first'), '文件 id');
  for (const a of ['生活好麻吉', 'shopee-ohmg']) { await go(P.replace(encodeURIComponent('好麻吉'), encodeURIComponent(a))); ok(decodeURIComponent(calls[0].u).includes('ec|好麻吉|2026__12|first'), '別名 ' + a); }

  // 廣告報表狀態
  reply = () => R(report([row(1)], { storeAds: { spend: null, noFile: true } }));
  r = await go(P); eq([r.j.adsReport.status, r.j.missingReports], ['missing', ['蝦皮廣告報表']], '沒傳廣告');
  const old = report([row(1)]); delete old.fields.storeAds;
  reply = () => R(old); r = await go(P); eq([r.j.adsReport.status, r.j.missingReports], ['unknown', []], '舊報表不猜');
  reply = () => R(report([])); r = await go(P); eq([r.s, r.j.count], [200, 0], '0 筆');

  // 錯誤：不可以把失敗當成沒有資料，也不把上游內容帶出去
  reply = () => R({ error: 'x' }, 404); r = await go(P); eq([r.s, r.j.error.code, r.j.missingReports], [404, 'REPORT_NOT_FOUND', ['淨利表']], '沒有報表');
  for (const [s, c, out] of [[429, 'QUOTA', 503], [403, 'UPSTREAM_DENIED', 502], [500, 'UPSTREAM', 502]]) {
    reply = () => R({ error: 'SECRET-DETAIL' }, s); r = await go(P); eq([r.s, r.j.error.code], [out, c], 'HTTP ' + s); ok(!JSON.stringify(r.j).includes('SECRET'), '不洩漏');
  }
  reply = () => { throw new Error('net'); }; eq((await go(P)).j.error.code, 'UPSTREAM_TIMEOUT', '斷線');
  reply = () => R({ fields: {} }); eq((await go(P)).j.error.code, 'BAD_REPORT', '壞報表');

  // 狀態
  const st = (u, init) => R(JSON.parse(init.body).documents.map(d => d.includes('|好麻吉|') && d.endsWith('first') ? { found: Object.assign({ name: d }, report([])) } : { missing: d }));
  reply = st; r = await go('/status?month=2026/12');
  eq([r.s, r.j.month, r.j.count, r.j.reports.length], [200, '2026-12', 1, 12], '狀態');
  eq(r.j.reports.find(x => x.available).shop, '好麻吉', '哪一份');
  ok(calls[0].u.includes(':batchGet') && calls.length === 1, '只用 batchGet');
  reply = (u, i) => R(JSON.parse(i.body).documents.slice(1).map(d => ({ missing: d }))); eq((await go('/status?month=2026-12')).j.error.code, 'INCOMPLETE', '回不完整不當缺');

  // 唯讀：程式裡沒有任何寫入方法
  ok(!/'(PATCH|PUT|DELETE)'|:commit|:batchWrite|:write/.test(src), '沒有寫入'); eq((src.match(/method: 'POST'/g) || []).length, 1, 'POST 只有 batchGet');

  // 儀表板報表欄位有增減時提醒
  const ret = profit.slice(profit.indexOf('function buildShop(')).match(/return\{(code:p\.code[\s\S]*?)\};/)[1];
  const fields = ret.replace(/\.\.\.ana/, 'analysis').split(',').map(x => x.trim().split(':')[0]).filter(Boolean);
  const used = [...src.matchAll(/^  \['\w+', '(\w+)', '\w+'\],/gm)].map(x => x[1]);
  const skip = ['analysis', 'testTags', 'growthAnalysis', 'profitPct'];
  eq(fields.filter(f => !used.includes(f) && !skip.includes(f)), [], '有新欄位沒進 API'); eq(used.filter(f => !fields.includes(f)), [], 'API 欄位報表沒有');
  console.log('profit-readonly-worker：' + n + ' 項通過');
})().catch(e => { process.stderr.write(e.stack + '\n'); process.exit(1); });
