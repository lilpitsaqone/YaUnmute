'use strict';

(() => {
  const tones = {
    'Сакура': '#ff9fc5', 'Сирень': '#bb9cff', 'Лёд': '#85ceff',
    'Мята': '#73e7bc', 'Лайм': '#c1e86e', 'Персик': '#ffb081', 'Серебро': '#d4dae7'
  };
  const site = location.protocol === 'https:';
  const picker = document.getElementById('palettes');
  if (!site && picker) {
    for (const [name, color] of Object.entries(tones)) {
      const button = document.createElement('button');
      button.title = name;
      button.dataset.color = color;
      button.setAttribute('aria-label', name);
      button.style.backgroundColor = color;
      button.onclick = () => chrome.storage.local.set({ palette:color, widgetColor:color });
      picker.append(button);
    }
  }
  function apply(value) {
    const raw = /^#[0-9a-f]{6}$/i.test(value) ? value : tones['Сакура'];
    const [red, green, blue] = raw.slice(1).match(/../g).map(hex => parseInt(hex,16));
    const brightness = .2126 * red + .7152 * green + .0722 * blue;
    const color = brightness < 135 ? 'color-mix(in srgb,' + raw + ',white 55%)' : raw;
    const root = document.documentElement;
    if (!root) return;
    if (site) {
      root.style.setProperty('--ya-tone','var(--ya-cover,'+color+')');
      return;
    }
    const mix = (base, amount) => 'color-mix(in srgb,' + color + ' ' + amount + '%, ' + base + ')';
    const vars = { rose:color, accent:color, pink:color, paper:color, line:mix('#202025',22),
      quiet:mix('#aaaab3',32), muted:mix('#aaaab3',32), text:mix('white',10),
      surface:mix('#101014',6), panel:mix('#141418',12) };
    for (const [key,val] of Object.entries(vars)) root.style.setProperty('--'+key,val);
    for (const button of picker?.querySelectorAll('button') || []) {
      button.setAttribute('aria-pressed',String(raw === button.dataset.color));
    }
  }
  chrome.storage.local.get('palette').then(({palette}) => {
    if (document.documentElement) apply(palette);
    else document.addEventListener('DOMContentLoaded',()=>apply(palette),{once:true});
  });
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area === 'local' && changes.palette) {
      apply(changes.palette.newValue);
      if (!site && picker) document.querySelector('#palette').value = changes.palette.newValue || tones['Сакура'];
    }
  });
})();

(() => {
  const values = {};
  function apply(settings) {
    Object.assign(values, settings);
    const root = document.documentElement;
    if (!root) return;
    root.toggleAttribute('data-ya-focus',values.focusMode === true);
    const px = Math.min(26, Math.max(0, Number(values.corner ?? 22)));
    const shade = Math.min(75, Math.max(0, Number(values.shade ?? 0)));
    root.style.setProperty('--ya-radius', px + 'px');
    root.style.setProperty('--ya-shade', shade / 100);
    root.style.setProperty('--ya-glow', Number(values.widgetGlow ?? 8) + 'px');
  }
  const keys = ['corner','shade','widgetGlow','focusMode'];
  chrome.storage.local.get(keys).then(apply);
  document.addEventListener('DOMContentLoaded', () => apply({}), {once:true});
  chrome.storage.onChanged.addListener(changes => {
    for (const key of keys) if (changes[key]) apply({[key]:changes[key].newValue});
  });
})();
