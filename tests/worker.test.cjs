'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '../extension');
const extension = 'chrome-extension://test-extension/';
const library = { url: extension + 'library.html' };
const popup = { url: extension + 'popup.html' };
const site = { url: 'https://music.yandex.ru/artist/123', tab: { id: 2 } };
const archiveId = '600000001234567';
const prefix = 'https://raw.githubusercontent.com/';
const primary = prefix + 'fcensor-data/FkCensorData_01/refs/heads/main/tracks/';
const mirror = prefix + 'Hazzz895/FckCensorData/refs/heads/main/tracks/';

function runWorker(download, storage = {}) {
  let listener;
  const context = vm.createContext({
    crypto:require("node:crypto").webcrypto, URL, AbortController, TextDecoder, Uint8Array, setTimeout, clearTimeout, btoa,
    fetch: download, chrome: {
      storage: { local: { get: async key => ({ [key]: storage[key] }), set: async patch => Object.assign(storage, patch) } },
      runtime: { getURL: name => extension + name, onMessage: { addListener: fn => { listener = fn; } } }
    },
    importScripts: (...names) => names.forEach(load)
  });
  function load(name) {
    vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8'), context, { filename: name });
  }
  load('worker.js');
  return (message, sender = library) => new Promise(resolve => listener(message, sender, resolve));
}

function response(url, value) {
  const result = new Response(value);
  Object.defineProperty(result, 'url', { value: url });
  return result;
}

function fixtures() {
  const calls = [];
  const audio = new Uint8Array(180);
  audio.set([73, 68, 51]);
  const ids = Array.from({ length: 60 }, (_, i) => String(i + 100));
  const names = Object.fromEntries(ids.slice(0, -1).map(id => [id, { title: 'Трек ' + id, artists: ['Исполнитель'] }]));
  names[archiveId] = { title: 'Альбомный трек', artists: [{ name: 'Ёж' }] };
  const manifest = { sources: [{ tracksStorages: [
    { urlTemplate: primary.slice(8) + '%%', trackIds: [...ids, archiveId].map(id => ({ id, durationMs: 2000 })) }
  ], tracks: names }] };
  async function fetch(url) {
    calls.push(url);
    if (url.endsWith('list.json')) return response(url, JSON.stringify({ tracks: { 100: mirror + '100' } }));
    if (url.endsWith('list_v2.json') && url.includes('/fcensor-data/')) return response(url, JSON.stringify(manifest));
    if (url.endsWith('list_v2.json')) return response(url, JSON.stringify({ sources: [{ tracksStorages: [
      { urlTemplate: mirror + '%%', trackIds: ['100'] }
    ] }] }));
    if (url.endsWith('README.md')) return response(url, '| [Редактированное название](https://music.yandex.ru/track/100) |');
    if (url === primary + '100') throw Error('missing');
    if (url === mirror + '100' || url === primary + archiveId) return response(url, audio);
    throw Error('unexpected URL ' + url);
  }
  return { calls, fetch };
}

test('library pages all IDs, searches titles and artist names, and plays archived records', async () => {
  const fixture = fixtures();
  const send = runWorker(fixture.fetch);
  const initial = await send({ type: 'status' }, popup);
  assert.equal(initial.enabled, false);
  assert.equal(fixture.calls.length, 0);
  const status = await send({ type: 'toggle', enabled: true });
  assert.equal(status.error, '');
  assert.equal(status.restored, 1);
  assert.equal(status.count, 61 + 33);
  const browse = (query, offset = 0, scope = 'all') => send({ type: 'browse', query, offset, scope });
  const first = await browse('');
  const second = await browse('', 40);
  const last = await browse('', 80);
  const rows = [...first.results, ...second.results, ...last.results];
  assert.equal(first.results.length, 40);
  assert.equal(second.results.length, 40);
  assert.equal(rows.length, first.total);
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  assert.ok(rows.every((r, i) => !i || !r.title || rows[i - 1].title));
  assert.equal((await browse('еж')).results[0].id, archiveId);
  assert.equal((await browse('', 0, 'restored')).total, 1);
  assert.equal((await browse('159')).results[0].id, '159');
  assert.equal((await send({ type: 'search', query: '' }, site)).total, 1);
  const stream = await send({ type: 'audio', id: archiveId });
  assert.equal(stream.mime, 'audio/mpeg');
  assert.equal(Buffer.from(stream.base64, 'base64').length, 180);
  assert.equal((await send({ type: 'audio', id: '100' }, site)).ok, true);
  assert.deepEqual(fixture.calls.slice(-2), [primary + '100', mirror + '100']);
  assert.equal((await send({ type: 'browse', query: '', scope: 'all', offset: 0 }, site)).ok, false);
  assert.equal((await send({ type: 'audio', id: archiveId }, popup)).ok, false);
  assert.equal((await send({ type: 'audio', id: archiveId }, { url: extension + 'library.html.other' })).ok, false);
  assert.equal((await send({ type: 'toggle', enabled: false }, site)).ok, false);
  await send({ type: 'toggle', enabled: false }, popup);
  assert.equal((await send({ type: 'catalog' }, site)).ids.length, 0);
  assert.equal((await send({ type: 'audio', id: archiveId })).ok, false);
});

test('worker restart preserves records and failed refresh retains availability', async () => {
  const storage = {};
  const first = runWorker(fixtures().fetch, storage);
  const online = await first({ type: 'toggle', enabled: true }, popup);
  let attempts = 0;
  const second = runWorker(async () => { attempts++; throw Error('offline'); }, storage);
  const fromDisk = await second({ type: 'status' }, popup);
  assert.equal(attempts, 0);
  assert.equal(fromDisk.count, online.count);
  const offline = await second({ type: 'refresh' });
  assert.equal(attempts, 5);
  assert.equal(offline.count, online.count);
  assert.equal(offline.updated, online.updated);
  assert.ok(offline.error);
  const found = await second({ type: 'browse', scope: 'restored', offset: 0, query: 'Альбомный' });
  assert.equal(found.results[0].id, archiveId);
  assert.equal(attempts, 5);
});

test('core and worker accept FLAC, MP4/M4A, Ogg, WAV, AAC, WebM and reject invalid text payloads', async () => {
  const core = require('../extension/core.js');
  assert.equal(core.audioType(Uint8Array.from([102, 76, 97, 67])), 'audio/flac');
  assert.equal(core.audioType(Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109])), 'audio/mp4');
  assert.equal(core.audioType(Uint8Array.from([79, 103, 103, 83])), 'audio/ogg');
  assert.equal(core.audioType(Uint8Array.from([82, 73, 70, 70, 0, 0, 0, 0, 87, 65, 86, 69])), 'audio/wav');
  assert.equal(core.audioType(Uint8Array.from([255, 241, 80, 128])), 'audio/aac');
  assert.equal(core.audioType(Uint8Array.from([26, 69, 223, 163])), 'audio/webm');
  assert.equal(core.audioType(new TextEncoder().encode('<html>404</html>')), '');

  const flacBytes = new Uint8Array(256);
  flacBytes.set([102, 76, 97, 67]);
  const mp4Bytes = new Uint8Array(256);
  mp4Bytes.set([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]);

  const send = runWorker(async url => {
    if (url.endsWith('list_v2.json') && url.includes('/fcensor-data/')) {
      return response(url, JSON.stringify({
        sources: [{
          tracksStorages: [{
            urlTemplate: primary.slice(8) + '%%',
            trackIds: [{ id: '600000001000179' }, { id: '600000001000229' }]
          }],
          tracks: {
            '600000001000179': { title: 'Гнида', artists: [{ name: 'Scally Milano' }] },
            '600000001000229': { title: 'Отравлен тобой', artists: [{ name: 'Артист' }] }
          }
        }]
      }));
    }
    if (url === primary + '600000001000179') return response(url, flacBytes);
    if (url === primary + '600000001000229') return response(url, mp4Bytes);
    throw Error('unavailable');
  });

  await send({ type: 'toggle', enabled: true }, popup);
  const flacRes = await send({ type: 'audio', id: '600000001000179' }, site);
  assert.equal(flacRes.ok, true);
  assert.equal(flacRes.mime, 'audio/flac');

  const mp4Res = await send({ type: 'audio', id: '600000001000229' }, site);
  assert.equal(mp4Res.ok, true);
  assert.equal(mp4Res.mime, 'audio/mp4');
});

test('site and library serialize collection changes, retain order and restore after restart', async () => {
  const store = {};
  const fixture = fixtures();
  const send = runWorker(fixture.fetch, store);
  await send({type:'toggle', enabled:true});
  await Promise.all([
    send({type:'favorite', id:archiveId}, site),
    send({type:'favorite', id:'100'}),
    send({type:'played', id:'100'}),
    send({type:'played', id:archiveId}, site),
    send({type:'played', id:'100'})
  ]);
  assert.equal(Object.values(store.collection.days).reduce((a,b) => a+b, 0), 3);
  const reopened = runWorker(fixture.fetch, store);
  const browse = scope => reopened({type:'browse', query:'', scope, offset:0});
  assert.deepEqual(Array.from((await browse('history')).results, item => item.id), ['100',archiveId]);
  assert.equal((await browse('favorites')).total,2);
  assert.equal((await reopened({type:'favorite',id:'100'})).favorite,false);
  assert.equal((await browse('favorites')).total,1);
  assert.equal((await reopened({type:'played',id:'999999999'})).ok,false);
});

test('stream sources follow catalog priority and are unavailable when disabled', async () => {
  const send = runWorker(fixtures().fetch);
  const request = {type:'sources', id:'100'};
  assert.equal((await send(request, site)).ok, false);
  await send({type:'toggle',enabled:true});
  assert.deepEqual(Array.from((await send(request,site)).urls), [primary+'100', mirror+'100']);
  assert.equal((await send(request,popup)).ok,false);
  assert.equal((await send({...request,id:'https://example.net'})).ok,false);
  assert.equal((await send({...request,id:'99999'})).urls.length,0);
});

test('playlist creation includes selected track and survives service worker restart', async () => {
  const store = {};
  const fixture = fixtures();
  const send = runWorker(fixture.fetch, store);
  await send({type:'toggle',enabled:true});
  const create = {type:'list', action:'create', name:'Mix', id:archiveId};
  assert.equal((await send(create,site)).ok,false);
  const {key} = await send(create);
  assert.match(key,/^list-/);
  const restored = runWorker(fixture.fetch,store);
  const read = () => restored({type:'browse',query:'',scope:key,offset:0});
  assert.equal((await read()).results[0].id,archiveId);
  await restored({type:'list',action:'toggle',key,id:'100'});
  assert.equal((await read()).total,2);
  await restored({type:'list',action:'toggle',key,id:archiveId});
  assert.equal((await read()).results[0].id,'100');
  await restored({type:'list',action:'delete',key});
  assert.equal((await read()).total,0);
});

test('second full-file playback reuses bytes until manual refresh', async () => {
  const fixture = fixtures();
  const send = runWorker(fixture.fetch);
  await send({type:'toggle',enabled:true});
  const request = {type:'audio',id:archiveId};
  await send(request);
  await send(request);
  const calls = () => fixture.calls.filter(url => url === primary + archiveId).length;
  assert.equal(calls(),1);
  await send({type:'refresh'});
  await send(request);
  assert.equal(calls(),2);
});
