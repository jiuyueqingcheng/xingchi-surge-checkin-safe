# 星驰签到 · Surge 远程双模块（v1.0.0）

## 安全边界

仅适用于本人获授权的星驰账号。站点开启 Turnstile：本项目**不保存邮箱/密码、不自动密码登录、不绕过验证码或2FA**。邮箱密码只在官方页面手工输入；脚本只捕获正常登录成功后产生的 access/refresh token。所有主动请求仅发往 `https://xingchiapi.com`，不上传外部服务，不上传 GitHub。

这不是账号套餐/付费订阅的自动续费，而是登录凭据的自动续期与每日签到。refresh token 可能被服务器撤销、过期或轮换，**不保证永久有效**。

## 文件

- `xingchi-capture.sgmodule`：临时凭据捕获模块。
- `xingchi-run.sgmodule`：每天设备本地时间 09:00 运行的模块，无 MITM 配置。
- `capture.js` / `checkin.js`：Surge 下载后在本机执行的脚本；模块固定引用提交 SHA，不跟随 main 自动更换脚本。
- `tests/test.js`：离线 Node VM 测试；`TEST-RESULTS.txt` 为执行结果。
- `SOURCE-API-NOTES.md`：官方文档、前端接口证据与未实测边界。

## Surge 要求与远程安装（重要）

使用支持脚本的 Surge；HTTP 安全选项要求 **Surge iOS 5.9.0+ / Mac 5.5.0+**，推荐最新稳定版。cron 模块的 `wake-system=1` 为 iOS 唤醒选项。

本发布位于独立仓库 `jiuyueqingcheng/xingchi-surge-checkin-safe`，不会覆盖既有 `xingchi-surge-checkin` 旧版。若装过旧版，请先停用旧签到/捕获模块，避免并行运行；新版本需要重新手工登录捕获。

在 Surge 模块管理界面选择从 URL 安装，分别粘贴以下两个模块地址（v1.0.0 发布标签）：

- 临时捕获：https://raw.githubusercontent.com/jiuyueqingcheng/xingchi-surge-checkin-safe/v1.0.0/xingchi-capture.sgmodule
- 每日运行：https://raw.githubusercontent.com/jiuyueqingcheng/xingchi-surge-checkin-safe/v1.0.0/xingchi-run.sgmodule

[安装临时捕获模块](surge:///install-module?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjiuyueqingcheng%2Fxingchi-surge-checkin-safe%2Fv1.0.0%2Fxingchi-capture.sgmodule) · [安装每日运行模块](surge:///install-module?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjiuyueqingcheng%2Fxingchi-surge-checkin-safe%2Fv1.0.0%2Fxingchi-run.sgmodule)

GitHub 网页可能不允许直接打开自定义 scheme；遇到这种情况请复制上面的 HTTPS 地址到 Surge 模块管理界面，不要当作完整代理配置导入。安装链接语法已依据 [Surge 官方 URL Scheme 文档](https://manual.nssurge.com/tools/url-scheme.html) 核对；未在设备上实际点击安装。

模块通过 HTTPS 下载固定提交 `cd1383696d6186dd76603f085529d8161fc32078` 的脚本，无需摆放本地 JS。下载托管服务会看到普通下载请求；脚本的账号 API 请求仍仅发往 `xingchiapi.com`，凭据不上传 GitHub/CDN。请先核对源码再安装，只按下方步骤分阶段启用，捕获模块不要常驻。

发布报告另提供固定最终提交 SHA 的模块链接，比可移动标签更严格地固定模块内容。

## 第一次使用

1. **暂不启用运行模块**，确认没有正在执行的签到脚本。
2. 安装并暂时启用 `xingchi-capture.sgmodule`。仅为 `xingchiapi.com` 开启 MITM，按 Surge 的标准流程安装并信任其 CA 证书，并启用 MITM 功能。模块只追加该域名，不改动已有域名；请自行检查已有配置是否包含更宽泛的 MITM 规则。
3. 在流量确实经过 Surge 的浏览器中打开你平时使用的星驰官方登录页，手工输入邮箱密码，完成 Turnstile 和必要的 2FA。不要使用本模块代填或代过验证码。
4. 看到“凭据已保存在本机”的通知后，**立即关闭所有星驰网页/标签页和其他使用同一登录会话的客户端**，随后**禁用捕获模块**。不要在网页里点击“退出登录”：退出登录可能撤销刚捕获的 refresh token。已有登录状态未触发捕获时，需要重新完成正常登录。
5. 再启用 `xingchi-run.sgmodule`，在 Surge 脚本管理/编辑器选择 `xingchi-checkin` 手动运行一次。确认输出是“今日已签到”或“通过最终查询确认今日签到”，而非只有提交成功。
6. 保持 Surge 正常运行并允许所需通知/后台能力。之后每天 **设备时区09:00** 尝试执行；API 与防重日期固定使用 **Asia/Shanghai**。设备在其他时区时，这两者可能不是同一天。

捕获模块只处理下列无查询参数、无尾斜杠的 POST 成功响应，不读取登录请求正文，也不修改响应：

```text
https://xingchiapi.com/api/v1/auth/login
https://xingchiapi.com/api/v1/auth/login/2fa
https://xingchiapi.com/api/v1/auth/refresh
```

需 `code === 0`、完整 `data.access_token/refresh_token` 和正数 `expires_in`。等待2FA、畸形JSON、错误响应不保存；写入失败不报告成功。

## 刷新与防重复策略

- 一组 token 与到期时间用单个 JSON、单次 `$persistentStore.write` 保存并读回核对，避免拆开保存产生新旧凭据混用。这里只是应用级完整性校验，**不代表 Surge 提供加密保险库或事务/CAS**。默认仅单账号。
- 到期前30秒或状态 GET 返回401时，最多刷新一次。刷新前先持久标记凭据不可复用，再请求刷新；完整新凭据成功保存后解除标记。因此刷新超时、断电、轮换写失败等情况下宁愿要求重新捕获，也不反复使用可能已被消耗的 refresh token。
- GET `user/checkin?timezone=Asia%2FShanghai` 使用 Bearer。`enabled` 与 `claimed_today` 必须是真正布尔值，字符串/数字不会被当作布尔值。
- 每轮最多一次签到 POST（`/api/v1/user/checkin`，与前端一致不加GET专用时区查询串，**不传请求体**）。POST前持久记录上海当天 attempt；任何失败、超时、401或重定向都不重发签到 POST，仅 GET 复核。轮内最多一次刷新。
- **只有最终GET的 `claimed_today === true` 才确认签到**。POST返回的 `data.amount/status` 仅作附加信息；不会把首次GET的“可领取额”当作到账金额。未拿到可信POST奖励数值时只确认签到状态，不报告金额。
- 当天已有 attempt 时可反复手动运行查询，但不会再次提交。重捕获凭据也不清除当天 attempt。这是保守策略：可能错过一次实际未提交成功的奖励，但避免不确定结果下重复操作。不要手动删除防重记录来强行重试。
- 锁使用4分钟TTL，释放失败/脚本被终止后等待至少4分钟。锁写失败、attempt写失败、凭据写失败均停止危险操作。
- **锁不是原子的**：Surge持久存储没有CAS/事务，本模块不能保证多实例竞争绝无重复。不要同时手动运行与cron运行；不要安装多个副本/多设备共用同一 refresh token；捕获与签到必须分阶段使用。两个不同设备的锁和防重数据并不互通。
- 每个HTTP请求30秒超时，脚本总超时210秒。固定HTTPS域名，`auto-redirect:false`、`auto-cookie:false`、`insecure:false`，不会跟随30x或把凭据发送到重定向目标。

## 失效、存储与隐私

出现 AUTH、RECAPTURE、CREDENTIAL，或刷新相关失败时：先停用运行模块、等待运行结束，再重复上述手工登录捕获流程。网页可能自动刷新token并与脚本争用同一个refresh token；关闭网页能降低但不能彻底消除其他会话/设备争用风险。

仅固定、脱敏消息进入脚本日志/通知；不输出token、响应正文、服务端错误原文、请求头或邮箱密码。**Surge自己的网络抓包记录、MITM解密记录及系统备份可能包含敏感数据，不受本脚本日志脱敏控制**。不要共享抓包/完整存储或开启无必要的详细抓包。凭据存于Surge本机持久存储；保护设备及备份。

持久键：`xingchi.credentials.v1`、`xingchi.attempt.v1`、`xingchi.lock.v1`。停用模块不会自动删除凭据。若永久停用，应在停止所有脚本后通过Surge受支持的持久存储管理方式删除这三个键；或在其脚本编辑器中手工运行以下一次性清理代码（会丢失凭据及防重记录，**不是排错时用来重复签到的工具**）：

```javascript
['xingchi.credentials.v1', 'xingchi.attempt.v1', 'xingchi.lock.v1']
  .forEach(k => { if (!$persistentStore.write(null, k)) throw new Error('清理失败'); });
$done();
```

## 测试与限制

在项目目录运行 `node tests/test.js`。测试使用Node VM模拟Surge API、存储、时钟和HTTP回调，完全离线、不实际登录、不刷新真实token、不签到。覆盖捕获、2FA、畸形响应、写失败、轮换、401单次刷新、超时复核、防重、锁、严格布尔、脱敏与重定向拒绝。

没有在真实Surge JavaScript引擎或真实账号上端到端验证；模块语法/API依据官方文档核对，不等于设备实测。网站接口、字段、验证码策略均可能改变。iOS后台/系统限制、网络故障、设备关机、Surge关闭会导致定时任务错过，`wake-system`不是必达保证；脚本不补发过去日期签到。
