// 登入底層（#381 塊 1）：node scripts/ec-auth-base.test.cjs
//   1. 連哪個專案：只有 localhost／127.0.0.1 的 8002 是測試專案。
//   2. restFetch：沒登入原封不動、有登入帶憑證、拿不到憑證就丟錯不送。
//   3. 7 處直接連 Firestore 的請求，跟改版前（f1f558f）的網址、方法、內容逐字相同。
//   4. 靜態：沒有漏網的直接 fetch、沒有新的 __cloud 物件。
//   不碰瀏覽器、不碰雲端。
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), BASE = 'f1f558f';
const now = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const old = f => execFileSync('git', ['show', BASE + ':' + f], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }).replace(/\r\n/g, '\n');
const between = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error('找不到 ' + a); if (src.indexOf(a, i + 1) >= 0) throw new Error('標記重複 ' + a); return src.slice(i, j + b.length); };
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const fb = now('js/firebase.js');
const PROD = 'yc-dashboard-9aa6c', TEST = 'ec-login-test';
const pick = new Function(between(fb, '// EC-PROJECT-PURE-BEGIN', '// EC-PROJECT-PURE-END') + '\nreturn ecPickProject;')();
const makeAuth = new Function(between(fb, '// EC-AUTH-PURE-BEGIN', '// EC-AUTH-PURE-END') + '\nreturn ecMakeAuth;')();

(async () => {
  // ══════ 1. 專案選擇 ══════
  [['playbox-tw.github.io', ''], ['playbox-tw.github.io', '8002'], ['kelly83117.github.io', ''], ['kelly83117.github.io', '8002'],
    ['localhost', '8000'], ['localhost', '8001'], ['localhost', ''], ['127.0.0.1', '8000'], ['127.0.0.1', '8001'],
    ['localhost.evil.com', '8002'], ['xlocalhost', '8002'], ['localhost', '80020'], ['', '']].forEach(([h, p]) => {
    const r = pick(h, p); ok(r.isTest === false && r.config.projectId === PROD, '正式：' + h + ':' + p);
  });
  [['localhost', '8002'], ['127.0.0.1', '8002'], ['localhost', 8002]].forEach(([h, p]) => {
    const r = pick(h, p); ok(r.isTest === true && r.config.projectId === TEST, '測試：' + h + ':' + p);
  });
  const oldCfg = new Function(between(old('js/firebase.js'), 'const firebaseConfig = {', '};') + '\nreturn firebaseConfig;')();
  eq(pick('playbox-tw.github.io', '').config, oldCfg, '正式設定跟改版前完全相同');
  ok(Object.values(pick('localhost', '8002').config).every(v => !String(v).includes(PROD)), '測試設定沒有混到正式專案');
  ok(!/URLSearchParams|location\.(search|hash)|sessionStorage|localStorage/.test(between(fb, '// EC-PROJECT-PURE-BEGIN', '// EC-AUTH-PURE-BEGIN')), '專案選擇不看網址參數與本機設定');

  // ══════ 2. restFetch ══════
  const prod = pick('playbox-tw.github.io', '');
  const url = 'https://firestore.googleapis.com/v1/projects/' + PROD + '/databases/(default)/documents/app/main';
  const mk = (authObj) => { const calls = []; const a = makeAuth(prod, () => authObj, (...x) => { calls.push(x); return 'RESP'; }); return { a, calls }; };
  const init = { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"fields":{}}' };
  for (const [name, obj] of [['登入元件沒起來', null], ['沒登入', { currentUser: null, authStateReady: async () => {} }]]) {
    const { a, calls } = mk(obj);
    eq(await a.restFetch(url, init), 'RESP', name + '：照樣送出');
    ok(calls[0].length === 2 && calls[0][0] === url && calls[0][1] === init, name + '：參數原封不動');
    await a.restFetch(url); eq(calls[1], [url], name + '：沒有第二個參數時也不多帶');
    eq(await a.ready(), null, name + '：ready 回 null'); eq(a.currentUser(), null, name + '：currentUser 是 null');
  }
  { // 有登入；而且要等登入狀態確定之後才判斷
    const obj = { currentUser: null, authStateReady: async () => { obj.currentUser = { uid: 'U1', email: 'a@example.com', getIdToken: async () => 'TOKEN' }; } };
    const { a, calls } = mk(obj);
    await a.restFetch(url, init);
    eq(calls[0], [url, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer TOKEN' }, body: '{"fields":{}}' }], '有登入：帶憑證，其他不變');
    ok(!('Authorization' in init.headers), '不改到呼叫端的物件');
    await a.restFetch(url); eq(calls[1], [url, { headers: { Authorization: 'Bearer TOKEN' } }], '有登入的 GET');
    eq(a.currentUser(), { uid: 'U1', email: 'a@example.com' }, 'currentUser 只給 uid、email');
  }
  for (const [name, getIdToken] of [['憑證丟錯', async () => { throw Object.assign(new Error('x'), { code: 'auth/user-token-expired' }); }], ['憑證是空的', async () => '']]) {
    const { a, calls } = mk({ currentUser: { uid: 'U1', getIdToken }, authStateReady: async () => {} });
    await assert.rejects(a.restFetch(url, init), /拿不到登入憑證/); n++;
    eq(calls.length, 0, name + '：沒有送出');
  }
  { const { a, calls } = mk(null);
    for (const u of ['https://example.com/x', url.replace(PROD, TEST), 'https://firestore.googleapis.com/v1/projects/' + PROD + '-x/databases/(default)/documents']) { await assert.rejects(a.restFetch(u), /只能連目前專案/); n++; }
    eq(calls.length, 0, '別的網址一律不送'); eq(a.project(), { projectId: PROD, isTest: false }, 'project()'); }

  // ══════ 3. 7 處請求改前改後相同 ══════
  const KEYS = ['ec.a b', 'ec.insight_好麻吉_perf'];
  const SITES = [
    ['js/firebase.js', '  const FIRESTORE_REST_BASE =', '\n  };', 'restDeleteFields(KEYS)'],
    ['js/firebase.js', '  const PROFIT_REST_BASE =', '\n  };', 'restDeleteProfitFields(KEYS)'],
    ['js/firebase.js', '  const INSIGHT_REST_BASE =', '\n  };', 'restDeleteInsightFields(KEYS)'],
    ['js/firebase.js', '  const pchomeRestDelete =', '\n  };', "pchomeRestDelete('app/pchome_orders')(KEYS)"],
    ['js/firebase.js', '    const profitsTsIndex =', '\n    };', 'profitsTsIndex()'],
    ['js/pages/daily.js', 'const TI_REST_BASE =', '\n}\n', '_tiListAll()'],
    ['js/pages/issues.js', 'const ISS_IMG_REST_BASE =', '\n}\n', '_issImgListAll()'],
  ];
  const run = async (read, site, project) => {
    const calls = [];
    const fetch = async (...a) => { calls.push(a); // 清單類回兩頁，驗分頁網址
      return { ok: true, status: 200, statusText: '', json: async () => (/pageSize/.test(a[0]) ? (calls.length === 1 ? { nextPageToken: 'p/2=' } : {}) : /runQuery/.test(a[0]) ? [] : {}) }; };
    const window = { __ecAuth: makeAuth(project, () => null, fetch) };
    await new Function('window', 'fetch', 'firebaseConfig', 'fromDocId', 'console', 'KEYS', between(read(site[0]), site[1], site[2]) + '\nreturn ' + site[3] + ';')(window, fetch, project.config, x => x, { warn() {}, error() {} }, KEYS);
    return calls;
  };
  for (const s of SITES) {
    const a = await run(old, s, prod), b = await run(now, s, prod);
    ok(a.length >= 1, s[3] + '：有送出請求'); eq(b, a, s[3] + '：改前改後相同');
    const t = await run(now, s, pick('localhost', '8002'));
    ok(t.length === a.length && t.every(c => c[0].includes('/projects/' + TEST + '/') && !c[0].includes(PROD)), s[3] + '：8002 連測試專案');
  }

  // ══════ 4. 靜態 ══════
  const L = fb.split('\n');
  eq(L.slice(1, 3), old('js/firebase.js').split('\n').slice(1, 3), '第 2、3 行沒動');
  ok(/^import \{ initializeAuth, indexedDBLocalPersistence, browserLocalPersistence \} from 'https:\/\/www\.gstatic\.com\/firebasejs\/10\.13\.2\/firebase-auth\.js';$/.test(L[3]), '第 4 行是 firebase-auth 10.13.2');
  eq((fb.match(/gstatic/g) || []).length, 3, 'gstatic 剛好 3 次');
  eq((fb.match(/\bfetch\(/g) || []).length, 1, 'firebase.js 只剩 __ecAuth 自己呼叫 fetch');
  eq((fb.match(/__ecAuth\.restFetch\(/g) || []).length, 5, 'firebase.js 5 處走 restFetch');
  const walk = d => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'vendor' ? [] : walk(d + '/' + e.name)) : e.name.endsWith('.js') ? [d + '/' + e.name] : []);
  walk('js').filter(f => f !== 'js/firebase.js').forEach(f => { const t = now(f); ok(!t.includes(PROD), f + ' 沒有寫死正式專案名稱');
    ok(!/\bfetch\((TI_REST_BASE|ISS_IMG_REST_BASE)|\bfetch\(['"`]https:\/\/firestore/.test(t), f + ' 沒有直接 fetch Firestore'); });
  eq((fb.match(/^\s*(window\.)?__cloud[A-Za-z0-9_]*\s*=/gm) || []).length, 37, '__cloud 物件仍是 37');
  console.log('全部通過：' + n + ' 項');
})().catch(e => { console.error(e); process.exit(1); });
