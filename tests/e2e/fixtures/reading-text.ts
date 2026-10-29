import { zipSync, strToU8 } from 'fflate';
export function readingEpub(title = 'Reading EPUB') {
  const files = {
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
    'OPS/book.opf': `<package><metadata><dc:title xmlns:dc="urn:dc">${title}</dc:title></metadata><manifest><item id="one" href="chapter-one.xhtml" media-type="application/xhtml+xml"/><item id="two" href="chapter-two.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>`,
    'OPS/chapter-two.xhtml': '<html><body><h1>第二章：复习</h1><p>主动回忆和间隔复习能帮助我们发现理解中的空白，并重新建立与原文的联系。</p></body></html>',
    'OPS/chapter-one.xhtml': `<html><head><title>Not body text</title></head><body><h1>第一章：阅读</h1>${Array.from({ length: 25 }, (_, i) => `<p>第 ${i + 1} 段。阅读不是简单地记住文字，而是通过主动回忆和自己的表达来检验理解。这里是属于第一章的阅读内容。</p>`).join('')}<p>短句。</p><script>window.__readingInjected = true</script><img src="https://example.invalid/tracker.png"/><nav>EPUB 导航不应出现在正文</nav></body></html>`,
    'OPS/nav.xhtml': '<html><body><p>Not part of the spine</p></body></html>',
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]))));
}
export function readingMarkdown(title = 'Markdown reading') {
  return Buffer.from(`# ${title}\n\nA **careful reader** recalls the main idea and checks the evidence before continuing to the next section.\n\n- Recall the idea\n- Explain the evidence\n\n> Read actively and check your understanding.\n\n\`\`\`js\nconst recall = true;\n\`\`\`\n\n<script>window.__readingInjected = true</script>\n\n![External image](https://example.invalid/tracker.png)\n\n${Array.from({ length: 30 }, (_, i) => `## Section ${i + 1}\n\nParagraph ${i + 1}: Active recall reveals gaps in understanding. Explaining ideas in your own words helps connect evidence with conclusions.\n\n`).join('')}`);
}
export function readingTxt(title = 'TXT reading') {
  return Buffer.from(`${title}\n第二行保留换行\n\n${Array.from({ length: 45 }, (_, i) => `第 ${i + 1} 段。主动阅读需要用自己的话回答问题，并且回到原文检查证据。认真阅读不只是浏览文字，也包括发现自己尚未理解的部分。`).join('\n\n')}\n\n<script>window.__readingInjected = true</script>`);
}
