/* Xingchi capture: never log response bodies or credentials. */
(function () {
  // Check first: no request/response access, storage, notification or log when off.
  if (typeof $argument !== 'string' || $argument !== 'true') { $done({}); return; }
  const KEY = 'xingchi.credentials.v1', LOCK = 'xingchi.lock.v1';
  function note(s) { console.log('[星驰捕获] ' + s); $notification.post('星驰凭据捕获', '', s); }
  function token(s) { return typeof s === 'string' && s.length > 0 && s.length <= 32768 && !/\s/.test(s); }
  try {
    if (!/^https:\/\/xingchiapi\.com\/api\/v1\/auth\/(?:login|login\/2fa|refresh)$/.test($request.url) || $request.method !== 'POST') return;
    if (!(Number($response.status) >= 200 && Number($response.status) < 300)) return;
    const j = JSON.parse($response.body), d = j && j.data;
    if (j.code !== 0 || !d || d.requires_2fa === true) return;
    if (!token(d.access_token) || !token(d.refresh_token) || typeof d.expires_in !== 'number' || !Number.isFinite(d.expires_in) || d.expires_in <= 0 || d.expires_in > 31536000) {
      note('响应凭据格式不完整，未保存；请完成正常登录。'); return;
    }
    const raw = $persistentStore.read(LOCK);
    if (raw) { const l = JSON.parse(raw); if (!l || !Number.isFinite(l.until)) throw new Error('LOCK'); if (l.until > Date.now()) { note('签到正在运行，未覆盖凭据；稍后重新捕获。'); return; } }
    const value = JSON.stringify({version: 1, access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + d.expires_in * 1000, blocked: false});
    if ($persistentStore.write(value, KEY) !== true || $persistentStore.read(KEY) !== value) {
      note('凭据保存失败，请勿运行签到；检查存储后重新捕获。'); return;
    }
    note('凭据已保存在本机。请关闭星驰网页（不要点退出登录），并手动将模块参数 capture_enabled 改为 false，再运行签到。脚本不会自动修改模块参数。');
  } catch (_) { note('捕获失败（响应或存储异常），未确认保存；请重新捕获。'); }
  finally { $done({}); }
})();
