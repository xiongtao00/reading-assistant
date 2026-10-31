# E2E 测试流程目录

本文档详细记录所有已实现的 E2E 测试用例，包含每个测试的具体步骤和验证内容。

> 编写规范和架构约定请查看 [`AGENTS.md`](./AGENTS.md)。

---

## 目录

### 已实现

- [1. 公共页面冒烟测试](#1-公共页面冒烟测试)
- [2. 认证流程测试](#2-认证流程测试)
- [3. 权限控制测试](#3-权限控制测试)
- [4. 仪表盘测试](#4-仪表盘测试)
- [5. 定价页测试](#5-定价页测试)
- [6. AI 功能页测试](#6-ai-功能页测试)
- [7. Stripe 支付流程测试](#7-stripe-支付流程测试)
- [8. 个人资料更新测试](#8-个人资料更新测试)
- [9. 修改密码测试](#9-修改密码测试)
- [10. 语言切换测试](#10-语言切换测试)
- [11. 上传页测试](#11-上传页测试)
- [12. 管理员面板测试](#12-管理员面板测试)
- [13. AI 对话（真实交互）](#13-ai-对话真实交互)
- [15. AI 图片生成（真实生成）](#15-ai-图片生成真实生成)
- [17. Creem 支付流程测试](#17-creem-支付流程测试)
- [18. PayPal 支付流程测试](#18-paypal-支付流程测试)
- [16. 管理员子页面筛选功能测试](#16-管理员子页面筛选功能测试)

- [21. 推荐返利系统测试](#21-推荐返利系统测试)
- [22. 管理员返利管理测试](#22-管理员返利管理测试)
- [23. 推荐佣金支付全流程测试](#23-推荐佣金支付全流程测试)

### 待实现 (Backlog)
- [19. 支付宝支付流程测试](#19-支付宝支付流程测试)
- [20. 博客功能测试](#20-博客功能测试)

### 追踪

- [Backlog 优先级汇总](#backlog-优先级汇总)
- [测试结果追踪](#测试结果追踪)

---

## 1. 公共页面冒烟测试

**文件：** `specs/public-pages.spec.ts` ｜ **优先级：** P0 ｜ **无需登录**

最基础的健全性检查，验证公共页面能正常打开、不报错。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 首页加载 | 打开 `/en` → 验证页面标题不含 error/500/404 → 验证 `<header>` 和 `<nav>` 可见 → 验证首屏 `<h1>` 标题可见 |
| 2 | 登录页加载 | 打开 `/en/signin` → 验证邮箱输入框、密码输入框、提交按钮均可见 |
| 3 | 注册页加载 | 打开 `/en/signup` → 验证姓名输入框（`#name`）、邮箱输入框、密码输入框、提交按钮均可见 |
| 4 | 忘记密码页加载 | 打开 `/en/forgot-password` → 验证邮箱输入框可见 → 验证表单内按钮可见 |
| 5 | 定价页加载 | 打开 `/en/pricing` → 验证标题不含错误 → 验证至少有一个含 ¥ 或 $ 价格的元素可见 |

---

## 2. 认证流程测试

**文件：** `specs/auth-flow.spec.ts` ｜ **优先级：** P0

完整的 注册 → 登录 → 登出 → 重定向 生命周期测试。

### 注册组

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | UI 表单注册 | 打开注册页 → 填写姓名/邮箱/密码 → 点击提交 → 等待 URL 离开 `/signup`（即注册成功后自动跳转） |
| 2 | API 注册 | 通过 `POST /api/auth/sign-up/email` 直接创建用户 → 验证返回 200 → 验证响应体包含 `user.email` |

### 登录 / 登出 / 重定向组

> 这组测试共用一个用户账号（在 `beforeAll` 中通过 API 注册一次），避免频繁注册触发限流。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 3 | UI 表单登录 | 打开登录页 → 填写邮箱/密码 → 点击提交 → 等待 URL 离开 `/signin` |
| 4 | API 登录 | 通过 `POST /api/auth/sign-in/email` 登录 → 验证返回 200 |
| 5 | 登出后无法访问仪表盘 | 先 API 登录 → 访问仪表盘确认可进入 → 调用 API 登出 → 再次访问仪表盘 → 验证被重定向到 `/signin` |
| 6 | 已登录用户访问 /signin 重定向到 /dashboard | API 登录 → 访问 `/signin` → 验证被自动重定向到 `/dashboard` |
| 7 | 已登录用户访问 /signup 重定向到 /dashboard | API 登录 → 访问 `/signup` → 验证被自动重定向到 `/dashboard` |

---

## 3. 权限控制测试

**文件：** `specs/access-control.spec.ts` ｜ **优先级：** P0

验证保护页面的访问控制：未登录 → 重定向，无权限 → 403。

### 未认证访问组

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | /dashboard 重定向 | 未登录访问 `/dashboard` → 验证 URL 包含 `/signin` |
| 2 | /upload 重定向 | 未登录访问 `/upload` → 验证 URL 包含 `/signin` |
| 3 | /admin 重定向 | 未登录访问 `/admin` → 验证 URL 包含 `/signin` |
| 4 | /premium-features 重定向 | 未登录访问 `/premium-features` → 验证 URL 包含 `/signin` |

### 已认证非管理员访问组

> 共用一个普通用户账号（`beforeAll` 注册）。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 5 | 普通用户访问 /admin 返回 403 | API 登录普通用户 → 访问 `/admin` → 验证返回 HTTP 403 或重定向到 signin |
| 6 | 普通用户可以访问 /dashboard | API 登录普通用户 → 访问 `/dashboard` → 验证停留在仪表盘页面 |

---

## 4. 仪表盘测试

**文件：** `specs/dashboard.spec.ts` ｜ **优先级：** P1

验证仪表盘页面功能，包括用户信息展示和标签页导航。

> 所有测试共用一个浏览器上下文（避免限流），按串行顺序执行。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 仪表盘加载并显示用户信息 | API 注册并登录 → 访问 `/dashboard` → 验证 URL 正确 → 验证 `<h1>` 可见 → 验证用户名显示在页面上 |
| 2 | 个人资料标签页显示邮箱和姓名 | 访问 `/dashboard` → 等待加载完成 → 验证用户姓名和邮箱都显示在页面上 |
| 3 | 可以在标签页之间导航 | 访问 `/dashboard` → 获取所有标签按钮 → 验证数量 > 1 → 点击第二个标签 → 验证未离开 dashboard 页面 |

---

## 5. 定价页测试

**文件：** `specs/pricing.spec.ts` ｜ **优先级：** P1 ｜ **无需登录**

验证定价页的计划卡片渲染和标签切换。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 渲染计划卡片 | 打开定价页 → 验证页面标题可见 → 验证至少有一个含价格符号的元素 |
| 2 | 卡片显示名称、价格和功能 | 打开定价页 → 验证 `<h3>` 计划名称数量 ≥ 1 → 验证 CTA 按钮数量 ≥ 1 |
| 3 | 卡片包含功能列表和勾选图标 | 打开定价页 → 验证功能列表项数量 ≥ 1 |
| 4 | 订阅 / 积分标签切换 | 打开定价页 → 检查是否有标签切换器 → 如果有，点击「积分」标签 → 验证价格仍然可见 → 切回「订阅」标签 → 验证价格可见 |

---

## 6. AI 功能页测试

**文件：** `specs/ai-features.spec.ts` ｜ **优先级：** P2

验证 AI 功能页面能正常加载并显示关键 UI 元素。**不会**实际调用 AI API 生成内容。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | AI 对话页加载 | 打开 `/ai` → 如果未被重定向到登录页，验证文本输入区域（`<textarea>` 或 `contenteditable`）可见 |
| 2 | 图片生成页加载 | 打开 `/image-generate` → 验证提示词输入框可见 → 验证模型选择器（下拉框）存在 |
| 3 | 视频生成页加载 | 打开 `/video-generate` → 验证提示词输入框可见 → 验证模型选择器（下拉框）存在 |
| 4 | 图片生成页有生成按钮 | 打开 `/image-generate` → 验证页面上至少有一个按钮 |
| 5 | 视频生成页有生成按钮 | 打开 `/video-generate` → 验证页面上至少有一个按钮 |

---

## 7. Stripe 支付流程测试

**文件：** `specs/stripe-payment.spec.ts` ｜ **优先级：** P0

> ⚠️ **前置条件：**
> 1. 开发服务器在 7001 端口运行
> 2. `stripe listen --forward-to localhost:7001/api/payment/webhook/stripe` 正在运行
> 3. `.env` 中配置了 Stripe 测试模式的 API Key

完整的 Stripe 支付端到端流程，覆盖**订阅购买**和**积分购买**两个链路。使用测试卡号 `4242 4242 4242 4242` 模拟支付，不产生真实扣款。

> 所有测试共用一个浏览器上下文（`beforeAll` 注册），按串行顺序执行。

### A) 订阅购买流程

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 点击 Stripe 订阅计划跳转到 Checkout | API 注册用户 → 打开定价页（默认"订阅"标签页） → 等待 plan cards 渲染完成 → 找到 "Stripe Monthly Plan" 标题 → 滚动到可见区域 → 点击对应的 CTA 按钮 → 等待 URL 跳转到 `checkout.stripe.com` |
| 2 | 完成 Stripe 订阅支付 | 重复步骤 1 跳转到 Stripe Checkout → 等待卡号输入框出现 → 填写卡号 `4242 4242 4242 4242` → 填写有效期 `12/30` → 填写 CVC `123` → 填写持卡人姓名 → 点击 "Subscribe" 按钮 → 等待重定向回 `/payment-success` → 验证 URL 包含 `payment-success` 和 `provider=stripe` |
| 3 | 支付成功页显示成功 UI | 重复步骤 2 完成支付 → 验证成功页 `<h1>` 标题可见 → 验证页面上有跳转到 `/dashboard` 的链接 |
| 4 | 支付取消页可正常访问 | 直接访问 `/payment-cancel` → 验证 URL 正确 → 验证页面标题可见 → 验证有返回 `/pricing` 的链接 |
| 5 | 仪表盘订阅标签显示计划详情 | 访问 `/dashboard` → 点击"Subscription Status"导航按钮 → 等待订阅数据加载 → **如果 webhook 已处理**：验证计划名称 "Stripe Monthly Plan" 可见 → 验证 "Active" 状态徽章可见 → 验证 "Start Date" 和 "End Date" 标签可见 → 验证 "Recurring" 付款类型徽章可见 → 验证进度条存在。**如果 webhook 未处理**：验证 "No Active Subscription Found" 提示可见 → 验证 "View Plans" 链接可见 |

### B) 积分购买流程

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 6 | 点击 Stripe 积分计划跳转到 Checkout | 打开定价页 → 点击「Credits / 积分充值」标签 → 等待积分计划卡片渲染 → 找到 "100 Credits Stripe" 标题 → 点击对应的 CTA 按钮 → 等待 URL 跳转到 `checkout.stripe.com` |
| 7 | 完成 Stripe 积分购买 | 重复步骤 6 跳转到 Stripe Checkout → 填写测试卡信息 → 点击 "Pay" 按钮 → 等待重定向回 `/payment-success` → 验证 URL 包含 `payment-success` 和 `provider=stripe` |
| 8 | 仪表盘积分标签显示余额更新 | 访问 `/dashboard` → 点击"Credits"导航按钮 → 验证 "Credit Balance" 标题可见 → 验证 "Available Credits" 标签可见 → 读取余额数值 → 验证 ≥ 100 → 验证 "Total Purchased" ≥ 100 → 如果 webhook 已处理，验证交易记录中出现 "Purchase" 类型条目 |

### Stripe 订阅支付完整链路图

```
用户登录
  ↓
打开 /pricing 定价页（"订阅"标签页）
  ↓
点击 "Stripe Monthly Plan" 的 CTA 按钮
  ↓
前端调用 POST /api/payment/initiate { planId: 'monthly', provider: 'stripe' }
  ↓
后端创建 Stripe Checkout Session → 返回 paymentUrl
  ↓
前端 window.location.href = paymentUrl
  ↓
浏览器跳转到 checkout.stripe.com（Stripe 托管页面）
  ↓
用户填写测试卡信息并点击 "Subscribe"
  ↓
Stripe 处理支付 → 重定向到 /payment-success?session_id=xxx&provider=stripe
  ↓
前端调用 GET /api/payment/verify/stripe?session_id=xxx 验证支付状态
  ↓
同时 Stripe 发送 webhook → stripe listen 转发到 /api/payment/webhook/stripe
  ↓
后端更新订单状态 → 创建/更新订阅记录
  ↓
用户在仪表盘"订阅"标签页看到：计划名称、Active 状态、起止日期、进度条
```

### Stripe 积分购买完整链路图

```
用户登录
  ↓
打开 /pricing 定价页 → 切换到「积分充值」标签页
  ↓
点击 "100 Credits Stripe" 的 CTA 按钮
  ↓
前端调用 POST /api/payment/initiate { planId: 'credits100', provider: 'stripe' }
  ↓
后端创建 Stripe Checkout Session → 返回 paymentUrl
  ↓
浏览器跳转到 checkout.stripe.com
  ↓
用户填写测试卡信息并点击 "Pay"
  ↓
Stripe 处理支付 → 重定向到 /payment-success?session_id=xxx&provider=stripe
  ↓
webhook 触发后端 → 查询 plan 的 credits 字段 (100) → 调用 creditService.addCredits()
  ↓
用户在仪表盘"积分"标签页看到：可用积分 ≥ 100、累计购买 ≥ 100、交易记录
```

---

## 8. 个人资料更新测试

**文件：** `specs/profile-update.spec.ts` ｜ **优先级：** P1

验证仪表盘中编辑个人资料的完整流程：进入编辑模式 → 修改姓名 → 保存 → 验证更新。

> 所有测试共用一个浏览器上下文（`beforeAll` 注册），按串行顺序执行。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 个人资料标签页显示用户名和编辑按钮 | API 注册用户 → 访问 `/dashboard` → 验证用户名可见 → 验证 "Edit" 按钮可见 |
| 2 | 可以进入编辑模式并修改姓名 | 访问 `/dashboard` → 等待用户名加载 → 点击 "Edit" 按钮 → 验证 `#name` 输入框可见 → 清空并填入新姓名 → 点击 "Save" → 等待编辑模式关闭（"Edit" 按钮重新出现） → 验证新姓名显示在页面上 |

---

## 9. 修改密码测试

**文件：** `specs/password-change.spec.ts` ｜ **优先级：** P2

验证仪表盘「账户」标签页的密码修改功能。

> 所有测试共用一个浏览器上下文（`beforeAll` 注册），按串行顺序执行。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 账户标签页显示修改密码区域 | API 注册用户 → 访问 `/dashboard` → 点击 "Account" 标签 → 验证 "Change Password" 文字可见 → 验证修改密码按钮可见 |
| 2 | 可以打开密码修改对话框并提交 | 访问 `/dashboard` → 切换到 "Account" 标签 → 点击 "Change Password" 按钮 → 等待对话框出现 → 填写当前密码 → 填写新密码 → 填写确认密码 → 点击提交 → 等待对话框关闭（表示修改成功） |
| 3 | 可以用新密码登录 | 创建全新浏览器上下文（无 cookie） → 用新密码调用 `signInViaAPI` → 验证返回 200 → 访问 `/dashboard` → 验证用户名可见（确认 session 有效） |

---

## 10. 语言切换测试

**文件：** `specs/i18n-switching.spec.ts` ｜ **优先级：** P2 ｜ **无需登录**

验证页面头部的语言切换功能，确保切换后 URL 更新、内容切换且选择持久化。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 首页使用默认英文语言 | 打开 `/en` → 验证 URL 包含 `/en` |
| 2 | 从英文切换到中文 | 打开 `/en` → 点击语言下拉菜单 → 选择"中文" → 等待页面跳转到 `/zh-CN/` → 验证 URL 包含 `/zh-CN` |
| 3 | 从中文切换回英文 | 打开 `/zh-CN` → 点击语言下拉菜单 → 选择 "English" → 等待页面跳转到 `/en/` → 验证 URL 包含 `/en` |
| 4 | 语言选择跨页面持久化 | 打开 `/zh-CN` → 导航到 `/zh-CN/pricing` → 验证 URL 仍是中文 → 导航到 `/zh-CN/signin` → 验证 URL 仍是中文 |
| 5 | 子页面双语言均可访问 | 访问英文定价页 `/en/pricing` → 验证标题可见 → 访问中文定价页 `/zh-CN/pricing` → 验证标题可见 |

---

## 11. 上传页测试（真实上传）

**文件：** `specs/upload-page.spec.ts` ｜ **优先级：** P2

验证上传页面的真实上传流程（成功上传 + 客户端校验）。需要已配置可用的存储服务（OSS/S3/R2/COS）。

> 测试共用一个浏览器上下文（`beforeAll` 注册），按串行顺序执行。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 上传页加载并显示存储服务选择器 | API 注册用户 → 访问 `/upload` → 验证页面标题可见 → 验证存储服务选择下拉框（`[role="combobox"]`）可见 |
| 2 | 成功上传图片并显示结果 | 使用 `input[type="file"]` 上传 1 张小尺寸 PNG → 等待 `POST /api/upload` 返回 200 → 验证上传后缩略图可见 → 验证查看文件链接可见 |
| 3 | 非图片文件被拒绝 | 上传 `.txt` 文件 → 验证提示 "Only image files are allowed" → 验证未出现上传结果 |
| 4 | 超过 1MB 文件被拒绝 | 上传 > 1MB 文件 → 验证提示 "File size must be less than 1MB" → 验证未出现上传结果 |

---

## 12. 管理员面板测试

**文件：** `specs/admin-panel.spec.ts` ｜ **优先级：** P3

验证管理员面板的核心功能：Dashboard 统计、子页面数据表、侧边栏导航和权限控制。

> 使用预置管理员账号 `admin@example.com` 登录（非测试创建，不会被 teardown 清理）。

### 管理员 Dashboard

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 管理员 Dashboard 加载并显示统计卡片 | 用管理员账号 API 登录 → 访问 `/admin` → 验证 "Admin Dashboard" 标题可见 → 验证至少有 4 个统计卡片 |
| 2 | Dashboard 显示图表和今日数据 | 访问 `/admin` → 验证 "Today" 相关文字可见 → 验证 "Recent Orders" 相关文字可见 |

### 管理员子页面

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 3 | 用户管理页显示数据表 | 访问 `/admin/users` → 验证 "User Management" 标题可见 → 验证 `<table>` 存在 |
| 4 | 订阅管理页显示数据表 | 访问 `/admin/subscriptions` → 验证 `<table>` 存在 |
| 5 | 订单管理页显示数据表 | 访问 `/admin/orders` → 验证 `<table>` 存在 |
| 6 | 积分管理页显示数据表 | 访问 `/admin/credits` → 验证 `<table>` 存在 |

### 侧边栏导航

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 7 | 侧边栏导航跨页面跳转 | 访问 `/admin` → 点击侧边栏 "Users" 链接 → 验证 URL 包含 `/admin/users` → 点击 "Orders" 链接 → 验证 URL 包含 `/admin/orders` |

### 用户详情管理

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 8 | 管理员从用户列表进入用户详情页 | 访问 `/admin/users` → 等待表格加载 → 点击第一行用户链接 → 验证 URL 匹配 `/admin/users/<id>` → 验证显示 "Edit User" 标题 |
| 9 | 管理员通过 API 获取用户详情 | 获取管理员 session → `GET /api/users/<adminId>` → 验证返回 200 → 验证 `id` 和 `email` 正确 |
| 10 | 管理员通过 API 更新用户信息 | 创建测试用户 → 重新登录管理员 → `PATCH /api/users/<testUserId>` 更新名称 → 验证返回 200 → `GET /api/users/<testUserId>` 验证名称已更新 |
| 11 | 非管理员用户无法访问用户详情 API | 创建普通用户 → `GET /api/users/<randomId>` → 验证返回 401 或 403 |

### 权限控制

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 12 | 非管理员用户访问管理面板被拒 | 使用全新浏览器上下文（未登录） → 访问 `/admin` → 验证被重定向到 `/signin` 或显示 "Access Denied" |

---

## 13. AI 对话（真实交互）

**文件：** `specs/ai-chat.spec.ts` ｜ **优先级：** P2

> ⚠️ **前置条件：**
> 1. 至少一个 AI 提供商的 API Key 已配置（如 Qwen、DeepSeek、OpenAI 等）
> 2. 积分通过 `seedCredits()` 在 `beforeAll` 中直接写入数据库（500 credits）

真实发送消息、验证 AI 回复、检查积分不足提示。

> 所有测试共用一个浏览器上下文（`beforeAll` 注册 + 种子积分），按串行顺序执行。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 使用默认模型发送消息并获得回复 | API 注册用户 → `seedCredits(userId, 500)` → 访问 `/ai` → 等待页面渲染 → 点击 "New Chat" 清除示例消息 → 在 `<textarea>` 输入 "Hello, please respond with OK" → 点击 `button[aria-label="Submit"]` → 等待 `.is-user` 用户消息出现 → 等待 `.is-assistant` 助手消息出现 → 轮询直到助手消息文本非空（Streamdown 流式渲染） |
| 2 | 对话历史显示用户和助手消息正确排列 | 访问 `/ai` → 清除示例消息 → 输入 "Say the word PINEAPPLE" → 提交 → 等待用户和助手消息均出现 → 验证消息总数 ≥ 2 → 验证倒数第二条为 `.is-user`、最后一条为 `.is-assistant` |
| 3 | 积分不足时显示错误提示 | 新建浏览器上下文 → API 注册用户（不种子积分，余额为 0） → 访问 `/ai` → 清除示例消息 → 输入 "Hello" → 提交 → 验证 "Insufficient Credits" toast 或 `.bg-destructive/10` 错误区域出现 |

### 积分种子方式

```
beforeAll:
  signUpViaAPI → 获取 userId → seedCredits(userId, 500)
  
seedCredits 实现 (helpers/credits.ts):
  1. 连接 DATABASE_URL
  2. UPDATE user SET credit_balance = credit_balance + amount WHERE id = userId
  3. INSERT INTO credit_transaction (bonus 类型) 用于审计追踪
```

---

## 15. AI 图片生成（真实生成）

**文件：** `specs/ai-image-generate.spec.ts` ｜ **优先级：** P2

> ⚠️ **前置条件：**
> 1. 至少一个图片生成提供商的 API Key 已配置（当前使用 Qwen / Aliyun BaiLian）
> 2. 积分通过 `seedCredits()` 在 `beforeAll` 中直接写入数据库（500 credits）
> 3. 生成通常需要 5-15 秒，测试超时设置为 120 秒

真实调用 Qwen 图片生成 API，验证图片生成、下载、积分不足提示。

> 所有测试共用一个浏览器上下文（`beforeAll` 注册 + 种子积分），按串行顺序执行。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 使用默认 Qwen 模型生成图片 | API 注册用户 → `seedCredits(userId, 500)` → 访问 `/image-generate` → 验证 `<h1>` 标题可见 → 验证 Provider 下拉框（`[role="combobox"]`）默认 "Aliyun BaiLian" → 验证 Model 下拉框默认 "Qwen Image Plus" → 在 `<textarea>` 输入 "A cute cat sitting on a table" → 点击 "Generate" 按钮 → 等待成功 toast "Image generated successfully!" 出现（超时 60 秒） → 验证 `img[alt="Generated image"]` 可见 → 验证图片 `src` 非空 → 验证 "Download" 按钮可见 |
| 2 | 生成后可以下载图片 | 访问 `/image-generate` → 输入提示词 → 点击生成 → 等待成功 toast → 验证 "Download" 按钮可见且可用 → 点击下载 → 验证无错误发生 |
| 3 | 积分不足时显示错误提示 | 新建浏览器上下文 → API 注册用户（不种子积分，余额为 0） → 访问 `/image-generate` → 输入提示词 → 点击生成 → 验证 "Insufficient Credits" toast 出现 |

### 积分种子方式

```
beforeAll:
  signUpViaAPI → 获取 userId → seedCredits(userId, 500)
  
seedCredits 实现 (helpers/credits.ts):
  1. 连接 DATABASE_URL
  2. UPDATE user SET credit_balance = credit_balance + amount WHERE id = userId
  3. INSERT INTO credit_transaction (bonus 类型) 用于审计追踪
```

### 页面选择器参考

```
通过 agent-browser 探索发现的选择器：
  - h1: "AI Image Generation"
  - 积分显示: text "credits: <number>"
  - Provider 下拉框: [role="combobox"] (第1个) — 默认 "Aliyun BaiLian"
  - Model 下拉框: [role="combobox"] (第2个) — 默认 "Qwen Image Plus"
  - 提示词输入: <textarea> placeholder="Describe the image you want to generate..."
  - 生成按钮: button 包含 "Generate" 文字
  - 结果区域: h2 "Result"，状态 "Idle" / "Generating..."
  - 生成图片: img[alt="Generated image"]
  - 下载按钮: button 包含 "Download" 文字
  - 成功 toast: Sonner 通知 "Image generated successfully!"
  - 积分不足 toast: "Insufficient Credits"
```

> **注意：** 视频生成测试暂不添加，因生成时间较长（通常 1-5 分钟），不适合自动化测试的超时设置。

---

## 16. 管理员子页面筛选功能测试

**文件：** `specs/admin-filters.spec.ts` ｜ **优先级：** P3

> 使用预置管理员账号 `admin@example.com` 登录。

验证各管理员子页面的搜索和下拉筛选功能。搜索功能通过 URL 参数导航验证页面状态（绕过 Vue `useVModel` 的反应性时序问题），下拉筛选通过 Radix/Reka combobox 交互验证 URL 更新。

> **实现说明：**
> - `goToPage` 等待 `networkidle` 确保 SSR 水合完成（避免点击时 Vue 事件处理器未挂载）
> - `pickFromCombobox` 使用重试循环 + Escape 关闭已打开的下拉框（处理 Radix UI overlay 阻塞）
> - Next.js 订阅页使用 `paymentType` 参数，Nuxt 使用 `provider` 参数（测试自动检测）

### A) 用户管理页筛选

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 搜索通过 URL 反映到页面状态 | 访问 `/admin/users?searchField=email&searchValue=admin&page=1` → 验证搜索输入框的值为 "admin" |
| 2 | 按角色筛选更新 URL | 访问 `/admin/users` → 在角色下拉框中选择 "Admin" → 等待 URL 包含 `role=admin` |
| 3 | 按封禁状态筛选更新 URL | 访问 `/admin/users` → 在封禁状态下拉框中选择 "Banned" → 等待 URL 包含 `banned=true` |
| 4 | 清除按钮重置所有筛选 | 访问带有多个筛选参数的 URL → 点击清除按钮 → 验证 URL 不再包含 `searchValue`、`role`、`banned` |

### B) 订阅管理页筛选

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 5 | 搜索通过 URL 反映到页面状态 | 访问 `/admin/subscriptions?searchField=userEmail&searchValue=test&page=1` → 验证搜索输入框值为 "test" |
| 6 | 按状态筛选更新 URL | 访问 `/admin/subscriptions` → 选择 "Active" → 等待 URL 包含 `status=active` |
| 7 | 第三筛选器更新 URL | 访问 `/admin/subscriptions` → 自动检测第三筛选器类型 → Next.js: 选择 "Recurring" → 验证 `paymentType=recurring`；Nuxt: 选择 "Stripe" → 验证 `provider=stripe` |

### C) 订单管理页筛选

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 8 | 按状态筛选更新 URL | 访问 `/admin/orders` → 选择 "Paid" → 等待 URL 包含 `status=paid` |
| 9 | 按提供商筛选更新 URL | 访问 `/admin/orders` → 选择 "Stripe" → 等待 URL 包含 `provider=stripe` |
| 10 | 组合筛选全部出现在 URL | 访问 `/admin/orders` → 选择 "Paid" → 再选择 "Stripe" → 验证 URL 同时包含 `status=paid` 和 `provider=stripe` |

### D) 积分管理页筛选

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 11 | 按类型筛选更新 URL | 访问 `/admin/credits` → 选择 "Purchase" → 等待 URL 包含 `type=purchase` |
| 12 | 搜索通过 URL 反映到页面状态 | 访问 `/admin/credits?searchField=userEmail&searchValue=admin&page=1` → 验证搜索输入框值为 "admin" |
| 13 | 清除按钮重置筛选 | 访问带有筛选参数的 URL → 点击清除按钮 → 验证 URL 不再包含 `searchValue`、`type` |

---

## 待实现的测试 (Backlog)

以下是已规划但尚未实现的测试用例。按优先级排列，实现后应迁移到上方对应章节。

### 17. Creem 支付流程测试

**计划文件：** `specs/creem-payment.spec.ts` ｜ **优先级：** P1

> ⚠️ **前置条件：**
> 1. `.env` 中配置了 Creem 测试模式的 API Key 和 Webhook Secret
> 2. Creem webhook 转发已配置到 `localhost:7001/api/payment/webhook/creem`
> 3. Creem 产品已创建并配置了 `creemProductId`

Creem 与 Stripe 流程类似，都是页面跳转到托管 Checkout 页面完成支付，通过 webhook 回调通知后端。

#### A) 订阅购买流程

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 点击 Creem 订阅计划跳转到 Checkout | API 注册用户 → 打开定价页 → 找到 "Creem Monthly Plan" 标题 → 点击 CTA 按钮 → 等待 URL 跳转到 Creem Checkout 页面 |
| 2 | 完成 Creem 订阅支付 | 跳转到 Creem Checkout → 填写测试卡信息（Creem 测试模式下的测试卡号） → 点击支付按钮 → 等待重定向回 `/payment-success?provider=creem` |
| 3 | 仪表盘显示订阅详情 | 访问 `/dashboard` → 点击"订阅"标签 → 验证 "Creem Monthly Plan" 计划名称可见 → 验证 Active 状态可见 |

#### B) 一次性购买流程

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 4 | 点击 Creem 一次性计划跳转到 Checkout | 打开定价页 → 找到 "Creem Monthly Plan (One Time)" 标题 → 点击 CTA 按钮 → 等待 URL 跳转到 Creem Checkout |
| 5 | 完成 Creem 一次性支付 | 完成支付流程 → 验证重定向回 `/payment-success?provider=creem` |

#### Creem 支付链路图

```
用户登录
  ↓
打开 /pricing 定价页
  ↓
点击 "Creem Monthly Plan" 的 CTA 按钮
  ↓
前端调用 POST /api/payment/initiate { planId: 'monthlyCreem', provider: 'creem' }
  ↓
后端通过 Creem SDK 创建 Checkout Session → 返回 checkoutUrl
  ↓
浏览器跳转到 Creem Checkout 页面
  ↓
用户填写卡信息并支付
  ↓
Creem 处理支付 → 重定向到 /payment-success?provider=creem
  ↓
Creem 发送 webhook (checkout.completed / subscription.active)
  → 后端更新订单 → 创建/更新订阅
  ↓
用户在仪表盘查看订阅状态
```

---

## 18. PayPal 支付流程测试

**文件：** `specs/paypal-payment.spec.ts` ｜ **优先级：** P2

> ⚠️ **前置条件：**
> 1. `.env` 中配置了 PayPal **沙盒** Client ID 和 Secret（`PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`）
> 2. `.env` 中配置了沙盒买家账号（`PAYPAL_E2E_USER_NAME`, `PAYPAL_E2E_USER_PWD`）
> 3. `PAYPAL_SANDBOX="true"` 已设置
> 4. 沙盒环境的 Plan ID 已配置在 `config/payment.ts`（`paypalPlanId`）

PayPal 使用沙盒账户测试，用户跳转到 PayPal 授权页面，使用沙盒买家账号登录并确认支付。每个流程使用独立的浏览器上下文和用户，避免状态泄漏。

> 如果 `PAYPAL_E2E_USER_NAME` / `PAYPAL_E2E_USER_PWD` 未配置，所有测试自动跳过。

#### A) 一次性支付（One-time）

> 所有测试共用一个浏览器上下文（`beforeAll` 注册），按串行顺序执行。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 点击 PayPal 一次性计划跳转到 PayPal | API 注册用户 → 打开定价页 → 找到 "PayPal Monthly (One Time)" 标题 → 点击 CTA 按钮 → 等待 URL 跳转到 `sandbox.paypal.com` |
| 2 | 完成 PayPal 一次性支付并看到成功页 | 跳转到 PayPal → 使用沙盒买家账号登录（email → Next → password → Log In） → 点击 "完成购物" / "Pay Now" 按钮 → 等待重定向回 `/payment-success?provider=paypal` → 验证 `<h1>` 标题和 dashboard 链接可见 |
| 3 | 仪表盘订阅标签显示 PayPal 计划 | 访问 `/dashboard` → 点击"Subscription"标签 → 验证 "PayPal Monthly" 计划名称可见（或 "No Active Subscription" 如 webhook 未处理） → 如有计划则验证 "Active" 状态可见 |

#### B) 循环订阅（Recurring）

> 使用独立浏览器上下文和用户。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 4 | 点击 PayPal 订阅计划跳转到 PayPal | API 注册用户 → 打开定价页 → 找到 "PayPal Monthly Plan" 标题 → 点击 CTA → 等待跳转到 `sandbox.paypal.com`（PayPal 订阅确认页面） |
| 5 | 完成 PayPal 订阅并看到成功页 | 使用沙盒买家账号登录 → 点击 "同意并订阅" / "Agree & Subscribe" 按钮（PayPal 订阅页面使用 iframe/Web Component 渲染，需跨 frame 搜索按钮） → 等待重定向回 `/payment-success?provider=paypal` |

#### C) 积分购买

> 使用独立浏览器上下文和用户。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 6 | 完成 PayPal 积分购买并看到成功页 | API 注册用户 → 打开定价页 → 切换到"积分充值"标签 → 找到 "100 Credits PayPal" → 点击 CTA → 在 PayPal 沙盒完成支付 → 验证重定向回 `/payment-success?provider=paypal` |
| 7 | 仪表盘积分余额更新 | 访问 `/dashboard` → 点击"Credits"标签 → 轮询最多 6 次（每次间隔 10s）等待 webhook 处理 → 验证可用积分 ≥ 100 → 验证累计购买 ≥ 100 |

#### PayPal 支付链路图

```
用户登录
  ↓
打开 /pricing 定价页
  ↓
点击 "PayPal Monthly (One Time)" 的 CTA 按钮
  ↓
前端调用 POST /api/payment/initiate { planId: 'monthlyPaypalOneTime', provider: 'paypal' }
  ↓
后端调用 PayPal API 创建 Order → 获取 approve URL
  ↓
浏览器跳转到 sandbox.paypal.com（授权页面）
  ↓
用户使用沙盒买家账号登录 → 点击 "Pay Now" / "完成购物"
  ↓
PayPal 重定向到 /api/payment/return/paypal?order_id=xxx&token=xxx&PayerID=xxx
  ↓
后端自动 capture 订单 → 更新订单状态 → 创建订阅
  ↓
重定向到 /payment-success?provider=paypal
  ↓
用户在仪表盘查看订阅/积分状态
```

#### PayPal 沙盒页面选择器参考

```
通过 agent-browser 探索发现的选择器：

一次性支付 (Orders API) 登录页面:
  - 邮箱输入: #email (textbox "Email or mobile number")
  - 下一步按钮: #btnNext (button "Next")
  - 密码输入: #password (textbox "Password")
  - 登录按钮: #btnLogin (button "Log In")

一次性支付审批页面 (sandbox.paypal.com/checkoutnow):
  - PayPal 余额: radio "PayPal余额 首选" (默认选中)
  - 信用卡: radio "Visa 信用卡 ••••0522"
  - 支付按钮: button "完成购物" / "Pay Now" / "Complete Purchase"
  - 取消链接: link "取消并返回TinyShip"

订阅支付审批页面 (sandbox.paypal.com/webapps/hermes):
  ⚠️ 内容在 iframe 中渲染，需使用 frame.getByRole('button', ...) 搜索
  - 审批按钮: button "同意并订阅" / "Agree & Subscribe"
  - 取消按钮: button "取消并返回到TinyShip"

注意：PayPal 可能记住登录状态，跳过 email/password 步骤直接到审批页面。
测试代码需处理两种场景（全新登录 vs 已登录）。
```

---

### 19. 支付宝支付流程测试

**计划文件：** `specs/alipay-payment.spec.ts` ｜ **优先级：** P2

> ⚠️ **前置条件：**
> 1. `.env` 中配置了支付宝**沙盒**环境的 App ID、私钥和公钥
> 2. 支付宝沙盒环境已开通（参考 [支付宝沙盒文档](https://opendocs.alipay.com/open/00dn7o)）
> 3. `ALIPAY_SANDBOX=true` 已设置
> 4. 沙盒买家账号已准备好

支付宝使用 PC 网站支付（`alipay.trade.page.pay`），用户跳转到支付宝页面完成支付，支付宝通过异步通知（notify_url）回调后端。

#### A) 订阅购买

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 点击支付宝计划跳转到支付宝 | API 注册用户 → 打开定价页 → 找到 "Alipay Monthly Plan / 支付宝月度" 标题 → 点击 CTA 按钮 → 等待 URL 跳转到 `alipay.com` 或 `alipaydev.com`（沙盒） |
| 2 | 在支付宝沙盒中完成支付 | 跳转到支付宝页面 → 使用沙盒买家账号登录并支付 → 等待重定向回 `/payment-success?provider=alipay` |
| 3 | 异步通知处理后仪表盘更新 | 支付宝发送异步通知到 `/api/payment/webhook/alipay` → 后端验签并更新订单 → 用户访问仪表盘验证订阅状态 |

#### 支付宝支付链路图

```
用户登录
  ↓
打开 /pricing 定价页
  ↓
点击 "Alipay Monthly Plan" 的 CTA 按钮
  ↓
前端调用 POST /api/payment/initiate { planId: 'monthlyAlipay', provider: 'alipay' }
  ↓
后端调用 alipay.trade.page.pay → 生成支付页面 URL
  ↓
浏览器跳转到 alipay.com / alipaydev.com（支付宝页面）
  ↓
用户登录沙盒买家账号 → 确认支付
  ↓
支付宝同步跳转到 /payment-success?provider=alipay
  ↓
同时支付宝异步通知 → POST /api/payment/webhook/alipay
  ↓
后端验签 → 更新订单状态 → 创建订阅
  ↓
用户在仪表盘查看订阅状态
```

> **注意：** 微信支付使用 Native 扫码支付（二维码），不适合 Playwright 自动化测试（无法模拟扫码），暂不计划添加。

---

### 20. 博客功能测试

**计划文件：** `specs/blog.spec.ts` ｜ **优先级：** P2

> ⚠️ **前置条件：**
> 1. 数据库已推送 `blog_post` 表（`pnpm db:push`）
> 2. 预置管理员账号 `admin@example.com` 可用

验证博客功能的完整流程：管理员创建/编辑/删除博客文章，公共页面展示已发布文章，权限控制。

> 管理员测试使用预置账号 `admin@example.com`（非测试创建，不会被 teardown 清理）。

#### A) 管理员博客管理

> 所有测试共用一个浏览器上下文（管理员登录），按串行顺序执行。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 管理员侧边栏显示博客入口 | 用管理员账号 API 登录 → 访问 `/admin` → 验证侧边栏包含 "Blog" 链接 → 点击链接 → 验证 URL 包含 `/admin/blog` |
| 2 | 博客列表页加载并显示数据表 | 访问 `/admin/blog` → 验证页面标题可见 → 验证 `<table>` 存在 → 验证 "New Post" 按钮可见 |
| 3 | 创建新博客文章 | 点击 "New Post" 按钮 → 验证 URL 包含 `/admin/blog/new` → 填写标题 "E2E Test Post" → 验证 slug 自动生成 → 填写摘要 → 在 Markdown 编辑器中输入内容 → 选择状态为 "Published" → 点击保存 → 等待重定向到 `/admin/blog` → 验证列表中出现 "E2E Test Post" |
| 4 | 编辑已有博客文章 | 在列表中找到 "E2E Test Post" → 点击编辑按钮 → 验证 URL 包含 `/admin/blog/` → 修改标题为 "E2E Test Post Updated" → 点击保存 → 等待重定向到列表 → 验证列表中标题已更新 |
| 5 | 删除博客文章 | 在列表中找到 "E2E Test Post Updated" → 点击删除按钮 → 验证确认对话框出现 → 点击确认删除 → 验证文章从列表中消失 |
| 6 | 非管理员用户无法访问博客管理页 | 新建浏览器上下文 → 注册普通用户 → 访问 `/admin/blog` → 验证被重定向到 `/signin` 或返回 403 |

#### B) 公共博客页面

> 需要先通过 API 创建一篇已发布和一篇草稿文章用于测试。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 7 | 博客列表页加载并显示已发布文章 | 访问 `/blog` → 验证页面标题可见 → 验证至少有一篇文章卡片可见 → 验证卡片包含标题、摘要、日期 |
| 8 | 草稿文章不在公共页面显示 | 访问 `/blog` → 验证页面上不包含草稿文章的标题 |
| 9 | 博客详情页正确渲染 Markdown 内容 | 在博客列表点击文章卡片 → 验证 URL 包含 `/blog/` → 验证文章标题可见 → 验证作者信息可见 → 验证发布日期可见 → 验证 Markdown 内容已渲染（检查 `<h1>`/`<p>`/`<code>` 等 HTML 元素） |

#### C) 公共导航

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 10 | 网站头部导航包含博客链接 | 打开首页 `/` → 验证 `<header>` 中包含 "Blog" 链接 → 点击链接 → 验证 URL 包含 `/blog` |

#### 博客管理完整链路图

```
管理员登录
  ↓
打开 /admin/blog 博客管理页
  ↓
点击 "New Post" 按钮
  ↓
填写标题（自动生成 slug）、摘要、Markdown 内容、状态
  ↓
点击保存 → POST /api/admin/blog
  ↓
后端创建 blog_post 记录 → 重定向到列表
  ↓
已发布文章自动出现在 /blog 公共页面
  ↓
用户访问 /blog → 看到文章列表
  ↓
点击文章 → /blog/[slug] → Markdown 渲染展示
```

---

## 21. 推荐返利系统测试

**文件：** `specs/affiliate.spec.ts` ｜ **优先级：** P1

验证推荐返利系统的用户侧完整流程：推荐码生成、推荐链接 cookie 捕获、推荐码领取、仪表盘推荐标签页展示、提现请求。

> 需要显式配置 `AFFILIATE_ENABLED=true`（默认关闭）。

### A) 推荐码生成与仪表盘 API

> 所有测试共用一个浏览器上下文（`beforeAll` 注册），按串行顺序执行。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 推荐统计 API 返回推荐码和链接 | API 注册用户 → `GET /api/affiliate/stats` → 验证返回 200 → 验证响应包含 `referralCode`（8 字符）、`referralLink`（含 `?ref=`）、`commissionBalance`（≥ 0）、`commissionRate`（> 0）、`enabled`（true） |
| 2 | 推荐统计 API 多次调用返回相同推荐码 | 同一用户连续调用两次 `GET /api/affiliate/stats` → 验证两次返回的 `referralCode` 完全相同（幂等性） |

### B) 推荐链接 Cookie 捕获

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 3 | 访问带 ?ref= 的 URL 设置推荐 cookie | 新建浏览器上下文（未登录） → 访问 `/?ref=TESTCODE123` → 等待页面加载 → 验证浏览器 cookie 中存在 `referral_code=TESTCODE123` → 验证 URL 不再包含 `ref=` 参数 |

### C) 推荐码领取流程

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 4 | 完整推荐领取流程 | 用户 A（推荐人）API 注册 → `GET /api/affiliate/stats` 获取推荐码 → 新建浏览器上下文 → 访问 `/?ref={推荐码}` → 用户 B（被推荐人）API 注册 → `POST /api/affiliate/claim` → 验证返回 200 且 `applied` 为 true → 验证用户 A 的 `GET /api/affiliate/referrals` 返回 1 条记录 |
| 5 | 无推荐码时领取返回正常 | API 注册用户（无 cookie） → `POST /api/affiliate/claim` → 验证返回 200 且 `applied` 为 false 或 `noCode` 为 true |

### D) 仪表盘推荐标签页 UI

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 6 | 仪表盘显示推荐标签页 | API 注册用户 → 访问 `/dashboard` → 验证页面上有 "Affiliate" 或 "推荐" 标签按钮可见 → 点击该标签 → 验证推荐统计区域可见（佣金余额、佣金比例等） → 验证推荐链接输入框可见 |
| 7 | 仪表盘显示提现标签页 | 访问 `/dashboard` → 验证页面上有 "Withdrawal" 或 "提现" 标签按钮可见 → 点击该标签 → 验证提现表单可见（金额输入框、支付方式选择） |

### E) 提现请求

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 8 | 余额不足时提现失败 | API 注册用户 → `POST /api/withdrawal/request` body: `{ amount: "100", paymentMethod: "alipay", paymentAccount: "test@test.com" }` → 验证返回 400 且包含余额不足错误信息 |

### 推荐返利完整链路图

```
用户 A 注册
  ↓
GET /api/affiliate/stats → 生成推荐码 (lazy-generate)
  ↓
用户 A 分享推荐链接 example.com/?ref=ABCD1234
  ↓
用户 B 点击链接 → 中间件设置 referral_code cookie (30天)
  ↓
URL 参数 ?ref= 被自动清除
  ↓
用户 B 注册/登录
  ↓
前端调用 POST /api/affiliate/claim
  ↓
后端: user B.referredByCode = ABCD1234
  ↓
如果配置了 refereeSignupBonus > 0: 给用户 B 加积分
如果配置了 referrerSignupBonus > 0: 给用户 A 加积分
  ↓
用户 B 购买任何计划 → payment webhook 触发
  ↓
processReferralCommission → 计算佣金 → 写入 commission 表 → 增加用户 A 的 commissionBalance
  ↓
用户 A 在仪表盘"推荐"标签页看到佣金余额和推荐列表
  ↓
用户 A 在"提现"标签页提交提现申请
  ↓
管理员在 /admin/withdrawals 审批提现
```

---

## 22. 管理员返利管理测试

**文件：** `specs/admin-affiliate.spec.ts` ｜ **优先级：** P2

> 使用预置管理员账号 `admin@example.com` 登录。
> 依赖 `libs/database/seed.ts` 中的推广返利测试数据（3 个邀请用户, 3 条佣金记录, 2 条提现记录）。

验证管理员后台的佣金管理、提现管理页面，以及用户列表中推荐相关列的展示。

### A) 管理员佣金管理页

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 佣金管理页加载并显示表格 | 用管理员账号 API 登录 → 访问 `/admin/commissions` → 验证页面标题 "Commission Records" 或 "佣金记录" 可见 → 验证 `<table>` 存在 |
| 2 | 佣金管理页有搜索字段下拉框 | 访问 `/admin/commissions` → 验证 `[role="combobox"]` 搜索字段下拉框可见 → 验证搜索输入框可见 |
| 3 | 佣金管理页搜索无报错 | 访问 `/admin/commissions` → 在搜索框输入 "admin" → 等待 1s → 验证页面标题仍然可见（页面未崩溃） |
| 4 | 佣金管理页有状态筛选 | 访问 `/admin/commissions` → 验证 `[role="combobox"]` 数量 ≥ 2（搜索字段 + 状态筛选） |

### B) 管理员提现管理页

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 5 | 提现管理页加载并显示表格 | 访问 `/admin/withdrawals` → 验证页面标题 "Withdrawal Requests" 或 "提现管理" 可见 → 验证 `<table>` 存在或显示空状态提示 |
| 6 | 提现管理页有搜索字段下拉框 | 访问 `/admin/withdrawals` → 验证 `[role="combobox"]` 搜索字段下拉框可见 → 验证搜索输入框可见 |
| 7 | 提现管理页搜索无报错 | 访问 `/admin/withdrawals` → 在搜索框输入 "admin" → 等待 1s → 验证页面标题仍然可见 |
| 8 | 提现管理页有状态筛选 | 访问 `/admin/withdrawals` → 验证 `[role="combobox"]` 数量 ≥ 2 |

### C) 管理员侧边栏导航

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 9 | 侧边栏包含佣金和提现入口 | 访问 `/admin` → 验证侧边栏包含 "Commissions" 或 "佣金管理" 链接 → 验证侧边栏包含 "Withdrawals" 或 "提现管理" 链接 |

### D) 用户管理页推荐列

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 10 | 用户列表视图筛选包含推荐列 | 访问 `/admin/users` → 等待表格加载 → 点击 "视图"/"View" 按钮 → 验证下拉菜单包含 "Referral Code/推荐码"、"Referred By/邀请人"、"Commission Balance/佣金余额" 三项 |
| 11 | 推荐列可以切换显示 | 访问 `/admin/users` → 点击 "视图" → 点击 "推荐码" 菜单项 → 关闭下拉 → 验证表头出现 "Referral Code/推荐码" |

### E) 用户管理 API 推荐信息

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 12 | 用户 API 返回推荐人信息 | `GET /api/admin/users?limit=50` → 验证返回 200 → 找到 `referredByCode` 非空的用户 → 验证该用户的 `referredBy` 对象包含 `email` 字段（即推荐码已被解析为实际用户信息） |

---

## 23. 推荐佣金支付全流程测试

**文件：** `specs/affiliate-commission.spec.ts` ｜ **优先级：** P0

> ⚠️ **前置条件：**
> 1. 开发服务器在 7001 端口运行
> 2. `stripe listen --forward-to localhost:7001/api/payment/webhook/stripe` 正在运行
> 3. `.env` 中配置了 Stripe 测试模式的 API Key
> 4. 显式配置 `AFFILIATE_ENABLED=true`（默认关闭）

验证推荐返利系统的完整支付链路：推荐人分享 → 被推荐人注册 → 被推荐人通过 Stripe 购买 → Webhook 触发佣金计算 → 推荐人余额增加。

这是捕获集成 bug（如 metadata 覆盖导致推荐信息丢失）的关键端到端测试。

> 所有测试共用浏览器上下文，按串行顺序执行。整体超时 3 分钟（含 Stripe + Webhook 处理）。

| # | 测试名称 | 具体流程 |
|---|---------|---------|
| 1 | 被推荐人完成 Stripe 积分购买 | `beforeAll`: 用户 A（推荐人）API 注册 → `GET /api/affiliate/stats` 获取推荐码和初始余额 → 用户 B（被推荐人）设置 `referral_code` cookie → API 注册 → `POST /api/affiliate/claim` 领取推荐码 → **测试体**: 用户 B 打开定价页 → 切换到「积分充值」标签 → 找到 "100 Credits Stripe" → 点击 CTA → 跳转到 Stripe Checkout → 填写测试卡 `4242 4242 4242 4242` → 提交支付 → 验证重定向回 `/payment-success?provider=stripe` |
| 2 | 推荐人佣金余额增加 | 轮询用户 A 的 `GET /api/affiliate/stats`（最多 12 次，每次间隔 5s）→ 验证 `commissionBalance` 大于初始余额（$5 × 20% = $1.00 佣金） |
| 3 | 推荐人仪表盘显示佣金统计 | 用户 A 访问 `/dashboard` → 点击 "Affiliate" 标签 → 验证 "Commission Balance" 可见 → 通过 API 验证 `totalRegisteredReferrals ≥ 1` 且 `totalPaidReferrals ≥ 1` |
| 4 | 佣金记录包含购买用户信息 | `GET /api/affiliate/commissions?limit=10` → 验证返回 ≥ 1 条佣金记录 → 最新记录包含 `buyer.email`（含 @）、`orderAmount`、`commissionAmount > 0` |

### 推荐佣金完整链路图

```
用户 A（推荐人）注册
  ↓
GET /api/affiliate/stats → 获取推荐码 + 记录初始佣金余额
  ↓
用户 B（被推荐人）设置 referral_code cookie
  ↓
用户 B 注册 → POST /api/affiliate/claim → referredByCode 写入用户 B
  ↓
用户 B 打开 /pricing → 选择 "100 Credits Stripe" ($5)
  ↓
POST /api/payment/initiate → 创建订单
  → 查询用户 B 的 referredByCode → 解析推荐人 ID
  → 订单 metadata = { referralCode, referrerId, ...stripeMetadata }
  ↓
跳转到 checkout.stripe.com → 填写测试卡 → 支付
  ↓
Stripe 发送 webhook → stripe listen 转发到 /api/payment/webhook/stripe
  ↓
后端处理 webhook → processReferralCommission(orderId)
  → 读取订单 metadata.referrerId
  → 计算佣金 ($5 × 20% = $1.00)
  → 写入 commission 表
  → 增加用户 A 的 commissionBalance
  ↓
轮询用户 A 的 /api/affiliate/stats → 验证余额增加
  ↓
用户 A 仪表盘 → Affiliate 标签 → 看到佣金和推荐统计
```

---

### Backlog 优先级汇总

| 优先级 | 编号 | 测试名称 | 前置条件 | 预计用例数 |
|--------|------|----------|----------|-----------|
| P2 | 19 | 支付宝支付流程 | 支付宝沙盒 App ID/密钥 + 沙盒买家账号 | 3 |
| ✅ | 20 | 博客功能 | blog_post 表已创建 + 管理员账号 | 11 |

---

## 测试结果追踪

每次运行后在此记录结果：

| 日期 | 应用 | 通过 | 失败 | 跳过 | 备注 |
|------|------|------|------|------|------|
| 2026-02-25 | Next.js | 35 | 0 | 0 | 全部通过（含 Stripe 支付） |
| 2026-03-04 | Next.js | 3 | 0 | 0 | AI Chat 真实交互（ai-chat.spec.ts） |
| 2026-03-06 | Next.js | 3 | 0 | 0 | AI Image Generation 真实生成（ai-image-generate.spec.ts） |
| 2026-03-06 | Nuxt.js | 3 | 0 | 0 | AI Image Generation 真实生成（ai-image-generate.spec.ts） |
| 2026-03-06 | Next.js | 5 | 0 | 0 | Creem 支付流程（creem-payment.spec.ts） |
| 2026-03-06 | Nuxt.js | 5 | 0 | 0 | Creem 支付流程（creem-payment.spec.ts） |
| 2026-03-06 | Next.js | 7 | 0 | 0 | PayPal 支付流程（paypal-payment.spec.ts） |
| 2026-03-06 | Nuxt.js | 7 | 0 | 0 | PayPal 支付流程（paypal-payment.spec.ts） |
| 2026-03-08 | Nuxt.js | 88 | 0 | 0 | **全量回归** — 全部通过（5m19s） |
| 2026-03-08 | Next.js | 88 | 0 | 0 | **全量回归** — 全部通过（6m00s） |
| 2026-03-09 | Nuxt.js | 11 | 0 | 0 | 博客功能（blog.spec.ts）— 全部通过（16.6s） |
| 2026-03-09 | Next.js | 11 | 0 | 0 | 博客功能（blog.spec.ts）— 全部通过（43.4s） |
| 2026-03-09 | Nuxt.js | 11 | 0 | 0 | 博客增强后回归（blog.spec.ts）— 全部通过（15.9s） |
| 2026-03-09 | Next.js | 11 | 0 | 0 | 博客增强后回归（blog.spec.ts）— 全部通过（55.5s） |
| 2026-04-27 | Next.js | 105 | 0 | 0 | **SQLite/D1 分支全量回归 (PG)** — 全部通过（7.4m） |
| 2026-04-27 | Nuxt.js | 96 | 2 | 0 | **SQLite/D1 分支全量回归 (PG)** — 2 个超时 flaky（admin-panel 导航 + blog 创建）（7.4m） |
| 2026-04-27 | TanStack | 105 | 0 | 0 | **SQLite/D1 分支全量回归 (PG)** — 全部通过（6.5m） |
| 2026-04-28 | Next.js | 103 | 1 | 0 | **SQLite/D1 分支全量回归 (SQLite)** — 1 个 PayPal 沙盒超时（9.4m） |
| 2026-04-28 | Nuxt.js | 92 | 2 | 2 | **SQLite/D1 分支全量回归 (SQLite)** — 1 个 admin-filters flaky + 1 个 PayPal 沙盒超时（8.4m） |
| 2026-04-28 | TanStack | 103 | 1 | 0 | **SQLite/D1 分支全量回归 (SQLite)** — 1 个 PayPal 沙盒超时（8.3m） |
| 2026-05-26 | Next.js | 20 | 0 | 0 | **返利管理增强 (PG)** — affiliate + admin-affiliate 全部通过（1.5m） |
| 2026-05-26 | TanStack | 20 | 0 | 0 | **返利管理增强 (PG)** — affiliate + admin-affiliate 全部通过（49s） |
| 2026-05-26 | Nuxt.js | 20 | 0 | 0 | **返利管理增强 (PG)** — affiliate + admin-affiliate 全部通过（40s） |
| 2026-05-26 | Next.js | 20 | 0 | 0 | **返利管理增强 (SQLite)** — affiliate + admin-affiliate 全部通过（1.5m） |
| 2026-05-26 | TanStack | 20 | 0 | 0 | **返利管理增强 (SQLite)** — affiliate + admin-affiliate 全部通过（31s） |
| 2026-05-26 | Nuxt.js | 20 | 0 | 0 | **返利管理增强 (SQLite)** — affiliate + admin-affiliate 全部通过（30s） |
| 2026-05-26 | Next.js | 4 | 0 | 0 | **推荐佣金支付全流程 (PG)** — affiliate-commission 全部通过（52s） |
| 2026-05-26 | TanStack | 4 | 0 | 0 | **推荐佣金支付全流程 (PG)** — affiliate-commission 全部通过（59s） |
| 2026-05-26 | Nuxt.js | 4 | 0 | 0 | **推荐佣金支付全流程 (PG)** — affiliate-commission 全部通过（33s） |

_每次测试运行后更新此表。_

## PDF 选区缩放回归

适用范围：现有 Next.js 阅读器（Nuxt/TanStack 尚无此阅读器）。

- 上传 PDF，选中一行及跨行文字，确认选区贴合文字且不延伸到页面边缘。
- 在 60%、100%、200% 缩放下重复选择，确认文字与选区同比缩放。
- 缩放时滚动容器、背景及工具栏边缘保持稳定，放大页面可以滚动到两侧。
- 放大后选中文本创建卡片，再缩小，确认标记仍在原文位置。

### PDF 放大清晰度回归

- 100%/200% 缩放、DPR 1/2 下，画布像素宽高应覆盖显示尺寸乘以 DPR，CSS 页面尺寸及选区坐标不变。
- 连续调整缩放时取消过时绘制，最终画布使用最新分辨率。

2026-10-25：Chromium 2/2 通过。选区测试使用真实 PDF.js TextLayer 与生产 CSS；分辨率测试执行组件绘制 effect，使用页面绘制替身核对像素尺寸、显示尺寸和渲染矩阵。Next.js typecheck 与 build 通过。完整 PDF 上传、视觉清晰度和卡片交互尚未实测。

### 阅读区快速二指缩放

- 连续快速发送 Ctrl+wheel，默认页面缩放应被同步取消，PDF 缩放限制在 60%–200%。
- 双指触屏捏合及 Safari gesture 事件应取消默认行为；单指滑动、普通滚轮及阅读区外浏览器缩放保持可用。
- 卸载组件后移除监听器；缩放达到上下限仍应取消默认页面缩放。

2026-10-25：Chromium 3/3 通过，新增合成事件验证连续 30 次快速捏合、缩放上限、触摸取消、Safari gesture 处理、普通滚动及监听器移除。Next.js typecheck 通过。真实触控板和 Safari 原生手势尚未实测。

## 阅读记录自动保存与恢复

范围：已有 Next.js 阅读器；Nuxt/TanStack 尚无阅读器，复用共享领域和数据结构，不新增另一套阅读产品。

- 同内容文件改名后再次打开，恢复全部问题、回答草稿、提交/参考答案/收藏/折叠状态、页码和缩放。
- 同名不同内容的文件保持独立；同一问题文字的不同卡片保留独立 ID。
- 问题生成立即保存，回答编辑防抖自动保存，失败显示状态并保留本地草稿，可重试。
- 快速切换文件及迟到的生成/保存响应不串写；刷新前未同步草稿可恢复。
- 两个浏览器访客和两个登录用户相互隔离，猜测文档 ID 不能读写他人记录。
- 多标签页版本冲突不静默覆盖；明确选择加载服务端版本后继续。
- 旧数据保留：旧卡片仅通过本地显式导入迁移，不按文件名猜测文件内容；有归属记录只能导入原账号。
- 服务端失败不回退到另一份 JSON 存储，不显示虚假“已保存”。


### 阅读记录验证结果（2026-10-26）

| 范围 | 结果 | 说明 |
| --- | --- | --- |
| Next 阅读器 Chromium E2E | 6/6 通过 | 真实 PDF 上传、改名恢复、失败草稿、版本冲突、迟到响应、错误文件打开、访客/账号隔离 |
| PDF 选区/清晰度/手势回归 | 3/3 通过 | 现有测试保持通过 |
| 阅读领域及保存队列单元测试 | 16/16 通过 | 含原解析/评估测试 |
| 旧数据显式导入 | 通过 | 隔离库中重复导入不重复创建、源 JSON 不变 |
| Next/Nuxt/TanStack typecheck + build | 通过 | 仅已有 Next 阅读器新增 UI/API，共享表结构与翻译被三端编译验证 |
| TanStack CF 预览 | HTTP 200 | 独立端口 `/en` SSR 无错误 |
| Nuxt/TanStack 阅读 E2E | 不适用 | 两端没有阅读器，未扩大范围创建新产品 |

浏览器测试使用端口 7002 的隔离 SQLite 数据库；提问响应固定，不访问付费 AI。`agent-browser` 不可用，Verify 阶段用 Playwright 实际走查并检查截图。当前 PostgreSQL 认证错误 `28000`，按用户选择保留原配置，修正连接后需准备新增表；未修改现有 PostgreSQL 或旧 JSON 数据。

## 刷新恢复当前文件与关闭文件

- 上传 PDF 后直接刷新，无需再次选文件，恢复文件、问答、页码与缩放。
- 点击“关闭文件”前先保存待同步编辑，回到空阅读区；刷新保持关闭，重新手动打开文件仍恢复历史问答。
- 保存失败/冲突时关闭操作保留文件和草稿，提供错误提示。
- 切换文件后仅恢复最新文件；迟到的缓存/提问响应不重新打开已关闭文件。
- 浏览器禁用或清理文件缓存时给出可操作提示；不同账号不得通过缓存自动显示其他账号文件。
- 当前文件指针按标签页隔离，不扩大成文件书架或服务端文件存储。


### 刷新恢复与关闭验证结果（2026-10-27）

| 范围 | 结果 |
| --- | --- |
| 新增刷新/关闭浏览器场景 | 5/5 通过 |
| 完整阅读持久化及 PDF 回归 | 14/14 通过（Chromium，真实 IndexedDB） |
| 阅读领域及保存队列单元测试 | 17/17 通过，包含关闭前等待全部排队保存 |
| 三端类型检查、构建 | 通过；阅读器仍仅接入现有 Next 应用 |
| TanStack Cloudflare 预览 | `/en` HTTP 200 |

使用隔离 SQLite 数据库，未改动现有 PostgreSQL 配置。Verify 阶段通过 Playwright 实际走查并检查关闭入口截图（agent-browser 不可用）；浏览器不支持或禁用缓存时仍可手动选文件阅读。

## 多文件阅读标签页

- 支持一次选择多个文件和继续追加文件；标签页可切换，每份文件的问答、回答草稿、页码、缩放、选区与生成状态独立。
- 重复打开同内容文件切换到已有标签，不重复创建会话；同名不同内容保持两个独立标签。
- 关闭当前或后台文件只影响该文件；自动选中相邻标签，关闭最后一个文件回到上传页。
- 刷新恢复所有已打开文件、顺序及活动标签；兼容上一版单文件缓存入口。
- 某份文件恢复失败不阻止其余文件恢复，可重试；身份变化后不得显示无归属缓存。
- 问题生成返回原文件，即使期间切换标签；关闭后迟到响应不得恢复已关闭文件。
- 关闭某份文件保存失败时保留该文件；其他文件仍可操作，退出页面时检查所有未同步会话。
- 标签支持键盘切换，长文件名和窄屏可横向滚动；仅渲染活动 PDF，避免所有文件同时消耗画布内存。


### 多文件标签验证结果（2026-10-27）

| 范围 | 结果 |
| --- | --- |
| 新增多文件浏览器场景 | 6/6 通过 |
| 完整阅读持久化、文件缓存与 PDF 回归 | 20/20 通过（Chromium） |
| 阅读领域、保存队列与多文件控制器单元测试 | 22/22 通过 |
| Next/Nuxt/TanStack 类型检查及构建 | 通过 |
| TanStack CF SSR 预览 | `/en` HTTP 200 |

新增场景覆盖批量打开和切换、独立答案/页码/缩放/选区、独立关闭、刷新全部恢复、同内容去重/同名独立、部分失败重试及旧单文件缓存升级、后台生成、键盘导航和窄屏横向滚动。只有活动文件渲染 PDF。Verify 阶段使用 Playwright 实际走查及截图（agent-browser 不可用）；端到端测试仍使用隔离 SQLite 数据库与固定提问响应，未改动现有数据库配置。阅读 UI 仍仅存在于 Next，其余两端验证共享代码的编译及 CF 兼容性。

## 阅读滚动与界面精简

- 自然滚动跨越页码边界时更新阅读进度，但不得自动吸附到页首或改写滚动位置；向上/向下跨多页均验证。
- 文件恢复和标签切换仍恢复页码；点击参考答案“原文第 N 页”仍可主动跳页，包括重复跳转当前页。
- 移除右侧文件名、关闭文件及常态保存/访客/恢复文案；保留失败/冲突/缓存异常及重试入口。
- 回声阅读品牌栏不再显示文件打开入口；首次从空阅读区选择文件，后续从标签栏追加，关闭仅使用文件标签的 ×。
- 提交、查看、收藏按钮使用相同尺寸、边框、背景、间距及图标尺寸；保留各自的可用/禁用行为。

### 阅读滚动与界面精简验证结果（2026-10-27）

| 范围 | 结果 |
| --- | --- |
| 阅读持久化、多文件、PDF 与新增界面回归 | 22/22 通过（Chromium） |
| 跨页及同页重复原文定位补查 | 1/1 通过 |
| 阅读领域与保存队列单元测试 | 22/22 通过 |
| Next/Nuxt/TanStack 类型检查及构建 | 通过 |

Verify 阶段使用 Playwright 实际走查并检查截图（agent-browser 不可用），确认跨页后滚动位置不变、按钮一致及冗余文案移除。阅读 UI 仅存在于 Next，Nuxt/TanStack 无对应页面，阅读 E2E 不适用；两端均完成类型检查与构建。端到端验证使用隔离 SQLite 数据库，未修改 PostgreSQL 配置。

## 大文件缩放性能

- 长 PDF 只为可见页和邻近页面生成画布及文本层，远处页面保留原始尺寸占位；初始画布内存和缩放重绘数量不随总页数线性增长。
- 连续缩放立即更新页面比例，停止操作后合并高清重绘；保留旧画面直至新画面准备完成，不闪空白、不叠加过期绘制。
- 滚动或原文跳转到远处页面能加载清晰画面与可选择文本，离开页面后释放远处画布内存。
- 保持不同 DPR 下的清晰度、选区对齐、阅读进度、缩放恢复和浏览器缩放拦截；关闭/切换文件时取消旧任务。

### 大文件缩放性能验证结果（2026-10-27）

| 范围 | 结果 |
| --- | --- |
| 完整阅读、缩放、选区、多文件及大文档浏览器回归 | 24/24 通过（Chromium） |
| 阅读领域与保存队列单元测试 | 22/22 通过 |
| Next/Nuxt/TanStack 类型检查及构建 | 通过 |
| 150 页文档实际走查 | 初始 2 页位图；第 80 页附近 3 页位图；远页可选择文字 |

使用 Playwright 走查并检查第 80 页截图（agent-browser 不可用）。新增回归验证按视口分配位图、快速缩放后清晰度、离屏释放、远页及返回后文本选择、并发最多两项、缩放合并、旧图保留和任务取消。刷新后重新选文件测试等待文件输入可用，避免与自动恢复竞争。阅读界面仅存在于 Next，Nuxt/TanStack 阅读 E2E 不适用，两端类型检查及构建通过；未改动共享服务端代码。测试使用隔离 SQLite，现有 PostgreSQL 配置不变。

## 缩放鼠标锚点

- 在文档中间及远页缩放时，鼠标下的页面局部坐标保持在同一屏幕位置，放大与缩小都不漂移；连续事件不能使用过期几何。
- 鼠标/触控板使用事件坐标，双指触屏使用两指中点，Safari 手势使用指针位置；工具栏使用阅读视口中心。
- 跨页面大小、页间距及水平滚动后仍保持锚点；达到滚动边界时正常限制到合法范围。
- 保持按需渲染、清晰度、选区、自然滚动及文件恢复行为。

### 缩放锚点验证结果（2026-10-27）

| 范围 | 结果 |
| --- | --- |
| 完整阅读、大文档、缩放及锚点回归 | 26/26 通过（Chromium） |
| 不同页面尺寸、间距和内边距锚点补查 | 1/1 通过 |
| 阅读领域与保存队列单元测试 | 22/22 通过 |
| Next/Nuxt/TanStack 类型检查及构建 | 通过 |
| 150 页文档第 80 页走查 | 连续放大/缩小内容漂移低于 1 像素 |

Verify 使用 Playwright 走查（agent-browser 不可用）。覆盖事件传入的鼠标坐标、触屏中点、Safari 指针位置、工具栏视口中心、连续原生事件、水平滚动和不同页面尺寸。保留自然滚动、原文跳转、按需绘制、高清输出及选区回归。阅读 UI 仅存在于 Next，Nuxt/TanStack 阅读 E2E 不适用，两端完成类型检查和构建。隔离 SQLite 测试结束后恢复常规 Next 构建，未修改 PostgreSQL 配置。

## EPUB、Markdown、TXT 阅读

- 接受 `.pdf`、`.epub`、`.md`、`.markdown`、`.txt`，支持混合多文件；不支持、空文本、损坏或过大的文件显示原因，不影响已打开文档。
- EPUB 按 OPF spine 顺序显示章节正文，排除导航/脚本/样式，保留短段落、中文和实体；提供目录与章节定位。
- Markdown 展示标题、列表、引用、代码及正文；TXT 保留换行和空行。导入的 HTML/脚本不执行，不加载外部图片。
- 非 PDF 文件可拖选或键盘选择正文生成问题；卡片记录段落位置，点击引用回到原文，收藏标记可重新打开折叠卡片。
- 回答、卡片状态、当前段落在刷新/关闭重开后恢复；同内容改名复用记录，混合格式切换各自独立。
- 中英文文案完整；PDF 阅读、选择、缩放及保存不回归。
- Verify：先实际浏览走查，再根据 DOM 编写 E2E；AI 使用固定响应，数据库使用隔离 SQLite。
- 用户确认仅扩展现有 Next 阅读器；Nuxt/TanStack 无阅读器，不新增。三端仍执行类型检查和构建，共享解析和配置实现于 libs/config。


### EPUB、Markdown、TXT 验证结果（2026-10-27）

| 范围 | 结果 |
| --- | --- |
| 阅读领域、格式解析和保存队列单元测试 | 31/31 通过 |
| 新格式导入/提问/回答/引用/恢复 E2E | 8/8 通过（Chromium） |
| PDF、多文件及全部阅读 E2E | 合计 35/35 通过（Chromium） |
| Next/Nuxt/TanStack 类型检查 | 全部通过 |
| Next/Nuxt/TanStack 生产构建 | 全部通过 |
| TanStack Cloudflare 构建后预览 `/en` | HTTP 200，无 SSR 错误 |

用户明确选择仅扩展现有 Next 阅读器，Nuxt/TanStack 阅读 E2E 不适用。agent-browser 未安装，Verify 阶段使用 Playwright 实际走查并检查 EPUB、Markdown 截图，然后基于真实 DOM 编写 `reading-formats.spec.ts`。新增用例覆盖三种格式的选择、问答、提交、引用、标记、字号、进度、刷新、关闭重开，EPUB spine/目录、Markdown 结构与别名、安全渲染、混合 PDF 标签、失败导入保留当前文件、英文和 UTF-16 文本。修正书末留白以使末章及末段定位准确。

测试使用 `/private/tmp/reading-formats-e2e.sqlite` 与固定 AI 响应，不调用付费模型，不更改原数据库配置。构建仍有现有的 Next middleware/配置弃用及 urllib external 提示、Nuxt 依赖/sourcemap 提示、TanStack 大 chunk 提示，均未阻断构建。Cloudflare 复用 `pnpm build` 的 CF 产物，以 `pnpm exec wrangler dev --port 7003` 验证，避免占用现有 7001 服务。

命令：

```bash
pnpm exec vitest run tests/reading-parser.test.ts tests/reading-text-parser.test.ts tests/reading-documents.test.ts tests/reading-workspace.test.ts tests/reading-autosave.test.ts tests/reading-evaluation.test.ts
E2E_SKIP_CLEANUP=true E2E_BASE_URL=http://localhost:7002 pnpm exec playwright test --config=tests/e2e/playwright.config.ts reading-formats.spec.ts reading-persistence.spec.ts pdf-selection.spec.ts
```

## 中文旧编码与文档图片

- TXT/Markdown 优先 UTF-8，支持 BOM UTF-16 和严格 GB18030（兼容 GBK/GB2312）；用户的《1626-细说汉字.txt》原文件不改写，直接打开显示正确中文。
- EPUB 显示书内相对路径图片、封面 SVG 中引用的图片和图文段落；脚本/外部资源仍不执行或自动加载，图片不改变旧问答的文本段落编号。
- Markdown 支持 HTTPS/HTTP、内嵌 data 图片与引用式图片；本地相对图片通过“打开文件夹”导入，刷新仍恢复，图片不上传服务端。
- 图片失败有提示，不影响正文及问答；异步加载、刷新、字号变化后保持阅读原文位置。禁用脚本 URL 和文件系统 URL。
- 用户既定范围：仅现有 Next 阅读器；共享代码及中英文文案同步，三端类型/构建与 CF 预览仍验证。


### 中文旧编码与文档图片验证结果（2026-10-27）

| 范围 | 结果 |
| --- | --- |
| 解析、资源路径、缓存、问答保存单元测试 | 37/37 通过 |
| 新增 GB18030、EPUB/Markdown 图片、延迟加载/失败、文件夹 E2E | 7/7 通过 |
| 完整 PDF、EPUB、Markdown、TXT 阅读回归 | 42/42 通过（Chromium） |
| 图片失败定位专项重复验证 | 3/3 通过 |
| Next/Nuxt/TanStack 类型检查与生产构建 | 全部通过 |
| TanStack Cloudflare 构建后 `/en` 预览 | HTTP 200，无 SSR 错误 |
| 用户提供的《细说汉字》原 TXT 实际走查 | GB18030 正确解码，正文正常，无替换字符，原文件未改写 |

Verify 阶段使用 Playwright（agent-browser 未安装）实际走查用户 TXT、EPUB 内嵌/SVG 包装图片、Markdown 网络/data 图片和本地文件夹，检查图文截图，并验证本地资源刷新恢复；随后基于真实 DOM 编写 `reading-images.spec.ts`。EPUB 图片不占用原有文字段落编号，覆盖问答回跳、Blob URL 释放与重新挂载。Markdown 本地图片补导入保留已有问答，刷新重建图片，图片字节不上传解析 API。原始 HTML 与脚本 URL 不执行。

修正图片从浏览器失败图标切换为错误占位时的分阶段尺寸变化：同步捕获滚动几何，ResizeObserver 补偿段落偏移，并忽略补偿自身排队产生的滚动事件，防止后续尺寸变化覆盖正确锚点。延迟图片成功与失败均回归定位及刷新。

用户既定范围仅现有 Next 阅读器，Nuxt/TanStack 无阅读 UI，不新增阅读器。测试使用 `/private/tmp/reading-images-e2e.sqlite`，AI 固定响应、网络图片本地拦截，不调用付费 AI；保留原 `.env` 和数据库配置。构建仍有既有依赖 external、弃用、sourcemap 和大 chunk 提示，未阻断验证。CF 在 7003 端口验证，不占用用户 7001 服务。

```bash
pnpm exec vitest run tests/reading-parser.test.ts tests/reading-text-parser.test.ts tests/reading-images.test.ts tests/reading-workspace.test.ts tests/reading-documents.test.ts tests/reading-autosave.test.ts tests/reading-evaluation.test.ts
E2E_SKIP_CLEANUP=true E2E_BASE_URL=http://localhost:7002 pnpm exec playwright test --config=tests/e2e/playwright.config.ts reading-images.spec.ts reading-formats.spec.ts reading-persistence.spec.ts pdf-selection.spec.ts
```

## 非 PDF 阅读区手势缩放

- EPUB、TXT、Markdown 阅读区内的 Ctrl+wheel / 触控板 pinch、Safari gesture、触屏双指手势只改变阅读正文的比例，禁止触发浏览器整页缩放。
- 连续原生事件必须读取最新比例，到达 60% / 200% 边界仍取消默认浏览器缩放；侧栏、品牌栏、工具栏及滚动容器尺寸保持不变。
- 普通滚轮与单指滚动不拦截，阅读区外手势不受影响；切换/关闭文件时清理监听器。刷新仍恢复各文件比例及阅读位置。
- PDF 与非 PDF 复用同一手势控制器，保留既有 PDF 选区、缩放清晰度、锚点与页面缩放拦截回归。
- 既定范围仅现有 Next 阅读器；三端执行类型检查、构建，阅读 E2E 仅 Next。


### 非 PDF 阅读区手势缩放验证结果（2026-10-27）

| 范围 | 结果 |
| --- | --- |
| EPUB、Markdown、TXT 新增手势用例 | 3/3 通过 |
| 全部阅读、图片、PDF 缩放和保存 E2E | 45/45 通过（Chromium） |
| 阅读解析/缓存/保存单元测试 | 37/37 通过 |
| Next/Nuxt/TanStack 类型检查与构建 | 全部通过 |

根因是 TextViewer 未注册原生缩放监听。抽出 `reader-gestures.ts`，PDF 保留兼容导出，文本阅读器接入同一非 passive 手势控制器；比例及回调用 ref 持有最新值，连续原生事件不依赖 React 提交时机。阅读正文设置 touch-action: pan-x pan-y，保留单指拖动，禁止原生双指整页缩放。

Verify 使用 Playwright 实际 Ctrl+wheel 走查三种文件，正文从 18px 增至约 21.99px，visualViewport.scale 与 devicePixelRatio 保持 1，页头宽度不变；随后基于真实 DOM 编写 `reading-gestures.spec.ts`。新增测试覆盖真实滚轮、连续手势、上下限、触屏事件、Safari gesture 事件、阅读区外事件、普通滚轮、固定容器几何、比例刷新恢复和卸载后监听器清理。Safari/触屏分支通过 Chromium 内合成事件验证，未声称真实 Safari 或移动设备走查。

用户既定范围仅 Next 阅读器，Nuxt/TanStack 无阅读界面，未新增。无共享服务端库变更；三端编译验证通过。测试使用隔离 SQLite 与固定 AI/图片响应，无付费 AI 调用；未更改数据库配置，结束后恢复原环境的 Next 构建。既有构建 external、弃用、sourcemap、大 chunk 提示仍存在，未阻断验证。

```bash
E2E_SKIP_CLEANUP=true E2E_BASE_URL=http://localhost:7002 pnpm exec playwright test --config=tests/e2e/playwright.config.ts reading-gestures.spec.ts reading-images.spec.ts reading-formats.spec.ts reading-persistence.spec.ts pdf-selection.spec.ts
```

## 统一导入模型（第 1 步，Next 阅读器）

验收场景（实现前定义）：
- PDF、EPUB、Markdown、TXT 继续使用原文件身份、段落编号与阅读位置；旧问答无需迁移即可恢复。
- 首次打开保存不可变的正文快照、来源文件信息、模型/解析器版本与资源清单；再次打开/刷新使用同一快照，不随解析器改变。
- EPUB 表格保留单元格、表头和合并信息，同时保留原来的行段落定位；图片和缩放保持可用。
- 新问答引用快照和稳定定位；旧问答保留 page/top；另一用户不能读取快照或写入跨文档引用。
- 自动保存只更新问答/阅读状态，不覆盖导入快照；原始图片二进制继续由原文件与浏览器缓存提供。
- 本阶段不开放 DOCX/DOC/MOBI/网址入口。Nuxt/TanStack 保持模板范围，验证构建兼容。

结果（2026-10-29）：通过。

| 验证 | 结果 |
|---|---|
| 阅读单元测试 `pnpm exec vitest run tests/reading-*.test.ts` | 41/41 |
| Next Chromium：imports / formats / images / gestures / persistence / pdf-selection | 47/47 |
| Next / Nuxt / TanStack typecheck | 全部通过 |
| Next / Nuxt / TanStack build | 全部通过 |
| TanStack CF build + Wrangler 7003 `/en` | 通过，HTTP 200，无 SSR 错误 |
| SQLite 幂等建表，重复执行 setup | 通过 |
| 当前配置 PostgreSQL 增量 setup | 已应用，原数据保留 |
| Playwright 浏览器巡视 | 表格合并、选文、引用及答案刷新恢复通过，无 pageerror |

测试使用 `/private/tmp/reading-imports-e2e.sqlite` 和独立 7002 端口；AI 返回仅在浏览器测试中替身，不消耗模型额度。结束后恢复原配置的 Next 构建，关闭自建服务器。Nuxt/TanStack 按已授权范围未新增阅读器，所以不运行不存在的阅读器 E2E。原有构建警告（Next middleware/urllib、Nuxt sourcemap、TanStack 大包提示）仍存在，未出现新阻断错误。实现说明见 `docs/implementation/reading-import-model.md`。

## DOCX 阅读（第 2 步，Next 阅读器）

验收场景（实现前定义）：
- .docx / .DOCX 可从普通文件入口、多文件入口打开；PDF、EPUB、Markdown、TXT 保持兼容，.doc/.mobi 仍不开放。
- 按正文顺序显示标题、中文、段落、换行和列表；读取内嵌图片，表格包含表头、单元格及横纵合并，单元格中的图片也能显示。
- 正文和表格选文均能生成问题、填写/提交答案、查看参考答案、收藏、关闭/重新打开、返回原文。
- 阅读区缩放不影响侧栏或整页；阅读位置、缩放、问答和图片在刷新/重命名打开后恢复，引用绑定同一快照。
- 损坏、空白、超过解压限制的 DOCX 明确提示，失败不覆盖正在阅读的文档；不请求文档中的外链图片，不执行嵌入内容。
- 快照资源清单记录图片但不存二进制，DOCX 图片仍从原文件/IndexedDB 恢复；用户隔离和自动保存继续复用现有流程。

结果（2026-10-29）：通过。

| 验证 | 结果 |
|---|---|
| 阅读单元测试 `pnpm exec vitest run tests/reading-*.test.ts` | 49/49 |
| Chromium DOCX / imports / formats / images / gestures / persistence / pdf-selection | 52/52 |
| Next / Nuxt / TanStack typecheck + build | 全部通过 |
| TanStack CF build + 本地 7003 `/en` | 通过，HTTP 200，无 SSR 错误 |
| Playwright 实际浏览器巡视 | DOCX 图片、合并表格、表格选文、提交答案和刷新恢复通过，无 pageerror |
| 独立 python-docx 交叉验证 | 夹具可读，独立生成的 DOCX 标题、继承列表编号、图片、横纵合并表格及单元格图片均可解析 |

使用独立 `/private/tmp/reading-docx-e2e.sqlite` 与 7002 端口。浏览器测试以替身提供 AI 返回，不调用付费模型；实际 AI/权限/计费沿用现有问答接口。没有新增数据库迁移、依赖或环境变量。Nuxt/TanStack 按已授权范围仍为模板站，不运行不存在的阅读器 E2E。构建保留原有 Next middleware/urllib、Nuxt sourcemap/外部未使用导入、TanStack chunk size 提示，无新增阻断错误。测试结束关闭自建服务器，恢复原环境 Next 构建。详见 `docs/implementation/reading-import-model.md` DOCX 章节。

## 网页阅读（第 3 步，Next 阅读器）

验收场景（实现前定义）：
- 中文/英文界面可输入 HTTP(S) 网址打开文章，提取标题、正文、列表、表格，排除导航、广告、脚本和表单；错误不覆盖正在阅读的文件。
- 相对/懒加载/重定向图片按最终网址解析，限量下载并持久保存为快照资源；图片失败有占位，不由浏览器直连来源站点。
- 网页正文/表格可选文生成问题、作答、查看参考答案和返回原文；位置和缩放随快照恢复。
- 重新抓取内容不变复用原记录；发生变化打开新版本，旧快照与旧问答保留且可切回。刷新/重开使用已保存的快照，不自动请求来源网站。
- 网址、最终网址、抓取时间和版本信息可见；访问及图片接口均校验所有者。
- 拒绝本机/内网/云元数据地址、带认证的 URL、非 HTTP(S)、不安全的重定向与 DNS 结果；抓取和图片均有时间、大小、数量限制，不携带用户 Cookie 或执行网页脚本。
- 已有 PDF/EPUB/Markdown/TXT/DOCX 阅读回归保持通过。Nuxt/TanStack 继续保持已约定的模板站范围，验证共享库兼容。

结果（2026-10-29）：通过。

| 验证 | 结果 |
|---|---|
| 阅读单元测试 `pnpm exec vitest run tests/reading-*.test.ts` | 57/57 |
| Next Chromium 完整阅读回归（web/docx/imports/formats/images/gestures/persistence/pdf-selection） | 56/56 |
| 最终网页专项（新增压缩/解压上限、循环重定向、最终图片处理） | 4/4 复验通过 |
| Next / Nuxt / TanStack typecheck + build | 全部通过 |
| TanStack CF build + 本地 7003 `/en` | 通过，HTTP 200，无 SSR 错误 |
| 真实公网 HTTPS/DNS 固定抓取 | example.com 成功返回 HTML |
| 浏览器巡视 | 正文、表格、图片、选文提问、新版本、刷新恢复通过，无 pageerror |
| SQLite 幂等升级 + 保留已存在记录 | 重复执行 setup 通过，sentinel 记录保留 |
| 当前 PostgreSQL 增量升级 | 0005 已应用，原有文档和问答保留 |

使用 `/private/tmp/reading-web-e2e.sqlite`、7002 Next、7003 CF、7004 来源夹具。生产抓取边界没有测试白名单；仅测试 Node 进程通过显式 preload 路由虚构公网域名，不放宽产品 URL/DNS/IP 校验。浏览器测试 AI 返回使用替身，不消耗模型额度；权限和计费继续复用原问答流程。测试结束关闭自建服务器，使用原有配置恢复 Next 构建。Nuxt/TanStack 按约定仍为模板站，不运行不存在的阅读器 E2E。保留原有 Next middleware/urllib、Nuxt sourcemap/外部导入、TanStack chunk size 非阻断提示。实现、运行边界和复现方式见 `docs/implementation/reading-web.md`。

### 网页入口弹窗调整

验收：不再显示常驻网址输入行；空态和已打开文档时，文件按钮旁均有“打开网页”。点击后模态输入框自动聚焦网址，确认或回车打开网页 tab；取消/Esc 不发起抓取且保留现有 tab。无效网址由输入校验阻止提交。原网页版本及文件阅读流程不变。

结果（2026-10-29）：通过。真实浏览器截图检查弹窗布局与焦点通过；57 项完整 Chromium 回归通过（含确认、回车、取消、Esc、URL 校验、已有文件旁打开网页 tab）。三端 typecheck/build 通过，保留原有非阻断构建警告。仅调整 Next 入口交互和 CSS，未修改抓取/快照/问答逻辑；测试结束关闭自建服务器，恢复原配置 Next 构建。

### 标签宽度、网页图片/公式、文本鼠标锚点缩放修复

验收（实现前定义）：标签最大宽度从 260/180px 减为 130/90px；网页可读取占位 src 搭配懒加载、srcset/picture、内嵌图片和常用数学公式，失败资源保留占位且不绕过网络限制；Markdown 及网页公式安全渲染；EPUB/Markdown/TXT/DOCX/网页 Ctrl+滚轮缩放在鼠标下保持文字/图片位置，连续缩放、水平滚动与触屏中点同理，工具栏缩放以阅读区中心为锚点；图片异步加载、原有问答和恢复不回归。

结果（2026-10-29）：Next 阅读器通过。61 项单元测试、63 项完整 Chromium 阅读回归通过，包含五种格式锚点位置误差 <2px、Markdown/网页公式、标签宽度、图片异步加载与问答恢复。三端 typecheck/build 通过，TanStack Cloudflare 本地预览首页 HTTP 200。沿用已授权范围，仅 Next 提供阅读器，Nuxt/TanStack 未增加阅读 UI，故没有声称三端阅读 E2E 通过。agent-browser 不可用，使用真实 Playwright 浏览器截图走查。用户章节本地副本有 18 张图（约 2.24MiB）；原 16 张限制会截断后两张，现为 32 张，并验证超时重试、占位 src/srcset 及内嵌图片。该 GitHub 页面当前直接网络请求连续超时，整篇在线抓取尚未验证通过，使用受控页面与 18 张插图场景回归。旧快照需重新抓取补齐资源，保留旧问答。

### 简化文本和网页阅读界面

验收（实现前定义）：EPUB/TXT/Markdown/网页不显示标题、目录、字号工具栏，正文直接从阅读区开始；DOCX 保持现有工具栏。网页无常驻来源/查看原网页行，重新抓取与历史版本可从文件栏折叠菜单使用。打开网页请求未完成时，提问区不显示“正在读取文件…”及加载旋转图标，保留原有问题或空态；完成/失败后状态正常恢复。验证原有缩放、问答、快照切换与恢复。

结果（2026-10-29）：通过。Playwright 真实浏览器截图确认目录/字号行和网页来源常驻行移除，折叠菜单不会挤占阅读区。65 项阅读 E2E 覆盖通过：首次完整运行 64 项通过，1 项仍断言英文字号按钮可见；同步为无工具栏断言后，相关 8 项文本格式用例全部通过。新增空态/已有 TXT 两种延迟网页请求检查，提问区无读取提示且保留空态；已有缩放锚点、问答、快照版本与 DOCX 工具栏不回归。三端 typecheck/build 通过，TanStack CF 本地预览 HTTP 200，保留既有非阻断构建警告。沿用 Next 阅读器范围，Nuxt/TanStack 无阅读 UI，不声称三端阅读 E2E。新增菜单标签使用 EN/ZH 翻译；未修改抓取、API、数据库和计费逻辑。

### DOCX 阅读区统一简洁布局

验收（实现前定义）：DOCX 不显示标题/目录/字号工具栏，与其他文本格式及 PDF 一样直接显示正文；图片、表格、鼠标锚点缩放、问答引用和刷新恢复保持正常。

结果（2026-10-29）：Next 阅读器通过。浏览器截图确认 DOCX 无目录/字号工具栏，正文、图片和表格正常；12 项相关 Chromium E2E 全部通过，覆盖 DOCX 正文/表格完整问答与刷新恢复，以及 EPUB/Markdown/TXT/DOCX 缩放和鼠标锚点。三端 typecheck/build 通过，既有非阻断构建警告保留。仍沿用 Next 阅读器范围，Nuxt/TanStack 无阅读 UI；未修改共享逻辑、API、数据库或计费。测试服务器已关闭，恢复日常配置的 Next 构建。

### 浮动缩放、折叠目录与浏览器式标签

验收（实现前定义）：所有文本格式有与 PDF 一致的浮动缩放按钮和百分比，按钮缩放仍以阅读区中心为锚点并保存。存在标题层级的 EPUB/Markdown/DOCX/网页以及有书签的 PDF 提供默认关闭的左侧目录，可展开层级、跳转、显示当前章节并关闭；无目录的 TXT/PDF 不出现无效入口。目录不改变问答引用。标签采用浏览器式顶部圆角和活动标签与正文衔接，消除底部留白，保留窄标签、横向滚动、关闭按钮、键盘切换、忙碌状态与移动端支持。

结果（2026-10-29）：Next 阅读器通过。桌面和 390px 手机截图走查通过，活动标签底部与阅读区边缘误差 ≤1px；浮动缩放不增加常驻工具栏。71 项阅读 E2E 覆盖通过：完整运行 70 项通过，旧测试假设三个标签在手机必然溢出；更新为六个长文件名后补跑通过，验证真实横向滚动而非限制新布局容量。新增 6 项导航/布局用例，覆盖四种文本浮动缩放与恢复、标题层级折叠、PDF 书签和手机导航自动收起；网页目录与按钮补入原回归。61 项单元测试、三端 typecheck/build、TanStack CF 首页 HTTP 200 均通过，保留既有非阻断构建警告。目录复用已有标题/书签，不改变快照和问答编号。沿用仅 Next 阅读器范围；Nuxt/TanStack 无阅读 UI，不声称三端阅读 E2E。更新 EN/ZH 翻译和用户/实现文档，未修改 API、数据库或计费。测试结束关闭自建服务器并恢复日常 Next 构建。

### GitHub Markdown 完整正文与网页标签刷新

验收（实现前定义）：给定 Agentic-RL GitHub blob 页面保留全部 33 个标题及短段落、代码、图片与公式，目录可导航，站点导航不会混入正文。普通网页继续使用通用提取。网页 tab 左侧有刷新图标，可重新抓取对应 tab（含后台 tab），忙碌时禁用并标识正在刷新的 tab；不出现打开文件左侧的“…”按钮。右键/Shift+F10 网页 tab 可查看历史版本等选项，旧快照和问答保留。

结果（2026-10-29）：通过。实际给定 GitHub 页面 HTML 解析由 519 块、0 标题变为 552 块、33 标题，33 个标题逐项匹配，原 519 个非标题块文字逐项一致，18 个图片引用不变。实际联网导入 HTTP 200，浏览器确认 33 个标题/33 项目录、tab 左侧一个刷新图标、无“…”按钮；当次 raw 图片下载触发整次 45 秒时限，未将联网图片下载成功作为通过结论。72 项完整阅读 Chromium E2E、62 项单元测试通过，覆盖后台 tab 刷新、忙碌/失败恢复、右键和 Shift+F10 选项、版本与旧问答保留。三端 typecheck/build 通过；Nuxt typecheck 首次与构建并行时出现生成类型的隐式 any，构建结束后单独重跑通过。TanStack CF 预览首页 HTTP 200，既有非阻断构建警告保留。仍沿用仅 Next 阅读器范围，不声称 Nuxt/TanStack 阅读 E2E。旧快照不覆盖，需标签刷新生成完整版本。测试服务器关闭，恢复日常 Next 构建。

### 网页刷新期间切换标签

验收（实现前定义）：网页重新抓取时仍可鼠标/方向键切换已打开标签，刷新图标继续旋转且禁止重复刷新。切换不取消抓取；成功后新版本留在后台，不抢回焦点；未切换时仍显示刷新结果。后台标签发起刷新也不抢焦点。内容不变、失败和图片加载期间均保留用户当前标签与文档状态，刷新结束恢复正常操作。

结果（2026-10-29）：通过。真实浏览器确认网页刷新图标持续旋转时可切换到 TXT，完成后仍停留 TXT。75 项完整 Chromium 阅读回归、66 项单元测试通过；新增 3 项 E2E 验证内容变化/未变化/失败时鼠标及 Home/方向键切换、缩放保存与刷新恢复不抢当前标签，4 项单元用例额外覆盖图片异步加载阶段切换。未切换的刷新仍激活结果，后台刷新不激活。三端 typecheck/build 和 TanStack CF 首页 HTTP 200 通过，既有非阻断构建警告保留。沿用仅 Next 阅读器范围；不声称其他两端阅读 E2E。保留其他互斥操作限制，未改变 API、数据库或计费；关闭自建测试服务器并恢复日常 Next 构建。

### 加载标签、中断刷新、公式与新浪专题

验收（实现前定义）：打开网页或本地文件立即出现加载标签；加载/失败/已停止状态显示在对应阅读区，问答区无加载信息；标签可切换、关闭，失败可重试。刷新时点击停止立即取消，保留旧正文/问答，迟到响应不能新增版本或抢焦点，可再次刷新；请求取消传递到服务端抓取和图片下载。GitHub 章节使用内嵌原 Markdown 保留 128 个公式中的转义字符、星号、下划线、分段对齐，33 个标题仍在。新浪专题读取 window.SM 的 JSON 数据，保留专题标题、栏目、新闻标题/摘要/图片，不执行 JS，不伪造未加载的全文。

结果（2026-10-29）：通过。71 项阅读单元测试；完整 Chromium 阅读回归 78/80 首次通过，两处旧断言适配立即创建临时标签行为后，相关 21 项复验全部通过，80 项用例均通过。新增 5 项覆盖网页/本地立即创建标签、错误隔离、停止与原标签重试、服务端连接取消、旧快照保留、GitHub 公式及新浪 JSON 安全提取。实际联网 GitHub 导入 556 块、33 标题、18 张图片，浏览器 128 处公式且 0 个 KaTeX 错误；新浪导入 41 块、14 张图片，浏览器 15 个标题及 12 条新闻链接。三端 typecheck/build 与 TanStack CF 首页 HTTP 200 通过。仅 Next 阅读器范围，不声称其他两端阅读 E2E。临时标签不持久化，旧快照需刷新应用修复；新浪仅提取初始专题数据。

### 网页正文链接在产品内打开

验收：点击网页正文的 HTTP/HTTPS 链接（含键盘 Enter）在产品内新增阅读标签，保留来源正文/问答；加载与失败在新标签显示，不打开浏览器窗口。已打开网址切换已有标签。原网页菜单的外部打开入口保持可用，本地文件链接行为不变。

结果（2026-10-29）：通过。浏览器截图走查确认正文链接保留，内部两个标签切换且没有新浏览器窗口。新增 E2E 覆盖键盘 Enter 新建、鼠标返回已有标签、失败在新标签隔离；与 GitHub 公式、新浪专题共 3 项通过。原 71 项阅读单元测试通过，新增文本链接区间/相对 URL/危险协议过滤用例补跑通过（合计 72 项）。三端 typecheck/build 与 TanStack Cloudflare 预览 HTTP 200 通过；保留既有非阻断构建警告。沿用仅 Next 阅读器范围，不声称 Nuxt/TanStack 阅读 E2E。未修改 API、数据库、计费和鉴权，旧快照缺失的段落链接需刷新恢复。

### 中文文章抓取兼容与访问限制提示

验收：新浪新闻正文包含 HTML 注释时正常导入；微信公众号已返回正文时保留正文标题、段落及懒加载图片，不受其初始隐藏样式影响。抓取使用常规浏览器请求头；知乎/微信返回访问限制或验证页面时，在加载标签显示明确访问受限提示，不把验证页存成文章。继续保留公开 URL/DNS/重定向限制、请求取消、体积与超时预算。

结果（2026-10-29）：部分来源修复，访问限制明确。用户给定微信实际 API 导入 HTTP 200（165 块、27 张归档图片），新浪新闻 HTTP 200（10 块、3 张归档图片）；浏览器截图确认正文可见。知乎实际返回 HTTP 403，产品 access_restricted；未声称该来源已可阅读。75 项阅读单元测试、4 项相关 Chromium E2E 通过，覆盖注释、微信初始隐藏正文/图片/危险脚本、验证页拒绝、标签内受限提示与原网页保留，并回归内部链接、GitHub 公式与新浪专题。三端 typecheck/build 与 TanStack CF 首页 HTTP 200 通过，保留既有非阻断警告。沿用仅 Next 阅读器范围，无其他两端阅读 E2E；没有数据库或计费变更。

### 网页大动图归档与播放

验收：网页单图预算支持该微信文章约 7.2 MB 的 GIF，总预算可容纳其动图及静态图片；仍保留单图、整页、数量与超时上限。GIF 原始多帧字节完整存储及返回，阅读器显示为可播放的动图；旧快照需刷新恢复此前遗漏资源。对超限资源继续保留正文及图片失败占位。

结果（2026-10-29）：通过。微信原链接实际导入由 27 张归档图片恢复到全部 30 张，包含约 7.2MB、4.3MB、3.5MB 的三张大 GIF。单图/总量预算为 8MiB/32MiB，其余抓取限制保留。76 项阅读单元测试通过，新增大 GIF 跨原单图/总量阈值的完整字节归档/读取校验；2 项相关 Chromium E2E 通过，验证 3MiB GIF 在阅读器显示，解码得到 2 个不同颜色的动画帧，并回归微信正文/访问限制。三端 typecheck/build、TanStack CF 首页 HTTP 200 通过，既有非阻断警告保留。仅 Next 阅读器 UI 范围，不声称其他两端阅读 E2E。旧快照须刷新补齐资源，旧问答保留。

### 网址省略协议

验收：输入 example.com/path?query=1 默认使用 HTTPS，保留显式 HTTP/HTTPS、路径和查询参数；确认和 Enter 均可提交。空白及无效地址留在输入框提示，已有公网/DNS 安全限制保持不变。

结果（2026-10-29）：通过。77 项阅读单元测试、3 项相关 Chromium E2E 通过，覆盖域名/路径/查询参数、首尾空白、显式 HTTP/HTTPS、无效输入、确认/Enter 提交及已有网页标签复用。三端 typecheck/build 和 TanStack CF 首页 HTTP 200 通过，既有非阻断构建警告保留。沿用仅 Next 阅读器 UI 范围，不声称其他两端阅读 E2E。共享补全仅用于用户网址，不改变资源相对路径和 SSRF 校验；无数据库、计费及权限改动。

### 收藏问题关联原文持久高亮

验收：PDF 及文本阅读器在生成问题后高亮准确的关联选文；同一选文有多个收藏问题时合并显示，取消部分收藏不移除高亮，全部取消才消失。关闭卡片不影响收藏高亮；刷新、关闭文件重新导入、缩放及 PDF 懒加载后恢复。跨段选文保留各段定位，重复文字优先使用选区位置；老问题按原文及页/段回退匹配。问答区不再重复展示选文，生成按钮保留。沿用已有 Next 阅读器范围，兼容全部已支持格式。

结果（2026-10-29）：通过。79 项阅读单元测试通过。首轮完整 Chromium 回归 90/93 通过；修正批量导入等待和已打开网址复用最新快照的兼容问题后，26 项相关回归全部通过，累计 94 个独立用例通过（含追加旧跨段用例）。新增 9 项高亮 E2E 覆盖 PDF/TXT/Markdown/EPUB/DOCX/网页的准确部分选文、收藏共享、关闭卡片、刷新、关闭重开、缩放、PDF 懒加载重建、新旧跨段与旧问题回退。截图走查确认 PDF 和重复文本第二处选文均显示浅黄色，清除原生选区后持续；问答区无选文预览。三端 typecheck/build 与 TanStack CF 首页 HTTP 200 通过，既有非阻断构建警告保留。仅 Next 阅读器 UI 范围，无 Nuxt/TanStack 阅读 E2E；无数据库迁移、权限或计费变更。旧无偏移数据中的重复文字只能尽量匹配首处；需要支持 Custom Highlight API 的现代浏览器。关闭测试服务器并恢复日常 Next 构建。

### 高亮淡黄色与 Q 问题标记

验收：PDF 与全部文本阅读器的收藏关联高亮使用更淡的黄色，问题定位标记显示 Q；点击 Q 仍能打开关联卡片，收藏按钮保留心形。高亮持久化规则不变。

结果（2026-10-29）：通过。PDF/TXT 截图确认淡黄色和 Q 标记，收藏按钮保持心形；8 项相关高亮 Chromium 回归通过，包括五种本地格式、跨段、新旧问题、刷新/重开/收藏及点击标记。三端 typecheck/build 与 TanStack CF 首页 HTTP 200 通过，保留既有非阻断构建警告。沿用仅 Next 阅读器 UI 范围，网页复用相同文本阅读器；无数据、权限或计费变更。

### 微信文章内视频

验收：提取微信原文 5 处视频（4 个独立 ID），保留位置与封面，点击后在阅读区播放并可拖动进度；获取失效签名时重新从原文章解析。不执行文章脚本或任意 iframe。视频代理先校验文档归属和视频成员关系，限制公网来源、请求分段大小、超时和并发；其他用户不可访问，关闭文件可中断请求。正文、图片、问答和高亮继续兼容。

结果（2026-10-29）：通过。真实链接导入保留 5 处视频（4 个独立 ID，包括表格），浏览器实测首个视频有画面、1080×1920、约 6.25 秒，播放时间前进且可跳至 5.25 秒；媒体响应 206。实际接口验证其他所有者/非成员 404、无效 Range 416、跨站 403。82 项阅读单元测试通过，覆盖安全 literal 解析、封面/表格提取、成员权限、签名失效重取、非视频拒绝与 2MiB 分段/尾段；27 项相关 Chromium E2E 通过（视频重试播放及关闭、微信正文、GIF、公式、链接/网址补全、现有格式/表格/高亮兼容）。三端 typecheck/build 与 TanStack CF 首页 HTTP 200 通过，既有非阻断构建警告保留。仅 Next 阅读器 UI/API 范围，不声称其他两端阅读 E2E。无数据库迁移或计费改动；视频在线代理不作离线归档，旧快照须刷新。

### 选文菜单、手动标记与向 AI 提问

验收：PDF/文本选文后鼠标附近出现“标记、提问、被提问”菜单，支持键盘和窄屏，滚动/切换文件/Esc/点击外部关闭，操作不丢失选文。标记为独立持久浅绿色，可再次选择同一范围取消，不受问题收藏影响；问题关联淡黄色规则保留。提问新建卡片，输入问题调用 LLM 后显示并保存答案，失败可重试，无追问入口。被提问沿用生成问题流程；问答区不再出现生成按钮。两类卡片、标记、精确范围均在刷新/重开后恢复。服务端校验所有者和已保存卡片，密钥不发往客户端；失败不伪造回答，关闭文件或切换不会串入其他文档。沿用仅 Next 阅读器 UI/API 范围。

结果（2026-10-30）：通过。86 项阅读单元测试通过；完整 Chromium 回归首轮 93/98 通过，适配旧测试的常驻按钮假设及等待滚动完成后，39 项 DOCX/保存恢复/网页相关复验全部通过，累计 98 个独立用例通过。新增 8 项覆盖 PDF、EPUB、Markdown、TXT、DOCX、网页的绿色标记、主动提问/失败重试/无追问、练习问题兼容、收藏独立、刷新及关闭重开，以及菜单键盘/窄屏和回答接口权限；AI 响应使用模拟供应商，未请求真实模型。截图走查确认鼠标菜单、绿色高亮及单次问答卡片。三端 typecheck/build 和 TanStack CF 首页 HTTP 200 通过；保留既有构建警告。沿用仅 Next 阅读器 UI/API 范围，无 Nuxt/TanStack 阅读 E2E；无数据库迁移或新增计费。agent-browser 未安装，使用 Playwright 完成浏览器走查。


### 主动提问使用背景知识并简洁作答

验收：选文仅作为理解问题的背景，主动提问允许模型使用已有知识，默认 2～5 句先给结论；不确定和实时信息明确说明，未接入搜索工具时不声称联网。保留选文指令隔离、所有权、单次回答和全部格式兼容，原有“被提问”流程不变。沿用仅 Next 阅读器范围。

结果（2026-10-30）：通过。86 项阅读单元测试、7 项主动提问相关 Chromium E2E、三端 typecheck/build 及 TanStack CF 首页 HTTP 200 通过。E2E 使用模拟 AI 响应验证全部本地格式和接口权限，未对真实模型输出作质量断言；网页复用同一主动提问服务。保留既有构建警告。沿用仅 Next 阅读器范围，无 Nuxt/TanStack 阅读 E2E；无数据迁移、新环境变量或计费改动。

### 主动提问卡片气泡与 Markdown

验收：仅 mode=ask 的已回答卡片将问题显示为靠右浅绿气泡、答案为靠左浅灰气泡；草稿输入和重试照常。答案支持 Markdown 标题、强调、列表、引用、代码、表格及安全链接，原始 HTML/危险链接不可执行，长代码/表格在气泡内滚动，窄屏无横向溢出。刷新恢复渲染；被提问练习卡片保留原布局与交互。沿用仅 Next 阅读器范围。

结果（2026-10-30）：通过。Playwright 截图走查确认问题右侧浅绿气泡、答案左侧浅灰气泡；9 项相关 Chromium E2E 通过，新增桌面/390px 窄屏覆盖 Markdown 标题/强调/列表/引用/代码/表格、安全链接、HTML/图片不执行、不溢出、刷新恢复和练习卡片布局不变。86 项阅读单元测试、三端 typecheck/build 及 TanStack CF 首页 HTTP 200 通过，既有非阻断构建警告保留。沿用仅 Next 阅读器范围，无 Nuxt/TanStack 阅读 E2E；无 API、数据库或计费变更。

### 被提问限于选文与练习气泡

验收：练习问题及参考答案严格依据选文，不引入世界知识、联网信息或个人经历题；选文不足时不编造。问题与参考答案为左侧气泡，用户答案输入/提交均为右侧气泡，参考答案安全渲染 Markdown。提交、查看/隐藏参考、收藏、返回原文、刷新恢复保持兼容，主动提问仍可使用已有知识。沿用仅 Next 阅读器范围。

结果（2026-10-30）：通过。87 项阅读单元测试和 41 项相关 Chromium E2E 通过；新增桌面/390px 窄屏验证三类气泡、参考 Markdown、安全链接/HTML、提交、隐藏与刷新恢复，覆盖全部本地格式及旧练习/主动提问兼容。截图走查确认左侧问题/参考与右侧用户答案。三端 typecheck/build 和 TanStack CF 首页 HTTP 200 通过，既有非阻断构建警告保留。模型响应用模拟数据验证，规则以服务端提示词约束，未对真实模型作内容质量断言；无联网工具。沿用仅 Next 阅读器范围，无 Nuxt/TanStack 阅读 E2E；无数据库迁移或计费变更。

### 两类问答卡片统一字体字号

验收：主动提问与被提问卡片的问题、输入框、用户答案、AI/参考答案均采用统一的无衬线字体、13px 字号及 1.8 行高；Markdown 标题、正文、代码和表格不改变字体字号，保留粗体、列表、气泡对齐和安全渲染。

结果（2026-10-30）：通过。浏览器实测两类卡片共 13 处问题/答案/标题/代码/表格节点的计算字体、13px 字号及 23.4px 行高一致，截图确认；11 项相关 Chromium E2E（全部本地格式、两类气泡 Markdown、桌面与窄屏、刷新恢复）通过，三端 typecheck/build 通过，保留既有非阻断构建警告。仅 Next 阅读器样式调整，无 Nuxt/TanStack 阅读 E2E，无数据/API/计费变更。

### 用户答案输入框一至五行自适应

验收：“用自己的话回答…”占位文字与问题/答案使用相同字体、13px 字号及行高；练习答案框初始一行，输入换行或自动折行后增高，最多五行，超过后内部滚动；删除内容会缩回，面板宽度变化、提交和刷新恢复后重新计算高度。

结果（2026-10-30）：通过。截图和浏览器计算样式确认占位文字与正文同字体/13px；实测一行 24px、两行 47px、五行上限 117px，超长内容 scrollHeight 187px，清空恢复 24px。13 项相关 Chromium E2E 通过，新增桌面/390px 覆盖换行、自动折行、五行滚动、删除缩回、刷新恢复与提交，三端 typecheck/build 通过，既有非阻断构建警告保留。沿用仅 Next 阅读器范围，无 Nuxt/TanStack 阅读 E2E，无数据/API/计费变更。

### 卡片定位与回答后自动收藏

验收：练习卡片问题加“问题：”前缀，操作栏在收藏右侧提供定位按钮；参考答案内不再重复定位信息。主动提问草稿默认不收藏，生成成功后自动收藏，失败仍不收藏。两类卡片定位按保存的全部精确选区突出显示（含跨段、重复文字和 PDF 跨页），取消收藏后仍可定位；滚动到第一处准确选文而非只定位第一段，旧无偏移数据保留文本回退。

结果（2026-10-30）：通过。87 项阅读单元测试通过；完整 Chromium 回归首轮 103/108 通过，适配旧的段落顶部定位、参考内按钮和三个按钮数量假设后，最终构建的 48 项相关复验全部通过，累计 108 个独立用例通过。新增 4 项覆盖两类卡片的重复文本/跨段与 PDF 跨页全部精确范围、取消收藏后定位及重复点击，主动提问在五种本地格式和网页上验证草稿/失败未收藏、成功自动收藏。截图确认前缀、四按钮位置和参考内无定位信息。三端 typecheck/build 及 TanStack CF 首页 HTTP 200 通过，保留既有非阻断构建警告。沿用仅 Next 阅读器范围，无 Nuxt/TanStack 阅读 E2E；无数据库迁移或计费改动。

### 问答类型颜色与答案链接

验收：主动提问卡片不再显示顶部“提问”标题；答案 Markdown 链接和裸网址显示并可点击，危险链接继续过滤。阅读区主动提问标记及收藏高亮为浅黄，练习标记及收藏高亮为浅蓝，旧无 mode 卡片视为练习；当前原生选区和定位高亮均为浅绿，手动标记保持浅绿。支持 PDF/全部文本格式、刷新、取消收藏、重叠与定位优先级。

结果（2026-10-30）：通过。完整阅读器 Chromium E2E 110 项全部通过，新增文本/PDF 用例验证两类标记与命名高亮的实际计算颜色一致、浅绿原生/定位选区、无“提问”标题、Markdown/裸 URL 显示、实际点击弹出标签及刷新恢复；PDF 同位置标记纵向避让，半透明高亮保持字形可读。截图走查确认分色和链接。87 项阅读单元测试、三端 typecheck/build 和 TanStack CF 首页 HTTP 200 通过；保留既有非阻断构建警告。沿用仅 Next 阅读器 UI 范围，无 Nuxt/TanStack 阅读 E2E，无数据库迁移或计费改动。

### 淡化高亮与选文起点标记

验收：浅黄/浅蓝高亮及绿色选区进一步降低不透明度，标记保持同色。问题标记锚定保存选区首个文字矩形，在其上沿相邻位置显示，而非段落/页边起点；支持段落中部、换行、表格、PDF、缩放、窗口宽度变化、图片/字体加载和刷新。多个相邻标记不重叠，不插入或拆分正文文本节点，原有选文、收藏与定位兼容。

结果（2026-10-30）：通过。完整 Chromium 阅读回归 112 项通过；追加表格第二列/横向滚动修正后 26 项相关回归通过，另一个 PDF 恢复检查改为等待懒加载完成，最终 5 项颜色及锚点复验全部通过，累计 113 个独立用例通过。新增 3 项覆盖长段中部/换行、PDF、缩放、变窄、刷新、重复标记避让及 DOCX 第二列横向滚动；未拆分正文文本节点。截图确认小徽标贴近选文起点、颜色更淡；87 项阅读单元测试及三端 typecheck/build 通过，保留既有非阻断构建警告。沿用仅 Next 阅读器 UI 范围，无 Nuxt/TanStack 阅读 E2E，无数据/API/计费改动。

### 问题标记开关状态

验收：卡片显示时，标记以对应黄色/蓝色实心、加粗 Q 强调；卡片关闭时变为透明背景的虚线描边 Q，仍保留类型颜色。点击标记双向切换，收藏高亮不改变，刷新恢复关闭状态；PDF 与文本一致，并同步 aria-expanded 和操作名称。

结果（2026-10-30）：通过。截图确认关闭的黄色虚线 Q 与显示中的蓝色实心 Q 清晰区分；17 项相关 Chromium E2E 通过，覆盖 PDF/文本两种类型的双向切换、关闭状态刷新恢复、收藏高亮保留、锚点/缩放/表格及现有格式。aria-expanded 与打开/关闭操作名称同步。三端 typecheck/build 通过，保留既有非阻断构建警告。沿用仅 Next 阅读器范围，无 Nuxt/TanStack 阅读 E2E，无数据/API/计费改动。

### 打开文件与网页使用图标入口

验收：工具栏和空态的打开文件/打开网页仅显示图标，保留悬停提示、可访问名称与原有导入/网址弹窗行为；Markdown 文件夹入口保留，以提供普通文件选择器无法授予的本地相对资源访问，原文件夹补图流程兼容。

结果（2026-10-30）：通过。Playwright 截图走查确认工具栏/空态仅有文件与地球图标，实际点击打开文件选择器和网址弹窗；Markdown 文件夹入口保留。15 项格式/图片 Chromium E2E 通过，包括先开 md 再选择目录补入本地图片、问答保留和刷新恢复。三端 typecheck/build 通过，保留既有非阻断构建警告。沿用仅 Next 阅读器 UI 范围，无 Nuxt/TanStack 阅读 E2E，无 API、数据库或计费改动。


### Markdown 文件夹纯图标入口

验收：工具栏和空态的 Markdown 文件夹入口均只显示文件夹图标，保留悬停提示、可访问名称及目录导入/补图功能。

结果（2026-10-30）：通过。截图走查确认工具栏和空态文件夹入口仅显示图标，实际点击打开目录选择器并成功加载相对路径本地图片；2 项 Markdown 文件夹补图/恢复及无 Markdown 目录提示 Chromium E2E 通过。三端 typecheck/build 通过，保留既有非阻断构建警告。沿用仅 Next 阅读器范围，无 Nuxt/TanStack 阅读 E2E，无数据/API/计费改动。
# Reading Assistant platform acceptance scenarios

### Native authentication implementation audit (2026-10-31)

- Browser authorization preserves state and the PKCE challenge through sign-in. Callback contains a 60-second authorization code, not an API credential.
- SQLite test uses the production code-store adapter: eight concurrent redemption callers produce one success; wrong verifier preserves the code; expiry rejects redemption. PostgreSQL/D1 and cross-process contention remain unverified.
- The standalone host has native login/logout controls, server-verified account identity, exact-origin remote API routing, and Keychain identity binding for network-failure-only local restoration. These code paths have unit/type/build coverage; real native login and offline-account cold start remain unverified.
- Latest full unit run: 323 tests in 49 files pass. Unit, SQLite and build results do not replace native E2E or browser visual verification.

Results backup acceptance: an account can download cards, marks and progress
without cloud requests; after reopening the matching original, the same account
can restore the backup locally. Restore rejects another account, different
content, unsupported backup versions and conflicting edits. Repeated restore
does not duplicate results. The UI explains that originals are not included and
restoring turns off document sync.

Default sync setting acceptance: an authenticated account starts with local-only
imports; changing the default affects only later imports; an existing document
retains its per-file choice after reload or reimport. The preference persists on
the device, is isolated between accounts, and is unavailable to guests.
Result (2026-10-31): the focused Next.js Chromium suite has 7 passing scenarios,
including default persistence and preservation of existing per-document choices.
The in-flight import race is additionally covered by a workspace unit test.

Web account local-first verification (2026-10-31):
`reading-local-account.spec.ts` passed 2 Chromium scenarios with an account
session fixture: local file and card draft survive reload with no reading API
requests; enabling progress sync sends only registration metadata and reading
state, without the original body or parsed snapshot. Alongside guest and cloud
library specs, the focused browser regression has 6 passing scenarios. These
mocked transport checks do not prove a deployed object-store round trip.

Web guest device parsing verification (2026-10-31):
`reading-local-guest.spec.ts` passed 2 Chromium scenarios: TXT opens and
restores after reload without reading API requests; PDF text extraction and
rendering happen on-device without the parse API. This does not verify an
offline cold start or the authenticated account import path.

Web cloud library verification (2026-10-31): `reading-cloud.spec.ts` passed
2 Chromium scenarios on Next.js: metadata-only library / missing-original
boundary, and the guest login requirement. Native-device verification remains
pending; these browser checks do not establish native readiness.

## Reader permissions and synchronization

- A guest can open a local file or URL, browse its directory, and change zoom.
- A guest attempting to ask a question, create a card, add a mark, save
  progress, or enable sync sees a login requirement and no write is made.
- An authenticated user can choose local, progress, or full sync for one
  document; changing the setting takes effect immediately.
- A full-sync document uploads the original only after the user enables full
  sync, and another authenticated device can download it only when it has
  permission for the same document.
- A document deleted from cloud storage enters a 30-day recoverable trash;
  restoring it makes it available again without deleting the local device copy.
- Two devices importing byte-identical files for the same account resolve to
  one document by SHA-256 content fingerprint.

## Native platform acceptance scenarios

### Reading protocol and old-client persistence

- Reading APIs advertise a protocol version and a public, non-personal capability document. Missing version headers retain legacy compatibility; malformed or unsupported explicit versions fail before route mutations.
- Native requests send the reading protocol header only to the trusted reading API. Native preflight permits that header without enabling arbitrary origins or headers.
- Old clients that omit optional citation, source-range or relocation-provenance fields preserve the stored metadata for existing result IDs. Changing a passage while omitting its old reference is rejected; existing provenance is immutable. Deleting a result still deletes it, and stale revisions still conflict.
- Verified: 399 unit tests across 62 files, four application typechecks, Next/standalone production builds. Native protocol preflight and legacy-header compatibility are covered by unit/API tests; runtime device acceptance remains separate.

- iPhone and iPad can import a file through the system picker and share a URL
  into the reader.
- iPhone and iPad can complete login in the system browser and return only via
  the registered app callback.
- macOS can open and drag a local file, use keyboard zoom/navigation, and keep
  the local file available while offline.
- PDF selection works with touch on iPad/iPhone and mouse/trackpad on macOS;
  text input uses the system keyboard and preserves the current draft.

### Cloud trash and local backup acceptance (2026-10-31)

- Export reading results without original bytes or full body; restore only with the matching original and account. Duplicate identical cards remain single; conflicting cards remain unchanged. Restore disables sync.
- Cloud deletion requires a separate confirmation, removes the cloud entry, preserves local files and stops this device's sync. Cloud trash lists metadata only, offers restoration within 30 days, and excludes expired/other-account entries.
- Verified: 267 unit tests, Next typecheck, and 9 focused Chromium scenarios pass (`reading-local-account.spec.ts`, `reading-local-guest.spec.ts`, `reading-cloud.spec.ts`). Native device verification remains outstanding.

### Shared standalone reader and native resource packaging (2026-10-31)

- Web and standalone hosts render the same workspace, viewers, cards, selection/zoom gestures and translations from `libs/reading-ui`.
- Static app includes the PDF worker, parsers and math fonts. Cold reload offline restores local TXT/PDF without any API request; application-resource caching must never include API responses.
- Capacitor and Tauri consume `reader-client/dist`. iOS SPM project is checked in; `sync:ios` builds and copies real assets. Apple unsigned compilation runs in the added workflow and remains unexecuted locally because full Xcode/Rust/Cargo are absent.
- Verified: 267 unit tests; Next, standalone, Nuxt and TanStack typechecks; Next webpack and standalone production builds; 9 Web, 3 standalone and 5 PDF Chromium scenarios pass. These are not native PDF/share/IME/login acceptance results.

### Cross-device content fingerprint association (2026-10-31)

- When an account device enables result sync for bytes whose SHA-256 matches an existing cloud document, registration returns the candidate without changing local data.
- The reader displays the candidate and requires an explicit user confirmation. Confirmation adopts the cloud logical document ID, re-caches the local original under that ID, and merges cards/marks; differing same-ID objects receive new local IDs so neither result is discarded.
- Verified at the workspace unit level; native and multi-browser account E2E still require the configured auth/database environment.


### Native platform adapter acceptance (2026-10-31)

- Standalone reader exposes a host platform adapter. Capacitor uses the native file picker for supported reading formats, the Share plugin for outgoing files, and Browser for HTTPS/allowlisted `readingassistant://` login callbacks.
- The adapter uses the iOS Keychain plugin for credential persistence; Web and unsupported hosts expose no credential storage. The server callback must still be wired before account login is enabled in the native shell.
- `cap sync ios` includes the file picker plugin and the generated Swift Package manifest. Device execution remains unverified without full Xcode.

### Native account and incoming-share regression (2026-10-31)

- PKCE exchange issues a short-lived access credential and a separate opaque refresh credential. Store both only in the native secure credential slot. API requests attach only access credentials; refresh credentials go only in the trusted refresh/logout body.
- After background suspension or process restart exceeds access expiry, refresh against a live matching native session before resolving the account. Expired/revoked refresh records or sessions fail; refresh must never restore a browser session or change accounts.
- Offline start can use only the previously verified access/account binding. Network loss during refresh preserves that binding for local reading. Logout removes both credentials and revokes the native session even if the access credential expired.
- Verified: 396 unit tests including native refresh route/SQLite/session checks, 11 Web account/version scenarios and 5 standalone scenarios; four application typechecks, Next/standalone builds, iOS resource sync and macOS unsigned `.app` packaging passed. Native Keychain/background/browser callback interaction remains unverified.

- Both native adapters use the same system-browser PKCE login: accept only the expected state, redeem each code once, omit cookies, and reject redirects. A newer login invalidates older responses; logout cancels pending login before removing credentials.
- macOS stores credentials through restricted Keychain commands and receives the registered custom URL scheme. Verify on a built macOS app that the system browser returns to the existing reader window and logout removes the native session.
- iOS Share Extension accepts HTTP(S) URLs and supported file representations. A cold-start URL waits for the first workspace subscriber. Input queued for an old workspace must not appear after an account switch.
- Native share-extension activation, Keychain behavior, CORS exchange and system-browser handoff require Apple device/runtime tests. Mocked-plugin and shared login unit tests do not replace them.

### Explicit keep-both conflict resolution (2026-10-31)

- If saving, reloading or fetching a conflict receives 404/410 for the cloud record, keep the original and latest local draft, persist local-only mode and stop further cloud requests. Show that cloud access is unavailable. A restored cloud copy must not resume uploading until the user explicitly enables sync.
- Choosing this-device-only during a conflict must preserve and durably save the local draft without requiring a cloud merge. A late missing-record response for an older cloud request must not undo that local choice or edits made while the request was in flight.
- Verified: 385 unit tests across 59 files, 11 Web account/version review scenarios and 5 standalone scenarios. Cloud removal blocks original upload, preserves local edits across reload and requires explicit registration to resume syncing.

- A revision conflict preserves the local draft and offers cloud reload or explicit keep-both results. Explain that keep-both may restore an item deleted on another device.
- Keep both distinct card/mark edits, deduplicate identical IDs/content, and retain local position/settings. Never combine a different original or incompatible citation snapshot. Save against the freshly fetched revision; another concurrent change must return to conflict without losing the merged draft.

### Product cleanup and desktop commands (2026-10-31)

- Published payment catalog is empty until product prices/quotas/channels are confirmed. Initiation requires a signed-in user, an own-property product entry and a matching provider/positive finite amount. Never charge the old demo products.
- Web reader navigation exposes reading and account settings; removed AI/media/upload/blog demo routes no longer build. Shared app logos and native icons use the reading mark.
- Cmd/Ctrl+O opens a file; Cmd/Ctrl+Shift+O opens URL input; +/-/0 zoom the reader. Input editing and composition keep their normal behavior. Native menu uses localized reader commands and system edit/window items.
- Closing a local file clears the correct account/guest workspace namespace, and reloading does not resurrect its tab.
- Verified: 358 unit tests; 5 standalone Chromium scenarios; Next/Nuxt/TanStack/reader typechecks and production builds; macOS Rust check/build and debug `.app` bundle. Native visual launch timed out; device interaction remains unverified.

### External file version import and citation relocation

- Repeated exact quotations can use validated surrounding text to propose a unique location; short/tied contexts remain unresolved. Every proposed move still requires confirmation.
- An account reader can review the replacement original and explicitly select a new passage for a card or mark, including PDF. Validate the selection against the replacement snapshot. Never reuse old PDF coordinates.
- Manual relocation preserves the original result and records its provenance on the new result. Explain that copied answers still refer to the old passage. Cancel, failed persistence, account switch and reopening the preview must not leak selections or Blob URLs.
- Verified: 374 unit tests, 10 Chromium account/version review scenarios and 5 standalone scenarios; four application typechecks, Next/standalone production builds and iOS resource sync passed. The manual selection screenshots were inspected on desktop and 390px mobile. Native device acceptance remains separate.

- A signed-in reader can explicitly choose a replacement original as a new content version. Ordinary file import remains an independent-document action; matching names never overwrite content.
- New and old versions retain their own original, immutable snapshot and reading results. Versions share a stable logical document ID, while each content version has its own ID and storage record.
- Before copying results, show a relocation preview. Unique exact quotations can be selected for migration; repeated/deleted text and all PDF coordinates stay on the old version for review. Never attach an old reference directly to changed content.
- A new version starts local-only even if the old version syncs. Metadata can sync only after explicit opt-in. Closing/reloading or switching accounts preserves version identity without exposing another account's results.

- Cloud association must rebind verified local references to the adopted record, persist the adopted original/workspace pointer, queue merged results, and save later edits to the adopted ID. Storage failure retains the old original; responses after account disposal have no effect.
- Verified on 2026-10-31: 369 unit tests across 59 files; 7 account Chromium scenarios (6 in the account suite plus the newly added focused association scenario), 5 standalone Chromium scenarios. Version preview inspected at desktop and 390px mobile width. PDF coordinates remain on the previous original; these are browser results, not native acceptance.
