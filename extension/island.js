'use strict';

function attachIsland(host, ui, getId, toggleAudio) {
  const {launcher, launcherText, audio, list, nowName} = ui;
  const root = launcher.getRootNode();
  const style = document.createElement('style');
  style.textContent = `
    .island {display:flex;align-items:center;position:relative;max-width:100%;pointer-events:auto;
      background:var(--base);border:1px solid var(--edge);border-radius:var(--ya-radius,24px);
      box-shadow:0 4px 18px #0003,0 0 var(--glow) var(--halo);overflow:hidden}
    .island .launcher {border:0;box-shadow:none;background:none;min-width:0;flex:1}
    .island .launch-text {white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:175px}
    .island.live:not(:has(.mini)) {width:min(var(--width,310px),calc(100vw - 36px))}
    .island.live .launch-count,.island.live .launch-chevron,.island:has(.mini) .island-tools {display:none}
    .island-tools {display:flex;align-items:center;padding-right:6px}
    .island-tools button {border:none;background:none;color:var(--rose);font:16px "Segoe UI Symbol",sans-serif;
      border-radius:50%;width:30px;height:32px}
    .island-tools button:hover {background:var(--layer)}
    .island-tools .extra {display:none}
    .island:is(:hover,:focus-within) .extra {display:block}
    .island .scrub {position:absolute;bottom:0;left:0;width:100%;margin:0;height:13px;
      cursor:pointer;appearance:none;background:transparent;touch-action:none}
    .island .scrub::-webkit-slider-runnable-track {height:4px;margin-top:8px;
      background:linear-gradient(to right,var(--rose) var(--played),var(--edge) var(--played))}
    .island .scrub::-webkit-slider-thumb {appearance:none;width:9px;height:9px;margin-top:-3px;
      border-radius:50%;background:var(--rose);opacity:0}
    .island .scrub:is(:hover,:focus-visible)::-webkit-slider-thumb {opacity:1}
    .island .scrub:is(:hover,:focus-visible)::-webkit-slider-runnable-track {height:6px;margin-top:4px}
    .island:has(.mini) .scrub {display:none}
    .island.live:has(.scrub:not([hidden])) {padding-bottom:5px}
    .island .island-tools button {width:27px}
    .island .float {font-size:20px}
    .island .clock {position:absolute;inset:0 auto 10px 0;background:var(--base);display:grid;
      place-items:center;pointer-events:none;width:100%;font-variant-numeric:tabular-nums;color:var(--ink)}
    .island {opacity:var(--alpha,1);transition:opacity .2s}
    .island:hover, .island:focus-within {opacity:1}
    .island.idle.live:not(:has(.mini)) {width:48px}
    .island.idle :is(.launch-text,.launch-count,.launch-chevron,.island-tools,.scrub) {display:none}
    .island .levels {display:flex;align-items:center;gap:2px;height:20px;pointer-events:none}
    .levels i {background:var(--rose);border-radius:3px;width:3px;height:4px;transition:height .09s}
    .island:is(.idle,:hover,:focus-within) .levels,.island:has(.mini) .levels {display:none}
    .island .mark {background-size:cover;background-position:center}
    .island .mark img {width:100%;height:100%;border-radius:50%;display:block}
    .panel {border-radius:var(--ya-radius,16px)}
  `;
  const capsule = document.createElement('div');
  capsule.className = 'island';
  const tools = document.createElement('div');
  tools.className = 'island-tools';
  const meter = makeSlider(document);
  const clock = document.createElement('span');
  clock.className = 'clock';
  clock.hidden = true;
  let floating = null;
  let previewTimer;
  function showClock(text, delay) {
    clearTimeout(previewTimer);
    clock.textContent = text;
    clock.hidden = false;
    previewTimer = setTimeout(() => { clock.hidden = true; }, delay);
  }
  function format(seconds) {
    const n = Math.floor(seconds || 0);
    return Math.floor(n / 60) + ':' + String(n % 60).padStart(2,'0');
  }
  function makeSlider(doc) {
    const slider = doc.createElement('input');
    slider.type = 'range';
    slider.className = 'scrub';
    slider.min = '0';
    slider.max = '1000';
    slider.step = '1';
    slider.setAttribute('aria-label','Перемотка');
    slider.hidden = true;
    slider.addEventListener('keydown', event => {
      event.stopPropagation();
      if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
      const duration = local ? audio.duration : native.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      event.preventDefault();
      const direction = event.key === 'ArrowLeft' ? -1 : 1;
      slider.valueAsNumber += direction * 5000 / duration;
      slider.dispatchEvent(new Event('input'));
    });
    slider.addEventListener('input', () => {
      const fraction = slider.valueAsNumber / 1000;
      const duration = local ? audio.duration : native.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      const time = duration * fraction;
      if (local) audio.currentTime = time;
      else {
        native.position = time;
        postIsland('seek', {fraction});
      }
      if (slider === meter) showClock(format(time) + ' / ' + format(duration), 900);
      render();
    });
    return slider;
  }
  function paintSlider(slider, title, time, duration) {
    slider.hidden = !title || !Number.isFinite(duration) || duration <= 0;
    if (slider.hidden) return;
    if (!slider.matches(':active')) slider.value = String(Math.round(time / duration * 1000));
    slider.style.setProperty('--played', slider.valueAsNumber / 10 + '%');
    const label = format(time) + ' / ' + format(duration);
    slider.setAttribute('aria-valuetext', label);
    slider.title = label;
  }
  function postIsland(type, data) {
    window.postMessage({channel:'fk-browser-v1',side:'island',type,...data},location.origin);
  }
  const art = document.createElement('img');
  art.alt = '';
  art.hidden = true;
  art.referrerPolicy = 'no-referrer';
  launcher.querySelector('.mark').append(art);
  root.append(style,capsule);
  capsule.append(launcher,tools,meter,clock);
  const levels = document.createElement('span');
  levels.className = 'levels';
  levels.setAttribute('aria-hidden','true');
  levels.hidden = true;
  const bars = Array.from({length:6}, () => levels.appendChild(document.createElement('i')));
  capsule.insertBefore(levels,tools);
  const bins = new Uint8Array(64);
  let frame;
  function pulse() {
    clearTimeout(frame);
    levels.hidden = audio.paused || document.hidden;
    if (levels.hidden) return;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      yaSound.spectrum(bins);
      bars.forEach((bar,i) => bar.style.height = (3 + bins[2**i] / 15) + 'px');
      frame = setTimeout(pulse,100);
    }
  }
  audio.addEventListener('playing',pulse);
  audio.addEventListener('pause',pulse);
  document.addEventListener('visibilitychange',pulse);
  capsule.addEventListener('wheel', event => {
    if (!capsule.classList.contains('live') || event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    const delta = event.deltaY < 0 ? .05 : -.05;
    if (local) {
      audio.volume = Math.min(1,Math.max(0,audio.volume+delta));
      audio.muted = false;
      showClock('Громкость ' + Math.round(audio.volume*100) + '%',900);
    } else postIsland('volume',{delta});
  },{passive:false});
  function control(label, symbol, extra, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label',label);
    if (extra) button.className = 'extra';
    button.textContent = symbol;
    button.onclick = action;
    tools.append(button);
    return button;
  }
  const barSelector = '[data-test-id="PLAYERBAR_DESKTOP"],[data-testid="player-bar" i],[class*="PlayerBar_root"],[class*="playerBar"]';
  const trackId = link => /\/track\/(\d{1,20})\/?$/.exec(link?.pathname || '')?.[1];
  let native = {};
  let ids = new Set();
  let activeId = '';
  let local = false;
  let favorites = new Set();
  const back = control('Предыдущий', '❮', true, () => skip(-1));
  const toggle = control('Пауза или воспроизведение', '▶', false, () => {
    if (local) void toggleAudio();
    else native.toggle?.click();
  });
  const forward = control('Следующий','❯', true, () => skip(1));
  const heart = control('В избранное','♡',true, async () => {
    const result = await chrome.runtime.sendMessage({type:'favorite',id:activeId});
    if (!result.ok) heart.title = 'Включите версии без цензуры';
  });
  const pop = control('Поверх других окон','▣',true,openFloating);
  pop.classList.add('float');
  async function openFloating() {
    if (floating) {
      floating.win.close();
      return;
    }
    if (!window.documentPictureInPicture) {
      showClock('Браузер не поддерживает плавающее окно', 3200);
      return;
    }
    try {
      const win = await window.documentPictureInPicture.requestWindow({width:356,height:116});
      if (host.hidden) { win.close(); return; }
      const doc = win.document;
      doc.title = 'YaIsland';
      const sheet = doc.createElement('style');
      sheet.textContent = `
        * {box-sizing:border-box}
        body {margin:0;padding:12px 16px;display:grid;grid-template-columns:minmax(0,1fr);align-content:center;gap:7px;min-height:100vh;
          background:var(--base);color:var(--ink);font:14px system-ui}
        header,footer {min-width:0;display:flex;align-items:center;gap:6px}
        strong {flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        button {border:none;background:transparent;color:var(--rose);font:18px system-ui;cursor:pointer;
          flex:none;width:29px;height:32px;border-radius:50%}
        button:hover {background:var(--layer)}
        input {width:100%;margin:0;accent-color:var(--rose);cursor:pointer}
        footer {justify-content:space-between;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
      `;
      doc.head.append(sheet);
      const header = doc.createElement('header');
      const name = doc.createElement('strong');
      header.append(name);
      const controls = [back,toggle,forward,heart].map(source => {
        const button = doc.createElement('button');
        button.title = source.title;
        button.setAttribute('aria-label',source.title);
        button.onclick = () => source.click();
        header.append(button);
        return {source,button};
      });
      const slider = makeSlider(doc);
      const footer = doc.createElement('footer');
      const stamp = doc.createElement('span');
      footer.append('YaUnmute',stamp);
      doc.body.append(header,slider,footer);
      floating = {win, name, slider, controls, stamp};
      pop.title = 'Закрыть плавающее окно';
      pop.setAttribute('aria-label',pop.title);
      win.addEventListener('pagehide', () => {
        if (floating?.win !== win) return;
        floating = null;
        pop.title = 'Поверх других окон';
        pop.setAttribute('aria-label',pop.title);
        postIsland('floating',{open:false});
      }, {once:true});
      postIsland('floating',{open:true});
      render();
    } catch {
      showClock('Не удалось открыть окно. Повторите в Chrome', 3200);
    }
  }
  function neighbor(direction) {
    const rows = [...list.querySelectorAll('.play')];
    const index = rows.findIndex(button => button.dataset.trackId === getId());
    return index < 0 ? null : rows[index + direction];
  }
  function skip(direction) {
    const target = local ? neighbor(direction) : direction === 1 ? native.next : native.prev;
    target?.click();
  }
  let coverTint = false;
  let previousCover;
  function tint(url) {
    if (url === previousCover) return;
    previousCover = url;
    const target = document.documentElement;
    for (const key of ['--rose','--edge','--halo']) capsule.style.removeProperty(key);
    target.style.removeProperty('--ya-cover');
    if (!url) return;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => {
      if (previousCover !== url) return;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 8;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image,0,0,8,8);
      const data = ctx.getImageData(0,0,8,8).data;
      let best = -1;
      let rgb;
      for (let i=0; i<data.length; i+=4) {
        const sample = [data[i],data[i+1],data[i+2]];
        const score = Math.max(...sample) - Math.min(...sample);
        if (score > best) { best = score; rgb = sample; }
      }
      const color = 'rgb(' + rgb.join(' ') + ')';
      const tone = 'color-mix(in srgb,' + color + ' 54%,white)';
      target.style.setProperty('--ya-cover',tone);
      capsule.style.setProperty('--rose',host.style.colorScheme === 'light' ? 'color-mix(in srgb,'+color+',black 55%)' : tone);
      capsule.style.setProperty('--edge',tone);
      capsule.style.setProperty('--halo','color-mix(in srgb,'+tone+',transparent 55%)');
    };
    image.src = url;
  }
  function render() {
    if (host.hidden) return;
    local = !!getId() && (!audio.paused || !native.playing);
    activeId = local ? getId() : native.id;
    const title = local ? nowName.textContent : native.title;
    const playing = local ? !audio.paused : native.playing;
    const time = local ? audio.currentTime : native.position;
    const duration = local ? audio.duration : native.duration;
    const cover = local ? '' : native.cover;
    tint(coverTint ? cover : '');
    if (cover && art.getAttribute('src') !== cover) art.src = cover;
    art.hidden = !cover;
    const line = !local && title && document.querySelector('[class*="SyncLyricsScroller_line_active__"]');
    const lyric = line && line.getClientRects().length ? line.textContent.trim() : '';
    const text = lyric || title || 'Восстановленные треки';
    if (launcherText.textContent !== text) launcherText.textContent = text;
    launcherText.title = title || text;
    capsule.classList.toggle('live', !!title);
    tools.hidden = !title;
    toggle.hidden = !local && !native.toggle;
    toggle.textContent = playing ? 'Ⅱ' : '▶';
    back.hidden = !(local ? neighbor(-1) : native.prev);
    forward.hidden = !(local ? neighbor(1) : native.next);
    heart.hidden = !ids.has(activeId);
    heart.textContent = favorites.has(activeId) ? '♥' : '♡';
    heart.setAttribute('aria-pressed',String(favorites.has(activeId)));
    paintSlider(meter, title, time, duration);
    if (floating && !floating.win.closed) {
      const view = floating;
      view.name.textContent = lyric || title || 'Выберите трек';
      view.name.title = view.name.textContent;
      view.stamp.textContent = duration ? format(time) + ' / ' + format(duration) : '';
      paintSlider(view.slider,title,time,duration);
      for (const {source,button} of view.controls) {
        button.hidden = !title || source.hidden;
        button.textContent = source.textContent;
      }
      for (const key of ['--base','--ink','--rose','--layer','--muted']) {
        view.win.document.body.style.setProperty(key,host.style.getPropertyValue(key));
      }
    }
  }
  function inspect() {
    if (host.hidden || (document.hidden && !floating)) return;
    const bar = [...document.querySelectorAll(barSelector)].find(node => node.getClientRects().length);
    const link = bar?.querySelector('a[href*="/track/"]');
    native.id = trackId(link);
    native.title = link?.textContent.trim() || navigator.mediaSession?.metadata?.title || '';
    const src = bar?.querySelector('img')?.src || navigator.mediaSession?.metadata?.artwork?.[0]?.src;
    native.cover = /^https:\/\/avatars(?:\.mds|\.mdst)?\.yandex\.(net|ru|com)\//i.test(src) ? src : '';
    const controls = [...(bar?.querySelectorAll('button') || [])];
    const find = pattern => controls.find(button => pattern.test(button.getAttribute('aria-label') || button.title || button.dataset.testId || ''));
    native.toggle = find(/^(пауза|продолжить|воспроизвести|играть|pause|play)\b|^(пауза|продолжить|воспроизвести|играть)|PLAY_PAUSE/i);
    native.next = find(/следующ|next/i);
    native.prev = find(/предыдущ|prev/i);
    render();
  }
  function markTracks() {
    for (const link of document.querySelectorAll('a[data-ya-version], [class*="Track_root"] a[href*="/track/"], [data-test-id*="TRACK"] a[href*="/track/"]')) {
      const match = ids.has(trackId(link));
      if (link.hasAttribute('data-ya-version') !== match) link.toggleAttribute('data-ya-version',match);
    }
  }
  let pending;
  const schedule = () => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      if (!document.hidden) markTracks();
      inspect();
    },180);
  };
  const observer = new MutationObserver(records => {
    if (pending || (document.hidden && !floating)) return;
    for (const record of records) {
      if (record.type === 'attributes' && record.target.matches('a') || [...record.addedNodes].some(node =>
        node.nodeType === 1 && (node.matches('a,button') || node.querySelector('a[href*="/track/"]')))) {
        schedule();
        return;
      }
    }
  });
  window.addEventListener('message', event => {
    const msg = event.data;
    if (event.source !== window || event.origin !== location.origin || msg?.channel !== 'fk-browser-v1') return;
    if (msg.side === 'page' && msg.type === 'volume' && Number.isFinite(msg.level)) {
      showClock('Громкость ' + Math.round(msg.level*100) + '%',900);
    }
    if (msg.side === 'page' && msg.type === 'position') {
      native.position = Number(msg.position) || 0;
      native.duration = Number(msg.duration) || 0;
      native.playing = !!msg.playing;
      inspect();
    }
    if (msg.side === 'extension' && msg.type === 'catalog' && Array.isArray(msg.ids)) {
      ids = new Set(msg.enabled ? msg.ids.slice(0,30000) : []);
      observer.disconnect();
      if (ids.size) observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['href']});
      schedule();
    }
  });
  chrome.storage.local.get(['collection','coverTint']).then(data => {
    coverTint = data.coverTint === true;
    favorites = new Set(data.collection?.favorites);
    inspect();
  });
  chrome.storage.onChanged.addListener(changes => {
    if (changes.collection) {
      favorites = new Set(changes.collection.newValue?.favorites);
      render();
    }
    if (changes.coverTint) {
      coverTint = !!changes.coverTint.newValue;
      render();
    }
    if (changes.enabled?.newValue === false) tint('');
    if (changes.enabled?.newValue === false) floating?.win.close();
    if (changes.enabled) schedule();
    if (floating) render();
  });
  document.addEventListener('visibilitychange',schedule);
  for (const event of ['timeupdate','playing','pause','emptied']) audio.addEventListener(event,render);
}
