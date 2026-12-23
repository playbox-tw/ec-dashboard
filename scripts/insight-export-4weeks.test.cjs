// 洞察表「匯出四週資料」（2026-12-23）：node scripts/insight-export-4weeks.test.cjs
//   抽 js/pages/marketing.js 的 INS-4W-PURE 驗核心邏輯；標籤另外抽畫面（renderInsightTabHtml）的 calcGrowth＋classifyMetrics 逐格比對。
//   資料全是合成的；不碰瀏覽器、不碰雲端。
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const mk = fs.readFileSync(path.join(__dirname, '..', 'js/pages/marketing.js'), 'utf8').replace(/\r\n/g, '\n');
const between = (a, b) => { const i = mk.indexOf(a), j = mk.indexOf(b, i); if (i < 0 || j < 0) throw new Error('找不到 ' + a); if (mk.indexOf(a, i + 1) >= 0) throw new Error('標記重複 ' + a); return mk.slice(i, j + b.length); };
const pure = between('/* ═══ INS-4W-PURE-BEGIN', '/* ═══ INS-4W-PURE-END ═══ */');
const wpPure = between('/* ═══ INS-WP-PURE-BEGIN', '/* ═══ INS-WP-PURE-END ═══ */');   // 每週曝光的解開函式（情況測試在 insight-weekly-perf.test.cjs）
const P = new Function(wpPure + pure + '\nreturn { ins4wIsDate, ins4wPeriod, ins4wHasData, ins4wWeeks, ins4wPerfState, ins4wTag, ins4wDataSheet, ins4wAdjRange, ins4wNoteKey, ins4wPeriodText, ins4wByText, ins4wAdjSheet, ins4wFileName };')();
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const freeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
const T = { explosion: 50, growth: 10, drop: -10, heavyDrop: -50, ctrMin: 3, weakConvMin: 1, weakConvMax: 3, lowConvMin: 3, lowConvMax: 6 };
const pr = (code, revenue, x) => Object.assign({ code, name: '名' + code, revenue, profit: 0, qty: 0, stock: 0, demand: 0 }, x);
const wk = (period, ...products) => ({ period, products });

// ── 期間：迄日減一天、跨月、跨年、閏年、壞格式 ──
eq(P.ins4wPeriod('2026/12/14 – 2026/12/21'), { from: '2026/12/14', last: '2026/12/20', label: '12/14–12/20' }, '一般');
eq(P.ins4wPeriod('2026/11/24 - 2026/12/01').last, '2026/11/30', '跨月');
eq(P.ins4wPeriod('2026/12/28 – 2027/01/04'), { from: '2026/12/28', last: '2027/01/03', label: '12/28–01/03' }, '跨年');
eq(P.ins4wPeriod('2026/12/25 – 2027/01/01').last, '2026/12/31', '迄日剛好元旦');
eq(P.ins4wPeriod('2028/02/23 – 2028/03/01').last, '2028/02/29', '閏年');
['', null, undefined, '12/14 – 12/21', '2026/02/30 – 2026/03/07', '2026/12/14 – 2026/12/14', 'wk-1'].forEach(x => eq(P.ins4wPeriod(x), null, '讀不出來：' + x));
eq(P.ins4wFileName('好麻吉', P.ins4wPeriod('2026/12/14 – 2026/12/21')), '好麻吉_洞察表四週_1214-1220.xlsx', '檔名');

// ── 週次：亂序、null、不足 4 週、期間壞掉 ──
const A = wk('2026/12/14 – 2026/12/21', pr('A', 100)), B = wk('2026/12/07 – 2026/12/14', pr('A', 50)), C = wk('2026/11/30 – 2026/12/07', pr('A', 10));
const froms = r => r.list.map(w => w.from);
{ const r = P.ins4wWeeks([C, null, A, B]);
  eq(froms(r), ['2026/12/14', '2026/12/07', '2026/11/30'], '亂序＋null → 新到舊');
  eq(r.prev.from, '2026/12/07', '亂序時前一週取排序後第二週'); }
eq(P.ins4wWeeks([A, B, C]).prev.from, '2026/12/07', '正常次序');
{ const r = P.ins4wWeeks([A, null, C]); eq([froms(r).length, r.prev], [2, null], '前一週那格是空的 → 沒有前一週（同畫面），資料照列'); }
{ const r = P.ins4wWeeks([A]); eq([r.list.length, r.prev, r.bad], [1, null, 0], '只有一週'); }
{ const r = P.ins4wWeeks([A, wk('不明', pr('Z', 1))]); eq([r.list.length, r.bad, r.prev], [1, 1, null], '期間讀不出來的那一週不列、計數'); }
eq([null, undefined, [], [null], [{ products: [] }], 'x'].map(P.ins4wHasData), [false, false, false, false, false, false], '沒有任何一週有商品');
eq(P.ins4wHasData([null, B]), true, '第二格有商品也算有');

// ── 標籤：跟畫面那段程式逐格一致 ──
{ const growSrc = between('      const calcGrowth = (curRevObj, prevRevObj) => {', '\n      };'), clsSrc = between('    const classifyMetrics = (growthRate, convRate, clicks, impressions, ctr) => {', '\n    };');
  const screen = new Function('T', `${growSrc}\n${clsSrc}\nreturn (s, prev, conv, ctr) => { const c = classifyMetrics(calcGrowth(s, prev), conv, 0, 0, ctr); return c ? c.label.replace(/^[^一-龥]+/, '').trim() : ''; };`);
  const revs = [0, 1, 40, 49, 50, 51, 89, 90, 91, 100, 109, 110, 111, 149, 150, 151, 500, -20], prevs = [null, 0, 100, 1, -5], convs = [0, 0.005, 0.01, 0.0299, 0.03, 0.045, 0.06, 0.061], ctrs = [0, 0.0001, 0.029, 0.03, 0.0301, 0.2];
  const T2 = Object.assign({}, T, { explosion: 80, growth: 20, drop: -5, heavyDrop: -30, ctrMin: 1, lowConvMax: 5 });
  let cnt = 0; const seen = new Set();
  [T, T2].forEach(t => { const f = screen(t);
    revs.forEach(r => prevs.forEach(p => convs.forEach(cv => ctrs.forEach(ct => {
      const cur = pr('A', r), prev = p === null ? null : pr('A', p), want = [f(cur, prev, cv, ct), ct > 0 && ct < 0.03 ? '點擊率<3%' : ''].filter(Boolean).join('、');
      const got = P.ins4wTag(cur, prev, cv, ct, t);
      if (got !== want) assert.fail(`標籤不一致 rev=${r} prev=${p} conv=${cv} ctr=${ct}：${got} ≠ ${want}`);
      seen.add(f(cur, prev, cv, ct)); cnt++; })))); });
  eq(cnt, revs.length * prevs.length * convs.length * ctrs.length * 2, '全部比過');
  eq([...seen].sort(), ['', '弱轉換', '成長品', '爆發品', '衰退品', '轉換偏低', '重跌品', '零轉換'].sort(), '七種標籤都有出現過'); }
eq(P.ins4wTag(pr('A', 5), pr('A', 0), 0, 0, T), '爆發品', '前一週 0、這週有營收＝爆發品');
eq(P.ins4wTag(pr('A', 5), null, 0, 0, T), '', '沒有前一週不分類');
eq(P.ins4wTag(pr('A', 200), pr('A', 100), 0, 0.01, T), '爆發品、點擊率<3%', '兩個標籤用、串');
eq(P.ins4wTag(undefined, pr('A', 100), 0, 0.01, T), '', '最新週沒有 → 留空');

// ── 商品表現過舊（台灣日期）──
const at = s => Date.parse(s + '+08:00'), perfOf = (t, by) => ({ uploadedAt: t, byShopeeId: by || {} }), W = { from: '2026/12/14', last: '2026/12/20' };
eq(P.ins4wPerfState(perfOf(at('2026-12-20T23:59:00')), W), 'stale', '等於最後一天');
eq(P.ins4wPerfState(perfOf(at('2026-12-21T00:01:00')), W), 'ok', '隔天凌晨（UTC 還是前一天）');
eq(P.ins4wPerfState(perfOf(at('2026-12-14T09:00:00')), W), 'stale', '早於');
eq([P.ins4wPerfState(null, W), P.ins4wPerfState(perfOf(undefined), W)], ['none', 'stale'], '沒有／時間不明');

// ── 分頁一 ──
{ const weeks = freeze([
    wk('2026/12/14 – 2026/12/21', pr('B2', 10), pr('B10', 300, { profit: 30, qty: 3, stock: 9, demand: 2 }), pr('Z', 0)),
    wk('2026/12/07 – 2026/12/14', pr('B2', 0), pr('B10', 100), pr('OLD10', 1), pr('OLD2', 2, { name: '舊名' }))]);
  const master = freeze({ byCode: { B10: { id: '1', name: '母表名', mocbicName: '莫筆克名' }, B2: { id: '2', name: '母', mocbicName: '' }, Z: { id: '' }, OLD2: { id: '1' } } });
  const by = { 1: { impressions: 1000, clicks: 5, ctr: 0.02, convRate: 0 } };
  const fresh = freeze(perfOf(at('2026-12-21T09:00:00'), by)), old = freeze(perfOf(at('2026-12-14T09:00:00'), by));
  const s = P.ins4wDataSheet(P.ins4wWeeks(weeks), master, fresh, T);
  eq(s.header, ['編號', '名稱', '標籤', '12/14–12/20 營收', '12/14–12/20 淨利', '12/14–12/20 銷量', '12/14–12/20 可用庫存', '12/14–12/20 曝光', '12/14–12/20 點擊率', '12/14–12/20 轉換率', '12/07–12/13 營收', '12/07–12/13 淨利', '12/07–12/13 銷量', '12/07–12/13 可用庫存', '12/07–12/13 曝光', '12/07–12/13 點擊率', '12/07–12/13 轉換率'], '欄名');
  eq(s.fmts.length, s.header.length, '格式跟欄對齊');
  eq(s.rows.map(r => r[0]), ['B10', 'B2', 'Z', 'OLD2', 'OLD10'], '最新週營收高到低、其他排後面依編號');
  eq(s.rows[0], ['B10', '莫筆克名', '爆發品、點擊率<3%', 300, 30, 3, 7, 1000, 0.02, 0, 100, 0, 0, 0, null, null, null], '完整一列（數值型態、有資料的 0 寫 0）');
  eq(s.rows[1].slice(1), ['名B2', '爆發品', 10, 0, 0, 0, null, null, null, 0, 0, 0, 0, null, null, null], '莫筆克名空白用那一週的名稱；商品表現對不到留空');
  eq(s.rows[2].slice(3), [0, 0, 0, 0].concat(Array(10).fill(null)), '缺週留空、有資料是 0');
  eq(s.rows[3].slice(0, 11), ['OLD2', '舊名', '', null, null, null, null, 1000, 0.02, 0, 2], '最新週沒有：標籤空、名稱取有出現的那週');
  const o = P.ins4wDataSheet(P.ins4wWeeks(weeks), master, old, T);
  eq([o.missing, o.rows.every(r => r.slice(7, 10).every(v => v === null)), o.rows[0][2]], [['12/14–12/20', '12/07–12/13'], true, '爆發品'], '過舊：三欄整欄留空、標籤不用舊點擊率');
  eq(P.ins4wDataSheet(P.ins4wWeeks(weeks), null, null, T).missing.length, 2, '沒有母表、沒有商品表現不丟錯');
  const conv = freeze([wk('2026/12/14 – 2026/12/21', pr('A', 100)), wk('2026/12/07 – 2026/12/14', pr('A', 100))]), hot = { 1: { impressions: 9, clicks: 3, ctr: 0.3, convRate: 0.02 } }, m1 = { byCode: { A: { id: '1' } } };
  eq([fresh, old].map(f => P.ins4wDataSheet(P.ins4wWeeks(conv), m1, perfOf(f.uploadedAt, hot), T).rows[0][2]), ['弱轉換', ''], '過舊時不判斷轉換類標籤');
  eq(P.ins4wDataSheet(P.ins4wWeeks([wk('2026/12/14 – 2026/12/21', pr('constructor', 1))]), { byCode: {} }, fresh, T).rows[0][1], '名constructor', '編號剛好是物件內建名稱也不會誤抓'); }

// ── 調整紀錄 ──
const R = (...p) => P.ins4wAdjRange(p.map(x => P.ins4wPeriod(x)));
eq(R('2026/12/21 – 2026/12/28', '2026/11/30 – 2026/12/07'), { from: '2026/11/30', to: '2026/12/27' }, '最舊一週較早');
eq(R('2026/12/21 – 2026/12/28', '2026/12/14 – 2026/12/21'), { from: '2026/12/01', to: '2026/12/27' }, '當月 1 號較早');
eq(R('2026/12/28 – 2027/01/04').from, '2026/12/01', '跨年週用起日的月份');
eq(P.ins4wNoteKey('ec_notes|玩樂|2026/12|first', '玩樂'), { type: '廣告調整', period: '2026/12|first' }, 'key a');
eq(P.ins4wNoteKey('ec_notes|玩樂_growth', '玩樂'), { type: '商品調整', growth: true }, 'key b');
eq(P.ins4wNoteKey('ec_notes|玩樂', '玩樂'), { type: '廣告調整', period: '' }, 'key c');
['ec_notes|玩樂盒子|2026/12|first', 'ec_notes|玩樂盒子', 'ec_notes|玩樂盒子_growth', 'ec_notes|玩樂_growth|2026/12|first', 'ec_notes|好麻吉|2026/12|first', 'ec_notes|玩樂|2026/12|third', 'ec_notes|玩樂|2026/12', 'ec_edits|玩樂|2026/12|first', 'xec_notes|玩樂'].forEach(k => eq(P.ins4wNoteKey(k, '玩樂'), null, '不是這個通路的：' + k));
eq(['2026/12|first', '2026/12|second', '2026/12|full', null, ''].map(P.ins4wPeriodText), ['2026/12 上半月', '2026/12 下半月', '2026/12 整月', '', ''], '期別文字');
{ const people = { inna: { ok: true, display: '甲', status: 'active' }, kelly: { ok: true, display: '乙', status: 'disabled' } }, resolve = x => people[x.toLowerCase()] || { ok: false };
  const mem = freeze({
    'ec_notes|玩樂|2026/12|first': { B10: { adjustments: [{ date: '2026/12/20', text: '迄日', by: 'inna' }, { date: '2026/12/21', text: '超過一天' }, { date: '2026/12/01', text: '起日', by: 'inna', editedBy: 'kelly' }, { date: '2026/11/30', text: '早一天' }, { date: '2026/12/01', text: '同一天第二筆' }] },
      B2: { adjustments: [{ date: '', text: '沒日期' }, { date: '2026-12-05', text: '格式不對' }, { date: '2026/12/32', text: '不存在的日期' }, { date: '2026/12/05', text: '  ' }, null] }, S: '舊字串備註' },
    'ec_notes|玩樂_growth': { B2: { adjustments: [{ date: '2026/12/03', text: '商品', by: 'nobody' }] }, 不在四週: { adjustments: [{ date: '2026/12/04', text: '也要列' }] } },
    'ec_notes|玩樂': { B2: { adjustments: [{ date: '2026/12/02', text: '舊 key' }] } },
    'ec_notes|玩樂盒子|2026/12|first': { B2: { adjustments: [{ date: '2026/12/03', text: '別的通路' }] } }, 'ec_notes|好麻吉': { B2: '別家' }, 'ec|玩樂|2026/12|first': { built: [] } });
  const r = P.ins4wAdjSheet(mem, '玩樂', { from: '2026/12/01', to: '2026/12/20' }, a => (a.text === '商品' ? '2026/11|second' : null), resolve);
  eq(r.header, ['編號', '日期', '類型', '調整內容', '期別', '調整人'], '欄名');
  eq(r.rows, [
    ['B2', '2026/12/02', '廣告調整', '舊 key', '', ''],
    ['B2', '2026/12/03', '商品調整', '商品', '2026/11 下半月', 'nobody'],
    ['B10', '2026/12/01', '廣告調整', '起日', '2026/12 上半月', '甲（乙（已停用） 修改）'],
    ['B10', '2026/12/01', '廣告調整', '同一天第二筆', '2026/12 上半月', ''],
    ['B10', '2026/12/20', '廣告調整', '迄日', '2026/12 上半月', '甲'],
    ['不在四週', '2026/12/04', '商品調整', '也要列', '', '']], '區間兩端含、排序、同日照原順序、通路不混');
  eq(r.undated, 4, '沒有日期 2（含舊字串）＋格式不對 2；內容空白不算');
  // 提示筆數只算期別月份 ≥ 區間起日當月的（起日 2026/11/16 → 2026/11 起）；不管算不算，都不列
  const und = m => { const x = P.ins4wAdjSheet(freeze(m), '玩樂', { from: '2026/11/16', to: '2026/12/13' }, () => '2026/12|first', resolve); return [x.undated, x.rows.length]; };
  const bad = { A: { adjustments: [{ date: '', text: '沒日期' }, { date: '2026-11-20', text: '格式不對' }] } };
  eq(und({ 'ec_notes|玩樂|2026/07|first': bad, 'ec_notes|玩樂|2026/10|full': bad, 'ec_notes|玩樂|2025/12|second': bad }), [0, 0], '舊月份（含去年 12 月）不計');
  eq(und({ 'ec_notes|玩樂|2026/11|first': bad }), [2, 0], '起日當月要計（上半月也算，只看月份）');
  eq(und({ 'ec_notes|玩樂|2026/12|first': bad, 'ec_notes|玩樂|2027/01|first': bad }), [4, 0], '更晚的月份要計');
  eq(und({ 'ec_notes|玩樂': { A: '舊字串', B: bad.A } }), [0, 0], '沒有期別的舊 key 不計');
  const g = period => ({ 'ec_notes|玩樂_growth': { A: { adjustments: [Object.assign({ date: '', text: '商品' }, period === undefined ? {} : { period })] } } });
  eq(['2026/10|second', '2026/11|first', '2026/12|full', undefined, '亂寫'].map(p => und(g(p))), [[0, 0], [1, 0], [1, 0], [0, 0], [0, 0]], '商品調整看自己的 period：早的不計、當月起要計、沒有或格式不對不計');
  const none = P.ins4wAdjSheet(mem, '維克', { from: '2026/12/01', to: '2026/12/20' }, () => null, resolve);
  eq([none.header.length, none.rows, none.undated], [6, [], 0], '沒有紀錄仍有標題列');
  // 調整人跟洞察表彈窗同一套規則
  const html = new Function('escapeHtml', between('function _insAdjByHtml(entries, resolve) {', '\n}') + '\nreturn _insAdjByHtml;')(x => x);
  [{ by: 'inna' }, { by: ' Inna ', editedBy: 'inna' }, { by: 'inna', editedBy: 'kelly' }, { by: 'x', editedBy: 'y' }, { editedBy: 'kelly' }, {}, { by: 5 }].forEach(a =>
    eq(P.ins4wByText(a, resolve), html([a], resolve).replace(/<[^>]+>/g, ''), '調整人同 _insAdjByHtml：' + JSON.stringify(a))); }

// ── 只讀、接線 ──
{ const wire = between('const INS_4W_WAIT_MS', '\n/* ═══ INS-READY-PURE-BEGIN ═══ */'), me = between('  async exportInsight4Weeks() {', '\n  _bindInsight4wBtn() {');
  [pure, wire, me].forEach(src => eq(/Store\.(set|remove)|setLocalOnly|setItem|removeItem|__cloud|writePaths|setField/.test(src), false, '沒有任何寫入'));
  eq(/__ensureProfit\(\)[\s\S]*__loadArchiveSubs\(\)/.test(wire) && /INS_4W_WAIT_MS = 15000/.test(wire), true, '先載淨利表再載封存、最多 15 秒');
  eq(['__profitDocReady', '__profitArchivesReady', '__growthRoute'].every(k => wire.includes(k)), true, '三個到齊條件');
  eq(/if \(st !== 'ok'\)[^\n]*return;/.test(me) && me.indexOf("st !== 'ok'") < me.indexOf('XLSX.writeFile'), true, '沒到齊不匯出');
  eq((mk.match(/_ins4wCancel\(\);/g) || []).length, 1, '切換通路會取消');
  eq(between('function _insLoadingHtml', '\n}\n').includes('_ins4wBtnHtml'), false, '載入中／讀取失敗畫面沒有按鈕'); }
console.log(`insight-export-4weeks：${n} 項通過`);
