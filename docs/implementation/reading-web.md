# 网页阅读（第 3 步）

范围：共享模型/服务和 Next 阅读器。原 PDF、EPUB、Markdown、TXT、DOCX 流程保持兼容；Nuxt/TanStack 按已授权范围保持模板站。此功能读取公开 HTTP(S) 文章，无浏览器脚本执行、登录 Cookie 或付费墙绕过。

## 导入、快照与版本

“打开文件”旁的“打开网页”按钮弹出模态网址输入框；确认或回车后关闭弹窗并打开网页 tab，取消/Esc 不触发请求。输入框不常驻页面。弹窗提交到 `POST /api/reading/web`：

```json
{ "url": "https://example.com/article" }
```

首次导入抓取文章，Mozilla Readability + linkedom 在服务端提取标题/正文，然后转成现有安全 `ReadableContent`（段落、标题、列表、表格及图片引用）。不向客户端发送可执行网页 HTML。文件栏的“网页选项”折叠菜单提供最终原网址链接、输入网址、快照时间、重新抓取及历史版本；默认关闭，不占独立来源行。打开网页期间只保留控件忙碌状态，不在提问区显示读取进度文字，原有卡片或选文空态保留。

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
- 最多抓取 32 张图片，每张 2MiB，总计 12MiB，按正文顺序确定资源预算、最多 4 路下载；HTML 请求含 DNS/重定向限时 10 秒，图片 8 秒，整次网络抓取 45 秒。图片超时或网络失败时，在总时限内重试一次；不可用图片不会让正文失败。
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
