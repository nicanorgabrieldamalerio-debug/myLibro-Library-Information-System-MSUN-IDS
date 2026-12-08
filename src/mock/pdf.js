// Builds a small valid multi-page PDF (used for the sample e-books).
export function makePdf(title, pageCount = 3) {
  const esc = s => String(s).replace(/[\\()]/g, '\\$&');
  const objs = [], kids = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  for (let i = 0; i < pageCount; i++) {
    const p = 4 + i * 2, c = p + 1; kids.push(`${p} 0 R`);
    const lines = [`BT /F1 24 Tf 72 720 Td (${esc(title)}) Tj ET`, `BT /F1 12 Tf 72 690 Td (Sample e-book - page ${i + 1} of ${pageCount} - MSUN-IDS Library) Tj ET`];
    for (let l = 0; l < 8; l++) lines.push(`BT /F1 11 Tf 72 ${650 - l * 20} Td (Lorem ipsum dolor sit amet, consectetur adipiscing elit.) Tj ET`);
    const stream = lines.join('\n');
    objs[p] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${c} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`;
    objs[c] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  }
  objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pageCount} >>`;
  let out = '%PDF-1.4\n'; const off = [];
  for (let i = 1; i < objs.length; i++) { off[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const x = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return out + `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
}
