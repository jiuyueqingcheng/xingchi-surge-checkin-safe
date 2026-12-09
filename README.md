# 星驰签到 · Surge 统一模块（v1.2.0）

## 安全边界

仅适用于本人获授权的星驰账号。站点开启 Turnstile：本项目**不保存邮箱/密码、不自动密码登录、不绕过验证码或2FA**。邮箱密码只在官方页面手工输入；脚本只捕获正常登录成功后产生的 access/refresh token。所有主动请求仅发往 `https://xingchiapi.com`，不上传外部服务，不上传 GitHub。

这不是账号套餐/付费订阅的自动续费，而是登录凭据的自动续期与每日签到。refresh token 可能被服务器撤销、过期或轮换，**不保证永久有效**。

## 文件与升级

- `Xingchi.sgmodule`：唯一推荐安装入口，内含每日签到和临时捕获两个脚本声明。
- `capture.js` / `checkin.js`：保持分离、均在本机执行；模块固定引用不可变提交 SHA。
- `xingchi-capture.sgmodule` / `xingchi-run.sgmodule`：保留 v1.0.0 历史文件（已弃用），仍固定旧脚本；**不要与新版同时启用**。
- `tests/test.js`、`tests/module.test.js`、`TEST-RESULTS.txt`：离线测试及结果。`SOURCE-API-NOTES.md`：官方依据及边界。

## Surge 要求与单模块安装

使用支持模块参数表的最新稳定版 Surge。HTTP 安全选项要求 iOS 5.9.0+ / Mac 5.5.0+；官方参数表章节标注 Mac 5.5.0+，没有给出 iOS 参数表最低版本，本项目不猜测。若看不到参数表或占位符未展开，不要继续捕获；升级 Surge。`capture_enabled` 参数异常时脚本安全停止，不以字符串真值猜测；时间参数没有运行时范围校验。`wake-system=1` 是 iOS 唤醒选项。

1. **先停用所有旧星驰模块**，包括旧统一模块 v1.1.0、旧的两个分离模块、本地版、v1.0.0及其他仓库版本，并等待正在运行的脚本结束（不确定时至少4分钟）。不要安装多个副本。
2. 只安装 `Xingchi.sgmodule`，不要当作完整代理配置导入。
3. 默认 `capture_enabled=false`。同设备 v1.0.0 已有有效凭据可直接沿用，无需为升级强制重新登录；更早的非兼容版本按首次捕获流程处理。

发布标签下载（最终发布报告另附更严格的固定最终提交 SHA 安装链接）：

https://cdn.jsdelivr.net/gh/jiuyueqingcheng/xingchi-surge-checkin-safe@v1.2.0/Xingchi.sgmodule

[安装统一模块](surge:///install-module?url=https%3A%2F%2Fcdn.jsdelivr.net%2Fgh%2Fjiuyueqingcheng%2Fxingchi-surge-checkin-safe%40v1.2.0%2FXingchi.sgmodule)

如 GitHub 网页无法打开自定义 scheme，请将 HTTPS 地址复制到 Surge 模块管理的 URL 安装入口。语法依据 [官方 URL Scheme](https://manual.nssurge.com/tools/url-scheme.html)，未实际点击安装。

模块通过 HTTPS 下载固定提交 `3b1d22dacdaf879e5ec17006c66e560946e9a842` 的脚本，无需放置本地 JS。GitHub/CDN仅处理普通脚本下载，账号 API 请求仍仅发往 `xingchiapi.com`，凭据不上传托管服务。

## 自定义每日签到时间（v1.2.0）

在 **Surge → 模块 → 本模块 → 参数编辑** 中分别修改以下值，**保存/应用后生效**；无需修改 JS 或重新捕获凭据。

| 参数 | 默认值 | 输入要求 |
| --- | --- | --- |
| `checkin_hour` | `9` | 24小时制整数 `0`–`23` |
| `checkin_minute` | `0` | 整数 `0`–`59` |
| `capture_enabled` | `false` | 小写 `false` / `true`，行为见下文 |

默认每天 **设备本地时区 09:00**；例如 `hour=0, minute=0` 为00:00，`hour=23, minute=59` 为23:59，`hour=18, minute=30` 为18:30（在对应参数框仅填写数字，不填写 `hour=` 等前缀）。设备时区变化后请核对 Surge 的下一次执行时间；API查询与本地防重仍使用 **Asia/Shanghai**，不会跟随此参数改变。

仅填写范围内的十进制整数，建议不补前导零；不要输入冒号时间、引号、空格、负数、小数、通配符或任意 cron 表达式。本模块是官方文本模板替换，**没有参数运行时范围校验，也不保证 Surge 参数界面会拦截无效值**；无效值可能导致配置无效、不调度或非预期调度，不会自动回退到09:00。保存后请检查生效配置中的 cron 和下一次执行时间。时间参数不传给 JS；`capture_enabled=true` 时仍会暂停签到和刷新，即使到达设定时间。

官方多参数使用**英文逗号**分隔，冒号指定默认值：

```ini
#!arguments=capture_enabled:false,checkin_hour:9,checkin_minute:0
cronexp="{{{checkin_minute}}} {{{checkin_hour}}} * * *"
```

这只是声明片段，不是可独立安装的模块。依据：[官方 Parameter Tables](https://manual.nssurge.com/profile/module.html#parameter-tables-mac-550) 规定应用模块前替换所有已声明占位符；[官方 cron](https://manual.nssurge.com/scripting/cron.html) 规定带引号的五字段格式为分、时、日、月、星期。组合使用该规则生成 cron，并非另有专用 cron 模板语法，也未声称完成 Surge 实机解析测试。

## 捕获开关：仅修改一个参数

在 **Surge → 模块 → 本模块 → 参数编辑**（具体界面名称随版本变化）找到 `capture_enabled`，输入小写 `true` 或 `false`，保存/应用。不填写 `capture_enabled=true` 整串、不加引号、不加空格，不修改 JS。

| 参数值 | 捕获脚本 | 签到脚本 |
| --- | --- | --- |
| `false`（模块默认） | 立即透传，不读请求/响应、不读写存储、不通知/记录日志 | 正常查询、必要时刷新与签到 |
| `true` | 允许处理匹配的正常登录成功响应 | 启动即停止，不读写存储、不联网、不刷新 |
| 缺失或其他值 | 立即透传、零捕获副作用 | 安全停止，仅固定脱敏提示 |

捕获成功**不会自动修改模块参数**。必须手动改回 `false`，否则每日签到会持续跳过。脚本编辑器直接运行文件若未传入 `argument="false"` 也会安全停止；手动测试请运行模块中带参数的 `xingchi-checkin` 声明。

### MITM 局限（务必阅读）

官方 `#!arguments=name:default` 与 `{{{name}}}` 是文本替换，支持替换 hostname 文本，但没有在所核对文档中找到可验证的“布尔开关条件增删 hostname”机制。不把 `false` 冒充合法禁用域名，也不使用未经证实的模板表达式；为保持单一布尔开关，本模块固定追加 `xingchiapi.com`。

因此 **`capture_enabled=false` 只禁止脚本捕获处理，不代表关闭 MITM 或完全不解密**。模块的 `requires-body=true` 声明仍存在，Surge 可能解密/缓冲响应，即使 JS 不读取。不要把开关当作防抓包/禁止解密开关。

捕获时按 Surge 标准流程安装并信任 CA、启用 MITM；只需该域名，不要扩大到所有域名。**日常签到/主动刷新不需要 MITM**：如果其他功能不需要，可在捕获后关闭 Surge 的全局 MITM 开关（这会影响其他模块）；若其他模块需要 MITM，请在 Surge 支持的配置/模块编辑方式中移除本模块的 hostname 追加行，或调整最终生效列表的域名排除，并检查最终生效配置，避免被其他模块重新添加；再次捕获前再恢复该域名。仅从主配置删同名域名不能保证抵消模块 `%APPEND%`。这些是独立的按需解密管理，不是第二个必须填写的模块参数。

## 第一次使用 / 失效重捕获

1. 确认旧模块已停用。将本模块 `capture_enabled` 设为 `true` 并保存；它阻止新启动的签到，但不会中断已在运行的实例。等待已有运行结束，不确定时至少4分钟；锁检查只是额外保护，不是原子事务。
2. 确认 `xingchiapi.com` 的 MITM 生效，CA已信任，浏览器流量确实经过 Surge。
3. 打开平时使用的星驰官方登录页，**手工正常登录并完成 Turnstile 和必要的2FA**。不保存密码、不绕过验证码。可用新的私密窗口触发正常登录，不要为了重捕获先撤销仍有效的会话。
4. 收到“凭据已保存在本机”后，**关闭所有星驰页面/标签页及使用同一会话的其他客户端，不要点“退出登录”**，避免撤销刚捕获的 refresh token。
5. 把同一参数 `capture_enabled` 改回 `false` 并保存，保持统一模块启用；按需关闭/收紧 MITM（见上）。运行模块声明的 `xingchi-checkin` 一次，确认“今日已签到”或“通过最终查询确认今日签到”，而非仅提交成功。
6. 每天按设置的**设备本地时区时间（默认09:00）**尝试签到；API与防重日期使用 **Asia/Shanghai**。后台/网络限制可能导致错过，不保证必达。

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

出现 AUTH、RECAPTURE、CREDENTIAL，或刷新相关失败时：将 capture_enabled 设为 true、等待已启动运行结束，再重复上述手工登录捕获流程，完成后改回 false。网页可能自动刷新token并与脚本争用同一个refresh token；关闭网页能降低但不能彻底消除其他会话/设备争用风险。

仅固定、脱敏消息进入脚本日志/通知；不输出token、响应正文、服务端错误原文、请求头或邮箱密码。**Surge自己的网络抓包记录、MITM解密记录及系统备份可能包含敏感数据，不受本脚本日志脱敏控制**。不要共享抓包/完整存储或开启无必要的详细抓包。凭据存于Surge本机持久存储；保护设备及备份。

与 v1.0.0 兼容，不迁移、不清除旧凭据及防重记录。持久键：`xingchi.credentials.v1`、`xingchi.attempt.v1`、`xingchi.lock.v1`。停用模块不会自动删除凭据。若永久停用，应在停止所有脚本后通过Surge受支持的持久存储管理方式删除这三个键；或在其脚本编辑器中手工运行以下一次性清理代码（会丢失凭据及防重记录，**不是排错时用来重复签到的工具**）：

```javascript
['xingchi.credentials.v1', 'xingchi.attempt.v1', 'xingchi.lock.v1']
  .forEach(k => { if (!$persistentStore.write(null, k)) throw new Error('清理失败'); });
$done();
```

## 测试与限制

在项目目录运行 `node tests/test.js` 和 `node tests/module.test.js`。保留 v1.1.0 全部46项业务/开关测试，仅将其中模块声明断言适配为三参数声明，其余不改；另增12项模块模板/cron测试，共 **58项**。新增覆盖默认09:00、00:00、23:59、18:30、只改小时/分钟、全部1440种合法每日时间与capture开关独立性、非法输入不自动修正、脚本固定提交和原文件指纹。模板替换与五字段检查由离线测试模型实现，并非Surge实际解析器；测试辅助范围检查不安装到模块，不代表用户输入受到强制验证。

原46项（含多组非法参数子用例）使用Node VM模拟Surge API、存储、时钟和HTTP回调，完全离线、不实际登录、不刷新真实token、不签到。覆盖捕获、2FA、畸形响应、写失败、轮换、401单次刷新、超时复核、防重、锁、严格布尔、脱敏与重定向拒绝。

没有在真实Surge JavaScript引擎或真实账号上端到端验证；模块语法/API依据官方文档核对，不等于设备实测。网站接口、字段、验证码策略均可能改变。iOS后台/系统限制、网络故障、设备关机、Surge关闭会导致定时任务错过，`wake-system`不是必达保证；脚本不补发过去日期签到。
