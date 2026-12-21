'use strict';
// カポ・移調の画面（capo/capo.js）: 欄が空の間の例。小さな偽の DOM で本物の capo.js を動かす
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../capo/capo-core.js');

const dir = path.join(__dirname, '..', 'capo');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'capo.css'), 'utf8');
const src = fs.readFileSync(path.join(dir, 'capo.js'), 'utf8');
const placeholder = html.match(/<textarea id="text"[^>]*placeholder="([^"]*)"/)[1];

class El {
  constructor() { this.kids = []; this.value = ''; this.hidden = false; this.on = {}; this.cls = new Set(); this.className = ''; }
  get classList() { return { toggle: (c, f) => (f ? this.cls.add(c) : this.cls.delete(c)) }; }
  set textContent(v) { this.kids = v === '' ? [] : [String(v)]; }
  get textContent() { return this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join(''); }
  set innerHTML(v) { this.textContent = v.replace(/<[^>]*>/g, ''); }
  add(o) { this.kids.push(o); }
  appendChild(o) { this.kids.push(o); return o; }
  prepend(o) { this.kids.unshift(o); }
  setAttribute() {}
  scrollIntoView() {}
  addEventListener(t, f) { this.on[t] = f; }
}

function open(hash = '') {
  const els = {};
  const $ = (id) => (els[id] ??= new El());
  $('text').placeholder = placeholder;
  const urls = [];
  const location = { hash, pathname: '/web-metronome/capo/' };
  vm.runInNewContext(src, {
    window: { CapoCore: C }, location, console,
    document: { getElementById: $, createElement: () => new El() },
    history: { replaceState: (a, b, u) => urls.push(u) },
    Option: class extends El { constructor(t, v) { super(); this.textContent = t; this.value = v; } },
    setTimeout: (f) => { f(); return 1; }, clearTimeout() {},
  });
  return {
    $, urls,
    rows: () => $('capoBody').kids.map((tr) => tr.kids.map((td) => td.textContent)),
    type: (v) => { $('text').value = v; $('text').on.input(); },
    isExample: () => $('result').cls.has('is-example') && !$('capoEx').hidden && $('big').textContent.startsWith('例'),
  };
}

test('開いた時点: 例の答えとカポごとの表が「例」の印つきで見える', () => {
  const p = open();
  assert.ok(p.isExample());
  assert.equal(p.$('big').textContent, '例カポなしで F の形（鳴るキー F）');
  assert.equal(p.$('sheet').textContent, 'F B♭ Gm C');
  assert.equal(p.rows().length, C.MAX_CAPO + 1);
  assert.deepEqual(p.rows()[3], ['3', 'D', '4 / 4（いちばん多い）', 'D G Em A']);
});

test('例は欄にも URL（共有リンク）にも入らず、ダイアトニック表のキーも替えない', () => {
  const p = open();
  assert.equal(p.$('text').value, '');
  assert.deepEqual(p.urls, ['/web-metronome/capo/']);
  assert.equal(p.$('dkey').value, '0:major');
  p.$('capo').value = '3'; p.$('capo').on.change();
  assert.ok(p.isExample());
  assert.equal(p.urls.at(-1), '#p=3');
});

test('例は印刷に出ない', () => {
  const print = css.slice(css.lastIndexOf('@media print'));
  assert.match(print, /#capoSection[^{]*\.result\.is-example \{ display: none !important; \}/);
});

test('自分のコードを入れたら替わり、消すと例に戻る', () => {
  const p = open();
  p.type('G D Em C');
  assert.ok(!p.isExample());
  assert.equal(p.$('capoEx').hidden, true);
  assert.equal(p.$('big').textContent, 'カポなしで G の形（鳴るキー G）');
  assert.equal(p.urls.at(-1), '#' + C.encodeState({ text: 'G D Em C' }));
  p.type('');
  assert.ok(p.isExample());
});

test('コードの無い字だけの時は、例でなく「—」', () => {
  const p = open();
  p.type('あいうえお');
  assert.ok(!p.isExample());
  assert.equal(p.$('big').textContent, '—');
  assert.equal(p.$('capoBody').textContent, '—');
});

test('共有リンク（#c=）は、そのコードの答えのまま', () => {
  const s = { text: 'A E F#m D', shift: -2, capo: 3, sheetCapo: 1 };
  const p = open('#' + C.encodeState(s));
  const r = C.compute(s.text, s);
  assert.ok(!p.isExample());
  assert.equal(p.$('text').value, s.text);
  assert.equal(p.$('big').textContent, `カポ 3 で ${r.playKey.en} の形（鳴るキー ${r.soundingKey.en}）`);
  assert.equal(p.$('sheet').textContent, r.playText);
  assert.deepEqual(p.rows().map((x) => x[3]), r.capoTable.map((x) => x.shapes.join(' ')));
  const none = open('#c=' + encodeURIComponent('かしだけ'));
  assert.equal(none.$('big').textContent, '—');
});
