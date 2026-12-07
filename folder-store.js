// 「もう1つの保存先」に選んだフォルダ（FileSystemDirectoryHandle）を IndexedDB に覚えておく。
// options.html（フォルダを選ぶ・許可する）と background.js（書き込む）の両方から使う。
// 書けなかったファイルも、許可し直すまでここに溜めておく。

const FolderStore = (() => {
  const DB = 'colonist-log-saver';
  const STORE = 'handles';
  const KEY = 'extraFolder';

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function run(mode, fn) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req && req.result);
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }

  return {
    get: () => run('readonly', (s) => s.get(KEY)),
    set: (handle) => run('readwrite', (s) => s.put(handle, KEY)),
    clear: () => run('readwrite', (s) => s.delete(KEY)),
    // 許可が切れていて書けなかったファイル（[{ name, text }]）。許可し直したときに書く
    getPending: async () => (await run('readonly', (s) => s.get('pending'))) || [],
    setPending: (list) => run('readwrite', (s) => s.put(list, 'pending')),
  };
})();

// 同じ名前のファイルがあれば「名前 (1).txt」のようにずらして書く
async function writeIntoFolder(dir, name, text) {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let finalName = name;
  for (let i = 1; i < 100; i++) {
    try {
      await dir.getFileHandle(finalName);
      finalName = `${stem} (${i})${ext}`;
    } catch (e) {
      if (e.name === 'NotFoundError') break;
      throw e;
    }
  }
  const fh = await dir.getFileHandle(finalName, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
  return finalName;
}
