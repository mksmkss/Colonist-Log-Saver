const DEFAULTS = { autoSave: true, folder: 'colonist-log-saver', tradeKeys: true };
const $ = (id) => document.getElementById(id);

chrome.storage.local.get(DEFAULTS).then((s) => {
  $('autoSave').checked = !!s.autoSave;
  $('folder').value = s.folder || '';
  $('tradeKeys').checked = !!s.tradeKeys;
});

$('save').addEventListener('click', async () => {
  await chrome.storage.local.set({ autoSave: $('autoSave').checked, folder: $('folder').value.trim(), tradeKeys: $('tradeKeys').checked });
  $('msg').textContent = '保存しました';
  setTimeout(() => ($('msg').textContent = ''), 2000);
});

// ---- 保存先のフォルダ ----
const send = (msg) => new Promise((r) => chrome.runtime.sendMessage(msg, r));

function flash(t) {
  $('extraMsg').textContent = t;
  setTimeout(() => ($('extraMsg').textContent = ''), 4000);
}

async function refreshExtra() {
  const info = await send({ type: 'EXTRA_FOLDER_INFO' });
  const set = info && info.state !== 'none';
  $('extraName').textContent = set ? info.name : '未設定';
  const st = $('extraState');
  st.className = '';
  if (!set) st.textContent = '';
  else if (info.state === 'granted') { st.textContent = '（書き込みできます）'; st.className = 'ok'; }
  else { st.textContent = '（許可が切れています）'; st.className = 'warn'; }
  if (set && info.pending) st.textContent += ` まだ書いていないファイル ${info.pending} 件`;
  $('grant').hidden = !set || info.state === 'granted';
  $('unset').hidden = !set;
  $('pick').textContent = set ? 'フォルダを選び直す' : 'フォルダを選ぶ';
}

async function afterGrant() {
  const r = await send({ type: 'FLUSH_PENDING' });
  if (r && r.written) flash(`溜まっていた ${r.written} 件を書き込みました`);
  await refreshExtra();
}

$('pick').addEventListener('click', async () => {
  if (!window.showDirectoryPicker) return flash('このブラウザはフォルダの選択に対応していません');
  try {
    const dir = await showDirectoryPicker({ id: 'colonist-log-saver', mode: 'readwrite' });
    await FolderStore.set(dir);
    flash(`「${dir.name}」に保存します`);
    await afterGrant();
  } catch (e) {
    if (e.name !== 'AbortError') flash('選べませんでした: ' + e.message);
  }
});

$('grant').addEventListener('click', async () => {
  const dir = await FolderStore.get();
  if (!dir) return refreshExtra();
  const state = await dir.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
  if (state !== 'granted') flash('許可されませんでした');
  await afterGrant();
});

$('unset').addEventListener('click', async () => {
  await FolderStore.clear();
  await FolderStore.setPending([]);
  flash('保存先のフォルダを外しました（ダウンロードフォルダに保存します）');
  await refreshExtra();
});

// 許可がある間に溜まっていたファイルがあれば、開いたときに書いてしまう
afterGrant();
// 設定画面を開いたままブラウザに戻ってきたときも最新にする
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && afterGrant());
