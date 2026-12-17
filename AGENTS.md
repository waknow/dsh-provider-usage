# AGENTS.md

面向在本仓库动手的人（以及代理）。**每次改动前先读本文件**：它固定这个插件的架构边界、线协议和数据口径。`README.md` 只描述用户看到的行为；两者冲突时，架构与约束以本文件为准，并同步修正 README。

仓库托管在 GitHub（`waknow/dsh-provider-usage`），默认分支 `main`；CI 只跑 `npm test` 与 `npm run check`，发布走语义化 tag + GitHub Release。提交与发布细则见 `CONTRIBUTING.md`。

## 0. 一句话架构

一个 DSH bundle 插件，同一个包两个半：

- **Host 半**（`index.js` + `host/*.js`，纯 ESM）：从 Models 页已经写好的 `llm-pi-ai` 配置发现供应商、从凭据服务解析 key、在 Host 进程内请求各服务的用量接口，归一化后暴露只读快照路由 `/provider-usage/state`，以及显式的 Open Design Control Key 配置路由 `/provider-usage/opendesign-key`（用户主动提交时才写 DSH 凭据库）。
- **Browser 半**（`client.js`，手写 `window.__ModuleLoader__` 工厂，无构建）：在 `conversation.input.right`（模型选择器左侧）注册一个用量环，环前是当前服务的品牌 logo，另有单服务弹框与页内总览，**只读**上面的路由，不接触任何供应商接口、不接触密钥。
  当前服务的判定：优先取 Session 的 `modelSelection` 投影（`next` → `lastUsed`）；投影为空（新会话还没发消息）时读模型选择器共享的 `ctx.modelDirectories` 目录快照的 `current`；只有完全没有当前服务信息时才退回 Host 快照的全局最高占用。一旦识别到当前服务，读数只能来自该服务；它没有可用读数（未识别、被剔除或探测失败）时圆环整体隐藏，不回退到其他服务；Open Design 例外，保留可点击的 logo 入口但隐藏进度环与百分比。`modelDirectories` 是可选客户端服务（`ctx.get` 拿不到就跳过），不要为它加硬依赖。

```
Models 页配置(settings.describe) + 凭据存储(credentials.resolve)
                     │  仅 Host 进程
                     ▼
index.js → host/routes.js → host/usage.js ─┬→ host/providers.js
                                            ├→ host/opencode.js
                                            ├→ host/opendesign.js
                                            ├→ host/http.js
                                            └→ host/values.js
                     │  GET provider-usage/state（仅回环/内网来源）
                     ▼
client.js —— 圆环 / 单服务弹框 / 页内总览（纯渲染，60s 轮询）
```

## 1. 快速开始

### 命令

**没有构建、没有 linter、没有测试框架、没有运行时依赖。不要引入。**

```bash
npm test        # node --test，覆盖 client / usage / plugin
npm run check   # 逐个 node --check（client、Host、测试）
```

注意：`node --check` 只检查**第一个**参数，所以 `npm run check` 用循环逐个检查。

手工验证（端口换成你实际跑 `dsh web` 的端口）：

```bash
curl -s http://127.0.0.1:<port>/provider-usage/state | head -c 1200
```

正常回答是 `{"ok":true,"value":{...}}`；公网来源必须是 403。

### 安装（二选一，绝不叠加）

方式 A（bundle，推荐）：包放进 profile 可解析的位置，在 `~/.dsh/profiles/web/package.json` 的 `dependencies` 加 `"@local/dsh-provider-usage": "link:<repo路径>"`，并把包名加进 `dsh.profile.bundles`。

方式 B（直接插一行）：在 `~/.dsh/profiles/web/cordis.patch.yml` 追加

```yaml
- insert:
    - id: provider-usage
      name: '@local/dsh-provider-usage'
```

同一个 `id` 出现两次会让 Loader 报重复条目。

### 生效方式

- `host/*.js`、`index.js` 是 ESM：**改完必须重启 `dsh web`**。
- 只改 `client.js`：由 Client Modules 的产物监听热更新到浏览器，不必刷新。
- 改 `package.json` 的 `dsh.client` 声明（或首次新增 client 半）：只在 profile 启动时扫描，需重启。
- `cordis.patch.yml` 走 profile 的 `patchReload: live`，Host 半即时挂载。

## 2. 目录与职责边界

| 路径 | 职责 | 不该出现在这里 |
| --- | --- | --- |
| `index.js` | Cordis 插件入口：`name` / `inject = ['webServer']` / `apply(ctx, config)`；options 夹取；用 `ctx.effect` 注册并释放路由 | 任何供应商解析、归一化逻辑 |
| `host/routes.js` | `/provider-usage` 前缀路由：信任围栏 → 方法 → URL → `service.state()` / Control Key 配置动作 → JSON 信封 | 上游请求、provider payload 解析 |
| `host/usage.js` | 编排：发现 → 并发探测 → 过滤 `unsupported` → 选主窗口 → 附加 token/成本 → 快照缓存/并发合并；Ollama 归一化与总览聚合也在此 | 具体供应商字段解析（放对应 normalizer） |
| `host/providers.js` | 从 `settings.describe()` 发现 `providers` 字典；按端点 host 分类；`resolveApiKey` 的凭据优先级；Open Design Control Key / 工作区覆盖解析 | 固定供应商 id / 固定 API 路径 |
| `host/opencode.js` | OpenCode Go 三个接口的归一化 + 兜底额度常量 | HTTP 传输、缓存 |
| `host/opendesign.js` | Open Design `billing/preflight` / `workspaces/current` 的纯归一化 | HTTP 传输、凭据读取、缓存 |
| `host/http.js` | JSON 写出、`asObject`、`UpstreamError`、`codeForStatus`、`requestJson` | 供应商语义 |
| `host/values.js` | 无依赖标量助手：`numberOr` / `timeOr` / `isoOr` / `percentOf` / `round` / `projectWindow` | 任何 IO |
| `host/access.js` | 回环 + 私网来源判定 | 认证、cookie、Origin 策略 |
| `client.js` | 浏览器半：模块级共享 store、轮询、格式化、圆环、供应商 logo mask、弹框、总览、en/zh 字典、样式注入、错误边界 | 供应商 payload 解析、fetch 第三方、密钥 |
| `cordis.patch.yml` | 插入插件行（`id: provider-usage`） | 配置默认值（默认值在 `index.js`） |
| `package.json` | `exports`（`.` / `./client` / `./package.json`）、`dsh.bundle.patch`、`dsh.client`、`files` 白名单、`engines.dsh`、`version` | 依赖 |
| `test/usage.test.js` | 纯归一化/选择/总览/成本的单测，夹具是真实接口形状 | 网络、DOM |
| `test/plugin.test.js` | 插件形状：`inject`、`name`、单路由注册与释放、异常配置 | 真实 Cordis 容器 |
| `docs/preview-*.png` | README 截图 | 测试依据 |
| `README.md` | 用户文档（中文） | 内部实现细节 |

## 3. 依赖方向（防漂移）

固定分层，**只能向下依赖**：

```
index.js
  ├─ routes.js ── access.js, http.js
  └─ usage.js ── http.js, opencode.js, opendesign.js, providers.js, values.js
                     opencode.js ── http.js, values.js
                     opendesign.js ── http.js, values.js
                     providers.js ── http.js
                     http.js / values.js / access.js ── （无内部依赖）
```

规则：

- `host/values.js` 与 `host/http.js` 是最底层；**不得**被允许导入 `usage.js` / `routes.js` / `index.js`。
- 归一化函数必须保持**纯函数**：输入 payload（+ `now`），输出普通对象。不要在里面读 `ctx`、`process.env`、`Date.now()`（`now` 走参数）、fetch 或写日志。
- Browser 半**不能** import Host 文件；Host 半**不能** import `client.js`。两者只通过 HTTP 线协议耦合。
- 新增供应商族只能在 `host/` 内扩展（见 §9-A），不要把它塞进 `routes.js` 或 `client.js`。

## 4. 数据流与安全不变量（不可协商）

1. **密钥永不离开 Host 进程。** 响应里只能出现：供应商 `id` / `name` / `kind`、百分比、金额、ISO 时间、token 计数、窗口 id、稳定错误码与错误文本，以及 Open Design Control Key 的 UI 安全状态（`configured` / `source` / `writable`）。**不得**出现 `baseURL`、`apiKeyEnv`、key 值、上游 URL、上游响应原文。唯一例外是用户显式提交配置时 client→Host 的 `POST /provider-usage/opendesign-key` 请求体里的 `key`；它只在 Host 内存中校验并写入凭据库，不记录、不回显。
2. **Browser 半从不直连上游。** 页面只请求同源文档相对路径 `provider-usage/state`（`<base href="./">`），由 Host 代理。不要为了"少一跳"在 client 里 fetch 供应商。
3. **查询只读，唯一显式写入口是 Control Key 配置路由。** 不写 Models 配置、不触发采集、不发消息；只有用户点击保存/清除时经 `POST`/`DELETE /provider-usage/opendesign-key` 写入 DSH 凭据库的 `OPENDESIGN_CONTROL_KEY`。变更请求必须携带 `x-provider-usage-action: opendesign-key` 头（阻止跨站表单触发），校验密钥格式并拒绝 `sk-amr-` 推理 key；除凭据库外无副作用。
4. **信任围栏**（`host/access.js`）：仅 `::1`、`127.*`、`::ffff:` 解包后的回环与 RFC1918 / 169.254 / CGNAT(100.64/10) / ULA(`fc00::/7`) 私网来源；其余一律 403。路由**不在** `/api` 下，因此不享受 shell 的 Host/Origin/cookie 认证——不要以为搬进 `/api` 就"顺便有了认证"。
5. **错误信息不含敏感内容。** `describeError` 只透出 `UpstreamError.code` 或 `Error.message`；Host 日志只 warn 快照失败原因。不要把 key、完整 URL 或响应体写进错误/日志。
6. 路由响应带 `cache-control: no-store`、`referrer-policy: no-referrer`；JSON 写出统一走 `writeJson`，不要手写 header。

## 5. 线协议（Host ↔ Browser，冻结契约）

### 信封

- 成功：`200 {"ok":true,"value":<snapshot>}`
- 失败：
  - `403 {"ok":false,"error":{"code":"forbidden",...}}`（不可信来源）
  - `405`（非 GET/HEAD）、`400`（畸形 URL）、`404`（非本前缀路径）、`500`（handler 抛错）
  - **快照失败**：`200 {"ok":false,"error":{"code":"internal",...}}`（HTTP 成功、业务失败；client 以 `payload.ok !== true` 判错）

### snapshot

```jsonc
{
  "fetchedAt": 1764000000000,
  "providers": [{
    "id": "opencode-go",            // llm-pi-ai 的 route key
    "name": "OpenCode Go",          // displayName || id
    "kind": "opencode",             // "opencode" | "ollama" | "opendesign"
    "status": "ok",                 // "ok" | "error"（unsupported 已在 Host 过滤）
    "windows": [{
      "id": "monthly",              // rolling|weekly|monthly|allowance
      "percent": 39.41,             // 0..100，已夹取
      "startedAt": "…ISO…",         // 可缺省
      "resetsAt": "…ISO…",          // 可缺省
      "limitUSD": 60,               // 可缺省（只有百分比时）
      "usedUSD": 23.64609,          // 可缺省
      "projection": { "percent": 55.2 }, // 可缺省
      "source": "console"           // console|public|balance
    }],
    "primary": { "windowId": "monthly", "percent": 39.41 }, // 可缺省
    "subscription": { "startsAt": "…", "endsAt": "…", "cancelAtPeriodEnd": false }, // OpenCode，可缺省
    "period": { "from": "…", "until": "…" },                                        // Ollama，可缺省
    "tokens": {                      // 可缺省
      "total": 1816369442,           // 服务端口径合计
      "requests": 8141,
      "input": 0, "cachedInput": 0, "output": 0, // 仅 Ollama 有拆分
      "source": "activity"           // activity|provider
    },
    "costPerMillion": 0.013,
    "controlKey": {                 // 仅 kind=opendesign，可缺省（UI 安全状态，不含密钥）
      "configured": true, "source": "stored", "writable": true
    },
    "error": { "code": "unauthorized", "message": "…" } // 仅 status=error
  }],
  "selection": { "providerId": "opencode-go", "windowId": "monthly", "percent": 39.41 }, // 可缺省
  "overview": {
    "percent": 20.8,                 // 可缺省（无任何美元额度时）
    "usedUSD": 25, "limitUSD": 120, "projectedUSD": 0,
    "windows": 4, "providers": 2,
    "parts": [{ "providerId": "…", "name": "…", "kind": "…", "windowId": "…",
                "percent": 39.41, "usedUSD": 23.64609, "limitUSD": 60 }]
  }
}
```

### 兼容策略

- **只做增量演进**：新增字段必须可选，Host 先发、client 后读；client 必须能接受旧 Host（缺 `primary` / `overview` / `tokens` / `projection`）。
- client 已有两处旧 Host 兜底：`primaryOf()` 从窗口推导主窗口、`overviewOf()` 从各主窗口重算总览。新增聚合字段时保留这两条路径，不要在 client 里假设字段一定存在。
- 字段重命名 = 破坏性变更，必须 Host 与 client 同批改，并同步本文件、README、测试。

### 错误码

Host `codeForStatus`：`unauthorized` / `forbidden` / `not-found` / `rate-limited` / `upstream` / `http`；`requestJson` 另产生 `timeout` / `network` / `invalid-response`；`resolveApiKey` 路径产生 `no-credential`；Open Design 探测另产生 `control-key-required`（缺少 Control Key）与 `no-subscription`（工作区无生效套餐）；Control Key 配置路由另产生 `invalid-key`（空值/含空白/`sk-amr-` 推理 key）、`credentials-unavailable`（当前 profile 无凭据服务）、`write-failed`（凭据库写入/清除失败）；其余 `unknown`。

**新增错误码必须同时**在 `client.js` 的 `EN` 与 `ZH` 加 `error.<code>`，否则中文界面会直接漏出 Host 的英文 message（`localizeError` 找不到 key 时回退 message）。

### Open Design Control Key 配置路由

路径固定为 `/provider-usage/opendesign-key`，同属 `/provider-usage` 前缀与信任围栏：

- `GET`（或 `HEAD`）：`200 {"ok":true,"value":{"configured":boolean,"source":"stored"|"env"|"cli"|"none","writable":boolean}}`，不返回密钥或掩码。
- `POST` body `{"key":"vela_ctrl_…"}`：要求请求头 `x-provider-usage-action: opendesign-key`；校验通过后写入 `credentials.set('OPENDESIGN_CONTROL_KEY', key)`，返回同样的健康状态 `{ok:true,value:status}`；非法值返回 `200 {"ok":false,"error":{"code":"invalid-key",…}}`。
- `DELETE`：同样要求 `x-provider-usage-action: opendesign-key`；只清除凭据库中解析到的那一个 stored 引用（默认 `OPENDESIGN_CONTROL_KEY`），环境变量与 `~/.amr/config.json` 回退不受影响；返回最新状态。
- 两个写方法都把 `snapshotAt` 置零使下一次快照重新探测；客户端随后调用 `probe(true)`。动作头缺失返回 403，其他方法返回 405，请求体超过 4 KiB 按非法 key 处理。

## 6. 归一化与口径（Host 内部不可变语义）

### 窗口对象

所有供应商最终统一成同一 window 形状（`id/percent/startedAt/resetsAt/limitUSD/usedUSD/projection/source`）；Browser 半**不解析任何供应商 payload**。

- `percent` 一律 `percentOf()` 夹到 0..100，再按各自精度 `round()`。
- 金额单位：OpenCode Console 是 **micro-cents 字符串**，1 美元 = `100_000_000`；转换只允许在 `host/opencode.js` 内做。Open Design 只给 `usedCredits` / `limitCredits` 字符串，在 `host/opendesign.js` 内用 BigInt 折算百分比，不折算成美元（credits 与页面美元标价不是同一套口径）。
- `timeOr`：数字 < 1e12 视为**秒**，否则毫秒；字符串走 `Date.parse`。ISO 输出统一 `isoOr`。
- `projectWindow` 仅在窗口已过 3%～99.5% 且 `percent > 0` 时给出预测；不要放宽这两个阈值（会把刚开始的窗口预测成天文数字）。

### 每服务主窗口 / 全局选择 / 总览

- `primary` = **该服务所有窗口中 percent 最高者**（不是"月度"），并列取先出现的窗口。
- `selection` = 所有 `status === 'ok'` 且有 `primary` 的服务里 percent 最高者；并列时**保留配置顺序在前者**（`>` 而非 `>=`）。
- `overview.percent` = 各服务主窗口的**金额加权**：`Σ usedUSD / Σ limitUSD`；只统计主窗口有 `limitUSD` 的服务。没有美元额度的服务仍进 `parts` 和 `windows`，但不进加权总额。
- **不同窗口期绝不混算**：5 小时 / 每周 / 每月只取各服务自己的最高档参与总览。
- `overview.windows` 统计所有 `ok` 服务的全部窗口数；`overview.providers` = `parts.length`。

### token 与每百万成本

- **只使用服务端口径**：OpenCode 用 Console activity 的订阅期 `totalTokens` 求和；Ollama 用 usage buckets 求和；Open Design 控制面不提供 token/花费明细，`tokens` 缺省。**禁止**用本机 DSH 日志凑数（同一订阅含 opencode CLI、多机、多编辑器，会系统性偏小并带歪成本行）。
- `tokens.total`：优先取服务端 `total`；否则 `input + output`；`source` 缺省补 `'provider'`。
- `costPerMillion` = 主窗口 `usedUSD / total * 1_000_000`，4 位小数；`total <= 0` 或 spend 缺失时为 undefined。它是**实际结算价**，不是价目表价格。
- OpenCode activity 的 `listUSD`（list 价）只是附带字段，**不参与**成本计算。

### 供应商口径速查

| 指标 | OpenCode Go（`opencode.ai`） | Ollama Cloud（`ollama.com`） | Open Design（`amr-link.open-design.ai`） |
| --- | --- | --- | --- |
| 额度窗口 | `rolling`(5h) / `weekly` / `monthly` | 单一 `allowance`（计费周期） | `durationSeconds`=18000 → `rolling`(5h)，604800 → `weekly`；按时长升序 |
| 金额 | `/console/api/go/status` 的 `usedMicroCents`/`limitMicroCents`（精确） | `allowance_usd - balance_usd` | 仅百分比：control-plane `billing/preflight` 的 `usedCredits`/`limitCredits` 字符串（BigInt 折算，不转美元） |
| 百分比兜底 | `<base>/usage` 百分比 + 常量 $12/$30/$60 折算 | 无 | 无；推理 key 读不到额度 |
| 重置 | meter `resetsAt` → public `resetsAt` → 月度用订阅 `endsAt` | `period.until` | 窗口自己的 `resetsAt` |
| token | `/console/api/activity/go` 按日 `totalTokens` 求和（无输入/输出拆分） | `/api/usage` buckets 的 input/cached/output 求和 | 不提供 |
| 订阅/周期 | `access.startsAt` / `endsAt` / `cancelAtPeriodEnd` | `period.from` / `until` | 不提供（只按窗口重置） |

### 探测优先级与失败语义

- OpenCode：**Console meter 优先**，公开百分比仅兜底；activity 是可选附加读（失败只会让 token 行不可用，不影响金额/百分比）。Console meter 读不到且公开窗口也为空 → `invalid-response`。
- Ollama：`/api/balance` 必须成功；`/api/usage` 可选。balance 无可用额度 → `invalid-response`。
- Open Design：固定控制面 `https://amr-api.open-design.ai/api/v1`；先读 `/workspaces/current` 取 `activeWorkspaceId`（`OPENDESIGN_WORKSPACE_ID` / `VELA_WORKSPACE_ID` 可覆盖），再带 `Authorization: Bearer <Control Key>` 与 `x-vela-workspace-id` 读 `/workspaces/{id}/billing/preflight`（解包 `codingPlan`，校验请求的工作区与成员身份）。**sk-amr 推理 key 绝不发往控制面**；缺 Control Key → `control-key-required`，结构/工作区不匹配 → `invalid-response`，`eligible:false` 且无窗口 → `no-subscription`。不查钱包、不查 token。
- 上游 `not-found` → `status: 'unsupported'`，**从 providers 中整体剔除**（不占位置、不报错）；其余失败 → `status: 'error'` + `error`，仍出现在弹框/总览里。
- 缺 key → `status: 'error'` + `code: 'no-credential'`。
- 单个服务失败**不得**让整次快照失败；`probeAll` 用 `Promise.all` + 每服务的 try/catch 兜住。

### 凭据解析优先级（`resolveApiKey`）

1. `credentials.resolve(apiKeyEnv)` 返回值（Models 页写入的凭据存储；其自身会回退 env）
2. `process.env[apiKeyEnv]`
3. 配置里内联的 `apiKey`

注意：当前 `llm-pi-ai` schema **不产生** `apiKey` 字段，第 3 条是为自包含/旧配置保留的兼容路径，不要依赖它做新功能。

### Open Design 控制面凭据优先级

推理 key（`sk-amr-…`）只管模型调用，控制面只认 Control Key（`vela_ctrl_…`）。`resolveOpenDesignControlKey` 依次读：

1. `credentials.resolve('OPENDESIGN_CONTROL_KEY')`，再 `credentials.resolve('VELA_CONTROL_KEY')`（拒绝 `sk-amr-` 值，继续向下找）
2. `process.env.OPENDESIGN_CONTROL_KEY`，再 `process.env.VELA_CONTROL_KEY`
3. 本机 vela/桌面端登录态：`$AMR_HOME/config.json`，否则 `~/.amr/config.json` 的 `profiles.prod.controlKey`（再退其它 profile / 顶层 `controlKey`）

文件读取失败或解析失败一律当作未配置，不写日志、不回显内容；工作区只取 `OPENDESIGN_WORKSPACE_ID` / `VELA_WORKSPACE_ID` 或 `workspaces/current` 返回的 `activeWorkspaceId`。

`inspectOpenDesignControlKey(ctx)` 返回内部 `{ key, source, ref, writable }`；快照与 GET 路由只暴露 `describeOpenDesignControlKey` 的 `{ configured, source, writable }`（`source`：凭据库 `stored` / 环境型来源 `env` / 本机登录 `cli` / 未配置 `none`）。界面保存总是写 `OPENDESIGN_CONTROL_KEY`；清除只删 `source=stored` 对应的那个引用，因此 env 或 CLI 来源在清除后仍会继续显示为已配置。

### 缓存与轮询

- Host：快照复用 `pollIntervalMs`（默认 60s，夹取 10s–1h）；`inflight` 去重（并发请求共享同一次探测）；`?refresh`（任意值）强制刷新。
- 探测失败且有旧快照 → 返回旧快照；无旧快照才抛。
- client：`POLL_MS = 60000`、`FETCH_TIMEOUT_MS = 9000`；页面隐藏时不轮询，重新可见且数据超过 1s 时补一次；手动刷新走 `?refresh=1`。
- client 的 60s 与 Host 的默认 60s 是**同一条节奏**；改任一侧都要检查另一侧，避免"刷新按钮看起来没反应"。

## 7. Host 半约束

- 纯 ESM、具名导出。`index.js` 必须继续导出 `name = 'provider-usage'`、`inject = ['webServer']`、`apply`。**不要**加 `default export`、CommonJS 或 TypeScript。
- `webServer` 是唯一硬依赖；`settings`、`credentials` 用 `optionalService(ctx, name)`（`ctx.get` + try/catch）**弱读**，不得写进 `inject`（否则缺少该服务的组合里插件整体不激活）。
- 路由只能通过 `ctx.effect(() => { const disposers = registerRoutes(...); return () => … }, 'label')` 注册/释放；`register` 返回 disposer，释放时忽略已释放错误。
- options 只在 `normalizeOptions` 夹取：`pollIntervalMs` ∈ [10000, 3600000]，`requestTimeoutMs` ∈ [1000, 30000]；非法/缺省回落默认值。不要在探测路径里再读 config。
- 出站请求统一 `requestJson`：GET、`redirect: 'follow'`、`AbortController` 硬超时、`accept-encoding: identity`。**identity 不是可选项**：Host 的代理 undici 包装可能丢掉 `content-encoding` 和自动解压，带压缩的响应会解析成乱码（同类代理包装的已知问题）。
- `requestJson` 的 `user-agent: dsh-provider-usage/<version>` **必须与 `package.json.version` 同步**；改版本时两处一起改。
- 新增上游调用必须走 `requestJson`（统一错误码/超时/UA），不得直接 `fetch`。
- `UpstreamError` 的 code 是线协议的一部分（见 §5 错误码），不要随手新增自定义 code 而不加 client 文案。
- 归一化函数尽量导出，便于 `test/usage.test.js` 直接测；不要把它们包进闭包。
- Control Key 写入函数（`setOpenDesignControlKey` / `clearOpenDesignControlKey` / `describeOpenDesignControlKey`）放在 `host/providers.js`，路由只调用 usage service 的 `controlKeyStatus` / `setControlKey` / `clearControlKey`；不要从 `routes.js` 直接 import providers，不要在路由里读取/记录密钥。

## 8. Browser 半约束

### 模块格式

- 保持手写 `window.__ModuleLoader__.load({ id: '@local/dsh-provider-usage', factory(require) { … return { inject, apply } } })`，无 JSX、无构建、无 `import`/`require` 语句（只有工厂形参 `require`）。
- 只 `require('react')` / `require('react-dom')`（shell 的基线模块）。要引入别的 shell 包，必须同时把包名加进 `package.json` 的 `dsh.client.external`，否则运行时解析失败。
- 代码风格沿用现状：`var` + `function` 表达式、无类字段语法、无可选链；这是手写产物，不是源码编译结果。
- 运行时 Cordis 注入是 `inject: ['slots', 'locale']`；`package.json` 里的 `dsh.client.inject` 只是**信息性包依赖**（不是 Cordis 服务注入），两者含义不同，别混。

### 槽位与视觉

- 唯一注册：`slots.inject('conversation.input.right', () => slots.register({ name: 'conversation.input.right', id: 'provider-usage', order: 20, locale: NS }, GuardedRing))`。这是 list 槽位，宿主把它的内容渲染在模型选择器**之前**（左）；不要新增第二个槽位注册，也不要挪回 `conversation.composer.dock`。
- 不改圆环几何：14px viewBox、半径 5.5、2px stroke、`stroke-linecap: round`；触发器高 28px、圆角 8px，与相邻的模型选择器对齐。dock 里只剩官方条目，圆环的 `order: 1` 已随迁移删除。
- 环前的品牌 logo **始终跟随当前模型服务的 provider**；按线协议里的 `provider.kind` 选择（`opencode` / `ollama` / `opendesign`，其它 kind 走首字母 tile）。实现为内嵌 alpha mask + `currentColor`，随主题/悬停变色：不要在 CSS/JS 里写死品牌色，也不要新增静态资源路由或外链图片。
- 颜色只用 `--dsw-alias-*` / `--dsw-specific-*` 设计 token（可带 `#fff` 之类兜底）；不要在 CSS 里写死主题色。阈值固定：≥95% error、≥80% warn、其余 `--dsw-alias-chart-messages`。
- 弹框/总览必须 `ReactDOM.createPortal(..., document.body)`（composer 工具行与卡片会裁剪）；支持 Esc、点遮罩、关闭按钮、点外部关闭；焦点先落到关闭按钮。
- 样式通过 `STYLE_ID = 'dsh-provider-usage-style'` 只注入一次，并用 `ctx.effect` 注册移除；不要每次渲染 append 新 `<style>`。
- 渲染失败必须被 `guarded()` 错误边界吞掉（返回 null），不能把 composer 一起打挂。
- 没有可用供应商时 `UsageRing` 返回 `null`；已经识别到当前模型服务（`modelSelection` 或模型目录 `current`）但它没有可用读数（无用量接口、未识别、被剔除，或当前 provider 在 `providers` 里但 `status: 'error'`）时同样返回 `null`，**不得**借用 `state.selection` 的其他服务读数；弹框/总览在不可用时自动关闭。唯一例外是当前 provider 的 `kind === 'opendesign'`：没有可用读数时仍渲染可点击的品牌 logo（不渲染进度环与百分比），点击打开详情弹框显示错误与 Control Key 配置入口。只有会话完全没有当前服务信息（投影与目录都为空）时才退回 Host 快照的全局最高占用。这些行为是需求，不要再加回其他服务读数回退。

### 数据与文案

- 只读 `ROUTE = 'provider-usage/state'`（**无前导斜杠**，依赖 `<base href="./">`），`credentials: 'same-origin'`、`cache: 'no-store'`；`payload.ok !== true` 视为错误。
- 模块级只有一个 `view` store + `listeners` + `pending`：所有挂载实例共享一次轮询。不要每个组件各自轮询；唯一允许组件内发起的 fetch 是 `ControlKeyForm` 对 `provider-usage/opendesign-key` 的用户触发的 `POST`/`DELETE`（同样用无前导斜杠的相对路径、同源、`no-store`，并带 `x-provider-usage-action: opendesign-key`）。
- Control Key 表单只对 `kind === 'opendesign'` 的当前服务详情弹框（仅在未配置时显示输入表单，无论服务是否有可用读数） / 总览里的 Open Design 卡片（始终显示）显示：显示 `{configured, source, writable}` 状态；未配置时直接展开 `type=password` 输入框；已配置后详情弹框不再显示密钥区块，只在总览卡片里折叠为状态行 +「更换」+（仅 `source === 'stored' && writable` 时）「清除」，点「更换」才展开输入并带「取消」。**不得**回填或展示已保存密钥，输入框在保存/清除成功后清空；`writable=false` 时禁用输入与按钮并提示。保存/清除成功后调用 `probe(true)` 刷新快照。
- 总览弹框的 provider 卡片与占比 chips 以「正在使用的 provider」开头（`activeProviderId` 取当前模型的服务；缺失时退 `state.selection.providerId`），其余保持 Host 快照的配置顺序；不要改动 Host 的 `selection`/`overview.parts` 顺序口径。
- `useProjection('modelSelection')` 的形状是 `{ next, lastUsed }`，`provider` 是 route key；优先 `next`，缺失时回退 `lastUsed`，再读模型目录 `current`，最后才在完全没有当前服务信息时回退 `state.selection`。
- 所有用户可见文案必须同时进 `EN` 与 `ZH`（key 集合一致）；运行期优先用 `props.t`（locale 服务），否则按 `document.lang` 选内置字典。新增 `window.<id>`、`error.<code>`、总览/弹框字段时，两份字典一起加，否则中文界面会漏英文。
- 格式化只在 client：`formatTokens`（K/M/B，<100 保留 1 位）、`formatUSD`、`formatUSDPrecise`、`formatPercent`、`formatClock`、`formatDay`(MM/DD)、`formatCountdown`；不要把这些搬到 Host，也不要让 Host 返回预格式化字符串。

## 9. 常见修改工作流

### A. 新增一个供应商族（例如某家也有用量接口）

1. `host/providers.js`：`KINDS` 加一条 `{ kind, host }`（host 精确匹配或以 `.` 结尾匹配；不要按 URL 路径猜）。
2. 新建/扩展 `host/<family>.js`：一个纯 `normalize*(payload, now)`，输出统一 window 形状；金额、百分比、重置时间、token 的计算都留在这里，并导出便于测试。
3. `host/usage.js`：加 `probe<Family>`（用 `requestJson`，可选接口 `.catch(() => undefined)`），在 `probeProvider` 里按 `kind` 分派；决定 `not-found`/无额度时抛 `UpstreamError` 的 code。
4. `client.js`：窗口 id 需要新标签时，`EN`/`ZH` 加 `window.<id>`；成本/token 展示若走新形状，确认 `TokenStats` 与 `WindowRow` 能兼容（优先复用现有字段）。
5. `test/usage.test.js`：加真实 payload 夹具 + 断言（窗口数、percent、金额、重置、token、source）。
6. 同步 README 的供应商表格与「目前支持」列表。

### B. 新增/修改一个额度窗口或金额字段

1. 归一化层：窗口 `id`、`percent`、`limitUSD`、`usedUSD`、`resetsAt`、`projection` 必须齐全或显式缺省。
2. OpenCode 的窗口顺序由 `WINDOW_IDS` / `METER_NAMES` 固定，**不要**跟着 payload 顺序走。
3. client：`window.<id>` 两份字典；`tintFor`、`WindowRow`、`Gauge` 不需要改。
4. 若影响总览口径，补 `buildOverview` 的测试（加权只算主窗口、无 limit 只进 parts）。

### C. 修改 token 统计口径

1. 只允许服务端口径。确认数据来自 OpenCode `activity/go` 或 Ollama `/api/usage` buckets。
2. 拆分/合计规则：有 `total` 用 `total`，否则 `input + output`；`source` 保留服务端来源名。
3. `costPerMillion` 只在 `attachUsageStats` 里算；client 的兜底推导只在 Host 未给 `costPerMillion` 时生效。
4. 同步 README「本期 token 与每百万 token 成本」与「OpenCode 的 token 从哪来」两节。

### D. 改 UI / 文案 / 布局

1. `client.js` 的 CSS（`dsh-pu-` 前缀）+ 组件 + 两份字典。
2. 保持 ring 几何、28px 触发器和 logo mask；面板宽度 `min(320, max(220, vw-16))`、视口夹取逻辑别退化成溢出。
3. 截图变了就更新 `docs/preview-dock.png` / `preview-panel.png` / `preview-overview.png`，并检查 README 引用。
4. 只改 `client.js` 可热更新；Host 改动要重启，别在热更新里等 Host 变化。

### E. 改路由/线协议

1. 先改 `host/routes.js`（路径、方法、envelope），再改 Host 归一化/快照字段，最后改 `client.js` 读取。
2. 路径只能留在 `/provider-usage` 前缀内；client 的相对路径同步改。
3. 同步 §5 的字段表、README「安装」里的路由名、`test/plugin.test.js` 的路由断言。
4. 若改信任围栏或方法限制，补对应测试（当前只有形状测试，行为要手工 curl 验）。

### F. 改轮询/超时

1. Host 默认值在 `index.js` 的 `DEFAULTS`，夹取在 `normalizeOptions`；README「配置（可选）」同步。
2. client 的 `POLL_MS` / `FETCH_TIMEOUT_MS` 与之协调；`FETCH_TIMEOUT_MS` 必须大于 Host 单次上游超时，否则 client 先 abort。
3. 不要引入"打开弹框就高频刷新"——手动刷新已由 `?refresh` 提供。

### G. 改包元数据/安装形态

- `version` 改动时同步 `host/http.js` 的 UA。
- `files` 白名单必须覆盖新增的运行文件（`host/*.js` 已覆盖）；`exports` 三个键保持，尤其 `./package.json`（插件元数据读取依赖它）。
- `engines.dsh` 是声明的宿主下限（当前 `>=0.2.2-rc.1`）；只有实测过新宿主才调整，不要为了"看起来新"乱升。
- `cordis.patch.yml` 的 `id` 与 README 示例保持一致；不要新增第二个 row。

## 10. 测试

- `test/usage.test.js` 的夹具是 **2026-11-23 / 11-24 从真实接口抓下来的形状**（OpenCode usage/status/activity，Ollama balance/usage）；Open Design 的 `billing/preflight` 夹具是按公开控制面契约与社区实测形状合成的（无真实账号查询）。任一服务改协议，这里先红。
- 测试原则：归一化函数纯函数直测；固定 `NOW = Date.parse('2026-11-23T09:30:00.000Z')`，不要依赖真实当前时间。
- 覆盖点：host 分类、窗口数与顺序、Console 优先于公开百分比、早期 `rollingUsage` 形状、activity token 求和与 listUSD、Ollama 金额/周期/bucket 过滤、Open Design 嵌套 preflight / 按 `durationSeconds` 识别窗口 / 工作区校验 / Control Key 解析与存储生命周期、`costPerMillion`、primary 选择、`selectDefault`、`buildOverview` 加权（含无金额服务只进 parts）。
- `test/plugin.test.js` 覆盖插件形状：`inject`、`name`、单前缀路由注册/释放、缺省/畸形 config 不抛，以及 Control Key 配置路由的 GET/POST/DELETE、动作头、非法 key 与只读 state 的 405。
- 改 `host/` 下任何纯函数后，**至少**跑一次 `npm test`；改 `client.js` 至少跑 `node --check client.js`；改多个文件时用 §1 的 `npm run check`。
- 不新增测试框架、不引入断言库、不把测试改成快照文件。

## 11. 文档与元数据同步清单

改到以下内容时，必须同步对应位置（这是最容易被漏掉的漂移来源）：

| 改动 | 同步到 |
| --- | --- |
| 供应商/接口/窗口/金额口径 | 本文件 §6 表 + README「目前支持」/「数据来源」/「已知边界」 |
| token 或成本口径 | README「本期 token 与每百万 token 成本」+「OpenCode 的 token 从哪来」 |
| 路由路径/方法/信任围栏 | README「安装」+ 本文件 §4/§5 |
| 轮询/超时/config 键 | README「配置（可选）」+ 本文件 §6/§9-F |
| 版本 | `package.json.version` + `host/http.js` UA + `CHANGELOG.md` + GitHub Release |
| UI 截图 | `docs/preview-*.png` + README 图片引用 |
| 安装说明/包名/row id | README「安装」+ `cordis.patch.yml` + `package.json` |

## 12. 反模式（Do NOT）

- **不要**加构建步骤、打包器、linter、测试框架、TypeScript 或任何运行时依赖。
- **不要**从 Browser 半直连供应商接口，也不要把 key/baseURL 放进响应、日志、DOM 或错误消息（用户提交的 Control Key 只允许出现在 `opendesign-key` 请求 body 与 password 输入框的瞬时值里）。
- **不要**用本机 DSH 日志统计 OpenCode token（会系统性偏小，且成本行失真）。
- **不要**把不同窗口期混进"综合占用"，也不要把非主窗口加进加权总额。
- **不要**在 `client.js` 里解析供应商 payload、写死某个供应商的字段名。
- **不要**在 `host/routes.js` 里长供应商分支——分支属于 `usage.js` / normalizer。
- **不要**把路由搬出 `/provider-usage` 前缀、加前导斜杠、或改成 `/api` 下的动态路由。
- **不要**改圆环的 14px/2px 几何、把注册挪回 `conversation.composer.dock`、或给 logo 写死品牌色/外链图片；也不要让圆环在无数据时渲染成一个空壳。
- **不要**新增第二个 slot 注册、第二份 `<style>`，或让组件自行轮询；配置表单的用户触发写入是唯一的组件内 fetch 例外。
- **不要**加 `default export`、CJS、或把 `settings`/`credentials` 写成硬 `inject`。
- **不要**直接 `fetch` 上游；不要绕过 `requestJson` 的 identity/超时/错误码。
- **不要**只给 EN 或只给 ZH 加文案；不要让新的错误码在没有 `error.<code>` 的情况下上线。
- **不要**依赖配置里的内联 `apiKey`（当前 schema 不产生它）；它是兼容路径，不是主路径。
- **不要**把 Open Design 的 `sk-amr-` 推理 key 发往 `amr-api.open-design.ai`，也不要把已保存的 Control Key 回显到快照、GET 路由、日志或 DOM；写路由必须校验动作头并在成功后清空输入。
- **不要**在 `unsupported` 供应商上做"占位卡片"——它应被整体剔除。
- **不要**把 README 当架构文档改：口径与边界写这里，用户行为写 README。

## 13. 评审清单（提交前逐条过）

1. 依赖方向是否仍然只向下？有新增跨层 import 吗？
2. 线协议是否只**新增可选字段**？旧 Host / 新 client 是否还能工作？
3. 有没有任何已保存密钥、baseURL、上游原文出现在响应、日志、DOM 或测试夹具里？Control Key 写入路由是否校验动作头、只写入凭据库、且不回显/不记录密钥？
4. 新增供应商分支是否只落在 `providers.js`（分类）+ 新 normalizer + `usage.js`（探测）+ client 文案？
5. `percent` 是否夹取、金额单位是否只在 `opencode.js` 转换、Open Design credits 是否只在 `opendesign.js` 转百分比、时间是否统一 ISO？
6. 主窗口 = 最高占用、总览 = 仅主窗口金额加权，这两条有没有被"顺手改成均值"？
7. token 是否仍只来自服务端？成本是否仍基于主窗口实际 spend？
8. `unsupported` 是否仍被剔除、单服务失败是否仍不拖垮整次快照？
9. client 是否仍只读同源相对快照路由、模块级单轮询、错误边界包住、无数据返回 null？Control Key 表单是否只在用户触发时同源写入 `opendesign-key`、不回填已保存密钥？
10. 两份字典 key 是否一致？新错误码是否有中英文案？
11. `npm test` 与 `npm run check` 是否都通过？
12. README、本文件 §6/§11、`package.json.version` + UA、截图引用是否同步？
