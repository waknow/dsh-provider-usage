# AGENTS.md

面向在本仓库动手的人（以及代理）。**每次改动前先读本文件**：它固定架构边界、线协议与数据口径；与 README 冲突时以本文件为准，并同步修正 README。仓库 `waknow/dsh-provider-usage`（默认分支 `main`）；CI 只跑 `npm test` 与 `npm run check`，发布见 `CONTRIBUTING.md`。

## 0. 一句话架构

一个 DSH bundle 插件，同一个包两个半：

- **Host 半**（`index.js` + `host/*.js`，纯 ESM）：从 Models 页已有的 `llm-pi-ai` 配置发现供应商、解析凭据、在 Host 进程内请求各服务用量接口，归一化后暴露只读快照 `/provider-usage/state` 与显式 Control Key 配置路由 `/provider-usage/opendesign-key`（仅用户主动提交时写 DSH 凭据库）。
- **Browser 半**（`client.js`，手写 `window.__ModuleLoader__` 工厂，无构建）：在 `conversation.input.right`（模型选择器左侧）注册用量环、当前服务品牌 logo、单服务弹框与页内总览；**只读**上面的路由，不碰任何供应商接口或密钥。
- **当前服务判定**：优先 Session `modelSelection` 投影（`next` → `lastUsed`）；投影为空时读模型选择器共享的 `ctx.modelDirectories` 快照的 `current`（可选服务，`ctx.get` 拿不到就跳过，不要硬依赖）；完全没有当前服务信息时才退回 Host 快照的全局最高占用。识别到当前服务后读数只能来自该服务；它没有可用读数（未识别、被剔除、探测失败）时圆环整体隐藏，**不得**借用其他服务读数。唯一例外：当前 provider 的 `kind === 'opendesign'` 时保留可点击的 logo 入口，隐藏进度环与百分比。弹框/总览在不可用时自动关闭。

```
Models 配置(settings.describe) + 凭据(credentials.resolve)
              │ 仅 Host 进程
              ▼
index.js → routes.js → usage.js ─┬→ providers.js / opencode.js
                                 ├→ opendesign.js / http.js / values.js
              │ GET provider-usage/state（仅回环/内网来源）
              ▼
client.js —— 圆环 / 单服务弹框 / 总览（纯渲染，60s 轮询）
```

## 1. 快速开始

**没有构建、linter、测试框架或运行时依赖。不要引入。**

```bash
npm test        # node --test
npm run check   # 循环逐个 node --check（node --check 只检查第一个参数）
curl -s http://127.0.0.1:<port>/provider-usage/state | head -c 1200  # 正常 {"ok":true,...}，公网来源须 403
```

- **安装（二选一，绝不叠加）**：A）profile `package.json` 的 `dependencies` 加 `"@local/dsh-provider-usage": "link:<repo路径>"` 并加入 `dsh.profile.bundles`；B）`~/.dsh/profiles/web/cordis.patch.yml` 插入 `id: provider-usage` / `name: '@local/dsh-provider-usage'`。同一个 `id` 出现两次会报重复条目。
- **生效**：`host/*.js`、`index.js` 改动必须重启 `dsh web`；只改 `client.js` 走产物监听热更新；`package.json` 的 `dsh.client` 声明（或首次新增 client 半）需重启；`cordis.patch.yml` 为 live。

## 2. 目录与依赖

| 路径 | 职责 | 不该有 |
| --- | --- | --- |
| `index.js` | 插件入口 `name` / `inject = ['webServer']` / `apply`；options 夹取；`ctx.effect` 注册/释放路由 | 供应商解析/归一化 |
| `host/routes.js` | `/provider-usage` 前缀路由：信任围栏 → 方法 → URL → `service.state()` / Control Key 动作 → JSON 信封 | 上游请求、payload 解析、密钥读写 |
| `host/usage.js` | 编排：发现 → 并发探测 → 过滤 `unsupported` → 选主窗口 → token/成本 → 快照缓存/并发合并；Ollama 归一化与总览聚合 | 具体供应商字段解析 |
| `host/providers.js` | 发现 `providers`、按端点 host 分类、`resolveApiKey`、Open Design Control Key / 工作区解析与写入 | 固定供应商 id / API 路径 |
| `host/opencode.js` | OpenCode 三接口归一化 + 兜底额度常量 | HTTP 传输、缓存 |
| `host/opendesign.js` | Open Design `billing/preflight` / `workspaces/current` 纯归一化 | HTTP 传输、凭据、缓存 |
| `host/http.js` | `writeJson`、`asObject`、`UpstreamError`、`codeForStatus`、`requestJson` | 供应商语义 |
| `host/values.js` | 无依赖标量助手 `numberOr/timeOr/isoOr/percentOf/round/projectWindow` | 任何 IO |
| `host/access.js` | 回环 + 私网来源判定 | 认证、cookie、Origin 策略 |
| `client.js` | 模块级 store、轮询、格式化、圆环、logo mask、弹框、总览、EN/ZH 字典、样式注入、错误边界 | payload 解析、fetch 第三方、密钥 |
| `cordis.patch.yml` / `package.json` | 插入插件行；`exports`（`./`、`./client`、`./package.json`）、`dsh.bundle.patch`、`dsh.client`、`files`、`engines.dsh`、`version` | 依赖、配置默认值 |
| `test/usage.test.js` / `test/plugin.test.js` | 纯归一化/选择/总览/成本；插件形状与路由 | 网络、DOM、真实 Cordis 容器 |
| `docs/preview-*.png` / `README.md` | README 截图 / 用户文档（中文，不写内部实现） | 测试依据 / 架构细节 |

**依赖方向只向下**：

```
index.js → routes.js ── access.js, http.js
         → usage.js ── http.js, opencode.js, opendesign.js, providers.js, values.js
opencode.js / opendesign.js → http.js, values.js
providers.js → http.js；http.js / values.js / access.js 无内部依赖
```

- `values.js` / `http.js` 是最底层，不得导入上层。
- 归一化函数必须纯：输入 payload（+ `now`）输出普通对象；不读 `ctx`/`process.env`/`Date.now()`、不 fetch、不写日志。
- Browser 不 import Host，Host 不 import `client.js`，只通过 HTTP 线协议耦合。新供应商族只能在 `host/` 内扩展（§8-A）。

## 3. 安全与数据流不变量（不可协商）

1. **密钥永不离开 Host**。响应只能有供应商 `id/name/kind`、百分比、金额、ISO 时间、token 数、窗口 id、稳定错误码/文本，以及 Control Key 的 UI 安全状态（`configured/source/writable`）；不得出现 `baseURL`/`apiKeyEnv`/key 值/上游 URL/响应原文。唯一例外是用户显式提交的 `POST /provider-usage/opendesign-key` 请求体 `key`，只在 Host 内存校验并写凭据库，不记录、不回显。
2. **Browser 从不直连上游**，只请求同源文档相对路径 `provider-usage/state`（`<base href="./">`），由 Host 代理。
3. **查询只读**，唯一写入口是 Control Key 配置路由（用户点击保存/清除时 `POST`/`DELETE /provider-usage/opendesign-key` 写/清凭据库的 `OPENDESIGN_CONTROL_KEY`）；写请求必须带 `x-provider-usage-action: opendesign-key` 头，校验格式并拒绝 `sk-amr-` 推理 key，除凭据库外无副作用。
4. **信任围栏**（`host/access.js`）：仅 `::1`、`127.*`、`::ffff:` 解包回环与 RFC1918 / 169.254 / CGNAT(`100.64/10`) / ULA(`fc00::/7`) 私网；其余 403。路由不在 `/api` 下，不享受 shell 的 Host/Origin/cookie 认证。
5. **错误/日志不含敏感内容**：`describeError` 只透 `UpstreamError.code` 或 `Error.message`；Host 日志只 warn 快照失败原因。
6. 响应带 `cache-control: no-store`、`referrer-policy: no-referrer`；JSON 统一走 `writeJson`。

## 4. 线协议（冻结契约）

### 信封

- 成功：`200 {"ok":true,"value":<snapshot>}`
- 失败：`403` 不可信来源；`405` 非 GET/HEAD；`400` 畸形 URL；`404` 非本前缀；`500` handler 抛错；**快照业务失败**：`200 {"ok":false,"error":{"code":"internal",...}}`（client 以 `payload.ok !== true` 判错）。

### snapshot

```jsonc
{
  "fetchedAt": 1764000000000,
  "providers": [{
    "id": "opencode-go",            // llm-pi-ai route key
    "name": "OpenCode Go",          // displayName || id
    "kind": "opencode",             // "opencode" | "ollama" | "opendesign"
    "status": "ok",                 // "ok" | "error"（unsupported 已过滤）
    "windows": [{
      "id": "monthly",              // rolling|weekly|monthly|allowance
      "percent": 39.41,             // 0..100 已夹取
      "startedAt": "…ISO…", "resetsAt": "…ISO…", // 可缺省
      "limitUSD": 60, "usedUSD": 23.64609,       // 可缺省
      "projection": { "percent": 55.2 },         // 可缺省
      "source": "console"           // console|public|balance
    }],
    "primary": { "windowId": "monthly", "percent": 39.41 },                 // 可缺省
    "subscription": { "startsAt": "…", "endsAt": "…", "cancelAtPeriodEnd": false }, // OpenCode
    "period": { "from": "…", "until": "…" },                                 // Ollama
    "tokens": { "total": 1816369442, "requests": 8141,                       // 可缺省
                "input": 0, "cachedInput": 0, "output": 0,                   // 仅 Ollama 拆分
                "source": "activity" },                                      // activity|provider
    "costPerMillion": 0.013,
    "controlKey": { "configured": true, "source": "stored", "writable": true }, // 仅 opendesign
    "error": { "code": "unauthorized", "message": "…" }                      // 仅 status=error
  }],
  "selection": { "providerId": "opencode-go", "windowId": "monthly", "percent": 39.41 },
  "overview": {
    "percent": 20.8,                 // 可缺省（无美元额度时）
    "usedUSD": 25, "limitUSD": 120, "projectedUSD": 0,
    "windows": 4, "providers": 2,
    "parts": [{ "providerId": "…", "name": "…", "kind": "…", "windowId": "…",
                "percent": 39.41, "usedUSD": 23.64609, "limitUSD": 60 }]
  }
}
```

**兼容策略**：只做增量演进——新增字段可选，Host 先发、client 后读；client 必须兼容旧 Host（缺 `primary/overview/tokens/projection`），保留 `primaryOf()` / `overviewOf()` 两条旧 Host 兜底推导。字段重命名属破坏性变更，Host/client 同批改并同步本文件、README、测试。

### 错误码

`codeForStatus`：`unauthorized` / `forbidden` / `not-found` / `rate-limited` / `upstream` / `http`；`requestJson` 另产生 `timeout` / `network` / `invalid-response`；`resolveApiKey` 产生 `no-credential`；Open Design 产生 `control-key-required`、`no-subscription`；配置路由产生 `invalid-key`、`credentials-unavailable`、`write-failed`；其余 `unknown`。

**新增错误码必须同时在 `client.js` 的 `EN` 与 `ZH` 加 `error.<code>`**，否则中文界面漏出英文 message（`localizeError` 找不到 key 时回退 message）。

### Open Design Control Key 配置路由

固定 `/provider-usage/opendesign-key`，同前缀与信任围栏：

- `GET`/`HEAD`：`200 {"ok":true,"value":{"configured":boolean,"source":"stored"|"env"|"cli"|"none","writable":boolean}}`，不返回密钥或掩码。
- `POST` body `{"key":"vela_ctrl_…"}`：要求动作头；校验通过后 `credentials.set('OPENDESIGN_CONTROL_KEY', key)`，返回同样状态；非法值返回 `200 {"ok":false,"error":{"code":"invalid-key",…}}`。
- `DELETE`：要求动作头；只清凭据库中解析到的那一个 stored 引用（默认 `OPENDESIGN_CONTROL_KEY`），env 与 `~/.amr/config.json` 回退不受影响；返回最新状态。
- 两个写方法都把 `snapshotAt` 置零使下次快照重探；客户端随后调用 `probe(true)`。缺动作头 403，其他方法 405，请求体超过 4 KiB 按非法 key 处理。

## 5. 归一化与口径（Host 不可变语义）

### 窗口对象

统一 window 形状 `id/percent/startedAt/resetsAt/limitUSD/usedUSD/projection/source`；**Browser 不解析任何供应商 payload**。

- `percent` 一律 `percentOf()` 夹到 0..100，再按各自精度 `round()`。
- 金额：OpenCode Console 是 **micro-cents 字符串**（1 USD = `100_000_000`），只允许在 `opencode.js` 转换；Open Design 只给 `usedCredits/limitCredits` 字符串，只在 `opendesign.js` 用 BigInt 折算百分比，不换算美元。
- `timeOr`：数字 < 1e12 视为秒，否则毫秒；字符串走 `Date.parse`；ISO 输出用 `isoOr`。
- `projectWindow` 仅在窗口已过 3%～99.5% 且 `percent > 0` 时预测；不要放宽阈值。

### 主窗口 / 选择 / 总览

- `primary` = 该服务所有窗口 percent 最高者（不是"月度"），并列取先出现者。
- `selection` = 所有 `status === 'ok'` 且有 `primary` 的服务中 percent 最高者；并列保留配置顺序在前者（`>` 而非 `>=`）。
- `overview.percent` = 各服务主窗口**金额加权** `Σ usedUSD / Σ limitUSD`，只统计主窗口有 `limitUSD` 的服务；无美元额度的仍进 `parts`/`windows` 但不进加权总额。
- **不同窗口期绝不混算**，只取各服务自己的最高档参与总览；`overview.windows` 统计所有 `ok` 服务的全部窗口数，`overview.providers = parts.length`。

### token 与每百万成本

- **只用服务端口径**：OpenCode 取 Console activity 订阅期 `totalTokens` 求和；Ollama 取 usage buckets 求和；Open Design 不提供，`tokens` 缺省。**禁止**用本机 DSH 日志凑数（会系统性偏小并带歪成本）。
- `tokens.total` 优先服务端 `total`，否则 `input + output`；`source` 缺省补 `'provider'`。
- `costPerMillion = usedUSD / total * 1_000_000`（主窗口），4 位小数；`total <= 0` 或缺 spend 时 undefined。是**实际结算价**不是价目表；OpenCode `listUSD` 不参与成本计算。

### 供应商口径速查

| 指标 | OpenCode Go（`opencode.ai`） | Ollama Cloud（`ollama.com`） | Open Design（`amr-link.open-design.ai`） |
| --- | --- | --- | --- |
| 窗口 | `rolling`(5h) / `weekly` / `monthly` | 单一 `allowance` | `durationSeconds` 18000→`rolling`(5h)、604800→`weekly`；按时长升序 |
| 金额 | `/console/api/go/status` 的 `usedMicroCents/limitMicroCents` | `allowance_usd - balance_usd` | `billing/preflight` 的 `usedCredits/limitCredits`（BigInt 折算，不转美元） |
| 百分比兜底 | `<base>/usage` + 常量 $12/$30/$60 折算 | 无 | 无；推理 key 读不到额度 |
| 重置 | meter `resetsAt` → public `resetsAt` → 月度用订阅 `endsAt` | `period.until` | 窗口自己的 `resetsAt` |
| token | `/console/api/activity/go` 按日 `totalTokens` 求和 | `/api/usage` buckets input/cached/output 求和 | 不提供 |
| 订阅/周期 | `access.startsAt/endsAt/cancelAtPeriodEnd` | `period.from/until` | 不提供 |

### 探测优先级与失败语义

- **OpenCode**：Console meter 优先，公开百分比仅兜底；activity 可选（失败只丢 token 行）；Console 无读数且公开窗口为空 → `invalid-response`。
- **Ollama**：`/api/balance` 必须成功，`/api/usage` 可选；balance 无可用额度 → `invalid-response`。
- **Open Design**：固定控制面 `https://amr-api.open-design.ai/api/v1`；先读 `/workspaces/current` 取 `activeWorkspaceId`（`OPENDESIGN_WORKSPACE_ID`/`VELA_WORKSPACE_ID` 可覆盖），再带 `Authorization: Bearer <Control Key>` 与 `x-vela-workspace-id` 读 `/workspaces/{id}/billing/preflight`（解包 `codingPlan`，校验工作区与成员身份）。**sk-amr 推理 key 绝不发往控制面**；缺 Control Key → `control-key-required`，结构/工作区不匹配 → `invalid-response`，`eligible:false` 且无窗口 → `no-subscription`；不查钱包、不查 token。
- 上游 `not-found` → `status: 'unsupported'`，**从 providers 整体剔除**；其余失败 → `status: 'error'` + `error`，仍在弹框/总览出现。缺 key → `no-credential`。单服务失败不得拖垮整次快照（`Promise.all` + 每服务 try/catch）。

### 凭据优先级

- `resolveApiKey`：1) `credentials.resolve(apiKeyEnv)`；2) `process.env[apiKeyEnv]`；3) 配置内联 `apiKey`（当前 schema 不产生，仅为旧配置兼容，不要依赖）。
- Open Design Control Key（推理 key `sk-amr-…` 只管模型调用）：`resolveOpenDesignControlKey` 依次读 1) `credentials.resolve('OPENDESIGN_CONTROL_KEY')` → `VELA_CONTROL_KEY`（拒绝 `sk-amr-` 继续向下）；2) 同名环境变量；3) `$AMR_HOME/config.json` 否则 `~/.amr/config.json` 的 `profiles.prod.controlKey`（退其它 profile / 顶层）。读取/解析失败当作未配置，不写日志不回显。
- `inspectOpenDesignControlKey` 返回内部 `{key, source, ref, writable}`；快照与 GET 只暴露 `{configured, source, writable}`（`stored`/`env`/`cli`/`none`）。保存总写 `OPENDESIGN_CONTROL_KEY`；清除只删 `source=stored` 对应引用，env/CLI 来源清除后仍显示已配置。

### 缓存与轮询

- Host 快照复用 `pollIntervalMs`（默认 60s，夹取 10s–1h）；`inflight` 去重；`?refresh` 任意值强制刷新。探测失败且有旧快照 → 返回旧快照，无旧快照才抛。
- client：`POLL_MS = 60000`、`FETCH_TIMEOUT_MS = 9000`（必须大于 Host 单次上游超时）；页面隐藏不轮询，重新可见且数据超过 1s 补一次；手动刷新 `?refresh=1`。两侧 60s 是同一条节奏，改任一侧检查另一侧。

## 6. Host 半约束

- 纯 ESM 具名导出；`index.js` 必须导出 `name = 'provider-usage'`、`inject = ['webServer']`、`apply`。不要 `default export`、CJS、TypeScript。
- `webServer` 唯一硬依赖；`settings`/`credentials` 用 `optionalService(ctx, name)` 弱读（`ctx.get` + try/catch），不得写进 `inject`。
- 路由只通过 `ctx.effect(() => { const disposers = registerRoutes(...); return () => … }, 'label')` 注册/释放；释放时忽略已释放错误。
- options 只在 `normalizeOptions` 夹取：`pollIntervalMs` ∈ [10000, 3600000]，`requestTimeoutMs` ∈ [1000, 30000]；非法/缺省回落默认值，探测路径不再读 config。
- 出站请求统一 `requestJson`：GET、`redirect: 'follow'`、`AbortController` 硬超时、`accept-encoding: identity`（**不可省**：代理 undici 包装可能丢 `content-encoding`/自动解压，压缩响应会变乱码）、`user-agent: dsh-provider-usage/<version>`（**必须与 `package.json.version` 同步**）。不得直接 `fetch`。
- `UpstreamError` code 属线协议（§4 错误码），新增自定义 code 必须补 client 文案。
- 归一化函数尽量导出便于直测，不要包进闭包。
- Control Key 写入函数（`setOpenDesignControlKey`/`clearOpenDesignControlKey`/`describeOpenDesignControlKey`）放 `host/providers.js`；路由只调 usage service 的 `controlKeyStatus`/`setControlKey`/`clearControlKey`，不得从 `routes.js` import providers 或读写/记录密钥。

## 7. Browser 半约束

### 模块格式

- 保持手写 `window.__ModuleLoader__.load({ id: '@local/dsh-provider-usage', factory(require) { … return { inject, apply } } })`；无 JSX、无构建、无 `import`/`require` 语句（仅工厂形参）。
- 只 `require('react')` / `require('react-dom')`；引入别的 shell 包须同时加入 `package.json` 的 `dsh.client.external`。
- 风格沿用：`var` + `function` 表达式、无类字段、无可选链。
- 运行时注入 `inject: ['slots', 'locale']`；`package.json` 的 `dsh.client.inject` 只是信息性包依赖，别混。

### 槽位与视觉

- 唯一槽位注册：`slots.inject('conversation.input.right', () => slots.register({ name: 'conversation.input.right', id: 'provider-usage', order: 20, locale: NS }, GuardedRing))`（list 槽位，渲染在模型选择器之前）；不加第二个注册、不挪回 `conversation.composer.dock`。
- 不改圆环几何：14px viewBox、半径 5.5、2px stroke、`stroke-linecap: round`；触发器高 28px、圆角 8px；面板宽度 `min(320, max(220, vw-16))`，视口夹取别退化成溢出。
- 环前品牌 logo 跟随当前模型服务，按 `provider.kind` 选（`opencode`/`ollama`/`opendesign`，其它走首字母 tile）；内嵌 alpha mask + `currentColor`，不写死品牌色、不新增静态资源路由或外链图。
- 颜色只用 `--dsw-alias-*` / `--dsw-specific-*` token（可带 `#fff` 兜底）；阈值固定：≥95% error、≥80% warn、其余 `--dsw-alias-chart-messages`。
- 弹框/总览必须 `ReactDOM.createPortal(..., document.body)`；支持 Esc、点遮罩、关闭按钮、点外部关闭；焦点先落关闭按钮。
- 样式用 `STYLE_ID = 'dsh-provider-usage-style'` 只注入一次并用 `ctx.effect` 移除；不要每次渲染 append `<style>`。
- 渲染失败必须被 `guarded()` 错误边界吞掉（返回 null）。无可用供应商时 `UsageRing` 返回 `null`；已识别当前服务但无读数时同样返回 `null`（见 §0，Open Design 例外）。

### 数据与文案

- 只读 `ROUTE = 'provider-usage/state'`（**无前导斜杠**），`credentials: 'same-origin'`、`cache: 'no-store'`；`payload.ok !== true` 视为错误。
- 模块级只有一个 `view` store + `listeners` + `pending`，所有挂载实例共享一次轮询；不要组件各自轮询。唯一允许的组件内 fetch 是 `ControlKeyForm` 对 `provider-usage/opendesign-key` 的用户触发 `POST`/`DELETE`（同样无前导斜杠、同源、`no-store`，带动作头）。
- Control Key 表单只出现在 `kind === 'opendesign'` 的当前服务详情弹框（仅在未配置时显示输入，无论是否有可用读数）与总览 Open Design 卡片（始终显示）：展示 `{configured, source, writable}`；未配置直接展开 `type=password` 输入；已配置后详情弹框不再显示密钥区块，只在总览卡片折叠为状态行 +「更换」+（仅 `source === 'stored' && writable` 时）「清除」，点「更换」才展开并带「取消」。**不得回填/展示已保存密钥**，保存/清除成功后清空输入并调 `probe(true)`；`writable=false` 时禁用并提示。
- 总览 provider 卡片与占比 chips 以「正在使用的 provider」开头（`activeProviderId` 取当前模型服务，缺失退 `state.selection.providerId`），其余保持 Host 配置顺序；不改 Host 的 `selection`/`overview.parts` 顺序口径。
- `useProjection('modelSelection')` 形状 `{ next, lastUsed }`（`provider` 是 route key）：优先 `next` → `lastUsed` → 模型目录 `current` → 完全无当前服务信息时才用 `state.selection`。
- 所有用户可见文案必须同时进 `EN` 与 `ZH`（key 集合一致）；运行期优先 `props.t`（locale 服务），否则按 `document.lang` 选内置字典。
- 格式化只在 client：`formatTokens`（K/M/B，<100 保留 1 位）、`formatUSD`、`formatUSDPrecise`、`formatPercent`、`formatClock`、`formatDay`(MM/DD)、`formatCountdown`。

## 8. 常见修改工作流

- **A. 新供应商族**：`providers.js` 的 `KINDS` 加 `{ kind, host }`（host 精确匹配或以 `.` 结尾，不猜 URL 路径）→ 新建 `host/<family>.js` 纯 `normalize*(payload, now)` 并导出 → `usage.js` 加 `probe<Family>`（`requestJson`，可选接口 `.catch(() => undefined)`）并在 `probeProvider` 分派 → `client.js` 补 `window.<id>` 文案并确认 `TokenStats`/`WindowRow` 兼容 → `test/usage.test.js` 加真实夹具 → README 供应商表与「目前支持」。
- **B. 额度窗口/金额字段**：归一化保证 `id/percent/limitUSD/usedUSD/resetsAt/projection` 齐全或显式缺省；OpenCode 窗口顺序由 `WINDOW_IDS`/`METER_NAMES` 固定，不跟 payload 顺序；client 补两份 `window.<id>`；影响总览则补 `buildOverview` 测试（只加权主窗口、无 limit 只进 parts）。
- **C. token 口径**：只用服务端来源（OpenCode `activity/go`、Ollama `/api/usage` buckets）；有 `total` 用 `total` 否则 `input + output`；`costPerMillion` 只在 `attachUsageStats` 算，client 兜底仅在 Host 未给时生效；同步 README 相关两节。
- **D. UI/文案/布局**：`client.js` 的 `dsh-pu-` CSS + 组件 + 两份字典；保持几何与 logo mask；截图变了更新 `docs/preview-*.png` 并检查 README 引用；只改 `client.js` 可热更新，Host 改动要重启。
- **E. 路由/线协议**：按 `routes.js` → Host 归一化/快照 → `client.js` 顺序改；路径留在 `/provider-usage` 前缀内；同步 §4、README 路由名、`test/plugin.test.js`；改围栏/方法补测试（行为手工 curl 验）。
- **F. 轮询/超时**：Host 默认在 `index.js` 的 `DEFAULTS`、夹取在 `normalizeOptions`，同步 README「配置（可选）」；client 两常量协调（`FETCH_TIMEOUT_MS` > Host 上游超时）；不要加"打开弹框就高频刷新"。
- **G. 包元数据**：改 `version` 同步 `host/http.js` UA；`files` 覆盖新增运行文件；`exports` 三个键保持（尤其 `./package.json`）；`engines.dsh`（当前 `>=0.2.2-rc.1`）只有实测新宿主才调；`cordis.patch.yml` 的 id 与 README 一致且只有一个 row。

## 9. 测试

- `test/usage.test.js` 夹具是 **2026-11-23/24 真实接口形状**（OpenCode usage/status/activity、Ollama balance/usage）；Open Design `billing/preflight` 是按公开契约与社区实测合成的（无真实账号）。任一服务改协议先红。
- 纯函数直测，固定 `NOW = Date.parse('2026-11-23T09:30:00.000Z')`，不依赖真实时间。
- 覆盖：host 分类、窗口数与顺序、Console 优先、早期 `rollingUsage`、activity token 与 listUSD、Ollama 金额/周期/bucket 过滤、Open Design 嵌套 preflight / `durationSeconds` 窗口 / 工作区校验 / Control Key 解析与存储生命周期、`costPerMillion`、primary、`selectDefault`、`buildOverview` 加权（含无金额只进 parts）。
- `test/plugin.test.js`：`inject`、`name`、单前缀路由注册/释放、缺省/畸形 config 不抛、Control Key 路由的 GET/POST/DELETE、动作头、非法 key、只读 state 405。
- 改 `host/` 纯函数至少跑 `npm test`；改 `client.js` 至少 `node --check client.js`；多文件用 `npm run check`。不新增测试框架/断言库/快照文件。

## 10. 文档与元数据同步清单

| 改动 | 同步到 |
| --- | --- |
| 供应商/接口/窗口/金额口径 | 本文件 §5 表 + README「目前支持」/「数据来源」/「已知边界」 |
| token 或成本口径 | README「本期 token 与每百万 token 成本」+「OpenCode 的 token 从哪来」 |
| 路由/方法/信任围栏 | README「安装」+ 本文件 §3/§4 |
| 轮询/超时/config 键 | README「配置（可选）」+ 本文件 §5/§8-F |
| 版本 | `package.json.version` + `host/http.js` UA + `CHANGELOG.md` + GitHub Release |
| UI 截图 | `docs/preview-*.png` + README 图片引用 |
| 安装/包名/row id | README「安装」+ `cordis.patch.yml` + `package.json` |

## 11. 反模式与提交前检查

- 不加构建/打包/linter/测试框架/TS/运行时依赖；不加 `default export`、CJS，不把 `settings`/`credentials` 写成硬 `inject`。
- 不直连上游、不绕过 `requestJson`；不把 key/baseURL/上游原文放进响应、日志、DOM 或错误（Control Key 仅允许出现在 `opendesign-key` 请求 body 与 password 输入框瞬时值）；`sk-amr-` key 绝不发往控制面。
- 不用本机 DSH 日志统计 token；不混算窗口期、不把非主窗口加进加权总额；不在 `client.js` 解析供应商 payload 或写死字段名；不在 `routes.js` 长供应商分支。
- 路由不搬出 `/provider-usage`、不加前导斜杠、不改 `/api`；不改圆环几何/槽位/加第二份 `<style>`/组件自行轮询；不给 `unsupported` 做占位卡片；不把 README 当架构文档。
- 只加 EN 或只加 ZH 文案不行；新错误码没 `error.<code>` 不上线；不依赖内联 `apiKey`。
- 提交前逐条确认：依赖只向下；线协议只新增可选字段且旧 Host/新 client 可用；无密钥泄漏且写路由校验动作头、只写凭据库、不回显；归一化口径未被放宽或改成均值；`unsupported` 剔除、单服务失败不影响整体；client 单轮询 + 错误边界 + 无数据返回 null；`npm test` 与 `npm run check` 通过；README/本文件/UA/截图引用同步。
