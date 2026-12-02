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

const candidates = new Map();
const pageReport = [];
for (let page = 1; page <= pageCount; page++) {
  const url = new URL(base);
  if (page > 1) url.pathname = new URL(base).pathname.replace(/\/$/, "") + `/page/${page}/`;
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
    pageReport.push({ page, matchingLinks: 0, uniqueTotal: candidates.size, error: String(error.message || error) });
    continue;
  }
  const found = [];
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = toAbsolute(match[2]);
    if (!href) continue;
    const title = cleanText(match[3]);
    if (!title) continue;
    if (!/حکمت|حکمة|حكمت/i.test(title)) continue;
    const item = {
      title,
      url: href,
      archivePage: page,
      translator: "استاد شیخ حسین انصاریان",
      translatorVerified: false,
      status: "translator_unverified",
      verificationNote: "Discovered from translator-filtered archive only; destination page header must be checked independently."
    };
    candidates.set(href, item);
    found.push(href);
  }
  pageReport.push({ page, httpStatus, matchingLinks: found.length, uniqueTotal: candidates.size });
  await new Promise(resolve => setTimeout(resolve, 150));
}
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
