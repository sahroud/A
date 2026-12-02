import fs from "node:fs/promises";

const urls = [
  "https://fa.balaghah.net/balagha/336/",
  "https://fa.balaghah.net/balagha/1-2/",
  "https://fa.balaghah.net/balagha/1/"
];

function decodeHtml(value) {
  return value
    .replace(/&nbsp;/g, " ").replace(/&#160;/g, " ").replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"').replace(/&#8217;/g, "’").replace(/&#8211;/g, "–")
    .replace(/&#[xX]([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function plainText(html) {
  return decodeHtml(html.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[\t\r ]+/g, " ").replace(/\n\s+/g, "\n").trim();
}

function parseSegments(widgets) {
  const raw = [];
  let current = null;
  const flush = () => {
    if (current && (current.arabic || current.persian)) raw.push(current);
  };
  for (const w of widgets) {
    if (w.field === "faraz-number") {
      flush();
      current = { number: w.text };
    } else if (current && w.field === "faraz-title-ar") current.titleArabic = w.text;
    else if (current && w.field === "faraz-title-tr") current.titlePersian = w.text;
    else if (current && w.field === "faraz-txt-ar") current.arabic = w.text;
    else if (current && w.field === "faraz-txt-tr") current.persian = w.text;
  }
  flush();
  const unique = [];
  const seen = new Set();
  for (const segment of raw) {
    const key = JSON.stringify(segment);
    if (!seen.has(key)) { seen.add(key); unique.push(segment); }
  }
  return { rawCount: raw.length, segments: unique, removedExactDuplicates: raw.length - unique.length };
}

const out = [];
for (const url of urls) {
  const res = await fetch(url, {
    headers: { "user-agent": "SAHROUD-Nahj-Extractor/1.0" },
    signal: AbortSignal.timeout(25000)
  });
  const html = await res.text();
  const headingFound = html.includes("نهج البلاغه ترجمه استاد شیخ حسین انصاریان");
  const widgets = [];
  const widgetRe = /data-settings="([^"]*acf_field_list[^"]*)"[^>]*>[\s\S]{0,1400}?dynamic-content-for-elementor-acf[^>]*>([\s\S]*?)<\/div>/g;
  let match;
  while ((match = widgetRe.exec(html))) {
    const settings = decodeHtml(match[1]);
    const field = settings.match(/"acf_field_list"\s*:\s*"([^"]+)"/)?.[1];
    if (!field) continue;
    widgets.push({ field, text: plainText(match[2]) });
  }
  const counts = {};
  for (const w of widgets) counts[w.field] = (counts[w.field] || 0) + 1;
  const samples = {};
  for (const w of widgets) {
    if (!samples[w.field]) samples[w.field] = [];
    if (samples[w.field].length < 3) samples[w.field].push(w.text.slice(0, 500));
  }
  const parsed = parseSegments(widgets);
  out.push({
    url, httpStatus: res.status, htmlLength: html.length, headingFound,
    fieldWidgetCounts: counts, fieldWidgetTotal: widgets.length,
    orderedFieldSequence: widgets.slice(0, 60).map(w => w.field),
    orderedTextSamples: widgets.slice(0, 30).map(w => ({field:w.field,text:w.text.slice(0,250)})),
    parsedSegmentCountBeforeDeduplication: parsed.rawCount,
    duplicateSegmentsRemoved: parsed.removedExactDuplicates,
    parsedSegments: parsed.segments,
    contentSamples: samples
  });
}
await fs.mkdir("tasbih/nahj/audit", { recursive: true });
await fs.writeFile("tasbih/nahj/audit/source-structure-samples.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.map(({url,httpStatus,headingFound,fieldWidgetTotal,parsedSegmentCountBeforeDeduplication,duplicateSegmentsRemoved,parsedSegments}) =>
  ({url,httpStatus,headingFound,fieldWidgetTotal,parsedSegmentCountBeforeDeduplication,duplicateSegmentsRemoved,uniqueSegments:parsedSegments.length})), null, 2));
