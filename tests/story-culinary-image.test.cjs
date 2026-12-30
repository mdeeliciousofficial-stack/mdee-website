const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),base='03023f9885b6fd24e4b7293921b2335db55f557b';
const {restoreYezza}=require('./yezza-slot.cjs');
const read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const original=p=>execFileSync('git',['show',base+':'+p],{cwd:root,encoding:'utf8',maxBuffer:2e6}).replace(/\r\n/g,'\n');
const tag=s=>s.match(/<img\b[^>]*class="about-image-2"[^>]*>/g);
test('only first Our Story illustration uses new WebP with explicit AI/non-staff alt',()=>{
 const tags=tag(read('our-story.html'));assert.equal(tags.length,1);const t=tags[0];
 assert.match(t,/src="asset\/story\/stir-frying-penang-char-koay-teow\.webp"/);
 assert.match(t,/srcset="asset\/story\/stir-frying-penang-char-koay-teow\.webp 1448w"/);
 assert.match(t,/alt="[^"]*AI[^"]*not real MDEE PRIMA staff or premises[^"]*"/);
 assert.doesNotMatch(t,/mdee-sauces-factory-kitchen/);
});
test('frame retains baseline aspect and disclosure is scoped and visible',()=>{
 const s=read('our-story.html');assert.match(s,/aspect-ratio:\s*1446\s*\/\s*1087/);assert.match(s,/object-fit:\s*cover/);
 assert.match(s,/<p class="story-culinary-ai-note">AI-generated culinary illustration; not real MDEE PRIMA staff or premises\.<\/p>/);
});
test('all existing Our Story text, portraits, factory photos, header/footer/scripts stay identical outside the three exact approved slots',()=>{
 let s=read('our-story.html'),b=original('our-story.html');const before=tag(b);assert.equal(before.length,1);
 // Subsequent owner-supplied hero copy is protected by its own complete-base test.
 s=s.replace(/<!-- story-legacy-copy-style:start -->[\s\S]*?<!-- story-legacy-copy-style:end -->\n/,'');
 const content=/<div class="about-content">[\s\S]*?<\/div>(?=<div class="about-image-wrap">)/;
 s=s.replace(content,b.match(content)[0]);
 assert.equal((s.match(/<!-- story-culinary-style:start -->/g)||[]).length,1);
 s=s.replace(/<!-- story-culinary-style:start -->[\s\S]*?<!-- story-culinary-style:end -->\n/,'');
 assert.equal((s.match(/<p class="story-culinary-ai-note">/g)||[]).length,1);
 s=s.replace(/<p class="story-culinary-ai-note">[^<]*<\/p>/,'');
 s=s.replace(tag(s)[0],before[0]);assert.equal(s,b);
});
test('other public pages and protected Counter/GA/social/certification assets unchanged against current main',()=>{
 const m=JSON.parse(original('hosting/public-manifest.json'));
 for(const f of m.files)if(f.path!=='our-story.html'){
  const b=execFileSync('git',['show',base+':'+f.path],{cwd:root,maxBuffer:30e6});
  if(f.path==='home-shop.html')assert.equal(restoreYezza(read(f.path)),b.toString('utf8').replace(/\r\n/g,'\n'),f.path);
  else assert.deepEqual(fs.readFileSync(path.join(root,f.path)),b,f.path);
 }
 for(const p of ['wrangler.json','vercel.json','hosting/build.mjs'])assert.equal(read(p),original(p),p);
});
