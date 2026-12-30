// #594 洞察表「額度用完」提示：node scripts/insight-quota-msg.test.cjs [--snap out.json] [--compare before.json]
//   抽 js/pages/marketing.js 的 _insNoteResultMsg 與 js/firebase.js 的 updateNoteTx（加上 QUOTA_ERR 區段，有的話），
//   用假的 runTransaction（照 SDK 10.13.2：FirebaseError 且非永久錯誤 ⇒ 重跑，最多 5 輪；非 FirebaseError ⇒ 直接失敗）跑固定情境。
//   --snap：把所有情境的輸出寫成 JSON（改前拍基準用）。
//   --compare：跟基準比，只有「額度用完」那幾個情境可以不同，其他要逐字相同。
//   不碰瀏覽器、不碰雲端。
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert'), crypto = require('crypto');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const mk = read('js/pages/marketing.js'), fb = read('js/firebase.js');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };

// ── 抽 _insNoteResultMsg（含它前面註解到「新增的草稿」之間新增的常數）──
const msgSrc = (() => {
  const a = mk.indexOf('// updateNoteTx 的結果 → 畫面要怎麼反應'), b = mk.indexOf('// 新增的草稿：', a);
  if (a < 0 || b < 0) throw new Error('找不到 _insNoteResultMsg 區段');
  return mk.slice(a, b);
})();
const msgFn = new Function(msgSrc + '\nreturn _insNoteResultMsg;')();

// ── 抽 updateNoteTx ──
const txSrc = (() => {
  const a = fb.indexOf('    updateNoteTx: async (shop, code, applyFn) => {');
  const b = fb.indexOf('\n    },\n', a);
  if (a < 0 || b < 0) throw new Error('找不到 updateNoteTx');
  return fb.slice(a, b + '\n    },'.length);
})();
const quotaSrc = (() => {
  const a = fb.indexOf('// QUOTA_ERR_BEGIN'), b = fb.indexOf('// QUOTA_ERR_END');
  return (a >= 0 && b > a) ? fb.slice(a, b) : '';
})();
const HAS_QUOTA = !!quotaSrc;

class FirebaseError extends Error { constructor(code, msg) { super(msg || code); this.name = 'FirebaseError'; this.code = code; } }
const PERMANENT = ['invalid-argument', 'not-found', 'already-exists', 'permission-denied', 'failed-precondition', 'aborted', 'out-of-range', 'unimplemented', 'data-loss'];
const retryable = (e) => e && e.name === 'FirebaseError' &&
  (e.code === 'aborted' || e.code === 'failed-precondition' || e.code === 'already-exists' || PERMANENT.indexOf(e.code) < 0);

// 情境 → 一個 updateNoteTx 實例（每個情境自己的假 runTransaction）
function makeTx(sc) {
  const stats = { attempts: 0, commits: 0 };
  class FieldPath { constructor(...s) { this.s = s; } }
  const deleteField = () => '<delete>';
  const runTransaction = async (db, fn) => {
    for (let left = 5; ; left--) {
      stats.attempts++;
      const tx = {
        get: async () => {
          if (sc.getHang) return new Promise(() => {});
          if (sc.getErr) throw sc.getErr();
          return sc.snap;
        },
        update: () => {},
      };
      try {
        const r = await fn(tx);
        if (sc.commitErr) { stats.commits++; throw sc.commitErr(); }
        stats.commits++;
        return r;
      } catch (e) {
        if (left > 1 && retryable(e)) continue;
        throw e;
      }
    }
  };
  const fastTimeout = (f, ms) => setTimeout(f, ms >= 15000 ? 30 : ms);
  const factory = new Function('INSIGHT_SHOPS', 'insightShopRefs', 'runTransaction', 'FieldPath', 'deleteField', 'db', 'setTimeout', 'clearTimeout', 'console',
    quotaSrc + "\nconst insightNotesLoc = (shop) => ({ ref: insightShopRefs[shop], notesKey: 'ec.insight_' + shop + '_notes' });" + '\nconst __o = {\n' + txSrc + '\n};\nreturn __o.updateNoteTx;');
  const quietConsole = { warn() {}, log() {}, error() {} };
  const fn = factory(['好麻吉'], { '好麻吉': { id: 'ref' } }, runTransaction, FieldPath, deleteField, {}, fastTimeout, clearTimeout, quietConsole);
  return { fn, stats };
}
const snapOf = (notes) => ({
  exists: () => true,
  get: (fp) => { const s = fp.s; let v = { [s[0]]: notes }; for (const k of s) v = v == null ? undefined : v[k]; return v; },
});
const okApply = () => ({ entry: { text: '', adjustments: [{ date: '2026/12/09', text: 'x' }] }, changed: true });

// 情境：quota:true 表示「額度用完」，改後可以不同
const TX_CASES = [
  { id: 'ok-changed', snap: snapOf({}), apply: okApply },
  { id: 'ok-nochange', snap: snapOf({}), apply: () => ({ entry: null, changed: false }) },
  { id: 'missing', snap: snapOf({}), apply: () => ({ entry: null, missing: true }) },
  { id: 'doc-missing', snap: { exists: () => false }, apply: okApply },
  ...['unavailable', 'deadline-exceeded', 'unknown', 'cancelled', 'internal', 'unauthenticated', 'permission-denied', 'aborted', 'invalid-argument']
    .map(c => ({ id: 'get-' + c, snap: null, getErr: () => new FirebaseError(c, 'fake ' + c), apply: okApply })),
  { id: 'get-resource-exhausted', quota: true, getErr: () => new FirebaseError('resource-exhausted', 'Quota exceeded.'), apply: okApply },
  { id: 'get-plain-error', getErr: () => new Error('boom'), apply: okApply },
  { id: 'get-plain-quota-msg', quota: true, getErr: () => new Error('Quota exceeded.'), apply: okApply },
  { id: 'commit-unavailable', snap: snapOf({}), commitErr: () => new FirebaseError('unavailable', 'fake'), apply: okApply },
  { id: 'commit-resource-exhausted', quota: true, snap: snapOf({}), commitErr: () => new FirebaseError('resource-exhausted', 'Quota exceeded.'), apply: okApply },
  { id: 'timeout', getHang: true, apply: okApply },
];

// _insNoteResultMsg 的輸入
const KINDS = ['add', 'add+text', 'edit', 'remove', 'text'];
const base = { ok: false, missing: false, changed: false, already: false, entry: null, error: null, unknown: false };
const R = (o) => Object.assign({}, base, o);
const MSG_INPUTS = [
  { id: 'undefined', r: undefined },
  { id: 'ok-changed', r: R({ ok: true, changed: true, entry: {} }) },
  { id: 'ok-already', r: R({ ok: true, already: true, entry: {} }) },
  { id: 'ok-none', r: R({ ok: true }) },
  { id: 'missing', r: R({ missing: true, entry: { text: '雲端的長期備註內容' } }) },
  { id: 'unknown-timeout', r: R({ error: 'timeout', unknown: true }) },
  { id: 'unknown-unavailable', r: R({ error: 'tx-error:unavailable', unknown: true }) },
  ...['no-cloud', 'bad-shop', 'bad-code', 'bad-applyFn', 'doc-missing', 'notes-not-map', 'apply-error', 'apply-bad-result', 'invalid-value',
    'tx-error:permission-denied', 'tx-error:client', 'tx-error:aborted', '', 'weird']
    .map(e => ({ id: 'err-' + (e || 'empty'), r: R({ error: e }) })),
  { id: 'quota', quota: true, r: R({ error: 'quota', quota: true }) },
  // 改前 updateNoteTx 對額度用完的實際回傳（改後不會再出現，但留著看舊形狀的顯示不變）
  { id: 'unknown-resource-exhausted', r: R({ error: 'tx-error:resource-exhausted', unknown: true }) },
];

(async () => {
  const out = { hasQuota: HAS_QUOTA, msg: {}, tx: {} };
  for (const inp of MSG_INPUTS) for (const k of KINDS) out.msg[inp.id + '|' + k] = msgFn(inp.r, k, { addText: '新增的調整內容' });
  for (const sc of TX_CASES) {
    const { fn, stats } = makeTx(sc);
    const r = await fn('好麻吉', 'B40', sc.apply);
    out.tx[sc.id] = { r, attempts: stats.attempts, commits: stats.commits };
  }
  const hash = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16);
  console.log('QUOTA 區段：' + (HAS_QUOTA ? '有' : '沒有'));
  console.log('msg 指紋 ' + hash(out.msg) + '（' + Object.keys(out.msg).length + ' 組）、tx 指紋 ' + hash(out.tx) + '（' + Object.keys(out.tx).length + ' 組）');
  console.log('tx 情境（attempts / commits / error / unknown / quota）：');
  for (const id in out.tx) { const t = out.tx[id]; console.log('  ' + id.padEnd(26) + t.attempts + ' / ' + t.commits + ' / ' + t.r.error + ' / ' + t.r.unknown + ' / ' + !!t.r.quota); }

  const snapPath = arg('--snap');
  if (snapPath) { fs.writeFileSync(snapPath, JSON.stringify(out, null, 1)); console.log('已存基準：' + snapPath); }

  const cmpPath = arg('--compare');
  let n = 0;
  if (cmpPath) {
    const before = JSON.parse(fs.readFileSync(cmpPath, 'utf8'));
    const quotaMsg = new Set(MSG_INPUTS.filter(x => x.quota).map(x => x.id));
    const quotaTx = new Set(TX_CASES.filter(x => x.quota).map(x => x.id));
    for (const key in before.msg) {
      if (quotaMsg.has(key.split('|')[0])) continue;
      assert.deepStrictEqual(out.msg[key], before.msg[key], '提示文字變了：' + key); n++;
    }
    for (const id in before.tx) {
      if (quotaTx.has(id)) continue;
      assert.deepStrictEqual(out.tx[id], before.tx[id], 'updateNoteTx 結果變了：' + id); n++;
    }
    console.log('比對基準：非額度情境 ' + n + ' 組逐字相同');
  }

  if (HAS_QUOTA) {
    // ── 改後才有的檢查 ──
    const Q = new Function(quotaSrc + '\nreturn isQuotaError;')();
    const t = (v, m) => { assert.ok(v, m); n++; };
    t(Q(new FirebaseError('resource-exhausted', 'x')), 'code resource-exhausted');
    t(Q(new Error('Quota exceeded.')), '訊息 Quota exceeded');
    t(Q('9 RESOURCE_EXHAUSTED: Quota exceeded'), '字串 RESOURCE_EXHAUSTED');
    t(Q({ message: 'Request failed with status 429' }), '429');
    for (const bad of [new FirebaseError('unavailable', 'Failed to get document because the client is offline.'),
      new FirebaseError('permission-denied', 'Missing or insufficient permissions.'), new FirebaseError('deadline-exceeded', 'x'),
      null, undefined, '', new Error('boom'), { message: 'id 14290 not found' }]) t(!Q(bad), '不是額度：' + JSON.stringify(bad && (bad.code || bad.message || bad)));
    for (const id of ['get-resource-exhausted', 'get-plain-quota-msg']) {
      const x = out.tx[id];
      t(x.r.error === 'quota' && x.r.quota === true && x.r.unknown === false && x.r.ok === false, id + '：回 quota、不是 unknown');
      t(x.attempts === 1 && x.commits === 0, id + '：tx.get 只打 1 次（不重跑）');
    }
    { const x = out.tx['commit-resource-exhausted']; t(x.r.error === 'quota' && x.r.quota === true && x.r.unknown === false, 'commit 額度用完也回 quota'); }
    const ADD = '雲端今天的使用量已滿，這筆沒有存進去。通常台灣時間下午 3～4 點恢復，恢復後再按一次就好（不用重新整理，內容還在）。';
    // 編輯失敗後那一列會還原成原文（既有行為），所以編輯不說「內容還在」；長期備註框的字會留著
    const EDIT = '雲端今天的使用量已滿，這次沒有存進去。通常台灣時間下午 3～4 點恢復，恢復後請再改一次。';
    const TEXT = '雲端今天的使用量已滿，這次沒有存進去。通常台灣時間下午 3～4 點恢復，恢復後再按一次就好。內容還在視窗裡，請先不要關。';
    const DEL = '雲端今天的使用量已滿，這筆沒有刪掉。通常台灣時間下午 3～4 點恢復，恢復後再按一次刪除就好。';
    const want = { add: ADD, 'add+text': ADD, edit: EDIT, text: TEXT, remove: DEL };
    t(msgFn(R({ error: 'quota', quota: true }), 'edit').text === EDIT && !/內容還在/.test(EDIT), 'edit：說「請再改一次」，不說內容還在');
    t(msgFn(R({ error: 'quota', quota: true }), 'text').text === TEXT, 'text（長期備註）：說內容還在視窗裡');
    t(EDIT !== TEXT, 'edit 與 text 是不同句');
    { // 暫時性清單已拿掉 resource-exhausted；逾時分支看 quotaHit
      const m = /const transient = \[([^\]]*)\]/.exec(txSrc);
      t(m && !/resource-exhausted/.test(m[1]) && /'unavailable'/.test(m[1]), 'transient 清單不含 resource-exhausted');
      t(/res\(quotaHit \? result\(\{ error: 'quota', quota: true \}\)/.test(txSrc), '逾時時若已碰過額度用完，回 quota');
    }
    for (const k of KINDS) {
      const m = out.msg['quota|' + k];
      t(m.text === want[k], 'quota 文字：' + k);
      t(m.level === 'error' && m.ms === 10000 && m.success === false && m.keepDraft === true && m.refresh === false, 'quota 其他欄位：' + k);
    }
  }
  console.log('通過 ' + n + ' 項');
})().catch(e => { console.error(e); process.exit(1); });
