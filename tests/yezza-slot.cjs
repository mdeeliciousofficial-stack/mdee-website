// Restore only the owner-approved YEZZA insertion and catalog result total.
// Current-main whole-page and literal-card assertions live in yezza-product.test.cjs.
exports.restoreYezza=s=>s.replace(/\r\n/g,'\n')
 .replace(/\n<!-- yezza-product:start -->[\s\S]*?<!-- yezza-product:end -->\n/,'')
 .replace('<p class="catalog-count" id="catalog-results" aria-live="polite">20 products</p>','<p class="catalog-count" id="catalog-results" aria-live="polite">19 products</p>');
