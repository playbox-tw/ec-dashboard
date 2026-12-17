/* purchase/bridge.js — 叫貨畫面（purchase/app.html，放在儀表板「採購 → 叫貨」的 iframe 裡）的轉接層
 *
 * 舊叫貨系統的畫面原本呼叫本機伺服器 http://localhost:8080/api/…；搬進儀表板後沒有伺服器了，
 * 這支把畫面裡的 fetch('/api/…') 攔下來，交給上層儀表板的 window.__poApi（js/purchase.js）處理，
 * 資料存在儀表板的 Firestore（po_* collection）。其他網址（1688 商品頁等）照常連線。
 *
 * ⚠ 一定要在 app.html 最前面載入（比畫面自己的程式早），不然第一次讀資料會打到不存在的伺服器。
 * ⚠ 只能放在儀表板同網址的 iframe 裡用；直接開這個網頁會顯示「請從儀表板開啟」。
 */
(function () {
  'use strict';
  var P = null;
  try { if (window.parent && window.parent !== window && window.parent.App) P = window.parent; } catch (e) { P = null; }
  if (!P) {
    document.addEventListener('DOMContentLoaded', function () {
      document.body.innerHTML = '<div style="padding:40px;font:16px \'Microsoft JhengHei\',sans-serif">請從儀表板的「採購 → 叫貨」開啟這個畫面。</div>';
    });
  }
  var realFetch = window.fetch.bind(window);
  var API_RE = /^(?:https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?)?(\/api\/[^?#]*)(\?[^#]*)?/;

  function ready() {
    if (P && typeof P.__poApi === 'function') return Promise.resolve();
    if (!P || typeof P.__ensurePurchase !== 'function') return Promise.reject(new Error('請從儀表板開啟叫貨系統'));
    return P.__ensurePurchase();
  }

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input);
    var m = url.match(API_RE);
    if (!m) return realFetch(input, init);
    init = init || {};
    var headers = {};
    try { new Headers(init.headers || {}).forEach(function (v, k) { headers[k.toLowerCase()] = v; }); } catch (e) {}
    var req = { method: (init.method || 'GET').toUpperCase(), path: m[1], query: m[2] || '', headers: headers, body: init.body == null ? null : init.body };
    return ready().then(function () { return P.__poApi(req); }).then(function (r) {
      return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.type } });
    }, function (e) {
      return new Response(JSON.stringify({ error: (e && e.message) || String(e) }), { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    });
  };
  // 畫面裡的 Excel 讀取用上層已載好的 SheetJS（不重複下載）
  try { if (P && P.XLSX && !window.XLSX) window.XLSX = P.XLSX; } catch (e) {}
})();
