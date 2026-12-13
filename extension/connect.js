'use strict';

(async () => {
  const button = document.querySelector('#connectAudio');
  const label = document.querySelector('#routeState');
  const level = document.querySelector('#level');
  const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
  const onMusic = /^https:\/\/music\.yandex\.(ru|com|kz|by|uz)\//.test(tab?.url || '');
  let connected = false;
  let busy = false;
  let timer;
  function show(state) {
    connected = !!tab && state.tabId === tab.id;
    button.disabled = !onMusic;
    button.textContent = connected ? 'Отключить обработку вкладки' : 'Подключить звук вкладки';
    label.textContent = connected ? (state.level ? 'Подключено · есть сигнал' : 'Подключено · тишина') :
      !onMusic ? 'Откройте меню расширения на music.yandex.ru' :
      state.tabId ? 'Подключена другая вкладка Музыки' : 'Для штатного плеера нажмите «Подключить»';
    level.hidden = !connected;
    level.value = state.level || 0;
    clearTimeout(timer);
    if (connected) timer = setTimeout(status,500);
  }
  async function status() {
    try {
      const result = await chrome.runtime.sendMessage({type:'sound-status'});
      if (!busy) show(result);
    } catch { label.textContent = 'Обновите расширение'; }
  }
  button.onclick = async () => {
    if (busy || !onMusic) return;
    busy = true;
    clearTimeout(timer);
    button.disabled = true;
    label.textContent = connected ? 'Отключаем…' : 'Подключаем…';
    try {
      const result = await chrome.runtime.sendMessage({type:'sound-connect',tabId:tab.id,active:!connected});
      if (!result?.ok) throw Error(result?.error);
      show(result);
    } catch (error) {
      show({});
      label.textContent = error.message || 'Не удалось подключиться. Обновите вкладку.';
    } finally { busy = false; }
  };
  await status();
})();
