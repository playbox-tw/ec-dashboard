#!/usr/bin/env node
// #622 上傳原始檔保存（raw-files-worker.js＋js/profit.js 的 RAW-UP-PURE）node 測試。全部假資料，不連網路、不寫檔。
//   node scripts/raw-files.test.cjs
'use strict';
const fs = require('fs'), path = require('path'), ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, n, x) => { if (c) pass++; else { fail++; console.error('✗ ' + n + (x ? '\n    ' + x : '')); } };
const eq = (a, b, n) => { const x = JSON.stringify(a), y = JSON.stringify(b); ok(x === y, n, '實際 ' + x + '\n    預期 ' + y); };
const src = fs.readFileSync(path.join(ROOT, 'js/profit.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < i) throw new Error('找不到 ' + a); return src.slice(i, j); };
const P = new Function(cut('/* RAW-UP-PURE-BEGIN', '/* RAW-UP-PURE-END') + '\nreturn {rawUpParseCsv,rawUpHeaderRow,rawUpTable,rawUpDataRows,rawUpSlots,rawUpPeriodRange,rawUpPeriodCheck};')();

// ── 解析 ──
eq(P.rawUpParseCsv('\uFEFF報表,X\r\n\r\n商品 ID,名稱,花費\r\n1,"a,b ""c""\n第二行",3\r\n,沒有ID,4'), [['報表', 'X'], ['商品 ID', '名稱', '花費'], ['1', 'a,b "c"\n第二行', '3'], ['', '沒有ID', '4']], 'CSV：BOM、引號、逗號、換行、前言、沒有 ID 的列都保留');
eq(P.rawUpHeaderRow([['報表', 'X'], ['商品 ID', '名稱']]), 1, '表頭在第二列');
eq(P.rawUpHeaderRow([['a', 'b'], [1, 2]]), null, '認不出表頭 → null');
eq(P.rawUpDataRows(P.rawUpTable('x', [{ name: 'S', rows: [['x', 'y'], ['花費', 'n'], [1, 2], [3, 4]] }, { name: 'T', rows: [['a']] }])), 3, '列數：表頭以下；沒表頭算全部');
const mk = n => { const a = []; Object.defineProperty(a, '_src', { value: { name: n } }); return a; };
eq(P.rawUpSlots({ rawMobic: mk('m'), rawAds: null, rawSelAds: mk('s'), rawGroupAdsList: [{ rows: mk('g1') }, { rows: mk('g2') }] }, mk('p')).map(x => x.slot + ':' + x.src.name), ['productList:p', 'salesRanking:m', 'selectionAds:s', 'groupAds-1:g1', 'groupAds-2:g2'], '這次用到的檔案');
eq(P.rawUpSlots({ rawMobic: [] }, {}), [], '沒有原始檔就沒有');
// ── 「只保存原始檔」的期間檢查 ──
const SL = (mob, ads, more = []) => [...(mob === null ? [] : [{ slot: 'salesRanking', src: { name: 'm.xlsx' }, period: mob }]), ...(ads === null ? [] : [{ slot: 'adsReport', src: { name: 'a.csv' }, period: ads }]), ...more];
const per = (a, b) => a + ' – ' + b, chk = (s, m, h) => { const r = P.rawUpPeriodCheck(s, m, h); return [r.bad.map(x => x.name + ' ' + x.from + '~' + x.to), r.unknown]; };
// H1／H2／FL＝蝦皮廣告的寫法（訖日含當天）；M1／M2／MF＝莫筆克的寫法（訖日不含當天，寫期末隔天，#626）
const H1 = per('2026/12/01', '2026/12/15'), H2 = per('2026/12/16', '2026/12/31'), FL = per('2026/12/01', '2026/12/31');
const M1 = per('2026/12/01', '2026/12/16'), M2 = per('2026/12/16', '2027/01/01'), MF = per('2026/12/01', '2027/01/01');
eq(chk(SL(M1, H1), '2026/12', 'first'), [[], []], '期間：上半月相符'); eq(chk(SL(M2, H2), '2026/12', 'second'), [[], []], '期間：下半月相符（12 月底 31、跨年）'); eq(chk(SL(MF, FL), '2026/12', 'full'), [[], []], '期間：整月相符');
eq(chk(SL(M1, H1), '2026/11', 'first'), [['m.xlsx 2026/12/01~2026/12/16', 'a.csv 2026/12/01~2026/12/15'], []], '期間：月份不同'); eq(chk(SL(M1, H1), '2025/12', 'first')[0].length, 2, '期間：年份不同');
eq(chk(SL(M2, H2), '2026/12', 'first')[0].length, 2, '期間：期別不同（下半檔存上半）'); eq(chk(SL(MF, FL), '2026/12', 'first')[0].length, 2, '期間：起日同、訖日不同也算不符'); eq(chk(SL(MF, FL), '2026/12', 'second')[0].length, 2, '期間：訖日同、起日不同也算不符'); eq(chk(SL(M1, H2), '2026/12', 'full')[0].length, 2, '期間：半月檔存整月');
eq([['2026/02', 'second'], ['2028/02', 'full'], ['2026/11', 'second'], ['2026/12', 'full']].map(a => P.rawUpPeriodRange(...a)).map(r => r.from + '~' + r.to), ['2026/02/16~2026/02/28', '2028/02/01~2028/02/29', '2026/11/16~2026/11/30', '2026/12/01~2026/12/31'], '期間：月底照實際月份（2 月、閏年、小月、12 月）');
eq(chk(SL(per('2026/02/16', '2026/03/01'), per('2026/02/16', '2026/02/28')), '2026/02', 'second'), [[], []], '期間：2 月下半相符'); eq(chk(SL(null, per('2026/02/01', '2026/02/27')), '2026/02', 'full')[0].length, 1, '期間：2 月廣告少一天不符');
eq(chk(SL('', ''), '2026/12', 'first'), [[], ['m.xlsx', 'a.csv']], '期間：空白不擋、列為看不出期間'); eq(chk([], '2026/12', 'first'), [[], []], '期間：沒有檔案');
eq(chk(SL(M1, H2), '2026/12', 'first'), [['a.csv 2026/12/16~2026/12/31'], []], '期間：只有廣告不符'); eq(chk(SL(M2, H1), '2026/12', 'first'), [['m.xlsx 2026/12/16~2027/01/01'], []], '期間：只有莫筆克不符'); eq(chk(SL(M2, ''), '2026/12', 'first'), [['m.xlsx 2026/12/16~2027/01/01'], ['a.csv']], '期間：一個不符、一個看不出');
eq(chk(SL(M1, null, ['productList', 'selectionAds', 'groupAds-1'].map(slot => ({ slot, src: { name: slot }, period: H2 }))), '2026/12', 'first'), [[], ['productList', 'selectionAds', 'groupAds-1']], '期間：商品清單、選品、群組不比對');
eq(chk(SL((new Function(cut('function _fmtPeriodRange(', '\n}\n') + '\n}\nreturn _fmtPeriodRange;')())('20261216', '20270101'), null), '2026/12', 'second'), [[], []], '期間：跟 _fmtPeriodRange 的實際格式對得上');
// #626：莫筆克訖日不含當天，只有期末隔天算相符；蝦皮廣告含當天，只有期末算相符
[['2026/12/01', '2026/12/16', '2026/12', 'first'], ['2026/12/16', '2027/01/01', '2026/12', 'second'], ['2026/12/01', '2027/01/01', '2026/12', 'full'], ['2026/11/16', '2026/12/01', '2026/11', 'second'], ['2028/02/01', '2028/03/01', '2028/02', 'full']].forEach(([a, b, m, h]) => {
  eq(chk(SL(per(a, b), null), m, h), [[], []], '期間：莫筆克訖日是期末隔天算相符 ' + a + '~' + b);
  eq(chk(SL(null, per(a, b)), m, h)[0].length, 1, '期間：蝦皮廣告訖日是期末隔天仍算不符 ' + a + '~' + b);
});
eq([['2026/12/01', '2026/12/14'], ['2026/12/01', '2026/12/17'], ['2026/12/02', '2026/12/16'], ['2026/11/01', '2026/11/16'], ['2026/12/16', '2027/01/01']].map(a => chk(SL(per(...a), null), '2026/12', 'first')[0].length), [1, 1, 1, 1, 1], '期間：莫筆克其他日期仍算不符');
eq(chk(SL(per('2026/12/16', '2027/01/01'), null), '2026/12', 'full')[0].length, 1, '期間：莫筆克訖日對、起日不同仍算不符');
// 莫筆克訖日寫期末＝少一天：要列入 bad，說明寫期末隔天；同樣的日期給蝦皮廣告是相符
[['上半月', '2026/12/01', '2026/12/15', '2026/12', 'first', '2026/12/16'], ['下半月', '2026/11/16', '2026/11/30', '2026/11', 'second', '2026/12/01'], ['整月', '2026/10/01', '2026/10/31', '2026/10', 'full', '2026/11/01'], ['2 月', '2026/02/16', '2026/02/28', '2026/02', 'second', '2026/03/01'], ['閏年', '2028/02/01', '2028/02/29', '2028/02', 'full', '2028/03/01'], ['12 月跨年（下半月）', '2026/12/16', '2026/12/31', '2026/12', 'second', '2027/01/01'], ['12 月跨年（整月）', '2026/12/01', '2026/12/31', '2026/12', 'full', '2027/01/01']].forEach(([n, a, b, m, h, next]) => {
  eq(P.rawUpPeriodCheck(SL(per(a, b), null), m, h).bad, [{ name: 'm.xlsx', from: a, to: b, note: '莫筆克的結束日不含當天，這一期要選到 ' + next + ' 才完整。' }], '期間：莫筆克訖日寫期末要列入 bad、說明寫隔天（' + n + '）');
  eq(chk(SL(null, per(a, b)), m, h), [[], []], '期間：蝦皮廣告訖日寫期末仍相符（' + n + '）');
});
eq(P.rawUpPeriodCheck(SL(M2, H2), '2026/12', 'first').bad.map(x => x.note), ['莫筆克的結束日不含當天，這一期要選到 2026/12/16 才完整。', ''], '期間：兩個都不符時只有莫筆克那筆有說明');
eq(P.rawUpPeriodCheck(SL(M1, H2), '2026/12', 'first').bad.map(x => x.note), [''], '期間：只有廣告不符時沒有說明');
const gen = cut('function _doGenerateRun(shop){', '// ══════ #622');
ok(!/rawUpPeriodCheck|_rawUpConfirmPeriod|_rawUpSaveOnly/.test(gen) && gen.includes('_rawUpAfterGenerate('), '「產生報表」沒有接期間檢查'); ok(!/rawUpPeriodCheck|_rawUpConfirmPeriod/.test(cut('function _rawUpAfterGenerate(', '// 補存以前的期別用')), '自動保存沒有接期間檢查');
// repo 公開：上傳碼、金鑰不可以寫死；原始檔不可以進 Firestore
const sec = cut('// ══════ #622 上傳原始檔保存', '// 測試通路版：結構逐項對照');
ok(!/Store\.|cloudKv|firestore\.googleapis/i.test(sec), '原始檔這段沒有碰 Store／Firestore');

// ── Worker ──
function fakeKV() {
  const m = new Map();
  return { m, async put(k, v, o) { m.set(k, { v, metadata: o && o.metadata }); },
    async get(k, t) { const x = m.get(k); if (!x) return null; return t === 'json' ? JSON.parse(x.v) : new Response(x.v).body; },
    async list({ prefix, cursor }) { const all = [...m.keys()].filter(k => k.startsWith(prefix)).sort(), i = Number(cursor || 0), keys = all.slice(i, i + 2).map(name => ({ name, metadata: m.get(name).metadata })); const done = i + 2 >= all.length; return { keys, list_complete: done, cursor: done ? undefined : String(i + 2) }; } };
}
(async () => {
  const W = (await import('data:text/javascript;base64,' + fs.readFileSync(process.env.WORKER || path.join(ROOT, 'raw-files-worker.js')).toString('base64'))).default;
  const UP = 'test-upload-code-000', RD = 'test-read-key-0000000000000000000', env = { RAW_KV: fakeKV(), RAW_UPLOAD_KEY: UP, RAW_API_KEY: RD };
  const O = 'https://playbox-tw.github.io';
  const call = async (method, p, { key, code, body, h, e } = {}) => { const headers = Object.assign({}, key && { 'X-API-Key': key }, code && { 'X-Upload-Key': code }, h); const r = await W.fetch(new Request('https://w.test' + p, { method, headers, body }), e || env); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return { s: r.status, j, t, h: r.headers }; };
  const B1 = '11111111-1111-4111-8111-111111111111', B2 = '22222222-2222-4222-8222-222222222222', B3 = '33333333-3333-4333-8333-333333333333';
  const put = (b, slot, kind, body, o = {}) => call('PUT', `/upload/${b}/${slot}/${kind}`, Object.assign({ code: UP, body, h: { 'X-Bytes': String(Buffer.byteLength(body)) } }, o));
  const com = (b, files, o = {}) => call('POST', '/commit/' + b, { code: UP, body: JSON.stringify(Object.assign({ shop: '好麻吉', month: '2026-12', half: 'first', files, uploadedBy: 'u', reportSavedAt: 1766500000000 }, o)) });
  const Q = '/raw?shop=' + encodeURIComponent('生活好麻吉') + '&month=2026-12&half=first';
  for (const [n, e] of [['沒有 KV', { RAW_UPLOAD_KEY: UP, RAW_API_KEY: RD }], ['上傳碼太短', { ...env, RAW_UPLOAD_KEY: 'x' }], ['讀取金鑰太短', { ...env, RAW_API_KEY: 'x' }], ['兩把相同', { ...env, RAW_UPLOAD_KEY: RD }]]) eq((await call('GET', Q, { key: RD, e })).s, 500, '設定不完整擋下：' + n);
  eq((await call('GET', Q)).s, 401, '沒有讀取金鑰'); eq((await call('GET', Q, { key: UP })).s, 401, '上傳碼不能拿來讀'); eq((await call('GET', '/status?month=2026-12', { code: UP })).s, 401, '上傳碼不能查狀態');
  eq((await call('POST', '/check', { code: UP })).s, 200, '上傳碼正確'); eq((await call('POST', '/check', { code: RD })).s, 401, '讀取金鑰不能上傳'); eq((await call('POST', '/check')).s, 401, '沒有上傳碼');
  eq((await put(B1, 'productList', 'file', 'x', { code: 'wrong' })).s, 401, '上傳碼錯不能存'); eq(env.RAW_KV.m.size, 0, '被擋的都沒有寫入');
  let r = await call('GET', Q, { key: RD }); eq([r.s, r.j.error.code, r.j.missingReports.length], [404, 'RAW_NOT_FOUND', 3], '沒保存過 → 404＋缺三份');
  eq((await put(B1, 'productList', 'file', 'RAW1')).s, 200, '存原始檔'); eq((await put(B1, 'productList', 'table', '{"a":1}')).s, 200, '存表格'); await put(B1, 'salesRanking', 'file', 'M');
  eq((await call('GET', Q, { key: RD })).s, 404, '還沒登記 → 讀不到（半套不會被當成完整）');
  eq((await put(B1, 'evil', 'file', 'x')).s, 400, 'slot 不對'); eq((await put('../x', 'productList', 'file', 'x')).s >= 400, true, 'batch 不對');
  eq((await put(B1, 'adsReport', 'file', 'abc', { h: { 'X-Bytes': '9' } })).s, 400, '沒傳完整'); ok(!env.RAW_KV.m.has('f|' + B1 + '|adsReport|file'), '沒傳完整的不會存');
  eq((await put(B1, 'adsReport', 'file', 'a'.repeat(10 * 1024 * 1024 + 1))).s, 413, '太大');
  const F = [{ slot: 'productList', name: '清單.xlsx', bytes: 4, rows: 1, sha256: 'a'.repeat(64) }, { slot: 'salesRanking', name: 'm.xlsx', period: '2026-12-01~2026-12-15', bytes: 1, rows: 2 }];
  eq((await com(B1, [])).s, 400, '沒檔案不能登記'); eq((await com(B1, F, { shop: '亂' })).s, 400, '通路不對'); eq((await com(B1, F, { half: 'constructor' })).s, 400, '期間不對'); eq((await com(B1, [F[0], F[0]])).s, 400, '檔案重複');
  eq((await call('POST', '/commit/' + B1, { code: UP, body: 'null' })).s, 400, '登記內容是 null'); eq((await call('POST', '/commit/' + B1, { code: UP, body: '{' })).s, 400, '登記內容壞掉');
  eq((await com(B1, F)).s, 200, '登記');
  r = await call('GET', Q, { key: RD }); eq([r.s, r.j.batch, r.j.fileCount, r.j.missingReports, r.j.versions.length], [200, B1, 2, ['蝦皮廣告報表'], 1], '讀得到，別名可用，列出缺的'); eq([r.j.files[1].name, r.j.files[1].period, r.j.files[0].sha256.length, r.j.reportSavedAt.slice(0, 4)], ['m.xlsx', '2026-12-01~2026-12-15', 64, '2025'], '檔案資訊');
  let t = await call('GET', r.j.files[0].tableUrl, { key: RD }); eq([t.s, t.t], [200, '{"a":1}'], '讀表格'); t = await call('GET', r.j.files[0].fileUrl, { key: RD }); eq([t.t, t.h.get('content-disposition')], ['RAW1', 'attachment'], '讀原始檔'); eq((await call('GET', r.j.files[0].fileUrl)).s, 401, '讀檔也要金鑰');
  eq((await call('GET', '/raw/table?batch=' + B1 + '&slot=adsReport', { key: RD })).s, 404, '沒有的檔');
  await new Promise(z => setTimeout(z, 5)); await com(B2, [...F, { slot: 'adsReport', name: 'a.csv' }]); await new Promise(z => setTimeout(z, 5)); await com(B3, F);
  r = await call('GET', Q, { key: RD }); eq([r.j.batch, r.j.versions.map(v => v.batch)], [B3, [B3, B2, B1]], '最新的在前、舊版都留著（跨頁也列全）');
  r = await call('GET', Q + '&batch=' + B1, { key: RD }); eq([r.s, r.j.batch], [200, B1], '指定舊版本'); eq((await call('GET', Q + '&batch=99999999-9999-4999-8999-999999999999', { key: RD })).s, 404, '沒有的版本');
  await com(B2, F, { shop: '維克', half: 'full' });
  r = await call('GET', '/status?month=2026-12', { key: RD }); eq([r.j.items.length, r.j.count, r.j.items[0].versions, r.j.items[0].batch, r.j.items[0].missingReports], [12, 2, 3, B3, ['蝦皮廣告報表']], '狀態：12 格'); ok(r.j.items.find(i => i.shop === '維克' && i.half === 'full').available && !r.j.items.find(i => i.shop === '維克' && i.half === 'first').available, '狀態：期別不混');
  for (const p of ['/raw?shop=x&month=2026-12&half=first', '/status?month=2026-13', Q.replace('first', 'toString')]) eq((await call('GET', p, { key: RD })).s, 400, '參數錯：' + p);
  eq((await call('DELETE', Q, { key: RD })).s, 405, '不能刪'); eq((await call('GET', '/upload/' + B1 + '/productList/file', { code: UP })).s, 405, '上傳路徑不能讀'); eq((await call('GET', '/x', { key: RD })).s, 404, '沒有的路徑');
  r = await call('OPTIONS', '/check', { h: { Origin: O } }); eq([r.s, r.h.get('access-control-allow-origin')], [204, O], '儀表板網址可以上傳'); r = await call('OPTIONS', '/check', { h: { Origin: 'https://evil.test' } }); eq([r.s, r.h.get('access-control-allow-origin')], [403, null], '別的網站不行'); eq((await call('OPTIONS', '/raw', { h: { Origin: O } })).s, 403, '讀取端不開放瀏覽器跨網域');
  eq((await call('POST', '/check', { code: 'bad', h: { Origin: O } })).h.get('access-control-allow-origin'), O, '錯誤訊息儀表板也看得到');
  const bad = { ...env, RAW_KV: { ...env.RAW_KV, put: async () => { throw new Error('KV secret detail'); } } }; const ce = console.error; console.error = () => {}; r = await put(B1, 'productList', 'file', 'x', { e: bad }); console.error = ce; ok(r.s === 500 && !r.t.includes('secret'), '額度滿或儲存失敗 → 500、不洩漏細節');
  console.log(`${pass} 通過、${fail} 失敗`); process.exit(fail ? 1 : 0);
})();
