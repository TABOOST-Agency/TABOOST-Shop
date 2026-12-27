/* shop.taboost.me storefront (index.html).
 * Reads window.PRODUCT_DATA / TAP_CAMPAIGNS (js/product-data-midmonth.js), the dead-link
 * list (js/tap-link-status.js, written by check-tap-links.js) and ranks with js/scoring.js.
 * window.TIKTOK_LIVE (js/tiktok-live.js, from the hourly TikTok check) is optional: without
 * it the page shows everything in the data and none of the TikTok shelves.
 *
 * Views live in the address: "" home, #q=<search or category>, #c=<campaign id>, #campaigns.
 */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const PER_PAGE = 48;
  const HIGH_POTENTIAL = 75;   // projected $ on 10 sales
  const MEDIUM_POTENTIAL = 25;

  // Category row: [label, category in the data]. Empty categories are left out.
  const CATEGORIES = [
    ['Beauty', 'Beauty & Personal Care'], ['Fashion', 'Womenswear & Underwear'],
    ['Home', 'Home Supplies'], ['Electronics', 'Phones & Electronics'], ['Health', 'Health'],
    ['Sports', 'Sports & Outdoor'], ['Kitchen', 'Kitchenware'], ['Pets', 'Pet Supplies'],
    ['Accessories', 'Fashion Accessories'], ['Food', 'Food & Beverages'], ['Toys', 'Toys & Hobbies']
  ];

  // ---------- data: only products a creator can add right now ----------
  // A product whose TAP link is dead is dropped here, before search, campaigns, scoring
  // and the Genie read the data. It returns by itself once its link is off the dead list.
  const dead = new Set((window.TAP_LINK_STATUS && window.TAP_LINK_STATUS.dead) || []);
  const hasLiveLink = p => /^https:\/\//.test(p.link || '') && !dead.has(p.link);
  const everyCampaign = window.TAP_CAMPAIGNS || [];
  // TikTok's last good check: what it says is gone or sold out, and approved new products.
  const live = window.TIKTOK_LIVE || {};
  const offTikTok = new Set(live.hide || []);
  // Our own link for one product, sent only when its list link is dead or its campaign is
  // over (renewed as a new one). TikTok takes these only
  // pasted (Add product > link icon); tapping one fails inside the app. Hence `paste`.
  const ownLinks = live.links || {};
  const items = (window.PRODUCT_DATA || []).filter(p => !offTikTok.has(p.id))
    .map(p => ownLinks[p.id] ? Object.assign({}, p, { link: ownLinks[p.id], paste: true }) : p)
    .concat((live.add || []).map(p => Object.assign({}, p, { paste: true }))).filter(hasLiveLink);

  const rateOf = p => parseFloat(String(p.commission || '0').split('\n')[0]) || 0;
  // Open-collab rate anyone gets without TABOOST. A range ("15%-18%") counts as its top.
  const openOf = p => Math.max(0, ...(String(p.vsText || '').match(/[\d.]+(?=%)/g) || []).map(Number));
  const boostOf = p => openOf(p) ? rateOf(p) - openOf(p) : 0;
  const soldOf = p => parseInt(String(p.sold || '0').replace(/\D/g, ''), 10) || 0;
  // Most TAP links open a brand's whole list in TikTok, so many products share one link.
  const onLink = {};
  items.forEach(p => { onLink[p.link] = (onLink[p.link] || 0) + 1; });
  const inCampaign = {};
  items.forEach(p => (p.campaignIds || []).forEach(cid => (inCampaign[cid] = inCampaign[cid] || []).push(p)));
  const campaigns = everyCampaign.filter(c => inCampaign[c.id])
    .map(c => Object.assign({}, c, { productCount: inCampaign[c.id].length }));

  window.PRODUCT_DATA = items;
  window.CAMPAIGN_DATA = (window.CAMPAIGN_DATA || []).filter(hasLiveLink);
  window.TAP_CAMPAIGNS = campaigns;

  const byId = new Map(items.map(p => [p.id, p]));
  const categoryNames = {};
  items.forEach(p => { if (p.category) categoryNames[p.category.toLowerCase()] = p.category; });
  const startMonth = {};
  campaigns.forEach(c => { if (c.startDate) startMonth[c.id] = String(c.startDate).slice(0, 7); });

  // ---------- order ----------
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  // Best-rated products first, shuffled inside each tier so the page rotates.
  function scoreTierShuffle(list) {
    if (window.CreatorScore) return window.CreatorScore.sortAndTier(list, window.CreatorScore.getSessionContext());
    const tiers = {};
    list.forEach(p => { const s = parseInt(p.score, 10) || 0; (tiers[s] = tiers[s] || []).push(p); });
    return Object.keys(tiers).map(Number).sort((a, b) => b - a).flatMap(s => shuffle(tiers[s]));
  }

  // ---------- from TikTok's check: new products and end dates ----------
  const DAY = 864e5;
  const etDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });  // 2026-12-31
  const dayNumber = ymd => Date.parse(ymd + 'T00:00:00Z') / DAY;
  const campaignStart = {};
  campaigns.forEach(c => { if (/^\d{4}-\d\d-\d\d/.test(c.startDate || '')) campaignStart[c.id] = String(c.startDate).slice(0, 10); });
  // The Eastern day a product arrived, if that was in the last 14 days. Otherwise ''.
  function droppedOn(p) {
    const today = dayNumber(etDay(Date.now()));
    const days = (p.campaignIds || []).map(cid => campaignStart[cid]);
    if ((live.dropped || {})[p.id]) days.push(etDay(live.dropped[p.id]));
    return days.filter(d => d && dayNumber(d) <= today && today - dayNumber(d) <= 14).sort().pop() || '';
  }
  // When the last campaign it can be added from closes, in ms. 0 = not known.
  const endOf = p => Date.parse((live.until || {})[p.id]) ||
    Math.max(0, ...(p.campaignIds || []).map(cid => Date.parse((live.ends || {})[cid]) || 0));
  const endsSoon = p => { const left = endOf(p) - Date.now(); return left > 0 && left <= 7 * DAY; };
  const endTag = p => 'Ends ' + new Date(endOf(p)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });

  // ---------- shelves: also reachable as #q=<key> ----------
  const by = f => (a, b) => f(b) - f(a);
  const COLLECTIONS = {
    'biggest boost': { title: 'Biggest boost', list: () => items.filter(p => boostOf(p) > 0).sort(by(boostOf)) },
    'best sellers': { title: 'Best sellers', list: () => items.filter(soldOf).sort(by(soldOf)) },
    'top picks': { title: 'Top picks', list: () => scoreTierShuffle(items.filter(p => (p.score || 0) >= 5)) },
    'just dropped': { title: 'Just dropped', list: () => live.checkedAt ? items.filter(droppedOn).sort((a, b) => droppedOn(b).localeCompare(droppedOn(a)) || soldOf(b) - soldOf(a)) : [] },
    'ending soon': { title: 'Ending soon', tag: endTag, list: () => items.filter(endsSoon).sort(by(soldOf)) }
  };
  // A shelf shows at most two products per shop, so one brand can't fill it.
  function varied(list, n) {
    const seen = {}, out = [];
    for (const p of list) {
      if ((seen[p.creator] = (seen[p.creator] || 0) + 1) <= 2) out.push(p);
      if (out.length === n) break;
    }
    return out;
  }

  // ---------- search ----------
  function search(query) {
    if (query === 'high commission') {
      return {
        title: 'High commission',
        list: items.filter(p => rateOf(p) >= 15).sort((a, b) => rateOf(b) - rateOf(a))
      };
    }
    if (COLLECTIONS[query]) return { title: COLLECTIONS[query].title, tag: COLLECTIONS[query].tag, list: COLLECTIONS[query].list() };
    if (categoryNames[query]) {
      return { title: categoryNames[query], list: scoreTierShuffle(items.filter(p => (p.category || '').toLowerCase() === query)) };
    }
    // Word-start matching, every word required. Plain substring matching let "oys" hit
    // "Toys & Hobbies" and "Boyshorts", burying the OYS dresses.
    const words = query.split(/\s+/).filter(Boolean);
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const starts = words.map(w => new RegExp('(^|[^a-z0-9])' + esc(w)));
    const whole = words.map(w => new RegExp('(^|[^a-z0-9])' + esc(w) + '(?![a-z0-9])'));
    const low = v => String(v || '').toLowerCase();
    const all = (res, text) => res.every(re => re.test(text));

    // Whole word in the name > word start in the name > shop/brand > anything incl. category.
    // Each tier is ordered on its own, so personalization never lifts a weaker match.
    const tiers = [[], [], [], []];
    items.forEach(p => {
      const name = low(p.name), shop = low(p.creator);
      if (all(whole, name)) tiers[0].push(p);
      else if (all(starts, name)) tiers[1].push(p);
      else if (all(starts, shop)) tiers[2].push(p);
      else if (all(starts, name + ' ' + shop + ' ' + low(p.category))) tiers[3].push(p);
    });
    const list = tiers.flatMap(t => t.length ? scoreTierShuffle(t) : []);
    if (list.length) return { title: 'Results for “' + query + '”', list };

    if (words.length > 1) {
      const close = scoreTierShuffle(items.filter(p => starts.some(re => re.test(low(p.name)) || re.test(low(p.creator)))));
      if (close.length) return { title: 'No exact match for “' + query + '”. Closest products', list: close };
    }
    return { title: 'No products match “' + query + '”', list: [] };
  }

  // ---------- html ----------
  const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  // On a phone a TAP link asks to open the TikTok app; when that fails, #open-help offers the
  // link to paste instead. On a computer it goes nowhere, so copy it.
  const addLabel = isPhone ? 'Add in TikTok' : 'Copy TAP link';

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[m]); }
  const plural = (n, word) => n.toLocaleString('en-US') + ' ' + word + (n === 1 ? '' : 's');

  // The data holds full-size photos (often 2000px and up). TikTok's image server resizes
  // on request, so ask for card size. If that fails, retry the original, then show text.
  function thumb(url, label, size, lazy) {
    const full = String(url || '').replace(/&amp;/g, '&');
    if (!/^https?:\/\//.test(full)) return '<span class="thumb thumb-empty">' + esc(label) + '</span>';
    const small = full.replace(/:\d+:\d+\.webp/, ':' + size + ':' + size + '.webp');
    return '<span class="thumb"><img src="' + esc(small) + '" data-full="' + esc(full) + '" data-label="' + esc(label) + '" alt=""' +
      (lazy ? ' loading="lazy"' : '') + ' decoding="async"></span>';
  }
  document.addEventListener('error', e => {
    const img = e.target;
    if (!img || img.tagName !== 'IMG' || !img.dataset.full) return;
    const full = img.dataset.full;
    if (img.getAttribute('src') !== full) { img.src = full; return; }
    const box = img.parentElement;
    box.classList.add('thumb-empty');
    box.textContent = img.dataset.label;
  }, true);

  function isNewThisMonth(p) {
    const d = new Date();
    const now = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    return (p.campaignIds || []).some(cid => startMonth[cid] === now);
  }

  // The sheet has a few rates cut short, like "14.", so a dot with nothing after it is dropped.
  const rateText = p => { const r = String(p.commission || '0%').split('\n')[0].trim().replace(/\.(?=%?$)/, ''); return r.includes('%') ? r : r + '%'; };
  const openText = p => String(p.vsText || '').replace(/^vs\.?\s*open collab\s*/i, '').trim();
  const labelOf = p => p.paste ? 'Copy TAP link' : addLabel;
  const addLink = p => '<a class="add" href="' + esc(p.link) + '" data-add="' + esc(p.id) + '" aria-label="' +
    labelOf(p) + ': ' + esc(p.name) + '">' + labelOf(p) + '</a>';

  // tagOf: a view can put its own label on the photo ("Ends Dec 31").
  function productCard(p, tagOf) {
    const tag = tagOf ? tagOf(p) : (p.score || 0) >= 5 ? 'Top pick' : isNewThisMonth(p) ? 'New drop' : '';
    const sold = soldOf(p), open = openText(p);
    return '<article class="product"><button type="button" class="look" data-id="' + esc(p.id) + '">' +
      '<span class="photo">' + thumb(p.image, p.category || 'No photo', 500, true) +
      (tag ? '<span class="tag">' + tag + '</span>' : '') +
      '<span class="rate">' + esc(rateText(p)) + '</span></span>' +
      '<span class="open">' + (open ? 'Open rate ' + esc(open) : 'Commission') + '</span>' +
      '<span class="name">' + esc(p.name) + '</span>' +
      '<span class="meta"><b>' + esc(p.price) + '</b>' + (sold ? '<span>' + short(sold) + ' sold</span>' : '') + '</span>' +
      '</button>' + addLink(p) + '</article>';
  }
  const short = n => n >= 1e6 ? (Math.floor(n / 1e5) / 10) + 'M' : n >= 1e4 ? Math.floor(n / 1e3) + 'K' : n.toLocaleString('en-US');

  function campaignCard(c) {
    const best = Math.max.apply(null, inCampaign[c.id].map(rateOf));
    return '<a class="campaign" href="#c=' + encodeURIComponent(c.id) + '">' + thumb(c.image, '', 500, true) +
      '<strong>' + esc(c.name) + '</strong><small>' + plural(c.productCount, 'product') + '</small>' +
      (best ? '<span class="upto">Up to <b>' + best + '%</b></span>' : '') + '</a>';
  }

  // One tap for a whole campaign: its TAP link opens the brand's list in TikTok.
  function campaignLink(c) {
    const count = {};
    inCampaign[c.id].filter(p => !p.paste).forEach(p => { count[p.link] = (count[p.link] || 0) + 1; });
    const link = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    if (!link || count[link] < 2) return '';
    return '<a class="add" href="' + esc(link) + '" data-add="">' +
      (isPhone ? 'Open the list in TikTok' : 'Copy the list link') + '</a>' +
      '<p>One link for ' + count[link] + ' of the products here. Add the ones you want to film.</p>';
  }

  // ---------- views ----------
  const input = $('main-search');
  const grid = $('search-results-grid');
  let list = [];            // products in the current view, in display order
  let shown = 0;
  let current = null;       // the view on screen
  let typed = false;        // current view came from typing in the search box
  const kept = new Map();   // history entry -> built view, so Back returns to the same order

  const campaignOrder = shuffle(campaigns.filter(c => c.featured)).concat(shuffle(campaigns.filter(c => !c.featured)));

  function readAddress() {
    const h = location.hash;
    const part = re => { const m = h.match(re); if (!m) return null; try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } };
    const c = part(/[#&]c=([^&]+)/);
    if (c) return { type: 'campaign', id: c };
    const q = part(/[#&]q=([^&]+)/);
    if (q && q.trim()) return { type: 'search', q: q.trim().toLowerCase() };
    if (h === '#campaigns') return { type: 'campaigns' };
    return { type: 'home' };
  }

  function build(view) {
    if (view.type === 'search') return search(view.q);
    if (view.type === 'campaigns') return { title: 'Campaigns', list: [], campaigns: campaignOrder };
    if (view.type === 'campaign') {
      const c = campaigns.find(x => x.id === view.id);
      if (c) return { title: c.name, list: scoreTierShuffle(inCampaign[c.id]), campaign: c };
      const gone = everyCampaign.find(x => x.id === view.id);
      return Object.assign(home(), { notice: (gone ? gone.name + ' is' : 'That campaign is') + ' not available right now. Here is everything you can add today.' });
    }
    return home();
  }
  let homeList = null;
  function home() {
    homeList = homeList || scoreTierShuffle(items);
    return { title: 'All products', list: homeList, home: true };
  }

  const SORTS = { rate: rateOf, boost: boostOf, sold: soldOf };
  const sorted = v => SORTS[v.sort] ? v.list.slice().sort(by(SORTS[v.sort])) : v.list;

  function drawGrid() {
    grid.innerHTML = list.slice(0, shown).map(p => productCard(p, current.tag)).join('');
    $('load-more-container').hidden = shown >= list.length;
  }

  function show(opts) {
    opts = opts || {};
    const view = readAddress();
    const v = (opts.back && kept.get(entry)) || build(view);
    if (opts.sort) v.sort = opts.sort;
    kept.set(entry, v);

    clearSelection();
    current = v;
    list = sorted(v);
    shown = Math.min(Math.max(opts.shown || 0, PER_PAGE), list.length);

    $('notice').hidden = !v.notice;
    $('notice').textContent = v.notice || '';
    $('featured-section').hidden = !v.home;
    $('hero').hidden = !v.home;
    document.body.classList.toggle('at-home', !!v.home);
    $('campaign-link').innerHTML = v.campaign ? campaignLink(v.campaign) : '';
    $('campaign-link').hidden = !$('campaign-link').innerHTML;
    $('sort-row').hidden = v.list.length < 2;
    $('sort').value = v.sort || '';
    $('search-results-title').textContent = v.title;
    $('results-count').textContent = v.campaigns ? plural(v.campaigns.length, 'campaign') : list.length ? plural(list.length, 'product') : '';
    $('clear-search').hidden = !!v.home;
    grid.className = v.campaigns ? 'campaign-grid' : 'product-grid';
    drawGrid();
    if (v.campaigns) grid.innerHTML = v.campaigns.map(campaignCard).join('');
    $('no-results').hidden = !!(list.length || v.campaigns);

    if (!typed) {
      const plain = view.type === 'search' && !categoryNames[view.q] && !COLLECTIONS[view.q] && view.q !== 'high commission';
      input.value = plain ? view.q : '';
    }
    let active = null;
    document.querySelectorAll('.cats a').forEach(a => {
      const on = v.home ? a.dataset.view === 'home' && !v.notice
        : view.type === 'campaigns' || view.type === 'campaign' ? a.dataset.view === 'campaigns'
        : a.dataset.q === view.q;
      a.classList.toggle('active', on);
      if (on) { a.setAttribute('aria-current', 'page'); active = a; } else a.removeAttribute('aria-current');
    });
    document.querySelectorAll('.tabbar [data-tab]').forEach(a => {
      const on = a.dataset.tab === (v.home ? 'home' : /^campaign/.test(view.type) ? 'campaigns' : '');
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (active) { const row = active.parentElement; row.scrollLeft = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2; }
  }

  // Bring the top of the view under the search box. The logo row stays scrolled away if it was.
  function toListTop() {
    if (current && current.home) { window.scrollTo(0, 0); return; }
    const top = document.querySelector('.site-head').offsetHeight;
    if (window.scrollY > top) window.scrollTo(0, top);
  }

  // Where the creator was in each history entry. Kept for the visit, because phones often
  // drop this page while the creator is over in TikTok and reload it on the way back.
  let entry = '', places = {};
  try { places = JSON.parse(sessionStorage.getItem('shop_places')) || {}; } catch (e) { /* start fresh */ }
  const newEntry = () => { entry = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); return { id: entry }; };
  function remember() {
    if (!current) return;
    places[entry] = { y: Math.round(window.scrollY), shown: shown, sort: current.sort };
    try { sessionStorage.setItem('shop_places', JSON.stringify(places)); } catch (e) { /* private mode */ }
  }
  function restore() {
    const at = places[entry] || {};
    show({ back: true, shown: at.shown, sort: at.sort });
    if (at.y != null) window.scrollTo(0, at.y); else toListTop();
  }

  function go(hash, opts) {
    opts = opts || {};
    const url = hash || location.pathname + location.search;
    typed = !!opts.typed;
    if (opts.replace || location.hash === hash) history.replaceState(newEntry(), '', url);
    else { remember(); history.pushState(newEntry(), '', url); }
    show();
    toListTop();
  }

  function runSearch(fromTyping) {
    const q = input.value.trim().toLowerCase();
    // Searching a category by name counts as interest in it for this visit's ranking.
    if (categoryNames[q] && window.CreatorScore) window.CreatorScore.trackCategory(categoryNames[q]);
    const wasTyping = typed && readAddress().type === 'search';
    if (!q) { if (location.hash) go('', { replace: wasTyping }); return; }
    go('#q=' + encodeURIComponent(q), { typed: fromTyping, replace: wasTyping });
  }

  // ---------- one product ----------
  let selectedId = null, openedFrom = null;
  const launchBtn = $('launch-btn');
  let copiedTimer = null;

  function clearSelection() {
    clearTimeout(copiedTimer);
    if (!selectedId) return;
    selectedId = null;
    $('page').inert = false;
    $('action-bar').classList.remove('visible');
    document.body.classList.remove('sheet-open');
    if (openedFrom) openedFrom.focus({ preventScroll: true });
    openedFrom = null;
    if (window.Genie) window.Genie.onProductCleared();
  }

  function select(card) {
    const p = byId.get(card.dataset.id);
    if (!p) return;
    if (window.CreatorScore) window.CreatorScore.trackCategory(p.category);
    selectedId = p.id;
    openedFrom = card;
    const price = parseFloat(String(p.price || '').replace(/[^0-9.]/g, '')) || 0;
    const tenSales = price * (rateOf(p) / 100) * 10;
    const level = tenSales >= HIGH_POTENTIAL ? 'High' : tenSales >= MEDIUM_POTENTIAL ? 'Medium' : 'Base';
    const open = openText(p), sold = soldOf(p);
    $('action-thumb').innerHTML = thumb(p.image, '', 500);
    $('action-rate').innerHTML = '<span class="rate">' + esc(rateText(p)) + '</span>' + (open ? '<span>Open rate ' + esc(open) + '</span>' : '');
    $('action-count').textContent = p.name;
    $('action-facts').innerHTML = '<b>' + esc(p.price) + '</b>' + (sold ? ' <span>' + sold.toLocaleString('en-US') + ' sold</span>' : '');
    $('action-est').textContent = 'Commission potential: ' + level;
    $('action-where').textContent = onLink[p.link] > 1
      ? 'The link opens ' + (p.campaignName ? 'the ' + p.campaignName : 'this brand\u2019s') + ' list in TikTok. Find this product there and add it.'
      : p.paste ? 'Copy the link, then paste it in TikTok: TikTok Shop, Add product, the link icon.'
      : 'The link opens this product in TikTok.';
    launchBtn.href = p.link;
    launchBtn.dataset.add = p.id;
    launchBtn.textContent = labelOf(p);
    if (window.Genie) window.Genie.onProductSelected(p.id);
    $('action-bar').scrollTop = 0;
    $('action-bar').classList.add('visible');
    document.body.classList.add('sheet-open');
    launchBtn.focus({ preventScroll: true });
    $('page').inert = true;
  }

  function copyLink(text) {
    const old = () => {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { /* reported below */ }
      ta.remove();
      return ok;
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => true, old);
    return Promise.resolve(old());
  }

  let toastTimer;
  function toast(text) {
    clearTimeout(toastTimer);
    $('toast').textContent = text;
    $('toast').classList.add('show');
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3200);
  }

  // Still on this page a moment after the tap: TikTok did not open (prompt cancelled, app
  // missing, or the page is inside another app). Offer the link to paste. Leaving hides it.
  let helpTimer, helpLink = '';
  function closeHelp() { clearTimeout(helpTimer); $('open-help').hidden = true; }
  function waitForTikTok(link) {
    closeHelp();
    helpLink = link;
    $('help-title').textContent = "TikTok didn't open?";
    $('help-steps').textContent = 'Add it by hand: copy the link, then in TikTok go to TikTok Shop, Add product, the link icon, and paste it.';
    $('help-copy').textContent = 'Copy link';
    $('help-app').hidden = false;
    helpTimer = setTimeout(() => { if (!document.hidden) $('open-help').hidden = false; }, 2500);
  }
  // A link that has to be pasted: say where, right after copying it.
  function showHelp(link, copied) {
    closeHelp();
    helpLink = link;
    $('help-title').textContent = copied ? 'Link copied' : 'Copy the link';
    $('help-steps').textContent = 'Now paste it in TikTok: go to TikTok Shop, Add product, then tap the link icon.';
    $('help-copy').textContent = copied ? 'Copy again' : 'Copy link';
    $('help-app').hidden = true;
    $('open-help').hidden = false;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) closeHelp(); });
  window.addEventListener('pagehide', closeHelp);
  $('help-close').addEventListener('click', closeHelp);
  $('help-copy').addEventListener('click', () => copyLink(helpLink).then(ok => {
    if (ok) $('help-copy').textContent = 'Copied. Now open TikTok';
    else window.prompt('Copy this TAP link:', helpLink);
  }));

  // Every TAP link on the page: cards, campaigns and the product sheet.
  document.addEventListener('click', e => {
    const a = e.target.closest('a[data-add]');
    if (!a) return;
    const p = byId.get(a.dataset.add), inSheet = a === launchBtn;
    if (p && window.CreatorScore) window.CreatorScore.trackCategory(p.category);
    if (inSheet && window.Genie) window.Genie.onLaunch(p.id);
    if (isPhone && p && p.paste) {
      e.preventDefault();
      const link = a.href;
      copyLink(link).then(ok => {
        if (inSheet) clearSelection();
        showHelp(link, ok);
      });
      return;
    }
    if (isPhone) {                       // the link itself opens the app
      waitForTikTok(a.href);
      if (inSheet) setTimeout(clearSelection, 0);
      return;
    }
    e.preventDefault();
    const label = a.textContent;
    copyLink(a.href).then(ok => {
      if (!ok) { window.prompt('Copy this TAP link:', a.href); return; }
      toast('TAP link copied. Open it on your phone to add it in TikTok.');
      if (label === 'Copied') return;
      a.textContent = 'Copied';
      const reset = setTimeout(() => { a.textContent = label; if (inSheet) clearSelection(); }, 1600);
      if (inSheet) copiedTimer = reset;
    });
  });

  // ---------- events ----------
  $('cats').innerHTML = '<a href="#" data-view="home">All</a>' +
    (campaigns.length ? '<a href="#campaigns" data-view="campaigns">Campaigns</a>' : '') +
    '<a href="#q=high%20commission" data-q="high commission">High commission</a>' +
    CATEGORIES.filter(c => categoryNames[c[1].toLowerCase()]).map(c => {
      const q = c[1].toLowerCase();
      return '<a href="#q=' + encodeURIComponent(q) + '" data-q="' + esc(q) + '">' + c[0] + '</a>';
    }).join('');

  // Every in-page link (categories, campaigns, "All") goes through go(), so Back works.
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    clearTimeout(typing);
    const hash = a.getAttribute('href');
    const name = categoryNames[a.dataset.q];
    if (name && window.CreatorScore) window.CreatorScore.trackCategory(name);
    if (window.Genie) window.Genie.close();
    go(hash === '#' ? '' : hash);
  });
  $('view').addEventListener('click', e => { const card = e.target.closest('.look'); if (card) select(card); });
  $('backdrop').addEventListener('click', clearSelection);
  $('sort').addEventListener('change', e => {
    current.sort = e.target.value;
    list = sorted(current);
    shown = Math.min(PER_PAGE, list.length);
    drawGrid();
  });
  $('tab-genie').addEventListener('click', () => window.Genie && window.Genie.toggle());
  $('genie-banner').addEventListener('click', () => window.Genie && window.Genie.open());
  $('action-close').addEventListener('click', clearSelection);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') clearSelection(); });

  $('load-more-btn').addEventListener('click', () => {
    const next = list.slice(shown, shown + PER_PAGE);
    const first = grid.children.length;
    grid.insertAdjacentHTML('beforeend', next.map(p => productCard(p, current.tag)).join(''));
    shown += next.length;
    $('load-more-container').hidden = shown >= list.length;
    if (grid.children[first]) grid.children[first].querySelector('.look').focus({ preventScroll: true });
  });

  let typing;
  input.addEventListener('input', () => {
    clearTimeout(typing);
    // One letter matches half the catalog, so wait for two. Empty goes back to everything.
    typing = setTimeout(() => { const n = input.value.trim().length; if (n === 0 || n >= 2) runSearch(true); }, 300);
  });
  // The Genie fills in the box and clicks this button too.
  $('search-trigger').addEventListener('click', () => { clearTimeout(typing); runSearch(false); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(typing); runSearch(true); input.blur(); } });

  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.addEventListener('popstate', e => {
    clearTimeout(typing);
    typed = false;
    if (window.Genie) window.Genie.close();
    remember();                          // the entry being left
    if (e.state && e.state.id) entry = e.state.id; else history.replaceState(newEntry(), '', location.href);
    restore();
  });
  window.addEventListener('pagehide', remember);
  document.addEventListener('visibilitychange', () => { if (document.hidden) remember(); });

  window.showPriorityCampaigns = () => go('#campaigns');

  // The time of the last good check, not of the last try.
  function showChecked() {
    const at = Date.parse(live.checkedAt);
    if (!at) return;
    const min = Math.max(0, Math.floor((Date.now() - at) / 6e4)), hours = Math.floor(min / 60);
    $('checked').textContent = 'Checked with TikTok ' + (min < 1 ? 'just now' :
      min < 60 ? plural(min, 'minute') + ' ago' : hours < 48 ? plural(hours, 'hour') + ' ago' : plural(Math.floor(hours / 24), 'day') + ' ago');
    $('checked').hidden = false;
  }
  showChecked();
  setInterval(showChecked, 30000);
  document.addEventListener('visibilitychange', showChecked);

  // ---------- start ----------
  if (!items.length) {
    $('notice').hidden = false;
    $('notice').textContent = 'The products did not load. Refresh the page to try again.';
    $('featured-section').hidden = true;
    $('search-results-container').hidden = true;
    return;
  }
  if (window.CreatorScore) window.CreatorScore.init(items);
  $('featured-grid').parentElement.hidden = !campaigns.length;
  $('featured-grid').innerHTML = campaignOrder.slice(0, 12).map(campaignCard).join('');
  $('hero-count').textContent = COLLECTIONS['biggest boost'].list().length.toLocaleString('en-US');
  // Why the shop exists, on one real product: the best seller that pays 10+ points over the open rate.
  const proof = items.filter(p => boostOf(p) >= 10 && p.image && soldOf(p)).sort(by(soldOf))[0];
  const proofPrice = proof ? parseFloat(String(proof.price).replace(/[^0-9.]/g, ' ').trim()) || 0 : 0;
  if (proofPrice) {
    const earn = rate => '$' + Math.round(proofPrice * rate).toLocaleString('en-US');  // 100 sales x rate%
    $('proof').innerHTML = thumb(proof.image, '', 200) +
      '<div><p>Sell 100 of this ' + esc(proof.creator) + ' product at $' + proofPrice.toLocaleString('en-US') + '</p><dl>' +
      '<div><dt>On your own</dt><dd>' + earn(openOf(proof)) + '</dd><dd>' + openOf(proof) + '%</dd></div>' +
      '<div class="ours"><dt>With TABOOST</dt><dd>' + earn(rateOf(proof)) + '</dd><dd>' + rateOf(proof) + '%</dd></div></dl></div>';
    $('proof').hidden = false;
  }
  const shelf = (id, key, plain, strong) => {
    const all = COLLECTIONS[key].list();
    $(id).hidden = all.length < 4;
    $(id).innerHTML = '<div class="section-head"><h2>' + plain + ' <em>' + strong + '</em></h2><a href="#q=' + encodeURIComponent(key) + '">See all</a></div>' +
      '<div class="rail">' + varied(all, 12).map(p => productCard(p, COLLECTIONS[key].tag)).join('') + '</div>';
  };
  shelf('shelf-boost', 'biggest boost', 'Biggest', 'boost');
  shelf('shelf-new', 'just dropped', 'Just', 'dropped');
  shelf('shelf-ending', 'ending soon', 'Ending', 'soon');
  shelf('shelf-sold', 'best sellers', 'Best', 'sellers');
  shelf('shelf-picks', 'top picks', 'Top', 'picks');
  $('cat-tiles').innerHTML = CATEGORIES.filter(c => categoryNames[c[1].toLowerCase()]).map(c => {
    const q = c[1].toLowerCase();
    const face = items.filter(p => p.category === categoryNames[q] && p.image).sort(by(soldOf))[0];
    return '<a href="#q=' + encodeURIComponent(q) + '" data-q="' + esc(q) + '">' + thumb(face && face.image, '', 200, true) + '<span>' + c[0] + '</span></a>';
  }).join('');
  if (history.state && history.state.id) entry = history.state.id;
  else history.replaceState(newEntry(), '', location.href);
  if (places[entry]) restore(); else show();
})();
