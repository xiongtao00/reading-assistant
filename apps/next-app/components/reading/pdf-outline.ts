import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { ReaderOutlineItem } from './reader-outline';
type Bookmark = { title: string; dest: string | unknown[] | null; items: Bookmark[] };
export async function readPdfOutline(pdf: PDFDocumentProxy, cancelled: () => boolean): Promise<ReaderOutlineItem[]> {
  const result: ReaderOutlineItem[] = [];
  async function walk(nodes: Bookmark[], level: number) {
    if (level > 20) return;
    for (const node of nodes) {
      if (cancelled() || result.length >= 2000) return;
      let target: number | undefined;
      try {
        const dest = typeof node.dest === 'string' ? await pdf.getDestination(node.dest) : node.dest;
        if (dest?.length) {
          const first = dest[0];
          const index = typeof first === 'number' ? first : await pdf.getPageIndex(first as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
          if (index >= 0 && index < pdf.numPages) target = index + 1;
        }
      } catch { /* A broken bookmark must not prevent reading the document. */ }
      result.push({ id: `bookmark-${result.length}`, label: node.title, level, target });
      await walk(node.items || [], level + 1);
    }
  }
  await walk((await pdf.getOutline()) || [], 1);
  return result;
}
