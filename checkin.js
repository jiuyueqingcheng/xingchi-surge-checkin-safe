/* Single account; no password login, no CAPTCHA bypass, no external upload. */
(async function () {
  const BASE = 'https://xingchiapi.com/api/v1';
  const CHECK = BASE + '/user/checkin?timezone=Asia%2FShanghai';
  const STATS = BASE + '/usage/dashboard/stats';
  const KEY = 'xingchi.credentials.v1', LOCK = 'xingchi.lock.v1', ATTEMPT = 'xingchi.attempt.v1';
  const owner = Date.now() + '-' + Math.random().toString(36).slice(2);
  let held = false, refreshed = false, refreshing = false, cred, credentialRaw, rotated = false;
  const safeErrors = new Set(['STORE', 'LOCK', 'CREDENTIAL', 'RECAPTURE', 'NETWORK', 'REDIRECT', 'HTTP', 'FORMAT', 'AUTH', 'CHANGED']);
  function fail(code) { throw new Error(code); }
  function read(key) { try { return $persistentStore.read(key); } catch (_) { fail('STORE'); } }
  function save(key, obj) {
    const raw = JSON.stringify(obj);
    try { if ($persistentStore.write(raw, key) !== true || $persistentStore.read(key) !== raw) fail('STORE'); }
    catch (_) { fail('STORE'); }
    return raw;
  }
  function parse(raw) { try { return JSON.parse(raw); } catch (_) { fail('FORMAT'); } }
  function note(title, s) { console.log('[星驰签到] ' + title + ' ' + s); $notification.post(title, '', s); }
  function day() { return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10); }
  function token(t) { return typeof t === 'string' && t.length > 0 && t.length <= 32768 && !/\s/.test(t); }
  function num(v) { return typeof v === 'number' && Number.isFinite(v) ? v : null; }
  function money(v) { return v === null ? '未获取' : '$' + v.toFixed(2); }
  function count(v) { return v === null ? '未获取' : String(Math.round(v)); }
  function own() {
    const l = parse(read(LOCK));
    if (!l || l.owner !== owner || l.until <= Date.now()) fail('LOCK');
    if (read(KEY) !== credentialRaw) fail('CHANGED');
  }
  // The callback never throws: results are wrapped so no rejection escapes the promise.
  function request(method, url, body, bearer) {
    if (url !== CHECK && url !== STATS && url !== BASE + '/user/checkin' && url !== BASE + '/auth/refresh') fail('HTTP');
    const opts = {url, timeout: 30, 'auto-redirect': false, 'auto-cookie': false, insecure: false, headers: {Accept: 'application/json'}};
    if (bearer) opts.headers.Authorization = 'Bearer ' + bearer;
    if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
    return new Promise((resolve) => {
      try {
        $httpClient[method](opts, (err, res, text) => {
          try {
            if (err || !res) { resolve({error: 'NETWORK'}); return; }
            const status = Number(res.status);
            if (!Number.isFinite(status)) { resolve({error: 'FORMAT'}); return; }
            if (status >= 300 && status < 400) { resolve({error: 'REDIRECT'}); return; }
            resolve({status, text});
          } catch (_) { resolve({error: 'NETWORK'}); }
        });
      } catch (_) { resolve({error: 'NETWORK'}); }
    });
  }
  function resume(r) {
    if (r && r.error) fail(r.error);
    return r;
  }
  function payload(r) {
    if (r.status === 401) fail('AUTH');
    if (!(r.status >= 200 && r.status < 300)) fail('HTTP');
    const j = parse(r.text);
    if (!j || j.code !== 0 || !j.data || typeof j.data !== 'object' || Array.isArray(j.data)) fail('FORMAT');
    return j.data;
  }
  async function refresh() {
    if (refreshed) fail('AUTH');
    own(); refreshed = true; refreshing = true;
    // Mark unusable BEFORE refresh: a timeout may consume a rotating refresh token.
    credentialRaw = save(KEY, Object.assign({}, cred, {blocked: true}));
    const d = payload(resume(await request('post', BASE + '/auth/refresh', {refresh_token: cred.refresh_token})));
    if (!token(d.access_token) || !token(d.refresh_token) || typeof d.expires_in !== 'number' || !Number.isFinite(d.expires_in) || d.expires_in <= 0 || d.expires_in > 31536000) fail('FORMAT');
    own();
    const next = {version: 1, access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + d.expires_in * 1000, blocked: false};
    credentialRaw = save(KEY, next); cred = next; refreshing = false; rotated = true;
  }
  async function status() {
    own();
    let r = resume(await request('get', CHECK, undefined, cred.access_token));
    if (r.status === 401 && !refreshed) { await refresh(); own(); r = resume(await request('get', CHECK, undefined, cred.access_token)); }
    const d = payload(r);
    if (typeof d.enabled !== 'boolean' || typeof d.claimed_today !== 'boolean') fail('FORMAT');
    return d;
  }
  // Optional, best-effort account stats. Never changes the check-in outcome.
  async function account() {
    const a = {balance: null, totalCost: null, requests: null};
    let r;
    try { own(); } catch (_) { return a; }
    try { r = resume(await request('get', STATS, undefined, cred.access_token)); }
    catch (e) {
      // Only an explicit 401 may refresh; errors are never re-thrown to the caller.
      if (!e || e.message !== 'AUTH' || refreshed || refreshing) return a;
      try { await refresh(); } catch (_) { return a; }
      try { r = resume(await request('get', STATS, undefined, cred.access_token)); }
      catch (_) { return a; }
      return a;
    }
    if (!r || r.status !== 200) return a;
    let d;
    try { d = payload(r); } catch (_) { return a; }
    a.balance = num(d.balance);
    a.totalCost = num(d.total_actual_cost);
    a.requests = num(d.total_requests);
    return a;
  }
  function summary(o) {
    const lines = ['账号：' + o.mask, '今日奖励：' + o.reward, '当前余额：' + money(o.acct.balance),
      '累计消耗：' + money(o.acct.totalCost), '累计调用：' + count(o.acct.requests) + (o.acct.requests === null ? '' : ' 次'),
      '签到日期：' + o.date];
    if (o.noteText) lines.push('备注：' + o.noteText);
    return lines.join('\n');
  }
  function maskedAccount(u) {
    if (!u || typeof u !== 'object') return '当前账号';
    const e = typeof u.email === 'string' ? u.email : '';
    const n = typeof u.username === 'string' ? u.username : (typeof u.name === 'string' ? u.name : '');
    const m = e.match(/^(.{1,2}).*?([^@]{1,2})@(.+)$/);
    if (m) return m[1] + '***' + m[2] + '@' + m[3];
    if (n) return n.length > 2 ? n.slice(0, 2) + '***' : '***';
    return '当前账号';
  }
  try {
    // Fail closed before storage, locking or HTTP. Module passes a literal string.
    if (typeof $argument !== 'string' || $argument !== 'false') {
      note('星驰签到', typeof $argument === 'string' && $argument === 'true'
        ? '捕获开关已开启，本次不签到也不刷新。完成捕获后请手动将 capture_enabled 改为 false。'
        : '捕获开关参数缺失或无效，已安全停止；请在模块参数中设置 capture_enabled 为 false 或 true。');
      return;
    }
    const raw = read(LOCK);
    if (raw) { const l = parse(raw); if (!l || typeof l.until !== 'number') fail('LOCK'); if (l.until > Date.now()) fail('LOCK'); }
    save(LOCK, {owner, until: Date.now() + 240000}); held = true;
    credentialRaw = read(KEY); cred = parse(credentialRaw);
    if (!cred || cred.version !== 1 || !token(cred.access_token) || !token(cred.refresh_token) || !Number.isFinite(cred.expires_at) || typeof cred.blocked !== 'boolean') fail('CREDENTIAL');
    if (cred.blocked) fail('RECAPTURE');
    own();
    if (cred.expires_at <= Date.now() + 30000) await refresh();
    const first = await status();
    const acct = await account();
    const mask = maskedAccount(cred.user);
    if (first.claimed_today === true) {
      note('星驰已签到', summary({mask, reward: '今日已签到（此前完成）', acct, date: day(),
        noteText: '累计签到 ' + count(num(first.total_count)) + ' 次，累计领取 ' + (num(first.total_amount) === null ? '未获取' : '$' + num(first.total_amount).toFixed(2))}));
      return;
    }
    if (first.enabled === false) {
      note('星驰未签到', summary({mask, reward: '未签到', acct, date: day(), noteText: '站点未启用签到，本次未提交'}));
      return;
    }
    const today = day(), previousRaw = read(ATTEMPT);
    if (previousRaw) {
      const a = parse(previousRaw);
      if (!a || typeof a.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(a.day)) fail('STORE');
      if (a.day >= today) { note('星驰未重复签到', summary({mask, reward: '未重复提交', acct, date: today, noteText: '今日已有提交记录或结果不确定；本轮仅查询'})); return; }
    }
    own();
    save(ATTEMPT, {day: today, at: Date.now(), state: 'submitted-or-uncertain'});
    own();
    // At most ONE check-in POST; neither timeout nor 401 triggers a POST retry.
    let amount = null, postAccepted = false;
    try {
      const d = payload(resume(await request('post', BASE + '/user/checkin', undefined, cred.access_token)));
      postAccepted = !!d.status && typeof d.status.enabled === 'boolean' && typeof d.status.claimed_today === 'boolean';
      if (postAccepted && typeof d.amount === 'number' && Number.isFinite(d.amount) && d.amount >= 0) amount = d.amount;
    } catch (_) { /* Never log raw network errors or server messages. Verify via GET only. */ }
    let final;
    try { final = await status(); }
    catch (_) { note('星驰签到未确认', summary({mask, reward: '未确认', acct, date: today, noteText: '提交结果未能确认；已保留防重记录，今日不自动重试'})); return; }
    if (day() !== today) { note('星驰签到未确认', summary({mask, reward: '未确认', acct, date: today, noteText: '执行跨越上海日期边界，不重发'})); return; }
    if (final.claimed_today === true) {
      note('星驰今日签到已确认', summary({mask,
        reward: amount === null ? '已确认（金额未返回）' : '+$' + amount.toFixed(2) + '（今日记录，单位以站点为准）',
        acct, date: today,
        noteText: '累计签到 ' + count(num(final.total_count)) + ' 次，累计领取 ' + (num(final.total_amount) === null ? '未获取' : '$' + num(final.total_amount).toFixed(2))}));
    } else {
      note('星驰签到未确认', summary({mask, reward: '未确认', acct, date: today, noteText: '最终查询尚未确认签到；已保留防重记录，今日不自动重试'}));
    }
  } catch (e) {
    if (rotated && !cred.blocked) {
      try { cred = Object.assign({}, cred, {blocked: true}); credentialRaw = save(KEY, cred); } catch (_) { e = new Error('STORE'); }
    }
    const code = e && safeErrors.has(e.message) ? e.message : 'INTERNAL';
    const hint = ['AUTH', 'RECAPTURE', 'CREDENTIAL'].includes(code) || refreshed ? ' 请关闭网页并重新手工登录捕获凭据。' : ' 请检查模块、网络或本机存储。';
    note('星驰签到停止', '安全停止（' + code + '）。' + hint);
  } finally {
    if (held) {
      try { const l = parse(read(LOCK)); if (l && l.owner === owner) save(LOCK, {owner: '', until: 0}); }
      catch (_) { note('星驰签到', '运行锁释放失败；请至少等待4分钟再运行。'); }
    }
    $done();
  }
})();
