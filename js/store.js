// 瀏覽器內的資料庫（IndexedDB）：存股票資料快取、盈再表的查詢清單
// localStorage 只有約 5 MB，存不下 50 檔股票的日股價；IndexedDB 可存數百 MB。
// 瀏覽器不支援（例如某些無痕模式）時，所有操作都安靜地失敗，網站仍可使用（只是不會記住）。
const DB = 'value-line-report', VER = 1;
// 股票資料快取的版本號：程式修正資料處理時改版本號，讓舊快取失效；台股、美股分開（只改美股時，台股不必重抓、不耗 FinMind 額度）
export const CACHE_VER = { TW: 'v14', US: 'v17' }; // v14／v17：加上三表勾稽檢查用的欄位（chk）、台股月營收改抓 7 年
export const cacheKey = (mk, id) => `${CACHE_VER[mk]}:${mk}:${id}`;
let dbp = null;
function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('no indexedDB')); return; }
      const r = indexedDB.open(DB, VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('stocks')) d.createObjectStore('stocks');
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbp;
}
async function op(store, mode, fn) {
  try {
    const d = await open();
    return await new Promise((resolve, reject) => {
      const tx = d.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (e) { console.warn('IndexedDB', e); return undefined; }
}
export const idb = {
  get: (store, key) => op(store, 'readonly', (s) => s.get(key)),
  put: (store, key, val) => op(store, 'readwrite', (s) => s.put(val, key)),
  del: (store, key) => op(store, 'readwrite', (s) => s.delete(key)),
  keys: (store) => op(store, 'readonly', (s) => s.getAllKeys()),
};

// ===== 盈再表查詢清單：新查的放最上面，最多 10 檔 × 5 頁，超過刪最舊的 =====
export const LIST = { perPage: 10, pages: 5 };
const LIST_KEY = 'yrzList';
export async function getList() { return (await idb.get('meta', LIST_KEY)) || []; }
async function saveList(list) { await idb.put('meta', LIST_KEY, list); }
// 回傳被擠掉的項目（呼叫端負責刪掉它們的快取）
export async function addToList(item) {
  const list = (await getList()).filter((x) => x.key !== item.key);
  list.unshift({ ...item, at: Date.now() });
  const max = LIST.perPage * LIST.pages;
  const dropped = list.splice(max);
  await saveList(list);
  return dropped;
}
export async function removeFromList(key) {
  await saveList((await getList()).filter((x) => x.key !== key));
}
