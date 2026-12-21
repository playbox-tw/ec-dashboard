#!/usr/bin/env node
// #575 第 1 塊：酷澎報表／退貨「本機改過、還沒推」登記的 node 測試（不連網路、不碰 Firestore、不寫檔）。
//
//   node scripts/coupang-dirty.test.cjs
//
// ① 純函式（CUP-DIRTY-PURE-BEGIN/END）：拿掉計算欄位、比對、一次性比對判斷、差異明細
// ② 登記流程：把 profit.js 的登記區塊接上假的 localStorage／Store／雲端讀取，跑存檔 → 重整 → 推送 → 清除、一次性比對、讀不到雲端、損毀、唯讀
// ③ 靜態檢查：sweep、預覽、推送、守衛、計數、存檔都接到同一套
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'profit.js'), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.error('✗ ' + name + (extra ? '\n    ' + extra : '')); } };
const eq = (a, b, name) => { const A = String(JSON.stringify(a)), B = String(JSON.stringify(b)); ok(A === B, name, A === B ? '' : '得到 ' + A.slice(0, 400) + '\n    預期 ' + B.slice(0, 400)); };
const between = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('找不到：' + a); if (src.indexOf(a, i + 1) >= 0) throw new Error('不只一處：' + a); return src.slice(i, j); };
// 一支頂層函式：到下一個頂格的東西為止（下一支函式、常數或註解）
const fnOf = name => { const i = src.indexOf("\nfunction " + name + "("); if (i < 0) throw new Error("找不到函式 " + name); const m = /\n(?=(function|async function|const|let|var|window|\/\/|\/\*|try)\b|\/)/.exec(src.slice(i + 1)); return src.slice(i + 1, i + 1 + m.index); };

// ── ① 純函式 ──
const P = new Function(between('/* CUP-DIRTY-PURE-BEGIN', '/* CUP-DIRTY-PURE-END') + '\nreturn {CUP_DERIVED_FIELDS,cupStripDerived,cupRdComparable,cupRdShapeOk,cupRdDecide,cupRdReportSame,cupRdRowsDiff};')();
const row = (code, o) => Object.assign({ code, name: 'n' + code, qty: 1, rev: 100, grossRev: 100, sellerCoupon: 0, fee: 14, dispId: 'd1', stock: 5 }, o);
const DER = { cost: 10, costStatus: 'ok', gross: 76, grossRate: .76, tax: 1, net: 75, netRate: .75, note: '備註' };
{
  const cloud = { month: '2026-11', rows: [row('A', DER), row('B', { stock: null })], orderNos: ['2', '1'], ts: 9, updatedAt: { s: 1 } };
  const before = JSON.stringify(cloud), s = P.cupStripDerived(cloud);
  eq(JSON.stringify(cloud), before, '拿掉計算欄位不動原物件');
  eq(s, { month: '2026-11', rows: [row('A'), row('B', { stock: null })], orderNos: ['2', '1'], ts: 9 }, '拿掉計算欄位與 updatedAt，其他照舊');
  const local = { month: '2026-11', rows: [row('A'), Object.assign(row('B'), { stock: undefined })], orderNos: ['1', '2'], ts: 5 };
  delete local.rows[1].stock;
  ok(P.cupRdReportSame(P.cupRdComparable(local), P.cupRdComparable(cloud)), '只差計算欄位、ts、庫存空白、訂單順序 ⇒ 一樣');
  ok(!P.cupRdReportSame(P.cupRdComparable({ ...local, rows: [row('A', { qty: 2 }), row('B')] }), P.cupRdComparable(cloud)), '數量不同 ⇒ 不同');
  ok(!P.cupRdReportSame(P.cupRdComparable({ ...local, orderNos: ['1'] }), P.cupRdComparable(cloud)), '訂單清單不同 ⇒ 不同');
  eq(P.cupRdRowsDiff(P.cupRdComparable(local), P.cupRdComparable(cloud)), { total: 0, samples: [] }, '內容一樣 ⇒ 沒有差異明細');
  const d = P.cupRdRowsDiff(P.cupRdComparable({ rows: [row('A', { qty: 3 }), row('C')], orderNos: ['SECRET-1'] }), P.cupRdComparable(cloud));
  eq([d.total, d.samples.map(x => x.item + '/' + x.field)], [4, ['A/qty', 'C/(整筆)', 'B/(整筆)', '訂單清單/(整份)']], '差異明細逐商品');
  ok(!JSON.stringify(d).includes('SECRET'), '差異明細不列訂單編號');
  eq(P.cupRdComparable(null), { rows: [] }, '沒有資料 ⇒ 空報表');
  eq(P.cupRdComparable({ byOrder: { a: 1 }, returnTotal: 2, ts: 3, updatedAt: 4 }), { byOrder: { a: 1 }, returnTotal: 2 }, '退貨：只拿掉 ts 與 updatedAt');
  eq(P.cupStripDerived(null), null, 'null 照回');
}
// 計算欄位清單要跟 cupEnrichRows 寫進列的欄位一致（之後新增計算欄位沒跟著改就會失敗）
{
  const body = fnOf('cupEnrichRows'), set = new Set();
  for (const m of body.matchAll(/\br\.([a-zA-Z]+)\s*=(?!=)/g)) set.add(m[1]);
  const extra = [...set].filter(f => !P.CUP_DERIVED_FIELDS.includes(f) && f !== 'stock');
  ok(set.size > 0, '有抓到 cupEnrichRows 寫進列的欄位'); eq(extra, [], 'cupEnrichRows 寫進列的欄位都在剝除清單');
  const saved = [...between('function cupSaveReport(', '\nfunction ').matchAll(/[{,\s]([a-zA-Z]+):/g)].map(m => m[1]);
  eq(P.CUP_DERIVED_FIELDS.filter(f => saved.includes(f)), [], '剝除清單不含存檔欄位');
}
[[{ localOk: true, localTs: 5, cloudKnown: true, cloudExists: false, cloudTs: 0 }, 'register'],
 [{ localOk: true, localTs: 5, cloudKnown: true, cloudExists: true, cloudTs: 4 }, 'register'],
 [{ localOk: true, localTs: 5, cloudKnown: true, cloudExists: true, cloudTs: 5 }, 'skip'],
 [{ localOk: true, localTs: 5, cloudKnown: true, cloudExists: true, cloudTs: 6 }, 'skip'],
 [{ localOk: true, localTs: 0, cloudKnown: true, cloudExists: true, cloudTs: 0 }, 'skip'],
 [{ localOk: true, localTs: 5, cloudKnown: false }, 'wait'],
 [{ localOk: false, localTs: 0, cloudKnown: true, cloudExists: false, cloudTs: 0 }, 'report']].forEach(([x, act]) => eq(P.cupRdDecide(x).act, act, '一次性比對 ' + JSON.stringify(x)));

// ── ② 登記流程 ──
const BLOCK = between('const _CUP_RD_DIRTY_LS=', '// 存檔＝localStorage + Store._mem + _markPending（');
const HELP = [fnOf('_repTs'), fnOf('cupNormMonth'), fnOf('cupReportKey'), fnOf('cupMsfKey'), fnOf('cupIsReportKey'), fnOf('cupIsMsfKey'), fnOf('cupIsNoteKey'), fnOf('cupSaveReport'), fnOf('cupSaveReturns'), fnOf('cupLoadReport'), fnOf('cupLoadReturns')].join('\n');
const R = 'ec_coupang|麻吉|2026-11', M = 'ec_coupang_msf|麻吉|2026-10', REG = 'ec_coupang_report_dirty', FLAG = 'ec_coupang_report_dirty_migrated_v1';
function page(disk, cloud, o) {
  o = o || {};
  const ls = { getItem: k => disk.has(k) ? disk.get(k) : null, setItem: (k, v) => { if (o.full && o.full(k)) throw new Error('QuotaExceededError'); disk.set(k, String(v)); }, removeItem: k => disk.delete(k), key: i => [...disk.keys()][i] ?? null, get length() { return disk.size; } };
  const Store = { _mem: {}, _profitMem: {} }, pending = new Set(), log = { toast: [], reads: 0, fails: [] }, L = {};
  const get = p => async (a, b) => { log.reads++; if (o.down) throw new Error('offline'); const d = cloud.get(p + a + '|' + b); return { exists: () => d !== undefined, data: () => d, metadata: { fromCache: !!o.cache } }; };
  const win = { App: { isReadOnly: () => !!o.ro }, __cloudCoupang: { getDoc: get('ec_coupang|') }, __cloudCoupangMsf: { getDoc: get('ec_coupang_msf|') }, addEventListener: (n, f) => { L[n] = f; } };
  const quiet = { log() {}, info() {}, warn() {}, error() {} };
  const api = new Function('localStorage', 'Store', 'window', 'App', '_pendingSyncKeys', '_markPending', '_dirtyFailAdd', 'showToast', '_showSyncBtn', '_cupRedrawIfVisible', 'cupOvRedrawIfActive', 'cupShopDisplay', '_cupNoteKeyDirty', 'console',
    HELP + '\n' + BLOCK + '\nreturn {_cupRdBoot,_cupRdCollect,_cupRdMigrateRun,_cupRdPushedClean,_cupRdDirtyDelIfTs,_cupRdDirtyHas,cupSaveReport,cupSaveReturns,cupLoadReport,cupLoadReturns,state:()=>window.__cupDirtyState()};')(
    ls, Store, win, win.App, pending, k => pending.add(k), (a, k) => log.fails.push(k), m => log.toast.push(m), () => {}, () => {}, () => {}, s => s, k => k === 'ec_coupang_note|麻吉|2026-11', quiet);
  return Object.assign(api, { Store, pending, log, fire: n => L[n] && L[n](), push(k) { const ts = k.includes('_msf') ? api.cupLoadReturns('麻吉', '2026-10').ts : api.cupLoadReport('麻吉', '2026-11').ts; return () => { if (api._cupRdPushedClean(k, ts)) { pending.delete(k); api._cupRdDirtyDelIfTs(k, ts); return true; } return false; }; } });
}
const rep = ts => ({ month: '2026-11', rows: [row('A')], orderNos: [], ts }), J = JSON.stringify, reg = d => JSON.parse(d.get(REG) || '{}');
(async () => {
  { // 存檔 → 重整 → 推 → 清
    const disk = new Map([[FLAG, '1']]), cloud = new Map(); let p = page(disk, cloud); p._cupRdBoot();
    p.cupSaveReport('麻吉', '2026-11', [row('A', DER)], ['1']); const ts = p.cupLoadReport('麻吉', '2026-11').ts;
    eq([reg(disk)[R], p.pending.has(R)], [ts, true], '存檔就登記（key: ts）並進待推');
    p.cupSaveReturns('麻吉', '2026-10', { byOrder: { x: { returnAmt: 1 } }, returnTotal: 1 }); ok(reg(disk)[M] > 0, '退貨存檔也登記');
    p = page(disk, cloud); ok(!p.pending.size, '重整後待推是空的'); p.Store._profitMem[R] = rep(1); p._cupRdBoot();
    eq([p.pending.has(R), p.pending.has(M)], [true, true], '開頁撿回報表與退貨'); eq(p.cupLoadReport('麻吉', '2026-11').ts, ts, '雲端舊快照先到也換回本機那份'); eq(p.log.reads, 0, '沒有要比的就不讀雲端');
    let done = p.push(R); p.Store._profitMem[R].ts = ts; await new Promise(r => setTimeout(r, 3)); p.cupSaveReport('麻吉', '2026-11', [row('B')], []);
    ok(!done(), '推送途中又存過 ⇒ 不算推完'); ok(reg(disk)[R] > ts && p.pending.has(R), '登記與待推都留著');
    done = p.push(R); ok(done(), '推成功而且 ts 相同 ⇒ 清掉'); eq([R in reg(disk), p.pending.has(R), disk.has(R)], [false, false, true], '登記與待推清掉，本機資料還在');
    p._cupRdCollect(); ok(!p.pending.has(R), 'sweep 不再撿沒登記的'); p.pending.add(R); p._cupRdCollect(); ok(!p.pending.has(R), '沒登記的待推會拿掉');
  }
  { // 備註撿回
    const disk = new Map([[FLAG, '1'], ['ec_coupang_note|麻吉|2026-11', '{}'], ['ec_coupang_note|麻吉|2026-10', '{}']]); const p = page(disk, new Map()); p._cupRdBoot();
    eq([...p.pending], ['ec_coupang_note|麻吉|2026-11'], '開頁只撿回有 dirty 的備註');
  }
  { // 一次性比對
    const k = m => 'ec_coupang|麻吉|' + m, disk = new Map([[k('2026-07'), J(rep(5))], [k('2026-08'), J(rep(5))], [k('2026-09'), J(rep(5))], [k('2026-10'), J(rep(5))], [k('2026-06'), '{壞'], [M, J({ byOrder: {}, ts: 8 })]]);
    const cloud = new Map([[k('2026-08'), rep(4)], [k('2026-09'), rep(5)], [k('2026-10'), rep(6)], [M, { byOrder: {}, ts: 7 }]]), size = disk.size, p = page(disk, cloud);
    p._cupRdBoot(); ok(!p.pending.size, '比對完成前不進待推'); await p._cupRdMigrateRun();
    eq(Object.keys(reg(disk)).sort(), [k('2026-07'), k('2026-08'), M].sort(), '只登記雲端沒有的、本機較新的'); eq([...p.pending].sort(), Object.keys(reg(disk)).sort(), '登記的進待推');
    eq([disk.get(FLAG), p.state().result.reported.length], ['1', 1], '全部判完設旗標、解不開的只報告'); eq(disk.size, size + 2, '本機資料一筆都沒刪');
    const q = page(disk, cloud); q._cupRdBoot(); await q._cupRdMigrateRun(); eq(q.log.reads, 0, '第二次開頁不再比');
  }
  for (const o of [{ down: true }, { cache: true }]) { // 讀不到雲端／只有快取
    const disk = new Map([[R, J(rep(5))]]); let p = page(disk, new Map(), o); p._cupRdBoot(); await p._cupRdMigrateRun();
    eq([disk.has(REG), disk.has(FLAG), p.pending.size, p.state().result.wait.length], [false, false, 0, 1], '讀不到雲端 ' + J(o) + ' ⇒ 不登記、不設旗標');
    p = page(disk, new Map()); p._cupRdBoot(); await p._cupRdMigrateRun(); eq([reg(disk)[R], disk.get(FLAG)], [5, '1'], '下次讀得到再比');
  }
  { // 比對途中又存檔：以新的存檔為準
    const disk = new Map([[R, J(rep(5))]]), p = page(disk, new Map([[R, rep(9)]])); p._cupRdBoot(); p.cupSaveReport('麻吉', '2026-11', [row('Z')], []); await p._cupRdMigrateRun();
    ok(reg(disk)[R] > 9 && p.pending.has(R), '比對途中存檔的登記不會被蓋掉');
  }
  { // 沒存穩、解不開、損毀、登記寫不進去、唯讀
    let disk = new Map([[FLAG, '1'], [REG, J({ [R]: 50, [M]: 5 })], [R, J(rep(5))], [M, '{壞']]), cloud = new Map([[R, rep(9)]]), p = page(disk, cloud); p._cupRdBoot();
    eq([p.pending.size, p.state().hold.map(x => x[1]).sort()], [0, ['bad', 'lost']], '解不開、沒存穩 ⇒ 不進待推'); await p._cupRdMigrateRun();
    eq([reg(disk), disk.get(M), p.log.toast.length], [{ [M]: 5 }, '{壞', 1], '沒存穩而且雲端較新 ⇒ 移除登記並提示；解不開的登記與內容都留著');
    disk = new Map([[FLAG, '1'], [REG, '[1'], [R, J(rep(5))]]); p = page(disk, new Map([[R, rep(4)]])); p._cupRdBoot(); await p._cupRdMigrateRun(); eq([reg(disk), disk.get(FLAG)], [{ [R]: 5 }, '1'], '登記損毀 ⇒ 重新比對找回');
    disk = new Map([[FLAG, '1']]); p = page(disk, new Map(), { full: k => k === REG }); p.cupSaveReport('麻吉', '2026-11', [row('A')], []); p._cupRdCollect(); eq([p.pending.has(R), p.log.fails], [true, [R]], '登記寫不進去 ⇒ 這次開頁仍會推、記一筆失敗'); ok(p.push(R)(), '登記寫不進去的也能推完');
    disk = new Map([[R, J(rep(5))]]); p = page(disk, new Map(), { full: k => k === R }); p._cupRdBoot(); await p._cupRdMigrateRun(); p.cupSaveReport('麻吉', '2026-11', [row('NEW')], []); p._cupRdCollect(); eq([p.pending.has(R), p.cupLoadReport('麻吉', '2026-11').rows[0].code], [true, 'NEW'], '報表寫不進本機（空間滿）⇒ 用記憶體那份，同一次開頁仍可推');
    disk = new Map([[REG, J({ [R]: 5 })], [FLAG, '1'], [R, J(rep(5))]]); p = page(disk, new Map(), { ro: true }); p._cupRdBoot(); ok(!p.push(R)() && reg(disk)[R] === 5, '唯讀 ⇒ 不清登記');
    disk = new Map([[R, J(rep(5))]]); p = page(disk, new Map(), { ro: true }); p._cupRdBoot(); await p._cupRdMigrateRun(); eq([p.log.reads, disk.has(FLAG), disk.has(REG)], [0, false, false], '唯讀 ⇒ 不比對、不設旗標');
  }
  // ── ③ 靜態檢查 ──
  const body = (a, b) => between(a, b);
  const sweep = body('function _sweepAllLocalReportsIntoPending(', '\nasync function _momoFullPushDeleteGuard(');
  ok(/if\(k&&_cupRdIsKey\(k\)\) continue;/.test(sweep) && /_cupRdCollect\(\)/.test(sweep) && !/if\(k&&cupIsReportKey\(k\)\)/.test(sweep), 'sweep 不再看到本機有就收');
  const push = body('async function syncToCloud(', '\n}\n');
  eq((push.match(/const out=cupStripDerived\(data\); _cupRdSentTs\.set\(pk,_repTs\(out\)\)/g) || []).length, 2, '報表、退貨推送都拿掉計算欄位並記下 ts');
  const guard = body('async function _momoFullPushDeleteGuard(', '\nasync function syncToCloud('); ok(/cupRdComparable\(localV\), b=cupRdComparable\(cloudV\)/.test(guard), '守衛兩邊都拿掉計算欄位再比');
  const pv = body('async function momoOpenSyncPreview(', '\n}\n'); ok(/else items=items\.filter\(it=>momoPageSyncs\(it\.key,_pendingKeyOwner,cupIsOptlogKey\)\);/.test(pv), 'MOMO 預覽不列酷澎（判準 momoPageSyncs，逐類測試在 shopee-only-sync.test.cjs）'); ok(/cupRdReportSame\(lr,cr\)/.test(pv), '預覽用拿掉後的內容比');
  const cnt = body('function _momoSyncPendingCount(', '\nfunction momoRefreshSyncBtn('); ok(/\|\| momoIsShardedE001Key\(k\)/.test(cnt) && /k==='ec_momo_cost_by_origin' && _costDirty\)/.test(cnt), 'MOMO 鈕計數含 E001 與成本表');
  ok(!/cupIs(Report|Msf|Note)Key\(k\)/.test(cnt), 'MOMO 鈕計數不含酷澎報表、退貨、備註（預覽不列）');
  for (const f of ['cupSaveReport', 'cupSaveReturns']) ok(/_cupRdHold\.delete\(k\); _cupRdDirtyAdd\(k,payload\.ts\); _markPending\(k\);/.test(fnOf(f)), f + ' 有登記');
  ok(/_cupRdDirtyHas\(k\)\) return true;/.test(body('window.__momoShouldSkipCloudOverwrite=function(k){', '\n};')), '有登記時雲端快照不蓋');
  eq((src.match(/__cloudCoupang(Msf)?\.(setReport|setSrc)\(/g) || []).length, 2, '酷澎報表／退貨的寫入點仍只有 syncToCloud 兩處');
  console.log((fail ? '✗ ' : '✓ ') + pass + ' 通過 / ' + fail + ' 失敗'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
