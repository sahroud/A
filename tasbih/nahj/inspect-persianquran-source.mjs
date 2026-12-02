import { writeFile } from "node:fs/promises";

const url = process.env.NAHJ_PQ_URL || "https://persianquran.com/hadis/nahj/hikmat/22/";
const response = await fetch(url, {
  headers: { "user-agent": "SAHROUD-Nahj-Source-Inspection/1.0" },
  signal: AbortSignal.timeout(20000)
});
const html = await response.text();
if (!response.ok) throw new Error(`PersianQuran returned HTTP ${response.status}`);

const clean = value => value
  .replace(/<script[\s\S]*?<\/script>/gi, " ")
  .replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/gi, " ")
  .replace(/&amp;/gi, "&")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/[\t\r\n ]+/g, " ").trim();

const headings = [...html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)].map(m => clean(m[1]));
const tables = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(m => m[1]);
const rows = [];
for (const [tableIndex, table] of tables.entries()) {
  for (const [rowIndex, row] of [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].entries()) {
    const cells = [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m => clean(m[1]));
    if (cells.length) rows.push({ tableIndex, rowIndex, cells });
  }
}
const events = [];
const eventRe = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>|<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
let event;
while ((event = eventRe.exec(html))) {
  if (event[1] !== undefined) events.push({ type: "heading", text: clean(event[1]) });
  else {
    const cells = [...event[2].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m => clean(m[1]));
    if (cells.length) events.push({ type: "row", cells });
  }
}
const special = html.match(/حکمت\\s*۲۶۰/);
const specialIndex = special ? special.index : -1;
const report = {
  url, httpStatus: response.status, htmlBytes: Buffer.byteLength(html),
  headings, tableCount: tables.length, rowCount: rows.length,
  eventSample: events,
  sampleRows: rows,
  specialRawSnippet: specialIndex >= 0 ? html.slice(Math.max(0, specialIndex - 500), specialIndex + 5000) : null,
  containsTranslatorHeading: html.includes("ترجمه استاد حسین انصاریان")
};
await writeFile("persianquran-source-structure.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
