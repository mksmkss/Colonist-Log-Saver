// 保存（ダウンロード）を受け持つ。
// content.js から { type: 'SAVE', base, files: [{ ext, text, mime }] } を受け取る。
// 設定でフォルダを選んであれば、そのフォルダの下の「<日付>-<その日の何試合目>/」に書く。
// 選んでいなければ（または書く許可が切れていれば）ダウンロードフォルダに保存する。

importScripts('folder-store.js');

const DEFAULTS = { autoSave: true, folder: 'colonist-log-saver' };
const PENDING_MAX = 40; // 許可待ちで溜めておくファイルの上限（古いものから捨てる）

async function settings() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
}

// 選んだ保存先の状態: { name, state: 'none' | 'granted' | 'prompt' | 'denied' }
async function extraFolderInfo() {
  const dir = await FolderStore.get().catch(() => null);
  if (!dir) return { name: '', state: 'none' };
  const state = await dir.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt');
  return { name: dir.name, state };
}

// 溜まっているファイルを、許可があれば書く
async function flushPending() {
  const dir = await FolderStore.get().catch(() => null);
  const pending = await FolderStore.getPending();
  if (!dir || !pending.length) return { written: 0, left: pending.length };
  if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') return { written: 0, left: pending.length };
  const left = [];
  let written = 0;
  for (const f of pending) {
    try {
      await writeGameFile(dir, f.name, f.text);
      written++;
    } catch (e) {
      left.push(f);
    }
  }
  await FolderStore.setPending(left);
  return { written, left: left.length };
}

async function addPending(named) {
  const list = (await FolderStore.getPending()).concat(named);
  await FolderStore.setPending(list.slice(-PENDING_MAX));
}

async function saveToExtraFolder(named) {
  const dir = await FolderStore.get().catch(() => null);
  if (!dir) return { state: 'none' };
  const state = await dir.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt');
  if (state !== 'granted') {
    // 許可が切れている（ブラウザを再起動したときなど）。設定画面で許可し直したら書く
    await addPending(named);
    return { state: 'needPermission', name: dir.name };
  }
  try {
    let sub = '';
    for (const f of named) sub = await writeGameFile(dir, f.name, f.text);
    await flushPending().catch(() => {}); // 前に書けなかった分も、ついでに書く
    return { state: 'saved', name: dir.name, sub };
  } catch (e) {
    // フォルダが消された・動かされたなど。あとで書けるよう溜めておく
    await addPending(named);
    return { state: 'error', name: dir.name, error: e.message };
  }
}

async function save({ base, files }) {
  const s = await settings();
  const folder = (s.folder || '').replace(/^\/+|\/+$/g, '');
  const result = { downloaded: [], errors: [] };
  const named = files.map((f) => ({ name: `${base}.${f.ext}`, text: f.text }));
  result.extra = await saveToExtraFolder(named).catch((e) => ({ state: 'error', error: String(e && e.message) }));
  if (result.extra.state === 'saved') return result; // 選んだフォルダに書けたら、ダウンロードはしない
  for (const f of files) {
    try {
      await chrome.downloads.download({
        url: `data:${f.mime};charset=utf-8,` + encodeURIComponent(f.text),
        filename: `${folder ? folder + '/' : ''}${base}.${f.ext}`,
        saveAs: false,
        conflictAction: 'uniquify',
      });
      result.downloaded.push(f.ext);
    } catch (e) {
      result.errors.push(`${f.ext}: ${e.message}`);
    }
  }
  return result;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const reply = (p) => {
    p.then(sendResponse, (e) => sendResponse({ errors: [String(e && e.message)] }));
    return true;
  };
  if (msg && msg.type === 'SAVE') return reply(save(msg));
  if (msg && msg.type === 'GET_SETTINGS') return reply(settings());
  if (msg && msg.type === 'EXTRA_FOLDER_INFO') {
    return reply(Promise.all([extraFolderInfo(), FolderStore.getPending()]).then(([i, p]) => ({ ...i, pending: p.length })));
  }
  if (msg && msg.type === 'FLUSH_PENDING') return reply(flushPending());
  if (msg && msg.type === 'OPEN_OPTIONS') chrome.runtime.openOptionsPage();
  return false;
});
