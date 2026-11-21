'use strict';
// テンポアップの進み方（trainer-core.js）と、図（main.js の renderTrainerChart）のつなぎのテスト（yorozu-plans QUEUE Q-708・Q-614、D576）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../trainer-core.js');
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
  assert.equal(T.chartAxis(1, far, null).bars, T.MAX_BARS);
});

test('chartAxis: 横の端は着く小節を 16 の倍へ切り上げ、16〜256。縦は今の BPM と目標を内に。hold を渡せば端は変えない', () => {
  assert.equal(T.chartAxis(120, { everyBars: 4, step: 2, target: 120 }, null).bars, 16);   // 1 小節目で着いている
  assert.equal(T.chartAxis(120, { everyBars: 4, step: 2, target: 160 }, null).bars, 96);   // 81 小節目で着く
  assert.equal(T.chartAxis(100, { everyBars: 1, step: 50, target: 150 }, null).bars, 16);  // 2 小節目で着く
  for (const [bpm, everyBars, step, target] of CASES) {
    const ax = T.chartAxis(bpm, { everyBars, step, target }, null);
    assert.ok(ax.bars >= T.MIN_BARS && ax.bars <= T.MAX_BARS && ax.bars % 16 === 0);
    assert.ok(ax.yMin <= Math.min(bpm, target) && ax.yMax >= Math.max(bpm, target));
    assert.ok(ax.yMin >= 0 && ax.ticks.length >= 2 && ax.ticks.length <= 7);
    assert.equal(ax.ticks[0], ax.yMin);
    assert.equal(ax.ticks[ax.ticks.length - 1], ax.yMax);
  }
  const hold = T.chartAxis(120, { everyBars: 4, step: 2, target: 160 }, null);
  assert.equal(T.chartAxis(120, { everyBars: 4, step: 2, target: 165 }, hold), hold);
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
