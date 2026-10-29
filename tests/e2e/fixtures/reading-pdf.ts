/** Small real PDF with selectable text, generated locally without external fixtures. */
export function readingPdf(label = 'Reading persistence test', pageCount = 3, withOutline = false) {
  const objects = ['', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const pages: number[] = [];
  for (let page = 1; page <= pageCount; page++) {
    const text = `${label.replace(/[^a-zA-Z0-9 ]/g, '')} page ${page}: Explain the main idea using your own words.`;
    const stream = `BT /F1 14 Tf 45 720 Td (${text}) Tj ET`;
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    const content = objects.length;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`);
    pages.push(objects.length);
  }
  let outline = '';
  if (withOutline && pages.length >= 3) {
    const root = objects.length + 1;
    objects.push(`<< /Type /Outlines /First ${root + 1} 0 R /Last ${root + 3} 0 R /Count 3 >>`,
      `<< /Title (Chapter One) /Parent ${root} 0 R /Next ${root + 3} 0 R /First ${root + 2} 0 R /Last ${root + 2} 0 R /Count 1 /Dest [${pages[0]} 0 R /Fit] >>`,
      `<< /Title (Details) /Parent ${root + 1} 0 R /Dest [${pages[1]} 0 R /Fit] >>`,
      `<< /Title (Chapter Three) /Parent ${root} 0 R /Prev ${root + 1} 0 R /Dest [${pages[2]} 0 R /Fit] >>`);
    outline = ` /Outlines ${root} 0 R`;
  }
  objects[0] = `<< /Type /Catalog /Pages 2 0 R${outline} >>`;
  objects[1] = `<< /Type /Pages /Kids [${pages.map(id => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`;
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const start = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(pdf);
}
