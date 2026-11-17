'use strict';
// 本体（メトロノーム）の範囲の数を、HTML の属性と使い方の文で、芯（presets-core.js）と突き合わせる（Q-366）
// HTML の min・max は JS が無くても効く値なので直書きのまま持ち、ここで芯と結ぶ。芯は変えない側
// drum・piano は別の画面の別の範囲（20〜300・30〜240 ほか）で、本体の数の写しではないので見ない
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../presets-core.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const INDEX = read('index.html');
const GUIDE = read('guide.html');

function inputRange(id) {
  const tag = INDEX.match(new RegExp(`<input[^>]*\\bid="${id}"[^>]*>`));
  assert.ok(tag, `index.html に #${id} が無い`);
  const attr = (name) => Number((tag[0].match(new RegExp(`\\b${name}="(\\d+)"`)) || [])[1]);
  return [attr('min'), attr('max')];
}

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
  assert.equal(all.length, 3, '使い方 1・入口 2（構造化データと紹介文）');
  for (const r of all) assert.deepEqual(r, [P.BPM_MIN, P.BPM_MAX]);
});

test('文の中の範囲: 拍数は芯の BEATS_MIN〜BEATS_MAX、分母は NOTE_UNITS（使い方）', () => {
  for (const r of rangesIn(GUIDE, /拍数（(\d+)〜(\d+)）/g, 'guide.html')) assert.deepEqual(r, [P.BEATS_MIN, P.BEATS_MAX]);
  const units = GUIDE.match(/分母（([\d・]+)）/);
  assert.ok(units, 'guide.html に「分母（…）」が無い');
  assert.deepEqual(units[1].split('・').map(Number), P.NOTE_UNITS);
});
