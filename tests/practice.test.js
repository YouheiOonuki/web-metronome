'use strict';
// 練習記録（practice-core.js と main.js のつなぎ）のテスト（yorozu-plans QUEUE Q-2441）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../practice-core.js');
const { loadMetronome } = require('./load-metronome.js');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} 実際 ${a}、期待 ${b}±${tol}`);

/** main.js を動かし、音の時計（__now 秒）と端末の時計（__wall ms）を手で進める */
function player(start = '2026-12-23T20:00:00') {
  const m = loadMetronome();
  m.run(`
    var __now = 0, __wall = new Date('${start}').getTime();
    var __Date = Date;
    Date = class extends __Date { constructor(...a) { if (a.length) super(...a); else super(__wall); } static now() { return __wall; } };
    playVoice = () => {};
    audioCtx = { get currentTime() { return __now; }, state: 'running', destination: {}, createGain: () => ({ gain: { setTargetAtTime() {} }, connect() {}, disconnect() {} }) };
    ensureAudio = () => audioCtx;
    // 音の時計と端末の時計を一緒に進める。tick はタイマーの間隔（秒）
    var __play = (sec, tick = 0.025) => { const n = Math.round(sec / tick); for (let i = 0; i < n; i++) { __now += tick; __wall += tick * 1000; scheduler(); } };
    settings.bpm = 120;
  `);
  const saved = () => JSON.parse(m.store.get(P.LOG_KEY) || '{}');
  return { ...m, saved, rows: () => P.rows(P.normalize(saved())) };
}

test('止めた時に、その日の行に BPM と時間が足される。2 回目は同じ日の行に足す', () => {
  const p = player();
  p.run('startMetronome(); __play(60); stopMetronome();');
  assert.equal(p.rows().length, 1);
  assert.equal(p.rows()[0].day, '2026-12-23');
  assert.equal(p.rows()[0].bpm, 120);
  near(p.rows()[0].sec, 60, 0.05);
  p.run('__wall += 600000; applyBPM(132); startMetronome(); __play(90); stopMetronome();');
  assert.equal(p.rows().length, 1);
  assert.equal(p.rows()[0].bpm, 132, 'いちばん長く鳴らした BPM');
  near(p.rows()[0].sec, 150, 0.1, '止めていた 10 分は入らない');
});

test('鳴らしながら BPM を変えたら、BPM ごとに分けて数える', () => {
  const p = player();
  p.run('startMetronome(); __play(20); applyBPM(140); __play(40); applyBPM(100); __play(30); stopMetronome();');
  const t = p.saved()['2026-12-23'];
  near(t[120], 20, 0.05); near(t[140], 40, 0.05); near(t[100], 30, 0.05);
  assert.equal(p.rows()[0].bpm, 140);
});

test('10 秒未満の再生は残さない。何度くり返しても足されない', () => {
  const p = player();
  p.run('for (let i = 0; i < 5; i++) { startMetronome(); __play(9.5); stopMetronome(); }');
  assert.deepEqual(p.saved(), {});
  p.run('startMetronome(); __play(10.5); stopMetronome();');
  near(p.rows()[0].sec, 10.5, 0.05);
});

test('遅い BPM で止めても、次の拍までの間を先に数えない', () => {
  const p = player();
  p.run('applyBPM(1); startMetronome(); __play(12); stopMetronome();');
  near(p.rows()[0].sec, 12, 0.05);
});

test('鳴らしっぱなし: 最後の操作から 30 分まで。次の操作からまた数える', () => {
  const p = player('2026-12-23T08:00:00');
  p.run('startMetronome(); __play(8 * 3600, 0.1);');
  p.run('stopMetronome();');
  near(p.rows()[0].sec, P.IDLE_SEC, 0.2);
  const q = player('2026-12-23T08:00:00');
  q.run('startMetronome(); __play(3600, 0.1); countPractice(); PracticeLog.touch(practiceRun); __play(600, 0.1); stopMetronome();');
  near(q.rows()[0].sec, P.IDLE_SEC + 600, 0.3);
  // 30 分ごとに操作していれば、長い練習もそのまま残る
  const r = player('2026-12-23T08:00:00');
  r.run('startMetronome(); for (let i = 0; i < 6; i++) { __play(1200, 0.1); countPractice(); PracticeLog.touch(practiceRun); } stopMetronome();');
  near(r.rows()[0].sec, 7200, 0.5);
});

test('操作の受け口: 押す・キー・入力・ページに戻るで touch する', () => {
  const m = read('main.js');
  assert.match(m, /for \(const type of \['pointerdown', 'keydown', 'input'\]\) document\.addEventListener\(type, touched, true\)/);
  assert.match(m, /visibilityState === 'visible'\) \{ touched\(\); renderPractice\(\); \}\s*else savePractice\(\);/);
  assert.match(m, /'pagehide', \(\) => \{ countPractice\(\); savePractice\(\); \}/);
});

test('タブを裏にした時: タイマーが間引かれても音が続く間は数え、音が途切れた分は数えない', () => {
  // タイマーが 0.09 秒ごとに間引かれる: 予定はいつも先に入っていて、途切れない
  const p = player();
  p.run('startMetronome(); __play(120, 0.09); stopMetronome();');
  near(p.rows()[0].sec, 120, 0.2);
  // 1 秒ごと（Worker が使えない時）: 拍が抜けるので、抜けた分は入らない
  const s = player();
  s.run('startMetronome(); __play(120, 1); stopMetronome();');
  assert.ok(s.rows()[0].sec > 30 && s.rows()[0].sec < 100, String(s.rows()[0].sec));
  // 途中で端末がスリープ（1 時間、タイマーが来ない）
  const q = player();
  q.run('startMetronome(); __play(60); __now += 3600; __wall += 3600000; scheduler(); __play(60); stopMetronome();');
  near(q.rows()[0].sec, 120, 0.8);
  // 音の時計が止まる（着信など。端末の時計だけ進む）
  const r = player();
  r.run('startMetronome(); __play(60); for (let i = 0; i < 1000; i++) { __wall += 1000; scheduler(); } __play(60); stopMetronome();');
  near(r.rows()[0].sec, 120, 0.1);
});

test('0 時をまたいだら、前の日と次の日に分かれる。10 秒に満たない側は残さない', () => {
  const p = player('2026-12-31T23:58:00');
  p.run('startMetronome(); __play(300); stopMetronome();');
  const r = p.rows();
  assert.deepEqual(r.map((x) => x.day), ['2026-12-31', '2027-01-01']);
  near(r[0].sec, 120, 0.1); near(r[1].sec, 180, 0.1);
  const q = player('2026-12-31T23:59:00');
  q.run('startMetronome(); __play(65); stopMetronome();');
  assert.deepEqual(q.rows().map((x) => x.day), ['2026-12-31']);
});

test('止めずに閉じても残る: 1 分ごとと、ページを離れる時に保存し、同じ分を 2 回足さない', () => {
  const p = player();
  p.run('startMetronome(); __play(150);');
  near(p.rows()[0].sec, 120, 1, '1 分ごとの保存');
  p.run('countPractice(); savePractice(); savePractice();');
  near(p.rows()[0].sec, 150, 0.1);
  p.run('__play(5); stopMetronome();');
  near(p.rows()[0].sec, 155, 0.1, '保存の後の短い続きも入る');
});

test('別のタブが足した分を消さない。書けない時は次の保存まで持っておく', () => {
  const p = player();
  p.run('startMetronome(); __play(30);');
  p.store.set(P.LOG_KEY, JSON.stringify({ '2026-12-22': { 100: 600 }, '2026-12-23': { 120: 100 } }));
  p.run('var __set = localStorage.setItem; localStorage.setItem = () => { throw new Error("full"); }; savePractice(); localStorage.setItem = __set; stopMetronome();');
  assert.equal(p.rows().length, 2);
  near(p.rows()[1].sec, 130, 0.1);
});

test('音量 0 の間は数えない。無音小節は数える', () => {
  const p = player();
  p.run('settings.volume = 0; startMetronome(); __play(60); settings.volume = 0.8; __play(20); stopMetronome();');
  near(p.rows()[0].sec, 20, 0.05);
  const q = player();
  q.run('settings.gap = { enabled: true, playBars: 1, muteBars: 3 }; startMetronome(); __play(60); stopMetronome();');
  near(q.rows()[0].sec, 60, 0.05);
});

test('normalize: 読めない日・BPM・秒は捨てる', () => {
  assert.deepEqual(P.normalize(null), {});
  assert.deepEqual(P.normalize([1]), {});
  assert.deepEqual(P.normalize({
    '2026-12-23': { 120: 60, 0: 5, 501: 5, x: 5, 90: '9', 80: -1, 70: null },
    '2026-02-30': { 120: 60 }, '2026-13-01': { 120: 60 }, abc: { 120: 60 }, '2026-12-22': {}, '2026-12-21': null,
  }), { '2026-12-23': { 120: 60 } });
});

test('totals: 今週は月曜から。日曜は前の月曜から数える', () => {
  const list = P.rows({ '2026-12-20': { 100: 1 }, '2026-12-21': { 100: 10 }, '2026-12-23': { 100: 100 }, '2026-12-27': { 100: 1000 } });
  assert.deepEqual(P.totals(list, '2026-12-23'), { today: 100, week: 110, all: 1111 });
  assert.deepEqual(P.totals(list, '2026-12-27'), { today: 1000, week: 1110, all: 1111 });
  assert.deepEqual(P.totals(list, '2026-12-28'), { today: 0, week: 0, all: 1111 });
  assert.deepEqual(P.totals(list, '2026-12-20'), { today: 1, week: 1, all: 1111 });
});

test('字の形: 時間・日付・CSV', () => {
  assert.deepEqual([0, 45.9, 60, 3599, 3600, 3900].map(P.formatTime), ['0分', '45秒', '1分', '59分', '1時間', '1時間5分']);
  assert.equal(P.formatDay('2026-12-23', '2026-12-31'), '12/23（水）');
  assert.equal(P.formatDay('2026-12-23', '2027-01-01'), '2026/12/23（水）');
  assert.equal(P.toCsv(P.rows({ '2026-12-23': { 120: 3700.6, 90: 5 }, '2026-12-22': { 90: 12 } })),
    '\uFEFF日付,BPM,時間\r\n2026-12-22,90,0:00:12\r\n2026-12-23,120,1:01:45\r\n');
});

test('同じ長さなら速いほうの BPM', () => {
  assert.equal(P.rows({ '2026-12-23': { 120: 60, 130: 60, 90: 60 } })[0].bpm, 130);
});

test('軸: どの値も目盛りの間に入り、目盛りは 2〜5 本', () => {
  for (const v of [[120], [1], [500], [1, 500], [118, 123], [60, 92, 131], [99, 201]]) {
    const a = P.tempoAxis(v);
    assert.ok(a.min <= Math.min(...v) && a.max >= Math.max(...v) && a.max > a.min, String(v));
    assert.ok(a.ticks.length >= 2 && a.ticks.length <= 5, `${v}: ${a.ticks}`);
    assert.equal(a.ticks[a.ticks.length - 1], a.max);
  }
  assert.deepEqual([10, 300, 301, 5400, 86400].map(P.minuteTop), [5, 5, 10, 90, 1440]);
});

test('ページのつなぎ: 読む順・precache・消すボタン・使い方の決まりの数', () => {
  const idx = read('index.html');
  assert.ok(idx.indexOf('./practice-core.js') > 0 && idx.indexOf('./practice-core.js') < idx.indexOf('./main.js'));
  assert.ok(read('sw.js').includes("'./practice-core.js'"));
  assert.match(idx, new RegExp(`data-reset-storage="[^"]*\\b${P.LOG_KEY}"`));
  const g = read('guide.html');
  assert.ok(g.includes(`<code>${P.LOG_KEY}</code>`));
  assert.ok(g.includes(`${P.MIN_SEC} 秒未満の再生`) && g.includes(`${P.IDLE_SEC / 60} 分操作がないと`));
});

test('直近 7 日: 今日までの 7 日を古い順に。鳴らしていない日は 0、7 日より前は入れない（Q-2466）', () => {
  const list = P.rows({ '2026-12-26': { 90: 60 }, '2026-12-27': { 100: 60 }, '2027-01-02': { 120: 600, 110: 30 } });
  assert.deepEqual(P.week(list, '2027-01-02').map((r) => [r.day, r.bpm, r.sec]), [
    ['2026-12-27', 100, 60], ['2026-12-28', 0, 0], ['2026-12-29', 0, 0], ['2026-12-30', 0, 0], ['2026-12-31', 0, 0], ['2027-01-01', 0, 0], ['2027-01-02', 120, 630]]);
  assert.deepEqual(P.week([], '2027-01-02').map((r) => r.bpm), [0, 0, 0, 0, 0, 0, 0]);
});

test('開いた時に見えるのは今週の合計と直近 7 日。全部の行・グラフ・CSV は閉じた「すべての記録」の中（Q-2466）', () => {
  const idx = read('index.html'), log = idx.slice(idx.indexOf('id="practiceLog"'), idx.indexOf('</section>', idx.indexOf('id="practiceLog"')));
  const [top, all] = log.split('<details class="practice-all" id="practiceAll">');
  for (const id of ['practiceWeek', 'practiceDays', 'practiceTempos', 'practiceMinutes']) assert.ok(top.includes(`id="${id}"`), id);
  assert.match(all, /^\s*<summary>すべての記録<\/summary>/);
  for (const id of ['practiceToday', 'practiceTotal', 'practiceChart', 'practiceRows', 'btnPracticeCsv']) assert.ok(all.includes(`id="${id}"`), id);
  assert.match(read('main.js'), /toCsv\(practiceList\(\)\)/);   // 書き出しは全部
});
