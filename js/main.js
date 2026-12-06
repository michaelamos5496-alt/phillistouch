/**
 * PHILLIS TOUCH — SITE SCRIPTS (home + services pages)
 */
import { CONFIG } from './config.js';
import { FEATURED, startingPrice } from './services.js';
import { api } from './supabase.js';
import { initSliders } from './slider.js';

const S = CONFIG.studio;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (id, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="public/icons/sprite.svg#${id}"/></svg>`;

/* ---------------- Contact links from config ---------------- */
export function wireContactLinks(root = document) {
  const wa = `https://wa.me/${S.whatsapp}?text=${encodeURIComponent('Hello Phillis Touch! I have a question about an appointment.')}`;
  $$('[data-wa]', root).forEach(a => (a.href = wa));
  $$('[data-tel]', root).forEach(a => (a.href = `tel:${S.phoneE164}`));
  $$('[data-ig]', root).forEach(a => (a.href = `https://instagram.com/${S.instagram}`));
  $$('[data-tt]', root).forEach(a => (a.href = `https://www.tiktok.com/@${S.tiktok}`));
  $$('[data-phone]', root).forEach(el => (el.textContent = S.phoneDisplay));
  $$('[data-year]', root).forEach(el => (el.textContent = new Date().getFullYear()));

  const loc = S.location || {};
  $$('[data-location]', root).forEach(el => (el.textContent = loc.address || 'Ghana'));
  $$('[data-location-footer]', root).forEach(el => (el.textContent = loc.address || 'Ghana'));
  $$('[data-maps]', root).forEach(a => { if (loc.mapsUrl) { a.href = loc.mapsUrl; a.hidden = false; } });
  $$('[data-location-hint]', root).forEach(el => {
    el.innerHTML = loc.mapsUrl
      ? `<a class="link-arrow" href="${esc(loc.mapsUrl)}" target="_blank" rel="noopener">Get directions ${icon('arrow')}</a>`
      : loc.address ? 'Message us on WhatsApp for directions.' : 'Full address coming soon — message us for directions.';
  });
}

/* ---------------- Image slots ---------------- */
/* Missing images fall back to the on-brand satin frame. Add ?slots=1 to the
   URL to see each empty slot's filename. */
export function initImageSlots(root = document) {
  if (new URLSearchParams(location.search).has('slots')) document.body.classList.add('show-slots');
  $$('.media', root).forEach(m => {
    const img = $('img', m);
    if (m.dataset.slot && !$('.slot-label', m)) {
      m.insertAdjacentHTML('beforeend', `<span class="slot-label">public/images/${esc(m.dataset.slot)}.jpg</span>`);
    }
    if (!img) { m.classList.add('is-empty'); return; }
    const fail = () => {
      m.classList.add('is-empty');
      // Gallery shows real photos only: drop empty slides and refresh the slider
      const fig = m.closest('.gallery-item');
      if (fig) { fig.hidden = true; fig.closest('[data-slider]')?.__slider?.update(); }
    };
    if (img.complete && img.naturalWidth === 0) fail();
    img.addEventListener('error', fail, { once: true });
  });
}

/* ---------------- Hero: cinematic slides inside the arch ---------------- */
function initHeroSlides() {
  const root = $('.hero-slides'), dotsEl = $('.hero-dots');
  if (!root) return;
  const INTERVAL = 5500, MOVE = 1300;
  const EASE = 'cubic-bezier(.77, 0, .18, 1)';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let slides = $$('.hero-slide', root);
  let index = 0, timer = null, busy = false;

  // A photo that fails to load simply drops out of the rotation
  slides.forEach(s => {
    const img = $('img', s);
    const drop = () => { s.remove(); slides = $$('.hero-slide', root); index = Math.min(index, slides.length - 1); buildDots(); };
    if (img.complete && img.naturalWidth === 0) drop(); else img.addEventListener('error', drop, { once: true });
  });

  function buildDots() {
    if (!dotsEl) return;
    if (slides.length < 2) { dotsEl.innerHTML = ''; return; }
    dotsEl.style.setProperty('--hero-interval', INTERVAL + 'ms');
    dotsEl.innerHTML = slides.map((_, i) =>
      `<button type="button" aria-label="Show photo ${i + 1} of ${slides.length}" ${i === index ? 'aria-current="true"' : ''}></button>`).join('');
    restartDotAnim();
  }
  function restartDotAnim() {
    if (!dotsEl) return;
    dotsEl.classList.remove('is-playing'); void dotsEl.offsetWidth;
    if (timer) dotsEl.classList.add('is-playing');
  }

  function go(to, dir = 1) {
    if (busy || slides.length < 2) return;
    to = (to + slides.length) % slides.length;
    if (to === index) return;
    busy = true;
    const out = slides[index], inc = slides[to];
    const t = reduced ? 'none' : `transform ${MOVE}ms ${EASE}`;
    // park the incoming frame just outside the arch, then slide both
    inc.style.transition = 'none';
    inc.style.transform = `translateX(${dir > 0 ? 100 : -100}%)`;
    void inc.offsetWidth;
    out.classList.add('is-leaving');
    out.classList.remove('is-active');
    out.style.transition = t; out.style.transform = `translateX(${dir > 0 ? -32 : 32}%)`;
    inc.classList.add('is-active');
    inc.style.transition = t; inc.style.transform = 'translateX(0)';
    index = to;
    $$('button', dotsEl || root).forEach((b, i) => i === index ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
    restartDotAnim();
    setTimeout(() => {
      out.classList.remove('is-leaving');
      out.style.transition = 'none'; out.style.transform = '';
      inc.style.transition = ''; inc.style.transform = '';
      busy = false;
    }, reduced ? 0 : MOVE + 30);
  }

  const play = () => { if (reduced || slides.length < 2) return; stop(); timer = setInterval(() => go(index + 1, 1), INTERVAL); restartDotAnim(); };
  function stop() { clearInterval(timer); timer = null; dotsEl?.classList.remove('is-playing'); }

  dotsEl?.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const i = [...dotsEl.children].indexOf(b);
    go(i, i > index ? 1 : -1); play();
  });

  // Swipe / drag inside the frame
  let x0 = null;
  root.addEventListener('pointerdown', e => { x0 = e.clientX; });
  root.addEventListener('pointerup', e => {
    if (x0 === null) return;
    const dx = e.clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) { go(index + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1); play(); }
  });
  root.addEventListener('pointercancel', () => { x0 = null; });

  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : play()));
  buildDots();
  play();
}

/* ---------------- Navigation ---------------- */
function initNav() {
  const nav = $('#nav'), toggle = $('#navToggle'), drawer = $('#drawer');
  if (!nav) return;
  const onScroll = () => nav.classList.toggle('scrolled', scrollY > 24);
  onScroll(); addEventListener('scroll', onScroll, { passive: true });

  const setOpen = open => {
    document.body.classList.toggle('nav-open', open);
    toggle.setAttribute('aria-expanded', open);
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    drawer.setAttribute('aria-hidden', !open);
    document.body.style.overflow = open ? 'hidden' : '';
  };
  toggle?.addEventListener('click', () => setOpen(!document.body.classList.contains('nav-open')));
  $$('a', drawer).forEach(a => a.addEventListener('click', () => setOpen(false)));
  addEventListener('keydown', e => e.key === 'Escape' && setOpen(false));
}

/* ---------------- Reveal on scroll ---------------- */
function initReveal() {
  const els = $$('.reveal');
  if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return; }
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }), { rootMargin: '0px 0px -8% 0px', threshold: .08 });
  els.forEach(e => io.observe(e));
}

/* ---------------- Floating mobile CTA ---------------- */
function initFab() {
  const fab = $('#fabBook'), hero = $('.hero'), footer = $('.footer');
  if (!fab || !hero) return;
  let heroVisible = true, footerVisible = false;
  const update = () => fab.classList.toggle('visible', !heroVisible && !footerVisible);
  new IntersectionObserver(([e]) => { heroVisible = e.isIntersecting; update(); }, { threshold: .15 }).observe(hero);
  if (footer) new IntersectionObserver(([e]) => { footerVisible = e.isIntersecting; update(); }).observe(footer);
}

/* ---------------- Home: featured services ---------------- */
async function renderFeatured() {
  const grid = $('#servicesGrid');
  if (!grid) return;
  let byId = {};
  try {
    const { services } = await api.getCatalog();
    byId = Object.fromEntries(services.map(s => [s.id, s]));
  } catch (e) { console.warn('Catalogue unavailable', e); }

  grid.innerHTML = FEATURED.map((f, i) => {
    const s = byId[f.priceFrom];
    const book = byId[f.serviceId];
    const price = s ? startingPrice(s) + (s.unit === 'each' ? ' each' : '') : 'Price confirmed by studio';
    const param = book?.isAddon ? 'addon' : 'service';
    return `
      <article class="service-card">
        <div class="media" data-slot="${f.slot}">
          <img src="public/images/${f.slot}.jpg" alt="${esc(f.title)} at Phillis Touch" loading="lazy">
          <span class="price-tag">${esc(price)}</span>
        </div>
        <div class="service-body">
          <h3>${esc(f.title)}</h3>
          <p>${esc(f.blurb)}</p>
          <div class="service-foot">
            <span class="from">${s ? `<strong>${esc(price)}</strong>` : esc(price)}</span>
            <a class="link-arrow" href="booking.html?${param}=${encodeURIComponent(f.serviceId)}" aria-label="Book ${esc(f.title)}">Book this service ${icon('arrow')}</a>
          </div>
        </div>
      </article>`;
  }).join('');
  initImageSlots(grid);
  initSliders();
}

/* ---------------- Boot ---------------- */
wireContactLinks();
initImageSlots();
initHeroSlides();
initNav();
initReveal();
initFab();
initSliders();
renderFeatured();
