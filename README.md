# 星驰签到 · Surge 统一模块（v1.3.0）

## v1.3.0 新内容：完整签到通知（含可选账户统计）

v1.3.0 只改了签到脚本的**通知内容**，签到判定逻辑、防重、锁、刷新策略与 v1.2.0 完全一致。签到成功/已签到/未确认等任何结果，都以**最终 GET 的 `claimed_today`** 为准，**不受统计接口影响**。

通知为多行文本，字段固定为：

| 通知字段 | 来源 | 缺失时显示 |
| --- | --- | --- |
| 账号 | 本机已捕获凭据中的 `user`（邮箱或用户名）**脱敏**后显示，如 `ka***26@example.com`；无可用字段时显示“当前账号” | `当前账号` |
| 今日奖励 | 签到 POST 响应中可信的 `data.amount`（数字、有限、≥0）；已签到场景显示“今日已签到（此前完成）” | `已确认（金额未返回）` / `未确认` |
| 当前余额 | 可选统计接口的 `balance` | `未获取` |
| 累计消耗 | 可选统计接口的 `total_actual_cost` | `未获取` |
| 累计调用 | 可选统计接口的 `total_requests` | `未获取` |
| 签到日期 | 脚本按 **Asia/Shanghai** 计算的当天日期 `YYYY-MM-DD` | 总是有值 |
| 备注 | 累计签到次数/累计领取、防重说明等附加信息 | 无则不显示 |

金额显示为两位小数并带 `$` 前缀，**单位以站点为准**，本模块不做汇率或币种推断。

### 可选统计接口：只用于展示，不影响签到结果

- 请求：`GET https://xingchiapi.com/api/v1/usage/dashboard/stats`，Bearer 认证，与签到使用同一套 `auto-redirect:false`、`auto-cookie:false`、`insecure:false`、30 秒超时设置。
- 只读取 `balance`、`total_actual_cost`、`total_requests` 三个数值字段；**不是数字（字符串、null、缺失）一律视为未获取**，不转换、不补 0、不估算。
- **该请求完全可选且尽力而为**：超时、网络错误、30x、5xx、畸形 JSON、401 后刷新失败，任何一种情况都只让统计字段显示“未获取”，**绝不改变签到结果、绝不阻止签到 POST、绝不导致脚本失败退出**。
- 统计接口的 401 最多触发一次刷新（与状态 GET 共用同一“每轮最多一次刷新”的额度）；若本轮已刷新过或正在刷新，则不再刷新，直接显示“未获取”。
- 统计响应正文、服务端错误原文、token、完整账号都不会进入通知或日志。
- 统计请求在签到前读取一次，用于所有分支（已签到 / 未启用 / 防重 / 正常签到 / 未确认）的通知展示；这会使正常链路最多多 1 个 HTTP 请求（最坏 6 个 × 30 秒，仍受 210 秒总超时约束）。

**本模块不会虚构余额、累计消耗或累计调用次数。** 若统计接口路径、字段名在站点更新后发生变化，或账号无权限访问，通知中这三项只会显示“未获取”，签到本身照常工作。站点前端资源 `usage-D6qyL7vY.js` 的 `getDashboardStats` 是路径与字段的参考来源，但本次发布环境未能独立重新下载核对该文件，因此统计接口属于**未实机验证**部分。

## 安装与升级到 v1.3.0

1. 先停用所有旧星驰模块并等待正在运行的脚本结束（不确定时至少 4 分钟），避免多个副本竞争同一 refresh token。
2. 安装或更新 `Xingchi.sgmodule`（tag 或固定提交 SHA 链接均可）。
3. 参数与 v1.2.0 相同：`capture_enabled` / `checkin_hour` / `checkin_minute`，默认 `false, 9, 0`。**升级不需要重新捕获凭据**，持久键 `xingchi.credentials.v1`、`xingchi.attempt.v1`、`xingchi.lock.v1` 与 v1.0.0–v1.2.0 兼容，不会被迁移或清除。
4. 手动运行一次 `xingchi-checkin` 检查通知内容；统计三项显示“未获取”是正常的降级表现，不影响签到。

### 本版本的限制（务必阅读）

- **未在真实 Surge 环境实机验证**：本版本由离线 Node 测试与官方文档核对得出，没有在 iPhone/iPad/Mac 的 Surge 上安装、解析或运行过，也没有用真实账号登录或签到。
- 统计接口的可用性、字段名与权限未用真实账号验证；站点前端更新可能导致三项恒为“未获取”。
- 通知内容取决于站点返回的 `user` 字段结构；若站点不返回邮箱/用户名，只会显示“当前账号”。
- 通知不是送达保证；系统通知权限关闭、专注模式或 Surge 未运行时不会看到通知。

## 安全边界

仅适用于本人获授权的星驰账号。站点开启 Turnstile：本项目**不保存邮箱/密码、不自动密码登录、不绕过验证码或2FA**。邮箱密码只在官方页面手工输入；脚本只捕获正常登录成功后产生的 access/refresh token。所有主动请求仅发往 `https://xingchiapi.com`，不上传外部服务，不上传 GitHub。

这不是账号套餐/付费订阅的自动续费，而是登录凭据的自动续期与每日签到。refresh token 可能被服务器撤销、过期或轮换，**不保证永久有效**。

## 文件与升级

- `Xingchi.sgmodule`：唯一推荐安装入口，内含每日签到和临时捕获两个脚本声明。
- `capture.js` / `checkin.js`：保持分离、均在本机执行；模块固定引用不可变提交 SHA。
- `xingchi-capture.sgmodule` / `xingchi-run.sgmodule`：保留 v1.0.0 历史文件（已弃用），仍固定旧脚本；**不要与新版同时启用**。
- `tests/test.js`、`tests/notify.test.js`、`tests/stats.test.js`、`tests/module.test.js`、`TEST-RESULTS.txt`：离线测试及结果。`SOURCE-API-NOTES.md`：官方依据及边界。

## Surge 要求与单模块安装

使用支持模块参数表的最新稳定版 Surge。HTTP 安全选项要求 iOS 5.9.0+ / Mac 5.5.0+；官方参数表章节标注 Mac 5.5.0+，没有给出 iOS 参数表最低版本，本项目不猜测。若看不到参数表或占位符未展开，不要继续捕获；升级 Surge。`capture_enabled` 参数异常时脚本安全停止，不以字符串真值猜测；时间参数没有运行时范围校验。`wake-system=1` 是 iOS 唤醒选项。

1. **先停用所有旧星驰模块**，包括旧统一模块 v1.1.0、旧的两个分离模块、本地版、v1.0.0及其他仓库版本，并等待正在运行的脚本结束（不确定时至少4分钟）。不要安装多个副本。
2. 只安装 `Xingchi.sgmodule`，不要当作完整代理配置导入。
3. 默认 `capture_enabled=false`。同设备 v1.0.0 已有有效凭据可直接沿用，无需为升级强制重新登录；更早的非兼容版本按首次捕获流程处理。

发布标签下载（最终发布报告另附更严格的固定最终提交 SHA 安装链接）：

https://cdn.jsdelivr.net/gh/jiuyueqingcheng/xingchi-surge-checkin-safe@v1.3.0/Xingchi.sgmodule

[安装统一模块](surge:///install-module?url=https%3A%2F%2Fcdn.jsdelivr.net%2Fgh%2Fjiuyueqingcheng%2Fxingchi-surge-checkin-safe%40v1.3.0%2FXingchi.sgmodule)

更严格的做法是使用固定提交 SHA 的安装链接（见本版本发布说明），tag 在极端情况下理论上可被移动，提交 SHA 不可变。

如 GitHub 网页无法打开自定义 scheme，请将 HTTPS 地址复制到 Surge 模块管理的 URL 安装入口。语法依据 [官方 URL Scheme](https://manual.nssurge.com/tools/url-scheme.html)，未实际点击安装。

模块通过 HTTPS 下载固定提交的脚本（v1.3.0 的 `checkin.js` 固定提交见发布说明），无需放置本地 JS。GitHub/CDN仅处理普通脚本下载，账号 API 请求仍仅发往 `xingchiapi.com`，凭据不上传托管服务。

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

在项目目录运行：

```sh
node --check checkin.js && node --check capture.js
node tests/test.js && node tests/notify.test.js && node tests/stats.test.js && node tests/module.test.js
```

v1.3.0 共 **80 项**离线测试，全部通过（Node v22.23.4，2025-12-09 实际复跑）：

| 文件 | 数量 | 覆盖内容 |
| --- | --- | --- |
| `tests/test.js` | 46/46 | v1.0.0/v1.1.0 业务与开关测试全量保留；v1.3.0 只把断言从“总请求数”改为“签到 GET/POST 请求数”，因为新增了 1 个可选统计 GET |
| `tests/notify.test.js` | 15/15 | 通知字段完整性、账号脱敏（邮箱/用户名）、金额缺失不伪造、统计字段缺失显示“未获取”、统计错误原文与额外字段不进入通知、多行格式 |
| `tests/stats.test.js` | 7/7 | 统计超时/重定向/畸形响应/连续 401 均不影响签到，凭据不被改写，Bearer 只发往预期 URL |
| `tests/module.test.js` | 12/12 | 模块三参数、五字段 cron、1440 种每日时间、capture 开关独立性、固定脚本提交与文件指纹 |

模板替换与五字段检查由离线测试模型实现，并非 Surge 实际解析器；测试辅助范围检查不安装到模块，不代表用户输入受到强制验证。所有测试使用 Node VM 模拟 Surge API、存储、时钟和 HTTP 回调，完全离线，**不实际登录、不刷新真实 token、不签到、不安装模块**。

**未在真实 Surge JavaScript 引擎或真实账号上做端到端验证**；模块语法/API 依据官方文档核对，不等于设备实测。统计接口（`/api/v1/usage/dashboard/stats`）及其三个字段未用真实账号验证。网站接口、字段、验证码策略均可能改变。iOS 后台/系统限制、网络故障、设备关机、Surge 关闭会导致定时任务错过，`wake-system` 不是必达保证；脚本不补发过去日期签到。
