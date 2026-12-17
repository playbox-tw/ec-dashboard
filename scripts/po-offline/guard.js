/* 本機離線測試的網路擋板（叫貨系統搬家 P0）：serve.ps1 把這支插在 index.html <head> 最前面。
 * 任何打到 Firestore / Firebase / Google API 的 fetch、XHR、WebSocket、sendBeacon 一律擋下並記錄。
 * 正式站不會載入這支。 */
(function () {
  const BAD = /googleapis\.com|firebaseio\.com|firebase(app|storage)?\.com|firestore|identitytoolkit|securetoken/i;
  const blocked = [];
  window.__poOfflineBlocked = blocked;
  const note = (kind, url) => {
    blocked.push({ kind, url: String(url).slice(0, 200), at: Date.now() });
    console.error('[離線測試] 已擋下對外連線', kind, String(url).slice(0, 120));
  };
  const of = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (BAD.test(url)) { note('fetch', url); return Promise.reject(new TypeError('離線測試：已擋下 ' + url)); }
    return of.apply(this, arguments);
  };
  const oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, url) {
    if (BAD.test(String(url))) { note('xhr', url); throw new Error('離線測試：已擋下 ' + url); }
    return oo.apply(this, arguments);
  };
  const OW = window.WebSocket;
  window.WebSocket = function (url, p) {
    if (BAD.test(String(url))) { note('ws', url); throw new Error('離線測試：已擋下 ' + url); }
    return new OW(url, p);
  };
  window.WebSocket.prototype = OW.prototype;
  if (navigator.sendBeacon) {
    const ob = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, d) => { if (BAD.test(String(url))) { note('beacon', url); return false; } return ob(url, d); };
  }
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('div');
    b.id = 'po-offline-banner';
    b.textContent = '離線測試模式：假資料庫，不會寫到正式資料';
    b.style.cssText = 'position:fixed;top:0;right:0;z-index:99999;background:#c0392b;color:#fff;font:bold 12px sans-serif;padding:3px 10px;border-bottom-left-radius:6px;pointer-events:none';
    document.body.appendChild(b);
  });
})();
