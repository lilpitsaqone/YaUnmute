'use strict';

// The tab stream and the standalone library share the same processing chain.
const yaSound = (() => {
  const hz = [32,64,125,250,500,1000,2000,4000,8000,16000];
  const presets = {
    'Ровный': [0,0,0,0,0,0,0,0,0,0],
    'Bass Boost': [6,5,4,2,0,0,0,0,0,0],
    Phonk: [5,6,2,-1,-2,0,2,3,2,1],
    Rap: [4,4,2,0,-1,1,3,2,1,0],
    Rock: [3,2,0,-1,1,2,3,2,2,3],
    Electronic: [4,3,0,-2,-1,0,2,3,4,3]
  };
  const defaults = {bands:presets['Ровный'], rate:1, wet:0, compress:false, fade:0};
  let settings = defaults;
  let bypass = false;
  const isSite = location.protocol === 'https:';
  const isProcessor = !isSite && location.pathname === '/processor.html';
  let context, analyser, trim, wet, master, compressor;
  let filters = [];
  let deadline = 0;
  let timer;
  const inputs = new Map();

  function build() {
    context = new AudioContext();
    trim = context.createGain();
    let node = trim;
    filters = hz.map(frequency => {
      const band = context.createBiquadFilter();
      band.type = 'peaking';
      band.frequency.value = frequency;
      band.Q.value = 1.25;
      node.connect(band);
      node = band;
      return band;
    });
    const room = context.createConvolver();
    const length = Math.floor(context.sampleRate * 1.45);
    const impulse = context.createBuffer(2,length,context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i=0; i<length; i++) data[i] = (Math.random()*2-1) * (1-i/length)**3;
    }
    room.buffer = impulse;
    wet = context.createGain();
    compressor = context.createDynamicsCompressor();
    compressor.ratio.value = 4;
    compressor.knee.value = 10;
    master = context.createGain();
    analyser = context.createAnalyser();
    analyser.fftSize = isProcessor ? 2048 : 128;
    if (isProcessor) analyser.smoothingTimeConstant = .25;
    node.connect(room).connect(wet).connect(compressor);
    node.connect(compressor).connect(master).connect(analyser).connect(context.destination);
    apply();
  }
  function apply() {
    if (isSite) {
      window.postMessage({channel:'fk-browser-v1',side:'mixer',type:'rate',
        rate:bypass ? settings.rate : 1, pitch:!(settings.wet && settings.rate < 1), active:bypass},location.origin);
    }
    if (!context) return;
    const fx = bypass ? defaults : settings;
    const set = (param,value) => param.setTargetAtTime(value,context.currentTime,.025);
    filters.forEach((band,i) => set(band.gain,fx.bands[i]));
    set(trim.gain,10 ** (-Math.max(0,...fx.bands)/40));
    set(wet.gain,fx.wet);
    set(compressor.threshold,fx.compress ? -19 : 0);
    for (const media of inputs.keys()) {
      media.defaultPlaybackRate = settings.rate;
      media.playbackRate = settings.rate;
      media.preservesPitch = !(settings.wet && settings.rate < 1);
    }
  }
  function attach(media) {
    if (!context) build();
    if (!inputs.has(media)) {
      const gain = context.createGain();
      context.createMediaElementSource(media).connect(gain).connect(trim);
      inputs.set(media,gain);
      media.addEventListener('play', resume);
      apply();
    }
    resume();
  }
  function resume() {
    if (context?.state === 'suspended') void context.resume();
  }
  function balance(media, level, seconds = 0) {
    const gain = inputs.get(media)?.gain;
    if (!gain) return;
    const now = context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(seconds ? gain.value : level,now);
    if (seconds) gain.linearRampToValueAtTime(level,now+seconds);
  }
  function sleep() {
    clearInterval(timer);
    if (master) master.gain.value = 1;
    if (!deadline || deadline <= Date.now()) return;
    timer = setInterval(() => {
      const remaining = deadline - Date.now();
      if (master) master.gain.value = bypass ? 1 : Math.max(0,Math.min(1,remaining/12000));
      if (remaining > 0) return;
      clearInterval(timer);
      for (const media of inputs.keys()) media.pause();
      if (isSite && bypass) window.postMessage({channel:'fk-browser-v1',side:'mixer',type:'sleep'},location.origin);
      if (master) master.gain.value = 1;
    },250);
  }
  function update(data) {
    if (data.sound) {
      settings = {...defaults,...data.sound};
      apply();
    }
    if ('sleepUntil' in data) {
      deadline = data.sleepUntil;
      sleep();
    }
  }
  if (!isProcessor) {
    chrome.storage.local.get(['sound','sleepUntil']).then(update);
    chrome.storage.onChanged.addListener((changes,area) => {
      if (area !== 'local') return;
      if (changes.sound) update({sound:changes.sound.newValue || defaults});
      if (changes.sleepUntil) update({sleepUntil:changes.sleepUntil.newValue});
    });
  }
  if (isSite) {
    chrome.runtime.onMessage.addListener((msg,sender,reply) => {
      if (sender.id !== chrome.runtime.id || msg?.type !== 'tab-routing') return;
      bypass = msg.active;
      apply();
      reply({ok:true});
    });
  }
  async function connectStream(stream) {
    if (!context) build();
    const source = context.createMediaStreamSource(stream);
    source.connect(trim);
    await context.resume();
    if (context.state !== 'running') throw Error('Нет аудиовыхода');
    return source;
  }
  document.addEventListener('pointerdown',resume,true);
  document.addEventListener('keydown',resume,true);
  return {hz,presets,defaults,attach,balance,connectStream,update,get fade(){return settings.fade;},
    spectrum(buffer){analyser?.getByteFrequencyData(buffer);}};
})();
