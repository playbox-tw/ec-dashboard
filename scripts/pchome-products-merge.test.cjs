#!/usr/bin/env node
// #608 PChome 商品主檔逐欄三方合併的 node 測試（不寫檔、不連網路）。
//   node scripts/pchome-products-merge.test.cjs
//   PCHOME_BACKUP_DIR=<放 v3 備份的資料夾> node scripts/pchome-products-merge.test.cjs   ← 另外用真實資料跑四個情境（不印內容）
// ① 純函式 PCH-PROD-MERGE-PURE；② 存檔／收雲端／推送／清待推整條路徑，用假雲端與可以開兩個分頁的假 localStorage。
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.error('✗ ' + name + (extra ? '\n    ' + extra : '')); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, '實際 ' + JSON.stringify(a).slice(0, 400) + '\n    預期 ' + JSON.stringify(b).slice(0, 400));
const clone = v => JSON.parse(JSON.stringify(v));
const SRC = fs.readFileSync(path.join(ROOT, 'js/profit.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (a, b) => { const i = SRC.indexOf(a), j = SRC.indexOf(b, i); if (i < 0 || j < 0) throw new Error('找不到 ' + a); return SRC.slice(i, j); };
const fn = name => { const i = SRC.search(new RegExp('\\n(?:async )?function ' + name + '\\(')); if (i < 0) throw new Error('找不到 ' + name); const nl = SRC.indexOf('\n', i + 1), line = SRC.slice(i + 1, nl);
  return (line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length ? line : SRC.slice(i + 1, SRC.indexOf('\n}\n', i) + 2); };
const PURE = cut('/* ═══ PCH-PROD-MERGE-PURE-BEGIN', '/* ═══ PCH-PROD-MERGE-PURE-END');
const P = new Function(PURE + '\nreturn { pchProdPlan, pchProdCanon, pchProdPreviewText, pchProdIndex, PCH_PROD_LIST_FIELDS, PCH_PROD_SHIP_LIST_FIELDS };')();
const plan = P.pchProdPlan, by = r => Object.fromEntries(r.list.map(p => [p.料號, p]));
const it = (k, o) => Object.assign({ 料號: k, 商品名: '名' + k, cost: 10, 售價: 100, 可賣量: 5, lastSeenExport: '2026/11/01 10 時' }, o || {});
const base = () => ['A', 'B', 'C', 'D'].map(k => it(k));
const mod = f => { const x = base(); const r = f(x); return Array.isArray(r) ? r : x; };

// ── ① 三方合併 ──
{ const r = plan(base(), mod(x => { x[0].cost = 12; }), base());
  eq([r.conflicts.length, r.changes, r.kept], [0, [{ code: 'A', name: '名A', kind: 'edit', fields: [{ field: 'cost', from: 10, to: 12 }] }], 0], '只有我改 → 用我的');
  eq([by(r).A.cost, r.same], [12, false], '只有我改 → 合併結果'); }
{ const r = plan(base(), base(), mod(x => { x[1].cost = 9; })); eq([by(r).B.cost, r.same, r.changes.length], [9, true, 0], '只有雲端改 → 用雲端、不用寫'); }
{ const r = plan(base(), mod(x => { x[0].cost = 12; }), mod(x => { x[0].cost = 12; })); eq([r.conflicts.length, r.same], [0, true], '兩邊改成一樣 → 不算衝突'); }
{ const r = plan(base(), mod(x => { x[0].cost = 12; }), mod(x => { x[0].cost = 13; }));
  eq(r.conflicts.map(x => [x.code, x.field, x.mine, x.cloud]), [['A', 'cost', 12, 13]], '同一欄改成不同 → 衝突'); eq(by(r).A.cost, 12, '衝突：同意後用我的'); }
{ const r = plan(base(), mod(x => { x[0].cost = 12; }), mod(x => { x[0].售價 = 120; x[1].cost = 9; }));
  eq([r.conflicts.length, by(r).A.cost, by(r).A.售價, by(r).B.cost, r.kept], [0, 12, 120, 9, 2], '同商品不同欄位、不同商品 → 都保留'); }
{ const r = plan(base(), mod(x => { delete x[0].cost; }), base()); ok(!('cost' in by(r).A), '我拿掉欄位 → 拿掉'); }
{ const l = base().map(p => Object.fromEntries(Object.entries(p).reverse())); const r = plan(base(), l, base()); ok(r.same && !r.changes.length, '欄位順序不同不算修改'); }
{ const l = base(); l[0].規格 = null; const r = plan(base(), l, base()); ok(r.same, 'null 欄位＝沒有這欄'); }
// 新增、刪除、改料號
{ const r = plan(base(), mod(x => { x.push(it('N1')); }), mod(x => { x.push(it('N2')); })); eq([r.list.map(p => p.料號).join(), r.changes.map(x => x.kind)], ['A,B,C,D,N2,N1', ['add']], '兩邊各新增 → 都在，雲端順序在前'); }
{ const r = plan(base(), mod(x => x.slice(1)), base()); eq([r.list.length, r.dels, r.changes[0].kind], [3, ['A'], 'del'], '我刪、雲端沒動 → 刪'); }
{ const r = plan(base(), mod(x => x.slice(1)), mod(x => { x[0].cost = 9; })); eq([r.conflicts.map(x => [x.code, x.field, x.mine]), r.list.length], [[['A', '整個商品', '已刪除']], 3], '我刪、雲端改過 → 衝突'); }
{ const r = plan(base(), base(), mod(x => x.slice(1))); eq([r.list.length, r.same], [3, true], '雲端刪、我沒動 → 不加回去'); }
{ const r = plan(base(), mod(x => { x[0].cost = 12; }), mod(x => x.slice(1))); eq(r.conflicts.map(x => [x.code, x.cloud]), [['A', '已刪除']], '雲端刪、我改過 → 衝突'); }
{ const r = plan(base(), mod(x => { x[0].料號 = 'A2'; }), base()); eq([r.list.map(p => p.料號).join(), r.conflicts.length], ['B,C,D,A2', 0], '改料號＝刪舊＋新增'); }
// 上架清單互撞
const T2 = '2026/11/02 10 時', T3 = '2026/11/03 10 時';
{ const r = plan(base(), mod(x => { x[0].可賣量 = 3; x[0].lastSeenExport = T3; }), mod(x => { x[0].可賣量 = 4; x[0].lastSeenExport = T2; })); eq([r.conflicts.length, by(r).A.可賣量, by(r).A.lastSeenExport], [0, 3, T3], '兩份清單 → 用較新的（我的）'); }
{ const r = plan(base(), mod(x => { x[0].可賣量 = 3; x[0].lastSeenExport = T2; }), mod(x => { x[0].可賣量 = 4; x[0].lastSeenExport = T3; })); eq([r.conflicts.length, by(r).A.可賣量, by(r).A.lastSeenExport, r.same], [0, 4, T3, true], '兩份清單 → 用較新的（雲端）'); }
{ const r = plan(base(), mod(x => { x[0].lastSeenExport = T3; }), mod(x => { x[0].可賣量 = 4; x[0].lastSeenExport = T2; })); eq(by(r).A.可賣量, 5, '較新的清單寫的剛好跟基準一樣 → 仍用較新那份，不混用'); }
{ const r = plan(base(), mod(x => { x[0].售價 = 90; x[0].lastSeenExport = T3; }), mod(x => { x[0].售價 = 95; x[0].lastSeenExport = T2; })); eq(r.conflicts.map(x => x.field), ['售價'], '售價可以手動改 → 照一般規則算衝突'); }
{ const r = plan(base(), mod(x => { x.forEach(p => { p.可賣量 = 1; p.lastSeenExport = T3; }); }), mod(x => { x[0].cost = 9; })); eq([r.conflicts.length, by(r).A.cost, by(r).A.可賣量], [0, 9, 1], '我傳清單、同事改成本 → 都保留'); }
{ const r = plan(base(), mod(x => { x[0].可賣量 = 3; }), mod(x => { x[0].可賣量 = 4; })); eq(r.conflicts.length, 1, '清單欄位但沒有清單版本可比 → 當衝突，不猜'); }
// 寄倉內層
const Z = o => Object.assign({ 商品名: '寄', 規格: 's', 商品編號: ['Z1'], 供貨價: 50, 售價: 80, 毛利率PC: '10%', 可賣量: 9, 商品狀態: '上架' }, o || {});
const zb = () => [it('A', { 寄倉: Z() })], zm = (o, z) => [it('A', Object.assign({}, o, { 寄倉: Z(z) }))];
{ const r = plan(zb(), zm({}, { 售價: 85 }), zm({}, { 供貨價: 55 })); eq([r.conflicts.length, by(r).A.寄倉.售價, by(r).A.寄倉.供貨價], [0, 85, 55], '寄倉：不同欄位 → 都保留'); }
{ const r = plan(zb(), zm({}, { 售價: 85 }), zm({}, { 售價: 86 })); eq(r.conflicts.map(x => x.field), ['寄倉 售價'], '寄倉：售價同一欄 → 衝突'); }
{ const f = { 規格: 'x', 毛利率PC: '1%', 可賣量: 1, 商品狀態: '下架', 商品編號: ['Z2'] }, g = { 規格: 'y', 毛利率PC: '2%', 可賣量: 2, 商品狀態: '停售', 商品編號: ['Z3'] };
  const r = plan(zb(), zm({ lastSeenExport: T2 }, f), zm({ lastSeenExport: T3 }, g)), q = plan(zb(), zm({ lastSeenExport: T3 }, f), zm({ lastSeenExport: T2 }, g));
  eq([r.conflicts.length, by(r).A.寄倉, q.conflicts.length, by(q).A.寄倉], [0, Z(g), 0, Z(f)], '寄倉：五個清單欄位兩邊都傳過 → 用較新的清單'); }
{ const r = plan(zb(), [it('A', { lastSeenExport: T3 })], zm({ lastSeenExport: T2 }, { 可賣量: 1 })); eq([r.conflicts.length, '寄倉' in by(r).A], [0, false], '寄倉：較新的清單已經沒有寄倉 → 拿掉'); }
{ const r = plan(zb(), [it('A', { lastSeenExport: T3 })], zm({ lastSeenExport: T2 }, { 售價: 70 })); eq(r.conflicts.map(x => x.field), ['寄倉'], '寄倉：較新清單拿掉、另一邊改過價格 → 衝突'); }
// 擋下的情況
{ const d = x => { x.push(it('A')); }, b = x => { x.push(it(' ')); };
  const r = plan(base(), mod(d), base()), q = plan(base(), base(), mod(b));
  ok(/A：重複（第 1、5 筆）/.test(r.problem) && /這台 1 筆/.test(r.problem), '這台料號重複 → 停並列出', r.problem);
  ok(/第 5 筆：料號空白/.test(q.problem) && /雲端 1 筆/.test(q.problem), '雲端料號空白 → 停並列出', q.problem); }
{ const big = Array.from({ length: 60 }, (_, i) => it('K' + i)); const r = plan(big, big.slice(25), big), q = plan(big, big.slice(20), big);
  ok(/刪掉 25 個/.test(r.problem) && /K0、K1/.test(r.problem) && /K19，還有 5 個/.test(r.problem) && !/K20/.test(r.problem) && /請通知 Keani/.test(r.problem), '刪 25 個 → 停、寫筆數與 20 個料號', r.problem);
  ok(!q.problem && q.dels.length === 20, '刪 20 個 → 照常'); }
ok(plan(base(), [], base()).problem && plan(base(), base(), []).problem && plan(base(), base(), undefined).problem, '本機空、雲端空、雲端不是陣列 → 停');
// 沒有基準
{ const r = plan(null, mod(x => { x[0].cost = 12; x.push(it('MINE')); }), mod(x => { x[1].自訂 = 1; x.push(it('YOURS')); })), t = P.pchProdPreviewText(r);
  eq([r.noBase, r.onlyLocal, r.onlyCloud, r.diff, r.same], [true, ['MINE'], ['YOURS'], ['A', 'B'], false], '沒有基準 → 分三類');
  eq([by(r).A.cost, by(r).B.自訂, !!by(r).YOURS, !!by(r).MINE], [12, 1, true, true], '沒有基準 → 不同的用這台、雲端獨有的保留');
  ok(t.kind === 'nobase' && /這台獨有 1 個、雲端獨有 1 個、內容不同 2 個。勾選＝內容不同的用這台的，雲端獨有的會保留/.test(t.sub), '沒有基準 → 文字', t.sub); }
ok(plan(null, base(), base().reverse()).same, '沒有基準、內容一樣 → 視為一致');
ok(!plan(null, base().slice(1), base()).same, '沒有基準、雲端多一個 → 不可以默默當成一致');
{ const l = Array.from({ length: 25 }, (_, i) => it('K' + i, { cost: 1 })), c = l.map(p => Object.assign({}, p, { cost: 2 })); const t = P.pchProdPreviewText(plan(null, l, c)); eq([t.lines.length, t.more], [20, 5], '清單最多 20 個，其餘寫還有 N 個'); }

// ── ② 整條路徑（假雲端、可以開兩個分頁）──
const LZ = require(path.join(ROOT, 'js/vendor', fs.readdirSync(path.join(ROOT, 'js/vendor')).find(f => /^lz-string.*\.js$/.test(f))));
const GLUE = cut("var PCH_PROD_BASE_KEY=", '// 「放棄這台的修改，改用雲端版」'), APPLY = cut('window.__pchomeApplyCloudProducts=function', '// app/pchome_recon 訂閱');
const CLEAN = SRC.split('\n').filter(l => /k==='ec_pchome_products'&&!_pchProdPushClean/.test(l));
ok(CLEAN.length === 2, 'syncToCloud 清 pending 與 dirty 兩處都看推送結果');
const world = list => { const w = { ls: new Map(), cloud: clone(list), log: [], fromCache: false, writable: true, full: false, onRead: null, reads: 0 };
  w.api = { getDoc: async () => { w.reads++; if (w.onRead) w.onRead(w.reads); const d = clone(w.cloud); return { exists: () => true, data: () => ({ list: d }), metadata: { fromCache: w.fromCache } }; }, setField: async (k, v) => { w.log.push([k, clone(v)]); if (w.writable) w.cloud = clone(v); } };
  return w; };
const tab = w => { const ls = { getItem: k => w.ls.has(k) ? w.ls.get(k) : null, setItem: (k, v) => { if (w.full && k === 'ec_pchome_products') throw new Error('Quota'); w.ls.set(k, String(v)); }, removeItem: k => w.ls.delete(k) };
  const window = { LZString: LZ, __cloudPchomeProducts: w.api }, pending = new Set(), toasts = [], Store = { _profitMem: {}, _mem: {} };
  const names = ['_lz1Unwrap', '_lz1Encode', 'momoFsSanitizeDeep', 'momoFsSafeKey', 'pchomeOrdersCanon', 'pchomeProductsKey', 'pchomeLoadProducts', 'pchomeSaveProducts', 'pchomeDirtyKey', 'pchomeDirtyGet', 'pchomeDirtyAdd', 'pchomeDirtyDel'];
  const T = new Function('window', 'localStorage', 'Store', '_pendingSyncKeys', '_markPending', 'showToast', 'pchomeApplyCloudRerender', 'console', names.map(fn).join('\n') + '\n' + PURE + '\n' + GLUE + '\n' + APPLY
    + '\nreturn { load:pchomeLoadProducts, save:pchomeSaveProducts, dirty:pchomeDirtyGet, dirtyDel:pchomeDirtyDel, sync:pchomeSyncProducts, base:_pchProdBaseList, settle:_pchProdSettle, foreign:_pchProdForeign, approve:s=>{_pchProdApproved=s;}, clean:()=>_pchProdPushClean };')(
    window, ls, Store, pending, k => pending.add(k), (m, t) => toasts.push(m), () => {}, { log() {}, warn() {}, error() {} });
  T.pending = pending; T.toasts = toasts; T.Store = Store; T.cloudIn = () => window.__pchomeApplyCloudProducts({ list: clone(w.cloud) }); T.applyRaw = window.__pchomeApplyCloudProducts;
  T.edit = f => { const p = T.load(); f(p); T.save(p); };
  T.push = async ap => { T.approve(ap || null); let err = ''; try { await T.sync(); } catch (e) { err = e.message; } if (!err && T.clean()) { T.dirtyDel('ec_pchome_products'); pending.delete('ec_pchome_products'); } return err; };
  return T; };
const find = (l, k) => l.find(p => p.料號 === k);
(async () => {
  { const w = world(base()), t = tab(w), raw = clone(w.cloud); t.applyRaw({ list: raw }); const before = JSON.stringify(t.base());
    find(t.load(), 'A').cost = 12;   // 直接改記憶體裡的商品（不經存檔）
    ok(find(raw, 'A').cost === 12, '前提：記憶體跟雲端資料是同一個物件'); ok(JSON.stringify(t.base()) === before, '基準是獨立複本，不跟著變');
    eq(plan(t.base(), t.load(), w.cloud).changes.map(x => x.code), ['A'], '直接改記憶體 → 合併判得出是我改的');
    ok(w.ls.get('ec_pchome_products_base').startsWith('LZ1:'), '基準存 LZ1'); }
  { const w = world(base()), t = tab(w); t.cloudIn(); t.edit(p => { find(p, 'A').cost = 12; }); eq(t.dirty(), ['ec_pchome_products'], '改完有待推');
    w.cloud[1].cost = 9; w.cloud.push(it('Y')); t.cloudIn(); eq(find(t.base(), 'B').cost, 10, '有待推時基準不前進');
    eq(await t.push(), '', '推送成功'); eq([find(w.cloud, 'A').cost, find(w.cloud, 'B').cost, !!find(w.cloud, 'Y')], [12, 9, true], '兩邊的修改都在雲端');
    eq([find(t.load(), 'B').cost, !!find(t.load(), 'Y'), t.dirty(), t.pending.size, find(t.base(), 'Y') ? 1 : 0], [9, true, [], 0, 1], '寫回本機、基準更新、待推清掉');
    t.edit(p => { find(p, 'C').cost = 7; }); const p2 = plan(t.base(), t.load(), w.cloud); eq([p2.dels, p2.changes.map(x => x.code)], [[], ['C']], '第二次同步不會把同事新增的當成刪除'); eq(await t.push(), '', '第二次推送成功'); eq(w.cloud.length, 5, '商品沒有少');
    const t2 = tab(w); eq([t2.load().length, !!t2.base()], [5, true], '重新整理後本機與基準都在'); }
  { const w = world(base()), t = tab(w); t.cloudIn(); t.edit(p => { find(p, 'A').cost = 12; }); w.cloud[0].cost = 13; const c = plan(t.base(), t.load(), w.cloud);
    ok(/還沒有確認過/.test(await t.push()) && !w.log.length && t.dirty().length === 1, '沒同意的衝突 → 不寫、待推留著');
    eq([await t.push(new Set(c.conflicts.map(x => x.sig))), find(w.cloud, 'A').cost], ['', 12], '同意後用我的'); }
  { const w = world(base()), t = tab(w); t.cloudIn(); t.edit(p => { find(p, 'A').cost = 12; }); w.onRead = n => { if (n === 2) w.cloud[1].cost = 9; }; eq([await t.push(), find(w.cloud, 'B').cost, find(w.cloud, 'A').cost], ['', 9, 12], '寫入前雲端變了 → 重算後兩邊都在'); }
  { const w = world(base()), t = tab(w); t.cloudIn(); t.edit(p => { find(p, 'A').cost = 12; }); w.onRead = n => { w.cloud[1].cost = 100 + n; }; ok(/正在更新/.test(await t.push()) && !w.log.length, '一直變 → 停，不寫'); }
  { const w = world(base()), t = tab(w); t.cloudIn(); t.edit(p => { find(p, 'A').cost = 12; }); w.fromCache = true; ok(/讀不到雲端/.test(await t.push()) && !w.log.length && t.dirty().length === 1, '只拿到快取 → 停');
    w.fromCache = false; w.writable = false; ok(/寫入未確認/.test(await t.push()) && t.dirty().length === 1 && find(t.base(), 'A').cost === 10, '寫入沒生效 → 失敗、待推與基準不動'); }
  { const w = world(base()), t = tab(w); t.cloudIn(); t.edit(p => { find(p, 'A').cost = 12; }); w.onRead = n => { if (n === 3) t.edit(p => { find(p, 'B').cost = 8; }); };
    eq([await t.push(), t.dirty().length, find(t.load(), 'B').cost], ['', 1, 8], '推送途中又改 → 待推留著、新修改還在'); w.onRead = null; eq([await t.push(), find(w.cloud, 'B').cost, t.dirty().length], ['', 8, 0], '再推一次就上去'); }
  { const w = world(base()), a = tab(w), b = tab(w); a.cloudIn(); b.cloudIn(); a.edit(p => { find(p, 'A').cost = 12; }); eq(await a.push(), '', '分頁 A 推送');
    b.edit(p => { find(p, 'B').cost = 9; }); eq([await b.push(), find(w.cloud, 'A').cost, find(w.cloud, 'B').cost], ['', 12, 9], '舊分頁 B 用自己的基準 → 不會把 A 的修改改回去'); }
  { const w = world(base()), a = tab(w), b = tab(w); a.cloudIn(); b.cloudIn(); a.edit(p => { find(p, 'A').cost = 12; }); b.edit(p => { find(p, 'B').cost = 9; });
    eq([await a.push(), a.dirty().length, JSON.parse(w.ls.get('ec_pchome_products'))[1].cost], ['', 1, 9], 'A 推完：B 還沒推的修改與待推都留著'); ok(a.foreign() && a.settle(clone(w.cloud)) === false && a.dirty().length === 1, 'A 不可以替 B 清待推');
    const c = tab(w); eq([await c.push(), find(w.cloud, 'A').cost, find(w.cloud, 'B').cost], ['', 12, 9], '重新整理後再推，兩邊都在'); }
  { const w = world(base()), t = tab(w); t.cloudIn(); w.full = true; t.edit(p => { find(p, 'A').cost = 12; }); ok(t.toasts.length === 1 && find(t.load(), 'A').cost === 12, '本機寫不進去 → 提示、這個分頁仍是新值'); w.full = false; eq([await t.push(), find(w.cloud, 'A').cost], ['', 12], '仍然推得上去'); }
  { const w = world(base()), t = tab(w); w.ls.set('ec_pchome_products', JSON.stringify(mod(x => { x[0].cost = 12; }))); w.ls.set('ec_pchome_dirty', '["ec_pchome_products"]'); t.cloudIn(); ok(t.base() === null, '部署前留下的待推 → 沒有基準'); ok(!!(await t.push()) && !w.log.length, '沒有基準、沒確認 → 不推');
    w.ls.set('ec_pchome_products_base', 'LZ1:5:壞掉'); ok(tab(w).base() === null, '基準壞掉 → 當作沒有'); }

  // ── ③ 真實備份四個情境 ──
  const dir = process.env.PCHOME_BACKUP_DIR;
  if (!dir) console.log('（沒有設 PCHOME_BACKUP_DIR，真實資料那一段跳過）');
  else {
    const dec = v => { const k = Object.keys(v)[0], x = v[k]; return k === 'arrayValue' ? (x.values || []).map(dec) : k === 'mapValue' ? Object.fromEntries(Object.entries(x.fields || {}).map(([a, b]) => [a, dec(b)])) : k === 'integerValue' || k === 'doubleValue' ? Number(x) : k === 'nullValue' ? null : x; };
    const vers = []; let last = '';
    for (const f of fs.readdirSync(dir).filter(f => /\.json$/.test(f)).sort()) { let s = fs.readFileSync(path.join(dir, f), 'utf8'); const i = s.indexOf('/documents/app/pchome_products"'); if (i < 0) continue;
      let a = s.lastIndexOf('{', i), d = 0, q = false, j = a; for (; j < s.length; j++) { const c = s[j]; if (q) { if (c === '\\') j++; else if (c === '"') q = false; } else if (c === '"') q = true; else if (c === '{') d++; else if (c === '}' && --d === 0) break; }
      const l = dec(JSON.parse(s.slice(a, j + 1)).fields.list), k = P.pchProdCanon(l); if (k !== last) { vers.push(l); last = k; } }
    ok(vers.length >= 5, '真實版本數 ' + vers.length);
    const M = l => new Map(l.map(p => [p.料號, p])), C = P.pchProdCanon, FC = p => p === undefined ? {} : p;
    // 把某一次真實改動（v[i]→v[i+1]）套到共同起點上，當成「同事」；另一次當成「我」
    const applyDelta = (b, from, to) => { const m = M(clone(b)), F = M(from), T = M(to); T.forEach((p, k) => { const f = F.get(k); if (!f) { if (!m.has(k)) m.set(k, clone(p)); return; } const o = m.get(k); if (!o) return; new Set([...Object.keys(p), ...Object.keys(f)]).forEach(x => { if (C(p[x]) !== C(f[x])) { if (p[x] === undefined) delete o[x]; else o[x] = clone(p[x]); } }); }); return [...m.values()]; };
    // 兩邊都傳過清單：只由清單更新的欄位（含寄倉內層）整組跟較新的那份相同，才算「依規則」；寄倉裡可以手動改的三格仍要照一般規則檢查
    const LISTF = P.PCH_PROD_LIST_FIELDS, SHIPF = P.PCH_PROD_SHIP_LIST_FIELDS;
    const byNewer = (x, y, m, z, f) => { const a = m.lastSeenExport, b = y.lastSeenExport, o = x.lastSeenExport; if (!a || !b || a === b || a === o || b === o) return false; const w = a > b ? m : y;
      if (LISTF.includes(f)) return C(z[f]) === C(w[f]) && C(m[f]) !== C(y[f]);
      if (f !== '寄倉' || C(m[f]) === C(y[f])) return false; if (!w.寄倉) return !z.寄倉; if (!m.寄倉 || !y.寄倉) return C(z.寄倉) === C(w.寄倉);
      return SHIPF.every(k => C(z.寄倉[k]) === C(w.寄倉[k])) && ['商品名', '供貨價', '售價'].every(k => { const bv = (x.寄倉 || {})[k], mv = m.寄倉[k], yv = y.寄倉[k], zv = z.寄倉[k]; return C(mv) === C(bv) ? C(zv) === C(yv) : C(yv) === C(bv) ? C(zv) === C(mv) : C(mv) === C(yv) && C(zv) === C(mv); }); };
    const n = vers.length, pairs = []; for (let i = 0; i + 2 < n; i++) pairs.push([i, 0], [i, 1]); for (let i = 0; i + 3 < n; i++) pairs.push([i, 0, 1], [i, 1, 1]);   // 第三個值 1＝中間隔一版
    let lost = 0, mineLost = 0, byList = 0, conf = 0, theirs = 0, over = 0;
    pairs.forEach(([i, sw, gap = 0]) => { const b = vers[i], d1 = applyDelta(b, vers[i], vers[i + 1]), d2 = applyDelta(b, vers[i + 1 + gap], vers[i + 2 + gap]), mine = sw ? d2 : d1, cloud = sw ? d1 : d2, t0 = Date.now(), r = plan(b, mine, cloud), ms = Date.now() - t0;
      const B = M(b), L = M(mine), Y = M(cloud), R = M(r.list); let bl = 0, l2 = 0, m2 = 0, th = 0, ov = 0; const cs = new Set(r.conflicts.map(x => x.code + '|' + x.field.split(' ')[0]));
      new Set([...B.keys(), ...L.keys(), ...Y.keys()]).forEach(k => { const x = FC(B.get(k)), y = FC(Y.get(k)), m = FC(L.get(k)), z = FC(R.get(k)); let t = 0, o = 0;
        new Set([...Object.keys(x), ...Object.keys(y), ...Object.keys(m)]).forEach(f => { if (cs.has(k + '|' + f)) return; if (byNewer(x, y, m, z, f)) { bl++; return; } const yc = C(y[f]) !== C(x[f]), mc = C(m[f]) !== C(x[f]); if (yc) { t = 1; if (C(z[f]) !== C(y[f]) && !mc) l2++; if (C(m[f]) !== C(y[f])) o = 1; } if (mc && !yc && C(z[f]) !== C(m[f])) m2++; }); th += t; ov += o; });
      byList += bl; lost += l2; mineLost += m2; conf += r.conflicts.length; theirs += th; over += ov;
      console.log('  真實資料 ' + (i + 1) + (gap ? '隔' : '') + (sw ? '反' : '') + '：我動 ' + r.changes.length + ' 個、同事動 ' + th + ' 個；整份覆蓋會蓋掉同事 ' + ov + ' 個，合併少掉同事 ' + l2 + ' 格、少掉我 ' + m2 + ' 格' + (bl ? '、依較新清單決定 ' + bl + ' 格' : '') + '、衝突 ' + r.conflicts.length + (r.problem ? '、' + r.problem.slice(0, 40) : '') + '（' + ms + ' ms）'); ok(!r.problem, '真實資料 ' + (i + 1) + ' 沒被擋'); });
    eq([lost, mineLost], [0, 0], '真實資料：同事與我的修改一格都沒少（兩邊都傳過清單的清單欄位另計）');
    const now = vers[n - 1], ix = P.pchProdIndex(now); eq(ix.bad.length, 0, '最新備份沒有空白或重複的料號（' + now.length + ' 筆）');
  }
  console.log((fail ? '✗ 失敗 ' + fail : '✓ 全部通過') + '（' + pass + ' 項）'); process.exit(fail ? 1 : 0);
})();
