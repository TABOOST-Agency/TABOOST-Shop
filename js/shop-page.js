/* shop.taboost.me storefront (index.html).
 * Reads window.PRODUCT_DATA / TAP_CAMPAIGNS (js/product-data-midmonth.js), the dead-link
 * list (js/tap-link-status.js, written by check-tap-links.js) and ranks with js/scoring.js.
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
  const items = (window.PRODUCT_DATA || []).filter(hasLiveLink);

  const rateOf = p => parseFloat(String(p.commission || '0').split('\n')[0]) || 0;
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

  // ---------- search ----------
  function search(query) {
    if (query === 'high commission') {
      return {
        title: 'High commission',
        list: items.filter(p => rateOf(p) >= 15).sort((a, b) => rateOf(b) - rateOf(a))
      };
    }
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

  function productCard(p) {
    let rate = String(p.commission || '0%').split('\n')[0].trim();
    if (!rate.includes('%')) rate += '%';
    const open = String(p.vsText || '').replace(/^vs\.?\s*/i, '').trim();
    const tag = (p.score || 0) >= 5 ? 'Top pick' : isNewThisMonth(p) ? 'New drop' : '';
    const sold = String(p.sold || '0');
    const picked = p.id === selectedId;
    return '<button type="button" class="product' + (picked ? ' selected' : '') + '" data-id="' + esc(p.id) + '" aria-pressed="' + picked + '">' +
      thumb(p.image, p.category || 'No photo', 500, true) +
      (tag ? '<span class="tag">' + tag + '</span>' : '') +
      '<span class="rate">' + esc(rate) + '<small>commission</small></span>' +
      '<span class="open">' + esc(open.charAt(0).toUpperCase() + open.slice(1)) + '</span>' +
      '<span class="name">' + esc(p.name) + '</span>' +
      '<span class="meta"><b>' + esc(p.price) + '</b>' + (sold !== '0' ? '<span>' + esc(sold) + ' sold</span>' : '') + '</span>' +
      '</button>';
  }

  function campaignCard(c) {
    const best = Math.max.apply(null, inCampaign[c.id].map(rateOf));
    return '<a class="campaign" href="#c=' + encodeURIComponent(c.id) + '">' +
      thumb(c.image, '', 200, true) +
      '<span><strong>' + esc(c.name) + '</strong><small>' + plural(c.productCount, 'product') +
      (best ? ', up to ' + best + '%' : '') + '</small></span></a>';
  }

  // ---------- views ----------
  const input = $('main-search');
  const grid = $('search-results-grid');
  let list = [];            // products in the current view, in display order
  let shown = 0;
  let typed = false;        // current view came from typing in the search box
  const kept = new Map();   // address -> built view, so Back returns to the same order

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
      if (c) return { title: c.name, list: scoreTierShuffle(inCampaign[c.id]) };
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

  function show(opts) {
    opts = opts || {};
    const view = readAddress();
    const key = location.hash;
    const v = (opts.back && kept.get(key)) || build(view);
    kept.set(key, v);

    clearSelection();
    list = v.list;
    shown = Math.min(Math.max(opts.shown || 0, PER_PAGE), list.length);

    $('notice').hidden = !v.notice;
    $('notice').textContent = v.notice || '';
    $('featured-section').hidden = !v.home || !campaigns.length;
    $('search-results-title').textContent = v.title;
    $('results-count').textContent = v.campaigns ? plural(v.campaigns.length, 'campaign') : list.length ? plural(list.length, 'product') : '';
    $('clear-search').hidden = !!v.home;
    grid.className = v.campaigns ? 'campaign-grid' : 'product-grid';
    grid.innerHTML = v.campaigns ? v.campaigns.map(campaignCard).join('') : list.slice(0, shown).map(productCard).join('');
    $('no-results').hidden = !!(list.length || v.campaigns);
    $('load-more-container').hidden = shown >= list.length;

    if (!typed) {
      const plain = view.type === 'search' && !categoryNames[view.q] && view.q !== 'high commission';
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
    if (active) { const row = active.parentElement; row.scrollLeft = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2; }
  }

  // Bring the top of the list under the search box, but never scroll down past the intro.
  function toListTop() {
    const top = $('view').offsetTop - $('toolbar').offsetHeight;
    if (window.scrollY > top) window.scrollTo(0, top);
  }

  function remember() { history.replaceState({ y: window.scrollY, shown: shown }, '', location.href); }

  function go(hash, opts) {
    opts = opts || {};
    const url = hash || location.pathname + location.search;
    typed = !!opts.typed;
    if (opts.replace || location.hash === hash) history.replaceState(null, '', url);
    else { remember(); history.pushState(null, '', url); }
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

  // ---------- selection ----------
  let selectedId = null;
  const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const launchBtn = $('launch-btn');
  // On a phone the link opens the TikTok app. On a computer it goes nowhere, so copy it.
  const launchLabel = isPhone ? 'Add in TikTok' : 'Copy link';
  launchBtn.textContent = launchLabel;
  let copiedTimer = null;

  function clearSelection() {
    clearTimeout(copiedTimer);
    launchBtn.textContent = launchLabel;
    if (!selectedId) return;
    selectedId = null;
    const card = grid.querySelector('.product.selected');
    if (card && $('action-bar').contains(document.activeElement)) card.focus({ preventScroll: true });
    grid.querySelectorAll('.product.selected').forEach(el => { el.classList.remove('selected'); el.setAttribute('aria-pressed', 'false'); });
    $('action-bar').classList.remove('visible');
    document.body.classList.remove('bar-open');
    if (window.Genie) window.Genie.onProductCleared();
  }

  // byKeyboard: the bar is after the whole grid, so move focus there and back on close.
  function select(card, byKeyboard) {
    const p = byId.get(card.dataset.id);
    if (!p) return;
    if (window.CreatorScore) window.CreatorScore.trackCategory(p.category);
    const again = selectedId === p.id;
    clearSelection();
    if (again) return;

    selectedId = p.id;
    card.classList.add('selected');
    card.setAttribute('aria-pressed', 'true');
    const price = parseFloat(String(p.price || '').replace(/[^0-9.]/g, '')) || 0;
    const tenSales = price * (rateOf(p) / 100) * 10;
    const level = tenSales >= HIGH_POTENTIAL ? 'High' : tenSales >= MEDIUM_POTENTIAL ? 'Medium' : 'Base';
    $('action-thumb').innerHTML = thumb(p.image, '', 200);
    $('action-count').textContent = p.name;
    $('action-est').textContent = 'Commission potential: ' + level;
    if (window.Genie) window.Genie.onProductSelected(p.id);
    $('action-bar').scrollTop = 0;
    $('action-bar').classList.add('visible');
    document.body.classList.add('bar-open');
    if (byKeyboard) launchBtn.focus({ preventScroll: true });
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

  launchBtn.addEventListener('click', () => {
    const p = byId.get(selectedId);
    if (!p) return;
    if (window.Genie) window.Genie.onLaunch(p.id);
    if (isPhone) { window.open(p.link, '_blank'); clearSelection(); return; }
    copyLink(p.link).then(ok => {
      if (selectedId !== p.id) return;
      launchBtn.textContent = ok ? 'Copied' : 'Could not copy';
      copiedTimer = setTimeout(clearSelection, 1600);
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
    go(hash === '#' ? '' : hash);
  });
  grid.addEventListener('click', e => { const card = e.target.closest('.product'); if (card) select(card, e.detail === 0); });
  $('action-close').addEventListener('click', clearSelection);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') clearSelection(); });

  $('load-more-btn').addEventListener('click', () => {
    const next = list.slice(shown, shown + PER_PAGE);
    const first = grid.children.length;
    grid.insertAdjacentHTML('beforeend', next.map(productCard).join(''));
    shown += next.length;
    $('load-more-container').hidden = shown >= list.length;
    if (grid.children[first]) grid.children[first].focus({ preventScroll: true });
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
    show({ back: true, shown: e.state && e.state.shown });
    if (e.state && e.state.y != null) window.scrollTo(0, e.state.y); else toListTop();
  });
  window.addEventListener('pagehide', remember);

  window.showPriorityCampaigns = () => go('#campaigns');

  // ---------- start ----------
  if (!items.length) {
    $('notice').hidden = false;
    $('notice').textContent = 'The products did not load. Refresh the page to try again.';
    $('featured-section').hidden = true;
    $('view').hidden = true;
    return;
  }
  if (window.CreatorScore) window.CreatorScore.init(items);
  $('featured-grid').innerHTML = campaignOrder.slice(0, 12).map(campaignCard).join('');
  show();
})();
