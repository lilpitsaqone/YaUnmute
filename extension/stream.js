'use strict';

// Wait only for the first playable buffer. A track change calls load() and
// invalidates the session before the previous request can resume playback.
function firstBuffer(audio, url) {
  return new Promise(resolve => {
    const timer = setTimeout(failed, 5500);
    function finish(ok) {
      clearTimeout(timer);
      audio.removeEventListener('canplay', ready);
      audio.removeEventListener('error', failed);
      audio.removeEventListener('abort', failed);
      resolve(ok);
    }
    function ready() { finish(true); }
    function failed() { finish(false); }
    audio.addEventListener('canplay', ready);
    audio.addEventListener('error', failed);
    audio.addEventListener('abort', failed);
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.src = url;
  });
}

// Keep only timing hints for the current page; never duplicate an audio request.
const sourceTimings = new Map();
function sourceName(url) {
  return new URL(url).pathname.split('/')[1];
}
async function prepareTrack(audio, id, send, current, status) {
  const sources = await send({type:'sources', id});
  if (!current()) return null;
  if (sources?.local && typeof vault !== 'undefined') {
    const item = await vault.get(id).catch(() => null);
    if (!current()) return null;
    if (item) {
      const url = URL.createObjectURL(item.file);
      audio.src = url;
      return {ok:true,stream:url};
    }
  }
  const urls = sources?.urls || [];
  const cost = url => sourceTimings.get(sourceName(url)) ?? 1600;
  urls.sort((a,b) => cost(a) - cost(b));
  for (const [index, url] of urls.entries()) {
    if (index) status('Пробуем запасной источник…');
    const start = performance.now();
    const ready = await firstBuffer(audio, url);
    if (!current()) return null;
    sourceTimings.set(sourceName(url),ready ? performance.now()-start : 6000);
    if (ready) return {ok:true, stream:url};
    audio.removeAttribute('src');
    audio.load();
  }

  // Some pages only allow local blob media. Keep the extension transport
  // as a fallback when a remote stream is blocked or slow.
  status('Загружаем файл через расширение…');
  audio.removeAttribute('crossorigin');
  let timer;
  try {
    return await Promise.race([
      send({type:'audio', id}),
      new Promise(resolve => {
        timer = setTimeout(() => resolve({ok:false, error:'Источник не ответил. Нажмите на трек, чтобы повторить.'}), 30000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
