# 阅读提问 Agent MVP 技术设计

## 1. 技术决策

以 `../../git/tinyship-template/` 为脚手架基线，MVP 先启用 `apps/next-app`，不实现 Nuxt/TanStack 的同功能页面。这样保留 TinyShip 的配置、认证、AI 和共享库演进路径，同时把个人验证成本降到最低。推荐技术栈：Next.js App Router、TypeScript、Tailwind CSS、shadcn/ui、Zod、Drizzle ORM、PostgreSQL、对象存储，以及 Vercel AI SDK。

文件解析和 AI 调用放在服务端；浏览器只拿到经过权限校验的段落和结果。初期可使用本地磁盘或 S3 兼容存储，生产部署切换到对象存储时不改领域模型。

## 2. 模块划分

```text
apps/next-app
  app/(dashboard)/library/page.tsx
  app/(dashboard)/books/[bookId]/read/page.tsx
  app/(dashboard)/cards/page.tsx
  app/api/books/route.ts
  app/api/books/[bookId]/parse/route.ts
  app/api/selections/[selectionId]/questions/route.ts
  app/api/questions/[questionId]/evaluate/route.ts
  app/api/cards/[cardId]/favorite/route.ts
libs/reading
  parser/pdf.ts
  parser/epub.ts
  normalize.ts
  selection.ts
  prompts.ts
  evaluation.ts
  schemas.ts
libs/db
  schema/reading.ts
libs/storage
  books.ts
```

API 路由只负责认证、参数校验和编排；解析、提示词、评估结果校验等领域逻辑放入 `libs/reading`，便于后续接入其他前端。

## 3. 数据模型

### `books`

- `id` UUID 主键
- `user_id`、`title`、`author` 可空
- `format`：`pdf | epub`
- `file_key`、`file_size`、`mime_type`
- `status`：`uploading | parsing | ready | failed`
- `page_count`、`error_message`、`created_at`、`updated_at`

### `book_sections`

- `id`、`book_id`、`parent_id` 可空
- `title`、`order_index`、`level`

### `book_paragraphs`

- `id`、`book_id`、`section_id`
- `order_index`、`text`
- `locator` JSON：`{ page?: number, href?: string, cfi?: string }`
- `text_hash`、`created_at`

对 `(book_id, order_index)` 建唯一索引；对 `book_id` 和 `section_id` 建查询索引。`locator` 是统一的引用定位结构，避免 PDF 和 EPUB 使用两套业务接口。

### `reading_selections`

- `id`、`user_id`、`book_id`
- `paragraph_ids` JSON 数组（MVP 足够；后续可拆表）
- `char_count`、`created_at`

### `questions`

- `id`、`selection_id`、`book_id`
- `prompt`、`type`、`difficulty`
- `source_paragraph_ids` JSON 数组
- `model`、`prompt_version`、`created_at`

### `answers`

- `id`、`question_id`、`user_id`
- `text`、`status`、`score` 可空
- `feedback` JSON：结论、覆盖点、遗漏、误解、参考答案、引用
- `model`、`created_at`

### `cards`

- `id`、`user_id`、`book_id`、`question_id`、`answer_id`
- `is_favorite`、`snapshot` JSON、`created_at`、`updated_at`

卡片保存快照，避免书籍段落后续被重新解析或模型升级后历史内容漂移。

## 4. 解析流水线

1. 客户端向 `POST /api/books` 提交文件元数据并获取上传地址，或由服务端接收 multipart（个人 MVP 可先用后者）。
2. 服务端校验扩展名、MIME、大小，将文件写入存储，创建 `books(status=parsing)`。
3. PDF 使用 `pdfjs-dist` 提取页面文本；EPUB 使用 `epub`/`jszip` 读取 XHTML 和目录。
4. 统一归一化：合并断行、去除重复空白、识别标题层级、过滤页眉页脚和空段落；保留原始页码或 href/cfi。
5. 按自然段写入 `book_sections` 和 `book_paragraphs`，事务完成后将书籍置为 `ready`。
6. 解析失败写入 `error_message`，保留原文件以便重试；重试前删除旧段落。

解析器接口建议：

```ts
type ParsedDocument = {
  title?: string;
  author?: string;
  sections: Array<{
    title?: string;
    level: number;
    paragraphs: Array<{ text: string; locator: Locator }>;
  }>;
};
```

不做 OCR；扫描 PDF 若提取不到有效文本，直接提示“当前文件没有可提取文本”。

## 5. API 设计

所有接口先经过登录校验，并确认资源属于当前用户。请求和响应使用 Zod schema，错误返回 `{ code, message, requestId }`。

- `POST /api/books`：上传并创建书籍，返回书籍 ID和状态。
- `GET /api/books`：分页返回当前用户书库。
- `GET /api/books/:id`：返回目录和段落分页数据。
- `DELETE /api/books/:id`：删除书籍及关联数据、文件。
- `POST /api/books/:id/parse/retry`：仅允许 `failed` 状态。
- `POST /api/selections`：提交段落 ID，服务端重新校验同属一本书并创建选择。
- `POST /api/selections/:id/questions`：参数为 `{ count: 1|2|3, difficulty }`，返回结构化问题。
- `POST /api/questions/:id/evaluate`：参数为 `{ answer }`，返回评估结果和引用。
- `POST /api/questions/:id/card`：创建/更新卡片，幂等返回卡片。
- `GET /api/cards`：按 `bookId`、`favorite`、分页查询。
- `PATCH /api/cards/:id/favorite`：切换收藏状态。

## 6. AI 方案

### 问题生成

向模型传入：选中段落、每段 ID、章节/页码元数据、问题数量、难度。系统提示明确要求：只依据材料出题；每题绑定来源段落；不要输出答案；若材料不足则返回 `insufficient_context`。

结构化响应：

```ts
{ questions: Array<{
  prompt: string;
  type: "understanding" | "deep" | "critical";
  sourceParagraphIds: string[];
}> }
```

### 答案评估

采用“先提取评分要点，再评价答案”的单次结构化调用，减少成本。模型接收原文段落、问题和用户答案，输出：

```ts
{
  verdict: "correct" | "partial" | "incorrect" | "uncertain";
  score: number;
  coveredPoints: string[];
  missingPoints: string[];
  misunderstandings: string[];
  referenceAnswer: string;
  citations: Array<{
    paragraphId: string;
    quote: string;
    reason: string;
  }>;
}
```

服务端必须校验引用的 `paragraphId` 属于该题的来源集合，并检查 `quote` 是对应段落的子串；校验失败时丢弃该引用并标记 `ai_invalid_response`，不能把模型幻觉展示给用户。引用展示前可按段落原文截取上下文。

默认模型通过 `config/ai.ts` 配置，模型名、温度、最大 token 和提示词版本写入结果，便于复盘。AI 调用设置 30 秒超时、最多 2 次重试；指数退避只用于网络/限流错误，结构化校验失败不盲目重试。

## 7. 前端状态与组件

- 服务端组件负责书籍、目录和首屏段落加载。
- 客户端组件负责段落选择、问答步骤、输入草稿和收藏乐观更新。
- 使用 TanStack Query 或同等轻量缓存管理请求状态；选择草稿放 `localStorage`，键为 `reading-selection:${bookId}`。
- 组件建议：`BookUploadDialog`、`SectionTree`、`ParagraphList`、`SelectionToolbar`、`QuestionStepper`、`AnswerEditor`、`EvaluationPanel`、`CitationBlock`、`CardTile`。
- 所有异步按钮具备 loading、失败和重试状态；切换章节不应清除未提交答案。

## 8. 安全、隐私与成本

- 所有书籍、段落、问题和卡片查询都带 `user_id` 条件，不能依赖前端隐藏 ID。
- 限制文件大小、请求体大小和单书段落数量；对 AI 输入做长度预算，超出时按相邻段落截断并提示用户。
- 文件使用随机 key 存储，不把原始文件 URL 暴露给客户端；删除操作同时删除对象存储文件。
- 默认不将用户文件用于训练；在设置或隐私说明中明确 AI 提供商的数据保留策略。
- 为每次 AI 调用记录耗时、token、模型和状态，不记录不必要的完整原文日志。

## 9. 测试与验收

- 单元测试：PDF/EPUB 归一化、标题识别、页眉过滤、引用子串校验、Zod schema。
- API 测试：越权访问、重复收藏、解析失败重试、无效段落 ID。
- 集成测试：上传一个小型 PDF 和 EPUB，完成选段、出题、评估、收藏全流程。
- 浏览器验收：空书库、解析中、解析失败、无选择、AI 失败、窄屏抽屉布局。
- 按 TinyShip 约定先完成 Next 应用 typecheck 和 build；后续启用其他应用时再补齐三端 parity 和 E2E。

## 10. 实施顺序

1. 初始化 TinyShip Next 应用、环境变量、数据库和对象存储适配。
2. 完成书籍上传、解析任务和阅读工作区的真实数据流。
3. 完成段落选择、问题生成和结构化响应校验。
4. 完成答案评估、引用定位和问答卡片收藏。
5. 加入错误状态、删除/重试、基础测试和视觉打磨。
6. 用 1 本 PDF、1 本 EPUB 做端到端手工验收，再决定是否扩展复习和多端。
