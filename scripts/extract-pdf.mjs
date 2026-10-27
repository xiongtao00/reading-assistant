import { pathToFileURL } from "node:url";
import { format } from "node:util";
// stdout is the JSON protocol consumed by the upload route.
console.log = console.warn = (...values) => process.stderr.write(`${format(...values)}\n`);
const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const input = Buffer.concat(chunks);
pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(new URL("../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).pathname).href;
const document = await pdfjs.getDocument({ data: new Uint8Array(input), verbosity: pdfjs.VerbosityLevel.ERRORS }).promise;
const paragraphs = [];
let index = 0;
for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
  const page = await document.getPage(pageNumber);
  const content = await page.getTextContent();
  const items = content.items.filter((item) => "str" in item && "transform" in item && item.str.trim());
  const lines = [];
  for (const item of items) {
    const y = item.transform[5];
    const line = lines.find((candidate) => Math.abs(candidate.y - y) < 3);
    if (line) line.parts.push(item.str); else lines.push({ y, parts: [item.str] });
  }
  lines.sort((a, b) => b.y - a.y);
  let current = ""; let paragraphY = null; let previousY = null; let lineGap = 14;
  for (const line of lines) {
    if (previousY !== null) {
      const gap = previousY - line.y;
      if (gap > lineGap * 1.65 && current.trim().length > 5) { paragraphs.push({ id: `p-${index++}`, text: current.trim().replace(/\s+/g, " "), locator: { page: pageNumber, y: paragraphY } }); current = ""; paragraphY = null; }
      if (gap > 2 && gap < 30) lineGap = lineGap * 0.8 + gap * 0.2;
    }
    if (!current) paragraphY = line.y;
    current += `${current ? " " : ""}${line.parts.join("")}`; previousY = line.y;
  }
  if (current.trim().length > 5) paragraphs.push({ id: `p-${index++}`, text: current.trim().replace(/\s+/g, " "), locator: { page: pageNumber, y: paragraphY } });
}
process.stdout.write(JSON.stringify({ paragraphs }));
