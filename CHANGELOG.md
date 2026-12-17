# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.3.0] - 2026-12-17

### Fixed

- 当前模型服务无法识别或探测失败时，用量环入口改为隐藏，不再显示其他服务的占比；Open Design 在缺少 Control Key 或取数失败时保留可点击的 logo 入口（不显示进度环与百分比），可在详情弹框配置 Control Key；只有完全没有当前服务信息时才退回全局占用最高的服务。
- Open Design 的 Control Key 未配置时在详情弹框与总览卡片显示输入表单；配置完成后详情弹框不再显示密钥区块，状态、「更换」与「清除」只保留在总览的 Open Design 卡片里。

### Added

- Open Design 支持：识别 `amr-link.open-design.ai` / `open-design.ai` 供应商，从控制面 `amr-api.open-design.ai` 读取 `billing/preflight` 的 5 小时与每周额度窗口（按 `durationSeconds` 识别，仅百分比），并显示 Open Design 品牌 logo 与中英文错误文案。
- Open Design Control Key 解析：DSH 凭据存储的 `OPENDESIGN_CONTROL_KEY` / `VELA_CONTROL_KEY`、同名的进程环境变量，以及本机 vela / 桌面端登录态 `~/.amr/config.json`；推理 key `sk-amr-…` 不会被发往控制面。
- 界面内 Open Design Control Key 配置入口：用量弹框与未配置的总览 Open Design 卡片显示当前配置来源；已配置时总览卡片隐藏入口，详情弹框折叠为状态行，点「更换」才展开输入，未配置时直接显示输入；可填写 `vela_ctrl_…` 保存到 DSH 凭据库或清除已保存的值。总览卡片与占比 chips 把正在使用的 provider 排在最前面。Host 新增 `GET/POST/DELETE /provider-usage/opendesign-key`，写入请求要求 `x-provider-usage-action` 头且不回显密钥。

## [0.2.1] - 2026-12-16

### Fixed

- 当前模型服务没有用量接口、未被识别或探测失败时，环前 logo 现在会切换到当前服务的图标（未识别的显示首字母方块）；额度读数仍回退到全局占用最高的服务。
- 当前服务在用量快照中探测失败（`status: 'error'`）时，不再让圆环整体消失，而是回退显示最高占用服务的读数并保留原因提示。

## [0.2.0] - 2026-12-11

首个公开版本。

### Added

- 模型选择器左侧的用量圆环：显示当前模型服务的品牌 logo 与占用最高的额度窗口。
- 单服务弹框：全部额度窗口、已用/额度金额、重置倒计时、预计到期、本期 token 与每百万 token 成本。
- 页内总览：按金额加权的综合占用，以及每个服务一张卡片。
- OpenCode Go 支持：Console 计量接口的精确金额与订阅期、Console activity 的订阅期 token、公开 `/usage` 百分比兜底。
- Ollama Cloud 支持：`/api/balance` 的额度与计费周期、`/api/usage` 的 token 明细。
- 新会话还没有持久化模型选择时，圆环跟随模型选择器当前显示的服务。
- 中英文界面文案；60 秒轮询、手动刷新与页面隐藏时暂停。
- 只读 Host 路由 `GET /provider-usage/state`，带回环/私网来源围栏。

### Security

- API key 只在 Host 进程内解析和使用，不会进入线协议、DOM 或日志。
- 路由只接受回环与私网来源，其它来源返回 `403`。

### Known limitations

- OpenCode Go 的 activity 接口未公开文档，token 行可能显示不可用；金额与百分比不受影响。
- 只反映本机这一份凭据的视角，不汇总其它设备。
- 本机 Ollama（`127.0.0.1:11434`）没有额度路由，会被跳过。

[0.2.0]: https://github.com/waknow/dsh-provider-usage/releases/tag/v0.2.0
[0.2.1]: https://github.com/waknow/dsh-provider-usage/releases/tag/v0.2.1
[0.3.0]: https://github.com/waknow/dsh-provider-usage/releases/tag/v0.3.0
