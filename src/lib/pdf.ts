export interface PdfPage {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

/** A PDF with one picture on each page. Each page is as wide as a landscape A4 sheet. */
export function buildPdf(pages: PdfPage[]): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const put = (data: string | Uint8Array) => {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: () => void) => {
    offsets[id] = length;
    put(`${id} 0 obj\n`);
    body();
    put("\nendobj\n");
  };

  put("%PDF-1.4\n");
  object(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  object(2, () => put(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`));
  pages.forEach((page, i) => {
    const [own, content, picture] = [3 + i * 3, 4 + i * 3, 5 + i * 3];
    const width = 841.89;
    const height = Math.round((width * page.height * 100) / page.width) / 100;
    object(own, () =>
      put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${content} 0 R /Resources << /XObject << /P ${picture} 0 R >> >> >>`)
    );
    const draw = `q ${width} 0 0 ${height} 0 0 cm /P Do Q`;
    object(content, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    object(picture, () => {
      put(
        `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`
      );
      put(page.jpeg);
      put("\nendstream");
    });
  });
  const start = length;
  const count = 3 + pages.length * 3;
  put(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) put(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);

  const file = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}
