/**
 * A printable copy of the records, made in the browser. The donor prints it
 * or saves it as a PDF with the browser's print dialog, which handles every
 * script and language. The copy is built with DOM methods only: record text
 * is never parsed as HTML.
 * @module lib/privateGiving/printCopy
 */

import type { StoredGiftRecord } from "./recordSchema";

/** Already-translated labels and formatted cells for the copy */
export interface PrintableCopy {
  lang: string;
  dir: "ltr" | "rtl";
  title: string;
  subtitle: string;
  notice: string;
  headers: string[];
  rows: string[][];
}

/**
 * Open the copy in a new window and start printing
 * @param copy - Labels and cells
 * @returns False when the browser blocked the window
 */
export function openPrintableCopy(copy: PrintableCopy): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  const doc = win.document;
  doc.documentElement.lang = copy.lang;
  doc.documentElement.dir = copy.dir;
  doc.title = copy.title;

  const style = doc.createElement("style");
  style.textContent =
    "body{font-family:system-ui,sans-serif;margin:24px;color:#111}" +
    "h1{font-size:18px;margin:0 0 4px}p{font-size:12px;margin:0 0 12px;color:#444}" +
    "table{border-collapse:collapse;width:100%;font-size:11px}" +
    "th,td{border:1px solid #ccc;padding:4px 6px;text-align:start;vertical-align:top}" +
    "th{background:#f3f4f6}";
  doc.head.appendChild(style);

  const h1 = doc.createElement("h1");
  h1.textContent = copy.title;
  const subtitle = doc.createElement("p");
  subtitle.textContent = copy.subtitle;
  const notice = doc.createElement("p");
  notice.textContent = copy.notice;
  const table = doc.createElement("table");
  const head = table.createTHead().insertRow();
  for (const header of copy.headers) {
    const th = doc.createElement("th");
    th.textContent = header;
    head.appendChild(th);
  }
  const body = table.createTBody();
  for (const cells of copy.rows) {
    const row = body.insertRow();
    for (const cell of cells) row.insertCell().textContent = cell;
  }
  doc.body.append(h1, subtitle, notice, table);
  win.focus();
  win.print();
  return true;
}

/**
 * Sort records for printing: by date, undated last
 * @param records - Records
 * @returns Sorted copy
 */
export function sortForPrint(records: StoredGiftRecord[]): StoredGiftRecord[] {
  return [...records].sort((a, b) => {
    const da = a.data.donated_at ?? "9999";
    const db = b.data.donated_at ?? "9999";
    return da.localeCompare(db);
  });
}
