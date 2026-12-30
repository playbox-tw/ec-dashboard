// MO+ 金流與系統處理費 2027/1/4 起 2%→2.5%：node scripts/moplus-payfee.test.cjs
//   從 js/profit.js 抽 MOPLUS-PAYFEE-PURE-BEGIN/END，不碰瀏覽器、不碰雲端。資料全是合成的。
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'js/profit.js'), 'utf8').replace(/\r\n/g, '\n');
const A = '// ─── harness 抽取標記：MOPLUS-PAYFEE-PURE-BEGIN', B = '// ─── harness 抽取標記：MOPLUS-PAYFEE-PURE-END';
const i = src.indexOf(A), j = src.indexOf(B);
if (i < 0 || j < i || src.indexOf(A, i + 1) >= 0) throw new Error('找不到或重複 MOPLUS-PAYFEE-PURE 標記');
const T = new Function(src.slice(i, j) + '\nreturn { moPayFeeAdd, moPayFeeApplies, moPayFeeRateFor, moPayFeeAmount, moPayFeeText, moPayFeeToastText, moPayFeeTaipeiDay, moOtherFeeResolve, moOtherFeeHint, moPayFeeShiftDoc, moPayFeeMockHostOk };')();
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const near = (a, b, m) => ok(Math.abs(a - b) < 1e-9, m + '：' + a + ' vs ' + b);

// ── 1. 其他平台費用率：換日（台灣時間）──
const day = s => T.moPayFeeTaipeiDay(Date.parse(s));
ok(day('2027-01-03T23:59:59+08:00') === '2027-01-03' && day('2027-01-04T00:00:00+08:00') === '2027-01-04', '台灣日期換日');
ok(day('2027-01-03T16:00:00Z') === '2027-01-04', 'UTC 1/3 16:00＝台灣 1/4');
const R = T.moOtherFeeResolve;
{ const a = R(day('2027-01-03T23:59:59+08:00'), null, null), b = R(day('2027-01-04T00:00:00+08:00'), null, null);
  ok(a.pct === 9.41 && a.month === '2606 好麻吉結算' && a.state === 'default', '1/3 23:59 仍是 9.41，文字不變');
  ok(b.pct === 9.91 && b.month === '2606 好麻吉結算＋1/4 金流費調漲 0.5' && b.state === 'default', '1/4 00:00 起 9.91');
  ok(R('2028-06-01', null, null).pct === 9.91, '之後一直是 9.91'); }

// ── 2. 手動值的四種狀態 ──
const set = (d, v) => JSON.stringify({ d, v });
ok(R('2027-01-03', '9.5', null).state === 'manual' && T.moOtherFeeHint(R('2027-01-03', '9.5', null)) === '', '1/4 前有手動值：不提醒');
[[null, 'manualOld', '沒有日期'], [set('2027-01-03', 9.5), 'manualOld', '1/3 設的'], [set('2027-01-04', 9.5), 'manualNew', '1/4 設的'],
  [set('2027-01-05', 9.4), 'manualOld', '日期對不上現值（舊分頁改過）'], ['壞掉', 'manualOld', '日期讀不懂'], ['null', 'manualOld', '日期是 null']]
  .forEach(([s, st, m]) => { const r = R('2027-01-05', '9.5', s); ok(r.pct === 9.5 && r.state === st, m + ' → ' + r.state); ok(r.month === '2606 好麻吉結算（已調整）', m + '：來源文字不變'); });
{ const r = R('2027-01-05', '0', set('2027-01-05', 0)); ok(r.pct === 0 && r.state === 'manualNew', '手動值 0 有效'); }
ok(R('2027-01-05', 'abc', null).state === 'default' && R('2027-01-05', '-1', null).pct === 9.91, '壞值、負數用系統預設');
{ const h = T.moOtherFeeHint(R('2027-01-05', '9.5', null));
  ok(h.includes('你這台設定的是 <b>9.5%</b>，momo 1/4 起金流費 +0.5%') && h.includes('is-old'), '黃字');
  ok(h.includes('momoMoPlusOtherFeeUseDefault()') && h.includes('改用系統預設 9.91%') && h.includes('momoMoPlusOtherFeeKeep()') && h.includes('我已經算進去了，保留'), '兩顆按鈕');
  ok(!/style=/.test(h), '沒有 inline style');
  const g = T.moOtherFeeHint(R('2027-01-05', '9.5', set('2027-01-04', 9.5)));
  ok(g.includes('系統預設 9.91%（已含 1/4 調漲）') && !g.includes('<button') && !g.includes('is-old'), '灰字、沒有按鈕');
  ok(T.moOtherFeeHint(R('2027-01-05', null, null)) === '', '系統預設不提醒'); }

// ── 3. 來源月份 → 補多少 ──
near(T.moPayFeeAdd(['2026-12', '2026-11', '2026-10']), 0.005, '12/11/10');
near(T.moPayFeeAdd(['2027-01', '2026-12', '2026-11']), 0.005 * 2 / 3, '1/12/11');
near(T.moPayFeeAdd(['2027-02', '2027-01', '2026-12']), 0.005 / 3, '2/1/12');
ok(T.moPayFeeAdd(['2027-03', '2027-02', '2027-01']) === 0, '3/2/1 不補');
near(T.moPayFeeAdd(['2027-01', '2026-12']), 0.0025, '兩個月');
near(T.moPayFeeAdd(['2026-12']), 0.005, '一個月'); ok(T.moPayFeeAdd(['2027-01']) === 0, '一個月、已含調漲');
[null, undefined, [], 'x', ['壞'], ['2026-13'], [null]].forEach(x => near(T.moPayFeeAdd(x), 0.005, '空的／讀不懂加滿 ' + JSON.stringify(x)));
near(T.moPayFeeAdd(['壞', '2027-01', '2026-12']), 0.0025, '讀不懂的不算在分母');

// ── 4. 算錢：2026-12 以前逐位元不變 ──
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let k = 0; k < 5000; k++) {
  const rate = 0.1 + rnd() * 0.1, m = '20' + (rnd() < 0.5 ? '25' : '26') + '-' + String(1 + Math.floor(rnd() * 12)).padStart(2, '0');
  const by = { [m + '-H1']: Math.round(rnd() * 1e6) / 100, [m + '-H2']: Math.round(rnd() * 1e6) / 100 }, tot = Object.values(by).reduce((a, b) => a + b, 0);
  const r = T.moPayFeeAmount({ rate, months: ['2026-12'], mode: 'x' }, by, tot);
  if (!(Object.is(r.fee, tot * rate) && Object.is(r.rate, rate) && r.add === 0)) assert.fail('舊期別不一樣 ' + m);
}
n++;
const fee = { rate: 0.166, months: ['2026-12', '2026-11', '2026-10'], mode: '近3月已對帳實際總費率' };
{ const f0 = JSON.stringify(fee), x = T.moPayFeeAmount(fee, { '2027-01-H1': 10000 }, 10000);
  near(x.fee, 1710, '1 月：10000 × 17.1%'); near(x.rate, 0.171, '實際費率'); ok(x.base === 0.166, '原費率');
  near(x.fee - T.moPayFeeAmount(fee, { '2026-12-H1': 10000 }, 10000).fee, 50, '費用差＝營收 × 0.5%');
  const y = T.moPayFeeAmount(fee, { '2027-01-H1': 10000 }, 10000); ok(Object.is(x.fee, y.fee), '重算不會再加一次'); ok(JSON.stringify(fee) === f0, '不改傳進來的費率');
  const mix = T.moPayFeeAmount(fee, { '2026-12-H2': 6000, '2027-01-H1': 4000 }, 10000); near(mix.fee, 6000 * 0.166 + 4000 * 0.171, '跨調漲前後逐期別相加'); near(mix.rate, mix.fee / 10000, '平均費率');
  near(T.moPayFeeAmount(fee, { '2027-01-H1': 4000, '2027-01-H2': 6000 }, 10000).fee, 1710, '整月');
  near(T.moPayFeeAmount(fee, { '2027-01-H1': -100 }, -100).fee, -17.1, '負營收'); ok(T.moPayFeeAmount(fee, { '2027-01-H1': 0 }, 0).fee === 0, '營收 0');
  const no = T.moPayFeeAmount(null, { '2027-01-H1': 1 }, 1); ok(no.fee === 0 && no.rate === null, '沒有費率：同改版前，費用 0');
  const after = { rate: 0.171, months: ['2027-03', '2027-02', '2027-01'] }; ok(T.moPayFeeAmount(after, { '2027-04-H1': 1000 }, 1000).fee === 171, '來源月份都已含調漲：不再加'); }

// ── 5. 文字三處一致 ──
{ const r = T.moPayFeeRateFor(fee, '2027-01-H1'), a = T.moPayFeeAmount(fee, { '2027-01-H1': 1 }, 1);
  ok(T.moPayFeeText(r) === '17.1%（原 16.6%＋1/4 金流費調漲 0.5）' && T.moPayFeeText(a) === T.moPayFeeText(r), '晶片與淨利率提示同一句');
  ok(T.moPayFeeText(T.moPayFeeRateFor(fee, '2026-12-H2')) === '16.6%', '舊期別維持原文');
  ok(T.moPayFeeText(T.moPayFeeRateFor({ rate: 0.166, months: ['2027-01', '2026-12', '2026-11'] }, '2027-02-H1')) === '16.9%（原 16.6%＋1/4 金流費調漲 0.33）', '按比例');
  ok(T.moPayFeeText(T.moPayFeeRateFor({ rate: 0.166, months: null }, '2027-01-H1')).includes('來源月份不明，以調漲前計'), '月份不明');
  ok(T.moPayFeeToastText(fee, ['2026-12-H1']) === '估算費率 16.6%', 'toast 舊檔不變');
  ok(T.moPayFeeToastText(fee, ['2027-01-H1']) === '估算費率 16.6%，2027/1 起的期別用 17.1%（已含 1/4 金流費調漲）', 'toast 新期別');
  ok(T.moPayFeeToastText({ rate: 0.171, months: ['2027-01'] }, ['2027-02-H1']) === '估算費率 17.1%', '不用補就不多講'); }

// ── 6. 只在一處加：來源碼檢查 ──
const fn = name => { const a = src.indexOf('\nfunction ' + name + '('); if (a < 0) throw new Error('找不到 ' + name); return src.slice(a, src.indexOf('\n}\n', a)); };
ok(!/moPayFee/.test(fn('momoMoPlusEstFeeRate')) && !/moPayFee/.test(fn('momoMergeE001Docs')) && !/moPayFee/.test(fn('momoMoPlusE001Ctx')), '估算費率、合併、context 都不加調漲');
ok(/e001FeeRate:efr\.rate, e001FeeMonths:efr\.months/.test(fn('momoE001Apply')), '存檔存的是原費率');
ok((src.match(/moPayFeeAmount\(/g) || []).length === 2, 'moPayFeeAmount 只有定義＋一個呼叫');
ok(/const v=parseFloat\(val\); if\(v>=0\) _moOtherFeeStore\(v\); _moOtherFeeRefresh\(\)/.test(fn('momoMoPlusSetOtherFee') + src.slice(src.indexOf('\nfunction momoMoPlusSetOtherFee('), src.indexOf('\nfunction momoMoPlusSetOtherFee(') + 200)), '改費率會一起存日期、三處重算');
['momoMoPlusOtherFeeUseDefault', 'momoMoPlusOtherFeeKeep'].forEach(f => ok(new RegExp('SetOtherFee,(?:\\w+,)*' + f + '\\b').test(src), f + ' 有掛到 window'));
ok((src.match(/momoMoPlusOtherFeeHintHTML\(\)/g) || []).length === 4, '提醒：定義＋三個畫面');

// ── 7. 本機模擬：正式網域呼叫沒有作用 ──
['playbox-tw.github.io', 'kelly83117.github.io', 'localhost.evil.com', 'xlocalhost', 'prod.localhost', '', null].forEach(h => ok(!T.moPayFeeMockHostOk(h), '不放行 ' + h));
ok(T.moPayFeeMockHostOk('localhost') && T.moPayFeeMockHostOk('127.0.0.1'), 'localhost 放行');
{ const a = src.indexOf('\nlet _moPayFeeMock=null;'), b = src.indexOf('\n};\n', a) + 4;
  const run = host => { const calls = [], win = {}, warn = [];
    const f = new Function('window', 'location', 'console', 'localStorage', 'momoListE001Docs', 'momoBumpMoPlusEpoch', 'momoIsMoPlus', 'curMomoShop', 'document', 'momoRenderShop', '_moOtherFeeRefresh', 'momoMoPlusOtherFeeRate',
      src.slice(i, j) + src.slice(a, b) + '\nreturn { state:()=>_moPayFeeMock, today:_moPayFeeToday };');
    const x = f(win, { hostname: host }, { warn: m => warn.push(m) }, { getItem: k => { calls.push('get ' + k); return null; }, setItem: k => calls.push('set ' + k), removeItem: k => calls.push('del ' + k) },
      () => { calls.push('list'); return {}; }, () => calls.push('bump'), () => false, '甲配', { getElementById: () => null }, () => calls.push('render'), () => calls.push('refresh'), () => null);
    const r = win.__moPayFeeMock({ today: '2027-01-05', e001: true, manual: 9.5 }); return { r, calls, warn, st: x.state(), today: x.today() }; };
  const prod = run('playbox-tw.github.io'); ok(prod.r.mock === false && prod.st === null && prod.calls.length === 0 && prod.warn.length === 1, '正式網域：沒有開啟、什麼都沒呼叫');
  ok(prod.today === T.moPayFeeTaipeiDay(Date.now()), '正式網域：日期仍是真的今天');
  const loc = run('localhost'); ok(loc.r.mock === true && loc.today === '2027-01-05' && !loc.calls.some(c => /^(set|del)/.test(c)), 'localhost：開啟，而且不寫 localStorage'); }
{ const d = { src: '2612', hasPrice: true, bySku: { A: { '2026-12-H1': 2, '2026-11-H2': 9 }, B: { '2026-11-H2': 1 } }, bySkuRev: { A: { '2026-12-H1': 200 } }, bySkuOrigin: { A: { '2026-12-H1': { O: 2 } } }, byPeriodSold: { '2026-12-H1': 2, '2026-11-H2': 10 }, byPeriodRev: { '2026-12-H1': 200 }, e001FeeRate: 0.166 };
  const s0 = JSON.stringify(d), m = T.moPayFeeShiftDoc(d); ok(JSON.stringify(m.bySku) === '{"A":{"2027-01-H1":2}}' && m.byPeriodRev['2027-01-H1'] === 200 && m.src === '2701' && m.e001FeeRate === 0.166, '假訂單只換月份'); ok(JSON.stringify(d) === s0, '原文件不動'); }
console.log('moplus-payfee：' + n + ' 項全過');
