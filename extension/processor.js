'use strict';

let stream;
let source;
let owner;
const spectrum = new Uint8Array(1024);

function stop() {
  source?.disconnect();
  for (const track of stream?.getTracks() || []) track.stop();
  stream = source = owner = null;
}

async function processAudio(message) {
  if (message.action === 'stop') stop();
  if (message.action === 'start') {
    stop();
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:message.streamId}},
        video:false
      });
      yaSound.update(message.settings);
      source = await yaSound.connectStream(stream);
      owner = message.tabId;
      const track = stream.getAudioTracks()[0];
      if (track.readyState !== 'live') throw Error('Нет сигнала вкладки');
      track.onended = () => {
        if (owner !== message.tabId) return;
        stop();
        chrome.runtime.sendMessage({type:'route-ended',tabId:message.tabId}).catch(()=>{});
      };
    } catch (error) {
      stop();
      throw error;
    }
  }
  if (message.action === 'settings') yaSound.update(message.settings);
  yaSound.spectrum(spectrum);
  return {ok:true,tabId:owner,level:Math.max(...spectrum)};
}

chrome.runtime.onMessage.addListener((message,sender,reply) => {
  if (message.target !== 'processor' || sender.id !== chrome.runtime.id || sender.tab) return;
  processAudio(message).then(reply,error=>reply({ok:false,error:error.message}));
  return true;
});
