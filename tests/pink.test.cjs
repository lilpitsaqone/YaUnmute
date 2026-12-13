'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const pinkJs = fs.readFileSync(path.join(__dirname, '../extension/pink.js'), 'utf8');
const pinkCss = fs.readFileSync(path.join(__dirname, '../extension/pink.css'), 'utf8');

class Target {
  constructor() { this.listeners = {}; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  fire(type) { for (const fn of this.listeners[type] ?? []) fn({ target: this }); }
}

class Elem extends Target {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attributes = {};
    this.children = [];
    this.parentNode = null;
    this.hidden = false;
    this.className = '';
    this.textContent = '';
    this.style = {
      values: {},
      setProperty: (k, v) => { this.style.values[k] = String(v); },
      removeProperty: k => { delete this.style.values[k]; },
      getPropertyValue: k => this.style.values[k] || ''
    };
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  hasAttribute(k) { return Object.hasOwn(this.attributes, k); }
  removeAttribute(k) { delete this.attributes[k]; }
  toggleAttribute(k, force) {
    const on = force === undefined ? !this.hasAttribute(k) : Boolean(force);
    if (on) this.setAttribute(k, '');
    else this.removeAttribute(k);
    return on;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n.parentNode) n.remove();
      this.children.push(n);
      n.parentNode = this;
    }
  }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this);
    this.parentNode = null;
  }
  get isConnected() { return !!this.parentNode || this.tagName === 'HTML'; }
  getClientRects() { return this.hidden ? [] : [{}]; }
  getBoundingClientRect() { return { width: 1200, height: 800, left: 0, top: 0, right: 1200, bottom: 800 }; }
  closest(sel) {
    for (let n = this; n; n = n.parentNode) {
      if (n.matches(sel)) return n;
    }
    return null;
  }
  matches(sel) {
    return sel.split(',').some(item => {
      item = item.trim();
      if (item === '[hidden]') return this.hidden;
      if (item === '[aria-hidden="true"]') return this.getAttribute('aria-hidden') === 'true';
      const cls = /\[class\*="([^"]+)"\]/.exec(item);
      if (cls) return this.className.includes(cls[1]);
      return item === this.tagName.toLowerCase();
    });
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    for (const c of this.children) {
      if (c.matches(sel)) out.push(c);
      out.push(...c.querySelectorAll(sel));
    }
    return out;
  }
}

const wait = () => new Promise(r => setImmediate(r));

function setupPink({ settings = { pinkTheme: true, pinkCover: true }, artworkSrc = '' } = {}) {
  const doc = new Target();
  doc.documentElement = new Elem('html');
  doc.body = new Elem('body');
  doc.documentElement.append(doc.body);
  doc.hidden = false;
  doc.createElement = tag => new Elem(tag);
  doc.getElementById = id => doc.body.children.find(c => c.id === id) || null;
  doc.querySelectorAll = sel => doc.body.querySelectorAll(sel);

  const win = new Target();
  const timers = new Map();
  let seq = 0;
  const storageListeners = [];
  const nav = {
    mediaSession: {
      metadata: artworkSrc ? { title: 'Трек', artwork: [{ src: artworkSrc, sizes: '200x200' }] } : null
    }
  };

  const chrome = {
    storage: {
      local: { get: async defaults => ({ ...defaults, ...settings }) },
      onChanged: { addListener: fn => storageListeners.push(fn) }
    }
  };

  const ctx = vm.createContext({
    document: doc,
    window: win,
    navigator: nav,
    location: new URL('https://music.yandex.ru/home'),
    URL,
    chrome,
    innerWidth: 1400,
    innerHeight: 900,
    MutationObserver: class { observe() {} disconnect() {} },
    getComputedStyle: (el, pseudo) => pseudo ? { content: 'none' } : {
      display: el.hidden ? 'none' : 'block',
      visibility: el.hidden ? 'hidden' : 'visible',
      opacity: '1',
      position: 'relative'
    },
    setInterval: fn => { const id = ++seq; timers.set(id, fn); return id; },
    clearInterval: id => timers.delete(id)
  });

  vm.runInContext(pinkJs, ctx, { filename: 'pink.js' });

  return {
    doc,
    root: doc.documentElement,
    timers,
    prop: name => doc.documentElement.style.getPropertyValue(name),
    change: patch => storageListeners.forEach(fn =>
      fn(Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, { newValue: v }])), 'local')
    ),
    tick: () => Array.from(timers.values()).forEach(fn => fn()),
    setArtwork: src => { nav.mediaSession.metadata = src ? { title: 'Трек', artwork: [{ src, sizes: '400x400' }] } : null; }
  };
}

test('pink theme activates by default, validates cover URLs, upgrades trusted thumbnails, and cleans up on disable', async () => {
  const f = setupPink({ artworkSrc: 'https://avatars.mds.yandex.net/get-music-content/123/abc/200x200' });
  await wait();
  assert.equal(f.root.hasAttribute('data-pink-noise-theme'), true);
  assert.equal(f.root.getAttribute('data-pink-noise-has-cover'), 'on');
  assert.equal(f.prop('--pn-cover'), 'url("https://avatars.mds.yandex.net/get-music-content/123/abc/200x200")');
  assert.ok(f.doc.getElementById('pn-atmosphere'));
  assert.equal(f.timers.size, 1);

  // Reject untrusted hosts.
  f.setArtwork('https://evil.example/get-music-content/1/2/400x400');
  f.tick();
  assert.equal(f.root.getAttribute('data-pink-noise-has-cover'), null);
  assert.equal(f.prop('--pn-cover'), '');

  // Disabling pinkCover keeps pink theme on while clearing cover vars.
  f.setArtwork('https://avatars.mds.yandex.net/get-music-content/123/abc/400x400');
  f.tick();
  assert.equal(f.root.getAttribute('data-pink-noise-has-cover'), 'on');
  f.change({ pinkCover: false });
  assert.equal(f.root.hasAttribute('data-pink-noise-theme'), true);
  assert.equal(f.root.getAttribute('data-pink-noise-has-cover'), null);

  // Disabling pinkTheme tears down atmosphere and polling completely.
  f.change({ pinkTheme: false });
  assert.equal(f.root.hasAttribute('data-pink-noise-theme'), false);
  assert.equal(f.doc.getElementById('pn-atmosphere'), null);
  assert.equal(f.timers.size, 0);
});

test('pink theme detects My Wave and fullscreen surfaces and suppresses wave shader layers safely', async () => {
  const f = setupPink({ artworkSrc: 'https://avatars.mds.yandex.net/get-music-content/1/cover/100x100' });
  const shell = new Elem('div');
  shell.className = 'DefaultLayout_rootNewVibe__abc';
  const wave = new Elem('div');
  wave.className = 'VibePage_root__xyz';
  const deco = new Elem('canvas');
  deco.className = 'VibePage_vibeAnimation__123';
  const btn = new Elem('button');
  btn.className = 'VibePlayerControls_play__1';
  wave.append(deco, btn);
  shell.append(wave);
  f.doc.body.append(shell);

  await wait();
  assert.equal(wave.getAttribute('data-pink-noise-wave'), 'on');
  assert.equal(shell.getAttribute('data-pink-noise-wave-shell'), 'on');
  assert.equal(deco.getAttribute('data-pink-noise-wave-decoration'), 'hidden');
  assert.equal(btn.getAttribute('data-pink-noise-wave-decoration'), null);
  assert.equal(f.doc.getElementById('pn-atmosphere'), null);
});

test('pink.css supports dark, light, forced-colors, reduced-motion, My Wave, and fullscreen surfaces', () => {
  assert.ok(pinkCss.includes('html[data-pink-noise-theme]'));
  assert.ok(pinkCss.includes('.ym-light-theme'));
  assert.ok(pinkCss.includes('[data-pink-noise-wave-shell="on"]'));
  assert.ok(pinkCss.includes('[data-pink-noise-fullscreen="on"]'));
  assert.ok(pinkCss.includes('@media (forced-colors: active)'));
  assert.ok(pinkCss.includes('@media (prefers-reduced-motion: reduce)'));
});
