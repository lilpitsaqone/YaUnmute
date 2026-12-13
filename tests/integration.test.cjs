'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../extension', name), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await wait(15);
  }
  throw Error('Timed out waiting for condition');
}

test('worker, bridge, core, and player integrate for track replacement and disabling', async () => {
  const store = {};
  const changed = [];
  const requests = [];
  const listeners = [];
  const urlBase = 'https://raw.githubusercontent.com/Hazzz895/FckCensorData/refs/heads/main/tracks/';

  const chrome = {
    storage: {
      local: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: store[keys] };
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, store[k]]));
          return Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, k in store ? store[k] : d]));
        },
        set: async items => {
          const delta = {};
          for (const k of Object.keys(items)) {
            delta[k] = { oldValue: store[k], newValue: items[k] };
            store[k] = items[k];
          }
          for (const fn of changed) fn(delta, 'local');
        }
      },
      onChanged: { addListener: fn => changed.push(fn) }
    },
    runtime: {
      getURL: file => 'chrome-extension://fixture/' + file,
      onMessage: { addListener: fn => listeners.push(fn) }
    }
  };

  function mockFetch(url) {
    requests.push(url);
    let body;
    if (url.endsWith('list.json')) body = JSON.stringify({ tracks: { 42: urlBase + '42', 43: urlBase + '43', 44: urlBase + '44' } });
    else if (url.endsWith('/42')) {
      body = new Uint8Array(512);
      body.set([73, 68, 51]);
    } else if (url.endsWith('/44')) {
      body = new Uint8Array(512);
      body.set([102, 76, 97, 67]);
    } else {
      body = '<html>invalid</html>';
    }
    const res = new Response(body);
    Object.defineProperty(res, 'url', { value: url });
    return Promise.resolve(res);
  }

  const workerCtx = vm.createContext({
    chrome, fetch: mockFetch, URL, TextDecoder, AbortController, Uint8Array, btoa, setTimeout, clearTimeout, console
  });
  workerCtx.importScripts = (...files) => files.forEach(f => vm.runInContext(read(f), workerCtx, { filename: f }));
  vm.runInContext(read('worker.js'), workerCtx, { filename: 'worker.js' });

  const send = (msg, sender) => new Promise(resolve => listeners[0](msg, sender, resolve));
  const popupSender = { url: 'chrome-extension://fixture/popup.html' };
  const siteSender = { tab: { id: 1 }, url: 'https://music.yandex.ru/' };

  assert.equal((await send({ type: 'status' }, popupSender)).enabled, false);
  assert.equal(requests.length, 0);
  assert.equal((await send({ type: 'toggle', enabled: true }, popupSender)).count, 36);

  let nextBlob = 0;
  const revoked = [];
  class TestURL extends URL {
    static createObjectURL(blob) {
      assert.ok(blob.type === 'audio/mpeg' || blob.type === 'audio/flac');
      return 'blob:pink-' + (++nextBlob);
    }
    static revokeObjectURL(u) { revoked.push(u); }
  }
  const timers = new Set();
  const pageCtx = vm.createContext({
    chrome: { ...chrome, runtime: { ...chrome.runtime, sendMessage: msg => send(msg, siteSender) } },
    URL: TestURL,
    Blob,
    Uint8Array,
    atob,
    console,
    location: { origin: 'https://music.yandex.ru' },
    setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); timers.add(t); return t; },
    clearTimeout: t => { clearTimeout(t); timers.delete(t); },
    setInterval: () => 0
  });

  try {
    vm.runInContext(`
      globalThis.window = globalThis;
      const handlers = [];
      globalThis.addEventListener = (t, fn) => { if (t === 'message') handlers.push(fn); };
      globalThis.postMessage = (data, origin) => { for (const fn of handlers) fn({ data, origin, source: window }); };
      class Resource {
        async getFileInfo({ trackId }) {
          return { responseTime: 12, fileInfo: { trackId, transport: 'encraw', codec: 'aac', urls: ['https://native.invalid/' + trackId] } };
        }
        async getFileInfoBatch({ trackIds }) {
          return { fileInfos: trackIds.map(trackId => ({ trackId, codec: 'aac', urls: ['https://native.invalid/' + trackId] })) };
        }
      }
      const req = () => ({ Resource });
      req.m = { 1: function () { return 'get-file-info'; } };
      const queue = [];
      queue.push = function (item) { item[2](req); return 1; };
      globalThis.webpackChunk_N_E = queue;
      globalThis.resource = new Resource();
    `, pageCtx);

    for (const file of ['bridge.js', 'core.js', 'player.js']) {
      vm.runInContext(read(file), pageCtx, { filename: file });
    }
    const status = () => vm.runInContext('window.__fkBrowserStatus()', pageCtx);
    await waitFor(() => status().hooked === 1 && status().enabled === true);

    const replaced = await vm.runInContext("resource.getFileInfo({ trackId: '42' })", pageCtx);
    assert.equal(replaced.fileInfo.transport, 'raw');
    assert.equal(replaced.fileInfo.codec, 'mp3');
    assert.ok(replaced.fileInfo.url.startsWith('blob:pink-'));

    const flacReplaced = await vm.runInContext("resource.getFileInfo({ trackId: '44' })", pageCtx);
    assert.equal(flacReplaced.fileInfo.transport, 'raw');
    assert.equal(flacReplaced.fileInfo.codec, 'flac');
    assert.ok(flacReplaced.fileInfo.url.startsWith('blob:pink-'));

    const batch = await vm.runInContext("resource.getFileInfoBatch({ trackIds: ['42', '99'] })", pageCtx);
    assert.equal(batch.fileInfos[0].transport, 'raw');
    assert.equal(batch.fileInfos[1].codec, 'aac');

    await send({ type: 'toggle', enabled: false }, popupSender);
    await waitFor(() => !status().enabled);
    assert.equal(revoked.length, 2);

    const normal = await vm.runInContext("resource.getFileInfo({ trackId: '42' })", pageCtx);
    assert.equal(normal.fileInfo.transport, 'encraw');
  } finally {
    for (const t of timers) clearTimeout(t);
  }
});

test('popup syncs catalogV2 updates, theme/cover switches, and opens site panel', async () => {
  const popupCode = read('popup.js');
  const elements = {};
  for (const id of ['playback', 'theme', 'theme-hint', 'cover', 'cover-hint', 'refresh', 'catalog-state', 'catalog-note', 'open-site']) {
    elements[id] = {
      id, checked: false, disabled: false, hidden: false, textContent: '', attributes: {},
      listeners: {},
      setAttribute(k, v) { this.attributes[k] = String(v); },
      addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    };
  }
  elements['theme-hint'].textContent = 'Оформление';
  elements['cover-hint'].textContent = 'Обложка';

  const store = { enabled: true, pinkTheme: true, pinkCover: true };
  const changed = [];
  const runtimeMsgs = [];
  const tabMsgs = [];
  let closed = false;

  const chrome = {
    storage: {
      local: {
        get: async keys => Array.isArray(keys) ? Object.fromEntries(keys.map(k => [k, store[k]])) : { [keys]: store[keys] },
        set: async patch => Object.assign(store, patch)
      },
      onChanged: { addListener: fn => changed.push(fn) }
    },
    runtime: {
      sendMessage: async msg => {
        runtimeMsgs.push(msg);
        return { ok: true, enabled: store.enabled, count: 2589, restored: 242, error: '' };
      }
    },
    tabs: {
      query: async () => [{ id: 7 }],
      sendMessage: async (tabId, msg) => { tabMsgs.push({ tabId, msg }); return { ok: true }; },
      create: async () => {}
    }
  };

  const ctx = vm.createContext({
    document: { getElementById: id => elements[id] },
    window: { addEventListener() {}, close: () => { closed = true; } },
    navigator: { onLine: true },
    Intl,
    chrome
  });
  vm.runInContext(popupCode, ctx, { filename: 'popup.js' });
  await wait(20);

  assert.match(elements['catalog-state'].textContent, /2\s*589.*242 восст/);
  assert.equal(elements['open-site'].disabled, false);

  // External catalogV2 change triggers status refresh.
  const before = runtimeMsgs.length;
  changed.forEach(fn => fn({ catalogV2: { newValue: {} } }, 'local'));
  await wait(10);
  assert.equal(runtimeMsgs.length, before + 1);

  // Toggling theme off disables cover switch.
  elements.theme.checked = false;
  await elements.theme.listeners.change[0]();
  assert.equal(store.pinkTheme, false);
  assert.equal(elements.cover.disabled, true);

  // Clicking open-site messages active tab.
  await elements['open-site'].listeners.click[0]();
  assert.equal(tabMsgs[0].tabId, 7);
  assert.equal(tabMsgs[0].msg.kind, 'open-restored');
  assert.equal(closed, true);
});
