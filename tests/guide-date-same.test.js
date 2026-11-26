'use strict';
// 名前を guide-date.test.js から変えた（2026-11-27）: 共通の本体（root の tools/common/guide-date.test.js）は「ページ → 値 1 つ」で比べるが、web-metronome は「値のファイルが無く、同じ根拠を挙げるページどうしの日付が同じ」で比べるので、repo だけの型として残す。
// ページに書いた「最終確認日」のテスト（Q-294、yorozu-plans の QUEUE 2026-11-17 夜 (3)。gakko-keisan の tests/guide-date.test.js と同じ型）。
// この repo には値のファイル（CHECKED を持つ js）が無いので、値の確認日とは比べない。
// 同じ根拠を挙げるページは SAME の組にして、日付が互いに同じかを比べる。相手の無いページは NOT_TIED に理由を書く。
// 日付を書いたページが増えたら、SAME にも NOT_TIED にも無いと落ちる。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
// 同じ根拠（12 平均律の半音の数え方と、長音階・自然的短音階の音の並び）を挙げる組。日付は互いに同じ
const SAME = [['capo/guide.html', 'capo/index.html']];
// 値のファイルが無く、組む相手も無いページ（日付は動かさない）
const NOT_TIED = { 'drum/guide.html': '根拠は General MIDI Level 1 の打楽器の割り当てだけで、値のファイルを持たない' };

const pad = (n) => String(n).padStart(2, '0');
// 「最終確認日」「Last checked」の直後（60 字以内）の日付を全部、ISO にして返す。<time> は datetime と表示も返す
function datesIn(h) {
  const out = [];
  for (const m of h.matchAll(/(?:最終確認日|Last checked)([\s\S]{0,60})/g)) {
    const s = m[1];
    const t = s.match(/^[^<。.]*<time datetime="([^"]*)">([^<]*)<\/time>/);
    if (t) { if (t[1]) out.push({ iso: t[1], shown: t[2] }); continue; }
    const a = s.match(/^[^。<]{0,8}?(\d{4})-(\d{2})-(\d{2})/);
    if (a) { out.push({ iso: `${a[1]}-${a[2]}-${a[3]}` }); continue; }
    const b = s.match(/^[^。<]{0,8}?(\d{4}) ?年 ?(\d{1,2}) ?月 ?(\d{1,2}) ?日/);
    if (b) out.push({ iso: `${b[1]}-${pad(b[2])}-${pad(b[3])}` });
  }
  return out;
}
const shownOk = (iso, shown) => {
  const [y, m, d] = iso.split('-').map(Number);
  const en = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  return [iso, `${y}年${m}月${d}日`, en].includes(shown);
};
const read = (p) => datesIn(fs.readFileSync(path.join(ROOT, p), 'utf8'));
// 今日は日本時間で数える（端末の時刻だと、UTC の端末では日本時間 0〜9 時に 1 日ずれる。Q-505、denki-dai cd694d7 と同じ形）
const jstToday = (ms = Date.now()) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const today = jstToday();

test('今日は日本時間の日付（UTC の 2026-11-18T16:00:00Z は日本時間の 2026-11-19）', () => {
  assert.equal(jstToday(Date.parse('2026-11-18T16:00:00Z')), '2026-11-19');
});

const pages = [];
(function walk(d) {
  for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
    if (['node_modules', '.git', 'tests', 'tools', '.github'].includes(e.name)) continue;
    const p = d ? `${d}/${e.name}` : e.name;
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.html') && read(p).length) pages.push(p);
  }
})('');

test('日付を書いたページは全部 SAME か NOT_TIED にある（増えたらここに足す）', () => {
  assert.deepEqual(pages.sort(), [...SAME.flat(), ...Object.keys(NOT_TIED)].sort());
});

for (const group of SAME) {
  test(`${group.join(' と ')} の最終確認日が互いに同じ`, () => {
    const first = group.map((p) => {
      const ds = read(p);
      assert.ok(ds.length > 0, `${p} に日付が無い`);
      return ds[0].iso;
    });
    for (let i = 1; i < group.length; i++) assert.equal(first[i], first[0], `${group[i]} と ${group[0]} の日付が違う`);
  });
}

for (const p of [...SAME.flat(), ...Object.keys(NOT_TIED)]) {
  test(`${p} の最終確認日が正しい日付で、今日より先でない`, () => {
    const ds = read(p);
    assert.ok(ds.length > 0, `${p} に日付が無い`);
    for (const x of ds) {
      assert.match(x.iso, /^\d{4}-\d{2}-\d{2}$/);
      const [y, m, d] = x.iso.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      assert.equal(dt.toISOString().slice(0, 10), x.iso, `${p}: ${x.iso} は無い日付`);
      assert.ok(x.iso <= today, `${p}: ${x.iso} は今日（${today}）より先`);
      if (x.shown !== undefined) assert.ok(shownOk(x.iso, x.shown), `${p}: datetime ${x.iso} と表示「${x.shown}」が違う`);
    }
  });
}
