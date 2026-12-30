const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),base='96e9302f6b5c3c7c7267e57851e1113cf1db5da5';
const {restoreYezza}=require('./yezza-slot.cjs');
const read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const original=p=>execFileSync('git',['show',base+':'+p],{cwd:root,encoding:'utf8',maxBuffer:2e6}).replace(/\r\n/g,'\n');
const slot=s=>s.match(/<div class="about-content">[\s\S]*?<\/div>(?=<div class="about-image-wrap">)/g);
const plain=s=>s.replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
const expected={title:'Authentic Penang Flavours. A Legacy Since 2006.',subtitle:'Rooted in Heritage. Crafted with Passion. Made for Every Kitchen.',paragraphs:[
 'Our story began in 2006, inspired by a deep passion for Penang’s rich culinary heritage and the unmistakable flavours that make its food truly special.',
 "What started with M'DEE's signature Char Koay Teow sauce has grown into a diverse range of authentic sauces, cooking pastes and sambal, thoughtfully developed to help home cooks, restaurants and food businesses recreate their favourite dishes with ease, convenience and confidence.",
 'Today, through MDEE PRIMA SDN. BHD., we continue to bring together traditional culinary knowledge and modern food production at our manufacturing facility in PERDA Food Park, Tasik Gelugor, Penang. Our commitment to quality, consistency and customer satisfaction remains at the heart of everything we do.',
 'From our humble beginnings to a growing presence in Malaysia’s digital marketplace, our vision remains unchanged: to preserve the authentic taste of Penang, make it accessible to every kitchen and carry this culinary heritage forward for generations to come.'
]};
test('hero heading, subtitle and four paragraphs reproduce owner copy exactly',()=>{
 const slots=slot(read('our-story.html'));assert.equal(slots.length,1);const s=slots[0];
 assert.equal(plain(s.match(/<h1>([\s\S]*?)<\/h1>/)[1]),expected.title);
 assert.equal(plain(s.match(/<p class="story-v3-subheading">([\s\S]*?)<\/p>/)[1]),expected.subtitle);
 assert.deepEqual([...s.matchAll(/<p>([\s\S]*?)<\/p>/g)].map(x=>plain(x[1])),expected.paragraphs);
 assert.equal(plain(s.match(/<p class="story-v3-tagline">([\s\S]*?)<\/p>/)[1]),'RAHSIA RASA ORI PENANG');
});
test('whole page outside approved first text block and scoped layout style equals current main',()=>{
 let s=read('our-story.html'),b=original('our-story.html');assert.equal(slot(s).length,1);assert.equal(slot(b).length,1);
 s=s.replace(/<!-- story-legacy-copy-style:start -->[\s\S]*?<!-- story-legacy-copy-style:end -->\n/,'');
 s=s.replace(slot(s)[0],slot(b)[0]);assert.equal(s,b);
});
test('new layout rules preserve fonts/colors and are scoped to the first hero',()=>{
 const s=read('our-story.html').match(/<!-- story-legacy-copy-style:start -->([\s\S]*?)<!-- story-legacy-copy-style:end -->/);assert.ok(s,'scoped style missing');
 assert.ok(s[1].includes('text-wrap: balance'));assert.ok(s[1].includes('.story-v3 .story-v3-hero'));
 assert.doesNotMatch(s[1],/font-family|color\s*:|\.story-profile|\.mdee-|img\s*\{/);
});
test('all other public pages, images and service assets remain byte-identical',()=>{
 const m=JSON.parse(original('hosting/public-manifest.json'));
 for(const f of m.files)if(f.path!=='our-story.html'){
  const b=execFileSync('git',['show',base+':'+f.path],{cwd:root,maxBuffer:30e6});
  if(f.path==='home-shop.html')assert.equal(restoreYezza(read(f.path)),b.toString('utf8').replace(/\r\n/g,'\n'),f.path);
  else assert.deepEqual(fs.readFileSync(path.join(root,f.path)),b,f.path);
 }
 for(const p of ['wrangler.json','vercel.json','hosting/build.mjs'])assert.equal(read(p),original(p),p);
});
