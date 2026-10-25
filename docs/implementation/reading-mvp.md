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
