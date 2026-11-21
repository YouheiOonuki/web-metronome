/**
 * メトロノーム - trainer-core.js（テンポアップの進み方。画面と音に依存しない純関数。node --test でも読む）
 *
 * - nextBpm: 小節の区切りで、今の BPM を step だけ target へ寄せる（main.js の onBarEnd が呼ぶ。式はここ 1 か所）
 * - plan: 1 小節目からの、小節ごとの BPM の並び（nextBpm を everyBars 小節ごとに回すだけ。図の階段の高さ）
 * - arrival・chartAxis・barLabels: 図の破線の小節と軸の端、横の目盛りの字（main.js の renderTrainerChart が描く）
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TrainerCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MIN_BARS = 16;    // 図の横の端の下限（小節）
  const MAX_BARS = 256;   // 図の横の端の上限（小節）。ここまでに目標に着かなければ破線を描かない
  const BAR_ROUND = 16;   // 横の端は、目標に着く小節をこの数の倍へ切り上げる
  const Y_STEPS = [1, 2, 5, 10, 20, 25, 50, 100];   // 縦の目盛りの間（BPM）。4 間以内に収まる最小のもの

  /** 今の BPM を step だけ target へ寄せる（目標が今より遅ければ下げる）。着いていれば同じ値 */
  function nextBpm(bpm, trainer) {
    const { step, target } = trainer;
    if (bpm === target) return bpm;
    return bpm < target ? Math.min(bpm + step, target) : Math.max(bpm - step, target);
  }

  /** 1 小節目から maxBars 小節目までの BPM の並び（[0] が 1 小節目）。everyBars 小節ごとの区切りで nextBpm を回す */
  function plan(bpm, trainer, maxBars) {
    const out = [];
    let cur = bpm;
    for (let bar = 1; bar <= maxBars; bar++) {
      out.push(cur);
      if (bar % trainer.everyBars === 0) cur = nextBpm(cur, trainer);
    }
    return out;
  }

  /** 並びで初めて目標の BPM になる小節（1 から）。今の BPM ＝ 目標なら 1、並びの内で着かなければ null */
  function arrival(bars, target) {
    const i = bars.indexOf(target);
    return i < 0 ? null : i + 1;
  }

  /**
   * 図の軸の端。hold（印にフォーカスが在る間・引いている間の端）を渡せば、端はそのまま返す
   * maxBpm は BPM の上限（main.js が presets-core.js の BPM_MAX を渡す）。縦の上端はこれを超えない（D584）。目盛りは yStep の倍だけ
   * 返り: { bars: 横の端の小節, yMin, yMax, yStep, ticks: 縦の目盛りの BPM }
   */
  function chartAxis(bpm, trainer, hold, maxBpm) {
    if (hold) return hold;
    const at = arrival(plan(bpm, trainer, MAX_BARS), trainer.target);
    const bars = at === null ? MAX_BARS : Math.min(MAX_BARS, Math.max(MIN_BARS, Math.ceil(at / BAR_ROUND) * BAR_ROUND));
    const lo = Math.min(bpm, trainer.target), hi = Math.max(bpm, trainer.target);
    const span = Math.max(hi - lo, 10);
    const yStep = Y_STEPS.find((s) => span * 1.3 / s <= 4) || Y_STEPS[Y_STEPS.length - 1];
    const yMin = Math.max(0, Math.floor((lo - span * 0.15) / yStep) * yStep);
    const yMax = Math.min(Math.ceil((hi + span * 0.15) / yStep) * yStep, maxBpm);
    const ticks = [];
    for (let v = yMin; v <= yMax; v += yStep) ticks.push(v);
    return { bars, yMin, yMax, yStep, ticks };
  }

  /**
   * 横の目盛りの字: 1 小節目と右の端の小節、着く小節（at）。x(b) は小節 b の字の真ん中の x、w(b) はその字の箱の幅
   * 着く小節の字の箱が端の字の箱と重なれば、その端の字を出さない（D584。読み手が知りたいのは着く小節で、端の数は枠）。
   * 着く小節が端の小節なら、端の字を着く小節の字にする（数字を 2 つ並べない）
   * 返り: [{ bar, arrive }]（arrive が true の字を着く小節の字で描く）
   */
  function barLabels(at, bars, x, w) {
    const box = (b) => [x(b) - w(b) / 2, x(b) + w(b) / 2];
    const own = at !== null && at > 1 && at !== bars ? box(at) : null;
    const out = [];
    for (const b of [1, bars]) {
      if (own) {
        const [l, r] = box(b);
        if (l < own[1] && own[0] < r) continue;
      }
      out.push({ bar: b, arrive: b === at && at > 1 });
    }
    if (own) out.push({ bar: at, arrive: true });
    return out;
  }

  return { MIN_BARS, MAX_BARS, nextBpm, plan, arrival, chartAxis, barLabels };
});
