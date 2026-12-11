// 保存先に選んだフォルダ（FileSystemDirectoryHandle）を IndexedDB に覚えておく。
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

// 試合のファイルを入れるフォルダを決める。
// hex-YYYYMMDD-HHMMSS-<試合ID>.txt なら「YYYY-MM-DD-<その日の何試合目>」のフォルダ。
// 同じ試合IDのファイルが既にある日付フォルダがあれば、そこを使う（TXT と JSON を同じフォルダにするため）。
// それ以外（リプレイ画面で保存したものなど）は replays/ に入れる。
async function gameFolder(root, name) {
  const m = name.match(/^(?:hex|colonist)-(\d{4})(\d{2})(\d{2})-\d{6}-(.+)\.[^.]+$/);
  if (!m) return root.getDirectoryHandle('replays', { create: true });
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const tail = `-${m[4]}.`;
  let max = 0;
  for await (const [dirName, h] of root.entries()) {
    const k = dirName.match(/^(\d{4}-\d{2}-\d{2})-(\d+)$/);
    if (h.kind !== 'directory' || !k || k[1] !== date) continue;
    max = Math.max(max, Number(k[2]));
    for await (const [fileName] of h.entries()) {
      if (/^(?:hex|colonist)-/.test(fileName) && fileName.includes(tail)) return h;
    }
  }
  return root.getDirectoryHandle(`${date}-${max + 1}`, { create: true });
}

// 選んだフォルダの下の、試合ごとのフォルダに書く。書いたフォルダ名を返す
async function writeGameFile(root, name, text) {
  const dir = await gameFolder(root, name);
  await writeIntoFolder(dir, name, text);
  return dir.name;
}
