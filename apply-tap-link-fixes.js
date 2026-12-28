/**
 * Keeps replaced TAP links replaced.
 *
 * The "Shop Data" sheet sync overwrites data/shop/tap-links.csv and still carries links
 * that TikTok no longer opens. data/shop/tap-link-fixes.json lists, per campaign, the old
 * link and its replacement. A link is swapped only while the campaign still has exactly
 * that old link, so any new link typed in the sheet wins. Run by build-dual-products.js.
 */
const fs = require('fs');
const path = require('path');

const csvPath = path.join(__dirname, 'data/shop/tap-links.csv');
const fixesPath = path.join(__dirname, 'data/shop/tap-link-fixes.json');

const fixes = new Map(JSON.parse(fs.readFileSync(fixesPath, 'utf8')).map(f => [f.campaignId, f]));
const before = fs.readFileSync(csvPath, 'utf8');
let swapped = 0;
const after = before.split('\n').map(line => {
    const fix = fixes.get(line.split(',')[0].replace(/"/g, '').trim());
    if (!fix || !line.split(',').some(c => c.replace(/"/g, '').trim() === fix.old)) return line;
    swapped++;
    return line.replace(fix.old, () => fix.new);
}).join('\n');
if (after !== before) fs.writeFileSync(csvPath, after);
console.log(`✓ TAP link fixes: ${swapped} old link(s) replaced`);
