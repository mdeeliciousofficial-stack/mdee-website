const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),base='d31c5ee30f7a6a7ee93c3e07c407dd0468fd53a5';
const {restoreYezza}=require('./yezza-slot.cjs');
const read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const original=p=>execFileSync('git',['show',base+':'+p],{cwd:root,encoding:'utf8',maxBuffer:2e6}).replace(/\r\n/g,'\n');
const cards=s=>[...s.matchAll(/<div class="w-dyn-item catalog-item" role="listitem" data-category="([^"]+)"[^>]*>[\s\S]*?<\/article><\/div>/g)].map(x=>({category:x[1],html:x[0]}));
const decode=s=>s.replace(/&amp;/g,'&').replace(/&#x27;/g,"'").replace(/&quot;/g,'"');
const shopee='https://shopee.com.my/product/82932133/20549631752?d_id=45ff6&uls_trackid=57g8mk2b009l&utm_content=2V2mntnDXBD5PR7kq7pNYTAg8foM',tiktok='https://vt.tiktok.com/ZS9mURdeLQyN9-eSzgF/';
test('one new YEZZA Sambal card has literal owner copy and exact owner URLs',()=>{
 const s=read('home-shop.html'),cs=cards(s),ys=cs.filter(x=>x.html.includes('id="yezza-sambal-tumis-250g"'));assert.equal(ys.length,1,'YEZZA card missing or duplicated');const y=ys[0];
 assert.equal(y.category,'sambal');assert.match(y.html,/<div class="product-name">YEZZA Sambal Tumis Serbaguna<\/div>/);assert.match(y.html,/<p class="catalog-variant">250 g · Pouch<\/p>/);
 assert.match(y.html,/<p class="catalog-description">Versatile sambal tumis for preparing delicious chicken, squid, prawn and other favourite dishes with ease\.<\/p>/);
 assert.match(y.html,/src="asset\/products\/yezza-sambal-tumis-250g\.webp"/);assert.match(y.html,/alt="YEZZA Sambal Tumis Serbaguna — 250 g · Pouch"/);
 const links=[...y.html.matchAll(/<a\b([^>]+)>(Shopee|TikTok)<\/a>/g)];assert.deepEqual(links.map(x=>x[2]),['Shopee','TikTok']);assert.deepEqual(links.map(x=>decode(x[1].match(/href="([^"]+)"/)[1])),[shopee,tiktok]);
 links.forEach(x=>{assert.match(x[1],/target="_blank"/);assert.match(x[1],/rel="noopener noreferrer"/)});
 assert.doesNotMatch(y.html,/<script|<style|<iframe|\bon\w+=/i);
});
test('catalog result total and Sambal count increase once without reordering old cards',()=>{
 const s=read('home-shop.html'),b=original('home-shop.html'),now=cards(s),old=cards(b);
 assert.equal(now.length,old.length+1);assert.equal(now.filter(x=>x.category==='sambal').length,old.filter(x=>x.category==='sambal').length+1);
 assert.deepEqual(now.filter(x=>!x.html.includes('id="yezza-sambal-tumis-250g"')),old);
 assert.match(s,/<p class="catalog-count" id="catalog-results" aria-live="polite">20 products<\/p>/);
});
test('entire current-main page outside new card and exact count stays identical',()=>{
 assert.equal(restoreYezza(read('home-shop.html')),original('home-shop.html'));
});
test('all pre-existing public files and service configuration remain identical',()=>{
 const m=JSON.parse(original('hosting/public-manifest.json'));
 for(const f of m.files)if(f.path!=='home-shop.html')assert.deepEqual(fs.readFileSync(path.join(root,f.path)),execFileSync('git',['show',base+':'+f.path],{cwd:root,maxBuffer:30e6}),f.path);
 for(const p of ['hosting/build.mjs','wrangler.json','vercel.json'])assert.equal(read(p),original(p),p);
});
