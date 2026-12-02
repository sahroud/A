/* SAHROUD Nahj internal reader. All reading and search use bundled local data. */
window.__nahjCorpus=null;
window.__nahjCorpusPromise=null;
let nahjSearchRequestId=0;

async function loadNahjCorpus(){
 if(window.__nahjCorpus)return window.__nahjCorpus;
 if(!window.__nahjCorpusPromise)window.__nahjCorpusPromise=Promise.all([
  fetch('./nahj/candidate/hekmat.json').then(r=>{if(!r.ok)throw Error('hekmat.json: '+r.status);return r.json()}),
  fetch('./nahj/candidate/khutba.json').then(r=>{if(!r.ok)throw Error('khutba.json: '+r.status);return r.json()}),
  fetch('./nahj/candidate/nameh.json').then(r=>{if(!r.ok)throw Error('nameh.json: '+r.status);return r.json()})
 ]).then(([hekmat,khutba,nameh])=>(window.__nahjCorpus={hekmat:hekmat.filter(rec=>Number(rec.number)>=1&&Number(rec.number)<=169),khutba:khutba.filter(rec=>Number(rec.number)===1),nameh:nameh.filter(rec=>Number(rec.number)===1)})).catch(e=>{window.__nahjCorpusPromise=null;throw e});
 return window.__nahjCorpusPromise;
}

/* Normalize Arabic/Persian orthography so harakat, alef forms and yeh/kaf variants
   do not prevent a useful local search. Original displayed text is never changed. */
function normalizeNahjSearchText(value){
 return String(value||'')
  .normalize('NFKC')
  .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g,'')
  .replace(/ـ/g,'')
  .replace(/[أإآٱ]/g,'ا')
  .replace(/[يى]/g,'ی')
  .replace(/ك/g,'ک')
  .replace(/[ۀة]/g,'ه')
  .replace(/[\u200c\u200f\u200e]/g,' ')
  .replace(/[\u0660-\u0669]/g,d=>String(d.charCodeAt(0)-0x0660))
  .replace(/[\u06F0-\u06F9]/g,d=>String(d.charCodeAt(0)-0x06F0))
  .replace(/\s+/g,' ')
  .trim()
  .toLocaleLowerCase('fa');
}

function nahjRenderRecord(rec){
 $('nahjContent').innerHTML='<div class="readerTop"><b>'+esc(rec.title)+'</b><span>'+fa(rec.segments.length)+' فراز</span></div>'+rec.segments.map(seg=>'<article class="verse"><div class="status">'+(seg.titlePersian?esc(seg.titlePersian)+' · ':'')+'فراز '+fa(seg.number)+'</div>'+(seg.titleArabic?'<div class="status" style="text-align:center">'+esc(seg.titleArabic)+'</div>':'')+'<div class="arabic">'+esc(seg.arabic)+'</div><div class="translation">'+esc(seg.persian)+'</div></article>').join('');
 $('nahjStatus').textContent='متن داخلی آزمایشی بارگذاری شد؛ محتوای این نسخه هنوز در حال مقابله با منبع است و ممکن است شماره‌گذاری بعضی حکمت‌ها نیازمند اصلاح باشد.';
}

function openNahjRecord(type,number){
 nahjSearchRequestId++;
 const rec=(window.__nahjCorpus?.[type]||[]).find(x=>Number(x.number)===Number(number));if(!rec)return;
 $('nahjType').value=type;updateNahjRange();$('nahjNumber').value=String(number);updateNahjSelection();
 if(typeof selectNahjSection==='function'){document.querySelectorAll('.nahjSectionCard').forEach(el=>el.classList.remove('active'));const key=type==='hekmat'?'Hekmat':type==='khutba'?'Khutba':'Nameh';$('nahjSection'+key)?.classList.add('active');$('nahjNumberLabel').textContent='انتخاب '+nahjPluralLabel(type)+' از همین بخش';}
 saveNahjStudy(false);nahjRenderRecord(rec);
}

async function loadNahj(save=true){
 nahjSearchRequestId++;
 const request=++nahjRequestId,t=$('nahjType').value,raw=$('nahjNumber').value,isAll=raw==='all',n=isAll?'all':(Number(raw)||1),box=$('nahjContent');
 updateNahjSelection();if(save)saveNahjStudy(false);
 $('nahjStatus').textContent='در حال خواندن فایل‌های داخلی آزمایشی نهج‌البلاغه…';
 box.innerHTML='<div class="status" style="padding:12px">در حال بارگذاری متن ذخیره‌شده در خود نرم‌افزار…</div>';
 try{
  await loadNahjCorpus();if(request!==nahjRequestId)return;
  if(typeof updateNahjSectionCounts==='function')updateNahjSectionCounts(window.__nahjCorpus);
  if(isAll){
   const records=window.__nahjCorpus[t]||[];
   box.innerHTML='<div class="status">فهرست '+nahjPluralLabel(t)+' · متن‌ها از فایل داخلی نرم‌افزار</div>'+records.map(rec=>'<button class="btn light" style="display:block;width:100%;margin:7px 0;text-align:right" onclick="openNahjRecord(\''+t+'\','+rec.number+')">'+esc(rec.title)+' · '+fa(rec.segments.length)+' فراز</button>').join('');
   $('nahjStatus').textContent='فهرست داخلی آزمایشی آماده است؛ برای خواندن، یکی از موارد را انتخاب کنید.';
  }else{
   const rec=(window.__nahjCorpus[t]||[]).find(x=>Number(x.number)===n);
   if(!rec)throw Error('این بخش در مجموعهٔ فعلی موجود نیست.');
   nahjRenderRecord(rec);
  }
 }catch(e){if(request!==nahjRequestId)return;$('nahjStatus').textContent='خواندن متن داخلی ممکن نشد: '+e.message;box.innerHTML='<div class="status">فایل‌های نهج‌البلاغه بارگذاری نشدند. مسیر فایل‌های داخلی را بررسی کنید.</div>'}
}

async function searchNahjSource(){
 const request=++nahjSearchRequestId;
 const raw=($('nahjSearch').value||'').trim(),q=normalizeNahjSearchText(raw);
 if(!q){$('nahjStatus').textContent='عبارت مورد جست‌وجو را وارد کنید.';return}
 $('nahjStatus').textContent='در حال جست‌وجو در متن‌های داخلی آزمایشی…';
 try{
  await loadNahjCorpus();
  if(request!==nahjSearchRequestId)return;
  const records=[...window.__nahjCorpus.hekmat,...window.__nahjCorpus.khutba,...window.__nahjCorpus.nameh],hits=[];
  for(const rec of records)for(const seg of rec.segments||[]){
   const persian=normalizeNahjSearchText(seg.persian),arabic=normalizeNahjSearchText(seg.arabic);
   if(persian.includes(q)||arabic.includes(q))hits.push({rec,seg});
  }
  $('nahjStatus').textContent=hits.length?'نتیجه جست‌وجو: '+fa(hits.length)+' فراز · نمایش حداکثر ۱۰۰ نتیجه':'عبارت موردنظر در متن‌های موجود پیدا نشد.';
  $('nahjContent').innerHTML=hits.slice(0,100).map(x=>'<article class="verse"><b>'+esc(x.rec.title)+' · فراز '+fa(x.seg.number)+'</b><div class="arabic">'+esc(x.seg.arabic)+'</div><div class="translation">'+esc(x.seg.persian)+'</div><button class="btn light" onclick="openNahjRecord(\''+x.rec.type+'\','+x.rec.number+')">رفتن به متن کامل</button></article>').join('');
 }catch(e){if(request!==nahjSearchRequestId)return;$('nahjStatus').textContent='جست‌وجوی داخلی ناموفق بود: '+e.message}
}
