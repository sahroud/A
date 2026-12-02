import fs from "node:fs/promises";
const urls = [
  "https://fa.balaghah.net/balagha/336/",
  "https://fa.balaghah.net/balagha/1-2/",
  "https://fa.balaghah.net/balagha/1/"
];
const out = [];
for (const url of urls) {
  const res = await fetch(url, {headers:{"user-agent":"SAHROUD-Nahj-Extractor/1.0"}, signal:AbortSignal.timeout(20000)});
  const html = await res.text();
  const heading = html.indexOf("نهج البلاغه ترجمه استاد شیخ حسین انصاریان");
  const title = html.indexOf("خطبه اول") >= 0 ? html.indexOf("خطبه اول") : html.indexOf("حکمت");
  const around = heading >= 0 ? html.slice(Math.max(0, heading-3500), Math.min(html.length, heading+18000)) : html.slice(Math.max(0,title-1000), Math.min(html.length,title+18000));
  out.push({url,httpStatus:res.status,htmlLength:html.length,headingFound:heading>=0,sample:around});
}
await fs.mkdir("tasbih/nahj/audit",{recursive:true});
await fs.writeFile("tasbih/nahj/audit/source-structure-samples.json",JSON.stringify(out,null,2));
console.log(JSON.stringify(out.map(x=>({url:x.url,status:x.httpStatus,length:x.htmlLength,heading:x.headingFound,sampleLength:x.sample.length})),null,2));
