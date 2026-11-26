/* ==== pdf-writer.js ==== 画像（JPEG）だけの PDF を組み立てる（0.3.0）。1ページ＝用紙いっぱいに JPEG 1枚。依存なし
 * pages：[{ wMm, hMm, jpeg:Uint8Array, px, py（画像の画素数） }] → Uint8Array（PDF） */

const PT_PER_MM = 72 / 25.4;
const enc = new TextEncoder();

/* ==== buildPdf ==== 印刷は「実際のサイズ」で：MediaBox を用紙の mm どおりにし、画像を用紙いっぱいに置く */
export function buildPdf(pages, { title = 'PenView', creator = 'PenView' } = {}) {
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); length += b.length; };
  const obj = (n, body, stream) => {
    offsets[n] = length;
    push(`${n} 0 obj\n${body}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  const n = pages.length;
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    const w = +(p.wMm * PT_PER_MM).toFixed(3);
    const h = +(p.hMm * PT_PER_MM).toFixed(3);
    const pn = 3 + i * 3;
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(pn, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pn + 2} 0 R >> >> /Contents ${pn + 1} 0 R >>`);
    obj(pn + 1, `<< /Length ${content.length} >>`, enc.encode(content));
    obj(pn + 2, `<< /Type /XObject /Subtype /Image /Width ${p.px} /Height ${p.py} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const info = 3 + n * 3;
  obj(info, `<< /Title (${pdfText(title)}) /Creator (${pdfText(creator)}) >>`);
  const xref = length;
  push(`xref\n0 ${info + 1}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${info + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  parts.forEach((b) => { out.set(b, at); at += b.length; });
  return out;
}

/* ==== pdfText ==== 情報欄の文字：ASCII 以外は UTF-16BE の16進（<FEFF…>）にしない簡易版 → ASCII だけ残す */
function pdfText(s) {
  return String(s).replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, (c) => `\\${c}`) || 'PenView';
}
