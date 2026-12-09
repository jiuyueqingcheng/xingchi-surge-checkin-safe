# SOURCE / API notes

## 核对来源

实现时使用 curl 获取以下 Surge 官方文档，成功读取其正文；这是文档核对，不是 Surge 实机测试：

1. https://manual.nssurge.com/scripting/overview.html
   - `[Script] name = type=..., script-path=...`。
   - 相对路径 resolved against the profile directory；也支持绝对路径或HTTP(S) URL。
   - `timeout` 为秒；`requires-body=true` 才读取响应体；`max-size` 超限时响应透传并跳过脚本。
   - cron 支持标准5字段；v1.2.0 使用 `cronexp="{{{checkin_minute}}} {{{checkin_hour}}} * * *"`，默认展开为 `0 9 * * *`。
2. https://manual.nssurge.com/scripting/api.html
   - `$httpClient.get/post(options, callback)`，回调 `(error, response, data)`，`response.status`。
   - `timeout:30` 单位秒；`auto-redirect`、`auto-cookie` 默认开启，因此明确关闭；`insecure:false` 保持证书验证。
   - 三项选项文档标注 iOS 5.9.0+ / Mac 5.5.0+。
   - `$persistentStore.write(string, key)` 成功返回 true；显式键供跨脚本共享。
   - `$persistentStore.read(key)`；写 null 删除；文档无CAS/原子锁承诺。
   - `$notification.post`；每次脚本必须调用 `$done()` 完成。
3. https://manual.nssurge.com/scripting/http-response.html
   - `$request.url/method` 与 `$response.status/body`；body依赖requires-body。
   - `$done({})` 不修改原始响应。
4. https://manual.nssurge.com/scripting/cron.html
   - cron 与 `wake-system`（iOS only）；关闭唤醒时可能在挂起状态错过任务。
5. https://manual.nssurge.com/profile/module.html
   - 本地 `.sgmodule` 放置于 profile directory。
   - `[MITM] hostname = %APPEND% xingchiapi.com` 只追加这一域名。

## 已有站点研究证据

原始研究目录：`/var/minis/workspace/xingchi-research`。本次实现未使用真实账号登录、刷新或签到。

- `index-BfEp4nu_.js`：`/auth/login`、`/auth/login/2fa`、`/auth/refresh`；刷新JSON请求字段为 `refresh_token`。客户端将新的 `access_token`、`refresh_token`、`expires_in` 成组用于更新登录状态；登录可能返回 `requires_2fa:true`。GET拦截器添加 `timezone` 参数，Bearer放入Authorization。
- `AppLayout.vue_vue_type_script_setup_true_lang-Dh8hIA9q.js`：`GET /user/checkin`；`POST /user/checkin`，POST未传请求体。故实现GET显式使用 `timezone=Asia%2FShanghai`，POST保持无查询串、无体，与前端一致。
- `DashboardView-Ct8rQG6s.js`：读取 `enabled`、`claimed_today`，领取返回 `amount/status`；前端以 `claimed_today === true` 判断今日已领。GET中的amount是可领取/展示值，不能当作已到账金额。
- `LoginView-CJfXUkcg.js` / `CaptchaChallenge.vue_vue_type_script_setup_true_lang-B5wD9m4U.js`：验证码相关前端资源。依据已完成研究确认站点启用Turnstile，方案不尝试绕过它。
- `user_checkin.json`：未带认证时响应 `{"code":"UNAUTHORIZED","message":"Authorization header is required"}`；这只能证明需要认证，不能证明真实签到成功结构或权益到账。

成功响应的 `code === 0` 和 `data` 为项目任务约定及前端响应解包方案；没有真实账号响应样本验证。不接受字符串"0"，也不把非布尔签到状态隐式转换。

## 行为及假设边界

- POST没有显式时区参数，与前端保持一致；服务端如何确定POST归属日未用真实账号验证。最终查询和本地防重统一上海日期，跨上海午夜执行则不确认本轮提交日状态。
- `expires_in` 仅接受有限正数且不超过一年（防止异常响应），保留30秒提前刷新余量。不是JWT内容验证，也不尝试猜测token寿命。
- 单JSON保证凭据应用级成组保存，但读写并非事务；TTL锁为尽力而为，不是分布式锁。通知/日志脱敏不覆盖Surge自身网络调试抓包。
- 刷新开始前将已有凭据blocked标记持久化。刷新网络失败、无效响应、写失败均安全停用；重新捕获恢复。会牺牲部分可用性以避免refresh轮换后反复使用旧值。
- 每轮最多一次刷新和一次签到POST；最大正常链路5个HTTP请求、每个30秒，210秒总超时，240秒锁。
- 未承诺永久续期、服务端签到必成功、cron必达或真实账单/余额到账。

## v1.1.0 模块参数核对与选择

通过验证 TLS 的 HTTPS 再次读取官方 module / scripting overview / scripting api 页面：

- https://manual.nssurge.com/profile/module.html 的 Parameter Tables：`#!arguments=capture_enabled:false` 用冒号声明默认值；`#!arguments-desc` 是整个参数表的一段说明，不是逐参数属性；参数值由模块实例保存。`{{{capture_enabled}}}` 是大小写敏感的文本占位符，应用模块前替换。query-string 声明与 `%PARAMETER%` 不支持；`%APPEND%` 是独立合并操作符。
- 官方示例直接给出 `[MITM] hostname = {{{hostname}}}`，因此 hostname 文本参数替换合法；但文档没有提供可验证的条件表达式把布尔 false/true 映射成“无hostname/指定hostname”。不能据此推断支持条件模板，故选择固定 hostname + 严格脚本开关，不增加第二个 hostname 参数。
- https://manual.nssurge.com/scripting/overview.html 规定 `argument` 是任意字符串；https://manual.nssurge.com/scripting/api.html 规定 `$argument` 是声明传入的字符串，未配置时不存在。模块两个脚本均使用 `argument="{{{capture_enabled}}}"`。
- 捕获只有字符串 `true` 才进入其余代码；关闭、缺失、非法值在请求/响应/存储/通知/日志访问前 `$done({})`。签到只有字符串 `false` 才进入业务，缺失和非法值也停止，避免未替换参数默认放行。
- 开关不改变 `requires-body=true`、MITM或已有运行实例；Surge仍可能解密并缓冲响应。README明确日常运行无需MITM、如何按需管理及等待已有实例结束。无原子互斥/绝对无解密承诺。
- 参数表官方标题标注 Mac 5.5.0+，未列 iOS 最低版本；推荐最新稳定版，不虚构 iOS 支持起点。全部是文档核对和Node模拟，未做Surge实机解析/安装。

## v1.2.0 自定义签到时间：官方语法依据

再次以 curl 正常验证 TLS 获取以下官方页面（未使用跳过证书验证）：

- https://manual.nssurge.com/profile/module.html ，Parameter Tables 原文："Separate multiple parameters with commas. Use a colon after a parameter name to provide its default value"。官方示例 `#!arguments=hostname:example.com,enable_mitm:true`，因此本模块准确采用英文逗号分隔：`#!arguments=capture_enabled:false,checkin_hour:9,checkin_minute:0`，不是空格、分号或 query-string。
- 同节原文："Surge replaces every declared placeholder with the configured value, or its default value when the user has not provided one, before applying the module." 替换发生在应用模块之前、覆盖所有已声明占位符；参数名大小写敏感，值保存在模块实例。由此可在 cronexp 文本中使用 `{{{checkin_minute}}}` 和 `{{{checkin_hour}}}`；不是声称官方提供了专门的cron模板示例。
- https://manual.nssurge.com/scripting/cron.html ，Parameters / cronexp 明确五字段顺序为 minute, hour, day of month, month, day of week，并要求含空格的值使用双引号；六字段则在最前加秒，本模块不使用。https://manual.nssurge.com/scripting/overview.html 同样给出 `cronexp="0 8 * * *"`。
- 采用 `cronexp="{{{checkin_minute}}} {{{checkin_hour}}} * * *"`，默认设备本地时间09:00。不添加任意cron参数或时区参数；API查询/防重仍为Asia/Shanghai。此处文档核对不构成对设备本地时区、夏令时或唤醒行为的实机测试。
- hour仅支持24小时制0–23整数，minute仅支持0–59整数；修改参数保存/应用生效。模块文本替换没有自定义运行时校验，非法输入可能不调度/配置无效/非预期调度，无自动回退。范围限制通过README和参数表说明告知，不虚构强制校验。
- 两个脚本继续仅传 `argument="{{{capture_enabled}}}"`，固定原脚本提交 `3b1d22dacdaf879e5ec17006c66e560946e9a842`；业务JS、历史模块逐字不改；保留原46项测试，仅适配一处模块声明断言为三参数形式。capture=true暂停签到/刷新，false不读取捕获响应；MITM hostname仍固定存在。
- 新增12项离线模板/cron测试，含1440种合法每日时间与两种capture值的组合；测试辅助范围判断不是产品校验器，也不是Surge解析器。不安装模块、不更改用户Surge、不进行真实签到。

## 验证方式

`node --check capture.js`、`node --check checkin.js`、`node tests/test.js`。Node v22.23.4。离线mock测试见TEST-RESULTS.txt。测试没有真实网络请求；HTTP重定向测试验证脚本配置和30x处理，不模拟真实Surge网络栈自动跳转行为。
