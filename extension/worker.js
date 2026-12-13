'use strict';

importScripts('core.js', 'supplemental.js');

const core = FKBrowserCore;
if (typeof indexedDB !== 'undefined') importScripts('vault.js');
async function localRecords() {
  if (typeof indexedDB === 'undefined') return [];
  return vault.list().catch(() => []);
}
const rawBase = 'https://raw.githubusercontent.com/';
const firstRepo = rawBase + 'Hazzz895/FckCensorData/refs/heads/main/';
const mainRepo = rawBase + 'fcensor-data/FkCensorData/refs/heads/main/';
const sources = [
  { key: 'legacy', url: firstRepo + 'list.json', parse: core.legacyCatalog },
  { key: 'legacyV2', url: firstRepo + 'list_v2.json', parse: core.v2Catalog },
  { key: 'main', url: mainRepo + 'list_v2.json', parse: core.v2Catalog },
  { key: 'legacyNames', url: firstRepo + 'README.md', parse: core.markdownNames, names: true },
  { key: 'mainNames', url: mainRepo + 'README.md', parse: core.markdownNames, names: true }
];
const extras = core.supplementalCatalog(FKSupplementalCatalog);
const musicPage = /^https:\/\/music\.yandex\.(?:ru|com|kz|by|uz)\//;
if (chrome.offscreen) importScripts('routing.js');
const maxAudioBytes = 80 * 1024 * 1024;
const maxCatalogBytes = 3 * 1024 * 1024;
const cacheKey = 'catalogV2';
const cacheVersion = 1;
const emptyMap = new Map();
const downloads = new Map();
const audioCache = new Map();
const byteBudget = 24 * 1024 * 1024;
function rememberFile(url,bytes) {
  if (bytes.length > byteBudget) return;
  audioCache.delete(url);
  audioCache.set(url,bytes);
  let size = 0;
  for (const [key,value] of [...audioCache].reverse()) {
    size += value.length;
    if (size > byteBudget) audioCache.delete(key);
  }
}
let snapshot;
let restoring;
let refreshing;

async function isEnabled() {
  const values = await chrome.storage.local.get('enabled');
  return values.enabled === true;
}

async function fetchBytes(url, limit, timeout, cache = 'default') {
  if (!core.allowedUrl(url)) throw Error('Некорректный адрес источника');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      signal: controller.signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache
    });
    if (!response.ok) throw Error('Источник вернул HTTP ' + response.status);
    if (response.url !== url || !response.body) throw Error('Файл недоступен');
    if (Number(response.headers.get('content-length')) > limit) throw Error('Файл слишком большой');
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > limit) {
          await reader.cancel();
          throw Error('Файл слишком большой');
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const result = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  } finally { clearTimeout(timer); }
}

async function readSource(source) {
  const bytes = await fetchBytes(source.url, maxCatalogBytes, 9000, 'no-cache');
  const text = new TextDecoder().decode(bytes);
  const items = source.parse(source.names ? text : JSON.parse(text));
  if (!items.size) throw Error('Источник вернул пустой каталог');
  return items;
}

function assemble(data, updated = 0, checkedAt = 0, failed = 0) {
  const legacy = core.mergeCatalog(data.legacy || emptyMap, data.legacyV2 || emptyMap);
  const names = new Map([...(data.legacyNames || emptyMap), ...(data.mainNames || emptyMap)]);
  const entries = core.mergeCatalog(legacy, data.main || emptyMap, names, extras);
  return { data, entries, updated, checkedAt, failed };
}

async function restore() {
  if (snapshot) return snapshot;
  if (!restoring) restoring = (async () => {
    const saved = (await chrome.storage.local.get(cacheKey))[cacheKey];
    if (saved?.version !== cacheVersion) return assemble({});
    const data = {};
    for (const { key } of sources) {
      if (Array.isArray(saved.data?.[key])) {
        data[key] = new Map(saved.data[key].filter(row => Array.isArray(row) && row.length === 2 &&
          typeof row[0] === 'string' && core.id(row[0]) === row[0] && row[1] && typeof row[1] === 'object'));
      }
    }
    return assemble(data, saved.updated || 0, saved.checkedAt || 0, saved.failed || 0);
  })().then(value => (snapshot = value)).finally(() => { restoring = null; });
  return restoring;
}

async function catalogue(force = false) {
  const previous = await restore();
  if (refreshing) return !force && previous.updated ? previous : refreshing;
  const ttl = previous.failed >= sources.length ? 60_000 : previous.failed ? 5 * 60_000 : 6 * 3_600_000;
  if (!force && previous.checkedAt && Date.now() - previous.checkedAt < ttl) return previous;
  refreshing = (async () => {
    const responses = await Promise.allSettled(sources.map(readSource));
    const data = { ...previous.data };
    let failed = 0;
    let manifestUpdated = false;
    responses.forEach((result, index) => {
      const source = sources[index];
      if (result.status === 'fulfilled') {
        data[source.key] = result.value;
        if (!source.names) manifestUpdated = true;
      } else failed++;
    });
    const checkedAt = Date.now();
    snapshot = assemble(data, manifestUpdated ? checkedAt : previous.updated, checkedAt, failed);
    const serialized = Object.fromEntries(Object.entries(data).map(([key, records]) => [key, [...records]]));
    try {
      const additions = previous.updated && !failed
        ? [...snapshot.entries.keys()].filter(id => !previous.entries.has(id))
        : [];
      await chrome.storage.local.set({
        ...(additions.length ? {recentIds:additions} : {}),
        [cacheKey]: { version: cacheVersion, data: serialized, updated: snapshot.updated, checkedAt, failed }
      });
    } catch { /* The in-memory catalogue still works when local storage is full. */ }
    return snapshot;
  })().finally(() => { refreshing = null; });
  return !force && previous.updated ? previous : refreshing;
}

function sourceStatus(state) {
  if (state.failed === sources.length) return 'Источники недоступны. Показаны сохранённые и встроенные записи.';
  return state.failed ? 'Часть источников недоступна. Показаны доступные записи.' : '';
}

async function summary(force, includeIds) {
  const state = await (await isEnabled() ? catalogue(force) : restore());
  const enabled = await isEnabled();
  const linked = (await localRecords()).filter(item => item.linked && !state.entries.has(item.id));
  const records = [...state.entries.values(), ...linked];
  const syntheticIds = records.filter(record => record.synthetic).map(record => record.id);
  const result = {
    ok: true, enabled, count: records.length, restored: syntheticIds.length,
    named: records.filter(record => record.title).length, updated: state.updated, error: sourceStatus(state)
  };
  if (includeIds) {
    result.ids = enabled ? records.map(item => item.id) : [];
    result.syntheticIds = enabled ? syntheticIds : [];
  }
  return result;
}

function base64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return btoa(binary);
}

function audioSources(id, state) {
  return new Set([state.entries.get(id)?.url, state.data.legacyV2?.get(id)?.url,
    state.data.legacy?.get(id)?.url, extras.get(id)?.url].filter(core.audioUrl));
}

async function download(id, state) {
  const candidates = audioSources(id, state);
  if (!candidates.size) return { ok: false, error: 'Для этого трека нет записи в каталоге' };
  const deadline = Date.now() + 25000;
  let lastError;
  for (const url of candidates) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const bytes = audioCache.get(url) || await fetchBytes(url, maxAudioBytes, candidates.size > 1 ? Math.min(remaining, 10000) : remaining);
      const mime = bytes.length >= 128 ? core.audioType(bytes) : '';
      if (!mime) throw Error('В источнике нет читаемой аудиозаписи');
      if (!await isEnabled()) return { ok: false, error: 'Воспроизведение выключено' };
      rememberFile(url, bytes);
      return {ok:true, bytes, mime};
    } catch (error) { lastError = error; }
  }
  const reason = lastError?.message || '';
  if (lastError?.name === 'AbortError') return {ok:false, error:'Истекло время ожидания. Попробуйте ещё раз.'};
  if (reason === 'Источник вернул HTTP 404') return {ok:false, error:'Файл отсутствует в источнике. Обновите каталог.'};
  if (/^(Источник вернул HTTP|В источнике нет|Файл слишком)/.test(reason)) return {ok:false, error:reason};
  return {ok:false, error:'Не удалось загрузить запись. Проверьте подключение к источникам.'};
}

async function audio(id, library) {
  if (!await isEnabled()) return { ok: false, error: 'Воспроизведение выключено' };
  if (typeof indexedDB !== 'undefined') {
    const record = await vault.get(id).catch(() => null);
    if (record && (record.linked || library)) {
      const bytes = new Uint8Array(await record.file.arrayBuffer());
      return {ok:true, mime:'audio/mpeg', bytes};
    }
  }
  const state = await catalogue();
  if (!await isEnabled()) return { ok: false, error: 'Воспроизведение выключено' };
  if (downloads.has(id)) return downloads.get(id);
  if (downloads.size >= 4) return { ok: false, error: 'Слишком много одновременных загрузок, попробуйте снова' };
  const pending = download(id, state).finally(() => downloads.delete(id));
  downloads.set(id, pending);
  return pending;
}

const collate = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });
function browseOrder(a, b) {
  return Number(Boolean(b.title)) - Number(Boolean(a.title)) || collate.compare(a.title, b.title) ||
    collate.compare(a.artists, b.artists) || collate.compare(a.id, b.id);
}

async function browse(query, scope, offset, includeUnnamed) {
  const empty = { ok: true, enabled: false, total: 0, results: [] };
  const playlist = includeUnnamed && typeof scope === 'string' && /^list-[0-9a-f-]{36}$/.test(scope);
  if (typeof query !== 'string' || query.length > 320 || !(playlist || ['all', 'restored', 'favorites', 'history', 'files', 'new'].includes(scope)) ||
      !Number.isSafeInteger(offset) || offset < 0) {
    return { ...empty, ok: false, error: 'Некорректные параметры поиска' };
  }
  if (!await isEnabled()) return empty;
  const state = scope === 'files' ? await restore() : await catalogue();
  if (!await isEnabled()) return empty;
  // A refresh replaces the entire snapshot, including its derived lists.
  state.all ??= [...state.entries.values()];
  if (scope === 'restored') state.restored ??= state.all.filter(record => record.synthetic);
  const personal = playlist || ['favorites','history','files','new'].includes(scope);
  const local = includeUnnamed ? await localRecords() : [];
  const files = new Map(local.map(item => [item.id,item]));
  const saved = includeUnnamed ? await chrome.storage.local.get('collection') : {};
  const collection = saved.collection || {};
  const favorites = new Set(collection.favorites || []);
  let records = state[scope];
  if (personal) {
    let ids = collection[scope] || [];
    if (scope === 'files') ids = [...files.keys()];
    if (scope === 'new') ids = (await chrome.storage.local.get('recentIds')).recentIds || [];
    if (playlist) ids = collection.lists?.find(item => item.key === scope)?.ids || [];
    records = ids.map(id => files.get(id) || state.entries.get(id)).filter(Boolean);
  }
  state.sorted ??= {};
  const matches = !query.trim() && includeUnnamed
    ? personal ? records : (state.sorted[scope] ??= records.slice().sort(browseOrder))
    : core.searchIndex(records, query);
  const results = matches.slice(offset, offset + 40).map(({ id, title, artists, synthetic, durationMs }) =>
    ({ id, title, artists, synthetic, durationMs, favorite: favorites.has(id), local:files.has(id) }));
  return { ok: true, enabled: true, total: matches.length, results, error: sourceStatus(state) };
}

// Serialize changes from multiple Music tabs and library windows.
let collectionWrites = Promise.resolve();
async function updateList(message) {
  const saved = await chrome.storage.local.get('collection');
  const data = saved.collection || { favorites: [], history: [], days: {} };
  data.lists ??= [];
  const list = data.lists.find(item => item.key === message.key);
  let key = message.key;
  if (message.action === 'create') {
    const name = String(message.name || '').trim().slice(0,60);
    if (!name || data.lists.some(item => item.name === name)) return {ok:false,error:'Выберите другое название'};
    key = 'list-' + crypto.randomUUID();
    const ids = typeof message.id === 'string' && core.id(message.id) === message.id ? [message.id] : [];
    data.lists.push({key,name,ids});
  } else if (list && message.action === 'delete') {
    data.lists = data.lists.filter(item => item !== list);
  } else if (list && message.action === 'toggle' && typeof message.id === 'string' && core.id(message.id) === message.id) {
    if (list.ids.includes(message.id)) list.ids = list.ids.filter(id => id !== message.id);
    else list.ids.push(message.id);
  } else return {ok:false};
  await chrome.storage.local.set({collection:data});
  return {ok:true,key};
}
async function updateCollection(type, id, library) {
  if (typeof id !== 'string' || !id || core.id(id) !== id || !await isEnabled()) return {ok:false};
  const state = await restore();
  if (!state.entries.has(id)) {
    const record = typeof indexedDB !== 'undefined' && await vault.get(id);
    if (!record || (!library && !record.linked)) return {ok:false};
  }
  const stored = await chrome.storage.local.get('collection');
  const data = stored.collection || { favorites: [], history: [], days: {} };
  if (type === 'favorite') {
    data.favorites = data.favorites.includes(id)
      ? data.favorites.filter(item => item !== id)
      : [id, ...data.favorites];
  } else {
    data.history = [id, ...data.history.filter(item => item !== id)].slice(0, 200);
    const day = new Date().toLocaleDateString('sv-SE');
    data.days[day] = (data.days[day] || 0) + 1;
    for (const old of Object.keys(data.days).sort().slice(0, -31)) delete data.days[old];
  }
  await chrome.storage.local.set({collection:data});
  return {ok:true, favorite:data.favorites.includes(id)};
}

async function route(message, sender) {
  const site = Boolean(sender?.tab && musicPage.test(sender.url));
  const page = sender?.url?.split(/[?#]/, 1)[0];
  const library = page === chrome.runtime.getURL('library.html');
  const ui = library || sender?.url === chrome.runtime.getURL('popup.html');
  const type = message?.type;
  if (sender?.url === chrome.runtime.getURL('popup.html')) {
    if (type === 'sound-status') return audioStatus();
    if (type === 'sound-connect' && Number.isInteger(message.tabId)) {
      return queueAudio(message.tabId,message.active === true).catch(error=>({ok:false,error:error.message}));
    }
  }
  if (type === 'route-ended' && sender?.url === chrome.runtime.getURL('processor.html')) {
    await queueAudio(message.tabId,false);
    return {ok:true};
  }
  if ((library && type === 'list') || ((library || site) && (type === 'favorite' || type === 'played'))) {
    const task = collectionWrites.then(() => type === 'list' ? updateList(message) : updateCollection(type, message.id, library));
    collectionWrites = task.catch(() => {});
    return task;
  }
  if (type === 'catalog' && site) return summary(false, true);
  if (type === 'status' && ui) return summary(false, false);
  if (type === 'refresh' && ui) {
    audioCache.clear();
    return summary(true, false);
  }
  if (type === 'toggle' && ui && typeof message.enabled === 'boolean') {
    if (!message.enabled) audioCache.clear();
    await chrome.storage.local.set({ enabled: message.enabled });
    return summary(false, false);
  }
  if (type === 'search' && site) return browse(message.query, 'all', 0, false);
  if (type === 'browse' && ui) return browse(message.query, message.scope, message.offset, true);
  if (type === 'sources' && (site || library) && typeof message.id === 'string' && core.id(message.id) === message.id && message.id) {
    if (!await isEnabled()) return {ok:false};
    if (typeof indexedDB !== 'undefined') {
      const record = await vault.get(message.id).catch(() => null);
      if (record && (record.linked || library)) return {ok:true,urls:[],local:true};
    }
    const saved = await restore();
    return {ok:true, urls:[...audioSources(message.id, saved)]};
  }
  if (type === 'audio' && (site || library) && typeof message.id === 'string' && core.id(message.id) === message.id && message.id) {
    const result = await audio(message.id, library);
    return result.ok ? {ok:true,base64:base64(result.bytes),mime:result.mime} : result;
  }
  return { ok: false, error: 'Недопустимый запрос' };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.target === 'processor') return false;
  route(message, sender).then(reply, () => reply({ ok: false, error: 'Каталог временно недоступен' }));
  return true;
});

// Send bounded chunks so a large file never exceeds Chrome's message size.
chrome.runtime.onConnect?.addListener(port => {
  if (port.name !== 'save-track') return;
  const page = port.sender?.url?.split(/[?#]/,1)[0];
  const library = page === chrome.runtime.getURL('library.html');
  if (!library && !(port.sender?.tab && musicPage.test(page))) return port.disconnect();
  let active = true;
  port.onDisconnect.addListener(() => { active = false; });
  async function start(id) {
    port.onMessage.removeListener(start);
    if (!id || typeof id !== 'string' || core.id(id) !== id) return port.disconnect();
    try {
      const result = await audio(id,library);
      if (!active) return;
      if (!result.ok) return port.postMessage({error:result.error});
      const {bytes,mime} = result;
      const chunk = 512 * 1024;
      for (let i=0; i<bytes.length; i+=chunk) {
        port.postMessage({data:base64(bytes.subarray(i,i+chunk)),size:bytes.length});
      }
      port.postMessage({mime,size:bytes.length});
    } catch {
      if (active) port.postMessage({error:'Не удалось получить файл. Повторите попытку.'});
    }
  }
  port.onMessage.addListener(start);
});
