/* ===================== 主程式核心 =====================
 * Store + 工具函式 + 設定常數 + App 物件核心（boot / login / 路由 / render）
 * 各頁面方法已拆到 js/pages/*.js（透過 Object.assign(App, ...) 合併）。
 * ===================================================== */
/* =========================================================================
 *  元創數位 · 績效管理
 *  純前端單檔應用：localStorage 帳號 + 部門/員工 CRUD
 *  ========================================================================= */

// 全域錯誤捕捉：把任何 JS 錯誤顯示在登入頁，避免無聲失敗
window.addEventListener('error', function(e) {
  var box = document.getElementById('js-status');
  if (box) box.textContent = '⚠ JS 錯誤：' + (e.message || e.error) + ' @ ' + (e.lineno || '?');
  else console.error('JS error before DOM ready:', e);
});

// ⚡ profit.js（~1.9MB）動態載入器：main.js 已拿掉靜態 import（登入不再等 1.9MB，手機到得了登入畫面）。
//   在「進淨利表 / 工作日誌」時 await window.__ensureProfit() → 載完才 render／才用 profit.js 的 window 匯出。
//   · 只載一次：promise 快取（__profitLoaded），切頁進出不重載；失敗會清掉、可重試。
//   · ?v= 讀 <meta app-version>（單一版號源、跟部署版號一致、不會漂；同 offices.js fetch pricing.json 的招式）。
//   · import('./profit.js') 在本模組（js/app.js）解析 → js/profit.js（相對路徑正確）。
// ══════ 雲端文件「緩存＋補套（cache + drain）」共用樣板 ══════
//   問題：profit.js 是【動態載入】（進淨利表才 import），但 firebase.js 在 boot 就訂閱雲端文件。首個快照到的時候
//   profit.js 定義的套用函式還不存在 → 被略過；之後文件內容不變、onSnapshot 不再觸發 → 初次 hydrate 永遠漏（換機／清快取後資料讀不回來）。
//   解法（每個「訂閱在 firebase.js、套用函式在動態載入模組」的雲端文件都要照做，新增文件時直接用這兩支，不要各自手寫）：
//     firebase.js 訂閱：  window.__cloudSubscribeCached(cloudObj, '__xxxCloudLatest', '__xxxApplyCloud', onErr)   → 先緩存最新快照、套用函式在才套用
//     動態模組定義套用函式後：  window.__cloudDrainLatest('__xxxCloudLatest', '__xxxApplyCloud')                     → 補套一次緩存
//   緩存名稱慣例 window.__<名稱>CloudLatest（undefined＝還沒收到第一個快照；其他狀況＝最新快照），其他程式靠它判斷「雲端資料到了沒」。
window.__cloudSubscribeCached = function (cloudObj, latestName, applyName, onErr) {
  return cloudObj.subscribe(function (data) {
    window[latestName] = data;
    if (typeof window[applyName] === 'function') window[applyName](data);
  }, onErr);
};
window.__cloudDrainLatest = function (latestName, applyName) {
  try {
    if (typeof window[latestName] !== 'undefined' && typeof window[applyName] === 'function') window[applyName](window[latestName]);
  } catch (e) { console.error('[drain] ' + applyName + ' 補套失敗', e); }
};
var PROFIT_BOOT_SUBS_WAIT_MS = 15000;   // 開站加速第二包：進淨利表等頁時最多等延後訂閱到齊幾毫秒
window.__profitLoaded = null;    // 載入 promise（第一次 __ensureProfit 呼叫時建立；≠已載完）
window.__profitReady = false;    // 🔴 true = profit.js 模組【已執行完、window 匯出/__profitTabHtml 都掛好】。判「已載」一律看這個，不要看 __profitLoaded（那只代表 promise 已建、可能還沒 resolve）
window.__ensureProfit = function () {
  if (window.__profitLoaded) return window.__profitLoaded;
  var ver = '';
  try { ver = (document.querySelector('meta[name="app-version"]') || {}).content || ''; } catch (e) {}
  // 開站加速第二包：profit.js 照舊馬上 import（守衛、drain 早點掛好），但 __profitReady 要等 firebase.js 延後的 23 份開站訂閱到齊
  //   （最多 15 秒，逾時就照今天的行為放行）。等待期間各頁維持既有的「淨利表載入中…」佔位，profit.js 的畫面跟今天一樣是在資料到了之後才畫。
  var subsP = (typeof window.__bootSubsWhenReady === 'function') ? window.__bootSubsWhenReady(PROFIT_BOOT_SUBS_WAIT_MS) : Promise.resolve(null);
  window.__profitLoaded = import('./profit.js?v=' + ver)
    .then(function (m) {
      return subsP.then(function (r) {
        if (r && r.timedOut) console.warn('[boot] 延後的開站訂閱 ' + (PROFIT_BOOT_SUBS_WAIT_MS / 1000) + ' 秒還沒到齊，照常開啟（還沒到的：' + r.pending.join('、') + '）');
        return m;
      });
    })
    .then(function (m) { window.__profitReady = true; return m; })   // resolve 後才算 ready
    .catch(function (e) { window.__profitLoaded = null; console.error('[profit] 動態載入失敗（可重試）', e); throw e; });
  return window.__profitLoaded;
};

// 叫貨系統（採購 → 叫貨，2026-12 從本機叫貨系統搬來；docs/plan-purchase-order.md）：js/purchase.js 一樣不靜態 import，
//   進叫貨頁時才載（purchase/app.html 的 bridge.js 也會呼叫這支）。
window.__purchaseLoaded = null;
window.__ensurePurchase = function () {
  if (window.__purchaseLoaded) return window.__purchaseLoaded;
  var ver = '';
  try { ver = (document.querySelector('meta[name="app-version"]') || {}).content || ''; } catch (e) {}
  window.__purchaseLoaded = import('./purchase.js?v=' + ver)
    .catch(function (e) { window.__purchaseLoaded = null; console.error('[叫貨] 動態載入失敗（可重試）', e); throw e; });
  return window.__purchaseLoaded;
};
// 書籤轉接視窗：叫貨書籤在 1688／倉儲後台按下時會開「儀表板網址?po-relay=1」的小視窗，用它的登入處理 /api（js/purchase.js poRelayStart）
if (/[?&]po-relay=1\b/.test(location.search)) {
  window.__ensurePurchase().then(function (m) { m.poRelayStart(); }).catch(function () {});
}

const Store = {
  KEYS: {
    users: 'ec.users',
    departments: 'ec.departments',
    employees: 'ec.employees',
    platforms: 'ec.platforms',
    platformsBackup: 'ec.platformsBackup',
    dailyTasks: 'ec.dailyTasks',
    session: 'ec.session',
    seeded: 'ec.seeded.v5',
  },
  _mem: {},
  _useMem: (function() {
    // 偵測 localStorage 可用性；data: URL / 隱私模式 / 沙箱 iframe 下會失敗
    try {
      const t = '__ec_test__';
      localStorage.setItem(t, '1');
      localStorage.removeItem(t);
      return false;
    } catch { return true; }
  })(),
  get(key, fallback) {
    if (this._useMem) {
      return this._mem[key] !== undefined ? this._mem[key] : fallback;
    }
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      this._useMem = true;
      __notifyStoreMemFallback('flip', 'Store.get 讀取失敗（值損毀或 localStorage 不可用）→ 已切記憶體模式', key, e);
      return this._mem[key] !== undefined ? this._mem[key] : fallback;
    }
  },
  set(key, value) {
    if (this._useMem) { this._mem[key] = value; return; }
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch (e) { this._useMem = true; this._mem[key] = value; __notifyStoreMemFallback('flip', 'Store.set 寫入失敗（配額滿或 localStorage 不可用）→ 已切記憶體模式', key, e); }
  },
  remove(key) {
    if (this._useMem) { delete this._mem[key]; return; }
    try { localStorage.removeItem(key); }
    catch (e) { this._useMem = true; delete this._mem[key]; __notifyStoreMemFallback('flip', 'Store.remove 刪除失敗（localStorage 不可用）→ 已切記憶體模式', key, e); }
  },
};

/* ------------- 密碼雜湊（同步 FNV-like，非真實安全方案，僅避免明碼儲存） ------------- */
function hashPassword(pw) {
  const s = String(pw) + '::ec-dashboard::v2';
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x12345678 >>> 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul((h2 + c) >>> 0, 0x85ebca6b) >>> 0;
    h2 = (h2 ^ (h2 >>> 13)) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/* ------------- 帳號狀態（#252）-------------
 * 停用（disabled）與刪除（deleted）都留在 ec.users 裡（username 與姓名永久佔用、舊紀錄仍查得到姓名），
 * 只是不能登入、不列入人員清單。舊資料沒有這兩個欄位 → 視為使用中。 */
function isUserActive(u) {
  return !!u && !u.disabled && !u.deleted;
}

/* ------------- 身分轉換（需求 3）-------------
 * 「誰做的」可能寫帳號（inna）也可能寫姓名（洪嘉蓮）→ 轉成同一個人。
 * 比對順序：帳號 → 姓名 → opts.aliases；trim（含全形空白）＋不分大小寫，與 users.js normId 一致。
 * users 必須傳完整 ec.users（不可先過濾停用／刪除，舊紀錄仍要對得到人；status 會標出來）。
 * 永遠回傳凍結物件。對不到 → ok:false、display 為原字（10/06 決定：sheet-import、陳大明不做對照，
 * 由呼叫端標「未對到帳號」）。同名不猜 → ok:false、reason 'ambiguous'＋candidates。 */
const _idNorm = s => String(s).trim().toLowerCase();
function makeUserIdentityResolver(users, opts) {
  const aliases = (opts && opts.aliases) || {};
  const byU = new Map(), byN = new Map();
  const add = (m, k, u) => { if (!k) return; const a = m.get(k) || []; if (!a.includes(u)) a.push(u); m.set(k, a); };
  (Array.isArray(users) ? users : []).forEach(u => {
    if (!u || typeof u.username !== 'string' || !u.username.trim()) return;
    add(byU, _idNorm(u.username), u);
    if (typeof u.name === 'string') add(byN, _idNorm(u.name), u);
  });
  const statusOf = u => u.deleted ? 'deleted' : (u.disabled ? 'disabled' : 'active');
  const hit = (input, u, matchedBy, n) => {
    const others = [...(byU.get(n) || []), ...(byN.get(n) || [])].filter(x => x !== u);
    const name = typeof u.name === 'string' ? u.name.trim() : '';
    return Object.freeze({
      ok: true, input, username: u.username, name, role: u.role || null, status: statusOf(u),
      matchedBy, reason: null, display: name || u.username,
      conflict: others.length > 0, candidates: Object.freeze(others.map(x => x.username)),
    });
  };
  const miss = (input, reason, display, cands) => Object.freeze({
    ok: false, input, username: null, name: null, role: null, status: null,
    matchedBy: null, reason, display, conflict: false, candidates: Object.freeze(cands || []),
  });
  const resolve = (raw, depth) => {
    if (raw == null) return miss(raw, 'empty', '');
    if (typeof raw !== 'string') return miss(raw, 'not-string', '');
    const n = _idNorm(raw);
    if (!n) return miss(raw, 'empty', '');
    const us = byU.get(n) || [];
    if (us.length === 1) return hit(raw, us[0], 'username', n);
    if (us.length > 1) {
      const exact = us.filter(u => u.username === raw.trim());
      if (exact.length === 1) return hit(raw, exact[0], 'username', n);
      return miss(raw, 'ambiguous', raw.trim(), us.map(u => u.username));
    }
    const ns = byN.get(n) || [];
    if (ns.length === 1) return hit(raw, ns[0], 'name', n);
    if (ns.length > 1) return miss(raw, 'ambiguous', raw.trim(), ns.map(u => u.username));
    if (!depth) {
      const ak = Object.keys(aliases).find(k => _idNorm(k) === n);
      if (ak) {
        const r = resolve(String(aliases[ak]), 1);
        if (r.ok) return Object.freeze({ ...r, input: raw, matchedBy: 'alias' });
      }
    }
    return miss(raw, 'unmatched', raw.trim());
  };
  return raw => resolve(raw, 0);
}
function resolveUserIdentity(raw, users, opts) {
  const list = users || ((typeof window !== 'undefined' && window.Store && window.Store.get) ? (window.Store.get(window.Store.KEYS.users, []) || []) : []);
  return makeUserIdentityResolver(list, opts)(raw);
}

/* ------------- 歷年營收比較（首頁，塊 1：資料＋純函式，尚未接畫面）-------------
 * 來源：≤2025 讀 data/revenue-history.json 的 years；≥2026 用 ec.platforms 各通路 p.daily 按月加總（同首頁 +v || 0）。
 * 同一年只用一個來源：history 有的年份完全不看 daily。MO+ 一律併入 MOMO。不改傳入的 platforms / daily。
 * cutoff（'YYYY-MM-DD'，畫面會傳 _dataCutoff）：daily 只算到 cutoff 當天（含），之後的日期與月份一律不算／null，
 *   與首頁「資料截止日」口徑一致（避免同一個月各通路填到不同天）。
 * @rev-hist-begin（node 測試靠這兩個標記切出本段，勿刪） */
const _RH_DATE = /^\d{4}-\d{2}-\d{2}$/;
const _RH_ORDER = Object.freeze(['生活好麻吉', '玩樂盒子', '森之旅', '維克生活', 'MOMO', '酷澎', '酷澎玩樂', 'PChome', '博客來', 'Friday']);
const _rhName = n => (n === 'MO+' ? 'MOMO' : n);
// 每通路只掃一次 daily → { byYear: { 'YYYY': { 通路: [12] } }, names: 通路出現順序（已併 MO+） }
//   該月沒有任何日期 key → null；有 key 但值是空字串 / 非數字 → 算 0。until（選填）之後的日期略過。
function _rhScan(platforms, until, onlyYear) {
  const byYear = {}, names = [];
  (Array.isArray(platforms) ? platforms : []).forEach(p => {
    if (!p || typeof p.name !== 'string' || !p.name) return;
    const name = _rhName(p.name);
    if (!names.includes(name)) names.push(name);
    const daily = (p.daily && typeof p.daily === 'object') ? p.daily : {};
    Object.keys(daily).forEach(d => {
      if (!_RH_DATE.test(d) || (until && d > until)) return;
      const y = d.slice(0, 4);
      if (onlyYear != null && y !== onlyYear) return;
      const m = +d.slice(5, 7) - 1;
      if (!(m >= 0 && m < 12)) return;
      const yo = byYear[y] || (byYear[y] = {});
      const arr = yo[name] || (yo[name] = new Array(12).fill(null));
      arr[m] = (arr[m] || 0) + (+daily[d] || 0);
    });
  });
  return { byYear, names };
}
// { 通路: [12 個月] }；until 選填（'YYYY-MM-DD'，晚於它的日期不算）
function revHistMonthlyByChannel(platforms, year, until) {
  const y = String(year);
  const { byYear, names } = _rhScan(platforms, until, y);
  const yo = byYear[y] || {}, out = {};
  names.forEach(n => { out[n] = yo[n] || new Array(12).fill(null); });
  return out;
}
// → { years: 新到舊, channels, data: { 年: { 通路: [12] } }（整年全 null 的通路省略）, partial: { 年: 月索引 | null } }
function revHistBuild(history, platforms, cutoff) {
  const hy = (history && history.years && typeof history.years === 'object') ? history.years : {};
  const cut = (typeof cutoff === 'string' && _RH_DATE.test(cutoff)) ? cutoff : null;
  const cutY = cut ? +cut.slice(0, 4) : null, cutM = cut ? +cut.slice(5, 7) - 1 : null;
  const { byYear, names } = _rhScan(platforms, cut);
  const histYears = Object.keys(hy).filter(k => /^\d{4}$/.test(k));
  const years = [...new Set([...histYears, ...Object.keys(byYear)])].map(Number)
    .filter(y => cutY == null || y <= cutY).sort((a, b) => b - a);
  const data = {}, partial = {}, seen = [];
  years.forEach(y => {
    const fromHist = histYears.includes(String(y));
    const src = (fromHist ? hy[String(y)] : byYear[String(y)]) || {};
    const row = {};
    Object.keys(src).forEach(ch => {
      const raw = Array.isArray(src[ch]) ? src[ch] : [];
      const name = _rhName(ch);
      const arr = row[name] || (row[name] = new Array(12).fill(null));
      for (let m = 0; m < 12; m++) {
        const v = raw[m];
        if (v == null || v === '') continue;
        arr[m] = (arr[m] || 0) + (+v || 0);
      }
    });
    let pIdx = null;
    if (y === cutY) {
      const lastDay = new Date(cutY, cutM + 1, 0).getDate();
      if (+cut.slice(8, 10) < lastDay) pIdx = cutM;
      Object.values(row).forEach(arr => { for (let m = cutM + 1; m < 12; m++) arr[m] = null; });
    }
    Object.keys(row).forEach(n => {
      if (row[n].every(v => v == null)) delete row[n];
      else if (!seen.includes(n)) seen.push(n);
    });
    data[y] = row;
    partial[y] = pIdx;
  });
  const channels = [
    ..._RH_ORDER.filter(n => seen.includes(n)),
    ...names.filter(n => !_RH_ORDER.includes(n) && seen.includes(n)),
    ...seen.filter(n => !_RH_ORDER.includes(n) && !names.includes(n)),
  ];
  return { years, channels, data, partial };
}
// 讀 data/revenue-history.json（?v=版號，同 offices.js 讀 pricing.json）。成功快取、失敗 console.warn 回 null（不快取，下次重試）。
let _rhLoading = null;
function revHistLoad() {
  if (_rhLoading) return _rhLoading;
  const p = (async () => {
    try {
      const ver = document.querySelector('meta[name="app-version"]')?.content || '';
      const res = await fetch(`data/revenue-history.json?v=${ver}`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (!json || typeof json.years !== 'object' || !json.years) throw new Error('格式不符（缺 years）');
      return json;
    } catch (e) {
      console.warn('revenue-history.json 載入失敗：', e);
      return null;
    }
  })();
  _rhLoading = p;
  p.then(r => { if (!r && _rhLoading === p) _rhLoading = null; });
  return p;
}
const RevHist = Object.freeze({
  CHANNEL_ORDER: _RH_ORDER,
  monthlyByChannel: revHistMonthlyByChannel,
  build: revHistBuild,
  load: revHistLoad,
});
/* @rev-hist-end */

/* ------------- 種子資料（冪等，只補缺漏，不覆蓋使用者輸入） -------------
 * 每次載入都會跑，但只在某個鍵不存在時才寫入預設值；
 * 加上對舊版員工資料 schema（orders/items/...）的就地遷移。
 * 想完全重置請按登入頁的「↻ 重設範例資料」。
 */
function seedData() {
  const defaultPwHash = hashPassword('admin123');

  // Users：只在「雲端訂閱 ready」且「真的完全沒有 admin」時補預設 admin。
  //
  // ⚠ 資料保護（Kelly 事件的元兇）：Firestore SDK 有 local cache，重整時初始
  //   snapshot 可能是舊 cache 狀態（比伺服器晚幾秒同步）。舊版在此對每個 user
  //   forEach 補 q1/q2/q3/q4/departments 後 Store.set(users, users) 寫回雲端 —
  //   這會把「伺服器上剛寫入的新資料」覆蓋成「cache 中的舊資料」（因為寫入基於
  //   cache 中看到的 users）。已移除整段 migration 寫回。
  //   相容性：computeScore/getUserDepts 都有 fallback，缺欄位不會壞事。
  const cloudReady = !!(window.__cloudStore && window.__firstMainSnapshotDone);
  if (!cloudReady) return;
  const users = Store.get(Store.KEYS.users, []);
  if (!users.some(u => u.role === 'admin')) {
    users.push({ username: 'admin', password: defaultPwHash, name: '陳大明', role: 'admin', departments: [], q1: null, q2: null, q3: null, q4: null });
    Store.set(Store.KEYS.users, users);
  }

  // Departments：完全沒有才補預設 4 個辦公室
  const departments = Store.get(Store.KEYS.departments);
  if (!departments || departments.length === 0) {
    Store.set(Store.KEYS.departments, [
      { id: 'd1', name: '行銷', color: '#ec4899' },
      { id: 'd2', name: '採購', color: '#10b981' },
      { id: 'd3', name: '商開', color: '#6366f1' },
      { id: 'd4', name: '設計', color: '#8b5cf6' },
    ]);
  }

  // 績效管理已直接讀取使用者帳號，不再需要獨立的 employees 資料；
  // 舊版的 ec.employees 留在 localStorage 不會影響運作。

  Store.set(Store.KEYS.seeded, true);
}

/* ------------- 計算年度績效分數（Q1–Q4 平均，0–100） ------------- */
function computeScore(emp) {
  const qs = [emp.q1, emp.q2, emp.q3, emp.q4].filter(q => typeof q === 'number' && !isNaN(q));
  if (qs.length === 0) return 0;
  return Math.round(qs.reduce((s, q) => s + q, 0) / qs.length);
}
function getQuarterScore(emp, q) {
  const v = emp[q];
  return typeof v === 'number' && !isNaN(v) ? v : null;
}
// 取得使用者所屬辦公室清單（相容舊欄位 department）
function getUserDepts(user) {
  if (!user) return [];
  if (Array.isArray(user.departments)) return user.departments.filter(Boolean);
  if (user.department) return [user.department];
  return [];
}
function getUserDeptLabel(user) {
  const list = getUserDepts(user);
  return list.length ? list.join('・') : '全公司';
}
function canAccessOffice(user, dept) {
  if (!user || !dept) return false;
  if (user.role === 'admin') return true;
  if (user.crossOfficeAccess === true) return true;
  // 行銷部門可進「設計」辦公室（d4），對 KPI 紀錄做退回審核
  if (dept.id === 'd4' && getUserDepts(user).includes('行銷')) return true;
  return getUserDepts(user).includes(dept.name);
}

// 辦公室內可細分的功能（per-dept feature list）
// 預設此 dept 沒有 features 設定 = 全部都有（往後相容舊資料）
const OFFICE_FEATURES = {
  '行銷': [
    { key: 'calendar',   label: '工作日誌' },
    { key: 'kpi',        label: 'KPI' },
    { key: 'profit',     label: '淨利表' },
    { key: 'insight',    label: '洞察表' },
    { key: 'lineNotify', label: 'LINE 通知設定' },
  ],
  '採購': [
    { key: 'kpi',      label: 'KPI' },
    { key: 'pricing',  label: '訂價表' },
  ],
};
function hasOfficeFeature(user, deptName, featureKey) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (!getUserDepts(user).includes(deptName)) return false;
  const features = user.officeFeatures && user.officeFeatures[deptName];
  if (!Array.isArray(features)) return true; // 舊資料 = 全部都有
  return features.includes(featureKey);
}

function trendFromQuarters(emp) {
  const a = emp.q3, b = emp.q4;
  if (typeof a !== 'number' || typeof b !== 'number') return 'flat';
  if (b - a >= 2) return 'up';
  if (a - b >= 2) return 'down';
  return 'flat';
}

/* ------------- 工具 ------------- */
const uid = () => Math.random().toString(36).slice(2, 10);
const DEPT_COLORS = ['#6366f1','#10b981','#f59e0b','#3b82f6','#ec4899','#8b5cf6','#ef4444','#14b8a6','#64748b'];

/* ------------- 平台營收（儀表板首頁） ------------- */
const PLATFORMS = [
  { name: '生活好麻吉', icon: '🛍️', color: '#f59e0b', today: 284500, yesterday: 253114, week: 1820000, month: 6840000 },
  { name: '玩樂盒子',   icon: '🎁', color: '#6366f1', today: 156200, yesterday: 144362, week: 1050000, month: 3920000 },
  { name: '森之旅',     icon: '🌲', color: '#10b981', today: 198700, yesterday: 188163, week: 1380000, month: 5180000 },
  { name: '維克生活',   icon: '🏡', color: '#14b8a6', today: 92300,  yesterday: 94279,  week: 640000,  month: 2410000 },
  { name: 'MOMO',       icon: '🛒', color: '#ec4899', today: 612800, yesterday: 517131, week: 4050000, month: 15240000 },
  { name: 'MO+',        icon: '💎', color: '#db2777', today: 245400, yesterday: 230856, week: 1620000, month: 6120000 },
  { name: '酷澎',       icon: '🚀', color: '#3b82f6', today: 421900, yesterday: 367829, week: 2810000, month: 10580000 },
  // 酷澎第二館「酷澎玩樂」（playbox 玩樂盒子，2026-10-25 起有營收）。「酷澎」這筆 name 不改（資料 key），畫面顯示「酷澎好麻吉」（platformDisplayName）。
  //   2026-10-25～11-30 的「酷澎」原本是好麻吉＋玩樂合計，由試算表回填拆開（sheetsync 的「酷澎拆分」）。不帶假數字。
  //   ⚠ 正式環境要另外把這筆 append 到雲端 ec.platforms「最後面」（首頁存檔照陣列位置寫，插在中間會讓後面的通路位置往後挪）。
  { name: '酷澎玩樂', icon: '🧸', color: '#1d4ed8' },
  // 2026-09 新增三通路：只有營收、沒有廣告費 / ROAS（不進 PLATFORMS_WITH_AD_SPEND）。
  //   ⚠ 這裡只是雲端 ec.platforms 為 null 時的種子；正式環境要另外把三筆物件 append 進 Firestore 才會出現。
  { name: 'PChome',     icon: '🅿️', color: '#dc2626' },
  { name: '博客來',     icon: '📚', color: '#0891b2' },
  { name: 'Friday',     icon: '🛍️', color: '#8b5cf6' },
];
const fmtNTD = n => 'NT$ ' + Math.round(n).toLocaleString();

// 有廣告費的平台（其他平台不填、不顯示廣告費欄位）
const PLATFORMS_WITH_AD_SPEND = new Set(['生活好麻吉', '玩樂盒子', '森之旅', '維克生活']);

// 不參與「資料截止日」判斷的平台：小量通路常整天 0 營收，不能讓它們把全站預設檢視日往回拖
//   （dashboard.js 的 activePlatforms 會先剔除這些）。與 PLATFORMS_WITH_AD_SPEND 同款白名單寫法。
//   酷澎玩樂營收小、常有 0 的日子，一樣不算。
const PLATFORMS_EXCLUDED_FROM_CUTOFF = new Set(['PChome', '博客來', 'Friday', '酷澎玩樂']);

// 平台所屬通路（卡片上的色標用）
const PLATFORM_MARKETPLACE = {
  '生活好麻吉': 'shopee', '玩樂盒子': 'shopee', '森之旅': 'shopee', '維克生活': 'shopee',
  'MOMO': 'momo', 'MO+': 'momo',
  '酷澎': 'coupang', '酷澎玩樂': 'coupang',
  'PChome': 'pchome', '博客來': 'books', 'Friday': 'friday',
};
// 通路 logo 圖檔（檔案放在 logos/ 資料夾；檔名大小寫要與 assets/ 一致，GitHub Pages 區分大小寫）
const MARKETPLACE_BADGE = {
  shopee:  { src: 'assets/logos/shopee.png',  name: '蝦皮' },
  momo:    { src: 'assets/logos/momo.png',    name: 'MOMO' },
  coupang: { src: 'assets/logos/coupang.png', name: '酷澎' },
  pchome:  { src: 'assets/logos/PChome.png',  name: 'PChome' },
  books:   { src: 'assets/logos/books.png',   name: '博客來' },
  friday:  { src: 'assets/logos/friday.png',  name: 'Friday' },
};
// 每日營收填寫表格 / 本月明細的分群「區段」：一個區段可含多個 marketplace（其他通路 = 3 個）。
//   區段沒有任何平台在資料裡時，兩處都不畫（程式先上、資料後補的空窗期畫面與現在完全一樣）。
const MARKETPLACE_SECTIONS = [
  { key: 'shopee',  name: '蝦皮',     tint: '#ee4d2d', markets: ['shopee'] },
  { key: 'momo',    name: 'MOMO',     tint: '#ec4899', markets: ['momo'] },
  { key: 'coupang', name: '酷澎',     tint: '#3b82f6', markets: ['coupang'] },
  { key: 'other',   name: '其他通路', tint: '#64748b', markets: ['pchome', 'books', 'friday'] },
];
// 通路的【畫面顯示名稱】（#505）。🔴 只改顯示、不改鍵：ec.platforms 的 name 同時是資料 key（查表、分群、存檔、試算表欄名、
//   歷年表 data-rh-*、戰情室 Worker），一律用原名；只有寫進 HTML 文字、title、Chart.js labels、確認視窗標題時才用這支。
//   「酷澎」這筆從 2026-10-25 起拆出「酷澎玩樂」，所以顯示「酷澎好麻吉」（所有月份一樣，不分月份）。
const PLATFORM_DISPLAY_NAMES = Object.freeze({ '酷澎': '酷澎好麻吉' });
function platformDisplayName(name) {
  return Object.prototype.hasOwnProperty.call(PLATFORM_DISPLAY_NAMES, name) ? PLATFORM_DISPLAY_NAMES[name] : name;
}
function marketplaceSectionOf(platformName) {
  const m = PLATFORM_MARKETPLACE[platformName] || 'shopee';
  return MARKETPLACE_SECTIONS.find(s => s.markets.includes(m)) || MARKETPLACE_SECTIONS[0];
}
function marketplaceBadgeHtml(platformName) {
  const m = PLATFORM_MARKETPLACE[platformName] || 'shopee';
  const s = MARKETPLACE_BADGE[m];
  return `<div style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
    <img src="${s.src}" alt="${s.name}"
      style="width:36px;height:36px;object-fit:contain;border-radius:8px;flex-shrink:0">
    <span style="font-size:16px;font-weight:800;color:var(--text);letter-spacing:.3px">${escapeHtml(platformName)}</span>
  </div>`;
}

// 平台分組（用於儀表板上方 5 張總覽卡；成員都不在資料裡的群組不畫）
//   ⚠ 未來新增的小通路一律併進「其他通路」的 members，不要開第六張卡：五張一排已是 1280 寬的極限（見 css/main.css .summary-grid）。
const PLATFORM_GROUPS = [
  { name: '全通路總營收', icon: '🏪', color: '#0f172a', members: ['生活好麻吉','玩樂盒子','森之旅','維克生活','MOMO','MO+','酷澎','酷澎玩樂','PChome','博客來','Friday'] },
  { name: '蝦皮營收',     logo: 'assets/logos/shopee.png',  color: '#ee4d2d', members: ['生活好麻吉','玩樂盒子','森之旅','維克生活'] },
  { name: 'MOMO營收',     logo: 'assets/logos/momo.png',    color: '#e6007e', members: ['MOMO','MO+'] },
  { name: '酷澎營收',     logo: 'assets/logos/coupang.png', color: '#3b82f6', members: ['酷澎', '酷澎玩樂'] },
  { name: '其他通路',     icon: '🏬',                        color: '#64748b', members: ['PChome','博客來','Friday'] },
];

/* ------------- 日期工具 ------------- */
function toDateStr(d) {
  // local-time YYYY-MM-DD (避免 toISOString 的 UTC 偏差導致跨日)
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function eachDay(startStr, endStr, fn) {
  const start = new Date(startStr + 'T00:00:00');
  const end = new Date(endStr + 'T00:00:00');
  for (let d = start; d <= end; d = addDays(d, 1)) fn(toDateStr(d));
}
function sumDaily(daily, startStr, endStr) {
  if (!daily || !startStr || !endStr || startStr > endStr) return 0;
  let s = 0; eachDay(startStr, endStr, k => { s += +daily[k] || 0; });
  return s;
}
function getRangeDates(range, customStart, customEnd) {
  const now = new Date();
  const today = toDateStr(now);
  if (range === 'today')     return { start: today, end: today, label: '今日' };
  if (range === 'yesterday') { const y = toDateStr(addDays(now, -1)); return { start: y, end: y, label: '昨日' }; }
  if (range === 'week') {
    // 本週週一 → 今天
    const dow = now.getDay() || 7; // Sun=0→7, Mon=1, ... Sat=6
    return { start: toDateStr(addDays(now, -(dow - 1))), end: today, label: '本週' };
  }
  if (range === 'month') {
    const m1 = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: toDateStr(m1), end: today, label: '本月' };
  }
  if (range === 'custom') {
    const s = customStart || toDateStr(addDays(now, -6));
    const e = customEnd   || today;
    const label = (s === e) ? s.replace(/-/g, '/') : `${s.replace(/-/g, '/')} ~ ${e.replace(/-/g, '/')}`;
    return { start: s, end: e, label };
  }
  return { start: today, end: today, label: '今日' };
}

/* ------------- 平台資料遷移：舊 schema → 每日序列 daily{} -------------
 * 只做 schema 轉換：保留已有的 daily 資料；缺欄位時補空物件 {}。
 * **不再自動補假資料**（避免顯示沒填過的日期還有數字）。
 */
function migratePlatforms(platforms) {
  if (!Array.isArray(platforms)) return platforms;
  let changed = false;
  const out = platforms.map(p => {
    if (p.daily && typeof p.daily === 'object') {
      return p; // 已是新版（不論是否為空）
    }
    changed = true;
    return { name: p.name, icon: p.icon, color: p.color, daily: {}, dailyAdSpend: p.dailyAdSpend || {}, dailyBy: p.dailyBy || {} };
  });
  return changed ? out : platforms;
}

/* (已移除 ensureDailyRecent — 不再自動補空白日子的假數字) */

/* ------------- 每日工作進度 ------------- */
const DAILY_TASK_STATUS = {
  '進行中': { color: '#3b82f6', bg: '#dbeafe', emoji: '🔵' },
  '已完成': { color: '#10b981', bg: '#d1fae5', emoji: '✅' },
  '遇阻':   { color: '#ef4444', bg: '#fee2e2', emoji: '⚠️' },
  '待開始': { color: '#6b7280', bg: '#e5e7eb', emoji: '⏳' },
};
const DAILY_TASK_STATUS_LIST = Object.keys(DAILY_TASK_STATUS);

// 工作內容分類（行銷專用，但結構通用）
// 淨利表 / 洞察表 / 影片拍攝；洞察表底下還有第二層分群
const TASK_CATEGORIES = [
  {
    name: '淨利表',
    color: '#f59e0b',
    items: ['高利潤商品', '賠錢中', '低淨利', '危險商品', '低效廣告'],
  },
  {
    name: '洞察表',
    color: '#8b5cf6',
    groups: [
      { name: '下滑類', items: ['重跌品', '衰退品'] },
      { name: '成長類', items: ['爆發品', '成長品'] },
      { name: '轉換類', items: ['零轉換', '弱轉換', '轉換偏低'] },
    ],
  },
  {
    name: '拍攝',
    color: '#0d9488',
    items: ['室內', '戶外'],
  },
  {
    name: '其他',
    color: '#6b7280',
    items: [],
  },
];
const TASK_CATEGORY_NAMES = TASK_CATEGORIES.map(c => c.name);
// 舊名 → 新名對應，避免歷史資料的分類找不到 meta
const TASK_CATEGORY_ALIASES = {
  '影片拍攝': '拍攝',
};
function getCategoryMeta(name) {
  const canonical = TASK_CATEGORY_ALIASES[name] || name;
  return TASK_CATEGORIES.find(c => c.name === canonical) || null;
}
function getCategoryItems(name) {
  const c = getCategoryMeta(name);
  if (!c) return [];
  if (c.items) return c.items;
  if (c.groups) return c.groups.flatMap(g => g.items);
  return [];
}

function todayStr() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}
function genId() {
  // Math.random is intentional here — not in workflow script context
  return 't_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

/* ------------- 各辦公室頁面設定 ------------- */
const OFFICE_CONFIG = {
  d1: {
    icon: '📣',
    subtitle: '',
    stats: [
      { icon: '📣', label: '進行中活動', value: '0', meta: '本月新增 0 檔' },
      { icon: '👥', label: '月觸及人數', value: '0', meta: '較上月 —' },
      { icon: '💰', label: '本月廣告支出', value: 'NT$0', meta: '預算使用 0%' },
      { icon: '🎯', label: '平均轉換率', value: '0%', meta: '較上月 —' },
    ],
    tabs: [
      { key: 'profit', title: '淨利表', customHtml: window.__profitTabHtml || '' },
      { key: 'insight', title: '洞察表',
        heads: ['維度', '指標', '數值', '備註'],
        rows: [
          ['年齡層', '25–34 佔比', '38%', '主力客群'],
          ['地區',   '雙北佔比',   '54%', '南部待開發'],
          ['通路',   'IG 轉換率',  '4.2%', '高於整體平均'],
          ['時段',   '晚間 20–22 點瀏覽佔比', '34%', '主要瀏覽時段'],
          ['客單價', '本月平均',   'NT$ 1,280', '較上月 ↑ 6%'],
        ],
      },
    ],
  },
  d2: {
    icon: '🛒',
    subtitle: '供應商管理、採購單與成本控制',
    stats: [
      { icon: '🏭', label: '合作供應商', value: '0', meta: '本月新增 0 家' },
      { icon: '📋', label: '待處理採購單', value: '0', meta: '逾期 0 張' },
      { icon: '💵', label: '本月採購金額', value: 'NT$0', meta: '較上月 —' },
      { icon: '⏱️', label: '平均交期', value: '0 天', meta: '較上月 —' },
    ],
    tabs: [],
  },
  d3: {
    icon: '💼',
    subtitle: '商業開發、合作洽談與客戶關係',
    stats: [
      { icon: '🔥', label: '本月熱銷品項', value: '0', meta: '較上月 —' },
      { icon: '📦', label: '待評估商品', value: '0', meta: '本週新增 0 件' },
      { icon: '✅', label: '已推薦進貨', value: '0', meta: '採購確認 0 件' },
      { icon: '💰', label: '預估毛利率', value: '0%', meta: '目標 35%' },
    ],
    tabs: [
      { key: 'trend-radar', title: '🔥 熱搜雷達', dynamic: 'trend-radar' },
      { key: 'new-products', title: '🆕 新品表', dynamic: 'new-products' },
      { key: 'ai-select', title: '🤖 AI 選品', dynamic: 'ai-select' },
      { key: 'supplier', title: '🏭 供應商管理', dynamic: 'supplier-mgmt' },
      { key: 'profit-calc', title: '💰 毛利試算機', dynamic: 'profit-calc' },
      { key: 'competitor', title: '📈 競品追蹤', dynamic: 'competitor-track' },
      { key: 'launch', title: '🗓️ 上架計劃表', dynamic: 'launch-plan' },
      { key: 'overview', title: '📊 選品總覽', customHtml: `
        <div class="table-card" style="margin-bottom:16px">
          <div class="table-card-header"><h3>本月選品狀態</h3></div>
          <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;padding:16px">
            <div style="text-align:center;padding:20px;background:var(--bg-card,#f0fdf4);border-radius:10px">
              <div style="font-size:32px;font-weight:700;color:#059669">0</div>
              <div style="font-size:13px;color:#059669;margin-top:4px">✅ 推薦進貨</div>
            </div>
            <div style="text-align:center;padding:20px;background:var(--bg-card,#fffbeb);border-radius:10px">
              <div style="font-size:32px;font-weight:700;color:#d97706">0</div>
              <div style="font-size:13px;color:#d97706;margin-top:4px">👀 觀察中</div>
            </div>
            <div style="text-align:center;padding:20px;background:var(--bg-card,#fef2f2);border-radius:10px">
              <div style="font-size:32px;font-weight:700;color:#dc2626">0</div>
              <div style="font-size:13px;color:#dc2626;margin-top:4px">❌ 不建議</div>
            </div>
          </div>
        </div>
        <div class="table-card" style="margin-bottom:16px">
          <div class="table-card-header"><h3>熱門品類排行</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>品類</th><th>評估件數</th><th>推薦率</th><th>平均毛利率</th><th>趨勢</th></tr></thead>
              <tbody>
                <tr><td colspan="5" style="text-align:center;color:#9ca3af;padding:20px">暫無資料</td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <div class="table-card">
          <div class="table-card-header"><h3>近期推薦進貨清單</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>商品名稱</th><th>品類</th><th>預估毛利率</th><th>建議首批量</th><th>狀態</th></tr></thead>
              <tbody>
                <tr><td colspan="5" style="text-align:center;color:#9ca3af;padding:20px">暫無資料</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      ` },
    ],
  },
  d4: {
    icon: '🎨',
    subtitle: '設計團隊個人績效',
    stats: [], // 改用 KPI 頁的自訂統計
    tabs: [
      { key: 'kpi', title: '個人績效', dynamic: 'design-kpi' },
    ],
  },
};

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

function showToast(message, type = '', duration = 2200) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.className = `toast show ${type}`;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), duration);
}

/* ============================================================
 *  主 App 物件
 * ============================================================ */
const App = {
  route: 'employees',
  filter: { dept: 'all', quarter: 'all', range: 'today', customStart: '', customEnd: '', officeTab: {}, dailyProgress: { employee: 'all', status: 'all', dateFrom: '', dateTo: '' }, dashboardMarketing: { employee: 'all' } },

  // E-0b：開站探針（從 init 抽出成具名方法 —— 讓驗收能從 Console 直接呼叫）。
  //   記憶體模式在雲端同步下是正常狀態；只有 localStorage 真的寫不進去（配額滿 / 隱私模式）才通報。
  //   通報升級自 console.warn（原本只有 Console 紅字，使用者看不到）；狀況持續時每次開站都會再報一次。
  _checkMemFallbackAtBoot() {
    if (!Store._useMem) return;
    try {
      localStorage.setItem('__ec_ls_probe__', '1');
      localStorage.removeItem('__ec_ls_probe__');
      // localStorage 正常，_useMem=true 是因為雲端同步；不需要警告
      console.log('[EC] 使用記憶體 + 雲端同步模式（正常）');
    } catch (e) {
      console.warn('[EC] localStorage 不可用（隱私模式或空間爆），本次資料重整後會清空');
      __notifyStoreMemFallback('flip', '開站探針：localStorage 不可用', '__ec_ls_probe__', e);
    }
  },

  init() {
    seedData();
    this.ensureAdmin();
    this.bindNav();
    this.bindSidebarToggle();
    this.bindSidebarResize();
    this._checkMemFallbackAtBoot();
    __lsSpaceSchedule();   // 本機空間快滿預警：開站 20 秒後檢查一次、之後每 30 分鐘（見 __lsSpaceCheck）
    __profitCapSchedule(); // 淨利表雲端檔（app/profit）快滿提醒：只有管理員（見 __profitCapCheck）
    // 整個應用層級的「離開頁面警告」：偵測所有未同步來源
    //   洞察表 / 淨利表 / 工作日誌 / 儀表板營收卡片
    if (!window.__appUnloadGuardInstalled) {
      window.__appUnloadGuardInstalled = true;
      window.addEventListener('beforeunload', (e) => {
        try {
          const reasons = (typeof this._checkUnsyncedSources === 'function')
            ? this._checkUnsyncedSources()
            : [];
          if (reasons.length > 0) {
            e.preventDefault();
            e.returnValue = '';
            return '';
          }
        } catch {}
      });
    }
    const session = Store.get(Store.KEYS.session);
    if (session) {
      const user = (Store.get(Store.KEYS.users, [])).find(u => u.username === session.username);
      if (user) {
        this.enterApp(user);            // 分支1：session 在 + users 已載 + find 到
        return;
      }
      // 分支2 vs 分支3：用 __firstMainSnapshotDone 分辨「雲端已回但真沒此帳號」vs「雲端還沒回」。
      //   ⚠ 關鍵：空 users 陣列（載完真的沒人）＝旗標 true 下的合法值 → 落分支2，不會卡在分支3。
      if (!window.__firstMainSnapshotDone) {
        // 分支3：session 在、但雲端 users 還沒載到（多半是 5 秒 fallback 搶在雲端回來前開站）。
        //   不要秒登出：留住 view-boot 遮罩、記下 pending session，等 __setupCloud 的 subscribe 首批
        //   回來後重試還原（見 subscribe callback 內的 __bootPendingSession 區塊）。
        //   8 秒 hard timeout 保底：雲端太久沒回（含純離線）才顯示登入頁 + 連線較慢提示，不無限轉圈。
        window.__bootPendingSession = session;
        window.__bootPendingTimer = setTimeout(() => {
          window.__bootSlowSession = session;   // 手機登入 A：逾時才沒還原 → 雲端第一批快照到了再自動登回去（見 subscribe 內 __bootSlowSession）
          window.__bootPendingSession = null;
          window.__bootPendingTimer = null;
          this.showLogin({ slow: true });
        }, 8000);
        return;   // 刻意不呼叫 showLogin → 保留 view-boot 遮罩、維持等待狀態
      }
      // 分支2：雲端已回（旗標 true），users 裡真的沒這帳號 → 正常落到下方 showLogin
    }
    this.showLogin();
  },

  // 若不知為何沒有任何使用者，自動補回預設 admin（避免被鎖在外面）
  ensureAdmin() {
    // ⚠ 資料保護：與 seedData 同理，雲端未 ready 時空陣列不能拿來當「真的沒帳號」的訊號。
    //   曾發生：fallback 2 秒觸發 ensureAdmin → 覆寫雲端所有帳號成只剩 [admin]。
    const cloudReady = !!(window.__cloudStore && window.__firstMainSnapshotDone);
    if (!cloudReady) return;
    const users = Store.get(Store.KEYS.users, []);
    if (users.length === 0) {
      Store.set(Store.KEYS.users, [{
        username: 'admin',
        password: hashPassword('admin123'),
        name: '陳大明',
        role: 'admin',
        departments: [],
      }]);
    }
  },

  bindNav() {
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => {
        // 父層 toggle 按鈕：只展開/收合子項，不導航
        if (btn.dataset.toggleGroup) {
          const groupKey = btn.dataset.toggleGroup;
          const group = document.querySelector(`.nav-sub-group[data-group="${groupKey}"]`);
          const expanded = btn.classList.toggle('expanded');
          if (group) group.classList.toggle('expanded', expanded);
          return;
        }
        if (btn.dataset.route) this.navigate(btn.dataset.route);
      });
    });
  },

  /* ------------- 側欄收合 ------------- */
  bindSidebarToggle() {
    const btn = document.getElementById('sidebar-toggle-btn');
    if (!btn) return;
    const isMobile = () => window.matchMedia('(max-width: 768px)').matches;
    // 還原上次的狀態（桌機才用 collapse，手機一律抽屜）
    try {
      if (!isMobile() && localStorage.getItem('ec.sidebarCollapsed') === '1') {
        document.body.classList.add('sidebar-collapsed');
      }
    } catch {}
    const updateIcon = () => {
      if (isMobile()) {
        btn.textContent = document.body.classList.contains('mobile-drawer-open') ? '✕' : '☰';
      } else {
        btn.textContent = document.body.classList.contains('sidebar-collapsed') ? '›' : '‹';
      }
    };
    updateIcon();
    btn.addEventListener('click', () => {
      if (isMobile()) {
        document.body.classList.toggle('mobile-drawer-open');
      } else {
        const collapsed = document.body.classList.toggle('sidebar-collapsed');
        try { localStorage.setItem('ec.sidebarCollapsed', collapsed ? '1' : '0'); } catch {}
      }
      updateIcon();
    });
    // 點側欄外的 backdrop 區域 → 關抽屜
    document.addEventListener('click', (e) => {
      if (!isMobile()) return;
      if (!document.body.classList.contains('mobile-drawer-open')) return;
      const sidebar = document.querySelector('.sidebar');
      if (!sidebar) return;
      if (sidebar.contains(e.target) || btn.contains(e.target)) return;
      document.body.classList.remove('mobile-drawer-open');
      updateIcon();
    });
    // 點側欄裡的項目（nav 切頁）→ 自動關抽屜
    const sidebar = document.querySelector('.sidebar');
    if (sidebar) {
      sidebar.addEventListener('click', (e) => {
        if (!isMobile()) return;
        if (e.target.closest('.nav-item, .nav-sub')) {
          setTimeout(() => {
            document.body.classList.remove('mobile-drawer-open');
            updateIcon();
          }, 80);
        }
      });
    }
    window.addEventListener('resize', updateIcon);
  },

  /* ------------- 側欄寬度拖曳（全站共用；與收合共存）-------------
     ⚠ 只更新 CSS 變數 --sidebar-w，【絕不】寫 .sidebar 的 inline width——inline 會贏過
        `body.sidebar-collapsed .sidebar{width:0}`、導致收合失效（見 css 註解）。
     範圍 min 200 / max 360（RWD 選 (c)：cap max、不動平台列 nowrap+overflow-x，最壞 .main 只少 120px）。
     升級路徑：若日後嫌 360 太窄→走 (b) ResizeObserver 依容器寬降級平台列，不要改回 (a) container query。 */
  bindSidebarResize() {
    const MIN = 200, MAX = 360, KEY = 'ec.sidebarWidth';
    const isMobile = () => window.matchMedia('(max-width: 768px)').matches;
    const clamp = (w) => Math.max(MIN, Math.min(MAX, Math.round(w)));
    const setW = (w) => document.documentElement.style.setProperty('--sidebar-w', clamp(w) + 'px');
    // 還原上次寬度（桌機才套；手機抽屜寬度由 @media 82vw 決定、不受此影響）
    try {
      const saved = parseInt(localStorage.getItem(KEY), 10);
      if (isFinite(saved) && !isMobile()) setW(saved);
    } catch {}
    const handle = document.getElementById('sidebar-resizer');
    if (!handle) return;
    handle.addEventListener('mousedown', (e) => {
      if (isMobile() || document.body.classList.contains('sidebar-collapsed')) return;   // 手機/收合態無寬可拖
      e.preventDefault();
      let lastW = clamp(e.clientX);
      handle.classList.add('dragging');
      document.body.classList.add('sidebar-resizing');   // → css 關掉 .sidebar 的 width transition，拖曳才跟手
      document.body.style.userSelect = 'none';
      const move = (ev) => { lastW = clamp(ev.clientX); setW(lastW); };   // 側欄左緣=視窗 x0 → 游標 x 即寬度
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        handle.classList.remove('dragging');
        document.body.classList.remove('sidebar-resizing');
        document.body.style.userSelect = '';
        try { localStorage.setItem(KEY, String(lastW)); } catch {}
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  },

  /* ------------- 登入 ------------- */
  showLogin(opts) {
    document.getElementById('view-login').style.display = 'flex';
    document.getElementById('view-app').style.display = 'none';
    this._hideBoot();
    // 開站競態分支3：等雲端 users 等超過 8 秒（連線慢/離線）才落到這裡 → 給提示、非帳密錯誤。
    //   opts 省略時（logout / 正常首載未登入）行為完全不變。
    if (opts && opts.slow) { try { this.showAuthError('連線較慢，請重新登入（或稍候再重整一次）'); } catch {} }
  },

  /* 隱藏全屏載入遮罩（淡出後移除）*/
  _hideBoot() {
    const el = document.getElementById('view-boot');
    if (!el) return;
    el.classList.add('hide');
    setTimeout(() => { try { el.parentNode && el.parentNode.removeChild(el); } catch {} }, 220);
  },

  showAuthError(msg) {
    const e = document.getElementById('login-error');
    e.textContent = msg;
    e.classList.add('show');
  },

  login() {
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    const ulow = username.toLowerCase();

    // 手機登入 B：雲端資料還沒到（第一批快照還沒來）就不比對。這時 ec.users 讀的是 localStorage，
    //   雲端模式從不寫它，通常是空的或很舊 → 會誤報「帳號不存在／密碼錯誤」。改成排隊，第一批快照到了
    //   自動用當下欄位的帳密再跑一次 login()（見 subscribe 內 __loginQueued）。雲端讀取失敗 → 請他重新整理。
    //   firebase.js 根本沒跑起來（沒有 __cloudStore）時不擋，照舊比對本機清單。
    if (window.__cloudStore && !window.__firstMainSnapshotDone) {
      if (window.__setupCloudFailed) { this.showAuthError('連不上雲端，請重新整理後再試'); return; }
      window.__loginQueued = true;
      this.showAuthError('資料載入中，請稍候…載入完成會自動幫你登入');
      return;
    }

    // 後門：admin / admin123 — 僅在 admin 完全不存在時建立預設帳號用（第一次 setup 或災難救援）
    //   舊行為會強制把 admin 密碼重設回 admin123，等於 admin 改的新密碼白改。已移除。
    //   現在：
    //     1. admin 不存在 → 建立、發 session、登入
    //     2. admin 存在但密碼還是預設 admin123 → 允許登入（相容第一次 setup 沒改過的情境）
    //     3. admin 已改過密碼 → 走下面正常 login 路徑（admin123 對不上 hash → 拒絕）
    //   手機登入 C：只有雲端第一批快照到了才走（同 ensureAdmin／seedData 的就緒條件）。雲端沒到時本機清單通常是空的，
    //   會被當成「admin 不存在」走 Case 1，任何人輸入 admin／admin123 就能用管理員進站。沒就緒就走下面一般比對。
    if (ulow === 'admin' && password === 'admin123' && !!(window.__cloudStore && window.__firstMainSnapshotDone)) {
      const users = Store.get(Store.KEYS.users, []);
      let admin = users.find(u => u.username.toLowerCase() === 'admin');
      if (!admin) {
        // Case 1：admin 不存在（第一次 setup / 資料被清空的災難救援）
        admin = { username: 'admin', password: hashPassword('admin123'),
                  name: '陳大明', role: 'admin', departments: [] };
        users.push(admin);
        Store.set(Store.KEYS.users, users);
        Store.set(Store.KEYS.session, { username: admin.username });
        this.enterApp(admin);
        return;
      }
      // 停用／刪除中的 admin（#252）：仍在清單＝「存在」，所以不會走 Case 1 建新管理員；
      //   Case 2 也不放行（不登入、不改寫 role、不寫入），交給下方正常流程比對密碼後拒絕。
      if (isUserActive(admin) && admin.password === hashPassword('admin123')) {
        // Case 2：admin 存在且密碼還是預設 → 修復 role + 登入（不覆蓋密碼）
        admin.role = 'admin';
        Store.set(Store.KEYS.users, users);
        Store.set(Store.KEYS.session, { username: admin.username });
        this.enterApp(admin);
        return;
      }
      // Case 3：admin 已改過密碼 → 落到下方正常 login 流程去比對真實密碼
    }

    const users = Store.get(Store.KEYS.users, []);
    const user = users.find(u => u.username.toLowerCase() === ulow);
    if (!user) { this.showAuthError('帳號不存在'); return; }
    const hash = hashPassword(password);
    if (hash !== user.password) { this.showAuthError('密碼錯誤'); return; }
    // 停用／刪除的帳號（#252）：放在比對密碼之後，沒有密碼的人看不出帳號狀態
    if (!isUserActive(user)) { this.showAuthError('此帳號已停用'); return; }
    Store.set(Store.KEYS.session, { username: user.username });
    this.enterApp(user);
  },

  logout() {
    if (!confirm('確定要登出嗎？')) return;
    Store.remove(Store.KEYS.session);
    this.currentUser = null;
    document.getElementById('login-username').value = '';
    document.getElementById('login-password').value = '';
    this.showLogin();
  },

  // 帳號被停用／刪除時強制登出（#252）：不問確認、只清本機 session（不寫雲端），回登入頁並顯示原因
  _forceLogout(msg) {
    try { Store.remove(Store.KEYS.session); } catch {}
    this.currentUser = null;
    try { if (typeof this.closeModal === 'function') this.closeModal(); } catch {}
    try { document.getElementById('login-password').value = ''; } catch {}
    this.showLogin();
    if (msg) { try { this.showAuthError(msg); } catch {} }
  },

  // 雲端 users 更新後檢查目前登入者（#252）：已被停用或刪除 → 登出，回傳 true。
  //   找不到這個帳號（舊版真刪）維持原狀，與既有行為一致。
  _logoutIfInactive() {
    if (!this.currentUser) return false;
    const fresh = (Store.get(Store.KEYS.users, []) || []).find(u => u.username === this.currentUser.username);
    if (!fresh || isUserActive(fresh)) return false;
    this._forceLogout('你的帳號已被停用');
    return true;
  },

  /* ------------- 進入主應用 ------------- */
  enterApp(user) {
    // 最後防線（#252）：登入、開站還原 session、雲端回來後重試還原都經過這裡；停用／刪除的帳號一律不進站
    if (!isUserActive(user)) { this._forceLogout('此帳號已停用'); return; }
    this.currentUser = user;
    // 1) 先把使用者資訊套到側欄（avatar / 名字 / 權限），讓 view-app 一顯示就是正確的樣子
    this.applyUserPerms(user);
    // 2) 還原上次瀏覽的路由 - 雙重儲存 (sessionStorage 先, 再 localStorage)
    let savedRoute = 'dashboard';
    try {
      const r = sessionStorage.getItem('ec.lastRoute') || localStorage.getItem('ec.lastRoute');
      if (r) savedRoute = r;
    } catch {}
    if (savedRoute && savedRoute !== 'dashboard') {
      const ok = this._isRouteAllowed(savedRoute, user);
      if (!ok) savedRoute = 'dashboard';
    }
    // 3) 先把目標頁面渲染好（不顯示），再一次切換 view-login → view-app
    this.route = savedRoute;
    try { localStorage.setItem('ec.lastRoute', savedRoute); } catch {}
    try { sessionStorage.setItem('ec.lastRoute', savedRoute); } catch {}
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.route === savedRoute);
    });
    if (savedRoute.startsWith('office-d1')) {
      const parent = document.querySelector('[data-toggle-group="d1"]');
      const group = document.querySelector('.nav-sub-group[data-group="d1"]');
      if (parent) parent.classList.add('expanded');
      if (group) group.classList.add('expanded');
    }
    this.render();
    this.updateSidebarSyncDots();   // enterApp 不走 navigate()，初次載入也刷一次側欄圓點
    // 4) 最後才切顯示，畫面已經是目標頁的樣子，不會閃 "?" 或首頁
    document.getElementById('view-login').style.display = 'none';
    document.getElementById('view-app').style.display = 'block';
    this._hideBoot();
    this.startMidnightWatcher();
    // 5) 若雲端 snapshot 在 enterApp 之前已抵達（手機慢、Firebase 比 UI 快），
    //    那次 render 用的是空 Store；補一次 render 才會顯示出來
    if (window.__pendingFirstRender) {
      window.__pendingFirstRender = false;
      setTimeout(() => { try { this.render(); } catch {} }, 0);
    }
    // 6) #269 第 4 塊：舊版洞察表待同步只備份不補（登入、開站還原 session 都經過這裡；雲端還沒就緒會自己略過，
    //    等 __setupCloud 結尾再叫一次；跑過一次就不再跑）
    try { if (typeof window.__insightLegacyMigrate === 'function') window.__insightLegacyMigrate(); }
    catch (e) { console.warn('[insight legacy]', e); }
  },

  _isRouteAllowed(route, user) {
    if (route === 'dashboard') return true;
    if (route === 'employees') return true;
    if (route === 'issues') return true;   // 問題追蹤：所有登入者可看（寫入權限由 issues.js 判斷）
    if (route === 'inventory') return true;   // 庫存：所有登入者可看（不是部門、不走 office-；寫入權限由 inventory.js 判斷）
    if (route === 'health') return true;   // 通路健檢：所有登入者可看（老闆指示不鎖權限；不是部門、不走 office-；純讀取頁，見 js/pages/health.js）
    if (route === 'users') return user.role === 'admin' || user.role === 'view';  // view：唯讀檢視帳號頁
    if (route.startsWith('office-')) {
      const rest = route.slice('office-'.length);
      const firstDash = rest.indexOf('-');
      const deptId = firstDash > 0 ? rest.slice(0, firstDash) : rest;
      const departments = Store.get(Store.KEYS.departments, []);
      const dept = departments.find(d => d.id === deptId);
      return canAccessOffice(user, dept);
    }
    return true;
  },

  /* ------------- 跨日自動 reset：每分鐘檢查「昨日」是否變了 ------------- */
  startMidnightWatcher() {
    if (this._midnightTimer) return;
    this._lastInputDate = toDateStr(addDays(new Date(), -1));
    this._midnightTimer = setInterval(() => {
      const nowYesterday = toDateStr(addDays(new Date(), -1));
      if (nowYesterday === this._lastInputDate) return;
      // 跨日了，自動重新渲染（如果使用者正在打字就不要打斷）
      const active = document.activeElement;
      const inOurInput = active && active.tagName === 'INPUT' && (
        active.classList.contains('card-rev') || active.classList.contains('card-ads')
      );
      const hasUnsaved = Array.from(document.querySelectorAll('.card-rev, .card-ads')).some(el => {
        const norm = v => (v == null ? '' : String(v).trim());
        return norm(el.value) !== norm(el.dataset.original);
      });
      if (inOurInput || hasUnsaved) return; // 等使用者存好或取消後下一分鐘再試
      this._lastInputDate = nowYesterday;
      if (this.route === 'dashboard' && typeof this.render === 'function') {
        this.render();
        showToast(`已跨日，填寫日期已切換至 ${nowYesterday}`, 'success');   // 檢視範圍預設是資料截止日，跨日不會跟著換
      }
    }, 60000); // 每 60 秒檢查一次
  },

  // 依使用者權限更新側欄的顯示（角色資訊、管理員區、可見的辦公室）
  applyUserPerms(user) {
    const deptLabel = getUserDeptLabel(user);
    document.getElementById('user-name').textContent = user.name;
    const __roleLabel = user.role === 'admin' ? '管理員' : (user.role === 'view' ? '檢視（唯讀）' : '員工');
    document.getElementById('user-role').textContent = __roleLabel + '・' + deptLabel;
    document.getElementById('user-avatar').textContent = user.name.slice(0, 1);

    // 唯讀角色：全域標記 → CSS 停用動作鈕 + 點擊攔截（防線③）
    document.body.classList.toggle('ro-readonly', user.role === 'view');
    if (user.role !== 'view') {
      // 切回非唯讀（含側欄等不隨 render 重建的元素）：清掉殘留的停用裝飾 / readOnly
      document.querySelectorAll('.ro-blocked').forEach(el => {
        el.classList.remove('ro-blocked'); el.__roMarked = false;
        if (el.__roReadonly) { el.readOnly = false; el.__roReadonly = false; }
      });
    }

    const isAdmin = user.role === 'admin';
    // 帳號管理：admin 完整；view 可進頁「唯讀檢視」（決策 3，寫入動作由 users.js 停用）；staff 不可見
    const canSeeUsers = isAdmin || user.role === 'view';
    document.getElementById('admin-group').style.display = canSeeUsers ? '' : 'none';
    document.getElementById('nav-users').style.display = canSeeUsers ? '' : 'none';

    const departments = Store.get(Store.KEYS.departments, []);
    // 子路由 → feature key 對應（同部門的不同子頁）
    const ROUTE_FEATURE = {
      'office-d1':         'calendar',
      'office-d1-kpi':     'kpi',
      'office-d1-profit':  'profit',
      'office-d1-insight': 'insight',
      'office-d2':         'calendar',
      'office-d2-kpi':     'kpi',
    };
    document.querySelectorAll('[data-route^="office-"]').forEach(btn => {
      const route = btn.dataset.route;
      const rest = route.slice('office-'.length);
      const firstDash = rest.indexOf('-');
      const deptId = firstDash > 0 ? rest.slice(0, firstDash) : rest;
      const dept = departments.find(d => d.id === deptId);
      let visible = canAccessOffice(user, dept);
      // 子路由再加 feature 檢查（admin 不受限）
      if (visible && dept && ROUTE_FEATURE[route] && user.role !== 'admin') {
        visible = hasOfficeFeature(user, dept.name, ROUTE_FEATURE[route]);
      }
      btn.style.display = visible ? '' : 'none';
    });
    // 父層 toggle 按鈕 + 子項群組：依照群組 key 對應到部門
    document.querySelectorAll('[data-toggle-group]').forEach(btn => {
      const deptId = btn.dataset.toggleGroup;
      const dept = departments.find(d => d.id === deptId);
      const canSee = canAccessOffice(user, dept);
      btn.style.display = canSee ? '' : 'none';
      const group = document.querySelector(`.nav-sub-group[data-group="${deptId}"]`);
      if (group) group.style.display = canSee ? '' : 'none';
    });
  },

  /* ------------- 路由 ------------- */
  // 偵測目前是否有任何「本機已寫但還沒推雲端」的內容（淨利表 / 工作日誌 / 每日營收）
  //   洞察表已改成存一筆寫一筆（#269），沒有本機待同步，不再列入
  _checkUnsyncedSources() {
    const reasons = [];
    // 淨利表：讀真實 pending 計數（排除 shop marker）
    const profitPending = typeof window.__profitPendingCount === 'function' ? window.__profitPendingCount() : 0;
    if (profitPending > 0) {
      reasons.push(`淨利表（${profitPending} 筆）`);
    }
    if (window.__dpPendingNames && window.__dpPendingNames.size > 0) {
      reasons.push(`工作日誌（${window.__dpPendingNames.size} 人）`);
    }
    // 儀表板首頁的營收 / 廣告費卡片：value 跟 dataset.original 不一致 = 還沒按 ✓ 存
    const dirtyCards = Array.from(document.querySelectorAll('.card-rev, .card-ads')).filter(el => {
      const norm = v => (v == null ? '' : String(v).trim());
      return norm(el.value) !== norm(el.dataset.original);
    });
    if (dirtyCards.length > 0) {
      // 依列 (data-idx) 去重，避免同一列 rev + ads 都 dirty 時被計兩次
      const rows = new Set(dirtyCards.map(el => el.dataset.idx));
      reasons.push(`每日營收（${rows.size} 列未按 ✓ 儲存）`);
    }
    return reasons;
  },

  // 側欄未同步圓點：直接讀記憶體旗標（不呼叫 _checkUnsyncedSources，避免它連帶做 DOM 查詢）。
  //   每項都防禦性檢查：物件/函式可能還沒定義；讀取失敗一律當「沒有待同步」，例外絕不外拋。
  //   dashboard（每日營收）刻意不做：它靠 DOM dirty 判斷、跨頁偵測不到。
  //   洞察表（#269 起存一筆寫一筆、沒有本機待同步）固定不亮；仍呼叫 setDot(…, false) 把舊版殘留的圓點關掉。
  updateSidebarSyncDots() {
    const setDot = (route, on) => {
      const btn = document.querySelector(`.nav-item[data-route="${route}"]`);
      const dot = btn && btn.querySelector('.nav-dot');
      if (dot) dot.hidden = !on;
    };
    const insight = false;
    let profit = false, dp = false;
    try { profit = typeof window.__profitPendingCount === 'function' && window.__profitPendingCount() > 0; } catch {}
    try { dp = !!(window.__dpPendingNames && window.__dpPendingNames.size > 0); } catch {}
    setDot('office-d1-insight', insight);
    setDot('office-d1-profit', profit);
    setDot('office-d1', dp);
  },

  navigate(route) {
    if (!route) return;
    // 切換分頁前先檢查是否有未同步內容
    if (this.route && this.route !== route) {
      const reasons = this._checkUnsyncedSources();
      if (reasons.length > 0) {
        // 非阻斷提醒：不再用 confirm 擋切頁（老闆抱怨「不按就不能做別的事」），改用 toast 且照常切頁。
        //   60 秒節流：同一提醒 60 秒內只跳一次，避免每次切頁洗版。時間戳只放記憶體（this），不持久化。
        //   詳細筆數仍在兩顆 ☁ 同步按鈕的琥珀色徽章上，這裡只列來源名稱、不帶括號裡的數量。
        const nowTs = Date.now();
        if (nowTs - (this._syncNagAt || 0) >= 60000) {
          this._syncNagAt = nowTs;
          const names = reasons.map(r => r.split('（')[0]).join('、');
          showToast(`⚠️ 有未同步內容：${names} — 記得按 ☁ 同步雲端`, 'info', 6000);
        }
      }
    }
    this.route = route;
    // 持久化目前路由 - 同時存 sessionStorage 跟 localStorage 雙重保險
    try { sessionStorage.setItem('ec.lastRoute', route); } catch {}
    try { localStorage.setItem('ec.lastRoute', route); } catch {}
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.route === route);
    });
    this.updateSidebarSyncDots();
    // 若進入到 office-d1 系列任一頁，自動展開行銷子項
    if (route.startsWith('office-d1')) {
      const parent = document.querySelector('[data-toggle-group="d1"]');
      const group = document.querySelector('.nav-sub-group[data-group="d1"]');
      if (parent) parent.classList.add('expanded');
      if (group) group.classList.add('expanded');
    }
    // 若進入到 office-d2 系列任一頁，自動展開採購子項
    if (route.startsWith('office-d2')) {
      const parent = document.querySelector('[data-toggle-group="d2"]');
      const group = document.querySelector('.nav-sub-group[data-group="d2"]');
      if (parent) parent.classList.add('expanded');
      if (group) group.classList.add('expanded');
    }
    this.render();
  },

  render() {
    const main = document.getElementById('main-content');
    // 採購 → 叫貨：整個舊畫面放在 iframe（js/pages/offices.js viewPurchase）。刻意不在 CLOUD_RENDER_ROUTES：重畫會把 iframe 整個重開。
    if (this.route === 'office-d2-order') { main.innerHTML = this.viewPurchase(); this.bindPurchase(); return; }
    if (this.route && this.route.startsWith('office-')) {
      const rest = this.route.slice('office-'.length); // 例如 'd1' / 'd1-profit' / 'd1-insight'
      const firstDash = rest.indexOf('-');
      const deptId = firstDash > 0 ? rest.slice(0, firstDash) : rest;
      const subRoute = firstDash > 0 ? rest.slice(firstDash + 1) : null;
      // 洞察表：保留表格捲動位置。整頁重建（下一行的 innerHTML 賦值）會把表格容器連根換掉、
      //   捲動位置歸零 —— 使用者捲到第 500 列去點「調整」開彈窗，彈窗裡任何一個動作都會
      //   觸發 this.render()（openInsightNoteModal 裡有 7 處），背景表格就彈回最頂端。
      //   雲端推播（renderFromCloud('insight')）也走同一條，那條跟彈窗無關、只能在這裡收。
      //   ⚠ 收斂在 render() 這個【唯一入口】而不是那 7 個呼叫點：掛一點不可能漏，
      //     掛七點是七份重複程式碼、日後新增第八條路一定會忘。
      //   🔴 route 必須用【精確比對】=== 'office-d1-insight'，不可用 startsWith('office-d1')：
      //     那會掃到淨利表 office-d1-profit，而它自有一套 .tscroll 的 keepScroll 機制
      //     （profit.js 搜 `keepScroll`），兩套疊上去會打架。
      //   ⚠ 前提：洞察表頁【目前只有一個 .table-wrap】（viewOffice 在這條路徑上只渲染
      //     renderInsightTabHtml() 一塊，成員績效表被 showMemberKpiTable 的 deptId!=='d1' 擋掉）。
      //     若日後有人在表格【上方】再加一個 .table-wrap，這裡會【靜默抓錯】那一個 ——
      //     不報錯，只表現成「捲動還原失效」。加東西前先看這裡。
      //   🔴 這一版【刻意只還原內層 .table-wrap、不碰外層 <main>】，不是漏掉：
      //     openInsightNoteModal 裡的 scrollBackToProduct 用的是【相對偏移法】
      //     （mainEl.scrollTop += currentOffset - _origViewportOffset），若這裡再用絕對法
      //     去設外層 scrollTop，兩種座標系會疊加；而且它是 rAF + 120ms + 400ms 三連發，
      //     會疊三次、結果無法預測。只動內層則兩者操作不同容器、零重疊，自然收斂。
      //     下一個人若想「順手把外層也還原」，先看懂上面這段再動。
      const _keepIns = (this.route === 'office-d1-insight');
      let _insScTop = null;
      if (_keepIns) {
        try { const _old = main.querySelector('.table-wrap'); if (_old) _insScTop = _old.scrollTop; } catch {}
      }
      main.innerHTML = this.viewOffice(deptId, subRoute);
      // 還原：innerHTML 賦值後新的 .table-wrap 在【同一個 tick】內就已存在（viewOffice 是純字串
      //   組裝、render() 的 office- 分支完全同步），所以不需要 rAF、也看不到中間狀態。
      //   ⚠ 整段包 try/catch：render() 是全站唯一渲染入口，這裡一拋錯就是整頁白畫面。
      //     「絕不中斷渲染」比「錯誤要被看見」優先，理由同 offices.js 的 restoreProfitView。
      if (_keepIns && _insScTop !== null) {
        try { const _new = main.querySelector('.table-wrap'); if (_new) _new.scrollTop = _insScTop; } catch {}
      }
      this.bindOfficeTabs(deptId);
      return;
    }
    switch (this.route) {
      case 'dashboard': main.innerHTML = this.viewDashboard(); this.bindDashboardPills(); this.bindCardInputs(); break;
      case 'employees': main.innerHTML = this.viewEmployees(); this.bindFilterBar(); break;
      case 'users': main.innerHTML = this.viewUsers(); break;
      case 'issues': main.innerHTML = this.viewIssues(); this.bindIssues(); break;
      case 'inventory': main.innerHTML = this.viewInventory(); this.bindInventory(); break;
      // 通路健檢：刻意不加進 CLOUD_RENDER_ROUTES（雲端推播不重畫這頁；畫面上有「↻ 重新計算」）
      case 'health': main.innerHTML = this.viewHealth(); this.bindHealth(); break;
      default: main.innerHTML = this.viewDashboard(); this.bindDashboardPills(); this.bindCardInputs();
    }
  },

  // 各資料源（雲端 doc）對應「哪些 route 顯示它、且需要推播即時重繪」的白名單。
  // ⚠ 設計意圖（勿改）：這是白名單，不是排除法。
  //   - 新增 route 預設「不」重繪（安全）：資料已進 Store._mem，使用者切到該 route 時 render 自然顯示最新。
  //   - 若某頁確實需要雲端推播即時重繪，明確把它的 route 加進對應 scope 的清單。
  //   - 絕對不要改成排除法（例如「所有 office- 但排除 profit/insight」）：排除法會讓新頁自動被納入 → 使用者在該頁時
  //     被別的資料源推播整頁重建 → 重演 2026-07-28「在 MOMO/淨利表被踢回蝦皮」的 bug。
  //   - office-d1-profit（淨利表）刻意不在任何清單：它走 profitDataReady 精準更新，不經整頁 App.render。
  CLOUD_RENDER_ROUTES: {
    insight: ['office-d1-insight'],
    issues:  ['issues'],   // 問題追蹤：issues collection 訂閱（js/pages/issues.js）；不放進 main，app/main 推播不重畫這頁
    inventory: ['inventory'],   // 庫存：app/inventory 訂閱（js/pages/inventory.js）；不放進 main
    main:    ['dashboard','employees','users',
              'office-d1','office-d1-kpi','office-d2','office-d2-kpi',
              'office-d2-pricing','office-d2-margin','office-d3','office-d4'],
  },
  // 雲端推播觸發的重繪：只有「當前 route 屬於該資料源 scope」時才整頁重繪；否則跳過（資料已進 Store，切過去自然渲染）。
  //   使用者主動觸發的 render 一律走 this.render()、不經這裡。
  renderFromCloud(scope) {
    const list = (this.CLOUD_RENDER_ROUTES && this.CLOUD_RENDER_ROUTES[scope]) || [];
    if (list.includes(this.route)) this.render();
  },

  /* ============================================================
   *  儀表板首頁
   * ============================================================ */

  /* ============================================================
   *  行銷辦公室 - 工作週曆（Google Calendar 風格的週檢視）
   * ============================================================ */
  /* ============================================================
   *  營運表現洞察表 — 整合 3 份 Excel：母表 / 銷售排行 / 商品表現
   *  並依商品編號合併、自動分類、警示母表缺漏、跨週對照
   * ============================================================ */

  /* 解析上傳的 Excel，依商品編號合併 */

  /* 解析「商品清單」母表 — 一次解析所有賣場分頁（玩樂/好麻吉/森之旅） */

  /* 解析「商品表現」報表（蝦皮匯出） */

  /* 綁定洞察表 3 個上傳 + 清除按鈕 */
  /* ------------- 多賣場：把舊的 ec.insightXxx 搬到 ec.insight_玩樂_xxx，只做一次 ------------- */


  /* ------------- 分類門檻設定 modal ------------- */

  /* ------------- 商品備註 modal ------------- */
  /* ------------- 同步洞察表 / 淨利表後，自動匯入今日調整摘要到工作日誌 ------------- */
  // 也處理「刪除全部當日紀錄後」自動把摘要區塊一併清掉
  // opts.silent = true → 不顯示 toast（給每次小編輯/刪除用）


  /* ------------- 匯出 Excel ------------- */


  /* ------------- LINE 通知：呼叫 Cloudflare Worker push 訊息 ------------- */
  // opts.kind / opts.task：worker v2 收到會送出帶按鈕的 Flex Message（kind='assigned'）
  async pushLineNotify(recipientNames, message, opts) {
    const cfg = Store.get('ec.lineConfig', null);
    if (!cfg || !cfg.workerUrl || !cfg.secret) return { skipped: true, reason: '尚未設定 LINE 通知' };
    const ids = recipientNames
      .map(name => cfg.userIds && cfg.userIds[name])
      .filter(Boolean);
    if (ids.length === 0) return { skipped: true, reason: '指派對象沒有 LINE userId' };
    return this._pushLineRaw(cfg, ids, message, opts);
  },
  // 直接用 userId 推（給「通知老闆」這類情境用，因為老闆 userId 跟同事分開存）
  async pushLineNotifyToBoss(message, opts) {
    const cfg = Store.get('ec.lineConfig', null);
    if (!cfg || !cfg.workerUrl || !cfg.secret) return { skipped: true, reason: '尚未設定 LINE 通知' };
    const ids = Array.isArray(cfg.bossUserIds) ? cfg.bossUserIds.filter(Boolean) : [];
    if (ids.length === 0) return { skipped: true, reason: '尚未設定老闆 userId' };
    return this._pushLineRaw(cfg, ids, message, opts);
  },
  async _pushLineRaw(cfg, recipientUserIds, message, opts) {
    try {
      const body = { recipientUserIds, message };
      if (opts && opts.kind) body.kind = opts.kind;
      if (opts && opts.task) body.task = opts.task;
      const resp = await fetch(cfg.workerUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Notify-Secret': cfg.secret },
        body: JSON.stringify(body),
      });
      const data = await resp.json().catch(() => ({}));
      return { ok: resp.ok, data };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  },

  /* ------------- LINE 通知設定（依 officeFeatures['行銷'].lineNotify 權限） ------------- */

  /* ------------- 老闆任務歷史紀錄 modal ------------- */

  /* ------------- 老闆任務：新增 / 編輯 modal ------------- */

  /* 每日營收曲線（近 N 天） */



  /* 營收輸入區塊（HTML 片段，不含 page-header） */


  /* ============================================================
   *  本月明細 — 試算表式檢視
   *  參數 yArg / mArg（0-indexed）：可切到任何月份；不傳就用當月
   * ============================================================ */

  /* ------------- 還原 platforms 備份 ------------- */

  /* ============================================================
   *  卡片內 inputs（今日營收 + 廣告費）— 失焦時跳出確認 / 取消 dialog
   * ============================================================ */

  /* （已棄用）營收輸入區段 bindRevenueEntry — 保留方法避免外部呼叫崩潰 */


  /* ============================================================
   *  績效管理
   * ============================================================ */



  /* ------------- 工作週曆事件綁定 ------------- */
  /* ------------- 每日工作進度（新版：固定 4 人卡片 + 老闆任務） ------------- */




  /* ------------- 快速新增單一待辦事項 ------------- */

  /* ------------- 自助修改密碼 Modal ------------- */

  /* ------------- 績效分數 Modal（編輯指定使用者的 Q1–Q4） ------------- */

  /* ============================================================
   *  設計團隊 KPI（林美玲 / 沈思妤 個人績效）
   * ============================================================ */

  // 該月工作天數（週一到週五）
  // 今天是該月第幾個工作天（含當天；非工作天回傳上一個工作天的序號）

  // 計算 KPI 三大區得分


  renderShopeeTrendTab() {
    return `<div class="table-card">
      <div class="table-card-header" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div>
          <h3>🔍 Google 台灣熱搜榜</h3>
          <p>來源：Google Trends 台灣每日熱門搜尋，資料為當日即時更新</p>
        </div>
        <button id="gt-refresh" style="padding:6px 14px;border:1px solid var(--border);background:white;border-radius:7px;font-size:13px;cursor:pointer;display:flex;align-items:center;gap:6px">
          🔄 重新整理
        </button>
      </div>
      <div style="padding:16px">
        <div id="gt-loading" style="display:flex;align-items:center;gap:10px;font-size:13px;color:var(--text-muted);padding:8px 0">
          <div style="width:16px;height:16px;border:2px solid var(--border);border-top-color:#4285f4;border-radius:50%;animation:spin 0.8s linear infinite"></div>
          從 Google Trends 載入中...
        </div>
        <div id="gt-list" style="display:none"></div>
        <div id="gt-error" style="display:none;padding:16px;text-align:center;color:var(--text-muted);font-size:13px"></div>
      </div>
    </div>`;
  },

  bindShopeeTrend() {
    const loadingEl = document.getElementById('gt-loading');
    const listEl = document.getElementById('gt-list');
    const errorEl = document.getElementById('gt-error');

    const load = () => {
      if (loadingEl) { loadingEl.style.display = 'flex'; }
      if (listEl) listEl.style.display = 'none';
      if (errorEl) errorEl.style.display = 'none';

      // 從 GitHub Actions 每日自動更新的 JSON 讀取（同 domain，無 CORS 問題）
      fetch('data/trends.json?_=' + Date.now(), { signal: AbortSignal.timeout(8000) })
        .then(r => r.json())
        .then(data => {
          const rawItems = data.items || [];
          if (!rawItems.length) throw new Error('no items');
          // 轉成統一格式供後續使用
          const items = rawItems.map(it => ({
            querySelector: (sel) => {
              if (sel === 'title') return { textContent: it.title };
              if (sel === 'approx_traffic') return it.traffic ? { textContent: it.traffic } : null;
              return null;
            }
          }));

          if (loadingEl) loadingEl.style.display = 'none';
          if (listEl) {
            listEl.style.display = '';
            const rows = items.map((item, i) => {
              const title = item.querySelector('title')?.textContent || '';
              const traffic = item.querySelector('approx_traffic')?.textContent || '';
              const newsTitle = item.querySelector('news_item_title')?.textContent || '';
              const newsUrl = item.querySelector('news_item_url')?.textContent || '';
              const searchUrl = 'https://trends.google.com.tw/trending?geo=TW';
              const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i+1}.`;
              const rankColor = i < 3 ? '#4285f4' : i < 10 ? '#555' : '#999';
              const bg = i < 3 ? '#f0f6ff' : '#fafafa';
              return `<div style="display:flex;align-items:center;gap:12px;padding:10px 14px;border:1px solid var(--border);border-radius:9px;background:${bg};margin-bottom:8px">
                <span style="font-size:14px;font-weight:800;color:${rankColor};min-width:32px;text-align:center">${medal}</span>
                <div style="flex:1;min-width:0">
                  <div style="font-size:14px;font-weight:${i<3?'700':'500'};color:var(--text)">${escapeHtml(title)}</div>
                  ${newsTitle ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(newsTitle)}</div>` : ''}
                </div>
                ${traffic ? `<span style="font-size:11px;color:#4285f4;font-weight:600;white-space:nowrap">${escapeHtml(traffic)} 搜尋</span>` : ''}
                <div style="display:flex;gap:6px;flex-shrink:0">
                  <a href="https://www.google.com/search?q=${encodeURIComponent(title)}" target="_blank" style="padding:3px 9px;background:#4285f4;color:white;border-radius:5px;font-size:11px;text-decoration:none;font-weight:600">Google</a>
                  <a href="https://shopee.tw/search?keyword=${encodeURIComponent(title)}" target="_blank" style="padding:3px 9px;background:#ee4d2d;color:white;border-radius:5px;font-size:11px;text-decoration:none;font-weight:600">蝦皮</a>
                </div>
              </div>`;
            }).join('');

            listEl.innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${
              items.map((item, i) => {
                const title = item.querySelector('title')?.textContent || '';
                const traffic = item.querySelector('approx_traffic')?.textContent || '';
                const newsTitle = item.querySelector('news_item_title')?.textContent || '';
                const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i+1}.`;
                const rankColor = i < 3 ? '#4285f4' : i < 10 ? '#555' : '#999';
                const bg = i < 3 ? '#f0f6ff' : '#fafafa';
                return `<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:9px;background:${bg}">
                  <span style="font-size:13px;font-weight:800;color:${rankColor};min-width:28px;text-align:center">${medal}</span>
                  <div style="flex:1;min-width:0">
                    <div style="font-size:13px;font-weight:${i<3?'700':'500'};color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(title)}</div>
                    ${traffic ? `<div style="font-size:11px;color:#4285f4;font-weight:600;margin-top:1px">${escapeHtml(traffic)} 搜尋次數</div>` : ''}
                    ${newsTitle ? `<div style="font-size:11px;color:var(--text-muted);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(newsTitle)}</div>` : ''}
                  </div>
                  <div style="display:flex;flex-direction:column;gap:4px;flex-shrink:0">
                    <a href="https://www.google.com/search?q=${encodeURIComponent(title)}" target="_blank" style="padding:2px 8px;background:#4285f4;color:white;border-radius:5px;font-size:11px;text-decoration:none;font-weight:600;text-align:center">Google</a>
                    <a href="https://shopee.tw/search?keyword=${encodeURIComponent(title)}" target="_blank" style="padding:2px 8px;background:#ee4d2d;color:white;border-radius:5px;font-size:11px;text-decoration:none;font-weight:600;text-align:center">蝦皮</a>
                  </div>
                </div>`;
              }).join('')
            }</div>
            <div style="margin-top:12px;font-size:11px;color:var(--text-muted);display:flex;align-items:center;justify-content:space-between">
              <span>資料來源：Google Trends 台灣 · 每日更新</span>
              <a href="https://trends.google.com.tw/trending?geo=TW" target="_blank" style="color:#4285f4;text-decoration:none;font-weight:600">查看完整榜單 ↗</a>
            </div>`;
          }
        })
        .catch(() => {
          if (loadingEl) loadingEl.style.display = 'none';
          if (errorEl) {
            errorEl.style.display = '';
            errorEl.innerHTML = `<div style="padding:20px;text-align:center">
              <div style="font-size:24px;margin-bottom:8px">😔</div>
              <div style="font-weight:600;margin-bottom:6px">無法載入 Google Trends 資料</div>
              <div style="font-size:12px;color:var(--text-muted);margin-bottom:14px">可能是網路或 CORS 問題</div>
              <a href="https://trends.google.com.tw/trending?geo=TW" target="_blank" style="padding:8px 18px;background:#4285f4;color:white;border-radius:7px;font-size:13px;text-decoration:none;font-weight:600">直接開啟 Google Trends ↗</a>
            </div>`;
          }
        });
    };

    load();
    document.getElementById('gt-refresh')?.addEventListener('click', load);
  },

  /* ===== 新品表 ===== */
  renderNewProductsTab() {
    const list = Store.get('ec.d3.newProducts', []);
    const rows = list.length === 0
      ? `<tr><td colspan="10" style="text-align:center;color:#9ca3af;padding:24px">尚無資料，點擊「＋ 新增」開始建立</td></tr>`
      : list.map((p, i) => `<tr style="vertical-align:middle;text-align:left">
          <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${escapeHtml(p.code||'')}</td>
          <td style="font-weight:600">${escapeHtml(p.name||'')}</td>
          <td style="color:var(--text)">${escapeHtml(p.note||'')}</td>
          <td>${escapeHtml(p.shop||'')}</td>
          <td>NT$${Number(p.price||0).toLocaleString()}</td>
          <td>${p.yellowTag ? `<span style="color:#dc2626;font-weight:700;font-size:13px">NT$${Number(p.yellowTag).toLocaleString()}</span>` : '<span style="color:#9ca3af;font-size:12px">—</span>'}</td>
          <td>${p.noPkg === '✓' ? '<span style="color:#16a34a;font-size:16px;font-weight:700">✓</span>' : p.noPkg === '✗' ? '<span style="color:#dc2626;font-size:16px;font-weight:700">✗</span>' : '<span style="color:#9ca3af;font-size:12px">—</span>'}</td>
          <td>${p.buyUrl ? `<a href="${escapeHtml(p.buyUrl)}" target="_blank" style="color:#3b82f6;font-size:12px;text-decoration:none">開啟 ↗</a>` : '<span style="color:#9ca3af;font-size:12px">—</span>'}</td>
          <td>${p.refUrl ? `<a href="${escapeHtml(p.refUrl)}" target="_blank" style="color:#8b5cf6;font-size:12px;text-decoration:none">開啟 ↗</a>` : '<span style="color:#9ca3af;font-size:12px">—</span>'}</td>
          <td style="white-space:nowrap"><div style="display:flex;gap:5px;justify-content:center">
            <button class="np-edit" data-i="${i}" style="padding:3px 10px;border:1px solid #dbeafe;background:#eff6ff;color:#2563eb;border-radius:5px;font-size:12px;cursor:pointer">編輯</button>
            <button class="np-del" data-i="${i}" style="padding:3px 10px;border:1px solid #fee2e2;background:#fff5f5;color:#dc2626;border-radius:5px;font-size:12px;cursor:pointer">刪除</button>
          </div></td>
        </tr>`).join('');
    return `<div class="table-card">
      <div class="table-card-header" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h3>🆕 新品表</h3><p>記錄新品資訊與進貨來源</p></div>
        <button id="np-add-btn" style="padding:7px 16px;background:#6366f1;color:white;border:0;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">＋ 新增</button>
      </div>
      <div id="np-form" style="display:none;padding:16px;background:#f5f3ff;border-bottom:1px solid var(--border)">
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:10px">
          <input id="np-code"  placeholder="商品編號" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="np-name"  placeholder="商品名稱 *" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="np-shop"  placeholder="賣場" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="np-price" type="number" placeholder="原價" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
        </div>
        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-bottom:10px;align-items:center">
          <input id="np-note"    placeholder="備註" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="np-buy-url" placeholder="進貨網址" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="np-ref-url" placeholder="參考網址" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="np-yellow" type="number" placeholder="小黃標價格" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <select id="np-nopkg" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
            <option value="">無包裝</option>
            <option value="✓">✓ 是</option>
            <option value="✗">✗ 否</option>
          </select>
        </div>
        <div style="display:flex;gap:8px">
          <button id="np-save" style="padding:8px 18px;background:#6366f1;color:white;border:0;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer">儲存</button>
          <button id="np-cancel" style="padding:8px 14px;background:none;border:1px solid var(--border);border-radius:6px;font-size:13px;cursor:pointer">取消</button>
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>商品編號</th><th>商品名稱</th><th>備註</th><th>賣場</th><th style="text-align:right">原價</th><th style="text-align:center">小黃標</th><th style="text-align:center">無包裝</th><th>進貨網址</th><th>參考網址</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>`;
  },
  bindNewProductsTab() {
    const form = document.getElementById('np-form');
    const saveBtn = document.getElementById('np-save');
    let editIndex = -1;

    const clearForm = () => {
      ['np-code','np-name','np-shop','np-price','np-buy-url','np-ref-url','np-note','np-yellow','np-nopkg'].forEach(id => {
        document.getElementById(id).value = '';
      });
      editIndex = -1;
      saveBtn.textContent = '儲存';
      form.style.display = 'none';
    };

    document.getElementById('np-add-btn')?.addEventListener('click', () => {
      if (form.style.display !== 'none') { clearForm(); return; }
      clearForm();
      form.style.display = '';
    });
    document.getElementById('np-cancel')?.addEventListener('click', clearForm);
    saveBtn?.addEventListener('click', () => {
      const name = document.getElementById('np-name')?.value.trim();
      if (!name) { alert('請填寫商品名稱'); return; }
      const entry = {
        code: document.getElementById('np-code')?.value.trim(),
        name,
        shop: document.getElementById('np-shop')?.value.trim(),
        price: document.getElementById('np-price')?.value.trim(),
        note: document.getElementById('np-note')?.value.trim(),
        yellowTag: document.getElementById('np-yellow')?.value ? Number(document.getElementById('np-yellow').value) : 0,
        noPkg: document.getElementById('np-nopkg')?.value || '',
        buyUrl: document.getElementById('np-buy-url')?.value.trim(),
        refUrl: document.getElementById('np-ref-url')?.value.trim(),
      };
      const list = Store.get('ec.d3.newProducts', []);
      if (editIndex >= 0) { list[editIndex] = entry; } else { list.push(entry); }
      Store.set('ec.d3.newProducts', list);
      this.render();
    });
    document.querySelectorAll('.np-edit').forEach(btn => btn.addEventListener('click', () => {
      const list = Store.get('ec.d3.newProducts', []);
      const p = list[+btn.dataset.i];
      if (!p) return;
      editIndex = +btn.dataset.i;
      document.getElementById('np-code').value = p.code || '';
      document.getElementById('np-name').value = p.name || '';
      document.getElementById('np-shop').value = p.shop || '';
      document.getElementById('np-price').value = p.price || '';
      document.getElementById('np-note').value = p.note || '';
      document.getElementById('np-yellow').value = p.yellowTag || '';
      document.getElementById('np-nopkg').value = p.noPkg || '';
      document.getElementById('np-buy-url').value = p.buyUrl || '';
      document.getElementById('np-ref-url').value = p.refUrl || '';
      saveBtn.textContent = '更新';
      form.style.display = '';
      form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }));
    document.querySelectorAll('.np-del').forEach(btn => btn.addEventListener('click', () => {
      const list = Store.get('ec.d3.newProducts', []);
      list.splice(+btn.dataset.i, 1);
      Store.set('ec.d3.newProducts', list);
      this.render();
    }));
  },

  /* ===== 供應商管理 ===== */
  renderSupplierTab() {
    const aiSuppliersSection = `
      <div class="table-card" style="margin-bottom:16px;border-top:3px solid #f97316">
        <div class="table-card-header">
          <div>
            <h3 style="margin:0;color:#c2410c">🤖 AI 今日推薦找貨方向</h3>
            <p style="margin:2px 0 0;font-size:12px;color:var(--text-muted)">根據當季節慶自動推薦 · 每天早上 9 點更新 · 點連結直接開 1688 搜尋</p>
          </div>
        </div>
        <div id="ai-suppliers-content" style="padding:14px 16px">
          <div style="font-size:13px;color:var(--text-muted)">載入中...</div>
        </div>
      </div>`;

    const suppliers = JSON.parse(localStorage.getItem('ec_d3_suppliers') || '[]');
    const sc = { '合作中': '#d1fae5,#065f46', '洽談中': '#fef3c7,#92400e', '暫停': '#fee2e2,#991b1b', '備選': '#eff6ff,#1e40af' };
    const rows = suppliers.length === 0
      ? '<tr><td colspan="9" style="text-align:center;color:#9ca3af;padding:24px">尚無資料，點擊「＋ 新增」開始建立</td></tr>'
      : suppliers.map((s, i) => {
          const [bg, fc] = (sc[s.status] || '#f3f4f6,#374151').split(',');
          return `<tr>
            <td style="font-weight:600">${escapeHtml(s.name)}</td>
            <td>${escapeHtml(s.cat||'')}</td>
            <td>${escapeHtml(s.contact||'')}</td>
            <td>${escapeHtml(s.phone||'')}</td>
            <td>${escapeHtml(s.moq||'')}</td>
            <td>${escapeHtml(s.price||'')}</td>
            <td><span style="background:${bg};color:${fc};padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600">${escapeHtml(s.status||'')}</span></td>
            <td style="color:var(--text-muted);max-width:160px">${escapeHtml(s.note||'')}</td>
            <td><button class="d3-sup-del" data-i="${i}" style="padding:3px 10px;border:1px solid #fee2e2;background:#fff5f5;color:#dc2626;border-radius:5px;font-size:12px;cursor:pointer">刪除</button></td>
          </tr>`;
        }).join('');
    return aiSuppliersSection + `<div class="table-card">
      <div class="table-card-header" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h3>🏭 供應商管理</h3><p>記錄合作或洽談中的供應商資訊</p></div>
        <button id="d3-sup-add" style="padding:7px 16px;background:#ff5722;color:white;border:0;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">＋ 新增</button>
      </div>
      <div id="d3-sup-form" style="display:none;padding:16px;background:#fff8f5;border-bottom:1px solid var(--border);display:none">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:10px">
          <input id="d3-sup-name" placeholder="供應商名稱 *" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-sup-cat" placeholder="主要品類" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-sup-contact" placeholder="聯絡人" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:10px;margin-bottom:10px">
          <input id="d3-sup-phone" placeholder="電話 / LINE" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-sup-moq" placeholder="最低起訂量" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-sup-price" placeholder="報價範圍" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <select id="d3-sup-status" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
            <option>合作中</option><option>洽談中</option><option>備選</option><option>暫停</option>
          </select>
        </div>
        <div style="display:flex;gap:8px">
          <input id="d3-sup-note" placeholder="備註" style="flex:1;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <button id="d3-sup-save" style="padding:8px 18px;background:#ff5722;color:white;border:0;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer">儲存</button>
          <button id="d3-sup-cancel" style="padding:8px 14px;background:none;border:1px solid var(--border);border-radius:6px;font-size:13px;cursor:pointer">取消</button>
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>供應商</th><th>品類</th><th>聯絡人</th><th>電話/LINE</th><th>最低起訂</th><th>報價範圍</th><th>狀態</th><th>備註</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>`;
  },
  bindSupplierTab() {
    // 載入 AI 供應商推薦
    fetch('data/suppliers.json?_=' + Date.now())
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        const el = document.getElementById('ai-suppliers-content');
        if (!el) return;
        if (!data || !data.items || !data.items.length) {
          el.innerHTML = '<div style="font-size:13px;color:var(--text-muted)">暫無推薦，明天早上 9 點更新</div>';
          return;
        }
        el.innerHTML = `
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px">
            ${data.items.map(s => `
              <a href="${s.url}" target="_blank" style="display:block;padding:12px 14px;border:1px solid #fed7aa;border-radius:10px;text-decoration:none;color:inherit;background:#fff7ed;transition:box-shadow .15s"
                onmouseover="this.style.boxShadow='0 4px 16px rgba(0,0,0,.1)'" onmouseout="this.style.boxShadow=''">
                <div style="font-size:13px;font-weight:700;color:#c2410c;margin-bottom:4px">🏭 ${escapeHtml(s.name)}</div>
                <div style="font-size:12px;color:var(--text-muted);margin-bottom:6px">${escapeHtml(s.reason)}</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:11px">
                  ${s.price_range ? `<span style="background:#fff;border:1px solid #fed7aa;padding:2px 7px;border-radius:5px;color:#92400e">💰 ${escapeHtml(s.price_range)}/件</span>` : ''}
                  ${s.moq ? `<span style="background:#fff;border:1px solid #fed7aa;padding:2px 7px;border-radius:5px;color:#92400e">📦 最低 ${escapeHtml(s.moq)}</span>` : ''}
                </div>
                <div style="margin-top:8px;font-size:11px;color:#f97316;font-weight:600">開啟 1688 搜尋 ↗</div>
              </a>`).join('')}
          </div>
          <div style="margin-top:8px;font-size:11px;color:var(--text-muted)">更新時間：${data.updated || '—'}</div>`;
      })
      .catch(() => {});

    const form = document.getElementById('d3-sup-form');
    document.getElementById('d3-sup-add')?.addEventListener('click', () => {
      form.style.display = form.style.display === 'none' ? '' : 'none';
    });
    document.getElementById('d3-sup-cancel')?.addEventListener('click', () => { form.style.display = 'none'; });
    document.getElementById('d3-sup-save')?.addEventListener('click', () => {
      const name = document.getElementById('d3-sup-name')?.value.trim();
      if (!name) { alert('請填寫供應商名稱'); return; }
      const list = JSON.parse(localStorage.getItem('ec_d3_suppliers') || '[]');
      list.push({ name, cat: document.getElementById('d3-sup-cat')?.value.trim(), contact: document.getElementById('d3-sup-contact')?.value.trim(), phone: document.getElementById('d3-sup-phone')?.value.trim(), moq: document.getElementById('d3-sup-moq')?.value.trim(), price: document.getElementById('d3-sup-price')?.value.trim(), status: document.getElementById('d3-sup-status')?.value, note: document.getElementById('d3-sup-note')?.value.trim() });
      localStorage.setItem('ec_d3_suppliers', JSON.stringify(list));
      this.render();
    });
    document.querySelectorAll('.d3-sup-del').forEach(btn => btn.addEventListener('click', () => {
      const list = JSON.parse(localStorage.getItem('ec_d3_suppliers') || '[]');
      list.splice(+btn.dataset.i, 1);
      localStorage.setItem('ec_d3_suppliers', JSON.stringify(list));
      this.render();
    }));
  },

  /* ===== 毛利試算機 ===== */
  renderProfitCalcTab() {
    const hist = JSON.parse(localStorage.getItem('ec_d3_calc_hist') || '[]');
    const histRows = hist.length === 0
      ? '<tr><td colspan="6" style="text-align:center;color:#9ca3af;padding:16px">尚無試算紀錄</td></tr>'
      : hist.slice().reverse().map((h, i) => `<tr>
          <td style="font-weight:600">${escapeHtml(h.name||'—')}</td>
          <td>NT$ ${Number(h.cost).toLocaleString()}</td>
          <td>NT$ ${Number(h.price).toLocaleString()}</td>
          <td style="color:${h.margin>=35?'#059669':h.margin>=20?'#d97706':'#dc2626'};font-weight:700">${h.margin}%</td>
          <td>NT$ ${Number(h.profit).toLocaleString()}</td>
          <td><button class="d3-calc-del" data-i="${hist.length-1-i}" style="padding:2px 8px;border:1px solid #fee2e2;background:#fff5f5;color:#dc2626;border-radius:5px;font-size:12px;cursor:pointer">刪除</button></td>
        </tr>`).join('');
    return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start">
      <div class="table-card">
        <div class="table-card-header"><h3>💰 毛利試算機</h3><p>輸入成本與售價，即時計算毛利率</p></div>
        <div style="padding:20px;display:flex;flex-direction:column;gap:14px">
          <div>
            <label style="font-size:12px;color:var(--text-muted);font-weight:600;display:block;margin-bottom:5px">商品名稱（選填）</label>
            <input id="d3-calc-name" placeholder="例：藍牙耳機" style="width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:7px;font-size:13px;font-family:inherit">
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div>
              <label style="font-size:12px;color:var(--text-muted);font-weight:600;display:block;margin-bottom:5px">進貨成本 (NT$) *</label>
              <input id="d3-calc-cost" type="number" placeholder="0" min="0" style="width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:7px;font-size:13px;font-family:inherit">
            </div>
            <div>
              <label style="font-size:12px;color:var(--text-muted);font-weight:600;display:block;margin-bottom:5px">建議售價 (NT$) *</label>
              <input id="d3-calc-price" type="number" placeholder="0" min="0" style="width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:7px;font-size:13px;font-family:inherit">
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div>
              <label style="font-size:12px;color:var(--text-muted);font-weight:600;display:block;margin-bottom:5px">平台費率 (%)</label>
              <input id="d3-calc-fee" type="number" placeholder="5" min="0" max="100" style="width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:7px;font-size:13px;font-family:inherit">
            </div>
            <div>
              <label style="font-size:12px;color:var(--text-muted);font-weight:600;display:block;margin-bottom:5px">運費 + 雜費 (NT$)</label>
              <input id="d3-calc-ship" type="number" placeholder="0" min="0" style="width:100%;padding:9px 12px;border:1px solid var(--border);border-radius:7px;font-size:13px;font-family:inherit">
            </div>
          </div>
          <div id="d3-calc-result" style="display:none;background:linear-gradient(135deg,#fff3ef,#fff8f5);border-radius:10px;padding:16px;border:1px solid #fdd0b8">
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;text-align:center">
              <div><div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:4px">毛利潤</div><div id="d3-calc-r-profit" style="font-size:22px;font-weight:800;color:#ff5722"></div></div>
              <div><div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:4px">毛利率</div><div id="d3-calc-r-margin" style="font-size:22px;font-weight:800"></div></div>
              <div><div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:4px">損益兩平售價</div><div id="d3-calc-r-break" style="font-size:22px;font-weight:800;color:#6b7280"></div></div>
            </div>
            <div id="d3-calc-r-judge" style="margin-top:12px;text-align:center;font-size:13px;font-weight:600;padding:6px 12px;border-radius:6px"></div>
          </div>
          <div style="display:flex;gap:8px">
            <button id="d3-calc-go" style="flex:1;padding:10px;background:#ff5722;color:white;border:0;border-radius:7px;font-size:14px;font-weight:700;cursor:pointer">計算</button>
            <button id="d3-calc-save" style="display:none;padding:10px 16px;background:none;border:1px solid #ff5722;color:#ff5722;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">儲存紀錄</button>
          </div>
        </div>
      </div>
      <div class="table-card">
        <div class="table-card-header"><h3>📂 試算紀錄</h3></div>
        <div class="table-wrap"><table>
          <thead><tr><th>商品</th><th>進貨成本</th><th>售價</th><th>毛利率</th><th>毛利潤</th><th></th></tr></thead>
          <tbody id="d3-calc-hist-tbody">${histRows}</tbody>
        </table></div>
      </div>
    </div>`;
  },
  bindProfitCalcTab() {
    let lastResult = null;
    const calc = () => {
      const cost = parseFloat(document.getElementById('d3-calc-cost')?.value) || 0;
      const price = parseFloat(document.getElementById('d3-calc-price')?.value) || 0;
      const fee = parseFloat(document.getElementById('d3-calc-fee')?.value) || 0;
      const ship = parseFloat(document.getElementById('d3-calc-ship')?.value) || 0;
      if (!cost || !price) return;
      const totalCost = cost + ship + price * (fee / 100);
      const profit = price - totalCost;
      const margin = price > 0 ? Math.round((profit / price) * 1000) / 10 : 0;
      const breakeven = Math.ceil(totalCost);
      const resEl = document.getElementById('d3-calc-result');
      const saveBtn = document.getElementById('d3-calc-save');
      if (resEl) resEl.style.display = '';
      if (saveBtn) saveBtn.style.display = '';
      document.getElementById('d3-calc-r-profit').textContent = `NT$ ${profit.toLocaleString('zh-TW', {maximumFractionDigits:0})}`;
      const marginEl = document.getElementById('d3-calc-r-margin');
      if (marginEl) { marginEl.textContent = `${margin}%`; marginEl.style.color = margin >= 35 ? '#059669' : margin >= 20 ? '#d97706' : '#dc2626'; }
      document.getElementById('d3-calc-r-break').textContent = `NT$ ${breakeven.toLocaleString()}`;
      const judge = document.getElementById('d3-calc-r-judge');
      if (judge) {
        if (margin >= 35) { judge.textContent = '✅ 優良 — 毛利率達標（≥35%）'; judge.style.cssText = 'background:#d1fae5;color:#065f46;margin-top:12px;text-align:center;font-size:13px;font-weight:600;padding:6px 12px;border-radius:6px'; }
        else if (margin >= 20) { judge.textContent = '⚠️ 尚可 — 毛利率偏低，建議議價或調售價'; judge.style.cssText = 'background:#fef3c7;color:#92400e;margin-top:12px;text-align:center;font-size:13px;font-weight:600;padding:6px 12px;border-radius:6px'; }
        else { judge.textContent = '❌ 危險 — 毛利率過低，不建議進貨'; judge.style.cssText = 'background:#fee2e2;color:#991b1b;margin-top:12px;text-align:center;font-size:13px;font-weight:600;padding:6px 12px;border-radius:6px'; }
      }
      lastResult = { name: document.getElementById('d3-calc-name')?.value.trim(), cost, price, fee, ship, profit: Math.round(profit), margin };
    };
    document.getElementById('d3-calc-go')?.addEventListener('click', calc);
    ['d3-calc-cost','d3-calc-price','d3-calc-fee','d3-calc-ship'].forEach(id => document.getElementById(id)?.addEventListener('input', () => { if (lastResult) calc(); }));
    document.getElementById('d3-calc-save')?.addEventListener('click', () => {
      if (!lastResult) return;
      const hist = JSON.parse(localStorage.getItem('ec_d3_calc_hist') || '[]');
      hist.push(lastResult);
      localStorage.setItem('ec_d3_calc_hist', JSON.stringify(hist));
      this.render();
    });
    document.querySelectorAll('.d3-calc-del').forEach(btn => btn.addEventListener('click', () => {
      const hist = JSON.parse(localStorage.getItem('ec_d3_calc_hist') || '[]');
      hist.splice(+btn.dataset.i, 1);
      localStorage.setItem('ec_d3_calc_hist', JSON.stringify(hist));
      this.render();
    }));
  },

  /* ===== 選品任務板 ===== */
  renderKanbanTab() {
    const data = JSON.parse(localStorage.getItem('ec_d3_kanban') || '[]');
    const cols = ['待評估', '評估中', '已推薦', '結案'];
    const colColors = { '待評估': '#eff6ff,#1e40af,#3b82f6', '評估中': '#fef3c7,#92400e,#f59e0b', '已推薦': '#d1fae5,#065f46,#10b981', '結案': '#f3f4f6,#374151,#9ca3af' };
    const colHtml = cols.map(col => {
      const items = data.filter(d => d.col === col);
      const [bg, fc, bc] = colColors[col].split(',');
      return `<div style="flex:1;min-width:200px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
          <span style="font-size:13px;font-weight:700;color:${fc};background:${bg};padding:4px 12px;border-radius:999px">${col} <span style="opacity:.7">${items.length}</span></span>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;min-height:60px" id="d3-kb-col-${col}">
          ${items.map((item, idx) => {
            const realIdx = data.indexOf(item);
            const colIdx = cols.indexOf(col);
            return `<div style="background:white;border-radius:9px;padding:12px 14px;box-shadow:0 1px 4px rgba(0,0,0,.08);border-left:3px solid ${bc}">
              <div style="font-weight:600;font-size:13px;margin-bottom:4px">${escapeHtml(item.name)}</div>
              <div style="font-size:12px;color:var(--text-muted)">${escapeHtml(item.cat||'')}${item.margin ? ' · 預估毛利 ' + item.margin + '%' : ''}</div>
              <div style="margin-top:8px;display:flex;gap:6px">
                ${colIdx > 0 ? `<button class="d3-kb-prev" data-i="${realIdx}" style="padding:2px 8px;border:1px solid var(--border);border-radius:5px;font-size:11px;cursor:pointer;background:white">← 退回</button>` : ''}
                ${colIdx < 3 ? `<button class="d3-kb-next" data-i="${realIdx}" style="padding:2px 8px;background:${bc};color:white;border:0;border-radius:5px;font-size:11px;cursor:pointer">推進 →</button>` : ''}
                <button class="d3-kb-del" data-i="${realIdx}" style="padding:2px 8px;border:1px solid #fee2e2;background:#fff5f5;color:#dc2626;border-radius:5px;font-size:11px;cursor:pointer;margin-left:auto">✕</button>
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>`;
    }).join('');
    return `<div class="table-card" style="margin-bottom:16px">
      <div class="table-card-header" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h3>📋 選品任務板</h3><p>拖曳商品跨欄，追蹤每個選品的評估進度</p></div>
        <button id="d3-kb-add" style="padding:7px 16px;background:#ff5722;color:white;border:0;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">＋ 新增商品</button>
      </div>
      <div id="d3-kb-form" style="display:none;padding:14px 20px;background:#fff8f5;border-bottom:1px solid var(--border)">
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <input id="d3-kb-name" placeholder="商品名稱 *" style="flex:2;min-width:140px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-kb-cat" placeholder="品類" style="flex:1;min-width:100px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-kb-margin" type="number" placeholder="預估毛利率%" style="flex:1;min-width:100px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <select id="d3-kb-col" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
            ${cols.map(c => `<option>${c}</option>`).join('')}
          </select>
          <button id="d3-kb-save" style="padding:8px 16px;background:#ff5722;color:white;border:0;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer">新增</button>
          <button id="d3-kb-cancel" style="padding:8px 12px;background:none;border:1px solid var(--border);border-radius:6px;font-size:13px;cursor:pointer">取消</button>
        </div>
      </div>
      <div style="padding:16px;display:flex;gap:12px;overflow-x:auto">${colHtml}</div>
    </div>`;
  },
  bindKanbanTab() {
    const cols = ['待評估', '評估中', '已推薦', '結案'];
    const form = document.getElementById('d3-kb-form');
    document.getElementById('d3-kb-add')?.addEventListener('click', () => { form.style.display = form.style.display === 'none' ? '' : 'none'; });
    document.getElementById('d3-kb-cancel')?.addEventListener('click', () => { form.style.display = 'none'; });
    document.getElementById('d3-kb-save')?.addEventListener('click', () => {
      const name = document.getElementById('d3-kb-name')?.value.trim();
      if (!name) { alert('請填寫商品名稱'); return; }
      const list = JSON.parse(localStorage.getItem('ec_d3_kanban') || '[]');
      list.push({ name, cat: document.getElementById('d3-kb-cat')?.value.trim(), margin: document.getElementById('d3-kb-margin')?.value.trim(), col: document.getElementById('d3-kb-col')?.value });
      localStorage.setItem('ec_d3_kanban', JSON.stringify(list));
      this.render();
    });
    document.querySelectorAll('.d3-kb-next').forEach(btn => btn.addEventListener('click', () => {
      const list = JSON.parse(localStorage.getItem('ec_d3_kanban') || '[]');
      const i = +btn.dataset.i; const ci = cols.indexOf(list[i]?.col);
      if (ci < 3) { list[i].col = cols[ci + 1]; localStorage.setItem('ec_d3_kanban', JSON.stringify(list)); this.render(); }
    }));
    document.querySelectorAll('.d3-kb-prev').forEach(btn => btn.addEventListener('click', () => {
      const list = JSON.parse(localStorage.getItem('ec_d3_kanban') || '[]');
      const i = +btn.dataset.i; const ci = cols.indexOf(list[i]?.col);
      if (ci > 0) { list[i].col = cols[ci - 1]; localStorage.setItem('ec_d3_kanban', JSON.stringify(list)); this.render(); }
    }));
    document.querySelectorAll('.d3-kb-del').forEach(btn => btn.addEventListener('click', () => {
      const list = JSON.parse(localStorage.getItem('ec_d3_kanban') || '[]');
      list.splice(+btn.dataset.i, 1);
      localStorage.setItem('ec_d3_kanban', JSON.stringify(list));
      this.render();
    }));
  },

  /* ===== 競品追蹤 ===== */
  renderCompetitorTab() {
    const data = JSON.parse(localStorage.getItem('ec_d3_competitors') || '[]');
    const rows = data.length === 0
      ? '<tr><td colspan="8" style="text-align:center;color:#9ca3af;padding:24px">尚無資料</td></tr>'
      : data.map((d, i) => {
          const diff = d.ourPrice && d.compPrice ? Number(d.ourPrice) - Number(d.compPrice) : null;
          const diffStr = diff === null ? '—' : diff > 0 ? `<span style="color:#dc2626">貴 ${diff.toLocaleString()}</span>` : diff < 0 ? `<span style="color:#059669">便宜 ${Math.abs(diff).toLocaleString()}</span>` : '相同';
          return `<tr>
            <td style="font-weight:600">${escapeHtml(d.name)}</td>
            <td>NT$ ${Number(d.ourPrice||0).toLocaleString()}</td>
            <td>${escapeHtml(d.compName||'')}</td>
            <td>${escapeHtml(d.platform||'')}</td>
            <td>NT$ ${Number(d.compPrice||0).toLocaleString()}</td>
            <td>${diffStr}</td>
            <td style="color:var(--text-muted)">${escapeHtml(d.updated||'')}</td>
            <td><button class="d3-comp-del" data-i="${i}" style="padding:2px 8px;border:1px solid #fee2e2;background:#fff5f5;color:#dc2626;border-radius:5px;font-size:12px;cursor:pointer">刪除</button></td>
          </tr>`;
        }).join('');
    return `<div class="table-card">
      <div class="table-card-header" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h3>📈 競品追蹤</h3><p>追蹤各平台競品售價，掌握市場定價區間</p></div>
        <button id="d3-comp-add" style="padding:7px 16px;background:#ff5722;color:white;border:0;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">＋ 新增</button>
      </div>
      <div id="d3-comp-form" style="display:none;padding:14px 20px;background:#fff8f5;border-bottom:1px solid var(--border)">
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:10px">
          <input id="d3-comp-name" placeholder="我方商品名稱 *" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-comp-our" type="number" placeholder="我方售價" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-comp-cname" placeholder="競品名稱/店家" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:10px">
          <select id="d3-comp-platform" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
            <option>蝦皮</option><option>momo</option><option>PChome</option><option>露天</option><option>Yahoo</option><option>其他</option>
          </select>
          <input id="d3-comp-cprice" type="number" placeholder="競品售價" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-comp-updated" placeholder="更新日期" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <div style="display:flex;gap:8px">
            <button id="d3-comp-save" style="flex:1;padding:8px;background:#ff5722;color:white;border:0;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer">儲存</button>
            <button id="d3-comp-cancel" style="padding:8px 12px;background:none;border:1px solid var(--border);border-radius:6px;font-size:13px;cursor:pointer">取消</button>
          </div>
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>我方商品</th><th>我方售價</th><th>競品名稱</th><th>平台</th><th>競品售價</th><th>價差</th><th>更新日</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>`;
  },
  bindCompetitorTab() {
    const form = document.getElementById('d3-comp-form');
    document.getElementById('d3-comp-add')?.addEventListener('click', () => { form.style.display = form.style.display === 'none' ? '' : 'none'; });
    document.getElementById('d3-comp-cancel')?.addEventListener('click', () => { form.style.display = 'none'; });
    document.getElementById('d3-comp-save')?.addEventListener('click', () => {
      const name = document.getElementById('d3-comp-name')?.value.trim();
      if (!name) { alert('請填寫商品名稱'); return; }
      const list = JSON.parse(localStorage.getItem('ec_d3_competitors') || '[]');
      list.push({ name, ourPrice: document.getElementById('d3-comp-our')?.value, compName: document.getElementById('d3-comp-cname')?.value.trim(), platform: document.getElementById('d3-comp-platform')?.value, compPrice: document.getElementById('d3-comp-cprice')?.value, updated: document.getElementById('d3-comp-updated')?.value.trim() || new Date().toLocaleDateString('zh-TW') });
      localStorage.setItem('ec_d3_competitors', JSON.stringify(list));
      this.render();
    });
    document.querySelectorAll('.d3-comp-del').forEach(btn => btn.addEventListener('click', () => {
      const list = JSON.parse(localStorage.getItem('ec_d3_competitors') || '[]');
      list.splice(+btn.dataset.i, 1);
      localStorage.setItem('ec_d3_competitors', JSON.stringify(list));
      this.render();
    }));
  },

  /* ===== 上架計劃表 ===== */
  renderLaunchPlanTab() {
    const data = JSON.parse(localStorage.getItem('ec_d3_launch') || '[]');
    const sc = { '規劃中': '#eff6ff,#1e40af', '備貨中': '#fef3c7,#92400e', '已上架': '#d1fae5,#065f46', '延期': '#fee2e2,#991b1b', '取消': '#f3f4f6,#374151' };
    const today = new Date().toISOString().slice(0,10);
    const rows = data.length === 0
      ? '<tr><td colspan="7" style="text-align:center;color:#9ca3af;padding:24px">尚無資料</td></tr>'
      : data.map((d, i) => {
          const [bg, fc] = (sc[d.status] || '#f3f4f6,#374151').split(',');
          const overdue = d.status !== '已上架' && d.status !== '取消' && d.date && d.date < today;
          return `<tr style="${overdue ? 'background:#fff5f5' : ''}">
            <td style="font-weight:600">${escapeHtml(d.name)}</td>
            <td style="${overdue ? 'color:#dc2626;font-weight:600' : ''}">${escapeHtml(d.date||'—')}${overdue ? ' ⚠️' : ''}</td>
            <td>${escapeHtml(d.owner||'')}</td>
            <td><span style="background:${bg};color:${fc};padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600">${escapeHtml(d.status||'')}</span></td>
            <td style="color:var(--text-muted)">${escapeHtml(d.note||'')}</td>
            <td>
              <select class="d3-launch-status" data-i="${i}" style="padding:3px 6px;border:1px solid var(--border);border-radius:5px;font-size:12px;font-family:inherit">
                ${['規劃中','備貨中','已上架','延期','取消'].map(s => `<option${s===d.status?' selected':''}>${s}</option>`).join('')}
              </select>
            </td>
            <td><button class="d3-launch-del" data-i="${i}" style="padding:2px 8px;border:1px solid #fee2e2;background:#fff5f5;color:#dc2626;border-radius:5px;font-size:12px;cursor:pointer">刪除</button></td>
          </tr>`;
        }).join('');
    return `<div class="table-card">
      <div class="table-card-header" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h3>🗓️ 上架計劃表</h3><p>追蹤推薦商品的備貨與上架進度，逾期項目會標紅</p></div>
        <button id="d3-launch-add" style="padding:7px 16px;background:#ff5722;color:white;border:0;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">＋ 新增</button>
      </div>
      <div id="d3-launch-form" style="display:none;padding:14px 20px;background:#fff8f5;border-bottom:1px solid var(--border)">
        <div style="display:grid;grid-template-columns:2fr 1fr 1fr 1fr 2fr auto auto;gap:10px;align-items:center">
          <input id="d3-launch-name" placeholder="商品名稱 *" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-launch-date" type="date" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <input id="d3-launch-owner" placeholder="負責人" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <select id="d3-launch-status" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
            <option>規劃中</option><option>備貨中</option><option>已上架</option><option>延期</option><option>取消</option>
          </select>
          <input id="d3-launch-note" placeholder="備註" style="padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
          <button id="d3-launch-save" style="padding:8px 16px;background:#ff5722;color:white;border:0;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap">儲存</button>
          <button id="d3-launch-cancel" style="padding:8px 12px;background:none;border:1px solid var(--border);border-radius:6px;font-size:13px;cursor:pointer">取消</button>
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>商品名稱</th><th>預計上架日</th><th>負責人</th><th>狀態</th><th>備註</th><th>更新狀態</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>`;
  },
  bindLaunchPlanTab() {
    const form = document.getElementById('d3-launch-form');
    document.getElementById('d3-launch-add')?.addEventListener('click', () => { form.style.display = form.style.display === 'none' ? '' : 'none'; });
    document.getElementById('d3-launch-cancel')?.addEventListener('click', () => { form.style.display = 'none'; });
    document.getElementById('d3-launch-save')?.addEventListener('click', () => {
      const name = document.getElementById('d3-launch-name')?.value.trim();
      if (!name) { alert('請填寫商品名稱'); return; }
      const list = JSON.parse(localStorage.getItem('ec_d3_launch') || '[]');
      list.push({ name, date: document.getElementById('d3-launch-date')?.value, owner: document.getElementById('d3-launch-owner')?.value.trim(), status: document.getElementById('d3-launch-status')?.value, note: document.getElementById('d3-launch-note')?.value.trim() });
      localStorage.setItem('ec_d3_launch', JSON.stringify(list));
      this.render();
    });
    document.querySelectorAll('.d3-launch-status').forEach(sel => sel.addEventListener('change', () => {
      const list = JSON.parse(localStorage.getItem('ec_d3_launch') || '[]');
      list[+sel.dataset.i].status = sel.value;
      localStorage.setItem('ec_d3_launch', JSON.stringify(list));
      this.render();
    }));
    document.querySelectorAll('.d3-launch-del').forEach(btn => btn.addEventListener('click', () => {
      const list = JSON.parse(localStorage.getItem('ec_d3_launch') || '[]');
      list.splice(+btn.dataset.i, 1);
      localStorage.setItem('ec_d3_launch', JSON.stringify(list));
      this.render();
    }));
  },

  renderImgSearchTab() {
    return '<div class="table-card" style="margin-bottom:16px">'
      + '<div class="table-card-header"><h3>以圖搜貨</h3><p>上傳圖片，自動搜尋 1688 推薦賣家 & 蝦皮熱銷商品</p></div>'
      + '<div style="padding:14px">'
      + '<div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap;margin-bottom:14px">'
      + '<div style="display:flex;flex-direction:column;gap:8px;align-items:center">'
      + '<div id="img-drop-zone" style="border:2px dashed var(--border);border-radius:8px;padding:14px 20px;text-align:center;cursor:pointer;width:140px;box-sizing:border-box">'
      + '<div style="font-size:24px">📷</div>'
      + '<div style="font-size:12px;color:var(--text-muted);margin-top:4px">點擊或拖曳圖片</div>'
      + '<input id="img-file-input" type="file" accept="image/*" style="display:none">'
      + '</div>'
      + '<div id="img-preview-wrap" style="display:none"><img id="img-preview" style="width:140px;height:100px;object-fit:cover;border-radius:6px;border:1px solid var(--border)"></div>'
      + '</div>'
      + '<div style="display:flex;flex-direction:column;gap:8px;justify-content:center">'
      + '<button id="btn-search-both" style="padding:8px 18px;background:#10b981;color:white;border:none;border-radius:6px;font-size:13px;cursor:pointer;font-family:inherit;font-weight:500">🔍 搜尋商品</button>'
      + '<button id="btn-search-lens" style="padding:8px 14px;background:none;border:1px solid #4285f4;color:#4285f4;border-radius:6px;font-size:12px;cursor:pointer;font-family:inherit">↗ Google Lens 開新頁</button>'
      + '<button id="btn-clear-img" style="padding:8px 18px;background:none;border:1px solid var(--border);border-radius:6px;font-size:13px;cursor:pointer;font-family:inherit">清除</button>'
      + '</div>'
      + '<div id="img-search-loading" style="display:none;align-items:center;gap:10px;font-size:13px;color:var(--text-muted);padding:8px 0">'
      + '<div style="width:18px;height:18px;border:2px solid var(--border);border-top-color:#10b981;border-radius:50%;animation:spin 0.8s linear infinite"></div>'
      + '<span id="img-search-loading-text">AI 辨識中...</span>'
      + '</div>'
      + '</div>'
      + '<div id="img-search-results" style="display:none;margin-top:12px">'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">'
      + '<div><div style="font-size:13px;font-weight:600;color:#e8320a;margin-bottom:8px">🏷️ 1688 推薦賣家</div><div id="ali-results"></div></div>'
      + '<div><div style="font-size:13px;font-weight:600;color:#ee4d2d;margin-bottom:8px">🔥 蝦皮熱銷商品</div><div id="shopee-results"></div></div>'
      + '</div>'
      + '<div id="img-search-lens-link" style="display:none;margin-top:10px;font-size:12px;color:var(--text-muted)"></div>'
      + '</div>'
      + '</div>'
      + '</div>';
  },

  bindImgSearch() {
    const dropZone = document.getElementById('img-drop-zone');
    const fileInput = document.getElementById('img-file-input');
    const previewWrap = document.getElementById('img-preview-wrap');
    const preview = document.getElementById('img-preview');
    const loading = document.getElementById('img-search-loading');
    const loadingText = document.getElementById('img-search-loading-text');
    const resultsWrap = document.getElementById('img-search-results');
    const keywordWrap = document.getElementById('img-search-keyword');
    let currentFile = null;

    const showPreview = (file) => {
      currentFile = file;
      const reader = new FileReader();
      reader.onload = e => { preview.src = e.target.result; previewWrap.style.display = ''; };
      reader.readAsDataURL(file);
      if (resultsWrap) resultsWrap.style.display = 'none';
      if (keywordWrap) keywordWrap.style.display = 'none';
    };

    dropZone?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', e => { if (e.target.files[0]) showPreview(e.target.files[0]); });
    dropZone?.addEventListener('dragover', e => { e.preventDefault(); dropZone.style.borderColor = '#10b981'; });
    dropZone?.addEventListener('dragleave', () => { dropZone.style.borderColor = ''; });
    dropZone?.addEventListener('drop', e => { e.preventDefault(); dropZone.style.borderColor = ''; if (e.dataTransfer.files[0]) showPreview(e.dataTransfer.files[0]); });

    document.getElementById('btn-clear-img')?.addEventListener('click', () => {
      currentFile = null;
      previewWrap.style.display = 'none';
      if (fileInput) fileInput.value = '';
      if (resultsWrap) resultsWrap.style.display = 'none';
      if (keywordWrap) keywordWrap.style.display = 'none';
      if (loading) loading.style.display = 'none';
    });

    const renderItem = (item, color) => {
      return '<a href="' + item.url + '" target="_blank" style="display:flex;gap:8px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:6px;margin-bottom:6px;text-decoration:none;color:inherit;background:var(--card-bg)">'
        + (item.img ? '<img src="' + item.img + '" style="width:48px;height:48px;object-fit:cover;border-radius:4px;flex-shrink:0" onerror="this.style.display=\'none\'">' : '<div style="width:48px;height:48px;background:var(--border);border-radius:4px;flex-shrink:0"></div>')
        + '<div style="flex:1;min-width:0">'
        + '<div style="font-size:12px;line-height:1.4;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">' + item.title + '</div>'
        + '<div style="font-size:13px;font-weight:600;color:' + color + ';margin-top:2px">' + item.price + '</div>'
        + (item.sold ? '<div style="font-size:11px;color:var(--text-muted)">' + item.sold + '</div>' : '')
        + '</div>'
        + '</a>';
    };

    const aliEl = document.getElementById('ali-results');
    const shopeeEl = document.getElementById('shopee-results');
    const lensLinkEl = document.getElementById('img-search-lens-link');

    const renderCard = (item, color) => {
      const title = (item.title || item.url || '').substring(0, 45);
      const displayTitle = title || '查看商品';
      return '<a href="' + item.url + '" target="_blank" style="display:flex;gap:8px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:6px;margin-bottom:6px;text-decoration:none;color:inherit">'
        + (item.img ? '<img src="' + item.img + '" style="width:44px;height:44px;object-fit:cover;border-radius:4px;flex-shrink:0" onerror="this.style.display=\'none\'">' : '')
        + '<div style="flex:1;min-width:0">'
        + '<div style="font-size:12px;line-height:1.4;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">' + displayTitle + '</div>'
        + (item.price ? '<div style="font-size:13px;font-weight:600;color:' + color + ';margin-top:2px">' + item.price + '</div>' : '')
        + '<div style="font-size:11px;color:var(--text-muted)">' + (item.source || '') + ' ↗</div>'
        + '</div></a>';
    };

    const doSearch = async () => {
      if (!currentFile) { showToast('請先上傳圖片', 'error'); return; }
      if (loading) loading.style.display = 'flex';
      if (loadingText) loadingText.textContent = 'AI 辨識中...';
      if (resultsWrap) resultsWrap.style.display = 'none';
      try {
        const fd = new FormData();
        fd.append('image', currentFile);
        const resp = await fetch('https://ec-image-search.jessica-d31.workers.dev', { method: 'POST', body: fd });
        const data = await resp.json();
        if (loading) loading.style.display = 'none';

        if (aliEl) {
          aliEl.innerHTML = data.ali && data.ali.length > 0
            ? data.ali.map(i => renderCard(i, '#e8320a')).join('')
            : '<a href="' + (data.aliSearchUrl || 'https://s.1688.com/youyuan/index.htm') + '" target="_blank" style="display:block;padding:10px;border:1px dashed var(--border);border-radius:6px;font-size:12px;color:#e8320a;text-decoration:none;text-align:center">點此在 1688 以圖搜款 ↗</a>';
        }
        if (shopeeEl) {
          shopeeEl.innerHTML = data.shopee && data.shopee.length > 0
            ? data.shopee.map(i => renderCard(i, '#ee4d2d')).join('')
            : '<a href="https://shopee.tw/search" target="_blank" style="display:block;padding:10px;border:1px dashed var(--border);border-radius:6px;font-size:12px;color:#ee4d2d;text-decoration:none;text-align:center">點此前往蝦皮搜尋 ↗</a>';
        }
        if (lensLinkEl && data.lensUrl) {
          lensLinkEl.style.display = '';
          lensLinkEl.innerHTML = '或 <a href="' + data.lensUrl + '" target="_blank" style="color:#4285f4">開啟 Google Lens 查看更多相似商品 ↗</a>';
        }
        if (resultsWrap) resultsWrap.style.display = '';
      } catch(e) {
        if (loading) loading.style.display = 'none';
        showToast('搜尋失敗，請稍後再試', 'error');
      }
    };

    document.getElementById('btn-search-both')?.addEventListener('click', doSearch);
    document.getElementById('btn-search-lens')?.addEventListener('click', async () => {
      if (!currentFile) { showToast('請先上傳圖片', 'error'); return; }
      if (loading) loading.style.display = 'flex';
      if (loadingText) loadingText.textContent = '上傳中...';
      try {
        const fd = new FormData();
        fd.append('image', currentFile);
        const resp = await fetch('https://ec-image-search.jessica-d31.workers.dev', { method: 'POST', body: fd });
        const data = await resp.json();
        if (loading) loading.style.display = 'none';
        if (data.yandexUrl) {
          window.open(data.yandexUrl, '_blank');
        } else {
          showToast('上傳失敗，請稍後再試', 'error');
        }
      } catch(e) { if (loading) loading.style.display = 'none'; showToast('失敗', 'error'); }
    });
  },

  /* ===== 熱搜雷達 ===== */
  renderTrendRadarTab() {
    const logs = JSON.parse(localStorage.getItem('ec_d3_trend_logs') || '[]');
    const PLATFORMS = [
      { id: 'shopee',  name: '蝦皮',   color: '#fca5a5', textColor: '#7f1d1d', icon: '🛍', hotUrl: 'https://shopee.tw/flash_sale',     searchUrl: 'https://shopee.tw/search?keyword=' },
      { id: 'tiktok',  name: 'TikTok', color: '#d1d5db', textColor: '#111827', icon: '📱', hotUrl: 'https://www.tiktok.com/trending',   searchUrl: 'https://www.tiktok.com/search?q=' },
      { id: '1688',    name: '1688',   color: '#fdba74', textColor: '#7c2d12', icon: '🏭', hotUrl: 'https://www.1688.com/huo/',          searchUrl: 'https://s.1688.com/selloffer/offerlist.htm?keywords=' },
      { id: 'taobao',  name: '淘寶',   color: '#fb923c', textColor: '#431407', icon: '🛒', hotUrl: 'https://www.taobao.com',             searchUrl: 'https://s.taobao.com/search?q=' },
    ];
    // 🚀 起飛商品推薦區（自動）放在最上方，讓使用者一進來就看到
    const risingSection = `
      <div class="table-card" style="margin-bottom:16px;border-top:3px solid #f59e0b">
        <div class="table-card-header" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div>
            <h3 style="margin:0;color:#d97706">🚀 正在起飛的商品（自動推薦）</h3>
            <p style="margin:2px 0 0;font-size:12px;color:var(--text-muted)">每天早上九點自動更新，以生活用品類為主（不需檢驗）</p>
          </div>
        </div>
        <div style="padding:14px 16px">
          <div id="tr-rising-loading" style="display:flex;align-items:center;gap:10px;font-size:13px;color:var(--text-muted);padding:6px 0">
            <div style="width:14px;height:14px;border:2px solid var(--border);border-top-color:#f59e0b;border-radius:50%;animation:spin 0.8s linear infinite"></div>
            <span id="tr-rising-status">等待熱搜關鍵字載入...</span>
          </div>
          <div id="tr-rising-list" style="display:none"></div>
          <div id="tr-rising-error" style="display:none"></div>
        </div>
      </div>`;

    // 熱搜關鍵字雲（Google + 蝦皮，自動）
    const keywordsSection = `
      <div class="table-card" style="margin-bottom:16px">
        <div class="table-card-header" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div><h3>🔥 即時熱搜關鍵字</h3><p>Google 台灣熱搜 · 每筆一鍵跳四大平台搜尋</p></div>
          <div style="display:flex;gap:8px">
            <button id="tr-gt-refresh" style="padding:5px 12px;border:1px solid var(--border);background:white;border-radius:6px;font-size:13px;cursor:pointer">🔄 重整</button>
            <a href="https://trends.google.com.tw/trending?geo=TW" target="_blank" style="padding:5px 12px;background:#4285f4;color:white;border-radius:6px;font-size:13px;text-decoration:none;font-weight:600">完整榜單 ↗</a>
          </div>
        </div>
        <div style="padding:14px 16px">
          <div id="tr-gt-loading" style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--text-muted)">
            <div style="width:14px;height:14px;border:2px solid var(--border);border-top-color:#4285f4;border-radius:50%;animation:spin 0.8s linear infinite"></div>載入中...
          </div>
          <div id="tr-gt-list" style="display:none"></div>
          <div id="tr-gt-error" style="display:none"></div>
        </div>
      </div>`;

    const logRows = logs.length === 0
      ? `<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--text-muted);font-size:13px">還沒有記錄，發現起飛商品就記在這裡！</td></tr>`
      : logs.map((l, i) => {
          const p = PLATFORMS.find(x => x.id === l.platform);
          const trendColor = l.trend === '🚀 急速上升' ? '#059669' : l.trend === '📈 穩定成長' ? '#2563eb' : '#d97706';
          return `<tr>
            <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${escapeHtml(l.date || '')}</td>
            <td><span style="background:${p ? p.color+'22' : '#eee'};color:${p ? p.color : '#666'};padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600">${p ? p.icon+' '+p.name : escapeHtml(l.platformName || l.platform)}</span></td>
            <td style="font-weight:600">${escapeHtml(l.keyword || '')}</td>
            <td style="font-size:13px;color:var(--text-muted)">${escapeHtml(l.heat || '')}</td>
            <td style="color:${trendColor};font-weight:600;font-size:13px;white-space:nowrap">${escapeHtml(l.trend || '')}</td>
            <td style="font-size:12px;color:var(--text-muted);max-width:160px">${escapeHtml(l.note || '')}</td>
            <td><button class="trend-log-del" data-i="${i}" style="background:none;border:none;color:#dc2626;cursor:pointer;font-size:16px;padding:2px 6px">🗑</button></td>
          </tr>`;
        }).join('');

    const platformBtns = PLATFORMS.map(p =>
      `<a href="${p.hotUrl}" target="_blank" style="display:inline-flex;align-items:center;gap:6px;padding:7px 14px;background:${p.color};color:${p.textColor};border-radius:7px;text-decoration:none;font-size:12px;font-weight:600;white-space:nowrap;border:1px solid ${p.textColor}22">${p.icon} ${p.name} 熱搜</a>`
    ).join('');

    const logTableBody = `
      <div class="table-card" style="margin-bottom:16px">
        <div class="table-card-header" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div><h3>📝 手動記錄</h3><p>把各平台發現的起飛商品記下來</p></div>
          <button id="trend-log-add-btn" style="padding:7px 16px;background:#10b981;color:white;border:0;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer">＋ 新增</button>
        </div>
        <div id="trend-log-form" style="display:none;padding:14px 16px;background:#f0fdf4;border-bottom:1px solid var(--border)">
          <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">
            <div style="min-width:110px"><div style="font-size:11px;color:var(--text-muted);margin-bottom:3px">平台</div>
              <select id="tl-platform" style="padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
                <option value="shopee">🛍 蝦皮</option><option value="tiktok">📱 TikTok</option>
                <option value="1688">🏭 1688</option><option value="taobao">🛒 淘寶</option>
              </select></div>
            <div style="flex:2;min-width:160px"><div style="font-size:11px;color:var(--text-muted);margin-bottom:3px">商品 / 關鍵字 *</div>
              <input id="tl-keyword" type="text" placeholder="例：磁吸行動電源" style="width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit;box-sizing:border-box"></div>
            <div style="flex:1;min-width:130px"><div style="font-size:11px;color:var(--text-muted);margin-bottom:3px">熱度指標</div>
              <input id="tl-heat" type="text" placeholder="例：搜尋+30%" style="width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit;box-sizing:border-box"></div>
            <div style="min-width:120px"><div style="font-size:11px;color:var(--text-muted);margin-bottom:3px">趨勢判斷</div>
              <select id="tl-trend" style="padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit">
                <option>🚀 急速上升</option><option>📈 穩定成長</option><option>👀 觀察中</option>
              </select></div>
            <div style="flex:2;min-width:150px"><div style="font-size:11px;color:var(--text-muted);margin-bottom:3px">備註</div>
              <input id="tl-note" type="text" placeholder="例：競品少、客單高" style="width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit;box-sizing:border-box"></div>
            <button id="tl-save" style="padding:7px 14px;background:#10b981;color:white;border:0;border-radius:6px;font-size:13px;font-weight:600;cursor:pointer">儲存</button>
            <button id="tl-cancel" style="padding:7px 10px;border:1px solid var(--border);background:white;border-radius:6px;font-size:13px;cursor:pointer">取消</button>
          </div>
        </div>
        <div class="table-wrap">
          <table style="width:100%;font-size:13px">
            <thead style="background:var(--surface)">
              <tr>
                <th style="padding:8px 10px;text-align:left;font-size:12px;color:var(--text-muted);width:88px">日期</th>
                <th style="padding:8px 10px;text-align:left;font-size:12px;color:var(--text-muted);width:80px">平台</th>
                <th style="padding:8px 10px;text-align:left;font-size:12px;color:var(--text-muted)">商品 / 關鍵字</th>
                <th style="padding:8px 10px;text-align:left;font-size:12px;color:var(--text-muted);width:140px">熱度指標</th>
                <th style="padding:8px 10px;text-align:left;font-size:12px;color:var(--text-muted);width:110px">趨勢判斷</th>
                <th style="padding:8px 10px;text-align:left;font-size:12px;color:var(--text-muted)">備註</th>
                <th style="padding:8px 10px;width:36px"></th>
              </tr>
            </thead>
            <tbody>${logRows}</tbody>
          </table>
        </div>
      </div>`;

    return risingSection + keywordsSection + `
      <!-- 平台快速入口 + 一鍵搜尋 -->
      <div class="table-card" style="margin-bottom:16px">
        <div class="table-card-header"><h3>🔍 一鍵跨平台搜尋</h3><p>輸入關鍵字同時在四大平台搜尋，或直接點平台熱搜入口</p></div>
        <div style="padding:12px 16px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-bottom:1px solid var(--border)">
          <input id="trend-kw" type="text" placeholder="輸入關鍵字..." style="flex:1;min-width:180px;padding:8px 12px;border:1px solid var(--border);border-radius:7px;font-size:13px;font-family:inherit">
          <button id="trend-search-all" style="padding:8px 18px;background:#6366f1;color:white;border:0;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap">🔍 搜尋</button>
        </div>
        <div id="trend-links" style="padding:10px 16px;display:none;flex-wrap:wrap;gap:8px"></div>
        <div style="padding:12px 16px;display:flex;flex-wrap:wrap;gap:8px">${platformBtns}</div>
      </div>
    ` + logTableBody;
  },

  bindTrendRadar() {
    const PLATFORMS = [
      { id: 'shopee',  name: '蝦皮',   color: '#fca5a5', textColor: '#7f1d1d', icon: '🛍', searchUrl: 'https://shopee.tw/search?keyword=' },
      { id: 'tiktok',  name: 'TikTok', color: '#d1d5db', textColor: '#111827', icon: '📱', searchUrl: 'https://www.tiktok.com/search?q=' },
      { id: '1688',    name: '1688',   color: '#fdba74', textColor: '#7c2d12', icon: '🏭', searchUrl: 'https://s.1688.com/selloffer/offer_search.htm?charset=utf8&keywords=' },
      { id: 'taobao',  name: '淘寶',   color: '#fb923c', textColor: '#431407', icon: '🛒', searchUrl: 'https://s.taobao.com/search?q=' },
    ];

    // 直接呼叫（瀏覽器原生，Shopee 是 SPA 自己就用 JS 呼叫這個 API）
    const _directFetch = async (url) => {
      const r = await fetch(url, {
        signal: AbortSignal.timeout(8000),
        credentials: 'omit',
        headers: { 'accept': 'application/json, text/plain, */*' }
      });
      if (!r.ok) throw new Error(r.status);
      return r;
    };

    // 備援 proxy 輪詢
    const _proxyFetch = async (url) => {
      const e = encodeURIComponent(url);
      const tries = [
        () => fetch('https://corsproxy.io/?url=' + e, { signal: AbortSignal.timeout(8000) }),
        () => fetch('https://api.allorigins.win/raw?url=' + e, { signal: AbortSignal.timeout(8000) }),
      ];
      for (const t of tries) {
        try { const r = await t(); if (r.ok) return r; } catch {}
      }
      throw new Error('all_fail');
    };

    // 蝦皮（透過 Cloudflare Worker 代理，解決 CORS）
    const _fetchShopee = async (kw) => {
      const workerUrl = `https://ec-image-search.jessica-d31.workers.dev/?kw=${encodeURIComponent(kw)}`;
      let data;
      try { data = await (await fetch(workerUrl, { signal: AbortSignal.timeout(10000) })).json(); }
      catch {
        const url = `https://shopee.tw/api/v4/search/search_item?by=sales&keyword=${encodeURIComponent(kw)}&limit=3&newest=0&order=desc&page_type=search&scenario=PAGE_GLOBAL_SEARCH&version=2`;
        try { data = await (await _directFetch(url)).json(); }
        catch { data = await (await _proxyFetch(url)).json(); }
      }
      return (data?.items || []).map(item => {
        const b = item.item_basic || item;
        const itemId = b.itemid || b.item_id;
        const shopId = b.shopid || b.shop_id;
        const image = b.image || '';
        return {
          keyword: kw, name: b.name || '', price: b.price ? Math.round(b.price / 100000) : 0,
          sold: b.historical_sold || b.sold || 0,
          url: `https://shopee.tw/product/${shopId}/${itemId}`,
          image: image ? `https://cf.shopee.tw/file/${image}_tn` : '',
          source: '蝦皮'
        };
      }).filter(r => r.name && r.url.includes('/product/'));
    };

    // PChome 直接抓
    const _fetchPChome = async (kw) => {
      const url = `https://ecshweb.pchome.com.tw/search/v3.3/?q=${encodeURIComponent(kw)}&page=1&sort=rnk/dc`;
      let data;
      try { data = await (await _directFetch(url)).json(); }
      catch { data = await (await _proxyFetch(url)).json(); }
      return (data?.Prods || []).slice(0, 2).map(p => {
        const id = p.Id || '';
        return {
          keyword: kw, name: p.Name || '', price: p.Price || 0,
          sold: p.totalReviewNum || 0,
          url: `https://24h.pchome.com.tw/prod/${id}`,
          image: id ? `https://a.ecimg.tw/items/${id.slice(0,8)}/${id}/000001.jpg` : '',
          source: 'PChome'
        };
      }).filter(r => r.name);
    };

    // 本地備援商品（API 失敗時顯示，只顯示確定符合關鍵字的商品，不亂配）
    const _fetchLocalProducts = async () => {
      try {
        const d = await fetch('data/products.json?_=' + Date.now()).then(r => r.json());
        return d.items || [];
      } catch { return []; }
    };

    const _renderProducts = (results, listEl, isLive) => {
      if (!listEl) return;
      const seen = new Set();
      const deduped = results.filter(r => { if (seen.has(r.keyword)) return false; seen.add(r.keyword); return true; }).slice(0, 10);
      deduped.sort((a, b) => (b.sold || 0) - (a.sold || 0));
      const medals = ['🥇','🥈','🥉','4.','5.','6.','7.','8.','9.','10.'];
      const renderCard = (r, i) => {
        const soldStr = (r.sold||0) >= 10000 ? ((r.sold)/10000).toFixed(1)+'萬筆' : (r.sold||0) > 0 ? (r.sold)+'筆' : '';
        return `<a href="${r.url}" target="_blank"
          style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;text-decoration:none;color:inherit;transition:box-shadow .15s"
          onmouseover="this.style.boxShadow='0 4px 16px rgba(0,0,0,.1)'" onmouseout="this.style.boxShadow=''">
          <div style="font-size:18px;width:28px;text-align:center;flex-shrink:0;font-weight:700;color:#6b7280">${medals[i]||''}</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:11px;color:#7c3aed;font-weight:600;margin-bottom:2px">${escapeHtml(r.keyword)}</div>
            <div style="font-size:13px;font-weight:600;line-height:1.4;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(r.name)}</div>
            ${r.reason ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px">${escapeHtml(r.reason)}</div>` : ''}
          </div>
          <div style="text-align:right;flex-shrink:0">
            <div style="font-size:14px;font-weight:700;color:#7c3aed">NT$${(r.price||0).toLocaleString()}</div>
            ${soldStr ? `<div style="font-size:11px;color:var(--text-muted)">${soldStr}</div>` : ''}
          </div>
        </a>`;
      };
      const left = deduped.slice(0, 5);
      const right = deduped.slice(5, 10);
      listEl.style.display = '';
      listEl.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:start">
          <div style="display:flex;flex-direction:column;gap:8px">${left.map((r,i) => renderCard(r,i)).join('')}</div>
          <div style="display:flex;flex-direction:column;gap:8px">${right.map((r,i) => renderCard(r,i+5)).join('')}</div>
        </div>
        <div style="margin-top:8px;font-size:11px;color:var(--text-muted)">🤖 Claude AI 每天早上 9 點根據節慶與季節自動推薦 · 點商品可在蝦皮搜尋</div>`;
    };

    const loadRisingProducts = async (keywords) => {
      const loadingEl = document.getElementById('tr-rising-loading');
      const statusEl = document.getElementById('tr-rising-status');
      const listEl = document.getElementById('tr-rising-list');
      const errorEl = document.getElementById('tr-rising-error');
      if (loadingEl) loadingEl.style.display = 'flex';
      if (listEl) listEl.style.display = 'none';
      if (errorEl) errorEl.style.display = 'none';

      // 先顯示備援商品，讓畫面立刻有東西
      const localProds = await _fetchLocalProducts();
      if (localProds.length) {
        if (loadingEl) loadingEl.style.display = 'none';
        _renderProducts(localProds, listEl, false);
      }

      // 背景嘗試即時 API
      const top = keywords.slice(0, 6);
      const results = [];
      for (let i = 0; i < top.length; i++) {
        const kw = top[i];
        if (statusEl) statusEl.textContent = `即時更新 (${i+1}/${top.length})：${kw}`;
        try { const p = await _fetchShopee(kw); if (p.length) { results.push(...p); continue; } } catch {}
        try { const p = await _fetchPChome(kw); if (p.length) { results.push(...p); continue; } } catch {}
      }

      if (loadingEl) loadingEl.style.display = 'none';
      if (results.length > 0) {
        // 即時資料成功，取代備援
        _renderProducts(results, listEl, true);
      }
      // 否則保留已顯示的備援商品

      if (!listEl || (localProds.length === 0 && results.length === 0)) {
        if (listEl) {
          listEl.style.display = '';
          listEl.innerHTML = `<div style="padding:16px;color:var(--text-muted);font-size:13px;text-align:center"><div style="font-size:24px;margin-bottom:8px">⚠️</div>無法載入商品</div>`;
        }
        return;
      }

      // 渲染已由 _renderProducts 處理完畢
    };

    // 一鍵跨平台搜尋 — 顯示連結讓使用者點擊（繞過瀏覽器彈出封鎖）
    document.getElementById('trend-search-all')?.addEventListener('click', () => {
      const kw = (document.getElementById('trend-kw')?.value || '').trim();
      if (!kw) { showToast('請輸入關鍵字', 'error'); return; }
      const linksEl = document.getElementById('trend-links');
      if (!linksEl) return;
      linksEl.style.display = 'flex';
      linksEl.innerHTML = PLATFORMS.map(p =>
        `<a href="${p.searchUrl + encodeURIComponent(kw)}" target="_blank" rel="noopener"
          style="padding:7px 14px;background:${p.color};color:${p.textColor};border:1px solid ${p.textColor}22;border-radius:7px;font-size:13px;font-weight:600;text-decoration:none">
          ${p.icon} ${p.name} ↗</a>`
      ).join('');
    });
    document.getElementById('trend-kw')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') document.getElementById('trend-search-all')?.click();
    });

    // Google Trends 載入
    const loadGT = () => {
      const loading = document.getElementById('tr-gt-loading');
      const list = document.getElementById('tr-gt-list');
      const error = document.getElementById('tr-gt-error');
      if (loading) loading.style.display = 'flex';
      if (list) list.style.display = 'none';
      if (error) error.style.display = 'none';

      fetch('data/trends.json?_=' + Date.now(), { signal: AbortSignal.timeout(8000) })
        .then(r => r.json())
        .then(data => {
          const rawItems = data.items || [];
          if (!rawItems.length) throw new Error();
          const items = rawItems.map(it => ({
            querySelector: (sel) => {
              if (sel === 'title') return { textContent: it.title };
              if (sel === 'approx_traffic') return it.traffic ? { textContent: it.traffic } : null;
              return null;
            }
          }));
          if (loading) loading.style.display = 'none';
          if (!list) return;
          list.style.display = '';
          list.innerHTML = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
            items.map((item, i) => {
              const title = item.querySelector('title')?.textContent || '';
              const traffic = item.querySelector('approx_traffic')?.textContent || '';
              const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i+1}.`;
              const bg = i < 3 ? '#f0f6ff' : (i % 2 === 0 ? '#fafafa' : 'white');
              const rankColor = i < 3 ? '#4285f4' : i < 10 ? '#555' : '#999';
              const platformLinks = PLATFORMS.map(p =>
                `<a href="${p.searchUrl}${encodeURIComponent(title)}" target="_blank" style="padding:2px 7px;background:${p.color};color:white;border-radius:4px;font-size:10px;text-decoration:none;font-weight:600;text-align:center">${p.icon}${p.name}</a>`
              ).join('');
              return `<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:9px;background:${bg}">
                <span style="font-weight:800;color:${rankColor};min-width:28px;text-align:center;font-size:13px">${medal}</span>
                <div style="flex:1;min-width:0">
                  <div class="trend-kw-title" style="font-size:13px;font-weight:${i<3?'700':'500'};color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(title)}</div>
                  ${traffic ? `<div style="font-size:11px;color:#4285f4;margin-top:1px">${escapeHtml(traffic)} 搜尋</div>` : ''}
                </div>
                <div style="display:flex;flex-direction:column;gap:3px;flex-shrink:0">${platformLinks}</div>
              </div>`;
            }).join('') + '</div>' +
            '<div style="margin-top:10px;font-size:11px;color:var(--text-muted);display:flex;justify-content:space-between;align-items:center">' +
            '<span>來源：Google Trends 台灣 · 每日更新</span>' +
            '<a href="https://trends.google.com.tw/trending?geo=TW" target="_blank" style="color:#4285f4;text-decoration:none;font-weight:600">查看完整榜單 ↗</a></div>';
          // 載入完後自動分析起飛商品
          const keywords = items.map(item => item.querySelector('title')?.textContent || '').filter(Boolean);
          loadRisingProducts(keywords);
        })
        .catch(() => {
          if (loading) loading.style.display = 'none';
          if (error) {
            error.style.display = '';
            error.innerHTML = `<div style="text-align:center;padding:16px;color:var(--text-muted)">
              <div style="font-size:22px;margin-bottom:6px">😔</div>
              <div style="font-size:13px;margin-bottom:10px">無法自動載入（CORS / 網路限制）</div>
              <a href="https://trends.google.com.tw/trending?geo=TW" target="_blank" style="padding:6px 14px;background:#4285f4;color:white;border-radius:6px;font-size:13px;text-decoration:none">開啟 Google Trends ↗</a>
            </div>`;
          }
          // Trends 失敗時用備用關鍵字兜底
          loadRisingProducts(['防曬', '涼感', '露營', '寵物', '美妝']);
        });
    };
    document.getElementById('tr-gt-refresh')?.addEventListener('click', loadGT);
    document.getElementById('tr-rising-refresh')?.addEventListener('click', () => {
      const kws = Array.from(document.querySelectorAll('#tr-gt-list .trend-kw-title')).map(el => el.textContent).filter(Boolean);
      loadRisingProducts(kws.length ? kws : ['防曬', '涼感', '露營', '寵物', '美妝']);
    });
    loadGT();

    // TikTok Creative Center 熱門 Hashtag
    const loadTT = () => {
      const loading = document.getElementById('tr-tt-loading');
      const list = document.getElementById('tr-tt-list');
      const error = document.getElementById('tr-tt-error');
      if (loading) loading.style.display = 'flex';
      if (list) list.style.display = 'none';
      if (error) error.style.display = 'none';

      const ttUrl = 'https://ads.tiktok.com/business/creativecenter/api/v1/trending/hashtags/list?period=7&page=1&limit=20&country_code=TW&language=zh-Hant';
      fetch(ttUrl)
        .then(r => r.json())
        .then(data => {
          const tags = (data?.data?.list) || [];
          if (!tags.length) throw new Error('no data');
          if (loading) loading.style.display = 'none';
          if (!list) return;
          list.style.display = '';
          const tagChips = tags.map((t, i) => {
            const name = t.hashtag_name || t.name || '';
            const views = t.video_views || t.view_count || 0;
            const viewStr = views >= 1e8 ? (views/1e8).toFixed(1)+'億' : views >= 1e4 ? Math.round(views/1e4)+'萬' : (views || '');
            const bg = i < 3 ? '#010101' : '#f3f4f6';
            const fg = i < 3 ? 'white' : 'var(--text)';
            return `<a href="https://www.tiktok.com/search?q=${encodeURIComponent('#'+name)}" target="_blank"
              style="display:inline-flex;align-items:center;gap:5px;padding:6px 12px;background:${bg};color:${fg};border-radius:999px;text-decoration:none;font-size:13px;font-weight:600">
              #${escapeHtml(name)}${viewStr ? `<span style="font-size:10px;opacity:.75">${viewStr}</span>` : ''}
            </a>`;
          }).join('');
          list.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:8px">${tagChips}</div>
            <div style="margin-top:10px;font-size:11px;color:var(--text-muted)">來源：TikTok Creative Center · 近 7 天 TW 熱門標籤</div>`;
        })
        .catch(() => {
          if (loading) loading.style.display = 'none';
          if (error) {
            error.style.display = '';
            error.innerHTML = `<div style="text-align:center;padding:16px;color:var(--text-muted)">
              <div style="font-size:13px;margin-bottom:10px">TikTok API 受限，請直接開啟 Creative Center 查看</div>
              <a href="https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/zh" target="_blank" style="padding:6px 14px;background:#010101;color:white;border-radius:6px;font-size:13px;text-decoration:none">開啟 TikTok Creative Center ↗</a>
            </div>`;
          }
        });
    };
    loadTT();

    // 起飛商品記錄表單
    const form = document.getElementById('trend-log-form');
    document.getElementById('trend-log-add-btn')?.addEventListener('click', () => {
      if (!form) return;
      form.style.display = form.style.display === 'none' ? '' : 'none';
    });
    document.getElementById('tl-cancel')?.addEventListener('click', () => {
      if (form) form.style.display = 'none';
    });
    document.getElementById('tl-save')?.addEventListener('click', () => {
      const kw = (document.getElementById('tl-keyword')?.value || '').trim();
      if (!kw) { showToast('請填寫商品 / 關鍵字', 'error'); return; }
      const platform = document.getElementById('tl-platform')?.value || 'shopee';
      const pInfo = PLATFORMS.find(p => p.id === platform);
      const list = JSON.parse(localStorage.getItem('ec_d3_trend_logs') || '[]');
      list.unshift({
        date: new Date().toISOString().slice(0, 10),
        platform,
        platformName: pInfo?.name || platform,
        keyword: kw,
        heat: (document.getElementById('tl-heat')?.value || '').trim(),
        trend: document.getElementById('tl-trend')?.value || '',
        note: (document.getElementById('tl-note')?.value || '').trim(),
      });
      localStorage.setItem('ec_d3_trend_logs', JSON.stringify(list));
      showToast('已記錄！', 'success');
      this.render();
    });
    document.querySelectorAll('.trend-log-del').forEach(btn => {
      btn.addEventListener('click', () => {
        const list = JSON.parse(localStorage.getItem('ec_d3_trend_logs') || '[]');
        list.splice(+btn.dataset.i, 1);
        localStorage.setItem('ec_d3_trend_logs', JSON.stringify(list));
        showToast('已刪除', 'success');
        this.render();
      });
    });
  },

  renderAiSelectTab(deptId, color, dept) {
    const records = Store.get('ec.aiSelect', []);
    const badge = (rec) => {
      if (rec.score >= 70) return `<span style="background:#d1fae5;color:#065f46;font-size:12px;padding:2px 10px;border-radius:999px;font-weight:500">推薦進貨</span>`;
      if (rec.score >= 40) return `<span style="background:#fef3c7;color:#92400e;font-size:12px;padding:2px 10px;border-radius:999px;font-weight:500">觀察</span>`;
      return `<span style="background:#fee2e2;color:#991b1b;font-size:12px;padding:2px 10px;border-radius:999px;font-weight:500">不建議</span>`;
    };
    const scoreColor = (s) => s >= 70 ? '#059669' : s >= 40 ? '#d97706' : '#dc2626';
    const total = records.length;
    const rec70 = records.filter(r => r.score >= 70).length;
    const rec40 = records.filter(r => r.score >= 40 && r.score < 70).length;
    const recNo = records.filter(r => r.score < 40).length;

    const statsHtml = `
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px">
        <div style="background:var(--bg-card,#f9fafb);border-radius:10px;padding:14px 16px">
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">本週 AI 分析</div>
          <div style="font-size:22px;font-weight:600">${total}</div>
          <div style="font-size:11px;color:var(--text-muted)">件商品</div>
        </div>
        <div style="background:var(--bg-card,#f9fafb);border-radius:10px;padding:14px 16px">
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">推薦進貨</div>
          <div style="font-size:22px;font-weight:600;color:#059669">${rec70}</div>
          <div style="font-size:11px;color:var(--text-muted)">評分 ≥ 70</div>
        </div>
        <div style="background:var(--bg-card,#f9fafb);border-radius:10px;padding:14px 16px">
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">觀察中</div>
          <div style="font-size:22px;font-weight:600;color:#d97706">${rec40}</div>
          <div style="font-size:11px;color:var(--text-muted)">評分 40–69</div>
        </div>
        <div style="background:var(--bg-card,#f9fafb);border-radius:10px;padding:14px 16px">
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">不建議</div>
          <div style="font-size:22px;font-weight:600;color:#dc2626">${recNo}</div>
          <div style="font-size:11px;color:var(--text-muted)">評分 &lt; 40</div>
        </div>
      </div>`;

    const formHtml = `
      <div class="table-card" style="margin-bottom:16px">
        <div class="table-card-header"><h3>新增商品分析</h3></div>
        <div style="padding:16px;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">
          <div style="flex:2;min-width:180px">
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">商品名稱</div>
            <input id="ai-product-name" type="text" placeholder="例：寵物自動飲水機" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:14px;font-family:inherit;box-sizing:border-box">
          </div>
          <div style="flex:1;min-width:100px">
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">1688 成本 (NT$)</div>
            <input id="ai-cost" type="number" placeholder="例：120" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:14px;font-family:inherit;box-sizing:border-box">
          </div>
          <div style="flex:1;min-width:100px">
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">預計售價 (NT$)</div>
            <input id="ai-price" type="number" placeholder="例：399" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:14px;font-family:inherit;box-sizing:border-box">
          </div>
          <div style="flex:1;min-width:100px">
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">對手月銷量</div>
            <input id="ai-heat" type="number" placeholder="例：500" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:14px;font-family:inherit;box-sizing:border-box">
          </div>
          <div style="flex:1;min-width:100px">
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px">法規風險</div>
            <select id="ai-risk" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:14px;font-family:inherit;box-sizing:border-box">
              <option value="低">低</option>
              <option value="中">中（需檢驗）</option>
              <option value="高">高（侵權風險）</option>
            </select>
          </div>
          <button id="ai-analyze-btn" style="padding:8px 20px;background:#10b981;color:white;border:none;border-radius:6px;font-size:14px;cursor:pointer;font-family:inherit;white-space:nowrap">🤖 AI 分析</button>
        </div>
      </div>`;

    const listHtml = records.length === 0
      ? `<div class="empty" style="padding:40px;text-align:center"><div style="font-size:40px;margin-bottom:10px">🔍</div><p>尚無分析紀錄，請在上方新增商品</p></div>`
      : `<div class="table-card">
          <div class="table-card-header"><h3>AI 選品評分紀錄</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>商品名稱</th><th>AI 評分</th><th>預估毛利率</th><th>建議</th><th>風險提醒</th><th>建議售價</th><th>建議叫貨量</th><th>操作</th></tr></thead>
              <tbody>
                ${records.map((r, i) => `
                  <tr>
                    <td style="font-weight:500">${escapeHtml(r.name)}</td>
                    <td style="font-weight:700;color:${scoreColor(r.score)}">${r.score}</td>
                    <td>${r.margin}%</td>
                    <td>${badge(r)}</td>
                    <td style="font-size:13px;color:${r.riskLevel==='高'?'#dc2626':r.riskLevel==='中'?'#d97706':'var(--text-muted)'}">${escapeHtml(r.riskNote)}</td>
                    <td>NT$${r.suggestPrice}</td>
                    <td>${r.suggestQty} 件</td>
                    <td><button class="ai-del-btn" data-idx="${i}" style="background:none;border:none;color:var(--text-muted);cursor:pointer;font-size:18px;padding:2px 6px">🗑</button></td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>`;

    return statsHtml + formHtml + listHtml;
  },

  bindAiSelect(deptId) {
    const analyzeBtn = document.getElementById('ai-analyze-btn');
    if (!analyzeBtn) return;
    analyzeBtn.addEventListener('click', () => {
      const name = document.getElementById('ai-product-name').value.trim();
      const cost = parseFloat(document.getElementById('ai-cost').value);
      const price = parseFloat(document.getElementById('ai-price').value);
      const heat = document.getElementById('ai-heat').value;
      const risk = document.getElementById('ai-risk').value;
      if (!name) { showToast('請輸入商品名稱', 'error'); return; }
      if (!cost || !price || price <= cost) { showToast('請確認成本與售價（售價需高於成本）', 'error'); return; }

      const margin = Math.round((price - cost) / price * 100);
      const competitorSold = parseInt(heat) || 0;
      // 對手月銷量評分：>1000筆=滿分，市場夠大；100-1000中等；<100偏冷
      const heatScore = competitorSold >= 1000 ? 30 : competitorSold >= 500 ? 25 : competitorSold >= 200 ? 20 : competitorSold >= 100 ? 15 : competitorSold > 0 ? 8 : 10;
      const riskPenalty = risk === '高' ? 30 : risk === '中' ? 10 : 0;
      const marginScore = Math.min(margin, 50);
      const score = Math.max(0, Math.min(100, heatScore + marginScore + 20 - riskPenalty));
      const riskNote = risk === '高' ? '侵權/法規風險高' : risk === '中' ? '需附檢驗報告' : '低風險';
      const suggestPrice = Math.round(price * 0.95);
      const suggestQty = score >= 70 ? 200 : score >= 40 ? 100 : 50;

      const records = Store.get('ec.aiSelect', []);
      records.unshift({ name, cost, price, margin, heat: competitorSold > 0 ? competitorSold + '筆/月' : '未填', riskLevel: risk, riskNote, score, suggestPrice, suggestQty, createdAt: Date.now() });
      Store.set('ec.aiSelect', records);
      showToast('AI 分析完成！', 'success');
      this.render();
    });

    document.querySelectorAll('.ai-del-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.idx);
        const records = Store.get('ec.aiSelect', []);
        records.splice(idx, 1);
        Store.set('ec.aiSelect', records);
        showToast('已刪除', 'success');
        this.render();
      });
    });
  },


  /* ============================================================
   *  各辦公室頁面（行銷 / 採購 / 商開 / 設計）
   * ============================================================ */

  /* ============================================================
   *  帳號管理（管理員）
   * ============================================================ */



  /* ============================================================
   *  通用 Modal
   * ============================================================ */


};

window.App = App;

let __appBooted = false;
function __bootApp() {
  if (__appBooted) return; __appBooted = true;
  window.__appBootAtMs = Date.now();
  try {
    App.init();
    document.addEventListener('DOMContentLoaded', function() {
      var box = document.getElementById('js-status');
      if (box && !box.textContent) {
        box.style.color = 'var(--success)';
        box.textContent = '✓ 系統就緒';
      }
    });
    setTimeout(function() {
      var box = document.getElementById('js-status');
      if (box && !box.textContent) {
        box.style.color = '#10b981';
        box.textContent = '✓ 系統就緒';
      }
    }, 50);
  } catch (err) {
    alert('App 初始化失敗：' + err.message + '\n\n' + err.stack);
    var box = document.getElementById('js-status');
    if (box) box.textContent = '⚠ 初始化失敗：' + err.message;
  }
}

// 本機獨有、不可同步的鍵（session 不上雲，避免一個人登入別人也跟著登入）
const __LOCAL_ONLY_KEYS = new Set([Store.KEYS.session]);
// 本機獨有前綴（訂價資料體積大，不上 Firestore）
const __LOCAL_ONLY_PREFIXES = ['ec.d2.pricing.'];

/* ═══════════ 唯讀角色「檢視」(role==='view') ═══════════
 * 只能看、不能改。前端防呆（Firestore 規則目前仍全開，非防駭）。
 * 三道防線：① Store 包裝層閘門（本檔）② __cloud* 集中防護（__installReadonlyCloudGuard）
 *          ③ UI 停用（body.ro-readonly + 點擊攔截）。真正防線是 ①②，UI 只求體驗。 */
function __isReadOnly() {
  try { return !!(App && App.currentUser && App.currentUser.role === 'view'); }
  catch { return false; }
}
// view 專用 local-only 前綴：KPI月結/新品毛利的「切季別·子分頁·排序」等純畫面狀態，
//   目前走 Store.set 會上雲。這輪【不動】__LOCAL_ONLY_PREFIXES（offices.js 區同事在改，
//   正式把這兩個前綴加進去另列待辦、動前知會 Keani）。改成「唯讀角色寫這些前綴時就地轉本機」，
//   讓 view 仍能切季別/排序但不上雲——而不是擋下（擋下連排序都不能動）。
const __RO_VIEW_LOCAL = ['ec.d2.kpi.', 'ec.d2.margin.'];
function __isReadonlyViewState(key) {
  return typeof key === 'string' && __RO_VIEW_LOCAL.some(p => key.startsWith(p));
}
// 唯讀角色被擋時的提示（節流，避免連點洗版）
let __roToastAt = 0;
function __roDenied() {
  const now = Date.now();
  if (now - __roToastAt < 1500) return;
  __roToastAt = now;
  try { if (typeof showToast === 'function') showToast('🔒 檢視帳號為唯讀，無法修改資料', 'error'); } catch {}
}

function __isLocalOnly(key) {
  if (__LOCAL_ONLY_KEYS.has(key)) return true;
  if (__LOCAL_ONLY_PREFIXES.some(p => key.startsWith(p))) return true;
  // 唯讀角色：把 kpi/margin 的畫面狀態視為本機（get/set/remove 一致 → 可切換但不上雲）
  if (__isReadonlyViewState(key) && __isReadOnly()) return true;
  return false;
}
App.isReadOnly = __isReadOnly;

// 唯讀角色雲端寫入防護（防線②）：view 角色時，所有 __cloud* 物件的寫入方法一律 no-op。
//   涵蓋三類【繞過 Store 包裝層】的直呼寫入：
//     ① profit.js 直呼 __cloudMomo/__cloudProfit/__cloudS1103/… 的同步與即時寫
//     ② marketing.js 洞察清除 __cloudStore.removeFields/removeField
//     ③ daily.js 老闆任務附圖 __cloudTaskImage
//   沿用 TEST_NOWRITE 的就地換方法手法，但只在 role==='view' 時生效（一般使用者零影響）。
//   讀取方法（getDoc/subscribe/…）與 forKey 不包（forKey 的回傳寫入只在已被 Store 閘門擋掉的路徑內觸發）。
function __installReadonlyCloudGuard() {
  if (window.__roCloudGuardOn) return;
  const READ_OK = new Set(['getDoc', 'subscribe', 'getDocForShop', 'subscribeShop', 'forKey']);
  const names = Object.keys(window).filter(k =>
    k.indexOf('__cloud') === 0 && window[k] && typeof window[k] === 'object');
  names.forEach(n => {
    const o = window[n];
    Object.keys(o).forEach(k => {
      const fn = o[k];
      if (typeof fn !== 'function' || READ_OK.has(k)) return;
      o[k] = function () {
        if (__isReadOnly()) { __roDenied(); return Promise.resolve(); }
        return fn.apply(o, arguments);
      };
    });
  });
  window.__roCloudGuardOn = true;
}

function __localGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function __localSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch (e) { __notifyStoreMemFallback('localset', '__localSet 寫入失敗（本機專屬 key，無雲端備份）', key, e); }
}
function __localRemove(key) {
  try { localStorage.removeItem(key); } catch {}
}

/* ---------- 工作日誌 pending 名單：由 app.js 搶先建立，好在這裡包上「最後一次 add 的時間戳」 ----------
 * 用途：下面 cs.subscribe 裡的 ec.dailyProgress 保護要判斷「pending 是不是還新鮮」，需要一個時間戳。
 *
 * 為什麼時間戳記在這裡、而不是記在 add 的呼叫端：
 *   實際 add 的地方有三處 —— js/pages/daily.js（手打待辦）、js/pages/marketing.js（洞察/淨利
 *   自動摘要）、js/profit.js（MOMO 自動摘要）。這一輪刻意不動那三個檔案（js/profit.js 與
 *   js/firebase.js 同事正在改），所以改成「app.js 先把 Set 建好、把 add/delete/clear 包起來」，
 *   讓那三處的 `window.__dpPendingNames = window.__dpPendingNames || new Set()` 直接拿到這一顆。
 *   main.js 的 import 順序是 app → pages/* → profit → firebase，app.js 模組頂層必定最先執行，
 *   而那三處都是在 render / 使用者操作時才跑到，所以一定拿得到包好的這顆。→ 零改動達成時間戳。
 *
 * ⚠ 若日後有人把那三處的 `|| new Set()` 改成無條件 `new Set()`，這層包裝會被整個丟掉，
 *   __dpPendingAt 永遠停在 0 → 下面的 guard 直接失效（fail-open：不會壞事，但止血歸零、
 *   而且沒有任何錯誤訊息）。要動那三處的建立方式時，請回頭看這裡。
 */
window.__dpPendingNames = window.__dpPendingNames || new Set();
window.__dpPendingAt = window.__dpPendingAt || 0;   // 最後一次 add 的毫秒時間戳；0 = 目前沒有 pending
if (!window.__dpPendingNames.__stampWrapped) {
  const __dpOrigAdd = window.__dpPendingNames.add.bind(window.__dpPendingNames);
  const __dpOrigDel = window.__dpPendingNames.delete.bind(window.__dpPendingNames);
  const __dpOrigClr = window.__dpPendingNames.clear.bind(window.__dpPendingNames);
  window.__dpPendingNames.add = (v) => { const r = __dpOrigAdd(v); window.__dpPendingAt = Date.now(); return r; };
  // delete / clear 清空後把時間戳歸零，避免「已經推完雲端」卻還被當成新鮮 pending
  window.__dpPendingNames.delete = (v) => { const r = __dpOrigDel(v); if (window.__dpPendingNames.size === 0) window.__dpPendingAt = 0; return r; };
  window.__dpPendingNames.clear = () => { const r = __dpOrigClr(); window.__dpPendingAt = 0; return r; };
  window.__dpPendingNames.__stampWrapped = true;
}

// 雲端寫入失敗時的通用通報：呼叫 App.showAlertModal (pages/modal.js 提供)，
// 退而求其次走 console.error + showToast。會幫使用者翻譯 1 MiB 超限這類常見錯。
function __notifyCloudFail(key, err, action) {
  action = action || '寫入';
  const raw = (err && (err.message || err.code || err.toString())) || '未知錯誤';
  const detail = `key: ${key}\n${raw}`;
  console.error('[cloud ' + action + ' failed]', key, err);
  // 翻譯常見錯誤
  let friendly = raw;
  if (/exceeds the maximum allowed size|1,048,576|1048576/.test(raw)) {
    friendly = '雲端文件已達 1 MiB 上限，這筆 ' + action + ' 被拒絕。\n資料還在本機，重整前請先匯出 / 截圖備份。\n請聯絡管理員把舊月份資料封存。';
  } else if (/too many index entries/i.test(raw)) {
    friendly = '雲端文件的索引數已達上限（每份文件 40,000 筆），這筆 ' + action + ' 被拒絕。\n跟 1 MiB 大小是不同的限制：資料不一定很大，但欄位太多。\n資料還在本機，重整前請先匯出 / 截圖備份，並聯絡管理員把舊資料搬出這份文件。';
  } else if (/permission|PERMISSION_DENIED/i.test(raw)) {
    friendly = '雲端拒絕：沒有寫入權限。請聯絡管理員。';
  } else if (/quota|RESOURCE_EXHAUSTED/i.test(raw)) {
    friendly = '雲端額度已用完。請聯絡管理員。';
  } else if (/network|fetch|offline|ECONNRESET/i.test(raw)) {
    friendly = '雲端連線失敗（網路 / 離線）。資料只存在本機，請恢復連線後再試。';
  }
  if (window.App && typeof window.App.showAlertModal === 'function') {
    window.App.showAlertModal({
      title: '雲端' + action + '失敗',
      message: friendly,
      detail: detail,
      kind: 'error',
      dedupeKey: 'cloud-' + action + '-' + key,
    });
  } else if (typeof window.showToast === 'function') {
    window.showToast('❌ 雲端' + action + '失敗：' + (friendly.split('\n')[0] || raw), 'error');
  }
}

// ══════ E-0b：Store 記憶體降級 / 本機專屬寫入失敗的通報 ══════
//  背景：Store.get/set/remove 的 catch 會把 _useMem 翻成 true（記憶體模式）——翻轉後讀不到的
//    key 一律回 fallback（畫面部分變空、不是被刪），寫入只進 _mem（重整即失）。
//    雲端模式（__setupCloud 成功）下 _useMem=true 是刻意常態、包裝後的 Store.set 不碰
//    localStorage，所以翻轉實際只發生在「雲端未接上（離線/連線失敗的 fallback 模式）」或
//    「本機值損毀被 get 讀到」。翻回 false 的路徑不存在，恢復 = 清空間 + 重新整理（IIFE 重探）。
//  __localSet 是另一條（不翻旗標）：session 與 ec.d2.pricing.* 的活持久層只有 localStorage
//    （app/main 裡的 pricing 欄位是排除清單加入前的舊拷貝殘留，經查無任何現行路徑更新它，
//    不能當備份 —— 2026-09-05 逐條驗證：包裝 set/remove 早退、pushKeyToCloud 呼叫點零 pricing、
//    首次遷移只迭代 Store.KEYS）。寫失敗原本 catch{} 全靜默 → 一併通報。
//  ⚠ 本函式在別人的 catch 裡跑，全身 try/catch【絕不再拋】。
//  ⚠ 各 kind 一 session 一次；modal 不可用時不立旗標（比照 profit.js _notifyNotesSaveFail 慣例）。
//    每次失敗都更新 window.__storeMemFallbackInfo（Console 診斷用）。
let __memFallbackNotified = false;     // kind='flip'（含開站探針）共用
let __localSetFailNotified = false;    // kind='localset' 獨立（兩者幾乎互斥：localset 只在雲端模式走到）
function __notifyStoreMemFallback(kind, reason, key, err) {
  try {
    const msg = (err && (err.name || err.message)) ? (((err.name || '') + ' ' + (err.message || '')).trim()) : String(err || reason);
    console.error('[Store 降級] ' + reason + '｜key:', key, err);
    const prev = window.__storeMemFallbackInfo;
    window.__storeMemFallbackInfo = { kind: kind, reason: reason, key: key, msg: msg, ts: Date.now(), n: (prev && prev.n ? prev.n : 0) + 1 };
    const canModal = window.App && typeof window.App.showAlertModal === 'function';
    if (kind === 'localset') {
      if (__localSetFailNotified) return;
      const isPricing = typeof key === 'string' && key.startsWith('ec.d2.pricing.');
      const isSession = key === Store.KEYS.session;
      const what = isPricing ? '訂價資料' : (isSession ? '登入狀態' : '本機專屬資料');
      const body = '一筆只存在本機的資料沒有存進去（多半是這台電腦的儲存空間滿了）：' + what + '。\n'
        + (isSession ? '影響：重新整理後需要重新登入。\n' : '')
        + (isPricing ? '影響：這次修改【不會保留】。訂價資料不會自動上雲（雲端僅有較舊的殘留拷貝，不能當備份）→ 請先匯出或截圖，清出空間後再改一次。\n' : '')
        + '清出儲存空間後重新整理即可恢復。此提醒這次開頁只出現一次，之後只記在 F12 Console。';
      if (canModal) { __localSetFailNotified = true; window.App.showAlertModal({ title: '有本機資料沒有存進去', message: body, detail: 'key: ' + key + '\n' + msg, kind: 'error', dedupeKey: 'store-localset-fail' }); }
      else if (typeof window.showToast === 'function') window.showToast('⚠ 本機資料寫入失敗（空間可能滿了）：' + what, 'error', 8000);
      return;
    }
    // kind='flip'：Store 已切換記憶體模式（含開站探針偵測到 localStorage 不可用）
    if (__memFallbackNotified) return;
    const body = '這台電腦的瀏覽器儲存空間無法使用（多半是空間滿了；也可能是無痕視窗或隱私設定）。\n'
      + '系統已改用「暫存模式」：\n'
      + '・畫面上部分資料可能顯示成空白 —— 那是「讀不到」，不是被刪掉。\n'
      + '・你現在輸入的內容只存在這個分頁 → 請【不要關閉分頁】。\n'
      + '・若雲端有連上：帳號／營收／工作日誌等主要資料仍會同步上雲，但【登入狀態與訂價資料不會】'
      + '（訂價不會自動上雲，雲端僅有較舊的殘留拷貝）。\n'
      + '・若雲端也沒接上（離線／連線失敗）：這段期間輸入的內容【不會被保存在任何地方】。\n'
      + '建議：先把重要內容複製或匯出 → 清出空間 → 重新整理即可恢復正常模式。\n'
      + '若你正在無痕視窗：這是預期行為，關閉視窗後本機資料本來就不保留。';
    if (canModal) { __memFallbackNotified = true; window.App.showAlertModal({ title: '本機儲存已停用（暫存模式）', message: body, detail: reason + '\nkey: ' + key + '\n' + msg, kind: 'error', dedupeKey: 'store-mem-fallback' }); }
    else if (typeof window.showToast === 'function') window.showToast('⚠ 本機儲存已停用（暫存模式）：輸入內容重整後會消失，請勿關閉分頁', 'error', 12000);
  } catch {}
}

// 需求3 塊3-D：洞察表資料（ec.insight_* key）只認 app/insight_{shop}。app/main / app/insight 若有殘留（例：舊版分頁
//   按洞察表上傳卡 ✕ 會用 __cloudStore.setField 把 weeks 寫進 app/main），讀取時一律忽略，不再靠開站清理刪雲端。
//   前綴含底線：ec.insightMigrated 這類沒有底線的 key 不受影響。回傳淺拷貝，不改動輸入；null / undefined 回 {}。
function _dropInsightKeys(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const k of Object.keys(obj)) {
    if (!k.startsWith('ec.insight_')) out[k] = obj[k];
  }
  return out;
}

// ══════ 開站加速第一包（2026-11-26）：洞察表背景載入的狀態（唯讀觀測點，都不以 __cloud 開頭） ══════
//   __insightShopState：null＝雲端還沒接上 / 這個分頁沒用雲端（5 秒 fallback、__setupCloud 失敗）→ 洞察表一律照舊。
//     雲端接上後＝{ 通路: 'loading'|'ready'|'failed' }；只會 loading→ready、loading→failed、failed→ready，不會退回。
//   ready：getDocForShop 成功（文件不存在也算，伺服器確認沒有），或 subscribeShop 給了含 `ec.insight_{通路}_` key 的資料。
//   failed：getDocForShop 丟錯而且那家還不是 ready。
//   事件：insightShopReady（每家第一次 ready 發一次，detail {shop, source}）、insightShopFailed（detail {shop, error}）。
//   __insightCloudReady：4 家都 ready 才是 true（原本是「__setupCloud 合併完」；有一家讀取失敗也照樣 true）。
window.__insightShopState = null;
window.__insightShopReady = function (shop) {
  const st = window.__insightShopState;
  if (!st || !Object.prototype.hasOwnProperty.call(st, shop)) return true;
  return st[shop] === 'ready';
};
window.__insightWhenReady = function (shop) {
  const st = window.__insightShopState;
  if (!st || !Object.prototype.hasOwnProperty.call(st, shop)) return Promise.resolve('off');
  if (st[shop] !== 'loading') return Promise.resolve(st[shop]);
  return new Promise(resolve => {
    const done = (e) => {
      if (!e || !e.detail || e.detail.shop !== shop) return;
      window.removeEventListener('insightShopReady', done); window.removeEventListener('insightShopFailed', done);
      resolve(window.__insightShopState && window.__insightShopState[shop] === 'ready' ? 'ready' : 'failed');
    };
    window.addEventListener('insightShopReady', done); window.addEventListener('insightShopFailed', done);
  });
};
// app/main 快照有沒有帳號：沒有（文件不存在、離線時從空快取來的）就不能拿去取代 Store._mem（會變成登不進去）
function __mainSnapHasUsers(d) {
  return !!(d && typeof d === 'object' && Array.isArray(d[Store.KEYS.users]) && d[Store.KEYS.users].length > 0);
}
// 本機測試：洞察表慢速／失敗模擬（只在 localhost／127.0.0.1；設定存 sessionStorage，重新整理才生效）
//   __insightSlowMock(20)＝每家 getDoc 結果與訂閱回呼延後 20 秒；__insightSlowMock('fail')＝getDoc 一律丟錯、訂閱回呼吞掉；__insightSlowMock(false)＝清掉。
const __INS_SLOW_KEY = 'ec.__insightSlowMock';
const __insIsLocalhost = () => { try { return location.hostname === 'localhost' || location.hostname === '127.0.0.1'; } catch { return false; } };
window.__insightSlowMock = function (v) {
  if (!__insIsLocalhost()) { console.warn('__insightSlowMock 只在 localhost 可用'); return; }
  try {
    if (v === false || v == null) sessionStorage.removeItem(__INS_SLOW_KEY);
    else if (v === 'fail' || (typeof v === 'number' && v > 0)) sessionStorage.setItem(__INS_SLOW_KEY, String(v));
    else { console.warn('__insightSlowMock：參數要是秒數、\'fail\' 或 false'); return; }
  } catch (e) { console.warn('__insightSlowMock 存不進 sessionStorage', e); return; }
  console.log('%c[洞察表 mock] 目前設定：' + (sessionStorage.getItem(__INS_SLOW_KEY) || '（無）') + '｜重新整理後生效', 'color:#2563eb;font-weight:700');
};
function __insightSlowMockCfg() {
  let v = null;
  try { if (__insIsLocalhost()) v = sessionStorage.getItem(__INS_SLOW_KEY); } catch {}
  if (!v) return { on: false, wrapGet: (s, fn) => fn(), wrapSub: (s, cb) => cb };
  if (v === 'fail') {
    console.warn('%c[洞察表 mock] fail：getDoc 一律丟錯、訂閱回呼吞掉', 'color:#dc2626;font-weight:700');
    return { on: true, wrapGet: () => Promise.reject(new Error('[mock] 洞察表讀取失敗')), wrapSub: () => () => {} };
  }
  const ms = Math.max(0, Number(v) || 0) * 1000, t0 = Date.now();
  console.warn('%c[洞察表 mock] 慢速：延後 ' + (ms / 1000) + ' 秒', 'color:#d97706;font-weight:700');
  const until = () => Math.max(0, t0 + ms - Date.now());
  return {
    on: true,
    wrapGet: (s, fn) => fn().then(v2 => new Promise(r => setTimeout(() => r(v2), until())), e => new Promise((r, j) => setTimeout(() => j(e), until()))),
    wrapSub: (s, cb) => (d) => { setTimeout(() => cb(d), until()); },
  };
}

async function __setupCloud() {
  // 開站加速塊 2：app/main 的訂閱先開、再 getDoc → 共用監聽目標，只下載一次。
  //   setup 完成前收到的快照只暫存最新一份；🔴 沒有 ec.users 的快照（文件不存在、離線從空快取來）一律略過、等下一份，
  //   絕不拿它取代 Store._mem。setup 完成後在 setTimeout(0) 才交給處理函式（維持「第一批快照在 __bootApp 之後才處理」）。
  //   失敗（catch）時關掉這個訂閱、丟掉暫存＝跟改前「失敗就沒有訂閱」一樣。
  const __mainBuf = { has: false, latest: undefined, emptyLatest: undefined, handler: null, dead: false, unsub: null };
  try {
    const cs = window.__cloudStore;
    if (!cs) throw new Error('cloudStore not available');
    // #274：開站的 6 份讀取（app/main、app/insight、4 家 app/insight_{shop}）在這裡【同時送出】，
    //   下面仍照原本的順序逐一取用 → 合併順序、誰蓋誰、遷移 A/B、清舊欄位、失敗處理（warn 的位置）全都跟串行時一樣。
    //   不用 Promise.all：它一份失敗就整批失敗（原本是某一家失敗只略過那一家）；app/main 先失敗時其餘幾份也會變成沒人接的 rejection。
    //   所以每份先用 __settle 把成敗收起來（同步拋出的例外也收），取用時 __take 才把錯誤丟回原本的 try/catch。
    //   代價：app/main 讀失敗時，其餘 5 份照樣讀了（結果丟掉）。
    const __settle = (f) => { let p; try { p = Promise.resolve(f()); } catch (e) { p = Promise.reject(e); } return p.then(v => ({ v }), e => ({ e })); };
    const __take = async (p) => { const r = await p; if ('e' in r) throw r.e; return r.v; };
    const __byShop = window.__cloudInsightByShop;
    try {
      __mainBuf.unsub = cs.subscribe((data) => {
        if (__mainBuf.dead) return;
        if (__mainBuf.handler) { __mainBuf.handler(data); return; }
        if (!__mainSnapHasUsers(data)) {
          console.warn('[boot] app/main 訂閱給了一份沒有 ec.users 的快照（文件不存在或從快取來），略過、等下一份');
          __mainBuf.emptyLatest = data;
          return;
        }
        __mainBuf.latest = data; __mainBuf.has = true;
      });
    } catch (e) { console.warn('[boot] app/main 訂閱先開失敗，改回 setup 後再訂閱', e); __mainBuf.unsub = null; }
    const pMain = __settle(() => cs.getDoc());
    const pInsight = window.__cloudInsight ? __settle(() => window.__cloudInsight.getDoc()) : null;
    // 開站加速塊 1：4 份洞察表不在這裡讀，改到下面 app/main 訂閱之後背景載入（不擋登入、不跟 app/main 搶頻寬）
    const snap = await __take(pMain);
    let cloudData = snap.exists() ? (snap.data() || {}) : {};

    // 首次遷移：雲端無資料但本機有 → 將本機 localStorage 上傳到雲端（session 除外）
    if (Object.keys(cloudData).length === 0) {
      const local = {};
      for (const k of Object.values(Store.KEYS)) {
        if (__isLocalOnly(k)) continue;
        try {
          const raw = localStorage.getItem(k);
          if (raw !== null) local[k] = JSON.parse(raw);
        } catch {}
      }
      if (Object.keys(local).length > 0) {
        for (const [k, v] of Object.entries(local)) {
          await cs.setField(k, v);
        }
        cloudData = local;
      }
    }

    // 塊3-D：app/main 的 ec.insight_* 殘留一律忽略（放在首次遷移之後：「app/main 是否為空」的判斷維持原樣）
    cloudData = _dropInsightKeys(cloudData);

    // 保險：雲端若殘留 session 就忽略，避免授權外洩
    delete cloudData[Store.KEYS.session];

    // #269：這裡原本會把 localStorage 的洞察表待同步版本（ec.insightPendingNotes）放進 cloudData，已拆。
    //   它其實早就沒效：下面「3：per-shop docs」的 Object.assign(cloudData, insightPerShopData) 會再蓋回雲端版本。
    //   舊版留下的待同步改由 window.__insightLegacyMigrate（js/pages/marketing.js）在開機時只備份、不補回。

    // ============== 洞察表資料：只認 app/insight_{shop} ==============
    // 塊3-D（#294＋#301）：原本這裡合併 app/main → app/insight → per-shop 三個來源，接著開站清理（對 app/insight、app/main
    //   送 removeFields）＋遷移 A（app/main → per-shop，寫失敗也照刪）＋遷移 B（app/insight → per-shop），已全部拆掉。
    //   2026-10-08 正式站唯讀確認：app/main 無 ec.insight_* 欄位、app/insight 整份 0 欄位。
    //   改成讀取端忽略：app/main（上面）與 app/insight 的 ec.insight_* 都用 _dropInsightKeys 濾掉，下面 app/main 訂閱同理。
    //   v166 加的「來源偏好」全域標記只有寫入、全 repo 零讀取（app/insight 訂閱早在 v167 停用），開站與 pushKeyToCloud 的寫入一併拆。
    let insightData = {};
    try {
      if (pInsight) {   // #274：讀取已在開頭送出，這裡只取用
        const iSnap = await __take(pInsight);
        insightData = iSnap.exists() ? (iSnap.data() || {}) : {};
      }
    } catch (e) { console.warn('[insight] app/insight 讀取失敗', e); }
    Object.assign(cloudData, _dropInsightKeys(insightData));

    // per-shop docs（洞察表資料唯一來源）：開站加速塊 1 起不在這裡等，改到下面「洞察表背景載入」逐家寫進當下的 Store._mem。
    //   各家的 key 不重疊（ec.insight_{通路}_…），合併先後不影響結果。

    Store._mem = cloudData;
    Store._useMem = true;
    // 塊 1：從這裡開始 4 家都是 loading；擋板（Store.set 閘門、洞察表頁、上傳函式）以此為準。
    //   __insightCloudReady 改由背景載入在 4 家都 ready 時才設 true（舊版待同步的備份、一鍵釋出空間 (c) 都看它）。
    window.__insightShopState = {};
    ((__byShop && Array.isArray(__byShop.shops)) ? __byShop.shops : []).forEach(s => { window.__insightShopState[s] = 'loading'; });

    // 蓋掉 Store.get/set/remove：
    //   - session 一律走 localStorage（避免跨裝置共用登入狀態）
    //   - 其他鍵走原本的雲端同步路徑
    const origGet = Store.get.bind(Store);
    const origSet = Store.set.bind(Store);
    const origRemove = Store.remove.bind(Store);
    Store.get = function(key, fallback) {
      if (__isLocalOnly(key)) return __localGet(key, fallback);
      return origGet(key, fallback);
    };
    Store.set = function(key, value) {
      if (__isLocalOnly(key)) { __localSet(key, value); return; }  // view 的 kpi/margin 也在此就地轉本機
      if (__isReadOnly()) { __roDenied(); return; }                // 唯讀角色：非本機 key 一律擋
      // 開站加速塊 1 擋板（第三道，最後一道）：洞察表那家還沒 ready ⇒ 不寫記憶體、不寫雲端。
      //   涵蓋 Console 直接呼叫 Store.set、上傳函式漏接、以後新增的入口。__insightShopState 是 null（沒用雲端）時不擋。
      if (typeof key === 'string' && key.startsWith('ec.insight_')) {
        const im = /^ec\.insight_(.+?)_(master|weeks|notes|perf)$/.exec(key);
        const ist = window.__insightShopState;
        if (ist && im && Object.prototype.hasOwnProperty.call(ist, im[1]) && ist[im[1]] !== 'ready') {
          console.error('[洞察表] ' + im[1] + ' 資料還沒載入完成（' + ist[im[1]] + '），拒絕寫入', key);
          console.trace('[洞察表] 呼叫來源');
          try { showToast(im[1] + ' 洞察表資料還沒載入完成，這次沒有存，雲端資料沒有變', 'error', 8000); } catch {}
          return;
        }
      }
      // ⚠ 資料保護：擋掉可疑的「users → 1~2 個」寫入
      //   避免任何路徑（seedData bug、Firestore cache race、別的 code）
      //   把多個帳號覆蓋成只剩 admin。真的要刪除靠 users.js 手動流程（單筆刪除）。
      if (key === Store.KEYS.users && Array.isArray(value)) {
        const cur = Store._mem && Store._mem[key];
        const curLen = Array.isArray(cur) ? cur.length : 0;
        // Case A：目前有 3+ 個，新寫入砍到 1~2 個 → 明顯異常
        if (curLen >= 3 && value.length < curLen - 1) {
          console.error('[USERS 寫入防護] 拒絕縮減：目前', curLen, '個 → 即將', value.length, '個');
          console.trace('[USERS 寫入防護] 呼叫來源');
          return;
        }
        // Case B：Firestore SDK cache race — 開頁前 15 秒內 _mem 尚未穩定，
        //   任何「寫入僅 1 個 admin」的行為都不放行（seedData 舊 bug 遺跡）。
        //   拿掉 seedData 的 migration 後理論上不會走到，但這是最後一道防線。
        const bootAgeMs = window.__appBootAtMs ? (Date.now() - window.__appBootAtMs) : Infinity;
        if (bootAgeMs < 15000 && value.length <= 1) {
          console.error('[USERS 寫入防護] 拒絕開頁後', Math.round(bootAgeMs/1000), '秒內的 1 個 admin 寫入（cache race）');
          console.trace('[USERS 寫入防護] 呼叫來源');
          return;
        }
      }
      // 寫入時把 key 從「最近刪除」名單移除，否則訂閱回呼會把剛上傳的資料當成 race 過濾掉
      if (window.__unmarkRecentlyDeleted) window.__unmarkRecentlyDeleted(key);
      origSet(key, value);
      // ec.insight_* 路由：優先走 per-shop doc（app/insight_{shop}）
      //   → app/insight 又快撞 1 MiB 時的進化，每個賣場各自有 1 MiB 額度。
      //   若對不到 shop（key 格式不符）→ 退回 app/insight → 再退回 app/main。
      let targetCloud = cs;
      if (typeof key === 'string' && key.startsWith('ec.insight_')) {
        const perShop = window.__cloudInsightByShop && window.__cloudInsightByShop.forKey && window.__cloudInsightByShop.forKey(key);
        if (perShop) targetCloud = perShop;
        else if (window.__cloudInsight) targetCloud = window.__cloudInsight;
      }
      try {
        const p = targetCloud.setField(key, value);
        if (p && typeof p.then === 'function') {
          p.catch(err => __notifyCloudFail(key, err));
        }
      } catch (e) { __notifyCloudFail(key, e); }
    };
    // local-only 寫入：更新 Store._mem + localStorage，不推雲端
    // 用於多人協作場景：先在本機收集編輯，等使用者按「同步雲端」才一次推
    // 注意：origSet 在 _useMem=true（雲端模式必為 true）時只寫 _mem 不寫 localStorage，
    //       導致重整後本機編輯全部消失。這裡強制兩處都寫，重整後可恢復。
    Store.setLocalOnly = function(key, value) {
      if (__isReadOnly() && !__isLocalOnly(key)) { __roDenied(); return; }  // 唯讀：擋非本機資料的本機寫入（營收/洞察備註等）；view 的 kpi/margin 因 __isLocalOnly 為真而放行
      if (window.__unmarkRecentlyDeleted) window.__unmarkRecentlyDeleted(key);
      try { Store._mem[key] = value; } catch {}
      try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
    };
    // 手動把指定 key 推到雲端（搭配 setLocalOnly 使用）
    Store.pushKeyToCloud = async function(key) {
      if (__isReadOnly()) { __roDenied(); return false; }   // 唯讀：任何同步上雲一律擋
      // 路由與 Store.set 同：ec.insight_* 走 per-shop doc → app/insight → app/main
      let target = cs;
      let wentToPerShop = false;
      let targetName = 'app/main';
      if (typeof key === 'string' && key.startsWith('ec.insight_')) {
        const perShop = window.__cloudInsightByShop && window.__cloudInsightByShop.forKey && window.__cloudInsightByShop.forKey(key);
        if (perShop) { target = perShop; wentToPerShop = true; targetName = 'per-shop'; }
        else if (window.__cloudInsight) { target = window.__cloudInsight; targetName = 'app/insight'; }
      }
      // 診斷：送出去前先印 payload 摘要
      const val = Store._mem[key];
      const keys = val && typeof val === 'object' ? Object.keys(val) : [];
      console.warn('[PUSH]', key, '→', targetName,
        '| payload keys count:', keys.length,
        '| F255 in payload?', keys.includes('F255'),
        '| F255 value:', val && val['F255'] ? JSON.stringify(val['F255']) : '無');
      try {
        await target.setField(key, val);
        console.warn('[PUSH] setField 完成，無 throw');
        // 立刻 readback 驗證雲端真的更新了
        if (wentToPerShop) {
          const shopMatch = /^ec\.insight_(.+?)_/.exec(key);
          const shop = shopMatch ? shopMatch[1] : null;
          if (shop && window.__cloudInsightByShop.getDocForShop) {
            try {
              const rb = await window.__cloudInsightByShop.getDocForShop(shop);
              const rbNotes = rb.exists() ? rb.data()[key] : null;
              const rbKeys = rbNotes && typeof rbNotes === 'object' ? Object.keys(rbNotes) : [];
              console.warn('[PUSH][readback]',
                'keys count:', rbKeys.length,
                '| F255 in readback?', rbKeys.includes('F255'),
                '| F255 value:', rbNotes && rbNotes['F255'] ? JSON.stringify(rbNotes['F255']) : '無');
              if (rbKeys.includes('F255') && !keys.includes('F255')) {
                console.error('[PUSH][readback] 🚨 送出去沒 F255，但雲端還有 F255 — Firestore 沒真的覆蓋！');
              }
            } catch (e) { console.warn('[PUSH][readback] 失敗', e); }
          }
        }
        // per-shop 寫成功 → 順手刪掉 app/insight 跟 app/main 裡的同 key 舊資料
        if (wentToPerShop) {
          if (window.__cloudInsight && window.__cloudInsight.removeFields) {
            window.__cloudInsight.removeFields([key]).catch(e => console.warn('[pushKeyToCloud] cleanup app/insight 失敗', key, e));
          }
          if (window.__cloudStore && window.__cloudStore.removeFields) {
            window.__cloudStore.removeFields([key]).catch(e => console.warn('[pushKeyToCloud] cleanup app/main 失敗', key, e));
          }
        }
        return true;
      } catch (e) {
        console.error('[PUSH] 失敗 throw', key, e);
        throw e;
      }
    };
    Store.remove = function(key) {
      if (__isLocalOnly(key)) { __localRemove(key); return; }  // session 登出走這裡 → 唯讀也能登出
      if (__isReadOnly()) { __roDenied(); return; }            // 唯讀：其他刪除一律擋
      origRemove(key);
      const targetCloud = (typeof key === 'string' && key.startsWith('ec.insight_') && window.__cloudInsight) ? window.__cloudInsight : cs;
      try {
        const p = targetCloud.removeField(key);
        if (p && typeof p.then === 'function') {
          p.catch(err => __notifyCloudFail(key, err, '刪除'));
        }
      } catch (e) { __notifyCloudFail(key, e, '刪除'); }
    };

    // 唯讀角色雲端寫入防護：包住所有 __cloud* 寫入方法（防線②，涵蓋繞過上面包裝層的直呼）
    __installReadonlyCloudGuard();

    // 暫存「剛剛刪掉的 key」(避免訂閱 race 把它們從雲端 snapshot 帶回來)
    window.__recentlyDeleted = window.__recentlyDeleted || new Map();
    window.__markRecentlyDeleted = (keys) => {
      const now = Date.now();
      const arr = Array.isArray(keys) ? keys : [keys];
      arr.forEach(k => window.__recentlyDeleted.set(k, now));
      console.warn('[mark deleted]', arr);
    };
    window.__unmarkRecentlyDeleted = (keys) => {
      const arr = Array.isArray(keys) ? keys : [keys];
      let removed = false;
      arr.forEach(k => { if (window.__recentlyDeleted.delete(k)) removed = true; });
      if (removed) console.warn('[unmark deleted]', arr);
    };

    // 訂閱：其他人改了資料，這台會即時更新畫面
    // 但如果使用者正在 input 裡打字、或有尚未確認儲存的更動，跳過重繪避免覆蓋
    let __firstCloudSnapshot = true;
    // 開站加速塊 2：本體一字未改，只從 cs.subscribe((data) => {…}) 抽成具名函式；接法見本函式後面的 __mainDeliver。
    const __mainSnapHandler = (data) => {
      // 塊3-D：app/main 的 ec.insight_* 殘留一律忽略 → 下面「保留 ec.insight_*」迴圈會全數從 Store._mem（per-shop 版）補回
      const next = _dropInsightKeys(data);
      delete next[Store.KEYS.session];  // 不接受雲端的 session
      // 過濾掉「最近 30 秒內剛刪掉」的 key（避免 race 把它們又帶回來；給足網路 / 雲端延遲）
      const now = Date.now();
      const filteredOut = [];
      window.__recentlyDeleted.forEach((ts, k) => {
        if (now - ts < 30000) {
          if (next[k] !== undefined) filteredOut.push(k);
          delete next[k];
        } else {
          window.__recentlyDeleted.delete(k);
        }
      });
      if (filteredOut.length) console.warn('[subscribe] filtered out recently deleted:', filteredOut);
      // #269：原本這裡前後各有一段「洞察表 pending 未同步的 notes 保留本機版本」，已拆（洞察表改成存一筆寫一筆，
      //   沒有本機待同步）。中間的 _platformJustSaved 保護與洞察表無關，原樣保留。
      // 保護「剛剛在本機存的營收 / 廣告費」：若 2 秒內剛 commit 過，
      //   雲端 snapshot 可能還沒包含我們的寫入 → 用本機 _mem 覆蓋 next，避免值消失
      const justSavedPlatforms = window._platformJustSaved && (Date.now() - window._platformJustSaved < 2000);
      if (justSavedPlatforms && Store._mem && Store._mem[Store.KEYS.platforms] !== undefined) {
        next[Store.KEYS.platforms] = Store._mem[Store.KEYS.platforms];
      }
      // 保留 ec.insight_* — v154 起 insight 資料住在 app/insight_{shop} 獨立 doc，
      //   不在 next（app/main）裡。直接 Store._mem = next 會把 insight 全部清掉，
      //   洞察表變空白直到使用者重新整理再走一次 __setupCloud 合併三個來源才恢復。
      try {
        if (Store._mem) {
          Object.keys(Store._mem).forEach(k => {
            if (k.startsWith('ec.insight_') && next[k] === undefined) next[k] = Store._mem[k];
          });
        }
      } catch {}
      // ══════ 保護本機未同步的工作日誌 ec.dailyProgress（止血，2026-08-18）══════
      // 症狀：同事手打的待辦「整天不見」。元兇就是下面那行 `Store._mem = next` —— 手打待辦走
      //   Store.setLocalOnly，只進 _mem + localStorage，要按「☁ 同步雲端」才推上去；但在按之前，
      //   只要任何人動了 app/main 任何一個欄位，這個 subscribe 就 fire，_mem 被雲端版整個取代，
      //   那些字在「按同步之前」就已經沒了。（更糟的是按下去推的是已被洗掉的版本，還會跳「已同步 ✓」。）
      //
      // （#269 起洞察表的 __insightPendingNotes 機制已整套拆掉；下面兩段提到它的地方保留當歷史對照。）
      // 🔴 這【不是】照抄上面 __insightPendingNotes 那段，語義不一樣，review 時請不要當成等價改動：
      //   ・__insightPendingNotes 裝的是【key】（'ec.insight_玩樂_notes'）→ 一個 pending 只凍結
      //     一個賣場的 notes，其他賣場照常收雲端更新，傷害被 key 的粒度框住。
      //   ・__dpPendingNames 裝的是【人名】，而 ec.dailyProgress 只有一把 key、裝著所有人 ×
      //     全部日期 → 任何一個人 pending，就凍結全部人的全部日期。傷害半徑大一個量級。
      //   形狀可以抄，語義不能混為一談。
      //
      // 因此一定要配時限（洞察表那段沒有時限，是因為它的傷害已被 key 粒度框住，這裡沒有這層保險）：
      //   ⚠ 10 分鐘是【猜的，沒有實際使用數據】。取這個數的想法是「打一批待辦到按同步多半在幾分鐘內」；
      //     最壞情況是「看到別人的更新晚 10 分鐘」——工作日誌不是即時協作工具，可以接受。
      //     同時 js/profit.js 的 momoUpdateDailyProgress 每次都 add、多數 silent 不推雲（黏性很強），
      //     有了時限就會自己解開，不會讓 MOMO 操作者整天看不到別人的更新。
      //   ⚠ 要調整這個數字，判準是【同事「打完待辦」到「按下 ☁ 同步」的實際間隔】：
      //     多數人超過 10 分鐘才按 → 調大；抱怨「看不到別人更新」多過「資料掉」→ 調小。先量再改，別憑感覺。
      //
      // ⚠ 這道 guard 的效力邊界（別誤以為它做得比實際多）：
      //   ・救不回【已經掉的】資料 —— 雲端那份早就被覆蓋過了，這裡只擋未來。上線後舊資料不會自己回來。
      //   ・擋不住「開頁那一刻首批 snapshot 就洗掉」：__dpPendingNames 的三個建立點（daily.js /
      //     marketing.js / profit.js）都要等使用者操作到那裡才跑，daily.js 那個還卡在
      //     `if (viewDate < todayStr) return;` 之後（看過去日期時根本不會建立），
      //     而首批 snapshot 在 boot 幾秒內就到 → 開頁瞬間這道 guard 必然是關的。
      //   ・開機回填【刻意不做】：localStorage 那份 ec.dailyProgress 是殘缺的 —— 老闆任務的
      //     指派 / 刪除 / 勾選走 Store.set，雲端模式下 origSet 的 `if (this._useMem) { …; return; }`
      //     直接 return、不寫 localStorage。拿它回填會把已刪除的老闆任務待辦復活、把已勾選的取消掉。
      //     真要做得另想辦法（只補雲端完全沒有的 date×person 格、不覆蓋不刪除），另案處理。
      //
      // 💊 這只是止血，不是根治。根治是 per-person merge 推送（推之前先讀雲端最新、只套自己那格的
      //   diff，模式同 js/profit.js 的商品標籤寫入（ec_tags|{通路}，fetch-merge-write）；原本參考的蝦皮週表 saveSummaryRows 已在 2026-12-14 拿掉），那要動六處寫入路徑、跨 daily.js /
      //   marketing.js / profit.js 三個檔案，其中一處在 MOMO 區（同事正在改），等那輪落地再做。
      //
      // ⚠ __dpPendingNames 目前【沒有】持久化，重整即歸零（__insightPendingNotes 不同，它在
      //   js/pages/marketing.js 有 restore + persist wrapper）。日後若有人要補 dp 的持久化：
      //   🔴 洞察表那個 persist wrapper 只包了 add / delete、【沒包 clear】—— 因為洞察表從來沒用過
      //     clear。而全 repo 用到 .clear() 的只有 js/pages/daily.js 同步成功那一處。照抄會靜默漏掉：
      //     .clear() 清了記憶體 Set 但 localStorage 的名單原封不動 → 下次開機回填時把「已經推上雲的
      //     舊本機版」再蓋回雲端，製造一條新的資料回退路徑。要補持久化請連 clear 一起包。
      try {
        const dpPending = window.__dpPendingNames;   // 可能還不存在：那三個建立點都還沒跑到
        const dpFresh = window.__dpPendingAt && (Date.now() - window.__dpPendingAt < 10 * 60 * 1000);
        if (dpPending && dpPending.size > 0 && dpFresh && Store._mem && Store._mem['ec.dailyProgress'] !== undefined) {
          next['ec.dailyProgress'] = Store._mem['ec.dailyProgress'];
        }
      } catch {}
      Store._mem = next;
      // 首批雲端 snapshot 一定強制重繪（即便 App 尚未準備、或 dirty check 誤判）
      // 否則手機開頁時，「dashboard 先用空資料 render → 雲端到了但被 dirty 條件擋住」會看不到數字
      const isFirstSnapshot = __firstCloudSnapshot;
      __firstCloudSnapshot = false;
      // 標記主 doc 首批 snapshot 已回來 → seedData / ensureAdmin 才敢寫入
      //   （沒這旗標時，空 users 陣列會誤觸「補預設 admin 蓋掉雲端」的災難）
      window.__firstMainSnapshotDone = true;
      // 開站加速第二包：通知 firebase.js 開始延後的開站訂閱（只有第一次有作用；空快照早在 __mainDeliver 擋掉，這裡一定是真資料）
      if (isFirstSnapshot) { try { window.dispatchEvent(new CustomEvent('mainFirstSnapshot')); } catch (e) {} }
      // 開站競態修復（fix/relogin-boot-race）：boot 分支3 若因 users 未載而留住 view-boot、
      //   記了 __bootPendingSession（未 showLogin），這裡首批 users 到位後重試還原。
      //   此時 _useMem 已 true、_mem 有 users，Store.get(users) 讀得到雲端真值。
      //   必須插在下面「App/currentUser 未就緒就 return」的 guard 之前——分支3 的 currentUser 為 null，
      //   會被那個 guard 提早 return、跑不到重試。
      if (window.__bootPendingSession && window.App && !App.currentUser) {
        const pend = window.__bootPendingSession;
        window.__bootPendingSession = null;
        if (window.__bootPendingTimer) { clearTimeout(window.__bootPendingTimer); window.__bootPendingTimer = null; }
        const pu = (Store.get(Store.KEYS.users, []) || []).find(u => u.username === pend.username);
        if (pu) { try { App.enterApp(pu); } catch (e) { console.warn('[relogin retry] enterApp 失敗', e); } }
        else { try { App.showLogin(); } catch (e) {} }   // 雲端回了、真沒此帳號 → 正常登入頁
        return;   // 首批已由重試處理完（enterApp 內含 render）；不再往下走 dirty/重繪
      }
      // 手機登入 A：上面的 8 秒逾時已經跳出登入頁（__bootSlowSession），雲端第一批快照現在才到 → 自動登回去。
      //   使用者正在打字（帳號或密碼欄有字、游標在欄位裡，含 iOS 自動填入）就不切畫面，讓他自己按登入。
      //   只跑一次（先清旗標）；已經有人登入就不跑。不 return：登入成功就照「fallback 先開站、雲端後到」的既有路徑往下走。
      // 手機登入 B：雲端沒到之前按過登入（排隊）→ 先處理排隊的登入，A 就不跑（不會進站兩次）。
      if (isFirstSnapshot && window.App && !App.currentUser && window.__loginQueued) {
        window.__loginQueued = false;
        window.__bootSlowSession = null;
        // 先清掉「資料載入中」，不然登入成功後它留在隱藏的登入頁，下次登出會再看到；比對失敗時 login() 會換成新的錯誤
        try { const errEl = document.getElementById('login-error'); if (errEl) { errEl.textContent = ''; errEl.classList.remove('show'); } } catch (e) {}
        try { App.login(); } catch (e) { console.warn('[login queued] 失敗', e); }
      } else if (isFirstSnapshot && window.App && !App.currentUser && window.__bootSlowSession) {
        window.__bootSlowSession = null;
        try {
          const sess = Store.get(Store.KEYS.session);
          const su = sess && (Store.get(Store.KEYS.users, []) || []).find(u => u.username === sess.username);
          const uEl = document.getElementById('login-username'), pEl = document.getElementById('login-password');
          const act = document.activeElement;
          const typing = !!((uEl && String(uEl.value || '').trim() !== '') || (pEl && String(pEl.value || '') !== '')
            || (act && (act === uEl || act === pEl)));
          if (su && !typing) {
            try { const errEl = document.getElementById('login-error'); if (errEl) { errEl.textContent = ''; errEl.classList.remove('show'); } } catch (e) {}
            App.enterApp(su);
          }
        } catch (e) { console.warn('[relogin slow] 自動登回失敗', e); }
      }
      if (!(window.App && App.currentUser && typeof App.render === 'function')) {
        // App 還沒準備好，等準備好再補一次 render（由 enterApp 那邊處理）
        if (isFirstSnapshot) window.__pendingFirstRender = true;
        return;
      }
      if (isFirstSnapshot) {
        // 首批 snapshot 回來後才安全地執行 seed / ensureAdmin：
        //   若雲端沒 admin（真乾淨新裝）→ 補一個；若雲端已有帳號 → 不動。
        //   之前這兩個函式在 boot 時就跑，雲端還沒回來 → 誤判成「沒 admin」→ 覆寫雲端。
        try { if (typeof seedData === 'function') seedData(); } catch (e) { console.warn('post-snapshot seedData failed', e); }
        try { if (App && typeof App.ensureAdmin === 'function') App.ensureAdmin(); } catch (e) { console.warn('post-snapshot ensureAdmin failed', e); }
        // fallback boot（5 秒計時器先到）用的是 localStorage 舊快照的 user，而雲端到位後
        //   沒有任何路徑會重畫側欄（render 只管主內容區、applyUserPerms 只在 enterApp 跑一次）
        //   → 側欄停在過期權限（Kelly 案：化石 departments 只剩商開）。
        //   這裡用雲端新資料重新解析 currentUser 並重跑 applyUserPerms 補上那一次。
        //   正常路（雲端先到才 boot）fresh 與 currentUser 同內容，applyUserPerms 冪等 → no-op。
        //   找不到對應帳號（雲端被刪）→ 維持原狀，不清空 currentUser（與既有行為一致）。
        try {
          if (App.currentUser && typeof App.applyUserPerms === 'function') {
            const freshUser = (Store.get(Store.KEYS.users, []) || []).find(u => u.username === App.currentUser.username);
            // 雲端顯示此帳號已停用／刪除（#252；常見於 5 秒 fallback 用本機舊快照登入）→ 登出，不重繪
            if (freshUser && !isUserActive(freshUser)) { App._forceLogout('你的帳號已被停用'); return; }
            if (freshUser) { App.currentUser = freshUser; App.applyUserPerms(freshUser); }
          }
        } catch (e) { console.warn('post-snapshot perms refresh failed', e); }
        try { App.render(); } catch (e) { console.warn('first cloud snapshot render failed', e); }
        return;
      }
      // 即時登出（#252）：別人剛把目前登入者停用／刪除 → 這次更新就登出，不再重繪
      try { if (App._logoutIfInactive()) return; } catch (e) { console.warn('inactive-user check failed', e); }
      const active = document.activeElement;
      // dp-todo-add-input = 工作日誌「新增待辦」輸入框（daily.js 的 <input type="text">，
      //   打字後要按 Enter 才進 Store）。原本不在這個清單裡 → 打到一半 snapshot 一來就整頁重繪、
      //   字被清掉。跟上面 ec.dailyProgress 的 guard 同源（同一個 handler、同樣是「打的東西不見」），
      //   但 guard 救不到這一段：那些字還沒進 Store，pending 也還沒 add。
      const inOurInput = active && active.tagName === 'INPUT' && (
        active.classList.contains('card-rev') || active.classList.contains('card-ads') ||
        active.classList.contains('entry-rev') || active.classList.contains('entry-ads') ||
        active.classList.contains('dp-todo-add-input')
      );
      // 任一卡片有未儲存更動就不要重繪（避免把使用者打到一半的數字蓋掉）
      // 一併納入 .dp-todo-add-input：只靠上面的 inOurInput 不夠，那個只在「還聚焦著」時才擋，
      //   使用者打完字沒按 Enter 就點去別處，保護就失效了。
      //   它沒有 dataset.original，norm(undefined) === '' → 空的不算 dirty、打了字才算，
      //   正好就是「打了但還沒送出」的語義，不必額外加 dataset。
      const hasUnsavedChanges = Array.from(document.querySelectorAll('.card-rev, .card-ads, .dp-todo-add-input')).some(el => {
        const norm = v => (v == null ? '' : String(v).trim());
        return norm(el.value) !== norm(el.dataset.original);
      });
      // 剛剛在本機存過 → setTimeout 已經排好重繪了，跳過雲端 bounce-back 的重複重繪
      const justSavedLocally = window._platformJustSaved && (Date.now() - window._platformJustSaved < 2000);
      // 雲端推播：只在「當前 route 顯示 app/main 資料」時才重繪，避免使用者在淨利表/MOMO 等別頁時被整頁重建踢走（見 CLOUD_RENDER_ROUTES）
      if (!inOurInput && !hasUnsavedChanges && !justSavedLocally) App.renderFromCloud('main');
    };
    // 🔴 絕不拿沒有帳號的快照（文件不存在、離線從空快取來）取代已經有帳號的 Store._mem：略過、等下一份。
    //   Store._mem 本來就沒有帳號（雲端真的是空的新專案）時照常交出，不然第一批快照永遠到不了。
    const __mainDeliver = (data) => {
      if (!__mainSnapHasUsers(data) && __mainSnapHasUsers(Store._mem)) {
        console.warn('[cloud] app/main 快照沒有 ec.users（文件不存在或從快取來），略過、不取代 Store._mem，等下一份');
        return;
      }
      __mainSnapHandler(data);
    };
    if (__mainBuf.unsub) {
      // 塊 2：暫存的快照在 setTimeout(0) 才處理（在本函式結尾的 __bootApp() 之後），處理前收到的仍進暫存（只留最新）
      setTimeout(() => {
        if (__mainBuf.dead) return;
        __mainBuf.handler = __mainDeliver;
        if (__mainBuf.has) { const d = __mainBuf.latest; __mainBuf.has = false; __mainBuf.latest = undefined; __mainDeliver(d); }
        else if (__mainBuf.emptyLatest !== undefined && !__mainSnapHasUsers(Store._mem)) { const d = __mainBuf.emptyLatest; __mainBuf.emptyLatest = undefined; __mainDeliver(d); }
      }, 0);
    } else {
      cs.subscribe(__mainDeliver);   // 先開失敗的保險：跟改前一樣，setup 之後才訂閱
    }

    // 訂閱洞察表 doc（v167 重整）：
    //   - app/insight subscribe 整段停用。v154 起 ec.insight_* 資料權威源已經是
    //     per-shop docs (app/insight_{shop})，app/insight 只留給 __setupCloud 初次讀
    //     fallback 用。繼續訂閱只會製造 race：initial snapshot 帶著舊資料 replay 進來，
    //     蓋掉剛儲存的變更。
    //     （Kelly 案：刪保冰壺清倉 → 同步 → 重整後清倉又出現。v166 加 source pref、
    //       v167 主動刪 app/insight 舊拷貝都試過，還是有 case → 直接不訂閱最乾淨。）
    //   - per-shop subscribe：正常合併進 _mem（跳過 pending 未同步的 key）
    const perShopMergeHandler = (idata, shop) => {
      if (!idata) return;
      try {
        // #269：不再跳過「待同步」的 key（洞察表改成存一筆寫一筆，沒有本機待同步），雲端一律合併進來
        Object.keys(idata).forEach(k => {
          if (Store._mem) Store._mem[k] = idata[k];
        });
        // #269 第 5 塊：洞察表調整彈窗開著、而且是這個通路 → 彈窗跟著雲端更新（js/pages/marketing.js）
        try { if (typeof window.__insightNotesCloudUpdated === 'function') window.__insightNotesCloudUpdated(shop); }
        catch (e) { console.warn('[insight subscribe per-shop] 彈窗更新失敗', e); }
        __insRenderIfCurrent(shop);
      } catch (e) { console.warn('[insight subscribe per-shop] merge 失敗', e); }
    };
    // 從 perShopMergeHandler 抽出來的重畫條件（逐字同原本）：有登入、沒在打字、是目前看的通路 → 只在洞察表頁重畫
    function __insRenderIfCurrent(shop) {
      if (window.App && App.currentUser && typeof App.render === 'function') {
        const inputInProgress = document.activeElement && document.activeElement.tagName === 'INPUT';
        // #269：只重繪【目前看的通路】。存一筆寫一筆之後每存一筆就推來一次 snapshot，看好麻吉時不必因為玩樂的寫入整頁重建；
        //   資料一樣全部合併進 Store._mem，切過去時就是最新的。目前通路的判定比照 marketing.js（不在名單 → 玩樂）。
        const shops = (window.__cloudInsightByShop && window.__cloudInsightByShop.shops) || [];
        const f = App.filter && App.filter.insightShop;
        const curShop = shops.indexOf(f) >= 0 ? f : '玩樂';
        if (!inputInProgress && (!shop || shop === curShop)) { try { App.renderFromCloud('insight'); } catch {} }   // 只在洞察表頁才重繪，別頁不被踢（見 CLOUD_RENDER_ROUTES）
      }
    }
    // ══════ 開站加速塊 1＋2：洞察表背景載入 ══════
    //   每家先 subscribeShop、再 getDocForShop（共用監聽目標，各下載一次）。ready／failed 規則見 __insightShopState 的註解。
    //   一律寫【當下的】Store._mem（app/main 快照會換掉整個物件，不能先存參照）。
    try {
      const __insSt = window.__insightShopState;
      const __insShops = (__byShop && Array.isArray(__byShop.shops)) ? __byShop.shops : [];
      const __insAllReady = () => {
        if (window.__insightCloudReady || !Object.keys(__insSt).every(k => __insSt[k] === 'ready')) return;
        window.__insightCloudReady = true;   // #269：舊版待同步的備份要等到這之後才跑
        try { if (typeof window.__insightLegacyMigrate === 'function') window.__insightLegacyMigrate(); } catch (e) { console.warn('[insight legacy]', e); }
      };
      const __insMarkReady = (s, source) => {
        if (__insSt[s] === 'ready') return;
        __insSt[s] = 'ready';
        try { window.dispatchEvent(new CustomEvent('insightShopReady', { detail: { shop: s, source } })); } catch {}
        __insAllReady();
      };
      const __insSlow = __insightSlowMockCfg();
      __insShops.forEach(s => {
        try {
          __byShop.subscribeShop(s, __insSlow.wrapSub(s, (idata) => {
            // 先標 ready 再合併：perShopMergeHandler 合併完會重畫，那時要已經是 ready 才畫得出資料（事件的接收端都是非同步才讀資料）
            if (__insSt[s] !== 'ready' && idata && Object.keys(idata).some(k => k.indexOf('ec.insight_' + s + '_') === 0)) __insMarkReady(s, 'subscribe');
            perShopMergeHandler(idata, s);
          }));
        } catch (e) { console.warn('[insight subscribe app/insight_' + s + ']', e); }
        let pGet;
        try { pGet = __insSlow.wrapGet(s, () => __byShop.getDocForShop(s)); } catch (e) { pGet = Promise.reject(e); }
        Promise.resolve(pGet).then(isnap => {
          if (__insSt[s] === 'ready') return;   // 訂閱已經先給了資料：不拿 getDoc 的結果蓋
          if (isnap && isnap.exists && isnap.exists()) {
            const d = isnap.data() || {};
            Object.keys(d).forEach(k => { if (Store._mem) Store._mem[k] = d[k]; });
          }
          __insMarkReady(s, 'getDoc');
          try { __insRenderIfCurrent(s); } catch {}
        }, e => {
          console.warn('[insight] app/insight_' + s + ' 讀取失敗', e);
          if (__insSt[s] === 'ready') return;
          __insSt[s] = 'failed';
          try { window.dispatchEvent(new CustomEvent('insightShopFailed', { detail: { shop: s, error: String((e && e.message) || e) } })); } catch {}
          try { __insRenderIfCurrent(s); } catch {}
        });
      });
      __insAllReady();   // 沒有任何列管通路時（理論上不會）直接就緒
    } catch (e) { console.warn('[insight per-shop] 背景載入例外', e); }
  } catch (e) {
    console.error('Cloud setup failed, falling back to localStorage', e);
    // 開站加速塊 2：先開的 app/main 訂閱關掉、暫存丟掉（改前「失敗就沒有訂閱」）；洞察表回到「沒用雲端」＝照舊讀本機
    __mainBuf.dead = true;
    try { if (typeof __mainBuf.unsub === 'function') __mainBuf.unsub(); } catch (e3) {}
    window.__insightShopState = null;
    // 開站加速第二包：雲端沒接上 → 延後的開站訂閱照今天一樣馬上開始（離線 fallback 也要有資料可讀）
    try { window.dispatchEvent(new CustomEvent('cloudSetupFailed')); } catch (e4) {}
    // 手機登入 B：之後按登入改顯示「連不上雲端」；已經在排隊（畫面停在「資料載入中」）的，清掉排隊、換成同一句
    window.__setupCloudFailed = true;
    if (window.__loginQueued) {
      window.__loginQueued = false;
      try { if (window.App && typeof App.showAuthError === 'function') App.showAuthError('連不上雲端，請重新整理後再試'); } catch (e2) {}
    }
  }
  __bootApp();
  // #269 第 4 塊：舊版洞察表待同步只備份不補（條件不齊會自己略過；已登入的情況在這裡跑，否則等 enterApp）
  try { if (typeof window.__insightLegacyMigrate === 'function') window.__insightLegacyMigrate(); }
  catch (e) { console.warn('[insight legacy]', e); }
}

if (window.__cloudStore) {
  __setupCloud();
} else {
  window.addEventListener('cloudStoreReady', __setupCloud, { once: true });
  // 後門：module script 沒就緒時的兜底（純離線狀態）。
  //   ⚠ 不能設太短：seedData / ensureAdmin 目前靠 __firstMainSnapshotDone 判斷
  //     雲端是否 ready 才允許寫入。真的斷網時仍會走 fallback → 只在本機讀 localStorage。
  setTimeout(() => { if (!__appBooted) __bootApp(); }, 5000);
}

/* ===================== 分析標籤顯示映射 =====================
   純顯示改名：畫面顯示「ROI 3」等，但 calcAnalysis 回傳值、篩選比對、
   停用 key 一律用原始「加300」。只在輸出到畫面的地方套 mapAnaLabel，
   絕不套在 setTagFilter/disableAnaTag 參數或任何比對上。
   放 app.js（最先載入）掛 window，profit.js 與 daily.js 共用同一份。 */
const ANA_LABEL_DISPLAY = {
  '加300': 'ROI 3', '加200': 'ROI 2', '加100': 'ROI 1',
  '減300': 'ROI -3', '減200': 'ROI -2', '減100': 'ROI -1',
};
function mapAnaLabel(l) { return ANA_LABEL_DISPLAY[l] || l; }  // 未列的（加50、危險商品…）原樣回傳

/* ═══════════ 唯讀角色 UI 防線③（點擊攔截 + 視覺停用） ═══════════
 * 真正防線是資料層（①Store 閘門 ②__cloud 防護）。這裡只求體驗：
 * 讓 view 角色點動作鈕時被擋 + 提示、動作鈕看起來是灰的（決策 1：停用不隱藏）。
 * 採【允許為主 + 攔截寫入】：view 的檢視動作（切賣場/季別/排序/篩選/匯出/看帳號）一律放行，
 * 只攔明確的寫入 handler；漏網的仍由資料層擋下（不會改到資料，只是少了灰底提示）。 */
// 明確「會改資料」的 inline handler 名稱片段（不含匯出 doExport/momoExport/cupExport、不含檢視狀態 setShop/tab/filter）
const __RO_WRITE_RE = /\b(pchomeProdDiscard|generate|generateAffRpt|generateCoupang|syncToCloud|cupSyncToCloud|pchomeMasterCommit|momoOpenSyncPreview|momoConfirmSync|momoUpload|momoMoPlus(Upload|Batch|Master|CostInline|EditRecalc|AddOne|SetOtherFee|OtherFee(UseDefault|Keep)|PriceDiff|ClearPrice|AddFeeExc)|momoE001(Apply|File|Remove|Clear)|momoRecon(Pick|Generate|Store)|momoSyncFile|momoSyncApplyReactivate|momoBatchSubmit|momoDeleteProduct|momoDeleteOptlog|momoAddOptlog|momoEditOptlog|momoSaveOptlogEdit|momoMissingCostSave|momoAddPickCost|onGlobalFile|onAffFile|onCoupangFile|cupMissCostSave|onCupNoteChange|startEdit|confirmAdsEdit|startNote|submitProfitNote|_pnmEditNote|editKpi(CommonCost|MergedField)|saveAnaSettings|saveTestSettings|saveGrowthSettings|onPlatformRateChange|confirmBatchTag|openBatchTagPanel|confirmDeleteFile|openDeleteFileModal|openUserModal|deleteUser|disableUser|restoreUser|openChangePasswordModal|openBossTaskModal|_?deleteBossTask|openDailyTaskModal|deleteDailyTask|openQuickTodoModal|openBossLineConfigModal|openInsightNoteModal|openInsightSettingsModal|openScoreModal|addTodoItem|restorePlatformsBackup|openPlatformModal|saveSplitDraft|openSheetSync|confirmSheetSync|sheetSyncReload|pchomeOpenSyncPreview|pchomeConfirmSync|syncAffRptToCloud|deleteProfitNote|kpi(Books|Friday|Coupang)MissCostSave|momoMoPlusCostInlineSave|cupAnaCostSave|momoPCSave(Confirm)?|pchomePCSave(Confirm)?|pchomeAddOptlogModal|pchomeDeleteOptlog|onCupPageNoteChange|pchomeOptlogCell(Edit|Save)|pchomeOptlogPageCell(Edit|Save)|cupZeroOptlogCell(Edit|Save)|cupZeroOptlogDelete|cupPgaSave(Confirm)?|cupBuyConfirmSave|cupBuyMapSave|openAdjImport|confirmAdjImport|openInsNoteImport|confirmInsNoteImport)\b/;
// #501 第 2 塊（2026-11-19）補進來的：PChome 同步鈕（開預覽／確認）、聯盟行銷同步鈕、刪除廣告調整、
//   KPI 博客來／FriDay／酷澎補成本、MO+ 商品內嵌成本、酷澎分析卡補成本、MOMO／PChome 定價與成本的儲存（含確認那一步）、
//   PChome 優化紀錄新增與刪除。2026-11-19 再補 onCupPageNoteChange（酷澎合併商品頁外層列的調整欄，oninput 直接存）。🔴 純試算的不可以加：cupPCInput／cupPCReset／cupPCToOptlog、momoPC／pchomePC 的輸入、還原、
//   「帶入優化紀錄」（momoPCToOptlog／pchomePCToOptlog 只是預填輸入框）。
//   2026-11-19 再補 pchomeOptlogCellEdit／pchomeOptlogCellSave（PChome 總表「優化紀錄」欄：點格子開編輯、儲存鈕與 Enter 存檔）。
//   🔴 同一格的 pchomeOptlogCellOpen（共 N 筆 → 開彈窗）、pchomeOptlogCellCancel、pchomeOptlogCellDraft 是檢視／放棄／草稿，不可以加。
//   2026-11-20 再補 pchomeOptlogPageCellEdit／pchomeOptlogPageCellSave（PChome 合併商品頁外層列「優化紀錄」：替整頁新增一筆）。
//   🔴 合併商品頁的 pchomeSetPageMode（切換模式）、pchomeTogglePage（展開收合）是檢視，不可以加。
//   2026-11-27 再補 cupPgaSave／cupPgaSaveConfirm（酷澎整頁各規格視窗「儲存變更」與確認：寫共用成本表＋1 筆優化紀錄；寫法照 momoPCSave(Confirm)?）。
//   🔴 同一個視窗的 cupOpenPageAnalysis、cupPgaTab、cupPgaInput、cupPgaSel(All)、cupPgaBulkApply、cupPgaReset、cupPgaOpenSpec 是開窗／試算／還原，不可以加。
//   2026-12-17 再補 openAdjImport／confirmAdjImport（蝦皮「匯入調整建議」：開窗與確認匯入）；關窗、選檔後的預覽不加（選檔的 input[type=file] 本來就一律擋）。
//   2026-12-21 再補 pchomeProdDiscard（#608 PChome 同步預覽「放棄這台的修改，改用雲端版」：會換掉這台的商品主檔）。
// ⚠ 這是【白名單】：新功能的寫入 handler 沒加進來就【不會】被擋 —— view 角色照樣點得動、
//   照樣寫進自己的 localStorage、還會看到同步鈕亮起（本檔的三道防線只有防線②
//   __installReadonlyCloudGuard 擋得住雲端，本機那一步已經寫下去了），使用者會以為存好了。
//   淨利表「拆分試算」的寫入端只有 saveSplitDraft 一支（js/profit.js 搜 `function saveSplitDraft`）：
//   它是全檔唯一會 localStorage.setItem + _pendingSyncKeys.add 的拆分入口，
//   其餘的 splitSearch / splitSelect / splitNumInput / splitAddRow / splitRemoveRow
//   全部只動記憶體草稿與畫面，view 角色照樣可以試算（那是檢視行為，刻意放行）。
function __roIsWriteEl(el) {
  if (!el || !el.getAttribute) return false;
  if (el.matches && el.matches('input[type="file"]')) return true;
  // 檢查 onclick / oninput / onchange / onkeydown 四種 inline handler（酷澎調整欄 note 走 oninput；
  //   onkeydown＝輸入框按 Enter 直接存的那種，例：MO+ 內嵌成本、PChome 優化紀錄輸入框，#501 第 2 塊補）
  const h = (el.getAttribute('onclick') || '') + ';' + (el.getAttribute('oninput') || '') + ';' + (el.getAttribute('onchange') || '') + ';' + (el.getAttribute('onkeydown') || '');
  if (__RO_WRITE_RE.test(h)) return true;
  if (el.getAttribute('contenteditable') === 'true') return true;
  return false;
}
function __roInitUIGuard() {
  // 事件攔截（capture 階段，趕在 inline handler 之前）：click / input / change 三種
  //   click＝按鈕與可編輯格；input＝即時輸入（酷澎調整欄 note oninput）；change＝檔案上傳 input
  function __roGuardEvent(e) {
    if (!document.body.classList.contains('ro-readonly')) return;
    let el = e.target;
    for (let i = 0; el && i < 6; i++, el = el.parentElement) {
      if (__roIsWriteEl(el)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (el.matches && el.matches('input[type="file"]')) { try { el.value = ''; } catch {} }
        __roDenied();
        return;
      }
    }
  }
  document.addEventListener('click', __roGuardEvent, true);
  document.addEventListener('input', __roGuardEvent, true);
  document.addEventListener('change', __roGuardEvent, true);
  // #501 第 2 塊：輸入框按 Enter 直接存（onkeydown="if(event.key==='Enter')xxxSave(…)"）原本攔不到。
  //   只看【這個元素自己的】onkeydown、只攔 Enter：不往上找父層（免得誤擋搜尋框），Esc 等其他鍵照常。
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !document.body.classList.contains('ro-readonly')) return;
    const el = e.target;
    if (!el || !el.getAttribute || !__RO_WRITE_RE.test(el.getAttribute('onkeydown') || '')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    __roDenied();
  }, true);
  // 視覺裝飾：把寫入控制項標成灰底 + hover 提示（決策 1）；寫入輸入框直接設 readOnly（不能打字）。
  //   debounce 掃描動態渲染的內容。
  let __roDecoT = 0;
  function __roDecorate() {
    if (!document.body.classList.contains('ro-readonly')) {
      // 非唯讀（含切回 admin/staff）：清掉殘留裝飾，避免跨角色切換留下灰底 class / readOnly
      document.querySelectorAll('#view-app .ro-blocked').forEach(el => {
        el.classList.remove('ro-blocked'); el.__roMarked = false;
        if (el.__roReadonly) { el.readOnly = false; el.__roReadonly = false; }
      });
      return;
    }
    const nodes = document.querySelectorAll('#view-app [onclick], #view-app [oninput], #view-app [onchange], #view-app [onkeydown], #view-app input[type="file"], #view-app [contenteditable="true"]');
    nodes.forEach(el => {
      if (el.__roMarked) return;
      if (__roIsWriteEl(el)) {
        el.classList.add('ro-blocked');
        if (!el.title) el.title = '唯讀帳號無此權限';
        // 文字/數字輸入框（如酷澎調整欄）直接設 readOnly，view 不能打字
        if ((el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'file')) && !el.readOnly) {
          el.readOnly = true; el.__roReadonly = true;
        }
        el.__roMarked = true;
      }
    });
  }
  const obs = new MutationObserver(() => {
    clearTimeout(__roDecoT);
    __roDecoT = setTimeout(__roDecorate, 120);
  });
  const root = document.getElementById('view-app') || document.body;
  obs.observe(root, { childList: true, subtree: true });
  __roDecorate();
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', __roInitUIGuard);
} else {
  __roInitUIGuard();
}

/* ===================== window 匯流排 ===================== */
/* ═══════════ 本機空間快滿預警＋一鍵釋出空間（docs/plan-ls-space-tidy.md）═══════════
 * 量法：所有 key＋value 的字元數加總（UTF-16，跟瀏覽器算配額同單位）。只在排程與按鈕時量，不掛在任何寫入路徑上。
 * 刪除邏輯在 js/profit.js 的 __lsTidy（待同步清單、延後寫入、報表解碼都在那裡）；這裡只負責提醒與按鈕。
 * 🔴 這裡不寫雲端；同日提醒的記錄 ec.lsWarnDay 直接寫 localStorage、不經 Store（不上雲）。 */
const LS_LIMIT_KB = 5120;
const LS_WARN_RATIO = 0.85;
const LS_WARN_DAY_KEY = 'ec.lsWarnDay';
let __lsWarnShownDay = '';   // 同分頁同日不重複：ec.lsWarnDay 寫不進去（多半就是因為快滿）時，靠這個擋住每 30 分鐘重跳
// 唯讀觀測點：{ usedKB, limitKB, ratio, top:[{ key, kb }]×10 }。不以 __cloud 開頭（不被防寫防護包、不算進物件數）。
window.__lsUsage = function () {
  const r1 = x => Math.round(x * 10) / 10;
  try {
    let used = 0; const all = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); if (k == null) continue;
      const n = k.length + (localStorage.getItem(k) || '').length;
      used += n; all.push([k, n]);
    }
    all.sort((a, b) => b[1] - a[1]);
    const usedKB = r1(used / 1024);
    return { usedKB, limitKB: LS_LIMIT_KB, ratio: Math.round(used / 1024 / LS_LIMIT_KB * 1000) / 1000,
      top: all.slice(0, 10).map(([key, n]) => ({ key, kb: r1(n / 1024) })) };
  } catch (e) {
    return { usedKB: null, limitKB: LS_LIMIT_KB, ratio: null, top: [], error: String((e && e.message) || e) };
  }
};
function __lsTaipeiDay(now) {
  try {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now || new Date());
    const g = t => (p.find(x => x.type === t) || {}).value;
    return g('year') + '-' + g('month') + '-' + g('day');
  } catch (e) { return ''; }
}
// 檢查一次。opts：{ ratio（暫時改門檻，localhost 驗收用）, ignoreDay（忽略今天提醒過）}。回傳 { shown, reason, usage }，不丟錯。
window.__lsSpaceCheck = function (opts) {
  opts = opts || {};
  try {
    if (!App.currentUser) return { shown: false, reason: '沒有登入' };
    const u = window.__lsUsage();
    const th = (typeof opts.ratio === 'number') ? opts.ratio : LS_WARN_RATIO;
    if (u.ratio == null) return { shown: false, reason: '量不到', usage: u };
    if (u.ratio < th) return { shown: false, reason: '沒到門檻', usage: u };
    const today = __lsTaipeiDay();
    if (!opts.ignoreDay) {
      let saved = ''; try { saved = localStorage.getItem(LS_WARN_DAY_KEY) || ''; } catch (e) {}
      if (saved === today || __lsWarnShownDay === today) return { shown: false, reason: '今天提醒過', usage: u };
    }
    __lsWarnShownDay = today;
    try { localStorage.setItem(LS_WARN_DAY_KEY, today); } catch (e) {}   // 記不進去 ⇒ 只靠上面的記憶體旗標
    __lsWarnShow(u);
    return { shown: true, reason: '', usage: u };
  } catch (e) { return { shown: false, reason: '檢查失敗：' + ((e && e.message) || e) }; }
};
/* ═══════════ 淨利表雲端檔（app/profit）快滿提醒（#436 短期警報，拆檔完成前用）═══════════
 * 數字來自 js/firebase.js 的 window.__profitDocStats()（只用既有訂閱的快照估算，不多讀 Firestore；只有管理員才算）。
 * 只有 role==='admin' 看得到。大小或索引任一項：≥95% 紅卡（每次開站一次）；≥85% 黃卡（同一台電腦一天一次，記在 ec.profitCapWarnDay）。
 * 🔴 這裡不寫雲端；ec.profitCapWarnDay 直接寫 localStorage、不經 Store（不上雲）。 */
const PROFIT_CAP_WARN = 0.85;
const PROFIT_CAP_RED = 0.95;
const PROFIT_CAP_DAY_KEY = 'ec.profitCapWarnDay';
let __profitCapShownDay = '';      // 黃卡：ec.profitCapWarnDay 寫不進去時，靠這個做到同分頁同日一次
let __profitCapRedShown = false;   // 紅卡：每次開站（每個分頁）一次
// 檢查一次。opts：{ stats（測試用，直接給數字）, ignoreDay }。回傳 { shown, level, reason, stats }，不丟錯。
// 商品調整、優化紀錄的獨立文件（app/growth_*、app/optlog_*）門檻比 app/profit 低：這些文件會一直長，要早點知道。
const PROFIT_CAP_DOC_WARN = 0.70;
const PROFIT_CAP_DOC_RED = 0.90;
// PROFIT_CAP_DOCS_BEGIN（node 測試 scripts/cap-docs.test.cjs 會擷取這段）
// groups＝[{ map:{ key:{ratio,idxRatio,bytes,idx,…} }, name:(key,d)=>文件路徑, label:(key,d)=>畫面上的名字 }]：文件名稱與標籤由呼叫端給。
// 回 [{ name, label, ratio, idxRatio, bytes, idx, level }]，只列到門檻的文件，紅的排前面（同級照 groups 的順序）。沒有數字的（還沒訂閱到）不列。
function __profitCapDocs(groups) {
  const out = [];
  (groups || []).forEach(g => Object.keys((g && g.map) || {}).forEach(k => {
    const d = g.map[k];
    if (!d || typeof d.ratio !== 'number') return;
    const w = Math.max(d.ratio, typeof d.idxRatio === 'number' ? d.idxRatio : 0);
    const level = w >= PROFIT_CAP_DOC_RED ? 'red' : (w >= PROFIT_CAP_DOC_WARN ? 'warn' : '');
    if (level) out.push(Object.assign({}, d, { name: g.name(k, d), label: g.label(k, d), level }));
  }));
  return out.sort((a, b) => (a.level === b.level ? 0 : (a.level === 'red' ? -1 : 1)));
}
// 管理員容量提醒涵蓋的獨立文件（s＝firebase.js __profitDocStats 的結果）。2026-11-19 加 MOMO 商品主檔、洞察表資料：
//   這兩類只有「已經訂閱到的」才有數字（firebase.js capDocSnaps），沒有就不出現在提醒裡。
function __profitCapGroups(s) {
  s = s || {};
  return [
    { map: s.growth, name: k => 'app/growth_' + k, label: k => '商品調整（' + k + '）' },
    { map: s.optlog, name: k => 'app/optlog_' + k, label: k => '優化紀錄（' + k + '）' },
    { map: s.momoProducts, name: k => 'momo_products/' + k, label: (k, d) => 'MOMO 商品主檔（' + ((d && d.shop) || k) + '）' },
    { map: s.insight, name: k => 'app/insight_' + k, label: k => '洞察表資料（' + k + '）' },
  ];
}
// PROFIT_CAP_DOCS_END
function __profitCapLevel(s) {
  const main = Math.max(typeof s.ratio === 'number' ? s.ratio : 0, typeof s.idxRatio === 'number' ? s.idxRatio : 0);
  const docs = __profitCapDocs(__profitCapGroups(s));
  if (main >= PROFIT_CAP_RED || docs.some(d => d.level === 'red')) return 'red';
  if (main >= PROFIT_CAP_WARN || docs.length) return 'warn';
  return '';
}
window.__profitCapCheck = function (opts) {
  opts = opts || {};
  try {
    const u = App.currentUser;
    if (!u) return { shown: false, reason: '沒有登入' };
    if (u.role !== 'admin') return { shown: false, reason: '不是管理員' };
    const s = opts.stats || (typeof window.__profitDocStats === 'function' ? window.__profitDocStats({ compute: true }) : null);
    if (!s || typeof s.ratio !== 'number') return { shown: false, reason: '還沒有數字' };
    const worst = __profitCapLevel(s);
    if (worst === 'red') {
      if (__profitCapRedShown) return { shown: false, level: 'red', reason: '這次開站提醒過', stats: s };
      __profitCapRedShown = true;
      __profitCapShow(s, 'red');
      return { shown: true, level: 'red', reason: '', stats: s };
    }
    if (worst === 'warn') {
      const today = __lsTaipeiDay();
      if (!opts.ignoreDay) {
        let saved = ''; try { saved = localStorage.getItem(PROFIT_CAP_DAY_KEY) || ''; } catch (e) {}
        if (saved === today || __profitCapShownDay === today) return { shown: false, level: 'warn', reason: '今天提醒過', stats: s };
      }
      __profitCapShownDay = today;
      try { localStorage.setItem(PROFIT_CAP_DAY_KEY, today); } catch (e) {}
      __profitCapShow(s, 'warn');
      return { shown: true, level: 'warn', reason: '', stats: s };
    }
    return { shown: false, reason: '沒到門檻', stats: s };
  } catch (e) { return { shown: false, reason: '檢查失敗：' + ((e && e.message) || e) }; }
};
function __profitCapHide() { try { const el = document.getElementById('profit-cap-warn'); if (el) el.remove(); } catch (e) {} }
function __profitCapShow(s, level) {
  __profitCapHide();
  const pct = x => Math.round(x * 100);
  const kb = b => Math.round(b / 1024);
  const el = document.createElement('div');
  el.id = 'profit-cap-warn';
  el.className = 'ls-warn profit-cap-warn' + (level === 'red' ? ' profit-cap-warn--red' : '');
  el.setAttribute('role', level === 'red' ? 'alert' : 'status');
  const t = document.createElement('div'); t.className = 'ls-warn-title';
  const docs = __profitCapDocs(__profitCapGroups(s));
  const mainHit = Math.max(s.ratio, typeof s.idxRatio === 'number' ? s.idxRatio : 0) >= PROFIT_CAP_WARN;
  // 文案只在 app/profit 到門檻時講「淨利表雲端檔」；只有獨立文件到門檻時標題換成通用的。
  t.textContent = mainHit ? (level === 'red' ? '淨利表雲端檔快滿了' : '淨利表雲端檔空間偏高') : (level === 'red' ? '雲端文件快滿了' : '雲端文件空間偏高');
  const p = document.createElement('div'); p.className = 'ls-warn-text';
  const parts = [];
  if (mainHit) {
    const top = (s.top && s.top[0]) ? s.top[0] : null;
    let m = '淨利表雲端檔已用 ' + pct(s.ratio) + '%（約 ' + kb(s.bytes) + ' KB）';
    if (typeof s.idxRatio === 'number' && s.idxRatio >= PROFIT_CAP_WARN) m += '，索引已用 ' + pct(s.idxRatio) + '%（' + s.idx + ' 筆）';
    if (top) m += '，最大的是 ' + top.key + '（約 ' + kb(top.bytes) + ' KB）';
    parts.push(m);
  }
  docs.forEach(d => {
    let m = d.label + ' ' + d.name + ' 已用 ' + pct(d.ratio) + '%（約 ' + kb(d.bytes) + ' KB）';
    if (typeof d.idxRatio === 'number' && d.idxRatio >= PROFIT_CAP_DOC_WARN) m += '，索引已用 ' + pct(d.idxRatio) + '%（' + d.idx + ' 筆）';
    parts.push(m);
  });
  const msg = parts.join('；') + '，請通知 Keani 處理';
  p.textContent = msg;
  const a = document.createElement('div'); a.className = 'ls-warn-actions';
  const later = document.createElement('button'); later.type = 'button'; later.className = 'ls-warn-later'; later.textContent = '知道了';
  later.addEventListener('click', __profitCapHide);
  // #436 ⑤：管理員可以直接打開廣告調整一鍵封存（profit.js 要先載入）。只有 app/profit 到門檻才放：封存幫不到 growth／optlog／MOMO 商品主檔／洞察表文件。
  const go =document.createElement('button'); go.type = 'button'; go.className = 'ls-warn-go'; go.textContent = '開啟封存工具';
  go.addEventListener('click', () => {
    __profitCapHide();
    Promise.resolve(typeof window.__ensureProfit === 'function' ? window.__ensureProfit() : null)
      .then(() => { if (typeof window.openNotesArchiveTool === 'function') window.openNotesArchiveTool(); })
      .catch(e => { console.error('[淨利表雲端檔] 開啟封存工具失敗', e); });
  });
  if (mainHit) a.append(go);
  a.append(later); el.append(t, p, a);
  document.body.appendChild(el);
}
function __profitCapSchedule() {
  if (window.__profitCapInstalled) return;
  window.__profitCapInstalled = true;
  try {
    window.addEventListener('profitDocStatsReady', () => { window.__profitCapCheck(); });   // firebase.js 算完一次就檢查
    setTimeout(() => { window.__profitCapCheck(); }, 20 * 1000);                           // 登入晚於快照時，補算一次
    setInterval(() => { window.__profitCapCheck(); }, 30 * 60 * 1000);
  } catch (e) {}
}
function __lsSpaceSchedule() {
  if (window.__lsSpaceTimerInstalled) return;
  window.__lsSpaceTimerInstalled = true;
  try {
    setTimeout(() => { window.__lsSpaceCheck(); }, 20 * 1000);
    setInterval(() => { window.__lsSpaceCheck(); }, 30 * 60 * 1000);
  } catch (e) {}
}
function __lsWarnHide() { try { const el = document.getElementById('ls-warn'); if (el) el.remove(); } catch (e) {} }
function __lsWarnShow(u) {
  __lsWarnHide();
  const el = document.createElement('div');
  el.id = 'ls-warn'; el.className = 'ls-warn'; el.setAttribute('role', 'status');
  const t = document.createElement('div'); t.className = 'ls-warn-title';
  t.textContent = '這台電腦的瀏覽器空間快滿了（已用 ' + Math.round(u.ratio * 100) + '%）';
  const p = document.createElement('div'); p.className = 'ls-warn-text';
  p.textContent = '滿了之後報表會存不進這台電腦。可以按下面的按鈕安全釋出空間：只會壓縮報表、刪掉雲端已經有同一份的舊報表，不會動到沒同步的資料。';
  const a = document.createElement('div'); a.className = 'ls-warn-actions';
  const go = document.createElement('button'); go.type = 'button'; go.className = 'ls-warn-go'; go.textContent = LS_TIDY_BTN_IDLE;
  const later = document.createElement('button'); later.type = 'button'; later.className = 'ls-warn-later'; later.textContent = '稍後';
  go.addEventListener('click', () => { __lsTidyClick(go, later); });
  later.addEventListener('click', __lsWarnHide);
  a.append(go, later); el.append(t, p, a);
  document.body.appendChild(el);
}
const LS_TIDY_BTN_IDLE = '一鍵釋出空間';
const LS_TIDY_BTN_BUSY = '處理中…';
const LS_TIDY_BTN_WAIT = '正在等雲端資料…';
// 按鈕狀態：busy＝處理中、wait＝等雲端報表（profit.js __lsTidy 的 onPhase('wait-cloud')）、idle＝恢復。只換文字、disabled 與 class，不寫 inline style。
function __lsTidyBtnState(btn, other, state) {
  try {
    const on = state !== 'idle';
    btn.disabled = on; if (other) other.disabled = on;
    btn.textContent = state === 'wait' ? LS_TIDY_BTN_WAIT : (state === 'busy' ? LS_TIDY_BTN_BUSY : LS_TIDY_BTN_IDLE);
    if (btn.classList) btn.classList.toggle('ls-warn-go--waiting', state === 'wait');
  } catch (e) {}
}
async function __lsTidyClick(btn, other) {
  if (btn.disabled) return;
  __lsTidyBtnState(btn, other, 'busy');
  const before = window.__lsUsage();
  let r = null, loadErr = '';
  try {
    await window.__ensureProfit();
    if (typeof window.__lsTidy !== 'function') throw new Error('__lsTidy 不存在');
    r = await window.__lsTidy({ onPhase: p => { if (p === 'wait-cloud') __lsTidyBtnState(btn, other, 'wait'); } });
  } catch (e) { loadErr = String((e && e.message) || e); }
  finally { __lsTidyBtnState(btn, other, 'idle'); }   // 完成或失敗都恢復（卡片接著會關掉，但不留在停用狀態）
  const after = window.__lsUsage();
  __lsWarnHide();
  const show = (title, message, detail, kind) => {
    if (typeof App.showAlertModal === 'function') App.showAlertModal({ title, message, detail, kind });
    else showToast(message, kind === 'error' ? 'error' : '', 8000);
  };
  if (!r) { show('釋出空間沒有完成', '載入失敗，什麼都沒刪。請重新整理後再試一次。', loadErr, 'error'); return; }
  const freed = (before.usedKB != null && after.usedKB != null) ? Math.max(0, Math.round((before.usedKB - after.usedKB) * 10) / 10) : null;
  const pct = after.ratio != null ? Math.round(after.ratio * 100) : null;
  const lines = [];
  lines.push('已釋出 ' + (freed == null ? '?' : freed) + ' KB，現在用了 ' + (pct == null ? '?' : pct) + '%。');
  if (r.planError) lines.push('舊報表沒有清理（' + r.skippedAll + '），什麼都沒刪。');
  else if (r.skippedAll === '雲端報表還沒載入') lines.push('舊報表要等雲端資料載入完才能安全刪除：請先進「淨利表」，等報表出現後再按一次。');
  else if (r.skippedAll) lines.push('舊報表這次沒有清理：' + r.skippedAll + '。');
  const keptOld = (r.kept || []).filter(x => !/^保留期內/.test(x.reason));
  if (!r.skippedAll && keptOld.length) lines.push('有 ' + keptOld.length + ' 份舊報表因為還不能確定雲端有最新版而保留。');
  const still = after.ratio != null && after.ratio >= LS_WARN_RATIO;
  if (still) lines.push('\n還是快滿了，請通知 Keani（把這個視窗截圖給她）。');
  const detail = [
    '壓縮：' + ((r.compressed && r.compressed.done) || 0) + ' 把',
    '壓縮 MOMO 商品主檔：' + ((r.momoCompressed && r.momoCompressed.done) || 0) + ' 把',
    '刪除舊報表：' + r.deleted.length + ' 把' + (r.deleted.length ? '（' + r.deleted.map(d => d.key + ' ' + d.kb + 'KB').join('、') + '）' : ''),
    '刪除洞察表本機副本：' + r.insight.deleted.length + ' 把' + (r.insight.skippedAll ? '（' + r.insight.skippedAll + '）' : ''),
    '刪除舊版訂價表殘留：' + ((r.pricing && r.pricing.deleted.length) || 0) + ' 把' + (r.pricing && r.pricing.deleted.length ? '（' + r.pricing.deleted.map(d => d.key + ' ' + d.kb + 'KB').join('、') + '）' : ''),
    keptOld.length ? '保留：' + keptOld.map(x => x.key + '＝' + x.reason).join('；') : '',
    still ? '佔空間前 5 名：' + (after.top || []).slice(0, 5).map(x => x.key + ' ' + x.kb + 'KB').join('、') : '',
  ].filter(Boolean).join('\n');
  show(still ? '已清理，但還是快滿了' : '已釋出空間', lines.join('\n'), detail, still ? 'warn' : 'info');
}

Object.assign(window, {
  App, Store, mapAnaLabel, ANA_LABEL_DISPLAY,
  canWrite: () => !__isReadOnly(), isReadOnly: __isReadOnly,
  hashPassword, isUserActive, makeUserIdentityResolver, resolveUserIdentity, RevHist, seedData, computeScore, getQuarterScore, getUserDepts, getUserDeptLabel,
  canAccessOffice, hasOfficeFeature, trendFromQuarters,
  toDateStr, addDays, eachDay, sumDaily, getRangeDates, migratePlatforms,
  todayStr, genId, escapeHtml, showToast, fmtNTD, marketplaceBadgeHtml,
  getCategoryMeta, getCategoryItems,
  uid, DEPT_COLORS, PLATFORMS, PLATFORMS_WITH_AD_SPEND, PLATFORMS_EXCLUDED_FROM_CUTOFF, PLATFORM_MARKETPLACE, PLATFORM_DISPLAY_NAMES, platformDisplayName,
  MARKETPLACE_BADGE, MARKETPLACE_SECTIONS, marketplaceSectionOf, PLATFORM_GROUPS, OFFICE_CONFIG, OFFICE_FEATURES,
  DAILY_TASK_STATUS, DAILY_TASK_STATUS_LIST, TASK_CATEGORIES, TASK_CATEGORY_NAMES,
  TASK_CATEGORY_ALIASES,
});