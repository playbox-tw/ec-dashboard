#!/usr/bin/env node
// #609（#575 第 2B 塊）：7 類 MOMO 上傳「存檔才登記待推」的 node 測試（不連網路、不碰 Firestore、不寫檔）。
//
//   node scripts/momo-upload-dirty.test.cjs
//
// ① 純函式：新舊比較、比內容、指紋、舊資料判斷、推送前檢查
// ② 機制（實際函式接假 localStorage、假雲端）：存檔、空間不足、重新整理、舊分頁、比對、推送、以雲端為準
// ③ 計數與掃描一致、優化紀錄計數、ec_split 沒變
// ④ 靜態檢查：寫入點有沒有接登記、各接點
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'profit.js'), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.error('✗ ' + name + (extra ? '\n    ' + extra : '')); } };
const J = JSON.stringify, clone = v => v === undefined ? undefined : JSON.parse(J(v));
const eq = (a, b, name) => ok(J(a) === J(b), name, '得到 ' + String(J(a)).slice(0, 400) + '\n    預期 ' + String(J(b)).slice(0, 400));
const between = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('找不到：' + a); return src.slice(i, j); };
const line = name => { const i = src.indexOf('\nfunction ' + name + '('); if (i < 0) throw new Error('找不到 ' + name); return src.slice(i, src.indexOf('\n', i + 1)); };
const fn = name => { let i = src.indexOf('\nfunction ' + name + '('); if (i < 0) i = src.indexOf('\nasync function ' + name + '('); if (i < 0) throw new Error('找不到 ' + name); return src.slice(i, src.indexOf('\n}', i) + 2); };

const PURE = between('/* MOMO-UP-PURE-BEGIN', '/* MOMO-UP-PURE-END'), CORE = between('/* MOMO-UP-CORE-BEGIN', '/* MOMO-UP-CORE-END');
const HELP = [fn('momoFsSafeKey'), fn('momoFsSanitizeDeep'), fn('_momoStableStr'), line('_momoNorm'), fn('momoCloudDeleteCount')].join('\n');
const SAVES = ['momoS1103Key', 'momoSaveS1103', 'momoRentKey', 'momoSaveRent', 'momoF1102Key', 'momoSaveF1102', 'momoC1105ShipKey', 'momoSaveC1105Ship', 'momoE001Key'].map(line).join('') + fn('momoSaveE001Doc') + line('momoMoPlusOrdersKey') + line('momoMoPlusUnregKey')
  + ['momoSaveMoPlusOrders', 'momoSaveMoPlusUnreg'].map(n => { const i = src.indexOf('\nfunction ' + n + '('); return src.slice(i, src.indexOf('return k; }', i) + 11); }).join('') + fn('momoClearE001');
const COUNT = between('function _momoSyncPendingCount(){', '\nfunction momoRefreshSyncBtn(');
const OWNER = between('function _pendingKeyOwner(k){', '\nconst _pendingUnknownWarned'), PAGE = fn('momoPageSyncs');
const IS = ['cupIsReportKey', 'cupIsMsfKey', 'cupIsNoteKey', 'cupIsProductsKey', '_momoRfIsKey', 'cupIsOptlogKey'].map(line).join('');

const F = 'ec_momo_f1102|乙配', S = 'ec_momo_s1103|2026-11-FULL', E = 'ec_momo_e001|MO+麻吉|2612', R = 'ec_momo_rent|乙配|2026-11', C = 'ec_momo_c1105_ship|2026-11', O = 'ec_momo_moplus_orders|MO+麻吉|2026-11', U = 'ec_momo_moplus_unreg|MO+麻吉|2026-11';
const ALL = [F, S, E, R, C, O, U];
const DIRTY = 'ec_momo_up_dirty', DECIDED = 'ec_momo_up_decided';
const T0 = 1796268903000;

// 一個「分頁」。disk＝localStorage、cloud＝Map(key → doc)；重新整理＝用同一個 disk 再開一個。
const API = 'momoUpDataTime,_momoUpReleaseSame,momoUpIsKey,momoTimeNum,momoUpCmpTime,momoUpCompare,momoUpComparable,momoUpSame,momoUpFingerprint,momoUpCloudFp,momoUpJudge,momoUpPushBlock,_momoUpPick,_momoUpScan,_momoUpPendingKeys,_momoUpIsPending,_momoUpCollect,_momoUpCompareRun,_momoUpSettle,_momoUpPushed,_momoUpForget,_momoUpPush,_momoUpReader,_momoUpCloudRead,_momoUpDirtyRead,_momoUpDecidedRead,momoSaveS1103,momoSaveRent,momoSaveF1102,momoSaveC1105Ship,momoSaveE001Doc,momoSaveMoPlusOrders,momoSaveMoPlusUnreg,momoClearE001,momoCloudDeleteCount,count:_momoSyncPendingCount';
function page(disk, cloud, o = {}) {
  const env = { pending: new Set(o.pending || []), fails: o.fails || [], writes: [], reads: 0, refresh: 0, warn: null, full: o.full || (() => false), cloudState: o.cloudState || 'ok', Store: { _profitMem: {}, _mem: {} } };
  const ls = { get length() { return disk.size; }, key: i => [...disk.keys()][i], getItem: k => disk.has(k) ? disk.get(k) : null, removeItem: k => disk.delete(k), setItem: (k, v) => { if (env.full(k)) throw new Error('QuotaExceededError'); if (!(env.silent && env.silent(k))) disk.set(k, String(v)); } };
  const snap = (has, v) => { if (env.cloudState === 'error') throw new Error('offline'); return { exists: () => has, data: () => clone(v), metadata: { fromCache: env.cloudState === 'cache' } }; };
  const get = k => { env.reads++; if (env.onRead) env.onRead(k); return snap(cloud.has(k), cloud.get(k)); };
  const put = (k, v) => { env.writes.push([k, clone(v)]); if (env.onWrite) env.onWrite(k); cloud.set(k, clone(v)); };
  const window = {
    App: { isReadOnly: () => !!o.ro },
    __cloudProfit: { getDoc: async a => { env.reads++; env.src = a; const d = {}; cloud.forEach((v, k) => { if (!/s1103|e001/.test(k)) d[k] = v; }); return snap(true, d); }, setField: async (k, v) => put(k, v) },
    __cloudS1103: { getDoc: async p => get('ec_momo_s1103|' + p), setPeriod: async (p, v) => put('ec_momo_s1103|' + p, v) },
    __cloudE001: { getDoc: async (a, b) => get('ec_momo_e001|' + a + '|' + b), setSrc: async (a, b, v) => put('ec_momo_e001|' + a + '|' + b, v) },
    __optlogDocView: o.optView, };
  const document = { getElementById: () => env.warn, createElement: () => ({ style: {}, setAttribute() {}, remove() { env.warn = null; } }), body: { appendChild: el => { env.warn = el; } }, querySelector: () => null };
  const quiet = { log() {}, info() {}, warn() {}, error() {} };
  const api = new Function('localStorage', 'window', 'App', 'Store', 'document', 'console', '_pendingSyncKeys', '_markPending', '_dirtyFailAdd', '_dirtyFailList', '_dirtyFailClear', 'env', `
    const _showSyncBtn=()=>{env.refresh++;}, momoClearFeeRateCache=()=>{}, momoBumpMoPlusEpoch=()=>{}, momoScheduleSnapshotRerender=()=>{}, momoRenderSummary=()=>{}, curMomoShop=null, showToast=()=>{};
    const _MOMO_PDIRTY_LS='P', _momoReadJson=(k,f)=>f, _momoRfDirtyHas=()=>false, _momoOIsDirty=()=>false, momoCostDirtyGet=()=>[];
    const momoLoadProducts=()=>[], momoMoPlusSrcToMonth=s=>'20'+s.slice(0,2)+'-'+s.slice(2);
    const momoOptlogKey=s=>'ec_momo_optlog|'+s, momoOptlogDelKey=s=>'ec_momo_optlog_del|'+s;
    const _optlogIsMap=v=>!!v&&typeof v==='object'&&!Array.isArray(v), _optlogAbsorbOld=(it,t)=>({merged:it,tomb:t}), momoLoadOptlogDel=()=>({}), momoMergeOptlog=(a,b)=>({merged:Object.assign({},a,b)}), _optlogSameList=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const _optlogLocalForPush=s=>JSON.parse(localStorage.getItem(momoOptlogKey(s))||'{}');
    ${HELP}\n${IS}\n${OWNER}\n${PAGE}\n${PURE}\n${CORE}\n${SAVES}
    ${between('const _momoOptlogNeedsMemo=', '\nfunction _cupCostNeedsPush')}\n${COUNT}
    return {${API},_momoOptlogNeedsPush};`)(ls, window, window.App, env.Store, document, quiet, env.pending, k => env.pending.add(k),
    (reg, key) => { if (!env.fails.some(x => x.key === key)) env.fails.push({ reg, key }); }, () => env.fails.slice(), k => { env.fails = env.fails.filter(x => x.key !== k); }, env);
  // 同 syncToCloud：取值 → 推送前檢查 → 寫 → 收尾清登記。fp＝預覽看到的指紋（Map）；不傳＝自動推
  api.push = async (keys, fp) => { const read = api._momoUpReader(keys), res = {}; for (const k of keys) { const p = api._momoUpPick(k); if (p.state !== 'ok') { res[k] = p.state; continue; } try { await api._momoUpPush(k, p, { fp: fp || null, read }); api._momoUpPushed(k, p.savedAt); res[k] = 'ok'; } catch (e) { res[k] = e.message; } } return res; };
  api.see = async keys => { const c = await api._momoUpCloudRead(keys); return new Map(keys.map(k => [k, api.momoUpCloudFp(c.get(k))])); };
  api.boot = () => { api._momoUpCollect(); return api; };
  return Object.assign(api, { env, disk, cloud, reg: () => JSON.parse(disk.get(DIRTY) || '{}'), dec: () => JSON.parse(disk.get(DECIDED) || '{}'), local: k => disk.has(k) ? JSON.parse(disk.get(k)) : null });
}
const saveOf = { [F]: (p, v) => p.momoSaveF1102('乙配', v), [S]: (p, v) => p.momoSaveS1103('2026-11-FULL', v), [E]: (p, v) => p.momoSaveE001Doc('MO+麻吉', '2612', v), [R]: (p, v) => p.momoSaveRent('乙配', '2026-11', v), [C]: (p, v) => p.momoSaveC1105Ship('2026-11', v),
  [O]: (p, v) => p.momoSaveMoPlusOrders('MO+麻吉', { srcCode: '2611', orderCount: v.orders || 1 }), [U]: (p, v) => p.momoSaveMoPlusUnreg('MO+麻吉', { srcCode: '2611', lines: [{ sku: 'X' + (v.orders || 1), qty: 1, period: '2026-11-H1' }] }) };
const body = n => ({ skus: { A: { v: n } }, orders: n });

(async () => {
const P = page(new Map(), new Map());
// ── ① 新舊比較：7 類 ×（兩邊有／一邊有／都沒有／相同／看不懂）──
for (const k of ALL) {
  const cmp = (a, b) => P.momoUpCompare(k, a, b), sv = t => ({ savedAt: t });
  eq([cmp(sv(T0 + 1), sv(T0)), cmp(sv(T0), sv(T0 + 1)), cmp(sv(T0), sv(T0))], ['local', 'cloud', 'unknown'], 'savedAt 兩邊都有：' + k);
  for (const bad of [undefined, null, '', 0, 1, 12345, NaN, '昨天', {}]) eq([cmp(sv(bad), sv(T0)), cmp(sv(T0), sv(bad))], ['unknown', 'unknown'], 'savedAt 一邊沒有或看不懂 ' + String(bad) + '：' + k);
  eq([cmp({}, {}), cmp(null, {}), cmp({}, undefined)], ['unknown', 'unknown', 'unknown'], '都沒有 ⇒ 分不出：' + k);
  ok(cmp({ savedAt: T0 + 9e9, uploadedAt: T0, uploads: [{ at: T0 }] }, { uploadedAt: T0 + 5, uploads: [{ at: T0 + 5 }] }) !== 'local', '不可以拿本機 savedAt 比雲端原本的時間：' + k);
}
for (const [k, mk, a, b] of [[E, t => ({ uploadedAt: t }), '2026-12-09 14:50', '2026-12-09 14:51'], [O, t => ({ uploadedAt: t }), T0, T0 + 1], [U, t => ({ uploadedAt: t }), T0, T0 + 1], [C, t => ({ uploads: [{ at: T0 + 99 }, { at: t }] }), T0, T0 + 1]]) {
  const c = (x, y) => P.momoUpCompare(k, x, y);
  eq([c(mk(b), mk(a)), c(mk(a), mk(b)), c(mk(a), mk(a)), c(mk(a), {}), c({}, mk(b)), c(mk('看不懂'), mk(b))], ['local', 'cloud', 'unknown', 'unknown', 'unknown', 'unknown'], '原本的時間欄：' + k);
  eq(c({ ...mk(b), savedAt: T0 }, { ...mk(a), savedAt: T0 + 1 }), 'cloud', 'savedAt 兩邊都有時優先：' + k);
}
eq(P.momoUpCompare(E, { uploadedAt: '2026-12-09 14:50' }, { uploadedAt: T0 }), 'unknown', '字串跟毫秒不比');
eq(P.momoUpCompare(C, { uploads: [] }, { uploads: [{ at: T0 }] }), 'unknown', 'C1105 uploads 空的 ⇒ 分不出');
for (const k of [S, R]) eq(P.momoUpCompare(k, { uploadedAt: T0 + 1, uploads: [{ at: T0 + 1 }], exportedAt: '2026/12/14 11:13' }, { uploadedAt: T0, uploads: [{ at: T0 }], exportedAt: '2026/11/14 11:13' }), 'unknown', '排行榜、倉租沒有原本的時間欄：' + k);
{
  const c = (a, sa, b, sb) => P.momoUpCompare(F, { exportedAt: a, savedAt: sa }, { exportedAt: b, savedAt: sb }), a = '2026/11/02 09:47', b = '2026/12/14 11:13';
  eq([c(b, T0, a, T0 + 1), c(a, T0 + 1, b, T0), c(a, T0 + 1, a, T0), c('', T0, b, T0 + 1), c(a, 0, b, 0), c('', 0, b, 0)], ['local', 'cloud', 'local', 'cloud', 'cloud', 'unknown'], 'F1102：先比 exportedAt，相同或一邊沒有才比 savedAt');
  eq(c('2026/9/2 9:05', 0, '2026/10/01 08:00', 0), 'cloud', '沒補零也比得對');
}
for (const [v, good] of [['2026-12-09 14:50', 1], ['2026/9/2 9:05', 1], [T0, 1], ['2026/13/01 09:00', 0], ['2026/02/30 09:00', 0], ['2026/12/14 25:00', 0], ['20261214111300', 0], [1, 0], [null, 0]]) eq(!!P.momoTimeNum(v), !!good, '時間看不看得懂 ' + v);

// ── ① 比內容（修 4）──
for (const k of ALL) {
  const base = { skus: { A: { v: 1 } } }, t = n => ({ ...base, savedAt: T0 + n, uploadedAt: T0 + n, uploads: [{ at: T0 + n }] });
  ok(P.momoUpSame(k, t(1), t(2)) && P.momoUpSame(k, t(2), t(1)) === (k !== C), '只差時間欄 ⇒ 相同（C1105 上傳時間較新要推）：' + k);
  eq(P.momoCloudDeleteCount(P.momoUpComparable(base, true), P.momoUpComparable(t(3), false)), 0, '時間欄不算「會刪雲端 N 筆」：' + k);
  ok(!P.momoUpSame(k, { skus: { A: { v: 2 } } }, base), '內容不同：' + k);
  ok(P.momoUpSame(k, { skus: { '': 1, '__a__': 2, 'x y.[z]/*`': 3, B: undefined } }, { skus: { _empty_: 1, k___a__: 2, 'x y.[z]/*`': 3 } }), '本機先套推送時的欄位名修正：' + k);
}
eq([['2026/12/14 11:13', '2026/11/02 09:47'], ['2026/11/02 09:47', '2026/12/14 11:13'], ['', '2026/12/14 11:13']].map(([a, b]) => P.momoUpSame(F, { ...body(1), exportedAt: a }, { ...body(1), exportedAt: b })), [false, true, true], 'F1102 內容相同、只有資料時間較新 ⇒ 仍要推');
ok(P.momoUpSame(S, { skus: {}, exportedAt: '2026/12/14 11:13' }, { skus: {}, exportedAt: '2026/11/02 09:47' }), '只有 F1102 看資料時間');
{ const fp = P.momoUpFingerprint; ok(fp('ab') !== fp('ba') && fp('') === fp('') && fp('x'.repeat(9)) !== fp('x'.repeat(8)) && /^3:/.test(fp('abc')), '指紋含長度與內容'); eq(P.momoUpCloudFp({ known: true, exists: true, value: { a: 1, b: 2 } }), P.momoUpCloudFp({ known: true, exists: true, value: { b: 2, a: 1 } }), '雲端 key 順序不同，指紋一樣'); }
eq([[E, 1], ['ec_momo_e001|MO+麻吉', 0], ['ec_momo_f1102|', 0], ['ec_split|玩樂|2026/09|first', 0], ['ec_momo_freight|乙配|2026-11', 0], [DIRTY, 0], [null, 0]].map(x => P.momoUpIsKey(x[0]) ? 1 : 0), [1, 0, 0, 0, 0, 0, 0], '哪些 key 歸這套管');

// ── ② 存檔、推送（修 1、修 6）──
for (const k of ALL) {
  const disk = new Map(), cloud = new Map([[k, body(9)]]); let p = page(disk, cloud);
  saveOf[k](p, body(1));
  const at = p.local(k).savedAt;
  ok(at > T0 / 2 && p.reg()[k] === at && p.env.Store._profitMem[k].savedAt === at && p.env.pending.has(k), '存檔：savedAt、登記、記憶體、待推一致：' + k);
  p = page(disk, cloud); p.env.Store._profitMem[k] = body(9); p.boot();
  eq([p.env.Store._profitMem[k].savedAt, p._momoUpIsPending(k), p.env.pending.has(k), p.count(), p.env.refresh > 0], [at, true, true, 1, true], '重新整理：本機版放回記憶體、待推、鈕亮、重畫：' + k);
  eq((await p.push([k]))[k], 'ok', '自動推：分不出新舊照推：' + k);
  eq([p.env.writes.length, p.env.writes[0][0], p.env.writes[0][1].savedAt, p.reg()[k], p.env.pending.has(k), p.count(), disk.has(k)], [1, k, at, undefined, false, 0, true], '推成功：寫的是剛存那份，登記、待推清掉、鈕暗、本機還在：' + k);
  p = page(disk, cloud).boot(); await p._momoUpCompareRun();
  eq([p.count(), p.env.reads], [0, 0], '推完重新整理：有 savedAt、沒登記 ⇒ 不比、不登記：' + k);
}
{ const p = page(new Map(), new Map()); p.momoSaveS1103('2026-11-FULL', body(1)); const a = p.reg()[S]; p.momoSaveS1103('2026-11-FULL', body(2)); ok(p.reg()[S] > a, '連存兩次 savedAt 一定不同'); }
{ // 推送途中又存檔
  const p = page(new Map(), new Map()); p.momoSaveF1102('乙配', body(1)); p.env.onWrite = () => { p.env.onWrite = null; p.momoSaveF1102('乙配', body(2)); };
  await p.push([F]); eq([p.reg()[F], p.env.pending.has(F), p.count()], [p.local(F).savedAt, true, 1], '推送途中又存檔 ⇒ 登記和待推都留著');
  await p.push([F]); eq([p.cloud.get(F).orders, p.count()], [2, 0], '再推一次推的是新的');
}
{ // 推送前檢查
  const mk = () => { const p = page(new Map(), new Map([[S, body(9)], [F, { ...body(9), exportedAt: '2026/12/20 09:00' }]])); p.momoSaveS1103('2026-11-FULL', body(1)); p.momoSaveF1102('乙配', { ...body(1), exportedAt: '2026/12/01 09:00' }); return p; };
  let p = mk(), fp = await p.see([S, F]); eq(await p.push([S, F], fp), { [S]: 'ok', [F]: 'ok' }, '預覽後雲端沒變 ⇒ 照勾選推（雲端較新也推）'); eq(p.env.src, 'server', 'app/profit 強制讀伺服器');
  p = mk(); fp = await p.see([S, F]); p.cloud.set(S, body(8)); p.cloud.delete(F);
  const r = await p.push([S, F], fp); ok(/同事剛剛更新過/.test(r[S]) && /同事剛剛更新過/.test(r[F]), '預覽後雲端變了（改內容、被刪）⇒ 不推'); eq([p.env.writes.length, p.count()], [0, 2], '⇒ 沒寫、登記保留');
  p = mk(); const a = await p.push([S, F]); eq([a[S], /比較新/.test(a[F]), p.env.writes.length, p._momoUpPendingKeys()], ['ok', true, 1, [F]], '自動推：分不出照推；雲端較新不推、登記保留');
  p = mk(); p.cloud.set(F, { ...body(1), exportedAt: '2026/12/20 09:00' }); eq((await p.push([F]))[F], 'ok', '自動推：雲端較新但內容相同 ⇒ 不擋');
  for (const st of ['error', 'cache']) for (const q of [undefined, 1]) { p = mk(); fp = q && await p.see([S, F]); p.env.cloudState = st; const x = await p.push([S, F], fp); ok(/讀不到伺服器/.test(x[S]) && /讀不到伺服器/.test(x[F]) && !p.env.writes.length && p.count() === 2, '讀不到／只有快取 ⇒ 不推、登記保留 ' + st); }
  p = page(new Map(), new Map([['x', 1]])); for (const k of [F, R, C]) saveOf[k](p, body(1)); await p.push([F, R, C]); eq(p.env.reads, 1, '5 類共用一次 app/profit 讀取');
}
{ // 空間不足（修 1）
  for (const how of ['full', 'silent']) {
    const old = J({ ...body(7), savedAt: T0 }), disk = new Map([[F, old]]), cloud = new Map([[F, body(9)]]);
    let p = page(disk, cloud); p.env[how] = k => k === F;
    const okv = p.momoSaveF1102('乙配', body(1));
    eq([okv, disk.get(F) === old, /空間不足/.test(p.env.warn && p.env.warn.textContent), p.count(), p._momoUpPick(F).value.orders], [false, true, true, 1, 1], '存不進去（' + how + '）：跳警告、記憶體那份照樣待推');
    let q = page(new Map(disk), cloud).boot(); await q._momoUpCompareRun();
    eq([q._momoUpScan().lost, q._momoUpIsPending(F), q.env.pending.has(F), q.env.Store._profitMem[F], q.count(), (await q.push([F]))[F], q.env.writes.length], [[F], false, false, undefined, 1, 'lost', 0], '重新整理 ⇒ 沒有存穩：不推舊檔、不放回記憶體、不擋雲端、鈕亮');
    q.momoSaveF1102('乙配', body(3)); eq([q._momoUpScan().lost, q._momoUpIsPending(F)], [[], true], '重新上傳 ⇒ 自動解除');
    await p.push([F]); eq([cloud.get(F).orders, p.count(), p.env.warn], [1, 0, null], '這次開頁按同步 ⇒ 推的是剛傳的、警告消失');
  }
  for (const [n, raw] of [['沒有 savedAt', J(body(7))], ['較舊', J({ ...body(7), savedAt: T0 })], ['解不開', '{壞'], ['不存在', null]]) { const d = new Map([[DIRTY, J({ [S]: T0 + 5 })]]); if (raw) d.set(S, raw); const p = page(d, new Map()).boot(); eq([p._momoUpScan().lost, p.env.pending.size], [[S], 0], '本機' + n + ' ⇒ 沒有存穩'); }
  { const p = page(new Map([[DIRTY, J({ [S]: T0 })], [S, J({ ...body(7), savedAt: T0 + 5 })]]), new Map()).boot(); eq([p.reg()[S], p.count()], [T0 + 5, 1], '本機較新 ⇒ 更新登記後照用'); }
}
{ // 登記寫不進去
  const disk = new Map(), p = page(disk, new Map(), { full: k => k === DIRTY }); p.momoSaveF1102('乙配', body(1));
  eq([p.env.fails, p.count(), p._momoUpIsPending(F)], [[{ reg: 'momoUpDirty', key: F }], 1, true], '登記寫不進去 ⇒ 走登記失敗警告，這次開頁照樣待推');
  const q = page(disk, new Map(), { fails: p.env.fails }).boot(); eq([q.reg()[F], q.count()], [q.local(F).savedAt, 1], '重新整理後補登記回來，不會默默變成已推完');
}
// ── ② 舊版存的（修 2）──
{
  const cases = [['雲端沒有', S, body(1), undefined, 1], ['內容相同', S, body(1), body(1), 0], ['分不出', S, body(1), body(9), 1], ['本機較新', O, { orders: 1, uploadedAt: T0 + 1 }, { orders: 2, uploadedAt: T0 }, 1], ['雲端較新', O, { orders: 1, uploadedAt: T0 }, { orders: 2, uploadedAt: T0 + 1 }, 0],
    ['F1102 雲端較新', F, { ...body(1), exportedAt: '2026/11/02 09:47' }, { ...body(2), exportedAt: '2026/12/14 11:13' }, 0]];
  for (const [n, k, l, c, want] of cases) {
    const disk = new Map([[k, J(l)]]), cloud = new Map(c ? [[k, c]] : []); let p = page(disk, cloud).boot();
    eq([p.count(), p.env.pending.size, p.env.reads], [1, 0, 0], '還沒比完：鈕亮、不待推、開頁不讀雲端：' + n);
    await p._momoUpCompareRun(); eq([p._momoUpScan().legacy.length, p._momoUpPendingKeys().length, p.count(), J(clone({ ...p.local(k), savedAt: undefined })) === J(l)], [0, want, want, true], '比完：' + n);
    if (n === '雲端較新') eq(p.env.Store._profitMem[k], c, '畫面用雲端版');
    if (want) { const r0 = p.reg()[k]; ok(r0 === p.local(k).savedAt, '補登記的 savedAt 跟本機那份相同：' + n); const fp = await p.see([k]); await p.push([k], fp); eq([p.env.writes.length, 'savedAt' in p.env.writes[0][1], p.count()], [1, false, 0], '佔位值不上雲、推完鈕暗：' + n); }
    const q = page(disk, cloud).boot(); await q._momoUpCompareRun(); eq(q.env.reads, 0, '下次開頁不再比：' + n);
    disk.set(k, J({ ...body(5), t: 1 })); const z = page(disk, cloud).boot(); eq(z._momoUpScan().legacy, [k], '舊分頁又存過 ⇒ 重新比：' + n);
    await z._momoUpCompareRun(); eq(z._momoUpPendingKeys(), [k], '⇒ 登記待推，不會漏：' + n);
  }
  for (const st of ['error', 'cache']) { const p = page(new Map([[S, J(body(1))], [F, J(body(1))]]), new Map(), { cloudState: st }).boot(); eq([await p._momoUpSettle(500), p.dec(), p.reg(), p.count()], [2, {}, {}, 2], '讀不到雲端 ⇒ 不記、不登記、鈕亮 ' + st); p.env.cloudState = 'ok'; eq([await p._momoUpSettle(500), p.count()], [0, 2], '恢復後補比'); }
  { const p = page(new Map([[F, J(body(1))], [R, J(body(1))], [C, J(body(1))], [S, J(body(1))]]), new Map([[S, body(1)]])).boot(); await Promise.all([p._momoUpCompareRun(), p._momoUpCompareRun()]); eq(p.env.reads, 2, '5 類共用一次讀取、同時只跑一輪'); }
  { const d = new Map([[S, '{壞']]), p = page(d, new Map([[S, body(1)]])).boot(); await p._momoUpCompareRun(); eq([p._momoUpScan().lost, p.count(), d.get(S), p.env.reads], [[S], 1, '{壞', 0], '解不開 ⇒ 不推、列出來、不刪'); }
  { const p = page(new Map([[S, J(body(1))]]), new Map([[S, body(2)]])).boot(); p.env.onRead = () => p.momoSaveS1103('2026-11-FULL', body(3)); await p._momoUpCompareRun(); eq([p.reg()[S], p.local(S).orders], [p.local(S).savedAt, 3], '比對途中又存檔 ⇒ 以新的為準'); }
  { const d = new Map([[S, J(body(1))]]), p = page(d, new Map([[S, body(2)]]), { full: k => k === S }).boot(); await p._momoUpCompareRun(); eq([p.count(), p._momoUpPick(S).value.orders], [1, 1], '補登記寫不進去 ⇒ 用記憶體那份待推'); }
}
{ // 登記損毀
  const d = new Map([[DIRTY, '[壞'], [S, J({ ...body(1), savedAt: T0 + 9 })], [E, J({ ...body(1), savedAt: T0 })], [O, J({ orders: 4, savedAt: T0 })]]), cloud = new Map([[S, { ...body(2), savedAt: T0 }], [E, { ...body(2), savedAt: T0 + 5 }], [O, { orders: 4, savedAt: T0 }]]);
  let p = page(d, cloud).boot(); eq([p._momoUpScan().legacy.length, p.count()], [3, 3], '登記損毀 ⇒ 有 savedAt 的也重比');
  await p._momoUpCompareRun(); eq([p.reg(), '*' in p.dec(), p.count()], [{ [S]: T0 + 9 }, false, 1], '⇒ 只找回本機較新的'); p = page(d, cloud).boot(); await p._momoUpCompareRun(); eq(p.env.reads, 0, '⇒ 之後不再比');
  p = page(new Map([[DECIDED, '壞'], [S, J(body(1))]]), new Map([[S, body(1)]])).boot(); await p._momoUpCompareRun(); eq(p.count(), 0, '已比對記錄損毀 ⇒ 重新比一次');
}
{ // 唯讀
  const d = new Map([[DIRTY, J({ [S]: T0 })], [S, J({ ...body(1), savedAt: T0 })], [F, J(body(1))]]), b = J([...d]), p = page(d, new Map([[S, body(2)]]), { ro: true }).boot(); await p._momoUpCompareRun();
  ok(!p._momoUpPushed(S, T0), '唯讀 ⇒ 不清'); eq([p.env.reads, J([...d]) === b, p._momoUpScan().legacy], [0, true, []], '唯讀 ⇒ 不比、登記與本機不動');
}
{ // 以雲端為準的核心（修 5）：不再待推、本機還在、不會又被當成舊版存的
  for (const v of [{ ...body(1), savedAt: T0 }, body(1), null]) { const d = new Map([[DIRTY, J({ [S]: T0 })]]); if (v) d.set(S, J(v)); const b = d.get(S), p = page(d, new Map([[S, body(2)]])).boot(); p._momoUpForget(S); eq([p.count(), p.reg(), d.get(S) === b, p.env.writes.length], [0, {}, true, 0], '取消待推：' + J(v)); }
  const p = page(new Map(), new Map()); p.momoSaveE001Doc('MO+麻吉', '2612', body(1)); p.momoSaveE001Doc('MO+森之旅', '2612', body(1)); p.momoClearE001('MO+麻吉'); eq([p._momoUpPendingKeys(), p.disk.has(E), p.env.pending.has(E), p.dec()], [['ec_momo_e001|MO+森之旅|2612'], false, false, {}], 'momoClearE001：登記、待推、已比對一起清，別家不動');
}
{ // 補修 A：C1105 每日內容相同時看最後一次上傳時間（KPI 靠 uploads 判斷整月傳完沒）
  const d = { '2026-11-01': { 甲配: 3, 乙配: 2 }, '2026-11-02': { 甲配: 1, 乙配: 0 } }, doc = (at, days, x) => ({ month: '2026-11', days: days || d, uploads: [{ at: T0 - 9e8, first: 'a', last: 'b' }, { at, first: 'a', last: 'b' }], ...x });
  const old = doc(T0), known = v => ({ known: true, exists: true, value: v });
  eq([P.momoUpSame(C, doc(T0 + 1), old), P.momoUpSame(C, doc(T0 - 1), old), P.momoUpSame(C, doc(T0), old)], [false, true, true], 'C1105 內容相同：uploads 較新要推、較舊與相同不用');
  eq([P.momoUpCompare(C, doc(T0 + 5, d, { savedAt: T0 + 6 }), { ...old, savedAt: T0 + 1 }), P.momoUpCompare(C, doc(T0 + 5, d, { savedAt: T0 + 6 }), old), P.momoUpCompare(C, doc(T0 + 5, d, { savedAt: 1 }), { ...old, savedAt: T0 + 1 })], ['local', 'local', 'local'], 'C1105 uploads 較新 ⇒ 本機新（兩邊有 savedAt／雲端沒有／補登記的）');
  eq([P.momoUpJudge(C, doc(T0 + 5), known(old)).act, P.momoUpJudge(C, doc(T0 - 5), known(old)).act], ['register', 'skip'], '舊分頁存的 C1105 只有 uploads 較新 ⇒ 也要補登記');
  for (const k of [S, E, R, O, U]) ok(P.momoUpSame(k, doc(T0 + 1, d, { uploadedAt: T0 + 1 }), { ...old, uploadedAt: T0 }), '其他 5 類不看上傳時間：' + k);
  const PV = new Function('momoRowCountStub', HELP + '\nconst _momoRowCount=()=>0, _momoUpPreviewFp=new Map(), window={App:{isReadOnly:()=>false}};\n' + PURE + '\n' + fn('momoDiffDetail') + '\n' + between('const _momoUpFmt=', '\n// 預覽的「以雲端為準」') + '\nreturn it=>{ _momoUpPreviewStatus(it,it.c); return it; };')();
  const a = PV({ key: C, localVal: doc(T0 + 60000, d, { savedAt: T0 + 60001 }), c: known(old) });
  eq([a.status, !!a.conflict, a.upNoPre, a.diff.total, a.diff.samples[0].item], ['diff', false, false, 1, '上傳時間'], '預覽：C1105 只有上傳時間較新 ⇒ 列出、預設打勾、明細寫上傳時間');
  ok(/^本機 \S.* ｜ 雲端 \S/.test(a.diff.samples[0].desc) && !/沒有時間/.test(a.diff.samples[0].desc), '明細兩邊都有時間', a.diff.samples[0].desc);
  const b = PV({ key: F, localVal: { ...body(1), exportedAt: '2026/12/14 11:13', savedAt: T0 }, c: known({ ...body(1), exportedAt: '2026/11/02 09:47' }) });
  eq([b.status, b.diff.samples[0].item, b.diff.samples[0].desc], ['diff', '資料時間', '本機 2026/12/14 11:13 ｜ 雲端 2026/11/02 09:47'], 'F1102 照舊寫資料時間');
  // 雲端多一天、uploads 也比較多筆：只算那一天會刪掉，uploads 不算
  const del = (l, c) => new Function(HELP + PURE + 'return (l,c)=>momoCloudDeleteCount(momoUpComparable(l,true),momoUpComparable(c,false));')()(l, c);
  const more = doc(T0, { ...d, '2026-11-03': { 甲配: 4, 乙配: 5 } }); more.uploads.push({ at: T0 + 1 }, { at: T0 + 2 });
  eq([del(doc(T0 + 9), more), del(doc(T0 + 9), { ...old, uploads: [...old.uploads, { at: 1 }, { at: 2 }] })], [2, 0], 'C1105 willDelete：雲端多的天數有算、uploads 不算');
}
{ // 補修 B：伺服器確認內容相同 ⇒ 解除待推
  for (const k of ALL) {
    const cloudV = { ...body(1), exportedAt: '2026/12/14 11:13', uploads: [{ at: T0 + 9 }], tag: 'cloud' }, mine = { ...body(1), exportedAt: '2026/12/14 11:13', uploads: [{ at: T0 }], tag: 'cloud', savedAt: T0 };
    const mk = o => { const p = page(new Map([[DIRTY, J({ [k]: T0 })], [k, J(mine)]]), new Map([[k, cloudV]]), o).boot(); p.env.Store._profitMem[k] = clone(mine); return p; };
    const see = async p => (await p._momoUpCloudRead([k])).get(k);
    const p = mk(), raw = p.disk.get(k); eq(p.count(), 1, '解除前鈕亮：' + k);
    ok(p._momoUpReleaseSame(k, T0, await see(p)), '相同 ⇒ 解除：' + k);
    eq([p.count(), p.reg(), p.env.pending.has(k), p.disk.get(k) === raw, p.env.writes.length, p.env.Store._profitMem[k].uploads[0].at], [0, {}, false, true, 0, T0 + 9], '解除後：鈕暗、登記與待推清掉、本機沒動、0 寫入、畫面用雲端那份：' + k);
    const p2 = page(p.disk, p.cloud).boot(); await p2._momoUpSettle(1000); eq([p2.count(), p2._momoUpScan()], [0, { pending: [], lost: [], legacy: [] }], '解除後重新整理不再出現：' + k);
    const keep = async (n, o, c, at) => { const q = mk(o), b4 = q.disk.get(DIRTY); const r = q._momoUpReleaseSame(k, at || T0, c === undefined ? await see(q) : c); eq([r, q.disk.get(DIRTY) === b4, q._momoUpIsPending(k)], [false, true, true], n + ' ⇒ 不解除：' + k); };
    await keep('讀不到雲端', { cloudState: 'error' }); await keep('只有快取', { cloudState: 'cache' }); await keep('雲端沒有這份', {}, { known: true, exists: false }); await keep('沒讀到', {}, null);
    await keep('唯讀', { ro: true }); await keep('比的是舊的那份', {}, undefined, T0 - 1); await keep('內容不同', {}, { known: true, exists: true, value: body(2) });
    { const q = mk(), c = await see(q); saveOf[k](q, clone(mine)); const at = q.reg()[k]; ok(at > T0 && !q._momoUpReleaseSame(k, T0, c) && q.reg()[k] === at && q.env.pending.has(k), '比對期間又存過 ⇒ 登記和待推都留著：' + k); }
    { const q = page(new Map([[DIRTY, J({ [k]: T0 + 5 })], [k, J(mine)]]), new Map([[k, cloudV]])).boot(), c = await see(q); ok(!q._momoUpReleaseSame(k, T0, c) && !q._momoUpReleaseSame(k, T0 + 5, c) && q.reg()[k] === T0 + 5 && q._momoUpScan().lost.length === 1, '沒有存穩 ⇒ 不解除：' + k); }
  }
  // 舊版補登記（佔位值 1）之後雲端變成一樣 ⇒ 也能解除；登記寫失敗過的不會再冒出來
  const p = page(new Map([[S, J(body(1))]]), new Map([[S, body(2)]])).boot(); await p._momoUpSettle(1000); eq([p.reg(), p.local(S).savedAt], [{ [S]: 1 }, 1], '補登記用佔位值');
  p.cloud.set(S, body(1)); p.env.fails.push({ reg: 'momoUpDirty', key: S }); ok(p._momoUpReleaseSame(S, 1, (await p._momoUpCloudRead([S])).get(S)), '佔位值 1 的那份也能解除'); eq(p.env.fails, [], '登記失敗記錄一起清');
  const p2 = page(p.disk, p.cloud, { fails: p.env.fails }).boot(); await p2._momoUpSettle(1000); eq([p2.count(), p2._momoUpScan().legacy], [0, []], '佔位值那份解除後重新整理不再出現');
}
// ── ③ 計數 ──
{
  for (const k of ALL) eq(page(new Map([[k, J({ ...body(1), savedAt: T0 })]]), new Map(), { pending: [k] }).count(), 0, '沒登記的不可以只靠待推集合撐著：' + k);
  eq(page(new Map([['ec_split|玩樂|2026/09|first', '{}']]), new Map()).count(), 1, 'ec_split：本機有就算，跟以前一樣');
  const disk = new Map([['ec_momo_optlog|甲配', J({ A: [1] })], ['ec_momo_optlog|麻吉', J({ A: [1] })]]), view = (route, items) => () => ({ route, items, tomb: {}, oldField: undefined, oldTomb: undefined });
  for (const [n, v, want] of [['跟雲端相同', view('new', { A: [1] }), 0], ['跟雲端不同', view('new', { A: [2] }), 1], ['雲端還沒載到', view('loading', null), 1], ['讀取失敗', view('error', null), 1], ['還沒搬', view('old', null), 1]]) eq(page(disk, new Map(), { optView: v }).count(), want, 'MOMO 鈕的優化紀錄（酷澎的不算）：' + n);
  eq(page(new Map(), new Map(), { optView: view('loading', null) }).count(), 0, '本機沒有優化紀錄 ⇒ 不算');
}
// ── ④ 靜態檢查 ──
{
  // 寫入點：7 類的 key 函式只能出現在 Load／Save／清除，存檔一律 _momoUpSave
  const savers = { momoSaveS1103: 1, momoSaveRent: 1, momoSaveF1102: 1, momoSaveC1105Ship: 1, momoSaveE001Doc: 1, momoSaveMoPlusOrders: 1, momoSaveMoPlusUnreg: 1 };
  eq((src.match(/_momoUpSave\(/g) || []).length, 1 + Object.keys(savers).length, '_momoUpSave 的呼叫點剛好 7 個（新增上傳類別要一起改這裡）');
  for (const n of Object.keys(savers)) { const i = src.indexOf('\nfunction ' + n + '('), s = src.slice(i, src.indexOf('\nfunction ', i + 5)).split('\n// ')[0]; ok(/_momoUpSave\(/.test(s) && !/localStorage\.setItem/.test(s), n + ' 走 _momoUpSave'); }
  const direct = src.split('\n').filter(l => /localStorage\.setItem\(/.test(l) && /momo(F1102|S1103|E001|Rent|C1105Ship|MoPlusOrders|MoPlusUnreg)Key|ec_momo_(f1102|s1103|e001|rent\||c1105_ship|moplus_orders|moplus_unreg)/.test(l)); eq(direct, [], '沒有繞過登記直接寫 7 類的地方');
  const cloudW = src.split('\n').filter(l => /__cloud(S1103\.setPeriod|E001\.setSrc)\(/.test(l) && !/^\s*\/\//.test(l)).map(l => l.trim().slice(0, 60)); eq(cloudW.length, 3, '寫雲端只有推送函式與一次性搬家工具', cloudW.join('\n'));
  const sweep = between('function _sweepAllLocalReportsIntoPending(', '\nasync function _momoFullPushDeleteGuard('); ok(/if\(k&&momoUpIsKey\(k\)\) continue;/.test(sweep) && /_momoUpCollect\(\)/.test(sweep) && !/ec_momo_(f1102|s1103|rent|c1105_ship|moplus_orders)\|/.test(sweep), 'sweep 不再「本機有就收」');
  const push = between('async function syncToCloud(', '\n}\n'), guard = between('async function _momoFullPushDeleteGuard(', '\nasync function syncToCloud('), col = between('function _momoCollectPending(', '\n}\n'), pv = between('async function momoOpenSyncPreview(', '\n}\n');
  ok([push, guard, col].every(s => /_momoUpPick\(/.test(s)) && ![push, guard, col].some(s => /momoLoad(S1103|E001Doc)\(/.test(s)), '預覽、守衛、推送同一支取值函式');
  ok(push.indexOf('if(momoUpIsKey(pk)){') < push.indexOf('// field key（設定類）'), '7 類在泛用欄位分支之前就攔走');
  ok(/if\(_momoUpSentAt\.has\(k\)\)\{ _momoUpPushed\(k,_momoUpSentAt\.get\(k\)\); return; \}/.test(push), '收尾用推出去的 savedAt 清登記');
  for (const w of ['window.__profitShouldSkipCloudOverwrite=function(k){', 'window.__momoShouldSkipCloudOverwrite=function(k){']) ok(/_momoUpIsPending\(k\)\) return true/.test(between(w, '\n};')), '雲端守衛有接：' + w.slice(7, 40));
  ok(/_momoUpPendingKeys\(\)/.test(between('function _allPendingCount(){', '\n}')) && /o==='marker'\|\|momoUpIsKey\(k\)/.test(between('function _allPendingCount(){', '\n}')), '離頁警告、側欄圓點只看登記');
  ok(/_momoUpSettle\(8000\)/.test(pv) && /_momoUpPreviewStatus\(it,c\)/.test(pv), '預覽先比完舊資料、用共用的狀態判斷');
  ok((src.match(/_momoUpReleaseSame\(/g) || []).length === 2 && /it\.status==='same'&&_momoUpReleaseSame\(it\.key,it\.localVal\.savedAt,c\)/.test(pv) && /items=items\.filter\(it=>!it\.upReleased\)/.test(pv) && /份 MOMO 上傳跟雲端相同，不用再同步/.test(src), '只有開預覽會解除，解除的不列、有提示');
  eq((src.match(/_momoUpCompareRun\(\)/g) || []).length, 3, '比對只在進 MOMO 頁與開預覽時跑（定義＋settle＋setMomoShop）');
  ok(/_momoUpCompareRun\(\)/.test(between('function setMomoShop(', '\n}\n')), '進 MOMO 頁會比');
  for (const n of ['momoMoPlusPushKeys', 'momoMoPlusAutoPushUploaded']) ok(/_momoUpFailText\(/.test(fn(n)), n + ' 沒推成會回報原因');
  const use = fn('momoUpUseCloud'); ok(/^\s*if\(_roSyncBlocked\('momoUpUseCloud'\)\) return;/.test(use.split('{\n')[1]) && !/removeItem|setField|setPeriod|setSrc/.test(use) && /momoUpUseCloud,/.test(src), '以雲端為準：唯讀擋、不寫雲端、不刪本機、有掛 window');
  ok(/val=null;\s*\n\s*try\{ if\(Store\._mem && Store\._mem\[pk\]!==undefined\) val=Store\._mem\[pk\]; \}catch\{\}\s*\n\s*if\(val===null\)/.test(push) && /k\.startsWith\('ec_split\|'\)/.test(sweep), 'ec_split 的掃描與推送照舊');
}
console.log((fail ? '✗ ' : '✓ ') + pass + ' 通過 / ' + fail + ' 失敗'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
