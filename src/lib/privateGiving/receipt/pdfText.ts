/**
 * Reads the text layer of a PDF in the browser with pdf.js.
 *
 * pdf.js is loaded only when a PDF is opened on the private giving page, from
 * our own origin (no CDN), with WebAssembly and font loading turned off so the
 * page's Content Security Policy needs no change. A scanned PDF has no text
 * layer and yields little or no text; the donor then fills in the fields by
 * hand.
 * @module lib/privateGiving/receipt/pdfText
 */

const MAX_PAGES = 30;

/**
 * Extract the text of a PDF
 * @param bytes - PDF file contents
 * @returns The text, one line per text line where pdf.js reports it
 */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
  }
  const task = pdfjs.getDocument({
    // pdf.js takes ownership of the buffer, so give it a copy
    data: bytes.slice(),
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
  });
  const doc = await task.promise;
  try {
    const lines: string[] = [];
    const pages = Math.min(doc.numPages, MAX_PAGES);
    for (let pageNumber = 1; pageNumber <= pages; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      let line = "";
      for (const item of content.items) {
        if (!("str" in item)) continue;
        line += item.str;
        if (item.hasEOL) {
          lines.push(line);
          line = "";
        } else if (item.str && !line.endsWith(" ")) {
          line += " ";
        }
      }
      if (line.trim()) lines.push(line);
      page.cleanup();
    }
    return lines.join("\n");
  } finally {
    await task.destroy();
  }
}
