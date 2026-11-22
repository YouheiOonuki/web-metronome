'use strict';
// メトロノームの使い方の本文の後ろから、ドラムとピアノの使い方へ 1 行ずつ（本文の中からのリンクが 0 本だった 2 枚。字は行き先の h1。yorozu-plans D886・Q-1105）
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('guide.html の本文の後ろに、ドラムとピアノの使い方へのリンクが 1 行ずつ。字は行き先の h1', () => {
  const g = read('guide.html');
  const faq = g.indexOf('<article id="faq"');
  for (const t of ['drum', 'piano']) {
    const h1 = read(`${t}/guide.html`).match(/<h1>([^<]+)<\/h1>/)[1];
    const line = `<p><a href="./${t}/guide.html">${h1}</a></p>`;
    assert.strictEqual(g.split(line).length - 1, 1, t);
    assert.ok(g.indexOf(line) < faq && g.indexOf(line) > g.indexOf('id="install"'), t + ': 本文（使い方）の最後の節の後ろ');
  }
});
