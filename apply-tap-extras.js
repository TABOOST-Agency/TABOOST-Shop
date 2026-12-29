/**
 * Adds TAP campaigns that have a working link but are not in the "Shop Data" sheet.
 *
 * The sheet sync overwrites data/shop/tap-links.csv and tap-products.csv, so these live in
 * data/shop/tap-extras.json and are added to both files on every build. The sheet always
 * wins: a product it already shows through a running campaign is left alone, and a campaign
 * the sheet has with another link is skipped. A campaign stops showing after its End Date
 * (build-product-data.js). Every rate was read from the campaign's own TikTok list.
 * Run by build-dual-products.js, after apply-tap-link-fixes.js.
 */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'data/shop');
const linksPath = path.join(dir, 'tap-links.csv');
const productsPath = path.join(dir, 'tap-products.csv');
const { campaigns } = JSON.parse(fs.readFileSync(path.join(dir, 'tap-extras.json'), 'utf8'));

function parse(text) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (ch === '"') quoted = false;
            else cell += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') { row.push(cell); cell = ''; }
        else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (ch !== '\r') cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const head = (rows.shift() || []).map(h => h.replace(/^\uFEFF/, '').trim());
    return { head, rows: rows.map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()]))) };
}
const quote = v => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
const append = (file, text, head, rows) => rows.length && fs.writeFileSync(file,
    text.replace(/\n*$/, '\n') + rows.map(r => head.map(h => quote(String(r[h] ?? ''))).join(',')).join('\n'));
// MM/DD/YYYY, open through the end of that day (same rule as build-product-data.js)
const running = d => {
    const m = /^(\d+)\/(\d+)\/(\d+)$/.exec(d || '');
    return !m || new Date(+m[3], m[1] - 1, +m[2] + 1) > new Date();
};

const linksText = fs.readFileSync(linksPath, 'utf8');
const productsText = fs.readFileSync(productsPath, 'utf8');
const links = parse(linksText);
const products = parse(productsText);
for (const [file, head, need] of [
    ['tap-links.csv', links.head, ['CAMPAIGN ID', 'Name', 'Link', 'PRIORITY', 'Start Date', 'End Date']],
    ['tap-products.csv', products.head, ['Product ID', 'Product Name', 'Shop Name', 'Category', 'Sale Price',
        'Items Sold', 'Total Commission Rate', 'Campaign ID', 'Campaign Name', '%', 'Rank', 'VS']]]) {
    const missing = need.filter(h => !head.includes(h));
    if (missing.length) throw new Error(`${file}: missing column(s) ${missing.join(', ')}`);
}

const sheetLink = new Map(links.rows.map(r => [r['CAMPAIGN ID'], r]));
const live = new Set(links.rows.filter(r => r.Link && running(r['End Date'])).map(r => r['CAMPAIGN ID']));
const shown = new Set(products.rows.filter(r => live.has(r['Campaign ID'])).map(r => r['Product ID']));

const newLinks = [], newProducts = [];
for (const c of campaigns) {
    if (!running(c.end)) continue;
    const have = sheetLink.get(c.id);
    if (have && have.Link !== c.link) continue;
    const add = c.products.filter(p => !shown.has(p.id));
    if (!add.length) continue;
    if (!have) newLinks.push({ 'CAMPAIGN ID': c.id, Name: c.name, Link: c.link, PRIORITY: 'Other', 'Start Date': c.start, 'End Date': c.end });
    for (const p of add) {
        shown.add(p.id);
        newProducts.push({
            'Product ID': p.id, 'Product Name': p.name, 'Shop Name': p.shop, Category: p.category,
            'Sale Price': p.price, 'Items Sold': p.sold, 'Total Commission Rate': p.rate,
            'Campaign ID': c.id, 'Campaign Name': c.name, '%': p.rate, Rank: '1',
            VS: p.open ? `vs. open collab ${p.open}` : ''
        });
    }
}
append(linksPath, linksText, links.head, newLinks);
append(productsPath, productsText, products.head, newProducts);
console.log(`✓ TAP extras: ${newLinks.length} campaign(s), ${newProducts.length} product(s) added`);
