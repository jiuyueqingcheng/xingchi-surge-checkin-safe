'use strict';
// Focused offline checks for the optional account-stats lookup added in v1.3.0.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const K = 'xingchi.credentials.v1', L = 'xingchi.lock.v1';
const NOW = Date.UTC(2026, 0, 9, 20, 0);
const cred = (x = {}) => JSON.stringify(Object.assign({version: 1, access_token: 'secret_access', refresh_token: 'secret_refresh', expires_at: NOW + 3600000, blocked: false}, x));
const wrap = (d, status = 200) => ({status, text: JSON.stringify({code: 0, data: d})});
const state = (claimed = false, x = {}) => wrap({enabled: true, claimed_today: claimed, amount: 9, total_count: 7, total_amount: 123.4, ...x});
const ok = (amount = 25) => wrap(Object.assign({amount, status: {enabled: true, claimed_today: true}}));
const stats = (x = {}) => wrap(Object.assign({balance: 564.36, total_actual_cost: 10.64, total_requests: 29}, x));

async function run(queue, store = {[K]: cred()}) {
  const q = queue.slice(), logs = [], calls = [], writes = [];
  let done = 0, finish;
  const finished = new Promise(r => finish = r);
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } }
  const ctx = {
    Date: FakeDate, console: {log: x => logs.push(x)}, $notification: {post: (t, s, b) => logs.push(t + ' | ' + b)},
    $persistentStore: {read: k => store[k] || null, write: (v, k) => { writes.push(k); store[k] = v; return true; }},
    $done: () => { done++; finish(); }, $argument: 'false', $httpClient: {}
  };
  for (const m of ['get', 'post']) ctx.$httpClient[m] = (o, cb) => {
    calls.push({m, url: o.url, auth: (o.headers || {}).Authorization});
    const item = q.shift();
    if (!item) return cb('no fixture', null, null);
    if (item.error) return cb('network', null, null);
    cb(null, {status: item.status, headers: {}}, item.text);
  };
  vm.runInNewContext(fs.readFileSync(ROOT + '/checkin.js', 'utf8'), ctx, {timeout: 2000});
  await Promise.race([finished, new Promise((_, r) => { const t = setTimeout(() => r(Error('missing done')), 2000); t.unref(); })]);
  assert.strictEqual(done, 1);
  const text = logs.join('\n');
  assert(!text.includes('secret_access') && !text.includes('secret_refresh'));
  return {text, calls, q, store};
}

const tests = [];
const test = (n, f) => tests.push([n, f]);
const posts = r => r.calls.filter(c => c.m === 'post' && c.url.endsWith('/user/checkin'));

test('stats timeout: one POST, credentials untouched, balance unknown', async () => {
  const before = cred();
  const r = await run([state(), {error: 1}, ok(25), state(true)], {[K]: before});
  assert(r.text.includes('星驰今日签到已确认'));
  assert(r.text.includes('当前余额：未获取'));
  assert.strictEqual(posts(r).length, 1);
  assert.strictEqual(r.store[K], before);
});

test('stats redirect is not followed and does not refresh', async () => {
  const r = await run([state(), {status: 302, text: ''}, ok(25), state(true)]);
  assert.strictEqual(r.calls.filter(c => c.url.endsWith('/auth/refresh')).length, 0);
  assert.strictEqual(posts(r).length, 1);
  assert(r.text.includes('累计消耗：未获取'));
});

test('stats 401 does not block a normal check-in', async () => {
  const r = await run([state(), {status: 401, text: '{"code":"UNAUTHORIZED"}'}, ok(25), state(true)]);
  assert.strictEqual(posts(r).length, 1);
  assert(!r.text.includes('INTERNAL'));
  assert(r.text.includes('当前余额：未获取'));
});
test('stats 401 keeps credentials byte-identical when no refresh is possible', async () => {
  const before = cred();
  const r = await run([state(), {status: 401, text: '{"code":"UNAUTHORIZED"}'}, ok(25), state(true)], {[K]: before});
  assert.strictEqual(posts(r).length, 1);
  assert.strictEqual(r.store[K], before);
});

test('stats malformed body is ignored', async () => {
  const r = await run([state(true), {status: 200, text: 'not json'}]);
  assert(r.text.includes('当前余额：未获取'));
  assert(!r.text.includes('INTERNAL'));
});

test('stats 401 twice never refreshes twice', async () => {
  const r = await run([state(), {status: 401, text: '{"code":"UNAUTHORIZED","message":"Authorization required"}'}, wrap({access_token: 'newA', refresh_token: 'newR', expires_in: 3600}), {status: 401, text: '{"code":"UNAUTHORIZED","message":"Authorization required"}'}, ok(25), state(true)]);
  assert.strictEqual(r.calls.filter(c => c.url.endsWith('/auth/refresh')).length, 1);
  assert.strictEqual(posts(r).length, 1);
});

test('stats called with Bearer to expected URL only', async () => {
  const r = await run([state(true), stats()]);
  const s = r.calls.filter(c => c.url.endsWith('/usage/dashboard/stats'));
  assert.strictEqual(s.length, 1);
  assert.strictEqual(s[0].auth, 'Bearer secret_access');
});

(async () => {
  let p = 0;
  for (const [n, f] of tests) { try { await f(); console.log('PASS ' + n); p++; } catch (e) { console.error('FAIL ' + n + '\n' + e.stack); process.exitCode = 1; } }
  console.log(`${p}/${tests.length} stats tests passed`);
})();
