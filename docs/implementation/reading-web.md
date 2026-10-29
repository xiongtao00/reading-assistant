# 网页阅读（第 3 步）

范围：共享模型/服务和 Next 阅读器。原 PDF、EPUB、Markdown、TXT、DOCX 流程保持兼容；Nuxt/TanStack 按已授权范围保持模板站。此功能读取公开 HTTP(S) 文章，无浏览器脚本执行、登录 Cookie 或付费墙绕过。

## 导入、快照与版本

“打开文件”旁的“打开网页”按钮弹出模态网址输入框；确认或回车后关闭弹窗并打开网页 tab，取消/Esc 不触发请求。输入框不常驻页面。弹窗提交到 `POST /api/reading/web`：

```json
{ "url": "https://example.com/article" }
```

首次导入抓取文章，linkedom 在服务端解析 HTML；GitHub blob Markdown 页面优先使用显式 `article.markdown-body`，其余页面使用 Mozilla Readability 提取标题/正文，然后转成现有安全 `ReadableContent`（段落、标题、列表、表格及图片引用）。不向客户端发送可执行网页 HTML。网页标签左侧刷新按钮重新抓取对应标签，支持后台标签；右键或 Shift+F10 打开“网页选项”对话框，提供最终原网址链接、输入网址、快照时间及历史版本。文件栏不再显示“…”按钮，不占独立来源行。打开网页期间只保留控件忙碌状态，不在提问区显示读取进度文字，原有卡片或选文空态保留。

同一所有者再次打开相同规范化网址时，读取最近检查的已有快照，不自动联网。`POST /api/reading/web` 传 `{ "documentId": "..." }` 才重新抓取；服务端从该所有者的旧快照解析源网址，不信任客户端替换 URL。响应为 `{ document, snapshot, versions, unchanged, scope }`；纯读取缓存的响应另带 `cached: true`，不声称远端网页内容未变化。

文档身份包含规范化输入网址、最终网址、正文块、标题和实际图片内容哈希；忽略来源 HTML 的无关布局/脚本变化及抓取时间。内容未变复用原记录；内容变化使用新文档身份与空问答状态，旧快照和问答保留，通过标签页/历史版本切换。与某历史内容完全相同则复用该历史身份，不复制问答。source 包含 url/finalUrl/fetchedAt/fingerprint，首次新版本可带 previousDocumentId；引用仍绑定 snapshotId + 稳定 blockId/paragraph。

`reading_web_page` 只存版本索引（documentId/url/fetchedAt/checkedAt），checkedAt 用于记住最近抓取到的内容，不改写原快照时间。界面历史列表返回最近 100 个版本；更早的数据仍保存在数据库。问答/位置/比例沿用独立 CAS 自动保存，重新抓取前先保存旧版本，保存失败时阻止重新抓取。

## 图片

相对 URL、base、常见懒加载 data-src/data-original/data-lazy-src 和 srcset 按最终网址解析。正文中的图片不会由浏览器请求来源站点；服务器按同样的 URL/DNS 安全边界抓取，检查文件签名或清理 SVG。

支持 PNG/JPEG/GIF/WebP/AVIF 与清理后的 SVG。SVG 移除脚本、foreignObject、样式、事件、动画和非本地资源引用。图片以原 URL 的 SHA-256 作为快照资源 key；binary 的 SHA-256 用于版本身份。下载失败或超出资源限制时显示已有失败占位，不丢弃正文。重新抓取同一图片失败时，可继续使用上一版本的已保存图片。

图片二进制以 base64 存在独立 `reading_web_image`，正文快照仍只保存资源描述，无大图片状态混入问答 autosave。`GET /api/reading/documents/:id/images/:key` 每次校验所有者，设置正确 Content-Type、private/no-store、nosniff 和 CSP sandbox。客户端读取这些私有接口后创建 Blob URL，关闭/切换时由既有 TextViewer 释放。

IndexedDB 沿用现有文件缓存结构，用 `application/x-reading-web` 类型的轻量指针文件和可选资源 Blob 缓存。恢复先验证服务器文档所有权，再显示快照正文/缓存图片；图片缓存缺失可从服务器补齐。新浏览器使用同一身份输入原网址也可打开已保存文章和图片。浏览器缓存不可用时保留现有警告，服务器快照仍保存。

## 网络边界与限制

- 只允许不含账号密码的 HTTP(S) URL，长度至多 4096，允许默认端口/80/443。移除 fragment，规范化域名。
- 使用 ipaddr.js 拒绝回环、内网、链路本地、CGNAT、云元数据、组播和特殊/保留地址（含映射 IPv6）。拒绝 localhost 与常见内网域名。
- 每跳重新验证 DNS 的所有结果，全部必须是公网；实际 HTTP/HTTPS 连接固定到验证过的地址，保留原 Host/TLS 证书校验，禁止二次 DNS 解析引发重绑定。最多 4 次跳转，图片也遵循同一规则。
- 不转发用户 Cookie、Authorization、Referer；不保存或重放来源 Set-Cookie。不运行来源脚本或加载其 CSS、iframe、对象/表单。
- HTML 最多 5MiB，DOM 至多 6 万元素；正文沿用 200 万字符、2 万块上限。支持 gzip/deflate/Brotli，压缩输入及解压输出都受大小上限约束。
- 最多抓取 32 张图片，每张 8MiB，总计 32MiB，按正文顺序确定资源预算、最多 4 路下载；HTML 请求含 DNS/重定向限时 10 秒，图片 8 秒，整次网络抓取 45 秒。图片超时或网络失败时，在总时限内重试一次；不可用图片不会让正文失败。
- 每个运行进程同时最多 4 次网页导入，每个所有者一次；不是跨进程的分布式限流。请求体流式读取限制 8KiB。
- 爬取失败、超时、非 HTML、无正文/强 JS 页面、地址被拒绝分别返回翻译过的提示。失败不切换或清空当前阅读。图片/历史/重新抓取接口均校验账户或访客归属，同源写保护与现有 API 一致。

动态渲染、需要登录/订阅或有反爬限制的站点可能无法提取。正文以阅读排版显示，不复刻原网页布局，外链/音视频及背景图片不作归档。网址参数被原样保存在该用户的来源元数据中；不要把含私密访问凭证的网址分享给他人。

## 数据库升级

PG 与 SQLite/D1 新增 `0005_reading_web.sql`，只建表和索引，不改写原文档/问答。通过 db:push 初始化的旧安装可重复执行：

```bash
node scripts/setup-reading-storage.mjs
```

脚本在现有配置选择的数据库内事务执行 0003/0004/0005。迁移管理安装沿用原有 db:migrate；D1 使用 Wrangler 应用 SQLite 迁移。现有 PostgreSQL 已应用本次增量升级，SQLite 重复执行并保留既有记录已验证。

依赖：@mozilla/readability 0.6.0、linkedom 0.18.14、ipaddr.js 2.5.0，均锁定于 pnpm-lock。核心实现分布在 web-network.server.ts（网络）、web-parser.server.ts（正文安全模型）、web-service.server.ts（版本/资源），API 为薄适配器。没有新增 AI 调用、模型配置或计费路径。

## 验证与复现

使用独立 SQLite 和端口，浏览器 AI 返回使用替身。网页来源测试通过两个显式测试文件实现：

```bash
node tests/e2e/fixtures/reading-web-server.cjs
NODE_OPTIONS=--require="$PWD/tests/e2e/fixtures/reading-web-preload.cjs" \
  DB_DIALECT=sqlite SQLITE_DB_PATH=/private/tmp/reading-web-e2e.sqlite \
  pnpm --filter @tinyship/next-app exec next start --hostname 127.0.0.1 --port 7002
E2E_SKIP_CLEANUP=true E2E_BASE_URL=http://localhost:7002 \
  pnpm exec playwright test --config=tests/e2e/playwright.config.ts reading-web.spec.ts
```

预先应用隔离数据库 schema 并使用相同环境变量 build Next。preload 仅存在于测试 Node 进程：虚构 `.reading.test` DNS 返回公网地址，HTTP 传输显式路由到本地 7004 来源夹具；应用中的生产 URL/DNS 检查保持启用。产品无测试域名白名单、无内网绕过配置，普通启动不加载该 preload。正常运行使用原有环境重新 build，不设置 NODE_OPTIONS。

参考：[Readability 安全边界](https://github.com/mozilla/readability/blob/main/README.md#security)、[Node HTTP 请求](https://nodejs.org/api/http.html)、[linkedom](https://github.com/WebReflection/linkedom)。另已实测真实公开 example.com 的 DNS/HTTPS 抓取。

2026-10-29 入口调整验证：网页地址不再常驻，文件按钮旁提供原生模态弹窗；确认/回车新增 tab，取消/Esc 无请求并恢复焦点。完整 Chromium 回归 57/57，三端 typecheck/build 通过。

## 公式与缩放

网页提取前保留 GitHub math-renderer、KaTeX/MathML TeX annotation 和 MathJax math/tex 的公式源码，去掉重复渲染副本。客户端使用本地 KaTeX 渲染行内/块级 TeX（含 Markdown），禁用 trust 并限制宏展开和尺寸；无法渲染的公式保留源码。没有 TeX 源码的任意 MathML 暂不转换。

文本阅读器保持基础排版宽度，使用阅读区内 CSS zoom 同步缩放文字、图片和表格。手势位置对应的内容坐标通过双轴滚动补偿，工具栏操作使用阅读区中心。滚动边界可能限制补偿范围。标签最大宽度桌面 130px、窄屏 90px。

旧快照保持不可变；重新抓取后才会归档此前遗漏的公式和图片，旧问答仍归属原快照。

## GitHub Markdown 标题保留（2026-10-29）

GitHub 的短 `div.markdown-heading` 包装会被通用 Readability 启发式误删。仅对 `github.com/<owner>/<repo>/blob/...` 中显式的 `article.markdown-body` 使用直接正文提取，仍经过现有危险节点移除、图片规范化和安全块转换，其他域名/路径仍使用 Readability。测试用实际 Agentic-RL HTML 核对：33 个标题全部保留，原 519 个非标题块文字逐项一致，18 张图片引用不变。旧快照不覆盖；标签刷新会按现有规则创建完整版本并保留旧问答。

## 刷新期间的标签切换

WorkspaceView 的 `refreshingId` 明确标识本次重新抓取的文档，刷新状态与全局操作锁保持区分。重新抓取期间 `select` 及 tab 按钮允许切换，但保持其他互斥操作限制。每次实际切换增加选择版本；`showWeb` 在已有文档分支及异步图片/文件缓存完成后重新判断是否可激活结果：只有用户一直停留在原刷新标签上才激活新版本，后台刷新或切换过的场景都保留当前选择。失败和未变化分支同样不覆盖当前标签，缓存的 activeId 也保持一致。

## 加载标签、取消与特殊来源（2026-10-29）

本地文件与网址入口同步创建临时标签，读取、失败和取消状态属于该标签的阅读区；问答区只显示问答相关状态。失败或取消可在原标签重试，关闭后移除临时状态。临时标签不持久化，完成导入后才进入文档恢复列表。多文件批量读取的停止操作同时停止本批次尚未完成的标签。

刷新按钮在请求期间变为停止按钮，AbortController 同时取消浏览器请求和图片读取，服务端组合 request.signal 与既有超时信号并传递到公开网页抓取及图片下载。工作区操作令牌阻止迟到结果写入当前 UI；服务端取消检查阻止取消抓取生成新快照。刷新失败显示在来源文档阅读区，取消保留已有正文和问答，切换标签不抢回焦点。

GitHub blob 页面优先读取其内嵌 JSON 中的原 Markdown，用 remark-math 保留 TeX，公式整体转换为单个内容块，避免实体字符与 DOM 文本节点拆分破坏对齐公式。所有生成 HTML 仍经过现有清理和安全块转换；相对图片使用 rawBlobUrl 解析。实际 Agentic-RL 页面得到 556 块、33 标题、18 张图片、128 处公式，浏览器 KaTeX 错误数为 0。旧快照需刷新以应用修复。

仅对 news.sina.cn/zt_d/ 专题读取页面提供的 window.SM JSON；使用有界 JSON 扫描，不执行脚本。保留初始数据的专题/栏目标题、新闻标题、链接、摘要和图片，内容仍受通用公开 URL、元素数量和图片预算限制。不额外抓取新闻全文或后续分页；不含可提取正文的其他动态站点仍可能返回无正文错误。

## 网页正文链接（2026-10-29）

段落链接以安全的绝对 HTTP/HTTPS URL 和文本区间保存在快照中，保留段落编号及原文；标题链接继续复用 link 字段。Next 文本阅读器只在网页模式拦截正文链接的点击（含键盘触发），交给现有 openWeb 流程，立即新增加载标签。已打开的 sourceUrl/finalUrl 直接切换已有标签；外部原网页菜单和本地文件链接行为保持不变。既有快照中丢失的段落链接需重新抓取后恢复。

## 中文站点兼容与访问限制（2026-10-29）

网页 GET 使用常规浏览器 User-Agent 与 Accept-Language，保留 DNS 固定、公网地址、重定向、字节上限和取消检查。HTTP 401/403/429 归一为 access_restricted，并在来源加载标签显示翻译后的访问限制提示。微信公众号验证路径及没有正文容器的“环境异常/完成验证”页面同样拒绝导入，不保存验证页为正文。

mp.weixin.qq.com 已提供 #js_content 时，仅抽取该容器及 #activity-name 标题，清除正文根节点初始 hidden/aria-hidden/visibility 样式，继续经过通用危险节点清理、懒加载图片转换和安全块流水线，不执行网站脚本。普通站点 DOM 遍历显式跳过注释等非 Element/Text 节点，修复新浪新闻含注释时 hasAttribute 异常。

实测用户给定链接：微信导入 HTTP 200，165 内容块、27 张归档图片；新浪新闻 HTTP 200，10 内容块、3 张归档图片。知乎返回 HTTP 403，产品返回 access_restricted；并未声称已绕过站点限制。微信也可能随服务端 IP/请求时机返回验证页，浏览器完成验证不一定能授权独立的服务器请求。无登录凭据转发、无验证绕过或第三方抓取服务。

## 较大网页动图（2026-10-29）

单图上限提升到 8MiB，整页归档图片上限提升到 32MiB，其他数量/并发/超时限制保持不变。GIF 原始字节直接归档并以 image/gif Blob 显示，不转换为静态帧。修复微信示例中约 7.2MB、4.3MB、3.5MB 的三张 GIF 因旧 2MiB 限制被丢弃的问题；真实页面重新导入保存全部 30 张图片（修复前 27 张）。旧快照不可变，需刷新生成包含动图的新版本；旧版本与问答保留。

## 网址协议补全（2026-10-29）

用户网址输入通过共享 completeWebUrl 去除首尾空白，无协议默认 HTTPS，显式协议不改写，// 地址补 https:。客户端采用 text/inputMode=url，提交前验证 HTTP/HTTPS 地址格式，错误仍留在弹窗并使用现有翻译提示。服务端仅在首次用户网址入口使用同一补全函数，之后仍调用 normalizeWebUrl 和 DNS 安全验证；图片相对路径解析、重定向校验不使用用户输入补全。路径和查询参数保留。

## 微信文章视频（2026-10-29）

微信 video_iframe/mp-video 转为稳定的视频元数据（provider/id/aspectRatio/封面图片引用），保留正文与表格单元格中的位置。删除任意 iframe/脚本的安全清理保持启用；签名 MP4 地址不进入快照。独立视频块不占段落编号，避免已有文字引用和高亮定位漂移。表格视频跟随单元格保存。

阅读器先显示封面与播放按钮，点击后使用原生 video controls/playsInline，通过 GET /api/reading/documents/:id/videos/:vid 读取媒体。接口校验账户或访客、同源访问、文档归属和快照中视频成员关系。共享服务只从原微信文章读取有界 literal 视频记录，解码字符串转义与实体，不运行 JS；只接受 mpvideo.qpic.cn 的 MP4 URL，并使用既有固定 DNS/公网重定向检查抓取。媒体请求携带固定微信 Referer，不转发用户登录 Cookie、Authorization 或任意请求头。

代理单次最多返回 2MiB 的有效 Range，校验上游 Content-Range 和 video/mp4 类型，支持浏览器续传、进度跳转和请求中断，不整段缓冲或归档大视频。有效签名仅在进程内按所有者/文档/视频缓存 2 分钟、最多 100 项；上游访问受限或失效时重新获取一次。单所有者最多 4 个、进程最多 16 个并发请求；超时沿用公开请求预算。相关限值在 config/reading.ts。权限不符 404、跨站 403、无效 Range 416、繁忙 429；失败可在原播放器重试，正文继续可读。

用户示例实测：5 处视频、4 个独立 ID，包含表格内 2 处；首个视频 HTTP 206，1080×1920、约 6.25 秒，浏览器播放时间前进且可跳至末尾附近。视频依赖来源站在线可用，不属于离线快照备份；其他视频供应商、付费/登录视频和任意 iframe 暂不支持。旧快照须重新抓取才能补齐视频位置。
