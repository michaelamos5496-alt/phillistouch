/**
 * PHILLIS TOUCH — SWIPE SLIDER
 * ------------------------------------------------------------
 * Turns any card row into a native swipe carousel:
 *   <div class="slider" data-slider data-label="Services">
 *     <div class="slider-track"> …cards… </div>
 *   </div>
 *
 * • Touch: native momentum swipe with CSS scroll-snap (one card at a time)
 * • Mouse: click-and-drag to swipe; a drag never triggers a click
 * • Arrow buttons, progress line + counter, keyboard ← →
 * • Controls hide themselves when every card already fits
 *   (e.g. `.slider--until-lg` becomes a grid on desktop)
 */

const ICON_BASE = document.querySelector('script[src*="admin.js"]') ? '../' : '';
const chev = dir => `<svg aria-hidden="true"><use href="${ICON_BASE}public/icons/sprite.svg#chev-${dir}"/></svg>`;

export function initSliders(root = document) {
  root.querySelectorAll('[data-slider]').forEach(el => {
    if (el.__slider) { el.__slider.update(); return; }
    el.__slider = setup(el);
  });
}

function setup(el) {
  const track = el.querySelector('.slider-track');
  if (!track) return { update() {} };
  const label = el.dataset.label || 'Cards';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-roledescription', 'carousel');
  el.setAttribute('aria-label', label);
  track.setAttribute('tabindex', '0');

  const ui = document.createElement('div');
  ui.className = 'slider-ui';
  ui.innerHTML = `
    <span class="slider-count" aria-hidden="true"><b>01</b> / <span>01</span></span>
    <span class="slider-progress" aria-hidden="true"><i></i></span>
    <span class="slider-arrows">
      <button type="button" class="slider-btn" data-dir="-1" aria-label="Previous ${label.toLowerCase()}">${chev('left')}</button>
      <button type="button" class="slider-btn" data-dir="1" aria-label="Next ${label.toLowerCase()}">${chev('right')}</button>
    </span>`;
  el.appendChild(ui);
  const [prev, next] = ui.querySelectorAll('.slider-btn');
  const bar = ui.querySelector('.slider-progress i');
  const cur = ui.querySelector('.slider-count b');
  const tot = ui.querySelector('.slider-count span');

  const slides = () => [...track.children].filter(c => c.offsetParent !== null);
  const step = () => {
    const s = slides();
    if (s.length < 2) return track.clientWidth;
    return s[1].offsetLeft - s[0].offsetLeft;
  };
  const pad = n => String(n).padStart(2, '0');

  let raf = 0;
  function update() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const max = track.scrollWidth - track.clientWidth;
      const overflow = max > 4;
      ui.hidden = !overflow;
      el.classList.toggle('is-sliding', overflow);
      if (!overflow) return;
      const ratio = Math.min(1, Math.max(0, track.scrollLeft / max));
      const visible = track.clientWidth / track.scrollWidth;
      bar.style.width = `${visible * 100}%`;
      bar.style.left = `${ratio * (1 - visible) * 100}%`;
      const n = slides().length;
      const idx = Math.min(n, Math.round(track.scrollLeft / step()) + 1);
      cur.textContent = pad(ratio > .99 ? n : idx);
      tot.textContent = pad(n);
      prev.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft >= max - 2;
    });
  }

  const go = dir => track.scrollBy({ left: dir * step(), behavior: 'smooth' });
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  track.addEventListener('scroll', update, { passive: true });
  track.addEventListener('keydown', e => {
    if (e.target !== track) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  });

  // Mouse drag-to-swipe (touch devices use native swiping)
  let down = false, startX = 0, startLeft = 0, moved = false;
  track.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || ui.hidden) return;
    if (e.target.closest('input, textarea, select, .qty')) return;
    down = true; moved = false; startX = e.clientX; startLeft = track.scrollLeft;
  });
  addEventListener('pointermove', e => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) > 6) { moved = true; track.classList.add('dragging'); }
    if (moved) { e.preventDefault(); track.scrollLeft = startLeft - dx; }
  });
  addEventListener('pointerup', () => {
    if (!down) return;
    down = false;
    if (!moved) return;
    track.classList.remove('dragging');
    // settle on the nearest card
    const target = Math.round(track.scrollLeft / step()) * step();
    track.scrollTo({ left: target, behavior: 'smooth' });
    // swallow the click that follows a drag
    const block = ev => { ev.preventDefault(); ev.stopPropagation(); };
    track.addEventListener('click', block, { capture: true, once: true });
    setTimeout(() => track.removeEventListener('click', block, { capture: true }), 50);
  });
  track.addEventListener('dragstart', e => e.preventDefault());

  if ('ResizeObserver' in window) new ResizeObserver(update).observe(track);
  update();
  return { update };
}
