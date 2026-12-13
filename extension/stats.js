'use strict';

function renderTotals(collection) {
  const totals = document.querySelector('#totals');
  const days = collection?.days || {};
  const date = new Date();
  let count = 0;
  totals.replaceChildren();
  for (let i = 1; i <= 30; i++) {
    count += days[date.toLocaleDateString('sv-SE')] || 0;
    date.setDate(date.getDate() - 1);
    const title = {1:'Сегодня', 7:'7 дней', 30:'30 дней'}[i];
    if (!title) continue;
    const stat = document.createElement('div');
    const value = document.createElement('strong');
    value.textContent = count.toLocaleString('ru-RU');
    stat.append(value, title);
    totals.append(stat);
  }
}
chrome.storage.local.get('collection').then(data => renderTotals(data.collection));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.collection) renderTotals(changes.collection.newValue);
});
