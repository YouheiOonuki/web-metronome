'use strict';
// 範囲の数を、HTML の属性と使い方の文で、芯と突き合わせる。芯は変えない側
// HTML の min・max は JS が無くても効く値なので直書きのまま持ち、ここで芯と結ぶ
// - 本体（メトロノーム）: 芯は presets-core.js（Q-366）
// - ドラム・ピアノ: 本体とは別の画面の別の範囲。芯は drum/drum-core.js・piano/piano-core.js の RANGES ほか（Q-417）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../presets-core.js');
const D = require('../drum/drum-core.js');
const N = require('../piano/piano-core.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const INDEX = read('index.html');
const GUIDE = read('guide.html');

function inputAttrs(html, id, where) {
  const tag = html.match(new RegExp(`<input[^>]*\\bid="${id}"[^>]*>`));
  assert.ok(tag, `${where} に #${id} が無い`);
  return (name) => Number((tag[0].match(new RegExp(`\\s${name}="(\\d+)"`)) || [])[1]);
}
function inputRange(id, html = INDEX, where = 'index.html') {
  const attr = inputAttrs(html, id, where);
  return [attr('min'), attr('max')];
}
function optionValues(html, id, where) {
  const sel = html.match(new RegExp(`<select[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</select>`));
  assert.ok(sel, `${where} に #${id} が無い`);
  return [...sel[1].matchAll(/<option(?: value="(\d+)")?>(\d+)?/g)].map((m) => Number(m[1] ?? m[2]));
}
const span = ([lo, hi]) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);

// 文の中の「X〜Y」を、前に置いた語ごとに拾う。見つからなければ落とす（文を書き換えたら、ここも合わせる）
function rangesIn(html, re, where) {
  const found = [...html.matchAll(re)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(found.length > 0, `${where}: ${re} が見つからない`);
  return found;
}

test('HTML の min・max: BPM の入力 3 つは芯の BPM_MIN〜BPM_MAX', () => {
  for (const id of ['bpmSlider', 'bpmInput', 'trainerTarget']) {
    assert.deepEqual(inputRange(id), [P.BPM_MIN, P.BPM_MAX], `#${id}`);
  }
});

test('HTML の分母の選択肢は、芯の NOTE_UNITS と同じ並び', () => {
  const sel = INDEX.match(/<select[^>]*\bid="unitSelect"[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(sel, 'index.html に #unitSelect が無い');
  const values = [...sel[1].matchAll(/<option value="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(values, P.NOTE_UNITS);
});

test('文の中の範囲: BPM は芯の BPM_MIN〜BPM_MAX（使い方・入口の紹介文と構造化データ）', () => {
  const all = [
    ...rangesIn(GUIDE, /BPM（[^）]*）を (\d+)〜(\d+) の範囲/g, 'guide.html'),
    ...rangesIn(INDEX, /BPM (\d+)〜(\d+)/g, 'index.html')
  ];
  assert.equal(all.length, 7, '使い方 1・入口 6（構造化データ・紹介文・description・og・twitter・見出しの下の 1 行）');
  for (const r of all) assert.deepEqual(r, [P.BPM_MIN, P.BPM_MAX]);
});

test('文の中の範囲: 拍数は芯の BEATS_MIN〜BEATS_MAX、分母は NOTE_UNITS（使い方）', () => {
  for (const r of rangesIn(GUIDE, /拍数（(\d+)〜(\d+)）/g, 'guide.html')) assert.deepEqual(r, [P.BEATS_MIN, P.BEATS_MAX]);
  const units = GUIDE.match(/分母（([\d・]+)）/);
  assert.ok(units, 'guide.html に「分母（…）」が無い');
  assert.deepEqual(units[1].split('・').map(Number), P.NOTE_UNITS);
});

// ---- ドラム（drum/）: 芯は drum-core.js の RANGES・DENOMS・WAV_MAX_SECONDS（Q-417） ----
const DRUM = read('drum/index.html');
const DRUM_GUIDE = read('drum/guide.html');

test('ドラム: HTML の min・max は芯の RANGES（BPM・スイング・音量・くり返す回数）', () => {
  assert.deepEqual(D.RANGES.bpm, [D.BPM_MIN, D.BPM_MAX]);
  for (const key of ['bpm', 'swing', 'volume', 'loops']) {
    assert.deepEqual(inputRange(key, DRUM, 'drum/index.html'), D.RANGES[key], `#${key}`);
  }
});

test('ドラム: HTML の選択肢は芯と同じ（分母は DENOMS、小節の数は RANGES.bars）', () => {
  assert.deepEqual(optionValues(DRUM, 'den', 'drum/index.html'), D.DENOMS);
  assert.deepEqual(optionValues(DRUM, 'bars', 'drum/index.html'), span(D.RANGES.bars));
});

test('ドラム: 画面のスイングの「まっすぐ」の数は芯の RANGES.swing の下限', () => {
  const lo = D.RANGES.swing[0];
  assert.match(DRUM, new RegExp(`<output id="swingOut">${lo}%</output>`));
  const straight = DRUM.match(/（(\d+)% でまっすぐ/);
  assert.ok(straight, 'drum/index.html に「% でまっすぐ」が無い');
  assert.equal(Number(straight[1]), lo);
});

test('ドラム: 使い方の文の範囲は芯と同じ（BPM・拍子・分母・小節の数・スイング・WAV の長さ）', () => {
  const one = (re) => {
    const m = DRUM_GUIDE.match(re);
    assert.ok(m, `drum/guide.html: ${re} が見つからない`);
    return m;
  };
  const pair = (re) => { const m = one(re); return [Number(m[1]), Number(m[2])]; };
  assert.deepEqual(pair(/BPM は[^（]*（(\d+)〜(\d+)）/), D.RANGES.bpm);
  assert.deepEqual(pair(/拍子は (\d+)〜(\d+) 拍/), D.RANGES.num);
  assert.deepEqual(one(/分母は ([\d・]+) から/)[1].split('・').map(Number), D.DENOMS);
  assert.deepEqual(pair(/小節の数（(\d+)〜(\d+)）/), D.RANGES.bars);
  assert.deepEqual(pair(/スイング（(\d+)〜(\d+)%）/), D.RANGES.swing);
  assert.equal(Number(one(/WAV は[^。]*?(\d+) 分まで/)[1]) * 60, D.WAV_MAX_SECONDS);
});

test('ドラム: 値を直すのは芯の範囲（範囲の外は端に寄せる。分子の上限を超える拍子は作らない）', () => {
  for (const key of ['num', 'bars', 'bpm', 'swing', 'volume', 'loops', 'midiChannel']) {
    const [lo, hi] = D.RANGES[key];
    assert.equal(D.normalizeState({ [key]: lo - 1 })[key], lo, `${key} の下限`);
    assert.equal(D.normalizeState({ [key]: hi + 1 })[key], hi, `${key} の上限`);
  }
  assert.ok(D.stepsPerBar(D.RANGES.num[1], 4, 'e8') > 0);
  assert.equal(D.stepsPerBar(D.RANGES.num[1] + 1, 4, 'e8'), 0);
});

// ---- ピアノ（piano/）: 芯は piano-core.js の RANGES・DEFAULTS・PHRASE_MAX（Q-417） ----
const PIANO = read('piano/index.html');

test('ピアノ: HTML の min・max は芯の RANGES、value は芯の DEFAULTS', () => {
  for (const key of ['volume', 'bpm']) {
    assert.deepEqual(inputRange(key, PIANO, 'piano/index.html'), N.RANGES[key], `#${key}`);
    assert.equal(inputAttrs(PIANO, key, 'piano/index.html')('value'), N.DEFAULTS[key], `#${key} の value`);
    const [lo, hi] = N.RANGES[key];
    assert.equal(N.normalizeSettings({ [key]: lo - 1 })[key], lo, `${key} の下限`);
    assert.equal(N.normalizeSettings({ [key]: hi + 1 })[key], hi, `${key} の上限`);
  }
});

test('ピアノ: 共有のフレーズの音の数は、画面の文も読み込みの形も芯の PHRASE_MAX', () => {
  const said = [...PIANO.matchAll(/最後(?:の|に弾いた) (\d+) 音まで/g)].map((m) => Number(m[1]));
  assert.equal(said.length, 2, 'ボタンの title と、まだ弾いていないときの文');
  for (const n of said) assert.equal(n, N.PHRASE_MAX);
  const hash = (k) => '#p=' + Array.from({ length: k }, () => '60_3').join('.') + '&v=piano';
  assert.ok(N.decodePhrase(hash(N.PHRASE_MAX)), 'PHRASE_MAX 音は読める');
  assert.equal(N.decodePhrase(hash(N.PHRASE_MAX + 1)), null, 'PHRASE_MAX + 1 音は読まない');
});
