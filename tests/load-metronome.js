'use strict';
// main.js を DOM の代用品で動かす（node --test から。音は鳴らさず、関数と状態を vm の中で読む）
// presets.test.js（Q-331）から移し、trainer.test.js（Q-708）と 1 つを使う。ファイル名が *.test.js でないので、これ自体はテストとして走らない
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function loadMetronome() {
  const els = new Map();
  const mk = () => {
    const el = {
      textContent: '', value: '', checked: false, hidden: false, disabled: false, children: [], dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      style: {},
      addEventListener() {}, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, append() {}, appendChild() {},
      querySelector: () => mk(), dispatchEvent() {},
      replaceChildren(...c) { el.children = c; },
      closest: () => null, contains: () => false,
    };
    return el;
  };
  const doc = {
    getElementById(id) { if (!els.has(id)) els.set(id, mk()); return els.get(id); },
    querySelectorAll: () => [],
    createElement: mk,
    createElementNS: mk,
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
  vm.runInContext(read('trainer-core.js'), ctx);
  vm.runInContext(read('practice-core.js'), ctx);
  vm.runInContext(read('main.js'), ctx);
  return { ctx, store, run: (code) => vm.runInContext(code, ctx) };
}

module.exports = { loadMetronome };
