#!/usr/bin/env node
// 洞察表「匯入調整」（2026-12-30）的 node 測試（只讀，不寫檔、不連網路）。
//
//   node scripts/insight-note-import.test.cjs
//
// ① 解析、分類、opId、檔名提醒。② 用假的 Firestore（樂觀鎖交易，衝突會重跑）跑 updateNotesTx 的本體：
//    兩人同時改、交易重跑、逾時後重按、重匯同一份、85% 擋下、額度用完、讀回不符、其他通路擋下。
// ③ 新增出來的紀錄跟手動新增同欄位、不動既有調整與長期備註。④ 唯讀、按鈕只在開放的通路出現。
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < i) throw new Error('找不到 ' + a); return s.slice(i, j); };
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.error('✗ ' + n + (x ? '\n    ' + x : '')); } };
const eq = (a, b, n) => { const x = JSON.stringify(a), y = JSON.stringify(b); ok(x === y, n, '實際 ' + String(x).slice(0, 500) + '\n    預期 ' + String(y).slice(0, 500)); };
const mk = read('js/pages/marketing.js'), fb = read('js/firebase.js'), app = read('js/app.js');

const P = new Function(cut(mk, 'function _insNoteApplyOp(entry, op) {', '/* ═══ INS-IMPORT-PURE-BEGIN') + cut(mk, '/* ═══ INS-IMPORT-PURE-BEGIN', '/* ═══ INS-IMPORT-PURE-END')
  + '\nreturn { _insNoteApplyOp, INS_NOTE_IMPORT_SHOPS, insImpCell, insImpRows, insImpParse, insImpPlan, insImpTxPlan, insImpOpId, insImpHasDay, insImpNameWarn, insImpResult };')();
const M = new Function(cut(fb, '// PROFIT_DOC_MEASURE_BEGIN', '// PROFIT_DOC_MEASURE_END') + '\nreturn { profitDocMeasure, PROFIT_DOC_LIMIT_BYTES };')();
const make = new Function('console', cut(fb, '// INS-NOTES-TX-PURE-BEGIN', '// INS-NOTES-TX-PURE-END') + '\nreturn insMakeNotesTx;')({ warn() {} });
const KEY = 'ec.insight_玩樂_notes', DATE = '2026/12/30', clone = v => JSON.parse(JSON.stringify(v)), wait = ms => new Promise(r => setTimeout(r, ms));

// ── ① 解析 ──
const H = ['編號', '調整內容'];
eq(P.insImpParse([H, ['001', ' 改\n主圖 '], [' A2 ', ''], ['', ''], ['', '沒編號']]).items,
  [{ row: 2, code: '001', text: '改 主圖' }, { row: 3, code: 'A2', text: '' }, { row: 5, code: '', text: '沒編號' }], '解析：前面的 0 不掉、換行變空格、全空白列不算、列號是 Excel 的列');
eq(P.insImpParse([['說明'], [], ['備註', '調整內容', '名稱', ' 編號 '], ['x', '內容', 'n', 'A1']]).items, [{ row: 4, code: 'A1', text: '內容' }], '欄位順序不限、多的欄位忽略、標題列可以不在第一列');
ok(/缺少「調整內容」欄/.test(P.insImpParse([['編號', '名稱'], ['A', 'b']]).problem), '缺調整內容：說缺哪一欄');
ok(/缺少「編號」欄/.test(P.insImpParse([['調整內容'], ['b']]).problem), '缺編號：說缺哪一欄');
ok(/「編號」、「調整內容」/.test(P.insImpParse([['A']]).problem) && !P.insImpParse([]).ok, '兩欄都缺、空檔');
ok(/兩個以上的「編號」/.test(P.insImpParse([['編號', '調整內容', '編號'], ['1', '2', '3']]).problem), '同名欄位兩個 → 擋');
ok(/沒有資料/.test(P.insImpParse([H]).problem), '只有標題列');
eq([{ t: 'n', v: 123, w: '00123' }, { t: 's', v: '007', w: '007' }, { t: 'n', v: 4711234567890, w: '4.71E+12' }, { t: 'e', v: 42, w: '#N/A' }, undefined, { t: 's', v: 'H1E5' , w: 'H1E5' }].map(P.insImpCell),
  ['00123', '007', '4711234567890', '', '', 'H1E5'], '儲存格：照畫面文字、長數字不變科學記號、錯誤值當空白');
eq(P.insImpRows({ '!ref': 'A1:XFD1048576', A1: { t: 's', v: 'x', w: 'x' }, B3: { t: 's', v: 'y', w: 'y' } }, k => ({ r: +k.slice(1) - 1, c: k.charCodeAt(0) - 65 })).length, 3, '只看有內容的格子，不照 !ref 跑');

// ── ① 分類 ──
const byCode = { A1: {}, A2: {}, A3: {}, A4: {}, '001': {}, D1: {} };
const notes0 = { A2: { text: '長期', adjustments: [{ date: '2026-12-30', text: '早上改過' }] }, A3: { text: '', adjustments: [{ date: '2026/12/29', text: '昨天' }] } };
const it = (code, text, row) => ({ row: row || 2, code, text });
const pl = P.insImpPlan([it('A1', 'x'), it('A2', 'x'), it('A3', 'x'), it('A4', ''), it('001', 'x'), it('1', 'x'), it('D1', 'a'), it('D1', ''), it('', 'x'), it('constructor', 'x')], { shop: '玩樂', date: DATE, byCode, notes: notes0 });
eq(Object.keys(pl).map(k => [k, pl[k].map(x => x.code)]), [['imp', ['A1', 'A3', '001']], ['had', ['A2']], ['unknown', ['1', '', 'constructor']], ['dup', ['D1', 'D1']], ['blank', ['A4']]], '分類：五類、每列只落一類、重複的全部不匯入');
ok(P.insImpHasDay({ adjustments: [{ date: '2026/1/5' }] }, '2026/01/05') && !P.insImpHasDay({ adjustments: [{ date: '2026/01/15' }] }, '2026/01/05') && !P.insImpHasDay({ text: 'x' }, DATE), '今天有沒有調整：日期寫法不同也算');
// ── ① opId ──
const id = P.insImpOpId('玩樂', DATE, 'A1', '改主圖');
ok(id === P.insImpOpId('玩樂', DATE, 'A1', '改主圖') && /^imp-20261230-[0-9a-f]{16}$/.test(id), 'opId 固定');
ok(new Set([id, P.insImpOpId('維克', DATE, 'A1', '改主圖'), P.insImpOpId('玩樂', '2026/12/31', 'A1', '改主圖'), P.insImpOpId('玩樂', DATE, 'A2', '改主圖'), P.insImpOpId('玩樂', DATE, 'A1', '改主圖2'), P.insImpOpId('玩樂', DATE, 'A', '1改主圖')]).size === 6, '通路、日期、編號、內容任一不同 opId 就不同');
{ const s = new Set(); for (let i = 0; i < 100000; i++) s.add(P.insImpOpId('玩樂', DATE, 'C' + i, '測試')); ok(s.size === 100000, '10 萬個編號沒有撞號'); }
// ── ① 檔名 ──
eq(['玩樂_調整.xlsx', '調整.xlsx', ''].map(f => P.insImpNameWarn(f, '玩樂')), ['', '', ''], '檔名相符或看不出來 → 不提醒');
ok(['好麻吉.xlsx', '酷澎玩樂.xlsx', 'pchome_1.xlsx', 'mo+玩樂.xlsx'].every(f => P.insImpNameWarn(f, '玩樂')), '檔名是別的通路 → 提醒');

// ── ② 假 Firestore ──
const FE = (code) => Object.assign(new Error(code), { name: 'FirebaseError', code });
function server(doc) {
  const S = { doc: clone(doc), ver: 0, attempts: 0, writes: [], beforeCommit: null, commit: null, readFail: false, reads: 0, stale: null, staleN: 0, readErr: null };
  S.other = (fn) => { const d = clone(S.doc); fn(d[KEY]); S.doc = d; S.ver++; };
  S.api = make({
    allowed: s => P.INS_NOTE_IMPORT_SHOPS.indexOf(s) >= 0,
    io: () => ({ notesKey: KEY,
      transact: async (fn) => {
        for (let left = 5; ; left--) {
          S.attempts++;
          let ver, pairs = null;
          const r = await fn({ read: async () => { if (S.getErr) throw S.getErr(); ver = S.ver; return clone(S.doc); }, write: p => { pairs = clone(p); } });
          if (S.beforeCommit) await S.beforeCommit(S.attempts);
          if (pairs && ver !== S.ver) { if (left > 1) continue; throw FE('aborted'); }
          const put = () => { if (pairs) { pairs.forEach(([c, e]) => { S.doc[KEY][c] = e; }); S.ver++; S.writes.push(pairs.map(p => p[0])); } };
          if (S.commit) return S.commit(put, r);
          put(); return r;
        }
      },
      readServer: async () => { S.reads++; if (S.readErr) throw S.readErr(); if (S.readFail) throw FE('unavailable'); return clone(S.stale && S.reads <= S.staleN ? S.stale : S.doc); } }),
    measure: (s, d) => ({ bytes: M.profitDocMeasure(d, 'app/insight_' + s).bytes, limit: M.PROFIT_DOC_LIMIT_BYTES }),
    isQuota: e => !!e && e.code === 'resource-exhausted', capRatio: 0.85, timeoutMs: 80, readbackMs: 400,
  });
  return S;
}
const base = () => ({ 'ec.insight_玩樂_master': { byCode: clone(byCode) }, [KEY]: clone(notes0) });
const press = (S, items, date) => { const p = P.insImpPlan(items, { shop: '玩樂', date: date || DATE, byCode, notes: {} }).imp; const ex = {}; p.forEach(x => { ex[x.code] = x.opId; }); return S.api('玩樂', P.insImpTxPlan(p, { date: date || DATE, by: 'tester' }), ex); };
const cnt = (S, c) => ((S.doc[KEY][c] || {}).adjustments || []).length;

(async () => {
  { const S = server(base()), r = await press(S, [it('A1', '測試一'), it('A2', '測試二'), it('A3', '測試三')]);
    ok(r.ok && r.verified, '正常匯入：成功、已讀回'); eq([r.added, r.skipped, r.already], [['A1', 'A3'], ['A2'], []], '交易裡再判斷一次：今天已有的跳過並列出來');
    eq(S.writes, [['A1', 'A3']], '一個交易、只寫回匯入的商品');
    eq(S.doc[KEY].A2, notes0.A2, '跳過的商品逐字不變'); eq(S.doc[KEY].A3.adjustments[0], notes0.A3.adjustments[0], '既有的調整不變');
    // 跟手動新增同一支函式、同欄位、同順序
    eq(S.doc[KEY].A3, P._insNoteApplyOp(notes0.A3, { type: 'add', date: DATE, text: '測試三', opId: P.insImpOpId('玩樂', DATE, 'A3', '測試三'), by: 'tester' }).entry, '新增的內容跟手動新增同欄位');
    eq(Object.keys(S.doc[KEY].A1.adjustments[0]), ['date', 'text', 'by', 'opId'], '欄位：date、text、by、opId');
    eq(P.insImpResult(r).title, '已匯入 2 筆', '訊息');
    const again = await press(S, [it('A1', '測試一'), it('A2', '測試二'), it('A3', '測試三')]);
    ok(again.ok && again.verified && again.already.length === 2 && S.writes.length === 1 && cnt(S, 'A1') === 1, '重匯同一份：不重複、沒有再寫'); }
  { const S = server(base()); S.doc[KEY].A3.text = '長期備註'; S.doc[KEY].A3.other = { a: 1 }; await press(S, [it('A3', '測試')]);
    eq([S.doc[KEY].A3.text, S.doc[KEY].A3.other], ['長期備註', { a: 1 }], '長期備註與不認得的欄位不變'); }
  // 兩人同時改同一商品：我讀完、寫入前別人先寫 → 交易重跑、用新內容判斷
  { const S = server(base()); S.beforeCommit = n => { if (n === 1) S.other(o => { o.A1 = { text: '', adjustments: [{ date: DATE, text: '別人先打', by: 'x' }] }; o.A3.adjustments.push({ date: '2026/12/28', text: '別人補的', by: 'x' }); }); };
    const r = await press(S, [it('A1', '測試'), it('A3', '測試')]);
    ok(S.attempts === 2 && r.ok && r.verified, '有人同時改：交易重跑一次'); eq([r.added, r.skipped], [['A3'], ['A1']], '別人剛打過今天的 → 跳過並列出來');
    eq(S.doc[KEY].A1.adjustments.map(a => a.text), ['別人先打'], '別人的沒有被蓋掉'); eq(S.doc[KEY].A3.adjustments.map(a => a.text), ['昨天', '別人補的', '測試'], '別人同時加的紀錄保留'); }
  { const S = server(base()); let k = 0; S.beforeCommit = () => S.other(o => { o.D1 = { text: String(k++), adjustments: [] }; });
    const r = await press(S, [it('A1', '測試')]); ok(!r.ok && r.checked && !S.writes.length && cnt(S, 'A1') === 0, '一直衝突：整批沒寫、讀回確認過'); ok(P.insImpResult(r).again, '可以再按一次'); }
  // 兩個人同時匯入同一份檔
  { const S = server(base()), items = [it('A1', '測試'), it('001', '測試')]; const [a, b] = await Promise.all([press(S, items), press(S, items)]);
    ok(a.ok && b.ok && cnt(S, 'A1') === 1 && cnt(S, '001') === 1, '兩邊同時匯同一份：各只有一筆'); }
  // 有寫進去、沒收到回應
  { const S = server(base()); S.commit = async (put) => { put(); await wait(100000); }; const r = await press(S, [it('A1', '測試'), it('A2', '測試')]);
    ok(r.ok && r.verified && r.checked, '逾時但其實寫進去了：讀回查證後算成功'); eq([r.added, r.skipped], [['A1'], ['A2']], '成功與跳過都列對'); }
  // 沒寫進去、沒收到回應 → 重按
  { const S = server(base()); S.commit = () => wait(100000); const r = await press(S, [it('A1', '測試')]);
    ok(!r.ok && r.checked && !r.unknown && P.insImpResult(r).again, '逾時而且沒寫進去：說沒有寫入、可以再按'); S.commit = null;
    const r2 = await press(S, [it('A1', '測試')]); ok(r2.ok && cnt(S, 'A1') === 1, '重按：成功、只有一筆'); }
  // 第一次的寫入晚到：讀回時還沒有，之後才進去，再重按
  { const S = server(base()); let late; S.commit = (put) => { late = put; return wait(100000); }; const r = await press(S, [it('A1', '測試')]); ok(!r.ok, '寫入晚到：先說沒有'); late(); S.commit = null;
    const r2 = await press(S, [it('A1', '測試')]); ok(r2.ok && r2.already.length === 1 && cnt(S, 'A1') === 1, '晚到之後重按：不重複'); }
  { const S = server(base()); S.commit = async (put) => { put(); throw FE('unavailable'); }; S.readFail = true; const r = await press(S, [it('A1', '測試')]);
    ok(!r.ok && r.unknown && P.insImpResult(r).title === '不確定有沒有寫入', '斷線又讀不到：說不確定'); S.commit = null; S.readFail = false;
    const r2 = await press(S, [it('A1', '測試')]); ok(r2.ok && r2.already.length === 1 && cnt(S, 'A1') === 1, '網路恢復後重按：不重複'); }
  { const S = server(base()); S.readFail = true; const r = await press(S, [it('A1', '測試')]); ok(r.ok && !r.verified && !P.insImpResult(r).ok && P.insImpResult(r).again, '寫了但讀回失敗：不顯示已匯入'); }
  { const S = server(base()); S.commit = (put, r) => r; const r = await press(S, [it('A1', '測試')]); eq(r.missing, ['A1'], '讀回少了：列出編號'); ok(!P.insImpResult(r).ok, '讀回少了：不顯示已匯入'); }
  // ── 讀回讀到舊版（2026-12-30 正式站誤報「寫入後核對不符」）──
  const staleServer = (n) => { const S = server(base()); S.stale = clone(S.doc); S.staleN = n; return S; };
  { const S = staleServer(2), r = await press(S, [it('A1', '測試'), it('A2', '測試')]);
    ok(r.ok && r.verified && !r.missing.length && P.insImpResult(r).title === '已匯入 1 筆' && P.insImpResult(r).ok, '前 2 次讀到舊版、第 3 次讀到：已匯入'); ok(S.reads === 3 && S.writes.length === 1, '讀 3 次、只寫 1 次', S.reads + '/' + S.writes.length); }
  { const S = staleServer(1e9), t = Date.now(), r = await press(S, [it('A1', '測試')]), ms = Date.now() - t;
    eq(r.missing, ['A1'], '一直讀到舊版：最後才說核對不符'); ok(P.insImpResult(r).title === '寫入後核對不符' && P.insImpResult(r).again, '訊息不變、可以再按'); ok(S.reads >= 4 && ms >= 250 && ms < 600, '在時限內重試', S.reads + ' 次 ' + ms + ' ms'); }
  { const S = staleServer(2); S.commit = async (put) => { put(); await wait(100000); }; const r = await press(S, [it('A1', '測試'), it('A2', '測試')]);
    ok(r.ok && r.verified && r.checked && S.reads === 3, '逾時、先讀到舊版再讀到新版：算成功，不會說沒有寫入'); eq([r.added, r.skipped], [['A1'], ['A2']], '逾時查證：成功與跳過都列對'); }
  { const S = server(base()); S.commit = (put) => { setTimeout(put, 150); return wait(100000); }; const r = await press(S, [it('A1', '測試')]); ok(r.ok && r.checked && S.reads > 1, '逾時後才寫進去：查證期間等到了'); }
  { const S = server(base()); S.commit = () => wait(100000); await press(S, [it('A1', '測試')]); ok(S.reads >= 4, '真的沒寫進去：重試完才說沒有寫入', S.reads); }
  { const S = server(base()); await press(S, [it('A1', '測試')]); S.doc[KEY].A3.adjustments = []; S.commit = () => wait(100000); const r = await press(S, [it('A1', '測試'), it('A3', '測試')]);
    ok(!r.ok && r.checked, '逾時時只找到先前寫過的：不算這次成功'); }
  { const S = server(base()); S.commit = async (put) => { put(); S.other(o => { delete o.A3; }); await wait(100000); }; const r = await press(S, [it('A1', '測試'), it('A3', '測試')]);
    ok(r.ok && r.checked && r.added.join() === 'A1', '逾時、寫進去後別人刪掉其中一筆：不會說沒有寫入'); }
  { const S = server(base()); S.readErr = () => FE('resource-exhausted'); const r = await press(S, [it('A1', '測試')]);
    ok(r.ok && !r.verified && !r.quota && S.reads === 1 && P.insImpResult(r).title === '還沒確認完成', '寫完、讀回時額度用完：不重試、不說沒有寫入'); }
  { const S = server(base()); S.readErr = () => FE('resource-exhausted'); S.commit = async (put) => { put(); throw FE('unavailable'); }; const r = await press(S, [it('A1', '測試')]);
    ok(!r.ok && r.unknown && !r.quota && S.reads === 1 && P.insImpResult(r).title === '不確定有沒有寫入', '斷線又遇到額度用完：說不確定'); }
  { const S = server(base()); S.readErr = () => FE('permission-denied'); const r = await press(S, [it('A1', '測試')]); ok(r.ok && !r.verified && S.reads === 1, '讀回被拒絕：不重試'); }
  { const S = server(base()); let k = 0; S.readErr = () => { if (++k >= 2) S.readErr = null; return FE('unavailable'); }; const r = await press(S, [it('A1', '測試')]); ok(r.ok && r.verified && S.reads === 3, '讀回先斷線 2 次再恢復：已匯入'); }

  // 正式的 readServer：用假的 runTransaction（照 SDK：回呼成功就送 commit，非 FirebaseError 不重跑）
  { const src = cut(fb, 'readServer: async () => {\n            const stop', '\n          },\n        };') + '\n          }';
    const mkRead = (tx, st) => new Function('runTransaction', 'db', 'ref', 'dataOf', 'return ({ ' + src + ' }).readServer;')(async (db, fn, opt) => { st.opt = opt; st.runs++; const r = await fn(tx); st.commits++; return r; }, {}, 'REF', s => s);
    const st = { runs: 0, commits: 0 }, wr = () => { throw new Error('不可以寫'); };
    eq(await mkRead({ get: async r => ({ got: r }), set: wr, update: wr, delete: wr }, st)(), { got: 'REF' }, 'readServer：把交易裡讀到的內容帶出來');
    ok(st.runs === 1 && st.commits === 0 && st.opt.maxAttempts === 1, 'readServer：中止、沒有送 commit');
    let err = null; try { await mkRead({ get: async () => { throw FE('resource-exhausted'); } }, { runs: 0, commits: 0 })(); } catch (e) { err = e; } ok(err && err.code === 'resource-exhausted', 'readServer：真的錯誤照樣丟出來'); }

  // 容量
  { const big = base(); const lim = M.PROFIT_DOC_LIMIT_BYTES; big.pad = 'x'.repeat(Math.floor(lim * 0.8)); const S = server(big), snap = JSON.stringify(S.doc);
    const r = await press(S, [it('A1', '測'.repeat(15000)), it('A3', '測'.repeat(5000))]);
    ok(r.error === 'cap' && !S.writes.length && JSON.stringify(S.doc) === snap, '超過 85%：整批不寫、內容不變');
    ok(/目前用了 80\.\d%，匯入後會到 8[5-9]\.\d%/.test(P.insImpResult(r).msg) && /通知 Keani/.test(P.insImpResult(r).msg), '說目前多少、匯入後多少', P.insImpResult(r).msg);
    const r2 = await press(S, [it('A1', '測'.repeat(1000))]); ok(r2.ok && r2.after <= lim * 0.85, '沒超過 85%：照寫');
    const act = M.profitDocMeasure(S.doc, 'app/insight_玩樂').bytes; ok(act === r2.after, '寫前估的大小＝寫後實際大小', act + ' / ' + r2.after); }
  // 其他失敗
  { const S = server(base()); S.getErr = () => FE('resource-exhausted'); const r = await press(S, [it('A1', '測試')]); ok(r.quota && S.attempts === 1 && /使用量已滿/.test(P.insImpResult(r).msg), '額度用完：不重跑、說明'); }
  { const S = server(base()); S.getErr = () => FE('permission-denied'); const r = await press(S, [it('A1', '測試')]); ok(r.error === 'denied' && !r.checked, '被拒絕'); }
  { const S = server(base()); S.doc[KEY].A1 = { adjustments: '壞' }; const r = await press(S, [it('A1', '測試'), it('A3', '測試')]); ok(r.error === 'apply-error' && !S.writes.length, '有一個商品格式異常：整批不寫'); }
  { const S = server(base()); S.doc = null; ok((await press(S, [it('A1', '測試')])).error === 'doc-missing', '文件不存在：不寫'); }
  { const S = server(base()); for (const s of ['好麻吉', '森之旅', '維克', '測試通路']) { const r = await S.api(s, () => ({ entries: { A1: {} }, added: ['A1'], already: [], skipped: [] }), { A1: 'x' }); ok(r.error === 'shop-closed' && !S.attempts, s + '：寫入方法擋下，連讀都沒讀'); } }
  ok(!P.insImpResult(undefined).ok, '被唯讀／本機防護擋下（undefined）：不算成功');

  // ── ④ 接線 ──
  eq(P.INS_NOTE_IMPORT_SHOPS, ['玩樂'], '開放的通路只有玩樂');
  const btn = new Function('INS_NOTE_IMPORT_SHOPS', cut(mk, 'function _insImpBtnHtml(shop) {', '// 開窗、選檔、確認都要過的檢查') + 'return _insImpBtnHtml;')(P.INS_NOTE_IMPORT_SHOPS);
  ok(/匯入調整/.test(btn('玩樂')) && ['好麻吉', '森之旅', '維克'].every(s => btn(s) === ''), '按鈕只在玩樂出現');
  const block = (win, shop) => new Function('window', 'INS_NOTE_IMPORT_SHOPS', cut(mk, 'function _insImpBlock(shop) {', 'function _insImpReplan()') + 'return _insImpBlock;')(win, P.INS_NOTE_IMPORT_SHOPS)(shop);
  const W = (o) => Object.assign({ App: { isReadOnly: () => false }, __insightShopState: { 玩樂: 'ready' }, __cloudInsightByShop: { updateNotesTx() {} } }, o);
  eq(block(W(), '玩樂'), '', '可以匯入');
  ok(/唯讀/.test(block(W({ App: { isReadOnly: () => true } }), '玩樂')) && /沒有開放/.test(block(W(), '維克')) && /載入/.test(block(W({ __insightShopState: { 玩樂: 'loading' } }), '玩樂')) && /失敗/.test(block(W({ __insightShopState: { 玩樂: 'failed' } }), '玩樂')) && /沒有連上/.test(block(W({ __insightShopState: null }), '玩樂')), '唯讀、其他通路、載入中、讀取失敗、沒有雲端都擋');
  const guard = cut(app, 'function __installReadonlyCloudGuard', 'function __roIsWriteEl');
  ok(!/updateNotesTx/.test(guard), 'updateNotesTx 沒有被放進唯讀的放行名單');
  ok(/updateNotesTx: insMakeNotesTx\(\{\n\s+allowed: \(shop\) => [^\n]*INS_NOTE_IMPORT_SHOPS[^\n]*\n/.test(fb), '雲端方法看同一份通路清單');
  { const real = fb.slice(fb.indexOf('updateNotesTx: insMakeNotesTx'), fb.indexOf('// 本機測試用（只在 localhost；資料只在記憶體')); ok(/capRatio: 0\.85, timeoutMs: 30000, readbackMs: 10000/.test(real) && !/getDocFromServer|await getDoc\(/.test(real), '正式設定：85%、讀回最多 10 秒、不用 getDocFromServer'); }
  ok(cut(fb, 'const insightNotesLoc', ';').includes("_notes'") && !/'ec\.insight_' \+ shop \+ '_notes'/.test(cut(fb, 'updateNoteTx: async', '// ── 批次匯入調整')), '位置只由 insightNotesLoc 決定');

  console.log((fail ? '❌' : '✅') + ` insight-note-import：${pass} 過、${fail} 失敗`);
  process.exit(fail ? 1 : 0);
})();
