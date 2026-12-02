// Parse Persian/Arabic hikmah titles without relying on URL IDs.
const numberWords = new Map([
  ["یکم",1],["اول",1],["یک",1],["دوم",2],["دو",2],["سوم",3],["سه",3],
  ["چهارم",4],["چهار",4],["پنجم",5],["پنج",5],["ششم",6],["شش",6],
  ["هفتم",7],["هفت",7],["هشتم",8],["هشت",8],["نهم",9],["نه",9],
  ["دهم",10],["ده",10],["یازدهم",11],["یازده",11],["دوازدهم",12],["دوازده",12],
  ["سیزدهم",13],["سیزده",13],["چهاردهم",14],["چهارده",14],["پانزدهم",15],["پانزده",15],
  ["شانزدهم",16],["شانزده",16],["هفدهم",17],["هفده",17],["هجدهم",18],["هجده",18],
  ["نوزدهم",19],["نوزده",19],["بیستم",20],["بیست",20],["سی‌ام",30],["سیم",30],["سی",30],["ام",0],
  ["چهلم",40],["چهل",40],["پنجاهم",50],["پنجاه",50],["شصتم",60],["شصت",60],
  ["هفتادم",70],["هفتاد",70],["هشتادم",80],["هشتاد",80],["نودم",90],["نود",90],
  ["صدم",100],["یکصد",100],["صد",100],["دویستم",200],["دویست",200],
  ["سیصدم",300],["سیصد",300],["چهارصدم",400],["چهارصد",400]
]);

export function hikmahNumber(title) {
  const value = String(title || "")
    .replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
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
    total += numberWords.get(t);
    found = true;
  }
  return found ? total : null;
}
