import fs from "node:fs/promises";

const inputFile = process.env.NAHJ_LINKS_INPUT || "tasbih/nahj/audit/hikmah-links-candidates.json";
const outputFile = process.env.NAHJ_VERIFY_OUTPUT || "tasbih/nahj/audit/hikmah-translator-verification.json";
// Only an exact heading match can pass the translator gate.\nconst expected = "نهج البلاغه ترجمه استاد شیخ حسین انصاریان";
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
    const status = exact ? "translator_verified" : namedOther ? "translator_mismatch" : "translator_unverified";
    const titleMatch = hs.find(h => /^(حکمت|حکمة)/.test(h)) || item.title;
    return {
      ...item,
      destinationHttpStatus: response.status,
      destinationTitle: titleMatch,
      destinationHeadings: hs.slice(0, 8),
      translatorVerified: exact,
      status: response.ok ? status : "translator_unverified",
      verificationNote: !response.ok
        ? `Destination returned HTTP ${response.status}; translator not verified.`
        : exact
          ? "Exact translator attribution found in a destination heading."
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
const counts = Object.fromEntries(["translator_verified", "translator_mismatch", "translator_unverified"]
  .map(status => [status, inScope.filter(x => x.status === status).length]));
const report = {
  generatedAt: new Date().toISOString(),
  sourceArtifact: "hikmah-links-candidates",
  expectedTranslatorHeading: expected,
  pagesChecked: results.length,
  inScopeRecords: inScope.length,
  outOfScopeRecords: results.length - inScope.length,
  statusCounts: counts,
  policy: "This is an automated heading-level audit only. No text is copied into the local corpus. Human review is required before corpus inclusion.",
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
