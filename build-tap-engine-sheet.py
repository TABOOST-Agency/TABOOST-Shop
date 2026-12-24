# Builds the "TABOOST Shop — TAP Product Engine" workbook: build-daily-shortlist.js as live Sheet formulas.
# Run: python3 build-tap-engine-sheet.py . out.xlsx   then upload out.xlsx to Drive (converts to a Google Sheet).
import csv, json, re, sys, datetime, os
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.formatting.rule import FormulaRule
from openpyxl.worksheet.datavalidation import DataValidation

REPO, OUT = sys.argv[1], sys.argv[2]
src = open(os.path.join(REPO, 'js/product-data.js')).read()
catalog = json.loads(re.search(r'window\.PRODUCT_DATA = (\[[\s\S]*?\n\]);', src).group(1))
status_src = open(os.path.join(REPO, 'js/tap-link-status.js')).read()
status = json.loads(re.search(r'window\.TAP_LINK_STATUS = (\{[\s\S]*?\n\});', status_src).group(1))
dead = set(status['dead'])
report = list(csv.DictReader(open(os.path.join(REPO, 'data/shop/tap-link-report.csv'))))
working = {r['Link'].strip() for r in report if r['Status'] == 'WORKS'}
links = list(csv.DictReader(open(os.path.join(REPO, 'data/shop/tap-links.csv'))))
history = json.load(open(os.path.join(REPO, 'data/shop/shortlist-history.json')))

def d(s):
    try: return datetime.datetime.strptime(s.strip(), '%m/%d/%Y').date()
    except Exception: return None
camp_end = {l['CAMPAIGN ID'].strip(): d(l['End Date']) for l in links}

def num(s): 
    v = re.sub(r'[^0-9.]', '', str(s or '')); 
    try: return float(v)
    except ValueError: return 0.0
def pct(s):
    m = re.search(r'(\d+(?:\.\d+)?)\s*%', str(s or '')); return float(m.group(1)) if m else 0.0
def price_low(s):
    v = [float(x) for x in re.findall(r'\d+(?:\.\d+)?', str(s or ''))]; return min(v) if v else 0.0
def open_rate(s):
    v = [float(x) for x in re.findall(r'\d+(?:\.\d+)?', str(s or ''))]; return max(v) if v else 0.0
def clean(n):
    n = re.sub(r'&(amp;)+', '&', str(n or '')).replace('&#39;', "'").replace('&quot;', '"')
    n = re.sub(r'\.\.\.$', '', n); n = re.sub(r'^\[[^\]]*\]\s*', '', n); return re.sub(r'\s+', ' ', n).strip()
def short(n, mx):
    n = clean(n)
    if len(n) <= mx: return n
    cut = n[:mx]; sp = cut.rfind(' ')
    return cut[:sp] if sp > 20 else cut

# Hook templates copied from build-daily-shortlist.js so the sheet says exactly what the script would.
ANGLE = {'Beauty & Personal Care':'skin','Health':'body','Phones & Electronics':'tech','Computers & Office Equipment':'tech',
 'Household Appliances':'home','Home Supplies':'home','Kitchenware':'home','Furniture':'home','Textiles & Soft Furnishings':'home',
 'Home Improvement':'home','Tools & Hardware':'home','Sports & Outdoor':'fitness','Shoes':'fashion','Womenswear & Underwear':'fashion',
 'Menswear & Underwear':'fashion','Fashion Accessories':'fashion','Jewelry Accessories & Derivatives':'fashion','Luggage & Bags':'fashion',
 'Food & Beverages':'food','Pet Supplies':'pet','Toys & Hobbies':'fun','Automotive & Motorcycle':'car'}
HOOKS = {
 'skin':["{sold} people bought this for their skin. Here's why.","The ${price} {name} TikTok won't stop talking about","Stop scrolling if your skincare routine is missing this"],
 'body':["{sold} sold and it's only ${price}","I didn't believe the reviews on this until I tried it","The ${price} health find everyone's adding to cart"],
 'tech':["{sold} sold. ${price}. Still in stock.","Why pay more? This ${price} {name} does the job","The tech deal TikTok Shop is hiding right now"],
 'home':["This ${price} find fixed the most annoying thing in my house","{sold} people can't be wrong about this","Under ${price} and it actually works"],
 'fitness':["{sold} sold. ${price}. Your gym bag needs this.","The ${price} upgrade that makes workouts easier","Don't buy the expensive one. Buy this."],
 'fashion':["POV: you found the ${price} {name} everyone keeps asking about","{sold} sold and it's ${price}. Run.","The ${price} piece that looks 3x the price"],
 'food':["{sold} people ordered this. ${price}.","If you see this on TikTok Shop, grab it","The ${price} snack that keeps selling out"],
 'pet':["Your pet is going to lose it over this ${price} find","{sold} pet owners bought this. Here's why.","The ${price} thing every dog owner needs"],
 'fun':["{sold} sold. ${price}. Instant fun.","The ${price} gift that wins every time","Why is this only ${price}?"],
 'car':["The ${price} car gadget with {sold} sold","Every driver needs this. ${price}.","I keep this in my car and it's saved me more than once"],
 'generic':["{sold} sold and it's only ${price}","The ${price} find TikTok Shop keeps pushing","Why is everyone buying this?"]}
def fmt_sold(n):
    n = int(n)
    if n >= 1_000_000: return f"{n/1_000_000:.1f}".rstrip('0').rstrip('.') + 'M'
    if n >= 1000: return (f"{n/1000:.0f}" if n >= 10000 else f"{n/1000:.1f}") + 'K'
    return str(n)
def fmt_price(p): s = f"{p:.2f}"; return s[:-3] if s.endswith('.00') else s
def fill(t, name, sold, low):
    return t.replace('{sold}', fmt_sold(sold)).replace('{price}', fmt_price(low)).replace('{name}', short(name, 32))

HDR_FILL = PatternFill('solid', fgColor='111111'); HDR_FONT = Font(bold=True, color='FFFFFF')
def header(ws, cols, widths):
    ws.append(cols)
    for i, c in enumerate(ws[1], 1):
        c.fill, c.font = HDR_FILL, HDR_FONT
        c.alignment = Alignment(vertical='center', wrap_text=True)
    for i, w in enumerate(widths): ws.column_dimensions[ws.cell(1, i+1).column_letter].width = w
    ws.freeze_panes = 'B2'

wb = Workbook()

# --- Start Here -------------------------------------------------------------
ws = wb.active; ws.title = 'Start Here'
rows = [
 ['TABOOST Shop — TAP Product Engine'],
 [f'Built {datetime.date.today().isoformat()} from the repo (js/product-data.js, tap-links.csv, tap-link-status.js, shortlist-history.json).'],
 [''],
 ['What this is', 'The daily product picker from build-daily-shortlist.js, rebuilt as live formulas. Change anything on Settings and every tab re-ranks.'],
 ['The score', 'TAP commission % × items sold × uplift (TAP rate ÷ open-collab rate, at least 1) × price factor'],
 ['Price factor', '$10–$40 = 1.0 (impulse band) · $40–$80 = 0.8 · under $10 or over $80 = 0.6 · no price = 0.5'],
 ['Payout / sale', 'Lowest price × TAP commission % — what one sale pays at the low end'],
 [''],
 ['Tab', 'What it does'],
 ['Settings', 'Min items sold, cooldown, how many picks, category focus, max price'],
 ['Products', 'Every TAP product with the score worked out. Eligible = passes every Settings filter, link works, not picked inside the cooldown'],
 ['Daily Picks (first tab)', 'Top eligible products, with 3 hooks, a caption and hashtags each — ready for CapCut / photo mode'],
 ['Campaigns', 'Every TAP campaign: days left, whether its link works, how many products ride on it'],
 ['Category Summary', 'Per-category product count, eligible count, average TAP rate and uplift, dead-link products'],
 ['Pick History', 'Paste each day\'s picks here (date + product ID). It drives the cooldown so nothing repeats too soon'],
 [''],
 ['Changes from the script', 'Products on a dead TAP link are never eligible (the script predates the link checker). The script also drops duplicate product names; this sheet does not.'],
 ['Refreshing', 'Products, Campaigns and link status are a snapshot. Re-run the build when the catalog or link check changes; formulas, Settings and Pick History carry the logic.'],
]
for r in rows: ws.append(r)
ws['A1'].font = Font(bold=True, size=16)
for r in (4,5,6,7,9,17,18): ws.cell(r,1).font = Font(bold=True)
ws.column_dimensions['A'].width = 26; ws.column_dimensions['B'].width = 120

# --- Settings ---------------------------------------------------------------
st = wb.create_sheet('Settings')
st.append(['Setting', 'Value', 'Notes'])
st.append(['Min items sold', 200, 'Script default. Products below this lifetime count are skipped'])
st.append(['Cooldown days', 7, 'A product picked within this many days is not picked again'])
st.append(['Picks per day', 15, 'How many rows Daily Picks shows (max 50)'])
st.append(['Category focus', 'Beauty & Personal Care', '"All" for every category'])
st.append(['Max price ($)', '', 'Blank = no limit'])
st.append(['Today', '=TODAY()', 'Used for cooldown and days-left'])
for c in st[1]: c.fill, c.font = HDR_FILL, HDR_FONT
st['B7'].number_format = 'yyyy-mm-dd'
st.column_dimensions['A'].width = 18; st.column_dimensions['B'].width = 28; st.column_dimensions['C'].width = 60
cats = sorted({p.get('category') or 'Other' for p in catalog})
st['E1'] = 'Categories'; st['E1'].fill, st['E1'].font = HDR_FILL, HDR_FONT
st['E2'] = 'All'
for i, c in enumerate(cats, 3): st.cell(i, 5, c)
st.column_dimensions['E'].width = 34
dv = DataValidation(type='list', formula1=f'=$E$2:$E${len(cats)+2}', allow_blank=False); st.add_data_validation(dv); dv.add('B5')

# --- Pick History -----------------------------------------------------------
ph = wb.create_sheet('Pick History')
header(ph, ['Date picked', 'Product ID', 'Note'], [14, 22, 40])
by_id = {str(p['id']): p for p in catalog}
for pid, day in sorted(history.items(), key=lambda kv: kv[1]):
    ph.append([datetime.date.fromisoformat(day), str(pid), short(by_id.get(str(pid), {}).get('name', ''), 60)])
for r in range(2, ph.max_row + 1): ph.cell(r, 1).number_format = 'yyyy-mm-dd'

# --- Products ---------------------------------------------------------------
pr = wb.create_sheet('Products', 1)
cols = ['Product ID','Product Name','Brand','Category','Price','Price Low','TAP %','Open Collab %','Items Sold',
        'Uplift','Price Factor','Score','Payout / Sale','Format','Link Status','Campaign','Campaign ID','Campaign Ends',
        'TAP Link','Image URL','Last Picked','Eligible','Rank','Hook 1','Hook 2','Hook 3','Caption','Hashtags']
header(pr, cols, [20,48,18,24,14,10,8,10,11,8,9,13,11,16,12,20,20,13,44,30,12,9,7,50,50,50,60,50])
H = "'Pick History'"
for i, p in enumerate(catalog, 2):
    name, low = clean(p['name']), price_low(p['price'])
    sold, link = num(p['sold']), (p.get('link') or '').strip()
    ls = 'Not working' if link in dead else ('Works' if link in working else ('No link' if not link else 'Unchecked'))
    angle = ANGLE.get(p.get('category'), 'generic')
    hooks = [fill(t, p['name'], sold, low) for t in HOOKS[angle]]
    hi = max([float(x) for x in re.findall(r'\d+(?:\.\d+)?', str(p['price']))] or [0])
    price_str = f"from ${low:.2f}" if hi > low else f"${low:.2f}"
    caption = f"{short(p['name'],60)} — {price_str}, {fmt_sold(sold)} sold. Link in bio / tap the orange cart 🛒"
    cat0 = re.sub(r'[^a-z ]', '', (p.get('category') or '').lower()).strip().split(' ')[0] if p.get('category') else ''
    tags = ['tiktokshop','tiktokmademebuyit','tiktokshopfinds'] + ([cat0 + 'finds'] if cat0 and cat0 != 'other' else [])
    img = (p.get('image') or '').replace('&amp;', '&')
    r = i
    pr.append([str(p['id']), name, p.get('creator',''), p.get('category') or 'Other', p['price'], low,
        pct(p['commission']), open_rate(p.get('vsText')), sold,
        f'=IF(H{r}>0,MAX(1,G{r}/H{r}),1)',
        f'=IF(F{r}<=0,0.5,IF(F{r}<10,0.6,IF(F{r}<=40,1,IF(F{r}<=80,0.8,0.6))))',
        f'=G{r}*I{r}*J{r}*K{r}',
        f'=F{r}*G{r}/100',
        f'=IF(F{r}<=25,"carousel-roundup","single-product")',
        ls, p.get('campaignName',''), str(p.get('campaignId','')), camp_end.get(str(p.get('campaignId','')).strip()),
        link, img,
        f'=SUMPRODUCT(MAX(({H}!$B$2:$B$5000=A{r})*{H}!$A$2:$A$5000))',
        (f'=AND(T{r}<>"",S{r}<>"",O{r}<>"Not working",I{r}>=Settings!$B$2,G{r}>0,F{r}>0,'
         f'OR(Settings!$B$5="All",D{r}=Settings!$B$5),OR(Settings!$B$6="",F{r}<=Settings!$B$6),'
         f'OR(U{r}=0,Settings!$B$7-U{r}>=Settings!$B$3))'),
        f'=IF(V{r},COUNTIFS($V$2:$V${len(catalog)+1},TRUE,$L$2:$L${len(catalog)+1},">"&L{r})+COUNTIFS($V$2:V{r},TRUE,$L$2:L{r},L{r}),"")',
        *hooks, caption, ' '.join('#'+t for t in tags)])
    pr.cell(r,6).number_format = '$0.00'; pr.cell(r,10).number_format = '0.00'; pr.cell(r,12).number_format = '#,##0'
    pr.cell(r,13).number_format = '$0.00'; pr.cell(r,9).number_format = '#,##0'; pr.cell(r,18).number_format = 'yyyy-mm-dd'
    pr.cell(r,21).number_format = 'yyyy-mm-dd;;""'
N = len(catalog) + 1
red = PatternFill('solid', fgColor='F8D7DA'); green = PatternFill('solid', fgColor='D4EDDA'); amber = PatternFill('solid', fgColor='FFF3CD')
pr.conditional_formatting.add(f'O2:O{N}', FormulaRule(formula=['$O2="Not working"'], fill=red))
pr.conditional_formatting.add(f'V2:V{N}', FormulaRule(formula=['$V2=TRUE'], fill=green))
pr.auto_filter.ref = f'A1:AB{N}'

# --- Daily Picks ------------------------------------------------------------
dp = wb.create_sheet('Daily Picks', 2)
pick_cols = [('Rank',None),('Product ID','A'),('Product Name','B'),('Brand','C'),('Category','D'),('Price','E'),
             ('TAP %','G'),('Open Collab %','H'),('Uplift','J'),('Items Sold','I'),('Payout / Sale','M'),('Score','L'),
             ('Format','N'),('Hook 1','X'),('Hook 2','Y'),('Hook 3','Z'),('Caption','AA'),('Hashtags','AB'),('TAP Link','S'),('Image URL','T')]
header(dp, [c for c,_ in pick_cols], [6,20,44,18,22,14,7,10,8,11,11,12,16,48,48,48,60,48,44,30])
for k in range(1, 51):
    r = k + 1
    row = [f'=IF(AND({k}<=Settings!$B$4,COUNTIF(Products!$W:$W,{k})>0),{k},"")']
    for _, col in pick_cols[1:]:
        row.append(f'=IF($A{r}="","",INDEX(Products!${col}:${col},MATCH($A{r},Products!$W:$W,0)))')
    dp.append(row)
    dp.cell(r,9).number_format = '0.00'; dp.cell(r,10).number_format = '#,##0'; dp.cell(r,11).number_format = '$0.00'; dp.cell(r,12).number_format = '#,##0'

# --- Campaigns --------------------------------------------------------------
cp = wb.create_sheet('Campaigns', 3)
header(cp, ['Campaign ID','Campaign','Priority','Start','End','Days Left','Link Status','Products on Site','Products on Dead Link','TAP Link','Link Last Checked'],
       [22,26,10,12,12,10,13,14,18,48,20])
prod_count = {}
for p in catalog: prod_count[str(p.get('campaignId','')).strip()] = prod_count.get(str(p.get('campaignId','')).strip(), 0) + 1
for i, l in enumerate(links, 2):
    link = l['Link'].strip()
    ls = 'Not working' if link in dead else ('Works' if link in working else 'Unchecked')
    cid = l['CAMPAIGN ID'].strip()
    cp.append([cid, l['Name'], l['PRIORITY'], d(l['Start Date']), d(l['End Date']),
               f'=IF(E{i}="","",E{i}-Settings!$B$7)', ls,
               f'=COUNTIF(Products!$Q:$Q,A{i})', f'=COUNTIFS(Products!$Q:$Q,A{i},Products!$O:$O,"Not working")',
               link, status['checkedAt'][:10]])
    cp.cell(i,4).number_format = 'yyyy-mm-dd'; cp.cell(i,5).number_format = 'yyyy-mm-dd'; cp.cell(i,6).number_format = '0'
M = len(links) + 1
cp.conditional_formatting.add(f'G2:G{M}', FormulaRule(formula=['$G2="Not working"'], fill=red))
cp.conditional_formatting.add(f'F2:F{M}', FormulaRule(formula=['AND($F2<>"",$F2<=7)'], fill=amber))
cp.auto_filter.ref = f'A1:K{M}'

# --- Category Summary -------------------------------------------------------
cs = wb.create_sheet('Category Summary', 4)
header(cs, ['Category','Products','Eligible Now','Avg TAP %','Avg Uplift','Items Sold (total)','Products on Dead Link','Top Score'],
       [34,10,12,10,10,16,18,14])
for i, c in enumerate(cats, 2):
    cs.append([c, f'=COUNTIF(Products!$D:$D,A{i})', f'=COUNTIFS(Products!$D:$D,A{i},Products!$V:$V,TRUE)',
               f'=IFERROR(AVERAGEIF(Products!$D:$D,A{i},Products!$G:$G),"")', f'=IFERROR(AVERAGEIF(Products!$D:$D,A{i},Products!$J:$J),"")',
               f'=SUMIF(Products!$D:$D,A{i},Products!$I:$I)', f'=COUNTIFS(Products!$D:$D,A{i},Products!$O:$O,"Not working")',
               f'=SUMPRODUCT(MAX((Products!$D$2:$D${N}=A{i})*Products!$L$2:$L${N}))'])
    cs.cell(i,4).number_format = '0.0'; cs.cell(i,5).number_format = '0.00'; cs.cell(i,6).number_format = '#,##0'; cs.cell(i,8).number_format = '#,##0'

order = ['Daily Picks','Settings','Products','Campaigns','Category Summary','Pick History','Start Here']
wb._sheets = [wb[n] for n in order]
wb.active = 0
wb.save(OUT)
print('sheets:', wb.sheetnames, '| products:', len(catalog), '| campaigns:', len(links), '| history:', len(history))
