import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readingEpub } from './reading-text';
export const inlinePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9S0AAAAASUVORK5CYII=';
export const readingIllustration = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180"><rect width="480" height="180" rx="8" fill="#e4eedf"/><circle cx="95" cy="90" r="45" fill="#7caa87"/><path d="M180 65h220M180 90h180M180 115h200" stroke="#49775b" stroke-width="8"/><text x="240" y="157" text-anchor="middle" fill="#315a49" font-family="serif" font-size="16">Reading illustration</text></svg>';
export function readingImageEpub(title = 'Illustrated EPUB') {
  const files = unzipSync(readingEpub(title));
  const chapter = strFromU8(files['OPS/chapter-one.xhtml']);
  files['OPS/chapter-one.xhtml'] = strToU8(chapter.replace('</h1>', '</h1><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="images/cover.svg"/></svg>').replace('<p>短句。</p>', '<p>短句。<img src="images/cover.svg" alt="书内插图" width="480" height="180"/></p><img src="images/missing.png" alt="缺失图片"/>'));
  files['OPS/images/cover.svg'] = strToU8(readingIllustration);
  files['OPS/book.opf'] = strToU8(strFromU8(files['OPS/book.opf']).replace('</manifest>', '<item id="picture" href="images/cover.svg" media-type="image/svg+xml"/></manifest>'));
  return Buffer.from(zipSync(files));
}
export function readingImageMarkdown(title = 'Illustrated Markdown', src = 'https://reading-images.invalid/diagram.svg') {
  return Buffer.from(`# ${title}\n\n![Network illustration](${src})\n\nA careful reader recalls the main idea and checks the evidence before continuing.\n\n![Inline illustration](${inlinePng})\n\n${Array.from({ length: 35 }, (_, index) => `## Chapter ${index + 1}\n\nReading passage ${index + 1}: Active recall helps connect a claim with its evidence. Explain the idea in your own words and check it against the source.\n\n`).join('')}`);
}
