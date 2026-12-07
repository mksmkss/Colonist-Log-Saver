// 取引のショートカット：x で一番上の取引の申し出を断り、a で受ける。
// colonist.io の画面のボタンを押すだけで、それ以外のことはしない。
(() => {
  if (window.__colonistTradeKeys) return;
  window.__colonistTradeKeys = true;

  let enabled = true;
  chrome.storage.local.get({ tradeKeys: true }).then((s) => (enabled = !!s.tradeKeys));
  chrome.storage.onChanged.addListener((c) => {
    if (c.tradeKeys) enabled = !!c.tradeKeys.newValue;
  });

  // ボタンは画像のアイコンで見分ける（icon_x＝断る、icon_check＝受ける）
  const ICON = { x: 'icon_x', a: 'icon_check' };

  const visible = (el) => el.getClientRects().length > 0;

  // 画面上でいちばん上にある取引の申し出
  function topOffer() {
    const offers = [...document.querySelectorAll('[class*="gameTradeOffersContainer"] [class*="tradeContainer"]')].filter(visible);
    offers.sort((p, q) => p.getBoundingClientRect().top - q.getBoundingClientRect().top);
    return offers[0] || null;
  }

  function findButton(offer, icon) {
    for (const img of offer.querySelectorAll('[class*="tradeButton"] img')) {
      const name = (img.getAttribute('src') || '').split('/').pop();
      if (name.startsWith(icon + '.')) return img.closest('[class*="tradeButton"]');
    }
    return null;
  }

  const isDisabled = (btn) => !!btn.querySelector('[class*="Disabled"]');

  // 本物のクリックと同じ順でイベントを送る
  function press(el) {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, composed: true, view: window, button: 0,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...o, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PointerEvent('pointerup', { ...o, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mouseup', o));
    el.dispatchEvent(new MouseEvent('click', o));
  }

  let toastEl = null;
  let toastTimer = null;
  function toast(text) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:2147483647;'
        + 'background:rgba(20,20,20,.85);color:#fff;font:13px/1.4 -apple-system,"Hiragino Sans",sans-serif;'
        + 'padding:6px 12px;border-radius:6px;pointer-events:none';
      document.documentElement.append(toastEl);
    }
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.hidden = true), 1500);
  }

  function isTyping(t) {
    if (!t || !(t instanceof Element)) return false;
    return !!t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
  }

  document.addEventListener('keydown', (ev) => {
    if (!enabled || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
    const key = ev.key.toLowerCase();
    if (!ICON[key] || isTyping(ev.target) || isTyping(document.activeElement)) return;
    const offer = topOffer();
    if (!offer) return;
    const btn = findButton(offer, ICON[key]);
    if (!btn) return toast(key === 'x' ? '断るボタンが見つかりません' : '受けるボタンが見つかりません');
    if (key === 'a' && isDisabled(btn)) return toast('この取引は受けられません（資源が足りない）');
    ev.preventDefault();
    ev.stopPropagation();
    press(btn);
    toast(key === 'x' ? '取引を断りました' : '取引を受けました');
  }, true);
})();
