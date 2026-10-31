# 统一阅读导入模型（第 1 步）

第 1 步范围：共享导入模型及 Next 阅读器。PDF、EPUB、Markdown（含 .markdown）、TXT 的入口保持不变；当时未开放新格式；DOCX 已在下文第 2 步接入，DOC/MOBI 尚未开放，网页抓取见第 3 步说明。Nuxt/TanStack 仅保留兼容范围，不实现重复阅读器。

## 数据与职责

- `libs/reading/import-model.ts`：模型版本 1、文件/未来网页来源类型、快照摘要、版本化引用。
- `libs/reading/import-parser.server.ts`：现有四种格式到 `ReadableContent` 的服务器适配器；PDF 子进程抽取保留原 id/page。
- `libs/reading/text-parser.ts`：通用正文块、图片和 EPUB 表格行。每行保留原 `p-N`/paragraph/text，同时增加 table id、cells、header、colSpan、rowSpan，避免旧问答错位。沿用旧 EPUB 对 thead/tfoot 的段落划分；当前不会将这两类容器重新拆行。Markdown 保持原 CommonMark 分块，尚未启用 GFM 表格重分段。
- `libs/reading/imports.ts`：所有者校验、内容限制和快照写入；`reading_import_snapshot` 以 document_id 为主键，首次写入后不可覆盖。并发打开使用冲突忽略，读取胜出的快照。
- `reading_document.state` 继续只保存问答和阅读状态，CAS revision 不受快照补齐影响。

快照包括来源名称、格式、文件 SHA-256、媒体类型、字节数、规范化正文、资源描述及 SHA-256、parser id/version、modelVersion、创建时间。snapshotId 对导入内容及元数据计算 SHA-256（不包含创建时间）。不保存图片二进制或本地绝对路径；EPUB 图片由原文件恢复，Markdown 本地图片继续使用文件夹导入及 IndexedDB 缓存，网络图片保留原 URL。

当前每个文件身份只有一个不可变快照。不同内容继续按文件指纹生成不同文档身份。未来网页刷新需要显式创建新文档版本并关联历史；当前没有覆盖快照或重新解析升级的接口。

## API 与恢复

`POST /api/reading/parse` 返回 `{ status, document, snapshot, scope }`。已有快照直接复用，不因重命名或解析器升级改写。旧文档在重新打开原文件时补齐快照；卡片和 revision 原样保留。

`GET /api/reading/documents/:id` 返回小型 `document.import` 摘要；传 `?snapshot=1` 才额外读取完整快照。所有访问均使用现有账户/签名访客身份。其他所有者得到 404。

客户端恢复继续要求 IndexedDB 原文件与服务器文档权限。正文以持久化快照为准；TXT/Markdown 无需重跑正文解析，EPUB 解析仅用于恢复图片资源。无法重新解析 EPUB 时保留快照正文，缺失图片沿用现有占位体验。

新卡片的可选 `sourceReference` 包含 snapshotId 和 locator：PDF 为 page/top，文本为 blockId/paragraph/可选 href。PUT 检查引用属于该文档的快照且定位存在，否则 400 `invalid_reference`；旧卡片无此字段仍可完整读写。界面保留 page/top 导航，与冻结的段落编号一致。

## 升级

新增 PG / SQLite（兼容 D1）迁移 `0004_reading_imports.sql`，不改写已有表或状态。已有通过 db:push 初始化的安装可运行：

```bash
node scripts/setup-reading-storage.mjs
```

脚本按现有 `.env.local` / `.env` 选择数据库，事务内依次执行幂等的 0003、0004；不会切换数据库或清空记录。使用迁移历史的生产环境按原有 db:migrate 流程应用。D1 通过 Wrangler 应用 SQLite 迁移。

## 第 2 步：DOCX（2026-10-29）

DOCX 已接入第 1 步模型。`config/reading.ts` 开放 `.docx`，共享 `libs/reading/docx-parser.ts` 使用现有 fflate/htmlparser2 依赖解析 OOXML；服务器和客户端复用同一适配器，无新增依赖、环境变量或数据库迁移。`content.ts` 提取原有类型、错误及段落编号逻辑，`text-parser.ts` 保持兼容导出。

解析根关系寻找正文部件，按包关系解析 styles、numbering、image，支持段落标题、常用项目符号/数字列表（含样式继承）、换行/制表符、DrawingML/VML 内嵌图片。支持常用 PNG/JPEG/GIF/WebP/SVG 等浏览器图片；提取高度/宽度及替代文本；相同资源去重。表格保持每行一个稳定段落，读取 tblHeader、gridSpan、vMerge；合并延续单元格不重复显示，单元格图片通过可选 `cells[].images` 在同一表格内渲染。此字段对旧快照是可选的。

DOCX 文件身份使用独立格式命名空间，不更改 PDF/EPUB/Markdown/TXT 的现有身份。规范化模型/解析器版本仍为 1；本次为 DOCX 首个适配器 `reading-docx` v1。原文引用采用 snapshotId + blockId/paragraph，继续复用问答、CAS 自动保存、所有者权限与现有 AI API，不新增 AI 调用或计费路径。

恢复时正文取快照，仅重新解析原 DOCX 以还原图片资源；`reading-asset:` 只映射到阅读器拥有的 Blob URL，不直接访问文件系统。资源清单保留哈希和尺寸，不写入图片二进制。普通打开、IndexedDB 恢复、重命名和多文件切换沿用现有机制。

安全与边界：上传上限 50MiB、总声明解压上限 100MiB、正文 200 万字符/2 万块；无外部关系请求，不执行对象/宏/原始 HTML，拒绝 DTD/entity 声明，忽略删除/隐藏文字和字段指令。损坏包使用 invalid_file，空白使用 no_text，超限使用 text_too_large。只有 DOCX 被开放，DOC/DOCM/MOBI/网页仍不接受。流式排版不复制 Word 纸张布局，复杂编号格式/多级重启、页眉页脚、脚注、图表及嵌套表格网格尚不支持；嵌套表格文字保留。

实现参考：[WordprocessingML 表格](https://learn.microsoft.com/en-us/office/open-xml/word/how-to-insert-a-table-into-a-word-processing-document)、[OOXML 图片及关系](https://learn.microsoft.com/en-us/office/dev/add-ins/word/create-better-add-ins-for-word-with-office-open-xml)。测试还使用独立 python-docx 库读取测试夹具，并用该库实际生成带图片及合并表格的 DOCX 交叉验证解析器；临时文档位于 /private/tmp，未将用户文档加入仓库。

## 第 3 步：网页阅读

网页来源现已接入，正文/图片快照及重新抓取使用独立内容身份和版本索引，不改写旧问答。详见 [reading-web.md](./reading-web.md)。


## 本地内容版本与逻辑身份（2026-10-31）

本节替代早期“不同内容按指纹生成文档身份”的描述。新导入不以指纹作为 ID；SHA-256 只用于校验字节是否相同。存储记录 `ReadingDocument.id` 保持既有 64 位十六进制格式，每个内容版本使用独立记录及不可变快照。`state.identity.documentId` 是跨版本稳定的逻辑身份，`state.identity.contentVersionId` 是该内容版本的 UUID，`previousRecordId` 记录上一个存储记录。旧状态无此字段仍可读取，旧客户端保存时服务端保留已有身份；禁止修改已登记身份。云端版本表复用该版本 UUID。

设置中的“导入新内容版本”只接受同格式、不同字节的本地原文件。界面预览引用匹配，用户选择后建立新记录并保留旧标签页、旧原文及旧成果。只有能在旧快照验证、在新快照唯一精确匹配的文本摘录可以复制；复制后生成新的卡片/标记 ID 及新版引用。重复、删除、无效的摘录不复制，PDF 坐标不跨版本迁移。未迁移成果仍能在旧版本查看。现支持利用相邻上下文区分重复的精确摘录，以及在新版文字/PDF 中人工选区重定位，细则见下文。

新版无论全局默认或旧版同步方式如何，均以仅本机模式创建。原文件写入 IndexedDB、身份/快照及工作区持久化成功后才显示新版；存储失败保留旧版及迁移预览，不上传正文或成果。

同字节文件采用云端候选时，客户端重新验证原文件指纹，按目标记录构建快照；若云端已有不同快照，需验证相同解析器及块内容后复用云端快照。先重绑本机引用，再合并成果，持久化新缓存和工作区并创建独立自动保存队列。冲突对象分配新 ID 保留双方。关联期间禁止改写本机成果，过期响应不能修改已关闭或切换账号的工作区。


## 上下文辅助与人工重定位（2026-10-31）

重复的精确摘录可使用旧版已验证选区前后各最多 48 字的上下文辅助定位。只在最佳候选至少匹配 16 个非空白字符、领先其他候选至少 8 个字符时提出匹配；弱上下文、并列候选、超多重复或顺序颠倒的多段引文仍不自动迁移。用户仍须确认，不用文件名、段落相对顺序或近似字面相似度替代证据。

迁移审阅器可打开尚未保存的新版原文，用户为每个卡片/标记重新选择新版文字，再明确确认。文字选区逐段校验内容与偏移；PDF 选区按新版页面文本校验，使用新选区页码、位置及范围，绝不沿用旧 PDF 坐标。无文本的扫描 PDF 无法通过此路径重定位，不暗示提供 OCR。

复制结果的 `relocatedFrom` 包含前版存储记录、快照、成果 ID、旧摘录及迁移方式（exact/context/manual）。新成果保留原问题、答案、收藏等字段，`sourceText` 和引用改为经确认的新版选区。卡片提供旧引文的可展开来源说明；人工重定位明确提示问题与答案未重新生成，需对照新版复核。旧成果不被修改，来源记录可沿前版继续追溯。

审阅器及正文查看器按需加载，临时原文件 Blob URL 在替换、取消、完成、关闭或账号释放时撤销。人工选区仅属于当前审阅会话；持久化失败保留源文档和预览，取消不创建新版。新版本和来源信息保持仅本机，除非用户另外启用同步。
