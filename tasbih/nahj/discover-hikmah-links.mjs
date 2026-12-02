import fs from "node:fs/promises";
import path from "node:path";

// Re-run after confirming HTTP status is captured outside the fetch block.
const base = "https://fa.balaghah.net/motarjem/شیخ-حسین-انصاریان/";
const filter = "jsf=epro-loop-builder&tax=mozoaa:537";
const pageCount = Number(process.env.NAHJ_ARCHIVE_PAGES || 41);
const outFile = process.env.NAHJ_LINKS_OUTPUT || "tasbih/nahj/audit/hikmah-links-candidates.json";

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}
function cleanText(html) {
  return decodeEntities(html.replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/[\u200c\s]+/g, " ").trim();
}
function toAbsolute(href) {
  try {
    const url = new URL(decodeEntities(href), base);
    if (url.hostname !== "fa.balaghah.net") return null;
    if (!/^\/balagha\//.test(url.pathname)) return null;
    url.hash = "";
    return url.href;
  } catch { return null; }
}

// Persian number words are additive across separate words ("دویست و سی و یکم").
// Do not split the letter "و" inside words such as "دوازدهم".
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
  const part = (title.split("حکمت", 2)[1] || "")
    .replace(/[\u200c]/g, " ").trim();
  let total = 0;
  let found = false;
  for (const token of part.split(/\s+/)) {
    if (token === "و") continue;
    const normalizedToken = token.startsWith("و") && numberWords.has(token.slice(1))
      ? token.slice(1)
      : token;
    if (!numberWords.has(normalizedToken)) break;
    total += numberWords.get(normalizedToken);
    found = true;
  }
  return found ? total : null;
}

const candidates = new Map();
const pageReport = new Array(pageCount);
let nextPage = 1;
const concurrency = Math.max(1, Number(process.env.NAHJ_ARCHIVE_CONCURRENCY || 5));
async function scanPage(page) {
  const url = new URL(base);
  if (page > 1) { const basePath = new URL(base).pathname; url.pathname = (basePath.endsWith("/") ? basePath.slice(0, -1) : basePath) + `/page/${page}/`; }
  url.search = filter;
  let html;
  let httpStatus;
  try {
    const response = await fetch(url, {
      headers: { "user-agent": "SAHROUD-Nahj-Audit/1.0 (source attribution verification)" },
      signal: AbortSignal.timeout(12000)
    });
    httpStatus = response.status;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    html = await response.text();
  } catch (error) {
    pageReport[page - 1] = { page, matchingLinks: 0, uniqueTotal: candidates.size, error: String(error.message || error) };
    return;
  }
  const found = [];
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = toAbsolute(match[2]);
    if (!href) continue;
    const title = cleanText(match[3]);
    if (!title || !/حکمت|حکمة|حكمت/i.test(title)) continue;
    const titleNumber = hikmahNumber(title);
    const urlNumber = Number(new URL(href).pathname.match(/^\/balagha\/(\d+)/)?.[1] || 0) || null;
    const item = {
      title, url: href, titleNumber, urlNumber,
      numberMismatch: titleNumber !== null && urlNumber !== null && titleNumber !== urlNumber,
      archivePage: page,
      translator: "استاد شیخ حسین انصاریان",
      translatorVerified: false,
      status: "translator_unverified",
      verificationNote: "Discovered from translator-filtered archive only; destination page header must be checked independently."
    };
    candidates.set(href, item);
    found.push(href);
  }
  pageReport[page - 1] = { page, httpStatus, matchingLinks: found.length };
}
async function worker() {
  while (true) {
    const page = nextPage++;
    if (page > pageCount) return;
    await scanPage(page);
    console.log(`Scanned archive page ${page}/${pageCount}`);
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, pageCount) }, worker));
for (const row of pageReport) row.uniqueTotal = candidates.size;
const result = {
  generatedAt: new Date().toISOString(),
  archive: base + "?" + filter,
  pagesScanned: pageCount,
  candidateCount: candidates.size,
  policy: "Candidate links only. No candidate is approved until its destination page explicitly confirms the translator.",
  pageReport,
  candidates: [...candidates.values()].sort((a, b) => a.archivePage - b.archivePage || a.title.localeCompare(b.title, "fa"))
};
await fs.mkdir(path.dirname(outFile), { recursive: true });
await fs.writeFile(outFile, JSON.stringify(result, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ pagesScanned: pageCount, candidateCount: candidates.size, output: outFile, pageReport }, null, 2));
if (candidates.size === 0) process.exitCode = 2;
