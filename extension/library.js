'use strict';

(() => {
  const MAX_QUERY = 160;
  const MAX_BASE64 = 112 * 1024 * 1024;

  const queryInput = document.getElementById('query');
  const searchForm = document.querySelector('.search');
  const filterButtons = Array.from(document.querySelectorAll('.filter[data-scope]'));
  const refreshButton = document.getElementById('refresh');
  const countNode = document.getElementById('count');
  const noticeNode = document.getElementById('notice');
  const emptyBox = document.getElementById('empty');
  const emptyText = document.getElementById('empty-text');
  const enableButton = document.getElementById('enable');
  const tracksList = document.getElementById('tracks');
  const moreButton = document.getElementById('more');
  const transport = document.getElementById('transport');
  const playingTitle = document.getElementById('playing-title');
  const playingArtist = document.getElementById('playing-artist');
  const playState = document.getElementById('play-state');
  let audio = document.getElementById('audio');
  let spare;
  let prepared;
  let retiring;
  let fading = false;
  const stopButton = document.getElementById('stop');

  const countFormat = new Intl.NumberFormat('ru-RU');
  const plurals = new Intl.PluralRules('ru-RU');
  const trackWords = { one: 'трек', few: 'трека', many: 'треков', other: 'трека' };

  let currentScope = 'all';
  let currentQuery = '';
  let loadedOffset = 0;
  let totalMatches = 0;
  let enabled = false;
  let browseBusy = false;
  let browseSeq = 0;
  let playSeq = 0;
  let debounceTimer = null;
  let currentId = '';
  const previous = document.getElementById('previous');
  const next = document.getElementById('next');
  let visibleTracks = [];
  let queue = null;
  let advancing = false;
  let blobUrl = '';
  let loadingId = '';

  function cleanQuery(value) {
    return String(value ?? '').trim().slice(0, MAX_QUERY);
  }

  function formatDuration(ms) {
    const totalSec = Math.floor(Number(ms) / 1000);
    if (!Number.isFinite(totalSec) || totalSec <= 0 || totalSec >= 86400) return '';
    const hours = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hours > 0) {
      return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }

  function showNotice(message) {
    const text = typeof message === 'string' ? message.trim() : '';
    noticeNode.textContent = text;
    noticeNode.hidden = !text;
  }

  function showEmpty(show, message = '', allowEnable = false) {
    emptyBox.hidden = !show;
    emptyText.textContent = message;
    enableButton.hidden = !allowEnable;
  }

  function updateFilterButtons() {
    for (const btn of filterButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.scope === currentScope));
    }
  }

  function setDiscState(button, state) {
    if (!button) return;
    const disc = button.querySelector('.disc');
    if (!disc) return;
    if (state === 'loading') {
      disc.textContent = '…';
    } else if (state === 'playing') {
      disc.textContent = '❚❚';
    } else {
      disc.textContent = '▶';
    }
  }

  function syncActiveRow() {
    const buttons = tracksList.querySelectorAll('.track');
    const position = queue?.tracks.findIndex(track => track.id === currentId) ?? -1;
    previous.disabled = advancing || position <= 0;
    next.disabled = advancing || position < 0 || position + 1 >= queue.total;
    for (const btn of buttons) {
      const id = btn.dataset.trackId;
      const isCurrent = Boolean(currentId && id === currentId);
      btn.setAttribute('aria-current', isCurrent ? 'true' : 'false');
      if (isCurrent) {
        if (loadingId === id) setDiscState(btn, 'loading');
        else if (blobUrl && !audio.paused && !audio.ended) setDiscState(btn, 'playing');
        else setDiscState(btn, 'idle');
      } else {
        setDiscState(btn, 'idle');
      }
    }
  }

  function base64ToBlob(base64, mime) {
    if (typeof base64 !== 'string' || !base64.length || base64.length > MAX_BASE64) {
      throw new Error('Некорректный размер аудиозаписи');
    }
    if (typeof mime !== 'string' || !/^audio\/[a-z0-9.+-]{1,30}$/i.test(mime)) {
      throw new Error('Неподдерживаемый формат аудио');
    }
    const raw = atob(base64);
    const chunks = [];
    for (let i = 0; i < raw.length; i += 65536) {
      const size = Math.min(65536, raw.length - i);
      const chunk = new Uint8Array(size);
      for (let j = 0; j < size; j++) chunk[j] = raw.charCodeAt(i + j);
      chunks.push(chunk);
    }
    return new Blob(chunks, { type: mime });
  }

  function discardSpare() {
    clearTimeout(retiring);
    fading = false;
    prepared = null;
    if (!spare) return;
    spare.pause();
    const url = spare.src;
    spare.removeAttribute('src');
    spare.load();
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    yaSound.balance(spare,1);
    yaSound.balance(audio,1);
  }

  async function warmNext(record) {
    if (!spare) {
      spare = document.createElement('audio');
      spare.hidden = true;
      spare.controls = true;
      audio.after(spare);
      bindPlayer(spare);
      yaSound.attach(spare);
    }
    const job = {record, ready:false};
    prepared = job;
    const valid = () => prepared === job;
    const response = await prepareTrack(spare,record.id,send,valid,()=>{});
    if (!valid() || !response?.ok) return;
    if (!response.stream) spare.src = URL.createObjectURL(base64ToBlob(response.base64,response.mime));
    job.ready = true;
  }

  async function transition(seconds) {
    const job = prepared;
    if (!job?.ready || fading || spare.readyState < 2) return;
    fading = true;
    spare.volume = audio.volume;
    spare.muted = audio.muted;
    yaSound.balance(spare,0);
    try { await spare.play(); } catch {
      if (job === prepared) discardSpare();
      return;
    }
    if (job !== prepared) return;
    if (audio.paused && !audio.ended) { discardSpare(); return; }
    prepared = null;
    [audio,spare] = [spare,audio];
    spare.hidden = true;
    spare.removeAttribute('id');
    audio.id = 'audio';
    audio.hidden = false;
    playSeq++;
    currentId = job.record.id;
    blobUrl = audio.src;
    playingTitle.textContent = job.record.title || 'Трек ' + currentId;
    playingArtist.textContent = job.record.artists || 'ID ' + currentId;
    yaSound.balance(audio,1,seconds);
    yaSound.balance(spare,0,seconds);
    retiring = setTimeout(discardSpare, seconds*1000 + 40);
    started();
  }

  function tickQueue() {
    if (!queue || !currentId || audio.paused || fading || !Number.isFinite(audio.duration)) return;
    const left = (audio.duration - audio.currentTime) / audio.playbackRate;
    if (left > 12) return;
    const index = queue.tracks.findIndex(track => track.id === currentId);
    const record = index >= 0 && queue.tracks[index+1];
    if (!record) return;
    if (!prepared) void warmNext(record).catch(discardSpare);
    if (yaSound.fade && left > 0 && left <= yaSound.fade && audio.duration > yaSound.fade * 2) void transition(left);
  }

  function stopPlayback(clearTransport = true, statusMessage = '') {
    discardSpare();
    playSeq++;
    loadingId = '';
    currentId = '';
    try {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    } catch { /* Ignore cleanup errors in non-DOM test environments. */ }
    audio.hidden = true;
    if (blobUrl) {
      if (blobUrl.startsWith('blob:')) URL.revokeObjectURL(blobUrl);
      blobUrl = '';
    }
    if (clearTransport) {
      queue = null;
      transport.hidden = true;
      playingTitle.textContent = '';
      playingArtist.textContent = '';
      playState.textContent = '';
    } else if (statusMessage) {
      playState.textContent = statusMessage;
    }
    syncActiveRow();
  }

  async function send(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch {
      return { ok: false, error: 'Расширение временно недоступно. Обновите страницу.' };
    }
  }

  async function playRecord(record) {
    if (!enabled || !record?.id) return;

    if (currentId === record.id && blobUrl) {
      if (audio.paused || audio.ended) {
        if (audio.ended) {
          try { audio.currentTime = 0; } catch {}
        }
        try {
          await audio.play();
        } catch {
          playState.textContent = 'Нажмите ▶ на плеере внизу';
        }
      } else {
        audio.pause();
      }
      syncActiveRow();
      return;
    }

    if (currentId === record.id && loadingId === record.id) return;

    if (typeof yaSound !== 'undefined') yaSound.attach(audio);
    stopPlayback(false);
    const seq = playSeq;
    currentId = record.id;
    loadingId = record.id;
    transport.hidden = false;
    playingTitle.textContent = record.title || `Трек ${record.id}`;
    playingArtist.textContent = record.artists || `ID ${record.id}`;
    playState.textContent = 'Загружаем аудио…';
    syncActiveRow();

    const response = await prepareTrack(audio, record.id, send, () => seq === playSeq && enabled,
      message => { playState.textContent = message; });
    if (seq !== playSeq) return;
    loadingId = '';

    if (!response?.ok) {
      stopPlayback(false, response?.error || 'Не удалось загрузить запись');
      return;
    }

    try {
      blobUrl = response.stream || URL.createObjectURL(base64ToBlob(response.base64, response.mime || 'audio/mpeg'));
      if (!response.stream) audio.src = blobUrl;
      audio.hidden = false;
      playState.textContent = 'Воспроизведение…';
      syncActiveRow();
      try {
        await audio.play();
      } catch {
        if (seq === playSeq) playState.textContent = 'Готово — нажмите ▶ на плеере';
      }
    } catch (error) {
      if (seq === playSeq) {
        stopPlayback(false, error?.message || 'Не удалось декодировать аудио');
      }
    }
    syncActiveRow();
  }

  function createTrackItem(item) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'track';
    button.dataset.trackId = item.id;
    button.setAttribute('aria-current', 'false');

    const disc = document.createElement('span');
    disc.className = 'disc';
    disc.setAttribute('aria-hidden', 'true');
    disc.textContent = '▶';

    const label = document.createElement('span');
    label.className = 'track-label';
    const titleText = item.title || `Трек ${item.id}`;
    const strong = document.createElement('strong');
    strong.textContent = titleText;
    strong.title = titleText;

    const sub = document.createElement('small');
    const artistText = item.artists || 'Без названия исполнителя';
    sub.textContent = artistText;
    sub.title = `${artistText} · ID ${item.id}`;

    if (item.synthetic && currentScope === 'all') {
      const badge = document.createElement('span');
      badge.className = 'restored-pill';
      badge.textContent = 'Восстановлен';
      sub.append(' ', badge);
    }

    label.append(strong, sub);

    const dur = document.createElement('span');
    dur.className = 'duration';
    dur.textContent = formatDuration(item.durationMs) || `#${item.id}`;

    button.append(disc, label, dur);
    button.addEventListener('click', () => {
      if (currentId === item.id && prepared) discardSpare();
      queue = { tracks: visibleTracks, total: totalMatches, scope: currentScope, query: currentQuery };
      void playRecord(item);
    });
    const heart = document.createElement('button');
    heart.className = 'heart';
    heart.type = 'button';
    heart.dataset.id = item.id;
    heart.setAttribute('aria-label', 'В избранное · ' + titleText);
    heart.setAttribute('aria-pressed', String(!!item.favorite));
    heart.textContent = item.favorite ? '♥' : '♡';
    heart.addEventListener('click', async () => {
      heart.disabled = true;
      const result = await send({type:'favorite', id:item.id});
      heart.disabled = false;
      if (!result?.ok) showNotice('Не удалось изменить избранное');
    });
    li.append(button, heart, saveTrackButton(item, showNotice));
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'manage';
    add.title = 'Добавить в плейлист';
    add.setAttribute('aria-label',add.title);
    add.textContent = '＋';
    add.addEventListener('click', () => openPlaylist(item.id));
    li.append(add);
    if (currentScope === 'files') {
      const remove = document.createElement('button');
      remove.className = 'manage';
      remove.textContent = '×';
      remove.title = 'Удалить локальный файл';
      remove.onclick = async () => {
        if (!confirm('Удалить локальную копию «' + titleText + '»?')) return;
        await vault.remove(item.id);
        if (item.id === currentId) stopPlayback(true);
      };
      li.append(remove);
    }
    return li;
  }

  function updateCountLine() {
    if (!enabled) {
      countNode.textContent = 'Расширение выключено';
      return;
    }
    if (!totalMatches) {
      countNode.textContent = '0 треков';
      return;
    }
    const word = trackWords[plurals.select(totalMatches)];
    const totalText = `${countFormat.format(totalMatches)} ${word}`;
    countNode.textContent = loadedOffset < totalMatches
      ? `Показано ${countFormat.format(loadedOffset)} из ${totalText}`
      : totalText;
  }

  async function loadPage({ append = false, refresh = false } = {}) {
    const seq = ++browseSeq;
    const targetOffset = append ? loadedOffset : 0;
    const query = cleanQuery(queryInput.value);
    currentQuery = query;

    browseBusy = true;
    refreshButton.disabled = true;
    moreButton.disabled = true;
    if (!append) {
      countNode.textContent = refresh ? 'Обновляем каталог…' : 'Загружаем каталог…';
      showNotice('');
    }

    try {
      if (refresh) {
        const refreshed = await send({ type: 'refresh' });
        if (seq !== browseSeq) return;
        if (refreshed?.error) showNotice(refreshed.error);
      }

      const response = await send({
        type: 'browse',
        query,
        scope: currentScope,
        offset: targetOffset
      });
      if (seq !== browseSeq) return;

      if (!response?.ok) {
        enabled = false;
        tracksList.replaceChildren();
        moreButton.hidden = true;
        countNode.textContent = 'Каталог недоступен';
        showEmpty(true, response?.error || 'Не удалось загрузить каталог.', false);
        return;
      }

      enabled = response.enabled === true;
      if (!enabled) {
        loadedOffset = 0;
        totalMatches = 0;
        tracksList.replaceChildren();
        moreButton.hidden = true;
        stopPlayback(true);
        updateCountLine();
        showEmpty(
          true,
          'Версии без цензуры сейчас выключены. Включите расширение, чтобы слушать треки и искать восстановленные записи.',
          true
        );
        return;
      }

      const results = Array.isArray(response.results) ? response.results : [];
      totalMatches = Number.isSafeInteger(response.total) ? Math.max(0, response.total) : results.length;
      if (!append) tracksList.replaceChildren();

      if (!append) visibleTracks = [];
      visibleTracks.push(...results);
      const startIndex = append ? loadedOffset : 0;
      const fragment = document.createDocumentFragment();
      results.forEach(item => {
        if (item?.id) fragment.append(createTrackItem(item));
      });
      tracksList.append(fragment);

      loadedOffset = startIndex + results.length;
      moreButton.hidden = loadedOffset >= totalMatches || results.length === 0;
      updateCountLine();
      showNotice(response.error || '');

      if (totalMatches === 0 && currentScope === 'new' && !query) {
        showEmpty(true,'Здесь появятся новые записи после обновления каталога.');
      } else if (totalMatches === 0) {
        showEmpty(
          true,
          query ? 'По этому запросу ничего не найдено. Попробуйте другое название, исполнителя или ID.' : 'В выбранном разделе пока нет треков.',
          false
        );
      } else {
        showEmpty(false);
      }
      syncActiveRow();
    } finally {
      if (seq === browseSeq) {
        browseBusy = false;
        refreshButton.disabled = false;
        moreButton.disabled = false;
      }
    }
  }

  function scheduleSearch() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => { void loadPage({ append: false }); }, 95);
  }

  searchForm.addEventListener('submit', event => {
    event.preventDefault();
    clearTimeout(debounceTimer);
    void loadPage({ append: false });
  });

  queryInput.addEventListener('input', scheduleSearch);

  for (const btn of filterButtons) {
    btn.addEventListener('click', () => {
      const nextScope = btn.dataset.scope;
      if (nextScope === currentScope && !browseBusy) return;
      currentScope = nextScope;
      const lists = document.getElementById('lists');
      if (lists) {
        lists.value = '';
        document.getElementById('removeList').hidden = true;
      }
      updateFilterButtons();
      clearTimeout(debounceTimer);
      void loadPage({ append: false });
    });
  }

  refreshButton.addEventListener('click', () => {
    clearTimeout(debounceTimer);
    void loadPage({ append: false, refresh: true });
  });

  moreButton.addEventListener('click', () => {
    if (!browseBusy && enabled && loadedOffset < totalMatches) {
      void loadPage({ append: true });
    }
  });

  enableButton.addEventListener('click', async () => {
    enableButton.disabled = true;
    const response = await send({ type: 'toggle', enabled: true });
    enableButton.disabled = false;
    if (response?.ok && response.enabled) {
      void loadPage({ append: false });
    } else {
      showNotice(response?.error || 'Не удалось включить расширение');
    }
  });

  // Keep the playing list independent of subsequent searches.
  async function step(direction) {
    if (!queue || advancing || !currentId) return;
    const position = queue.tracks.findIndex(track => track.id === currentId);
    const target = position + direction;
    if (position < 0 || target < 0 || target >= queue.total) return;
    if (target >= queue.tracks.length) {
      const snapshot = queue;
      const seq = playSeq;
      advancing = true;
      syncActiveRow();
      const page = await send({
        type: 'browse', query: snapshot.query, scope: snapshot.scope, offset: target
      });
      advancing = false;
      syncActiveRow();
      if (snapshot !== queue || seq !== playSeq) return;
      if (!page?.ok || !page.results?.length) {
        playState.textContent = page?.error || 'Не удалось загрузить продолжение списка';
        return;
      }
      queue.tracks = queue.tracks.slice(0, target).concat(page.results);
      queue.total = page.total;
    }
    if (direction === 1 && prepared?.record.id === queue.tracks[target].id &&
        prepared.ready && spare.readyState >= 2 && audio.ended) {
      await transition(0);
    } else await playRecord(queue.tracks[target]);
  }

  previous.addEventListener('click', () => void step(-1));
  next.addEventListener('click', () => void step(1));
  stopButton.addEventListener('click', () => stopPlayback(true));

  let counted = -1;
  function started() {
    if (currentId && counted !== playSeq) {
      counted = playSeq;
      void send({type:'played', id:currentId});
    }
    if (currentId) playState.textContent = 'Воспроизведение';
    syncActiveRow();
  }
  function bindPlayer(deck) {
    function listen(event, action) {
      deck.addEventListener(event, () => {
        if (deck === audio) action();
      });
    }
    listen('playing', started);
    listen('timeupdate', tickQueue);
    listen('seeking', () => { if (fading) discardSpare(); });
    listen('pause', () => {
      if (fading && !audio.ended) discardSpare();
      if (currentId && !audio.ended) playState.textContent = 'Пауза';
      syncActiveRow();
    });
    listen('ended', () => {
      if (!currentId || !audio.ended) return;
      playState.textContent = 'Воспроизведение завершено';
      void step(1);
      syncActiveRow();
    });
    listen('error', () => {
      if (currentId && blobUrl) stopPlayback(false, 'Браузер не смог воспроизвести этот файл');
    });
  }
  bindPlayer(audio);

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.collection) {
      const data = changes.collection.newValue || {};
      const saved = new Set(data.favorites);
      for (const heart of tracksList.querySelectorAll('.heart')) {
        const liked = saved.has(heart.dataset.id);
        heart.textContent = liked ? '♥' : '♡';
        heart.setAttribute('aria-pressed', String(liked));
      }
      const previousList = changes.collection.oldValue?.[currentScope];
      if (['history','favorites'].includes(currentScope) &&
          JSON.stringify(previousList) !== JSON.stringify(data[currentScope])) void loadPage({});
    }
    if (changes.vaultRevision || changes.enabled || changes.catalogV2 || changes.catalog ||
        (currentScope.startsWith('list-') && changes.collection &&
         JSON.stringify(changes.collection.oldValue?.lists) !== JSON.stringify(changes.collection.newValue?.lists))) {
      void loadPage({ append: false });
    }
  });

  window.addEventListener('playlist', event => {
    currentScope = event.detail || 'all';
    queryInput.value = '';
    updateFilterButtons();
    void loadPage({});
  });
  window.addEventListener('pagehide', () => stopPlayback(true));

  // Optional initial state from URL params (?q=...&scope=restored).
  try {
    const params = new URLSearchParams(location.search);
    const initialQuery = cleanQuery(params.get('q'));
    if (initialQuery) queryInput.value = initialQuery;
    document.addEventListener('keydown', event => {
      if (event.key === '/' && !event.ctrlKey && !event.altKey && !event.metaKey && event.target !== queryInput) {
        event.preventDefault();
        queryInput.select();
      }
    });
    if (filterButtons.some(btn => btn.dataset.scope === params.get('scope'))) currentScope = params.get('scope');
  } catch { /* Ignore invalid URLs. */ }

  updateFilterButtons();
  void loadPage({ append: false });
})();
