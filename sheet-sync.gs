/**
 * 「蝦皮每日營收」→ 元創儀表板「從試算表同步」唯讀 API
 *
 * ⚠ 這個檔案只是 repo 內的紀錄，不會自動部署。線上版本在 Apps Script 編輯器裡，
 *   改了這裡要手動貼過去；改了那裡也要回寫這裡，兩邊保持一致。
 *
 * 部署資訊：
 *   - 獨立專案（不是綁定在試算表上的），擁有者帳號不寫在這裡（repo 是公開的）。
 *     用 SpreadsheetApp.openById(SHEET_ID) 開「蝦皮每日營收」。
 *   - appsscript.json 的 oauthScopes：["https://www.googleapis.com/auth/spreadsheets"]
 *   - 網頁應用程式：執行身分「我」、具有存取權的使用者「所有人」。
 *   - 改程式後：部署 → 管理部署作業 → 編輯 → 版本選「新版本」→ 部署（網址不變）。
 *     不要按「新增部署作業」，那會產生新網址，前端 js/pages/sheetsync.js 的 SHEET_SYNC_URL 就連不到。
 * 本程式只讀取，不寫入任何儲存格。
 *
 *   ?from=2026-09-22&to=2026-09-28&callback=fn   → 逐日資料（to 必須早於今天）
 *   ?headers=1&month=2026-09                     → 只回該月分頁的表頭與欄位分類（檢查用）
 *   callback 參數（/^[A-Za-z_$][\w$]{0,63}$/）存在時回 JSONP：fn(JSON);
 *   前端一律用 JSONP 讀（fetch 會被 Google 轉址端回 404，實測）。
 */

const SHEET_ID = '1_H4mvwYgUQje1n6576uDCnYwd6trXJ5giKuD09rGz-w';
let CALLBACK_ = '';

const TZ_TODAY = 'Asia/Taipei';            // 判斷「今天」用的時區
const CN_MONTH = ['一','二','三','四','五','六','七','八','九','十','十一','十二'];
const MAX_SPAN_DAYS = 31;
const TOTAL_ROW_LABEL = '總計';
const DATE_HEADER = '日期';

// 第 5 版（2026-11-23）：酷澎第二館改成「酷澎玩樂」（playbox 玩樂盒子，2026-10-25 起有營收），露營館的寫法拿掉。
//   酷澎表頭三種寫法都認得：舊的「酷澎／營收」、平的兩欄「酷澎／營收」＋「酷澎玩樂／營收」、雙層「酷澎（合併）／好麻吉、玩樂」。
// 第 4 版（2026-11-19）：酷澎支援「第 1 列酷澎（合併）＋第 2 列 好麻吉／露營館」的表頭（第 5 版已改成玩樂）。
// 15 個資料欄（14 個必填＋1 個選填）。key（通路|指標）就是回傳 JSON 的欄位名。
const DATA_KEYS = [
  '玩樂盒子|營收', '玩樂盒子|廣告費',
  '生活好麻吉|營收', '生活好麻吉|廣告費',
  '維克生活|營收', '維克生活|廣告費',
  '森之旅|營收', '森之旅|廣告費',
  'MOMO|營收', 'MO+|營收', '酷澎|營收', '酷澎玩樂|營收', 'PChome|營收', '博客來|營收', 'Friday|營收',
];
// 選填欄：酷澎玩樂 2026-10-25 起才有營收，10、11 月分頁回填時加欄、12 月起一開始就有。分頁沒有這欄不算缺少，回傳值一律 ''（空白）；有這欄就照常讀。
//   2026-10 以前的分頁永遠不會有，所以不能做成必填。表頭兩種寫法都認得（見 SUB_HEADER_KEY）：
//   ・第 1 列「酷澎玩樂」、第 2 列「營收」
//   ・第 1 列「酷澎」（跟好麻吉那欄合併）、第 2 列「玩樂」
const OPTIONAL_KEYS = ['酷澎玩樂|營收'];
// 有 ROAS 欄的通路（ROAS 欄只略過、不讀）
const AD_CHANNELS = ['玩樂盒子', '生活好麻吉', '維克生活', '森之旅'];
const METRICS = ['營收', '廣告費'];
// 第 2 列直接寫子通路名的情況：子通路 → 第 1 列必須是的群組名
const SUB_CHANNEL_PARENT = { 'MOMO': 'MOMO', 'MO+': 'MOMO' };
// 第 1 列是群組名（合併儲存格）、第 2 列寫店名的情況：群組 → { 第 2 列 → 回傳 key }。回傳 key 不變，前端不用改。
//   雙層排法（12 月起、10／11 月回填也可以用）：「酷澎」合併兩欄，第 2 列「好麻吉」「玩樂」。
//   舊排法（第 1 列「酷澎」、第 2 列「營收」）仍然認得；同一個分頁兩種寫法指到同一個 key ⇒「資料欄重複」。
//   第 2 列寫「露營館」的不再認得（會列為無法辨識的資料欄，擋下）。
const SUB_HEADER_KEY = { '酷澎': { '好麻吉': '酷澎|營收', '玩樂': '酷澎玩樂|營收' } };
// 這個月（含）以後的分頁如果沒有任何玩樂欄，在 layout.notices 提醒（不擋同步；只出現在 ?headers=1 的檢查輸出）
const WANLE_NOTICE_FROM = '2026-10';
const WANLE_NOTICE_TEXT = '這個分頁沒有酷澎玩樂欄';
// 分隔欄右側的加總欄：表頭 → 回傳名（加底線前綴）
const CHECK_KEYS = {
  '蝦皮總營收': 'shopeeTotal',
  'MOMO': 'momoTotal',
  '酷澎': 'coupangTotal',
  '當日總營收': 'dayTotal',
};

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    CALLBACK_ = /^[A-Za-z_$][\w$]{0,63}$/.test(String(p.callback || '')) ? String(p.callback) : '';
    const ss = SpreadsheetApp.openById(SHEET_ID);
    if (p.headers) return json_(headersOnly_(ss, String(p.month || '')));
    return json_(readRange_(ss, String(p.from || ''), String(p.to || '')));
  } catch (err) {
    return json_(fail_('Apps Script 例外：' + (err && err.message ? err.message : err)));
  }
}

function readRange_(ss, from, to) {
  if (!validDate_(from) || !validDate_(to)) {
    return fail_('from / to 必須是有效日期，格式 YYYY-MM-DD（例 2026-09-22）');
  }
  if (from > to) return fail_('from（' + from + '）晚於 to（' + to + '）');
  const today = Utilities.formatDate(new Date(), TZ_TODAY, 'yyyy-MM-dd');
  if (to >= today) return fail_('只讀到昨天：to（' + to + '）必須早於今天（' + today + '）');
  const span = daysBetween_(from, to) + 1;
  if (span > MAX_SPAN_DAYS) return fail_('範圍 ' + span + ' 天，超過上限 ' + MAX_SPAN_DAYS + ' 天');
  const months = monthsBetween_(from, to);
  if (months.length > 2) return fail_('範圍跨了 ' + months.length + ' 個月，最多 2 個月');

  const out = { ok: true, sheets: [], readAt: new Date().toISOString(), rows: [], totals: {}, layouts: {}, error: null };
  for (const ym of months) {
    const r = readMonth_(ss, ym);
    if (!r.ok) return fail_(r.error, { sheet: r.sheet, header: r.header || null, layout: r.layout || null });
    out.sheets.push(r.sheet);
    out.totals[r.sheet] = r.total;
    out.layouts[r.sheet] = r.layout;
    r.rows.forEach(row => { if (row.date >= from && row.date <= to) out.rows.push(row); });
  }
  return out;
}

function readMonth_(ss, ym) {
  const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
  const name = sheetName_(y, m);
  const sh = ss.getSheetByName(name);
  if (!sh) {
    return { ok: false, sheet: name,
      error: '找不到分頁「' + name + '」。現有分頁：' + ss.getSheets().map(s => s.getName()).join('、') };
  }
  const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 3 || lastCol < 2) return { ok: false, sheet: name, error: '分頁「' + name + '」沒有資料' };

  const values = sh.getRange(1, 1, lastRow, lastCol).getValues();   // 原始值，不是顯示字串
  const a1Year = parseInt(String(values[0][0]).replace(/[^\d]/g, ''), 10);
  if (a1Year !== y) return { ok: false, sheet: name, error: name + ' 的 A1 是「' + values[0][0] + '」，應為年份 ' + y };
  if (norm_(values[1][0]) !== DATE_HEADER) {
    return { ok: false, sheet: name, error: name + ' 的 A2 是「' + values[1][0] + '」，應為「' + DATE_HEADER + '」' };
  }

  const header = readHeader_(sh, values, lastCol);
  const layout = classify_(header.r1, header.r2);
  if (layout.problems.length) {
    return { ok: false, sheet: name, header: headerTable_(header), layout: publicLayout_(layout, ym),
      error: name + ' 表頭檢查失敗：' + layout.problems.join('；') };
  }

  const tz = ss.getSpreadsheetTimeZone();
  const rows = [], seen = {};
  let total = null;
  for (let i = 2; i < values.length; i++) {
    const row = values[i], a = row[0];
    if (norm_(a) === TOTAL_ROW_LABEL) { total = pick_(row, layout); break; }
    if (a === '' || a === null) continue;                     // 空白列跳過
    const date = parseDateCell_(a, y, tz);
    if (!date || date.slice(0, 7) !== ym) {
      return { ok: false, sheet: name, error: name + ' 第 ' + (i + 1) + ' 列 A 欄「' + show_(a, tz) + '」不是本月日期' };
    }
    if (seen[date]) return { ok: false, sheet: name, error: name + ' 日期重複：' + date + '（第 ' + (i + 1) + ' 列）' };
    seen[date] = true;
    rows.push(Object.assign({ date: date }, pick_(row, layout)));
  }
  if (!total) return { ok: false, sheet: name, error: name + ' 找不到 A 欄為「' + TOTAL_ROW_LABEL + '」的列' };
  return { ok: true, sheet: name, rows: rows, total: total, layout: publicLayout_(layout, ym) };
}

// 第 1～2 列表頭。水平合併只有左上角有值 → 在合併範圍內往右補；垂直合併（U1:U2 等）值在第 1 列，第 2 列為空。
function readHeader_(sh, values, lastCol) {
  const merges = sh.getRange(1, 1, 1, lastCol).getMergedRanges()
    .map(mr => ({ row: mr.getRow(), col: mr.getColumn(), numCols: mr.getNumColumns() }));
  return headerRows_(values[0], values[1], merges);
}
// 純函式（node 測試用）：merges＝[{ row, col, numCols }]，row / col 從 1 起算；只處理從第 1 列開始的合併範圍。
function headerRows_(row1, row2, merges) {
  const r1 = row1.map(norm_), r2 = row2.map(norm_);
  (merges || []).forEach(mr => {
    if (mr.row !== 1) return;
    const c0 = mr.col - 1, n = mr.numCols;
    for (let c = c0 + 1; c < c0 + n && c < r1.length; c++) r1[c] = r1[c0];
  });
  return { r1: r1, r2: r2 };
}

// 以「第一個第 1、2 列皆空白的欄」為界：左邊只找資料欄，右邊只找加總欄。
function classify_(r1, r2) {
  const res = { cols: {}, checks: {}, data: {}, totalCols: {}, ignored: [], separator: null, problems: [] };
  const P = res.problems;

  let sep = -1;
  for (let c = 1; c < r1.length; c++) { if (!r1[c] && !r2[c]) { sep = c; break; } }
  if (sep < 0) {
    P.push('找不到分隔欄（第 1、2 列都空白的欄），無法區分資料欄與加總欄');
    return res;
  }
  res.separator = colLetter_(sep + 1);
  let subOnly = '';

  // 左側：資料欄
  for (let c = 1; c < sep; c++) {
    const a = r1[c], b = r2[c], L = colLetter_(c + 1);
    if (b === 'ROAS') {
      if (AD_CHANNELS.indexOf(a) >= 0) { res.ignored.push(L); continue; }
      P.push(L + ' 欄是 ROAS，但第 1 列「' + a + '」不是蝦皮四家之一');
      continue;
    }
    let key = null;
    if (a && METRICS.indexOf(b) >= 0) key = a + '|' + b;                         // 玩樂盒子+營收、酷澎+營收…
    else if (SUB_CHANNEL_PARENT[b] && a === SUB_CHANNEL_PARENT[b]) key = b + '|營收'; // MOMO+MOMO、MOMO+MO+
    else if (SUB_HEADER_KEY[a] && SUB_HEADER_KEY[a][b]) key = SUB_HEADER_KEY[a][b];   // 酷澎+好麻吉、酷澎+玩樂
    if (!key || DATA_KEYS.indexOf(key) < 0) {
      P.push('無法辨識的資料欄 ' + L + '（第 1 列「' + a + '」／第 2 列「' + b + '」）');
      continue;
    }
    if (key in res.cols) { P.push('資料欄重複：' + label_(key) + '（' + res.data[key] + '、' + L + '）'); continue; }
    res.cols[key] = c;
    res.data[key] = L;
    if (a === '酷澎' && b === '玩樂') subOnly = L;
  }
  const missing = DATA_KEYS.filter(k => !(k in res.cols) && OPTIONAL_KEYS.indexOf(k) < 0);
  if (missing.length) P.push('缺少 ' + missing.length + ' 個資料欄：' + missing.map(label_).join('、'));
  // 只有「酷澎／玩樂」、沒有好麻吉那一欄：上面已列為缺少「酷澎 營收」，這裡補一句原因
  if (subOnly && missing.indexOf('酷澎|營收') >= 0) {
    P.push(subOnly + ' 欄是「酷澎／玩樂」，但找不到「酷澎／好麻吉」（或「酷澎／營收」）那一欄');
  }

  // 右側：加總欄
  for (let c = sep + 1; c < r1.length; c++) {
    const a = r1[c], b = r2[c], L = colLetter_(c + 1);
    if (!a && !b) continue;
    const t = (a && b && a !== b) ? a + '|' + b : (a || b);
    const name = CHECK_KEYS[t];
    if (!name) { P.push('無法辨識的加總欄 ' + L + '「' + t + '」'); continue; }
    if (name in res.checks) { P.push('加總欄重複：「' + t + '」（' + res.totalCols[t] + '、' + L + '）'); continue; }
    res.checks[name] = c;
    res.totalCols[t] = L;
  }
  Object.keys(CHECK_KEYS).forEach(t => {
    if (!(CHECK_KEYS[t] in res.checks)) P.push('缺少加總欄「' + t + '」');
  });
  return res;
}

function pick_(row, layout) {
  const o = {};
  DATA_KEYS.forEach(k => { o[k] = (k in layout.cols) ? cell_(row[layout.cols[k]]) : ''; });   // 選填欄找不到 → ''
  Object.keys(layout.checks).forEach(n => { o['_' + n] = cell_(row[layout.checks[n]]); });
  return o;
}

// 數字原樣回傳；空白回 ''；其餘（文字格式的 "1,234"、"#REF!"、日期、勾選框）一律轉字串 → 前端列為「無法讀取」
function cell_(v) {
  if (v === '' || v === null) return '';
  if (typeof v === 'number') return isFinite(v) ? v : String(v);
  if (v instanceof Date) return '日期格式:' + v.toISOString();
  return String(v);
}

// A 欄可能是日期物件，也可能是「9/1」文字；年份一律以 A1 為準。
function parseDateCell_(v, year, tz) {
  const md = (v instanceof Date) ? Utilities.formatDate(v, tz, 'M/d') : String(v).trim();
  const m = md.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (!m) return null;
  const s = year + '-' + pad_(+m[1]) + '-' + pad_(+m[2]);
  return validDate_(s) ? s : null;
}

function headersOnly_(ss, month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return fail_('month 格式必須是 YYYY-MM（例 2026-09）');
  const y = +month.slice(0, 4), m = +month.slice(5, 7);
  if (m < 1 || m > 12) return fail_('月份不正確：' + month);
  const name = sheetName_(y, m);
  const sh = ss.getSheetByName(name);
  if (!sh) return fail_('找不到分頁「' + name + '」', { sheetsFound: ss.getSheets().map(s => s.getName()) });
  const lastCol = sh.getLastColumn();
  const values = sh.getRange(1, 1, 2, lastCol).getValues();
  const header = readHeader_(sh, values, lastCol);
  const layout = classify_(header.r1, header.r2);
  const ok = layout.problems.length === 0;
  return { ok: ok, sheet: name, a1: String(values[0][0]), a2: String(values[1][0]),
    layout: publicLayout_(layout, month), header: headerTable_(header),
    error: ok ? null : layout.problems.join('；') };
}

// notices：不擋同步的提醒；沒有提醒時不帶這個欄位（舊月份的輸出跟改版前逐字相同）。
function publicLayout_(l, ym) {
  const o = { separator: l.separator, data: l.data, totals: l.totalCols, ignoredRoas: l.ignored, problems: l.problems };
  const notices = layoutNotices_(l, ym);
  if (notices.length) o.notices = notices;
  return o;
}
function layoutNotices_(l, ym) {
  const out = [];
  if (l.separator && /^\d{4}-\d{2}$/.test(String(ym || '')) && ym >= WANLE_NOTICE_FROM && !('酷澎玩樂|營收' in l.cols)) {
    out.push(WANLE_NOTICE_TEXT);
  }
  return out;
}
function headerTable_(h) {
  return h.r1.map((v, i) => ({ col: colLetter_(i + 1), r1: v, r2: h.r2[i] }));
}
function sheetName_(y, m) { return y + CN_MONTH[m - 1] + '月'; }   // 例「2026九月」
function validDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function monthsBetween_(from, to) {
  const out = [];
  let y = +from.slice(0, 4), m = +from.slice(5, 7);
  const ey = +to.slice(0, 4), em = +to.slice(5, 7);
  while (y < ey || (y === ey && m <= em)) {
    out.push(y + '-' + pad_(m));
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}
function daysBetween_(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
function norm_(v) { return String(v == null ? '' : v).replace(/\s+/g, '').replace(/＋/g, '+'); }
function show_(v, tz) { return (v instanceof Date) ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v); }
function label_(key) { return key.replace('|', ' '); }
function pad_(n) { return (n < 10 ? '0' : '') + n; }
function colLetter_(n) {
  let s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
function fail_(msg, extra) {
  return Object.assign({ ok: false, sheets: [], readAt: new Date().toISOString(), rows: [], totals: {}, error: msg }, extra || {});
}
function json_(o) {
  if (CALLBACK_) {
    return ContentService.createTextOutput(CALLBACK_ + '(' + JSON.stringify(o) + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// 在編輯器手動執行：第一次會觸發授權，之後可用來自我檢查（結果在「執行記錄」）
function testSync() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  Logger.log(JSON.stringify(headersOnly_(ss, '2026-09'), null, 1));
  Logger.log(JSON.stringify(headersOnly_(ss, '2026-07')));
  Logger.log(JSON.stringify(headersOnly_(ss, '2026-11')));
  Logger.log(JSON.stringify(headersOnly_(ss, '2026-12')));
  Logger.log(JSON.stringify(readRange_(ss, '2026-09-22', '2026-09-28')).slice(0, 3000));
}
