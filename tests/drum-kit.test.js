'use strict';
// ドラムマシンのキット: 標準の音が変わらないこと、メタルの波形（帯域・長さ・♩=240 の連打）、ばらつき、共有リンク
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { fakeAudio } = require('./fake-audio.js');
const Core = require('../drum/drum-core.js');
const Voices = require('../drum/drum-voices.js');

globalThis.self = globalThis;   // drum-synth.js は画面用の作り（window に載せる）
globalThis.DrumCore = Core;
globalThis.DrumVoices = Voices;
require('../drum/drum-synth.js');
const Synth = globalThis.DrumSynth;
const RATE = 44100;
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const energy = (x, a = 0, b = x.length) => { let s = 0; for (let i = Math.max(0, a); i < Math.min(b, x.length); i++) s += x[i] * x[i]; return s; };
const db = (r) => 10 * Math.log10(r);

/** [lo, hi) Hz のエネルギー（離散フーリエ変換を 10 Hz おきに） */
function band(x, lo, hi) {
  let e = 0;
  for (let f = lo; f < hi; f += 10) {
    let re = 0, im = 0;
    for (let i = 0; i < x.length; i++) { const a = 2 * Math.PI * f * i / RATE; re += x[i] * Math.cos(a); im += x[i] * Math.sin(a); }
    e += re * re + im * im;
  }
  return e;
}

test('標準のキット: 9 音の作り方・圧縮・ノイズは控えと 1 つも違わない', () => {
  // 控えは、キットを足す前の drum-synth.js（faae0b5）で同じ 18 打を鳴らした記録のハッシュ
  let data;
  const { ctx, log } = fakeAudio();
  const make = ctx.createBuffer;
  ctx.createBuffer = (...a) => { const b = make(...a); data = b.data; return b; };
  const kit = Synth.makeKit(ctx, 'std', 0.576);
  ['crash', 'ohh', 'chh', 'htom', 'ltom', 'clap', 'rim', 'snare', 'kick'].forEach((id, i) => [1, 2].forEach((v) => kit.hit(id, i + v / 2, v, 3, 5)));
  const h = crypto.createHash('sha256').update(JSON.stringify(log)).update(Buffer.from(data.buffer)).digest('hex');
  assert.equal(h, 'fe6a690032c46ede4a40d379770d2e49d3e6dde8764ce28f3bea12cc474778d8');
});

test('メタルのキット: 全体の圧縮を置かない。12 音すべて鳴る', () => {
  const { ctx, log } = fakeAudio();
  const kit = Synth.makeKit(ctx, 'metal', 0.576);
  for (const id of Core.TRACK_IDS) {
    const before = log.length;
    kit.hit(id, 0, 2, 0, 0);
    assert.ok(log.slice(before).some((l) => l[1] === 'start'), id);
  }
  assert.ok(!log.some((l) => l[0].startsWith('comp')));
});

test('ライド・ライドベル・チャイナは標準のキットでも鳴る', () => {
  const { ctx, log } = fakeAudio();
  const kit = Synth.makeKit(ctx, 'std', 0.576);
  for (const id of ['ride', 'bell', 'china']) {
    const before = log.length;
    kit.hit(id, 0, 2, 0, 0);
    assert.ok(log.slice(before).some((l) => l[1] === 'start'), id);
  }
});

test('波形: 同じ引数なら同じ。数でない値・割れ・終わりのプツッが無い', () => {
  for (const id of Voices.VOICE_IDS) for (const level of [1, 2]) for (const rate of [44100, 48000]) {
    const a = Voices.render(id, level, rate);
    assert.deepEqual(a, Voices.render(id, level, rate));
    let m = 0;
    for (const v of a) { assert.ok(Number.isFinite(v)); m = Math.max(m, Math.abs(v)); }
    assert.ok(m > 0.2 && m <= 0.951, `${id} ${m}`);
    assert.ok(Math.abs(a[a.length - 1]) < 1e-3, id);
  }
  assert.equal(Voices.render('constructor', 2, RATE), null);
});

test('メタルのキック: アタック（2〜8 kHz）が全体の 15% より多く、低音は 60〜120 Hz が中心で、300〜600 Hz は 2% 未満', () => {
  const k = Voices.render('kick', 2, RATE);
  const total = band(k, 20, 16000);
  assert.ok(band(k, 2000, 8000) / total > 0.15);
  assert.ok(band(k, 60, 120) > band(k, 120, 300));
  assert.ok(band(k, 300, 600) / total < 0.02);
});

test('メタルのキックとスネア: ♩=240 の 16 分（62.5 ms）で、次の打点の直前までに 18 dB より下がる', () => {
  const gap = Math.round(RATE * 60 / 240 / 4);
  for (const [id, level] of [['kick', 2], ['snare', 1]]) {
    const x = Voices.render(id, level, RATE);
    const head = energy(x, 0, 441) / 441;
    const tail = energy(x, gap - 441, gap) / 441;
    assert.ok(db(head / tail) > 18, `${id} ${db(head / tail)}`);
  }
});

test('ばらつき: 位置だけで決まり、隣の打点と違い、幅の中に収まる', () => {
  assert.deepEqual(Voices.vary('kick', 2, 7), Voices.vary('kick', 2, 7));
  const seen = new Set();
  for (let l = 0; l < 4; l++) for (let i = 0; i < 16; i++) {
    const v = Voices.vary('kick', l, i);
    seen.add(v.gain);
    assert.ok(Math.abs(20 * Math.log10(v.gain)) <= Voices.VARY_DB + 1e-9);
    assert.ok(Math.abs(v.rate - 1) <= Voices.VARY_RATE + 1e-9);
  }
  assert.equal(seen.size, 64);
});

test('キットの値: 知らない値は標準に直す。見本を読み込んでもキットはそのまま', () => {
  assert.equal(Core.normalizeState(null).kit, 'std');
  for (const bad of ['constructor', '__proto__', 'x', 1, null]) assert.equal(Core.normalizeState({ kit: bad }).kit, 'std');
  const m = Core.normalizeState({ kit: 'metal' });
  assert.equal(m.kit, 'metal');
  assert.equal(Core.applyPreset(m, 'seven8').kit, 'metal');
});

test('共有リンク: キットの段が無いリンクは標準で開き、標準のリンクの形は変わらない', () => {
  const old = '1-4-4-s16-1-240-q-50~chh:202020202020202~snare:202020202020202~kick:2222222222222222';
  const s = Core.decodeShare(old);
  assert.equal(s.kit, 'std');
  assert.equal(Core.encodeShare(s), old);
  s.kit = 'metal';
  const enc = Core.encodeShare(s);
  assert.equal(enc, old + '~kit:metal');
  assert.deepEqual(Core.decodeShare(enc), s);
  assert.equal(Core.decodeShare(old + '~kit:constructor').kit, 'std');
});

test('共有リンク: ライド・ライドベル・チャイナの段も運ぶ', () => {
  const s = Core.normalizeState({ kit: 'metal', pattern: { china: [2, 0, 1], ride: [0, 2], bell: [1] } });
  assert.deepEqual(Core.decodeShare(Core.encodeShare(s)).pattern, s.pattern);
});

test('画面: 再生と書き出しが同じ makeKit を使い、読み込む順は芯 → 波形 → 音 → 画面', () => {
  const js = read('drum/drum.js');
  assert.equal((js.match(/Synth\.makeKit\(/g) || []).length, 2);
  const html = read('drum/index.html');
  const at = ['drum-core', 'drum-voices', 'drum-synth', 'drum'].map((n) => html.indexOf(`src="./${n}.js"`));
  assert.ok(at.every((v, i) => v > 0 && (i === 0 || v > at[i - 1])), at.join());
});
