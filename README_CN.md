# 阅读助手 / Reading Assistant

跨平台阅读工作区，支持 PDF、EPUB、DOCX、Markdown、TXT 和网页。第一阶段面向 Web、macOS、iPhone 和 iPad，安装端与 Web 共用 React 阅读器。

[English](./README_EN.md) · [产品与实施计划](./docs/implementation/reading-multiplatform-plan-2026-10-31.md) · [开发约定](./AGENTS.md)

## 数据与账号

- 访客可以打开文件或网页、浏览目录和缩放；创建卡片、标记、提问、保存进度和同步需要登录。
- 本地文件默认仅保存在设备上。用户可按文档开启成果同步或完整同步。
- 没有对应原文的设备不显示该文件的卡片、标记和进度。
- 停止同步与删除云端数据分别提供；云端删除后保留 30 天恢复窗口。
- 网页默认保存 URL，跨设备重新抓取；历史正文需明确选择保留。

## 开发

需要 Node.js 22+ 和 pnpm 9。复制 `env.example` 为 `.env`，按部署环境配置数据库、认证及所需云端服务。配置凭据时不要提交 `.env`。

```sh
pnpm install
pnpm dev:next
```

独立安装端前端：

```sh
pnpm dev:reader
pnpm build:reader
```

安装端连接云端 API 时，为构建设置 `VITE_READING_API_ORIGIN`（仅 HTTPS origin），服务端配置明确的 `READING_NATIVE_ORIGINS`。原生登录通过系统浏览器和一次性 PKCE 授权码完成，iOS 凭据保存在 Keychain。

```sh
pnpm --filter @reading-assistant/mobile sync:ios
pnpm --filter @reading-assistant/mobile open:ios
pnpm --filter @reading-assistant/desktop dev
```

iOS 构建需要完整 Xcode；macOS 构建需要 Rust 和 Apple 开发工具。签名、真机 PDF 选区、输入法、分享和登录必须单独验收。工程文件和浏览器测试不代表原生验收完成；当前限制见计划文档。

## 验证

```sh
pnpm test
pnpm typecheck:next
pnpm --filter @reading-assistant/reader-client typecheck
pnpm --filter @reading-assistant/next-app exec next build --webpack
pnpm build:reader
pnpm test:e2e:reader
```

Web E2E 使用 `tests/e2e/playwright.config.ts`，验收场景记录在 `tests/e2e/TEST-CATALOG.md`。Nuxt 和 TanStack 是暂留的兼容应用，不承载本项目阅读器。

## 目录

| 路径 | 用途 |
| --- | --- |
| `apps/next-app` | Web、账号及云端 API |
| `apps/reader-client` | 安装端独立 React 客户端 |
| `apps/mobile` | Capacitor iPhone/iPad 工程 |
| `apps/desktop` | Tauri macOS 工程 |
| `libs/reading` | 解析、文档、存储、同步与客户端逻辑 |
| `libs/reading-ui` | 共享阅读工作区与查看器 |
| `libs/auth` / `libs/database` / `libs/storage` | 账号、数据库与对象存储 |

支付基础设施保留；商品、价格、额度和渠道尚待确认，当前不应把模板套餐作为可售商品上线。
