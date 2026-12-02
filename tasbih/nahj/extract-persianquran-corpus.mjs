import fs from "node:fs/promises";
import path from "node:path";
import { hikmahNumber } from "./numbering.mjs";

const baseUrl = "https://persianquran.com/hadis/nahj/hikmat/";
const outputDir = process.env.NAHJ_PQ_OUTPUT_DIR || "tasbih/nahj/independent-candidate";
const concurrency = Math.max(1, Number(process.env.NAHJ_PQ_CONCURRENCY || 4));
const timeoutMs = Math.max(5000, Number(process.env.NAHJ_PQ_TIMEOUT_MS || 20000));
const translator = "استاد شیخ حسین انصاریان";
const jobs = Array.from({ length: 24 }, (_, i) => ({ page: i + 1, first: i * 20 + 1, last: (i + 1) * 20 }));

function decodeEntities(value) {
  const named = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", ndash: "–", mdash: "—", zwnj: "‌" };
  return value
    .replace(/&([a-z]+);/gi, (m, n) => named[n.toLowerCase()] ?? m)
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function clean(value) {
  return decodeEntities(String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?\s*>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/[\t\r\n ]+/g, " ")
    .trim();
}
async function fetchPage(job) {
  const url = baseUrl + job.page + "/";
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { "user-agent": "SAHROUD-Nahj-Offline-Corpus/1.0 (source attribution and review)" },
        signal: AbortSignal.timeout(timeoutMs)
      });
      const html = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return { url, html, httpStatus: response.status };
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 1000));
    }
  }
  throw lastError;
}

function parsePage(job, html, url, httpStatus) {
  const events = [];
  const eventRe = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>|<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let event;
  while ((event = eventRe.exec(html))) {
    if (event[1] !== undefined) {
      const heading = clean(event[1]);
      const number = hikmahNumber(heading);
      if (number !== null) events.push({ type: "record", number, title: heading });
    } else {
      const rowHtml = event[2];
      const heading = rowHtml.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i);
      if (heading) {
        const title = clean(heading[1]);
        const number = hikmahNumber(title);
        if (number !== null) events.push({ type: "record", number, title });
        continue;
      }
      const cells = [...rowHtml.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m => clean(m[1]));
      const rowText = clean(rowHtml);
      const repeatIndex = rowText.indexOf("تکرار");
      const noteMatch = repeatIndex >= 0 && rowText.slice(repeatIndex).includes("شماره") ? rowText.slice(repeatIndex) : null;
      if (noteMatch) {
        if (cells.length >= 2 && cells[0] && cells[1]) {
          const stripRepeat = value => {
            const index = value.indexOf("تکرار");
            return (index >= 0 ? value.slice(0, index) : value).trim();
          };
          const arabic = stripRepeat(cells[0]);
          const persian = stripRepeat(cells[1]);
          events.push({ type: "passage", arabic, persian });
        } else {
          const marker = rowText.indexOf("و آن حضرت فرمود");
          if (marker > 0) {
            const arabic = rowText.slice(0, marker).trim();
            const persian = rowText.slice(marker, repeatIndex).trim();
            events.push({ type: "passage", arabic, persian });
          }
        }
        events.push({ type: "repeat_note", text: noteMatch });
        continue;
      }
      if (cells.length === 1) {
        const number = hikmahNumber(cells[0]);
        if (number !== null) events.push({ type: "record", number, title: cells[0] });
        else events.push({ type: "arabic_only", text: cells[0] });
      } else if (cells.length >= 2) {
        if (cells[0].includes("متن عربی") && cells[1].includes("ترجمه استاد")) {
          events.push({ type: "translator", value: cells[1] });
        } else if (cells[0] && !cells[1]) {
          events.push({ type: "arabic_only", text: cells[0] });
        } else {
          events.push({ type: "passage", arabic: cells[0], persian: cells[1] });
        }
      }
    }
  }

  const pageTranslatorVerified = html.includes("ترجمه استاد حسین انصاریان")
    || events.some(e => e.type === "translator" && e.value.includes("حسین انصاریان"));
  if (!pageTranslatorVerified) throw new Error(`Page ${job.page}: explicit Anṣāriyān translation header missing.`);

  const records = [];
  let current = null;
  const flush = () => {
    if (!current) return;
    const arabic = current.arabicParts.join(" ").replace(/\s+/g, " ").trim();
    const persian = current.persianParts.join(" ").replace(/\s+/g, " ").trim();
    if (!arabic && !current.repeatNote) throw new Error(`Page ${job.page}, Hikmah ${current.number}: empty Arabic text without an explicit duplicate note.`);
    records.push({
      type: "hekmat",
      number: current.number,
      title: current.title || `حکمت ${current.number}`,
      translator,
      translatorVerified: true,
      numberVerified: true,
      status: "complete",
      source: url,
      segments: [{ number: 1, arabic, persian }],
      ...(current.repeatNote ? { repeatNote: current.repeatNote } : {}),
      ...(current.sourceNote ? { sourceNote: current.sourceNote } : {}),
      extraction: {
        httpStatus,
        sourcePage: job.page,
        sourceRows: current.rowCount,
        translatorHeaderVerified: true,
        sourceTitleNumberVerified: true,
        needsRepeatedTranslation: !persian
      }
    });
  };

  for (const e of events) {
    if (e.type === "record") {
      flush();
      current = { number: e.number, title: e.title, arabicParts: [], persianParts: [], rowCount: 0 };
    } else if (e.type === "passage" && current) {
      if (e.arabic && e.persian) {
        current.arabicParts.push(e.arabic);
        current.persianParts.push(e.persian);
        current.rowCount++;
      }
    } else if (e.type === "repeat_note" && current) {
      current.repeatNote = e.text;
    } else if (e.type === "arabic_only" && current) {
      if (/وقد مضى هذا الكلام|وَ قَدْ مَضى هذَا الْكَلامُ/.test(e.text)) current.sourceNote = e.text;
      else {
        current.arabicParts.push(e.text);
        current.rowCount++;
      }
    }
  }
  flush();

  const expectedNumbers = Array.from({ length: 20 }, (_, i) => job.first + i);
  const actualNumbers = records.map(r => r.number);
  if (actualNumbers.length !== 20) {
    throw new Error(`Page ${job.page}: expected 20 wisdoms; parsed ${actualNumbers.length} (${actualNumbers.join(", ")}).`);
  }
  for (let i = 0; i < 20; i++) {
    if (actualNumbers[i] !== expectedNumbers[i]) {
      throw new Error(`Page ${job.page}: expected Hikmah ${expectedNumbers[i]} at position ${i + 1}, found ${actualNumbers[i]}.`);
    }
  }
  return { records, pageReport: { page: job.page, url, httpStatus, translatorHeaderVerified: true, records: records.length, rows: records.reduce((n, r) => n + r.extraction.sourceRows, 0) } };
}

const results = new Array(jobs.length);
let cursor = 0;
async function worker() {
  while (true) {
    const index = cursor++;
    if (index >= jobs.length) return;
    const job = jobs[index];
    const page = await fetchPage(job);
    results[index] = parsePage(job, page.html, page.url, page.httpStatus);
    console.log(`Parsed page ${job.page}/24: Hikmah ${job.first}-${job.last}`);
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));

const records = results.flatMap(x => x.records).sort((a, b) => a.number - b.number);
const normalizeArabic = value => String(value || "")
  .normalize("NFKC")
  .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
  .replace(/ـ/g, "")
  .replace(/[أإآٱ]/g, "ا")
  .replace(/[يى]/g, "ی")
  .replace(/ك/g, "ک")
  .replace(/[^\p{L}\p{N}]+/gu, "");
for (const record of records) {
  if (record.segments[0].persian) continue;
  const key = normalizeArabic(record.segments[0].arabic);
  let match = records.find(other => other.number !== record.number
    && other.segments[0].persian
    && normalizeArabic(other.segments[0].arabic) === key);

  if (!match) {
    record.extraction.needsRepeatedTranslation = true;
    record.extraction.repeatedTranslationUnresolved = true;
    continue;
  }
  if (record.repeatNote) {
    const digits = record.repeatNote.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).match(/\d+/);
    const notedNumber = digits ? Number(digits[0]) : null;
    record.extraction.repeatNoteTargetNumber = notedNumber;
    record.extraction.repeatNoteTargetMismatch = notedNumber !== null && notedNumber !== match.number;
  }
  record.segments[0].persian = match.segments[0].persian;
  record.repeatOf = match.number;
  record.extraction.needsRepeatedTranslation = false;
  record.extraction.reusedTranslationFrom = match.number;
  record.extraction.repeatedTranslationBasis = record.repeatNote ? "explicit source repeat note" : "exact normalized Arabic match";
}
const seen = new Set();
for (const record of records) {
  if (seen.has(record.number)) throw new Error(`Duplicate Hikmah ${record.number}`);
  seen.add(record.number);
}
if (records.length !== 480 || seen.size !== 480 || Array.from({length:480},(_,i)=>i+1).some(n=>!seen.has(n))) {
  throw new Error(`Expected exactly Hikmah 1–480; extracted ${records.length}.`);
}
await fs.mkdir(outputDir, { recursive: true });
await fs.writeFile(path.join(outputDir, "hekmat.json"), JSON.stringify(records, null, 2) + "\n", "utf8");
const report = {
  generatedAt: new Date().toISOString(),
  status: "extracted_pending_human_review",
  source: "https://persianquran.com/hadis/nahj/hikmat/",
  translator,
  sourcePolicy: "Every one of 24 source pages must explicitly identify the Anṣāriyān translation; each page must contain exactly its expected 20 numbered hikmahs.",
  pagesChecked: results.length,
  records: records.length,
  segments: records.reduce((n, r) => n + r.segments.length, 0),
  recordsMissingArabic: records.filter(r => !r.segments[0].arabic).map(r => ({ number: r.number, repeatNote: r.repeatNote || null })),
  unresolvedTranslations: records.filter(r => !r.segments[0].persian).map(r => ({ number: r.number, repeatNote: r.repeatNote || null, sourceNote: r.sourceNote || null })),
  pageReports: results.map(x => x.pageReport),
  note: "Independent extraction for comparison only. Not connected to the app and not approved for release until source-by-source and human review is complete."
};
await fs.writeFile(path.join(outputDir, "extraction-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ records: records.length, pages: results.length, outputDir }, null, 2));
