'use strict';
// Web Audio の代わり: 作ったノード・つなぎ・値の予約を順に書き留める（音の作り方が変わっていないことを比べるため）
function fakeAudio() {
  const log = [];
  let id = 0;
  const param = (name) => {
    const o = {};
    for (const m of ['setValueAtTime', 'exponentialRampToValueAtTime', 'linearRampToValueAtTime', 'setTargetAtTime']) o[m] = (...a) => { log.push([name, m, ...a]); };
    return new Proxy(o, { set(t, k, v) { log.push([name, k, v]); return true; } });
  };
  const node = (type, params) => {
    const name = `${type}${id++}`;
    const t = { name, connect(to) { log.push([name, 'connect', to.name]); return to; }, start(...a) { log.push([name, 'start', ...a]); }, stop(...a) { log.push([name, 'stop', ...a]); } };
    for (const p of params) t[p] = param(`${name}.${p}`);
    return new Proxy(t, { set(o, k, v) { log.push([name, k, v && v.name ? v.name : ArrayBuffer.isView(v) ? Array.from(v) : v]); return true; } });
  };
  const ctx = {
    sampleRate: 44100, destination: { name: 'destination' },
    createGain: () => node('gain', ['gain']),
    createOscillator: () => node('osc', ['frequency']),
    createBiquadFilter: () => node('biquad', ['frequency', 'Q']),
    createBufferSource: () => node('src', ['playbackRate']),
    createDynamicsCompressor: () => node('comp', ['threshold', 'knee', 'ratio', 'attack', 'release']),
    createWaveShaper: () => node('shaper', []),
    createBuffer: (ch, len, rate) => {
      const d = new Float32Array(len);
      const name = `buffer${id++}`;
      log.push([name, ch, len, rate]);
      return { name, getChannelData: () => d, copyToChannel: (x) => d.set(x), data: d };
    },
  };
  return { ctx, log };
}
module.exports = { fakeAudio };
