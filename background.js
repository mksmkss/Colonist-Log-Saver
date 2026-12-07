// 保存（ダウンロード）を受け持つ。
// content.js から { type: 'SAVE', base, files: [{ ext, text, mime }] } を受け取る。

const DEFAULTS = { autoSave: true, folder: 'colonist-log-saver' };

async function settings() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
}

async function save({ base, files }) {
  const s = await settings();
  const folder = (s.folder || '').replace(/^\/+|\/+$/g, '');
  const result = { downloaded: [], errors: [] };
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
  if (msg && msg.type === 'SAVE') {
    save(msg).then(sendResponse, (e) => sendResponse({ errors: [String(e && e.message)] }));
    return true;
  }
  if (msg && msg.type === 'GET_SETTINGS') {
    settings().then(sendResponse);
    return true;
  }
  if (msg && msg.type === 'OPEN_OPTIONS') chrome.runtime.openOptionsPage();
  return false;
});
