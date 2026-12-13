'use strict';
const byId = id => document.getElementById(id);
const lists = byId('lists');
const picker = byId('pickList');
const importer = byId('importBox');
let selectedId;
let playlists = [];

function selectList(key) {
  lists.value = key;
  byId('removeList').hidden = !key;
  window.dispatchEvent(new CustomEvent('playlist',{detail:key}));
}
function refreshLists(data) {
  const key = lists.value;
  playlists = data?.lists || [];
  lists.replaceChildren(new Option('Мои плейлисты',''));
  for (const list of playlists) lists.add(new Option(list.name,list.key));
  if (key && !playlists.some(item => item.key === key)) selectList('');
  else lists.value = key;
  if (picker.open) paintChoices();
}
async function change(action,key,name) {
  return chrome.runtime.sendMessage({type:'list',action,key,name,id:selectedId});
}
function paintChoices() {
  const choices = byId('listChoices');
  choices.replaceChildren();
  for (const entry of playlists) {
    const row = document.createElement('button');
    const included = entry.ids.includes(selectedId);
    row.textContent = (included ? '✓ ' : '') + entry.name + ' · ' + entry.ids.length;
    row.setAttribute('aria-pressed',String(included));
    row.onclick = async () => {
      if (!selectedId) {
        selectList(entry.key);
        picker.close();
        return;
      }
      row.disabled = true;
      const response = await change('toggle',entry.key);
      if (!response.ok) picker.querySelector('p').textContent = 'Не удалось сохранить плейлист';
      row.disabled = false;
    };
    choices.append(row);
  }
}
function openPlaylist(id) {
  selectedId = id;
  picker.querySelector('p').textContent = id ? 'Выберите плейлист для трека' : '';
  byId('newList').reset();
  paintChoices();
  picker.showModal();
}
byId('createList').onclick = () => openPlaylist(null);
lists.onchange = () => selectList(lists.value);
byId('removeList').onclick = async () => {
  if (lists.value && confirm('Удалить плейлист «' + lists.selectedOptions[0].text + '»?')) {
    await change('delete',lists.value);
  }
};
byId('newList').onsubmit = async event => {
  event.preventDefault();
  const result = await change('create',null,event.target.querySelector('input').value);
  if (!result.ok) {
    picker.querySelector('p').textContent = result.error;
    return;
  }
  picker.close();
  refreshLists((await chrome.storage.local.get('collection')).collection);
  if (!selectedId) selectList(result.key);
};
for (const cancel of document.querySelectorAll('.cancel')) {
  cancel.onclick = () => cancel.closest('dialog').close();
}
byId('import').onclick = () => {
  byId('importForm').reset();
  importer.querySelector('p').textContent = '';
  importer.showModal();
};
byId('file').onchange = event => {
  const filename = event.target.files[0]?.name || '';
  const parts = filename.replace(/\.mp3$/i,'').split(' - ');
  byId('performer').value = parts.length > 1 ? parts.shift() : '';
  byId('trackTitle').value = parts.join(' - ');
};
byId('importForm').onsubmit = async event => {
  event.preventDefault();
  const file = byId('file').files[0];
  const title = byId('trackTitle').value.trim();
  const link = byId('linkId').value.trim();
  const status = importer.querySelector('p');
  const submit = event.submitter;
  if (!file || !title || file.size > 32*1024*1024 || !/\.mp3$/i.test(file.name)) {
    status.textContent = 'Укажите название и выберите MP3 до 32 МБ.';
    return;
  }
  submit.disabled = true;
  const url = URL.createObjectURL(file);
  const probe = new Audio();
  try {
    status.textContent = 'Проверяем аудио…';
    await new Promise((resolve,reject) => {
      probe.onloadedmetadata = resolve;
      probe.onerror = reject;
      probe.src = url;
    });
    if (!Number.isFinite(probe.duration) || probe.duration <= 0) throw Error();
    const id = link || '9' + String(crypto.getRandomValues(new BigUint64Array(1))[0]).padStart(20,'0').slice(1);
    await vault.add({id, file, title, artists:byId('performer').value.trim(), linked:!!link,
      durationMs:Math.round(probe.duration*1000)});
    importer.close();
    selectList('files');
  } catch (error) {
    status.textContent = error.name === 'ConstraintError' ? 'Этот ID уже занят. Удалите прежнюю копию или укажите другой ID.' : 'Проверьте файл и свободное место в браузере.';
  } finally {
    URL.revokeObjectURL(url);
    submit.disabled = false;
  }
};
chrome.storage.local.get('collection').then(data => refreshLists(data.collection));
chrome.storage.onChanged.addListener(changes => {
  if (changes.collection) refreshLists(changes.collection.newValue);
});
