'use strict';
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const K = 'xingchi.credentials.v1', L = 'xingchi.lock.v1', A = 'xingchi.attempt.v1';
const NOW = Date.UTC(2026, 0, 9, 20, 0); // Shanghai Jan 10, UTC Jan 9.
const SECRET = 'SECRET_DO_NOT_LOG';
const creds = (extra = {}) => JSON.stringify(Object.assign({version:1,access_token:SECRET+'access',refresh_token:SECRET+'refresh',expires_at:NOW+3600000,blocked:false}, extra));
const data = (d, status=200) => ({status, text:JSON.stringify({code:0,data:d})});
const state = (claimed=false, enabled=true) => data({enabled,claimed_today:claimed,amount:999});
const rotated = () => data({access_token:SECRET+'newAccess',refresh_token:SECRET+'newRefresh',expires_in:3600});
async function run(file, config={}) {
  const store = config.store || {[K]:creds()}, logs=[], calls=[], writes=[];
  const queue = (config.queue||[]).slice(); let done=0, result, harnessError;
  class FakeDate extends Date { constructor(...a) { super(...(a.length?a:[NOW])); } static now(){return NOW;} }
  let finish;
  const completed = new Promise(r=>finish=r);
  const context = {
    Date:FakeDate, console:{log:(...a)=>logs.push(a.join(' '))},
    $notification:{post:(...a)=>logs.push(a.join(' '))},
    $persistentStore:{read:k=>store[k]||null, write:(v,k)=>{writes.push(k); if(config.failWrite && config.failWrite(k,v,writes))return false;store[k]=v;return true;}},
    $done:r=>{done++;result=r;finish();},
    $request:config.request||{url:'https://xingchiapi.com/api/v1/auth/login',method:'POST'},
    $response:config.response||{status:200,body:JSON.stringify({code:0,data:{access_token:SECRET+'access',refresh_token:SECRET+'refresh',expires_in:3600}})},
    $httpClient:{}
  };
  if (!config.omitArgument) context.$argument = Object.prototype.hasOwnProperty.call(config, 'argument') ? config.argument : (file === 'capture.js' ? 'true' : 'false');
  const touched=[];
  for (const key of (config.forbidGlobals || [])) Object.defineProperty(context, key, {get(){touched.push(key);throw Error('forbidden global');}});
  for(const method of ['get','post'])context.$httpClient[method]=(opts,cb)=>{
    // v1.3.0 adds one optional stats GET; answer it locally so legacy fixtures stay valid.
    if (opts.url.endsWith('/usage/dashboard/stats')) { calls.push({method,...opts}); cb(null,{status:401,headers:{}},JSON.stringify({code:'UNAUTHORIZED'})); return; }
    calls.push({method,...opts}); const item=queue.shift();
    try {
      assert.strictEqual(opts.timeout,30);assert.strictEqual(opts['auto-redirect'],false);assert.strictEqual(opts['auto-cookie'],false);assert.strictEqual(opts.insecure,false);
      assert.match(opts.url,/^https:\/\/xingchiapi\.com\/api\/v1\/(user\/checkin(?:\?timezone=Asia%2FShanghai)?|auth\/refresh|usage\/dashboard\/stats)$/);
      if (method === 'get') assert(opts.url.endsWith('?timezone=Asia%2FShanghai'));
      if (method === 'post' && opts.url.includes('/checkin')) { assert(opts.url.endsWith('/user/checkin')); assert(!('body' in opts)); }
      assert(item,'unexpected request');
      if(item.inspect)item.inspect(opts);
    } catch(e) {harnessError=e;cb('mock assertion',null,null);return;}
    if(item.error)cb(item.error,null,null);else cb(null,{status:item.status,headers:{}},item.text);
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT,file),'utf8'),context,{timeout:1000});
  await Promise.race([completed,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('missing done')),1000);t.unref();})]);
  await Promise.resolve();
  if(harnessError)throw harnessError;
  assert.strictEqual(done,1); assert(!logs.join('\n').includes(SECRET),'secret leaked'); assert.strictEqual(queue.length,0,'unused fixtures');
  assert.deepStrictEqual(touched, [], 'forbidden globals were accessed');
  return {store,logs,calls,writes,result};
}
const tests=[];function test(name,fn){tests.push([name,fn]);}
test('捕获正常登录',async()=>{const r=await run('capture.js',{store:{}});assert(JSON.parse(r.store[K]).refresh_token);assert.deepStrictEqual(JSON.parse(JSON.stringify(r.result)),{});});
test('捕获2FA完成响应',async()=>{const r=await run('capture.js',{store:{},request:{method:'POST',url:'https://xingchiapi.com/api/v1/auth/login/2fa'}});assert(r.store[K]);});
test('忽略尚需2FA响应',async()=>{const r=await run('capture.js',{store:{},response:{status:200,body:JSON.stringify({code:0,data:{requires_2fa:true}})}});assert(!r.store[K]);});
test('捕获refresh轮换',async()=>{const r=await run('capture.js',{request:{method:'POST',url:'https://xingchiapi.com/api/v1/auth/refresh'}});assert(r.logs.some(x=>x.includes('已保存')));});
test('畸形JSON不会保存或泄密',async()=>{const r=await run('capture.js',{store:{},response:{status:200,body:SECRET}});assert(!r.store[K]);});
test('字符串expires_in拒绝',async()=>{const r=await run('capture.js',{store:{},response:{status:200,body:JSON.stringify({code:0,data:{access_token:SECRET,refresh_token:SECRET,expires_in:'3600'}})}});assert(!r.store[K]);});
test('捕获写失败',async()=>{const r=await run('capture.js',{store:{},failWrite:()=>true});assert(!r.store[K]);assert(r.logs.some(x=>x.includes('保存失败')));});
test('捕获匹配域名路径严格限制',async()=>{for(const url of ['https://evil.test/api/v1/auth/login','https://xingchiapi.com/api/v1/auth/login?x=1','https://xingchiapi.com/api/v1/auth/login/extra']){const r=await run('capture.js',{store:{},request:{url,method:'POST'}});assert(!r.store[K]);}});
test('捕获HTTP重定向不保存',async()=>{const r=await run('capture.js',{store:{},response:{status:302,body:SECRET}});assert(!r.store[K]);});
test('运行中禁止捕获覆盖',async()=>{const r=await run('capture.js',{store:{[L]:JSON.stringify({until:NOW+1000})}});assert(!r.store[K]);});
test('已签到仅GET',async()=>{const r=await run('checkin.js',{queue:[state(true)]});assert.strictEqual(r.calls.filter(x=>x.url.includes('/user/checkin')).length,1);assert.strictEqual(r.calls.filter(x=>x.url.endsWith('/user/checkin')).length,0);});
test('禁用签到不POST',async()=>{const r=await run('checkin.js',{queue:[state(false,false)]});assert.strictEqual(r.calls.filter(x=>x.method==='post').length,0);assert.strictEqual(r.calls.filter(x=>x.url.includes('/user/checkin')).length,1);});
test('状态必须严格布尔',async()=>{const r=await run('checkin.js',{queue:[data({enabled:'true',claimed_today:0})]});assert.strictEqual(r.calls.length,1);assert(r.logs.some(x=>x.includes('FORMAT')));});
test('正常签到无体且最终GET确认',async()=>{const r=await run('checkin.js',{queue:[state(),data({amount:3,status:{enabled:true,claimed_today:true}}),state(true)]});const post=r.calls.find(x=>x.method==='post');assert(post);assert(!('body' in post));assert(r.logs.some(x=>x.includes('今日奖励：+$3.00')));assert(!r.logs.join('').includes('999'));});
test('到期刷新并成组保存轮换凭据',async()=>{const r=await run('checkin.js',{store:{[K]:creds({expires_at:NOW})},queue:[rotated(),state(true)]});const c=JSON.parse(r.store[K]);assert(c.refresh_token.endsWith('newRefresh'));assert.strictEqual(c.blocked,false);assert(r.calls[1].headers.Authorization.endsWith('newAccess'));assert(!r.calls[0].headers.Authorization);});
test('GET401只刷新一次',async()=>{const r=await run('checkin.js',{queue:[data({},401),rotated(),data({},401)]});assert.strictEqual(r.calls.filter(x=>x.url.endsWith('/refresh')).length,1);assert(r.logs.some(x=>x.includes('AUTH')));});
test('签到超时仅GET复核',async()=>{const r=await run('checkin.js',{queue:[state(),{error:SECRET},state(true)]});assert.strictEqual(r.calls.filter(x=>x.method==='post').length,1);assert(r.logs.some(x=>x.includes('星驰今日签到已确认')));});
test('结果不确定再次运行不POST',async()=>{const r=await run('checkin.js',{queue:[state(),{error:SECRET},state()]});const r2=await run('checkin.js',{store:r.store,queue:[state()]});assert.strictEqual(r2.calls.filter(x=>x.method==='post').length,0);assert(r2.logs.some(x=>x.includes('未重复提交')));});
test('POST401不得重发，可GET401刷新后复核',async()=>{const r=await run('checkin.js',{queue:[state(),data({},401),data({},401),rotated(),state(true)]});assert.strictEqual(r.calls.filter(x=>x.method==='post'&&x.url.includes('/checkin')).length,1);});
test('刷新超时阻止以后复用旧refresh',async()=>{const r=await run('checkin.js',{store:{[K]:creds({expires_at:NOW})},queue:[{error:SECRET}]});assert(JSON.parse(r.store[K]).blocked);const r2=await run('checkin.js',{store:r.store});assert.strictEqual(r2.calls.length,0);});
test('轮换凭据写失败禁止签到',async()=>{const r=await run('checkin.js',{store:{[K]:creds({expires_at:NOW})},queue:[rotated()],failWrite:(k,v)=>k===K&&v.includes('newRefresh')});assert.strictEqual(r.calls.length,1);assert(JSON.parse(r.store[K]).blocked);});
test('attempt写失败禁止POST',async()=>{const r=await run('checkin.js',{queue:[state()],failWrite:k=>k===A});assert.strictEqual(r.calls.filter(x=>x.method==='post').length,0);});
test('锁写失败禁止联网',async()=>{const r=await run('checkin.js',{failWrite:k=>k===L});assert.strictEqual(r.calls.length,0);});
test('已有运行锁禁止联网',async()=>{const r=await run('checkin.js',{store:{[K]:creds(),[L]:JSON.stringify({owner:'other',until:NOW+1000})}});assert.strictEqual(r.calls.length,0);});
test('GET重定向拒绝不跟随',async()=>{const r=await run('checkin.js',{queue:[data({},302)]});assert.strictEqual(r.calls.length,1);assert(r.logs.some(x=>x.includes('REDIRECT')));});
test('刷新重定向拒绝并冻结凭据',async()=>{const r=await run('checkin.js',{store:{[K]:creds({expires_at:NOW})},queue:[data({},307)]});assert(JSON.parse(r.store[K]).blocked);assert.strictEqual(r.calls.length,1);});
test('POST重定向仅GET复核',async()=>{const r=await run('checkin.js',{queue:[state(),data({},307),state()]});assert.strictEqual(r.calls.filter(x=>!x.url.endsWith('/usage/dashboard/stats')).length,3);assert(r.logs.some(x=>x.includes('尚未确认')));});
test('服务端错误原文不输出',async()=>{const r=await run('checkin.js',{queue:[{status:500,text:SECRET}]});assert(r.logs.some(x=>x.includes('HTTP')));});
test('POST声称成功但最终未签不得报告成功',async()=>{const r=await run('checkin.js',{queue:[state(),data({amount:88,status:{enabled:true,claimed_today:true}}),state()]});assert(!r.logs.join('').includes('数值'));assert(r.logs.some(x=>x.includes('尚未确认')));});
test('最终查询超时不重发并保留防重记录',async()=>{const r=await run('checkin.js',{queue:[state(),{error:SECRET},{error:SECRET}]});assert(r.store[A]);assert(r.logs.some(x=>x.includes('未能确认')));});
test('上海日期防重而非UTC日期',async()=>{const r=await run('checkin.js',{queue:[state(),data({}),state()]});assert.strictEqual(JSON.parse(r.store[A]).day,'2026-01-10');});
test('初始GET超时不POST',async()=>{const r=await run('checkin.js',{queue:[{error:SECRET}]});assert(!r.store[A]);assert.strictEqual(r.calls.length,1);});
test('刷新401冻结凭据要求重新捕获',async()=>{const r=await run('checkin.js',{store:{[K]:creds({expires_at:NOW})},queue:[data({},401)]});assert(JSON.parse(r.store[K]).blocked);});
test('跨日旧attempt允许新的一次提交',async()=>{const r=await run('checkin.js',{store:{[K]:creds(),[A]:JSON.stringify({day:'2026-01-09'})},queue:[state(),data({}),state(true)]});assert.strictEqual(r.calls.filter(x=>x.method==='post').length,1);});
test('捕获损坏锁拒绝覆盖',async()=>{const r=await run('capture.js',{store:{[L]:'{}'}});assert(!r.store[K]);});
test('锁释放失败有明确通知',async()=>{const r=await run('checkin.js',{queue:[state(true)],failWrite:(k,v)=>k===L&&JSON.parse(v).until===0});assert(r.logs.some(x=>x.includes('锁释放失败')));});
const forbiddenCapture=['$request','$response','$persistentStore','$notification','console'];
function inactive(r) { assert.strictEqual(r.calls.length,0);assert.strictEqual(r.writes.length,0); }
test('捕获缺省参数关闭且不读响应存储通知',async()=>{const r=await run('capture.js',{omitArgument:true,forbidGlobals:forbiddenCapture});inactive(r);assert.strictEqual(r.logs.length,0);});
test('捕获false严格零副作用',async()=>{const r=await run('capture.js',{argument:'false',forbidGlobals:forbiddenCapture});inactive(r);assert.strictEqual(r.logs.length,0);});
test('非法参数不会开启捕获或泄露原文',async()=>{for(const argument of ['',true,false,1,0,null,undefined,'TRUE','True',' true','true ','1','yes','capture_enabled=true','{{{capture_enabled}}}',SECRET,{toString(){throw Error(SECRET);}}]){const r=await run('capture.js',{argument,forbidGlobals:forbiddenCapture});inactive(r);assert.strictEqual(r.logs.length,0);}});
test('明确true开启捕获且提示手动关闭不声称自动关闭',async()=>{const r=await run('capture.js',{argument:'true',store:{}});assert.deepStrictEqual(r.writes,[K]);assert(r.logs.some(x=>x.includes('手动将模块参数 capture_enabled 改为 false')));assert(r.logs.some(x=>x.includes('不会自动修改')));});
test('捕获关闭不覆盖旧凭据和防重记录',async()=>{const store={[K]:creds(),[A]:'existing-attempt',[L]:'existing-lock'},before=JSON.stringify(store);const r=await run('capture.js',{argument:'false',store});inactive(r);assert.strictEqual(JSON.stringify(store),before);});
test('捕获开启阻止签到刷新并不读写任何持久数据',async()=>{const store={[K]:creds({expires_at:NOW})},before=JSON.stringify(store);const r=await run('checkin.js',{argument:'true',store,forbidGlobals:['$persistentStore']});inactive(r);assert.strictEqual(JSON.stringify(store),before);assert(r.logs.some(x=>x.includes('不签到也不刷新')));});
test('签到缺失参数安全停止',async()=>{const r=await run('checkin.js',{omitArgument:true,forbidGlobals:['$persistentStore']});inactive(r);assert(r.logs.some(x=>x.includes('参数缺失或无效')));});
test('签到非法参数安全停止并脱敏',async()=>{for(const argument of ['',true,false,null,undefined,'FALSE',' false','false ','0','{{{capture_enabled}}}',SECRET]){const r=await run('checkin.js',{argument,forbidGlobals:['$persistentStore']});inactive(r);assert(r.logs.some(x=>x.includes('参数缺失或无效')));}});
test('捕获开关改回false恢复签到兼容旧存储',async()=>{const store={[K]:creds()};inactive(await run('checkin.js',{store,argument:'true'}));const r=await run('checkin.js',{store,argument:'false',queue:[state(true)]});assert.strictEqual(r.calls.filter(x=>x.url.includes('/user/checkin')).length,1);assert.strictEqual(r.writes.filter(k=>k===K).length,0);});
test('统一模块单参数默认false并传递两个脚本',async()=>{const text=fs.readFileSync(path.join(ROOT,'Xingchi.sgmodule'),'utf8');assert(text.includes('#!arguments=capture_enabled:false,checkin_hour:9,checkin_minute:0\n'));assert(text.includes('#!arguments-desc='));assert.strictEqual((text.match(/argument="\{\{\{capture_enabled\}\}\}"/g)||[]).length,2);assert.strictEqual((text.match(/type=/g)||[]).length,2);assert(text.includes('hostname = %APPEND% xingchiapi.com'));assert.strictEqual((text.match(/script-path=https:\/\/cdn\.jsdelivr\.net\/gh\/jiuyueqingcheng\/xingchi-surge-checkin-safe@[0-9a-f]{40}\/(capture|checkin)\.js/g)||[]).length,2);});
(async()=>{let passed=0;for(const [name,fn] of tests){try{await fn();console.log('PASS '+name);passed++;}catch(e){console.error('FAIL '+name+' '+e.stack);process.exitCode=1;}}console.log(`${passed}/${tests.length} tests passed (offline Node VM; no live login/checkin)`);})();
