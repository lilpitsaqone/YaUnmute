'use strict';

function saveTrackButton(track, report) {
  const button = document.createElement('button');
  const label = 'Скачать · ' + (track.title || track.id);
  button.type = 'button';
  button.className = 'save-track';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.textContent = '↓';
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = '…';
    try {
      const file = await receiveTrack(track.id);
      const formats = {
        'audio/mpeg':'mp3', 'audio/flac':'flac', 'audio/mp4':'m4a', 'audio/ogg':'ogg',
        'audio/wav':'wav', 'audio/aac':'aac', 'audio/webm':'webm'
      };
      const extension = formats[file.type];
      if (!extension) throw Error('Неизвестный формат записи');
      const name = [track.artists,track.title].filter(Boolean).join(' — ')
        .replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,120).replace(/[. ]+$/,'');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = (name || track.id) + '.' + extension;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),60000);
      button.textContent = '✓';
      button.title = 'Передано браузеру · ' + link.download;
    } catch (error) {
      button.textContent = '!';
      const reason = error.message || 'Не удалось скачать запись';
      button.title = reason;
      report(reason);
    } finally {
      setTimeout(() => {
        button.textContent = '↓';
        button.title = label;
        button.disabled = false;
      },1800);
    }
  });
  return button;
}

function receiveTrack(id) {
  return new Promise((resolve,reject) => {
    const port = chrome.runtime.connect({name:'save-track'});
    const chunks = [];
    let length = 0;
    let done = false;
    const timeout = setTimeout(() => finish('Источник не ответил. Попробуйте ещё раз.'),45000);
    function finish(error, mime) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      port.disconnect();
      if (error) reject(Error(error));
      else resolve(new Blob(chunks,{type:mime}));
    }
    port.onDisconnect.addListener(() => finish('Загрузка прервалась. Обновите вкладку и повторите.'));
    port.onMessage.addListener(message => {
      if (message.error) return finish(message.error);
      if (message.data) {
        const raw = atob(message.data);
        const bytes = new Uint8Array(raw.length);
        for (let i=0; i<raw.length; i++) bytes[i] = raw.charCodeAt(i);
        length += bytes.length;
        chunks.push(bytes);
        return;
      }
      if (!length || length !== message.size) return finish('Файл получен не полностью');
      finish(null,message.mime);
    });
    port.postMessage(String(id));
  });
}
