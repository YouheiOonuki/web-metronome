/**
 * メトロノーム - trainer-core.js（テンポアップの進み方。画面と音に依存しない純関数。node --test でも読む）
 *
 * - nextBpm: 小節の区切りで、今の BPM を step だけ target へ寄せる（main.js の onBarEnd が呼ぶ。式はここ 1 か所）
 * - plan: 1 小節目からの、小節ごとの BPM の並び（nextBpm を everyBars 小節ごとに回すだけ。図の階段の高さ）
 * - arrival・chartAxis: 図の破線の小節と軸の端（main.js の renderTrainerChart が描く）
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
   * 返り: { bars: 横の端の小節, yMin, yMax, yStep, ticks: 縦の目盛りの BPM }
   */
  function chartAxis(bpm, trainer, hold) {
    if (hold) return hold;
    const at = arrival(plan(bpm, trainer, MAX_BARS), trainer.target);
    const bars = at === null ? MAX_BARS : Math.min(MAX_BARS, Math.max(MIN_BARS, Math.ceil(at / BAR_ROUND) * BAR_ROUND));
    const lo = Math.min(bpm, trainer.target), hi = Math.max(bpm, trainer.target);
    const span = Math.max(hi - lo, 10);
    const yStep = Y_STEPS.find((s) => span * 1.3 / s <= 4) || Y_STEPS[Y_STEPS.length - 1];
    const yMin = Math.max(0, Math.floor((lo - span * 0.15) / yStep) * yStep);
    const yMax = Math.ceil((hi + span * 0.15) / yStep) * yStep;
    const ticks = [];
    for (let v = yMin; v <= yMax; v += yStep) ticks.push(v);
    return { bars, yMin, yMax, yStep, ticks };
  }

  return { MIN_BARS, MAX_BARS, nextBpm, plan, arrival, chartAxis };
});
