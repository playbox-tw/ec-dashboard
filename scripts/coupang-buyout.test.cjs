#!/usr/bin/env node
// 酷澎買斷 塊 1～3：帳單明細解析、報表／存檔檢查／對照純函式、雲端物件、商城共用小函式的 node 測試（只讀，不寫任何檔案、不連網路、不碰 Firestore）。
//
//   node scripts/coupang-buyout.test.cjs
//
// 從 js/profit.js 抽 CUP-BUYOUT-PURE-BEGIN/END 區塊，用 new Function 跑；從 js/firebase.js 抽讀回比對 cupBuyoutSame。
// 樣本＝11 月帳單 119609 下載明細（template_119609.xlsx）的 10 列，逐字抄進來（只有帳單／PO／SKU／品名／單價／件數，沒有個資），不讀真檔。
'use strict';
const fs = require('fs'), path = require('path');

const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; console.error('✗ ' + name + (extra ? '\n    ' + extra : '')); } };
const eq = (a, b, name) => { const A = String(JSON.stringify(a)), B = String(JSON.stringify(b)); ok(A === B, name, A !== B ? '得到 ' + A.slice(0, 400) + '\n    預期 ' + B.slice(0, 400) : ''); };

const src = fs.readFileSync(path.join(ROOT, 'js/profit.js'), 'utf8').replace(/\r\n/g, '\n');
const fb = fs.readFileSync(path.join(ROOT, 'js/firebase.js'), 'utf8').replace(/\r\n/g, '\n');
function between(s, a, b) {
  const i = s.indexOf(a), j = s.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error('找不到標記 ' + a + ' / ' + b);
  if (s.indexOf(a, i + 1) >= 0) throw new Error('標記重複：' + a);
  return s.slice(i, j + b.length);
}
const block = between(src, 'CUP-BUYOUT-PURE-BEGIN', 'CUP-BUYOUT-PURE-END');
const P = new Function('/*' + block + '*/\nreturn { CUP_BUYOUT_HEADERS, CUP_BUYOUT_VAT, CUP_BUYOUT_MAP_SEED, CUP_BUYOUT_SEED_BY, cupBuyoutNum, cupBuyoutParseBill, cupBuyoutAllocUntaxed, cupBuyoutReport, cupBuyoutCheckSave, cupBuyoutSeedPairs, cupBuyoutMapCheck, cupBuyoutValidDate, cupBuyoutMonthOptions, cupBuyoutBillRecord, coupangBuyoutKpiFromBill };')();
const { cupBuyoutParseBill: parse, cupBuyoutNum: num } = P;

// 純函式區塊不可以碰 DOM／Store／localStorage／雲端
ok(!/document\.|window\.|Store\.|localStorage|__cloud/.test(block.slice(block.indexOf('*/') + 2).replace(/\/\/[^\n]*/g, '')), '純函式區塊不碰 DOM／Store／localStorage／雲端');

const HDR = ['Grouping No.', 'PO No.', 'Sku No.', 'Sku Name', 'Unit Price(With VAT)', 'Inbound Qty', 'Adjust Qty', 'Total Qty'];
const SAMPLE = [
  HDR,
  ['119609', '13000000619052', '522244896536168', '兩用收納頸枕 後高款 附織帶, 藏青色, 138 x 22cm, 1套', '134', '20', '0', '20'],
  ['119609', '13000000619052', '522244896536170', '兩用收納頸枕 後高款, 粉色, 138 x 22cm, 1個', '134', '20', '0', '20'],
  ['119609', '13000000626754', '522244896538351', '三頭鑰匙扣燈, 黑色, 1個', '104', '1', '0', '1'],
  ['119609', '13000000626754', '522244896538351', '三頭鑰匙扣燈, 黑色, 1個', '104', '9', '0', '9'],
  ['119609', '13000000628854', '522244896538351', '三頭鑰匙扣燈, 黑色, 1個', '104', '5', '0', '5'],
  ['119609', '13000000630161', '522244896536552', '升級雙曆靜音掛鐘, 曜石黑, 1個', '299', '3', '0', '3'],
  ['119609', '13000000647428', '522244896538361', '雙層衣物壓縮收納袋, 橘黃色, 40 x 28 x 15cm, 1個', '74', '20', '0', '20'],
  ['119609', '13000000700605', '522244896536552', '升級雙曆靜音掛鐘, 曜石黑, 1個', '299', '5', '0', '5'],
  ['119609', '13000000700605', '522244896536552', '升級雙曆靜音掛鐘, 曜石黑, 1個', '299', '4', '0', '4'],
  ['119609', '13000000702531', '522244896536552', '升級雙曆靜音掛鐘, 曜石黑, 1個', '299', '4', '0', '4'],
];
const clone = a => a.map(r => r.slice());

// ── 1. 樣本：11 月帳單 119609 ──
{
  const r = parse(SAMPLE);
  ok(r.ok, '樣本 ok', JSON.stringify(r.problems));
  eq(r.problems, [], '樣本沒有 problems');
  eq(r.warnings, [], '樣本沒有 warnings');
  eq(r.headerRow, 1, '標題列＝第 1 列');
  eq(r.billNo, '119609', '帳單號碼');
  eq(r.qty, 91, '件數 91');
  eq(r.taxed, 13184, '含稅 13,184');
  eq(r.untaxed, 12556, '未稅 12,556');
  eq(r.tax, 628, '稅 628');
  eq(r.skuCount, 5, '5 個 SKU');
  eq(r.poCount, 7, '7 張 PO');
  eq(r.rows.length, 10, '10 列都收');
  eq(r.pos, ['13000000619052', '13000000626754', '13000000628854', '13000000630161', '13000000647428', '13000000700605', '13000000702531'], 'PO 清單排序');
  eq(r.skus, ['522244896536168', '522244896536170', '522244896536552', '522244896538351', '522244896538361'], 'SKU 清單排序');
  const s = r.bySku;
  eq([s['522244896536168'].qty, s['522244896536170'].qty, s['522244896538351'].qty, s['522244896536552'].qty, s['522244896538361'].qty], [20, 20, 15, 16, 20], '逐 SKU 件數');
  eq(s['522244896536552'].pos, ['13000000630161', '13000000700605', '13000000702531'], '掛鐘跨 3 張 PO');
  eq(s['522244896536552'].rows, 4, '掛鐘 4 列合併');
  eq(s['522244896536552'].taxed, 4784, '掛鐘含稅 299×16');
  eq(s['522244896538351'].pos, ['13000000626754', '13000000628854'], '鑰匙扣燈 2 張 PO（同 PO 兩列）');
  eq(s['522244896538351'].units, [104], '單價一種');
  eq(s['522244896538351'].name, '三頭鑰匙扣燈, 黑色, 1個', '品名');
  eq(Object.values(s).reduce((t, x) => t + x.taxed, 0), 13184, 'SKU 含稅加總＝帳單含稅');
  eq(r.rows[0], { row: 2, billNo: '119609', po: '13000000619052', sku: '522244896536168', name: '兩用收納頸枕 後高款 附織帶, 藏青色, 138 x 22cm, 1套', unit: 134, inQty: 20, adjQty: 0, qty: 20 }, '逐列形狀');
  // 未稅是整張合計後再除；逐列先除四捨五入再加會是另一個數（這份剛好也會差）
  const perRow = r.rows.reduce((t, x) => t + Math.round(x.unit * x.qty / 1.05), 0);
  ok(r.untaxed === Math.round(13184 / 1.05), '未稅＝合計 ÷1.05 四捨五入（逐列先除＝' + perRow + '）');
}

// ── 2. 文字轉數字 ──
eq([num('1,234'), num(' 134 '), num('1 234'), num('1　234'), num('NT$134'), num('$1,299.50'), num('-3'), num('\t20 '), num('1，234'), num(7)],
  [1234, 134, 1234, 1234, 134, 1299.5, -3, 20, 1234, 7], '逗號／空白／全形空白／NBSP／NT$ 都轉得對');
eq([num(''), num('   '), num(null), num(undefined)], [null, null, null, null], '空白回 null');
ok([num('12a'), num('--'), num('1.2.3'), num('$'), num('—'), num(Infinity)].every(v => Number.isNaN(v)), '不是數字回 NaN');
{
  const rows = clone(SAMPLE);
  rows[1][4] = ' 1,34 ';   // 逗號＋空白的單價（=134）
  rows[2][5] = '2 0'; rows[2][7] = ' 20 ';
  const r = parse(rows);
  ok(r.ok && r.taxed === 13184 && r.qty === 91, '數字有逗號或空白照樣算對', JSON.stringify(r.problems));
}
{
  const rows = clone(SAMPLE);
  rows[3][7] = '12a';
  const r = parse(rows);
  ok(!r.ok, '非數字 ⇒ ok:false');
  eq(r.problems.map(p => [p.row, p.col, p.code]), [[4, 'Total Qty', 'nan']], '非數字的 problem 帶列號與欄名');
  eq(r.qty, 90, '有問題的列不算進合計');
}

// ── 3. 欄位缺漏 ──
{
  const rows = SAMPLE.map(r => r.filter((_, j) => j !== 6));   // 拿掉 Adjust Qty
  const r = parse(rows);
  ok(!r.ok, '缺欄 ⇒ ok:false');
  eq(r.problems.map(p => p.code), ['header'], '缺欄 ⇒ header');
  ok(/Adjust Qty/.test(r.problems[0].msg), '訊息寫出缺哪一欄', r.problems[0].msg);
  eq([r.qty, r.rows.length, r.headerRow], [0, 0, null], '找不到標題列不算任何東西');
}
{
  const r = parse([['亂七八糟'], ['a', 'b']]);
  eq(r.problems.map(p => p.code), ['header'], '完全不是這種檔 ⇒ header');
  eq(parse(null).problems.map(p => p.code), ['header'], 'null 不丟例外');
  eq(parse([]).problems.map(p => p.code), ['header'], '空陣列不丟例外');
}
{
  const rows = clone(SAMPLE);
  rows[5][1] = ''; rows[6][2] = '  ';   // PO、SKU 空白
  rows[7][4] = '';                      // 單價空白
  const r = parse(rows);
  ok(!r.ok, '必填空白 ⇒ ok:false');
  eq(r.problems.map(p => [p.row, p.col, p.code]), [[6, 'PO No.', 'blank'], [7, 'Sku No.', 'blank'], [8, 'Unit Price(With VAT)', 'blank']], '空白 problem 帶列號');
}
{
  const rows = clone(SAMPLE);
  rows[1][3] = '';
  const r = parse(rows);
  ok(r.ok, '品名空白不擋');
  eq(r.warnings.map(w => [w.row, w.code]), [[2, 'noName']], '品名空白只記 warning');
}

// ── 4. 同 SKU 多列合併、單價不同 ──
{
  const rows = [HDR,
    ['1', 'P1', 'S1', '甲', '100', '2', '0', '2'],
    ['1', 'P1', 'S1', '甲', '100', '3', '0', '3'],   // 同 PO 同 SKU 兩列
    ['1', 'P2', 'S1', '甲', '110', '1', '0', '1'],   // 跨 PO、改價
    ['1', 'P2', 'S2', '乙', '50', '4', '-1', '3'],   // 調整數量
  ];
  const r = parse(rows);
  ok(r.ok, '合併測試 ok', JSON.stringify(r.problems));
  eq(r.bySku.S1, { name: '甲', qty: 6, taxed: 610, units: [100, 110], pos: ['P1', 'P2'], rows: 3 }, '同 SKU 三列合併');
  eq(r.bySku.S2.qty, 3, '調整後件數');
  eq(r.warnings.map(w => w.code), ['multiPrice'], '同 SKU 不同單價 ⇒ warning');
  eq([r.qty, r.taxed, r.poCount, r.skuCount], [9, 760, 2, 2], '合計');
}

// ── 5. 其他檢查 ──
{
  const rows = clone(SAMPLE); rows[2][7] = '21';
  const r = parse(rows);
  eq(r.problems.map(p => [p.row, p.code]), [[3, 'sumMismatch']], 'Total≠Inbound+Adjust');
}
{
  const rows = clone(SAMPLE); rows[10][0] = '119610';
  const r = parse(rows);
  ok(!r.ok && r.billNo === null, '兩個帳單號碼 ⇒ ok:false、billNo null');
  eq(r.problems.map(p => p.code), ['multiBill'], 'multiBill');
}
{
  const rows = clone(SAMPLE); rows[4][5] = '1.5'; rows[4][7] = '1.5';
  eq(parse(rows).problems.map(p => [p.row, p.code]), [[5, 'notInt'], [5, 'notInt']], '數量是小數 ⇒ notInt');
  const rows2 = clone(SAMPLE); rows2[4][4] = '-104';
  eq(parse(rows2).problems.map(p => p.code), ['negPrice'], '單價負的 ⇒ negPrice');
}
{
  const rows = [['帳單明細'], [''], HDR.map(h => ' ' + h.toUpperCase() + ' '), ...SAMPLE.slice(1)];
  const r = parse(rows);
  ok(r.ok && r.headerRow === 3 && r.qty === 91, '標題列在第 3 列（大小寫、前後空白不同）也找得到', JSON.stringify(r.problems));
  eq(r.rows[0].row, 4, '列號是試算表列號');
}
{
  const shuffled = SAMPLE.map(r => [r[7], r[3], r[0], r[5], r[2], r[6], r[4], r[1]]);
  const r = parse(shuffled);
  ok(r.ok && r.taxed === 13184 && r.poCount === 7, '欄位順序打亂照樣對');
}
{
  const rows = clone(SAMPLE); rows.splice(4, 0, ['', '', '', '', '', '', '', ''], []);
  ok(parse(rows).ok && parse(rows).qty === 91, '整列空白跳過');
  const r = parse([HDR, ['', '', '', '', '', '', '', '']]);
  eq(r.problems.map(p => p.code), ['empty'], '只有標題 ⇒ empty');
}
{
  // 未稅要整張合計後再除：11 列各 1.6 元，逐列 1.6/1.05＝1.52→2、共 22；合計 17.6/1.05＝16.76→17。
  const rows = [HDR]; for (let i = 0; i < 11; i++) rows.push(['9', 'P' + i, 'S', 'x', '1.6', '1', '0', '1']);
  const r = parse(rows);
  eq([r.taxed, r.untaxed, r.tax], [17.6, 17, 0.6], '未稅是整張合計後再除（逐列先除會是 22）');
  // 浮點：0.1 元 × 3 列，分整數加總不會變 0.30000000000000004
  const r2 = parse([HDR, ['9', 'P', 'S', 'x', '0.1', '1', '0', '1'], ['9', 'P', 'S', 'x', '0.2', '1', '0', '1']]);
  eq(r2.taxed, 0.3, '金額用分加總，沒有浮點誤差');
}
eq(P.CUP_BUYOUT_MAP_SEED, { '522244896536552': 'A04-10', '522244896538361': 'H360-01', '522244896538351': 'H154-01', '522244896536168': 'H381-06', '522244896536170': 'H381-07' }, 'SEED＝Inna 12/3 確認的 5 筆');

// ── 6. firebase.js：物件、位置、讀回比對 ──
{
  const objs = fb.match(/^\s*(window\.)?__cloud[A-Za-z0-9_]*\s*=/gm) || [];
  eq(objs.length, 37, '__cloud 物件 37 個（2026-12-17 叫貨 __cloudPurchase +1）');
  const i = fb.indexOf('window.__cloudCoupangBuyout = {'), ev = fb.indexOf("new Event('cloudStoreReady')");
  ok(i > 0 && i < ev, '__cloudCoupangBuyout 在 new Event( 貼入點之前');
  const body = fb.slice(i, fb.indexOf('\n  };\n', i));
  const methods = [...body.matchAll(/^    (\w+):/gm)].map(m => m[1]);
  eq(methods, ['TS', 'DELETE', 'getDoc', 'subscribe', 'writePaths'], '方法只有 getDoc／subscribe／writePaths（＋常數）');
  ok(/kpiWriteTo\(cupBuyoutRef, pairs\)/.test(body) && /getDocFromServer\(cupBuyoutRef\)/.test(body), 'writePaths 共用 kpiWriteTo、寫後從伺服器讀回');
  ok(!/__cloudCoupangBuyout\.(subscribe|writePaths|getDoc)\(/.test(fb), 'firebase.js 沒有訂閱或呼叫它（本塊不訂閱）');
  // 塊 2：profit.js 的呼叫端只用 getDoc／subscribe／writePaths；writePaths 只在兩支存檔函式裡，而且兩支第一個敘述都是 _roSyncBlocked
  const ui = src.slice(src.indexOf("const CUP_BUYOUT_TAB='買斷';"), src.indexOf('function setCoupangShop(shop,btn){'));
  ok(ui.length > 1000 && ui.includes('window.__cloudCoupangBuyout'), '買斷分頁區段在 setCoupangShop 前面');
  const uses = [...ui.matchAll(/\bC\.(\w+)\(/g)].map(m => m[1]);
  ok(uses.length > 0 && uses.every(u => ['getDoc', 'subscribe', 'writePaths'].includes(u)), 'profit.js 對買斷物件只呼叫 getDoc／subscribe／writePaths', uses.join(','));
  const fnOf = idx => { const st = Math.max(src.lastIndexOf('\nasync function ', idx), src.lastIndexOf('\nfunction ', idx)); return src.slice(st + 1, src.indexOf('(', st)); };
  eq([...src.matchAll(/\bC\.writePaths\(/g)].map(m => fnOf(m.index)), ['async function cupBuyMapSave', 'async function cupBuyConfirmSave'], 'writePaths 只在 cupBuyMapSave、cupBuyConfirmSave');
  ['cupBuyMapSave', 'cupBuyConfirmSave'].forEach(n => { const i = src.indexOf('\nasync function ' + n + '('); const body = src.slice(src.indexOf('{', i) + 1, src.indexOf('{', i) + 80).trim();
    ok(body.startsWith("if(_roSyncBlocked('" + n + "')) return;"), n + '：第一個敘述是 _roSyncBlocked', body); });
  eq((src.match(/C\.getDoc\('server'\)/g) || []).length, 2, "兩支存檔都先 getDoc('server') 讀伺服器現值");
  ok(!/__cloudCoupangBuyout\.(writePaths|subscribe|getDoc)\(/.test(src), 'profit.js 不直接呼叫 window.__cloudCoupangBuyout.xxx(（一律先取 C 再判斷有沒有）');
  eq((src.match(/window\.__cloudCoupangBuyout=/g) || []).length, 2, '換掉雲端物件只有 __cupBuyoutMock 的開與關兩處');
  ok(src.includes("if(typeof location!=='undefined' && /^(localhost|127\\.0\\.0\\.1)$/.test(location.hostname)){\n  window.__cupBuyoutMock=function"), '__cupBuyoutMock 只在 localhost／127.0.0.1 定義');
  // 抽 cupBuyoutSame 跑
  const a = fb.indexOf('  const cupBuyoutSame = '), b = fb.indexOf('\n  };\n', a);
  const same = new Function('KPI_TS', 'KPI_DELETE', fb.slice(a, b + 5) + '\nreturn cupBuyoutSame;');
  const TS = Symbol('ts'), DEL = Symbol('del'), S = same(TS, DEL);
  const bill = { billNo: '119609', rows: [{ po: 'P', qty: 1 }], bySku: { a: { qty: 1, units: [134] } }, deduct: null, at: TS };
  ok(S({ billNo: '119609', rows: [{ qty: 1, po: 'P' }], bySku: { a: { units: [134], qty: 1 } }, deduct: null, at: { seconds: 1 } }, bill), '讀回比對：key 順序不同、TS 有值 ⇒ 相同');
  ok(!S({ billNo: '119609', rows: [{ qty: 2, po: 'P' }], bySku: { a: { units: [134], qty: 1 } }, deduct: null, at: { seconds: 1 } }, bill), '數字不同 ⇒ 不同');
  ok(!S({ billNo: '119609', rows: [{ qty: 1, po: 'P' }], bySku: { a: { units: [134], qty: 1 } }, deduct: null }, bill), 'TS 沒寫上 ⇒ 不同');
  ok(!S({ billNo: '119609', rows: [{ qty: 1, po: 'P' }], bySku: { a: { units: [134], qty: 1 } }, deduct: null, at: 1, extra: 1 }, bill), '多出欄位 ⇒ 不同（整塊覆蓋要乾淨）');
  ok(!S(undefined, bill), '讀不到 ⇒ 不同');
  ok(S(undefined, DEL) && !S(1, DEL), 'DELETE ⇒ 要不存在');
  ok(S({ x: 1 }, { x: 1, y: DEL }), '物件裡的 DELETE 不算 key');
  ok(S('A04-10', 'A04-10') && !S('A04-10 ', 'A04-10') && !S([1, 2], [1]), '字串、陣列長度');
}

// ── 8. 塊 2 純函式：分攤、報表、存檔內容、存檔檢查、SEED、對照、帳月 ──
{
  const B = parse(SAMPLE);
  const al = P.cupBuyoutAllocUntaxed(B.bySku, B.untaxed);
  eq(al, { '522244896536168': 2552, '522244896536170': 2552, '522244896536552': 4556, '522244896538351': 1486, '522244896538361': 1410 }, '11 月分攤（照含稅比例、最後一個吸收尾差）');
  eq(Object.values(al).reduce((t, x) => t + x, 0), 12556, '分攤加總＝帳單未稅 12,556');
  eq(P.cupBuyoutAllocUntaxed({ b: { taxed: 10 }, a: { taxed: 10 }, c: { taxed: 10 } }, 100), { a: 33, b: 33, c: 34 }, '三等分：尾差給代碼最後一個');
  eq(P.cupBuyoutAllocUntaxed({ a: { taxed: 0 }, b: { taxed: 0 } }, 0), { a: 0, b: 0 }, '含稅 0');
  eq(P.cupBuyoutAllocUntaxed({ a: { taxed: 0 }, b: { taxed: 0 } }, 5), { a: 0, b: 5 }, '含稅合計 0 ⇒ 全部給最後一個');
  eq(P.cupBuyoutAllocUntaxed({ a: { taxed: 13184 } }, 12556), { a: 12556 }, '單一 SKU');
  eq(P.cupBuyoutAllocUntaxed({}, 100), {}, '沒有 SKU');
  { let badN = 0;
    for (let t = 0; t < 300; t++) { const o = {}; const n = 1 + (t % 7);
      for (let k = 0; k < n; k++) o['s' + k] = { taxed: ((t * 37 + k * 101) % 997) + 0.5 * (k % 2) };
      const tot = Object.values(o).reduce((x, y) => x + y.taxed, 0), U = Math.round(tot * 100 / 105);
      if (Object.values(P.cupBuyoutAllocUntaxed(o, U)).reduce((x, y) => x + y, 0) !== U) badN++; }
    eq(badN, 0, '亂數 300 組：分攤加總都＝未稅'); }

  const rec = P.cupBuyoutBillRecord(B, { billDate: '2026-11-30', file: 'template_119609.xlsx', at: 1764500000000, by: 'Keani' });
  const walk = (o, p) => { if (o === undefined) return [p]; if (o && typeof o === 'object') return Object.keys(o).flatMap(k => walk(o[k], p + '.' + k)); return []; };
  eq(walk(rec, 'rec'), [], '存檔內容沒有 undefined（Firestore 不收）');
  eq(Object.keys(rec), ['billNo', 'billDate', 'rows', 'bySku', 'poCount', 'skuCount', 'qty', 'taxed', 'untaxed', 'tax', 'deduct', 'file', 'at', 'by'], '存檔欄位＝CLAUDE.md 寫的形狀');
  eq(rec.rows[0], { po: '13000000619052', sku: '522244896536168', name: '兩用收納頸枕 後高款 附織帶, 藏青色, 138 x 22cm, 1套', unit: 134, inQty: 20, adjQty: 0, qty: 20 }, '逐列不存列號、帳單號');
  eq(rec.bySku['522244896536552'], { name: '升級雙曆靜音掛鐘, 曜石黑, 1個', qty: 16, taxed: 4784, units: [299], pos: ['13000000630161', '13000000700605', '13000000702531'] }, 'bySku 不存列數');
  eq([rec.billNo, rec.deduct, rec.untaxed, rec.taxed, rec.tax, rec.qty, rec.poCount, rec.skuCount], ['119609', null, 12556, 13184, 628, 91, 7, 5], '存檔數字');
  rec.bySku['522244896536552'].units.push(1);
  ok(B.bySku['522244896536552'].units.length === 1, '存檔內容是拷貝，不動解析結果');

  const map = {}; Object.keys(P.CUP_BUYOUT_MAP_SEED).forEach(k => { map[k] = { origin: P.CUP_BUYOUT_MAP_SEED[k] }; });
  const cost = { 'A04-10': 230, 'H360-01': 55, 'H154-01': 80, 'H381-06': 53, 'H381-07': 54 };   // 11/26 備份的共用成本表
  const bill = P.cupBuyoutBillRecord(B, { billDate: '2026-11-30', at: 1, by: 'x' });
  const R = P.cupBuyoutReport(bill, map, cost);
  eq([R.totals.untaxed, R.totals.cost, R.totals.net, +(R.totals.rate * 100).toFixed(1), R.totals.qty, R.totals.poCount, R.totals.noMap, R.totals.noCost], [12556, 8120, 4436, 35.3, 91, 7, 0, 0], '11 月：未稅 12,556、成本 8,120、淨利 4,436、35.3%');
  eq(R.rows.map(r => [r.sku.slice(-4), r.untaxed, r.cost, r.net, r.poCount, r.status]),
    [['6552', 4556, 3680, 876, 3, 'ok'], ['6168', 2552, 1060, 1492, 1, 'ok'], ['6170', 2552, 1080, 1472, 1, 'ok'], ['8351', 1486, 1200, 286, 2, 'ok'], ['8361', 1410, 1100, 310, 1, 'ok']], '逐 SKU（照未稅營收大到小、同額照代碼）');
  eq(R.rows.reduce((t, r) => t + r.net, 0), R.totals.net, '逐列淨利加總＝合計（都有成本時）');
  const m2 = Object.assign({}, map); delete m2['522244896538351'];
  const c2 = Object.assign({}, cost); delete c2['H381-07'];
  const R2 = P.cupBuyoutReport(bill, m2, c2);
  eq([R2.totals.noMap, R2.totals.noCost, R2.totals.cost, R2.totals.net, R2.totals.missUntaxed], [1, 1, 8120 - 1200 - 1080, 12556 - (8120 - 1200 - 1080), 1486 + 2552], '缺對照、缺成本各 1：不算進成本、淨利偏高、記影響營收');
  const st = {}; R2.rows.forEach(r => { st[r.sku.slice(-4)] = [r.status, r.cost, r.net, r.rate, r.unitCost]; });
  eq(st['8351'], ['noMap', null, null, null, null], '缺對照的列');
  eq(st['6170'], ['noCost', null, null, null, null], '缺成本的列');
  const one = (mp, cm) => P.cupBuyoutReport(bill, mp, cm).rows.find(r => r.sku.endsWith('6552'));
  eq(one({ '522244896536552': { origin: '' } }, cost).status, 'noMap', 'origin 空字串＝缺對照');
  eq(one(map, { 'A04-10': '230' }).cost, 3680, '成本表值是字串也能算');
  eq(one(map, { 'A04-10': 'x' }).status, 'noCost', '成本表值不是數字＝缺成本');
  eq(one(map, { 'A04-10': '' }).status, 'noCost', '成本表值空字串＝缺成本');
  eq(one(map, { 'A04-10': 0 }).cost, 0, '成本 0 算有成本');
  eq(one(map, { 'A04-10': 230.4 }).cost, 3686, '小數成本：單位成本×件數後才取整（同商城 cupEnrichRows）');
  eq(P.cupBuyoutReport(bill, { constructor: { origin: 'X' } }, { toString: 1 }).totals.noMap, 5, 'map／成本表不吃原型上的 key');
  const R0 = P.cupBuyoutReport({ untaxed: 0, bySku: {} }, {}, {});
  eq([R0.rows.length, R0.totals.rate, R0.totals.net], [0, null, 0], '空帳單不會壞');

  const CK = P.cupBuyoutCheckSave;
  eq(CK({}, '2026-11', B), { block: [], overwrite: null }, '雲端空的 ⇒ 放行');
  eq(CK(null, '2026-11', B), { block: [], overwrite: null }, 'doc 是 null（文件不存在）⇒ 放行');
  eq(CK({ bills: { '2026-10': { billNo: '119609' } } }, '2026-11', B).block, ['帳單 119609 已經存在 2026-10，不能再存到 2026-11（同一張帳單只能放一個帳月）'], '同帳單號在別的帳月 ⇒ 擋');
  eq(CK({ bills: { '2026-11': { billNo: '119609', by: 'Gini', at: 5, file: 'a.xlsx' } } }, '2026-11', B), { block: [], overwrite: { billNo: '119609', by: 'Gini', at: 5, file: 'a.xlsx', same: true } }, '同帳月同帳單 ⇒ 要勾覆蓋');
  eq(CK({ bills: { '2026-11': { billNo: '111111' } } }, '2026-11', B).overwrite.same, false, '同帳月不同帳單 ⇒ 覆蓋（same:false）');
  eq(CK({ bills: { '2026-10': { billNo: '116623' } } }, '2026-11', B), { block: [], overwrite: null }, '別的帳月別的帳單 ⇒ 放行');
  eq(CK({}, '2026-13', B).block, ['帳月格式不對（要 YYYY-MM）'], '帳月不合法 ⇒ 擋');
  eq(CK({}, '', B).block.length, 1, '沒選帳月 ⇒ 擋');
  eq(CK({}, '2026-11', parse([HDR])).block, ['檔案有問題，不能存'], '檔案有 problem ⇒ 擋');

  const sp = P.cupBuyoutSeedPairs({}, 7);
  eq(sp.length, 5, 'map 空 ⇒ SEED 5 筆');
  eq(sp[0], [['map', '522244896536168'], { origin: 'H381-06', name: '', by: P.CUP_BUYOUT_SEED_BY, at: 7 }], 'SEED pair 形狀（照代碼排序）');
  eq(P.cupBuyoutSeedPairs(undefined, 7).length, 5, 'map 不存在 ⇒ SEED 5 筆');
  eq(P.cupBuyoutSeedPairs({ x: { origin: 'Y' } }, 7), [], 'map 有任何 key ⇒ 不寫 SEED');
  eq(P.cupBuyoutSeedPairs({}, 7, '522244896536552').map(p => p[0][1]).includes('522244896536552'), false, 'skip 的 SKU 不重複寫');
  eq(P.cupBuyoutSeedPairs({}, 7, '522244896536552').length, 4, 'skip 之後剩 4 筆');

  const MC = P.cupBuyoutMapCheck;
  eq(MC('  a04-10 '), { ok: true, origin: 'A04-10', msg: '' }, '去頭尾空白、轉大寫');
  ok(!MC('').ok && !MC('   ').ok && !MC(null).ok, '空白／全空白／null ⇒ 擋');
  eq(MC('A04 10').msg, '原廠編號中間不能有空白', '中間有空白 ⇒ 擋');
  eq(MC('x'.repeat(41)).ok, false, '太長 ⇒ 擋');

  ok(P.cupBuyoutValidDate('2026-11-30') && !P.cupBuyoutValidDate('2026-11-31') && !P.cupBuyoutValidDate('2026-02-29') && P.cupBuyoutValidDate('2028-02-29') && !P.cupBuyoutValidDate('2026/11/30') && !P.cupBuyoutValidDate(''), '編制日檢查');
  eq(P.cupBuyoutMonthOptions('2026-11-30'), ['2026-09', '2026-10', '2026-11', '2026-12'], '帳月 −2～+1');
  eq(P.cupBuyoutMonthOptions('2026-01-05'), ['2025-11', '2025-12', '2026-01', '2026-02'], '跨年往前');
  eq(P.cupBuyoutMonthOptions('2026-12-31'), ['2026-10', '2026-11', '2026-12', '2027-01'], '跨年往後');
  eq(P.cupBuyoutMonthOptions('2026-11'), [], '編制日不合法 ⇒ 沒有選項');
}

// ── 9. 商城共用小函式：比上月、比率顏色、匯出寫檔，跟抽出前的寫法逐字相同 ──
{
  const sh = between(src, 'CUP-SHARED-PURE-BEGIN', 'CUP-SHARED-PURE-END');
  const Q = new Function('/*' + sh + '*/\nreturn { cupCmpText, cupCmpPpText, cupRateTone, CUP_RATE_TONE_COLOR };')();
  ok(!/document\.|window\.|Store\.|localStorage|__cloud/.test(sh.slice(sh.indexOf('*/') + 2).replace(/\/\/[^\n]*/g, '')), '共用區塊是純函式');
  // 抽出前的寫法（逐字抄自 0593a2c 的 cupRenderProfitBody／renderCoupangTableBody）
  const OLD_cmp = (prevM) => (cur,pv)=>{ const d=cur-pv, pct=pv?(d/Math.abs(pv)*100):null; return '較 '+(+prevM.slice(5,7))+'月 '+(d>=0?'▲':'▼')+(pct!=null?Math.abs(pct).toFixed(1)+'%':'')+' ('+(d>=0?'+':'')+Math.round(d).toLocaleString()+')'; };
  const OLD_pp = (a, b) => { const dd=a-b; return '較上月 '+(dd>=0?'+':'')+dd.toFixed(1)+'pp'; };
  const OLD_color = v => (v*100)>=25?'#10b981':((v*100)<0?'#dc2626':'#374151');
  const nums = [0, 1, -1, 0.5, -0.5, 2.4999, 12556, -12556, 4436.7, 0.0001, 1e7, -3.3333, 100, 99.95, NaN];
  let n = 0; const bad = [];
  ['2026-01', '2026-10', '2026-12'].forEach(pm => nums.forEach(a => nums.forEach(b => { n++; const x = Q.cupCmpText(a, b, pm), y = OLD_cmp(pm)(a, b); if (x !== y) bad.push([pm, a, b, x, y]); })));
  nums.forEach(a => nums.forEach(b => { n++; const x = Q.cupCmpPpText(a, b), y = OLD_pp(a, b); if (x !== y) bad.push(['pp', a, b, x, y]); }));
  [-1, -0.0001, 0, 0.0001, 0.1, 0.2499, 0.24999999, 0.25, 0.2500001, 0.35, 1, 2.5, 0.07 * 3, 0.1 + 0.15].forEach(v => { n++; const x = Q.CUP_RATE_TONE_COLOR[Q.cupRateTone(v)], y = OLD_color(v); if (x !== y) bad.push(['tone', v, x, y]); });
  eq(bad, [], '比上月／pp／比率顏色 ' + n + ' 組輸入跟抽出前逐字相同');
  eq(Q.cupRateTone(null), '', 'null ⇒ 不上色');
  ok(src.includes('const cmpTxt=(cur,pv)=>cupCmpText(cur,pv,prevM);'), '商城 cmpTxt 改呼叫 cupCmpText');
  ok(src.includes('tc.textContent=cupCmpPpText(kpi.rate,pk.rate);'), '商城淨利率比上月改呼叫 cupCmpPpText');
  ok(src.includes('color:${CUP_RATE_TONE_COLOR[cupRateTone(v)]};'), '商城比率顏色改呼叫 cupRateTone');
  ok(src.includes('cupXlsxWrite(aoa, cupShopDisplay(shop), _cupSelMonth[shop]);'), '商城匯出改呼叫 cupXlsxWrite');
  // cupXlsxWrite 跟抽出前一樣：工作表名、檔名（含不合法字元）
  const i = src.indexOf('\nfunction cupXlsxWrite('), body = src.slice(i, src.indexOf('\n}\n', i) + 3);
  const W = new Function('XLSX', body + '\nreturn cupXlsxWrite;');
  const OLD_write = (XLSX, aoa, label, month) => { const ws=XLSX.utils.aoa_to_sheet(aoa); const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '酷澎淨利');
    const safe=String(label).replace(/[\\/:*?"<>|]/g,''); XLSX.writeFile(wb, '酷澎_'+safe+'_'+(month||'')+'_淨利.xlsx'); };
  const fake = log => ({ utils: { aoa_to_sheet: a => ({ a }), book_new: () => ({ s: [] }), book_append_sheet: (wb, ws, nm) => wb.s.push([nm, ws]) }, writeFile: (wb, fn) => log.push(JSON.stringify([wb, fn])) });
  [['好麻吉', '2026-10'], ['玩樂', ''], ['買斷', '2026-11'], ['a/b\\c:d*e?f"g<h>i|j', '2026-09'], ['好麻吉', undefined]].forEach(([l, m]) => {
    const A = [], Bl = []; W(fake(A))([[1, 'x']], l, m); OLD_write(fake(Bl), [[1, 'x']], l, m); eq(A, Bl, 'cupXlsxWrite 跟抽出前一樣：' + l + ' ' + m); });
  ok(/\/\[\\\\\/:\*\?"<>\|\]\/g/.test(body), 'cupXlsxWrite 的檔名過濾字元跟商城原本一樣');
  // #579：第 4 個參數 cols 有傳才設 !cols；沒傳（或空陣列）跟抽出前逐字相同
  { const C = [18, 40].map(w => ({ wch: w }));
    const A = [], Bl = []; W(fake(A))([[1, 'x']], '買斷', '2026-11', C); OLD_write(fake(Bl), [[1, 'x']], '買斷', '2026-11');
    const got = JSON.parse(A[0])[0].s[0][1];
    eq(got['!cols'], C, '#579 有傳 cols ⇒ ws 有 !cols');
    delete got['!cols']; const old = JSON.parse(Bl[0]);
    eq([{ s: [['酷澎淨利', got]] }, JSON.parse(A[0])[1]], old, '#579 有傳 cols ⇒ 除了 !cols 其他跟抽出前一樣');
    [undefined, null, []].forEach(c => { const A2 = [], B2 = []; W(fake(A2))([[1, 'x']], '好麻吉', '2026-11', c); OLD_write(fake(B2), [[1, 'x']], '好麻吉', '2026-11');
      eq(A2, B2, '#579 cols＝' + JSON.stringify(c) + ' ⇒ 跟抽出前逐字相同（沒有 !cols）'); }); }
  ok(src.includes("cupXlsxWrite(aoa, '買斷', month, [18,40,8,12,12,12,10,10,10,10,10,14].map(w=>({wch:w})));"), '#579 買斷匯出傳 12 欄欄寬');
  ok(src.split('\n').filter(l => /cupXlsxWrite\(/.test(l) && !/^function /.test(l)).length === 2, '#579 cupXlsxWrite 只有商城、買斷兩個呼叫點');
  ok(!/\n\s*\}\s*\n/.test(body.slice(0, -3)), '#579 cupXlsxWrite 本體沒有單獨一行的 }');
}

// ── 10. 塊 3：KPI 從帳單帶入（coupangBuyoutKpiFromBill）＋接線的靜態檢查 ──
{
  const B = parse(SAMPLE);
  const bill = P.cupBuyoutBillRecord(B, { billDate: '2026-11-30', file: 'template_119609.xlsx', at: 1, by: 'x' });
  const map = {}; Object.keys(P.CUP_BUYOUT_MAP_SEED).forEach(k => { map[k] = { origin: P.CUP_BUYOUT_MAP_SEED[k] }; });
  const cost = { 'A04-10': 230, 'H360-01': 55, 'H154-01': 80, 'H381-06': 53, 'H381-07': 54 };
  const doc = { schema: 1, bills: { '2026-11': bill }, map };
  const r = P.coupangBuyoutKpiFromBill('2026-11', doc, cost);
  ok(r.ok, '11 月可以帶入', JSON.stringify(r).slice(0, 300));
  eq([r.qty, r.rev, r.cost, r.fee], [7, 13184, 8120, 0], '11 月：qty＝PO 7 張、rev＝含稅 13,184、cost 8,120、fee 0');
  eq([r.billNo, r.billDate, r.untaxed, r.tax, r.skuCount, r.units, r.missing], ['119609', '2026-11-30', 12556, 628, 5, 91, []], '11 月附帶資訊（稅 628 不寫、只顯示）');
  ok(!('tax' in r && r.taxWrite), '結果沒有要寫的稅金欄位');
  const nb = P.coupangBuyoutKpiFromBill('2026-10', doc, cost);
  eq([nb.ok, nb.noBill, nb.missing], [false, true, []], '沒有帳單的月份（2026-10）⇒ noBill');
  eq(P.coupangBuyoutKpiFromBill('2026-11', null, cost).noBill, true, '文件不存在 ⇒ noBill');
  eq(P.coupangBuyoutKpiFromBill('2026-11', { bills: { '2026-11': null } }, cost).noBill, true, '帳月是 null ⇒ noBill');
  eq(P.coupangBuyoutKpiFromBill('constructor', doc, cost).noBill, true, '原型鏈上的名字不算帳單');
  const cn = P.coupangBuyoutKpiFromBill('2026-11', doc, {});
  eq([cn.ok, cn.costNotReady], [false, true], '成本表空的 ⇒ costNotReady（不當成全部缺成本）');
  eq(P.coupangBuyoutKpiFromBill('2026-11', doc, null).costNotReady, true, '成本表 null ⇒ costNotReady');
  // 缺對照：拿掉一筆對照
  const m2 = Object.assign({}, map); delete m2['522244896538351'];
  const r2 = P.coupangBuyoutKpiFromBill('2026-11', { bills: doc.bills, map: m2 }, cost);
  eq([r2.ok, r2.missing.map(x => [x.sku, x.why, x.qty])], [false, [['522244896538351', '缺對照', 15]]], '缺對照 ⇒ 不能帶入、列出 SKU');
  ok(!('rev' in r2) && !('cost' in r2) && !('qty' in r2) && !('fee' in r2), '缺對照時不給任何數字（不部分帶入）');
  // 缺成本：對照到成本表沒有的編號
  const m3 = Object.assign({}, map, { '522244896536552': { origin: 'ZZ-999' } });
  const r3 = P.coupangBuyoutKpiFromBill('2026-11', { bills: doc.bills, map: m3 }, cost);
  eq([r3.ok, r3.missing.map(x => [x.sku, x.why, x.origin])], [false, [['522244896536552', '缺成本', 'ZZ-999']]], '缺成本 ⇒ 不能帶入、列出 SKU 與原廠編號');
  ok(/有 1 個 SKU 缺對照或缺成本/.test(r3.why), '缺的訊息');
  // 兩種都缺
  const r4 = P.coupangBuyoutKpiFromBill('2026-11', { bills: doc.bills, map: Object.assign({}, m3, { '522244896538351': undefined }) }, cost);
  eq(r4.missing.length, 2, '兩種都缺 ⇒ 列 2 筆');
  // 不動輸入
  const before = JSON.stringify(doc); P.coupangBuyoutKpiFromBill('2026-11', doc, cost); eq(JSON.stringify(doc), before, '不改輸入的文件');

  // 接線（靜態）：買斷不進商城清單；有自己的常數、快照、還原；商城還原不碰買斷格
  ok(src.includes("const KPI_COUPANG_PROFIT_SHOP={'商城-好麻吉':'麻吉','商城-露營館':'露營館'};"), 'KPI_COUPANG_PROFIT_SHOP 沒有加買斷');
  ok(/const KPI_COUPANG_BUYOUT_SHOP='酷澎買斷';/.test(src), 'KPI_COUPANG_BUYOUT_SHOP');
  ok(/const KPI_COUPANG_BUYOUT_AUTO_FIELDS=\['qty','rev','cost','fee'\];/.test(src), '只帶入 qty／rev／cost／fee（不寫稅金）');
  ok(src.includes("['snapshots',month,'preAutofillCoupangBuyout']"), '帶入前快照 preAutofillCoupangBuyout');
  ok(/function __kpiCoupangBuyoutRestore\(/.test(src) && /function __kpiCoupangRestore\(/.test(src), '兩支還原工具都在');
  ok(/skip:_kpiIsCupBuyCell/.test(src) && /skip:p=>!_kpiIsCupBuyCell\(p\)/.test(src), '商城還原略過買斷格、買斷還原只動買斷格');
  ['kpiCoupangBuyoutAutoFill', 'kpiCoupangBuyoutGoFix', '__kpiCoupangBuyoutRestore', '__kpiCoupangBuyoutAutoSnap', 'coupangBuyoutKpiFromBill']
    .forEach(n => { const i = src.indexOf('kpiCoupangAutoFill,__kpiCoupangRestore,'); ok(i > 0 && src.slice(i, src.indexOf(String.fromCharCode(10), i)).includes(',' + n + ','), '掛到 window：' + n); });
  ok(src.includes('items.push({ buyout:true, month:m });') && /function cupOvBuyCardHTML\(month, spanCls\)/.test(src), '酷澎總表買斷卡帶月份');
  ok(/本月沒有買斷帳單/.test(src), '總表：沒有帳單的文字');
}

// ── 7. 本機防護計數要同步改 ──
ok(/37 個物件 \/ 58 個寫入方法/.test(fs.readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8')), 'CLAUDE.md 寫 37 個物件 / 58 個寫入方法');

console.log((fail ? '❌' : '✅') + ' coupang-buyout：' + pass + ' 通過、' + fail + ' 失敗');
process.exit(fail ? 1 : 0);
