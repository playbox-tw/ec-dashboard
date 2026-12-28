// 洞察表每週保存曝光、點擊率、轉換率（2026-12-23）：node scripts/insight-weekly-perf.test.cjs
//   抽 js/pages/marketing.js 的 INS-WP-PURE（連同 INS-4W-PURE、清除計畫、單檔上限）驗上傳、推週、清除、匯出的每一種情況。
//   資料全是合成的，輸入一律先凍結（被改到就丟錯）；不碰瀏覽器、不碰雲端。
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const mk = read('js/pages/marketing.js'), fb = read('js/firebase.js');
const between = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('找不到 ' + a); if (src.indexOf(a, i + 1) >= 0) throw new Error('標記重複 ' + a); return src.slice(i, j + b.length); };
const block = n => between(mk, `/* ═══ ${n}-BEGIN`, `/* ═══ ${n}-END ═══ */`);
const warns = [];
const P = new Function('console', [block('INS-WP-PURE'), block('INS-4W-PURE'), block('INS-SLIM-PURE'), block('INS-DOC-CAP-PURE'), between(mk, 'const INS_CLEAR_PIECES', '\n}\n')].join('\n')
  + '\nreturn { insWpPack, insWpUnpack, insWpGuess, insWpFilePeriod, insWpPerfPeriod, insWpKeepPerf, insWpSalesPlan, insWpPerfPlan, insWpPerfApply, insWpDropPack, insWpClearNote, insWpShopCheck, ins4wWeeks, ins4wDataSheet, _insWeeksStripCost, _insClearPiecePlan, insDocCapCheckAll, _insUploadErrMsg, _insStopErr };')({ warn: m => warns.push(m) });
const M = new Function(between(fb, '// PROFIT_DOC_MEASURE_BEGIN', '// PROFIT_DOC_MEASURE_END') + '\nreturn { profitDocMeasure };')();
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const fz = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(fz); } return o; };
const T = { explosion: 50, growth: 10, drop: -10, heavyDrop: -50, ctrMin: 3, weakConvMin: 1, weakConvMax: 3, lowConvMin: 3, lowConvMax: 6 };
const tw = s => Date.parse(s + ':00+08:00');
// 每週用起日命名：wk('12/14') ＝ 12/14–12/20 那一週
const add = (d, k) => { const [y, m, x] = d.split('/').map(Number), e = new Date(Date.UTC(y, m - 1, x + k)); return e.toISOString().slice(0, 10).replace(/-/g, '/'); };
const full = d => (d.length === 5 ? '2026/' + d : d);
const pr = (code, revenue) => ({ code, name: '名' + code, revenue, profit: 1, qty: 1, stock: 5, demand: 2 });
const wk = (d, x) => { const f = full(d), t = add(f, 7); return Object.assign({ products: [pr('A', 100), pr('B', 50)], period: `${f} – ${t}`, periodKey: (f + t).replace(/\D/g, ''), rawRows: 2, uploadedAt: 1, uploadedBy: 'u' }, x); };
const by = k => ({ 1: { impressions: 1000 + k, clicks: 9, ctr: 0.0418, convRate: 0.02 }, 2: { impressions: k, clicks: 1, ctr: 0.5, convRate: 0 } });
const per = d => ({ from: full(d), to: add(full(d), 6) });
const pk = (d, k) => P.insWpPack(by(k), Object.assign({ uploadedAt: 7, uploadedBy: 'k', fileName: 'f' }, per(d)));
const perf = (d, k, x) => Object.assign({ byShopeeId: by(k), rawRows: 2, uploadedAt: 7, uploadedBy: 'k', fileName: 'f' }, per(d), x);
const oldPerf = (at, k) => ({ byShopeeId: by(k), rawRows: 2, uploadedAt: tw(at), uploadedBy: 'k' });   // 舊分頁／上線前傳的：沒有期間
const packs = ws => ws.map(w => (w ? w.period.slice(5, 10) + '=' + (w.perfPack ? P.insWpUnpack(w.perfPack).byId[2].impressions : '-') : null));
const fileOf = d => { const p = per(d); return `parentskudetail.${p.from.replace(/\//g, '')}_${p.to.replace(/\//g, '')}.xlsx`; };
// 模擬上傳商品表現：回 { weeks, perf, plan, wrote }
const upPerf = (weeks, cur, name, k, now) => {
  fz(weeks); fz(cur); const p = P.insWpFilePeriod(name, now || tw('2026-12-21T09:00')), plan = P.insWpPerfPlan(weeks, cur, p);
  if (plan.kind === 'block') return { weeks, perf: cur, plan, wrote: [] };
  const r = P.insWpPerfApply(weeks, cur, plan, fz({ byShopeeId: by(k), rawRows: 2, from: p.from, to: p.to, fileName: name, uploadedAt: 7, uploadedBy: 'k' }));
  return { weeks: r.weeks || weeks, perf: r.perf || cur, plan, wrote: [r.weeks && 'weeks', r.perf && 'perf'].filter(Boolean) };
};
const upSales = (weeks, slot, d, cur, x) => { fz(weeks); fz(cur); return P.insWpSalesPlan(weeks, slot, fz(wk(d, x)), cur); };

// ── 打包／解開 ──
{ const p = pk('12/14', 5);
  eq(Object.keys(p), ['v', 'from', 'to', 'uploadedAt', 'uploadedBy', 'fileName', 'rows'], '欄位');
  eq([p.v, p.from, p.to, p.rows], [1, '2026/12/14', '2026/12/20', '1,1005,0.0418,0.02;2,5,0.5,0'], '內容、迄日含當天');
  eq(P.insWpUnpack(fz(p)), { from: '2026/12/14', to: '2026/12/20', byId: { 1: { impressions: 1005, ctr: 0.0418, convRate: 0.02 }, 2: { impressions: 5, ctr: 0.5, convRate: 0 } } }, '解開');
  eq(P.insWpPack({ 9: { impressions: 3, ctr: 0.12345678, convRate: 1 / 3 } }, per('12/14')).rows, '9,3,0.123457,0.333333', '四捨五入到 6 位');
  eq(P.insWpPack({ 9: { impressions: 3, ctr: 0.000001, convRate: 0.0000001 } }, per('12/14')).rows, '9,3,0.000001,0', '很小的數字不會變成科學記號');
  eq(P.insWpPack({ 9: { impressions: undefined, ctr: NaN } }, per('12/14')).rows, '9,0,0,0', '缺值當 0');
  eq([P.insWpPack({}, per('12/14')), P.insWpPack(null, per('12/14'))], [null, null], '0 個商品不打包');
  warns.length = 0; eq([P.insWpUnpack(undefined), P.insWpUnpack(null), warns.length], [null, null, 0], '沒有這個欄位：不警告');
  const bad = [{}, 'x', 5, { ...p, v: 2 }, { ...p, from: '2026/13/01' }, { ...p, to: undefined }, { ...p, rows: '' }, { ...p, rows: { 1: 1 } }, { ...p, rows: '1,2,3' }, { ...p, rows: '1,a,0,0' }, { ...p, rows: '1,2,,0' }, { ...p, rows: p.rows + ';' }, { ...p, rows: ',1,0,0' }];
  eq(bad.map(P.insWpUnpack), bad.map(() => null), '壞掉的都回沒有資料'); eq(warns.length, bad.length, '每一個都有警告、不丟錯'); }

// ── 期間判斷 ──
const fp = (name, at) => { const r = P.insWpFilePeriod(name, tw(at || '2026-12-21T09:00')); return [r.from, r.to, r.guess]; };
eq(fp('parentskudetail.20261214_20261220.xlsx'), ['2026/12/14', '2026/12/20', false], '檔名有期間');
eq(fp('parentskudetail.20261228_20270103 (2).xlsx'), ['2026/12/28', '2027/01/03', false], '跨年、重複下載的檔名');
eq(fp('parentskudetail.xlsx'), ['2026/12/14', '2026/12/20', true], '週一上傳 ⇒ 上一週');
eq(['2026-12-20T23:59', '2026-12-21T00:00', '2026-12-27T23:59', '2026-12-28T00:00'].map(t => fp('a.xlsx', t)[0]), ['2026/12/07', '2026/12/14', '2026/12/14', '2026/12/21'], '以台灣日期換週；週日當天那一週還沒結束');
eq(fp('a.xlsx', '2027-01-05T09:00'), ['2026/12/28', '2027/01/03', true], '跨年推算'); eq(fp('a.xlsx', '2026-12-02T09:00'), ['2026/11/23', '2026/11/29', true], '跨月推算');
eq(['20261301_20261307.xlsx', '120261214_20261220.xlsx', '', undefined].map(x => fp(x)[2]), [true, true, true, true], '不是日期的 8 碼當作沒有期間');
eq([P.insWpPerfPeriod(perf('12/14', 1)), P.insWpPerfPeriod(oldPerf('2026-12-14T09:13', 1))], [per('12/14'), per('12/07')], 'perf 的期間：有記就用、沒記用上傳日推算');
eq([P.insWpPerfPeriod(null), P.insWpPerfPeriod({ byShopeeId: {}, uploadedAt: 'x' }), P.insWpPerfPeriod(perf('12/14', 1, { to: '2026/12/31' }))], [null, null, null], '沒有／時間不明／不是一週 ⇒ 不屬於任何一週');

// ── 上傳商品表現：每一種情況 ──
const base = () => [wk('12/14'), wk('12/07', { perfPack: pk('12/07', 2) }), wk('11/30'), wk('11/23', { perfPack: pk('11/23', 4) })];
{ const r = upPerf(base(), perf('12/07', 2), fileOf('12/14'), 1);
  eq([r.plan.kind, r.wrote, packs(r.weeks), r.perf.from, r.perf.to, r.perf.fileName], ['newest', ['weeks', 'perf'], ['12/14=1', '12/07=2', '11/30=-', '11/23=4'], '2026/12/14', '2026/12/20', fileOf('12/14')], '最新那週：兩個都寫');
  eq(r.weeks[0].perfPack.fileName, fileOf('12/14'), 'perfPack 記檔名'); eq(/存到 12\/14–12\/20 這一週/.test(r.plan.text), true, '寫清楚存到哪一週');
  eq(/依上傳日推算/.test(upPerf(base(), null, 'a.xlsx', 1).plan.text), true, '推算的要標示'); }
{ const cur = perf('12/14', 1), r = upPerf(base(), cur, fileOf('11/30'), 3);
  eq([r.plan.kind, r.plan.text, r.wrote, packs(r.weeks), r.perf === cur], ['older', '補 11/30–12/06 的資料，不影響目前畫面', ['weeks'], ['12/14=-', '12/07=2', '11/30=3', '11/23=4'], true], '較舊的週：只寫那一週、perf 不動');
  const again = upPerf(base(), cur, fileOf('12/07'), 9); eq([packs(again.weeks)[1], again.plan.extra.length], ['12/07=9', 1], '重傳同一週：換掉、有說明'); }
{ const r = upPerf(base(), perf('12/14', 1), fileOf('12/21'), 5);
  eq([r.plan.kind, r.wrote, packs(r.weeks)[0], r.perf.from], ['newer', ['weeks', 'perf'], '12/14=1', '2026/12/21'], '比最新週還新：更新 perf；被換掉的那份先補進 12/14');
  eq(upPerf([wk('12/14', { perfPack: pk('12/14', 1) })], perf('12/14', 1), fileOf('12/21'), 5).wrote, ['perf'], '最新週已經有保存的 ⇒ 只寫 perf');
  eq(upPerf([], null, fileOf('12/14'), 5).wrote, ['perf'], '還沒有任何銷售 ⇒ 只寫 perf'); }
{ const r = upPerf(base(), null, fileOf('11/16'), 5); eq([r.plan.kind, r.wrote, /最舊一週（11\/23–11\/29）還舊，沒有寫入/.test(r.plan.text)], ['block', [], true], '比最舊那週還舊 ⇒ 擋');
  const gap = upPerf([wk('12/14'), null, wk('11/30')], null, fileOf('12/07'), 5); eq([gap.plan.kind, gap.wrote, /沒有 12\/07–12\/13 這一週，沒有寫入/.test(gap.plan.text)], ['block', [], true], '中間缺那一週 ⇒ 擋');
  eq(upPerf(base(), null, 'x.20261216_20261222.xlsx', 5).plan.kind, 'block', '7 天但跟最新週重疊、對不起來 ⇒ 擋'); }
{ const r = upPerf(base(), perf('12/07', 2), 'p.20261201_20261220.xlsx', 5);
  eq([r.plan.kind, r.plan.red, r.plan.text, r.wrote], ['notweek', true, '檔名是 2026/12/01～2026/12/20，不是一週', ['perf']], '不是一週：標紅、只寫 perf');
  eq(packs(upSales(r.weeks, 0, '12/21', r.perf).weeks), ['12/21=-', '12/14=-', '12/07=2', '11/30=-'], '不是一週的 perf 之後不會被放進任何一週');
  const e = P.ins4wDataSheet(P.ins4wWeeks(r.weeks), { byCode: { A: { id: '1' } } }, r.perf, T); eq(e.missing[0], '12/14–12/20', '匯出也不會拿它當最新週');
  eq(upPerf([wk('12/14')], perf('12/14', 1), 'p.20261201_20261220.xlsx', 5).weeks[0].perfPack.rows, pk('12/14', 1).rows, '原本 perf 是最新週的、還沒保存 ⇒ 先補進去再換'); }
{ const r = upPerf([wk('12/07')], perf('12/14', 1), fileOf('12/07'), 5); eq([r.perf.from, r.plan.extra.some(t => /12\/14–12\/20 商品表現還在等銷售排行，會被這份換掉/.test(t))], ['2026/12/07', true], '會換掉還在等銷售的那一份 ⇒ 要講'); }
eq(P._insUploadErrMsg(P._insStopErr('這份檔案沒有讀到任何商品，沒有寫入')), '這份檔案沒有讀到任何商品，沒有寫入', '0 個商品的原句不冠「解析失敗」');

// ── 上傳銷售排行 ──
const four = () => [wk('12/14', { perfPack: pk('12/14', 1) }), wk('12/07', { perfPack: pk('12/07', 2) }), wk('11/30', { perfPack: pk('11/30', 3) }), wk('11/23', { perfPack: pk('11/23', 4) })];
{ const r = upSales(four(), 0, '12/21', perf('12/14', 1)); eq([r.shifted, packs(r.weeks)], [true, ['12/21=-', '12/14=1', '12/07=2', '11/30=3']], '推週：跟著那一週走、最多 4 週'); }
{ const r = upSales(four(), 0, '12/14', perf('12/14', 9), { rawRows: 77 }); eq([r.shifted, packs(r.weeks), r.weeks[0].rawRows], [false, ['12/14=1', '12/07=2', '11/30=3', '11/23=4'], 77], '重傳同一週：保留原有的'); }
[1, 2].forEach(s => { const d = ['', '12/07', '11/30'][s], r = upSales(four(), s, d, perf('12/14', 1), { rawRows: 77 }); eq([packs(r.weeks), r.weeks[s].rawRows], [packs(four()), 77], `第 ${s + 1} 格重傳同一週也保留`); });
eq(packs(upSales([wk('12/14')], 2, '11/30', oldPerf('2026-12-07T09:00', 6)).weeks), ['12/14=-', null, '11/30=6'], '別的格也會放進剛好是那一週的 perf');
eq(packs(upSales([wk('12/14'), wk('12/07')], 0, '12/21', oldPerf('2026-12-21T09:00', 6)).weeks), ['12/21=-', '12/14=6', '12/07=-', null], '舊分頁／上線前傳的（沒有期間）：推之前先補進原本最新那週');
eq(packs(upSales([wk('12/14')], 0, '12/21', oldPerf('2026-12-28T09:00', 6)).weeks), ['12/21=6', '12/14=-', null, null], '舊分頁先傳商品表現、再傳銷售：放進新的一週');
eq(packs(upSales([wk('12/14')], 0, '12/21', perf('12/21', 6)).weeks), ['12/21=6', '12/14=-', null, null], '先傳商品表現（有期間）再傳銷售');
eq(upSales([wk('12/14')], 0, '12/21', { byShopeeId: {}, uploadedAt: tw('2026-12-21T09:00') }).weeks[1].perfPack, undefined, '0 個商品的 perf 不會補成空的');
eq(packs(upSales([wk('2026/12/28', { perfPack: pk('2026/12/28', 1) })], 0, '2027/01/04', perf('2027/01/04', 2)).weeks), ['01/04=2', '12/28=1', null, null], '跨年');
{ const r = P.insWpSalesPlan(fz([wk('12/14', { perfPack: pk('12/14', 1) })]), 0, fz({ products: [], period: '', periodKey: 'wk-1' }), fz(perf('12/14', 1))); eq([packs(r.weeks.slice(1)), 'perfPack' in r.weeks[0]], [['12/14=1', null, null], false], '期間讀不出來的銷售：不放、舊週不受影響'); }
// 兩種順序結果相同（包含上線後第一次：原本的 perf 沒有期間、週次也還沒有 perfPack）
{ const start = () => [[wk('12/07'), wk('11/30')], oldPerf('2026-12-14T09:13', 2)];
  const [w1, p1] = start(), a = upSales(w1, 0, '12/14', p1), r1 = upPerf(a.weeks, p1, fileOf('12/14'), 1);
  const [w2, p2] = start(), b = upPerf(w2, p2, fileOf('12/14'), 1), r2 = upSales(b.weeks, 0, '12/14', b.perf);
  eq([r2.weeks, b.perf], [r1.weeks, r1.perf], '先銷售後表現＝先表現後銷售'); eq(packs(r1.weeks), ['12/14=1', '12/07=2', '11/30=-', null], '舊週的曝光還在'); }
// ✕ 清掉「上週」再傳新的一週
{ const cleared = P._insClearPiecePlan('維克', 'sales', fz(four()), ['維克'], fz(perf('12/14', 1)))[0].value; eq(cleared[0], null, '清掉上週');
  const r = upSales(cleared, 0, '12/21', perf('12/14', 1)); eq([r.shifted, packs(r.weeks)], [false, ['12/21=-', '12/07=2', '11/30=3', '11/23=4']], '✕ 後傳新週：不會放到舊週的曝光');
  eq(packs(upSales(cleared, 0, '12/21', oldPerf('2026-12-21T09:00', 1)).weeks)[0], '12/21=-', '✕ 後傳新週：沒記期間的 perf 也不會放錯');
  eq(packs(upSales(cleared, 0, '12/14', perf('12/14', 1)).weeks)[0], '12/14=1', '✕ 後重傳同一週：放回來'); }
// 拿掉舊週 cost 的那一步不會弄丟 perfPack
eq(packs(P._insWeeksStripCost(fz([wk('12/14', { perfPack: pk('12/14', 1), products: [Object.assign(pr('A', 1), { cost: 3 })] })]))), ['12/14=1'], '_insWeeksStripCost 保留 perfPack');

// ── 清除商品表現 ──
{ const ops = P._insClearPiecePlan('維克', 'perf', fz(four()), ['維克'], fz(perf('12/14', 1)));
  eq(ops.map(o => o.key), ['ec.insight_維克_perf', 'ec.insight_維克_weeks'], '清 perf＋那一週'); eq([ops[0].value, packs(ops[1].value), 'perfPack' in ops[1].value[0]], [null, ['12/14=-', '12/07=2', '11/30=3', '11/23=4'], false], '其他週不動');
  eq(P._insClearPiecePlan('維克', 'perf', fz(four()), ['維克'], fz(perf('12/21', 1))).length, 1, 'perf 不屬於任何一週 ⇒ 只清 perf');
  eq(P._insClearPiecePlan('維克', 'perf', fz(four()), ['維克'], fz(perf('12/14', 1, { to: '2026/12/31' }))).length, 1, '不是一週的 perf ⇒ 只清 perf');
  eq(P._insClearPiecePlan('維克', 'perf', fz([wk('12/14')]), ['維克'], fz(perf('12/14', 1))).length, 1, '那一週沒有 perfPack ⇒ 不多寫');
  eq(P._insClearPiecePlan('維克', 'perf', undefined, ['維克']), [{ key: 'ec.insight_維克_perf', value: null }], '沒給 weeks／perf 照舊');
  eq(['perf', 'sales', 'master'].map(x => P.insWpClearNote(x, fz(four()), fz(perf('12/14', 1)))), ['12/14–12/20 這一週保存的曝光、點擊率、轉換率也會一起清掉，其他週不動。', '這一週保存的曝光、點擊率、轉換率也會一起清掉。', ''], '確認視窗說明'); }

// ── 匯出 ──
const master = fz({ byCode: { A: { id: '1' }, B: { id: '2' }, C: { id: '3' } } }), K = ['營收', '淨利', '銷量', '可用庫存', '曝光', '點擊率', '轉換率'];
const sheet = (ws, pf) => P.ins4wDataSheet(P.ins4wWeeks(fz(ws)), master, fz(pf), T);
{ const ws = four(); ws[1].products = [pr('A', 100), pr('C', 9)]; delete ws[2].perfPack;
  const s = sheet(ws, perf('12/14', 99));
  eq(s.header, ['編號', '名稱', '標籤'].concat(...['12/14–12/20', '12/07–12/13', '11/30–12/06', '11/23–11/29'].map(l => K.map(k => l + ' ' + k))), '每週 7 欄、由新到舊、欄名都帶期間');
  eq([s.fmts.length, s.fmts.slice(3, 10)], [31, ['#,##0', '#,##0', '#,##0', '#,##0', '#,##0', '0.00%', '0.00%']], '格式');
  eq(s.rows.map(r => r[0]), ['A', 'B', 'C'], '列順序照舊'); eq(s.missing, ['11/30–12/06'], '缺的週次');
  eq(s.rows[0].slice(3, 10), [100, 1, 1, 3, 1001, 0.0418, 0.02], '最新週用自己的 perfPack，不是 perf');
  eq(s.rows[1].slice(10, 17), [null, null, null, null, 2, 0.5, 0], '有曝光、沒有銷售列：銷售留空、曝光照填');
  eq(s.rows[2].slice(10, 17), [9, 1, 1, 3, null, null, null], '有 perfPack 但找不到商品 ⇒ 留空'); eq(s.rows[0].slice(17, 24), [100, 1, 1, 3, null, null, null], '沒有 perfPack 的週留空，不填 0'); }
{ const nw = () => [wk('12/14'), wk('12/07')], imp = pf => { const s = sheet(nw(), pf); return [s.rows[0][7], s.missing.length]; };
  eq([imp(perf('12/14', 5)), imp(perf('12/07', 5)), imp(oldPerf('2026-12-21T00:01', 5)), imp(oldPerf('2026-12-20T23:59', 5)), imp(null), imp({ byShopeeId: {}, uploadedAt: tw('2026-12-21T09:00') })],
    [[1005, 1], [null, 2], [1005, 1], [null, 2], [null, 2], [null, 2]], '最新週沒有 perfPack：期間相同才用；沒期間看上傳日；0 個商品算沒有');
  warns.length = 0; const s = sheet([wk('12/14', { perfPack: { v: 1, rows: 'x' } }), wk('12/07', { perfPack: 'bad' })], null); eq([s.missing.length, s.rows.length, warns.length], [2, 2, 2], 'perfPack 壞掉：留空、警告、不丟錯');
  eq(sheet([wk('12/14', { perfPack: pk('12/07', 5) })], null).missing.length, 1, 'perfPack 的期間跟那一週不同 ⇒ 不用'); }
{ const tag = ws => sheet(ws, null).rows.map(r => r[2]); eq(tag([wk('12/14', { perfPack: pk('12/14', 1) }), wk('12/07')]), ['弱轉換', '零轉換'], '標籤用最新週的點擊率、轉換率'); eq(tag([wk('12/14'), wk('12/07', { perfPack: pk('12/07', 1) })]), ['', ''], '標籤不會用舊週的'); }

// ── 單檔上限：weeks 與 perf 一起換，用兩個都換掉之後的大小 ──
{ const doc = { 'ec.insight_維克_weeks': base(), 'ec.insight_維克_perf': perf('12/07', 2), 'ec.insight_維克_notes': { A: { text: '備註' } } }, LIMIT = 1048576;
  const meas = (shop, key, value) => ({ bytes: M.profitDocMeasure(Object.assign({}, doc, { [key]: value }), 'app/insight_' + shop).bytes, limit: LIMIT });
  const w = { shop: '維克', key: 'ec.insight_維克_weeks', value: four() }, p = { shop: '維克', key: 'ec.insight_維克_perf', value: perf('12/14', 1, { pad: 'x'.repeat(500) }) };
  const want = M.profitDocMeasure(Object.assign({}, doc, { [w.key]: w.value, [p.key]: p.value }), 'app/insight_維克').bytes;
  const r = P.insDocCapCheckAll([w, p], meas, 0.95); eq(r.results.map(x => x.bytes), [want, want], '合計跟真的兩個都換掉一樣大');
  const one = [w, p].map(c => meas(c.shop, c.key, c.value).bytes), lim = Math.ceil((Math.max(...one) + want) / 2);
  eq([[w], [p], [w, p]].map(c => !!P.insDocCapCheckAll(c, (...a) => ({ bytes: meas(...a).bytes, limit: lim }), 1).blocked), [false, false, true], '分開量都過、合起來超過 ⇒ 擋');
  eq(P.insDocCapCheckAll([w, p], () => null, 0.95).unmeasured.length, 2, '量不到 ⇒ 放行（同單筆）'); }

// ── 傳錯通路檢查（2026-12-28）──
{ const ms = (from, len) => ({ byCode: Object.fromEntries(Array.from({ length: len }, (_, i) => ['C' + (from + i), { id: i % 2 ? from + i : ' ' + (from + i) + ' ' }])) });   // id 有數字、有前後空白
  const M4 = fz({ 玩樂: ms(1000, 100), 好麻吉: ms(2000, 100), 森之旅: ms(3000, 100), 維克: ms(4000, 100) });
  const ids = (from, len) => Array.from({ length: len }, (_, i) => String(from + i)), ck = (x, m, s) => { const r = P.insWpShopCheck(fz(x), m, s); return [r.kind, r.pct, r.other]; };
  eq(ck(ids(4000, 100), M4, '維克'), ['ok', 100, ''], '對的檔'); eq(ck([...ids(4000, 90), ...ids(9000, 10)], M4, '維克'), ['ok', 90, ''], '有新商品母表還沒有 ⇒ 照樣通過');
  eq(ck(ids(1000, 100), M4, '維克'), ['block', 0, '玩樂'], '12/28 的情況：玩樂的檔傳到維克 ⇒ 擋下並講出是玩樂');
  for (const [s, f] of [['玩樂', 1000], ['好麻吉', 2000], ['森之旅', 3000], ['維克', 4000]]) for (const t of Object.keys(M4)) eq(ck(ids(f, 100), M4, t), t === s ? ['ok', 100, ''] : ['block', 0, s], `${s} 的檔傳到 ${t}`);
  eq(ck([...ids(4000, 50), ...ids(9000, 50)], M4, '維克'), ['ok', 50, ''], '剛好一半 ⇒ 通過'); eq(ck([...ids(4000, 49), ...ids(9000, 51)], M4, '維克'), ['warn', 49, ''], '不到一半、也不像別家 ⇒ 標紅，可以繼續');
  eq(ck(ids(9000, 100), M4, '維克'), ['warn', 0, ''], '四家都對不起來 ⇒ 標紅');
  eq(ck(ids(1000, 100), { 玩樂: null, 維克: M4.維克 }, '維克'), ['warn', 0, ''], '別家母表還沒載入 ⇒ 說不出是哪家，仍然標紅'); eq(ck(ids(4000, 100), { 維克: null, 玩樂: M4.玩樂 }, '維克'), ['none', null, ''], '這家還沒有母表 ⇒ 不擋不標');
  eq(ck(ids(1000, 100), { 維克: { byCode: {} }, 玩樂: M4.玩樂 }, '維克'), ['block', null, '玩樂'], '這家母表是空的、但確定是別家 ⇒ 擋下'); eq(ck([], M4, '維克'), ['none', null, ''], '沒有商品');
  const b = P.insWpShopCheck(ids(1000, 100), M4, '維克').text; eq(b.includes('「玩樂」的檔案') && b.includes('「維克」') && b.includes('沒有寫入'), true, '訊息講清楚是哪家、有沒有寫入'); }

// ── 接線 ──
{ const s = between(mk, "const perfInput = document.getElementById('insight-perf-upload');", '    // 整月商品表現（健檢用）');
  const at = x => { const i = s.indexOf(x); assert.ok(i >= 0, '找不到 ' + x); return i; };
  eq(at("plan.kind === 'block'") < at('confirmUpload(') && at('沒有讀到任何商品') < at('_insDocCapGuardAll(writes)') && at('_insDocCapGuardAll(writes)') < at('Store.set(w.key, w.value)'), true, '擋下在確認前、0 筆與上限在寫入前');
  eq(at('insWpShopCheck(') < at("check.kind === 'block'") && at("check.kind === 'block'") < at('confirmUpload(') && at('confirmUpload(') < at('Store.set(w.key'), true, '通路檢查在確認視窗與寫入之前');
  eq((s.match(/Store\.set\(/g) || []).length, 1, '只有一個寫入點');
  eq(/insWpSalesPlan\(Store\.get\(sKey\('weeks'\)/.test(mk) && /INSIGHT_SHOPS, Store\.get\(k2\('perf'\), null\)\)/.test(mk), true, '銷售上傳、清除都接上');
  eq(/Store\.|document\.|Date\.now|localStorage/.test(block('INS-WP-PURE').replace(/\/\/.*$/gm, '')), false, '純函式不碰 Store／DOM／時間'); }
console.log(`insight-weekly-perf：${n} 項通過`);
