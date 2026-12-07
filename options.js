const DEFAULTS = { autoSave: true, folder: 'colonist-log-saver' };
const $ = (id) => document.getElementById(id);

chrome.storage.local.get(DEFAULTS).then((s) => {
  $('autoSave').checked = !!s.autoSave;
  $('folder').value = s.folder || '';
});

$('save').addEventListener('click', async () => {
  await chrome.storage.local.set({ autoSave: $('autoSave').checked, folder: $('folder').value.trim() });
  $('msg').textContent = '保存しました';
  setTimeout(() => ($('msg').textContent = ''), 2000);
});
