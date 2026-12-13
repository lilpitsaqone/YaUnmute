'use strict';

const vault = (() => {
  let connection;
  function open() {
    if (!connection) connection = new Promise((resolve,reject) => {
      const request = indexedDB.open('ya-vault',1);
      request.onupgradeneeded = () => request.result.createObjectStore('tracks',{keyPath:'id'});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { connection = null; reject(request.error); };
    });
    return connection;
  }
  async function access(mode, run) {
    const db = await open();
    return new Promise((resolve,reject) => {
      const tx = db.transaction('tracks',mode);
      const request = run(tx.objectStore('tracks'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  async function write(run) {
    await access('readwrite',run);
    await chrome.storage.local.set({vaultRevision:crypto.randomUUID()});
  }
  return {
    add: record => write(store => store.add(record)),
    remove: id => write(store => store.delete(id)),
    get: id => access('readonly',store => store.get(id)),
    list: () => access('readonly',store => store.getAll())
  };
})();
