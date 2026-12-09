'use strict';
// Offline model of documented module text substitution, NOT the Surge parser.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'Xingchi.sgmodule'), 'utf8');
const declaration = source.match(/^#!arguments=(.+)$/m)[1];
const defaults = Object.fromEntries(declaration.split(',').map(s => s.split(':')));
function render(overrides = {}) {
  const values = {...defaults, ...overrides};
  return source.replace(/\{\{\{(\w+)\}\}\}/g, (_, key) => {
    assert(Object.hasOwn(values, key), 'undeclared placeholder');
    return values[key];
  });
}
const cron = text => text.match(/cronexp="([^"]+)"/)[1];
const args = text => [...text.matchAll(/ argument="([^"]*)"/g)].map(m => m[1]);
// Test helper only: no such validation is installed into the module or JS.
function validDaily(value) {
  const parts = value.split(' ');
  return parts.length === 5 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1]) &&
    Number(parts[0]) <= 59 && Number(parts[1]) <= 23 && parts.slice(2).join(' ') === '* * *';
}
const tests = [];
function test(name, fn) { tests.push([name, fn]); }
test('three comma-separated parameters with colon defaults', () => {
  assert.strictEqual(declaration, 'capture_enabled:false,checkin_hour:9,checkin_minute:0');
  assert.deepStrictEqual(defaults, {capture_enabled:'false',checkin_hour:'9',checkin_minute:'0'});
});
test('five-field quoted cron template and two independent capture arguments', () => {
  assert.strictEqual(cron(source), '{{{checkin_minute}}} {{{checkin_hour}}} * * *');
  assert.deepStrictEqual(args(source), ['{{{capture_enabled}}}', '{{{capture_enabled}}}']);
  assert(!render().includes('{{{'));
});
for (const [name, overrides, expected] of [
  ['default 09:00', {}, '0 9 * * *'],
  ['midnight 00:00', {checkin_hour:'0',checkin_minute:'0'}, '0 0 * * *'],
  ['last minute 23:59', {checkin_hour:'23',checkin_minute:'59'}, '59 23 * * *'],
  ['custom 18:30', {checkin_hour:'18',checkin_minute:'30'}, '30 18 * * *'],
  ['hour-only override 07:00', {checkin_hour:'7'}, '0 7 * * *'],
  ['minute-only override 09:05', {checkin_minute:'5'}, '5 9 * * *']
]) test(name, () => {
  const rendered = render(overrides);
  assert.strictEqual(cron(rendered), expected);
  assert(validDaily(cron(rendered)));
  assert.deepStrictEqual(args(rendered), ['false','false']);
});
test('capture true/false remains independent for all 1440 daily times', () => {
  for (let h=0;h<24;h++) for (let m=0;m<60;m++) for (const capture of ['false','true']) {
    const rendered = render({checkin_hour:String(h),checkin_minute:String(m),capture_enabled:capture});
    assert.strictEqual(cron(rendered), `${m} ${h} * * *`);
    assert(validDaily(cron(rendered)));
    assert.deepStrictEqual(args(rendered), [capture,capture]);
  }
});
test('invalid times are not normalized or falsely validated by the template', () => {
  for (const values of [{checkin_hour:'24'}, {checkin_hour:'-1'}, {checkin_minute:'60'},
    {checkin_minute:'1.5'}, {checkin_hour:''}, {checkin_hour:'9:00'}, {checkin_minute:'*'}]) {
    assert(!validDaily(cron(render(values))));
    assert.deepStrictEqual(args(render(values)), ['false','false']);
  }
  assert.strictEqual(cron(render({checkin_hour:'24'})), '0 24 * * *');
});
test('fixed script commit, capture declaration, MITM and scheduling options retained', () => {
  const urls = [...source.matchAll(/script-path=([^,\s]+)/g)].map(m=>m[1]);
  // v1.3.0: both scripts must point at the same immutable 40-hex commit, never a tag or branch
  const pinned = [...source.matchAll(/xingchi-surge-checkin-safe@([^/]+)\//g)].map(m=>m[1]);
  assert.strictEqual(pinned.length, 2);
  for (const ref of pinned) assert.match(ref, /^[0-9a-f]{40}$/);
  assert.strictEqual(pinned[0], pinned[1]);
  const base = 'https://cdn.jsdelivr.net/gh/jiuyueqingcheng/xingchi-surge-checkin-safe@' + pinned[0] + '/';
  assert.deepStrictEqual(urls, [base+'checkin.js',base+'capture.js']);
  assert(source.includes('timeout=210, wake-system=1'));
  assert(source.includes('requires-body=true, max-size=262144'));
  for (const capture of ['false','true']) assert(render({capture_enabled:capture}).includes('hostname = %APPEND% xingchiapi.com'));
});
test('pinned script fingerprints match delivered files', () => {
  for (const [file, expected] of Object.entries({
    'capture.js':'704fcd02cab0395cf26ef1fc3fc8bdcf15d7ef1b585f0899ba9f30a021111867',
    'checkin.js':'2e5fb9c37674758bee7deffba5ed6f9cff11e0b5dc4a1da26793fd812e930655',
    'tests/test.js':'d79719f3e5a3b80cc381a8f8e221468cf41d0270a6865c0a1903f9cd1b079ae4'
  })) assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex'), expected);
});
let passed = 0;
for (const [name, fn] of tests) {
  try { fn(); passed++; console.log('PASS module: '+name); }
  catch (e) { console.error('FAIL module: '+name+'\n'+e.stack); process.exitCode=1; }
}
console.log(`${passed}/${tests.length} module tests passed (offline template/cron model; not live Surge)`);
