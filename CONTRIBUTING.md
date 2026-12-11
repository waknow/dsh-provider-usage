# 参与贡献

感谢你愿意改进 `dsh-provider-usage`。这个项目很小，保持它小是首要约束：没有构建步骤、没有运行时依赖、没有 linter 和测试框架。

## 开发环境

- Node.js 22 或更新版本（CI 覆盖 22 与 24）。
- 手工验证需要一个可运行的 DeepSeek Harness Web GUI（`dsh web`）。

## 本地开发

```bash
git clone https://github.com/waknow/dsh-provider-usage.git
cd dsh-provider-usage

npm test        # node --test，覆盖归一化、总览、插件形状与浏览器半的模型选择
npm run check   # 对每个 JS 文件执行 node --check
```

安装到本机 DSH 的两种方式见 [README](README.md#安装)。改 `host/*.js` 或 `index.js` 后需要重启 `dsh web`；只改 `client.js` 会热更新。

## 目录

| 路径 | 职责 |
| --- | --- |
| `index.js` | Cordis 插件入口：注册并释放路由 |
| `host/routes.js` | 唯一的只读 HTTP 路由 `/provider-usage/state` |
| `host/usage.js` | 供应商发现编排、探测、主窗口、总览、缓存 |
| `host/opencode.js` | OpenCode Go 的归一化 |
| `host/providers.js` | 供应商分类与凭据解析 |
| `host/http.js` / `host/values.js` / `host/access.js` | HTTP、标量助手、信任围栏 |
| `client.js` | 浏览器半：圆环、弹框、总览、中英文案 |
| `test/*.test.js` | `node --test` 用例，不依赖网络与 DOM |

架构边界、线协议和安全不变量固定在 [AGENTS.md](AGENTS.md)；改代码前请先读它。

## 提交约定

- 使用 Conventional Commits（`feat:`、`fix:`、`docs:`、`chore:`、`refactor:`、`test:`）。
- 一个提交只做一件事；行为变化带测试。
- 不要引入构建工具、打包器、linter、TypeScript 或运行时依赖。
- 新增用户可见文案时，`client.js` 的 `EN` 与 `ZH` 两份字典必须同时更新。
- 新增供应商或字段时，同步 README、AGENTS.md 的线协议表和测试夹具。
- 提交前跑 `npm test && npm run check`。

## 安全

请不要在 issue、PR 或测试夹具里放真实 API key、账号信息或完整的个人用量导出。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## 发布

维护者流程：

1. 更新 `package.json` 的 `version` 与 `host/http.js` 的 `user-agent`（两者必须一致）。
2. 在 `CHANGELOG.md` 写下该版本的变化。
3. 提交后打注释 tag（`vX.Y.Z`）并推送。
4. 用 GitHub Release 发布，说明面向用户的变更与升级注意事项。
