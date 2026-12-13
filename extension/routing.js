'use strict';

const processorUrl = chrome.runtime.getURL('processor.html');
let routeChanges = Promise.resolve();

function processor(action, data = {}) {
  return chrome.runtime.sendMessage({target:'processor',action,...data});
}
async function hasProcessor() {
  const contexts = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[processorUrl]});
  return contexts.length > 0;
}
async function currentOwner() {
  const {audioTab} = await chrome.storage.session.get('audioTab');
  return audioTab;
}
function inform(tabId,active) {
  return chrome.tabs.sendMessage(tabId,{type:'tab-routing',active},{frameId:0});
}
async function disconnectAudio(tabId) {
  const owner = await currentOwner();
  if (tabId !== undefined && owner !== tabId) return;
  if (await hasProcessor()) {
    await processor('stop').catch(()=>{});
    await chrome.offscreen.closeDocument().catch(()=>{});
  }
  await chrome.storage.session.remove('audioTab');
  if (owner !== undefined) await inform(owner,false).catch(()=>{});
}

async function changeAudio(tabId,active) {
  if (!active) {
    await disconnectAudio(tabId);
    return {ok:true};
  }
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active || !musicPage.test(tab.url || '')) throw Error('Откройте расширение на вкладке Яндекс Музыки.');
  if (!(await inform(tabId,false).catch(()=>null))?.ok) throw Error('Обновите страницу Яндекс Музыки и подключите звук снова.');
  await disconnectAudio();
  try {
    await chrome.offscreen.createDocument({
      url:'processor.html',reasons:['USER_MEDIA'],justification:'Обработка звука Яндекс Музыки эквалайзером и вывод в динамики'
    });
    const streamId = await chrome.tabCapture.getMediaStreamId({targetTabId:tabId});
    const settings = await chrome.storage.local.get(['sound','sleepUntil']);
    const result = await processor('start',{tabId,streamId,settings});
    if (!result?.ok) throw Error(result?.error || 'Нет звука вкладки.');
    if (!musicPage.test((await chrome.tabs.get(tabId)).url || '')) throw Error('Вкладка сменилась. Откройте Яндекс Музыку.');
    await chrome.storage.session.set({audioTab:tabId});
    await inform(tabId,true);
    await processor('settings',{settings:await chrome.storage.local.get(['sound','sleepUntil'])});
    return result;
  } catch (error) {
    await disconnectAudio();
    throw error;
  }
}
function queueAudio(tabId,active) {
  const task = routeChanges.then(()=>changeAudio(tabId,active));
  routeChanges = task.catch(()=>{});
  return task;
}

async function audioStatus() {
  const owner = await currentOwner();
  if (owner === undefined) return {ok:true};
  const result = await processor('status').catch(()=>null);
  if (result?.tabId === owner) return result;
  await queueAudio(owner,false);
  return {ok:true};
}

function releaseTab(tabId) {
  currentOwner().then(owner=>{
    if (owner === tabId) void queueAudio(tabId,false);
  });
}
chrome.tabs.onRemoved.addListener(releaseTab);
chrome.tabs.onUpdated.addListener((tabId,change) => {
  if (change.status === 'loading' || change.url && !musicPage.test(change.url)) releaseTab(tabId);
});
chrome.storage.onChanged.addListener((changes,area) => {
  if (area !== 'local' || !(changes.sound || changes.sleepUntil)) return;
  const settings = {};
  if (changes.sound) settings.sound = changes.sound.newValue || {};
  if (changes.sleepUntil) settings.sleepUntil = changes.sleepUntil.newValue || 0;
  currentOwner().then(owner=>{
    if (owner !== undefined) processor('settings',{settings}).catch(()=>releaseTab(owner));
  });
});
