#!/usr/bin/env node
// #575 第 2A 塊：蝦皮鈕只推蝦皮的 node 測試（不連網路、不碰 Firestore、不寫檔）。
//
//   node scripts/shopee-only-sync.test.cjs
//
// ① 純函式（SHOPEE-ONLY-PURE-BEGIN/END）：掃描快照還原、其他通路筆數、提示文字
// ② MOMO 鈕計數（實際函式接假 localStorage）與同步預覽的過濾，對同一組 key 判斷一致
// ③ 靜態檢查：syncToCloud、預覽有接上，而且 allowKeys 呼叫路徑不受影響
'use strict';
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'profit.js'), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.error('✗ ' + name + (extra ? '\n    ' + extra : '')); } };
const eq = (a, b, name) => { const A = String(JSON.stringify(a)), B = String(JSON.stringify(b)); ok(A === B, name, '得到 ' + A.slice(0, 500) + '\n    預期 ' + B.slice(0, 500)); };
const between = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error('找不到：' + a); return src.slice(i, j); };
const line = name => { const i = src.indexOf('\nfunction ' + name + '('); if (i < 0) throw new Error('找不到 ' + name); return src.slice(i, src.indexOf('\n', i + 1)); };

const PURE = between('/* SHOPEE-ONLY-PURE-BEGIN', '/* SHOPEE-ONLY-PURE-END');
const OWNER = between('function _pendingKeyOwner(k){', '\nconst _pendingUnknownWarned');
const IS = ['cupIsReportKey', 'cupIsMsfKey', 'cupIsNoteKey', 'cupIsProductsKey', 'momoIsShardedE001Key', '_momoRfIsKey', 'momoCostByOriginKey'].map(line).join('');
const OL = line('cupIsOptlogKey');
const COUNT = between('function _momoSyncPendingCount(){', '\nfunction momoRefreshSyncBtn(');
const make = new Function('disk', '_pendingSyncKeys', 'reg', `
  const names=[...disk.keys()]; const localStorage={ get length(){return names.length;}, key:i=>names[i], getItem:k=>disk.has(k)?disk.get(k):null };
  const _MOMO_PDIRTY_LS='P'; const _momoReadJson=()=>reg.products||[]; const _momoRfDirtyHas=k=>(reg.rf||[]).includes(k); const _momoOIsDirty=k=>(reg.origins||[]).includes(k); const momoCostDirtyGet=()=>reg.cost||[];
  ${PURE}\n${OWNER}\n${IS}\n${OL}\n${COUNT}
  return {syncOwnerIsOther,syncSweptOthers,momoIsUnregUploadKey,momoPageSyncs,momoTimeNum,momoCloudNewer,otherPendingSummary,otherPendingText,_pendingKeyOwner,cupIsOptlogKey,count:_momoSyncPendingCount};`);
const P = make(new Map(), new Set(), {});
const own = P._pendingKeyOwner, S = k => P.momoPageSyncs(k, own, P.cupIsOptlogKey);

const SHOPEE = ['ec|好麻吉|2026/11|first', 'ec_notes|好麻吉|2026/11|first', 'ec_notes|好麻吉_growth', 'ec_edits|好麻吉|2026/11|first'];
const SPLIT = 'ec_split|玩樂|2026/09|first', RULES = ['ec_ana_disabled', 'ec_growth_thresh', 'ec_test_custom', 'ec_tag_defs'];
const UP = ['ec_momo_f1102|乙配', 'ec_momo_s1103|2026-11', 'ec_momo_e001|MO+麻吉|2611', 'ec_momo_rent|乙配|2026-11', 'ec_momo_c1105_ship|2026-11', 'ec_momo_moplus_orders|MO+麻吉|2026-11', 'ec_momo_moplus_unreg|MO+麻吉|2026-11'];
const MOMO = ['ec_momo_products|甲配', 'ec_momo_reconcile|甲配|2026-11', 'ec_momo_moplus_origins|MO+麻吉|2611', 'ec_momo_cost_by_origin', 'ec_momo_optlog|甲配'];
const CUP = ['ec_coupang|露營館|2026-12', 'ec_coupang_msf|麻吉|2026-11', 'ec_coupang_note|麻吉|2026-11', 'ec_coupang_products|麻吉'];
const PCH = ['ec_pchome_products', 'ec_pchome_optlog|轉單'];

// ── ① 純函式 ──
{
  const mine = 'ec_momo_f1102|乙配', before = new Set([SHOPEE[0], mine]);
  const after = new Set([...before, SHOPEE[1], SPLIT, 'ec_ana_disabled', ...UP, ...MOMO, ...CUP, ...PCH]);
  eq(P.syncSweptOthers(before, after, own).sort(), [...UP.slice(1), ...MOMO, ...CUP, ...PCH].sort(), '掃描撿進來的其他通路放回去；自己剛存的 F1102、蝦皮、ec_split、規則設定留著');
  for (const k of [...SHOPEE, SPLIT, ...RULES, '__shop__|好麻吉']) ok(!P.syncOwnerIsOther(own(k)), '蝦皮鈕照推／照忽略：' + k);
  for (const k of [...UP, ...MOMO, ...CUP, ...PCH]) ok(P.syncOwnerIsOther(own(k)), '蝦皮鈕不推：' + k);
  for (const k of UP) ok(P.momoIsUnregUploadKey(k), '沒登記的 MOMO 上傳：' + k);
  for (const k of MOMO) ok(!P.momoIsUnregUploadKey(k), '有登記的 MOMO：' + k);
}
const d = o => Object.assign({ ownerOf: own, isCupOptlog: P.cupIsOptlogKey, needsPush: () => true, cupName: s => ({ 麻吉: '好麻吉', 露營館: '玩樂' })[s] || s, pchomeN: 0 }, o);
const sum = (keys, o) => P.otherPendingSummary(keys, d(o));
{
  eq(sum([...SHOPEE, SPLIT, ...RULES, '__shop__|好麻吉']), { list: [], up: false, cupBad: 0 }, '提示筆數不含蝦皮、ec_split、規則設定、marker');
  eq(P.otherPendingText(sum([SPLIT, 'ec_ana_disabled'])), '', '只有 ec_split 與規則設定 ⇒ 不提其他通路');
  eq(sum(UP), { list: [], up: true, cupBad: 0 }, '7 類沒登記的不數筆數，只記有這件事');
  eq(sum(MOMO).list, [{ page: 'MOMO', n: 5 }], '有登記的 MOMO 逐份算');
  eq(sum(MOMO, { needsPush: k => k !== 'ec_momo_optlog|甲配' && k !== 'ec_momo_products|甲配' }).list, [{ page: 'MOMO', n: 3 }], '優化紀錄跟雲端相同、主檔沒有 SKU 待推 ⇒ 不算');
  eq(sum(['ec_momo_cost_by_origin']).list, [{ page: 'MOMO', n: 1 }], '共用成本表只算在 MOMO 一次');
  eq(sum([...CUP, 'ec_momo_optlog|麻吉', 'ec_momo_optlog|露營館']).list, [{ page: '酷澎玩樂', n: 2 }, { page: '酷澎好麻吉', n: 4 }], '酷澎分館，酷澎優化紀錄算酷澎');
  eq(sum(PCH, { pchomeN: 1 }).list, [{ page: 'PChome', n: 1 }], 'PChome 用它自己的待推清單');
}
{
  const T = P.otherPendingText, L = (...a) => ({ list: a.map(([page, n]) => ({ page, n })), up: false, cupBad: 0 });
  eq(T(L(['MOMO', 2], ['酷澎玩樂', 1])), '還沒同步：MOMO 2 筆、酷澎玩樂 1 筆，請到各自的頁面按「☁ 同步雲端」。', '兩個平台');
  eq(T(L(['PChome', 1])), '還沒同步：PChome 1 筆，請到 PChome 頁按「☁ 同步雲端」。', '一個平台');
  eq(T(L(['MOMO', 2]), true), '另外 MOMO 還有 2 筆沒同步，請到 MOMO 頁按「☁ 同步雲端」。', '彈窗寫法');
  eq(T(L(['MOMO', 2], ['PChome', 1]), true), '另外 MOMO 還有 2 筆、PChome 還有 1 筆沒同步，請到各自的頁面按「☁ 同步雲端」。', '彈窗兩個平台');
  eq(T(L(['酷澎玩樂', 1])), '還沒同步：酷澎玩樂 1 筆，請到酷澎玩樂頁按「☁ 同步雲端」。', '酷澎不留空格');
  eq(T(L(['酷澎玩樂', 1], ['PChome', 1]), true), '另外酷澎玩樂還有 1 筆、PChome 還有 1 筆沒同步，請到各自的頁面按「☁ 同步雲端」。', '彈窗：酷澎不留空格');
  const up = '如果剛剛有上傳 MOMO 檔案，請到 MOMO 頁按「☁ 同步雲端」；沒有就不用處理。';
  eq([T({ list: [], up: true }), T({ list: [], up: true }, false, true), T(null), T(L())], [up, '', '', ''], '7 類那句只講一次；沒有就回空字串');
  eq(T({ list: [], up: false, cupBad: 1 }), '有 1 份酷澎資料改過還沒推，但本機那份讀不到，請到酷澎頁重新上傳。', '酷澎本機讀不到仍會講');
}

// 雲端比較新
{
  const N = P.momoCloudNewer, F = 'ec_momo_f1102|乙配', E = 'ec_momo_e001|MO+麻吉|2612', O = 'ec_momo_moplus_orders|MO+麻吉|2026-11', U = 'ec_momo_moplus_unreg|MO+麻吉|2026-11';
  for (const [k, f, old, neu] of [[F, 'exportedAt', '2026/11/02 09:47', '2026/12/14 11:13'], [E, 'uploadedAt', '2026-11-20 17:51', '2026-12-09 14:50'], [O, 'uploadedAt', 1796268903123, 1796268903124], [U, 'uploadedAt', 1793955754724, 1796268903124]]) {
    const v = t => ({ [f]: t });
    ok(N(k, v(old), v(neu)), '雲端較新 ⇒ 標紅：' + k); ok(!N(k, v(neu), v(old)), '本機較新 ⇒ 照舊：' + k); ok(!N(k, v(neu), v(neu)), '相同 ⇒ 照舊：' + k);
    for (const bad of ['', undefined, null, '昨天', '2026/12', '20261214111300', '2026/13/01 09:00', '2026/02/30 09:00', '2026/12/14 25:00', NaN, 0, 12345, {}]) ok(!N(k, v(bad), v(neu)) && !N(k, v(old), v(bad)), '一邊空白或看不懂 ⇒ 照舊：' + k + ' ' + String(bad));
    ok(!N(k, null, v(neu)) && !N(k, v(old), undefined), '一邊沒有內容 ⇒ 照舊：' + k);
  }
  ok(N(F, { exportedAt: '2026/9/2 9:05' }, { exportedAt: '2026/10/01 08:00' }) && !N(F, { exportedAt: '2026/10/01 08:00' }, { exportedAt: '2026/9/2 9:05' }), '沒補零也比得對（直接比字串會錯）');
  ok(N(F, { exportedAt: '2026-11-02 09:47' }, { exportedAt: '2026/11/02 09:48' }), '分隔號不同也比得對');
  ok(!N(E, { uploadedAt: '2026-11-20 17:51' }, { uploadedAt: 1796268903124 }), '一邊字串一邊毫秒 ⇒ 不比');
  for (const k of ['ec_momo_s1103|2026-11', 'ec_momo_rent|乙配|2026-11', 'ec_momo_c1105_ship|2026-11', 'ec_momo_products|甲配']) ok(!N(k, { uploadedAt: '2026-11-01 09:00', exportedAt: '2026/11/01 09:00' }, { uploadedAt: '2026-12-01 09:00', exportedAt: '2026/12/01 09:00' }), '這次不動：' + k);
}

// PChome 匯入成本的完成訊息（取實際那一行來跑）
{
  const ln = src.split('\n').find(l => l.includes("msg.textContent='已匯入共用成本表")), expr = ln.slice(ln.indexOf('msg.textContent=') + 16, ln.indexOf("; msg.style.color"));
  const t = pc => new Function('added', 'updated', 'prot', 'pc', 'return ' + expr)(1, 2, 0, pc);
  ok(t({ changed: 3, kept: 0 }).endsWith('。PChome 商品成本請在這一頁按「☁ 同步雲端」；共用成本表請到 MOMO 頁按「☁ 同步雲端」。'), 'PChome 成本有變 ⇒ 兩句');
  ok(t({ changed: 0, kept: 2 }).endsWith('個保留。共用成本表請到 MOMO 頁按「☁ 同步雲端」。') && !t({ changed: 0, kept: 0 }).includes('這一頁'), 'PChome 成本沒變 ⇒ 只有共用成本表');
}

// ── ② 計數與預覽一致 ──
{
  for (const k of SHOPEE) ok(!S(k), '預覽不列：' + k);
  for (const k of [SPLIT, ...RULES, ...UP, ...MOMO]) ok(S(k), '預覽要列：' + k);
  for (const k of [...CUP, ...PCH, 'ec_momo_optlog|麻吉', '__shop__|甲配']) ok(!S(k), 'MOMO 預覽不列：' + k);
  const all = [...SHOPEE, SPLIT, ...RULES, ...UP, ...MOMO, ...CUP, ...PCH, 'ec_momo_optlog|麻吉'];
  const regAll = { products: ['ec_momo_products|甲配'], rf: ['ec_momo_reconcile|甲配|2026-11'], origins: ['ec_momo_moplus_origins|MO+麻吉|2611'], cost: ['A'] };
  for (const k of all) eq(make(new Map(), new Set([k]), regAll).count(), S(k) ? 1 : 0, '這次開頁存過的：計數＝預覽 ' + k);
  for (const k of all.filter(k => !k.startsWith('ec_momo_optlog|') && !RULES.includes(k))) eq(make(new Map([[k, '{}']]), new Set(), regAll).count(), S(k) ? 1 : 0, '重新整理後本機有的：計數＝預覽 ' + k);
  for (const k of RULES) eq(make(new Map([[k, '{}']]), new Set(), {}).count(), 0, '規則設定重整後不算（沒有登記，sweep 也不撿）：' + k);
  eq(make(new Map([[SPLIT, '{}']]), new Set(), {}).count(), 1, '只有 ec_split 的電腦：MOMO 鈕仍會亮');
  eq(make(new Map([['ec_notes_dirty', JSON.stringify([SHOPEE[2]])], [SHOPEE[2], '{}'], ['ec_report_dirty', '{}']]), new Set([SHOPEE[0]]), {}).count(), 0, '只有蝦皮待推 ⇒ MOMO 鈕不亮');
}

// ── ③ 靜態檢查 ──
{
  const push = between('async function syncToCloud(', '\n}\n');
  ok(/const shopeeOnly=!\(allowKeys instanceof Set\);/.test(push), '沒傳 allowKeys 才是蝦皮鈕');
  const code = push.split('\n').filter(l => /shopeeOnly/.test(l) && !/^\s*\/\//.test(l) && !/const shopeeOnly=/.test(l));
  ok(code.length === 6 && code.every(l => /shopeeOnly(\?|&&|\))/.test(l)), '每一處都只在蝦皮鈕時生效（帶 allowKeys 的路徑照舊）', code.join('\n'));
  const a = push.indexOf('const _preSweep='), b = push.indexOf('_sweepAllLocalReportsIntoPending();'), c = push.indexOf('syncSweptOthers('), e = push.indexOf('await');
  ok(a > 0 && a < b && b < c && !/\bawait\b/.test(push.slice(a, c).replace(/\/\/.*$/gm, '')), '掃描 → 放回去之間沒有 await');
  const disp = push.slice(push.indexOf('_pendingSyncKeys.forEach(pk=>{'));
  ok(disp.indexOf('syncOwnerIsOther(_pendingKeyOwner(pk))) return;') < disp.indexOf("pk.startsWith('ec|filemeta|')"), '分派最前面就略過其他通路');
  ok(!/_cupRdHold\.forEach/.test(push), '蝦皮鈕不再因酷澎讀不到而彈窗');
  ok(/_prodDirtyShops=shopeeOnly\?\[\]:/.test(push), '蝦皮鈕不因 MOMO 主檔待推擋綠燈');
  ok(!/請到該賣場的「同步預覽」/.test(push), '擋下時不再指到不存在的蝦皮預覽');
  const pv = between('async function momoOpenSyncPreview(', '\n}\n');
  ok(/else items=items\.filter\(it=>momoPageSyncs\(it\.key,_pendingKeyOwner,cupIsOptlogKey\)\);/.test(pv), '預覽過濾用 momoPageSyncs');
  ok(/if\(!momoPageSyncs\(k,_pendingKeyOwner,cupIsOptlogKey\)\)return;/.test(COUNT), '計數也用 momoPageSyncs');
  ok(/serverMissing=!s\.exists\(\)&&!\(s\.metadata&&s\.metadata\.fromCache\)/.test(pv) && /!\(it\.kind==='酷澎報表' && it\.serverMissing\)/.test(pv), '#611：只有伺服器確認沒有的酷澎報表才不標可疑');
  ok(/it\.status==='diff' && momoCloudNewer\(it\.key,it\.localVal,it\._cloudVal\)\) it\.conflict=true;/.test(pv), '預覽：雲端較新設 conflict');
  ok(/it\.noPre=String\(it\.key\)\.startsWith\('ec_split\|'\) \|\| \(it\.status==='readfail'/.test(pv) && /!it\.suspicious && !it\.noPre && /.test(src), 'ec_split、酷澎讀取失敗預設不勾');
}
console.log((fail ? '✗ ' : '✓ ') + pass + ' 通過 / ' + fail + ' 失敗'); process.exit(fail ? 1 : 0);
