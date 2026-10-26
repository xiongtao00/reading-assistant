# 阅读 MVP 实现说明

## 本地启动

```bash
pnpm install
pnpm --filter @tinyship/next-app dev
```

应用默认访问 `http://localhost:7001/zh-CN`。如果运行环境禁止监听 `0.0.0.0`，可以使用本机允许的 host/port 启动 Next。

## 可选环境变量

- `LLM_API_KEY`：启用真实答案评估，推荐使用；例如 DeepSeek API Key。
- `LLM_MODEL_ID`：模型名，例如 `deepseek-flash`。
- `LLM_BASE_URL`：OpenAI 兼容服务地址，例如 `https://api.deepseek.com`。
- `OPENAI_API_KEY`：兼容旧配置；当没有 `LLM_API_KEY` 时使用。
- `OPENAI_BASE_URL`：OpenAI 兼容服务地址，默认 `https://api.openai.com/v1`。
- `OPENAI_MODEL`：旧配置下的评估模型，默认 `gpt-4o-mini`。
- `DB_DIALECT` / `DATABASE_URL`：启用 TinyShip Drizzle 数据库时使用。

未配置 AI Key 时，`/api/reading/evaluate` 使用本地 fallback，方便先验证阅读流程；未配置数据库时，个人 MVP 使用 `data/reading.json` 保存书籍和卡片。

## 验证命令

```bash
pnpm --filter @tinyship/next-app typecheck
pnpm exec vitest run tests/reading-parser.test.ts tests/reading-evaluation.test.ts
```

## 主要接口

- `POST /api/reading/parse`：上传 PDF/EPUB，返回段落并保存书籍。
- `POST /api/reading/evaluate`：根据问题、答案和选中段落返回评估结果与引用。
- `GET /api/reading/books`：返回已保存书籍。
- `GET /api/reading/cards`：返回收藏卡片。
- `POST /api/reading/cards`：创建或更新收藏卡片。

### PDF 选区与缩放坐标

PDF 画布与 TextLayer 使用同一基准 viewport（scale=1.25），页面提供 `--total-scale-factor`，供 PDF.js 计算文本字体大小。用户缩放通过 `.pdf-page` 的 CSS `zoom` 同步作用于画布、文本层与标记；滚动容器不参与缩放，保持背景、边界及工具栏稳定。选区回调将屏幕坐标按页面实际缩放比例还原为基准页面坐标，卡片标记沿用这一坐标系。

回归：`E2E_SKIP_CLEANUP=true pnpm exec playwright test --config=tests/e2e/playwright.config.ts pdf-selection.spec.ts`。该测试使用真实 PDF.js TextLayer 与生产 CSS，检查 60%/100%/200% 的选区尺寸、位置和滚动容器边界；不覆盖上传、完整 PDF 渲染或卡片交互。

缩放清晰度：CSS 布局仍使用基准 viewport；每次缩放另以 `devicePixelRatio × 当前缩放比例` 计算画布像素尺寸及 PDF.js render transform，并保留基准 CSS 宽高。缩放前取消过时绘制任务，避免旧结果覆盖新分辨率。`pdf-selection.spec.ts` 同时覆盖 DPR 1/2 与 100%/200% 下的像素尺寸、显示尺寸及渲染矩阵。

阅读区手势：`pdf-gestures.ts` 在阅读区元素上注册 `{ passive: false }` 原生监听，同步取消 Ctrl+wheel、双指 touch 和 Safari gesture 的默认页面缩放；普通滚轮、单指操作及阅读区外事件不被拦截。触摸缩放按两指距离比例实时更新，触摸取消时重置状态，组件卸载时移除全部监听器。
