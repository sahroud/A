import fs from "node:fs/promises";
import path from "node:path";

const candidateDir = process.env.NAHJ_CANDIDATE_DIR || "tasbih/nahj/candidate";
const independentDir = process.env.NAHJ_INDEPENDENT_DIR || "tasbih/nahj/independent-candidate";
const outputDir = process.env.NAHJ_DIFF_OUTPUT_DIR || "tasbih/nahj/audit";

function normalize(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .replace(/ـ/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[\u200c\u200e\u200f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLocaleLowerCase("fa");
}
function textOf(record, field) {
  return (record.segments || []).map(s => s[field] || "").join(" ");
}
function normalizeArabic(value) {
  return normalize(value)
    .replace(/وقد مضى هذا الكلام[\s\S]*$/u, "")
    .replace(/وقالعلیهالسلام/g, "")
    .replace(/^قالعلیهالسلام/u, "");
}
function normalizePersian(value) {
  return normalize(value).replace(/تکرارشماره[۰-۹0-9٠-٩]*/gu, "");
}
function words(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .replace(/ـ/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[\u200c\u200e\u200f]/g, " ")
    .toLocaleLowerCase("fa")
    .match(/[\p{L}\p{N}]{2,}/gu) || [];
}
function containsMeaningful(a, b) {
  return Math.min(a.length, b.length) > 40 && (a.includes(b) || b.includes(a));
}
function similarity(a, b) {
  const aa = new Set(words(a));
  const bb = new Set(words(b));
  if (!aa.size || !bb.size) return 0;
  let common = 0;
  for (const word of aa) if (bb.has(word)) common++;
  return common / (aa.size + bb.size - common);
}

const candidate = JSON.parse(await fs.readFile(path.join(candidateDir, "hekmat.json"), "utf8"));
const independent = JSON.parse(await fs.readFile(path.join(independentDir, "hekmat.json"), "utf8"));
if (candidate.length !== 480 || independent.length !== 480) throw new Error("Both corpora must contain 480 wisdom records.");

const independentByNumber = new Map(independent.map(r => [Number(r.number), r]));
const report = [];
for (const source of candidate) {
  const number = Number(source.number);
  const target = independentByNumber.get(number);
  const sourceArabic = normalizeArabic(textOf(source, "arabic"));
  const sourcePersian = normalizePersian(textOf(source, "persian"));
  const targetArabic = normalizeArabic(textOf(target, "arabic"));
  const targetPersian = normalizePersian(textOf(target, "persian"));
  const arabicSameNumber = sourceArabic === targetArabic || containsMeaningful(sourceArabic, targetArabic);
  const persianSameNumber = sourcePersian === targetPersian || containsMeaningful(sourcePersian, targetPersian);
  const exactArabicElsewhere = independent.filter(r => Number(r.number) !== number && normalizeArabic(textOf(r, "arabic")) === sourceArabic).map(r => Number(r.number));
  const containedElsewhere = independent.filter(r => Number(r.number) !== number).filter(r => {
    const other = normalizeArabic(textOf(r, "arabic"));
    return Math.min(other.length, sourceArabic.length) > 40 && (other.includes(sourceArabic) || sourceArabic.includes(other));
  }).map(r => Number(r.number));
  const ranked = independent
    .filter(r => Number(r.number) !== number)
    .map(r => ({ number: Number(r.number), score: similarity(normalizeArabic(textOf(source, "arabic")), normalizeArabic(textOf(r, "arabic"))) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  let status = "text_mismatch_same_number";
  const independentTranslationMissing = !targetPersian && Boolean(sourcePersian);
  if (arabicSameNumber && persianSameNumber) status = "exact_match_same_number";
  else if (arabicSameNumber && independentTranslationMissing && source.repeatNote) status = "arabic_match_same_number_independent_repeat_translation_unavailable";
  else if (arabicSameNumber) status = "arabic_match_same_number_translation_or_note_difference";
  else if (exactArabicElsewhere.length || containedElsewhere.length) status = "candidate_text_found_at_other_number";
  report.push({
    number, status, arabicSameNumber, persianSameNumber, independentTranslationMissing,
    exactArabicElsewhere, containedElsewhere,
    bestOtherNumberMatches: ranked,
    candidateSource: source.source,
    independentSource: target.source
  });
}

const counts = Object.fromEntries([...new Set(report.map(x => x.status))].map(s => [s, report.filter(x => x.status === s).length]));
const markdown = [
  "# Independent Nahj corpus comparison",
  "",
  `- Candidate records: ${candidate.length}`,
  `- Independent Ansiarian records: ${independent.length}`,
  "",
  "## Status counts",
  ...Object.entries(counts).map(([k, v]) => `- ${k}: ${v}`),
  "",
  "## Records requiring review",
  ...report.filter(x => x.status !== "exact_match_same_number").map(x =>
    `- ${x.number}: ${x.status}; Arabic same number=${x.arabicSameNumber}; Persian same number=${x.persianSameNumber}; exact other numbers=[${x.exactArabicElsewhere.join(",")}]; contained other numbers=[${x.containedElsewhere.join(",")}]; best=[${x.bestOtherNumberMatches.map(m => m.number + ":" + m.score.toFixed(2)).join(", ")}]`
  )
].join("\n") + "\n";

await fs.mkdir(outputDir, { recursive: true });
await fs.writeFile(path.join(outputDir, "independent-corpus-diff.json"), JSON.stringify({
  generatedAt: new Date().toISOString(),
  candidateSource: "fa.balaghah.net",
  independentSource: "persianquran.com — explicit Ansiarian translation heading",
  counts,
  results: report
}, null, 2) + "\n");
await fs.writeFile(path.join(outputDir, "independent-corpus-diff.md"), markdown);
console.log(JSON.stringify({ counts, reviewRecords: report.filter(x => x.status !== "exact_match_same_number").length }, null, 2));
