#!/usr/bin/env node
/**
 * Check every TAP affiliate link on shop.taboost.me and record which ones are dead.
 *
 *   node check-tap-links.js            check all links, write js/tap-link-status.js + report
 *   node check-tap-links.js --force    write even if far more links died than last time
 *
 * How it tells: it requests each link the way iPhone Safari does and reads the first
 * redirect. A working link redirects into the TikTok app (snssdk...://). A dead link
 * answers 307 with an EMPTY Location header, which Safari shows as "Safari can't open
 * the page because too many redirects occurred". Confirmed on a real phone 2026-12-01.
 *
 * Output:
 *   js/tap-link-status.js          window.TAP_LINK_STATUS = { checkedAt, dead: [links] }
 *                                  index.html hides the products on those links.
 *   data/shop/tap-link-report.csv  one row per link: status, campaigns, product count.
 *
 * Safety: a link is only called dead on the exact dead signature, twice in a row. Network
 * errors and unknown answers count as "unknown" and are NOT marked. If more than 10% of
 * links come back unknown the run aborts and writes nothing. Dead links hide products, so it
 * also aborts if no link works, or if the dead count jumps by more than 20% of all links.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const LINK_RE = /https:\/\/affiliate-us\.tiktok\.com\/api\/v1\/share\/[A-Za-z0-9_-]+/g;
const DATA_FILES = ['js/product-data-midmonth.js', 'js/product-data-monthend.js'];
const STATUS_FILE = path.join(__dirname, 'js', 'tap-link-status.js');
const FORCE = process.argv.includes('--force');

function lastDeadCount() {
    try {
        const text = fs.readFileSync(STATUS_FILE, 'utf8');
        return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)).dead.length;
    } catch (e) { return null; }
}

// Why this result should not be written, or '' if it looks sane.
function suspicious(total, dead, unknown, before) {
    if (dead + unknown >= total) return 'Not one link works. That is far more likely a TikTok change than the truth.';
    if (before !== null && dead - before > total * 0.2) return `Dead links jumped from ${before} to ${dead} of ${total}.`;
    return '';
}
module.exports = { suspicious, lastDeadCount };

const sleep = ms => new Promise(r => setTimeout(r, ms));

function loadProducts(file) {
    const full = path.join(__dirname, file);
    if (!fs.existsSync(full)) return [];
    const text = fs.readFileSync(full, 'utf8');
    const m = /window\.PRODUCT_DATA(?:_MONTHEND)?\s*=\s*/.exec(text);
    if (!m) return [];
    const start = m.index + m[0].length;
    // The array is JSON; find its end by bracket depth outside strings.
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true;
        else if (ch === '[') depth++;
        else if (ch === ']') { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    return end > 0 ? JSON.parse(text.slice(start, end)) : [];
}

async function probe(link) {
    try {
        const res = await fetch(link, { redirect: 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
        const loc = (res.headers.get('location') || '').trim();
        if (res.status >= 300 && res.status < 400) {
            if (!loc) return 'dead';
            if (!/^https?:/i.test(loc)) return 'works';   // app deep link
            return 'unknown';
        }
        return 'unknown';
    } catch (e) {
        return 'unknown';
    }
}

if (require.main === module) (async () => {
    const info = new Map(); // link -> { products:Set, campaigns:Map(name->count) }
    for (const file of DATA_FILES) {
        for (const p of loadProducts(file)) {
            const link = String(p.link || '');
            if (!LINK_RE.test(link)) { LINK_RE.lastIndex = 0; continue; }
            LINK_RE.lastIndex = 0;
            if (!info.has(link)) info.set(link, { products: new Set(), campaigns: new Map() });
            const e = info.get(link);
            e.products.add(p.id);
            const name = p.campaignName || p.creator || '';
            e.campaigns.set(name, (e.campaigns.get(name) || 0) + 1);
        }
    }
    const links = [...info.keys()].sort();
    if (!links.length) { console.error('No TAP links found in the product data files.'); process.exit(1); }
    console.log(`Checking ${links.length} TAP links...`);

    const status = {};
    for (const link of links) {
        let s = await probe(link);
        if (s !== 'works') { await sleep(2500); const again = await probe(link); if (again !== s) s = again === 'works' ? 'works' : 'unknown'; }
        status[link] = s;
        await sleep(1200);
    }

    const dead = links.filter(l => status[l] === 'dead');
    const unknown = links.filter(l => status[l] === 'unknown');
    console.log(`Works: ${links.length - dead.length - unknown.length} | Not working: ${dead.length} | Unknown: ${unknown.length}`);
    if (unknown.length > links.length * 0.1) {
        console.error('Too many links could not be checked (network trouble or TikTok blocking). Nothing written.');
        process.exit(2);
    }

    const why = suspicious(links.length, dead.length, unknown.length, lastDeadCount());
    if (why && !FORCE) {
        console.error(why + ' Nothing written. Open a few links on a phone; if they really are dead, run again with --force.');
        process.exit(3);
    }

    const checkedAt = new Date().toISOString();
    const out = `// TAP link health. Generated by check-tap-links.js. Do not edit by hand.\n`
        + `// Checked: ${checkedAt} | ${links.length} links | ${dead.length} not working\n`
        + `window.TAP_LINK_STATUS = ${JSON.stringify({ checkedAt, total: links.length, dead }, null, 2)};\n`;
    fs.writeFileSync(STATUS_FILE, out);

    const q = v => '"' + String(v).replace(/"/g, '""') + '"';
    const rows = [['Status', 'Campaign', 'Products on site', 'Link', 'Checked']];
    const label = { dead: 'NOT WORKING', works: 'WORKS', unknown: 'COULD NOT CHECK' };
    const order = { dead: 0, unknown: 1, works: 2 };
    links.slice().sort((a, b) => order[status[a]] - order[status[b]] || info.get(b).products.size - info.get(a).products.size)
        .forEach(l => {
            const e = info.get(l);
            const names = [...e.campaigns.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]).join(' / ');
            rows.push([label[status[l]], names, e.products.size, l, checkedAt]);
        });
    fs.mkdirSync(path.join(__dirname, 'data', 'shop'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, 'data', 'shop', 'tap-link-report.csv'), rows.map(r => r.map(q).join(',')).join('\n') + '\n');

    // Cache-bust the status script reference in index.html (content hash of the dead list).
    const stamp = crypto.createHash('sha1').update(dead.join('\n')).digest('hex').slice(0, 8);
    const idx = path.join(__dirname, 'index.html');
    const html = fs.readFileSync(idx, 'utf8');
    const next = html.replace(/js\/tap-link-status\.js\?v=[A-Za-z0-9]+/g, 'js/tap-link-status.js?v=' + stamp);
    if (next !== html) fs.writeFileSync(idx, next);
    console.log('Wrote js/tap-link-status.js and data/shop/tap-link-report.csv');
})();
