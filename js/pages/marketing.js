/* js/pages/marketing.js -- methods extracted from original App, merged back via Object.assign(App, ...) */
const App = window.App;
const { Store, escapeHtml, showToast, toDateStr, addDays, todayStr } = window;

Object.assign(App, {
  renderInsightTabHtml() {
    /* 預設分類門檻（使用者可調） */
    if (!window.INSIGHT_DEFAULT_THRESHOLDS) {
      window.INSIGHT_DEFAULT_THRESHOLDS = {
        explosion: 50,    // 爆發品：成長比 > 50%
        growth: 10,       // 成長品：成長比 10% ~ 50%
        drop: -10,        // 衰退品：成長比 -10% ~ -50%
        heavyDrop: -50,   // 重跌品：成長比 < -50%
        ctrMin: 3,        // 轉換條件門檻：點擊率 > 3%
        weakConvMin: 1,   // 弱轉換：1% ~ 3%
        weakConvMax: 3,
        lowConvMin: 3,    // 轉換偏低：3% ~ 6%
        lowConvMax: 6,
      };
    }
    const INSIGHT_DEFAULT_THRESHOLDS = window.INSIGHT_DEFAULT_THRESHOLDS;

    // ============== 賣場切換 ==============
    const INSIGHT_SHOPS = ['玩樂', '好麻吉', '森之旅', '維克'];
    // 還原上次選的賣場（每台電腦記憶）
    if (!this.filter.insightShop) {
      try {
        const lastShop = localStorage.getItem('ec.insightLastShop');
        if (lastShop && INSIGHT_SHOPS.indexOf(lastShop) >= 0) this.filter.insightShop = lastShop;
      } catch {}
    }
    const currentShop = (this.filter.insightShop && INSIGHT_SHOPS.indexOf(this.filter.insightShop) >= 0)
      ? this.filter.insightShop : '玩樂';

    // 開站加速塊 1 擋板（第一道）：這家洞察表還沒載入完成 / 讀取失敗 → 只畫「載入中」「讀取失敗」，不畫上傳卡、表格（資料到了 app.js 會重畫）
    const __insBootSt = window.__insightShopState;
    if (__insBootSt && Object.prototype.hasOwnProperty.call(__insBootSt, currentShop) && __insBootSt[currentShop] !== 'ready') {
      return _insLoadingHtml(currentShop, INSIGHT_SHOPS, __insBootSt[currentShop]);
    }

    // ============== 欄位顯示控制 ==============
    // 不可隱藏：band、#、商品編號/名稱/ID
    const INSIGHT_COLS = [
      { key: 'prevPrev', label: '上上上週營收' },
      { key: 'revenue', label: '上週 / 上上週營收' },
      { key: 'growth', label: '成長率' },
      { key: 'impressions', label: '曝光次數' },
      { key: 'ctr', label: '點擊率' },
      { key: 'convRate', label: '轉換率' },
      { key: 'group', label: '大類' },
      { key: 'flow', label: '判斷結果' },
      { key: 'stock', label: '可用庫存' },
      { key: 'note', label: '調整' },
    ];
    // 第一次進入洞察表 → 把舊版共用 key 清掉（避免污染新賣場的偏好）
    // 之前是 3 家賣場共用 ec.insightPrefs，現在改成 per-shop，舊 key 留著沒意義且會誤導 fallback
    if (!window.__insightLegacyKeyCleared) {
      window.__insightLegacyKeyCleared = true;
      try { localStorage.removeItem('ec.insightPrefs'); } catch {}
    }

    // 洞察表偏好：每家賣場各自獨立，每台電腦 localStorage 記憶（不同步雲端）
    // 包：欄位顯示、大類篩選、CTR<3% 開關、排序
    // 切換賣場時自動重載對應賣場的偏好
    if (this._loadedPrefsForShop !== currentShop) {
      let saved = {};
      try {
        const raw = localStorage.getItem(`ec.insightPrefs__${currentShop}`);
        if (raw) saved = JSON.parse(raw) || {};
      } catch {}
      this.filter.insightHiddenCols = Array.isArray(saved.hiddenCols) ? saved.hiddenCols : [];
      this.filter.insightClass = Array.isArray(saved.cls) ? saved.cls : [];
      this.filter.insightCtrLow = !!saved.ctrLow;
      this.filter.insightSortKey = saved.sortKey || '';
      this.filter.insightSortDir = saved.sortDir || '';
      this._loadedPrefsForShop = currentShop;
    }
    if (!Array.isArray(this.filter.insightHiddenCols)) this.filter.insightHiddenCols = [];
    const hiddenColsArr = this.filter.insightHiddenCols;
    const hiddenCols = new Set(hiddenColsArr);
    const visCol = (k) => !hiddenCols.has(k);
    const visibleColCount = 2 + INSIGHT_COLS.filter(c => visCol(c.key)).length;

    // 一次性遷移：把舊的 ec.insightWeekly 等（玩樂的資料）搬到新 key
    this.migrateInsightDataIfNeeded();

    const sKey = (type) => `ec.insight_${currentShop}_${type}`;

    const master = Store.get(sKey('master'), null);
    const weeks = Store.get(sKey('weeks'), []) || [];   // 多週歷史，新→舊
    const perf  = Store.get(sKey('perf'), null);
    const notes = Store.get(sKey('notes'), {}) || {};
    const T = Object.assign({}, INSIGHT_DEFAULT_THRESHOLDS, Store.get('ec.insightThresholds', {}) || {});

    // 固定 slot：本週 = weeks[0]，上週 = weeks[1]
    const sales = weeks[0] || null;
    const salesPrev = weeks[1] || null;
    const compareIdx = 1; // 給 prevPrev 計算用

    const masterByCode = master?.byCode || {};
    const salesProducts = sales?.products || [];
    const prevByCode = {};
    (salesPrev?.products || []).forEach(p => { prevByCode[p.code] = p; });
    // 為了算「上上週類別」，需要上上週的上一週
    const salesPrevPrev = (compareIdx + 1 < weeks.length) ? weeks[compareIdx + 1] : null;
    const prevPrevByCode = {};
    (salesPrevPrev?.products || []).forEach(p => { prevPrevByCode[p.code] = p; });
    // 為了算「上上上週類別」，需要 weeks[3]（隱藏第四週，自動往後推留下來的）
    const salesPrevPrevPrev = (compareIdx + 2 < weeks.length) ? weeks[compareIdx + 2] : null;
    const prevPrevPrevByCode = {};
    (salesPrevPrevPrev?.products || []).forEach(p => { prevPrevPrevByCode[p.code] = p; });
    const perfByShopeeId = perf?.byShopeeId || {};

    // 把蝦皮 exclusive 的結束日（例：6/8 00:00 表示截止到 6/7）顯示成 inclusive
    const displayPeriod = (period) => {
      if (!period) return '—';
      const m = period.match(/^(\d{4})\/(\d{2})\/(\d{2})\s*[–\-—]\s*(\d{4})\/(\d{2})\/(\d{2})$/);
      if (!m) return period;
      const [, sy, sm, sd, ey, em, ed] = m;
      const endDate = new Date(+ey, +em - 1, +ed);
      endDate.setDate(endDate.getDate() - 1);
      const ny = endDate.getFullYear();
      const nm = String(endDate.getMonth() + 1).padStart(2, '0');
      const nd = String(endDate.getDate()).padStart(2, '0');
      return `${sy}/${sm}/${sd} – ${ny}/${nm}/${nd}`;
    };

    // 合併：以 sales 為主，補上 master / perf / prev / notes
    const merged = salesProducts.map(s => {
      const m = masterByCode[s.code] || null;
      const shopeeId = m?.id || '';
      const p = shopeeId ? perfByShopeeId[shopeeId] : null;
      const prev = prevByCode[s.code] || null;
      const prevPrev = prevPrevByCode[s.code] || null;
      const prevPrevPrev = prevPrevPrevByCode[s.code] || null;
      // 成長率公式：
      //   - 兩週都有營收 → (新-舊)/舊
      //   - 舊週 = 0、新週有營收 → 從零起飛，視為 Infinity（會分到爆發品）
      //   - 沒有舊週對照（新品 / 停售）→ null（不分類）
      //   - 兩邊都 0 → 0
      const calcGrowth = (curRevObj, prevRevObj) => {
        if (!prevRevObj) return curRevObj && curRevObj.revenue > 0 ? null : 0;
        const cur = curRevObj?.revenue || 0;
        const pre = prevRevObj.revenue || 0;
        if (pre > 0) return (cur - pre) / pre;
        if (cur > 0) return Infinity;
        return 0;
      };
      const growthRate = calcGrowth(s, prev);
      const prevGrowthRate = prev ? calcGrowth(prev, prevPrev) : null;
      // 上上週 vs 上上上週 → 算出「上上上週類別」用的成長率
      const prevPrevGrowthRate = prevPrev ? calcGrowth(prevPrev, prevPrevPrev) : null;
      return {
        code: s.code,
        name: s.name,
        mocbicName: m?.mocbicName || '',
        shopeeId,
        revenue: s.revenue || 0,
        prevRevenue: prev?.revenue || 0,
        prevPrevRevenue: prevPrev?.revenue || 0,
        growthRate,
        prevGrowthRate,
        prevPrevGrowthRate,
        qty: s.qty || 0,
        profit: s.profit || 0,
        stock: s.stock || 0,
        demand: s.demand || 0,
        impressions: p?.impressions || 0,
        clicks: p?.clicks || 0,
        ctr: p?.ctr || 0,
        convRate: p?.convRate || 0,
        inMaster: !!m,
        note: notes[s.code] || null,
      };
    });

    const needMasterUpdate = merged.filter(p => !p.inMaster);

    // 排序：可點欄位標題切換
    const sortKey = this.filter.insightSortKey || 'revenue';
    const sortDir = this.filter.insightSortDir || 'desc';
    // 取該商品「最新一筆調整」的日期（轉成可比較整數 YYYYMMDD）
    //   無調整紀錄 → -Infinity，desc 排序時自動掉到最後
    const latestAdjInt = (note) => {
      const adjs = note && note.adjustments;
      if (!adjs || adjs.length === 0) return -Infinity;
      let max = -Infinity;
      for (const a of adjs) {
        const n = +String(a.date || '').replace(/\D/g, '');
        if (isFinite(n) && n > max) max = n;
      }
      return max;
    };
    const sortGetters = {
      code: p => p.code || '',
      prevPrev: p => p.prevPrevRevenue || 0,
      revenue: p => p.revenue || 0,
      growth: p => (p.growthRate == null ? -Infinity : p.growthRate),
      impressions: p => p.impressions || 0,
      ctr: p => p.ctr || 0,
      convRate: p => p.convRate || 0,
      stock: p => (p.stock - p.demand),
      note: p => latestAdjInt(p.note),
    };
    const getter = sortGetters[sortKey] || sortGetters.revenue;
    const sorted = merged.slice().sort((a, b) => {
      const va = getter(a), vb = getter(b);
      let cmp;
      if (typeof va === 'string' || typeof vb === 'string') cmp = String(va).localeCompare(String(vb));
      else cmp = (va - vb);
      return sortDir === 'asc' ? cmp : -cmp;
    });

    // 大類分組色票（成長=黃 / 轉換=綠 / 下滑=橘）
    const GROUP_STYLE = {
      '成長類': { color: '#a16207', bg: '#fef9c3', band: '#eab308' },
      '下滑類': { color: '#c2410c', bg: '#ffedd5', band: '#f97316' },
      '轉換類': { color: '#15803d', bg: '#dcfce7', band: '#22c55e' },
    };
    // 由細分類標籤推大類（用於上色和分組）
    const groupOf = (label) => {
      if (!label) return null;
      if (label.indexOf('爆發品') >= 0 || label.indexOf('成長品') >= 0) return '成長類';
      if (label.indexOf('衰退品') >= 0 || label.indexOf('重跌品') >= 0) return '下滑類';
      if (label.indexOf('轉換') >= 0) return '轉換類';
      return null;
    };

    // 完整分類（用使用者設定的門檻）
    // metricsOverride 可指定 growthRate，未指定就用 p 本身（用於計算上週類別）
    // 依【玩】洞察表規則：7 分類
    //   成長類（依該期間 growth）：🟡 爆發品 > 50% / 🟨 成長品 10%~50%
    //   下滑類（依該期間 growth）：🟥 衰退品 -10%~-50% / 🔴 重跌品 < -50%
    //   轉換類（成長率落在 ±10% 中間時 fallback，皆需點擊率 > 3%）：
    //     ❎ 零轉換 = 轉換率 0%
    //     🟢 弱轉換 = 轉換率 1%~3%
    //     🟩 轉換偏低 = 轉換率 3%~6%
    //   過去週期沒有自己的轉換/點擊資料，沿用「當前」的轉換率與點擊率做 fallback 判斷（與 Sheet 母表邏輯一致）
    const classifyMetrics = (growthRate, convRate, clicks, impressions, ctr) => {
      // 同大類用相同色（成長類=黃 / 下滑類=橘 / 轉換類=綠），方便視覺分群
      const GROW = { color: '#a16207', bg: '#fef9c3' };  // 黃
      const DROP = { color: '#c2410c', bg: '#ffedd5' };  // 橘
      const CONV = { color: '#15803d', bg: '#dcfce7' };  // 綠
      if (growthRate !== null && growthRate !== undefined) {
        const g = growthRate * 100;
        if (g > T.explosion)  return { label: '🟡 爆發品', ...GROW };
        if (g >= T.growth)    return { label: '🟨 成長品', ...GROW };
        if (g < T.heavyDrop)  return { label: '🔴 重跌品', ...DROP };
        if (g <= T.drop)      return { label: '🟥 衰退品', ...DROP };
      }
      const ctrPct = (ctr || 0) * 100;
      const convPct = (convRate || 0) * 100;
      if (ctrPct > T.ctrMin) {
        if (convRate === 0)                                              return { label: '❎ 零轉換',   ...CONV };
        if (convPct >= T.weakConvMin && convPct < T.weakConvMax)         return { label: '🟢 弱轉換',   ...CONV };
        if (convPct >= T.lowConvMin && convPct <= T.lowConvMax)          return { label: '🟩 轉換偏低', ...CONV };
      }
      return null;
    };
    const classifyProduct  = (p) => classifyMetrics(p.growthRate,        p.convRate, p.clicks, p.impressions, p.ctr);
    const classifyPrev     = (p) => classifyMetrics(p.prevGrowthRate,    p.convRate, p.clicks, p.impressions, p.ctr);
    const classifyPrevPrev = (p) => classifyMetrics(p.prevPrevGrowthRate, p.convRate, p.clicks, p.impressions, p.ctr);

    // 總計
    const totalRev = sorted.reduce((s, p) => s + p.revenue, 0);
    const totalProfit = sorted.reduce((s, p) => s + p.profit, 0);
    const totalQty = sorted.reduce((s, p) => s + p.qty, 0);

    const fmt = n => (n > 0 || n < 0) ? Math.round(n).toLocaleString() : '—';
    const fmtPct = n => isFinite(n) && n > 0 ? (n * 100).toFixed(2) + '%' : '—';
    const fmtTime = (ts) => ts ? new Date(ts).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' }) : '';

    // 上傳狀態卡片（4 個：母表 / 本週銷售 / 上週銷售 / 商品表現）
    const uploadCards = [
      {
        key: 'master', label: '商品清單（母表）', icon: '📋',
        loaded: !!master, info: master ? `${Object.keys(masterByCode).length} 個編號 · ${fmtTime(master.uploadedAt)}` : '尚未上傳',
        accept: '.xlsx,.xls', inputId: 'insight-master-upload',
        hint: '一次上傳，自動分配到 3 個賣場分頁'
      },
      {
        key: 'sales', label: '上週銷售排行', icon: '💰',
        loaded: !!sales, info: sales ? `${salesProducts.length} 個編號 · ${displayPeriod(sales.period) || ''} · ${fmtTime(sales.uploadedAt)}` : '尚未上傳',
        accept: '.xlsx,.xls', inputId: 'insight-sales-upload',
        hint: '上週商品銷售（系統會依檔案週期自動歸位）'
      },
      {
        key: 'salesPrev', label: '上上週銷售排行', icon: '📅',
        loaded: !!salesPrev, info: salesPrev ? `${(salesPrev.products || []).length} 個編號 · ${displayPeriod(salesPrev.period) || ''} · ${fmtTime(salesPrev.uploadedAt)}` : '尚未上傳',
        accept: '.xlsx,.xls', inputId: 'insight-salesprev-upload',
        hint: '上上週商品銷售（成長率/類別流向用）'
      },
      {
        key: 'salesPrevPrev', label: '上上上週銷售排行', icon: '🗓️',
        loaded: !!salesPrevPrev, info: salesPrevPrev ? `${(salesPrevPrev.products || []).length} 個編號 · ${displayPeriod(salesPrevPrev.period) || ''} · ${fmtTime(salesPrevPrev.uploadedAt)}` : '尚未上傳',
        accept: '.xlsx,.xls', inputId: 'insight-salesprevprev-upload',
        hint: '上上上週商品銷售（三週對照用）'
      },
      {
        key: 'perf', label: '商品表現（蝦皮）', icon: '📊',
        loaded: !!perf, info: perf ? `${Object.keys(perfByShopeeId).length} 個商品 · ${fmtTime(perf.uploadedAt)}` : '尚未上傳',
        accept: '.xlsx,.xls', inputId: 'insight-perf-upload',
        hint: '商品ID / 曝光 / 點擊 / 轉換率（可出貨）'
      },
    ];

    // 上傳區包成浮窗，預設隱藏；點「📤 上傳檔案」按鈕才開啟
    const uploadGridHtml = `
      <div id="insight-upload-overlay" style="display:none;position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9000;align-items:center;justify-content:center;padding:24px">
        <div style="background:white;border-radius:12px;width:100%;max-width:880px;box-shadow:0 20px 60px rgba(0,0,0,.25);overflow:hidden">
          <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e5e7eb;background:#fafbfc">
            <div>
              <h3 style="margin:0;font-size:15px;font-weight:700">📤 上傳檔案</h3>
              <p style="margin:2px 0 0;font-size:12px;color:#dc2626;font-weight:700">載入最新上週銷售排行，直接拖移到上週銷售排行位置，系統會自動將檔案換位處理</p>
            </div>
            <button id="insight-upload-close" type="button" style="width:30px;height:30px;border:1px solid var(--border);background:white;border-radius:6px;font-size:14px;cursor:pointer;color:var(--text-muted)">✕</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(2, 1fr);gap:12px;padding:18px;background:#fafbfc">
            ${uploadCards.map(u => `
              <label data-drop-input="${u.inputId}" style="background:white;border:1px solid ${u.loaded ? '#10b98144' : '#e5e7eb'};border-radius:8px;padding:14px 16px;cursor:pointer;display:block;transition:border-color .12s,background-color .12s;position:relative" onmouseover="this.style.borderColor='${u.loaded ? '#10b981' : '#9ca3af'}'" onmouseout="this.style.borderColor='${u.loaded ? '#10b98144' : '#e5e7eb'}'">
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
                  <span style="font-size:18px">${u.icon}</span>
                  <span style="font-size:14px;font-weight:600;color:var(--text)">${escapeHtml(u.label)}</span>
                  ${u.loaded
                    ? `<span style="margin-left:auto;display:inline-flex;align-items:center;gap:6px">
                         <span style="font-size:11px;color:#10b981;font-weight:700">✓ 已載入</span>
                         <button type="button" data-clear-piece="${u.key}" title="清除這份" style="width:20px;height:20px;border:0;border-radius:4px;background:transparent;color:#9ca3af;font-size:13px;line-height:1;cursor:pointer;padding:0" onmouseover="this.style.background='#fee2e2';this.style.color='#dc2626'" onmouseout="this.style.background='transparent';this.style.color='#9ca3af'">✕</button>
                       </span>`
                    : '<span style="margin-left:auto;font-size:11px;color:var(--text-muted)">點此上傳</span>'
                  }
                </div>
                <div style="font-size:12px;color:var(--text-muted);line-height:1.4">${escapeHtml(u.info)}</div>
                <div style="font-size:11px;color:#cbd5e1;margin-top:3px">${escapeHtml(u.hint)}</div>
                <input type="file" id="${u.inputId}" accept="${u.accept}" style="display:none">
              </label>
            `).join('')}
            ${_insPmCardHtml(currentShop)}
          </div>
        </div>
      </div>
    `;

    // 警示：母表缺漏（精簡 chip 版，內嵌在期間列右側）
    const warningHtml = needMasterUpdate.length > 0 ? `
      <details style="position:relative;display:inline-block;margin-left:6px">
        <summary class="pill" style="padding:4px 10px;background:#fef3c7;border:1px solid #fcd34d;border-radius:7px;font-size:12px;font-weight:600;color:#92400e;list-style:none;cursor:pointer;user-select:none">⚠️ ${needMasterUpdate.length} 個商品不在母表</summary>
        <div style="position:absolute;top:32px;left:0;z-index:50;background:white;border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.12);padding:10px 14px;min-width:280px;max-width:480px;font-size:12px;color:var(--text);line-height:1.5">
          請更新母表 Excel 後重新上傳，否則這些商品<strong>無法對應到商品 ID / 蝦皮表現</strong>。
          <div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:4px">
            ${needMasterUpdate.map(p => `<button class="insight-jump-code" data-jump-code="${escapeHtml(p.code)}" style="padding:2px 8px;border:1px solid #fcd34d;background:#fef9c3;border-radius:5px;font-size:11px;font-weight:700;color:#92400e;cursor:pointer;font-family:monospace" onmouseover="this.style.background='#fde68a'" onmouseout="this.style.background='#fef9c3'">${escapeHtml(p.code)}</button>`).join('')}
          </div>
        </div>
      </details>
    ` : '';

    const fmtGrowth = (g) => {
      if (g === null || g === undefined) return '<span style="color:var(--text-muted)">—</span>';
      if (!isFinite(g)) return '<span style="color:#10b981;font-weight:700" title="從 0 起飛">↑ 新爆發</span>';
      const pct = g * 100;
      if (pct === 0) return '<span style="color:var(--text-muted)">0%</span>';
      const color = pct > 0 ? '#10b981' : '#ef4444';
      const arrow = pct > 0 ? '↑' : '↓';
      return `<span style="color:${color};font-weight:700">${arrow} ${Math.abs(pct).toFixed(0)}%</span>`;
    };

    // 細分類篩選：先計算每個分類的商品數
    const classifyOf = (p) => {
      const c = classifyProduct(p);
      return c ? c.label.replace(/^[^一-龥]+/, '').trim() : '';
    };
    const classCounts = {};
    sorted.forEach(p => {
      const c = classifyOf(p);
      if (c) classCounts[c] = (classCounts[c] || 0) + 1;
    });
    // 複選：insightClass 是已勾選的類別陣列；空陣列 / null = 全部
    // 相容舊資料：如果是字串就轉成陣列
    let selectedClasses = this.filter.insightClass;
    if (typeof selectedClasses === 'string') selectedClasses = selectedClasses === 'all' || !selectedClasses ? [] : [selectedClasses];
    if (!Array.isArray(selectedClasses)) selectedClasses = [];
    const selectedSet = new Set(selectedClasses);
    const ctrLowFilter = !!this.filter.insightCtrLow;
    let filteredSorted = selectedSet.size === 0
      ? sorted
      : sorted.filter(p => selectedSet.has(classifyOf(p)));
    if (ctrLowFilter) {
      filteredSorted = filteredSorted.filter(p => p.ctr > 0 && p.ctr < 0.03);
    }
    const ctrLowCount = sorted.filter(p => p.ctr > 0 && p.ctr < 0.03).length;

    const CLASS_PILLS = [
      { group: '下滑類', color: '#b91c1c', items: [
        { key: '重跌品', emoji: '🔴' },
        { key: '衰退品', emoji: '🟥' },
      ]},
      { group: '成長類', color: '#15803d', items: [
        { key: '爆發品', emoji: '🟡' },
        { key: '成長品', emoji: '🟨' },
      ]},
      { group: '轉換類', color: '#1d4ed8', items: [
        { key: '零轉換', emoji: '❎' },
        { key: '弱轉換', emoji: '🟢' },
        { key: '轉換偏低', emoji: '🟩' },
      ]},
    ];

    const allActive = selectedSet.size === 0;
    const ctrPillHtml = `<button class="pill ${ctrLowFilter ? 'active' : ''}" data-insight-ctr-low="${ctrLowFilter ? '0' : '1'}" title="只看點擊率 < 3% 的商品" style="padding:4px 12px;font-size:13px;border:0;${ctrLowFilter ? 'background:#f59e0b;color:white;font-weight:700' : 'background:transparent;color:'+(ctrLowCount > 0 ? '#b45309' : '#cbd5e1')+';font-weight:600'}">📉 點擊率&lt;3% ${ctrLowCount}</button>`;
    const colMenuHtml = `
      <span style="display:inline-flex;align-items:center;gap:6px;margin-left:auto">
        <details id="insight-col-menu" style="position:relative" ${this._insightColMenuOpen ? 'open' : ''}>
          <summary class="pill" style="padding:6px 12px;font-size:12px;list-style:none;cursor:pointer;user-select:none">👁 欄位 (${INSIGHT_COLS.length - hiddenCols.size}/${INSIGHT_COLS.length})</summary>
          <div style="position:absolute;top:36px;right:0;background:white;border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.12);padding:8px;min-width:180px;z-index:100">
            ${INSIGHT_COLS.map(c => `
              <label style="display:flex;align-items:center;gap:8px;padding:6px 10px;cursor:pointer;font-size:12px;border-radius:5px;user-select:none" onmouseover="this.style.background='#f3f4f6'" onmouseout="this.style.background=''">
                <input type="checkbox" data-col-toggle="${c.key}" ${visCol(c.key) ? 'checked' : ''} style="margin:0;cursor:pointer">
                <span>${escapeHtml(c.label)}</span>
              </label>
            `).join('')}
            <div style="border-top:1px solid #f3f4f6;margin:6px 0 4px"></div>
            <button id="insight-col-show-all" type="button" style="width:100%;padding:6px;border:0;background:transparent;font-size:11px;color:var(--primary);cursor:pointer;border-radius:5px;font-weight:600">顯示全部</button>
          </div>
        </details>
        <button id="insight-settings" class="pill" style="padding:6px 12px;font-size:12px">⚙ 分類門檻設定</button>
      </span>
    `;
    const classFilterPillsHtml = sorted.length > 0 ? `
      <button class="pill ${allActive ? 'active' : ''}" data-insight-class="all" style="padding:4px 12px;font-size:12px;border:0;${allActive ? 'background:var(--primary);color:white;font-weight:700' : 'background:transparent;color:var(--text-muted);font-weight:600'}">全部 ${sorted.length}</button>
      ${CLASS_PILLS.map(g => {
        const groupTotal = g.items.reduce((s, it) => s + (classCounts[it.key] || 0), 0);
        const selectedInGroup = g.items.filter(it => selectedSet.has(it.key));
        const groupActive = selectedInGroup.length > 0;
        return `
          <details class="insight-group-menu" style="position:relative">
            <summary class="pill" style="padding:4px 10px;font-size:12px;list-style:none;cursor:pointer;user-select:none;display:inline-flex;align-items:center;gap:5px;border:1px solid ${groupActive ? g.color : g.color+'44'};background:${groupActive ? g.color+'15' : 'white'};color:${g.color};font-weight:700;border-radius:99px">
              ${escapeHtml(g.group)} ${groupTotal}
              ${selectedInGroup.length > 0 ? `<span style="background:${g.color};color:white;border-radius:99px;padding:1px 6px;font-size:10px;font-weight:700">${selectedInGroup.length}</span>` : ''}
              <span style="font-size:10px;color:${g.color};opacity:.6">▾</span>
            </summary>
            <div style="position:absolute;top:32px;left:0;z-index:60;background:white;border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.12);padding:6px;display:flex;flex-direction:column;gap:4px;min-width:160px">
              ${g.items.map(it => {
                const cnt = classCounts[it.key] || 0;
                const isActive = selectedSet.has(it.key);
                return `<button class="pill" data-insight-class="${escapeHtml(it.key)}" style="padding:5px 12px;font-size:13px;border:0;text-align:left;${isActive ? 'background:'+g.color+';color:white;font-weight:700' : 'background:transparent;color:'+(cnt > 0 ? g.color : '#cbd5e1')+';font-weight:600'};border-radius:6px">${it.emoji} ${escapeHtml(it.key)} ${cnt}</button>`;
              }).join('')}
            </div>
          </details>
        `;
      }).join('')}
      ${ctrPillHtml}
      ${colMenuHtml}
    ` : '';

    const rowsHtml = filteredSorted.length === 0
      ? `<tr><td colspan="${visibleColCount}" style="padding:32px;text-align:center;color:var(--text-muted);font-size:13px">${sorted.length === 0 ? '尚未上傳銷售排行 Excel' : `沒有符合「${escapeHtml(Array.from(selectedSet).join('、') || '全部')}」的商品`}</td></tr>`
      : filteredSorted.map((p, i) => {
          const netStock = p.stock - p.demand;
          const cls = classifyProduct(p);
          const prevCls = classifyPrev(p);
          const grp = groupOf(cls?.label);
          const prevGrp = groupOf(prevCls?.label);
          const grpStyle = grp ? GROUP_STYLE[grp] : null;
          const hasNote = p.note && (p.note.text || (p.note.adjustments && p.note.adjustments.length > 0));

          // 滑鼠 hover 顯示的內容：同日合併、用「、」串、最新在上；最後加長期備註
          // 同時抓出「最新一筆」直接顯示在表格內
          let hoverPreview = '';
          let latestAdjText = '';
          let latestAdjDate = '';
          if (hasNote) {
            const lines = [];
            const adjMap = new Map();
            (p.note.adjustments || []).forEach(a => {
              const d = a.date || '';
              if (!adjMap.has(d)) adjMap.set(d, []);
              adjMap.get(d).push(a.text || '');
            });
            const sortedDates = Array.from(adjMap.keys()).sort((a, b) => b.localeCompare(a));
            sortedDates.forEach(d => lines.push(`${d}　${adjMap.get(d).join('、')}`));
            if (p.note.text) {
              if (lines.length) lines.push('────────');
              lines.push(`📌 ${p.note.text}`);
            }
            hoverPreview = lines.join('\n');
            // 最新一天的所有紀錄：用「、」串起；找最新日期 → 抓那天所有 text
            if (sortedDates.length > 0) {
              latestAdjDate = sortedDates[0];
              latestAdjText = adjMap.get(latestAdjDate).join('、');
            } else if (p.note.text) {
              latestAdjText = p.note.text;
              latestAdjDate = '📌';
            }
          } else {
            hoverPreview = '點此新增備註 / 調整紀錄';
          }

          // 流向：上上上週 → 上上週 → 上週（從舊到新；任一格沒分類就用 — 佔位，不會整欄消失）
          const prevPrevCls = classifyPrevPrev(p);
          const prevPrevGrp = groupOf(prevPrevCls?.label);
          const pill = (c) => `<span style="padding:2px 7px;border-radius:5px;background:${c.bg};color:${c.color};font-weight:700">${escapeHtml(c.label)}</span>`;
          const emptyPill = '<span style="color:var(--text-muted);font-weight:700;padding:2px 7px">—</span>';
          const arrowOf = (fromGrp, toGrp) => {
            const sameGrp = fromGrp === toGrp;
            const c = sameGrp ? '#9ca3af' : (toGrp === '下滑類' ? '#ef4444' : toGrp === '成長類' ? '#10b981' : '#3b82f6');
            return `<span style="color:${c};font-weight:700">→</span>`;
          };
          // 只要任一週有分類就顯示完整三格流向；都沒有才整欄降級成 —
          let flowHtml = '—';
          if (prevPrevCls || prevCls || cls) {
            flowHtml = `
              <div style="display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font-size:13px">
                ${prevPrevCls ? pill(prevPrevCls) : emptyPill}${arrowOf(prevPrevGrp, prevGrp)}${prevCls ? pill(prevCls) : emptyPill}${arrowOf(prevGrp, grp)}${cls ? pill(cls) : emptyPill}
              </div>`;
          }

          // 大類 chip
          const groupChip = grp
            ? `<span style="display:inline-flex;align-items:center;padding:3px 10px;border-radius:6px;background:${grpStyle.bg};color:${grpStyle.color};font-weight:700;font-size:13px;letter-spacing:.02em">${grp}</span>`
            : '<span style="color:var(--text-muted)">—</span>';

          // 列底色：大類淡色 + 缺母表覆蓋
          const bandColor = grpStyle ? grpStyle.band : 'transparent';
          const rowBg = !p.inMaster ? '#fef3c7aa' : (grpStyle ? grpStyle.bg + '40' : '');

          return `
            <tr data-product-code="${escapeHtml(p.code)}" style="border-top:1px solid #f3f4f6;background:${rowBg};transition:background-color .4s">
              <td style="padding:0;width:4px;background:${bandColor}"></td>
              <td style="padding:8px 4px 8px 8px;color:var(--text);width:1%;white-space:nowrap;text-align:left;vertical-align:top">
                <div style="display:grid;grid-template-columns:auto auto;column-gap:6px;row-gap:2px;align-items:center;justify-content:start">
                  <div style="font-weight:700;font-size:14px;line-height:1.4;font-variant-numeric:tabular-nums;white-space:nowrap">${escapeHtml(p.code)}</div>
                  <div style="font-weight:600;font-size:14px;line-height:1.4;white-space:nowrap">${escapeHtml(p.mocbicName || p.name)}</div>
                  ${p.shopeeId ? `<div></div><div style="font-size:11px;color:var(--text-muted);font-family:monospace;line-height:1.2;white-space:nowrap">ID: ${escapeHtml(p.shopeeId)}</div>` : ''}
                </div>
                ${!p.inMaster ? '<div style="font-size:10px;color:#f59e0b;font-weight:600;margin-top:4px;line-height:1.2">⚠ 需更新母表</div>' : ''}
              </td>
              ${visCol('prevPrev') ? `<td style="padding:8px 4px;text-align:left;font-size:13px;font-weight:600;color:var(--text-muted);font-variant-numeric:tabular-nums;vertical-align:top">
                ${p.prevPrevRevenue > 0 ? `NT$ ${fmt(p.prevPrevRevenue)}` : '—'}
              </td>` : ''}
              ${visCol('revenue') ? `<td style="padding:8px 4px;text-align:right;font-size:14px;font-weight:700;color:var(--text);font-variant-numeric:tabular-nums;vertical-align:top;line-height:1.4">
                NT$ ${fmt(p.revenue)}
                ${p.prevRevenue > 0 ? `<div style="font-size:13px;color:var(--text-muted);font-weight:600;margin-top:3px;line-height:1.3">上上週 ${fmt(p.prevRevenue)}</div>` : ''}
              </td>` : ''}
              ${visCol('growth') ? `<td style="padding:8px 4px;text-align:center;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;vertical-align:top">${fmtGrowth(p.growthRate)}</td>` : ''}
              ${visCol('impressions') ? `<td style="padding:8px 4px;text-align:center;font-size:14px;font-weight:600;color:var(--text-muted);font-variant-numeric:tabular-nums;vertical-align:top">${p.impressions > 0 ? fmt(p.impressions) : '—'}</td>` : ''}
              ${visCol('ctr') ? `<td style="padding:8px 4px;text-align:right;font-size:14px;color:${p.ctr > 0 && p.ctr < 0.03 ? '#ef4444' : 'var(--text-muted)'};font-variant-numeric:tabular-nums;font-weight:${p.ctr > 0 && p.ctr < 0.03 ? '700' : '600'};vertical-align:top">${fmtPct(p.ctr)}</td>` : ''}
              ${visCol('convRate') ? `<td style="padding:8px 4px;text-align:center;font-size:14px;font-weight:${p.convRate > 0 ? '700' : '500'};color:${p.convRate > 0 && p.convRate < 0.01 ? '#ef4444' : p.convRate >= 0.02 ? '#10b981' : 'var(--text-muted)'};font-variant-numeric:tabular-nums;vertical-align:top">${fmtPct(p.convRate)}</td>` : ''}
              ${visCol('group') ? `<td style="padding:8px 4px;text-align:center;font-size:13px;vertical-align:top">${groupChip}</td>` : ''}
              ${visCol('flow') ? `<td style="padding:8px 4px;text-align:center;font-size:13px;vertical-align:top">${flowHtml}</td>` : ''}
              ${visCol('stock') ? `<td style="padding:8px 4px;text-align:center;font-size:14px;color:${netStock <= 0 ? '#ef4444' : netStock < 30 ? '#f59e0b' : 'var(--text-muted)'};font-variant-numeric:tabular-nums;font-weight:${netStock <= 0 ? 700 : 600};white-space:nowrap;vertical-align:top">${fmt(netStock)} ${netStock <= 0 ? '⚠' : ''}</td>` : ''}
              ${visCol('note') ? `<td style="padding:6px 8px;vertical-align:top;min-width:140px;max-width:200px;text-align:left">
                <div data-insight-note="${escapeHtml(p.code)}" title="${escapeHtml(hoverPreview)}" style="display:flex;align-items:flex-start;gap:4px;cursor:pointer;padding:4px 6px;border-radius:5px;text-align:left;${hasNote ? 'background:#fef3c7' : ''}" onmouseover="this.style.background='${hasNote ? '#fde68a' : '#f3f4f6'}'" onmouseout="this.style.background='${hasNote ? '#fef3c7' : ''}'">
                  ${latestAdjText ? `
                    <div style="flex:1;min-width:0;line-height:1.3;text-align:left">
                      <div style="font-size:11px;color:#6366f1;font-weight:700;font-variant-numeric:tabular-nums;text-align:left">${escapeHtml(latestAdjDate)}</div>
                      <div style="font-size:13px;color:#312e81;font-weight:600;text-align:left;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-all">${escapeHtml(latestAdjText)}</div>
                    </div>
                    <span style="font-size:13px;flex-shrink:0">📝</span>
                  ` : `
                    <div style="flex:1;color:var(--text-muted);font-size:11px;text-align:left;padding:2px 0">點此新增</div>
                    <span style="font-size:13px;flex-shrink:0">📝</span>
                  `}
                </div>
              </td>` : ''}
            </tr>
          `;
        }).join('');

    return `
      <div style="background:white;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:14px 18px;border-bottom:1px solid #e5e7eb">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <h3 style="margin:0;font-size:16px;font-weight:600;letter-spacing:-.01em">營運表現洞察表 · ${escapeHtml(currentShop)}</h3>
            ${INSIGHT_SHOPS.filter(s => s !== currentShop).map(s => `
              <button class="pill" data-insight-shop="${escapeHtml(s)}" style="padding:4px 12px;font-size:12px;border:1px solid var(--border);background:white;color:var(--text-muted);font-weight:600;border-radius:99px;cursor:pointer">${escapeHtml(s)}</button>
            `).join('')}
            ${warningHtml}
          </div>
          <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
            ${sorted.length > 0 ? `
              <div style="display:flex;align-items:center;gap:28px">
                <div style="text-align:left">
                  <div style="font-size:12px;color:var(--text-muted);font-weight:600;letter-spacing:.05em">上週總營收</div>
                  <div style="font-size:20px;font-weight:700;color:var(--text);font-variant-numeric:tabular-nums;line-height:1.25;margin-top:2px">NT$ ${fmt(totalRev)}</div>
                </div>
                <div style="text-align:left">
                  <div style="font-size:12px;color:var(--text-muted);font-weight:600;letter-spacing:.05em">上週總獲利</div>
                  <div style="font-size:20px;font-weight:700;color:#10b981;font-variant-numeric:tabular-nums;line-height:1.25;margin-top:2px">NT$ ${fmt(totalProfit)}</div>
                </div>
              </div>
            ` : ''}
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <button id="insight-upload-open" class="btn-add" style="padding:6px 14px;font-size:12px">📤 上傳檔案</button>
              ${sales ? `<button id="insight-export" class="btn-add" style="padding:6px 12px;font-size:12px">⬇ 匯出 Excel</button>` : ''}
              ${_insImpBtnHtml(currentShop)}${_ins4wBtnHtml(weeks)}
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;padding:10px 18px;border-bottom:1px solid #e5e7eb;background:#fafbfc;flex-wrap:wrap">
          ${sales ? `
            <span style="font-size:12px;color:var(--text-muted);font-weight:500">上週</span>
            <span style="padding:4px 10px;background:white;border:1px solid var(--border);border-radius:7px;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums">${escapeHtml(displayPeriod(sales.period) || sales.periodKey || '—')}</span>
          ` : ''}
          ${salesPrev ? `
            <span style="font-size:12px;color:var(--text-muted);font-weight:500;margin-left:4px">上上週</span>
            <span style="padding:4px 10px;background:white;border:1px solid var(--border);border-radius:7px;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums">${escapeHtml(displayPeriod(salesPrev.period) || salesPrev.periodKey || '—')}</span>
          ` : ''}
          ${classFilterPillsHtml}
        </div>
        ${uploadGridHtml}
        <div class="table-wrap" style="max-height:calc(100vh - 280px);min-height:520px;overflow-y:auto">
          <table style="border-collapse:separate;border-spacing:0;width:100%;font-size:12px">
            <thead style="position:sticky;top:0;z-index:1;background:#f9fafb">
              <tr>
                <th style="padding:0;width:4px;border-bottom:1px solid #e5e7eb"></th>
                ${(() => {
                  // 漏斗排序圖示：active 時用實心藍漏斗 + 方向箭頭；未啟用用淡灰漏斗
                  const hasActiveSort = !!this.filter.insightSortKey;
                  const arrowFor = (k) => {
                    const active = (hasActiveSort && k === sortKey);
                    if (active) {
                      const dirArr = sortDir === 'asc' ? '↑' : '↓';
                      return `<span style="display:inline-flex;align-items:center;gap:1px;margin-left:3px;color:var(--primary);font-weight:700;font-size:11px"><svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor" style="vertical-align:-1px"><path d="M2 2h12l-4.5 6v5l-3 1.5V8L2 2z"/></svg>${dirArr}</span>`;
                    }
                    return `<span style="margin-left:3px;color:#cbd5e1;font-weight:500"><svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" style="vertical-align:-1px"><path d="M2 2h12l-4.5 6v5l-3 1.5V8L2 2z"/></svg></span>`;
                  };
                  const sortableTh = (key, label, align, extra = '') =>
                    `<th data-sort-key="${key}" title="點此選擇排序" style="padding:10px 4px;text-align:${align};font-size:13px;color:var(--text-muted);font-weight:700;border-bottom:1px solid #e5e7eb;cursor:pointer;user-select:none;${extra}">${label}${arrowFor(key)}</th>`;
                  return `<th data-sort-key="code" title="點擊排序" style="padding:10px 8px;text-align:left;font-size:13px;color:var(--text-muted);font-weight:700;border-bottom:1px solid #e5e7eb;cursor:pointer;user-select:none">商品編號 / 名稱 / ID${arrowFor('code')}</th>
                ${visCol('prevPrev') ? sortableTh('prevPrev', '上上上週營收', 'left', 'white-space:nowrap') : ''}
                ${visCol('revenue') ? sortableTh('revenue', '上週 / 上上週營收', 'right', 'white-space:nowrap') : ''}
                ${visCol('growth') ? sortableTh('growth', '成長率', 'center') : ''}
                ${visCol('impressions') ? sortableTh('impressions', '曝光次數', 'center', 'white-space:nowrap') : ''}
                ${visCol('ctr') ? sortableTh('ctr', '點擊率', 'right', 'white-space:nowrap') : ''}
                ${visCol('convRate') ? sortableTh('convRate', '轉換率', 'center') : ''}
                ${visCol('group') ? `<th style="padding:10px 4px;text-align:center;font-size:13px;color:var(--text-muted);font-weight:700;border-bottom:1px solid #e5e7eb">大類</th>` : ''}
                ${visCol('flow') ? `<th style="padding:10px 4px;text-align:center;font-size:13px;color:var(--text-muted);font-weight:700;border-bottom:1px solid #e5e7eb;white-space:nowrap">判斷結果</th>` : ''}
                ${visCol('stock') ? sortableTh('stock', '可用庫存', 'center') : ''}
                ${visCol('note') ? `<th data-sort-key="note" title="點擊依「最新調整日期」排序" style="padding:10px 6px;text-align:left;font-size:13px;color:var(--text-muted);font-weight:700;border-bottom:1px solid #e5e7eb;min-width:130px;cursor:pointer;user-select:none">調整（最新）${arrowFor('note')}</th>` : ''}`;
                })()}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  },
  parseInsightExcel(file) {
    return new Promise((resolve, reject) => {
      if (typeof XLSX === 'undefined') {
        reject(new Error('XLSX 函式庫未載入，請重新整理頁面'));
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target.result);
          const wb = XLSX.read(data, { type: 'array' });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
          if (rows.length < 2) throw new Error('Excel 沒有資料');

          // Row 0 = headers
          const headers = rows[0].map(h => String(h || '').trim());
          // Find column indexes by header name
          const idx = (name) => headers.findIndex(h => h.indexOf(name) >= 0);
          const colCode = idx('商品編號');
          const colName = idx('商品名稱');
          const colStock = idx('可用庫存');
          const colDemand = idx('需求');
          const colPrice = idx('售價');
          const colProfit = idx('獲利');
          const colQty = idx('銷售數量');

          if (colCode < 0 || colName < 0 || colPrice < 0) {
            throw new Error(`找不到必要欄位（商品編號 / 商品名稱 / 售價）。實際欄位：${headers.join(', ').slice(0, 200)}`);
          }

          // 試著從「銷售數量」欄位標題抓出期間，例如「銷售數量(202606010000~202606080000)」
          const qtyHeader = colQty >= 0 ? headers[colQty] : '';
          let period = '';
          const m = qtyHeader.match(/(\d{8})\d*~(\d{8})/);
          if (m) {
            const [, s, e] = m;
            period = `${s.slice(0,4)}/${s.slice(4,6)}/${s.slice(6,8)} – ${e.slice(0,4)}/${e.slice(4,6)}/${e.slice(6,8)}`;
          }

          const merged = {};
          for (let r = 1; r < rows.length; r++) {
            const row = rows[r];
            const code = String(row[colCode] || '').trim();
            if (!code) continue;
            const num = (i) => {
              if (i < 0) return 0;
              const v = row[i];
              if (v === '' || v == null) return 0;
              const n = +String(v).replace(/,/g, '');
              return isFinite(n) ? n : 0;
            };
            if (!merged[code]) {
              merged[code] = _insSalesNewRow(code, String(row[colName] || '').trim());   // 不存 cost（沒有讀取端，見 INS-SLIM-PURE）
            }
            // 庫存 / 需求 同商品編號各規格累加（可用庫存 = SUM(J - K) 每列）
            merged[code].stock   += num(colStock);
            merged[code].demand  += num(colDemand);
            // 營收 / 獲利 / 銷售數量 也累加（各規格獨立）
            merged[code].revenue += num(colPrice);
            merged[code].profit  += num(colProfit);
            merged[code].qty     += num(colQty);
            // 名稱以較完整版本為主
            if (!merged[code].name && row[colName]) merged[code].name = String(row[colName]).trim();
          }

          const products = Object.values(merged);
          resolve({ products, period, headers, rawRows: rows.length - 1 });
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(reader.error || new Error('讀取失敗'));
      reader.readAsArrayBuffer(file);
    });
  },
  parseInsightMasterExcel(file) {
    return new Promise((resolve, reject) => {
      if (typeof XLSX === 'undefined') return reject(new Error('XLSX 函式庫未載入'));
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
          const SHOPS = ['玩樂', '好麻吉', '森之旅', '維克'];

          // 把一個分頁解析成 byCode map（各賣場 header 不一致，用 alias 比對）
          const parseSheet = (sheetName) => {
            const ws = wb.Sheets[sheetName];
            const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
            if (rows.length < 2) return null;
            const headers = rows[0].map(h => String(h || '').trim());
            const idx = (n) => headers.findIndex(h => h.indexOf(n) >= 0);
            // 嘗試多個 alias，返回第一個找到的欄位 index
            const idxOf = (...names) => {
              for (const n of names) {
                const i = idx(n);
                if (i >= 0) return i;
              }
              return -1;
            };
            // 商品編號 alias: 「商品編號」(玩樂/森之旅) / 「商品選項貨號」(好麻吉)
            const cCode = idxOf('商品編號', '商品選項貨號', '商品貨號');
            // 商品ID 三個分頁都叫商品ID
            const cId   = idxOf('商品ID');
            // 莫筆克名稱 / 莫比克名 / 莫比克名稱：用「莫」做寬鬆比對
            const cMoc  = idxOf('莫');
            const cName = idxOf('商品名稱');
            if (cCode < 0 || cId < 0) return null;
            const byCode = {};
            for (let r = 1; r < rows.length; r++) {
              const row = rows[r];
              const code = String(row[cCode] || '').trim();
              if (!code) continue;
              byCode[code] = {
                id: String(row[cId] || '').trim(),
                name: cName >= 0 ? String(row[cName] || '').trim() : '',
                mocbicName: cMoc >= 0 ? String(row[cMoc] || '').trim() : '',
              };
            }
            return { byCode, sheet: sheetName, rawRows: rows.length - 1, headers };
          };

          // 對每個賣場，先找完整名稱對應，找不到再用第一個字找
          const shops = {};
          const matched = [];
          for (const shop of SHOPS) {
            const firstChar = shop.charAt(0);
            let target = wb.SheetNames.find(n => n.indexOf(shop) >= 0);
            if (!target) target = wb.SheetNames.find(n => n.indexOf(firstChar) >= 0);
            if (target) {
              const parsed = parseSheet(target);
              if (parsed && Object.keys(parsed.byCode).length > 0) {
                shops[shop] = parsed;
                matched.push(`${shop}（${target}）`);
              }
            }
          }

          if (Object.keys(shops).length === 0) {
            throw new Error(`找不到任何通路分頁（預期：玩樂 / 好麻吉 / 森之旅 / 維克）。實際分頁：${wb.SheetNames.join(', ')}`);
          }
          resolve({ shops, matched, allSheets: wb.SheetNames });
        } catch (err) { reject(err); }
      };
      reader.onerror = () => reject(reader.error || new Error('讀取失敗'));
      reader.readAsArrayBuffer(file);
    });
  },
  parseInsightPerfExcel(file) {
    return new Promise((resolve, reject) => {
      if (typeof XLSX === 'undefined') return reject(new Error('XLSX 函式庫未載入'));
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
          // 跨所有分頁合併（蝦皮匯出可能有「最佳表現」、「新上架」、「高潛力」等多分頁）
          const byShopeeId = {};
          let totalRows = 0;
          wb.SheetNames.forEach(sn => {
            const ws = wb.Sheets[sn];
            const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
            if (rows.length < 2) return;
            const headers = rows[0].map(h => String(h || '').trim());
            const cId = headers.findIndex(h => h === '商品ID' || h.indexOf('商品ID') === 0);
            const cImp = headers.findIndex(h => h.indexOf('曝光') >= 0);
            const cClk = headers.findIndex(h => h.indexOf('商品點擊數') >= 0 || (h.indexOf('點擊') >= 0 && h.indexOf('率') < 0));
            const cCtr = headers.findIndex(h => h.indexOf('點擊率') >= 0);
            const cConv = headers.findIndex(h => h === '轉換率 (可出貨訂單)' || (h.indexOf('轉換率') >= 0 && h.indexOf('可出貨') >= 0));
            if (cId < 0) return;
            const parseNum = (v) => {
              if (v === '' || v == null || v === '-') return 0;
              const s = String(v).replace(/,/g, '').replace('%', '').trim();
              const n = +s;
              if (!isFinite(n)) return 0;
              // 點擊率/轉換率 在 Excel 是 "4.18%" 字串 → 0.0418
              return s.indexOf('.') >= 0 || String(v).indexOf('%') >= 0
                ? (String(v).indexOf('%') >= 0 ? n / 100 : n)
                : n;
            };
            for (let r = 1; r < rows.length; r++) {
              const row = rows[r];
              const id = String(row[cId] || '').trim();
              if (!id || id === '-') continue;
              // 篩選：必須要有實際數值（曝光 > 0 或 點擊 > 0）
              const imp = cImp >= 0 ? parseNum(row[cImp]) : 0;
              const clk = cClk >= 0 ? parseNum(row[cClk]) : 0;
              if (imp === 0 && clk === 0) continue;
              // 同一 ID 可能在多分頁重複出現，取最大值；不存商品名稱（沒有讀取端，見 INS-SLIM-PURE）
              byShopeeId[id] = _insPerfEntry(byShopeeId[id], imp, clk,
                cCtr >= 0 ? parseNum(row[cCtr]) : null, cConv >= 0 ? parseNum(row[cConv]) : null);
              totalRows++;
            }
          });
          resolve({ byShopeeId, rawRows: totalRows });
        } catch (err) { reject(err); }
      };
      reader.onerror = () => reject(reader.error || new Error('讀取失敗'));
      reader.readAsArrayBuffer(file);
    });
  },
  // ── 蝦皮「整月商品表現」（通路健檢算動銷率用，跟上面週報用的 parseInsightPerfExcel 無關）──
  //   下面兩支是純函式：不碰 window、DOM、Store，也不用 this。

  // 從檔名判斷是不是一整個月。例：parentskudetail.20261001_20261031 (2).xlsx → { month:'2026-10', from:'2026-10-01', to:'2026-10-31' }
  //   不符合回 { error:'白話原因' }。蝦皮的檔案內容裡沒有期間，只能靠檔名。
  insPerfMonthPeriodFromName(fileName) {
    const m = /(\d{8})_(\d{8})/.exec(String(fileName == null ? '' : fileName));
    if (!m) return { error: '檔名裡找不到期間' };
    const parse = s => ({ y: +s.slice(0, 4), m: +s.slice(4, 6), d: +s.slice(6, 8) });
    const a = parse(m[1]), b = parse(m[2]);
    const lastDay = (y, mo) => new Date(y, mo, 0).getDate();   // mo 是 1～12：下個月第 0 天＝這個月最後一天（閏年自動對）
    const real = x => x.m >= 1 && x.m <= 12 && x.d >= 1 && x.d <= lastDay(x.y, x.m);
    const p2 = n => String(n).padStart(2, '0');
    const label = x => `${x.y}/${p2(x.m)}/${p2(x.d)}`;
    const range = `${label(a)}–${a.y === b.y ? `${p2(b.m)}/${p2(b.d)}` : label(b)}`;
    if (!real(a) || !real(b)) return { error: `檔名裡的期間不是有效日期：${m[1]}_${m[2]}` };
    if (a.y !== b.y || a.m !== b.m || a.d !== 1 || b.d !== lastDay(b.y, b.m)) return { error: `檔名裡的期間不是一整個月：${range}` };
    const ym = `${a.y}-${p2(a.m)}`;
    return { month: ym, from: `${ym}-01`, to: `${ym}-${p2(b.d)}` };
  },

  // 輸入各分頁的二維陣列（XLSX.utils.sheet_to_json(ws, { header:1, defval:'' })），找出有狀態欄的分頁（實測是「最佳表現商品」，其他分頁沒有狀態欄），只算商品列。
  //   輸出 { items:{ 商品ID:[狀態碼, 數量] }, counts:{ products, normal, soldNormal, soldAll, byStatus:{ 狀態原文:n } }, dupIds, headerOk:true }；
  //   缺欄位或沒有商品列回 { error }，不丟例外。
  //   商品列＝「商品規格ID」是 - 或空白（規格列放的是數字 ID）。不能加總規格列：實測商品列的數量合計比規格列大（192,631 比 168,271）。
  //   數量＝「數量(全部訂單)」。狀態碼：正常 N、未上架 U、已刪除 D、已違規 B；其他狀態存原文。動銷率分母＝normal、分子＝soldNormal。
  //   同一商品 ID 重複出現：數量取大、狀態用第一次出現的、dupIds 記重複幾次（實測沒有重複；取大同 parseInsightPerfExcel 的做法）。
  insPerfMonthFromRows(sheets) {
    const STATUS_CODE = { '正常': 'N', '未上架': 'U', '已刪除': 'D', '已違規': 'B' };
    const NEED = { id: '商品ID', status: '商品當前狀態', variant: '商品規格ID', qty: '數量(全部訂單)' };
    const clean = v => String(v == null ? '' : v).trim();
    const headerKey = v => clean(v).replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');
    const list = Array.isArray(sheets) ? sheets : (sheets && typeof sheets === 'object' ? Object.values(sheets) : []);
    let rows = null, cols = null, best = null;
    for (const r of list) {
      if (!Array.isArray(r) || !Array.isArray(r[0])) continue;
      const hs = r[0].map(headerKey), c = {}, missing = [];
      Object.keys(NEED).forEach(k => { c[k] = hs.indexOf(NEED[k]); if (c[k] < 0) missing.push(NEED[k]); });
      if (!missing.length) { rows = r; cols = c; break; }
      if (!best || missing.length < best.missing.length) best = { missing, headers: r[0].map(clean) };
    }
    if (!rows) {
      if (!best) return { error: '檔案裡沒有任何資料' };
      return { error: `缺少欄位：${best.missing.join('、')}（表頭實際是：${best.headers.join('、')}）` };
    }
    const qtyOf = v => { const n = Number(clean(v).replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };   // "-"、空白都當 0
    const items = {}, statusOf = {};
    let dupIds = 0;
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      const variant = clean(row[cols.variant]);
      if (variant !== '-' && variant !== '') continue;   // 規格列
      const id = clean(row[cols.id]);
      if (!id || id === '-') continue;
      const qty = qtyOf(row[cols.qty]);
      if (Object.prototype.hasOwnProperty.call(items, id)) { dupIds++; items[id][1] = Math.max(items[id][1], qty); continue; }
      const status = clean(row[cols.status]);
      statusOf[id] = status;
      items[id] = [Object.prototype.hasOwnProperty.call(STATUS_CODE, status) ? STATUS_CODE[status] : status, qty];
    }
    const ids = Object.keys(items);
    if (!ids.length) return { error: '表頭正確，但找不到任何商品列（「商品規格ID」是 - 的列）' };
    const counts = { products: ids.length, normal: 0, soldNormal: 0, soldAll: 0, byStatus: {} };
    ids.forEach(id => {
      const st = statusOf[id], sold = items[id][1] > 0, key = st || '(空白)';
      counts.byStatus[key] = (counts.byStatus[key] || 0) + 1;
      if (sold) counts.soldAll++;
      if (st === '正常') { counts.normal++; if (sold) counts.soldNormal++; }
    });
    return { items, counts, dupIds, headerOk: true };
  },

  // 整月商品表現：SheetJS 讀法同 parseInsightPerfExcel，回各分頁的二維陣列（只讀，不判斷內容）
  insPerfMonthReadSheets(file) {
    return new Promise((resolve, reject) => {
      if (typeof XLSX === 'undefined') return reject(new Error('XLSX 函式庫未載入'));
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
          resolve(wb.SheetNames.map(sn => XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' })));
        } catch (err) { reject(err); }
      };
      reader.onerror = () => reject(reader.error || new Error('讀取失敗'));
      reader.readAsArrayBuffer(file);
    });
  },

  // 整月商品表現上傳：檔名、內容檢查 → 讀舊資料 → 確認窗 → insPerfMonthSave。任何一步失敗都只在卡片上顯示，不寫入。
  //   🔴 確認窗點背景關掉時 openModal 不呼叫 onCancel（Promise 不會 resolve），所以「處理中」旗標只包寫入那一段（insPerfMonthSave），等確認時不佔用，下一次上傳才不會卡死。
  async insPerfMonthUpload(file, shop) {
    const say = (text, kind) => _insPmSetMsg(shop, text, kind);
    if (this.isReadOnly()) { say('檢視帳號為唯讀，不能上傳', 'err'); showToast('檢視帳號為唯讀，不能上傳', 'error'); return; }
    if (_insPm.busy) { showToast('上一份還在存，請稍候', 'error'); return; }
    // 擋板（第二道）：母表重疊率要用這家的洞察表母表 → 要載入完成（不然會誤報「母表重疊率低」）
    { const rm = _insReadyMsg(window.__insightShopState || null, [shop]); if (rm) { say(rm, 'err'); showToast(rm, 'error'); return; } }
    const be = window.__cloudShopeePerf;
    if (!be) { say('雲端還沒連上，請重新整理後再試', 'err'); return; }
    const period = this.insPerfMonthPeriodFromName(file && file.name);
    if (period.error) { say(period.error, 'err'); return; }
    say('讀取中…', '');
    let parsed, old;
    try {
      parsed = this.insPerfMonthFromRows(await this.insPerfMonthReadSheets(file));
    } catch (err) { console.error('[整月商品表現] 解析失敗', err); say(`解析失敗：${err.message}`, 'err'); return; }
    if (parsed.error) { say(parsed.error, 'err'); return; }
    try {
      old = _insPmSnapData(await be.getDoc(shop, period.month));
    } catch (err) { console.error('[整月商品表現] 讀舊資料失敗', err); say(`讀不到雲端現有資料，沒有存檔：${err.message}`, 'err'); return; }
    say('', '');
    const overlap = _insPmOverlap(parsed.items, Store.get(`ec.insight_${shop}_master`, null));
    const ok = await new Promise((resolve) => {
      this.openModal({
        title: '📥 確認上傳整月商品表現',
        width: '460px',
        bodyHtml: _insPmConfirmHtml(shop, period, parsed, overlap, old),
        saveLabel: '確認寫入',
        cancelLabel: '取消',
        onSave: () => { resolve(true); return true; },
        onCancel: () => resolve(false),
      });
    });
    if (ok) await this.insPerfMonthSave(shop, period, file.name, parsed, old);
  },

  // 整月商品表現寫入：一次 setMonth 整份覆蓋 → 讀回比對 counts 與 items 筆數。不是 { ok:true }、丟錯、讀回不一致都不算成功。
  async insPerfMonthSave(shop, period, fileName, parsed, old) {
    const say = (text, kind) => _insPmSetMsg(shop, text, kind);
    if (this.isReadOnly()) { say('檢視帳號為唯讀，不能上傳', 'err'); showToast('檢視帳號為唯讀，不能上傳', 'error'); return false; }
    if (_insPm.busy) { showToast('上一份還在存，請稍候', 'error'); return false; }
    const be = window.__cloudShopeePerf, me = this.currentUser || {}, itemN = Object.keys(parsed.items).length;
    const payload = {
      schema: 1, shop, month: period.month, from: period.from, to: period.to, fileName,
      items: parsed.items, counts: parsed.counts,
      uploadedAt: Date.now(), uploadedBy: me.username || '', uploadedByName: me.name || '',
      prev: _insPmPrevOf(old),
    };
    const fail = (text, step, extra) => {
      console.error('[整月商品表現] 存檔失敗', { step, shop, month: period.month, fileName, counts: parsed.counts, itemN, uploadedAt: payload.uploadedAt, prev: payload.prev, ...extra });
      say(text, 'err');
      showToast(text, 'error');
      return false;
    };
    _insPm.busy = true;
    say('存檔中…', '');
    try {
      let w;
      try { w = await be.setMonth(shop, period.month, payload); }
      catch (err) { return fail(`寫入失敗，沒有存進雲端：${err.message}`, 'setMonth', { error: String(err) }); }
      if (!(w && w.ok)) return fail('這次沒有寫進雲端（目前是防寫或唯讀狀態）', 'blocked', { result: w === undefined ? 'undefined' : w });
      let back;
      try { back = _insPmSnapData(await be.getDoc(shop, period.month)); }
      catch (err) { return fail(`已送出寫入，但讀不回來確認：${err.message}。請重新整理後再確認一次`, 'readback', { error: String(err) }); }
      const backN = back && back.items ? Object.keys(back.items).length : -1;
      if (!back || back.uploadedAt !== payload.uploadedAt || backN !== itemN || _insPmStable(back.counts) !== _insPmStable(parsed.counts)) {
        return fail('寫入後讀回來的內容對不上，請重新整理後再確認一次', 'mismatch', { backCounts: back && back.counts, backItemN: backN, backUploadedAt: back && back.uploadedAt });
      }
      const c = parsed.counts, text = `已存：${shop} ${period.month.replace('-', '/')} 動銷率 ${_insPmRate(c)}（${c.soldNormal}／${c.normal}）`;
      say(text, 'ok');
      showToast(text, 'success');
      // 通知健檢與淨利表清掉這一格的快取（只有讀回比對成功才走到這裡）。通知失敗不影響「已存」。
      try { window.dispatchEvent(new CustomEvent('shopee-perf-saved', { detail: { shop, month: period.month } })); } catch (e) { console.warn('[整月商品表現] 更新通知失敗', e); }
      return true;
    } finally { _insPm.busy = false; }
  },
  migrateInsightDataIfNeeded() {
    if (Store.get('ec.insightMigrated', false)) return;
    const oldWeekly = Store.get('ec.insightWeekly', null);
    const oldPrev   = Store.get('ec.insightWeeklyPrev', null);
    const oldMaster = Store.get('ec.insightMaster', null);
    const oldPerf   = Store.get('ec.insightPerf', null);
    const oldNotes  = Store.get('ec.insightNotes', null);

    const mkPeriodKey = (p) => (p || '').replace(/[^0-9]/g, '').slice(0, 16) || `legacy-${Date.now()}`;
    const weeks = [];
    if (oldWeekly && oldWeekly.products) {
      weeks.push({
        products: oldWeekly.products,
        period: oldWeekly.period || '',
        periodKey: mkPeriodKey(oldWeekly.period),
        rawRows: oldWeekly.rawRows || 0,
        uploadedAt: oldWeekly.uploadedAt || Date.now(),
        uploadedBy: oldWeekly.uploadedBy || '',
      });
    }
    if (oldPrev && oldPrev.products) {
      weeks.push({
        products: oldPrev.products,
        period: oldPrev.period || '',
        periodKey: mkPeriodKey(oldPrev.period) + '-prev',
        rawRows: 0,
        uploadedAt: oldPrev.archivedFrom || oldPrev.archivedAt || Date.now(),
        uploadedBy: '',
      });
    }
    if (weeks.length)  Store.set('ec.insight_玩樂_weeks', weeks);
    if (oldMaster)     Store.set('ec.insight_玩樂_master', oldMaster);
    if (oldPerf)       Store.set('ec.insight_玩樂_perf', oldPerf);
    if (oldNotes)      Store.set('ec.insight_玩樂_notes', oldNotes);
    Store.set('ec.insightMigrated', true);
  },
  bindInsightTab() {
    // 確定當前賣場
    const INSIGHT_SHOPS = ['玩樂', '好麻吉', '森之旅', '維克'];
    const currentShop = (this.filter.insightShop && INSIGHT_SHOPS.indexOf(this.filter.insightShop) >= 0)
      ? this.filter.insightShop : '玩樂';
    const sKey = (type) => `ec.insight_${currentShop}_${type}`;

    // 賣場切換 pills
    document.querySelectorAll('[data-insight-shop]').forEach(btn => {
      btn.addEventListener('click', () => {
        const shop = btn.dataset.insightShop;
        if (shop === currentShop) return;
        _ins4wCancel();   // 等待中的「匯出四週資料」取消
        this.filter.insightShop = shop;
        this.filter.insightCompare = ''; // 切賣場時重置對照週
        // ⚠️ 不要呼叫 _persistInsightPrefs()：此刻 filter 還是「舊賣場」的設定，
        // 寫下去會把舊賣場偏好誤存到新賣場的 key。
        // 只記下「最後選的賣場」即可；render() 會自動載入新賣場的偏好。
        try { localStorage.setItem('ec.insightLastShop', shop); } catch {}
        this.render();
      });
    });

    // 對照週切換
    const cmpPick = document.getElementById('insight-compare-pick');
    if (cmpPick) {
      cmpPick.addEventListener('change', (e) => {
        this.filter.insightCompare = e.target.value;
        this.render();
      });
    }

    // 上傳中視覺反饋：選好檔案後立刻在卡片上覆蓋 spinner，讓使用者知道有反應
    // render() 重建卡片時遮罩會自然消失；只有 error 路徑需要手動移除
    const showUploadingOverlay = (inputId) => {
      const input = document.getElementById(inputId);
      if (!input) return;
      const label = input.closest('label');
      if (!label || label.querySelector('.__upload-overlay')) return;
      const overlay = document.createElement('div');
      overlay.className = '__upload-overlay';
      overlay.style.cssText = 'position:absolute;inset:0;background:rgba(255,255,255,.94);border-radius:8px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:12px;font-weight:700;color:#5b5fcf;z-index:10;pointer-events:none';
      overlay.innerHTML = '<div class="spin"></div><span>上傳中…</span>';
      label.appendChild(overlay);
    };
    const hideUploadingOverlay = (inputId) => {
      const input = document.getElementById(inputId);
      if (!input) return;
      const label = input.closest('label');
      if (!label) return;
      const overlay = label.querySelector('.__upload-overlay');
      if (overlay) overlay.remove();
    };

    // 上傳前二次確認：顯示檔名 + 目標位置，使用者按「確認寫入」才會真的處理
    const confirmUpload = (cardLabel, file, input, noteHtml) => new Promise((resolve) => {
      // 視窗一開就清空：點背景關掉不會走 onCancel，沒清的話再選同一份檔不會觸發 change（#625）。file 已經拿在手上，清了不影響後面讀取。
      if (input) input.value = '';
      const size = file && file.size ? `${(file.size / 1024).toFixed(0)} KB` : '';
      this.openModal({
        title: '📥 確認寫入',
        width: '420px',
        bodyHtml: `
          <div style="font-size:13px;line-height:1.6;color:var(--text)">
            即將寫入這份檔案：
            <div style="margin-top:8px;padding:10px 12px;background:var(--bg);border-radius:7px;border-left:3px solid var(--primary)">
              <div style="font-size:11px;color:var(--text-muted);font-weight:600;letter-spacing:.05em">${escapeHtml(cardLabel)}</div>
              <div style="font-size:13px;font-weight:700;color:var(--text);margin-top:2px;word-break:break-all">${escapeHtml(file?.name || '')}</div>
              ${size ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px">${size}</div>` : ''}
            </div>
            ${noteHtml || `<div style="margin-top:10px;padding:8px 10px;background:#fef3c7;border-left:3px solid #f59e0b;border-radius:6px;font-size:11px;color:#92400e;line-height:1.5">
              ⚠️ 上週銷售排行會自動往後推位；其他類型直接覆蓋舊資料。
            </div>`}
          </div>
        `,
        saveLabel: '確認寫入',
        cancelLabel: '取消',
        onSave: () => { resolve(true); return true; },
        onCancel: () => resolve(false),
      });
    });

    // 商品母表上傳：一次解析 3 個分頁，自動分配到各賣場
    const masterInput = document.getElementById('insight-master-upload');
    if (masterInput) {
      masterInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        // 擋板（第二道）：母表合併要讀 4 家的舊母表 → 4 家都要載入完成
        if (_insReadyBlocked(INSIGHT_SHOPS, masterInput)) return;
        const ok = await confirmUpload('商品清單（母表）— 三個賣場共用', file, masterInput);
        if (!ok) return;
        showUploadingOverlay('insight-master-upload');
        try {
          const { shops, matched } = await this.parseInsightMasterExcel(file);
          const now = Date.now();
          const uploadedBy = this.currentUser?.username || '';
          let totalProducts = 0;
          let totalNew = 0;
          let totalUpdated = 0;
          const writes = [];   // 先把四個通路要寫的內容都算好、全部過單檔上限預檢，才開始寫（有一個超過就全部不寫）
          Object.keys(shops).forEach(shopName => {
            const data = shops[shopName];
            // 合併式更新：保留舊母表的所有商品，新檔案的同編號會覆蓋（更新最新資料），新編號則加入
            const prevMaster = Store.get(`ec.insight_${shopName}_master`, null);
            const prevByCode = (prevMaster && prevMaster.byCode) ? prevMaster.byCode : {};
            const mergedByCode = { ...prevByCode };
            const incomingByCode = data.byCode || {};
            let newCount = 0, updatedCount = 0;
            Object.keys(incomingByCode).forEach(code => {
              if (prevByCode[code]) updatedCount++;
              else newCount++;
              mergedByCode[code] = incomingByCode[code];
            });
            const mergedData = {
              ...data,
              byCode: mergedByCode,
              uploadedAt: now,
              uploadedBy,
            };
            writes.push({ shop: shopName, key: `ec.insight_${shopName}_master`, value: mergedData });
            totalProducts += Object.keys(mergedByCode).length;
            totalNew += newCount;
            totalUpdated += updatedCount;
          });
          _insReadyGate(INSIGHT_SHOPS);   // 🛡 洞察表要載入完成（上面 prevMaster 才是真的舊母表）
          _insDocCapGuardAll(writes);   // 🛡 超過 95% ⇒ throw（下面 catch 顯示原句），一個通路都不寫
          writes.forEach(w => Store.set(w.key, w.value));
          const diffMsg = (totalNew > 0 || totalUpdated > 0)
            ? `（新增 ${totalNew}、更新 ${totalUpdated}）`
            : '';
          showToast(`商品清單已合併到 ${matched.length} 個賣場：${matched.join('、')} · 共 ${totalProducts} 個商品${diffMsg}`, 'success');
          this.render();
        } catch (err) {
          console.error(err);
          hideUploadingOverlay('insight-master-upload');
          showToast(_insUploadErrMsg(err), 'error');
        } finally {
          masterInput.value = '';
        }
      });
    }

    // 銷售排行 — 固定 slot：本週寫到 weeks[0]，上週寫到 weeks[1]，不排序、不會跑掉
    const wireSalesUpload = (inputId, slotIdx, slotLabel) => {
      const input = document.getElementById(inputId);
      if (!input) return;
      input.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const cardLabel = `${currentShop} · ${slotLabel}`;
        // 擋板（第二道）：每週銷售要讀舊的 weeks 往後推 → 目前通路要載入完成
        if (_insReadyBlocked([currentShop], input)) return;
        const ok = await confirmUpload(cardLabel, file, input);
        if (!ok) return;
        showUploadingOverlay(inputId);
        try {
          const result = await this.parseInsightExcel(file);
          const periodKey = (result.period || '').replace(/[^0-9]/g, '').slice(0, 16) || `wk-${Date.now()}`;
          const newEntry = {
            products: result.products,
            period: result.period,
            periodKey,
            rawRows: result.rawRows,
            uploadedAt: Date.now(),
            uploadedBy: this.currentUser?.username || '',
          };
          // 「上週」換成別的一週時自動往後推，最多 4 週（weeks[3] 沒有上傳卡片，用來算「上上上週」的分類）；每週的曝光（perfPack）跟著那一週走
          const { weeks, shifted } = insWpSalesPlan(Store.get(sKey('weeks'), []) || [], slotIdx, newEntry, Store.get(sKey('perf'), null));
          // 舊版上傳留下的每列 cost 一起拿掉（一次上傳就清掉 4 週；不改到記憶體裡原本那幾週的物件）
          const slimWeeks = _insWeeksStripCost(weeks);
          _insReadyGate([currentShop]);   // 🛡 洞察表要載入完成（上面讀的 weeks 才是真的舊資料）
          _insDocCapGuard(currentShop, sKey('weeks'), slimWeeks);   // 🛡 單檔上限預檢：超過就 throw、不寫
          Store.set(sKey('weeks'), slimWeeks);
          const shiftMsg = shifted ? '（上上週/上上上週已自動往後推）' : '';
          showToast(`${currentShop} · ${slotLabel}已上傳（${result.products.length} 個商品 · ${result.period}）${shiftMsg}`, 'success');
          this.render();
        } catch (err) {
          console.error(err);
          hideUploadingOverlay(inputId);
          showToast(_insUploadErrMsg(err), 'error');
        } finally {
          input.value = '';
        }
      });
    };
    wireSalesUpload('insight-sales-upload', 0, '上週銷售排行');
    wireSalesUpload('insight-salesprev-upload', 1, '上上週銷售排行');
    wireSalesUpload('insight-salesprevprev-upload', 2, '上上上週銷售排行');

    // 商品表現
    const perfInput = document.getElementById('insight-perf-upload');
    if (perfInput) {
      perfInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (_insReadyBlocked([currentShop], perfInput)) return;   // 擋板（第二道）
        // 先判斷這份是哪一週、要存到哪裡（規則在 INS-WP-PURE）；存不進去的在這裡就擋下
        const period = insWpFilePeriod(file.name, Date.now());
        const planNow = () => insWpPerfPlan(Store.get(sKey('weeks'), []) || [], Store.get(sKey('perf'), null), period);
        const plan = planNow();
        if (plan.kind === 'block') { showToast(plan.text, 'error', 10000); perfInput.value = ''; return; }
        // 先讀檔、比對是不是這個通路的（規則在 INS-WP-PURE insWpShopCheck）：確定是別家的直接擋下，看不出是哪家的在確認視窗標紅
        showUploadingOverlay('insight-perf-upload');
        let result, check;
        try {
          result = await this.parseInsightPerfExcel(file);
          if (!Object.keys(result.byShopeeId).length) throw _insStopErr('這份檔案沒有讀到任何商品，沒有寫入');
          const masters = {};
          INSIGHT_SHOPS.forEach(s => { masters[s] = Store.get(`ec.insight_${s}_master`, null); });
          check = insWpShopCheck(Object.keys(result.byShopeeId), masters, currentShop);
          // 用要按掉的視窗，不用幾秒就消失的 toast：2026-12-28 傳錯通路時畫面只是空白，被當成系統壞掉
          if (check.kind === 'block') {
            perfInput.value = '';
            this.showAlertModal({ title: '傳錯通路，沒有寫入', message: check.text, detail: `檔名：${file.name}`, kind: 'error' });
            return;
          }
        } catch (err) {
          console.error(err);
          showToast(_insUploadErrMsg(err), 'error', 10000);
          perfInput.value = '';
          return;
        } finally {
          hideUploadingOverlay('insight-perf-upload');
        }
        const warnHtml = check.kind === 'warn' ? `<div class="ins-pm-warn ins-wp-shop-warn">${escapeHtml(check.text)}</div>` : '';
        const ok = await confirmUpload(`${currentShop} · 商品表現（蝦皮）`, file, perfInput, warnHtml + _insWpPlanHtml(plan));
        if (!ok) return;
        showUploadingOverlay('insight-perf-upload');
        try {
          _insReadyGate([currentShop]);   // 🛡 洞察表要載入完成
          if (JSON.stringify(planNow()) !== JSON.stringify(plan)) throw _insStopErr('確認的時候雲端資料剛好有更新，這次沒有寫入，請再上傳一次');
          const perfValue = {
            ...result,
            from: period.from, to: period.to, fileName: file.name,
            uploadedAt: Date.now(),
            uploadedBy: this.currentUser?.username || '',
          };
          const next = insWpPerfApply(Store.get(sKey('weeks'), []) || [], Store.get(sKey('perf'), null), plan, perfValue);
          const writes = [];
          if (next.weeks) writes.push({ shop: currentShop, key: sKey('weeks'), value: next.weeks });
          if (next.perf) writes.push({ shop: currentShop, key: sKey('perf'), value: next.perf });
          _insDocCapGuardAll(writes);   // 🛡 單檔上限預檢：兩個欄位都換掉之後的大小；超過就 throw、兩個都不寫
          writes.forEach(w => Store.set(w.key, w.value));
          showToast(`「${currentShop} · 商品表現」已上傳（${Object.keys(result.byShopeeId).length} 個商品 · ${plan.label}）`, 'success');
          this.render();
        } catch (err) {
          console.error(err);
          hideUploadingOverlay('insight-perf-upload');
          showToast(_insUploadErrMsg(err), 'error');
        } finally {
          perfInput.value = '';
        }
      });
    }

    // 整月商品表現（健檢用）：通路一律用目前洞察表正在看的 currentShop，不另外選。流程見 insPerfMonthUpload。
    const perfMonthInput = document.getElementById('insight-perfmonth-upload');
    if (perfMonthInput) {
      perfMonthInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        perfMonthInput.value = '';   // 馬上清空：確認窗點背景關掉時流程不會往下走，要能重選同一份檔案
        this.insPerfMonthUpload(file, currentShop);
      });
    }

    // 個別清除按鈕（每張上傳卡的小 ✕）— 使用 document 級事件代理，避免重繪後綁定失效
    if (!this._clearPieceBound) {
      this._clearPieceBound = true;
      document.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-clear-piece]');
        if (!btn) return;
        // 只在洞察表頁時處理
        if (this.route !== 'office-d1-insight') return;
        // 卡片是 <label>，點 ✕ 會冒泡觸發 file input 開啟，要擋掉
        e.preventDefault();
        e.stopPropagation();

        // 重新讀當前賣場（this.filter.insightShop 即時的值）
        const INSIGHT_SHOPS = ['玩樂', '好麻吉', '森之旅', '維克'];
        const curShop = (this.filter.insightShop && INSIGHT_SHOPS.indexOf(this.filter.insightShop) >= 0)
          ? this.filter.insightShop : '玩樂';
        const k2 = (type) => `ec.insight_${curShop}_${type}`;

        const piece = btn.dataset.clearPiece; // 'master' | 'sales' | 'salesPrev' | 'salesPrevPrev' | 'perf'
        const labels = { master: '商品母表', sales: '上週銷售', salesPrev: '上上週銷售', salesPrevPrev: '上上上週銷售', perf: '商品表現' };
        const label = labels[piece] || piece;
        // 擋板（第二道）：清除計畫要讀目前的 weeks → 目前通路要載入完成，不然會用空的 weeks 算計畫、整欄覆蓋
        if (_insReadyBlocked([curShop])) return;
        const clearNote = insWpClearNote(piece, Store.get(k2('weeks'), []) || [], Store.get(k2('perf'), null));

        // 二次確認：避免誤觸 ✕ 弄掉重要資料
        const confirmed = await new Promise((resolve) => {
          this.openModal({
            title: '⚠️ 確認清除',
            width: '420px',
            bodyHtml: `
              <div style="font-size:13px;line-height:1.6;color:var(--text)">
                即將清除 <strong style="color:#dc2626">${escapeHtml(curShop)} · ${escapeHtml(label)}</strong>：這份報表會<strong>從雲端刪除，所有人都看不到</strong>。
                ${clearNote ? `<div style="margin-top:8px">${escapeHtml(clearNote)}</div>` : ''}
                <div style="margin-top:10px;padding:10px 12px;background:#fef3c7;border-left:3px solid #f59e0b;border-radius:6px;font-size:12px;color:#92400e">
                  ⚠️ 此動作<strong>無法復原</strong>，要恢復只能重新上傳原始檔案。<br>商品的調整紀錄不受影響。
                </div>
              </div>
            `,
            saveLabel: '確認清除',
            cancelLabel: '取消',
            onSave: () => { resolve(true); return true; },
            onCancel: () => { resolve(false); },
          });
        });
        if (!confirmed) return;
        if (_insReadyBlocked([curShop])) return;   // 🛡 確認窗開著時再確認一次

        // #300：改走 Store.set(key, 計畫值)。雲端模式下 Store.set 對 ec.insight_* 經 __cloudInsightByShop.forKey 路由，
        //   寫進 app/insight_{通路}（原本寫 app/main / app/insight，v759 起讀取端忽略那兩份 → 等於沒刪、重整又回來）。
        //   null 在 Firestore 端是「欄位存成 null」不是刪欄位；讀取端都把 null 當成沒上傳（master?.byCode、weeks || [] …）。
        //   計畫只會碰 master / weeks / perf，_notes（人工調整紀錄）與未知項目一律不動（見 _insClearPiecePlan）。
        //   唯讀角色由 Store.set 的閘門擋下；雲端寫入失敗由 Store.set 內建的 __notifyCloudFail 通報。
        const ops = _insClearPiecePlan(curShop, piece, Store.get(k2('weeks'), []) || [], INSIGHT_SHOPS, Store.get(k2('perf'), null));
        if (!ops.length) { showToast(`沒有清除：不認得的項目（${label}）`, 'error'); return; }
        ops.forEach(op => {
          Store.set(op.key, op.value);
          // 本機副本跟著同步（離線 5 秒 fallback 開站時讀的是 localStorage）
          try { if (op.value === null) localStorage.removeItem(op.key); else localStorage.setItem(op.key, JSON.stringify(op.value)); } catch {}
        });
        showToast(`已清除 ${curShop} · ${label}`, 'success');
        this.render();
      }, true); // capture phase 確保比 label 的預設 click 行為更早處理
    }

    // 分類門檻設定（共用）
    const settingsBtn = document.getElementById('insight-settings');
    if (settingsBtn) settingsBtn.addEventListener('click', () => this.openInsightSettingsModal());

    // #269：舊的「☁ 同步雲端」鈕、待同步徽章、離開提醒、__insightPendingNotes 已拆。調整彈窗改成存一筆寫一筆
    //   （openInsightNoteModal → __cloudInsightByShop.updateNoteTx），不再有「本機待同步」；舊版留下的待同步
    //   在開機時只備份不補（window.__insightLegacyMigrate，見本檔 _insightLegacyBackupRun）。

    // 📤 上傳檔案：開啟浮窗
    const uploadOpenBtn = document.getElementById('insight-upload-open');
    const uploadOverlay = document.getElementById('insight-upload-overlay');
    const uploadCloseBtn = document.getElementById('insight-upload-close');
    if (uploadOpenBtn && uploadOverlay) {
      uploadOpenBtn.addEventListener('click', () => { uploadOverlay.style.display = 'flex'; });
    }
    if (uploadCloseBtn && uploadOverlay) {
      uploadCloseBtn.addEventListener('click', () => { uploadOverlay.style.display = 'none'; });
    }
    if (uploadOverlay) {
      uploadOverlay.addEventListener('click', (e) => {
        // 點背景關閉，點內部不關
        if (e.target === uploadOverlay) uploadOverlay.style.display = 'none';
      });
    }

    // ── 拖放上傳：拖檔案到 label 卡片 → 自動指派給對應的 file input → 觸發 change → 跑原本確認流程 ──
    document.querySelectorAll('[data-drop-input]').forEach(label => {
      const inputId = label.dataset.dropInput;
      label.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        label.style.borderColor = '#5b5fcf';
        label.style.background = '#eef2ff';
      });
      label.addEventListener('dragleave', (e) => {
        // 離開 label（不是內部子元素）才還原
        if (e.target === label) {
          label.style.borderColor = '';
          label.style.background = '';
        }
      });
      label.addEventListener('drop', (e) => {
        e.preventDefault();
        label.style.borderColor = '';
        label.style.background = '';
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        const input = document.getElementById(inputId);
        if (!input) return;
        // 把拖進來的檔案塞進對應 input + 派發 change 事件，讓原本 handler 跑 confirmUpload + 解析
        try {
          const dt = new DataTransfer();
          dt.items.add(file);
          input.files = dt.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (err) {
          console.warn('drag-drop failed', err);
          showToast('拖放失敗，請改用點擊上傳', 'error');
        }
      });
    });
    // 全頁面阻擋拖檔到非卡片區域時瀏覽器自動打開檔案
    if (uploadOverlay && !this._uploadDropGuardBound) {
      this._uploadDropGuardBound = true;
      ['dragover', 'drop'].forEach(evt => {
        window.addEventListener(evt, (e) => {
          if (uploadOverlay.style.display !== 'flex') return;
          if (e.target.closest('[data-drop-input]')) return;
          e.preventDefault();
        });
      });
    }

    // 表頭排序：點欄位漏斗 → 浮出小選單（由大到小 / 由小到大 / 取消排序）
    const closeSortMenu = () => {
      const m = document.getElementById('sort-menu-popup');
      if (m) m.remove();
    };
    const openSortMenu = (anchor, key) => {
      closeSortMenu();
      const rect = anchor.getBoundingClientRect();
      const menu = document.createElement('div');
      menu.id = 'sort-menu-popup';
      menu.style.cssText = `
        position:fixed;top:${rect.bottom + 4}px;left:${Math.min(rect.left, window.innerWidth - 170)}px;
        z-index:99998;background:white;border:1px solid var(--border);border-radius:8px;
        box-shadow:0 8px 24px rgba(0,0,0,.12);padding:4px;min-width:150px;
        display:flex;flex-direction:column;gap:2px;font-family:inherit
      `;
      const curKey = this.filter.insightSortKey;
      const curDir = this.filter.insightSortDir;
      const mkBtn = (icon, label, dir, active) => `
        <button data-sort-action="${dir}" style="display:flex;align-items:center;gap:8px;padding:7px 12px;border:0;
          background:${active ? '#eef2ff' : 'transparent'};color:${active ? 'var(--primary)' : 'var(--text)'};
          font-size:13px;font-weight:${active ? '700' : '500'};cursor:pointer;text-align:left;border-radius:5px;
          font-family:inherit;white-space:nowrap">
          <span style="width:14px;display:inline-block;text-align:center">${icon}</span><span>${label}</span>
        </button>`;
      menu.innerHTML =
        mkBtn('↓', '由大到小', 'desc', curKey === key && curDir === 'desc') +
        mkBtn('↑', '由小到大', 'asc',  curKey === key && curDir === 'asc') +
        `<div style="height:1px;background:var(--border);margin:2px 4px"></div>` +
        mkBtn('✕', '取消排序', 'clear', !curKey);
      document.body.appendChild(menu);
      menu.querySelectorAll('[data-sort-action]').forEach(btn => {
        btn.addEventListener('mouseover', () => {
          if (btn.style.background === 'transparent' || !btn.style.background) btn.style.background = '#f9fafb';
        });
        btn.addEventListener('mouseout', () => {
          // 維持 active 高亮，其餘恢復
          const action = btn.dataset.sortAction;
          const isActive = (action === 'clear' && !curKey) || (curKey === key && curDir === action);
          btn.style.background = isActive ? '#eef2ff' : 'transparent';
        });
        btn.addEventListener('click', () => {
          const action = btn.dataset.sortAction;
          if (action === 'clear') {
            this.filter.insightSortKey = '';
            this.filter.insightSortDir = '';
          } else {
            this.filter.insightSortKey = key;
            this.filter.insightSortDir = action;
          }
          if (this._persistInsightPrefs) this._persistInsightPrefs();
          closeSortMenu();
          this.render();
        });
      });
      // 點外面關閉
      setTimeout(() => {
        document.addEventListener('click', function offClose(e) {
          if (!menu.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) {
            closeSortMenu();
            document.removeEventListener('click', offClose);
          }
        });
        document.addEventListener('keydown', function escClose(e) {
          if (e.key === 'Escape') {
            closeSortMenu();
            document.removeEventListener('keydown', escClose);
          }
        });
      }, 0);
    };
    document.querySelectorAll('[data-sort-key]').forEach(th => {
      th.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = th.dataset.sortKey;
        openSortMenu(th, key);
      });
    });

    // 共用：把當前賣場的洞察表偏好打包寫入 localStorage（每家賣場各自獨立、每台電腦記憶）
    const persistInsightPrefs = () => {
      try {
        const shop = this.filter.insightShop || '玩樂';
        localStorage.setItem(`ec.insightPrefs__${shop}`, JSON.stringify({
          hiddenCols: this.filter.insightHiddenCols || [],
          cls: Array.isArray(this.filter.insightClass) ? this.filter.insightClass : [],
          ctrLow: !!this.filter.insightCtrLow,
          sortKey: this.filter.insightSortKey || '',
          sortDir: this.filter.insightSortDir || '',
        }));
        localStorage.setItem('ec.insightLastShop', shop);
      } catch {}
    };
    // 欄位顯示切換
    document.querySelectorAll('[data-col-toggle]').forEach(cb => {
      cb.addEventListener('change', () => {
        const key = cb.dataset.colToggle;
        let cur = Array.isArray(this.filter.insightHiddenCols) ? this.filter.insightHiddenCols.slice() : [];
        if (cb.checked) cur = cur.filter(k => k !== key);
        else if (!cur.includes(key)) cur.push(key);
        this.filter.insightHiddenCols = cur;
        persistInsightPrefs();
        this._insightColMenuOpen = true; // re-render 時保持下拉開啟
        this.render();
      });
    });
    // 顯示全部
    const showAllBtn = document.getElementById('insight-col-show-all');
    if (showAllBtn) showAllBtn.addEventListener('click', () => {
      this.filter.insightHiddenCols = [];
      persistInsightPrefs();
      this._insightColMenuOpen = true;
      this.render();
    });
    // 暴露給其他地方（賣場切換、排序、大類篩選、CTR 開關、清除）使用
    this._persistInsightPrefs = persistInsightPrefs;
    // 點下拉以外的地方關閉
    const colMenu = document.getElementById('insight-col-menu');
    if (colMenu) {
      colMenu.addEventListener('toggle', () => { this._insightColMenuOpen = colMenu.open; });
      const closeOnOutside = (e) => {
        if (colMenu.open && !colMenu.contains(e.target)) {
          colMenu.open = false;
          this._insightColMenuOpen = false;
        }
      };
      document.addEventListener('click', closeOnOutside, { capture: true });
    }

    // 點警示裡的編號 → 找到該商品的列、捲動定位、黃色閃光
    document.querySelectorAll('[data-jump-code]').forEach(btn => {
      btn.addEventListener('click', () => {
        const code = btn.dataset.jumpCode;
        // 若有篩選正在套用，先清掉避免那筆被過濾掉看不到
        const selectedCnt = Array.isArray(this.filter.insightClass) ? this.filter.insightClass.length : 0;
        if (selectedCnt > 0 || this.filter.insightCtrLow) {
          this.filter.insightClass = [];
          this.filter.insightCtrLow = false;
          if (this._persistInsightPrefs) this._persistInsightPrefs();
          this.render();
          // render 後 DOM 重建，下一帧再 scroll
          requestAnimationFrame(() => scrollToCode(code));
        } else {
          scrollToCode(code);
        }
        // 關掉警示下拉，免得擋到畫面
        const det = btn.closest('details'); if (det) det.open = false;
      });
    });
    const scrollToCode = (code) => {
      const tr = document.querySelector(`tr[data-product-code="${code}"]`);
      if (!tr) { showToast(`找不到 ${code}（可能在其他分頁或被篩掉了）`, 'error'); return; }
      tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // 黃色閃光 3 次
      const orig = tr.style.background;
      let n = 0;
      const flash = () => {
        tr.style.background = '#fef3c7';
        setTimeout(() => { tr.style.background = orig; if (++n < 3) setTimeout(flash, 240); }, 240);
      };
      flash();
    };

    // 細分類篩選 pills（複選：點同一個再次取消，點「全部」清空）
    document.querySelectorAll('[data-insight-class]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.insightClass;
        let cur = this.filter.insightClass;
        if (typeof cur === 'string') cur = cur === 'all' || !cur ? [] : [cur];
        if (!Array.isArray(cur)) cur = [];
        if (key === 'all') {
          cur = [];
        } else {
          const idx = cur.indexOf(key);
          if (idx >= 0) cur.splice(idx, 1);
          else cur.push(key);
        }
        this.filter.insightClass = cur;
        if (this._persistInsightPrefs) this._persistInsightPrefs();
        this.render();
      });
    });
    // 點擊率 < 3% 篩選 pill
    document.querySelectorAll('[data-insight-ctr-low]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.filter.insightCtrLow = btn.dataset.insightCtrLow === '1';
        if (this._persistInsightPrefs) this._persistInsightPrefs();
        this.render();
      });
    });

    // 匯出 Excel（當前賣場）
    const exportBtn = document.getElementById('insight-export');
    if (exportBtn) exportBtn.addEventListener('click', () => this.exportInsightExcel());
    this._bindInsight4wBtn();

    // 商品備註 modal
    document.querySelectorAll('[data-insight-note]').forEach(btn => {
      btn.addEventListener('click', () => this.openInsightNoteModal(btn.dataset.insightNote));
    });
  },
  openInsightSettingsModal() {
    const T = Object.assign({}, window.INSIGHT_DEFAULT_THRESHOLDS, Store.get('ec.insightThresholds', {}) || {});
    const inp = (id, val, step) => `<input id="${id}" type="number" value="${val}" step="${step}" style="padding:6px 10px;border:1px solid var(--border);border-radius:6px;text-align:right;font-variant-numeric:tabular-nums;width:70px">`;
    const rangeInp = (idLo, valLo, idHi, valHi) => `
      <div style="display:flex;align-items:center;gap:6px">
        ${inp(idLo, valLo, 0.5)}
        <span style="color:var(--text-muted)">~</span>
        ${inp(idHi, valHi, 0.5)}
        <span style="font-size:12px;color:var(--text-muted)">%</span>
      </div>`;
    this.openModal({
      title: '⚙ 分類門檻設定',
      width: '520px',
      bodyHtml: `
        <p style="margin:0 0 12px;font-size:12px;color:var(--text-muted)">
          系統會依下面門檻自動把商品分類。修改後新門檻立刻生效。
        </p>
        <div style="font-size:13px">
          <div style="background:#fee2e2;border-left:3px solid #b91c1c;padding:6px 10px;font-weight:700;color:#b91c1c;border-radius:4px;margin-bottom:6px">下滑類</div>
          <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;padding:0 6px 8px">
            <label>🔴 重跌品：成長比 &lt;</label>
            <div style="display:flex;align-items:center;gap:6px">${inp('ths-heavyDrop', T.heavyDrop, 5)}<span style="font-size:12px;color:var(--text-muted)">%</span></div>
            <label>🟥 衰退品：成長比 範圍</label>
            ${rangeInp('ths-heavyDrop2', T.heavyDrop, 'ths-drop', T.drop)}
          </div>

          <div style="background:#dcfce7;border-left:3px solid #15803d;padding:6px 10px;font-weight:700;color:#15803d;border-radius:4px;margin-bottom:6px">成長類</div>
          <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;padding:0 6px 8px">
            <label>🟡 爆發品：成長比 &gt;</label>
            <div style="display:flex;align-items:center;gap:6px">${inp('ths-explosion', T.explosion, 5)}<span style="font-size:12px;color:var(--text-muted)">%</span></div>
            <label>🟨 成長品：成長比 範圍</label>
            ${rangeInp('ths-growth', T.growth, 'ths-explosion2', T.explosion)}
          </div>

          <div style="background:#dbeafe;border-left:3px solid #1d4ed8;padding:6px 10px;font-weight:700;color:#1d4ed8;border-radius:4px;margin-bottom:6px">轉換類（皆需 點擊率 &gt; <input id="ths-ctrMin" type="number" value="${T.ctrMin}" step="0.5" style="width:55px;padding:3px 6px;border:1px solid var(--border);border-radius:5px;text-align:right;font-variant-numeric:tabular-nums">%）</div>
          <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;padding:0 6px 4px">
            <label>🟢 弱轉換：轉換率 範圍</label>
            ${rangeInp('ths-weakConvMin', T.weakConvMin, 'ths-weakConvMax', T.weakConvMax)}
            <label>🟩 轉換偏低：轉換率 範圍</label>
            ${rangeInp('ths-lowConvMin', T.lowConvMin, 'ths-lowConvMax', T.lowConvMax)}
            <label>❎ 零轉換</label>
            <span style="color:var(--text-muted);font-size:12px">轉換率 = 0% 且 點擊率 &gt; 3%</span>
          </div>
        </div>
        <div style="margin-top:14px;padding:10px;background:var(--bg);border-radius:6px;font-size:11px;color:var(--text-muted);line-height:1.6">
          📌 成長比 / 轉換率 / 點擊率 都以百分比輸入（不含 % 符號）
        </div>
      `,
      saveLabel: '儲存',
      cancelLabel: '取消',
      onSave: () => {
        const get = (id) => {
          const el = document.getElementById(id);
          if (!el) return 0;
          const v = +el.value;
          return isFinite(v) ? v : 0;
        };
        Store.set('ec.insightThresholds', {
          explosion: get('ths-explosion'),
          growth: get('ths-growth'),
          drop: get('ths-drop'),
          heavyDrop: get('ths-heavyDrop'),
          ctrMin: get('ths-ctrMin'),
          weakConvMin: get('ths-weakConvMin'),
          weakConvMax: get('ths-weakConvMax'),
          lowConvMin: get('ths-lowConvMin'),
          lowConvMax: get('ths-lowConvMax'),
        });
        showToast('門檻已更新', 'success');
        this.render();
        return true;
      },
    });
  },
  openInsightNoteModal(code) {
    const INSIGHT_SHOPS = ['玩樂', '好麻吉', '森之旅', '維克'];
    const currentShop = (this.filter.insightShop && INSIGHT_SHOPS.indexOf(this.filter.insightShop) >= 0)
      ? this.filter.insightShop : '玩樂';
    const notesKey = `ec.insight_${currentShop}_notes`;
    const all = Store.get(notesKey, {}) || {};
    // 彈窗自己的一份拷貝（#269）：不再直接改 Store._mem 裡的物件；寫入成功後換成雲端回來的內容
    let note = JSON.parse(JSON.stringify(all[code] || { text: '', adjustments: [] }));

    // 查商品名稱：先看母表（莫筆克名 > 商品名稱），再 fallback 到本週銷售
    const master = Store.get(`ec.insight_${currentShop}_master`, null);
    const masterEntry = master?.byCode?.[code];
    const weeks = Store.get(`ec.insight_${currentShop}_weeks`, []) || [];
    const salesEntry = (weeks[0]?.products || []).find(p => p.code === code);
    const productName = masterEntry?.mocbicName || masterEntry?.name || salesEntry?.name || '';

    // 紀錄樣式：淺紫色背景 + 紫色文字。同一天的多筆 → 同列顯示，用「、」串起（只是顯示層合併，
    // 資料仍逐筆獨立）。data-edit-date / data-del-date 帶日期，編輯與 ✕ 由 onMount 逐筆處理。
    const renderAdjList = () => {
      const all = note.adjustments || [];
      if (all.length === 0) {
        return '<div style="padding:14px;text-align:center;color:var(--text-muted);font-size:12px">尚無調整紀錄</div>';
      }
      // 依日期分組，保留輸入順序
      const groups = new Map(); // date -> { date, texts: [] }
      all.forEach(a => {
        const d = a.date || '';
        if (!groups.has(d)) groups.set(d, { date: d, texts: [], entries: [] });
        groups.get(d).texts.push(a.text || '');
        groups.get(d).entries.push(a);
      });
      // 最新日期排最上面
      const sortedKeys = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));
      let byResolve;   // 填寫人 resolver：第一個有 by 的列才建，整份清單共用
      const resolveBy = (raw) => {
        if (byResolve === undefined) {
          const mk = window.makeUserIdentityResolver, users = Store.get(Store.KEYS.users, []);
          byResolve = typeof mk === 'function' ? mk(Array.isArray(users) ? users : []) : null;
        }
        return byResolve ? byResolve(raw) : null;
      };
      return sortedKeys.map(k => {
        const g = groups.get(k);
        const joined = g.texts.join('、');
        return `
          <div style="padding:7px 11px;background:#eef2ff;border-left:3px solid #6366f1;border-radius:5px;margin-bottom:5px;font-size:12px;display:flex;gap:8px;align-items:flex-start">
            <span style="color:#6366f1;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums;min-width:80px">${escapeHtml(g.date)}${_insAdjByHtml(g.entries, resolveBy)}</span>
            <span data-edit-date="${escapeHtml(g.date)}" title="點兩下編輯" style="flex:1;line-height:1.4;color:#312e81;font-weight:500;cursor:pointer">${escapeHtml(joined)}</span>
            <button class="icon-btn" data-del-date="${escapeHtml(g.date)}" title="刪除這一天的所有紀錄" style="width:20px;height:20px;font-size:10px;color:#6366f1">✕</button>
          </div>`;
      }).join('');
    };

    // 淨利表紀錄（唯讀）：同商品在淨利表打的調整，洞察表這邊也看得到（v307 的反方向）。
    // 資料走 profit.js 的 window.profitNoteHistoryFor 唯讀出口；琥珀色系區隔、無任何可點元素。
    // 樣式刻意寫 inline 跟隨本彈窗既有慣例（整份 bodyHtml 都是 inline style），已記入技術債。
    const renderProfitHistory = () => {
      if (typeof window.profitNoteHistoryFor !== 'function') {
        console.warn('[insight] profitNoteHistoryFor 尚未就緒，淨利表紀錄這次不顯示');
        return '';
      }
      // #436 ⑤：舊月份的廣告調整在封存文件裡，進蝦皮通路或工作日誌才會訂閱；洞察表這裡也要觸發（只訂一次，到了下次開彈窗就看得到）。
      //   要等 profit.js 載完（__profitReady）才訂，理由同 daily.js renderWeeklyCalendarTab 的註解。
      try { if (window.__profitReady && typeof window.__loadArchiveSubs === 'function') window.__loadArchiveSubs(); } catch (e) {}
      let h; try { h = window.profitNoteHistoryFor(currentShop, code); }
      catch (e) { console.warn('[insight] 淨利表紀錄查詢失敗', e); return ''; }
      const nP = (h && h.period) || [], nG = (h && h.growth) || [];
      const legacyWait = (h && h.legacyLoading) ? '<div style="margin-top:6px;font-size:11px;color:var(--text-muted)">舊報表紀錄載入中，可能還不完整</div>' : '';
      if (nP.length === 0 && nG.length === 0) return legacyWait;   // 整塊不顯示（維克沒有淨利表 → 這裡會是空）
      const HALF_ZH = { first: '上半月', second: '下半月', full: '整月' };
      const row = (left, text) => `
        <div style="padding:7px 11px;background:#fffbeb;border-left:3px solid #b45309;border-radius:5px;margin-bottom:5px;font-size:12px;display:flex;gap:8px;align-items:flex-start">
          <span style="color:#b45309;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums;min-width:80px">${escapeHtml(left)}</span>
          <span style="flex:1;line-height:1.4;color:#78350f;font-weight:500">${escapeHtml(text)}</span>
        </div>`;
      const section = (title, rowsHtml) => rowsHtml ? `
        <div style="margin-top:10px">
          <div style="font-size:11px;font-weight:700;color:#b45309;margin-bottom:6px">${title}</div>
          ${rowsHtml}
        </div>` : '';
      const gRows = nG.map(g => row(g.date || '未記日期', g.text || '')).join('');
      const pRows = nP.map(p => row(`${p.month} ${HALF_ZH[p.half] || p.half || ''}`, p.text || '')).join('');
      return `
        <div class="field">
          <label style="font-size:12px">淨利表紀錄<span style="font-size:11px;font-weight:400;color:var(--text-muted);margin-left:4px">（唯讀，來自淨利表的調整）</span></label>
          ${section('淨利表・商品調整', gRows)}
          ${section('淨利表・廣告調整／報表', pRows)}
          ${legacyWait}
        </div>`;
    };

    // ── #269 存一筆寫一筆 ──
    // 每個動作都用 updateNoteTx 在交易裡讀雲端上【這個商品】的最新值、只套這一次的操作、只寫回這個商品
    //   （取代舊的 autoSave：整份通路寫本機待同步、按「☁ 同步雲端」才整份蓋上去，兩人寫同通路會互蓋）。
    // 同一個彈窗的寫入排成佇列依序送，避免自己的兩個交易互撞重跑。
    const cloneEntry = (e) => (e ? JSON.parse(JSON.stringify(e)) : null);
    const lsSafe = () => { try { return window.localStorage; } catch { return { getItem: () => null, setItem() {}, removeItem() {} }; } };
    const draftKey = `${currentShop}|${code}`;
    const draftGet = () => _insNoteDraftsLoad(lsSafe())[draftKey] || null;
    const draftSet = (d) => {
      const drafts = _insNoteDraftsLoad(lsSafe());
      if (d) drafts[draftKey] = d; else delete drafts[draftKey];
      _insNoteDraftsSave(lsSafe(), drafts);
    };
    let textBase = note.text || '';   // 長期備註：最後一次從雲端看到的值（compare-and-set 的基準）
    let textSending = null;           // 送出中的長期備註（避免失焦與關窗各送一次，第二次被自己的第一次判成衝突）
    let wroteAny = false;             // 這次開窗是否有成功寫入 → 關窗時重繪洞察表
    let adding = false;               // 新增送出中
    let queue = Promise.resolve();
    const enqueue = (fn) => (queue = queue.then(fn, fn));
    const writeOps = (ops, kind, ctx) => enqueue(async () => {
      const api = window.__cloudInsightByShop;
      const fail = (error) => ({ ok: false, missing: false, changed: false, already: false, entry: null, error, unknown: false });
      let r;
      if (!api || typeof api.updateNoteTx !== 'function') r = fail('no-cloud');
      else {
        try { r = await api.updateNoteTx(currentShop, code, (e) => _insNoteApplyOps(e, ops)); }
        catch (e) { console.warn('[洞察表] updateNoteTx 例外', e); r = fail('tx-error:client'); }
      }
      // r 是 undefined = 被唯讀 / 本機測試防護擋下（一律 r && r.ok 判斷）
      const m = _insNoteResultMsg(r, kind, ctx);
      if (kind === 'text' || kind === 'add+text') textSending = null;
      if (r && m.refresh) {
        note = cloneEntry(r.entry) || { text: '', adjustments: [] };
        if (kind === 'text' || kind === 'add+text') {
          textBase = note.text || '';
          const hint = document.getElementById('note-text-cloud-hint');
          if (hint) hint.hidden = true;   // base 已換成雲端值，「雲端已有更新」小字收起
        }
      }
      if (ctx && ctx.addText && !m.keepDraft) draftSet(null);
      if (r && r.ok && (r.changed || r.already)) {
        wroteAny = true;
        // 本機先反映（只動這一個商品）。交易沒有本機先行的 snapshot，稍後抵達的雲端 snapshot 已含這次寫入，直接覆蓋即可
        try {
          const notes = Object.assign({}, Store._mem[notesKey] || {});
          if (r.entry === null) delete notes[code]; else notes[code] = cloneEntry(r.entry);
          Store._mem[notesKey] = notes;
        } catch (e) { console.warn('[洞察表] 本機反映失敗', e); }
      }
      if (m.text) showToast(m.text, m.level, m.ms);
      return { r, m };
    });
    // 長期備註有未存變動 → 回傳 text op（帶 base 做 compare-and-set）；沒變動或同一個值已在送出中 → null
    const takeTextOp = () => {
      const ta = document.getElementById('note-text');
      if (!ta) return null;
      const v = ta.value.trim();
      if (v === String(textBase).trim() || v === textSending) return null;
      textSending = v;
      return { type: 'text', text: v, base: textBase };
    };
    const adjDateStr = () => {
      const d = new Date();
      return `${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')}`;
    };
    // 新增 op：沒確認的同一段文字重送時沿用草稿裡的 opId（交易重跑 / 使用者重按都不會重複新增）
    const buildAddOp = (text) => {
      const opId = _insNoteDraftOpId(draftGet(), text, _insNoteNewOpId);
      draftSet({ addText: text, opId });
      const op = { type: 'add', date: adjDateStr(), text, opId };
      const by = this.currentUser && this.currentUser.username;
      if (by) op.by = by;   // 有登入才帶；_insNoteApplyOp 會再 trim、空的不放
      return op;
    };

    // 關窗（✕ / ESC / 關閉鈕）：輸入框還沒送的文字補送一筆新增、長期備註有變動就一起送；彈窗立刻關，結果用 toast 告知。
    //   佇列裡的寫入都結束後，若這次開窗有任何一次成功寫入 → 重繪洞察表。
    //   塊3-D：關窗不再寫 / 推 ec.dailyProgress（工作日誌的洞察表 chip 改在 daily.js render 時依紀錄 by 即時算）。
    const flushOnClose = () => {
      const live = window.__insightNoteModalLive;
      if (live && live.shop === currentShop && live.code === code) window.__insightNoteModalLive = null;   // 關窗後不再跟雲端更新
      const inp = document.getElementById('note-new-adj');
      const text = (inp && !adding) ? inp.value.trim() : '';
      const ops = [];
      const tOp = takeTextOp();
      if (tOp) ops.push(tOp);
      if (text) ops.push(buildAddOp(text));
      const kind = text ? (tOp ? 'add+text' : 'add') : 'text';
      if (ops.length) writeOps(ops, kind, text ? { addText: text } : null);
      queue.then(() => {
        if (wroteAny) {
          this.render();
          restoreRowOrder();
        }
      });
    };

    // 開 modal 前記下商品「在容器內」的相對位置（像素值不可靠，重繪後高度會變）
    const _mainEl = document.querySelector('.main') || document.getElementById('main-content');
    const _savedScroll = _mainEl ? _mainEl.scrollTop : 0;
    let _origViewportOffset = null;
    try {
      const _origEl = document.querySelector(`[data-insight-note="${CSS.escape(code)}"]`);
      if (_mainEl && _origEl) {
        const cRect = _mainEl.getBoundingClientRect();
        const eRect = _origEl.getBoundingClientRect();
        _origViewportOffset = eRect.top - cRect.top; // 商品原本在容器內從上算的位置
      }
    } catch {}
    // 開 modal 前記下所有商品 row 的順序（如果排序是「調整最新日期」，剛編的
    //   商品會被重繪推到最上方；先記順序、關 modal 後把 DOM 排回去，就不會跳位）
    let _preEditOrder = [];
    try {
      _preEditOrder = Array.from(document.querySelectorAll('[data-insight-note]'))
        .map(el => el.dataset.insightNote)
        .filter(Boolean);
    } catch {}
    // 關 modal 之後恢復原順序 (只針對 tbody 內的 row)
    const restoreRowOrder = () => {
      if (!_preEditOrder || _preEditOrder.length === 0) return;
      try {
        const rows = Array.from(document.querySelectorAll('[data-insight-note]'));
        if (rows.length === 0) return;
        const rowMap = new Map();
        rows.forEach(r => {
          // 找到最接近的 <tr> 父層（每筆商品是一列）
          const tr = r.closest('tr');
          if (tr && !rowMap.has(r.dataset.insightNote)) rowMap.set(r.dataset.insightNote, tr);
        });
        // 每個 tr 在同一個 tbody 內，抓第一個 tr 的 parentElement 當基準
        const firstTr = rowMap.values().next().value;
        const tbody = firstTr && firstTr.parentElement;
        if (!tbody) return;
        // 按照原順序把 tr 逐一 appendChild → tbody 會照 append 順序重排
        //   （appendChild 對已存在的 node 相當於「移到最後」）
        _preEditOrder.forEach(c => {
          const tr = rowMap.get(c);
          if (tr && tr.parentElement === tbody) tbody.appendChild(tr);
        });
        // 若有新增商品不在原順序（罕見）→ 附加在最後
        rowMap.forEach((tr, c) => {
          if (!_preEditOrder.includes(c) && tr.parentElement === tbody) tbody.appendChild(tr);
        });
      } catch (e) { console.warn('[restoreRowOrder] 失敗', e); }
    };
    // 關閉備註視窗後 → 找回商品元素，把它調回同樣的相對位置
    //   單次不夠：關 modal 後可能還有雲端 snapshot 觸發二次 render 把 scrollTop 吃掉
    //   → 用 rAF + 兩個延遲時間點各再跑一次，抵禦後續重繪
    const scrollBackToProduct = () => {
      const doScroll = () => {
        try {
          const mainEl = document.querySelector('.main') || document.getElementById('main-content');
          if (!mainEl) return;
          const el = document.querySelector(`[data-insight-note="${CSS.escape(code)}"]`);
          if (el && _origViewportOffset !== null) {
            // 目前商品在容器內的偏移 → 加上差值讓它回到原本位置
            const cRect = mainEl.getBoundingClientRect();
            const eRect = el.getBoundingClientRect();
            const currentOffset = eRect.top - cRect.top;
            mainEl.scrollTop += currentOffset - _origViewportOffset;
          } else {
            // 找不到商品（很罕見）→ 至少還原到儲存的像素值
            mainEl.scrollTop = _savedScroll;
          }
        } catch {}
      };
      requestAnimationFrame(() => {
        doScroll();
        setTimeout(doScroll, 120);
        setTimeout(doScroll, 400); // 抵禦雲端 snapshot 遲來的 render
      });
    };

    this.openModal({
      title: productName ? `${code} · ${productName}` : code,
      width: '560px',
      hideFooter: true,
      enableEsc: true, // 洞察表備註專用：填完按 ESC 直接關閉視窗
      onCancel: () => { flushOnClose(); scrollBackToProduct(); }, // X 按鈕 / ESC 關閉
      bodyHtml: `
        <div class="field">
          <label><span>調整紀錄 <span style="font-size:11px;font-weight:400;color:var(--text-muted)">（按 Enter 或「送出」新增，自動加日期、自動儲存。打了字直接關閉也會自動存）</span></span></label>
          <div id="note-adj-input-row" style="display:flex;gap:6px;margin-bottom:8px">
            <input type="text" id="note-new-adj" placeholder="例：調整主圖 / 加強廣告預算 +500" style="flex:1;padding:7px 10px;border:1px solid var(--border);border-radius:5px;font-size:12px">
            <button id="note-save-adj" type="button" style="padding:6px 12px;border:0;border-radius:5px;background:var(--primary);color:white;font-size:12px;cursor:pointer">送出</button>
          </div>
          <div id="note-adj-list" style="max-height:240px;overflow-y:auto">${renderAdjList()}</div>
        </div>
        <div class="field">
          <label style="font-size:12px">長期備註<span style="font-size:11px;font-weight:400;color:var(--text-muted);margin-left:4px">（商品特性、注意事項，自動儲存）</span></label>
          <textarea id="note-text" rows="2" placeholder="例：主圖偏暗需重拍 / 競品有 PD 認證" style="font-family:inherit;resize:vertical;font-size:12px;padding:6px 8px;min-height:50px">${escapeHtml(note.text || '')}</textarea>
          <div id="note-text-cloud-hint" class="ins-note-cloud-hint" hidden>雲端已有更新</div>
        </div>
        ${renderProfitHistory()}
        <div style="display:flex;justify-content:flex-end;margin-top:16px">
          <button id="note-close-btn" type="button" style="padding:9px 22px;border:1px solid var(--border);border-radius:6px;background:white;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit">關閉</button>
        </div>
      `,
      onMount: () => {
        const saveAdjBtn = document.getElementById('note-save-adj');
        const newAdjInput = document.getElementById('note-new-adj');
        const adjList = document.getElementById('note-adj-list');
        const textareaEl = document.getElementById('note-text');
        const closeBtn = document.getElementById('note-close-btn');

        // 上次沒送成（失敗 / 未確認）的新增 → 預填回輸入框，重送時沿用同一個 opId
        const draft0 = draftGet();
        if (draft0 && draft0.addText) newAdjInput.value = draft0.addText;

        // 打開即可直接輸入
        setTimeout(() => newAdjInput.focus(), 30);

        const rebindAdjList = () => {
          adjList.innerHTML = renderAdjList();
          bindDelButtons();
          bindEditChips();
        };
        // 編輯 / 刪除送出中：列表加 .is-busy（css/main.css），停用雙擊與 ✕
        const isBusy = () => adjList.classList.contains('is-busy');
        const setBusy = (on) => adjList.classList.toggle('is-busy', on);

        // 刪除單一筆。target 是開窗時看到的那一筆內容（快照），交易裡用全欄位比對雲端最新值定位；
        //   別人剛改過那一筆 → missing、不刪，畫面換成雲端最新內容。確認框寫出刪的是哪一筆文字。
        const deleteAdjEntry = async (ref) => {
          if (isBusy()) return;
          if (!confirm(`確定刪除這筆調整紀錄？\n\n${ref.date || '（無日期）'}　${ref.text || ''}`)) return;
          setBusy(true);
          const { m } = await writeOps([{ type: 'remove', target: cloneEntry(ref) }], 'remove');
          setBusy(false);
          rebindAdjList();
          if (m.success) this.render();
        };

        // ✕：當天只有一筆 → 確認後刪那一筆；多筆 → 該格展開成逐筆清單，每筆各一顆 ✕，指定刪哪一筆。
        const bindDelButtons = () => {
          adjList.querySelectorAll('[data-del-date]').forEach(b => {
            // renderAdjList 的 HTML 刻意不改（回歸快照要求逐字相同），提示文字在這裡換成新語意
            b.title = '刪除紀錄（同一天有多筆時可指定刪哪一筆）';
            b.addEventListener('click', () => {
              if (isBusy()) return;
              const entries = _insAdjEntriesOfDate(note.adjustments, b.dataset.delDate);
              if (entries.length === 0) return;
              if (entries.length === 1) { deleteAdjEntry(entries[0]); return; }
              const row = b.parentNode;
              const span = row.querySelector('[data-edit-date]');
              if (!span) return;   // 這格正在編輯或已展開 → 不重複開
              const box = document.createElement('div');
              box.className = 'ins-adj-pick';
              const hint = document.createElement('div');
              hint.className = 'ins-adj-hint';
              hint.textContent = '要刪哪一筆？';
              box.appendChild(hint);
              entries.forEach(ref => {
                const item = document.createElement('div');
                item.className = 'ins-adj-pick-item';
                const txt = document.createElement('span');
                txt.className = 'ins-adj-pick-text';
                txt.textContent = ref.text || '';
                const del = document.createElement('button');
                del.type = 'button';
                del.className = 'icon-btn ins-adj-pick-del';
                del.title = '刪除這一筆';
                del.textContent = '✕';
                del.addEventListener('click', () => deleteAdjEntry(ref));
                item.appendChild(txt);
                item.appendChild(del);
                box.appendChild(item);
              });
              const cancel = document.createElement('button');
              cancel.type = 'button';
              cancel.className = 'ins-adj-pick-cancel';
              cancel.textContent = '取消';
              cancel.addEventListener('click', rebindAdjList);
              box.appendChild(cancel);
              row.replaceChild(box, span);
              b.hidden = true;
            });
          });
        };

        // 雙擊調整記錄 → 該格每一筆各一個輸入框（一筆就一個），只改被改的那一筆：
        //   date 與原作者 by 不動；有登入者才在被改的那筆加 editedBy / editedAt。
        //   Enter 或焦點離開這一格 = 儲存，Esc = 取消；在同一格的輸入框之間切換不算離開。
        //   一格一批送出（全有或全無）；target 是開窗時的快照，別人剛改過其中一筆 → 整批不存、畫面換成雲端最新內容。
        const bindEditChips = () => {
          adjList.querySelectorAll('[data-edit-date]').forEach(span => {
            span.addEventListener('dblclick', () => {
              if (isBusy()) return;
              const entries = _insAdjEntriesOfDate(note.adjustments, span.dataset.editDate);
              if (entries.length === 0) return;
              const box = document.createElement('div');
              box.className = 'ins-adj-edit';
              const inputs = entries.map(ref => {
                const input = document.createElement('input');
                input.type = 'text';
                input.className = 'ins-adj-edit-input';
                input.value = ref.text || '';
                box.appendChild(input);
                return input;
              });
              if (entries.length > 1) {
                const hint = document.createElement('div');
                hint.className = 'ins-adj-hint';
                hint.textContent = '逐筆編輯：Enter 儲存、Esc 取消';
                box.appendChild(hint);
              }
              span.parentNode.replaceChild(box, span);
              inputs[0].focus();
              inputs[0].select();
              let done = false;
              const finish = async (save) => {
                if (done) return; done = true;
                if (save) {
                  const op = {
                    type: 'edit',
                    edits: entries.map((ref, i) => ({ target: cloneEntry(ref), text: inputs[i].value })),
                    at: new Date().toISOString(),   // 編輯一定帶 at；有登入才帶 by（才會寫 editedBy / editedAt）
                  };
                  const by = this.currentUser && this.currentUser.username;
                  if (by) op.by = by;
                  // 先用彈窗手上的內容判斷有沒有真的改（空字串 / 沒改的略過）→ 都沒改就不送交易
                  if (_insNoteApplyOp(note, op).changed) {
                    setBusy(true);
                    const { m } = await writeOps([op], 'edit');
                    setBusy(false);
                    if (m.success) this.render();
                  }
                }
                rebindAdjList();
              };
              box.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); finish(true); }
                else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
              });
              box.addEventListener('focusout', (e) => {
                if (e.relatedTarget && box.contains(e.relatedTarget)) return;
                finish(true);
              });
            });
          });
        };

        // 新增：送出中送出鈕停用、輸入框唯讀，成功才清空（失敗 / 未確認保留文字與草稿 opId，重按不會重複新增）。
        //   長期備註有未存變動 → 跟這筆新增合成同一個交易一起寫。
        let lastFailedText = null;   // 失敗過的文字：失焦時不自動重送（避免每次點別處就跳一次錯誤），按 Enter / 送出才重送
        const commitAdj = async () => {
          const text = newAdjInput.value.trim();
          if (!text || adding) return;
          adding = true;
          saveAdjBtn.disabled = true;
          newAdjInput.readOnly = true;
          const tOp = takeTextOp();
          const ops = tOp ? [tOp, buildAddOp(text)] : [buildAddOp(text)];
          const { m } = await writeOps(ops, tOp ? 'add+text' : 'add', { addText: text });
          adding = false;
          saveAdjBtn.disabled = false;
          newAdjInput.readOnly = false;
          lastFailedText = m.success ? null : text;
          if (m.success) {
            newAdjInput.value = '';
            // 視覺確認：輸入框閃一下綠色（.is-added，css/main.css）
            newAdjInput.classList.add('is-added');
            setTimeout(() => newAdjInput.classList.remove('is-added'), 500);
            this.render();
          }
          rebindAdjList();
          newAdjInput.focus();
        };
        saveAdjBtn.addEventListener('click', commitAdj);
        newAdjInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') commitAdj(); });

        // 長期備註：只在失焦（與關窗）時寫一次（不再每 400ms 寫），compare-and-set：別人剛改過 → 不蓋、提示
        textareaEl.addEventListener('blur', async () => {
          const tOp = takeTextOp();
          if (!tOp) return;
          const { m } = await writeOps([tOp], 'text');
          if (m.success) this.render();
        });

        // 額外保護：失焦時也把還沒按 Enter 的文字存起來（彈窗已關、或這段文字剛失敗過就不自動重送）
        const modalOpen = () => {
          const bd = document.getElementById('modal-backdrop');
          return !!(bd && bd.classList.contains('show')) && document.getElementById('note-new-adj') === newAdjInput;
        };
        newAdjInput.addEventListener('blur', () => {
          // 避免 commitAdj 重複（按送出時也會 blur）
          setTimeout(() => {
            const text = newAdjInput.value.trim();
            if (modalOpen() && text && text !== lastFailedText) commitAdj();
          }, 150);
        });

        closeBtn.addEventListener('click', () => {
          flushOnClose();
          this.render();
          restoreRowOrder(); // 讓剛編輯的商品保持在原本位置，不會跳到最上方
          this.closeModal();
          scrollBackToProduct();
        });

        bindDelButtons();
        bindEditChips();

        // ── #269 第 5 塊：彈窗開著時跟著雲端更新（不再只用開窗那一刻的快照）──
        // app.js 的 per-shop 訂閱合併進 Store._mem 後呼叫 window.__insightNotesCloudUpdated(shop) → 這裡的 onCloud。
        //   列表：某一格正在編輯 / 選要刪哪一筆、或寫入中 → 先不重繪（那格結束時本來就會 rebindAdjList，會用到最新的 note）；
        //   新增輸入框：從不動；長期備註：沒聚焦且沒未存變動 → 直接換成雲端值；聚焦中或有未存變動 → 只顯示小字「雲端已有更新」，
        //   不動內容，存的時候 compare-and-set 會擋下並提示。
        const cloudHint = document.getElementById('note-text-cloud-hint');
        const live = { shop: currentShop, code, onCloud: null };
        live.onCloud = () => {
          if (!modalOpen()) { if (window.__insightNoteModalLive === live) window.__insightNoteModalLive = null; return; }
          note = cloneEntry((Store._mem[notesKey] || {})[code]) || { text: '', adjustments: [] };
          if (!isBusy() && !adjList.querySelector('.ins-adj-edit, .ins-adj-pick')) rebindAdjList();
          const cloudText = note.text || '';
          const dirty = textareaEl.value.trim() !== String(textBase).trim();
          if (document.activeElement !== textareaEl && !dirty && textSending === null) {
            textareaEl.value = cloudText;
            textBase = cloudText;
            if (cloudHint) cloudHint.hidden = true;
          } else if (cloudText !== textBase && cloudHint) {
            cloudHint.hidden = false;
          }
        };
        window.__insightNoteModalLive = live;
      },
    });
  },
  exportInsightExcel() {
    if (typeof XLSX === 'undefined') { showToast('XLSX 函式庫未載入', 'error'); return; }
    const INSIGHT_SHOPS = ['玩樂', '好麻吉', '森之旅', '維克'];
    const currentShop = (this.filter.insightShop && INSIGHT_SHOPS.indexOf(this.filter.insightShop) >= 0)
      ? this.filter.insightShop : '玩樂';
    const sKey = (type) => `ec.insight_${currentShop}_${type}`;

    const master = Store.get(sKey('master'), null);
    const weeks = Store.get(sKey('weeks'), []) || [];
    const perf  = Store.get(sKey('perf'), null);
    const notes = Store.get(sKey('notes'), {}) || {};
    if (!weeks.length) { showToast(`${currentShop} 還沒有銷售資料可匯出`, 'error'); return; }

    // 對照週：和畫面上的選擇一致
    const sales = weeks[0];
    let compareIdx = 1;
    if (this.filter.insightCompare) {
      const i = weeks.findIndex(w => w.periodKey === this.filter.insightCompare);
      if (i > 0) compareIdx = i;
    }
    const salesPrev = (compareIdx > 0 && weeks[compareIdx]) ? weeks[compareIdx] : null;
    const T = Object.assign({}, window.INSIGHT_DEFAULT_THRESHOLDS, Store.get('ec.insightThresholds', {}) || {});

    const masterByCode = master?.byCode || {};
    const prevByCode = {};
    (salesPrev?.products || []).forEach(p => { prevByCode[p.code] = p; });
    // 上週類別需要前前一週
    const salesPrevPrev = (compareIdx + 1 < weeks.length) ? weeks[compareIdx + 1] : null;
    const prevPrevByCode = {};
    (salesPrevPrev?.products || []).forEach(p => { prevPrevByCode[p.code] = p; });
    const perfByShopeeId = perf?.byShopeeId || {};

    const classify = (g, conv, clicks, imp, ctr) => {
      if (g !== null && g !== undefined) {
        const gPct = g * 100;
        if (gPct > T.explosion) return '🟡 爆發品';
        if (gPct >= T.growth) return '🟨 成長品';
        if (gPct < T.heavyDrop) return '🔴 重跌品';
        if (gPct <= T.drop) return '🟥 衰退品';
      }
      const ctrPct = (ctr || 0) * 100;
      const convPct = (conv || 0) * 100;
      if (ctrPct > T.ctrMin) {
        if (conv === 0) return '❎ 零轉換';
        if (convPct >= T.weakConvMin && convPct < T.weakConvMax) return '🟢 弱轉換';
        if (convPct >= T.lowConvMin && convPct <= T.lowConvMax) return '🟩 轉換偏低';
      }
      return '';
    };
    const groupOf = (label) => {
      if (!label) return '';
      if (label.indexOf('爆發品') >= 0 || label.indexOf('成長品') >= 0) return '成長類';
      if (label.indexOf('衰退品') >= 0 || label.indexOf('重跌品') >= 0) return '下滑類';
      if (label.indexOf('轉換') >= 0) return '轉換類';
      return '';
    };

    // 把畫面上的篩選套進來：細分類（複選）+ 點擊率<3% 開關
    let selectedClasses = this.filter.insightClass;
    if (typeof selectedClasses === 'string') selectedClasses = selectedClasses === 'all' || !selectedClasses ? [] : [selectedClasses];
    if (!Array.isArray(selectedClasses)) selectedClasses = [];
    const selectedSet = new Set(selectedClasses);
    const ctrLowFilter = !!this.filter.insightCtrLow;

    let rows = sales.products.slice().sort((a, b) => b.revenue - a.revenue).map(s => {
      const m = masterByCode[s.code] || {};
      const id = m.id || '';
      const p = id ? (perfByShopeeId[id] || {}) : {};
      const prev = prevByCode[s.code];
      const prevPrev = prevPrevByCode[s.code];
      const g = prev && prev.revenue > 0 ? (s.revenue - prev.revenue) / prev.revenue : null;
      const prevG = prev && prevPrev && prevPrev.revenue > 0 ? (prev.revenue - prevPrev.revenue) / prevPrev.revenue : null;
      const n = notes[s.code] || {};
      const adjList = (n.adjustments || []).map(a => `${a.date} ${a.text}`).join(' | ');
      const cls = classify(g, p.convRate || 0, p.clicks || 0, p.impressions || 0, p.ctr || 0);
      const prevCls = prevG !== null ? classify(prevG, 0, 0, 0, 0) : '';
      const ctrVal = p.ctr || 0;
      return {
        _classifyKey: cls.replace(/^[^\s]+\s*/, ''),
        _ctr: ctrVal,
        '商品ID': id,
        '商品編號': s.code,
        '莫筆克名稱': m.mocbicName || '',
        '商品名稱': s.name,
        '上上上週營收': prevPrev?.revenue || '',
        '上上週營收': prev?.revenue || '',
        '上週營收': s.revenue,
        '成長率': g !== null ? (g * 100).toFixed(1) + '%' : '',
        '售出件數': s.qty,
        '獲利': s.profit,
        '曝光': p.impressions || '',
        '點擊': p.clicks || '',
        '點擊率': p.ctr ? (p.ctr * 100).toFixed(2) + '%' : '',
        '轉換率': p.convRate ? (p.convRate * 100).toFixed(2) + '%' : '',
        '大類': groupOf(cls),
        '上上週類別': prevCls,
        '上週類別': cls,
        '判斷結果': (prevCls && cls) ? `${prevCls} → ${cls}` : cls,
        '可用庫存': s.stock - s.demand,
        '備註': n.text || '',
        '調整紀錄': adjList,
      };
    });

    // 套類別篩選（複選任一命中即可）
    let suffix = '';
    if (selectedSet.size > 0) {
      rows = rows.filter(r => selectedSet.has(r._classifyKey));
      suffix = `_${Array.from(selectedSet).join('+')}`;
    }
    if (ctrLowFilter) {
      rows = rows.filter(r => r._ctr > 0 && r._ctr < 0.03);
      suffix += '_點擊率低於3%';
    }
    // 移除暫存欄位
    rows.forEach(r => { delete r._classifyKey; delete r._ctr; });

    if (rows.length === 0) { showToast('目前篩選沒有任何商品可匯出', 'error'); return; }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `營運表現_${currentShop}`);
    const now = new Date();
    const fname = `洞察表_${currentShop}${suffix}_${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}.xlsx`;
    XLSX.writeFile(wb, fname);
    showToast(`已匯出 ${fname}（${rows.length} 筆）`, 'success');
  },
  // 「⬇ 匯出四週資料」（2026-12-23）：四週資料＋淨利表調整紀錄，兩個分頁。全程只讀；規則在 INS-4W-PURE。
  async exportInsight4Weeks() {
    if (_ins4w.busy) return;
    if (typeof XLSX === 'undefined') { showToast('XLSX 函式庫未載入', 'error'); return; }
    const INSIGHT_SHOPS = ['玩樂', '好麻吉', '森之旅', '維克'];
    const shop = INSIGHT_SHOPS.indexOf(this.filter.insightShop) >= 0 ? this.filter.insightShop : '玩樂';
    const weeksNow = () => Store.get(`ec.insight_${shop}_weeks`, []) || [];
    if (!ins4wHasData(weeksNow())) { showToast('此通路尚無洞察表資料', 'error'); return; }
    if (!ins4wWeeks(weeksNow()).list.length) { showToast('每一週的期間都讀不出來，沒有匯出', 'error', 6000); return; }
    // 只換按鈕那一格，不整頁重畫（捲動位置、開著的選單不動）
    const paint = () => {
      const b = document.getElementById('insight-export-4w');
      if (!b) return;
      b.outerHTML = _ins4wBtnHtml(weeksNow());
      this._bindInsight4wBtn();
    };
    const token = ++_ins4w.token;
    _ins4w.busy = true; paint();
    try {
      const st = await _ins4wPrepare(shop, token);
      if (st === 'cancel') return;
      if (st !== 'ok') { showToast('淨利表調整紀錄還沒載入完成，請稍後再按一次', 'error', 6000); return; }
      // 以下同步做完：讀到的是同一個時間點的資料
      const wk = ins4wWeeks(weeksNow());
      if (!wk.list.length) { showToast('此通路尚無洞察表資料', 'error'); return; }
      const T = Object.assign({}, window.INSIGHT_DEFAULT_THRESHOLDS, Store.get('ec.insightThresholds', {}) || {});
      const data = ins4wDataSheet(wk, Store.get(`ec.insight_${shop}_master`, null), Store.get(`ec.insight_${shop}_perf`, null), T);
      const mk = window.makeUserIdentityResolver;
      const adj = ins4wAdjSheet(Store._profitMem, shop, ins4wAdjRange(wk.list), window._growthPeriodOf, mk ? mk(Store.get(Store.KEYS.users, []) || []) : null);
      const ws1 = XLSX.utils.aoa_to_sheet([data.header, ...data.rows]);
      data.rows.forEach((r, ri) => data.fmts.forEach((z, c) => {
        const cell = z && ws1[XLSX.utils.encode_cell({ r: ri + 1, c })];
        if (cell && cell.t === 'n') cell.z = z;
      }));
      ws1['!cols'] = data.header.map((h, c) => ({ wch: c === 0 ? 12 : c === 1 ? 32 : c === 2 ? 20 : 19 }));
      const ws2 = XLSX.utils.aoa_to_sheet([adj.header, ...adj.rows]);
      ws2['!cols'] = [12, 12, 10, 60, 16, 24].map(wch => ({ wch }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws1, '四週資料');
      XLSX.utils.book_append_sheet(wb, ws2, '淨利表調整紀錄');
      const fname = ins4wFileName(shop, wk.list[0]);
      XLSX.writeFile(wb, fname);
      const tips = [];
      if (data.missing.length) tips.push(`${data.missing.join('、')} 沒有曝光資料，留空`);
      if (wk.bad) tips.push(`有 ${wk.bad} 週的期間讀不出來，沒有匯出`);
      if (adj.undated) tips.push(`有 ${adj.undated} 筆調整沒有日期或格式不對，沒有列出`);
      showToast([`已匯出 ${fname}（四週資料 ${data.rows.length} 筆、淨利表調整紀錄 ${adj.rows.length} 筆）`, ...tips].join('；'), 'success', tips.length ? 9000 : 4000);
    } catch (e) {
      console.error('[洞察表] 匯出四週資料失敗', e);
      showToast('匯出失敗，沒有產生檔案，請再試一次', 'error', 6000);
    } finally {
      if (_ins4w.token === token) { _ins4w.busy = false; paint(); }
    }
  },
  _bindInsight4wBtn() {
    const b = document.getElementById('insight-export-4w');
    if (b) b.addEventListener('click', () => this.exportInsight4Weeks());
  },
});

// ── 洞察表調整紀錄：逐筆新增 / 編輯 / 刪除（技術債 #259）─────────────────────
// 彈窗「一天一格、用「、」串起」只是【顯示層】的合併；資料層每筆都是獨立物件
// （ab17051 原設計）。編輯與刪除一律以【物件參照】定位被指定的那一筆，只動那一筆：
// 不合併同日其他筆、不改原作者 by、不受同一天 date 寫法不同（2026-06-18 / 2026/06/18）影響。
// 填寫人寫法比照淨利表 submitProfitNote：取不到登入者就【不加 by 欄位】，不寫 ''。
// ── 整月商品表現（健檢用）的畫面與小工具（流程在 App.insPerfMonthUpload）──
//   訊息存在這裡、卡片畫面從這裡讀：雲端快照造成整頁重畫時訊息不會不見。只顯示在同一個通路。
const _insPm = { busy: false, msg: null };
function _insPmSetMsg(shop, text, kind) {
  _insPm.msg = text ? { shop, text, kind: kind || '' } : null;
  const el = document.getElementById('insight-perfmonth-msg');
  if (!el || el.getAttribute('data-shop') !== shop) return;
  el.textContent = text || '';
  el.className = 'ins-pm-msg' + (kind ? ' ins-pm-msg-' + kind : '');
}
function _insPmCardHtml(shop) {
  const m = _insPm.msg && _insPm.msg.shop === shop ? _insPm.msg : null;
  return `<label class="ins-pm-card" data-drop-input="insight-perfmonth-upload">
                <div class="ins-pm-hd"><span class="ins-pm-icon">🗓️</span><span class="ins-pm-title">整月商品表現（健檢用）</span><span class="ins-pm-pick">點此上傳</span></div>
                <div class="ins-pm-sub">每月初上傳上個月整月的檔案（檔名要是 1 號到月底）</div>
                <div id="insight-perfmonth-msg" data-shop="${escapeHtml(shop)}" class="ins-pm-msg${m && m.kind ? ' ins-pm-msg-' + m.kind : ''}" role="status">${m ? escapeHtml(m.text) : ''}</div>
                <input type="file" id="insight-perfmonth-upload" class="ins-pm-input" accept=".xlsx,.xls">
              </label>`;
}
// 快照 → 資料（沒有文件回 null）。讀到本機快取當讀取失敗：不能拿快取當「雲端現值」比對。
function _insPmSnapData(snap) {
  if (!snap || typeof snap.exists !== 'function') throw new Error('讀不到文件');
  if (snap.metadata && snap.metadata.fromCache) throw new Error('連不到伺服器（讀到的是本機快取）');
  return snap.exists() ? (snap.data() || {}) : null;
}
function _insPmStable(v) {
  if (Array.isArray(v)) return '[' + v.map(_insPmStable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + _insPmStable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const _insPmRate = c => (c && c.normal > 0 ? (c.soldNormal / c.normal * 100).toFixed(1) + '%' : '—');
// 舊資料摘要（寫進 prev，不留 items）。Firestore 不接受 undefined，缺的欄位一律 null。
function _insPmPrevOf(old) {
  if (!old) return null;
  const c = old.counts || {}, n = v => (typeof v === 'number' ? v : null);
  return { uploadedAt: n(old.uploadedAt), uploadedBy: old.uploadedBy || '', uploadedByName: old.uploadedByName || '', counts: { products: n(c.products), normal: n(c.normal), soldNormal: n(c.soldNormal), soldAll: n(c.soldAll) } };
}
// 檔案的商品 ID 跟母表（master.byCode[編號].id）比重疊率。分母用檔案裡「正常」的商品（下架、刪除的商品母表本來就可能沒有）；沒有正常商品才用全部。
function _insPmOverlap(items, master) {
  const ids = new Set();
  Object.values((master && master.byCode) || {}).forEach(m => { const id = String((m && m.id) || '').trim(); if (id) ids.add(id); });
  if (!ids.size) return { hasMaster: false, pct: 0, low: true };
  const all = Object.keys(items), normal = all.filter(id => items[id][0] === 'N'), base = normal.length ? normal : all;
  const hit = base.filter(id => ids.has(id)).length;
  return { hasMaster: true, pct: Math.round(hit / base.length * 100), low: hit / base.length < 0.5 };
}
function _insPmConfirmHtml(shop, period, parsed, overlap, old) {
  const c = parsed.counts, e = escapeHtml;
  const range = `${period.from.replace(/-/g, '/')}–${period.to.slice(5).replace('-', '/')}`;
  const when = ts => (typeof ts === 'number' ? new Date(ts).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' }) : '時間不明');
  const warns = [];
  if (overlap.low) warns.push(`⚠ 這份檔案的商品跟 ${shop} 對不太起來（${overlap.hasMaster ? `重疊 ${overlap.pct}%` : '母表沒有資料'}），請確認沒有傳錯通路`);
  if (parsed.dupIds) warns.push(`⚠ 檔案裡有 ${parsed.dupIds} 列重複的商品 ID（同一商品數量取大）`);
  const oc = (old && old.counts) || {};
  return `<div class="ins-pm-confirm">
      <dl class="ins-pm-facts">
        <dt>通路</dt><dd>${e(shop)}</dd>
        <dt>月份</dt><dd>${e(range)}</dd>
        <dt>正常</dt><dd>${c.normal}</dd>
        <dt>有賣</dt><dd>${c.soldNormal}</dd>
        <dt>動銷率</dt><dd>${_insPmRate(c)}</dd>
      </dl>
      ${warns.map(w => `<div class="ins-pm-warn">${e(w)}</div>`).join('')}
      ${old ? `<div class="ins-pm-replace">${e(`會取代 ${when(old.uploadedAt)} ${old.uploadedByName || old.uploadedBy || '不明'} 傳的那一份（舊：正常 ${oc.normal == null ? '—' : oc.normal}、有賣 ${oc.soldNormal == null ? '—' : oc.soldNormal}）`)}</div>` : ''}
    </div>`;
}

function _insAdjNewEntry(date, text, username) {
  const entry = { date, text };
  const by = String(username || '').trim();
  if (by) entry.by = by;
  return entry;
}
// 需求 3 塊 5-C：洞察表調整彈窗日期下方的填寫人灰字（樣式沿用淨利表彈窗的 .pnm-entry-by，見 profit.js _pnmByHtml）。
//   同一天的多筆在畫面上併成一列 → 每筆有 by 的轉成目前姓名（停用 / 刪除加「（已停用）」，對不到用原字），
//   editedBy 跟 by 不同（trim、不分大小寫）時加「（○○ 修改）」，去重後用「、」串起。
//   🔴 沒有 by 的筆不顯示任何東西（不推算、不寫「未記錄」）；整天都沒有 by → 回空字串，該列 HTML 與改前逐字相同。
function _insAdjByHtml(entries, resolve) {
  const nameOf = (raw) => {
    const id = resolve ? resolve(raw) : null;
    return (id && id.ok) ? id.display + (id.status !== 'active' ? '（已停用）' : '') : raw;
  };
  const norm = s => s.toLowerCase();
  const labels = [];
  (entries || []).forEach(a => {
    const by = (a && typeof a.by === 'string') ? a.by.trim() : '';
    if (!by) return;
    const ed = (typeof a.editedBy === 'string') ? a.editedBy.trim() : '';
    const label = nameOf(by) + ((ed && norm(ed) !== norm(by)) ? '（' + nameOf(ed) + ' 修改）' : '');
    if (!labels.includes(label)) labels.push(label);
  });
  return labels.length ? `<span class="pnm-entry-by">${escapeHtml(labels.join('、'))}</span>` : '';
}
// 某一格（同一個 date 字串）底下的所有紀錄，依原陣列順序
function _insAdjEntriesOfDate(list, date) {
  return (list || []).filter(a => a && (a.date || '') === date);
}
// edits: [{ ref, text }]，ref 是 list 裡的原物件。空字串 / 沒改 → 該筆略過。
// 被改的那一筆：保留 date、by 等所有原欄位，只換 text；有登入者才加 editedBy / editedAt。
// 回傳 { list, changed, missing }：missing > 0 代表有 ref 已不在 list（資料被換過），呼叫端應整批放棄。
function _insAdjApplyEdits(list, edits, username, nowIso) {
  const src = list || [];
  const by = String(username || '').trim();
  const repl = new Map();
  let missing = 0;
  (edits || []).forEach(({ ref, text }) => {
    const v = String(text || '').trim();
    if (!v || v === String(ref.text || '')) return;
    if (src.indexOf(ref) < 0) { missing++; return; }
    const next = Object.assign({}, ref, { text: v });
    if (by) { next.editedBy = by; next.editedAt = nowIso; }
    repl.set(ref, next);
  });
  if (missing || repl.size === 0) return { list: src, changed: 0, missing };
  return { list: src.map(a => (repl.has(a) ? repl.get(a) : a)), changed: repl.size, missing: 0 };
}
// 只刪 ref 這一個物件（參照比對；同文字同日期的另一筆不會被誤刪）
function _insAdjRemove(list, ref) {
  const src = list || [];
  const i = src.indexOf(ref);
  if (i < 0) return { list: src, removed: false };
  return { list: src.slice(0, i).concat(src.slice(i + 1)), removed: true };
}

// ── #269 第 1 塊：洞察表調整紀錄「一次操作」純函式（目前尚無呼叫端）────────────────
// 之後要在 Firestore 交易裡用：讀雲端上【這一個商品】的最新值 → 套用這一次操作 → 只寫回這個商品。
// 交易衝突會重跑，同一個輸入可能被呼叫好幾次 → 一定要純：不改傳入物件、不讀 Store / DOM / 時間，
// 時間（date / at）與登入者（by）由呼叫端放進 op。欄位規則比照上面 _insAdj*（v738）。
//   op：{ type:'add',    date, text, by?, opId? }        date 由呼叫端格式化好（YYYY/MM/DD）
//       { type:'edit',   edits:[{ target, text }], by?, at? }
//       { type:'remove', target }
//       { type:'text',   text }                         長期備註
//   target 是開窗時看到的那一筆內容（快照，不是參照）。紀錄沒有 id → 用【全欄位、與 key 順序無關】比對；
//   別人改過那一筆（text / editedAt 不同）就比對不到 → missing，不套用（不拿舊快照蓋別人的修改）。
//   完全相同的多筆分不出差別：依序認領還沒被認領的 index。
//   edit 同 _insAdjApplyEdits：先略過空字串 / 沒改的、再檢查找不找得到，任一筆 missing 就整批不套用。
// 回傳 { entry, missing, changed }：entry 是套用後的新商品（深拷貝，不共用輸入的參照）；
//   text 與 adjustments 都空、且沒有其他欄位 → null（代表刪掉這個商品，同 autoSave 的 delete）。
//   商品層的未知欄位原樣帶過去（autoSave 會丟掉它們，那是舊碼副作用，這裡不跟）。
//   adjustments 存在但不是陣列 → throw（當成 [] 寫回去會把資料抹掉）。
// opId（呼叫端產生的字串，本函式不產生亂數）：add 帶 opId 時新紀錄多存 opId 欄位；list 裡已有同 opId → 不再 push，
//   回 { changed:false, missing:false, already:true }。為的是「commit 已成功但回應遺失、交易重跑」時不重複新增。
//   edit / remove 在同樣情況會回 missing（target 已經被自己上一輪改掉）→ 呼叫端的提示不可寫成「沒有儲存」。
//   沒帶 opId 的 add 行為不變；已存了 opId 的紀錄，target 快照也帶著 opId，全欄位比對照常對得上。
// ⚠ 給第 3 塊呼叫端：add 不碰 text、text 不碰 adjustments。舊 autoSave 每次存都順手寫入 textarea 的
//   長期備註；改用本函式後「新增一筆」不再順便存還沒失焦 / debounce 中的長期備註，呼叫端要自己處理。
function _insNoteApplyOp(entry, op) {
  const clone = (v) => {
    if (Array.isArray(v)) return v.map(clone);
    if (v && typeof v === 'object') {
      const o = {};
      Object.keys(v).forEach(k => { o[k] = clone(v[k]); });
      return o;
    }
    return v;
  };
  const same = (a, b) => {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
  };
  if (entry !== undefined && entry !== null && (typeof entry !== 'object' || Array.isArray(entry))) {
    throw new Error('_insNoteApplyOp: 商品內容不是物件');
  }
  const src = entry || {};
  if (src.adjustments !== undefined && src.adjustments !== null && !Array.isArray(src.adjustments)) {
    throw new Error('_insNoteApplyOp: adjustments 不是陣列，不套用');
  }
  if (!op || typeof op !== 'object') throw new Error('_insNoteApplyOp: 缺 op');
  const out = clone(src);
  out.text = (src.text === undefined || src.text === null) ? '' : out.text;
  let list = clone(src.adjustments || []);
  let missing = false;
  let changed = false;
  const by = String(op.by || '').trim();
  // 由前往後找第一筆跟 target 全欄位相同、且還沒被認領的
  const findIdx = (target, claimed) => {
    for (let i = 0; i < list.length; i++) {
      if (!claimed.has(i) && same(list[i], target)) return i;
    }
    return -1;
  };

  let already = false;

  if (op.type === 'add') {
    if (op.opId !== undefined && op.opId !== null && (typeof op.opId !== 'string' || !op.opId)) {
      throw new Error('_insNoteApplyOp: opId 必須是非空字串');
    }
    const t = String(op.text || '').trim();
    if (t && op.opId && list.some(a => a && a.opId === op.opId)) {
      already = true;   // 這次新增已經寫過了（交易重跑讀到自己上一輪的成果）
    } else if (t) {
      const a = { date: op.date, text: t };
      if (by) a.by = by;
      if (op.opId) a.opId = op.opId;
      list.push(a);
      changed = true;
    }
  } else if (op.type === 'edit') {
    const claimed = new Set();
    const repl = new Map();   // index → 新內容
    (op.edits || []).forEach(({ target, text }) => {
      const v = String(text || '').trim();
      const skip = !v || v === String((target && target.text) || '');
      const i = findIdx(target, claimed);
      // 略過的那筆找得到也要認領，讓同內容多筆的對應位置跟畫面上的順序一致；找不到不算 missing
      if (i >= 0) claimed.add(i);
      if (skip) return;
      if (i < 0) { missing = true; return; }
      const next = Object.assign(clone(list[i]), { text: v });
      if (by) { next.editedBy = by; next.editedAt = op.at; }
      repl.set(i, next);
    });
    if (!missing && repl.size > 0) {
      list = list.map((a, i) => (repl.has(i) ? repl.get(i) : a));
      changed = true;
    }
  } else if (op.type === 'remove') {
    const i = findIdx(op.target, new Set());
    if (i < 0) missing = true;
    else { list = list.slice(0, i).concat(list.slice(i + 1)); changed = true; }
  } else if (op.type === 'text') {
    const t = String(op.text || '').trim();
    if (t !== String(out.text || '')) { out.text = t; changed = true; }
  } else {
    throw new Error('_insNoteApplyOp: 未知的 op.type ' + op.type);
  }

  out.adjustments = list;
  const onlyKnown = Object.keys(out).every(k => k === 'text' || k === 'adjustments');
  const empty = !String(out.text || '').trim() && list.length === 0 && onlyKnown;
  const res = { entry: empty ? null : out, missing, changed };
  if (already) res.already = true;
  return res;
}

/* ═══ INS-IMPORT-PURE-BEGIN ═══ */
// 批次匯入調整（2026-12-30）。純函式，不碰畫面、不連雲端；底層新增共用上面的 _insNoteApplyOp（跟手動新增同一支）。
//   node 測試 scripts/insight-note-import.test.cjs。
// 🔴 開放的通路只有這一份清單：工具列按鈕、開窗、確認、firebase.js updateNotesTx 都看它。
const INS_NOTE_IMPORT_SHOPS = ['玩樂'];
const INS_IMP_COLS = ['編號', '調整內容'];
const insImpOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const insImpText = (v) => String(v === undefined || v === null ? '' : v).replace(/\s*[\r\n]+\s*/g, ' ').trim();
// 儲存格 → 文字：照 Excel 畫面上的樣子（前面的 0 不掉）；太長的數字 Excel 會顯示成 1.23E+11，改用原本的數字。錯誤值當空白。
function insImpCell(c) {
  if (!c || c.t === 'e' || c.t === 'z') return '';
  const w = c.w === undefined ? '' : String(c.w);
  if (c.t === 'n' && (!w || /\dE[+-]?\d/i.test(w))) return String(c.v);
  return w || String(c.v === undefined || c.v === null ? '' : c.v);
}
// 工作表 → rows（只看有內容的格子，不照 !ref 跑，免得整欄設過格式的檔案卡住）
function insImpRows(ws, decode) {
  const rows = [];
  Object.keys(ws || {}).forEach(k => {
    if (k[0] === '!') return;
    const p = decode(k);
    (rows[p.r] = rows[p.r] || [])[p.c] = insImpCell(ws[k]);
  });
  return rows;
}
// 前 10 列找標題列。回 { ok, items:[{row,code,text}] } 或 { ok:false, problem }
function insImpParse(rows) {
  const head = (r) => Array.from(r || [], v => insImpText(v).replace(/\s/g, ''));
  const top = Array.from((rows || []).slice(0, 10), head);
  const count = (r) => INS_IMP_COLS.filter(n => r.indexOf(n) >= 0).length;
  let at = -1;
  top.forEach((r, i) => { if (count(r) && (at < 0 || count(r) > count(top[at]))) at = i; });
  const h = at < 0 ? [] : top[at], miss = INS_IMP_COLS.filter(n => h.indexOf(n) < 0);
  if (miss.length) return { ok: false, problem: `第一個分頁缺少${miss.map(n => '「' + n + '」').join('、')}欄。請確認標題列有「編號」和「調整內容」。` };
  const twice = INS_IMP_COLS.filter(n => h.indexOf(n) !== h.lastIndexOf(n));
  if (twice.length) return { ok: false, problem: `標題列有兩個以上的${twice.map(n => '「' + n + '」').join('、')}欄，不知道要讀哪一欄。請只留一個。` };
  const [ci, ti] = INS_IMP_COLS.map(n => h.indexOf(n)), items = [];
  for (let i = at + 1; i < rows.length; i++) {
    const code = insImpText((rows[i] || [])[ci]), text = insImpText((rows[i] || [])[ti]);
    if (code || text) items.push({ row: i + 1, code, text });
  }
  return items.length ? { ok: true, items } : { ok: false, problem: '檔案裡沒有資料（只有標題列）。' };
}
// 日期寫法不同（2026/1/5、2026-01-05）也算同一天
const insImpDay = (v) => { const m = /^\s*(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/.exec(String(v || '')); return m ? +m[1] * 10000 + +m[2] * 100 + +m[3] : 0; };
function insImpHasDay(entry, date) {
  const d = insImpDay(date);
  return !!entry && Array.isArray(entry.adjustments) && entry.adjustments.some(a => a && insImpDay(a.date) === d);
}
// 固定的識別碼：通路＋日期＋編號＋內容一樣，算出來就一樣（重按、重匯同一份都不會重複新增）
function insImpOpId(shop, date, code, text) {
  const s = JSON.stringify([shop, date, code, text]);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const hex = (n) => (n >>> 0).toString(16).padStart(8, '0');
  return 'imp-' + String(insImpDay(date)) + '-' + hex(b) + hex(a);
}
// 分類（每一列只會落在一類）：重複 → 對不到母表 → 空白 → 今天已有 → 會匯入
function insImpPlan(items, { shop, date, byCode, notes }) {
  const n = new Map(), out = { imp: [], had: [], unknown: [], dup: [], blank: [] };
  items.forEach(it => { if (it.code) n.set(it.code, (n.get(it.code) || 0) + 1); });
  items.forEach(it => {
    if (n.get(it.code) > 1) out.dup.push(it);
    else if (!it.code || !insImpOwn(byCode, it.code)) out.unknown.push(it);
    else if (!it.text) out.blank.push(it);
    else if (insImpHasDay(insImpOwn(notes, it.code) ? notes[it.code] : null, date)) out.had.push(it);
    else out.imp.push(Object.assign({}, it, { opId: insImpOpId(shop, date, it.code, it.text) }));
  });
  return out;
}
// 交易裡用雲端最新內容再判斷一次（交易重跑時會用新的內容重算）。已經有同一個識別碼＝這批先前就寫進去了。
function insImpTxPlan(items, { date, by }) {
  return (notes) => {
    const out = { entries: {}, added: [], already: [], skipped: [] };
    items.forEach(it => {
      const cur = insImpOwn(notes, it.code) ? notes[it.code] : undefined;
      const r = _insNoteApplyOp(cur, Object.assign({ type: 'add', date, text: it.text, opId: it.opId }, by ? { by } : {}));
      if (r.already) out.already.push(it.code);
      else if (!r.changed || insImpHasDay(cur, date)) out.skipped.push(it.code);
      else { out.entries[it.code] = r.entry; out.added.push(it.code); }
    });
    return out;
  };
}
// 檔名看起來是別的通路 → 回提醒文字；看不出來 → ''
function insImpNameWarn(fileName, shop) {
  const s = String(fileName || '').toUpperCase();
  const hit = ['好麻吉', '玩樂', '森之旅', '維克', '甲配', '乙配', 'MO+', 'MOMO', 'PChome', '酷澎', '博客來', 'FriDay', '露營館'].filter(x => x !== shop && s.indexOf(x.toUpperCase()) >= 0);
  return hit.length ? `檔名裡有「${hit.join('、')}」，但現在要匯入的是「${shop}」。` : '';
}
// 雲端回傳 → 畫面訊息。again＝可以再按一次（識別碼固定，不會重複新增）
function insImpResult(r) {
  const pct = (b) => (b / r.limit * 100).toFixed(1) + '%';
  if (!r) return { ok: false, again: false, title: '沒有寫入', msg: '這個帳號是唯讀，或這裡是本機測試（已停用寫入）。雲端資料沒有變。' };
  if (r.ok) {
    const n = r.added.length + r.already.length;
    if (!n) return { ok: false, again: false, title: '沒有匯入任何一筆', msg: '這些商品今天都已經有調整了，雲端資料沒有變。' };
    if (r.missing.length) return { ok: false, again: true, title: '寫入後核對不符', msg: `有 ${r.missing.length} 筆在雲端找不到：${r.missing.slice(0, 20).join('、')}。可以再按一次，不會重複新增；還是一樣請通知 Keani。` };
    if (!r.verified) return { ok: false, again: true, title: '還沒確認完成', msg: '雲端已收到，但讀回核對時連不上。請再按一次來確認，不會重複新增。' };
    return { ok: true, again: false, title: `已匯入 ${n} 筆`, msg: r.already.length ? `其中 ${r.already.length} 筆先前已經寫入，沒有重複新增。` : '' };
  }
  if (r.error === 'cap') return { ok: false, again: false, title: '超過容量上限，整批沒有寫入', msg: `洞察表資料目前用了 ${pct(r.before)}，匯入後會到 ${pct(r.after)}，超過 85%。請通知 Keani。` };
  if (r.quota) return { ok: false, again: true, title: '沒有寫入', msg: '雲端今天的使用量已滿，整批沒有寫入。通常台灣時間下午 3～4 點恢復，恢復後再按一次就好。' };
  if (r.unknown) return { ok: false, again: true, title: '不確定有沒有寫入', msg: '沒有收到雲端回應，也讀不到雲端資料。網路恢復後請再按一次，不會重複新增。' };
  if (r.checked) return { ok: false, again: true, title: '沒有寫入', msg: '連線中斷或逾時，已從雲端核對，目前沒有這批資料。請再按一次，不會重複新增。' };
  if (r.error === 'shop-closed') return { ok: false, again: false, title: '沒有寫入', msg: '這個通路還沒有開放匯入。' };
  return { ok: false, again: false, title: '沒有寫入', msg: `雲端資料沒有變，請通知 Keani。（${r.error}）` };
}
/* ═══ INS-IMPORT-PURE-END ═══ */

// ── 批次匯入調整：視窗 ──
//   _insImp 放在模組層：寫入中關掉視窗再打開，仍然是同一批、按鈕仍然鎖著。
const INSIGHT_SHOP_OF = (app) => app.filter.insightShop || '玩樂';   // 跟洞察表頁的預設通路一樣
let _insImp = null;   // { shop, date, by, file, warn, sure, items, plan, problem, busy, tried, res, r }
const _insImpToday = () => new Date(Date.now() + 288e5).toISOString().slice(0, 10).replace(/-/g, '/');
function _insImpBtnHtml(shop) {
  return INS_NOTE_IMPORT_SHOPS.indexOf(shop) < 0 ? '' : '<button type="button" class="btn-add ins-imp-open" onclick="App.openInsNoteImport()">📥 匯入調整</button>';
}
// 開窗、選檔、確認都要過的檢查；回 ''＝可以
function _insImpBlock(shop) {
  if (window.App.isReadOnly && window.App.isReadOnly()) return '唯讀帳號不能匯入調整。';
  if (INS_NOTE_IMPORT_SHOPS.indexOf(shop) < 0) return '這個通路還沒有開放匯入。';
  const st = window.__insightShopState, api = window.__cloudInsightByShop;
  if (!st || !api || typeof api.updateNotesTx !== 'function') return '沒有連上雲端，現在不能匯入。請重新整理後再試。';
  if (st[shop] === 'failed') return `${shop} 洞察表資料讀取失敗，現在不能匯入。請重新整理後再試。`;
  if (st[shop] !== 'ready') return `${shop} 洞察表資料還在載入，請等畫面出現資料後再匯入。`;
  return '';
}
function _insImpReplan() {
  const s = _insImp, master = Store.get(`ec.insight_${s.shop}_master`, null) || {};
  s.names = master.byCode || {};
  s.plan = insImpPlan(s.items, { shop: s.shop, date: s.date, byCode: s.names, notes: Store.get(`ec.insight_${s.shop}_notes`, {}) || {} });
}
function _insImpListHtml(title, list, kind) {
  if (!list.length) return '';
  const s = _insImp;
  const name = (c) => { const m = insImpOwn(s.names, c) ? s.names[c] : null; return (m && (m.name || m.mocbicName)) || ''; };
  const rows = list.map(it => `<tr><td>${it.row}</td><td class="ins-imp-code">${escapeHtml(it.code || '（沒有編號）')}</td><td>${escapeHtml(name(it.code))}</td><td>${escapeHtml(it.text || '（空白）')}</td></tr>`).join('');
  return `<details class="ins-imp-list ins-imp-${kind}"${kind === 'dup' || kind === 'unknown' ? ' open' : ''}><summary>${title}：${list.length} 筆</summary>
    <div class="ins-imp-scroll"><table><thead><tr><th>列</th><th>編號</th><th>商品名稱</th><th>調整內容</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}
function _insImpRender() {
  const box = document.getElementById('ins-imp'), s = _insImp;
  if (!box || !s) return;
  const pick = (label) => `<label class="btn-ghost ins-imp-pick">${label}<input type="file" accept=".xlsx,.xls" onchange="App.insNoteImportFile(this)"></label>`;
  const close = '<button type="button" class="btn-ghost" onclick="App.closeModal()">關閉</button>';
  const head = `<div class="ins-imp-facts"><span>通路 <b>${escapeHtml(s.shop)}</b></span><span>日期 <b>${escapeHtml(s.date)}</b></span>${s.file ? `<span>檔案 <b>${escapeHtml(s.file)}</b></span>` : ''}</div>`;
  if (s.res && !s.res.again) {
    const sk = s.r && s.r.ok ? s.r.skipped : [];
    box.innerHTML = head + `<div class="ins-imp-msg ${s.res.ok ? 'is-ok' : 'is-bad'}" role="status"><b>${escapeHtml(s.res.title)}</b>${s.res.msg ? '<br>' + escapeHtml(s.res.msg) : ''}</div>`
      + _insImpListHtml('預覽後才有人打過今天的調整，已跳過', s.plan.imp.filter(it => sk.indexOf(it.code) >= 0), 'unknown')
      + `<div class="ins-imp-ftr">${pick('匯入另一個檔案')}${close}</div>`;
    return;
  }
  if (!s.plan) {
    box.innerHTML = head + `<p class="ins-imp-help">選一個 Excel 檔，讀第一個分頁的「編號」「調整內容」兩欄。選完會先預覽，還不會寫入。<br>編號開頭有 0 的，請在 Excel 把那一欄設成「文字」格式。</p>`
      + (s.problem ? `<div class="ins-imp-msg is-bad" role="alert">${escapeHtml(s.problem)}</div>` : '')
      + `<div class="ins-imp-ftr"><button type="button" class="btn-ghost" onclick="App.insNoteImportTemplate()">⬇ 下載範本</button>${pick('選擇檔案')}</div>`;
    return;
  }
  const p = s.plan, n = p.imp.length, off = s.busy || !n || (s.warn && !s.sure);
  box.innerHTML = head
    + (s.notice ? `<div class="ins-imp-msg is-warn" role="status">${escapeHtml(s.notice)}</div>` : '')
    + (s.warn ? `<label class="ins-imp-msg is-warn"><input type="checkbox" ${s.sure ? 'checked ' : ''}${s.busy ? 'disabled ' : ''}onchange="App.insNoteImportSure(this.checked)"> ${escapeHtml(s.warn)}我確定要匯到「${escapeHtml(s.shop)}」。</label>` : '')
    + _insImpListHtml('會匯入', p.imp, 'imp')
    + _insImpListHtml('同一個編號出現兩次以上，全部不匯入，請修改檔案', p.dup, 'dup')
    + _insImpListHtml(`編號對不到${s.shop}母表，不匯入`, p.unknown, 'unknown')
    + _insImpListHtml('今天已經有調整，跳過', p.had, 'had')
    + _insImpListHtml('調整內容空白，跳過', p.blank, 'blank')
    + (n ? '' : '<div class="ins-imp-msg is-warn">沒有可以匯入的資料。</div>')
    + (s.res ? `<div class="ins-imp-msg is-bad" role="alert"><b>${escapeHtml(s.res.title)}</b><br>${escapeHtml(s.res.msg)}</div>` : '')
    + `<div class="ins-imp-ftr">${s.busy ? '' : pick('換一個檔案')}<button type="button" class="btn-add" ${off ? 'disabled ' : ''}onclick="App.confirmInsNoteImport()">${s.busy ? '匯入中，請稍候…' : `確認匯入 ${n} 筆`}</button></div>`;
}
Object.assign(App, {
  openInsNoteImport() {
    const shop = INSIGHT_SHOP_OF(this);
    if (!(_insImp && _insImp.busy)) {
      const bad = _insImpBlock(shop);
      if (bad) { showToast(bad, 'error'); return; }
      _insImp = { shop, date: _insImpToday() };
    }
    this.openModal({ title: '匯入調整', width: '760px', hideFooter: true, bodyHtml: '<div id="ins-imp"></div>', onMount: _insImpRender });
  },
  insNoteImportTemplate() {
    const ws = XLSX.utils.aoa_to_sheet([INS_IMP_COLS]), wb = XLSX.utils.book_new();
    ws['!cols'] = [{ wch: 18 }, { wch: 60 }];
    XLSX.utils.book_append_sheet(wb, ws, '匯入調整');
    XLSX.writeFile(wb, '洞察表_匯入調整_範本.xlsx');
  },
  async insNoteImportFile(input) {
    const f = input.files && input.files[0], old = _insImp;
    if (!f || !old || old.busy) return;
    const s = _insImp = { shop: old.shop, date: _insImpToday(), file: f.name, warn: insImpNameWarn(f.name, old.shop) };
    let parsed;
    try {
      const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array' });
      parsed = insImpParse(insImpRows(wb.Sheets[wb.SheetNames[0]], XLSX.utils.decode_cell));
    } catch (e) { console.error('[洞察表] 匯入調整：檔案讀不懂', e); parsed = { ok: false, problem: '這個檔案打不開，請確認是 Excel 檔（.xlsx 或 .xls）。' }; }
    if (_insImp !== s) return;   // 讀檔期間又選了別的檔、或重開視窗
    if (parsed.ok) { s.items = parsed.items; _insImpReplan(); } else s.problem = parsed.problem;
    _insImpRender();
  },
  insNoteImportSure(v) { if (_insImp && !_insImp.busy) { _insImp.sure = !!v; _insImpRender(); } },
  async confirmInsNoteImport() {
    const s = _insImp;
    if (!s || s.busy || !s.plan || !s.plan.imp.length || (s.warn && !s.sure)) return;
    const bad = _insImpBlock(s.shop);
    if (bad) { showToast(bad, 'error'); return; }
    // 預覽放到隔天才按：日期會變，重新預覽再請他確認。已經送出過的那批沿用原本的日期，識別碼才會一樣。
    if (!s.tried && s.date !== _insImpToday()) {
      s.date = _insImpToday(); s.notice = '日期已經換到新的一天，已重新整理預覽，請再確認一次。'; _insImpReplan(); _insImpRender(); return;
    }
    s.busy = true; s.tried = true; s.res = null; s.notice = '';
    _insImpRender();
    const by = String((window.App.currentUser && window.App.currentUser.username) || '');
    const expect = {};
    s.plan.imp.forEach(it => { expect[it.code] = it.opId; });
    try { s.r = await window.__cloudInsightByShop.updateNotesTx(s.shop, insImpTxPlan(s.plan.imp, { date: s.date, by }), expect); }
    catch (e) { console.error('[洞察表] 匯入調整失敗', e); s.r = { ok: false, error: 'unexpected', unknown: true }; }
    s.busy = false;
    s.res = insImpResult(s.r);
    const box = document.getElementById('ins-imp'), bd = document.getElementById('modal-backdrop');
    if (box && bd && bd.classList.contains('show')) _insImpRender();
    else showToast(`匯入調整：${s.res.title}${s.res.msg ? '。' + s.res.msg : ''}`, s.res.ok ? '' : 'error', 8000);   // 視窗已經關掉
  },
});
Object.assign(window, { INS_NOTE_IMPORT_SHOPS });

// ── #269 第 3 塊：彈窗寫入用的小工具（純函式為主）──────────────────────────────
// 一次交易套多個 op（例：長期備註有未存變動時，[text, add] 合成一筆一起寫，不會半套）。
//   依序套用 _insNoteApplyOp；任一個 missing → 整批不套用，entry 回目前內容（正規化後）。
//   text op 帶 base（彈窗最後一次看到的雲端長期備註）→ compare-and-set：雲端目前 text 跟 base 不同就回 missing，
//   不拿我的版本蓋掉別人剛改的長期備註。呼叫端約定：text op 只會單獨送、或跟 add 一起送（不跟 edit / remove 混），
//   所以「ops 含 text 又回 missing」就是長期備註衝突（add 不會 missing）。
function _insNoteApplyOps(entry, ops) {
  const blank = _insNoteApplyOp(entry, { type: 'edit', edits: [] });   // 不改任何東西，只取正規化後的目前內容
  let cur = entry;
  let last = blank.entry;
  let changed = false;
  let already = false;
  for (const op of (ops || [])) {
    if (op && op.type === 'text' && op.base !== undefined) {
      const now = (cur && cur.text !== undefined && cur.text !== null) ? String(cur.text) : '';
      if (now !== String(op.base)) return { entry: blank.entry, missing: true, changed: false };
    }
    const r = _insNoteApplyOp(cur, op);
    if (r.missing) return { entry: blank.entry, missing: true, changed: false };
    if (r.changed) changed = true;
    if (r.already) already = true;
    last = r.entry;
    cur = r.entry === null ? undefined : r.entry;
  }
  const res = { entry: last, missing: false, changed };
  if (already) res.already = true;
  return res;
}

// updateNoteTx 的結果 → 畫面要怎麼反應。kind：'add' | 'add+text' | 'edit' | 'remove' | 'text'；ctx.addText 是新增的文字。
// 回傳 { level, text, ms, success, keepDraft, refresh }：level 是 showToast 的 type（null = 不提示）；
//   success = 雲端已是期望狀態；keepDraft = 輸入框 / 草稿要保留；refresh = 用 r.entry（雲端目前內容）刷新彈窗。
// r 是 undefined = 被唯讀角色防護或本機測試防護擋下（唯讀防護自己會跳提示）→ 這裡不再提示、保留輸入。
// #594：r.quota = 雲端額度用完（請求被拒、確定沒寫入）。額度在美西午夜重算＝台灣下午 4 點（美國夏令時間 3 點），所以寫「3～4 點」。
//   刪除沒有內容要保留，第二句改成「再按一次刪除」；編輯失敗後那一列會還原成原文（既有行為），所以只說「請再改一次」；
//   長期備註框的字會留著，才說「內容還在視窗裡」。
const INS_NOTE_QUOTA_MSG = Object.freeze({
  add: '雲端今天的使用量已滿，這筆沒有存進去。通常台灣時間下午 3～4 點恢復，恢復後再按一次就好（不用重新整理，內容還在）。',
  edit: '雲端今天的使用量已滿，這次沒有存進去。通常台灣時間下午 3～4 點恢復，恢復後請再改一次。',
  text: '雲端今天的使用量已滿，這次沒有存進去。通常台灣時間下午 3～4 點恢復，恢復後再按一次就好。內容還在視窗裡，請先不要關。',
  remove: '雲端今天的使用量已滿，這筆沒有刪掉。通常台灣時間下午 3～4 點恢復，恢復後再按一次刪除就好。',
});
function _insNoteResultMsg(r, kind, ctx) {
  const short = (s, n) => { const t = String(s || ''); return t.length > n ? t.slice(0, n) + '…' : t; };
  const hasText = kind === 'text' || kind === 'add+text';
  const isAdd = kind === 'add' || kind === 'add+text';
  if (!r) return { level: null, text: '', ms: 0, success: false, keepDraft: true, refresh: false };
  if (r.ok) {
    if (!r.changed && !r.already) return { level: null, text: '', ms: 0, success: true, keepDraft: false, refresh: true };
    const text = isAdd ? `✓ 已加入：${short(ctx && ctx.addText, 20)}` : '✓ 已儲存';
    return { level: 'success', text, ms: 2200, success: true, keepDraft: false, refresh: true };
  }
  if (r.missing) {
    const text = hasText
      ? `長期備註剛被別人改過（雲端：『${short(r.entry && r.entry.text, 40)}』）。你的內容還在輸入框，再離開一次輸入框就會以你的為準`
      : '這筆紀錄剛剛被別人改過或刪除，畫面已更新為最新內容，請再確認一次';
    return { level: 'error', text, ms: 6000, success: false, keepDraft: true, refresh: true };
  }
  if (r.quota) {
    const text = isAdd ? INS_NOTE_QUOTA_MSG.add : kind === 'remove' ? INS_NOTE_QUOTA_MSG.remove : kind === 'text' ? INS_NOTE_QUOTA_MSG.text : INS_NOTE_QUOTA_MSG.edit;
    return { level: 'error', text, ms: 10000, success: false, keepDraft: true, refresh: false };
  }
  if (r.unknown) {
    const text = isAdd
      ? '網路不穩，這次儲存未確認，畫面稍後會依雲端更新。若一陣子後沒出現，可以再按一次（不會重複新增）'
      : '網路不穩，這次儲存未確認，畫面稍後會依雲端更新';
    return { level: 'info', text, ms: 6000, success: false, keepDraft: true, refresh: false };
  }
  const REASON = {
    'no-cloud': '雲端尚未就緒', 'bad-shop': '通路不正確', 'bad-code': '商品編號不正確', 'bad-applyFn': '程式參數錯誤',
    'doc-missing': '雲端找不到這個通路的資料', 'notes-not-map': '雲端調整紀錄格式異常',
    'apply-error': '資料格式異常', 'apply-bad-result': '資料格式異常', 'invalid-value': '內容含無法儲存的值',
  };
  const err = String(r.error || '');
  const reason = REASON[err] || (err.indexOf('tx-error:') === 0 ? '雲端錯誤 ' + err.slice(9) : (err || '未知錯誤'));
  const admin = ['doc-missing', 'notes-not-map', 'apply-error', 'apply-bad-result'].indexOf(err) >= 0 ? '，請通知管理員' : '';
  // #599：編輯失敗後那一列會還原成原文（既有行為），所以編輯不說「內容已保留」
  const tail = kind === 'edit' ? '這次沒有存進去，請稍後再改一次' : '內容已保留，請稍後再試';
  return { level: 'error', text: `儲存失敗（${reason}），${tail}${admin}`, ms: 6000, success: false, keepDraft: true, refresh: false };
}

// 新增的草稿：{ [`${shop}|${code}`]: { addText, opId } }。沒確認（失敗 / 未確認）的輸入重按時沿用同一個 opId，
//   搭配 _insNoteApplyOp 的 opId 冪等 → 第一次其實寫成功了也不會重複新增。文字改了就是另一筆、換新 opId。
function _insNoteDraftOpId(draft, text, makeId) {
  return (draft && draft.addText === text && typeof draft.opId === 'string' && draft.opId) ? draft.opId : makeId();
}
function _insNoteNewOpId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}
// #300：上傳卡片 ✕ 的清除計畫。純函式：不讀全域、不改輸入，可在 node vm 單獨測。
//   shop：目前通路；piece：卡片 key；weeks：目前的 ec.insight_{shop}_weeks（陣列，新→舊）；shops：允許的通路清單。
//   回傳 [{ key, value }]，呼叫端逐一 Store.set(key, value)（雲端模式經 forKey 路由寫進 app/insight_{通路}）。
//   perf：目前的 ec.insight_{shop}_perf（只有清商品表現時用）。
//   ・master / perf → 該 key 設成 null。清 perf 時，同一期間那一週保存的曝光（perfPack）也一起拿掉，其他週不動。
//   ・sales / salesPrev / salesPrevPrev 是同一個 weeks 陣列的第 0 / 1 / 2 槽 → 只把那一槽設成 null、其他槽原位保留
//     （不移位；隱藏的第 4 週 weeks[3] 也保留）；整個陣列都空了才把 weeks 設成 null。
//   🔴 白名單外的 piece、不在清單的通路、key 以 _notes 結尾（人工調整紀錄）一律不輸出 → 回 []。
const INS_CLEAR_PIECES = Object.freeze({ master: 'master', perf: 'perf', sales: 0, salesPrev: 1, salesPrevPrev: 2 });
function _insClearPiecePlan(shop, piece, weeks, shops, perf) {
  if (typeof shop !== 'string' || !shop || !Array.isArray(shops) || shops.indexOf(shop) < 0) return [];
  if (typeof piece !== 'string' || !Object.prototype.hasOwnProperty.call(INS_CLEAR_PIECES, piece)) return [];
  const t = INS_CLEAR_PIECES[piece];
  let out;
  if (typeof t === 'string') {
    out = [{ key: `ec.insight_${shop}_${t}`, value: null }];
    const ws = t === 'perf' ? insWpDropPack(weeks, perf) : null;
    if (ws) out.push({ key: `ec.insight_${shop}_weeks`, value: ws });
  } else {
    const ws = Array.isArray(weeks) ? weeks.slice() : [];
    if (t < ws.length) ws[t] = null;   // 槽位不存在就不補長度（同舊行為）
    out = [{ key: `ec.insight_${shop}_weeks`, value: ws.every(w => !w) ? null : ws }];
  }
  return out.filter(op => /^ec\.insight_.+_(master|weeks|perf)$/.test(op.key) && !/_notes$/.test(op.key));
}
/* ═══ INS-SLIM-PURE-BEGIN：洞察表上傳內容瘦身（2026-11-19）純函式，node 測試用標記抽取 ═══ */
// 只存有讀取端的欄位。2026-11-19 盤點：商品表現每個商品的 name、每週銷售每列的 cost 全 repo 沒有任何地方讀
//   （畫面品名來自每週銷售與母表；獲利 profit 另外存），好麻吉這兩樣合計約 225KB → 上傳時不再存。
//   舊資料裡已經有的 name／cost 讀進來照常運作（沒有人讀它），下一次上傳自然消失；不搬正式資料。
//   🔴 之後如果要在畫面用到這兩樣，要先改回來存、再請大家重新上傳。
// 每週銷售的一列商品（同品號各規格累加前的初始值）
function _insSalesNewRow(code, name) {
  return { code, name, stock: 0, demand: 0, revenue: 0, profit: 0, qty: 0 };
}
// 商品表現的一個商品：同一 ID 在多個分頁重複出現時取最大值；ctr／conv 傳 null＝這個分頁沒有那一欄，沿用前值。
function _insPerfEntry(prev, imp, clk, ctr, conv) {
  const p = prev || { impressions: 0, clicks: 0, ctr: 0, convRate: 0 };
  return {
    impressions: Math.max(p.impressions, imp),
    clicks: Math.max(p.clicks, clk),
    ctr: ctr === null || ctr === undefined ? p.ctr : Math.max(p.ctr, ctr),
    convRate: conv === null || conv === undefined ? p.convRate : Math.max(p.convRate, conv),
  };
}
// 把每一週每列的 cost 拿掉（舊版上傳留下的）。不改輸入；本來就沒有 cost 的那一週回傳同一個物件；null 槽、不認得的形狀原樣保留。
function _insWeeksStripCost(weeks) {
  if (!Array.isArray(weeks)) return weeks;
  return weeks.map(w => {
    if (!w || typeof w !== 'object' || !Array.isArray(w.products)) return w;
    if (!w.products.some(p => p && typeof p === 'object' && Object.prototype.hasOwnProperty.call(p, 'cost'))) return w;
    return Object.assign({}, w, { products: w.products.map(p => {
      if (!p || typeof p !== 'object' || !Object.prototype.hasOwnProperty.call(p, 'cost')) return p;
      const o = Object.assign({}, p); delete o.cost; return o;
    }) });
  });
}
/* ═══ INS-SLIM-PURE-END ═══ */
/* ═══ INS-DOC-CAP-PURE-BEGIN：洞察表上傳前的單檔上限預檢（2026-11-19）純函式，node 測試用標記抽取 ═══ */
// 這次上傳寫上去之後，app/insight_{通路} 整份的實際大小（Firestore 規則，firebase.js __insightDocMeasure）超過這個比例 ⇒ 不寫。
//   只擋三種上傳（母表／每週銷售／商品表現）；調整紀錄（_notes）不擋——留下的空間就是給每天的調整紀錄用的。
const INS_DOC_BLOCK_RATIO = 0.95;
// bytes＝寫上去之後整份文件的大小；limit＝單檔上限（1,048,576）。回 { ok, pct, msg }；pct＝百分比（一位小數）。量不到（bytes 不是數字）⇒ 放行、pct null。
function insDocCapVerdict(shop, bytes, limit, blockRatio) {
  if (typeof bytes !== 'number' || !isFinite(bytes) || !(limit > 0)) return { ok: true, pct: null, msg: '' };
  const ratio = bytes / limit, pct = Math.round(ratio * 1000) / 10;
  if (ratio <= blockRatio) return { ok: true, pct, msg: '' };
  return { ok: false, pct, msg: shop + '洞察表資料已接近雲端單檔上限（目前 ' + pct.toFixed(1) + '%），這次沒有上傳，雲端資料沒有變。請通知 Keani 處理。' };
}
// checks＝[{ shop, key, value }]；measure(shop, key, value) → { bytes, limit } 或 null（量不到）。
//   同一個通路有好幾筆（例：weeks＋perf 一起換）⇒ 用「全部換掉之後」的大小判斷，那幾筆的 bytes 都是合計。大小是逐欄相加的，
//   所以合計＝目前整份＋每一筆各自的增減；目前整份用一個不存在的欄位名量出來再扣掉那個欄位（1 個字的欄位名 2＋null 1）。
//   全部量完才回 { results:[{ shop, key, bytes, pct, ok, measured, msg }], blocked: 第一個超過的那筆或 null, unmeasured:[通路…] }。
//   呼叫端要在「任何一筆寫入之前」呼叫：blocked 不是 null ⇒ 一筆都不寫。
function insDocCapCheckAll(checks, measure, blockRatio) {
  const results = [], unmeasured = [];
  let blocked = null;
  const list = Array.isArray(checks) ? checks : [];
  const sizeOf = (shop, key, value) => { let m = null; try { m = measure(shop, key, value); } catch (e) { m = null; } return m && typeof m.bytes === 'number' && isFinite(m.bytes) ? m : null; };
  list.forEach(c => {
    let m = sizeOf(c.shop, c.key, c.value);
    const same = list.filter(x => x.shop === c.shop);
    if (m && same.length > 1) {
      const probe = sizeOf(c.shop, '_', null), all = same.map(x => sizeOf(x.shop, x.key, x.value));
      const base = probe ? probe.bytes - 3 : 0;
      m = probe && all.every(Boolean) ? { bytes: base + all.reduce((a, x) => a + x.bytes - base, 0), limit: m.limit } : null;
    }
    const measured = !!(m && typeof m.bytes === 'number' && isFinite(m.bytes) && m.limit > 0);
    const v = measured ? insDocCapVerdict(c.shop, m.bytes, m.limit, blockRatio) : { ok: true, pct: null, msg: '' };
    if (!measured) unmeasured.push(c.shop);
    const row = { shop: c.shop, key: c.key, bytes: measured ? m.bytes : null, pct: v.pct, ok: v.ok, measured, msg: v.msg };
    results.push(row);
    if (!v.ok && !blocked) blocked = row;
  });
  return { results, blocked, unmeasured };
}
// 檢查沒過、沒有寫入（不是解析失敗）：catch 直接顯示原句
function _insStopErr(msg) { const e = new Error(msg); e.insStop = true; return e; }
// 上傳流程 catch 的提示：預檢擋下的（err.insCap）直接顯示原句，其他照舊冠「解析失敗：」。
function _insUploadErrMsg(err) {
  const msg = (err && err.message) || String(err);
  return (err && (err.insCap || err.insReady || err.insStop)) ? msg : ('解析失敗：' + msg);
}
/* ═══ INS-DOC-CAP-PURE-END ═══ */
/* ═══ INS-WP-PURE-BEGIN：洞察表每週保存曝光、點擊率、轉換率（2026-12-23）純函式，node 測試 scripts/insight-weekly-perf.test.cjs ═══ */
// 每週的商品表現存在 ec.insight_{通路}_weeks 那一週的 perfPack：{ v:1, from, to（含當天，'YYYY/MM/DD'）, uploadedAt, uploadedBy, fileName, rows }。
//   rows 是一個字串「商品ID,曝光,點擊率,轉換率;…」：🔴 不要改成以商品 ID 為 key 的物件（索引與容量會多好幾倍）。
//   ec.insight_{通路}_perf 照舊只放最新一份給畫面用。這一段不碰 Store／DOM／時間，也不改傳進來的物件。日期函式借用 INS-4W-PURE。
function insWpPack(byShopeeId, meta) {
  const num = v => (typeof v === 'number' && isFinite(v) ? v : 0), r6 = v => +num(v).toFixed(6);
  const rows = Object.keys(byShopeeId || {}).filter(id => id && !/[,;]/.test(id)).map(id => {
    const e = byShopeeId[id] || {};
    return `${id},${num(e.impressions)},${r6(e.ctr)},${r6(e.convRate)}`;
  });
  if (!rows.length) return null;
  return { v: 1, from: meta.from, to: meta.to, uploadedAt: meta.uploadedAt || null, uploadedBy: meta.uploadedBy || '', fileName: meta.fileName || '', rows: rows.join(';') };
}
// 沒有這個欄位 ⇒ null；格式壞掉 ⇒ 一樣 null（當作沒有資料）並 console.warn，不丟錯
function insWpUnpack(pack) {
  if (pack === null || pack === undefined) return null;
  const bad = why => { console.warn('[洞察表] 保存的每週曝光讀不懂，當作沒有資料：' + why); return null; };
  if (typeof pack !== 'object' || pack.v !== 1) return bad('版本不對');
  if (!ins4wIsDate(pack.from) || !ins4wIsDate(pack.to)) return bad('期間不對');
  if (typeof pack.rows !== 'string' || !pack.rows) return bad(`${pack.from} 沒有內容`);
  const byId = {};
  for (const line of pack.rows.split(';')) {
    const c = line.split(','), n = c.slice(1).map(v => (/^\d/.test(v) ? Number(v) : NaN));
    if (c.length !== 4 || !c[0] || !n.every(isFinite)) return bad(`${pack.from} 有一列格式不對`);
    byId[c[0]] = { impressions: n[0], ctr: n[1], convRate: n[2] };
  }
  return { from: pack.from, to: pack.to, byId };
}
const _insWpAdd = (day, n) => { const [y, m, d] = day.split('/').map(Number), e = new Date(Date.UTC(y, m - 1, d + n)); return `${e.getUTCFullYear()}/${_ins4wPad(e.getUTCMonth() + 1)}/${_ins4wPad(e.getUTCDate())}`; };
const insWpLabel = p => `${p.from.slice(5)}–${p.to.slice(5)}`;
// 時間（毫秒）→ 台灣那一天之前，最近一個已經結束的週一～週日
function insWpGuess(ms) {
  const t = new Date(ms + 8 * 3600 * 1000);
  const day = `${t.getUTCFullYear()}/${_ins4wPad(t.getUTCMonth() + 1)}/${_ins4wPad(t.getUTCDate())}`, mon = _insWpAdd(day, -((t.getUTCDay() + 6) % 7));
  return { from: _insWpAdd(mon, -7), to: _insWpAdd(mon, -1) };
}
// 上傳的檔案是哪個期間：檔名有「8碼_8碼」而且都是真的日期就用檔名，否則依上傳時間推算（guess:true）
function insWpFilePeriod(fileName, now) {
  const m = /(?:^|\D)(\d{4})(\d{2})(\d{2})_(\d{4})(\d{2})(\d{2})(?!\d)/.exec(String(fileName || ''));
  const p = m && { from: `${m[1]}/${m[2]}/${m[3]}`, to: `${m[4]}/${m[5]}/${m[6]}` };
  if (p && ins4wIsDate(p.from) && ins4wIsDate(p.to)) return { from: p.from, to: p.to, guess: false };
  return Object.assign(insWpGuess(now), { guess: true });
}
const insWpIsWeek = p => !!p && ins4wIsDate(p.from) && p.to === _insWpAdd(p.from, 6);
// perf 是哪一週的 → { from, to } 或 null。有記期間就只認那個期間（不是一週 ⇒ null，不可以當成某一週的資料）；沒記（舊版上傳的）用上傳時間推算。
function insWpPerfPeriod(perf) {
  if (!perf || !perf.byShopeeId) return null;
  if (perf.from || perf.to) return insWpIsWeek(perf) ? { from: perf.from, to: perf.to } : null;
  const t = typeof perf.uploadedAt === 'number' ? perf.uploadedAt : Date.parse(perf.uploadedAt || '');
  return isFinite(t) ? insWpGuess(t) : null;
}
// 期間相同的那一週在陣列的第幾格，沒有回 -1
const insWpFind = (weeks, p) => (p ? weeks.findIndex(w => { const q = w && ins4wPeriod(w.period); return !!q && q.from === p.from && q.last === p.to; }) : -1);
const _insWpPut = (weeks, i, pack) => weeks.map((w, k) => (k === i ? Object.assign({}, w, { perfPack: pack }) : w));
const _insWpFromPerf = (perf, p) => insWpPack(perf.byShopeeId, { from: p.from, to: p.to, uploadedAt: perf.uploadedAt, uploadedBy: perf.uploadedBy, fileName: perf.fileName });
// perf 要被換掉、或週次要往後推之前先呼叫：perf 所屬那一週還沒有 perfPack ⇒ 補進去（舊分頁傳的、上線前傳的不會丟）。不用補就回同一個陣列。
function insWpKeepPerf(weeks, perf) {
  const p = insWpPerfPeriod(perf), i = insWpFind(weeks, p);
  if (i < 0 || weeks[i].perfPack) return weeks;
  const pack = _insWpFromPerf(perf, p);
  return pack ? _insWpPut(weeks, i, pack) : weeks;
}
// 上傳銷售排行：slot＝第幾格（0＝上週），entry＝這次的那一週。回 { weeks（新陣列）, shifted }。
function insWpSalesPlan(weeks, slot, entry, perf) {
  const old = insWpKeepPerf(Array.isArray(weeks) ? weeks : [], perf), out = old.slice();
  const p = ins4wPeriod(entry.period), at = p && { from: p.from, to: p.last };
  // 這一週原本就有保存的 ⇒ 沿用；沒有而 perf 剛好是這一週的（先傳商品表現、後傳銷售）⇒ 放進去
  const kept = at && old.find(w => w && w.perfPack && insWpFind([w], at) === 0), pf = insWpPerfPeriod(perf);
  const pack = kept ? kept.perfPack : at && pf && pf.from === at.from && pf.to === at.to ? _insWpFromPerf(perf, pf) : null;
  const shifted = slot === 0 && !!out[0] && out[0].periodKey !== entry.periodKey;
  if (shifted) { out[3] = out[2] || null; out[2] = out[1] || null; out[1] = out[0]; }
  while (out.length <= slot) out.push(null);
  out[slot] = pack ? Object.assign({}, entry, { perfPack: pack }) : entry;
  if (out.length > 4) out.length = 4;
  return { weeks: out, shifted };
}
// 上傳商品表現要存到哪裡。period＝insWpFilePeriod 的結果。回 { kind, idx, label, text, red, extra:[補充說明] }：
//   newest＝最新那週（那一週＋perf）　older＝較舊的某週（只有那一週）　newer＝比最新週還新，等銷售（只有 perf）
//   notweek＝不是一週（只有 perf，不算任何一週）　block＝擋下
function insWpPerfPlan(weeks, perf, period) {
  const ws = Array.isArray(weeks) ? weeks : [], label = insWpLabel(period), tail = period.guess ? '（檔名沒有期間，依上傳日推算）' : '';
  const list = ws.map(w => w && ins4wPeriod(w.period)).filter(Boolean).sort((a, b) => (a.from < b.from ? 1 : -1));
  const newest = list[0] || null, oldest = list[list.length - 1] || null, extra = [];
  const out = (kind, idx, text) => ({ kind, idx, label, text: text + (kind === 'notweek' ? '' : tail), red: kind === 'notweek', extra });
  // 先傳商品表現、銷售還沒到的那一份只存在 perf：這次換掉它就沒有了，要講
  const pf = insWpPerfPeriod(perf);
  const wait = pf && newest && pf.from > newest.last && !(pf.from === period.from && pf.to === period.to);
  const warnWait = () => { if (wait) extra.push(`先前上傳的 ${insWpLabel(pf)} 商品表現還在等銷售排行，會被這份換掉，之後那一週要重傳。`); };
  if (!insWpIsWeek(period)) {
    warnWait();
    extra.push('仍要寫入的話，只會更新目前畫面的商品表現，不會存進任何一週。');
    return out('notweek', -1, `檔名是 ${period.from}～${period.to}，不是一週`);
  }
  const idx = insWpFind(ws, period);
  if (idx >= 0) {
    if (ws[idx].perfPack) extra.push('這一週原本保存的商品表現會換成這份。');
    if (period.from !== newest.from) return out('older', idx, `補 ${label} 的資料，不影響目前畫面`);
    warnWait();
    return out('newest', idx, `存到 ${label} 這一週（目前最新的一週），畫面也會換成這份`);
  }
  if (!newest || period.from > newest.last) {
    warnWait();
    return out('newer', -1, `${label} 的銷售排行還沒上傳：先更新目前畫面，等那一週的銷售上傳時自動放進去`);
  }
  if (period.from < oldest.from) return out('block', -1, `這份是 ${label} 的資料，比目前保存的最舊一週（${oldest.label}）還舊，沒有寫入`);
  return out('block', -1, `目前保存的週次裡沒有 ${label} 這一週，沒有寫入。請先上傳那一週的銷售排行`);
}
// 照 plan 算出要寫的內容：{ weeks: 新陣列或 null（不用寫）, perf: 新的 perf 或 null（不用寫） }
function insWpPerfApply(weeks, perf, plan, perfValue) {
  const ws = Array.isArray(weeks) ? weeks : [], put = arr => _insWpPut(arr, plan.idx, _insWpFromPerf(perfValue, perfValue));
  if (plan.kind === 'older') return { weeks: put(ws), perf: null };
  const kept = insWpKeepPerf(ws, perf), next = plan.kind === 'newest' ? put(kept) : kept;
  return { weeks: next === ws ? null : next, perf: perfValue };
}
// ✕ 商品表現：拿掉同一期間那一週的 perfPack。沒有要拿的回 null
function insWpDropPack(weeks, perf) {
  const ws = Array.isArray(weeks) ? weeks : [], i = insWpFind(ws, insWpPerfPeriod(perf));
  if (i < 0 || !ws[i].perfPack) return null;
  return ws.map((w, k) => { if (k !== i) return w; const o = Object.assign({}, w); delete o.perfPack; return o; });
}
// ✕ 的確認視窗補充說明（純文字，沒有要補充的回 ''）
function insWpClearNote(piece, weeks, perf) {
  const ws = Array.isArray(weeks) ? weeks : [], p = insWpPerfPeriod(perf);
  if (piece === 'perf') return insWpDropPack(ws, perf) ? `${insWpLabel(p)} 這一週保存的曝光、點擊率、轉換率也會一起清掉，其他週不動。` : '只清目前畫面用的這一份，各週保存的曝光、點擊率、轉換率不動。';
  const w = ws[{ sales: 0, salesPrev: 1, salesPrevPrev: 2 }[piece]];
  return w && w.perfPack ? '這一週保存的曝光、點擊率、轉換率也會一起清掉。' : '';
}
// 每週商品表現是不是這個通路的檔：拿檔案的商品 ID 跟四家母表比。masters＝{ 通路: 母表 }，還沒載入的給 null（那家就不比）。
//   2026-12-28 正式資料實測：對的檔重疊 89～95%，傳錯通路 0～0.1% ⇒ 門檻 50%。回 { kind, pct, other, text }：
//   ok＝對　block＝不是這家、確定是別家的（other）　warn＝跟這家對不起來，也看不出是哪家　none＝這家還沒有母表，無法比
function insWpShopCheck(ids, masters, shop) {
  const rate = m => {
    const own = new Set(Object.values((m && m.byCode) || {}).map(v => String((v && v.id) || '').trim()).filter(Boolean));
    return own.size && ids.length ? ids.filter(id => own.has(String(id))).length / ids.length : null;
  };
  const mine = rate(masters[shop]), pct = mine === null ? null : Math.round(mine * 100);
  if (mine !== null && mine >= 0.5) return { kind: 'ok', pct, other: '', text: '' };
  const other = Object.keys(masters).find(s => (rate(masters[s]) || 0) >= 0.5) || '';
  if (other) return { kind: 'block', pct, other, text: `這份是「${other}」的檔案，現在是「${shop}」的洞察表，沒有寫入。請改選${shop}的檔案，或切到${other}再上傳` };
  if (mine === null) return { kind: 'none', pct, other, text: '' };
  return { kind: 'warn', pct, other, text: `⚠ 這份檔案的商品跟「${shop}」對不太起來（只有 ${pct}% 相同），請確認沒有傳錯通路` };
}
/* ═══ INS-WP-PURE-END ═══ */
// 商品表現確認視窗的說明：存到哪一週（一般＝黃、不是一週＝紅）
function _insWpPlanHtml(plan) {
  const c = plan.red ? ['#fee2e2', '#dc2626', '#b91c1c'] : ['#fef3c7', '#f59e0b', '#92400e'];
  return `<div data-ins-plan="${plan.kind}" style="margin-top:10px;padding:8px 10px;background:${c[0]};border-left:3px solid ${c[1]};border-radius:6px;font-size:12px;color:${c[2]};line-height:1.6">
              <strong>${escapeHtml(plan.text)}</strong>${plan.extra.map(t => `<div>${escapeHtml(t)}</div>`).join('')}
            </div>`;
}
/* ═══ INS-4W-PURE-BEGIN：洞察表「匯出四週資料」（2026-12-23）純函式，node 測試 scripts/insight-export-4weeks.test.cjs ═══ */
// 只讀：這一段不碰 Store／DOM／時間，也不改傳進來的物件。日期一律 'YYYY/MM/DD' 字串（可直接比大小）。
const _ins4wPad = n => String(n).padStart(2, '0');
// 'YYYY/MM/DD' 是不是真的存在的日期
function ins4wIsDate(s) {
  const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(typeof s === 'string' ? s : '');
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
// '2026/12/14 – 2026/12/21'（迄日不含當天）→ { from:'2026/12/14', last:'2026/12/20', label:'12/14–12/20' }；解析不出來回 null
function ins4wPeriod(period) {
  const m = /^(\d{4}\/\d{2}\/\d{2})\s*[–\-—]\s*(\d{4}\/\d{2}\/\d{2})$/.exec(typeof period === 'string' ? period.trim() : '');
  if (!m || !ins4wIsDate(m[1]) || !ins4wIsDate(m[2])) return null;
  const [y, mo, d] = m[2].split('/').map(Number);
  const e = new Date(Date.UTC(y, mo - 1, d - 1));
  const last = `${e.getUTCFullYear()}/${_ins4wPad(e.getUTCMonth() + 1)}/${_ins4wPad(e.getUTCDate())}`;
  if (last < m[1]) return null;
  return { from: m[1], last, label: `${m[1].slice(5)}–${last.slice(5)}` };
}
// 按鈕能不能按：任何一週有商品
function ins4wHasData(weeks) {
  return Array.isArray(weeks) && weeks.some(w => w && Array.isArray(w.products) && w.products.length > 0);
}
// 依起日由新到舊排序。bad＝有商品但期間讀不出來的週數。
//   prev＝算標籤用的「前一週」：陣列本來就是新到舊時取最新週的下一格（同畫面；那一格是空的＝沒有前一週），次序亂掉才取排序後的第二週。
function ins4wWeeks(weeks) {
  const list = []; let bad = 0;
  (Array.isArray(weeks) ? weeks : []).forEach((w, idx) => {
    if (!w || !Array.isArray(w.products) || !w.products.length) return;
    const p = ins4wPeriod(w.period);
    if (!p) { bad++; return; }
    list.push({ from: p.from, last: p.last, label: p.label, idx, products: w.products, perfPack: w.perfPack });
  });
  const inOrder = list.every((w, i) => !i || list[i - 1].from >= w.from);
  list.sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : a.idx - b.idx));
  const prev = !list.length ? null : inOrder ? (list.find(w => w.idx === list[0].idx + 1) || null) : (list[1] || null);
  return { list, bad, prev };
}
// 商品表現（perf）是不是這一週的：有記期間就要完全相同；沒有期間（舊版上傳的）看上傳日（台灣日期）要晚於那一週最後一天。
//   'ok'｜'stale'｜'none'（沒有上傳過）；時間讀不出來當 stale。
function ins4wPerfState(perf, w) {
  if (!perf || !perf.byShopeeId) return 'none';
  if (perf.from || perf.to) return perf.from === w.from && perf.to === w.last ? 'ok' : 'stale';
  const t = typeof perf.uploadedAt === 'number' ? perf.uploadedAt : Date.parse(perf.uploadedAt || '');
  if (!isFinite(t)) return 'stale';
  const d = new Date(t + 8 * 3600 * 1000);
  return `${d.getUTCFullYear()}/${_ins4wPad(d.getUTCMonth() + 1)}/${_ins4wPad(d.getUTCDate())}` > w.last ? 'ok' : 'stale';
}
// 標籤：規則同畫面 renderInsightTabHtml 的 calcGrowth＋classifyMetrics（🔴 改畫面規則要一起改；測試會抽畫面那段逐格比對）。
//   不能共用 window.__insightClassify：它在「前一週營收 0、這週有營收」時不算成長率，畫面算爆發品。
function ins4wTag(cur, prev, conv, ctr, T) {
  if (!cur) return '';
  const rev = cur.revenue || 0, pre = prev ? (prev.revenue || 0) : 0;
  const g = !prev ? (rev > 0 ? null : 0) : pre > 0 ? (rev - pre) / pre : rev > 0 ? Infinity : 0;
  const cls = () => {
    if (g !== null) {
      const p = g * 100;
      if (p > T.explosion) return '爆發品';
      if (p >= T.growth) return '成長品';
      if (p < T.heavyDrop) return '重跌品';
      if (p <= T.drop) return '衰退品';
    }
    const c = (ctr || 0) * 100, v = (conv || 0) * 100;
    if (c > T.ctrMin) {
      if (!conv) return '零轉換';
      if (v >= T.weakConvMin && v < T.weakConvMax) return '弱轉換';
      if (v >= T.lowConvMin && v <= T.lowConvMax) return '轉換偏低';
    }
    return '';
  };
  return [cls(), ctr > 0 && ctr < 0.03 ? '點擊率<3%' : ''].filter(Boolean).join('、');
}
const ins4wCodeCmp = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);
// 每一週的曝光資料：商品 ID → { impressions, ctr, convRate }；沒有＝null。用那一週自己的 perfPack；只有最新週沒有 perfPack 時才用 perf。
function ins4wPerfMaps(list, perf) {
  return list.map((w, i) => {
    const u = insWpUnpack(w.perfPack);
    if (u && u.from === w.from && u.to === w.last) return u.byId;
    return i === 0 && ins4wPerfState(perf, w) === 'ok' && Object.keys(perf.byShopeeId).length ? perf.byShopeeId : null;
  });
}
// 分頁一。wk＝ins4wWeeks 的結果（list 至少一週）。每週 7 欄、由新到舊。空白格＝null；有資料而值是 0 就是 0。missing＝沒有曝光資料的週次。
function ins4wDataSheet(wk, master, perf, T) {
  const byCode = (master && master.byCode) || {};
  const perfs = ins4wPerfMaps(wk.list, perf);
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);
  const maps = wk.list.map(w => new Map(w.products.map(p => [p.code, p])));
  const prevMap = wk.prev ? maps[wk.list.indexOf(wk.prev)] : new Map();
  const codes = [...new Set(maps.reduce((a, m) => a.concat([...m.keys()]), []))].sort((a, b) => {
    const x = maps[0].get(a), y = maps[0].get(b);
    if (!!x !== !!y) return x ? -1 : 1;
    return (x ? (y.revenue || 0) - (x.revenue || 0) : 0) || ins4wCodeCmp(a, b);
  });
  const header = ['編號', '名稱', '標籤'], fmts = [null, null, null];
  wk.list.forEach(w => ['營收', '淨利', '銷量', '可用庫存', '曝光', '點擊率', '轉換率'].forEach((k, i) => { header.push(`${w.label} ${k}`); fmts.push(i < 5 ? '#,##0' : '0.00%'); }));
  const rows = codes.map(code => {
    const m = own(byCode, code), pfs = perfs.map(byId => (byId && m && m.id && own(byId, m.id)) || null), pf = pfs[0];
    const seen = maps.find(x => x.has(code)).get(code);
    const row = [code, (m && m.mocbicName) || seen.name || '', ins4wTag(maps[0].get(code), prevMap.get(code), pf && pf.convRate, pf && pf.ctr, T)];
    maps.forEach((x, i) => {
      const p = x.get(code), f = pfs[i];
      if (p) row.push(p.revenue || 0, p.profit || 0, p.qty || 0, (p.stock || 0) - (p.demand || 0)); else row.push(null, null, null, null);
      if (f) row.push(f.impressions || 0, f.ctr || 0, f.convRate || 0); else row.push(null, null, null);
    });
    return row;
  });
  return { header, rows, fmts, missing: wk.list.filter((w, i) => !perfs[i]).map(w => w.label) };
}
// 調整紀錄的日期區間（含頭含尾）：起＝最舊一週第一天與最新週起日當月 1 號較早者；迄＝最新週最後一天
function ins4wAdjRange(list) {
  const month1 = list[0].from.slice(0, 8) + '01', oldest = list[list.length - 1].from;
  return { from: oldest < month1 ? oldest : month1, to: list[0].last };
}
// 這把 key 是不是這個通路的淨利表調整。逐段比對，不用前綴（「森之旅」不會吃到別的通路、「_growth」不會被當成廣告調整）。
//   回 null｜{ type:'廣告調整', period:'YYYY/MM|half'｜'' }｜{ type:'商品調整', growth:true }
function ins4wNoteKey(key, shop) {
  const p = String(key).split('|');
  if (p[0] !== 'ec_notes') return null;
  if (p.length === 2) return p[1] === shop ? { type: '廣告調整', period: '' } : p[1] === shop + '_growth' ? { type: '商品調整', growth: true } : null;
  return p.length === 4 && p[1] === shop && /^\d{4}\/\d{2}$/.test(p[2]) && /^(first|second|full)$/.test(p[3]) ? { type: '廣告調整', period: `${p[2]}|${p[3]}` } : null;
}
function ins4wPeriodText(p) {
  const m = /^(\d{4}\/\d{2})\|(first|second|full)$/.exec(p || '');
  return m ? `${m[1]} ${{ first: '上半月', second: '下半月', full: '整月' }[m[2]]}` : '';
}
// 調整人：規則同 _insAdjByHtml（只是輸出純文字）
function ins4wByText(a, resolve) {
  const nameOf = raw => { const id = resolve ? resolve(raw) : null; return id && id.ok ? id.display + (id.status !== 'active' ? '（已停用）' : '') : raw; };
  const by = a && typeof a.by === 'string' ? a.by.trim() : '';
  if (!by) return '';
  const ed = typeof a.editedBy === 'string' ? a.editedBy.trim() : '';
  return nameOf(by) + (ed && ed.toLowerCase() !== by.toLowerCase() ? `（${nameOf(ed)} 修改）` : '');
}
// 分頁二。沒有日期或日期格式不對的一律不列；undated＝其中期別月份（廣告調整看 key、商品調整看紀錄自己的 period）等於或晚於區間起日當月的筆數，
//   更早的月份、沒有期別可判斷的不算（都是舊紀錄，不用每次提示）。內容空白的紀錄不列也不算（同工作日誌 collectAdjustments）。
function ins4wAdjSheet(mem, shop, range, growthPeriodOf, resolve) {
  const out = []; let undated = 0;
  Object.keys(mem || {}).forEach(key => {
    const k = ins4wNoteKey(key, shop), notes = mem[key];
    if (!k || !notes || typeof notes !== 'object') return;
    Object.keys(notes).forEach(code => {
      const v = notes[code];
      const arr = typeof v === 'string' ? [{ date: '', text: v }] : (v && Array.isArray(v.adjustments) ? v.adjustments : []);
      arr.forEach(a => {
        const text = String((a && a.text) || '').trim();
        if (!text) return;
        if (!ins4wIsDate(a.date)) {
          const pm = /^(\d{4}\/\d{2})\|(first|second|full)$/.exec((k.growth ? a.period : k.period) || '');
          if (pm && pm[1] >= range.from.slice(0, 7)) undated++;
          return;
        }
        if (a.date < range.from || a.date > range.to) return;
        out.push([code, a.date, k.type, text, ins4wPeriodText(k.growth ? growthPeriodOf(a) : k.period), ins4wByText(a, resolve)]);
      });
    });
  });
  out.sort((a, b) => ins4wCodeCmp(a[0], b[0]) || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
  return { header: ['編號', '日期', '類型', '調整內容', '期別', '調整人'], rows: out, undated };
}
function ins4wFileName(shop, newest) {
  const md = s => s.slice(5).replace('/', '');
  return `${shop}_洞察表四週_${md(newest.from)}-${md(newest.last)}.xlsx`;
}
/* ═══ INS-4W-PURE-END ═══ */
// 匯出四週資料的狀態：token 每次匯出／切換通路都 +1，等待中的那次看到 token 變了就停（切走再切回來也算切換過）。
const INS_4W_WAIT_MS = 15000;
const _ins4w = { busy: false, token: 0 };
function _ins4wCancel() {
  if (!_ins4w.busy) return;
  _ins4w.busy = false; _ins4w.token++;
  showToast('已切換通路，剛才的匯出已取消', '');
}
function _ins4wBtnHtml(weeks) {
  const has = ins4wHasData(weeks), off = _ins4w.busy || !has;
  return `<button id="insight-export-4w" class="btn-add" ${off ? 'disabled ' : ''}style="padding:6px 12px;font-size:12px">${_ins4w.busy ? '準備中…' : has ? '⬇ 匯出四週資料' : '此通路尚無洞察表資料'}</button>`;
}
// 淨利表調整紀錄到齊了沒：app/profit、舊月份封存、這個通路的商品調整都收到雲端資料才算
function _ins4wNotesReady(shop) {
  const yes = f => typeof f === 'function' && f() === true;
  const route = typeof window.__growthRoute === 'function' ? window.__growthRoute(shop) : '';
  return yes(window.__profitDocReady) && yes(window.__profitArchivesReady) && (route === 'new' || route === 'old') && typeof window._growthPeriodOf === 'function';
}
// 回 'ok'｜'fail'｜'cancel'。總共最多等 INS_4W_WAIT_MS（含載入 profit.js）。
async function _ins4wPrepare(shop, token) {
  const end = Date.now() + INS_4W_WAIT_MS;
  let loaded = false, failed = false;
  Promise.resolve().then(() => window.__ensureProfit()).then(() => { window.__loadArchiveSubs(); loaded = true; })
    .catch(e => { failed = true; console.error('[洞察表] 匯出四週資料：淨利表載入失敗', e); });
  for (;;) {
    await new Promise(r => setTimeout(r, 100));
    if (_ins4w.token !== token) return 'cancel';
    if (failed) return 'fail';
    if (loaded && _ins4wNotesReady(shop)) return 'ok';
    if (Date.now() >= end) return 'fail';
  }
}
/* ═══ INS-READY-PURE-BEGIN ═══ */
// 開站加速塊 1：洞察表還沒載入完成（或讀取失敗）時，上傳／清除一律擋下的原句。
//   state：window.__insightShopState（null＝沒用雲端，一律放行）；shops：要檢查的通路。回 null＝放行。failed 優先於 loading。
function _insReadyMsg(state, shops) {
  if (!state) return null;
  const has = (s) => Object.prototype.hasOwnProperty.call(state, s);
  const bad = shops.filter(s => has(s) && state[s] === 'failed');
  const wait = shops.filter(s => has(s) && state[s] !== 'failed' && state[s] !== 'ready');
  if (bad.length) return `洞察表資料讀取失敗（${bad.join('、')}），這次沒有上傳，雲端資料沒有變。請重新整理後再試。`;
  if (wait.length) return `洞察表資料還在載入（${wait.join('、')}），這次沒有上傳，雲端資料沒有變。請等畫面出現資料後再試。`;
  return null;
}
/* ═══ INS-READY-PURE-END ═══ */
// 第二道擋板（第三道是 app.js 的 Store.set 閘門）。🔴 新增會寫 ec.insight_*_{master|weeks|perf} 的入口兩支都要接
//   （scripts/insight-ready-gate.test.cjs 會數）：
//   _insReadyBlocked：選檔／按 ✕ 之後、確認窗之前；擋下就 toast 原句、清掉 input，回 true（呼叫端 return）。
//   _insReadyGate：寫入前的 try 裡；擋下就 throw（err.insReady=true），呼叫端的 catch 用 _insUploadErrMsg 顯示原句。
function _insReadyBlocked(shops, input) {
  const msg = _insReadyMsg(window.__insightShopState || null, shops);
  if (!msg) return false;
  showToast(msg, 'error');
  if (input) { try { input.value = ''; } catch {} }
  return true;
}
function _insReadyGate(shops) {
  const msg = _insReadyMsg(window.__insightShopState || null, shops);
  if (!msg) return;
  const e = new Error(msg); e.insReady = true; throw e;
}
// 洞察表頁「載入中」「讀取失敗」畫面（第一道擋板）：標題列與通路切換鈕同正常頁（bindInsightTab 照常綁），沒有上傳、表格、匯出。
function _insLoadingHtml(currentShop, shops, state) {
  const failed = state === 'failed';
  const pills = shops.filter(s => s !== currentShop).map(s => `
              <button class="pill" data-insight-shop="${escapeHtml(s)}" style="padding:4px 12px;font-size:12px;border:1px solid var(--border);background:white;color:var(--text-muted);font-weight:600;border-radius:99px;cursor:pointer">${escapeHtml(s)}</button>`).join('');
  const big = failed ? `${escapeHtml(currentShop)} 洞察表資料讀取失敗` : `洞察表資料載入中…（${escapeHtml(currentShop)}）`;
  const small = failed ? '這不代表沒有資料，雲端資料沒有變。請重新整理後再試；這段時間不能上傳或清除檔案。' : '資料到了會自動顯示。這段時間不能上傳或清除檔案。';
  return `
      <div style="background:white;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden">
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:14px 18px;border-bottom:1px solid #e5e7eb">
          <h3 style="margin:0;font-size:16px;font-weight:600;letter-spacing:-.01em">營運表現洞察表 · ${escapeHtml(currentShop)}</h3>${pills}
        </div>
        <div class="ins-boot-state" data-ins-state="${failed ? 'failed' : 'loading'}" style="padding:48px 18px;text-align:center">
          <div style="font-size:15px;font-weight:600;color:${failed ? '#b91c1c' : 'var(--text)'}">${big}</div>
          <div style="margin-top:8px;font-size:12px;color:var(--text-muted)">${small}</div>
          ${failed ? '<button type="button" onclick="location.reload()" style="margin-top:14px;padding:6px 16px;font-size:12px;border:1px solid var(--border);background:white;border-radius:6px;cursor:pointer">重新整理</button>' : ''}
        </div>
      </div>`;
}
// 三個上傳入口在 Store.set 之前一律先過這支：超過上限就 throw（中文訊息、err.insCap=true），呼叫端不寫、不跳「已上傳」、不重畫。
//   量測函式不存在或還沒收到雲端快照 ⇒ 放行並在 console 留一行（同 profit.js _momoDocCapGuard）。唯讀觀測：window.__insLastDocCap。
function _insDocCapGuardAll(checks) {
  const measure = (shop, key, value) => (typeof window.__insightDocMeasure === 'function') ? window.__insightDocMeasure(shop, key, value) : null;
  const r = insDocCapCheckAll(checks, measure, INS_DOC_BLOCK_RATIO);
  r.unmeasured.forEach(s => { try { console.warn('[洞察表 size] ' + s + ' 量不到這次要寫的大小（__insightDocMeasure 不存在或還沒收到雲端快照），照常上傳'); } catch {} });
  try { window.__insLastDocCap = { at: Date.now(), blockRatio: INS_DOC_BLOCK_RATIO, results: r.results.map(x => ({ shop: x.shop, key: x.key, bytes: x.bytes, pct: x.pct, ok: x.ok, measured: x.measured })) }; } catch {}
  if (r.blocked) {
    try { console.error('[洞察表 size] ' + r.blocked.msg + '（' + r.blocked.bytes + ' bytes，' + r.blocked.key + '）'); } catch {}
    const e = new Error(r.blocked.msg);
    e.insCap = true;
    throw e;
  }
  return r;
}
function _insDocCapGuard(shop, key, value) { return _insDocCapGuardAll([{ shop, key, value }]); }
const INS_NOTE_DRAFTS_KEY = 'ec.insightNoteDrafts';   // 刻意不以 ec.insight_ 開頭：不被舊副本清理、讀取端忽略（app.js _dropInsightKeys）等依前綴掃的邏輯掃到
function _insNoteDraftsLoad(ls) {
  try {
    const v = JSON.parse(ls.getItem(INS_NOTE_DRAFTS_KEY) || '{}');
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  } catch { return {}; }
}
function _insNoteDraftsSave(ls, drafts) {
  try {
    if (drafts && Object.keys(drafts).length) ls.setItem(INS_NOTE_DRAFTS_KEY, JSON.stringify(drafts));
    else ls.removeItem(INS_NOTE_DRAFTS_KEY);
  } catch (e) { console.warn('[洞察表] 草稿存不進本機', e); }
}

// ── #269 第 4 塊：舊版「本機待同步」的處理（方案 B：只備份、不自動補）────────────────
// ls 由呼叫端注入（正式用 localStorage）。pending 名單非空 → 名單內每個 key 的本機副本整包備份到
//   ec.insightLegacyBackup.v1（{ savedAt, user, data }；已有舊備份就放進 previous，不覆蓋、不自動刪），
//   再清掉名單與四個通路的本機副本 key。名單空 → 只清殘留副本、不提示。不碰任何雲端。
//   備份寫入失敗（例：配額滿）會丟錯 → 名單與副本都不清，下次開機再試。
const INS_LEGACY_BACKUP_KEY = 'ec.insightLegacyBackup.v1';
function _insightLegacyBackupRun(ls, user, nowIso) {
  const read = (k) => {
    try { const raw = ls.getItem(k); return raw === null ? undefined : JSON.parse(raw); }
    catch { return undefined; }
  };
  const listed = read('ec.insightPendingNotes');
  const pending = (Array.isArray(listed) ? listed : []).filter(k => typeof k === 'string' && k.indexOf('ec.insight_') === 0);
  const copyKeys = new Set(['玩樂', '好麻吉', '森之旅', '維克'].map(s => 'ec.insight_' + s + '_notes'));
  pending.forEach(k => copyKeys.add(k));
  if (pending.length) {
    const data = {};
    pending.forEach(k => { const v = read(k); data[k] = v === undefined ? null : v; });
    const rec = { savedAt: nowIso, user: user || '', data };
    const prev = read(INS_LEGACY_BACKUP_KEY);
    if (prev !== undefined) rec.previous = prev;
    ls.setItem(INS_LEGACY_BACKUP_KEY, JSON.stringify(rec));
  }
  ls.removeItem('ec.insightPendingNotes');
  copyKeys.forEach(k => ls.removeItem(k));
  return {
    count: pending.length,
    message: pending.length
      ? `你有 ${pending.length} 個通路的洞察表修改在舊版沒同步上雲端，已備份在這台電腦，請通知 Keani 協助補回`
      : '',
  };
}

// #269 第 5 塊：app.js 的 per-shop 訂閱把 app/insight_{shop} 合併進 Store._mem 之後呼叫這裡；
//   開著的調整彈窗（openInsightNoteModal 註冊在 window.__insightNoteModalLive）是同一個通路才更新。
window.__insightNotesCloudUpdated = function (shop) {
  const live = window.__insightNoteModalLive;
  if (!live || live.shop !== shop || typeof live.onCloud !== 'function') return;
  try { live.onCloud(); } catch (e) { console.warn('[洞察表] 彈窗跟雲端更新失敗', e); }
};

// #269 第 4 塊：新版開機、雲端就緒、登入確定後跑一次舊版待同步的處理（方案 B：只備份、不自動補，見 _insightLegacyBackupRun）。
//   app.js 在 __setupCloud 結尾與 enterApp 都會呼叫，條件不齊就先略過、等下一次呼叫；跑過一次就不再跑。
//   刻意不放在 bindInsightTab：舊版 pending 的漏洞之一就是「重整後沒先進洞察表就不處理」。
//   必須等雲端就緒（window.__insightCloudReady）：5 秒 fallback 離線開站時 localStorage 就是資料本身，不能清。
window.__insightLegacyMigrate = function () {
  if (window.__insightLegacyMigrated || !window.__insightCloudReady) return;
  const app = window.App;
  const user = app && app.currentUser;
  if (!user) return;
  window.__insightLegacyMigrated = true;
  let res;
  try { res = _insightLegacyBackupRun(window.localStorage, user.name || user.username || '', new Date().toISOString()); }
  catch (e) { console.error('[洞察表] 舊版待同步備份失敗，名單與本機副本都沒清，下次開機再試', e); return; }
  if (res.count) console.warn('[洞察表] 舊版待同步已備份到 ' + INS_LEGACY_BACKUP_KEY + '（' + res.count + ' 個通路），console 打 __insightLegacyBackupShow() 查看');
  if (res.message) showToast(res.message, 'error', 10000);
};
// 只讀：在 console 印出舊版待同步的備份（給 Keani 協助補回時查看），不寫任何東西
window.__insightLegacyBackupShow = function () {
  let raw = null;
  try { raw = window.localStorage.getItem(INS_LEGACY_BACKUP_KEY); } catch {}
  if (!raw) { console.log('[洞察表] 這台電腦沒有舊版待同步的備份'); return null; }
  let v;
  try { v = JSON.parse(raw); } catch { console.log('[洞察表] 備份內容（無法解析，原文）', raw); return raw; }
  console.log('%c[洞察表] 舊版待同步備份（只讀）', 'color:#b45309;font-weight:700', v);
  return v;
};

// 洞察表分類判定：原本內嵌在舊的工作日誌快照函式（塊3-D 已刪），抽到模組層
// 讓 daily.js 的洞察 chip 與明細彈窗共用（判定邏輯逐字保留；門檻 T 改為每次呼叫現算）
window.__insightClassify = function (shop, code) {
  // 共用門檻
  const T = Object.assign({}, window.INSIGHT_DEFAULT_THRESHOLDS || {
    explosion: 50, growth: 10, drop: -10, heavyDrop: -50,
    ctrMin: 3, weakConvMin: 1, weakConvMax: 3, lowConvMin: 3, lowConvMax: 6,
  }, Store.get('ec.insightThresholds', {}) || {});
  const weeks = Store.get(`ec.insight_${shop}_weeks`, []) || [];
  const sales = (weeks[0] && weeks[0].products) || [];
  const salesPrev = (weeks[1] && weeks[1].products) || [];
  const master = Store.get(`ec.insight_${shop}_master`, null);
  const perf = Store.get(`ec.insight_${shop}_perf`, null);
  const p = sales.find(x => x.code === code);
  if (!p) return null;
  const prev = salesPrev.find(x => x.code === code);
  const growthRate = (prev && prev.revenue > 0)
    ? (p.revenue - prev.revenue) / prev.revenue
    : null;
  const m = master && master.byCode && master.byCode[code];
  const shopeeId = (m && m.id) || '';
  const perfEntry = (shopeeId && perf && perf.byShopeeId) ? perf.byShopeeId[shopeeId] : null;
  const convRate = (perfEntry && perfEntry.convRate) || 0;
  const ctr = (perfEntry && perfEntry.ctr) || 0;
  if (growthRate !== null && growthRate !== undefined) {
    const g = growthRate * 100;
    if (g > T.explosion) return '爆發品';
    if (g >= T.growth)   return '成長品';
    if (g < T.heavyDrop) return '重跌品';
    if (g <= T.drop)     return '衰退品';
  }
  const ctrPct = ctr * 100;
  const convPct = convRate * 100;
  if (ctrPct > T.ctrMin) {
    if (convRate === 0) return '零轉換';
    if (convPct >= T.weakConvMin && convPct < T.weakConvMax) return '弱轉換';
    if (convPct >= T.lowConvMin && convPct <= T.lowConvMax)  return '轉換偏低';
  }
  return null;
};
