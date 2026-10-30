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
- `DB_DIALECT` / `DATABASE_URL`：阅读记录使用项目现有数据库（PostgreSQL 默认；本地测试支持 SQLite）。

未配置 AI Key 时，`/api/reading/evaluate` 使用本地 fallback。阅读记录现在必须写入数据库；数据库故障返回 503，界面显示未保存并保留浏览器草稿，不再静默回退到另一份 JSON。旧 `data/reading.json` 原样保留，只作为显式恢复来源。

## 验证命令

```bash
pnpm --filter @tinyship/next-app typecheck
pnpm exec vitest run tests/reading-parser.test.ts tests/reading-evaluation.test.ts
```

## 主要接口

- `POST /api/reading/parse`：上传 PDF/EPUB，服务端计算 SHA-256，返回当前账号或访客的 `{ status, document, scope }`。同内容改名复用记录，已知文件不再重复解析；仅保存阅读状态，不保存文件字节。
- `POST /api/reading/evaluate`：根据问题、答案和选中段落返回评估结果与引用。
- `GET /api/reading/books`：仅返回当前所有者的阅读文档。
- `GET /api/reading/cards`：从当前所有者文档中返回收藏卡片。
- `GET /api/reading/documents/:id`：读取自有文档。
- `PUT /api/reading/documents/:id`：提交 `{ revision, state }`。原子比较版本，成功返回新 `document`；冲突 409，不存在或无权访问 404，校验失败 400，超过 4MiB 返回 413，跨源写入 403。旧 `POST /api/reading/cards` 不再接受写入，统一通过版本检查保存整个文档。

### PDF 选区与缩放坐标

PDF 画布与 TextLayer 使用同一基准 viewport（scale=1.25），页面提供 `--total-scale-factor`，供 PDF.js 计算文本字体大小。用户缩放通过 `.pdf-page` 的 CSS `zoom` 同步作用于画布、文本层与标记；滚动容器不参与缩放，保持背景、边界及工具栏稳定。选区回调将屏幕坐标按页面实际缩放比例还原为基准页面坐标，卡片标记沿用这一坐标系。

回归：`E2E_SKIP_CLEANUP=true pnpm exec playwright test --config=tests/e2e/playwright.config.ts pdf-selection.spec.ts`。该测试使用真实 PDF.js TextLayer 与生产 CSS，检查 60%/100%/200% 的选区尺寸、位置和滚动容器边界；不覆盖上传、完整 PDF 渲染或卡片交互。

缩放清晰度：CSS 布局仍使用基准 viewport；每次缩放另以 `devicePixelRatio × 当前缩放比例` 计算画布像素尺寸及 PDF.js render transform，并保留基准 CSS 宽高。缩放前取消过时绘制任务，避免旧结果覆盖新分辨率。`pdf-selection.spec.ts` 同时覆盖 DPR 1/2 与 100%/200% 下的像素尺寸、显示尺寸及渲染矩阵。

阅读区手势：`pdf-gestures.ts` 在阅读区元素上注册 `{ passive: false }` 原生监听，同步取消 Ctrl+wheel、双指 touch 和 Safari gesture 的默认页面缩放；普通滚轮、单指操作及阅读区外事件不被拦截。触摸缩放按两指距离比例实时更新，触摸取消时重置状态，组件卸载时移除全部监听器。


## 阅读记录持久化

领域实现位于 `libs/reading/{session,documents,autosave}.ts`，限制和防抖配置位于 `config/reading.ts`。新增 `reading_document` 表在 PostgreSQL/SQLite/D1 保持同结构，迁移文件为两种方言的 `0003_reading_documents.sql`。

- 文档 ID 由所有者和文件 SHA-256 派生，不使用文件名；每张卡片为独立 UUID。
- 状态包含卡片问题、答案草稿、参考答案、原文页码和基准坐标、提交、收藏、答案展开及卡片折叠状态，以及阅读页码和缩放比例。
- 生成问题、提交、收藏等动作立即排队保存；文字输入与翻页/缩放防抖 500ms。同一文档请求串行，每次使用上一次返回的 revision。切换文件后旧响应不能更新新会话。
- 浏览器 sessionStorage 保存每个标签页草稿，localStorage 提供关闭后的恢复副本。成功保存只清理自身副本；刷新在同一版本上恢复草稿并重试，版本冲突保留草稿并等待用户明确加载服务端版本。不同标签页/重启恢复遇到不明确归属的未保存副本时不会自动覆盖服务端。
- 保存失败可手动重试，重新联网时也会重试。pagehide 发起小体积 keepalive 保存，未同步退出有浏览器保护提示；大体积或失败请求仍依赖本地草稿。浏览器存储配额/隐私设置会影响草稿备份，界面显示实际状态。
- 登录用户使用 Better Auth session 的用户 ID；未登录用户使用 HttpOnly、SameSite=Lax 的 256-bit 随机访客 Cookie（HTTPS 时 Secure）。按所有者查询和写入；不会自动把访客数据合并进登录账号。Cookie 有效期一年，清除后无法自动找回访客记录。
- 文件页容器提前预留尺寸，等页面结构就绪后恢复页码；同一文件重新加载时重新建立页码观察器，PDF 加载任务在组件清理时释放。

### 数据库准备

保留现有 PostgreSQL 配置。连接有效后，对已通过 `db:push` 建库的开发环境执行以下幂等命令（只增表和约束，不删除数据）：

```bash
node scripts/setup-reading-storage.mjs
```

标准迁移管理的新部署仍使用 `pnpm db:migrate`，SQLite 使用 `pnpm db:migrate:sqlite`，D1 使用对应 Wrangler 迁移流程。现有库未初始化 TinyShip 用户表时先完成基础数据库安装。不要把开发数据库连接故障改成静默 JSON 回退。

### 旧记录显式导入

历史记录只有文件名且可能没有用户归属，不能证明与新文件的内容相同。因此不自动认领。先在阅读器打开正确文件，从 `.reading-save-state` 的 `data-document-id` 取得目标 ID，确认旧记录归属后由本地操作者执行：

```bash
node --env-file=.env --import tsx scripts/import-reading-legacy.ts \
  --document DOCUMENT_ID --file /absolute/path/book.pdf \
  --book '旧文件名.pdf' --source /absolute/path/reading.json --confirm-unowned
```

`--source database` 可从旧 `reading_card` 表导入。导入会核对文件 SHA-256；有用户归属的记录仅能导入原账号；追加卡片、保持独立 ID、使用版本检查，不删除源文件或旧数据库记录。重复执行不会重复导入。完成后重新打开文件恢复。

### 验证

```bash
pnpm exec vitest run tests/reading-documents.test.ts tests/reading-autosave.test.ts tests/reading-parser.test.ts tests/reading-evaluation.test.ts
E2E_SKIP_CLEANUP=true E2E_BASE_URL=http://localhost:7002 pnpm exec playwright test --config=tests/e2e/playwright.config.ts reading-persistence.spec.ts pdf-selection.spec.ts
```

2026-10-26：16 项单元测试、9 项 Chromium 回归通过；真实 PDF 生成于本地，提问响应在 E2E 中固定，不调用付费 AI。使用隔离 SQLite 数据库验证真实 API、两个账号和两个访客，旧记录导入脚本重复执行验证通过。Next/Nuxt/TanStack 类型检查和构建通过；TanStack Cloudflare `/en` 预览返回 HTTP 200。当前已有阅读 UI/API 仅位于 Next，其他两端没有阅读器，不新增整套阅读产品。

本机现有 PostgreSQL 返回认证错误 `28000`，用户选择保留 PostgreSQL 并自行修正连接。修正后需运行上述准备命令；测试未修改 PostgreSQL/JSON 业务数据，未切换 `.env` 的数据库类型。


## 刷新恢复文件与关闭入口

`libs/reading/file-cache.ts` 使用 IndexedDB 保存当前 File/Blob，sessionStorage 保存每个标签页的活动缓存 ID。成功打开新文件后更新缓存指针并清理该标签页的旧文件；关闭时清除指针并回收缓存，不删除服务端阅读记录。缓存不可用时正常阅读仍可使用，但显示刷新后需重新选文件的提示。

刷新恢复不重新上传或解析文件，而是先 `GET /api/reading/documents/:id` 校验当前身份、获取最新阅读状态及 scope，再由缓存 Blob 创建预览地址。账号/访客身份变化导致 404 时不显示文件，并清理自动恢复入口；网络或数据库失败时保留缓存，提供恢复重试。组件卸载、文件切换及关闭操作通过会话序号丢弃迟到响应。

文件标签上的关闭按钮会等待保存队列完全排空；若保存失败或冲突，保持文件打开与草稿不变。关闭成功后刷新保持空阅读区，手动重新选文件仍恢复历史记录。关闭文件不等同于关闭问题卡片。

2026-10-27 验证：17 项阅读单元测试、14 项 Chromium 回归通过，新增 5 项覆盖真实 IndexedDB 恢复、关闭前保存、关闭后刷新、缓存故障和归属校验。三端类型检查/构建通过，TanStack CF `/en` 返回 200。无新增数据库表或环境变量。


## 多文件阅读工作区

`libs/reading/workspace.ts` 管理按文档 ID 索引的文件会话，每份文件各自持有 `ReadingAutosave`、预览 URL、选区/原文页码、问题生成状态和错误。React 页面仅订阅工作区快照；切换时挂载活动 PDF，后台文件继续保存及生成问题，避免为所有文件同时保留画布和 PDF worker。PDF 页码与缩放回调携带所属文件 ID，避免迟到的观察器更新写入新活动文件。

文件输入支持 `multiple`，上传逐份处理，重复内容定位已有会话并保留草稿。同名不同内容仍由 SHA-256 派生的文档 ID 区分。单份文件打开失败不会移除已有文件。文件标签提供独立关闭、状态标记、键盘导航和窄屏横向滚动；PDF 跳页仅滚动阅读容器，避免将标签栏滚出页面。

浏览器继续复用 IndexedDB 文件存储，sessionStorage 指针升级为 `reading-workspace-v2`（有序缓存 ID 列表及活动缓存 ID），并兼容旧 `reading-active-file-v1`。每份缓存文件恢复前独立验证服务端归属；部分恢复失败保留缓存并允许重试，其他文件可继续使用，重试后恢复原标签顺序。关闭文件只删除其缓存入口、释放其 URL 和会话；问答记录留在数据库。卸载/断网恢复/退出页面时处理所有文件的保存队列。

本次无需数据库迁移或新环境变量，仍接入现有 Next.js 阅读器；Nuxt/TanStack 没有阅读器 UI，不扩大范围创建另一套产品。

多文件验证（2026-10-27）：22 项阅读单元测试、20 项 Chromium 回归通过；三端类型检查和构建通过，TanStack CF `/en` HTTP 200。多文件测试使用隔离数据库，不调用付费 AI。

### 阅读滚动与界面精简

PDF 的可见页更新只记录进度，不触发滚动。首次加载根据保存的页码定位；问题卡片的原文按钮通过独立导航请求跳转，同页重复点击也可重新定位。页容器预留尺寸，避免加载过程改变后续页的位置。

文件名与关闭操作集中在文件标签栏，追加文件入口也位于标签栏。侧栏不展示常规保存、访客及恢复说明，仅在保存失败、版本冲突或缓存不可用时显示可操作提示。提交、查看和收藏使用同一按钮样式。

### 大文件 PDF 缩放

`pdf-renderer.ts` 按滚动容器的可见范围和邻近缓冲区调度绘制，最多同时运行两项 PDF.js 页面任务，优先可见页。页面尺寸仍提前读取并留出固定占位；画布及文本层按需生成，远离视口时释放位图、移除文本层并清理页面资源。渲染工作量与位图内存由当前视口决定，不再为整本书同时分配高清画布。

缩放比例立即作用于 CSS 页面几何；连续操作结束 120ms 后合并为最终比例的高清重绘，输出分辨率仍包含设备 DPR。离屏缓冲画布绘制完成后才复制到显示画布，过期工作取消后不会清空旧画面或覆盖新比例；卸载/切换文档时取消队列并释放资源。收藏标记仅更新实际标记节点，避免缩放时扫描所有页面。

页尺寸占位和 PDF 元数据仍按文档页数增长；本次优化针对整本书画布重绘和文本 DOM 的主要开销，尚未虚拟化页面占位元素。性能回归采用 150 页本地生成 PDF 检查分配范围、远页选择和缩放清晰度，并用受控慢渲染验证任务并发、合并及取消。

### 缩放锚点

`pdf-zoom.ts` 使用鼠标/触控点所在页面的局部坐标作为缩放锚点。先以二分查找定位页面，再更新 CSS 比例并同步补偿水平及垂直滚动，避免将全书累计高度直接乘缩放比例而忽略页间距和居中偏移。连续原生事件在 React 提交前也能读取已更新的几何。滚动容器禁用浏览器 `overflow-anchor`，防止双重补偿；滚动边界仍由浏览器正常限制。

Ctrl+wheel 使用事件坐标；触屏双指使用中点；Safari 手势使用事件坐标或最近指针位置。工具栏按钮使用视口中心，不使用按钮本身的位置。文件恢复仍直接恢复比例和页码，不触发一次额外的交互缩放。


## EPUB、Markdown、TXT 阅读

当前 Next 阅读器接受 PDF、EPUB、`.md` / `.markdown` 和 `.txt`，单文件仍为 50MB。用户确认本次仅扩展已有 Next 阅读器，不在 Nuxt/TanStack 模板新增阅读产品。

- 格式检测及限制位于 `config/reading.ts`，统一类型 `ReadingFormat`；数据库 format 为文本列，无需迁移。
- `libs/reading/text-parser.ts` 是浏览器/服务端共用的纯解析模块。EPUB 读取 container/OPF，按 spine 阅读顺序解析正文，保留标题、短段落、章节 href；不执行脚本、不加载原始 HTML 或外部资源。非线性附录及 nav 项不作为正文展示。书内 PNG/JPEG/GIF/WebP/AVIF/BMP/SVG 图片通过本机 Blob URL 展示，支持 SVG 封面包装中的 image 引用；不支持 DRM、复杂固定版式还原或 OCR。
- Markdown 使用语法树划分标题、段落、列表、引用和代码块；界面安全渲染基本 Markdown，忽略原始 HTML，图片支持 HTTP/HTTPS、内嵌 data 栅格图片及文件夹导入的相对路径资源。TXT 按空行分段，保留段内换行；优先严格 UTF-8，失败后严格 GB18030（兼容 GBK/GB2312），也支持带 BOM 的 UTF-16；不改写原文件。
- EPUB 解压总量最多 100MiB，规范化文本及 Markdown 源片段累计最多 2,000,000 字符、最多 20,000 段。空文件、损坏 EPUB、编码错误、超限通过稳定错误码返回，客户端使用中英翻译。
- `/api/reading/parse` 继续负责校验文件并创建所有者隔离的阅读记录；非 PDF 文件即使已有记录也校验内容。刷新从 IndexedDB 文件重建正文前，仍通过 document API 校验身份。正文不新增持久化副本，不引入密钥或环境变量。
- PDF 保留原有页码和坐标；文本文件复用 state.currentPage / card.page 保存从 1 开始的稳定段落序号，新增无文字图片块不占用原有文字段落编号，UI 显示“段”，而非伪造页码。EPUB/TXT/Markdown/DOCX/网页统一隐藏顶部工具栏；引用跳转及收藏标记绑定段落。解析器升级若改变分段，需要明确迁移旧段落位置。
- 原有 PDF/EPUB 文档 ID 保持不变；TXT、Markdown 在文档 ID 中加入格式区分，同字节的两种格式各自保留记录；`.md` 和 `.markdown` 别名复用记录，同格式改名仍复用。
- 客户端按需加载文本阅读器及解析模块。解析结果保留在文件会话内，编辑回答不重新解析文件；切换文件只挂载当前阅读器。


2026-10-27 格式扩展验证：31 项阅读单元测试、35 项 Chromium 阅读回归全部通过（含 8 项新格式用例）；三端类型检查、生产构建通过，TanStack CF `/en` HTTP 200。详见 `tests/e2e/TEST-CATALOG.md`。浏览器走查与测试使用隔离 SQLite，不调用付费 AI。测试后按原有环境重建 Next，未改动 `.env`、PostgreSQL 或历史 JSON 数据。


### 文档图片和旧中文编码

- `libs/reading/images.ts` 统一管理图片类型、导入资源相对路径和可显示 URL。网络图片由客户端直接请求，使用 no-referrer，不由服务端代理。EPUB 仅展示 ZIP 内资源，不请求书内外部 URL；Markdown 允许 HTTP/HTTPS 与内嵌栅格 data 图片，拒绝脚本、任意 Blob 及 file URL。原始 HTML 仍不执行。
- `ReadableContent.assets` 仅保留被文档引用的图片字节。阅读器挂载时创建 Blob URL，切换/关闭/卸载时释放，刷新后从原 EPUB 或本机缓存重建；不向阅读记录数据库写入图片。
- Markdown 本地相对路径图片从用户显式选择的文件夹导入；只打开其中的 Markdown 文件。路径仅匹配所选文件，不访问任意本地文件。文件夹图片总量限制 100MiB。已有文档补导入图片时保留问答与进度。
- IndexedDB 现有文件记录增加可选 `path` / `resources`（路径、Blob、类型）；兼容旧缓存，无需数据库版本升级或服务端迁移。恢复仍先验证服务端归属，再解析和显示资源。上传 API 仅接收 Markdown 文本，图片保留本机。
- `text-viewer.tsx` 同步记录可见段落及屏幕偏移，ResizeObserver 在图片加载、失败占位或字号变化后补偿滚动；异步保存通知仍按动画帧合并。`reader-image.tsx` 提供图片失败提示及本地资源导入提示。
- 使用用户提供的《细说汉字》TXT 只读实测，GB18030 解码为 21,794 字符，无替换字符；未将书籍正文加入测试夹具或提交仓库。


2026-10-27 图片与编码验证：37 项单元测试、42 项 Chromium 阅读回归全部通过，图片失败定位专项重复 3 次通过；三端类型检查、生产构建通过，CF `/en` HTTP 200。按既定范围只扩展 Next 阅读器。测试未调用付费模型，未修改原 TXT 或原数据库配置；结束后恢复原有环境的 Next 构建。详见 `tests/e2e/TEST-CATALOG.md`。


### 文本阅读区手势缩放

`reader-gestures.ts` 是 PDF 与文本阅读器共用的原生手势控制器，旧 `pdf-gestures.ts` 保留兼容导出。TextViewer 使用 ref 同步读取/更新比例，处理 Ctrl+wheel、Safari gesture 与触屏双指，在边界仍 preventDefault，避免浏览器整页缩放；仅在正文滚动容器注册非 passive 监听，卸载时释放，普通滚轮、单指和阅读区外事件保留默认行为。正文 touch-action 为 pan-x pan-y，缩放仍复用字体比例及原有段落位置补偿和保存流程。

2026-10-27 验证：37 项阅读单元测试、45 项 Chromium 阅读回归通过，三端类型检查及构建通过。真实 Ctrl+wheel 在三种格式中只改变正文字体，页面比例和侧栏尺寸不变；Safari/触屏事件分支通过合成事件验证。无需数据库迁移或新增环境变量。

### 统一导入模型

第 1 步已加入不可变正文快照、来源元数据、解析器/模型版本、EPUB 表格单元格信息和快照引用。原格式及旧问答继续兼容。新增存储迁移与恢复机制见 [reading-import-model.md](./reading-import-model.md)。2026-10-29 验证：41 项阅读单元测试、47 项 Chromium 回归、三端类型检查/构建以及 CF 预览通过。

### DOCX 阅读

第 2 步开放 DOCX 正文、内嵌图片和表格，以及现有的完整问答/恢复流程。共享解析器和兼容边界见 [reading-import-model.md](./reading-import-model.md#第-2-步docx2026-10-29)。继续只扩展 Next 阅读器；Nuxt/TanStack 保持模板站范围。

2026-10-29 DOCX 验证：49 项阅读单元测试、52 项 Chromium 回归、三端 typecheck/build 与 CF HTTP 200 通过。DOCX 使用流式排版，正文、内嵌图片、表格和问答恢复可用，复杂 Word 打印布局不在支持范围。

### 网页阅读（第 3 步）

网址入口、Readability 正文提取、私有图片资源、不可变快照和重新抓取版本切换已接入现有 Next 阅读器。旧快照及问答继续按原身份保留。实现、迁移、网络限制与测试复现见 [reading-web.md](./reading-web.md)。

2026-10-29 网页验证：57 项单元测试、56 项完整 Chromium 回归及最终网页专项 4 项复验通过；三端 typecheck/build 与 CF HTTP 200 通过。当前 PostgreSQL 已应用 0005 增量迁移，SQLite 幂等升级保留旧记录。

### 浮动缩放与可折叠目录（2026-10-29）

Next 的 `text-viewer.tsx` 与 `pdf-viewer.tsx` 使用相同浮动缩放样式。文本按钮复用鼠标/中心锚点滚动补偿，不增加标题或目录工具栏。`reader-outline.tsx` 提供默认关闭的左侧栏：文本按已有不可变快照中的 heading 层级及 paragraph 导航，PDF 通过 `pdf-outline.ts` 异步读取书签、解析命名/直接目标和页索引，坏书签不阻止正文加载；书签限制 2000 项、20 层。目录不改写段落编号或引用。

标签栏固定 42px，标签顶部圆角、活动背景随文档阅读区变化，底部与正文对齐。保留 130px/90px 最大宽度，横向滚动条隐藏但滚动与键盘访问保留；手机端文件按钮保留名称和提示、显示图标。共享翻译补充缩放及章节展开/收起标签。阅读器继续仅在已授权的 Next 范围实现。

## 收藏问题关联文本高亮（2026-10-29）

ReadingCard 增加可选 sourceRanges（page/paragraph、渲染文本起止偏移、所选文字），通过既有 JSON 状态、自动保存、离线草稿与恢复流程持久化，无数据库迁移。生成请求发起时复制选区定位，避免请求期间改变选区导致问题定位漂移。原 sourceText/sourceReference 保留用于问答与引用兼容。

PDF 与流式文本阅读器共用 DOM Range 捕获及 CSS Custom Highlight 绘制。只根据 favorite=true 的卡片派生范围，closed 不影响高亮；重复范围合并，取消最后一个收藏才移除。按区域（PDF 页/文本段落）保存偏移，跨段保存多个范围；忽略按钮文字，重复文本优先按偏移定位。DOM Range 原位绘制，不重写 Markdown、链接、公式或 PDF.js 文本层；PDF 懒加载移除/重建文本层时重新定位，缩放由浏览器保持坐标一致。

旧卡片无 sourceRanges 时按页/段与 sourceText 匹配，并容忍换行/空白差异；旧数据无法区分同页段内完全相同的多处文字，默认匹配首处，不伪造精确历史定位。若原文不能匹配则不高亮错误位置。新定位属于原快照，重新抓取的新网页版本不继承旧版本问题。

高亮通过支持 Custom Highlight API 的现代浏览器绘制，样式规则在浏览器安装以兼容仓库 CSS 编译器。问答区不再重复显示选文预览，保留生成按钮及原有问题/答案操作；收藏标记与回到原文行为继续保留。

2026-10-29 外观调整：持久高亮改为 rgba(255,232,128,.28) 的淡黄色；PDF 与文本阅读器的问题定位标记统一读取 EN/ZH markerSymbol（Q）。卡片收藏按钮保持心形，定位与持久化逻辑不变。


### 选文操作与单次 AI 回答（2026-10-30）

Next 阅读器的选文菜单统一提供标记、提问、被提问。独立标记保存在文档 state.marks，包含 UUID、原文、页/段和精确 sourceRanges；旧 JSON 无此字段仍可读取。CSS Custom Highlight 的绿色标记优先于淡黄色问题收藏高亮。菜单在滚动、切换、外部点击或 Escape 时关闭，支持键盘导航及视口边缘定位。

主动问题使用可选 mode: ask，允许空问题草稿；旧练习卡片仍要求非空问题。POST /api/reading/answer 只接收 documentId/cardId，服务端按当前所有者读取已保存卡片，校验问题、原文及尚未回答。共享 answer.server 服务复用现有 LLM/OpenAI 环境配置，限制超时、所有者并发和全局并发，无模型配置或供应商失败时返回明确错误，不回退模拟答案。沿用阅读器现有免费 AI 路径，无新增计费或环境变量。

客户端先完成自动保存，再请求回答，成功后通过既有版本冲突保护持久化答案；不新增追问。关闭文档、销毁工作区或重新加载远端状态会中止请求，迟到结果不会写入其他文档。读取和写入继续采用已有账户/访客所有权及同源校验；密钥仅在服务端使用。无需数据库迁移。


主动提问以选文为背景并允许使用模型已有知识，提示词要求先给结论、默认 2～5 句，不确定时说明，不编造来源；输出预算为 1024 tokens。现有 Chat Completions 路径未配置搜索工具，不声称联网核实，实时问题需说明限制。练习题生成规则不变。


主动提问卡片使用独立 manual-question-card 样式，问题右对齐、答案左对齐。答案采用 react-markdown 与 remark-gfm 渲染，skipHtml 禁止原始 HTML，沿用默认安全 URL 转换；外链使用 noopener/noreferrer，图片仅显示替代文字，表格与代码限制在气泡内滚动。回答仍以 Markdown 原文保存，旧答案无需迁移；练习卡片的参考答案也复用 ReadingMarkdown 安全渲染组件。


练习生成逻辑置于 libs/reading/questions.server.ts，Next API 负责校验与同源写入检查。提示词明确问题及参考答案均仅依据选文，不能要求外部事实或个人经历；无模型配置时的兜底第三题也限定为选文关系，参考答案仍为选文本身。主动提问可使用模型已有知识的规则不变。练习卡片采用左侧问题/参考气泡、右侧用户答案气泡，保留原有输入、提交、收藏、显示参考和定位行为，无数据结构变更。


练习答案使用 AnswerInput，通过内容 scrollHeight 和当前行高将高度限制为一至五行；ResizeObserver 在宽度变化时重新测量，字体加载完成与值恢复时同步调整。占位文字继承统一字体、字号和行高，禁用手动拉伸，超过五行启用内部滚动。


卡片定位携带全部 sourceRanges，缺少偏移时按 sourceText 回退。阅读器用独立 reading-focus Custom Highlight（高于手动标记与收藏高亮）显示全部匹配范围，首次匹配到首个选区时滚动到具体文本位置；PDF 懒加载重建后通过 MutationObserver 重新绘制。重复点击使用 request 序号重新定位，离开文档后清理，不写入文档状态。练习定位操作移到收藏右侧，参考答案不再嵌入定位信息；主动提问新草稿 favorite=false，成功写入答案时 favorite=true，失败不改变收藏。旧数据不作批量改写。


收藏范围通过临时视觉 mode 区分：ask 为浅黄，旧无 mode 练习为浅蓝；reading-question 保留合并范围供计数，reading-ask/reading-quiz 分别绘制分类颜色。标记携带同样模式，PDF 同位置标记沿页边纵向避让。高亮半透明，保证 PDF 底层字形可读；手动标记与当前 focus/原生选区浅绿，focus 优先级最高。无需改写历史卡片。答案继续使用 GFM 自动链接和安全 Markdown 链接，target=_blank，noopener/noreferrer。


问题标记复用保存选区及旧文本回退，sourceStartRect 返回首个可见文字矩形，useSourceMarkerPositions 将其转换为定位父元素坐标。标记绝对定位在选文上沿，不拆分/插入正文文本节点；MutationObserver、ResizeObserver 和字体加载事件触发合并帧测量，支持 PDF 懒加载与文本 zoom。高亮 alpha 降至浅黄/浅蓝 .16、绿色 .2，多个锚点标记在起点附近避让。


标记通过 is-open 与 aria-expanded 同步 card.closed，显示时使用类型色实心/加粗 Q，关闭时透明/虚线描边。保留既有锚点尺寸和位置；操作名称按状态使用打开或关闭卡片文案，收藏派生高亮不受卡片显示状态影响。
