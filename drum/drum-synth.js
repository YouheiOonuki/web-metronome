/**
 * ドラムマシン - drum-synth.js（Web Audio で太鼓の音をその場で作る。録音した音のファイルは使わない）
 *
 * makeKit(ctx, kit, volume) が返す hit(id, time, level, loop, step) を、再生（AudioContext）と WAV の書き出し（OfflineAudioContext）の両方で使う。
 *
 * 標準のキット（hit と makeOutput。全部の音が 1 つの圧縮を通る）:
 * - キック: 正弦波の高さを 150 → 45 Hz に下げ、音量を短く減衰
 * - スネア: ノイズ（ハイパス）＋ 185 Hz の三角波
 * - ハイハット: ノイズを 7 kHz より上に絞って短く（オープンは長く）
 * - クラップ: 帯域を絞ったノイズを 10 ms おきに 3 回
 * - タム: 正弦波の高さを少し下げる
 * - リム: 短い矩形波 2 つ
 * - クラッシュ: ノイズ（ハイパス 5 kHz）を長く
 * - ライド・ベル・チャイナ: drum-voices.js の波形
 *
 * メタルのキット: drum-voices.js の波形（クラップとリムは標準と同じ音）。圧縮は波形ごとに済ませてあり、音どうしで音量を動かさない
 */
(function (root) {
  'use strict';

  function makeNoise(ctx, seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    // 書き出しのたびに同じ音になるよう、決まった種から作る（線形合同法）
    let s = 12345;
    for (let i = 0; i < len; i++) {
      s = (s * 1103515245 + 12345) >>> 0;
      d[i] = (s / 0xffffffff) * 2 - 1;
    }
    return b;
  }

  function env(ctx, dest, time, peak, decay) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + decay);
    g.connect(dest);
    return g;
  }

  function noiseSrc(ctx, noise, time, dur) {
    const n = ctx.createBufferSource();
    n.buffer = noise;
    n.start(time);
    n.stop(time + dur);
    return n;
  }

  function filter(ctx, type, freq, q) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    if (q) f.Q.value = q;
    return f;
  }

  function tone(ctx, dest, type, f0, f1, time, dur, peak) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, time);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, time + dur * 0.6);
    o.connect(env(ctx, dest, time, peak, dur));
    o.start(time);
    o.stop(time + dur + 0.02);
  }

  function hit(ctx, dest, noise, id, time, gain) {
    if (!(gain > 0)) return;
    switch (id) {
      case 'kick':
        tone(ctx, dest, 'sine', 150, 45, time, 0.45, 1.0 * gain);
        break;
      case 'snare': {
        const n = noiseSrc(ctx, noise, time, 0.25);
        n.connect(filter(ctx, 'highpass', 1500)).connect(env(ctx, dest, time, 0.55 * gain, 0.2));
        tone(ctx, dest, 'triangle', 185, 160, time, 0.12, 0.45 * gain);
        break;
      }
      case 'chh': {
        const n = noiseSrc(ctx, noise, time, 0.08);
        n.connect(filter(ctx, 'highpass', 7000)).connect(env(ctx, dest, time, 0.35 * gain, 0.05));
        break;
      }
      case 'ohh': {
        const n = noiseSrc(ctx, noise, time, 0.45);
        n.connect(filter(ctx, 'highpass', 7000)).connect(env(ctx, dest, time, 0.3 * gain, 0.4));
        break;
      }
      case 'clap': {
        for (let k = 0; k < 3; k++) {
          const t = time + k * 0.01;
          const n = noiseSrc(ctx, noise, t, k === 2 ? 0.2 : 0.02);
          n.connect(filter(ctx, 'bandpass', 1200, 1.2)).connect(env(ctx, dest, t, 0.7 * gain, k === 2 ? 0.18 : 0.015));
        }
        break;
      }
      case 'ltom':
        tone(ctx, dest, 'sine', 140, 95, time, 0.4, 0.8 * gain);
        break;
      case 'htom':
        tone(ctx, dest, 'sine', 220, 160, time, 0.3, 0.7 * gain);
        break;
      case 'rim':
        tone(ctx, dest, 'square', 1700, 1700, time, 0.03, 0.18 * gain);
        tone(ctx, dest, 'triangle', 480, 480, time, 0.04, 0.35 * gain);
        break;
      case 'crash': {
        const n = noiseSrc(ctx, noise, time, 1.6);
        n.connect(filter(ctx, 'highpass', 5000)).connect(env(ctx, dest, time, 0.35 * gain, 1.5));
        break;
      }
      default:
        break;
    }
  }

  /** 出力の最後: 圧縮 → 頭を丸める（大きな音が重なっても割れにくく） */
  function makeOutput(ctx, volume) {
    const master = ctx.createGain();
    master.gain.value = volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    const shaper = ctx.createWaveShaper();
    const N = 2049;
    const curve = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 1.2) / Math.tanh(1.2) * 0.95;
    }
    shaper.curve = curve;
    master.connect(comp);
    comp.connect(shaper);
    shaper.connect(ctx.destination);
    return master;
  }

  /** 強・弱の音量（drum-core.js の LEVEL_GAIN と同じ並び） */
  const LEVEL_GAIN = root.DrumCore.LEVEL_GAIN;

  /** 波形を 1 回だけ作って使い回す入れ物 */
  function makeBank(ctx) {
    const cache = {};
    return function (id, level) {
      const key = id + level;
      if (!cache[key]) {
        const d = root.DrumVoices.render(id, level, ctx.sampleRate);
        cache[key] = ctx.createBuffer(1, d.length, ctx.sampleRate);
        cache[key].copyToChannel(d, 0);
      }
      return cache[key];
    };
  }

  function playBuffer(ctx, dest, buffer, time, gain, rate) {
    const n = ctx.createBufferSource();
    n.buffer = buffer;
    n.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    n.connect(g).connect(dest);
    n.start(time);
  }

  /** 標準のキットでも drum-voices.js の波形を使う音 */
  const EXTRA = ['china', 'ride', 'bell'];

  function standardKit(ctx, volume) {
    const out = makeOutput(ctx, volume);
    const noise = makeNoise(ctx, 2);
    const bank = makeBank(ctx);
    return {
      volume: out.gain,
      prepare(ids) { for (const id of ids) if (EXTRA.includes(id)) bank(id, 2); },
      hit(id, time, level) {
        if (EXTRA.includes(id)) playBuffer(ctx, out, bank(id, 2), time, LEVEL_GAIN[level], 1);
        else hit(ctx, out, noise, id, time, LEVEL_GAIN[level]);
      },
    };
  }
  /** 丸める前に受けられる大きさ（1 を超えた分も形を保って丸める） */
  const CLIP_RANGE = 4;

  /** 音量の頭だけを丸める（0.8 までは素通し）。時間の動きが無いので、連打しても音量が揺れない */
  function softClipCurve() {
    const N = 4097;
    const c = new Float32Array(N);
    const K = 0.8;
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1)) * 2 - 1;
      const a = Math.abs(x) * CLIP_RANGE;
      c[i] = Math.sign(x) * (a <= K ? a : K + (0.98 - K) * Math.tanh((a - K) / (0.98 - K)));
    }
    return c;
  }
  /** メタルのキットの音量を標準のキットにそろえる倍率 */
  const METAL_GAIN = 1.5;

  /**
   * 圧縮は drum-voices.js が 1 打ごとの波形にかけてあり、ここでは音どうしを足して頭を丸めるだけ。
   * 全体にかける圧縮を置かないので、速い連打やシンバルでほかの音の音量が動かない
   */
  function metalKit(ctx, volume) {
    const master = ctx.createGain();
    master.gain.value = volume;
    const pre = ctx.createGain();
    pre.gain.value = METAL_GAIN / CLIP_RANGE;
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClipCurve();
    master.connect(pre).connect(shaper).connect(ctx.destination);
    const noise = makeNoise(ctx, 2);
    const bank = makeBank(ctx);
    const has = (id) => root.DrumVoices.VOICE_IDS.includes(id);
    return {
      volume: master.gain,
      prepare(ids) { for (const id of ids) if (has(id)) { bank(id, 1); bank(id, 2); } },
      hit(id, time, level, loop, step) {
        const v = root.DrumVoices.vary(id, loop, step);
        const gain = LEVEL_GAIN[level] * v.gain;
        if (has(id)) playBuffer(ctx, master, bank(id, level), time, gain, v.rate);
        else hit(ctx, master, noise, id, time, gain);
      },
    };
  }

  /** キット（drum-core.js の KITS の id）を作る */
  function makeKit(ctx, kit, volume) {
    return kit === 'metal' ? metalKit(ctx, volume) : standardKit(ctx, volume);
  }

  root.DrumSynth = { makeKit };
})(typeof self !== 'undefined' ? self : this);
