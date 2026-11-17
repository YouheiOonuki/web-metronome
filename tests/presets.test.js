'use strict';
// 曲ごとの設定の登録（presets-core.js と、main.js・drum.js・各ページのつなぎ）のテスト（Q-331）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../presets-core.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const cur = (o = {}) => ({ bpm: 120, beats: 4, unit: 4, groups: '', accents: [3, 1, 1, 1], subdivision: 'quarter', ...o });

test('名前: 登録した時点の設定から「♩=120 4/4」の形で付く。グルーピングがあれば括弧で足す', () => {
  const r = P.addPreset([], cur());
  assert.equal(r.status, 'added');
  assert.equal(r.list[0].name, '♩=120 4/4');
  assert.equal(P.addPreset([], cur({ bpm: 90, beats: 7, unit: 8, groups: '2+2+3', accents: [3, 1, 2, 1, 2, 1, 1] })).list[0].name, '♩=90 7/8（2+2+3）');
});

test('登録: 元の配列は変えず、末尾に足す。同じ設定は 2 つ目を足さず、あるほうの行を返す（名前は見ない）', () => {
  const a = P.addPreset([], cur()).list;
  const b = P.addPreset(a, cur({ bpm: 100 }));
  assert.equal(b.status, 'added');
  assert.equal(b.index, 1);
  assert.equal(a.length, 1, '元の配列は増えない');
  const renamed = P.renamePreset(b.list, 0, '曲A');
  const dup = P.addPreset(renamed, cur());
  assert.equal(dup.status, 'duplicate');
  assert.equal(dup.index, 0);
  assert.equal(dup.list, renamed, '足さない');
  // アクセントや細分化が違えば別の設定
  assert.equal(P.addPreset(renamed, cur({ accents: [3, 2, 1, 1] })).status, 'added');
  assert.equal(P.addPreset(renamed, cur({ subdivision: 'triplet' })).status, 'added');
});

test('上限 30 件: 31 件目は足さない', () => {
  let list = [];
  for (let bpm = 1; bpm <= 30; bpm++) {
    const r = P.addPreset(list, cur({ bpm }));
    assert.equal(r.status, 'added', 'bpm ' + bpm);
    list = r.list;
  }
  assert.equal(list.length, 30);
  const over = P.addPreset(list, cur({ bpm: 200 }));
  assert.equal(over.status, 'full');
  assert.equal(over.list.length, 30);
  assert.equal(P.addPreset(list, cur({ bpm: 5 })).status, 'duplicate', '満杯でも同じ設定は duplicate');
});

test('消す・名前を変える（空にしたら自動の名前に戻る。長い名前は 24 字まで）', () => {
  let list = P.addPreset(P.addPreset([], cur()).list, cur({ bpm: 90 })).list;
  assert.deepEqual(P.removePreset(list, 0).map((p) => p.bpm), [90]);
  assert.equal(list.length, 2, '元は変えない');
  list = P.renamePreset(list, 1, '  春の  曲 ');
  assert.equal(list[1].name, '春の 曲');
  assert.equal(P.renamePreset(list, 1, '   ')[1].name, '♩=90 4/4');
  assert.equal(P.renamePreset(list, 0, 'あ'.repeat(40))[0].name.length, P.MAX_NAME);
});

test('読み込みの正規化: 範囲外は丸め、読めない件・同じ設定の 2 件目・31 件目以降は捨てる。配列でなければ []', () => {
  assert.deepEqual(P.normalizeList(null), []);
  assert.deepEqual(P.normalizeList({ a: 1 }), []);
  assert.deepEqual(P.normalizeList('x'), []);
  const l = P.normalizeList([
    { bpm: 9999, beats: 99, unit: 7, groups: 'x', accents: [9], subdivision: 'zzz', name: '' },
    null, 'a', { beats: 4 }, { bpm: 'abc', beats: 4 },
    { bpm: 500, beats: 16, unit: 4, groups: '', accents: null, subdivision: 'quarter' },   // 1 件目と同じ（丸めたあと）
    { bpm: 100, beats: 7, unit: 8, groups: '2 + 2+3', accents: [3, 1, 2, 1, 2, 1, 1], subdivision: 'offbeat', name: '曲B' },
    { bpm: 100, beats: 7, unit: 8, groups: '2+2+4', accents: [3, 1, 1, 1, 1, 1, 1], subdivision: 'offbeat' },   // 合計が合わないグルーピングは '' に
  ]);
  assert.equal(l.length, 3);
  assert.deepEqual(l[0], { name: '♩=500 16/4', bpm: 500, beats: 16, unit: 4, groups: '', accents: null, subdivision: 'quarter' });
  assert.equal(l[1].groups, '2+2+3');
  assert.equal(l[1].name, '曲B');
  assert.equal(l[2].groups, '');
  const many = Array.from({ length: 50 }, (_, i) => ({ bpm: i + 1, beats: 4 }));
  assert.equal(P.normalizeList(many).length, 30);
});

test('正規化は 2 回かけても変わらない（保存→読み込み→保存）', () => {
  const once = P.normalizeList([cur({ bpm: 77 }), cur({ beats: 5, unit: 8, groups: '3+2', accents: [3, 1, 1, 2, 1] })]);
  assert.deepEqual(P.normalizeList(JSON.parse(JSON.stringify(once))), once);
});

test('main.js は範囲の値（BPM・拍数・分母）を自分で持たず、presets-core.js から読む', () => {
  const m = read('main.js');
  for (const name of ['BPM_MIN', 'BPM_MAX', 'BEATS_MIN', 'BEATS_MAX', 'NOTE_UNITS']) {
    assert.doesNotMatch(m, new RegExp(`\\b${name}\\s*=\\s*[\\d\\[]`), `${name} の数を main.js に書かない`);
  }
  assert.match(m, /const \{ BPM_MIN, BPM_MAX, BEATS_MIN, BEATS_MAX, NOTE_UNITS \} = SettingsPresets;/);
  // 読み込んだ main.js の中で、数が presets-core.js のものと同じ
  const { run } = loadMetronome();
  assert.equal(run('BPM_MIN'), P.BPM_MIN);
  assert.equal(run('BPM_MAX'), P.BPM_MAX);
  assert.equal(run('BEATS_MIN'), P.BEATS_MIN);
  assert.equal(run('BEATS_MAX'), P.BEATS_MAX);
  assert.deepEqual([...run('NOTE_UNITS')], P.NOTE_UNITS);
  // 細分化の名前は、鳴らし方（main.js）と登録の正規化（presets-core.js）で同じ
  const subs = [.../const SUBDIVISIONS = \{([\s\S]*?)\n\};/.exec(m)[1].matchAll(/^\s{2}(\w+):/gm)].map((x) => x[1]);
  assert.deepEqual(subs, P.SUBDIVISIONS);
});

test('ページのつなぎ: 鍵は新しい 1 つ（接頭辞は既存どおり）、今の設定の鍵は変えない、読む順と precache と消すボタン', () => {
  assert.equal(P.PRESETS_KEY, 'web-metronome_presets');
  assert.match(read('main.js'), /const STORAGE_KEY\s*=\s*'metronome-settings';/);
  const idx = read('index.html');
  assert.ok(idx.indexOf('./presets-core.js') !== -1 && idx.indexOf('./presets-core.js') < idx.indexOf('./main.js'), 'main.js より前');
  assert.match(idx, /data-reset-storage="metronome-settings web-metronome_presets"/);
  assert.ok(read('sw.js').includes("'./presets-core.js'"), 'sw.js の precache');
  assert.ok(read('drum/index.html').includes('../presets-core.js'));
  // 押す所は 44px 以上・間 8px 以上
  const css = read('style.css');
  assert.match(css, /\.saved-icon \{[^}]*width: var\(--tap\)/);
  assert.match(css, /\.saved-list \{[^}]*gap: var\(--sp-2\)/);
  assert.match(css, /\.saved-row \{[^}]*gap: var\(--sp-2\)/);
});

// ---- 鳴らしたまま切り替えても拍が飛ばない（main.js を DOM の代用品で動かし、スケジューラーを直接回す） ----
function loadMetronome() {
  const els = new Map();
  const mk = () => {
    const el = {
      textContent: '', value: '', checked: false, hidden: false, disabled: false, children: [], dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      style: {},
      addEventListener() {}, setAttribute() {}, removeAttribute() {}, append() {}, appendChild() {},
      replaceChildren(...c) { el.children = c; },
      closest: () => null, contains: () => false,
    };
    return el;
  };
  const doc = {
    getElementById(id) { if (!els.has(id)) els.set(id, mk()); return els.get(id); },
    querySelectorAll: () => [],
    createElement: mk,
    addEventListener() {},
    activeElement: null,
    documentElement: { lang: 'ja' },
  };
  const store = new Map();
  const ctx = {
    document: doc, navigator: {}, performance: { now: () => 0 },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    console, addEventListener() {},
  };
  ctx.window = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('presets-core.js'), ctx);
  vm.runInContext(read('main.js'), ctx);
  return { ctx, run: (code) => vm.runInContext(code, ctx) };
}

test('鳴らしたまま登録した設定に切り替えても、拍が飛ばない・重ならない（BPM・拍子の切り替えと同じ道）', () => {
  const { run } = loadMetronome();
  // 音は鳴らさず、鳴らす予定の時刻だけ記録する。時計は AudioContext の代わりに手で進める
  run(`
    var __clicks = [];
    var __now = 0;
    playVoice = (time, level) => __clicks.push({ time, level, beat: beatIndex });
    audioCtx = { get currentTime() { return __now; }, state: 'running' };
    ensureAudio = () => audioCtx;
    runGain = { gain: {}, connect() {} };
    nextNoteTime = 0.06; beatIndex = 0; subIndex = 0; barCount = 0; isPlaying = true;
    settings.bpm = 120; settings.beats = 4; settings.unit = 4; settings.groups = ''; settings.accents = [3,1,1,1]; settings.subdivision = 'quarter';
    var __step = (sec) => { const end = __now + sec; while (__now < end) { __now += 0.025; scheduler(); } };
    var __saved = [
      { name: 'a', bpm: 120, beats: 3, unit: 4, groups: '', accents: [3, 1, 1], subdivision: 'quarter' },
      { name: 'b', bpm: 90, beats: 7, unit: 8, groups: '2+2+3', accents: [3, 1, 2, 1, 2, 1, 1], subdivision: 'quarter' },
    ];
  `);
  run('__step(3.1)');                                   // 4/4・120 で 6 拍ほど
  run('applySavedPreset(__saved[0])');                  // 拍の途中で 3/4 へ（BPM は同じ）
  run('__step(3.1)');
  run('applySavedPreset(__saved[1])');                  // 7/8（2+2+3）・BPM 90 へ
  run('__step(5)');
  run('applySavedPreset(__saved[0])');                  // 戻す
  run('__step(3)');
  const clicks = JSON.parse(run('JSON.stringify(__clicks)'));
  assert.ok(clicks.length > 20, '拍の数: ' + clicks.length);
  const gaps = clicks.slice(1).map((c, i) => +(c.time - clicks[i].time).toFixed(4));
  const ok = new Set([0.5, +(60 / 90).toFixed(4)]);
  for (const g of gaps) assert.ok(ok.has(g), `拍の間隔は 120→0.5 秒か 90→0.6667 秒のどちらか。実際 ${g}`);
  // 拍の番号は 0 から順に進み、小節の長さ（その時の拍数）で 0 に戻る。途中で飛ばない
  const beats = [0];
  for (let i = 1; i < clicks.length; i++) {
    const prev = clicks[i - 1].beat, now = clicks[i].beat;
    assert.ok(now === prev + 1 || now === 0, `拍 ${prev} の次が ${now}`);
    beats.push(now);
  }
  // 切り替え後の 7/8 は 7 拍まで、3/4 は 3 拍まで使う
  assert.ok(Math.max(...beats) >= 6, '7 拍の小節が鳴った');
  assert.equal(run('settings.beats'), 3);
  assert.equal(run('settings.bpm'), 120);
});

test('登録した設定に切り替えると、拍子・アクセント・細分化・BPM が同時に入る', () => {
  const { run } = loadMetronome();
  run(`applySavedPreset({ name: 'x', bpm: 77, beats: 5, unit: 8, groups: '3+2', accents: [3, 0, 1, 2, 1], subdivision: 'triplet' })`);
  assert.equal(run('settings.bpm'), 77);
  assert.equal(run('settings.beats'), 5);
  assert.equal(run('settings.unit'), 8);
  assert.equal(run('settings.groups'), '3+2');
  assert.deepEqual(JSON.parse(run('JSON.stringify(settings.accents)')), [3, 0, 1, 2, 1]);
  assert.equal(run('settings.subdivision'), 'triplet');
  // アクセントの無い登録（読み込みで合わなかったもの）は拍子から作り直す
  run(`applySavedPreset({ name: 'y', bpm: 100, beats: 6, unit: 8, groups: '3+3', accents: null, subdivision: 'quarter' })`);
  assert.deepEqual(JSON.parse(run('JSON.stringify(settings.accents)')), [3, 1, 1, 2, 1, 1]);
});

test('drum の書き出し・読み込み: 同じファイルの形（tool・version・data）に鍵を足し、鍵の無い古いファイルもそのまま読める', () => {
  const d = read('drum/drum.js');
  assert.match(d, /tool: 'web-metronome', version: 1/);
  assert.match(d, /data\[Presets\.PRESETS_KEY\] = saved/);
  // 読み込み側は、鍵が無いとき normalizeList(undefined) → [] で何も書かない
  assert.deepEqual(P.normalizeList(undefined), []);
  assert.match(d, /if \(saved\.length\) \{ try \{ localStorage\.setItem\(Presets\.PRESETS_KEY/);
  // 書き出した data を読み戻すと同じ一覧になる
  const list = P.normalizeList([cur(), cur({ bpm: 90, beats: 7, unit: 8, groups: '2+2+3', accents: [3, 1, 2, 1, 2, 1, 1] })]);
  assert.deepEqual(P.normalizeList(JSON.parse(JSON.stringify({ [P.PRESETS_KEY]: list }))[P.PRESETS_KEY]), list);
});
