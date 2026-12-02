import fs from "node:fs/promises";
import path from "node:path";

const verificationFile = process.env.NAHJ_VERIFY_INPUT || "tasbih/nahj/audit/hikmah-translator-verification.json";
const outputDir = process.env.NAHJ_CORPUS_OUTPUT || "tasbih/nahj/generated";
const expectedHeading = "نهج البلاغه ترجمه استاد شیخ حسین انصاریان";
const translator = "استاد شیخ حسین انصاریان";
const concurrency = Math.max(1, Number(process.env.NAHJ_EXTRACT_CONCURRENCY || 6));
const timeoutMs = Math.max(5000, Number(process.env.NAHJ_EXTRACT_TIMEOUT_MS || 25000));

const fixedSources = [
  { type: "khutba", number: 1, title: "خطبه اول", url: "https://fa.balaghah.net/balagha/1-2/" },
  { type: "nameh", number: 1, title: "نامه اول", url: "https://fa.balaghah.net/balagha/1/" }
];

function decodeHtml(value) {
  const named = {
    nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">",
    ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
    hellip: "…", zwnj: "‌"
  };
  return value
    .replace(/&([a-z]+);/gi, (m, name) => named[name.toLowerCase()] ?? m)
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function plainText(html) {
  return decodeHtml(html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(?:p|div|li|blockquote|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/[\t\r ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function toAsciiDigits(value) {
  const persian = "۰۱۲۳۴۵۶۷۸۹";
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  return String(value)
    .replace(/[۰-۹]/g, ch => String(persian.indexOf(ch)))
    .replace(/[٠-٩]/g, ch => String(arabic.indexOf(ch)));
}

function parsePositiveNumber(value) {
  const match = toAsciiDigits(value).match(/\d+/);
  return match ? Number(match[0]) : null;
}

const numberWords = new Map([
  ["یکم",1],["اول",1],["یک",1],["دوم",2],["دو",2],["سوم",3],["سه",3],
  ["چهارم",4],["چهار",4],["پنجم",5],["پنج",5],["ششم",6],["شش",6],
  ["هفتم",7],["هفت",7],["هشتم",8],["هشت",8],["نهم",9],["نه",9],
  ["دهم",10],["ده",10],["یازدهم",11],["یازده",11],["دوازدهم",12],["دوازده",12],
  ["سیزدهم",13],["سیزده",13],["چهاردهم",14],["چهارده",14],["پانزدهم",15],["پانزده",15],
  ["شانزدهم",16],["شانزده",16],["هفدهم",17],["هفده",17],["هجدهم",18],["هجده",18],
  ["نوزدهم",19],["نوزده",19],["بیستم",20],["بیست",20],["سی‌ام",30],["سیم",30],["سی",30],
  ["چهلم",40],["چهل",40],["پنجاهم",50],["پنجاه",50],["شصتم",60],["شصت",60],
  ["هفتادم",70],["هفتاد",70],["هشتادم",80],["هشتاد",80],["نودم",90],["نود",90],
  ["صدم",100],["یکصد",100],["صد",100],["دویستم",200],["دویست",200],
  ["سیصدم",300],["سیصد",300],["چهارصدم",400],["چهارصد",400]
]);
function hikmahNumber(title) {
  const value = String(title || "").replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/\u200c/g, " ").trim();
  const digits = value.match(/حکمت\s*(\d+)/);
  if (digits) return Number(digits[1]);
  const part = (value.split("حکمت", 2)[1] || "").trim();
  let total = 0, found = false;
  for (const token of part.split(/\s+/)) {
    if (token === "و") continue;
    const t = token.startsWith("و") && numberWords.has(token.slice(1)) ? token.slice(1) : token;
    if (!numberWords.has(t)) break;
    total += numberWords.get(t); found = true;
  }
  return found ? total : null;
}

function readWidgets(html) {
  const widgets = [];
  const widgetRe = /data-settings="([^"]*acf_field_list[^"]*)"[^>]*>[\s\S]{0,1400}?dynamic-content-for-elementor-acf[^>]*>([\s\S]*?)<\/div>/g;
  let match;
  while ((match = widgetRe.exec(html))) {
    const settings = decodeHtml(match[1]);
    const field = settings.match(/"acf_field_list"\s*:\s*"([^"]+)"/)?.[1];
    if (field) widgets.push({ field, text: plainText(match[2]) });
  }
  return widgets;
}

function parseSegments(widgets, allowArabicOnlySupplement = false) {
  const raw = [];
  let current = null;
  const flush = () => {
    if (current && (current.arabic || current.persian)) raw.push(current);
  };

  for (const widget of widgets) {
    if (widget.field === "faraz-number") {
      flush();
      current = { number: parsePositiveNumber(widget.text) };
    } else if (current && widget.field === "faraz-title-ar") {
      current.titleArabic = widget.text;
    } else if (current && widget.field === "faraz-title-tr") {
      current.titlePersian = widget.text;
    } else if (current && widget.field === "faraz-txt-ar") {
      current.arabic = widget.text;
    } else if (current && widget.field === "faraz-txt-tr") {
      current.persian = widget.text;
    }
  }
  flush();

  const unique = [];
  const seen = new Set();
  for (const segment of raw) {
    const signature = JSON.stringify(segment);
    if (!seen.has(signature)) {
      seen.add(signature);
      unique.push(segment);
    }
  }

  const errors = [];
  const omittedArabicOnly = [];
  const included = [];
  const seenNumbers = new Set();
  for (const [index, segment] of unique.entries()) {
    if (allowArabicOnlySupplement && segment.arabic?.trim() && !segment.persian?.trim() && !segment.titleArabic && !segment.titlePersian) {
      omittedArabicOnly.push({ number: segment.number, arabic: segment.arabic, reason: "Arabic-only manuscript note; no Persian translation field on source page" });
      continue;
    }
    included.push(segment);
    if (!Number.isInteger(segment.number) || segment.number < 1) {
      errors.push(`segment ${index + 1}: invalid passage number`);
    } else if (seenNumbers.has(segment.number)) {
      errors.push(`duplicate passage number ${segment.number} with non-identical content`);
    } else {
      seenNumbers.add(segment.number);
    }
    if (!segment.arabic || segment.arabic.trim().length < 2) {
      errors.push(`segment ${index + 1}: Arabic text is empty`);
    }
    if (!segment.persian || segment.persian.trim().length < 2) {
      errors.push(`segment ${index + 1}: Persian translation is empty`);
    }
  }

  return {
    rawCount: raw.length,
    duplicateCount: raw.length - unique.length,
    segments: included,
    omittedArabicOnly,
    errors
  };
}

async function fetchPage(url) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { "user-agent": "SAHROUD-Nahj-Offline-Corpus/1.0 (attributed text extraction)" },
        signal: AbortSignal.timeout(timeoutMs)
      });
      const html = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return { html, status: response.status };
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 1200));
    }
  }
  throw lastError;
}

async function extractRecord(source) {
  const { html, status } = await fetchPage(source.url);
  const headings = [...html.matchAll(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/gi)]
    .map(match => plainText(match[1]));
  if (!headings.some(heading => heading.includes(expectedHeading))) {
    throw new Error("Exact Anṣāriyān translator heading not found on destination page");
  }
  const destinationTitle = headings.find(heading => /^(حکمت|حکمة)/.test(heading)) || null;
  if (source.type === "hekmat" && hikmahNumber(destinationTitle) !== Number(source.number)) {
    throw new Error(`Source page title number mismatch: expected ${source.number}, found ${hikmahNumber(destinationTitle) ?? "unknown"}`);
  }

  const widgets = readWidgets(html);
  const parsed = parseSegments(widgets, source.type === "hekmat" && [464, 476].includes(Number(source.number)));
  if (!parsed.segments.length) throw new Error("No passage segments were extracted");
  if (parsed.errors.length) throw new Error(parsed.errors.join("; "));

  return {
    type: source.type,
    number: source.number,
    title: destinationTitle || source.title,
    translator,
    translatorVerified: true,
    status: "complete",
    source: source.url,
    segments: parsed.segments,
    extraction: {
      httpStatus: status,
      widgetCount: widgets.length,
      rawSegmentCount: parsed.rawCount,
      duplicateSegmentsRemoved: parsed.duplicateCount,
      omittedArabicOnlySupplementCount: parsed.omittedArabicOnly.length,
      omittedArabicOnlySupplements: parsed.omittedArabicOnly
    }
  };
}

const audit = JSON.parse(await fs.readFile(verificationFile, "utf8"));
const eligible = (audit.results || []).filter(item =>
  Number(item.titleNumber) >= 1 &&
  Number(item.titleNumber) <= 480 &&
  item.status === "translator_verified" &&
  item.translatorVerified === true &&
  item.destinationHttpStatus === 200
);

const byNumber = new Map();
const auditErrors = [];
for (const item of eligible) {
  if (byNumber.has(item.titleNumber)) auditErrors.push(`duplicate verified hikmah number ${item.titleNumber}`);
  byNumber.set(item.titleNumber, item);
}
for (let number = 1; number <= 480; number++) {
  if (!byNumber.has(number)) auditErrors.push(`missing translator-verified hikmah ${number}`);
}
if (eligible.length !== 480 || audit.inScopeRecords !== 480) {
  auditErrors.push(`expected 480 verified hikmahs; found ${eligible.length}`);
}
if (audit.statusCounts?.translator_mismatch !== 0 || audit.statusCounts?.translator_unverified !== 0) {
  auditErrors.push("translator audit contains mismatch or unverified records");
}
if (auditErrors.length) {
  console.error(auditErrors.join("\n"));
  process.exit(2);
}

const tasks = [
  ...[...byNumber.values()].sort((a, b) => a.titleNumber - b.titleNumber).map(item => ({
    type: "hekmat", number: item.titleNumber,
    title: item.destinationTitle || item.title, url: item.url
  })),
  ...fixedSources
];
const results = new Array(tasks.length);
const failures = [];
let cursor = 0;
async function worker() {
  while (true) {
    const index = cursor++;
    if (index >= tasks.length) return;
    const source = tasks[index];
    try {
      results[index] = await extractRecord(source);
    } catch (error) {
      const debugWidgets = source.type === "hekmat" && [464, 476].includes(source.number)
        ? await fetchPage(source.url).then(({ html }) => readWidgets(html)).catch(() => [])
        : undefined;
      failures.push({
        type: source.type, number: source.number, url: source.url,
        error: String(error?.message || error),
        ...(debugWidgets ? { widgets: debugWidgets } : {})
      });
    }
    if ((index + 1) % 25 === 0 || index + 1 === tasks.length) {
      console.log(`Extracted ${index + 1}/${tasks.length} source pages`);
    }
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));

if (failures.length) {
  const report = { generatedAt: new Date().toISOString(), expectedRecords: 482, extractedRecords: results.filter(Boolean).length, failures };
  await fs.mkdir(outputDir, { recursive: true });
  await fs.writeFile(path.join(outputDir, "extraction-failures.json"), JSON.stringify(report, null, 2) + "\n");
  console.error(JSON.stringify(report, null, 2));
  process.exit(3);
}

const hekmat = results.filter(record => record.type === "hekmat");
const khutba = results.filter(record => record.type === "khutba");
const nameh = results.filter(record => record.type === "nameh");
if (hekmat.length !== 480 || khutba.length !== 1 || nameh.length !== 1) {
  throw new Error("Final section counts do not match the first-release scope");
}

await fs.mkdir(outputDir, { recursive: true });
await Promise.all([
  fs.writeFile(path.join(outputDir, "hekmat.json"), JSON.stringify(hekmat, null, 2) + "\n"),
  fs.writeFile(path.join(outputDir, "khutba.json"), JSON.stringify(khutba, null, 2) + "\n"),
  fs.writeFile(path.join(outputDir, "nameh.json"), JSON.stringify(nameh, null, 2) + "\n")
]);

const report = {
  generatedAt: new Date().toISOString(),
  status: "extracted_pending_human_review",
  translator: translator,
  translatorAudit: {
    pagesChecked: audit.pagesChecked,
    inScopeRecords: audit.inScopeRecords,
    statusCounts: audit.statusCounts
  },
  extractedRecords: { hekmat: hekmat.length, khutba: khutba.length, nameh: nameh.length, total: results.length },
  extractedSegments: {
    hekmat: hekmat.reduce((sum, record) => sum + record.segments.length, 0),
    khutba: khutba[0].segments.length,
    nameh: nameh[0].segments.length
  },
  duplicateHtmlWidgetsRemoved: results.reduce((sum, record) => sum + (record.extraction?.duplicateSegmentsRemoved || 0), 0),
  note: "Extraction only. Do not mark the manifest complete or publish until human review and offline-reader integration pass."
};
await fs.writeFile(path.join(outputDir, "extraction-report.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
