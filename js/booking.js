/**
 * PHILLIS TOUCH — BOOKING FLOW
 * ------------------------------------------------------------
 * 1 Service → 2 Date → 3 Time → 4 Details → 5 Review → 6 Confirmation
 *
 * The confirmation screen is only ever shown after the data layer has
 * returned a saved booking (Supabase row, or a demo record read back
 * from this browser's storage — always labelled as a demo).
 */
import { CONFIG } from './config.js';
import { formatPrice, estimate, formatEstimate, depositFor, formatMoney } from './services.js';
import {
  monthGrid, MONTHS, WEEKDAYS_SHORT, dateStatus, generateSlots, totalDuration, isoDate, parseDate,
  formatLongDate, formatTime, formatDuration, partOfDay, isBookingConfigured, studioNow, atTime,
} from './availability.js';
import { api, isDemo, BookingError } from './supabase.js';
import { initSliders } from './slider.js';

const S = CONFIG.studio;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = id => `<svg aria-hidden="true"><use href="public/icons/sprite.svg#${id}"/></svg>`;

const STEPS = ['Service', 'Date', 'Time', 'Details', 'Review', 'Confirmed'];
const DRAFT_KEY = 'pt_booking_draft';
const MAX_FILE = 5 * 1024 * 1024;

const state = {
  step: 1, maxStep: 1,
  catalog: null, settings: null, byId: {},
  selected: new Map(),          // serviceId → qty
  date: null, time: null,
  view: null,                   // { y, m } calendar month
  busy: new Map(),              // 'YYYY-MM' → ranges
  visit: 'studio',              // 'studio' | 'home' (home = travel fee quoted by the studio)
  details: { name: '', phone: '', email: '', notes: '', address: '', landmark: '' },
  file: null, filePreview: null,
  error: null, submitting: false, result: null,
};

/* ================================================================
 * Derived values
 * ================================================================ */
const items = () => [...state.selected].map(([id, qty]) => ({ service: state.byId[id], qty })).filter(i => i.service);
const duration = () => totalDuration(items(), state.settings);
const est = () => estimate(items());
const configured = () => isBookingConfigured(state.settings);
const depositPct = () => Number(state.settings?.depositPercent) || 0;
const deposit = () => depositFor(est(), depositPct());
const homeOffered = () => state.settings?.homeServiceEnabled !== false;
const isHome = () => state.visit === 'home' && homeOffered();
const VISIT_LABEL = { studio: 'At the studio', home: 'Home service' };
const TRAVEL_NOTE = 'Travel fee depends on your location. We confirm it on WhatsApp.';

function lineEstimate(i) {
  if (i.service.unit === 'each') return `${formatEstimate(estimate([i]))}`;
  return formatPrice(i.service);
}
function lineName(i) {
  return i.service.unit === 'each' ? `${i.service.name} × ${i.qty}` : i.service.name;
}

/* ================================================================
 * Draft persistence (survives a refresh, cleared after booking)
 * ================================================================ */
function saveDraft() {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
      selected: [...state.selected], date: state.date, time: state.time, details: state.details, maxStep: state.maxStep, visit: state.visit,
    }));
  } catch { /* storage unavailable */ }
}
function loadDraft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    if (!d) return;
    d.selected?.forEach(([id, q]) => state.byId[id] && state.selected.set(id, q));
    state.details = { ...state.details, ...d.details };
    if (d.visit === 'home' || d.visit === 'studio') state.visit = d.visit;
    state.date = d.date || null;
    state.time = d.time || null;
  } catch { /* ignore */ }
}
const clearDraft = () => { try { sessionStorage.removeItem(DRAFT_KEY); } catch {} };

/* ================================================================
 * Busy ranges (per month, cached; refreshed when choosing a time)
 * ================================================================ */
async function busyForMonth(y, m, { fresh = false } = {}) {
  const key = `${y}-${m}`;
  if (!fresh && state.busy.has(key)) return state.busy.get(key);
  const first = isoDate(new Date(Date.UTC(y, m, 1)));
  const last = isoDate(new Date(Date.UTC(y, m + 1, 0)));
  const ranges = await api.getBusyRanges(first, last);
  state.busy.set(key, ranges);
  return ranges;
}
const busyFor = iso => { const d = parseDate(iso); return state.busy.get(`${d.getUTCFullYear()}-${d.getUTCMonth()}`) || []; };

function dayAvailability(iso) {
  const st = dateStatus(iso, state.settings);
  if (st !== 'open') return st;
  const slots = generateSlots(iso, duration(), state.settings, busyFor(iso));
  return slots.some(s => s.available) ? 'open' : 'full';
}

/* ================================================================
 * Rendering — shell
 * ================================================================ */
const panel = $('#panel');

function renderStepper() {
  const el = $('#stepper');
  el.hidden = state.step === 6;
  if (state.step === 6) return;
  el.innerHTML = `
    <div class="progress-text"><span>Step ${state.step} of 5</span><span>${STEPS[state.step - 1]}</span></div>
    <div class="progress-track" role="progressbar" aria-valuemin="1" aria-valuemax="5" aria-valuenow="${state.step}" aria-label="Step ${state.step} of 5: ${STEPS[state.step - 1]}">
      <span style="width:${(state.step / 5) * 100}%"></span>
    </div>`;
}

function renderSummary() {
  const list = items();
  $('#sumList').innerHTML = list.length
    ? list.map(i => `<div class="row"><span>${esc(lineName(i))}</span><span>${esc(lineEstimate(i))}</span></div>`).join('')
    : `<div class="empty">Nothing selected yet</div>`;

  const sd = $('#sumDate'), stime = $('#sumTime');
  sd.textContent = state.date ? formatLongDate(state.date) : 'No date yet';
  sd.classList.toggle('unset', !state.date);
  stime.textContent = state.time ? formatTime(state.time) : 'No time yet';
  stime.classList.toggle('unset', !state.time);

  const e = est();
  const total = list.length ? formatEstimate(e) : `${CONFIG.currency}0`;
  $('#sumTotal').textContent = total;
  $('#mbAmt').textContent = list.length && isHome() ? `${total} + travel` : total;
  $('#sumNote').textContent = !list.length ? ''
    : isHome() ? `+ travel fee for home service. ${e.variable ? 'Final price' : 'Fee'} confirmed by the studio.`
    : e.variable ? 'Final price confirmed by the studio.' : '';
  const sv = $('#sumVisit');
  if (sv) sv.textContent = isHome() ? 'Home service' : 'At the studio';
  const dep = $('#sumDeposit');
  if (dep) {
    dep.hidden = !list.length || deposit() <= 0;
    dep.innerHTML = `<span>Deposit to secure your date</span><strong>${formatMoney(deposit())}</strong>`;
  }
}

function renderMobileBar() {
  const bar = $('#mobileBar'), btn = $('#mbNext');
  bar.style.display = state.step === 6 ? 'none' : '';
  btn.textContent = state.step === 5 ? 'Send on WhatsApp' : 'Next';
  const ok = canAdvance();
  btn.toggleAttribute('disabled', !ok || state.submitting);
}

function render({ focus = false } = {}) {
  renderStepper();
  renderSummary();
  const views = { 1: viewServices, 2: viewDate, 3: viewTime, 4: viewDetails, 5: viewReview, 6: viewConfirmation };
  // keep each swipe row where the customer left it
  const swipePos = Object.fromEntries($$('[data-key] .slider-track', panel).map(t => [t.parentElement.dataset.key, t.scrollLeft]));
  panel.innerHTML = views[state.step]();
  initSliders(panel);
  $$('[data-key] .slider-track', panel).forEach(t => { const x = swipePos[t.parentElement.dataset.key]; if (x) t.scrollLeft = x; });
  panel.classList.remove('entering'); void panel.offsetWidth; panel.classList.add('step-panel', 'entering');
  wireLinks(panel);
  renderMobileBar();
  if (focus) {
    const h = $('h2', panel);
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    const top = $('#main').getBoundingClientRect().top + scrollY - 90;
    if (scrollY > top) scrollTo({ top, behavior: 'smooth' });
  }
}

const head = (n, title, sub) => `
  <div class="panel-head">
    <h2>${title}</h2>
    ${sub ? `<p>${sub}</p>` : ''}
  </div>`;

const actions = (nextLabel = 'Next', { back = true, disabled = false } = {}) => `
  <div class="panel-actions">
    <button type="button" class="btn-back" data-action="back" ${back ? '' : 'hidden'}>${icon('arrow-left')} Back</button>
    <button type="button" class="btn btn-primary btn-next" data-action="next" ${disabled ? 'disabled' : ''}>${nextLabel} ${icon('arrow')}</button>
  </div>`;

const errorBox = () => state.error ? `<div class="alert error" role="alert">${icon('info')}<span>${esc(state.error)}</span></div>` : '';

/* ================================================================
 * STEP 1 — Services (each category is a swipe row on phones)
 * ================================================================ */
const swipeRow = (key, label, cards) => `
  <div class="slider slider--until-md svc-slider" data-slider data-key="${key}" data-label="${esc(label)}">
    <div class="slider-track svc-list">${cards}</div>
  </div>`;
function viewServices() {
  const { categories, services } = state.catalog;
  const groupSelected = g => [...state.selected.keys()].some(id => state.byId[id]?.group === g);

  const option = s => {
    const checked = state.selected.has(s.id);
    const disabled = s.requiresGroup && !groupSelected(s.requiresGroup);
    const dur = state.settings.serviceDurations?.[s.id];
    return `
      <label class="option ${s.group ? 'radio' : ''} ${disabled ? 'is-disabled' : ''}">
        <input type="checkbox" name="svc" value="${s.id}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} data-group="${s.group || ''}">
        <span class="o-name">${esc(s.name)}</span>
        <span class="check">${icon('check')}</span>
        ${disabled ? `<span class="o-desc">Pick a tip size first</span>` : ''}
        <span class="o-price">${esc(formatPrice(s))}${s.priceType !== 'fixed' ? '<span class="star" aria-hidden="true">✱</span>' : ''}${dur ? ` <span class="o-meta">· ${formatDuration(dur)}</span>` : ''}</span>
        ${s.unit === 'each' ? `
          <span class="qty">Nails
            <span class="stepper-ctl">
              <button type="button" data-qty="-1" data-id="${s.id}" aria-label="Fewer nails">−</button>
              <output aria-live="polite">${state.selected.get(s.id) || 1}</output>
              <button type="button" data-qty="1" data-id="${s.id}" aria-label="More nails">+</button>
            </span>
          </span>` : ''}
      </label>`;
  };

  const sections = categories.map(c => {
    const list = services.filter(s => s.category === c.id);
    if (!list.length) return '';
    const grouped = list.filter(s => s.group);
    const plain = list.filter(s => !s.group && !s.requiresGroup);
    const dependent = list.filter(s => s.requiresGroup);
    return `
      <div class="svc-group" id="grp-${c.id}">
        <h3>${esc(c.name)} ${c.isAddon ? '<small>Optional</small>' : ''}</h3>
        ${plain.length ? swipeRow(c.id, c.name, plain.map(option).join('')) : ''}
        ${grouped.length ? `
          <p class="svc-subhead">${esc(grouped[0].groupName)} · pick one size</p>
          ${swipeRow(c.id + '-sizes', grouped[0].groupName, grouped.map(option).join('') + dependent.map(option).join(''))}` : ''}
      </div>`;
  }).join('');

  const visitChoice = homeOffered() ? `
    <div class="visit-choice" role="radiogroup" aria-label="Where would you like your appointment?">
      ${['studio', 'home'].map(v => `
        <button type="button" class="visit-opt ${state.visit === v ? 'on' : ''}" role="radio" aria-checked="${state.visit === v}" data-visit="${v}">
          ${icon(v === 'home' ? 'pin' : 'sparkle')}
          <span><strong>${VISIT_LABEL[v]}</strong><small>${v === 'home' ? '+ travel fee' : 'Visit us'}</small></span>
        </button>`).join('')}
    </div>
    ${isHome() ? `<p class="visit-note">${TRAVEL_NOTE}</p>` : ''}` : '';
  return `
    ${head(1, 'What would you like?')}
    ${errorBox()}
    ${visitChoice}
    <p class="menu-key"><span class="star" aria-hidden="true">✱</span> Price range: depends on length &amp; design. We confirm your price.</p>
    ${sections}
    ${actions('Next', { back: false, disabled: !state.selected.size })}`;
}

function toggleService(id, on) {
  const s = state.byId[id];
  if (!s) return;
  const prevDur = duration();
  if (on) {
    if (s.group) for (const k of [...state.selected.keys()]) if (state.byId[k]?.group === s.group) state.selected.delete(k);
    state.selected.set(id, state.selected.get(id) || 1);
  } else {
    state.selected.delete(id);
    // remove add-ons that depended on this group
    if (s.group && ![...state.selected.keys()].some(k => state.byId[k]?.group === s.group)) {
      for (const k of [...state.selected.keys()]) if (state.byId[k]?.requiresGroup === s.group) state.selected.delete(k);
    }
  }
  if (duration() !== prevDur && state.time) { state.time = null; state.maxStep = Math.min(state.maxStep, 3); }
  if (!state.selected.size) state.maxStep = 1;
  state.error = null;
  saveDraft();
}

/* ================================================================
 * STEP 2 — Date
 * ================================================================ */
function viewDate() {
  if (!configured()) return viewNotConfigured(2);
  const { y, m } = state.view;
  const now = studioNow();
  const thisMonth = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const horizon = new Date(now.getTime() + state.settings.maxAdvanceDays * 864e5);
  const lastMonth = horizon.getUTCFullYear() * 12 + horizon.getUTCMonth();
  const cur = y * 12 + m;
  const today = isoDate(now);
  const label = { past: 'Past date', beyond: 'Not yet open for booking', blocked: 'Unavailable', closed: 'Studio closed', full: 'Fully booked', open: 'Available' };

  const loaded = state.busy.has(`${y}-${m}`);
  const cells = monthGrid(y, m).flat().map(iso => {
    if (!iso) return `<span aria-hidden="true"></span>`;
    const st = loaded ? dayAvailability(iso) : dateStatus(iso, state.settings) === 'open' ? 'loading' : dateStatus(iso, state.settings);
    const n = parseDate(iso).getUTCDate();
    const sel = iso === state.date;
    const ok = st === 'open';
    return `<button type="button" class="cal-day ${st} ${iso === today ? 'today' : ''} ${sel ? 'selected' : ''}"
      data-date="${iso}" ${ok ? '' : 'disabled'} aria-pressed="${sel}"
      aria-label="${formatLongDate(iso)} — ${label[st] || 'Checking availability'}">${n}</button>`;
  }).join('');

  return `
    ${head(2, 'Pick a day')}
    ${errorBox()}
    <div class="calendar">
      <div class="cal-head">
        <h3>${MONTHS[m]} <span class="muted" style="font-weight:300">${y}</span></h3>
        <div class="cal-nav">
          <button type="button" data-month="-1" aria-label="Previous month" ${cur <= thisMonth ? 'disabled' : ''}>${icon('chev-left')}</button>
          <button type="button" data-month="1" aria-label="Next month" ${cur >= lastMonth ? 'disabled' : ''}>${icon('chev-right')}</button>
        </div>
      </div>
      <div class="cal-grid" role="group" aria-label="${MONTHS[m]} ${y}">
        ${WEEKDAYS_SHORT.map(d => `<span class="cal-dow" aria-hidden="true">${d}</span>`).join('')}
        ${cells}
      </div>
    </div>
    ${actions('Next', { disabled: !state.date })}`;
}

async function loadMonth(fresh = false) {
  const { y, m } = state.view;
  try {
    await busyForMonth(y, m, { fresh });
    state.error = null;
  } catch (e) {
    console.error(e);
    state.error = 'We couldn’t load availability just now. Please check your connection and try again.';
  }
  if (state.step === 2) render();
}

/* ================================================================
 * STEP 3 — Time
 * ================================================================ */
function viewTime() {
  if (!configured()) return viewNotConfigured(3);
  const slots = generateSlots(state.date, duration(), state.settings, busyFor(state.date)).filter(s => s.available);
  if (state.time && !slots.some(s => s.time === state.time)) state.time = null;

  const groups = {};
  slots.forEach(s => (groups[partOfDay(s.time)] ||= []).push(s));

  const body = slots.length
    ? Object.entries(groups).map(([part, list]) => `
        <div class="time-group">
          <h4>${part}</h4>
          <div class="time-grid">
            ${list.map(s => `<button type="button" class="slot" data-time="${s.time}" aria-pressed="${s.time === state.time}">${formatTime(s.time)}</button>`).join('')}
          </div>
        </div>`).join('')
    : `<div class="empty-state">
        <span class="icon">${icon('calendar')}</span>
        <h3>This day is full</h3>
        <button type="button" class="btn btn-ghost btn-sm" data-goto="2">Pick another day</button>
      </div>`;

  return `
    ${head(3, 'Pick a time', formatLongDate(state.date))}
    ${errorBox()}
    ${body}
    ${actions('Next', { disabled: !state.time })}`;
}

function viewNotConfigured(n) {
  return `
    ${head(n, n === 2 ? 'Pick a day' : 'Pick a time')}
    <div class="empty-state">
      <span class="icon">${icon('calendar')}</span>
      <h3>Online booking opens soon</h3>
      <p>Message us on WhatsApp and we’ll find you a time.</p>
      <a class="btn btn-primary" data-wa-booking href="#" target="_blank" rel="noopener">${icon('whatsapp')} Book via WhatsApp</a>
    </div>
    ${actions('Continue', { disabled: true })}`;
}

/* ================================================================
 * STEP 4 — Details
 * ================================================================ */
function viewDetails() {
  const d = state.details;
  return `
    ${head(4, 'Your details')}
    ${errorBox()}
    <form id="detailsForm" class="form-grid" novalidate>
      <div class="field full" data-f="name">
        <label for="fName">Name</label>
        <input class="input" id="fName" name="name" autocomplete="name" value="${esc(d.name)}" required maxlength="120">
        <span class="err">Please enter your name.</span>
      </div>
      <div class="field full" data-f="phone">
        <label for="fPhone">WhatsApp number</label>
        <input class="input" id="fPhone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="054 000 0000" value="${esc(d.phone)}" required maxlength="20">
        <span class="err">Please enter a valid phone number.</span>
      </div>
      ${isHome() ? `
      <div class="field full" data-f="address">
        <label for="fAddress">Home address <span class="opt">(area &amp; street)</span></label>
        <input class="input" id="fAddress" name="address" autocomplete="street-address" placeholder="e.g. East Legon, 12 Lagos Ave" value="${esc(d.address)}" required maxlength="300">
        <span class="err">Please enter your area and address.</span>
      </div>
      <div class="field full" data-f="landmark">
        <label for="fLandmark">Landmark <span class="opt">(optional)</span></label>
        <input class="input" id="fLandmark" name="landmark" placeholder="Near…" value="${esc(d.landmark)}" maxlength="200">
      </div>
      <p class="visit-note full">${TRAVEL_NOTE}</p>` : ''}
      <details class="extras full" ${state.extrasOpen || d.email || d.notes || state.file ? 'open' : ''}>
        <summary>Add a note or photo <span class="opt">(optional)</span></summary>
        <div class="extras-body">
          <div class="field" data-f="notes">
            <label for="fNotes">Note</label>
            <textarea class="input" id="fNotes" name="notes" maxlength="2000" placeholder="Shape, length, colours…">${esc(d.notes)}</textarea>
            <span class="err">Please keep your note under 2,000 characters.</span>
          </div>
          <div class="field" data-f="file">
            <label class="dropzone" id="dropzone">
              <input type="file" id="fFile" accept="image/jpeg,image/png,image/webp,image/heic,image/heif">
              <span class="dz-icon">${state.filePreview ? `<img src="${state.filePreview}" alt="">` : icon('upload')}</span>
              <span class="dz-text">
                ${state.file
                  ? `<strong>${esc(state.file.name)}</strong>`
                  : `<strong>Add an inspiration photo</strong><span class="muted">Up to 5 MB</span>`}
              </span>
              ${state.file ? `<button type="button" class="dz-remove" data-action="remove-file">Remove</button>` : ''}
            </label>
            <span class="err">Please choose an image under 5 MB.</span>
          </div>
          <div class="field" data-f="email">
            <label for="fEmail">Email</label>
            <input class="input" id="fEmail" name="email" type="email" autocomplete="email" value="${esc(d.email)}" maxlength="160">
            <span class="err">Please enter a valid email, or leave it blank.</span>
          </div>
        </div>
      </details>
      <div class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>
    </form>
    ${actions('Next')}`;
}

const phoneDigits = p => String(p).replace(/\D/g, '');
function normalisePhone(p) {
  const raw = String(p).trim();
  const digits = phoneDigits(raw);
  if (raw.startsWith('+')) return '+' + digits;
  if (digits.startsWith('233')) return '+' + digits;
  if (digits.startsWith('0') && digits.length === 10) return '+233' + digits.slice(1);
  return digits.length === 9 ? '+233' + digits : raw;
}

function readDetails() {
  const f = $('#detailsForm');
  if (!f) return true;
  const v = Object.fromEntries(new FormData(f));
  state.extrasOpen = !!$('.extras', f)?.open;
  state.details = {
    ...state.details,
    name: (v.name || '').trim(), phone: (v.phone || '').trim(), email: (v.email || '').trim(), notes: (v.notes || '').trim(),
    ...(isHome() ? { address: (v.address || '').trim(), landmark: (v.landmark || '').trim() } : {}),
  };
  saveDraft();
  return v.website ? 'bot' : true;
}

function validateDetails(show = true) {
  const d = state.details;
  const bad = {
    name: d.name.length < 2,
    phone: phoneDigits(d.phone).length < 9 || phoneDigits(d.phone).length > 15,
    email: !!d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email),
    notes: d.notes.length > 2000,
    address: isHome() && (d.address.length < 5 || d.address.length > 300),
  };
  if (show) {
    if (bad.email || bad.notes) { const x = $('.extras', panel); if (x) x.open = true; }
    Object.entries(bad).forEach(([k, isBad]) => $(`[data-f="${k}"]`)?.classList.toggle('invalid', isBad));
    const first = Object.keys(bad).find(k => bad[k]);
    if (first) $(`[data-f="${first}"] .input`)?.focus();
  }
  return !Object.values(bad).some(Boolean);
}

function setFile(file) {
  const field = $('[data-f="file"]');
  if (!file) { state.file = null; state.filePreview = null; render(); return; }
  if (!file.type.startsWith('image/') || file.size > MAX_FILE) { field?.classList.add('invalid'); return; }
  state.file = file;
  const r = new FileReader();
  r.onload = () => { state.filePreview = r.result; readDetails(); render(); };
  r.readAsDataURL(file);
}

/* ================================================================
 * STEP 5 — Review
 * ================================================================ */
function viewReview() {
  const list = items();
  const e = est();
  const d = state.details;
  return `
    ${head(5, 'All good?')}
    ${errorBox()}
    <div class="alert info">${icon('whatsapp')}<span>Your booking is sent to the studio on <strong>WhatsApp</strong>. When it opens, just press <strong>Send</strong>.</span></div>
    <div class="review-card">
      <div class="review-row">
        <div>${list.map(i => `<div>${esc(lineName(i))}</div>`).join('')}</div>
        <button type="button" class="edit" data-goto="1">Change</button>
      </div>
      <div class="review-row">
        <div>${isHome() ? `<div>Home service</div><div class="small muted">${esc(d.address)}${d.landmark ? ` · ${esc(d.landmark)}` : ''}</div>` : 'At the studio'}</div>
        <button type="button" class="edit" data-goto="${isHome() ? 4 : 1}">Change</button>
      </div>
      <div class="review-row">
        <div>${formatLongDate(state.date)} · ${formatTime(state.time)}</div>
        <button type="button" class="edit" data-goto="2">Change</button>
      </div>
      <div class="review-row">
        <div>${esc(d.name)} · ${esc(normalisePhone(d.phone))}</div>
        <button type="button" class="edit" data-goto="4">Change</button>
      </div>
      <div class="review-total">
        <div><div class="muted small">Estimate</div>${isHome() ? `<div class="small muted">Plus travel fee, confirmed by the studio</div>` : e.variable ? `<div class="small muted">Final price confirmed by the studio</div>` : ''}</div>
        <div class="amt">${formatEstimate(e)}${isHome() ? '<small class="plus-travel"> + travel</small>' : ''}</div>
      </div>
      ${deposit() > 0 ? `
      <div class="deposit-box">
        <div>
          <strong>Deposit to secure your date</strong>
          <span>${depositPct()}%${e.min !== e.max || e.open ? ' of the lowest price' : ''} · paid by MoMo after you book</span>
        </div>
        <div class="amt">${formatMoney(deposit())}</div>
      </div>` : ''}
    </div>
    ${deposit() > 0 ? `<p class="small muted deposit-hint">Your time is held for ${Number(state.settings.depositHoldHours) || 12} hours. It’s confirmed once the studio receives your deposit.</p>` : ''}
    <div class="panel-actions">
      <button type="button" class="btn-back" data-action="back">${icon('arrow-left')} Back</button>
      <button type="button" class="btn btn-primary btn-next" data-action="submit" ${state.submitting ? 'disabled' : ''}>
        ${state.submitting ? '<span class="spinner"></span> Booking…' : `${icon('whatsapp')} Send booking on WhatsApp`}
      </button>
    </div>`;
}

async function submit() {
  if (state.submitting) return;
  if (!validateDetails(false)) { goTo(4); return; }
  // Open the WhatsApp tab now, inside the tap, so Safari doesn't block it as a pop-up.
  let waWin = null;
  try { waWin = window.open('', '_blank'); } catch { waWin = null; }
  state.submitting = true; state.error = null; render();
  try {
    const result = await api.createBooking({
      items: items(), date: state.date, time: state.time,
      name: state.details.name, phone: normalisePhone(state.details.phone),
      email: state.details.email, notes: state.details.notes, referenceImage: state.file,
      visitType: isHome() ? 'home' : 'studio', address: state.details.address, landmark: state.details.landmark,
    });
    if (!result?.reference) throw new BookingError(null);
    state.result = { ...result, itemsSnapshot: items(), date: state.date, time: state.time, name: state.details.name, estimate: est(),
      visit: isHome() ? 'home' : 'studio', address: state.details.address, landmark: state.details.landmark,
      phone: normalisePhone(state.details.phone), email: state.details.email, notes: state.details.notes, hasPhoto: !!state.file };
    state.submitting = false;
    clearDraft();
    state.step = 6; state.maxStep = 6;
    render({ focus: true });
    // Send the booking to the studio's WhatsApp
    const url = waConfirmUrl(state.result);
    if (waWin && !waWin.closed) waWin.location.href = url;
    else location.href = url;
  } catch (err) {
    console.error(err);
    if (waWin && !waWin.closed) waWin.close();
    state.submitting = false;
    state.error = err.message || 'Something went wrong. Please try again.';
    const code = err.code;
    if (['SLOT_TAKEN', 'INVALID_TIME', 'TOO_SOON'].includes(code)) {
      state.time = null; state.busy.clear();
      const d = parseDate(state.date);
      await busyForMonth(d.getUTCFullYear(), d.getUTCMonth(), { fresh: true }).catch(() => {});
      state.step = 3; state.maxStep = 3;
    } else if (['DAY_CLOSED', 'DATE_BLOCKED', 'TOO_FAR_AHEAD'].includes(code)) {
      state.date = null; state.time = null; state.busy.clear(); state.step = 2; state.maxStep = 2; loadMonth(true);
    } else if (['INVALID_NAME', 'INVALID_PHONE', 'INVALID_EMAIL', 'NOTES_TOO_LONG', 'INVALID_ADDRESS'].includes(code)) {
      state.step = 4;
    } else if (code === 'HOME_SERVICE_OFF' || code === 'INVALID_VISIT_TYPE') {
      state.visit = 'studio'; state.step = 1;
    } else if (['UNKNOWN_SERVICE', 'NO_SERVICES', 'ONE_SIZE_PER_GROUP', 'ADDON_REQUIRES_SERVICE', 'DUPLICATE_SERVICE'].includes(code)) {
      state.step = 1;
    }
    render({ focus: true });
  }
}

/* ================================================================
 * STEP 6 — Confirmation (only reached after a saved booking)
 * ================================================================ */
function holdDeadline(r) {
  if (!r.hold_expires_at) return null;
  const d = new Date(r.hold_expires_at);
  const iso = d.toISOString();
  return `${formatTime(iso.slice(11, 16))} on ${formatLongDate(iso.slice(0, 10))}`; // Accra = UTC
}

function viewConfirmation() {
  const r = state.result;
  const dep = Number(r.deposit_amount) || 0;
  const awaitingDeposit = r.status === 'pending' && dep > 0;
  const pending = r.status === 'pending';
  const m = S.momo || {};
  const hasMomo = !!(m.number && m.name);
  const deadline = holdDeadline(r);

  const depositSteps = awaitingDeposit ? `
      <div class="pay-card">
        <div class="pay-amount"><small>Deposit to pay</small><strong>${formatMoney(dep)}</strong></div>
        ${hasMomo ? `
        <ol class="pay-steps">
          <li>Send <strong>${formatMoney(dep)}</strong> by MoMo to <strong>${esc(m.number)}</strong>${m.network ? ` (${esc(m.network)})` : ''}, name <strong>${esc(m.name)}</strong>.</li>
          <li>Use <strong>${esc(r.reference)}</strong> as the reference.</li>
          <li>Send us your payment screenshot on WhatsApp.</li>
        </ol>` : `
        <p class="pay-note">We’ll send you our MoMo details on WhatsApp. Tap below to get them.</p>`}
        ${deadline ? `<p class="pay-deadline">Please pay by <strong>${deadline}</strong>, or the time is released.</p>` : ''}
      </div>` : '';

  return `
    <div class="confirm">
      <span class="confirm-mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
      <h2>${awaitingDeposit ? 'Your date is <em>on hold</em>' : pending ? 'Request <em>received</em>' : 'You’re <em>booked</em>'}, ${esc(r.name.split(' ')[0])}.</h2>
      <p class="confirm-when">${formatLongDate(r.date)} · ${formatTime(r.time)}</p>
      ${r.visit === 'home' ? `<p class="confirm-where">Home service · ${esc(r.address)}<br><span class="muted small">We’ll confirm your travel fee on WhatsApp.</span></p>` : ''}
      <p class="muted">Your booking has opened in WhatsApp. Press <strong>Send</strong> so the studio receives it. Didn’t open? Tap the button below.</p>
      ${awaitingDeposit ? `<p class="muted">Then pay your deposit to confirm it.</p>` : ''}
      ${depositSteps}
      <div class="ref-chip"><small>Reference</small><strong>${esc(r.reference)}</strong></div>
      <div class="confirm-actions">
        <a class="btn btn-primary" id="waConfirm" href="${waConfirmUrl(r)}" target="_blank" rel="noopener">${icon('whatsapp')} Send booking on WhatsApp</a>
        <button type="button" class="btn btn-ghost" data-action="ics">${icon('calendar')} Add to calendar</button>
      </div>
      <a class="small muted" href="${googleCalUrl(r)}" target="_blank" rel="noopener" style="text-decoration:underline;text-underline-offset:3px">Use Google Calendar</a>
      <a class="link-arrow" href="index.html" style="margin-top:.5rem">Home ${icon('arrow')}</a>
    </div>`;
}

function eventTimes(r) {
  const start = new Date(r.starts_at || atTime(r.date, r.time));
  const end = new Date(r.ends_at || start.getTime() + (r.duration_minutes || 60) * 6e4);
  const fmt = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return { start: fmt(start), end: fmt(end) };
}
const eventText = r => `Booking ${r.reference} — ${r.itemsSnapshot.map(lineName).join(', ')}. Questions: ${S.phoneDisplay} (WhatsApp).`;
const eventLocation = r => r?.visit === 'home' ? r.address : S.location?.address ? `${S.name}, ${S.location.address}` : S.name;

function googleCalUrl(r) {
  const t = eventTimes(r);
  const p = new URLSearchParams({ action: 'TEMPLATE', text: `${S.name} appointment`, dates: `${t.start}/${t.end}`, details: eventText(r), location: eventLocation(r) });
  return `https://calendar.google.com/calendar/render?${p}`;
}
function downloadIcs(r) {
  const t = eventTimes(r);
  const escIcs = s => String(s).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Phillis Touch//Booking//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:${r.reference}@phillistouch`, `DTSTAMP:${eventTimes({ starts_at: new Date().toISOString(), ends_at: new Date().toISOString() }).start}`,
    `DTSTART:${t.start}`, `DTEND:${t.end}`, `SUMMARY:${escIcs(S.name + ' appointment')}`,
    `DESCRIPTION:${escIcs(eventText(r))}`, `LOCATION:${escIcs(eventLocation(r))}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Phillis Touch appointment', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = `phillis-touch-${r.reference}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function waConfirmUrl(r) {
  const dep = Number(r.deposit_amount) || 0;
  const awaiting = r.status === 'pending' && dep > 0;
  const hasMomo = !!(S.momo?.number && S.momo?.name);
  const msg = [
    `Hello Phillis Touch! I'd like to book an appointment.`,
    ``,
    `*Reference:* ${r.reference}`,
    `*Name:* ${r.name}`,
    r.phone ? `*Phone:* ${r.phone}` : null,
    r.email ? `*Email:* ${r.email}` : null,
    `*Services:* ${r.itemsSnapshot.map(lineName).join(', ')}`,
    `*Date:* ${formatLongDate(r.date)} at ${formatTime(r.time)}`,
    r.visit === 'home' ? `*Home service:* ${r.address}${r.landmark ? ` (near ${r.landmark})` : ''}` : '*Where:* At the studio',
    `*Estimate:* ${formatEstimate(r.estimate)}${r.visit === 'home' ? ' + travel fee (please confirm)' : ''}`,
    awaiting ? `*Deposit:* ${formatMoney(dep)}${hasMomo ? ' (I will send the MoMo screenshot)' : ' (please send your MoMo details)'}` : null,
    r.notes ? `*Notes:* ${r.notes}` : null,
    r.hasPhoto ? `I have a reference photo, I'll send it here.` : null,
  ].filter(x => x !== null).join('\n');
  return `https://wa.me/${S.whatsapp}?text=${encodeURIComponent(msg)}`;
}

/* ================================================================
 * Navigation
 * ================================================================ */
function canAdvance() {
  switch (state.step) {
    case 1: return state.selected.size > 0;
    case 2: return configured() && !!state.date;
    case 3: return configured() && !!state.time;
    case 4: return true;
    case 5: return !state.submitting;
    default: return false;
  }
}

function goTo(n) {
  if (n < 1 || n > 5) return;
  state.error = null;
  state.step = n;
  state.maxStep = Math.max(state.maxStep, n);
  if (n === 2) {
    if (state.date) { const d = parseDate(state.date); state.view = { y: d.getUTCFullYear(), m: d.getUTCMonth() }; }
    render({ focus: true });
    if (configured()) loadMonth();
    saveDraft();
    return;
  }
  if (n === 3) {
    // Always refresh availability for the chosen date before showing times.
    const d = parseDate(state.date);
    panel.innerHTML = `${head(3, 'Pick a time')}<div class="time-grid">${'<div class="skeleton" style="height:50px"></div>'.repeat(9)}</div>`;
    renderStepper(); renderMobileBar();
    busyForMonth(d.getUTCFullYear(), d.getUTCMonth(), { fresh: true })
      .catch(() => { state.error = 'We couldn’t refresh availability. Times shown may be out of date.'; })
      .finally(() => { if (state.step === 3) render({ focus: true }); });
    saveDraft();
    return;
  }
  render({ focus: true });
  saveDraft();
}

function next() {
  if (state.step === 4) {
    const r = readDetails();
    if (r === 'bot') { state.error = 'Something went wrong. Please message the studio on WhatsApp.'; render(); return; }
    if (!validateDetails()) return;
  }
  if (state.step === 5) { submit(); return; }
  if (!canAdvance()) {
    if (state.step === 1) { state.error = 'Please select at least one service to continue.'; render(); }
    return;
  }
  goTo(state.step + 1);
}

function back() {
  if (state.step === 4) readDetails();
  if (state.step > 1) goTo(state.step - 1);
}

/* ================================================================
 * Events
 * ================================================================ */
panel.addEventListener('change', e => {
  const t = e.target;
  if (t.name === 'svc') {
    toggleService(t.value, t.checked);
    const y = scrollY;
    render();
    scrollTo({ top: y });
  }
  if (t.id === 'fFile') setFile(t.files?.[0] || null);
});

panel.addEventListener('click', e => {
  const t = e.target.closest('button, a');
  if (!t) return;
  if (t.dataset.qty) {
    e.preventDefault();
    const id = t.dataset.id;
    const q = Math.max(1, Math.min(20, (state.selected.get(id) || 1) + Number(t.dataset.qty)));
    state.selected.set(id, q);
    saveDraft();
    t.parentElement.querySelector('output').textContent = q;
    renderSummary();
    return;
  }
  if (t.dataset.date) {
    if (state.date !== t.dataset.date) state.time = null;
    state.date = t.dataset.date;
    state.maxStep = Math.max(state.maxStep, 2);
    saveDraft();
    $$('.cal-day', panel).forEach(b => { const on = b.dataset.date === state.date; b.classList.toggle('selected', on); b.setAttribute('aria-pressed', on); });
    $('.btn-next', panel)?.removeAttribute('disabled');
    renderSummary(); renderMobileBar();
    return;
  }
  if (t.dataset.month) {
    let { y, m } = state.view;
    m += Number(t.dataset.month);
    if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; }
    state.view = { y, m };
    render(); loadMonth();
    return;
  }
  if (t.dataset.time) {
    state.time = t.dataset.time;
    saveDraft();
    $$('.slot', panel).forEach(b => b.setAttribute('aria-pressed', b.dataset.time === state.time));
    $('.btn-next', panel)?.removeAttribute('disabled');
    renderSummary(); renderMobileBar();
    return;
  }
  if (t.dataset.visit) {
    state.visit = t.dataset.visit; saveDraft();
    const y = scrollY; render(); scrollTo({ top: y });
    return;
  }
  if (t.dataset.goto) { if (state.step === 4) readDetails(); goTo(Number(t.dataset.goto)); return; }
  switch (t.dataset.action) {
    case 'next': next(); break;
    case 'back': back(); break;
    case 'submit': submit(); break;
    case 'ics': downloadIcs(state.result); break;
    case 'remove-file': e.preventDefault(); readDetails(); setFile(null); break;
  }
});

panel.addEventListener('input', e => {
  const f = e.target.closest('.field');
  if (f?.classList.contains('invalid')) f.classList.remove('invalid');
});

// Drag & drop for the reference image
panel.addEventListener('dragover', e => { const dz = e.target.closest('#dropzone'); if (dz) { e.preventDefault(); dz.classList.add('drag'); } });
panel.addEventListener('dragleave', e => e.target.closest('#dropzone')?.classList.remove('drag'));
panel.addEventListener('drop', e => {
  const dz = e.target.closest('#dropzone');
  if (!dz) return;
  e.preventDefault(); dz.classList.remove('drag');
  readDetails(); setFile(e.dataTransfer.files?.[0] || null);
});

$('#stepper').addEventListener('click', e => {
  const b = e.target.closest('[data-goto]');
  if (b && !b.disabled) { if (state.step === 4) readDetails(); goTo(Number(b.dataset.goto)); }
});

// Mobile bar + summary sheet
$('#mbNext').addEventListener('click', next);
const summary = $('#summary'), backdrop = $('#sheetBackdrop');
const sheet = open => { summary.classList.toggle('sheet-open', open); backdrop.classList.toggle('show', open); };
$('#mbTotal').addEventListener('click', () => sheet(!summary.classList.contains('sheet-open')));
backdrop.addEventListener('click', () => sheet(false));
addEventListener('keydown', e => e.key === 'Escape' && sheet(false));

function wireLinks(root = document) {
  const wa = `https://wa.me/${S.whatsapp}?text=${encodeURIComponent('Hello Phillis Touch! I have a question about booking an appointment.')}`;
  $$('[data-wa]', root).forEach(a => (a.href = wa));
  $$('[data-wa-booking]', root).forEach(a => {
    const list = items().map(lineName).join(', ');
    a.href = `https://wa.me/${S.whatsapp}?text=${encodeURIComponent(`Hello Phillis Touch! I'd like to book an appointment${list ? ` for: ${list}` : ''}.`)}`;
  });
}

/* ================================================================
 * Boot
 * ================================================================ */
async function init() {
  wireLinks();
  if (isDemo) {
    $('#demoBanner').innerHTML = '';
  }
  try {
    const [catalog, settings] = await Promise.all([api.getCatalog(), api.getSettings()]);
    state.catalog = catalog;
    state.settings = settings;
    state.byId = Object.fromEntries(catalog.services.map(s => [s.id, s]));
  } catch (e) {
    console.error(e);
    panel.innerHTML = `<div class="empty-state"><span class="icon">${icon('info')}</span><h3>Booking is temporarily unavailable</h3>
      <p>We couldn’t load the booking system. Please refresh, or message the studio on WhatsApp to book.</p>
      <a class="btn btn-primary" data-wa href="#" target="_blank" rel="noopener">${icon('whatsapp')} WhatsApp the studio</a></div>`;
    wireLinks(panel);
    return;
  }

  loadDraft();
  const params = new URLSearchParams(location.search);
  const pre = params.getAll('service').concat(params.getAll('addon'));
  if (pre.length) {
    state.selected.clear(); state.date = null; state.time = null;
    pre.forEach(id => state.byId[id] && toggleService(id, true));
  }
  // Discard a stale draft date/time
  if (state.date && dateStatus(state.date, state.settings) !== 'open') { state.date = null; state.time = null; }

  const now = studioNow();
  state.view = { y: now.getUTCFullYear(), m: now.getUTCMonth() };
  state.maxStep = state.selected.size ? (state.date ? (state.time ? 4 : 3) : 2) : 1;
  render();
}

init();
