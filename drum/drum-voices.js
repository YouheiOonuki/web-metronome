/**
 * ドラムマシン - drum-voices.js（メタルのキットと、ライド・ベル・チャイナの波形を計算で作る。録音した音は使わない）
 *
 * render(id, level, rate) が 1 打分の波形（Float32Array）を返す。Web Audio に依存しないので node --test でも測れる。
 * 乱数は音ごとに決まった種から作るので、同じ引数なら毎回同じ波形になる。
 *
 * キックの狙い（2026-12-23 に読んだ解説）:
 * - https://www.nailthemix.com/kick-drum … アタック 2〜8 kHz、低音 60〜100 Hz、200〜500 Hz は控えめ、速い 2 バスでは余韻を短く
 * - https://www.gear4music.com/blog/kick-drum-eq/ … メタルは 300〜600 Hz を削り、2〜4 kHz でビーターのアタックを出す
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DrumVoices = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TAU = Math.PI * 2;

  /** 決まった種の乱数（0 以上 1 未満） */
  function rng(seed) {
    let s = (seed | 0) || 1;
    return function () {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  }

  /** −20 dB までの秒数 → 指数の減衰の 1 サンプルあたりの倍率 */
  function decay(t20, rate) { return Math.exp(-Math.LN10 / (t20 * rate)); }

  /** 2 次のフィルター（Audio EQ Cookbook の式）をその場でかける */
  function filter(buf, rate, type, freq, q) {
    const w = TAU * Math.min(freq, rate * 0.45) / rate;
    const c = Math.cos(w);
    const al = Math.sin(w) / (2 * (q || 0.7071));
    let b0, b1, b2;
    if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
    else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
    else { b0 = al; b1 = 0; b2 = -al; }
    const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i];
      const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      buf[i] = y;
    }
    return buf;
  }

  /** ノイズ → フィルター → 減衰 を out に足す。filters は [種類, 周波数, Q] の並び */
  function addNoise(out, rate, rand, amp, t20, filters, attack) {
    const n = new Float32Array(out.length);
    for (let i = 0; i < n.length; i++) n[i] = rand() * 2 - 1;
    for (const f of filters) filter(n, rate, f[0], f[1], f[2]);
    const k = decay(t20, rate);
    const at = Math.max(1, Math.round((attack || 0.0002) * rate));
    let e = amp;
    for (let i = 0; i < n.length; i++) { out[i] += n[i] * e * Math.min(1, i / at); e *= k; }
  }

  /** 高さが f0 から f1 へ下がる正弦波を out に足す（drop = 下がる速さの時定数・秒） */
  function addTone(out, rate, amp, f0, f1, drop, t20) {
    const k = decay(t20, rate);
    const d = Math.exp(-1 / (drop * rate));
    let ph = 0, e = amp, g = 1;
    for (let i = 0; i < out.length; i++) {
      out[i] += Math.sin(ph) * e;
      ph += TAU * (f1 + (f0 - f1) * g) / rate;
      g *= d; e *= k;
    }
  }

  /** 倍音の並ばない正弦波の束（金物の響き）。高い成分ほど早く消える */
  function addPartials(out, rate, rand, amp, count, lo, hi, t20, tilt, attack) {
    const at = Math.max(1, Math.round((attack || 0.0002) * rate));
    const a0 = amp / Math.sqrt(count);
    for (let p = 0; p < count; p++) {
      const f = lo * Math.pow(hi / lo, (p + rand()) / count);
      if (f > rate * 0.45) continue;
      const w = TAU * f / rate;
      const k = decay(t20 * Math.pow(lo / f, 0.35) * (0.7 + 0.6 * rand()), rate);
      const a = a0 * Math.pow(f / lo, tilt) * (0.5 + rand());
      // 正弦波は漸化式で作る（サンプルごとに sin を呼ばない）
      const ph = TAU * rand();
      const c2 = 2 * Math.cos(w);
      let s1 = Math.sin(ph - w), s2 = Math.sin(ph - 2 * w), e = a;
      for (let i = 0; i < out.length; i++) {
        const s = c2 * s1 - s2;
        s2 = s1; s1 = s;
        out[i] += s * e * (i < at ? i / at : 1);
        e *= k;
      }
    }
  }

  /** 1 打の中だけの圧縮: 5 ms でかかり 50 ms で戻る（アタックは通し、胴の鳴りを抑える） */
  const COMP = { threshold: 0.3, ratio: 4, attack: 0.005, release: 0.05 };
  function compress(buf, rate) {
    const ka = 1 - Math.exp(-1 / (COMP.attack * rate));
    const kr = 1 - Math.exp(-1 / (COMP.release * rate));
    let e = 0;
    for (let i = 0; i < buf.length; i++) {
      const x = Math.abs(buf[i]);
      e += (x - e) * (x > e ? ka : kr);
      if (e > COMP.threshold) buf[i] *= Math.pow(e / COMP.threshold, 1 / COMP.ratio - 1);
    }
    return buf;
  }

  function peakOf(buf) {
    let m = 0;
    for (let i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i]));
    return m;
  }

  /** 圧縮 → 歪み → 山を peak にそろえる → 端を滑らかに切る。どれも 1 打の中で閉じ、前後の打点の影響を受けない */
  function finish(out, rate, drive, peak) {
    const m = peakOf(out);
    for (let i = 0; i < out.length; i++) out[i] /= m;
    compress(out, rate);
    for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * drive);
    const g = peak / peakOf(out);
    const fade = Math.round(0.008 * rate);
    for (let i = 0; i < out.length; i++) out[i] *= g * Math.min(1, (out.length - 1 - i) / fade);
    return out;
  }

  /** 音ごとの作り方。soft = 弱（ゴースト・片手ロールの粒）: アタックと響き線を減らして短く */
  const VOICES = {
    kick: { sec: 0.2, peak: 0.95, make(o, r, rand, soft) {
      addTone(o, r, 1, 210, 62, 0.007, 0.05);
      filter(o, r, 'hp', 35);
      addTone(o, r, soft ? 0.5 : 0.9, 4200, 2700, 0.003, 0.012);
      addNoise(o, r, rand, soft ? 1.8 : 3.4, 0.014, [['bp', 3600, 0.7]]);
      addNoise(o, r, rand, soft ? 0.6 : 1.3, 0.008, [['bp', 6500, 0.9]]);
    }, drive: 1.5 },
    snare: { sec: 0.24, peak: 0.8, make(o, r, rand, soft) {
      addTone(o, r, 0.5, 330, 205, 0.006, soft ? 0.03 : 0.045);
      addTone(o, r, 0.3, 480, 345, 0.005, 0.03);
      addNoise(o, r, rand, soft ? 0.8 : 1.8, 0.012, [['bp', 2600, 0.8]]);
      addNoise(o, r, rand, soft ? 0.7 : 0.9, soft ? 0.035 : 0.06, [['hp', 2200], ['lp', 11000]]);
    }, drive: 1.7 },
    chh: { sec: 0.07, peak: 0.34, make(o, r, rand) {
      addPartials(o, r, rand, 1, 36, 5200, 15000, 0.022, 0);
      addNoise(o, r, rand, 0.7, 0.014, [['hp', 7500]]);
      addNoise(o, r, rand, 1.2, 0.003, [['bp', 4200, 0.8]]);
      filter(o, r, 'hp', 3500);
    }, drive: 1.2 },
    ohh: { sec: 0.6, peak: 0.34, make(o, r, rand) {
      addPartials(o, r, rand, 1, 48, 4200, 15000, 0.26, 0);
      addNoise(o, r, rand, 0.6, 0.18, [['hp', 6500]]);
      addNoise(o, r, rand, 1.0, 0.004, [['bp', 4200, 0.8]]);
      filter(o, r, 'hp', 3000);
    }, drive: 1.2 },
    ride: { sec: 1.4, peak: 0.36, make(o, r, rand) {
      addPartials(o, r, rand, 0.9, 7, 2900, 6400, 0.16, -0.2);
      addPartials(o, r, rand, 0.45, 60, 2200, 13000, 0.6, -0.1, 0.004);
      addNoise(o, r, rand, 1.4, 0.004, [['bp', 5200, 0.8]]);
      filter(o, r, 'hp', 900);
    }, drive: 1.1 },
    bell: { sec: 1.4, peak: 0.4, make(o, r, rand) {
      // ベルは数本の強い成分がはっきり残る。2 本ずつ少しずらして、うなりを出す
      [[1130, 1], [1690, 0.8], [2440, 0.9], [3390, 0.6], [4570, 0.45], [6230, 0.25]].forEach(([f, a], i) => {
        addTone(o, r, a, f, f, 0.01, 0.42 - i * 0.05);
        addTone(o, r, a * 0.5, f * 1.0035, f * 1.0035, 0.01, 0.36 - i * 0.05);
      });
      addPartials(o, r, rand, 0.5, 40, 2500, 12000, 0.35, -0.1);
      addNoise(o, r, rand, 1.6, 0.004, [['bp', 5000, 0.8]]);
    }, drive: 1.2 },
    china: { sec: 1.2, peak: 0.55, make(o, r, rand) {
      addPartials(o, r, rand, 1, 80, 700, 9000, 0.34, 0.05, 0.002);
      addNoise(o, r, rand, 1.3, 0.22, [['bp', 3400, 0.5]], 0.001);
      filter(o, r, 'hp', 500);
    }, drive: 3 },
    crash: { sec: 1.6, peak: 0.55, make(o, r, rand) {
      addPartials(o, r, rand, 1, 90, 1200, 14000, 0.75, 0, 0.001);
      addNoise(o, r, rand, 0.9, 0.3, [['hp', 4000]], 0.001);
      filter(o, r, 'hp', 700);
    }, drive: 1.5 },
    htom: { sec: 0.4, peak: 0.8, make(o, r, rand, soft) {
      addTone(o, r, 1, 260, 155, 0.018, 0.13);
      addNoise(o, r, rand, soft ? 1.8 : 4.5, 0.012, [['bp', 3500, 0.8]]);
    }, drive: 1.4 },
    ltom: { sec: 0.45, peak: 0.85, make(o, r, rand, soft) {
      addTone(o, r, 1, 175, 92, 0.02, 0.15);
      addNoise(o, r, rand, soft ? 1.8 : 4.5, 0.012, [['bp', 3200, 0.8]]);
    }, drive: 1.4 },
  };
  const VOICE_IDS = Object.keys(VOICES);

  /** 文字列と数から 32 bit の値（FNV-1a を混ぜ直したもの） */
  function hash(id, a, b) {
    let h = 2166136261;
    for (const c of `${id}/${a}/${b}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
    return h >>> 0;
  }

  /** 1 打分の波形。level は 2 = 強、1 = 弱（音量はかけない。音色だけが変わる） */
  function render(id, level, rate) {
    if (!VOICE_IDS.includes(id)) return null;
    const v = VOICES[id];
    const out = new Float32Array(Math.round(v.sec * rate));
    v.make(out, rate, rng(hash(id, 0, 0)), level === 1);
    return finish(out, rate, v.drive, v.peak);
  }

  /** 連打のばらつきの幅: 音量 ±0.8 dB、高さ ±1.2% */
  const VARY_DB = 0.8;
  const VARY_RATE = 0.012;

  /** loop 周目の step マス目のばらつき。位置だけで決まるので、再生と書き出しで同じになる */
  function vary(id, loop, step) {
    const r = rng(hash(id, loop, step));
    r();
    return { gain: Math.pow(10, (r() * 2 - 1) * VARY_DB / 20), rate: 1 + (r() * 2 - 1) * VARY_RATE };
  }

  return { VOICE_IDS, VARY_DB, VARY_RATE, render, vary };
});
