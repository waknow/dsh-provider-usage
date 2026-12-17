# dsh-provider-usage

[![CI](https://github.com/waknow/dsh-provider-usage/actions/workflows/ci.yml/badge.svg)](https://github.com/waknow/dsh-provider-usage/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> A DeepSeek Harness web plugin that puts a provider-usage ring left of the composer model selector. It reads the model providers you already configured, queries their usage APIs from the Host process, and renders quota windows, reset countdowns, token totals, and cost per million tokens in the browser. API keys never leave the Host process.

模型订阅用量显示：输入框工具行里、模型选择器**左侧**有一个用量环，环前是当前模型服务的品牌 logo；环显示**当前会话所用量模型服务**里占用最高的额度；点击弹框只看这一个服务，弹框底部能在**当前页面内**展开总览——综合占用，再按服务分卡片列出全部额度。

数据完全来自你已经配置好的模型服务：插件读取 Models 页已经维护的 `llm-pi-ai` 供应商配置（端点、模型列表、API key 引用），从凭据存储里解析 key，再去各服务的用量接口取数；除 Open Design 需要额外提供控制面 Control Key 外，不需要单独配置。密钥只在 Host 进程内使用，永远不会下发回浏览器（Control Key 只在入口提交时发往同源 Host 并存入凭据库）。

目前支持：

| 服务 | 用量接口 | 额度窗口 |
|---|---|---|
| OpenCode Go（`https://opencode.ai/zen/go/v1`） | `GET /console/api/go/status`（精确金额 + 订阅期）／`GET /console/api/activity/go`（本期 token）／`GET <base>/usage`（百分比兜底） | 5 小时 / 每周 / 每月（三档取最高） |
| Ollama Cloud（`https://ollama.com`） | `GET /api/balance` + `GET /api/usage?range=30d` | 本期额度（单一限制）+ token 明细 |
| Open Design（`https://amr-link.open-design.ai/v1`） | 控制面 `GET /workspaces/current` + `GET /workspaces/{id}/billing/preflight`（需 Control Key） | 5 小时 / 每周（按 `durationSeconds` 识别，仅百分比） |

其它供应商（DeepSeek、自定义网关、本机 Ollama 等）没有用量接口，会被自动跳过，不占位置也不报错；当前模型切到它们时用量环入口隐藏。

> Open Design 的模型端点只认推理 key（`sk-amr-…`），它**读不到额度**；额度在控制面 `amr-api.open-design.ai`，只认 Control Key（`vela_ctrl_…`）。没有 Control Key 时该服务没有可用读数，不会误用推理 key。配置方式见下文「[Open Design 的 Control Key](#open-design-的-control-key)」。

## 效果

![模型选择器左侧的用量环](docs/preview-dock.png)

- 环的位置固定在**模型选择器左边**（与模型选择器同属右侧控件组，发送按钮仍在最右），不再占用输入框下方的上下文读数行。
- 环前是当前服务 logo：OpenCode 的方框标记、Ollama 的羊驼头、Open Design 的圆角标志；颜色跟随主题与悬停态，不额外引入品牌色。
- 环的百分比 = **当前模型服务**所有额度窗口中的最高占用（Ollama 只有一档；OpenCode Go 取 5 小时 / 每周 / 每月里最高的那一档；Open Design 取 5 小时 / 每周里最高的那一档）。
- 颜色：常态主题蓝；≥80% 琥珀；≥95% 红。
- 悬停显示 `服务 · 额度窗口 已用 x%`。
- 会话还没发出第一条消息时，环按**模型选择器当时显示的服务**取数（已选模型，或模型目录里的默认模型）；发出消息后与 Session 记录的选择一致，不会再先闪一下全局占用最高的服务。
- 当前模型服务没有用量接口、无法识别或取数失败时，用量环入口隐藏，不会改用其他服务的占比；只有会话完全没有当前模型信息时才退回全局占用最高的服务。Open Design 是例外：缺少 Control Key 或取数失败时保留品牌 logo（不显示进度环与百分比），点击可打开详情弹框查看原因并配置 Control Key。

## 弹框：只看当前服务

![用量弹框](docs/preview-panel.png)

- 只展示**当前会话所用模型服务**：全部额度窗口、已用/额度金额、距重置倒计时、订阅期内预计用量、**本期总 token**、**每百万 token 成本**。所有数字都来自服务端接口，不使用本机统计。
- 底部 `全部服务与总览` 在当前页面弹出总览（不跳转、不开新标签）；`Esc`、点遮罩或右上角关闭。
- 弹框跟着当前模型走：在模型选择器里切到别的供应商，环和弹框立刻跟着变。

## 总览（同一页面内）

![总览弹窗](docs/preview-overview.png)

- **总览**：综合占用（各服务主额度按金额加权）、已用 / 总额度、预计到期金额、每个服务一个占比 chip。
- **卡片**：每个服务一张卡，列出全部额度窗口、金额、重置倒计时、预计到期（金额）、本期总 token、每百万 token 成本、订阅期（OpenCode Go）/ 计费周期（Ollama Cloud）；Open Design 只有百分比窗口，没有金额、订阅期与 token。正在使用的 provider 排在最前面，其余按配置顺序排列。
- 与弹框共用同一份 60 秒轮询数据：打开时就是最新读数，停留时会自动更新；也可以手动刷新。
- 纯客户端渲染；Open Design 卡片里直接带 Control Key 配置表单；窗口变窄时卡片单列排布。

## 数据来源

1. **发现**：`ctx.settings.describe()` 读取每个插件条目的已解析配置，挑出带 `providers` 的条目（即 `llm-pi-ai`），按端点主机分类：`opencode.ai` → OpenCode，`ollama.com` → Ollama Cloud，`open-design.ai`（含 `amr-link.open-design.ai`）→ Open Design。供应商 id、显示名、`baseURL` 都来自配置本身，Models 页增删供应商会立即反映。
2. **取密钥**：`apiKeyEnv` 交给 `ctx.credentials.resolve()`（Models 页写入的凭据存储，回退进程环境变量），配置里直接写 `apiKey` 也支持。Open Design 另外解析控制面 Control Key，见下一节。
3. **取数**（结果缓存 60 秒，并发合并）：
   - OpenCode Go 优先读 Console 计量接口 `/console/api/go/status`：每个窗口的 `usedMicroCents` / `limitMicroCents`（精确金额）、订阅起止、续费状态；token 从同一 Console 的 `/console/api/activity/go` 按日 `totalTokens` 求和（订阅期，含所有客户端）。两者读不到时退回公开的 `/zen/go/v1/usage` 百分比，并用 $12 / $30 / $60 折算；token 行随之显示不可用。
   - Ollama Cloud 用 `allowance_usd - balance_usd` 得到已用金额，重置时间取 `period.until`；token 明细按 `period.from` 之后的每日 bucket 求和。
   - Open Design 先读控制面 `/api/v1/workspaces/current` 取当前工作区（可用 `OPENDESIGN_WORKSPACE_ID` / `VELA_WORKSPACE_ID` 固定），再带 `Authorization: Bearer <Control Key>` 与 `x-vela-workspace-id` 读 `/api/v1/workspaces/{id}/billing/preflight`。窗口按 `durationSeconds` 识别（18,000 → 5 小时，604,800 → 每周），`usedCredits` / `limitCredits` 只折算成百分比，不换算美元；控制面不提供 token 明细。

## Open Design 的 Control Key

模型调用用 Models 页配置的 `OPENDESIGN_API_KEY`（`sk-amr-…`）；额度查询用另一把 Control Key（`vela_ctrl_…`）。插件按以下顺序读取，任一处有值即可：

1. DSH 凭据存储里的 `OPENDESIGN_CONTROL_KEY`（别名 `VELA_CONTROL_KEY`）
2. 进程环境变量 `OPENDESIGN_CONTROL_KEY` / `VELA_CONTROL_KEY`
3. 本机 Open Design CLI / 桌面端登录态：`$AMR_HOME/config.json`（未设置时为 `~/.amr/config.json`）里的 `profiles.prod.controlKey`

也就是说，用 Open Design 的 `vela login` 或桌面端登录过之后通常无需额外配置；也可以只配置 Control Key 凭据。`sk-amr-…` 推理 key 会被忽略，不会被发往控制面。若账号有多个工作区，用 `OPENDESIGN_WORKSPACE_ID` 指定要显示的那一个；不设时读取控制面返回的当前工作区。

### 在界面里填写

当前模型服务是 Open Design 时：未配置 Control Key 时，点击 logo/用量环打开的详情弹框和总览里的 Open Design 卡片都会显示 **Open Design 控制面密钥** 输入框；配置完成后，详情弹框里不再显示密钥区块，管理入口只保留在总览的 Open Design 卡片里——显示是否已配置及来源（DSH 凭据库 / 环境变量 / 本机登录态），折叠为状态行，「更换」才展开输入框，「清除」只移除凭据库里的值（环境变量或本机 `~/.amr/config.json` 的回退仍然生效）。输入 `vela_ctrl_…` 保存后写入 DSH 凭据库的 `OPENDESIGN_CONTROL_KEY` 并立即刷新快照；输入框不回显已保存的密钥。当前 Open Design 没有可用读数时只保留品牌 logo 入口，点击即可在详情弹框里填写 Control Key（也可使用环境变量 / 本机登录态）。

## 本期 token 与每百万 token 成本

每个服务的卡片（弹框里那一个，和总览里的全部）都带两行统计：

```
本期 token：合计 2.88B · 14,371 次请求（服务端口径，含所有客户端）
每百万 token：$0.0082
```

- **合计** = 服务端记账的 token 总量：输入（含缓存命中）+ 输出。OpenCode Go 的接口只给合计，卡片按“合计 + 请求数”显示；Ollama Cloud 有输入/缓存/输出拆分。
- **每百万成本** = 该服务主额度窗口里已经花掉的钱 ÷ 同一窗口的 token 数 × 1,000,000，所以它是**实际结算价**，不是价目表价格——缓存命中率高的时候会低到几厘钱。

两行都只依赖服务端接口：

| 服务 | token 来源 |
|---|---|
| Ollama Cloud | `/api/usage` 的 `input_tokens` / `cached_input_tokens` / `output_tokens`，按订阅周期内的 bucket 求和（服务端账单口径） |
| OpenCode Go | `/console/api/activity/go` 的按日 `totalTokens` 求和（订阅期，含 opencode CLI、多台机器、编辑器的全部调用）；只有合计，没有输入/输出拆分 |

Open Design 的控制面额度接口不返回 token 或本窗口花费，卡片不伪造这两项，显示为不可用；它也不折算 credits 对应的美元。

**不**用本机 DSH 日志凑 OpenCode 的 token：同一个订阅会在 opencode CLI、多台机器、多个编辑器里一起用，只统计 DSH 会系统性偏小，成本行也会跟着失真。金额同样取服务端 meter 的 `usedMicroCents`，不拿活动接口的 list 价折算。

## OpenCode 的 token 从哪来

公开接口只给百分比和金额，token 在 Console 的 activity 接口里（同一把 API key 的 Bearer 即可，无需浏览器 cookie）：

| 接口 | 结果 |
|---|---|
| `GET /zen/go/v1/usage` | 只有 `percent` + `resetsAt`（三个窗口） |
| `GET /console/api/go/status` | 精确的微美分金额、订阅期、续费状态，没有 token |
| `GET /console/api/activity/go` | **按日 `totalTokens` / `totalRequests` / `totalCostMicroCents`（list 价）；求和即订阅期 token** |
| `GET /console/api/request-logs?category=inference` | 逐请求 `inputTokens` / `outputTokens` / `cacheReadTokens` / `cacheWriteTokens`，保留 30 天；数据量大，不用于 60 秒轮询 |
| `GET /console/api/policies/current-budgets` | 预算与按模型的花费（美元），没有 token |

`activity/go` 与 `request-logs` 都未在官网文档里公开，可能随 Console 改版；读不到时金额/百分比仍正常，token 两行退回“不可用”。

## 安装

插件由两部分组成，同一个包：

- Host 半（`index.js` + `host/*.js`）：发现供应商、解析凭据、请求用量接口，暴露只读快照路由 `GET /provider-usage/state`，以及 Open Design Control Key 的配置路由 `GET/POST/DELETE /provider-usage/opendesign-key`。
- Browser 半（`client.js`，`dsh.client` 声明）：注册 `conversation.input.right` 槽位（模型选择器左侧）里的用量环与弹框。

### 获取代码

```bash
git clone https://github.com/waknow/dsh-provider-usage.git
cd dsh-provider-usage
```

### 方式一：bundle（推荐，标准安装）

1. 把仓库放到可以被 profile 解析的位置，例如本机开发时：

   ```bash
   ln -s /path/to/dsh-provider-usage ~/.dsh/profiles/web/node_modules/@local/dsh-provider-usage
   ```

2. 在 `~/.dsh/profiles/web/package.json` 的 `dependencies` 里加一行：

   ```json
   "@local/dsh-provider-usage": "link:/path/to/dsh-provider-usage"
   ```

3. 在同一个文件的 `dsh.profile.bundles` 里加入 `@local/dsh-provider-usage`，然后重启 `dsh web`。包自带的 `cordis.patch.yml` 会插入插件行，浏览器半由 `dsh.client` 自动加载。

### 方式二：直接插一行（不重启即可生效）

在 `~/.dsh/profiles/web/cordis.patch.yml` 末尾追加：

```yaml
- insert:
    - id: provider-usage
      name: '@local/dsh-provider-usage'
```

profile 的 `patchReload: live` 会即时挂载 Host 半；`client.js` 改动由 Client Modules 的产物监听推送到浏览器，无需刷新页面。

> 两种方式二选一，不要同时使用：同一个 `id` 出现两次会让 Loader 报重复条目。

> **Host 半是 ESM**：改了 `host/*.js` 或 `index.js` 需要重启 `dsh web` 才生效；只改 `client.js` 会热更新。

## 配置（可选）

插件行可以带两个可选参数，不写就是默认值：

```yaml
- insert:
    - id: provider-usage
      name: '@local/dsh-provider-usage'
      config:
        pollIntervalMs: 60000     # Host 快照复用时长，最小 10000
        requestTimeoutMs: 8000    # 单次上游请求超时，1000–30000
```

## 安全

- 路由只回答回环地址与内网地址（LAN / Tailscale / WSL）；公网来源一律 403。
- 查询只读：不写 Models 配置、不动订阅、不发送消息。唯一的写操作是用户在界面里显式保存/清除 Open Design Control Key（写入 DSH 凭据库）；写入请求要求携带 `x-provider-usage-action` 头，避免被跨站表单触发。
- API key 只在 Host 进程内解析使用；浏览器只拿到百分比、金额、时间、token 计数与 Control Key 的配置状态，不会读回已保存的密钥。
- 用量接口被限流或失败时，有旧快照就保持上一次读数；当前服务没有可用读数时环隐藏（Open Design 保留 logo 入口），不会误显示其他服务的占比，也不会把错误弹到输入框。

## 开发

无构建步骤、无运行时依赖：`client.js` 是手写的 ModuleLoader 工厂格式，Host 半是普通 ESM。需要 Node.js 22+（CI 覆盖 22 与 24）。

```bash
npm test        # node --test：归一化 / 选择 / 总览 / 插件形状 / 浏览器半模型选择
npm run check   # 逐个 node --check（node --check 只检查第一个参数）
```

测试里的上游载荷是 2026-11-23 / 11-24 从真实接口抓下来的形状；任一服务改协议，这里会先红。

### 项目结构

| 路径 | 职责 |
| --- | --- |
| `index.js` | Cordis 插件入口，注册并释放路由 |
| `host/routes.js` | `GET /provider-usage/state` 与 `/provider-usage/opendesign-key` 配置路由的信任围栏、动作头校验与 JSON 信封 |
| `host/usage.js` | 供应商发现、并发探测、主窗口、总览、60 秒快照缓存 |
| `host/providers.js` | 按端点分类供应商、解析凭据 |
| `host/opencode.js` | OpenCode Go 的归一化与金额换算 |
| `host/opendesign.js` | Open Design 控制面响应归一化与百分比折算 |
| `host/http.js` / `host/values.js` / `host/access.js` | HTTP、标量助手、来源判定 |
| `client.js` | 浏览器半：圆环、弹框、总览、中英文案 |
| `test/*.test.js` | `node --test` 用例，不依赖网络与 DOM |

架构边界、线协议和数据口径固定在 [AGENTS.md](AGENTS.md)；安全模型见 [SECURITY.md](SECURITY.md)。

## 已知边界

- OpenCode Go 的 token 是服务端订阅口径（含所有客户端），没有输入/输出拆分；Console 的 activity 接口未公开文档，失败时 token 行显示不可用，金额与百分比不受影响。
- 综合占用是"各服务主额度按金额加权"的口径：不同窗口期（5 小时 / 每周 / 每月）不会被混在一起算，只取每个服务自己占用最高的那一档。
- 只有本机这一份凭据的视角：不汇总其它设备。
- 额度常量（$12 / $30 / $60）只是 Console 计量读不到时的兜底；正常路径读接口给的 `limitMicroCents`。
- 本机 Ollama（`127.0.0.1:11434`）没有额度路由，会被跳过。
- Open Design 额度只来自控制面 `billing/preflight`，需要 Control Key；用推理 key 无法查询。它只给 credits 百分比，不提供美元金额与 token，因此不参与综合占用的金额加权，只出现在总览 chip 与服务卡片里。界面里的「清除」只删 DSH 凭据库中的值，不会修改进程环境变量或 `~/.amr/config.json`。

## 贡献与安全

- 开发约束、提交约定和发布流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 安全问题请按 [SECURITY.md](SECURITY.md) 私下报告，不要开公开 issue。
- 变更记录见 [CHANGELOG.md](CHANGELOG.md)。

## 许可

[MIT](LICENSE) © 2026 Jove Zhu (waknow)

## 免责声明

本项目是社区插件，与 DeepSeek、OpenCode、Ollama、Open Design 均无隶属或背书关系。所有商标归各自所有者。第三方用量接口可能随时变化；本项目除显式保存 Open Design Control Key 外只做只读查询，不对配额、账单或服务可用性作任何保证。
