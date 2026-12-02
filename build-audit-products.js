// Builds data/shop/audit-products.json — the lookup the Shop Account Audit modal uses to
// put a product image and the brand's TAP campaign behind each "Proven Winners" row.
//
// Joins three feeds that CI already tracks:
//   data/shop/tap-products.csv    Product ID, Product Name, Total Commission Rate, VS, Campaign ID
//   data/shop/tap-links.csv       CAMPAIGN ID -> Link, Name (brand)
//   data/shop/product-images.json product ID -> image URL
//
// Reads the CSVs directly rather than js/product-data.js (which build-product-data.js
// generates from the same feeds): that file is 4.8 MB because it carries the whole TAP
// catalog, and the modal only ever needs the handful of products actually suggested to
// creators. Same source data, ~6 KB instead of ~4,800.
//
// Only ~40% of suggested products are TAP campaign products. The rest legitimately have no
// image and no link anywhere in the repo, and the modal renders a placeholder for them.
// Image and link are independent — a product can have one without the other.

const fs = require('fs');
const path = require('path');

const shopDir = path.join(__dirname, 'data', 'shop');

function parseCSV(text) {
    const rows = [];
    let row = [], cur = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '"') {
            if (inQ && text[i + 1] === '"') { cur += '"'; i++; }
            else inQ = !inQ;
        } else if (c === ',' && !inQ) { row.push(cur); cur = ''; }
        else if ((c === '\n' || c === '\r') && !inQ) {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(cur); cur = '';
            if (row.some(v => v.trim() !== '')) rows.push(row);
            row = [];
        } else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); if (row.some(v => v.trim() !== '')) rows.push(row); }
    return rows;
}

// MUST stay byte-identical to saNorm() in js/shop-audit.js or matches silently vanish.
function norm(s) {
    return String(s == null ? '' : s)
        .toLowerCase()
        .replace(/’/g, "'")
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

// product-images.json was scraped from HTML, so its URLs carry entity-encoded separators
// ("...?dr=12190&amp;t=555f072d"). The client renders the thumbnail through innerHTML with
// saEsc(), which escapes the "&" again — the browser then decodes ONE level and the URL
// keeps a literal "&amp;", which the TikTok CDN rejects. Decode here so what we store is a
// clean URL and saEsc round-trips correctly.
function decodeEntities(url) {
    return String(url || '')
        .replace(/&amp;/g, '&')
        .replace(/&#38;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
}

// Both product feeds are laid out as repeating slots:
//   Creator, <name 1>, <gmv 1>, <name 2>, <gmv 2>, ...
// Historically these were read positionally with a hardcoded stride of 2. Adding a
// "Product ID" column upstream would shift every index and silently corrupt the parse, so
// resolve the columns from the HEADER instead and treat an id column as optional.
// Today no feed has one, and this must produce byte-identical output until one appears.
function resolveFeedColumns(headers) {
    const h = (headers || []).map(x => String(x || '').trim());
    const slots = [], categories = [];

    for (let k = 1; k <= 5; k++) {
        // "Top 3 Product" / "Suggested Product 3" — but NOT "Top 3 Product GMV" or a category
        const nameIdx = h.findIndex(x =>
            new RegExp('^(top\\s*' + k + '\\s*product|suggested\\s*product\\s*' + k + ')$', 'i').test(x));
        if (nameIdx < 0) continue;
        const gmvIdx = h.findIndex(x =>
            new RegExp('^(top\\s*' + k + '\\s*product\\s*gmv|total\\s*gmv\\s*' + k + ')$', 'i').test(x));
        const idIdx = h.findIndex(x =>
            new RegExp('^(top\\s*' + k + '\\s*)?(product\\s*_?id|sku(\\s*id)?)(\\s*' + k + ')?$', 'i').test(x));
        slots.push({ name: nameIdx, gmv: gmvIdx, id: idIdx >= 0 ? idIdx : null });
    }

    for (let k = 1; k <= 2; k++) {
        const nameIdx = h.findIndex(x => new RegExp('^top\\s*' + k + '\\s*category$', 'i').test(x));
        if (nameIdx < 0) continue;
        const gmvIdx = h.findIndex(x => new RegExp('^top\\s*' + k + '\\s*category\\s*gmv$', 'i').test(x));
        categories.push({ name: nameIdx, gmv: gmvIdx });
    }

    // Unrecognised header — fall back to the legacy fixed layout rather than dropping rows.
    if (!slots.length) {
        for (let k = 0; k < 5; k++) slots.push({ name: 1 + k * 2, gmv: 2 + k * 2, id: null });
        categories.push({ name: 11, gmv: 12 }, { name: 13, gmv: 14 });
    }
    return { slots, categories };
}

function readCSV(name) {
    const p = path.join(shopDir, name);
    if (!fs.existsSync(p)) throw new Error('missing feed: data/shop/' + name);
    const rows = parseCSV(fs.readFileSync(p, 'utf8'));
    const headers = (rows[0] || []).map(h => h.trim());
    return { rows, headers, col: n => headers.indexOf(n) };
}

// ── campaign id -> { link, brand } ──────────────────────────────────────────
const tl = readCSV('tap-links.csv');
const cIdIdx = tl.col('CAMPAIGN ID'), cLinkIdx = tl.col('Link'), cNameIdx = tl.col('Name');
if (cIdIdx < 0 || cLinkIdx < 0) throw new Error('tap-links.csv: expected "CAMPAIGN ID" and "Link" columns');

const campaigns = {};
for (let i = 1; i < tl.rows.length; i++) {
    const r = tl.rows[i];
    const id = (r[cIdIdx] || '').trim();
    if (!id) continue;
    campaigns[id] = { link: (r[cLinkIdx] || '').trim(), brand: (r[cNameIdx] || '').trim() };
}

// ── local link overrides (data/shop/tap-links-local.csv, written by the Shop-api tool) ──
// Precedence: local product row > local campaign row > Sheet link. Only the link changes.
// Missing or header-only file = no change.
const localProductLinks = new Map();
const localPath = path.join(shopDir, 'tap-links-local.csv');
if (fs.existsSync(localPath)) {
    const lrows = parseCSV(fs.readFileSync(localPath, 'utf8'));
    const lh = (lrows[0] || []).map(h => h.trim().toLowerCase());
    const lc = lh.indexOf('campaign id'), lp = lh.indexOf('product id'), ll = lh.indexOf('link');
    for (let i = 1; i < lrows.length; i++) {
        const r = lrows[i];
        const cid = lc >= 0 ? (r[lc] || '').trim() : '';
        const pid = lp >= 0 ? (r[lp] || '').trim() : '';
        const link = ll >= 0 ? (r[ll] || '').trim() : '';
        if (!cid || !link) continue;
        if (!campaigns[cid]) {
            console.warn(`Warning: tap-links-local.csv campaign ${cid} is not in tap-links.csv - ignored`);
            continue;
        }
        if (pid) localProductLinks.set(cid + '|' + pid, link);
        else campaigns[cid].link = link;
    }
}

// ── product images ──────────────────────────────────────────────────────────
const imgPath = path.join(shopDir, 'product-images.json');
const images = fs.existsSync(imgPath) ? JSON.parse(fs.readFileSync(imgPath, 'utf8')) : {};

// ── product name -> record ──────────────────────────────────────────────────
// The TAP export truncates long names to ~50 chars with a trailing "...", while
// sugg-products.csv carries the full name. Truncated entries therefore go into a
// prefix list matched with startsWith, longest-first so a short prefix can't win
// over a more specific one. This list is build-time only — see the payload note below.
const tp = readCSV('tap-products.csv');
const pName = tp.col('Product Name'), pId = tp.col('Product ID'),
      pComm = tp.col('Total Commission Rate'), pVs = tp.col('VS'),
      pCid = tp.col('Campaign ID'), pCname = tp.col('Campaign Name');
if (pName < 0 || pId < 0) throw new Error('tap-products.csv: expected "Product Name" and "Product ID" columns');

const exact = new Map();
const prefixes = [];

for (let i = 1; i < tp.rows.length; i++) {
    const r = tp.rows[i];
    const raw = (r[pName] || '').trim();
    if (!raw) continue;
    const truncated = /\.\.\.$/.test(raw);
    const key = norm(raw.replace(/\.\.\.$/, ''));
    if (!key) continue;

    const id = (r[pId] || '').trim();
    const camp = campaigns[(r[pCid] || '').trim()] || {};
    // "Total Commission Rate" is a multiline cell — "20%\nvs. open collab 15%" — and its
    // second line duplicates the VS column. Keep only the rate, or the stat tile renders
    // the comparison twice and leaks a newline.
    const commission = (r[pComm] || '').split('\n')[0].trim();
    // Campaign names carry a year suffix ("medicube 2026"); the popup reads as a brand.
    const brand = (camp.brand || (pCname >= 0 ? (r[pCname] || '') : ''))
        .trim().replace(/\s+20\d{2}$/, '');
    // Image and TAP campaign are INDEPENDENT joins: name -> campaign (link) and
    // product id -> image. A product with a campaign but no cached image must still
    // surface its TAP link, so an empty image never suppresses the rest of the record.
    const rec = {
        image: decodeEntities(images[id] || ''),
        link: localProductLinks.get((r[pCid] || '').trim() + '|' + id) || camp.link || '',
        commission: commission,
        brand: brand,
        vs: pVs >= 0 ? (r[pVs] || '').split('\n')[0].trim() : '',
        productId: id,
        campaignId: (r[pCid] || '').trim()
    };

    if (truncated) prefixes.push({ key, rec });
    else if (!exact.has(key)) exact.set(key, rec);
}
prefixes.sort((a, b) => b.key.length - a.key.length);

// Minimum catalog-key length before we'll accept a mid-string match. The suggestions feed
// sometimes carries a marketing/brand prefix the TAP export doesn't ("sacheu LIP LINER
// STAY-N..." vs "LIP LINER STAY-N..."), so a strict startsWith misses a product we do have
// a campaign for. 40 chars of exact text is long enough that a collision is implausible,
// and we still refuse the match if it resolves to more than one campaign — a missing image
// is fine, a wrong TAP link is not.
const MIN_CONTAINS_KEY = 40;

function lookup(name) {
    const n = norm(name);
    if (!n) return null;
    if (exact.has(n)) return { rec: exact.get(n), how: 'exact' };
    for (const p of prefixes) if (n.startsWith(p.key)) return { rec: p.rec, how: 'prefix' };

    // Widened, still conservative: unique long substring.
    const hits = [];
    for (const [key, rec] of exact) if (key.length >= MIN_CONTAINS_KEY && n.includes(key)) hits.push(rec);
    for (const p of prefixes) if (p.key.length >= MIN_CONTAINS_KEY && n.includes(p.key)) hits.push(p.rec);
    if (hits.length) {
        const links = new Set(hits.map(h => h.link));
        if (links.size === 1) return { rec: hits[0], how: 'contains' };
        return null;   // ambiguous across campaigns — refuse rather than guess
    }
    return null;
}

// ── keep only products the audit can actually surface ───────────────────────
// Suggestions repeat heavily (129 unique products across 259 creators), so scoping the
// output to referenced names keeps this at a few KB instead of ~1.1 MB.
// Both product lists in the modal get the same treatment:
//   sugg-products.csv = "Proven Winners To Add" (curated shortlist, 129 unique products)
//   top-products.csv  = "Top 5 Products"        (what each creator actually sells, 1025 unique)
// The second is a long tail, so its TAP coverage is far lower — that is a property of the
// TAP catalog's size, not of the matcher.
const out = {};
const unmatchedNames = new Map();
const perCreator = [];
const feeds = {};

function auditFeed(file, label) {
    const src = readCSV(file);
    const cols = resolveFeedColumns(src.headers);
    const st = { label, cells: 0, tapMatched: 0, tapUrl: 0, imaged: 0, unmatched: 0,
                 imagedTap: 0, imagedNonTap: 0, byMethod: {}, creatorsWithTap: 0, creators: 0,
                 hasProductId: cols.slots.some(s => s.id != null), imagedById: 0, tapNoImage: 0 };
    for (let i = 1; i < src.rows.length; i++) {
        const r = src.rows[i];
        const handle = (r[0] || '').trim();
        if (!handle) continue;
        st.creators++;
        let cTap = 0, cImg = 0, cCount = 0;
        for (const slot of cols.slots) {
            const name = (r[slot.name] || '').trim();
            if (!name) continue;
            st.cells++; cCount++;
            const n = norm(name);

            // IMAGE JOIN — independent of TAP. An exact product id, when the export ever
            // carries one, is authoritative and needs no title matching.
            const productId = slot.id != null ? (r[slot.id] || '').trim() : '';
            let image = productId && images[productId] ? decodeEntities(images[productId]) : '';
            if (image) st.imagedById++;

            // TAP JOIN — title-based, SKU-level, deliberately unaffected by any product id.
            const hit = lookup(name);
            if (!hit) {
                st.unmatched++;
                if (!unmatchedNames.has(n)) unmatchedNames.set(n, name);
                // A product can still have an image without a TAP campaign.
                if (image && !out[n]) out[n] = [image, '', '', '', ''];
                if (image) { st.imaged++; cImg++; st.imagedNonTap++; }
                continue;
            }
            st.tapMatched++;
            st.byMethod[hit.how] = (st.byMethod[hit.how] || 0) + 1;
            if (hit.rec.link) { st.tapUrl++; cTap++; }
            if (!image) image = hit.rec.image;
            if (hit.rec.link && !image) st.tapNoImage++;
            if (image) {
                st.imaged++; cImg++;
                // Image coverage split by TAP membership — if these two ever move together
                // perfectly it means TAP is being used as an image proxy again.
                if (hit.rec.link) st.imagedTap++; else st.imagedNonTap++;
            }
            // Serialised as an array to keep the payload small; index 0 (image) may be ""
            // while index 1 (TAP link) is populated — treat them independently.
            if (!out[n]) out[n] = [image, hit.rec.link, hit.rec.commission, hit.rec.brand, hit.rec.vs];
        }
        if (cTap) st.creatorsWithTap++;
        perCreator.push({ handle, feed: label, recommendations: cCount, tap: cTap, images: cImg });
    }
    feeds[label] = st;
    return st;
}

const suggStats = auditFeed('sugg-products.csv', 'provenWinners');
const topStats  = auditFeed('top-products.csv', 'topProducts');

// Prefix resolution happens HERE, at build time — a name that only matched a truncated
// catalog entry is still stored under its full normalised name. So the client does a plain
// exact lookup and needs no prefix list, which keeps this file at a few KB instead of ~180
// (400 prefix records carry a full image URL each). CI rebuilds this alongside
// sugg-products.csv, so a name can only miss between a CSV push and that rebuild — and the
// modal already renders a placeholder for unmatched products.
const pct = (a, b) => (b ? (a / b * 100).toFixed(1) : '0') + '%';
const totals = ['cells','tapMatched','tapUrl','imaged','unmatched','imagedTap','imagedNonTap','imagedById','tapNoImage']
    .reduce((o, k) => (o[k] = suggStats[k] + topStats[k], o), {});
const nonTapCells = totals.cells - totals.tapUrl;

const diagnostics = {
    displayedProducts: totals.cells,
    tapCampaignMatched: totals.tapMatched,
    tapUrlPresent: totals.tapUrl,
    imageMatched: totals.imaged,
    unmatchedProducts: totals.unmatched,
    // TAP rows with no image. Since the ID join now finds images for non-TAP products
    // too, image count can EXCEED tap count — never derive this by subtraction.
    tapWithoutImage: totals.tapNoImage,
    imagesResolvedByProductId: totals.imagedById,
    imagesResolvedByTapCatalog: totals.imaged - totals.imagedById,
    matchedWithoutTapUrl: totals.tapMatched - totals.tapUrl,
    // The headline check: if non-TAP image coverage stays 0%, images are still coming
    // only from the TAP catalog — i.e. TAP membership is acting as an image proxy.
    imageCoverageTapProducts: pct(totals.imagedTap, totals.tapUrl),
    imageCoverageNonTapProducts: pct(totals.imagedNonTap, nonTapCells),
    byFeed: Object.fromEntries(Object.entries(feeds).map(([k, s]) => [k, {
        recommendations: s.cells, tap: s.tapUrl, images: s.imaged,
        tapPct: pct(s.tapUrl, s.cells), imagePct: pct(s.imaged, s.cells),
        creators: s.creators, creatorsWithTap: s.creatorsWithTap
    }])),
    uniqueProducts: Object.keys(out).length,
    uniqueUnmatched: unmatchedNames.size,
    unmatchedSample: [...unmatchedNames.values()].slice(0, 10)
};

const payload = { products: out, diagnostics: diagnostics };
const outPath = path.join(shopDir, 'audit-products.json');
fs.writeFileSync(outPath, JSON.stringify(payload));

console.log('✓ audit-products.json written — ' + (fs.statSync(outPath).size / 1024).toFixed(1) + ' KB\n');
[suggStats, topStats].forEach(s => {
    console.log('  ' + s.label + ':  ' + s.cells + ' recommendations | TAP ' + s.tapUrl + ' (' +
        pct(s.tapUrl, s.cells) + ') | images ' + s.imaged + ' (' + pct(s.imaged, s.cells) + ')' +
        ' | creators with >=1 TAP: ' + s.creatorsWithTap + '/' + s.creators);
    console.log('      match methods: ' + JSON.stringify(s.byMethod));
});
console.log('\n  AGGREGATE');
console.log('    displayed recommendations      : ' + totals.cells);
console.log('    TAP campaign matched           : ' + totals.tapMatched + ' ' + pct(totals.tapMatched, totals.cells));
console.log('    TAP URL present                : ' + totals.tapUrl + ' ' + pct(totals.tapUrl, totals.cells));
console.log('    image matched                  : ' + totals.imaged + ' ' + pct(totals.imaged, totals.cells));
console.log('    unmatched                      : ' + totals.unmatched + ' ' + pct(totals.unmatched, totals.cells));
console.log('    TAP rows without an image      : ' + diagnostics.tapWithoutImage);
console.log('    images via Product ID          : ' + diagnostics.imagesResolvedByProductId);
console.log('    images via TAP catalog         : ' + diagnostics.imagesResolvedByTapCatalog);
console.log('    TAP products image coverage    : ' + diagnostics.imageCoverageTapProducts);
console.log('    non-TAP products image coverage: ' + diagnostics.imageCoverageNonTapProducts +
    (totals.imagedNonTap === 0 ? '   <- images still come ONLY from the TAP catalog' : ''));

console.log('\n  PER-CREATOR (first 8 of each feed)');
['provenWinners', 'topProducts'].forEach(f => {
    perCreator.filter(c => c.feed === f).slice(0, 8).forEach(c =>
        console.log('    @' + c.handle.padEnd(22) + ' [' + f + '] ' + c.recommendations +
            ' recommendations | TAP ' + c.tap + '/' + c.recommendations +
            ' | images ' + c.images + '/' + c.recommendations));
});

console.log('\n  sample unmatched (no TAP campaign found):');
diagnostics.unmatchedSample.forEach((n, i) => console.log('   ' + (i + 1) + '. ' + n.slice(0, 78)));
