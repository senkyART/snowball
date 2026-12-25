// Tiny synthesised sound effects, so there is nothing to download.
let ac, noise, muted = false;
try { muted = localStorage.getItem('mp_mute') === '1'; } catch {}
export const isMuted = () => muted;
export const setMuted = v => { muted = v; try { localStorage.setItem('mp_mute', v ? '1' : '0'); } catch {} };
export function unlock() {
  ac ||= new (window.AudioContext || window.webkitAudioContext)();
  if (ac.state === 'suspended') ac.resume();
}
function env(node, vol, dur) {
  const g = ac.createGain(); g.gain.setValueAtTime(vol, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + dur);
  node.connect(g).connect(ac.destination);
}
function tone(from, to, dur, type = 'sine', vol = .15) {
  const o = ac.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(from, ac.currentTime); o.frequency.exponentialRampToValueAtTime(to, ac.currentTime + dur);
  env(o, vol, dur); o.start(); o.stop(ac.currentTime + dur);
}
function hiss(freq, dur, vol = .25, type = 'lowpass') {
  if (!noise) { noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = noise; f.type = type; f.frequency.value = freq;
  s.connect(f); env(f, vol, dur); s.start(); s.stop(ac.currentTime + dur);
}
const SOUNDS = {
  throw: () => tone(300, 700, .15, 'sine', .08),
  snow: () => hiss(900, .25),
  splash: () => { hiss(2500, .4, .3, 'bandpass'); tone(500, 120, .2); },
  ouch: () => tone(620, 250, .25, 'square', .07),
  freeze: () => { tone(1800, 2600, .5, 'triangle', .08); tone(1200, 1900, .6, 'sine', .06); },
  point: () => { tone(660, 660, .09, 'triangle'); setTimeout(() => tone(990, 990, .14, 'triangle'), 90); },
  faint: () => tone(500, 60, .9, 'sawtooth', .09),
  win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, f, .22, 'triangle'), i * 130)),
  scoop: () => hiss(500, .15, .12),
  boom: () => { hiss(300, .6, .45); tone(140, 40, .5); },
};
export function play(name) { if (!muted && ac?.state === 'running') SOUNDS[name]?.(); }
