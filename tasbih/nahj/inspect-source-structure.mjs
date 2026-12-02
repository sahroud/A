import fs from "node:fs/promises";
const urls = [
  "https://fa.balaghah.net/balagha/336/",
  "https://fa.balaghah.net/balagha/1-2/",
  "https://fa.balaghah.net/balagha/1/"
];
const out = [];
for (const url of urls) {
  const res = await fetch(url, {headers:{"user-agent":"SAHROUD-Nahj-Extractor/1.0"}, signal:AbortSignal.timeout(25000)});
  const html = await res.text();
  const headingFound = html.includes("نهج البلاغه ترجمه استاد شیخ حسین انصاریان");
  const fieldNames = [...html.matchAll(/"acf_field_list"\\s*:\\s*"([^"]+)"/g)].map(m=>m[1]);
  const uniqueFields = [...new Set(fieldNames)];
  const widgetCounts = Object.fromEntries(uniqueFields.map(field => [field, fieldNames.filter(x=>x===field).length]));
  const contentSamples = [];
  for (const field of uniqueFields) {
    const escaped = field.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&");
    const re = new RegExp('data-settings="([^"]*\\\\?"acf_field_list\\\\?"\\\\s*:\\\\s*\\\\?"'+escaped+'\\\\?"[^"]*)"[^>]*>[\\s\\S]{0,900}?dynamic-content-for-elementor-acf[^>]*>([\\s\\S]{0,1800}?)<\\\\/div>', 'g');
    let m, n=0;
    while ((m=re.exec(html)) && n<2) { contentSamples.push({field,html:m[2].slice(0,900)}); n++; }
  }
  out.push({url,httpStatus:res.status,htmlLength:html.length,headingFound,fieldWidgetCounts:widgetCounts,fieldWidgetTotal:fieldNames.length,contentSamples});
}
await fs.mkdir("tasbih/nahj/audit",{recursive:true});
await fs.writeFile("tasbih/nahj/audit/source-structure-samples.json",JSON.stringify(out,null,2));
console.log(JSON.stringify(out.map(({url,httpStatus,htmlLength,headingFound,fieldWidgetCounts,fieldWidgetTotal})=>({url,httpStatus,htmlLength,headingFound,fieldWidgetCounts,fieldWidgetTotal})),null,2));
