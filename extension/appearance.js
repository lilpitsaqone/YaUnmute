'use strict';

const note = document.querySelector('#widgetNote');
const controls = document.querySelectorAll('#studio .appearance input, #studio .appearance select');
async function saveWidget(values) {
  try {
    await chrome.storage.local.set(values);
    note.textContent = 'Настройки сохранены';
  } catch {
    note.textContent = 'Не удалось сохранить настройки';
  }
}
chrome.storage.local.get(Array.from(controls, field => field.id)).then(values => {
  for (const field of controls) {
    const key = field.type === 'checkbox' ? 'checked' : 'value';
    field[key] = values[field.id] ?? field[key];
    field.addEventListener('input', () => {
      const values = { [field.id]: field[key] };
      if (field.id === 'palette') values.widgetColor = field.value;
      void saveWidget(values);
    });
  }
});
document.querySelector('#resetPosition').addEventListener('click', () => saveWidget({ widgetPosition: null }));

const query = document.querySelector('.quick-search input');
const suggestions = document.querySelector('#suggestions');
let pending;
let revision = 0;
function suggest() {
  const version = ++revision;
  clearTimeout(pending);
  suggestions.hidden = true;
  suggestions.replaceChildren();
  const text = query.value.trim();
  if (!text || !document.querySelector('#playback').checked) return;
  pending = setTimeout(async () => {
    const response = await chrome.runtime.sendMessage({type:'browse',query:text,scope:'all',offset:0}).catch(()=>null);
    if (version !== revision || !response?.ok) return;
    for (const item of response.results.slice(0,3)) {
      const link = document.createElement('a');
      link.href = 'library.html?q=' + encodeURIComponent(item.id);
      link.target = '_blank';
      link.rel = 'noopener';
      const title = document.createElement('strong');
      title.textContent = item.title || 'Трек ' + item.id;
      const artist = document.createElement('small');
      artist.textContent = item.artists || item.id;
      link.append(title,artist);
      suggestions.append(link);
    }
    suggestions.hidden = !suggestions.childElementCount;
  },95);
}
query.addEventListener('input',suggest);
document.querySelector('#playback').addEventListener('change',suggest);

const tabs = document.querySelectorAll('.tabs button');
for (const tab of tabs) {
  tab.onclick = () => {
    for (const other of tabs) {
      document.getElementById(other.dataset.page).hidden = other !== tab;
      other.setAttribute('aria-pressed',String(other === tab));
    }
    document.querySelector('.catalog').hidden = tab.dataset.page !== 'music';
  };
}
chrome.storage.onChanged.addListener(changes => {
  if (changes.widgetColor) document.querySelector('#widgetColor').value = changes.widgetColor.newValue;
});

function showRecent(ids) {
  const radar = document.querySelector('#radar');
  radar.hidden = !ids?.length;
  radar.textContent = 'Новые записи · ' + (ids?.length || 0);
}
chrome.storage.local.get('recentIds').then(data => showRecent(data.recentIds));
chrome.storage.onChanged.addListener(changes => {
  if (changes.recentIds) showRecent(changes.recentIds.newValue);
});
