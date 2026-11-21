'use strict';
// テンポアップの進み方（trainer-core.js）と、図（main.js の renderTrainerChart）のつなぎのテスト（yorozu-plans QUEUE Q-708・Q-614、D576）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../trainer-core.js');
const { BPM_MAX } = require('../presets-core.js');
const { loadMetronome } = require('./load-metronome.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// 式を trainer-core.js へ移す前の main.js の onBarEnd を、同じ入力で回して控えた値（[今の BPM, step, target, 次の BPM]）
const BEFORE = {
  上り: [[100, 2, 160, 102], [60, 5, 120, 65], [1, 50, 500, 51]],
  下り: [[160, 2, 100, 158], [200, 10, 60, 190], [500, 50, 1, 450]],
  着いた後: [[120, 2, 120, 120], [1, 5, 1, 1], [500, 50, 500, 500]],
  '残りが step より小さい': [[159, 2, 160, 160], [103, 5, 100, 100], [470, 50, 500, 500]],
};

test('nextBpm: 移す前の onBarEnd と同じ値（4 通り × 3 つ）', () => {
  for (const [name, rows] of Object.entries(BEFORE)) {
    for (const [bpm, step, target, want] of rows) {
      assert.equal(T.nextBpm(bpm, { everyBars: 4, step, target }), want, `${name} ${bpm} ${step} ${target}`);
    }
  }
});

test('main.js の onBarEnd は nextBpm を呼ぶだけ（式を持たない）。保存は BPM が変わる区切りで 1 回、着いた後は 0 回', () => {
  const m = read('main.js');
  const body = /function onBarEnd\(\) \{([\s\S]*?)\n\}/.exec(m)[1];
  assert.match(body, /TrainerCore\.nextBpm\(/);
  assert.doesNotMatch(body, /Math\.(min|max)\(/);
  const { run } = loadMetronome();
  run(`
    var __saves = 0;
    const __save = saveSettings;
    saveSettings = () => { __saves++; __save(); };
    settings.bpm = 100; settings.trainer = { enabled: true, everyBars: 2, step: 7, target: 120 }; barCount = 0;
  `);
  const seq = [];
  for (let i = 0; i < 10; i++) { run('onBarEnd()'); seq.push(run('settings.bpm')); }
  assert.deepEqual(seq, [100, 107, 107, 114, 114, 120, 120, 120, 120, 120]);
  assert.equal(run('__saves'), 3);
});

// 今の BPM × everyBars × step × 目標 の 12 通り。plan の値と、main.js の onBarEnd を小節ごとに回した BPM が同じ
const CASES = [
  [120, 4, 2, 160], [120, 4, 2, 100], [120, 4, 2, 120], [60, 1, 5, 200],
  [200, 2, 10, 60], [1, 8, 50, 500], [500, 3, 7, 1], [90, 16, 1, 100],
  [150, 4, 3, 151], [80, 64, 50, 400], [300, 1, 1, 299], [100, 5, 4, 113],
];

test('plan: 小節ごとの BPM は、onBarEnd を回した時の BPM と差 0（12 通り）', () => {
  for (const [bpm, everyBars, step, target] of CASES) {
    const tr = { everyBars, step, target };
    const want = T.plan(bpm, tr, 64);
    const { run } = loadMetronome();
    run(`settings.bpm = ${bpm}; settings.trainer = { enabled: true, everyBars: ${everyBars}, step: ${step}, target: ${target} }; barCount = 0;`);
    const got = [];
    for (let bar = 1; bar <= 64; bar++) { got.push(run('settings.bpm')); run('onBarEnd()'); }
    assert.deepEqual(got, want, `${bpm} ${everyBars} ${step} ${target}`);
  }
});

test('arrival: plan で初めて目標になる小節。今の BPM ＝ 目標なら 1、256 小節で着かなければ null', () => {
  for (const [bpm, everyBars, step, target] of CASES) {
    const bars = T.plan(bpm, { everyBars, step, target }, T.MAX_BARS);
    const at = T.arrival(bars, target);
    if (at === null) { assert.ok(!bars.includes(target)); continue; }
    assert.equal(bars[at - 1], target);
    assert.ok(bars.slice(0, at - 1).every((v) => v !== target));
  }
  assert.equal(T.arrival(T.plan(120, { everyBars: 4, step: 2, target: 120 }, 256), 120), 1);
  // 64 小節ごとに 1 BPM: 1 → 500 は 256 小節で着かない
  const far = { everyBars: 64, step: 1, target: 500 };
  assert.equal(T.arrival(T.plan(1, far, T.MAX_BARS), 500), null);
  assert.equal(T.chartAxis(1, far, null, BPM_MAX).bars, T.MAX_BARS);
});

test('chartAxis: 横の端は着く小節を 16 の倍へ切り上げ、16〜256。縦は今の BPM と目標を内に。hold を渡せば端は変えない', () => {
  assert.equal(T.chartAxis(120, { everyBars: 4, step: 2, target: 120 }, null, BPM_MAX).bars, 16);   // 1 小節目で着いている
  assert.equal(T.chartAxis(120, { everyBars: 4, step: 2, target: 160 }, null, BPM_MAX).bars, 96);   // 81 小節目で着く
  assert.equal(T.chartAxis(100, { everyBars: 1, step: 50, target: 150 }, null, BPM_MAX).bars, 16);  // 2 小節目で着く
  for (const [bpm, everyBars, step, target] of CASES) {
    const ax = T.chartAxis(bpm, { everyBars, step, target }, null, BPM_MAX);
    assert.ok(ax.bars >= T.MIN_BARS && ax.bars <= T.MAX_BARS && ax.bars % 16 === 0);
    assert.ok(ax.yMin <= Math.min(bpm, target) && ax.yMax >= Math.max(bpm, target));
    assert.ok(ax.yMin >= 0 && ax.ticks.length >= 2 && ax.ticks.length <= 7);
    assert.equal(ax.ticks[0], ax.yMin);
    assert.equal(ax.ticks[ax.ticks.length - 1], ax.yMax);
  }
  const hold = T.chartAxis(120, { everyBars: 4, step: 2, target: 160 }, null, BPM_MAX);
  assert.equal(T.chartAxis(120, { everyBars: 4, step: 2, target: 165 }, hold, BPM_MAX), hold);
});

test('chartAxis: 縦の上端は BPM の上限を超えない。止めた時も目盛りは yStep の倍だけ（D584、Q-729）', () => {
  // [今の BPM, 目標, yMax, ticks]。Q-729 の前は 60・120 → 500 が 600、300 → 500 が 600、480 → 500 が 510
  const want = [
    [60, 80, 90, [50, 60, 70, 80, 90]],
    [60, 500, 500, [0, 100, 200, 300, 400, 500]],
    [120, 140, 150, [110, 120, 130, 140, 150]],
    [120, 500, 500, [0, 100, 200, 300, 400, 500]],
    [300, 320, 330, [290, 300, 310, 320, 330]],
    [300, 500, 500, [200, 300, 400, 500]],
    [480, 500, 500, [470, 480, 490, 500]],
  ];
  for (const [bpm, target, yMax, ticks] of want) {
    const ax = T.chartAxis(bpm, { everyBars: 4, step: 2, target }, null, BPM_MAX);
    assert.equal(ax.yMax, yMax, `${bpm} → ${target}`);
    assert.deepEqual(ax.ticks, ticks, `${bpm} → ${target}`);
  }
  // 上限が yStep の倍でない時は、上端は上限、目盛りは上限より下の倍まで
  const odd = T.chartAxis(60, { everyBars: 4, step: 2, target: 495 }, null, 497);
  assert.equal(odd.yMax, 497);
  assert.ok(odd.ticks.every((v) => v % odd.yStep === 0 && v <= 497));
  for (let bpm = 1; bpm <= BPM_MAX; bpm += 7) {
    for (const target of [1, 250, BPM_MAX - 3, BPM_MAX]) {
      const ax = T.chartAxis(bpm, { everyBars: 4, step: 2, target }, null, BPM_MAX);
      assert.ok(ax.yMax <= BPM_MAX && ax.yMax >= Math.max(bpm, target), `${bpm} → ${target}`);
    }
  }
});

test('印: 上端を上限で止めても、目標を上限まで動かせる（setTrainerTarget の上は hold の yMax）', () => {
  const { run } = loadMetronome();
  run(`settings.bpm = 60; settings.trainer = { enabled: true, everyBars: 4, step: 2, target: 480 };
    chartHold = TrainerCore.chartAxis(60, settings.trainer, null, BPM_MAX);
    this.Event = function () {};
    trainerTarget.dispatchEvent = () => { settings.trainer.target = Number(trainerTarget.value); };
    setTrainerTarget(BPM_MAX + 50);`);
  assert.equal(run('chartHold.yMax'), BPM_MAX);
  assert.equal(run('settings.trainer.target'), BPM_MAX);
});

test('barLabels: 着く小節の字の箱が端の字の箱と重なる時は、端の字を出さない（D584、Q-729）', () => {
  // main.js と同じ置き方: 小節 b の真ん中 = 76 + (b - 0.5) / 端 × 512、箱の幅 = 桁 × 16 + 8
  const lab = (at, bars) => T.barLabels(at, bars, (b) => 76 + (b - 0.5) / bars * 512, (b) => String(b).length * 16 + 8)
    .map((l) => (l.arrive ? l.bar + '*' : String(l.bar))).join(' ');
  assert.equal(lab(14, 16), '1 16 14*');
  assert.equal(lab(15, 16), '1 15*');         // 15 と 16 の箱が重なる
  assert.equal(lab(16, 16), '1 16*');         // 着く小節が端: 端の字を着く小節の字に
  assert.equal(lab(29, 32), '1 32 29*');
  assert.equal(lab(30, 32), '1 30*');
  assert.equal(lab(31, 32), '1 31*');
  assert.equal(lab(254, 256), '1 254*');
  assert.equal(lab(255, 256), '1 255*');
  assert.equal(lab(256, 256), '1 256*');
  assert.equal(lab(2, 16), '1 16 2*');
  assert.equal(lab(1, 16), '1 16');           // 1 小節目で着いている: 着く小節の字は無い
  assert.equal(lab(null, 256), '1 256');      // 256 小節で着かない
  // どの組でも、出す字の箱どうしは重ならない
  for (const bars of [16, 32, 48, 128, 256]) {
    for (let at = 2; at <= bars; at++) {
      const x = (b) => 76 + (b - 0.5) / bars * 512, w = (b) => String(b).length * 16 + 8;
      const ls = T.barLabels(at, bars, x, w);
      for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
        const a = ls[i].bar, b = ls[j].bar;
        assert.ok(x(a) + w(a) / 2 <= x(b) - w(b) / 2 || x(b) + w(b) / 2 <= x(a) - w(a) / 2, `${at}/${bars}: ${a} と ${b}`);
      }
    }
  }
});

test('図のつなぎ: main.js は上限を chartAxis に渡し、横の字は barLabels で決める（trainer-core.js に上限の値を書かない）', () => {
  const m = read('main.js');
  const body = /function renderTrainerChart\(\) \{([\s\S]*?)\n\}/.exec(m)[1];
  assert.match(body, /TrainerCore\.chartAxis\(start, t, chartHold, BPM_MAX\)/);
  assert.match(body, /TrainerCore\.barLabels\(/);
  assert.doesNotMatch(read('trainer-core.js'), /500/);
});

test('図のつなぎ: 箱はオフの時 hidden、読む順、precache、scheduler の中から描かない', () => {
  const idx = read('index.html');
  assert.match(idx, /<div class="trainer-chart" id="trainerChart" hidden>/);
  assert.ok(idx.indexOf('./trainer-core.js') !== -1 && idx.indexOf('./trainer-core.js') < idx.indexOf('./main.js'), 'main.js より前');
  assert.ok(read('sw.js').includes("'./trainer-core.js'"), 'sw.js の precache');
  const m = read('main.js');
  const sched = /function scheduler\(\) \{([\s\S]*?)\n\}/.exec(m)[1];
  assert.doesNotMatch(sched, /renderTrainerChart/);
  assert.match(/function draw\(\) \{([\s\S]*?)\n\}/.exec(m)[1], /renderTrainerChart\(\)/);
  // オフ（既定）なら描かずに隠す
  const { run } = loadMetronome();
  run('settings.trainer.enabled = false; trainerChart.hidden = false; renderTrainerChart();');
  assert.equal(run('trainerChart.hidden'), true);
});

test('使い方: テンポアップの段の後ろに印の 1 文、更新履歴に 1 行', () => {
  const g = read('guide.html');
  assert.match(g, /だんだん遅くなります。図の印を上下に動かすと、目標の BPM が変わります。<\/p>/);
  assert.match(g, /<li>2026-11-21 テンポアップの進み方を、図で見られるようにしました<\/li>/);
});
