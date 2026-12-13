(() => {
  'use strict';

  const THEME_ATTR = 'data-pink-noise-theme';
  const COVER_ATTR = 'data-pink-noise-has-cover';
  const FULLSCREEN_ATTR = 'data-pink-noise-fullscreen';
  const WAVE_ATTR = 'data-pink-noise-wave';
  const WAVE_SHELL_ATTR = 'data-pink-noise-wave-shell';
  const WAVE_DECO_ATTR = 'data-pink-noise-wave-decoration';
  const ART_BLUR_ATTR = 'data-pink-noise-art-blur';
  const ART_BLUR_POS_ATTR = 'data-pink-noise-art-blur-position';
  const HOST_ID = 'pn-atmosphere';
  const VARS = ['--pn-cover', '--pn-cover-fallback'];
  const SETTINGS = ['pinkTheme', 'pinkCover'];

  const CDN = new Set([
    'avatars.yandex.net',
    'avatars.mds.yandex.net',
    'avatars.mdst.yandex.net',
    'avatars.mds.yandex.com',
    'avatars.mdst.yandex.com',
    'avatars.yandex.ru',
    'avatars.mds.yandex.ru',
    'avatars.mdst.yandex.ru',
    'avatars.yandex.com',
    'music-avatars.music.yandex.net'
  ]);

  const PLAYER = '[class*="PlayerBar"], [class*="playerBar"], [class*="PlayerControls"], [class*="player-controls"], [data-testid="player" i], [data-testid="player-bar" i], [data-testid="player-controls" i], [data-test-id="player-bar" i], [data-test-id="PLAYERBAR_DESKTOP"]';
  const VIBE = '[class*="VibePage_root__"]';
  const VIBE_COVER = '[class*="VibePage_albumCover"]:not([class*="VibePage_albumCover_hidden"])';
  const VIBE_BAR = '[class*="VibePlayerBar_root"], [data-test-id="VIBE_PLAYERBAR"], [data-testid="VIBE_PLAYERBAR"]';
  const VIBE_TEST_COVER = '[data-test-id="VIBE_ALBUM_COVER"], [data-testid="VIBE_ALBUM_COVER"]';
  const BAR_COVER = '[data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER"], [data-testid="PLAYERBAR_DESKTOP_COVER_CONTAINER"]';
  const ENTITY_IMAGE = '[data-test-id="ENTITY_COVER_IMAGE"], [data-testid="ENTITY_COVER_IMAGE"]';
  const WAVE_ROOTS = [VIBE, '[class*="VibePage_root"]', '[class*="VibeWidget_root"]', '[class*="MainPage_vibeWidgetContainer"]', '[class*="MainPage_vibe__"]', '[class*="VibeBlock_root__"]'];
  const WAVE_LAYOUT = '[class*="DefaultLayout_rootNewVibe"], [class*="DefaultLayout_rootNewWave"], [class*="DefaultLayout_root__"], [class*="CommonLayout_root__"]';
  const WAVE_KNOWN_SHELL = '[class*="DefaultLayout_rootNewVibe"], [class*="DefaultLayout_rootNewWave"]';
  const WAVE_WRAP = '[class*="MainPage_vibeWidgetContainer"], [class*="MainPage_vibe__"], [class*="CommonLayout_content__"]';
  const WAVE_EXCLUDE = '[class*="VibePage_artistCover"], [class*="VibeArtistCover_root"], [class*="VibePage_wheel"], [class*="VibeCardView_root"], [class*="VibeContext_root"], [class*="VibePage_albumCover_hidden"], [class*="VibePage_player_hidden"], [data-test-id="VIBE_ARTIST_COVER"], [data-testid="VIBE_ARTIST_COVER"]';
  const VIBE_TITLE = '[data-test-id="VIBE_PLAYERBAR_TRACK_NAME"], [data-testid="VIBE_PLAYERBAR_TRACK_NAME"], [class*="VibePlayerbarMeta_trackNameText"], [class*="VibePlayerbarTrackName_trackNameText__"], [class*="VibePlayerbarTimecodeContent_trackName__"]';
  const FULLSCREEN = '[class*="FullscreenPlayerDesktop_root__"], [data-test-id="FULLSCREEN_PLAYER_MODAL"], [data-testid="FULLSCREEN_PLAYER_MODAL"]';
  const FULLSCREEN_COVER = '[class*="FullscreenPlayerDesktopPoster_cover__"]';
  const FULLSCREEN_POSTER = '[class*="FullscreenPlayerDesktopPoster_root__"]';
  const FULLSCREEN_TITLE = '[class*="FullscreenPlayerDesktopContent_title__"]';
  const WAVE_DECO_EXACT = '[class*="VibePage_vibeAnimation"], [class*="VibePage_bigCardPanelBackground__"], [class*="VibePage_bigCardPanelBackground_visible__"], [class*="VibeWidgetAnimation_root"], [class*="VibeCanvas"], [class*="VibeAnimation_root__"], [class*="VibeAnimation_root_visible__"]';
  const WAVE_DECO_PROTECTED = 'button, a, input, select, textarea, video, audio, [role="button"], [role="link"], [role="slider"], [role="menuitem"], [role="switch"], [role="checkbox"], [contenteditable="true"], [tabindex]:not([tabindex="-1"]), [data-pn-owned], [class*="VibeArtistCover_root"], [class*="VibePage_artistCover__"], [class*="VibePage_albumCover__"], [class*="VibePlayerBar_root"], [class*="VibePlayerControls_root"], [class*="VibePage_wheel__"], [class*="VibePage_playerBlock__"], [class*="PlayerBarDesktop_root"], [class*="FullscreenPlayerDesktop_root"]';

  let themeEnabled = true;
  let coverEnabled = true;
  let suspended = false;
  let interval = null;
  let host = null;
  let fullscreenRoot = null;
  let waveRoot = null;
  let waveShell = null;
  let blurSurface = null;
  let blurClass = null;
  let lastCoverKey = '';
  const decorated = new Set();
  const changedKeys = new Set();

  let forced;
  try { forced = globalThis.matchMedia?.('(forced-colors: active)'); } catch {}

  function safeCover(raw, visual = false, loaded = false, depth = 0) {
    if (typeof raw !== 'string' || !raw.trim() || /[\u0000-\u001f\u007f\\]/.test(raw)) return '';
    let value = raw.trim();
    if (/^data:/i.test(value)) {
      return visual && loaded && value.length >= 64 && value.length <= 393216 &&
        /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value) ? value : '';
    }
    if (value.length > 4096) return '';
    try {
      if (/^blob:/i.test(value)) {
        const u = new URL(value);
        return visual && loaded && u.origin === location.origin ? u.href : '';
      }
      const hostMatch = /^([A-Za-z0-9.-]+)\//.exec(value);
      if (hostMatch && CDN.has(hostMatch[1].toLowerCase())) value = 'https://' + value;
      const u = new URL(value, location.origin);
      const cdn = CDN.has(u.hostname);
      const same = u.origin === location.origin;
      if (u.protocol !== 'https:' || u.port || u.username || u.password || (!cdn && !same)) return '';
      const path = u.pathname;
      if (same && path === '/_next/image') {
        const target = u.searchParams.get('url');
        if (depth || !target || !safeCover(target, visual, loaded, depth + 1)) return '';
      } else if (!/^\/get-music-(?:content|user|misc)\//i.test(path) && !(same && /^\/(?:cover|covers|images\/covers)\//i.test(path))) {
        if (!visual) return '';
        const raster = /\.(?:png|jpe?g|webp|gif|avif)(?:$|\/)/i.test(path);
        const avatar = cdn && (/^\/get-[a-z0-9-]+\//i.test(path) || (path === '/i' && u.searchParams.has('id')));
        if (!(raster || avatar || (loaded === true && (same || cdn)))) return '';
      }
      u.hash = '';
      return u.href;
    } catch {
      return '';
    }
  }

  function identity(raw) {
    if (/^(?:blob:|data:)/i.test(raw)) return raw;
    try {
      const u = new URL(raw);
      return (CDN.has(u.hostname) ? 'ym-cover' : u.origin) +
        u.pathname.replace(/\/(?:\d{1,5}x\d{1,5}|orig)\/?$/i, '') + u.search;
    } catch {
      return raw;
    }
  }

  function resolution(raw) {
    if (/\/orig(?:[/?#]|$)/i.test(raw)) return 100000;
    const size = /\/(\d{1,5})x(\d{1,5})(?:[/?#]|$)/i.exec(raw);
    return size ? Math.max(Number(size[1]), Number(size[2])) : 0;
  }

  function largerTrackCover(url, kind) {
    try {
      const u = new URL(url);
      const size = /\/(\d{2,3})x(\d{2,3})$/i.exec(u.pathname);
      if (!CDN.has(u.hostname) || !/^\/get-music-content\//i.test(u.pathname) || u.search ||
          !size || size[1] !== size[2] || Number(size[1]) < 24 || Number(size[1]) > (kind === 'fullscreen' ? 400 : 200)) {
        return url;
      }
      u.pathname = u.pathname.slice(0, -size[0].length) + (kind === 'fullscreen' ? '/800x800' : '/600x600');
      return safeCover(u.href) || url;
    } catch {
      return url;
    }
  }

  function visible(el, art = false) {
    try {
      if (!el || el.hidden || el.isConnected === false || (!art && el.getAttribute('aria-hidden') === 'true') ||
          el.getClientRects?.().length === 0 || el.closest?.(art ? '[hidden]' : '[hidden],[aria-hidden="true"]')) {
        return false;
      }
      if (typeof getComputedStyle === 'function') {
        const st = getComputedStyle(el);
        if (st.visibility === 'hidden' || st.display === 'none' || st.opacity === '0') return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function findAll(selector, scope = document, limit = 24) {
    try {
      return Array.from(scope.querySelectorAll(selector)).slice(0, limit);
    } catch {
      return [];
    }
  }

  function metadata() {
    try { return navigator.mediaSession?.metadata || null; } catch { return null; }
  }

  function metadataCover(meta) {
    let best = '';
    let score = -1;
    for (const entry of Array.isArray(meta?.artwork) ? meta.artwork.slice(0, 12) : []) {
      const url = safeCover(entry?.src);
      if (!url) continue;
      const size = /^(\d{1,5})x(\d{1,5})$/.exec(entry.sizes || '');
      const extent = size ? Math.max(Number(size[1]), Number(size[2])) : 0;
      const next = extent ? 2000 - Math.abs(400 - extent) : 0;
      if (!best || next > score) { best = url; score = next; }
    }
    return best;
  }

  function imgCandidate(img) {
    const loaded = img.complete === true && img.naturalWidth >= 24 && img.naturalHeight >= 24;
    const shown = img.currentSrc || img.src;
    for (const raw of [img.currentSrc, img.src, img.getAttribute?.('src')]) {
      const url = safeCover(raw, true, loaded && raw === shown);
      if (url) return url;
    }
    for (const raw of [img.getAttribute?.('data-src'), img.getAttribute?.('data-original'), img.getAttribute?.('data-lazy-src')]) {
      const url = safeCover(raw, true, false);
      if (url) return url;
    }
    return '';
  }

  function collectImages(roots, kind) {
    const found = new Map();
    for (const area of Array.from(roots).slice(0, 16)) {
      if (!visible(area, true) || area.closest?.(WAVE_EXCLUDE)) continue;
      const imgs = area.tagName === 'IMG' ? [area] : findAll('img', area, 16);
      for (const img of imgs) {
        if (!visible(img, true) || img.closest?.(WAVE_EXCLUDE)) continue;
        const box = img.getBoundingClientRect?.();
        const w = box?.width || img.naturalWidth;
        const h = box?.height || img.naturalHeight;
        if (w < 24 || h < 24 || w / h < 0.65 || w / h > 1.55) continue;
        if (kind === 'player' && box && Number.isFinite(box.bottom) && typeof innerHeight === 'number' && box.bottom < innerHeight * 0.5) continue;
        const url = imgCandidate(img);
        if (!url) continue;
        const id = identity(url);
        const prev = found.get(id);
        if (!prev || resolution(url) > resolution(prev.url)) found.set(id, { url, kind });
      }
    }
    return found;
  }

  function findFullscreen() {
    let best = null;
    let bestArea = 0;
    for (const panel of findAll(FULLSCREEN, document, 8)) {
      if (!visible(panel)) continue;
      const box = panel.getBoundingClientRect?.();
      if (!box || box.width < 300 || box.height < 200) continue;
      if (typeof innerWidth === 'number' && box.width < innerWidth * 0.45) continue;
      if (typeof innerHeight === 'number' && box.height < innerHeight * 0.45) continue;
      const area = box.width * box.height;
      if (area >= bestArea) { bestArea = area; best = panel; }
    }
    return best;
  }

  function waveRegion(el) {
    if (!visible(el)) return false;
    const box = el.getBoundingClientRect?.();
    if (!box || box.width < 300 || box.height < 200) return false;
    if (typeof innerWidth === 'number' && box.width < innerWidth * 0.30) return false;
    if (typeof innerHeight === 'number' && box.height < innerHeight * 0.30) return false;
    return true;
  }

  function findWave() {
    for (const selector of WAVE_ROOTS) {
      let best = null;
      let bestSize = 0;
      for (const node of findAll(selector, document, 12)) {
        if (!waveRegion(node)) continue;
        const box = node.getBoundingClientRect();
        if (box.width * box.height >= bestSize) { best = node; bestSize = box.width * box.height; }
      }
      if (best) return best;
    }
    for (const shell of findAll(WAVE_KNOWN_SHELL, document, 8)) {
      if (!waveRegion(shell)) continue;
      if (shell.querySelector?.(VIBE_BAR + ', [data-test-id="MY_VIBE_PAUSE_BUTTON"], [data-test-id="MY_VIBE_PLAY_BUTTON"]')) {
        return shell;
      }
    }
    return null;
  }

  function firstText(roots, selector) {
    for (const area of roots) {
      if (!visible(area)) continue;
      for (const el of findAll(selector, area, 12)) {
        if (!visible(el)) continue;
        const val = String(el.textContent || '').trim().slice(0, 200);
        if (val) return val;
      }
    }
    return '';
  }

  function readCover(panel, wave) {
    const meta = metadata();
    const preferred = metadataCover(meta);
    let surfaceCovers = new Map();
    if (panel) {
      surfaceCovers = collectImages(findAll(FULLSCREEN_COVER, panel, 8), 'fullscreen');
      if (!surfaceCovers.size) surfaceCovers = collectImages(findAll(FULLSCREEN_POSTER, panel, 8), 'fullscreen');
    } else if (wave) {
      let shell = wave;
      try { shell = wave.closest?.(WAVE_LAYOUT) || wave.closest?.(WAVE_WRAP) || wave; } catch {}
      const scopes = shell === wave ? [wave] : [wave, shell];
      for (const sel of [VIBE_TEST_COVER, VIBE_COVER]) {
        const roots = scopes.flatMap(s => findAll(sel, s, 8));
        surfaceCovers = collectImages(roots, 'vibe-cover');
        if (surfaceCovers.size) break;
      }
      if (!surfaceCovers.size) {
        const barRoots = findAll(VIBE_BAR, document, 8);
        const entityRoots = barRoots.flatMap(b => findAll(ENTITY_IMAGE, b, 8));
        surfaceCovers = collectImages(entityRoots.length ? entityRoots : barRoots, 'vibe-player');
      }
    }

    const barRoots = findAll(BAR_COVER, document, 8);
    const barCovers = collectImages(barRoots.length ? barRoots : findAll(PLAYER, document, 8), 'player');
    const exact = surfaceCovers.size === 1 ? surfaceCovers.values().next().value : null;

    let title = '';
    try {
      const titleRoots = panel ? [panel] : wave ? [wave, ...findAll(VIBE_BAR, document, 6)] : findAll(VIBE_BAR, document, 6);
      title = firstText(titleRoots, panel ? FULLSCREEN_TITLE : VIBE_TITLE);
    } catch {}
    const metaTitle = typeof meta?.title === 'string' ? meta.title.trim() : '';
    const titleMatches = !(panel || wave) || !title || !metaTitle || title.toLowerCase() === metaTitle.toLowerCase();

    let chosen = null;
    if (exact) {
      chosen = exact;
      if (preferred && identity(exact.url) === identity(preferred) && resolution(preferred) > resolution(exact.url)) {
        chosen = { ...exact, url: preferred };
      }
    } else if (preferred && titleMatches) {
      chosen = { url: preferred, kind: 'metadata' };
    } else if (!panel && !wave && !surfaceCovers.size && barCovers.size === 1 && titleMatches) {
      chosen = barCovers.values().next().value;
    }

    const original = chosen?.url || '';
    const kind = chosen?.kind || 'none';
    const url = (kind === 'fullscreen' || kind.startsWith('vibe-')) ? largerTrackCover(original, kind) : original;
    return { url, fallbackUrl: url !== original ? original : '' };
  }

  function clearBlur() {
    if (blurSurface?.getAttribute(ART_BLUR_ATTR) === 'on') {
      blurSurface.removeAttribute(ART_BLUR_ATTR);
      blurSurface.removeAttribute(ART_BLUR_POS_ATTR);
    }
    blurSurface = null;
    blurClass = null;
  }

  function canBlur(el) {
    try {
      const r = el.getBoundingClientRect?.();
      const st = globalThis.getComputedStyle?.(el);
      if (!r || !st || r.width < 300 || r.height < 240) return false;
      if (el !== blurSurface) {
        const pseudo = globalThis.getComputedStyle?.(el, '::before');
        const content = pseudo?.content;
        if (content && content !== 'none' && content !== 'normal') return false;
      }
      if (['relative', 'absolute', 'fixed', 'sticky'].includes(st.position)) return 'absolute';
      if (st.position === 'static' && Math.abs(r.width - innerWidth) <= 6 && Math.abs(r.height - innerHeight) <= 6) {
        return 'fixed';
      }
      return false;
    } catch {
      return false;
    }
  }

  function syncBlur(targetSurface, hasCover) {
    if (!themeEnabled || !coverEnabled || !hasCover || !targetSurface) {
      clearBlur();
      return;
    }
    if (blurSurface && (blurSurface !== targetSurface || blurClass !== String(blurSurface.className || ''))) {
      clearBlur();
    }
    const placement = canBlur(targetSurface);
    if (!placement) { clearBlur(); return; }
    if (blurSurface !== targetSurface) {
      clearBlur();
      targetSurface.setAttribute(ART_BLUR_ATTR, 'on');
      blurSurface = targetSurface;
      blurClass = String(targetSurface.className || '');
    }
    if (targetSurface.getAttribute(ART_BLUR_POS_ATTR) !== placement) {
      targetSurface.setAttribute(ART_BLUR_POS_ATTR, placement);
    }
  }

  function clearWaveDecorations() {
    for (const node of decorated) {
      if (node.getAttribute(WAVE_DECO_ATTR) === 'hidden') node.removeAttribute(WAVE_DECO_ATTR);
    }
    decorated.clear();
  }

  function syncWaveDecorations(wave, shell) {
    if (!themeEnabled || !wave || forced?.matches === true) {
      clearWaveDecorations();
      return;
    }
    const next = new Set();
    const scopes = shell && shell !== wave ? [wave, shell] : [wave];
    for (const scope of scopes) {
      for (const node of findAll(WAVE_DECO_EXACT, scope, 60)) {
        if (node === scope || node === document.body || node === document.documentElement) continue;
        if (node.closest?.(WAVE_DECO_PROTECTED) || node.querySelector?.(WAVE_DECO_PROTECTED)) continue;
        if (String(node.tagName).toUpperCase() !== 'CANVAS' && String(node.textContent || '').trim() !== '') continue;
        next.add(node);
      }
    }
    for (const node of decorated) {
      if (!next.has(node) && node.getAttribute(WAVE_DECO_ATTR) === 'hidden') {
        node.removeAttribute(WAVE_DECO_ATTR);
      }
    }
    for (const node of next) {
      if (node.getAttribute(WAVE_DECO_ATTR) !== 'hidden') node.setAttribute(WAVE_DECO_ATTR, 'hidden');
    }
    decorated.clear();
    for (const node of next) decorated.add(node);
  }

  function updateSurfaces(panel, wave) {
    if (panel !== fullscreenRoot) {
      fullscreenRoot?.removeAttribute(FULLSCREEN_ATTR);
      fullscreenRoot = panel;
    }
    if (panel && panel.getAttribute(FULLSCREEN_ATTR) !== 'on') panel.setAttribute(FULLSCREEN_ATTR, 'on');

    let shell = null;
    if (wave) {
      try { shell = wave.closest?.(WAVE_LAYOUT) || wave.closest?.(WAVE_WRAP) || wave; } catch { shell = wave; }
    }
    if (waveRoot !== wave) {
      waveRoot?.removeAttribute(WAVE_ATTR);
      waveRoot = wave;
    }
    if (waveShell !== shell) {
      waveShell?.removeAttribute(WAVE_SHELL_ATTR);
      waveShell = shell;
    }
    if (wave && wave.getAttribute(WAVE_ATTR) !== 'on') wave.setAttribute(WAVE_ATTR, 'on');
    if (shell && shell.getAttribute(WAVE_SHELL_ATTR) !== 'on') shell.setAttribute(WAVE_SHELL_ATTR, 'on');

    syncWaveDecorations(wave, shell);
    return panel || shell;
  }

  function ensureHost(nativeSurface) {
    if (!themeEnabled || nativeSurface || !document.body) {
      host?.remove();
      host = null;
      return;
    }
    if (host?.parentNode === document.body) return;
    host?.remove();
    const existing = document.getElementById(HOST_ID);
    if (existing) {
      host = existing;
      return;
    }
    host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('aria-hidden', 'true');
    host.setAttribute('data-pn-owned', 'atmosphere');
    document.body.append(host);
  }

  function applyRootMarker() {
    const html = document.documentElement;
    if (!html) return;
    html.toggleAttribute(THEME_ATTR, themeEnabled);
    if (!themeEnabled) {
      html.removeAttribute(COVER_ATTR);
      for (const name of VARS) html.style.removeProperty(name);
    }
  }

  function inspect() {
    const html = document.documentElement;
    if (!html) return;
    applyRootMarker();
    if (!themeEnabled || suspended || document.hidden) return;

    const panel = findFullscreen();
    const wave = panel ? null : findWave();
    const nativeSurface = updateSurfaces(panel, wave);
    ensureHost(Boolean(nativeSurface));

    if (!coverEnabled) {
      lastCoverKey = '';
      html.removeAttribute(COVER_ATTR);
      for (const name of VARS) html.style.removeProperty(name);
      clearBlur();
      return;
    }

    const cover = readCover(panel, wave);
    const key = cover.url + '|' + cover.fallbackUrl;
    if (key !== lastCoverKey) {
      lastCoverKey = key;
      if (cover.url) {
        html.setAttribute(COVER_ATTR, 'on');
        html.style.setProperty(VARS[0], `url(${JSON.stringify(cover.url)})`);
        if (cover.fallbackUrl) {
          html.style.setProperty(VARS[1], `url(${JSON.stringify(cover.fallbackUrl)})`);
        } else {
          html.style.removeProperty(VARS[1]);
        }
      } else {
        html.removeAttribute(COVER_ATTR);
        for (const name of VARS) html.style.removeProperty(name);
      }
    }
    syncBlur(nativeSurface, Boolean(cover.url));
  }

  function stopPolling() {
    if (interval !== null) {
      clearInterval(interval);
      interval = null;
    }
  }

  function teardownVisuals() {
    stopPolling();
    lastCoverKey = '';
    clearBlur();
    clearWaveDecorations();
    fullscreenRoot?.removeAttribute(FULLSCREEN_ATTR);
    fullscreenRoot = null;
    waveRoot?.removeAttribute(WAVE_ATTR);
    waveRoot = null;
    waveShell?.removeAttribute(WAVE_SHELL_ATTR);
    waveShell = null;
    host?.remove();
    host = null;
    applyRootMarker();
  }

  function resume() {
    applyRootMarker();
    if (!themeEnabled || suspended || document.hidden) return;
    inspect();
    if (interval === null) interval = setInterval(inspect, 1200);
  }

  function applySettings(values) {
    if (Object.hasOwn(values, 'pinkTheme')) {
      themeEnabled = values.pinkTheme !== false;
    }
    if (Object.hasOwn(values, 'pinkCover')) {
      coverEnabled = values.pinkCover !== false;
    }
    if (themeEnabled) resume();
    else teardownVisuals();
  }

  if (!document.documentElement) {
    const rootObserver = new MutationObserver(() => {
      if (document.documentElement) {
        rootObserver.disconnect();
        applyRootMarker();
      }
    });
    rootObserver.observe(document, { childList: true });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopPolling();
    else resume();
  });
  window.addEventListener('pagehide', () => {
    suspended = true;
    stopPolling();
  });
  window.addEventListener('pageshow', () => {
    suspended = false;
    resume();
  });
  document.addEventListener('DOMContentLoaded', () => {
    if (themeEnabled) resume();
  }, { once: true });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const patch = {};
    for (const key of SETTINGS) {
      if (Object.hasOwn(changes, key)) {
        changedKeys.add(key);
        patch[key] = changes[key].newValue;
      }
    }
    if (Object.keys(patch).length) applySettings(patch);
  });

  chrome.storage.local.get({ pinkTheme: true, pinkCover: true }).then(settings => {
    const patch = {};
    for (const key of SETTINGS) {
      if (!changedKeys.has(key)) patch[key] = settings[key];
    }
    if (Object.keys(patch).length) applySettings(patch);
  }).catch(() => {
    // Extension reloads can invalidate an old tab's storage context.
  });
})();
