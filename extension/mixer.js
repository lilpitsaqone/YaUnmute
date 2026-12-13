'use strict';
(async () => {
  const panel = document.querySelector('#mixer');
  const get = id => panel.querySelector('#'+id);
  const preset = get('preset');
  const effect = get('effect');
  const storage = await chrome.storage.local.get(['sound','sleepUntil']);
  let sound = {...yaSound.defaults, ...storage.sound};
  const save = () => chrome.storage.local.set({sound}).catch(() => {
    get('routeState').textContent = 'Не удалось сохранить звук. Проверьте свободное место.';
  });
  const names = Object.keys(yaSound.presets);
  for (const name of [...names,'Свой']) preset.add(new Option(name,name));
  const controls = yaSound.hz.map((hz,index) => {
    const label = document.createElement('label');
    const slider = document.createElement('input');
    const value = document.createElement('output');
    slider.type = 'range';
    slider.min = -10;
    slider.max = 10;
    slider.setAttribute('aria-label',hz+' Гц');
    label.append(value,slider,hz < 1000 ? String(hz) : hz/1000+'k');
    get('bands').append(label);
    slider.oninput = () => {
      sound.bands = sound.bands.slice();
      sound.bands[index] = Number(slider.value);
      sync();
      save();
    };
    return {slider,value};
  });
  const effects = {normal:[1,0], slow:[.8,.4], fast:[1.25,0]};
  function sync() {
    preset.value = names.find(name => yaSound.presets[name].every((v,i)=>sound.bands[i] === v)) || 'Свой';
    effect.value = Object.keys(effects).find(name => effects[name][0] === sound.rate && effects[name][1] === sound.wet) || 'manual';
    controls.forEach(({slider,value},i) => {
      slider.value = sound.bands[i];
      value.value = slider.value;
    });
    for (const id of ['rate','wet','fade']) get(id).value = sound[id];
    get('compress').checked = sound.compress;
    get('rateValue').value = sound.rate+'×';
  }
  panel.oninput = event => {
    const id = event.target.id;
    if (!['preset','effect','rate','wet','compress','fade'].includes(id)) return;
    if (id === 'preset') sound.bands = yaSound.presets[preset.value] || sound.bands;
    else if (id === 'effect') {
      if (effects[effect.value]) [sound.rate,sound.wet] = effects[effect.value];
    } else if (id === 'compress') sound.compress = event.target.checked;
    else sound[id] = Number(event.target.value);
    sync();
    save();
  };
  get('resetSound').onclick = () => {
    sound = {...yaSound.defaults};
    sleep.value = '0';
    sleep.querySelector('[value=running]')?.remove();
    void chrome.storage.local.set({sleepUntil:0});
    sync();
    save();
  };
  const sleep = get('sleep');
  if (storage.sleepUntil > Date.now()) {
    const end = new Date(storage.sleepUntil).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
    sleep.add(new Option('До '+end,'running',true,true));
  }
  sleep.onchange = () => {
    const minutes = Number(sleep.value);
    chrome.storage.local.set({sleepUntil:minutes ? Date.now()+minutes*60000 : 0});
    sleep.querySelector('[value=running]')?.remove();
  };
  sync();
})();
