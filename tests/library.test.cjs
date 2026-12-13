'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../extension/library.js'), 'utf8');

class Target {
  constructor() { this.listeners = {}; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  fire(type, event = {}) {
    for (const fn of this.listeners[type] ?? []) {
      fn({ target: this, preventDefault() {}, ...event });
    }
  }
}

class Elem extends Target {
  constructor(tag = 'div', id = '') {
    super();
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.className = '';
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.textContent = '';
    this.title = '';
    this.style = { values: {}, setProperty: (k, v) => { this.style.values[k] = String(v); } };
  }
  append(...nodes) {
    for (const n of nodes) {
      if (typeof n === 'string') {
        this.textContent += n;
        continue;
      }
      if (n.tagName === 'FRAGMENT') this.children.push(...n.children);
      else this.children.push(n);
    }
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }
  setAttribute(name, val) { this.attributes[name] = String(val); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  removeAttribute(name) { delete this.attributes[name]; if (name === 'src') this.src = ''; }
  querySelector(selector) {
    const cls = selector.startsWith('.') ? selector.slice(1) : null;
    for (const child of this.children) {
      if (cls && child.className.split(/\s+/).includes(cls)) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
  querySelectorAll(selector) {
    const res = [];
    const cls = selector.startsWith('.') ? selector.slice(1) : null;
    for (const child of this.children) {
      if (cls && child.className.split(/\s+/).includes(cls)) res.push(child);
      res.push(...child.querySelectorAll(selector));
    }
    return res;
  }
}

class AudioElem extends Elem {
  constructor() {
    super('audio', 'audio');
    this.paused = true;
    this.ended = false;
    this.src = '';
    this.currentTime = 0;
  }
  pause() { this.paused = true; this.fire('pause'); }
  load() {}
  async play() { this.paused = false; this.ended = false; this.fire('playing'); }
}

const wait = ms => new Promise(r => setTimeout(r, ms));

function setupLibrary(handler, url = 'chrome-extension://test/library.html') {
  const byId = {};
  const ids = [
    ['query', 'input'], ['refresh', 'button'], ['count', 'p'], ['notice', 'p'],
    ['empty', 'div'], ['empty-text', 'p'], ['enable', 'button'], ['tracks', 'ul'],
    ['more', 'button'], ['transport', 'section'], ['playing-title', 'strong'],
    ['playing-artist', 'span'], ['play-state', 'span'], ['stop', 'button'], ['previous', 'button'], ['next', 'button']
  ];
  for (const [id, tag] of ids) byId[id] = new Elem(tag, id);
  byId.audio = new AudioElem();

  const searchForm = new Elem('form');
  searchForm.className = 'search';
  const filterAll = new Elem('button');
  filterAll.className = 'filter';
  filterAll.dataset.scope = 'all';
  const filterRestored = new Elem('button');
  filterRestored.className = 'filter';
  filterRestored.dataset.scope = 'restored';

  const doc = {
    getElementById: id => byId[id] || null,
    querySelector: sel => sel === '.search' ? searchForm : null,
    querySelectorAll: sel => sel.includes('.filter') ? [filterAll, filterRestored] : [],
    createElement: tag => new Elem(tag),
    createDocumentFragment: () => new Elem('fragment')
  };

  const win = new Target();
  const calls = [];
  const revoked = [];
  const storageListeners = [];
  let blobSeq = 0;
  class URLMock extends URL {
    static createObjectURL(blob) {
      assert.equal(blob.type, 'audio/mpeg');
      return 'blob:lib-' + (++blobSeq);
    }
    static revokeObjectURL(val) { revoked.push(val); }
  }

  const chrome = {
    runtime: { sendMessage: async msg => { calls.push(msg); return handler(msg); } },
    storage: { onChanged: { addListener: fn => storageListeners.push(fn) } }
  };

  const ctx = vm.createContext({
    document: doc, window: win, location: new URL(url), URL: URLMock, URLSearchParams,
    Blob, Uint8Array, atob, Intl, chrome, setTimeout, clearTimeout
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/stream.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/save-track.js'), 'utf8'), ctx);
  vm.runInContext(script, ctx, { filename: 'library.js' });

  return {
    el: id => byId[id],
    searchForm, filterAll, filterRestored, calls, revoked, win,
    fireStorage: changes => storageListeners.forEach(fn => fn(changes, 'local'))
  };
}

test('library shows enable prompt when disabled, enables extension, searches, paginates, and plays audio', async () => {
  let enabled = false;
  const page1 = Array.from({ length: 40 }, (_, i) => ({
    id: String(100 + i),
    title: `Трек ${i + 1}`,
    artists: 'Исполнитель',
    synthetic: i === 0,
    durationMs: 125000
  }));
  const page2 = [{ id: '600000001000001', title: 'Отель Кооператор', artists: 'Валентин Стрыкало', synthetic: true, durationMs: 210000 }];

  const f = setupLibrary(async msg => {
    if (msg.type === 'toggle') {
      enabled = msg.enabled === true;
      return { ok: true, enabled };
    }
    if (msg.type === 'refresh') return { ok: true, enabled, count: 41, error: '' };
    if (msg.type === 'browse') {
      if (!enabled) return { ok: true, enabled: false, total: 0, results: [] };
      if (msg.scope === 'restored') return { ok: true, enabled: true, total: 1, results: [page2[0]], error: '' };
      if (msg.query === 'стрыв' || msg.query === 'отель') return { ok: true, enabled: true, total: 1, results: [page2[0]], error: '' };
      if (msg.offset === 40) return { ok: true, enabled: true, total: 41, results: page2, error: '' };
      return { ok: true, enabled: true, total: 41, results: page1, error: '' };
    }
    if (msg.type === 'audio') {
      return { ok: true, base64: 'SUQzBAAAAAAA', mime: 'audio/mpeg' };
    }
    return { ok: false };
  });

  await wait(10);
  assert.equal(f.el('empty').hidden, false);
  assert.equal(f.el('enable').hidden, false);
  assert.equal(f.el('tracks').children.length, 0);

  f.el('enable').fire('click');
  await wait(20);
  assert.equal(f.el('empty').hidden, true);
  assert.equal(f.el('tracks').children.length, 40);
  assert.equal(f.el('more').hidden, false);
  assert.match(f.el('count').textContent, /40 из 41/);

  f.el('more').fire('click');
  await wait(10);
  assert.equal(f.el('tracks').children.length, 41);
  assert.equal(f.el('more').hidden, true);
  assert.equal(f.el('count').textContent, '41 трек');

  const firstTrackBtn = f.el('tracks').querySelector('.track');
  firstTrackBtn.fire('click');
  await wait(10);
  assert.equal(f.el('transport').hidden, false);
  assert.equal(f.el('playing-title').textContent, 'Трек 1');
  assert.equal(f.el('audio').hidden, false);
  assert.equal(f.el('audio').paused, false);
  assert.equal(firstTrackBtn.getAttribute('aria-current'), 'true');

  // Second click pauses current track.
  firstTrackBtn.fire('click');
  await wait(10);
  assert.equal(f.el('audio').paused, true);

  // Stop cleans up Blob URL and hides transport.
  f.el('stop').fire('click');
  await wait(10);
  assert.equal(f.el('transport').hidden, true);
  assert.deepEqual(f.revoked, ['blob:lib-1']);

  // Switching to Restored filter reloads scoped tracks.
  f.filterRestored.fire('click');
  await wait(10);
  assert.equal(f.filterRestored.getAttribute('aria-pressed'), 'true');
  assert.equal(f.filterAll.getAttribute('aria-pressed'), 'false');
  assert.equal(f.el('tracks').children.length, 1);

  // Live search on submit.
  f.el('query').value = 'отель';
  f.searchForm.fire('submit');
  await wait(10);
  assert.equal(f.calls.at(-1).query, 'отель');

  // External disable via storage clears UI cleanly.
  enabled = false;
  f.fireStorage({ enabled: { newValue: false } });
  await wait(10);
  assert.equal(f.el('empty').hidden, false);
  assert.equal(f.el('tracks').children.length, 0);
});
