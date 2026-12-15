/** Minimal single-page text PDF writer (Helvetica) used for printable invoices. */
function escapePdf(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, (c) => {
    const map: Record<string, string> = { á: 'a', à: 'a', ã: 'a', â: 'a', é: 'e', ê: 'e', í: 'i', ó: 'o', õ: 'o', ô: 'o', ú: 'u', ç: 'c', Á: 'A', É: 'E', Ó: 'O', Ç: 'C', '—': '-' };
    return map[c] ?? '?';
  }).replace(/([\\()])/g, '\\$1');
}

export function renderTextPdf(title: string, lines: string[]): Buffer {
  const content: string[] = ['BT', '/F1 16 Tf', '50 790 Td', `(${escapePdf(title)}) Tj`, '/F1 10 Tf'];
  for (const line of lines) content.push('0 -16 Td', `(${escapePdf(line)}) Tj`);
  content.push('ET');
  const stream = content.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(out));
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
