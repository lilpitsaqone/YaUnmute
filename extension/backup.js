'use strict';

(() => {
  const button = id => document.getElementById(id);
  const dialog = button('backupDialog');
  const status = button('backupStatus');
  const between = (v,min,max) => Number.isFinite(v) && v >= min && v <= max;
  const number = (min,max) => v => (typeof v === 'string' || typeof v === 'number') && between(Number(v),min,max);
  const color = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const boolean = v => typeof v === 'boolean';
  const schema = {
    palette:color, widgetColor:color, pinkTheme:boolean, pinkCover:boolean,
    widgetMini:boolean, islandIdle:boolean, coverTint:boolean, focusMode:boolean,
    corner:number(0,26),shade:number(0,75),widgetGlow:number(0,30),
    islandAlpha:number(0,60),islandWidth:number(250,440),
    widgetMode:v => ['light','dark','auto'].includes(v),
    widgetPosition:v => v === null || (between(v?.x,0,1) && between(v?.y,0,1)),
    sound:v => Array.isArray(v?.bands) && v.bands.length === 10 &&
      v.bands.every(n => between(n,-10,10)) && between(v.rate,.6,1.6) &&
      between(v.wet,0,.9) && boolean(v.compress) && [0,2,5].includes(v.fade)
  };
  function download(name,blob) {
    const link = document.createElement('a');
    link.download = name;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),30000);
  }
  button('backup').onclick = () => dialog.showModal();
  button('exportSettings').onclick = async () => {
    const settings = await chrome.storage.local.get(Object.keys(schema));
    download('YaUnmute.json',new Blob([JSON.stringify({version:1,settings},null,2)],{type:'application/json'}));
  };
  button('importSettings').onclick = () => button('settingsFile').click();
  button('settingsFile').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 65536) throw Error();
      const {version,settings} = JSON.parse(await file.text());
      if (version !== 1 || !settings || !Object.keys(settings).length) throw Error();
      for (const [key,value] of Object.entries(settings)) {
        if (!Object.hasOwn(schema,key) || !schema[key](value)) throw Error();
      }
      if (!confirm('Применить настройки из файла?')) return;
      await chrome.storage.local.set(settings);
      status.textContent = 'Настройки применены';
    } catch { status.textContent = 'Не удалось прочитать настройки YaUnmute.'; }
  };
  button('shareCard').onclick = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--paper');
    ctx.fillStyle = '#17131c';
    ctx.fillRect(0,0,1080,1080);
    ctx.fillStyle = accent;
    ctx.font = 'bold 46px Arial';
    ctx.fillText('YaUnmute',72,98);
    ctx.font = 'italic 38px Georgia';
    ctx.fillText('by lilpitsaq',802,98);
    ctx.font = '74px Georgia';
    ctx.fillText('Моя музыка',72,235);
    ctx.font = '34px Arial';
    ctx.fillText('Запуски в YaUnmute  ·  '+new Date().toLocaleDateString('ru-RU'),72,300);
    ctx.save();
    ctx.transform(1,0,-.17,1,86,0);
    for (let i=0;i<48;i++) {
      const height = 32 + 286*Math.abs(Math.sin(i*.27)*Math.cos(i*.38));
      ctx.beginPath();
      ctx.roundRect(65+i*20,540-height/2,13,height,7);
      ctx.fill();
    }
    ctx.restore();
    document.querySelectorAll('#totals strong').forEach((value,i) => {
      ctx.font = 'bold 102px Arial';
      ctx.fillText(value.textContent,72+320*i,886,290);
      ctx.font = '36px Arial';
      ctx.fillText(['Сегодня','7 дней','30 дней'][i],72+320*i,954);
    });
    canvas.toBlob(blob => download('YaUnmute-stats.png',blob));
  };
})();
