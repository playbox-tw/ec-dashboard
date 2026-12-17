#!/usr/bin/env node
// 蝦皮淨利表「📥 匯入調整建議」（2026-12-17）的 node 測試（只讀，不寫檔、不連網路）。
//
//   node scripts/adj-import.test.cjs
//
// ① 純函式（ADJ-IMPORT-PURE）：解析、四種跳過、檔名提醒。
// ② 手打（submitProfitNote → saveNotes 單一品號）跟改版前 38e4d26 完全一樣：每一次 localStorage 讀寫的順序與內容、
//    記憶體、待同步集合、呼叫過的函式逐項比對。
// ③ 匯入一批＝同樣內容一筆一筆手打的最後結果（資料與三份待同步登記）。
// ④ 本機空間不足：整批不寫、三份待同步登記都不動；存到一半失敗：整批還原。
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), BASE = '38e4d26';
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.error('✗ ' + n + (x ? '\n    ' + x : '')); } };
const eq = (a, b, n) => { const x = JSON.stringify(a), y = JSON.stringify(b); ok(x === y, n, '實際 ' + String(x).slice(0, 400) + '\n    預期 ' + String(y).slice(0, 400)); };
const lf = s => s.replace(/\r\n/g, '\n');
const cur = lf(fs.readFileSync(path.join(ROOT, 'js/profit.js'), 'utf8'));
const old = lf(execFileSync('git', ['show', BASE + ':js/profit.js'], { cwd: ROOT, maxBuffer: 1 << 28 }).toString('utf8'));

// ── ① 純函式 ──
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b); if (i < 0 || j < i) throw new Error('找不到 ' + a); return s.slice(i, j); };
const PURE = cut(cur, '// ADJ-IMPORT-PURE-BEGIN', '// ADJ-IMPORT-PURE-END');
const P = new Function(PURE + '\nreturn { adjImpParse, adjImpPlan, adjImpNameWarn };')();
const H = ['編號', '名稱', '廣告調整', '商品調整', '建議'];
const r1 = P.adjImpParse([H, ['A1', 'x', ' ROI1 ', '改\n標題', '不可以讀這欄'], [' A2 ', '', '（已處理）', ''], ['', '', '', ''], ['', '', '有字', ''], [123, '', '', 5]]);
eq(r1.items, [{ code: 'A1', ads: 'ROI1', growth: '改 標題' }, { code: 'A2', ads: '（已處理）', growth: '' }, { code: '123', ads: '', growth: '5' }], '解析：只取三欄、去空白、換行變空白、數字轉字串');
eq(r1.noCode, [5], '沒有編號但有文字的列：記 Excel 列號；全空白列不算');
ok(P.adjImpParse([['說明'], H, ['A1', '', 'x', '']]).ok, '標題列不在第一列也找得到');
ok(!P.adjImpParse([['編號', '廣告調整'], ['A1', 'x']]).ok, '缺欄 → 擋');
ok(/A1/.test(P.adjImpParse([H, ['A1', '', 'x', ''], ['A1', '', 'y', '']]).problem), '編號重複 → 擋、列出編號');
ok(!P.adjImpParse([H]).ok && !P.adjImpParse(null).ok, '沒資料 → 擋');
const pl = P.adjImpPlan([{ code: 'A', ads: 'a', growth: 'g' }, { code: 'B', ads: 'a', growth: 'g' }, { code: 'C', ads: '（已處理）', growth: '' }, { code: 'D', ads: '', growth: 'g' }, { code: 'Z', ads: 'a', growth: 'g' }],
  { code: c => c !== 'Z', ads: c => c === 'A' || c === 'C', growth: c => c === 'B' });
eq(pl, { ads: { imp: [{ code: 'B', text: 'a' }], had: ['A'], done: ['C'], blank: ['D'] }, growth: { imp: [{ code: 'A', text: 'g' }, { code: 'D', text: 'g' }], had: ['B'], done: [], blank: ['C'] }, miss: ['Z'] }, '計畫：兩欄各自判斷；（已處理）優先於已打過；對不到不計入兩欄');
const SH = ['好麻吉', '玩樂', '森之旅', '維克'], F = '好麻吉_12月上半_調整建議_v2.xlsx';
eq(P.adjImpNameWarn(F, '好麻吉', '2026/12', 'first', SH), '', '檔名相符 → 不提醒');
ok(P.adjImpNameWarn(F, '玩樂', '2026/12', 'first', SH) && P.adjImpNameWarn(F, '好麻吉', '2026/11', 'first', SH) && P.adjImpNameWarn(F, '好麻吉', '2026/12', 'second', SH), '通路／月份／半月不同 → 提醒');
eq(P.adjImpNameWarn('建議.xlsx', '玩樂', '2026/12', 'first', SH), '', '檔名沒寫 → 不提醒');

// ── 沙盒：從原始碼抽出真正的函式來跑 ──
function fn(src, name) {
  const i = src.indexOf('\nfunction ' + name + '('); if (i < 0) return '';
  const nl = src.indexOf('\n', i + 1), line = src.slice(i + 1, nl);
  if (/\}\s*(\/\/.*)?$/.test(line)) return line + '\n';
  return src.slice(i + 1, src.indexOf('\n}', i) + 2) + '\n';
}
const FNS = ['_notesDirtyAdd', '_notesIsDirty', '_notesItemsDirtyGet', '_notesItemsDirtyAdd', 'readNotesForPush', '_growthPeriodOf', '_inGrowthPeriod', 'getNotes', 'saveNotes', '_adjToday', '_adjNewEntry', 'submitProfitNote', '_halfLabel', '_momoStableStr'];
function box(src, opt) {
  opt = opt || {};
  const m = new Map(Object.entries(opt.ls || {})), log = [], calls = [];
  let sets = 0;
  const used = () => { let n = 0; m.forEach((v, k) => n += k.length + v.length); return n; };
  const c = {
    console: { log() { }, warn() { }, error() { } }, JSON, Date: opt.Date || Date, Object, Array, Set, Map, Math, String, Error,
    localStorage: {
      getItem: k => { log.push(['get', k]); return m.has(k) ? m.get(k) : null; },
      setItem: (k, v) => {
        v = String(v); sets++;
        const next = used() - (m.has(k) ? k.length + m.get(k).length : 0) + k.length + v.length;
        if ((c.__limit && next > c.__limit) || (c.__failKey && k === c.__failKey)) { log.push(['FULL', k]); const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
        log.push(['set', k, v]); m.set(k, v);
      },
      removeItem: k => { log.push(['del', k]); m.delete(k); },
    },
    __limit: 0, __failKey: '',
    Store: { _profitMem: JSON.parse(JSON.stringify(opt.mem || {})), _mem: {} },
    state: { 好麻吉: { curMonth: '2026/12', curHalf: 'first', _built: opt.built || [] } },
    _pendingSyncKeys: new Set(), _pnm: null, _NOTES_DIRTY_LS: 'ec_notes_dirty', _NOTES_ITEMS_DIRTY_LS: 'ec_notes_items_dirty',
    TEST_SHOP_ID: '測試通路', _US_SHOPS: SH, _NOTES_BLOCK_LOADING: '載入中',
    App: { currentUser: opt.user === undefined ? { username: 'Kelly', name: 'Kelly' } : opt.user },
    document: { getElementById: id => id === 'pnm-inp' ? { value: c.__typed } : id === 'adjimp-sure' && c.__sure !== null ? { checked: c.__sure } : null }, __typed: '', __sure: null,
    escapeHtmlLike: s => String(s),
  };
  ['_dirtyFailAdd', '_notifyNotesSaveFail', '_showSyncBtn', 'closeProfitNoteModal', 'applyFilters', 'showToast'].forEach(n => { c[n] = (...a) => { calls.push([n, a.map(x => x instanceof Error ? x.name : x)]); }; });
  c._notesWriteBlockReason = () => null; c._roSyncBlocked = () => !!opt.ro;
  c.window = c; vm.createContext(c);
  vm.runInContext(FNS.map(n => fn(src, n)).join('\n'), c);
  return { c, m, log, calls, type: (key, code, text) => { c.__typed = text; c._pnm = { shopKey: key, code }; vm.runInContext('_pnm=window._pnm;submitProfitNote()', c); } };
}
const ADS = '好麻吉|2026/12|first', GR = '好麻吉_growth';
const MEM = {
  ['ec_notes|' + ADS]: { A: { adjustments: [{ date: '2026/12/16', text: '舊', by: 'Kelly' }] }, S: '舊版字串' },
  ['ec_notes|' + GR]: { A: { adjustments: [{ date: '2026/12/01', text: '11下', period: '2026/11|second' }] }, B: { adjustments: [{ date: '2026/12/16', text: '本期', period: '2026/12|first' }] } },
};

// ── ② 手打：改前 vs 改後 ──
ok(/push\(_entry\)/.test(fn(old, 'submitProfitNote')) && /_adjNewEntry/.test(fn(cur, 'submitProfitNote')), '抽得到兩版 submitProfitNote');
const typed = [[ADS, 'A', ' ROI 3 '], [ADS, 'N', '新品號'], [ADS, 'S', '接在字串後'], [GR, 'A', '改標題 "引號"'], [GR, 'N', '<b>&'], [ADS, 'A', '同一格第二筆'], [ADS, 'A', '   ']];
const cases = [['一般', {}], ['沒登入', { user: null }], ['帳號只有空白', { user: { username: '  ' } }], ['待同步登記損毀', { ls: { ec_notes_dirty: '{壞', ec_notes_items_dirty: '[]' } }], ['已有登記', { ls: { ec_notes_dirty: '["x"]', ec_notes_items_dirty: '{"x":["1"]}' } }], ['主資料寫不進去', { failKey: 'ec_notes|' + ADS }], ['全部寫不進去', { limit: 1 }]];
for (const [n, o] of cases) {
  const run = src => { const b = box(src, Object.assign({ mem: MEM }, o)); b.c.__failKey = o.failKey || ''; b.c.__limit = o.limit || 0; typed.forEach(t => b.type(...t)); return { log: b.log, calls: b.calls, mem: b.c.Store._profitMem, pend: [...b.c._pendingSyncKeys], ls: [...b.m] }; };
  const a = run(old), z = run(cur);
  ok(a.log.length > 6, n + '：有跑到');
  ['log', 'calls', 'mem', 'pend', 'ls'].forEach(k => eq(z[k], a[k], '手打跟改版前一樣（' + n + '）：' + k));
}
{ // saveNotes 直接呼叫：字串、數字、沒傳、null
  for (const code of ['A', 7, undefined, null]) {
    const run = src => { const b = box(src, { mem: MEM }); b.c.saveNotes(ADS, { A: { adjustments: [] } }, code); return [b.log, b.calls, [...b.m]]; };
    eq(run(cur), run(old), 'saveNotes 單一品號跟改版前一樣：code=' + String(code));
  }
}

// ── ③ 匯入 ＝ 逐筆手打 ──
const IMPORT = cut(cur, '// ADJ-IMPORT-PURE-BEGIN', '// ══════ 「🎯 零動銷」彈窗（蝦皮四家；塊 A');
const items = [{ code: 'A', ads: 'x', growth: 'ga' }, { code: 'B', ads: 'ab', growth: 'x' }, { code: 'N', ads: 'an', growth: 'gn' }, { code: 'D', ads: '（已處理）', growth: '' }, { code: 'R', ads: 'r', growth: '' }, { code: 'Z', ads: 'z', growth: 'z' }];
const built = [{ code: 'A' }, { code: 'B' }, { code: 'N' }, { code: 'D' }, { code: 'S' }, { code: 'R', note: '報表舊 note' }];
function imp(opt) {
  const b = box(cur, Object.assign({ mem: MEM, built }, opt)); vm.runInContext(IMPORT + '\nvar __r=[];_adjImpRender=m=>{__r.push(m||{});};', b.c);
  b.go = () => { b.c.__items = items; vm.runInContext("_adjImp.shop='好麻吉';_adjImp.items=window.__items;_adjImpPreview();", b.c); };
  b.confirm = () => vm.runInContext('confirmAdjImport()', b.c);
  b.render = () => vm.runInContext('JSON.parse(JSON.stringify(__r))', b.c);
  return b;
}
const regs = b => ({ dirty: b.m.get('ec_notes_dirty'), items: b.m.get('ec_notes_items_dirty'), pend: [...b.c._pendingSyncKeys], ads: b.m.get('ec_notes|' + ADS), gr: b.m.get('ec_notes|' + GR), mem: b.c.Store._profitMem });
{
  const b = imp(); b.go(); b.confirm();
  const t = box(cur, { mem: MEM }); t.type(ADS, 'B', 'ab'); t.type(ADS, 'N', 'an'); t.type(GR, 'A', 'ga'); t.type(GR, 'N', 'gn');
  eq(regs(b), regs(t), '匯入一批＝同內容逐筆手打：資料、三份待同步登記、記憶體');
  ok(/廣告調整 2 筆、商品調整 2 筆/.test(b.render().pop().done), '完成訊息筆數');
  eq(b.log.filter(x => x[0] === 'set' && x[1].startsWith('ec_notes|')).length, 2, '每欄只存一次');
  ok(!b.m.has('__adjimp_probe'), '試寫用的 key 有刪掉');
  const before = JSON.stringify(regs(b)); b.go(); b.confirm();
  const p = vm.runInContext('_adjImp.plan', b.c);
  eq([p.ads.imp.length, p.growth.imp.length], [0, 0], '再匯一次：全部跳過'); eq(JSON.stringify(regs(b)), before, '再匯一次：資料不變');
}
{ const b = imp(); b.go(); b.c.Store._profitMem['ec_notes|' + ADS].N = { adjustments: [{ date: '2026/12/17', text: '同事剛打' }] }; b.confirm();
  ok(!b.m.size && /重新算過/.test(b.render().pop().warn) && vm.runInContext('_adjImp.plan.ads.imp.length', b.c) === 1, '預覽後資料有變：不寫、重算預覽'); b.confirm(); ok(b.m.size > 0, '重看預覽後再按才寫'); }
{ const b = imp(); b.go(); b.c.state['好麻吉'].curHalf = 'second'; b.confirm(); ok(!b.m.size, '預覽後切了期別：不寫'); }
{ // 檔名跟畫面不同：要勾才能匯；一致或沒寫：不用勾
  const run = (file, sure) => { const b = imp(); b.c.__file = file; vm.runInContext('_adjImp.file=window.__file', b.c); b.go(); b.c.__sure = sure; b.confirm(); return { wrote: b.m.size > 0, toast: b.calls.filter(x => x[0] === 'showToast').length }; };
  eq(run(F, null), { wrote: true, toast: 0 }, '檔名一致：不擋、不用勾');
  eq(run('建議.xlsx', null), { wrote: true, toast: 0 }, '檔名沒寫通路／期別：不擋');
  for (const f of ['玩樂_12月上半.xlsx', '好麻吉_11月上半.xlsx', '好麻吉_12月下半.xlsx']) {
    eq(run(f, false), { wrote: false, toast: 1 }, '檔名不一致、沒勾：toast、不寫 ' + f);
    eq(run(f, null), { wrote: false, toast: 1 }, '檔名不一致、沒有勾選框也不寫 ' + f);
    eq(run(f, true), { wrote: true, toast: 0 }, '檔名不一致、有勾：可以匯 ' + f);
  }
  ok(/id="adjimp-sure">我確定要匯到『/.test(cur), '預覽有勾選框');
}
{ const b = imp({ ro: true }); b.go(); b.confirm(); ok(!b.m.size, '唯讀：不寫'); }
{ const b = imp({ ls: { ec_notes_dirty: JSON.stringify(['ec_notes|' + ADS]), ec_notes_items_dirty: JSON.stringify({ ['ec_notes|' + ADS]: ['Q'] }), ['ec_notes|' + ADS]: '{"Q":{"adjustments":[{"date":"2026/12/17","text":"還沒同步"}]}}' } }), x = [...b.m].join(); b.go(); b.confirm();
  eq([...b.m].join(), x, '本機有重整前沒同步的調整、畫面沒有：擋下'); ok(/先按/.test(b.render()[0].err), '有說明要先同步'); }

// ── ④ 空間不足 ──
{
  const b = imp({ ls: { fill: 'x'.repeat(50000), ec_notes_dirty: '["keep"]' } }); b.c.__limit = 50100;
  const x = JSON.stringify([...b.m]), mem = JSON.stringify(b.c.Store._profitMem); b.go(); b.confirm();
  eq(JSON.stringify([...b.m]), x, '空間不足：localStorage 一個字都沒變'); eq(JSON.stringify(b.c.Store._profitMem), mem, '空間不足：記憶體沒變');
  eq(b.c._pendingSyncKeys.size, 0, '空間不足：沒有列入待同步'); ok(b.render().pop().space, '空間不足：有顯示說明');
  b.c.__limit = 0; b.confirm(); ok(b.m.has('ec_notes|' + ADS), '釋出空間後再按就能匯入');
}
{
  const b = imp({ ls: { ec_notes_dirty: '["keep"]' } }); const x = JSON.stringify([...b.m]), mem = JSON.stringify(b.c.Store._profitMem);
  b.c.__failKey = 'ec_notes|' + GR; b.go(); b.confirm();   // 試寫過了，第二把卻寫不進去
  eq(JSON.stringify([...b.m].sort()), JSON.stringify([...JSON.parse(x)].sort()), '存到一半失敗：localStorage 整批還原'); eq(JSON.stringify(b.c.Store._profitMem), mem, '存到一半失敗：記憶體還原'); eq(b.c._pendingSyncKeys.size, 0, '存到一半失敗：待同步還原');
}

// ── 接線 ──
['openAdjImport', 'closeAdjImport', 'onAdjImportFile', 'confirmAdjImport', 'adjImpFreeSpace'].forEach(n => ok(new RegExp('\\n  openAdjImport,[^\\n]*\\b' + n + '\\b|\\n  ' + n + ',').test(cur), n + ' 有掛到 window'));
ok(!/style=/.test(cut(cur, '// ADJ-IMPORT-PURE-BEGIN', 'function _adjImpSnapshot')), '沒有 inline style');
ok(!/__cloud|setField|writePaths|syncToCloud\(/.test(IMPORT), '匯入區塊沒有任何雲端寫入');
console.log((fail ? '❌' : '✅') + ' adj-import：' + pass + ' 過、' + fail + ' 失敗'); process.exit(fail ? 1 : 0);
