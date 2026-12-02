import fs from "node:fs/promises";

const inputFile = process.env.NAHJ_LINKS_INPUT || "tasbih/nahj/audit/hikmah-links-candidates.json";
const outputFile = process.env.NAHJ_VERIFY_OUTPUT || "tasbih/nahj/audit/hikmah-translator-verification.json";
const expected = "نهج البلاغه ترجمه استاد شیخ حسین انصاریان";
const concurrency = Math.max(1, Number(process.env.NAHJ_VERIFY_CONCURRENCY || 8));
const timeoutMs = Math.max(3000, Number(process.env.NAHJ_VERIFY_TIMEOUT_MS || 12000));

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'");
}
function stripTags(value) {
  return decodeEntities(value.replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "))
    .replace(/[\u200c\s]+/g, " ").trim();
}
function headings(html) {
  return [...html.matchAll(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/gi)].map(m => stripTags(m[1]));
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
async function verify(item) {
  const started = Date.now();
  try {
    const response = await fetch(item.url, {
      headers: { "user-agent": "SAHROUD-Nahj-Translator-Audit/1.0" },
      signal: AbortSignal.timeout(timeoutMs)
    });
    const html = await response.text();
    const hs = headings(html);
    const exact = hs.some(h => h.includes(expected));
    const namedOther = hs.find(h => /ترجمه استاد|ترجمه آیت الله|ترجمه علامه/.test(h) && !h.includes("انصاریان"));
    const titleMatch = hs.find(h => /^(حکمت|حکمة)/.test(h)) || null;
    const destinationNumber = hikmahNumber(titleMatch);
    const expectedNumber = Number(item.titleNumber);
    const numberVerified = Number.isInteger(expectedNumber) && destinationNumber === expectedNumber;
    const translatorStatus = exact ? "translator_verified" : namedOther ? "translator_mismatch" : "translator_unverified";
    const status = numberVerified ? translatorStatus : "number_mismatch";
    return {
      ...item,
      destinationHttpStatus: response.status,
      destinationTitle: titleMatch || item.title,
      destinationNumber,
      numberVerified,
      translatorVerified: exact,
      status: response.ok ? status : "translator_unverified",
      verificationNote: !response.ok
        ? `Destination returned HTTP ${response.status}; translator not verified.`
        : !numberVerified
          ? `Page title number ${destinationNumber ?? "unknown"} does not match archive hikmah number ${expectedNumber}.`
          : exact
            ? "Exact translator attribution and matching destination hikmah number found."
            : namedOther
              ? `A different translator is named in the destination heading: ${namedOther}`
              : "Exact translator attribution was not found in destination headings.",
      verificationDurationMs: Date.now() - started
    };
  } catch (error) {
    return {
      ...item,
      destinationHttpStatus: null,
      destinationTitle: null,
      destinationHeadings: [],
      translatorVerified: false,
      status: "translator_unverified",
      verificationNote: `Fetch failed: ${String(error.message || error)}`,
      verificationDurationMs: Date.now() - started
    };
  }
}

const source = JSON.parse(await fs.readFile(inputFile, "utf8"));
const input = source.candidates || [];
const results = new Array(input.length);
let cursor = 0;
async function worker() {
  while (true) {
    const index = cursor++;
    if (index >= input.length) return;
    results[index] = await verify(input[index]);
    if (index % 25 === 0) console.log(`Verified ${index + 1}/${input.length}`);
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, input.length) }, worker));

const inScope = results.filter(x => Number(x.titleNumber) >= 1 && Number(x.titleNumber) <= 480);
const counts = Object.fromEntries(["translator_verified", "translator_mismatch", "translator_unverified", "number_mismatch"]
  .map(status => [status, inScope.filter(x => x.status === status).length]));
const report = {
  generatedAt: new Date().toISOString(),
  sourceArtifact: "hikmah-links-candidates",
  expectedTranslatorHeading: expected,
  pagesChecked: results.length,
  inScopeRecords: inScope.length,
  outOfScopeRecords: results.length - inScope.length,
  statusCounts: counts,
  policy: "Automated heading audit checks both explicit translator attribution and exact destination title number. It does not compare the full text; human review is still required.",
  results
};
await fs.mkdir((await import("node:path")).default.dirname(outputFile), { recursive: true });
await fs.writeFile(outputFile, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify({
  pagesChecked: report.pagesChecked,
  inScopeRecords: report.inScopeRecords,
  outOfScopeRecords: report.outOfScopeRecords,
  statusCounts: report.statusCounts,
  output: outputFile
}, null, 2));
