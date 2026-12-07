// ページ本体（MAIN world）で動くスクリプト。
// colonist.io が受け取る WebSocket の内容（MessagePack）を横で読み、
//   - 試合ID（databaseGameId）と自分の色（playerColor）を覚える
//   - 試合終了（type 45）を検知したら、リプレイAPIから試合データを取る
// ページ自身のリプレイAPI呼び出し（リプレイ画面を開いたとき）も写し取る。
// 通信の中身は書き換えない。拾ったデータは window.postMessage で content.js に渡す。
(() => {
  if (window.__colonistLogSaverInject) return;
  window.__colonistLogSaverInject = true;

  const REPLAY_PATH = '/api/replay/data-from-game-id';
  const TAG = '__colonistLogSaver';
  const state = { gameId: null, playerColor: null, ended: false };

  const emit = (kind, data) => {
    try {
      window.postMessage({ [TAG]: true, kind, data }, location.origin);
    } catch (_) {}
  };

  // ---- MessagePack の読み取り（受信の解読だけ） ----
  function decodeMsgpack(buf) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const td = new TextDecoder();
    let p = 0;
    const str = (n) => { const s = td.decode(buf.subarray(p, p + n)); p += n; return s; };
    const bin = (n) => { const b = buf.slice(p, p + n); p += n; return b; };
    const arr = (n) => { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = read(); return a; };
    const map = (n) => { const o = {}; for (let i = 0; i < n; i++) { const k = read(); o[k] = read(); } return o; };
    const ext = (n) => { p += 1; return bin(n); }; // 拡張型は中身を使わない
    function read() {
      const b = view.getUint8(p++);
      if (b <= 0x7f) return b;
      if (b <= 0x8f) return map(b & 0x0f);
      if (b <= 0x9f) return arr(b & 0x0f);
      if (b <= 0xbf) return str(b & 0x1f);
      if (b >= 0xe0) return b - 0x100;
      let v;
      switch (b) {
        case 0xc0: return null;
        case 0xc2: return false;
        case 0xc3: return true;
        case 0xc4: v = view.getUint8(p); p += 1; return bin(v);
        case 0xc5: v = view.getUint16(p); p += 2; return bin(v);
        case 0xc6: v = view.getUint32(p); p += 4; return bin(v);
        case 0xc7: v = view.getUint8(p); p += 1; return ext(v);
        case 0xc8: v = view.getUint16(p); p += 2; return ext(v);
        case 0xc9: v = view.getUint32(p); p += 4; return ext(v);
        case 0xca: v = view.getFloat32(p); p += 4; return v;
        case 0xcb: v = view.getFloat64(p); p += 8; return v;
        case 0xcc: v = view.getUint8(p); p += 1; return v;
        case 0xcd: v = view.getUint16(p); p += 2; return v;
        case 0xce: v = view.getUint32(p); p += 4; return v;
        case 0xcf: v = Number(view.getBigUint64(p)); p += 8; return v;
        case 0xd0: v = view.getInt8(p); p += 1; return v;
        case 0xd1: v = view.getInt16(p); p += 2; return v;
        case 0xd2: v = view.getInt32(p); p += 4; return v;
        case 0xd3: v = Number(view.getBigInt64(p)); p += 8; return v;
        case 0xd4: return ext(1);
        case 0xd5: return ext(2);
        case 0xd6: return ext(4);
        case 0xd7: return ext(8);
        case 0xd8: return ext(16);
        case 0xd9: v = view.getUint8(p); p += 1; return str(v);
        case 0xda: v = view.getUint16(p); p += 2; return str(v);
        case 0xdb: v = view.getUint32(p); p += 4; return str(v);
        case 0xdc: v = view.getUint16(p); p += 2; return arr(v);
        case 0xdd: v = view.getUint32(p); p += 4; return arr(v);
        case 0xde: v = view.getUint16(p); p += 2; return map(v);
        case 0xdf: v = view.getUint32(p); p += 4; return map(v);
        default: throw new Error('msgpack: unknown byte ' + b);
      }
    }
    return read();
  }

  // ---- 試合終了後にリプレイを取る ----
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function fetchReplay(endPayload) {
    const { gameId, playerColor } = state;
    if (gameId != null && playerColor != null) {
      const url = `${REPLAY_PATH}?gameId=${encodeURIComponent(gameId)}&playerColor=${encodeURIComponent(playerColor)}`;
      // 終了直後はリプレイがまだ作られていないことがあるので、間をおいて数回試す
      for (const delay of [2000, 8000, 30000]) {
        await wait(delay);
        try {
          const res = await originalFetch(url, { credentials: 'include' });
          if (res.ok) {
            const json = await res.json();
            if (json && typeof json === 'object') {
              emit('replay', { source: 'auto', gameId, playerColor, payload: json });
              return;
            }
          }
          emit('status', { replay: `取得失敗（HTTP ${res.status}）` });
        } catch (e) {
          emit('status', { replay: '取得失敗（通信エラー）' });
        }
      }
    }
    // ログインしていない等でリプレイAPIが使えないときは、終了時の通信の中身を残す
    emit('endgame', { gameId, playerColor, payload: endPayload });
  }

  function onFrame(frame) {
    if (!frame || typeof frame !== 'object') return;
    const data = frame.data;
    if (String(frame.id) !== '130' || !data || typeof data !== 'object') return;
    const p = data.payload || {};
    if (data.type === 1 && p.databaseGameId != null) {
      if (state.gameId !== p.databaseGameId) state.ended = false;
      state.gameId = p.databaseGameId;
      emit('status', { gameId: state.gameId });
    } else if (data.type === 4 && p.playerColor != null) {
      state.playerColor = p.playerColor;
      emit('status', { playerColor: state.playerColor });
    } else if (data.type === 45 && !state.ended) {
      state.ended = true;
      emit('gameEnd', { gameId: state.gameId, playerColor: state.playerColor });
      fetchReplay(p);
    }
  }

  async function onMessageData(raw) {
    try {
      let frame;
      if (typeof raw === 'string') {
        if (raw[0] !== '{') return;
        frame = JSON.parse(raw);
      } else if (raw instanceof ArrayBuffer) {
        frame = decodeMsgpack(new Uint8Array(raw));
      } else if (raw instanceof Blob) {
        frame = decodeMsgpack(new Uint8Array(await raw.arrayBuffer()));
      } else return;
      onFrame(frame);
    } catch (_) {
      // 解読できない通信は無視する（ページの動作には影響させない）
    }
  }

  // ---- WebSocket を包む ----
  const NativeWS = window.WebSocket;
  function WrappedWebSocket(...args) {
    const ws = new NativeWS(...args);
    try {
      if (/colonist\.io/.test(String(args[0]))) {
        ws.addEventListener('message', (ev) => onMessageData(ev.data));
      }
    } catch (_) {}
    return ws;
  }
  WrappedWebSocket.prototype = NativeWS.prototype;
  for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) WrappedWebSocket[k] = NativeWS[k];
  window.WebSocket = WrappedWebSocket;

  // ---- ページ自身のリプレイAPI呼び出しを写し取る（リプレイ画面を開いたとき） ----
  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (...args) {
    const res = await originalFetch(...args);
    try {
      const u = typeof args[0] === 'string' ? args[0] : args[0] && args[0].url;
      if (u && u.includes(REPLAY_PATH)) {
        res.clone().json().then((payload) => emit('replay', { source: 'page', payload })).catch(() => {});
      }
    } catch (_) {}
    return res;
  };
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__clsUrl = url;
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (typeof this.__clsUrl === 'string' && this.__clsUrl.includes(REPLAY_PATH)) {
      this.addEventListener('load', () => {
        try {
          emit('replay', { source: 'page', payload: JSON.parse(this.responseText) });
        } catch (_) {}
      });
    }
    return origSend.apply(this, args);
  };
})();
