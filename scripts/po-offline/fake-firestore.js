/* 本機離線測試用的假 Firestore（叫貨系統搬家 P0）
 * 只給 scripts/po-offline/serve.ps1 用：server 把 js/firebase.js 的 gstatic import 換成這支，
 * 所有讀寫都在記憶體（＋sessionStorage），不會連到正式 Firestore。repo 裡的正式程式不會載入這支。
 * 只實作 firebase.js 用到的那幾支 API。
 */
const SS_KEY = '__po_fakefs_v1';
// 每把 key 記版本號：訂閱只比版本（不再每次把整個 collection 轉成字串比對，資料大時會吃光記憶體）
const ver = new Map(); let gver = 0;
class VMap extends Map {
  set(k, v) { ver.set(k, ++gver); return super.set(k, v); }
  delete(k) { ver.set(k, ++gver); return super.delete(k); }
  clear() { for (const k of this.keys()) ver.set(k, ++gver); return super.clear(); }
}
const store = new VMap();   // path → data（深拷貝）
try {
  const raw = sessionStorage.getItem(SS_KEY);
  if (raw) for (const [k, v] of Object.entries(JSON.parse(raw))) store.set(k, v);
} catch (e) { console.warn('[假 Firestore] 讀 sessionStorage 失敗', e); }
let saveTimer = null, persistOff = false;
function persist() {
  if (persistOff) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { sessionStorage.setItem(SS_KEY, JSON.stringify(Object.fromEntries(store))); }
    catch (e) { persistOff = true; try { sessionStorage.removeItem(SS_KEY); } catch (e2) {} console.warn('[假 Firestore] sessionStorage 存不下（之後只留記憶體）', e.message); }
  }, 200);
}

const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const DELETE = { __fake: 'deleteField' };
const SERVER_TS = { __fake: 'serverTimestamp' };
const DOC_ID = { __fake: 'documentId' };

class FakeTimestamp {
  constructor(ms) { this._ms = ms; this.seconds = Math.floor(ms / 1000); this.nanoseconds = (ms % 1000) * 1e6; }
  toMillis() { return this._ms; }
  toDate() { return new Date(this._ms); }
  toJSON() { return { __ts: this._ms }; }
}
function revive(v) {
  if (v && typeof v === 'object') {
    if (typeof v.__ts === 'number' && Object.keys(v).length === 1) return new FakeTimestamp(v.__ts);
    if (Array.isArray(v)) return v.map(revive);
    const o = {}; for (const k of Object.keys(v)) o[k] = revive(v[k]); return o;
  }
  return v;
}

export class FieldPath {
  constructor(...segs) { this.segs = segs.map(String); }
}

let autoId = 0;
function mkDocRef(path) {
  const parts = path.split('/');
  return { type: 'document', path, id: parts[parts.length - 1], parent: { path: parts.slice(0, -1).join('/') }, firestore: {} };
}
function mkColRef(path) {
  const parts = path.split('/');
  return { type: 'collection', path, id: parts[parts.length - 1], firestore: {} };
}
function join(base, segs) {
  const all = [];
  if (base && base.path) all.push(base.path);
  for (const s of segs) all.push(String(s));
  return all.join('/').split('/').filter(Boolean).join('/');
}

// firebase-auth（#381 塊 1）：固定回「沒登入」
export const indexedDBLocalPersistence = { type: 'LOCAL' };
export const browserLocalPersistence = { type: 'LOCAL' };
export function initializeAuth(app) { return { app, currentUser: null, authStateReady: async () => {} }; }
export function initializeApp(cfg) { return { options: cfg, __fake: true }; }
export function getFirestore() { return { __fakeDb: true }; }
export function doc(base, ...segs) {
  if (base && base.type === 'collection' && segs.length === 0) segs = ['fake' + Date.now().toString(36) + (autoId++)];
  return mkDocRef(join(base && base.type ? base : null, segs));
}
export function collection(base, ...segs) { return mkColRef(join(base && base.type ? base : null, segs)); }
export function deleteField() { return DELETE; }
export function serverTimestamp() { return SERVER_TS; }
export function documentId() { return DOC_ID; }
export function where(field, op, value) { return { kind: 'where', field, op, value }; }
export function query(col, ...cons) { return { type: 'query', col, cons, path: col.path }; }

function docSnap(ref) {
  const has = store.has(ref.path);
  let data; const getData = () => (data === undefined && has ? (data = revive(clone(store.get(ref.path)))) : data);
  return {
    id: ref.id, ref, metadata: { fromCache: false, hasPendingWrites: false },
    exists: () => has,
    data: () => (has ? revive(clone(store.get(ref.path))) : undefined),
    get: f => { if (!has) return undefined; const segs = f instanceof FieldPath ? f.segs : String(f).split('.'); let v = getData(); for (const s of segs) { if (v == null) return undefined; v = v[s]; } return v; },
  };
}
function colDocs(colPath) {
  const depth = colPath.split('/').length + 1;
  return [...store.keys()].filter(p => p.startsWith(colPath + '/') && p.split('/').length === depth).sort();
}
function matches(path, cons) {
  const id = path.split('/').pop();
  const data = store.get(path) || {};
  return cons.every(c => {
    if (c.kind !== 'where') return true;
    const v = c.field === DOC_ID ? id : (c.field instanceof FieldPath ? c.field.segs : String(c.field).split('.')).reduce((o, s) => (o == null ? undefined : o[s]), data);
    const w = c.value && c.value.type === 'document' ? c.value.id : c.value;
    switch (c.op) {
      case '==': return v === w; case '!=': return v !== w;
      case '<': return v < w; case '<=': return v <= w; case '>': return v > w; case '>=': return v >= w;
      case 'in': return Array.isArray(w) && w.map(x => (x && x.type === 'document' ? x.id : x)).includes(v);
      case 'array-contains': return Array.isArray(v) && v.includes(w);
      default: console.warn('[假 Firestore] 不支援的條件', c.op); return true;
    }
  });
}
function querySnap(q) {
  const col = q.type === 'query' ? q.col : q;
  const cons = q.type === 'query' ? q.cons : [];
  const docs = colDocs(col.path).filter(p => matches(p, cons)).map(p => docSnap(mkDocRef(p)));
  return {
    docs, size: docs.length, empty: docs.length === 0, metadata: { fromCache: false, hasPendingWrites: false },
    forEach: fn => docs.forEach(fn),
    docChanges: () => docs.map(d => ({ type: 'added', doc: d })),
  };
}

export async function getDoc(ref) { return docSnap(ref); }
export async function getDocFromServer(ref) { return docSnap(ref); }
export async function getDocs(q) { return querySnap(q); }
export async function getDocsFromServer(q) { return querySnap(q); }

// ---- 寫入 ----
function setPath(obj, segs, val) {
  let o = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    if (o[segs[i]] == null || typeof o[segs[i]] !== 'object') o[segs[i]] = {};
    o = o[segs[i]];
  }
  const last = segs[segs.length - 1];
  if (val === DELETE) delete o[last]; else o[last] = val;
}
function resolve(v) {
  if (v === SERVER_TS) return { __ts: Date.now() };
  if (v instanceof FakeTimestamp) return { __ts: v.toMillis() };
  if (v && typeof v === 'object' && !Array.isArray(v) && v !== DELETE) { const o = {}; for (const k of Object.keys(v)) { const r = resolve(v[k]); if (r !== undefined) o[k] = r; } return o; }
  if (Array.isArray(v)) return v.map(resolve);
  if (v === undefined) throw new Error('[假 Firestore] 不能寫 undefined（同正式 Firestore）');
  return v;
}
function deepMerge(base, add) {
  for (const k of Object.keys(add)) {
    const v = add[k];
    if (v === DELETE) delete base[k];
    else if (v && typeof v === 'object' && !Array.isArray(v) && !(v.__ts !== undefined && Object.keys(v).length === 1)) {
      if (!base[k] || typeof base[k] !== 'object' || Array.isArray(base[k])) base[k] = {};
      deepMerge(base[k], v);
    } else base[k] = v;
  }
  return base;
}
function stripDeletes(o) { if (o && typeof o === 'object' && !Array.isArray(o)) { for (const k of Object.keys(o)) { if (o[k] === DELETE) delete o[k]; else stripDeletes(o[k]); } } return o; }

function applySet(ref, data, opts) {
  const resolved = resolve(data);
  if (opts && opts.merge) store.set(ref.path, deepMerge(clone(store.get(ref.path)) || {}, resolved));
  else store.set(ref.path, stripDeletes(clone(resolved)));
}
function applyUpdate(ref, args) {
  if (!store.has(ref.path)) { const e = new Error('No document to update: ' + ref.path); e.code = 'not-found'; throw e; }
  const cur = clone(store.get(ref.path));
  const pairs = [];
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !(args[0] instanceof FieldPath)) {
    for (const k of Object.keys(args[0])) pairs.push([k.split('.'), args[0][k]]);
  } else {
    for (let i = 0; i < args.length; i += 2) pairs.push([args[i] instanceof FieldPath ? args[i].segs : String(args[i]).split('.'), args[i + 1]]);
  }
  for (const [segs, v] of pairs) setPath(cur, segs, v === DELETE ? DELETE : resolve(v));
  store.set(ref.path, cur);
}
function applyDelete(ref) { store.delete(ref.path); }

const writeLog = [];
function logWrite(kind, ref) {
  writeLog.push({ at: Date.now(), kind, path: ref.path });
  if (writeLog.length > 500) writeLog.shift();
}
export async function setDoc(ref, data, opts) { applySet(ref, data, opts); logWrite('set', ref); changed(); }
export async function updateDoc(ref, ...args) { applyUpdate(ref, args); logWrite('update', ref); changed(); }
export async function deleteDoc(ref) { applyDelete(ref); logWrite('delete', ref); changed(); }
export function writeBatch() {
  const ops = [];
  return {
    set(ref, data, opts) { ops.push(() => { applySet(ref, data, opts); logWrite('batch.set', ref); }); return this; },
    update(ref, ...args) { ops.push(() => { applyUpdate(ref, args); logWrite('batch.update', ref); }); return this; },
    delete(ref) { ops.push(() => { applyDelete(ref); logWrite('batch.delete', ref); }); return this; },
    async commit() { const backup = new Map(store); try { ops.forEach(f => f()); } catch (e) { store.clear(); backup.forEach((v, k) => store.set(k, v)); throw e; } changed(); },
  };
}
export async function runTransaction(db, fn) {
  const backup = new Map([...store].map(([k, v]) => [k, clone(v)]));
  const tx = {
    get: async ref => docSnap(ref),
    set(ref, data, opts) { applySet(ref, data, opts); logWrite('tx.set', ref); return tx; },
    update(ref, ...args) { applyUpdate(ref, args); logWrite('tx.update', ref); return tx; },
    delete(ref) { applyDelete(ref); logWrite('tx.delete', ref); return tx; },
  };
  try { const r = await fn(tx); changed(); return r; }
  catch (e) { store.clear(); backup.forEach((v, k) => store.set(k, v)); throw e; }
}

// ---- 訂閱 ----
const listeners = new Set();
function changed() { persist(); setTimeout(() => listeners.forEach(l => l.fire()), 0); }
export function onSnapshot(target, a, b, c) {
  let opts = {}, next, err;
  if (typeof a === 'function') { next = a; err = b; } else if (a && typeof a === 'object' && (a.next || a.error)) { next = a.next; err = a.error; } else { opts = a || {}; next = b; err = c; }
  if (next && typeof next === 'object') { err = next.error; next = next.next; }
  const isDoc = target.type === 'document';
  let last = null;
  const l = {
    fire() {
      try {
        let sig;
        if (isDoc) sig = (store.has(target.path) ? 1 : 0) + ':' + (ver.get(target.path) || 0);
        else { const col = target.type === 'query' ? target.col : target; const cons = target.type === 'query' ? target.cons : []; sig = colDocs(col.path).filter(p => matches(p, cons)).map(p => p + ':' + (ver.get(p) || 0)).join(','); }
        if (sig === last) return; last = sig;
        const snap = isDoc ? docSnap(target) : querySnap(target);
        next && next(snap);
      } catch (e) { console.error('[假 Firestore] 訂閱回呼出錯', e); err && err(e); }
    },
  };
  listeners.add(l);
  setTimeout(() => l.fire(), 30);
  return () => listeners.delete(l);
}

// ---- 測試用觀測點（只在離線測試站有）----
window.__fakeFs = {
  paths: prefix => [...store.keys()].filter(p => !prefix || p.startsWith(prefix)).sort(),
  get: path => clone(store.get(path)),
  put: (path, data) => { store.set(path, resolve(data)); changed(); },
  remove: path => { store.delete(path); changed(); },
  writes: () => writeLog.slice(),
  reset: () => { store.clear(); sessionStorage.removeItem(SS_KEY); changed(); },
  sizeKB: path => Math.round(JSON.stringify(store.get(path) || null).length / 1024),
};
console.info('%c[離線測試] 假 Firestore 啟用：所有讀寫只在記憶體，不連正式資料庫', 'color:#fff;background:#c0392b;padding:2px 6px;font-weight:bold');
