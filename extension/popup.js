'use strict';

const playback = document.getElementById('playback');
const theme = document.getElementById('theme');
const themeHint = document.getElementById('theme-hint');
const cover = document.getElementById('cover');
const coverHint = document.getElementById('cover-hint');
const refresh = document.getElementById('refresh');
const catalogState = document.getElementById('catalog-state');
const catalogNote = document.getElementById('catalog-note');
const openSite = document.getElementById('open-site');
const countFormat = new Intl.NumberFormat('ru-RU');
const plurals = new Intl.PluralRules('ru-RU');
const trackWords = { one: 'трек', few: 'трека', many: 'треков', other: 'трека' };
const normalThemeHint = themeHint.textContent;
const normalCoverHint = coverHint.textContent;

let catalogBusy = false;
let openingSite = false;
let canRetryStatus = false;
let savedEnabled = false;
let savedTheme = true;
let savedCover = true;
let themeRevision = 0;
let coverRevision = 0;

function showNote(message) {
  catalogNote.textContent = message;
  catalogNote.hidden = !message;
}

function updateSiteButton() {
  openSite.disabled = catalogBusy || openingSite || !savedEnabled;
}

function syncCoverToggleState() {
  cover.checked = savedCover;
  cover.disabled = !savedTheme;
}

function showSummary(summary) {
  savedEnabled = summary.enabled === true;
  if (!savedEnabled) {
    catalogState.textContent = 'Включите версии без цензуры';
    showNote('');
    updateSiteButton();
    return;
  }
  const count = Number.isSafeInteger(summary.count) ? Math.max(summary.count, 0) : 0;
  const restored = Number.isSafeInteger(summary.restored) ? Math.max(summary.restored, 0) : 0;
  if (count) {
    const base = countFormat.format(count) + ' ' + trackWords[plurals.select(count)];
    catalogState.textContent = restored ? `${base} · ${countFormat.format(restored)} восстановлено` : base;
  } else {
    catalogState.textContent = 'В каталоге пока пусто';
  }
  if (!navigator.onLine) {
    showNote('Сейчас нет сети. Для загрузки записей нужен интернет.');
  } else if (summary.error) {
    showNote(count ? summary.error : 'Источники недоступны. Попробуйте обновить каталог.');
  } else {
    showNote('');
  }
  updateSiteButton();
}

async function loadCatalog(message) {
  if (catalogBusy) return;
  catalogBusy = true;
  playback.disabled = true;
  refresh.disabled = true;
  updateSiteButton();
  refresh.setAttribute('aria-busy', 'true');
  showNote('');
  catalogState.textContent = message.type === 'toggle' && !message.enabled ? 'Выключаем…' : 'Проверяем каталог…';
  try {
    const summary = await chrome.runtime.sendMessage(message);
    if (!summary?.ok || typeof summary.enabled !== 'boolean') throw new Error();
    canRetryStatus = false;
    showSummary(summary);
  } catch {
    canRetryStatus = true;
    try {
      const settings = await chrome.storage.local.get('enabled');
      savedEnabled = settings.enabled === true;
    } catch { /* Use the last known setting while storage is unavailable. */ }
    catalogState.textContent = 'Каталог недоступен';
    showNote('Нажмите кнопку обновления, чтобы повторить.');
  } finally {
    catalogBusy = false;
    playback.checked = savedEnabled;
    playback.disabled = false;
    refresh.setAttribute('aria-busy', 'false');
    refresh.disabled = !savedEnabled && !canRetryStatus;
    updateSiteButton();
  }
}

async function loadTheme() {
  const tRev = themeRevision;
  const cRev = coverRevision;
  try {
    const settings = await chrome.storage.local.get(['enabled', 'pinkTheme', 'pinkCover']);
    if (tRev === themeRevision) savedTheme = settings.pinkTheme !== false;
    if (cRev === coverRevision) savedCover = settings.pinkCover !== false;
    if (catalogBusy) playback.checked = settings.enabled === true;
  } catch {
    themeHint.textContent = 'Не удалось прочитать настройку';
  } finally {
    theme.checked = savedTheme;
    theme.disabled = false;
    syncCoverToggleState();
  }
}

theme.addEventListener('change', async () => {
  const desired = theme.checked;
  const revision = themeRevision;
  theme.disabled = true;
  cover.disabled = true;
  try {
    await chrome.storage.local.set({ pinkTheme: desired });
    if (themeRevision === revision) savedTheme = desired;
    themeHint.textContent = normalThemeHint;
  } catch {
    themeHint.textContent = 'Не удалось сохранить настройку';
  } finally {
    theme.checked = savedTheme;
    theme.disabled = false;
    syncCoverToggleState();
  }
});

cover.addEventListener('change', async () => {
  const desired = cover.checked;
  const revision = coverRevision;
  cover.disabled = true;
  try {
    await chrome.storage.local.set({ pinkCover: desired });
    if (coverRevision === revision) savedCover = desired;
    coverHint.textContent = normalCoverHint;
  } catch {
    coverHint.textContent = 'Не удалось сохранить настройку';
  } finally {
    syncCoverToggleState();
  }
});

openSite.addEventListener('click', async () => {
  if (openingSite || catalogBusy || !savedEnabled) return;
  openingSite = true;
  updateSiteButton();
  try {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id !== undefined) {
        const res = await chrome.tabs.sendMessage(tab.id, { kind: 'open-restored' });
        if (res?.ok) {
          window.close();
          return;
        }
      }
    } catch { /* Active tab is not Yandex Music; open it cleanly below. */ }
    await chrome.tabs.create({ url: 'https://music.yandex.ru/' });
    window.close();
  } catch {
    showNote('Не удалось открыть Яндекс Музыку.');
  } finally {
    openingSite = false;
    updateSiteButton();
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.pinkTheme) {
    themeRevision++;
    savedTheme = changes.pinkTheme.newValue !== false;
    theme.checked = savedTheme;
    themeHint.textContent = normalThemeHint;
    syncCoverToggleState();
  }
  if (changes.pinkCover) {
    coverRevision++;
    savedCover = changes.pinkCover.newValue !== false;
    coverHint.textContent = normalCoverHint;
    syncCoverToggleState();
  }
  if ((changes.enabled || changes.catalogV2 || changes.catalog) && !catalogBusy) {
    void loadCatalog({ type: 'status' });
  }
});

playback.addEventListener('change', () => loadCatalog({ type: 'toggle', enabled: playback.checked }));
refresh.addEventListener('click', () => loadCatalog({ type: savedEnabled ? 'refresh' : 'status' }));
window.addEventListener('online', () => { if (savedEnabled) void loadCatalog({ type: 'refresh' }); });
window.addEventListener('offline', () => { if (savedEnabled) showNote('Сейчас нет сети. Для загрузки записей нужен интернет.'); });

void loadCatalog({ type: 'status' });
void loadTheme();
