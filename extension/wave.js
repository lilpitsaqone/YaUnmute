'use strict';

const wave = document.getElementById('wave');

const heights = [12,22,32,18,8,21,36,56,45,21,12,24,44,74,96,81,62,32,16,32,58,77,66,34,18,26,43,32,17,8,15,28,21,10];
const bars = heights.map(height => {
  const bar = document.createElement('i');
  bar.style.height = height + '%';
  wave.append(bar);
  return bar;
});

let previous = -1;
function showProgress() {
  const player = document.getElementById('audio');
  const ready = Number.isFinite(player.duration) && player.duration > 0;
  const played = ready ? Math.ceil(player.currentTime / player.duration * bars.length) : -1;
  if (played === previous) return;
  previous = played;
  wave.toggleAttribute('data-active', ready);
  bars.forEach((bar, index) => bar.classList.toggle('played', index < played));
}
for (const event of ['timeupdate', 'durationchange', 'emptied']) {
  document.addEventListener(event, showProgress, true);
}
