'use strict';

function attachYaWidget(host, button, panel) {
  const capsule = button.parentElement;
  const keys = ['islandWidth','islandAlpha','islandIdle','corner', 'widgetMode', 'widgetColor', 'widgetGlow', 'widgetMini', 'widgetPosition'];
  const settings = {};
  const systemLight = matchMedia('(prefers-color-scheme: light)');
  const style = document.createElement('style');
  style.textContent = `
    .launcher { touch-action:none; user-select:none; cursor:grab; max-width:100%; }
    .launcher:active { cursor:grabbing }
    .launcher, .panel { border-color:var(--edge); box-shadow:0 3px 12px #0002,0 0 var(--glow) var(--halo) }
    .panel, .panel.with-player { position:fixed; max-height:var(--space); overflow-y:auto; width:min(374px, calc(100vw - 20px)) }
    .launcher.mini { padding:6px; border-radius:50% }
    .mini > :not(.mark) { display:none }
    .launcher:hover,.launcher[aria-expanded=true],.row:hover,.row:has(.active) { background:var(--layer); border-color:var(--rose) }
    .launch-count,.result-count,.route,.tag,.tag.synthetic,.play,.control-icon,.native-toggle,.stop,.close,.now,.search-wrap { background:var(--layer); color:var(--rose); border-color:var(--edge) }
    .launch-chevron { border-color:var(--muted) }
    .mark,.brandmark { border-color:var(--accent); background:radial-gradient(circle,#241524 0 5%,var(--accent) 6% 23%,transparent 24%),repeating-radial-gradient(circle,#281925 0 1px,color-mix(in srgb,var(--accent) 38%,#261c28) 1px 2px) }
    .find,.main-play,.play:hover,.play.active,.find:hover,.main-play:hover { background:var(--accent); color:#201523 }
    .panel input { color:var(--ink); accent-color:var(--rose) }
    .panel input::placeholder,.note,.status,.time,.sub,.artist { color:var(--muted) }
    .panel .note { background:var(--base); border-color:var(--edge) }
    .panel .list { min-height:88px; overflow-y:auto; flex-shrink:1 } 
    .panel .row { border-color: transparent; }
    .panel .duration { color:var(--muted) }
    .panel .search-wrap:focus-within { border-color:var(--rose) }
  `;
  button.getRootNode().append(style);
  button.title = 'Восстановленные треки · Перетащите или нажмите Alt + стрелки';
  let drag = null;
  let suppressClick = false;
  const clamp = (n, max) => Math.max(0, Math.min(n, max));
  function bounds() {
    return { x: Math.max(0, innerWidth - capsule.offsetWidth - 20), y: Math.max(0, innerHeight - capsule.offsetHeight - 20) };
  }
  function positionPanel() {
    if (panel.hidden || host.hidden) return;
    const rect = capsule.getBoundingClientRect();
    const below = innerHeight - rect.bottom;
    const down = below > rect.top;
    const space = Math.max(80, Math.max(rect.top, below) - 20);
    panel.style.setProperty('--space', Math.min(620, space) + 'px');
    panel.style.left = 10 + clamp(rect.right - panel.offsetWidth - 10, innerWidth - panel.offsetWidth - 20) + 'px';
    panel.style.top = down ? rect.bottom + 8 + 'px' : 'auto';
    panel.style.bottom = down ? 'auto' : innerHeight - rect.top + 8 + 'px';
  }
  function layout() {
    const pos = settings.widgetPosition;
    const size = bounds();
    host.style.right = pos ? 'auto' : '';
    host.style.bottom = pos ? 'auto' : '';
    host.style.left = pos ? 10 + clamp(pos.x, 1) * size.x + 'px' : '';
    host.style.top = pos ? 10 + clamp(pos.y, 1) * size.y + 'px' : '';
    positionPanel();
  }
  let idleTimer;
  function expand() {
    clearTimeout(idleTimer);
    capsule.classList.remove('idle');
    if (!settings.islandIdle) return;
    idleTimer = setTimeout(() => {
      if (!panel.hidden || capsule.matches(':hover') || drag) return expand();
      capsule.classList.add('idle');
    },8000);
  }
  capsule.addEventListener('pointerenter',expand);
  capsule.addEventListener('focusin',expand);
  capsule.addEventListener('pointerleave',expand);
  function apply() {
    capsule.style.setProperty('--width', (settings.islandWidth || 310) + 'px');
    capsule.style.setProperty('--alpha', 1 - Number(settings.islandAlpha || 0)/100);
    expand();
    const light = settings.widgetMode === 'light' || (settings.widgetMode === 'auto' && systemLight.matches);
    const color = /^#[0-9a-f]{6}$/i.test(settings.widgetColor) ? settings.widgetColor : '#ffa6c8';
    const glow = clamp(Number(settings.widgetGlow ?? 8), 30);
    const palette = {
      ink: light ? '#241b24' : '#fff6fb', muted: light ? '#615360' : '#cbbdc7',
      base: light ? '#fffcff' : '#19151b', layer: light ? '#f2edf3' : '#2d252e',
      edge: 'color-mix(in srgb,' + color + ' 54%,var(--muted))',
      rose: 'color-mix(in srgb,' + color + (light ? ' 43%,black)' : ' 55%,white)'),
      accent: 'color-mix(in srgb,' + color + ' 65%,white)',
      glow: glow + 'px', halo: glow ? color + '88' : 'transparent'
    };
    for (const [key,value] of Object.entries(palette)) host.style.setProperty('--' + key,value);
    host.style.setProperty('--ya-radius', (settings.corner ?? 22) + 'px');
    host.style.colorScheme = light ? 'light' : 'dark';
    button.classList.toggle('mini', !!settings.widgetMini);
    layout();
  }
  function move(x, y) {
    const size = bounds();
    settings.widgetPosition = { x: clamp((x - 10) / (size.x || 1), 1), y: clamp((y - 10) / (size.y || 1), 1) };
    layout();
  }
  function save() {
    chrome.storage.local.set({widgetPosition:settings.widgetPosition}).catch(() => {});
  }
  button.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary) return;
    suppressClick = false;
    drag = { id:e.pointerId, x:e.clientX, y:e.clientY, rect:capsule.getBoundingClientRect() };
    button.setPointerCapture(e.pointerId);
  });
  button.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!suppressClick && Math.hypot(dx,dy) < 5) return;
    suppressClick = true;
    move(drag.rect.left + dx, drag.rect.top + dy);
  });
  button.addEventListener('lostpointercapture', e => {
    if (drag?.id !== e.pointerId) return;
    drag = null;
    if (suppressClick) save();
  });
  button.addEventListener('click', e => {
    if (suppressClick && e.detail) e.stopImmediatePropagation();
    suppressClick = false;
  },true);
  button.addEventListener('keydown', e => {
    const delta = {ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowDown:[0,16],ArrowUp:[0,-16]}[e.key];
    if (!e.altKey || !delta) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = capsule.getBoundingClientRect();
    move(rect.left + delta[0],rect.top + delta[1]);
    save();
  });
  const resize = new ResizeObserver(layout);
  resize.observe(capsule);
  resize.observe(panel);
  window.addEventListener('resize',layout);
  systemLight.addEventListener('change',apply);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !keys.some(key => changes[key])) return;
    for (const key of keys) if (changes[key]) settings[key] = changes[key].newValue;
    apply();
  });
  chrome.storage.local.get(keys).then(saved => {
    for (const key of keys) if (!(key in settings)) settings[key] = saved[key];
    apply();
  });
}


