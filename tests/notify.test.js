'use strict';
// Verify check-in notifications contain the requested account details, and that the optional stats lookup is safe.
const fs = require('fs'), vm = require('vm'), assert = require('assert'), path = require('path');
const ROOT = path.join(__dirname, '..');
const K = 'xingchi.credentials.v1', L = 'xingchi.lock.v1', A = 'xingchi.attempt.v1';
const NOW = Date.UTC(2026, 0, 9, 20, 0); // Shanghai 2026-01-10 04:00
const SECRET = 'SECRET_DO_NOT_LOG';
const cred = (extra = {}) => JSON.stringify(Object.assign({version: 1, access_token: 'secret_access', refresh_token: 'secret_refresh', expires_at: NOW + 3600000, blocked: false}, extra));
const wrap = (d, status = 200) => ({status, text: JSON.stringify({code: 0, data: d})});
const state = (claimed = false, extra = {}) => wrap(Object.assign({enabled: true, claimed_today: claimed, amount: 9, total_count: 7, total_amount: 123.4}, extra));
const stats = (extra = {}) => wrap(Object.assign({balance: 564.36, total_actual_cost: 10.64, today_actual_cost: 0.5, total_requests: 29, total_tokens: 1234}, extra));
const ok = (amount = 25) => wrap({amount, status: {enabled: true, claimed_today: true}});

async function run(queue, config = {}) {
  const store = config.store || {[K]: cred(config.cred || {})};
  const logs = [], calls = [], writes = [];
  const q = queue.slice();
  let done = 0, finish;
  const completed = new Promise(r => finish = r);
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } }
  const context = {
    Date: FakeDate, console: {log: (...a) => logs.push(a.join(' '))},
    $notification: {post: (...a) => logs.push(a.join(' | '))},
    $persistentStore: {read: k => store[k] || null, write: (v, k) => { writes.push(k); store[k] = v; return true; }},
    $done: r => { done++; finish(r); },
    $argument: config.argument === undefined ? 'false' : config.argument,
    $httpClient: {}
  };
  for (const m of ['get', 'post']) context.$httpClient[m] = (opts, cb) => {
    calls.push({method: m, url: opts.url, headers: opts.headers || {}});
    const item = q.shift();
    if (!item) { cb('no fixture', null, null); return; }
    if (item.error) cb(item.error, null, null);
    else cb(null, {status: item.status, headers: {}}, item.text);
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'checkin.js'), 'utf8'), context, {timeout: 2000});
  await Promise.race([completed, new Promise((_, rej) => { const t = setTimeout(() => rej(Error('missing done')), 2000); t.unref(); })]);
  const text = logs.join('\n');
  assert(!text.includes(SECRET));
  assert(!text.includes('secret_access') && !text.includes('secret_refresh'), 'token leaked');
  assert.strictEqual(q.length, 0, 'unused fixtures');
  assert.strictEqual(done, 1);
  return {logs, text, calls, store, writes};
}
const tests = [];
const test = (n, f) => tests.push([n, f]);
const posts = r => r.calls.filter(c => c.method === 'post' && c.url.endsWith('/user/checkin'));

test('成功签到通知包含参考图全部字段', async () => {
  const r = await run([state(), stats(), ok(25), state(true)]);
  for (const s of ['账号：当前账号', '今日奖励：+$25.00', '当前余额：$564.36', '累计消耗：$10.64', '累计调用：29 次', '签到日期：2026-01-10', '累计签到 7 次', '累计领取 $123.40']) assert(r.text.includes(s), 'missing: ' + s);
  assert.strictEqual(posts(r).length, 1);
});

test('统计接口字段缺失时显示未获取，不伪造数值', async () => {
  const r = await run([state(), wrap({}), ok(25), state(true)]);
  assert(r.text.includes('当前余额：未获取'));
  assert(r.text.includes('累计消耗：未获取'));
  assert(r.text.includes('累计调用：未获取'));
  assert(r.text.includes('今日奖励：+$25.00'));
});

test('金额按两位小数显示，不显示原始长小数', async () => {
  const r = await run([state(), stats({balance: 1234.5, total_actual_cost: 0.1 + 0.2, total_requests: 3.6}), ok(25.0000001), state(true)]);
  assert(r.text.includes('当前余额：$1234.50'));
  assert(r.text.includes('累计消耗：$0.30'));
  assert(r.text.includes('累计调用：4 次'));
  assert(!r.text.includes('25.0000001'));
});

test('统计接口超时不影响签到结果', async () => {
  const r = await run([state(), {error: SECRET}, ok(25), state(true)]);
  assert(r.text.includes('星驰今日签到已确认'));
  assert(r.text.includes('当前余额：未获取'));
  assert.strictEqual(posts(r).length, 1);
});

test('统计接口返回错误状态不改变签到结论', async () => {
  const r = await run([state(), {status: 500, text: SECRET}, ok(25), state(true)]);
  assert(r.text.includes('+$25.00'));
  assert.strictEqual(posts(r).length, 1);
});

test('统计请求不发往其他域名且不发送cookie', async () => {
  const r = await run([state(), stats(), ok(25), state(true)]);
  for (const c of r.calls) assert(/^https:\/\/xingchiapi\.com\/api\/v1\//.test(c.url));
  const s = r.calls.find(c => c.url.endsWith('/usage/dashboard/stats'));
  assert(s && s.headers.Authorization.startsWith('Bearer secret_access'));
});

test('已签到通知包含账号与统计但不提交', async () => {
  const r = await run([state(true), stats()]);
  assert.strictEqual(posts(r).length, 0);
  assert(r.text.includes('今日已签到'));
  assert(r.text.includes('$564.36'));
  assert(r.text.includes('累计领取 $123.40'));
});

test('禁用签到通知明确未提交', async () => {
  const r = await run([state(false, {enabled: false}), stats()]);
  assert.strictEqual(posts(r).length, 0);
  assert(r.text.includes('站点未启用签到'));
});

test('防重记录存在时仍显示完整字段且不提交', async () => {
  const r = await run([state(), stats()], {store: {[K]: cred(), [A]: JSON.stringify({day: '2026-01-10'})}});
  assert.strictEqual(posts(r).length, 0);
  assert(r.text.includes('星驰未重复签到'));
  assert(r.text.includes('当前余额：$564.36'));
});

test('未确认通知包含账号、日期与统计', async () => {
  const r = await run([state(), stats(), {error: SECRET}]);
  assert(posts(r).length === 1);
  assert(r.text.includes('星驰签到未确认'));
  assert(r.text.includes('签到日期：2026-01-10'));
  assert(r.text.includes('未获取') === false);
});

test('POST未返回金额时不伪造奖励', async () => {
  const r = await run([state(), stats(), wrap({status: {enabled: true, claimed_today: true}}), state(true)]);
  assert(r.text.includes('今日奖励：已确认（金额未返回）'));
});

test('捕获开关开启时不联网不通知统计', async () => {
  const r = await run([], {argument: 'true'});
  assert.strictEqual(r.calls.length, 0);
  assert(r.text.includes('捕获开关已开启'));
});

test('账号掩码：邮箱与用户名脱敏且不泄露完整地址', async () => {
  const extra = {user: {email: 'kaoyan2026@example.com'}};
  const r1 = await run([state(true), stats()], {cred: extra});
  assert(r1.text.includes('账号：ka***26@example.com'));
  assert(!r1.text.includes('kaoyan2026@example.com'));
  const r2 = await run([state(true), stats()], {cred: {user: {username: 'kaoyanae'}}});
  assert(r2.text.includes('账号：ka***'));
  const r3 = await run([state(true), stats()], {cred: {user: 'garbage'}});
  assert(r3.text.includes('账号：当前账号'));
});

test('多行通知格式可读', async () => {
  const r = await run([state(), stats(), ok(25), state(true)]);
  const body = r.logs.find(x => x.startsWith('星驰今日签到已确认')).split(' | ').slice(2).join(' | ');
  assert(/账号：.*\n今日奖励：.*\n当前余额：.*\n累计消耗：.*\n累计调用：.*\n签到日期：/.test(body));
});

test('统计响应中的错误原文与额外字段不进入通知', async () => {
  const r = await run([state(), wrap({balance: 1, total_actual_cost: 2, total_requests: 3, message: SECRET, email: 'full@example.com'}), ok(25), state(true)]);
  assert(!r.text.includes(SECRET));
  assert(!r.text.includes('full@example.com'));
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('PASS ' + name); passed++; }
    catch (e) { console.error('FAIL ' + name + ' ' + e.stack); process.exitCode = 1; }
  }
  console.log(`${passed}/${tests.length} notification tests passed (offline Node VM; no live login/checkin)`);
})();
