// sw.js の fetch の受け口: 自分の道（scope）の下の GET だけを受ける（Q-439。ほかの sw.js を持つ repo と同じ判定）
// sw.js を vm で読み、登録された fetch の受け口に要求を渡して、respondWith を呼ぶか（＝受けるか）を見る
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
const ORIGIN = 'https://yorozu-craft.com';
const SCOPE = ORIGIN + '/web-metronome/';

function loadFetchHandler() {
  const handlers = {};
  const self = {
    location: new URL(SCOPE + 'sw.js'),
    registration: { scope: SCOPE },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() },
  };
  const ctx = {
    self, URL, Request: class { constructor(u) { this.url = u; } }, Promise, setTimeout,
    // 受けたときにだけ呼ばれる。ネットワークもキャッシュも呼ばれたら止まらないように、決して返らない Promise にしない
    fetch: () => Promise.reject(new Error('offline')),
    caches: { open: () => Promise.resolve({ match: () => Promise.resolve(undefined), put: () => Promise.resolve() }), keys: () => Promise.resolve([]) },
  };
  vm.runInNewContext(SRC, ctx);
  return handlers.fetch;
}

function takes(url, method = 'GET') {
  const onFetch = loadFetchHandler();
  let took = false;
  onFetch({
    request: { url, method, mode: 'navigate' },
    respondWith: (p) => { took = true; Promise.resolve(p).catch(() => {}); },
    waitUntil: (p) => { Promise.resolve(p).catch(() => {}); },
  });
  return took;
}

test('自分の道の下（入口・drum・piano・capo）の GET は受ける', () => {
  for (const u of [SCOPE, SCOPE + 'index.html', SCOPE + 'drum/', SCOPE + 'piano/index.html', SCOPE + 'capo/capo.js']) {
    assert.equal(takes(u), true, u);
  }
});

test('同じ出どころの別の道（ほかの道具・共通ページ・道の名前が前方一致するだけの道）は受けない', () => {
  for (const u of [ORIGIN + '/', ORIGIN + '/bingo/', ORIGIN + '/about.html', ORIGIN + '/web-metronome-x/']) {
    assert.equal(takes(u), false, u);
  }
});

test('外の出どころと、GET でない要求は受けない', () => {
  assert.equal(takes('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'), false);
  assert.equal(takes('https://static.cloudflareinsights.com/beacon.min.js'), false);
  assert.equal(takes(SCOPE + 'index.html', 'POST'), false);
});
