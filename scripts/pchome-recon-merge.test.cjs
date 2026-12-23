#!/usr/bin/env node
// #614 PChome 對帳資料逐月合併的 node 測試（不寫檔、不連網路）。
//   node scripts/pchome-recon-merge.test.cjs
// ① 純函式 PCH-RECON-MERGE-PURE；② 存檔／收雲端／推送／清待推整條路徑（假雲端、可以開兩個分頁的假 localStorage）；③ syncToCloud 與預覽的接線。
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.error('✗ ' + name + (extra ? '\n    ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, '實際 ' + JSON.stringify(a).slice(0, 500) + '\n    預期 ' + JSON.stringify(b).slice(0, 500));
const clone = v => JSON.parse(JSON.stringify(v));
const SRC = fs.readFileSync(path.join(ROOT, 'js/profit.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (a, b) => { const i = SRC.indexOf(a), j = SRC.indexOf(b, i); if (i < 0 || j < 0) throw new Error('找不到 ' + a); return SRC.slice(i, j); };
const fn = name => { const i = SRC.search(new RegExp('\\n(?:async )?function ' + name + '\\(')); if (i < 0) throw new Error('找不到 ' + name); const nl = SRC.indexOf('\n', i + 1), line = SRC.slice(i + 1, nl);
  return (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length ? line : SRC.slice(i + 1, SRC.indexOf('\n}\n', i) + 2); };
const PURE = cut('/* ═══ PCH-RECON-MERGE-PURE-BEGIN', '/* ═══ PCH-RECON-MERGE-PURE-END');
const loadFn = SRC.slice(SRC.indexOf('function pchomeLoadRecon(){'), SRC.indexOf('\nfunction pchomeSaveRecon('));
const DEPS = ['pchProdCanon', 'momoFsSafeKey', 'momoFsSanitizeDeep', 'pchomeBillingMonth', 'pchomeReconRecency', 'pchomeNormalizeReconKeys'].map(fn).join('\n');
const QUIET = { log() {}, warn() {}, error() {} };
const P = new Function('console', DEPS + '\n' + PURE + '\nreturn { pchReconMerge, pchReconPreviewText, pchProdCanon };')(QUIET);
const merge = P.pchReconMerge, canon = P.pchProdCanon;
const text = p => P.pchReconPreviewText(p).lines.map(l => [l.item + '：' + l.desc].concat(l.diffs).join(' / ')).join('\n');
const at = (d, h, m) => new Date(2026, 11, d, h, m || 0).getTime();
const stmt = o => Object.assign({ A: 100, B: 0, C: 0, D: 10, F: 90, 備註: '', 明細: { D1: { v: 4, label: '退貨' }, D2: { v: 6, label: '罰金' } }, 來源: 'paste', 更新時間: at(1, 10) }, o || {});
const mon = (m, o) => Object.assign({ 帳務月: m, 期間: '期' + m, segments: [{ 對帳項目: '訂單貨款明細 - 一般轉單', rows: [{ 訂單: 'x' }] }, { rows: [] }], 匯出時間: '2026/11/27 09 時', 上傳時間: at(1, 9), ts: at(1, 9), 對帳單: stmt() }, o || {});
const seg = n => [{ rows: Array.from({ length: n }, (_, i) => ({ 訂單: 'n' + i })) }];
const M = '2026-11', base = () => ({ '2026-10': mon('2026-10'), [M]: mon(M) });
const w1 = (m, o) => { const x = base(); x[m] = mon(m, o); return x; };
const use = r => r.parts.filter(p => !p.same).map(p => [p.month, p.part, p.use, p.by || (p.only ? 'only' : ''), !!p.conflict]);

// ── ① 合併規則 ──
{ const r = merge(base(), base()); ok(r.same && !r.conflicts.length && !r.dropped.length, '完全一樣 → 等於雲端'); }
{ const c = Object.assign(base(), { '2026-12': mon('2026-12') }), l = Object.assign(w1(M, { 對帳單: stmt({ A: 120, 更新時間: at(6, 10) }) }), { '2026-09': mon('2026-09') }), r = merge(l, c);
  eq(Object.keys(r.map).sort(), ['2026-09', '2026-10', '2026-11', '2026-12'], '聯集：兩邊的月份都在'); eq([r.map[M].對帳單.A, r.conflicts.length, r.same], [120, 0, false], '這台較新的對帳單');
  const t = text(r); ok(/2026-12：雲端有、這台沒有，保留/.test(t) && /2026-09：這台有、雲端沒有，新增到雲端/.test(t) && !/2026-10/.test(t), '文字：只有一邊有的月份、沒變的不列', t); }
{ const r = merge({}, base()), q = merge(base(), {}); ok(r.same && Object.keys(r.map).length === 2, '這台是空的 → 不會刪雲端'); eq([q.same, Object.keys(q.map).length], [false, 2], '雲端是空的 → 用這台的'); }
{ const l = w1(M, { segments: seg(5), 匯出時間: '2026/12/05 14 時', 上傳時間: at(5, 15), ts: at(5, 15) }), c = w1(M, { 對帳單: stmt({ A: 130, 更新時間: at(6, 10, 20) }) }), r = merge(l, c), q = merge(c, l);
  for (const [x, n] of [[r, '檔案用這台、對帳單用雲端'], [q, '檔案用雲端、對帳單用這台']]) eq([x.map[M].segments[0].rows.length, x.map[M].匯出時間, x.map[M].上傳時間, x.map[M].對帳單.A, x.conflicts.length], [5, '2026/12/05 14 時', at(5, 15), 130, 0], n);
  eq(use(r), [[M, 'file', 'local', '匯出', false], [M, 'stmt', 'cloud', '更新', false]], '兩部分各自決定'); eq(r.dropped.map(p => p.part), ['stmt'], '這台沒用到的只有對帳單');
  const t = text(r); ok(t.includes('2026-11 對帳檔：用這台的（匯出 12/05 14 時，雲端 11/27 09 時）'), '文字：對帳檔', t); ok(t.includes('2026-11 對帳單：用雲端的（12/06 10:20 更新，比這台新），這台那份不會用到 / (A) 這台 100 ｜ 雲端 130'), '文字：對帳單', t); }
// 時間空白、相同
{ const L = (o, p) => merge(w1(M, Object.assign({ segments: seg(3) }, o)), w1(M, p));
  eq(use(L({ 上傳時間: at(2, 9) }, {})), [[M, 'file', 'local', '上傳', false]], '匯出相同 → 比上傳時間（這台）'); eq(use(L({}, { 上傳時間: at(3, 9) })), [[M, 'file', 'cloud', '上傳', false]], '匯出相同 → 比上傳時間（雲端）');
  eq(use(L({ 匯出時間: '', 上傳時間: at(2, 9) }, {})), [[M, 'file', 'local', '上傳', false]], '一邊匯出空白 → 比上傳時間'); eq(use(L({ 匯出時間: '', 上傳時間: at(2, 9) }, { 匯出時間: '' }))[0][3], '上傳', '兩邊匯出空白 → 比上傳時間');
  eq(use(L({ ts: at(9, 9) }, {})), [[M, 'file', 'cloud', '', true]], '匯出、上傳都相同 → 衝突（不看 ts）'); ok(L({ 匯出時間: '', 上傳時間: undefined }, {}).unresolved.length === 1, '一邊沒有上傳時間 → 衝突，不猜');
  ok(merge(w1(M, { 對帳單: stmt({ A: 1 }) }), base()).unresolved.length === 1, '對帳單更新時間相同、內容不同 → 衝突'); ok(merge(w1(M, { 對帳單: stmt({ A: 1, 更新時間: undefined }) }), base()).unresolved.length === 1, '對帳單一邊沒有更新時間 → 衝突'); }
// 衝突的兩種選擇
{ const l = w1(M, { segments: seg(3), 對帳單: stmt({ A: 1, 備註: '甲', 明細: { D1: { v: 5, label: '退貨' }, D3: { v: 0, label: '' } } }) }), c = base(), r = merge(l, c);
  eq([r.unresolved.length, r.same, r.dropped.length], [2, false, 0], '兩部分都衝突、沒選'); const t = P.pchReconPreviewText(r); ok(t.kind === 'conflict' && t.lines.filter(x => x.sig).length === 2, '衝突 → 標紅、每一處都要選'); ok(text(r).includes('(A) 這台 1 ｜ 雲端 100 / 備註 這台 甲 ｜ 雲端 空白 / 明細有 3 項不同'), '差異列出來', text(r));
  ok(text(r).includes('對帳明細不同（這台 3 列 ｜ 雲端 1 列）'), '對帳檔差異');
  const pick = (a, b) => merge(l, c, new Map([[r.conflicts[0].sig, a], [r.conflicts[1].sig, b]]));
  const x = pick('local', 'cloud'), y = pick('cloud', 'local'), z = pick('cloud', 'cloud');
  eq([x.map[M].segments[0].rows.length, x.map[M].對帳單.A, x.unresolved.length, x.dropped.length], [3, 100, 0, 1], '檔案選這台、對帳單選雲端'); eq([y.map[M].segments[0].rows.length, y.map[M].對帳單.A, y.unresolved.length], [1, 1, 0], '檔案選雲端、對帳單選這台');
  ok(z.same && z.dropped.length === 2, '都選雲端 → 等於雲端，記下這台沒用到的'); ok(merge(l, w1(M, { 對帳單: stmt({ A: 2 }) }), new Map([[r.conflicts[1].sig, 'local']])).unresolved.length === 2, '雲端又變了 → 之前選的不算數'); }
// 內容相同
{ const r = merge(w1(M, { 上傳時間: at(9, 9), ts: at(9, 9) }), base()); ok(r.same, '重傳同一個檔（只有上傳時間不同）→ 等於雲端');
  const q = merge(w1(M, { 匯出時間: '2026/12/05 14 時' }), base()); eq([q.same, q.map[M].匯出時間, q.dropped.length, q.conflicts.length], [false, '2026/12/05 14 時', 0, 0], '內容一樣、這台匯出較新 → 用較新的時間'); ok(/內容一樣，時間改用這台較新的/.test(text(q)), '文字：內容一樣');
  const s = merge(w1(M, { 對帳單: stmt({ 更新時間: at(8, 8) }) }), base()); eq([s.same, s.map[M].對帳單.更新時間], [false, at(8, 8)], '對帳單內容一樣 → 用更新時間較新的'); ok(merge(base(), w1(M, { 對帳單: stmt({ 更新時間: at(8, 8) }) })).same, '對帳單內容一樣、雲端較新 → 等於雲端'); }
{ for (const [l, c, n] of [[null, stmt(), '只有雲端有對帳單'], [stmt(), null, '只有這台有對帳單'], [stmt(), undefined, '雲端沒有對帳單欄位']]) { const r = merge(w1(M, { 對帳單: l }), w1(M, { 對帳單: c })); eq([r.map[M].對帳單.A, r.conflicts.length], [100, 0], n + ' → 用有的'); }
  ok(merge(w1(M, { 對帳單: null }), w1(M, { 對帳單: null })).map[M].對帳單 === null, '兩邊都沒有對帳單 → 維持沒有'); }
// 舊格式 key、欄位順序、sanitize、不認得的欄位、輸入不變
{ const old = { '2026/10/26 ~ 2026/11/25': mon(undefined, { 期間: '2026/10/26 ~ 2026/11/25' }) }, now = { [M]: mon(M, { 期間: '2026/10/26 ~ 2026/11/25' }) }, before = JSON.stringify(old), r = merge(old, now), q = merge(now, old);
  ok(r.same && Object.keys(r.map).join() === M, '這台是舊 key → 對到同一個帳務月'); ok(!q.same && Object.keys(q.map).join() === M && /還是舊格式/.test(text(q)), '雲端是舊 key → 不重複，會改成帳務月'); ok(JSON.stringify(old) === before, '舊 key 的輸入沒有被改'); }
{ const rev = v => Array.isArray(v) ? v.map(rev) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, rev(x)])) : v; ok(merge(rev(base()), base()).same, '欄位順序不同 → 一樣'); }
{ const r = merge(w1(M, { segments: [{ rows: [{ '': 1, '__x__': 2, u: undefined }] }] }), w1(M, { segments: [{ rows: [{ _empty_: 1, 'k___x__': 2 }] }] })); ok(r.same, '欄位名被 sanitize → 一樣'); }
{ const r = merge(w1(M, { segments: seg(4), 匯出時間: '2026/12/05 14 時', 新: '台' }), w1(M, { 新: '雲', 雲新: 7 })); eq([r.map[M].新, r.map[M].雲新], ['台', 7], '不認得的欄位：跟著對帳檔走，只有另一邊有的也留著');
  const q = merge(base(), w1(M, { 雲新: 7 })); ok(q.same && q.map[M].雲新 === 7, '只多了新欄位 → 不算衝突、保留'); ok(merge(w1(M, { 新: 1 }), w1(M, { 新: 2 })).unresolved.length === 1, '不認得的欄位兩邊不同、分不出新舊 → 衝突'); }
{ const l = w1(M, { segments: seg(3), 對帳單: stmt({ A: 1 }) }), c = Object.assign(base(), { '2026-12': mon('2026-12') }), a = JSON.stringify(l), b = JSON.stringify(c), r = merge(l, c); r.map['2026-12'].segments.push(1); r.map[M].對帳單.A = 999; r.map['2026-10'].期間 = 'x'; ok(JSON.stringify(l) === a && JSON.stringify(c) === b, '輸入沒有被改動，結果也不共用物件'); }

// ── ② 整條路徑 ──
const GLUE = cut("var PCH_RECON_SEEN_KEY=", '// app/pchome_products 訂閱 → 套用'), APPLY = cut('window.__pchomeApplyCloudRecon=function', '// 雲端 products/recon 到達');
const world = map => { const w = { ls: new Map(), cloud: clone(map), exists: true, log: [], fromCache: false, writable: true, full: '', onRead: null, onWrite: null, reads: 0 };
  w.api = { getDoc: async () => { w.reads++; if (w.onRead) w.onRead(w.reads); if (w.cloud === 'throw') throw new Error('offline'); const d = clone(w.cloud), e = w.exists; return { exists: () => e, data: () => e ? { data: d } : undefined, metadata: { fromCache: w.fromCache } }; },
    setField: async (k, v) => { w.log.push([k, clone(v)]); if (w.writable) { w.cloud = clone(v); w.exists = true; } if (w.onWrite) w.onWrite(); } };
  return w; };
const tab = (w, o = {}) => { const ls = { getItem: k => w.ls.has(k) ? w.ls.get(k) : null, setItem: (k, v) => { if (w.full && (w.full === '*' || w.full === k)) throw new Error('Quota'); w.ls.set(k, String(v)); }, removeItem: k => w.ls.delete(k) };
  const alerts = [], toasts = [], App = { isReadOnly: () => !!o.ro, showAlertModal: a => alerts.push(a.message) }, window = { __cloudPchomeRecon: w.api, App }, pending = new Set(), Store = { _profitMem: {}, _mem: {} }; let draws = 0;
  const names = ['pchomeOrdersCanon', 'pchomeReconKey', 'pchomeSaveRecon', 'pchomeDirtyKey', 'pchomeDirtyGet', 'pchomeDirtyAdd', 'pchomeDirtyDel', 'pchomePendingKeys', '_pchProdLs'];
  const T = new Function('window', 'App', 'localStorage', 'Store', '_pendingSyncKeys', '_markPending', 'showToast', 'pchomeApplyCloudRerender', 'pchomeRefreshSyncBtn', 'PCHOME_OV_SHOPS', 'console', DEPS + '\n' + names.map(fn).join('\n') + '\n' + loadFn + '\n' + PURE + '\n' + GLUE + '\n' + APPLY
    + '\nreturn { load:pchomeLoadRecon, save:pchomeSaveRecon, dirty:pchomePendingKeys, sync:pchomeSyncRecon, approve:s=>{_pchReconApproved=s;}, clean:_pchReconPushedClean, clear:_pchReconClearDirty, foreign:_pchReconForeign, late:()=>_pchReconLate };')(
    window, App, ls, Store, pending, k => pending.add(k), m => toasts.push(m), () => { draws++; }, () => {}, ['轉單'], QUIET);
  T.alerts = alerts; T.Store = Store; T.pending = pending; T.draws = () => draws; T.cloudIn = () => window.__pchomeApplyCloudRecon({ data: clone(w.cloud) });
  T.edit = f => { const m = T.load(); f(m); return T.save(m); }; T.A = (v, t) => T.edit(m => { m[M].對帳單 = stmt({ A: v, 更新時間: t }); });
  T.plan = () => merge(T.load(), w.cloud);
  T.push = async (map, dropped) => { T.approve({ map: map || new Map(), dropped: dropped || [] }); let err = ''; try { await T.sync(); } catch (e) { err = e.message; } if (T.between) T.between(); if (!err && T.clean()) T.clear(); return err; };
  return T; };
const start = async (o) => { const w = world(base()), t = tab(w, o); t.cloudIn(); return [w, t]; };
(async () => {
  { const [w, t] = await start(); eq([t.dirty(), Object.keys(t.load()).length], [[], 2], '沒待推 → 收下雲端版'); t.A(120, at(6, 10)); eq(t.dirty(), ['ec_pchome_recon'], '存檔 → 待推'); w.cloud['2026-12'] = mon('2026-12'); t.cloudIn(); ok(!t.load()['2026-12'], '待推時不套用雲端');
    const d = t.draws(); eq(await t.push(), '', '推送成功'); eq([w.log.length, w.log[0][0], Object.keys(w.cloud).length, w.cloud[M].對帳單.A], [1, 'data', 3, 120], 'E1：12 月保留、11 月是這台的');
    eq([t.dirty(), t.pending.size, !!t.load()['2026-12'], canon(JSON.parse(w.ls.get('ec_pchome_recon'))) === canon(w.cloud), t.draws() > d], [[], 0, true, true, true], '本機、記憶體換成合併結果，畫面與 KPI 重讀，沒有重新標待推'); eq(tab(w).dirty(), [], '重新整理後沒有待推'); }
  { const [w, t] = await start(); t.edit(m => { m[M].segments = seg(5); m[M].匯出時間 = '2026/12/05 14 時'; }); w.cloud[M].對帳單 = stmt({ A: 130, 更新時間: at(6, 10) }); eq([await t.push(null, [M + '|stmt']), w.cloud[M].segments[0].rows.length, w.cloud[M].對帳單.A, t.late()], ['', 5, 130, []], 'E2：兩邊的修改都在'); }
  { const [w, t] = await start(); t.A(120, at(5, 10)); w.cloud[M].對帳單 = stmt({ A: 130, 更新時間: at(6, 10) }); const p = t.plan(); eq([p.same, p.dropped.length, P.pchReconPreviewText(p).kind], [true, 1, 'cloud'], 'E3：用雲端的，但要列出來讓人看見'); eq([await t.push(null, [M + '|stmt']), w.log.length, t.load()[M].對帳單.A, t.dirty()], ['', 0, 130, []], 'E3：不寫雲端，這台換成雲端版'); }
  for (const side of ['local', 'cloud']) { const [w, t] = await start(); t.A(120, at(1, 10)); const p = t.plan(); ok(/還沒選要用哪一邊/.test(await t.push()) && !w.log.length && t.dirty().length === 1, 'E4：沒選 → 不推、待推留著');
    eq([await t.push(new Map([[p.conflicts[0].sig, side]])), w.cloud[M].對帳單.A, t.load()[M].對帳單.A, w.log.length, t.dirty()], side === 'local' ? ['', 120, 120, 1, []] : ['', 100, 100, 0, []], 'E4：選 ' + side); }
  { const [w, t] = await start(); t.edit(m => { m[M].上傳時間 = at(9, 9); }); eq([await t.push(), w.log.length, t.dirty()], ['', 0, []], 'E5：跟雲端相同 → 0 筆寫入、解除待推'); }
  { const [w, t] = await start(); t.A(120, at(6, 10)); w.onRead = n => { if (n === 2) w.cloud['2026-12'] = mon('2026-12'); }; eq([await t.push(), Object.keys(w.cloud).length, w.cloud[M].對帳單.A], ['', 3, 120], 'E6：寫入前雲端變了 → 重算一次'); }
  { const [w, t] = await start(); t.A(120, at(6, 10)); w.onRead = n => { w.cloud['2026-10'].期間 = 'v' + n; w.cloud['2026-10'].上傳時間 = at(9, n); }; ok(/同事正在更新對帳資料，請稍後再同步/.test(await t.push()) && !w.log.length && t.dirty().length === 1, 'E6：一直變 → 停'); }
  { const [w, t] = await start(); t.A(120, at(6, 10)); w.onRead = n => { if (n === 2) w.cloud[M].對帳單 = stmt({ A: 7, 更新時間: at(6, 10) }); }; ok(/還沒選/.test(await t.push()) && !w.log.length, 'E6：寫入前出現新衝突 → 不推'); }
  { const [w, t] = await start(); t.A(120, at(6, 10)); w.onRead = n => { if (n === 1) w.cloud[M].對帳單 = stmt({ A: 7, 更新時間: at(7, 10) }); }; eq([await t.push(), t.load()[M].對帳單.A, t.late()], ['', 7, ['2026-11 對帳單']], 'E6：預覽後同事改成更新的 → 用雲端的，並記下來提示'); }
  { const [w, t] = await start(); t.A(120, at(6, 10)); w.fromCache = true; ok(/讀不到雲端/.test(await t.push()) && !w.log.length && t.dirty().length === 1, 'E7：只有快取 → 不推'); w.fromCache = false; const c = w.cloud; w.cloud = 'throw'; ok(/讀不到雲端/.test(await t.push()) && t.dirty().length === 1, 'E7：讀取失敗 → 不推');
    w.cloud = {}; ok(/突然變成空的.*請通知 Keani/.test(await t.push()), '雲端變空 → 不推'); w.exists = false; ok(/突然變成空的/.test(await t.push()), '文件不見 → 不推'); const r = tab(w); ok(/突然變成空的/.test(await r.push()) && !w.log.length, '重新整理後仍記得雲端有過資料');
    w.exists = true; w.cloud = [1]; ok(/格式不對/.test(await t.push()), '雲端格式不對 → 不推'); w.cloud = c; w.writable = false; ok(/寫入未確認/.test(await t.push()) && t.dirty().length === 1 && t.load()[M].對帳單.A === 120, '寫入沒生效 → 待推與本機不動'); }
  { const w = world({}), t = tab(w); w.exists = false; t.save(base()); eq([await t.push(), Object.keys(w.cloud).length, t.dirty()], ['', 2, []], '伺服器確認沒有文件、從沒見過資料 → 第一次推得上去'); }
  { const [w, t] = await start(); t.A(120, at(6, 10)); w.onWrite = () => { w.onWrite = null; t.A(140, at(7, 10)); }; eq([await t.push(), t.dirty().length, t.load()[M].對帳單.A, w.cloud[M].對帳單.A], ['', 1, 140, 120], '推送中又存 → 新存的還在、待推保留'); eq([await t.push(), w.cloud[M].對帳單.A, t.dirty()], ['', 140, []], '再推一次就上去'); }
  { const [w, t] = await start(); t.A(120, at(6, 10)); t.between = () => t.A(150, at(8, 10)); eq([await t.push(), t.dirty().length, t.load()[M].對帳單.A], ['', 1, 150], '推完、清待推之前又存 → 待推保留'); }
  { const [w, t] = await start(); t.A(120, at(6, 10)); t.between = () => { w.cloud['2026-12'] = mon('2026-12'); t.cloudIn(); }; await t.push(); eq([t.dirty(), !!t.load()['2026-12']], [[], true], '推完、清待推之前同事更新 → 清完補套用'); }
  { const [w, t] = await start(); t.A(120, at(6, 10)); w.onWrite = () => { t.cloudIn(); ok(t.dirty().length === 1, '推送中收到自己的快照 → 還不可以解除待推'); }; w.writable = true; await t.push(); eq(t.dirty(), [], '確認後才解除'); }
  { const w = world(base()), a = tab(w), b = tab(w); a.cloudIn(); b.cloudIn(); a.A(120, at(6, 10)); w.onWrite = () => { w.onWrite = null; b.edit(m => { m['2026-10'].segments = seg(9); m['2026-10'].匯出時間 = '2026/12/09 09 時'; }); };
    eq([await a.push(), a.dirty().length, JSON.parse(w.ls.get('ec_pchome_recon'))['2026-10'].segments[0].rows.length], ['', 1, 9], '別的分頁推送中存過 → 不蓋掉它、待推保留'); ok(a.foreign(), '這個分頁知道別的分頁存過'); eq([await tab(w).push(), w.cloud['2026-10'].segments[0].rows.length, w.cloud[M].對帳單.A], ['', 9, 120], '重新整理後再推 → 兩邊都在'); }
  { const w = world(base()), a = tab(w), b = tab(w); a.cloudIn(); w.cloud = Object.fromEntries(Object.entries(w.cloud).reverse()); b.cloudIn(); ok(!a.foreign() && !b.foreign(), '兩個分頁收下同一份（欄位順序不同）→ 不算別人存過'); }
  { const [w, t] = await start(); w.full = 'ec_pchome_recon'; ok(t.A(120, at(6, 10)) === false && t.alerts.length === 1 && /空間不足.*只暫時保留.*不要重新整理/.test(t.alerts[0]), 'E9：寫不進本機 → 警告'); eq([await t.push(), w.cloud[M].對帳單.A, t.dirty()], ['', 120, []], 'E9：當下仍推得上去'); }
  { const [w, t] = await start(); w.full = '*'; t.A(120, at(6, 10)); eq(t.dirty(), ['ec_pchome_recon'], 'E9：連待推登記都寫不進去 → 鈕仍會亮'); t.cloudIn(); eq(t.load()[M].對帳單.A, 120, 'E9：雲端快照不可以蓋掉'); eq([await t.push(), w.cloud[M].對帳單.A, t.dirty()], ['', 120, []], 'E9：仍推得上去、推完就清'); }
  // 舊 key 遷移
  { const P1 = '2026/10/26 ~ 2026/11/25', w = world({ [M]: mon(M, { 期間: P1 }) }), t = tab(w); w.ls.set('ec_pchome_recon', JSON.stringify({ [P1]: mon(undefined, { 期間: P1 }) })); eq([Object.keys(t.load()), t.dirty().length], [[M], 1], '舊 key 遷移 → 照舊標待推'); t.cloudIn(); eq([t.dirty(), w.log.length], [[], 0], '內容跟雲端一樣 → 收到雲端就解除，不寫'); const r = tab(w); r.load(); r.cloudIn(); eq(r.dirty(), [], '重新整理後不會再亮');
    const v = world({ [M]: mon(M, { 期間: P1 }) }), q = tab(v, { ro: true }); v.ls.set('ec_pchome_recon', JSON.stringify({ [P1]: mon(undefined, { 期間: P1 }) })); q.cloudIn(); eq(q.dirty().length, 1, '唯讀帳號不清待推'); }
  { const [w, t] = await start(); t.A(120, at(5, 10)); w.cloud[M].對帳單 = stmt({ A: 130, 更新時間: at(6, 10) }); t.cloudIn(); eq([t.dirty().length, t.load()[M].對帳單.A], [1, 120], '雲端較新、這台有沒推的修改 → 不可以自動解除'); }

  // ── ③ 接線 ──
  const sync = cut('async function syncToCloud(', '\n}\n'), prev = cut('async function pchomeOpenSyncPreview(', 'function pchomeSyncToggleAll('), conf = cut('function pchomeConfirmSync(', '\n}\n');
  ok(/if\(k==='ec_pchome_recon'&&!_pchReconPushedClean\(\)\) return;/.test(sync) && /if\(k==='ec_pchome_recon'\)\{ if\(_pchReconPushedClean\(\)\) _pchReconClearDirty\(\); return; \}/.test(sync), 'syncToCloud 兩處清待推都用內容核對');
  ok(/^async function pchomeOpenSyncPreview\(shop\)\{\n  if\(_roSyncBlocked/.test(prev) && /^function pchomeConfirmSync\(shop\)\{\n  if\(_roSyncBlocked/.test(conf), 'E8：唯讀帳號不開預覽、不推');
  ok(!/pchomeReconConflict/.test(SRC) && !/整包覆蓋|從雲端刪掉/.test((prev + conf).replace(/\/\/ .*/g, '')), '整份覆蓋的舊判斷與舊文字已拿掉'); ok(/Object\.assign\(window,\{[^}]*\bpchomeReconPick\b/.test(SRC), '選擇鈕的 handler 有掛到 window');
  ok((SRC.match(/__cloudPchomeRecon\.setField\(/g) || []).length === 2, '寫入點只有同步與一次性搬家工具');
  console.log((fail ? '✗ 失敗 ' + fail : '✓ 全部通過') + '（' + pass + ' 項）'); process.exit(fail ? 1 : 0);
})();
