/**
 * PHILLIS TOUCH — STUDIO DASHBOARD
 * ------------------------------------------------------------
 * LIVE: Supabase Auth sign-in. Data access is enforced by Row Level
 *       Security — only users listed in admin_users can read or change
 *       bookings, customers, settings or services.
 * DEMO: manages the demo bookings stored in this browser only.
 */
import { CONFIG } from './config.js';
import { formatPrice, formatEstimate, formatMoney } from './services.js';
import {
  monthGrid, MONTHS, WEEKDAYS, WEEKDAYS_SHORT, isoDate, parseDate, formatLongDate, formatTime, formatDuration,
} from './availability.js';
import { api, isDemo } from './supabase.js';
import { initSliders } from './slider.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = id => `<svg aria-hidden="true"><use href="../public/icons/sprite.svg#${id}"/></svg>`;
const app = $('#app');

const STATUS_LABEL = { pending: 'Pending', confirmed: 'Confirmed', rejected: 'Rejected', cancelled: 'Cancelled', completed: 'Completed', no_show: 'No-show', expired: 'Expired (unpaid)' };
const ACTIVE = ['pending', 'confirmed'];
const VIEWS = [
  ['overview', 'Overview', 'home'],
  ['appointments', 'Appointments', 'list'],
  ['calendar', 'Calendar', 'calendar'],
  ['availability', 'Availability', 'settings'],
  ['services', 'Services & prices', 'tag'],
  ['history', 'History', 'history'],
];

const state = {
  view: 'overview', bookings: [], settings: null, catalog: null,
  filter: { q: '', status: 'all', range: 'upcoming' },
  cal: null, calSel: null, admin: null,
};

const today = () => isoDate(new Date());
const fmtWhen = b => `${formatLongDate(b.appointment_date)}`;
const fmtTime = b => formatTime(String(b.start_time).slice(0, 5));
const itemsText = b => (b.items || []).map(i => i.unit === 'each' ? `${i.name} × ${i.qty}` : i.name).join(', ');
const estText = b => formatEstimate({ min: Number(b.estimate_min), max: Number(b.estimate_max), open: b.estimate_open });
const badge = s => `<span class="badge ${esc(s)}">${STATUS_LABEL[s] || esc(s)}</span>`;
const awaitingDeposit = b => b.status === 'pending' && b.deposit_status === 'awaiting';
function hoursLeft(b) {
  if (!b.hold_expires_at) return null;
  const ms = new Date(b.hold_expires_at).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const mins = Math.ceil(ms / 6e4), h = Math.floor(mins / 60), m = mins % 60;
  return h ? `${h}h ${m}m left` : `${m}m left`;
}
function depositTag(b) {
  const amt = Number(b.deposit_amount) || 0;
  if (!amt) return '';
  if (awaitingDeposit(b)) return `<span class="dep-tag due">${formatMoney(amt)} · ${hoursLeft(b)}</span>`;
  if (b.deposit_status === 'paid') return `<span class="dep-tag paid">Deposit ${formatMoney(amt)} paid</span>`;
  return '';
}

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.classList.toggle('err', err); t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

/* ================================================================
 * Auth
 * ================================================================ */
function viewLogin(message = '') {
  app.innerHTML = `
    <div class="admin-login">
      <form class="login-card" id="loginForm">
        <img src="../public/brand/logo-full.png" alt="Phillis Touch Beauty Studio">
        <h1>Studio login</h1>
        ${message ? `<div class="alert error">${icon('info')}<span>${esc(message)}</span></div>` : ''}
        <div class="field"><label for="lEmail">Email</label><input class="input" id="lEmail" type="email" autocomplete="username" required></div>
        <div class="field"><label for="lPass">Password</label><input class="input" id="lPass" type="password" autocomplete="current-password" required></div>
        <button class="btn btn-primary btn-block" type="submit">Sign in</button>
        <a class="link-arrow" href="../index.html" style="justify-self:center">Back to website ${icon('arrow')}</a>
      </form>
    </div>`;
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button[type="submit"]', e.target);
    btn.disabled = true; btn.textContent = 'Signing in…';
    try {
      await api.signIn($('#lEmail').value.trim(), $('#lPass').value);
      await boot();
    } catch (err) {
      viewLogin('Those details didn’t match. Please try again.');
    }
  });
}

async function boot() {
  const admin = await api.currentAdmin().catch(() => null);
  if (!admin) return viewLogin();
  if (!admin.role) {
    app.innerHTML = `<div class="admin-login"><div class="login-card" style="text-align:center">
      <img src="../public/brand/logo-full.png" alt="Phillis Touch">
      <h1>No studio access</h1>
      <p class="muted">${esc(admin.email)} is signed in but isn’t listed as a studio admin. Ask the owner to add this account in Supabase (admin_users table).</p>
      <button class="btn btn-ghost" id="soBtn">Sign out</button></div></div>`;
    $('#soBtn').onclick = async () => { await api.signOut(); viewLogin(); };
    return;
  }
  state.admin = admin;
  const now = new Date();
  state.cal = { y: now.getUTCFullYear(), m: now.getUTCMonth() };
  await refresh();
  renderShell();
}

async function refresh() {
  const [bookings, settings, catalog] = await Promise.all([
    api.listBookings({}), api.getSettings(), api.getCatalog({ includeInactive: true }),
  ]);
  state.bookings = bookings; state.settings = settings; state.catalog = catalog;
}

/* ================================================================
 * Shell
 * ================================================================ */
function renderShell() {
  const pending = state.bookings.filter(b => b.status === 'pending' && b.appointment_date >= today()).length; // incl. awaiting deposit
  app.innerHTML = `
    <div class="admin-shell">
      <aside class="sidebar">
        <div class="brand"><img src="../public/brand/logo-full-ivory.png" alt="Phillis Touch Beauty Studio"><small>Studio dashboard</small></div>
        <nav class="side-nav" aria-label="Dashboard">
          ${VIEWS.map(([id, label, ic]) => `<button data-view="${id}" ${state.view === id ? 'aria-current="page"' : ''}>${icon(ic)} ${label}${id === 'overview' && pending ? `<span class="count">${pending}</span>` : ''}</button>`).join('')}
        </nav>
        <div class="foot">
          <a href="../index.html" class="hide-sm">${icon('arrow-left')} View website</a>
          <button id="signOut">${icon('logout')} ${isDemo ? 'Reset demo data' : 'Sign out'}</button>
        </div>
      </aside>
      <div>
        <nav class="mobile-tabs" aria-label="Dashboard">${VIEWS.map(([id, label]) => `<button data-view="${id}" ${state.view === id ? 'aria-current="page"' : ''}>${label}</button>`).join('')}</nav>
        <main class="admin-main" id="view"></main>
      </div>
    </div>
    <div class="drawer-scrim" id="scrim"></div>
    <aside class="drawer-panel" id="detail" aria-hidden="true"></aside>`;

  $$('[data-view]').forEach(b => b.addEventListener('click', () => { state.view = b.dataset.view; renderShell(); }));
  $('#signOut').addEventListener('click', async () => {
    if (isDemo) {
      if (!confirm('Clear all demo bookings, settings and price edits stored in this browser?')) return;
      api.resetDemo(); await refresh(); renderShell(); toast('Demo data reset'); return;
    }
    await api.signOut(); viewLogin();
  });
  $('#scrim').addEventListener('click', closeDetail);
  bindView($('#view'));
  renderView();
}

function renderView() {
  const v = $('#view');
  const views = { overview: viewOverview, appointments: viewAppointments, calendar: viewCalendar, availability: viewAvailability, services: viewServices, history: viewHistory };
  v.innerHTML = views[state.view]();
  initSliders(v);
}

const top = (title, sub, right = '') => `
  <div class="admin-top"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${right}</div>`;

/* ================================================================
 * Booking tables
 * ================================================================ */
function bookingRows(list, { actions = true, empty = 'No appointments' } = {}) {
  if (!list.length) return `<tr><td colspan="6" class="empty-row">${empty}</td></tr>`;
  return list.map(b => `
    <tr data-open="${b.id}">
      <td class="when"><strong>${fmtTime(b)}</strong><span>${fmtWhen(b)}</span></td>
      <td class="who"><strong>${esc(b.customer_name)}${b.visit_type === 'home' ? ' <span class="home-tag">Home</span>' : ''}</strong><span>${esc(b.customer_phone)}</span></td>
      <td class="hide-md">${esc(itemsText(b))}</td>
      <td class="hide-md">${esc(estText(b))}</td>
      <td>${awaitingDeposit(b) ? '<span class="badge pending">Awaiting deposit</span>' : badge(b.status)}${depositTag(b)}</td>
      <td>${actions ? quickActions(b) : `<span class="muted small">${esc(b.reference)}</span>`}</td>
    </tr>`).join('');
}

function quickActions(b) {
  if (awaitingDeposit(b)) return `<div class="row-actions"><button class="btn-xs ok" data-deposit="${b.id}">Deposit paid</button><button class="btn-xs no" data-status="rejected" data-id="${b.id}">Reject</button></div>`;
  if (b.status === 'pending') return `<div class="row-actions"><button class="btn-xs ok" data-status="confirmed" data-id="${b.id}">Approve</button><button class="btn-xs no" data-status="rejected" data-id="${b.id}">Reject</button></div>`;
  if (b.status === 'confirmed') return `<div class="row-actions"><button class="btn-xs" data-status="completed" data-id="${b.id}">Done</button><button class="btn-xs no" data-status="cancelled" data-id="${b.id}">Cancel</button></div>`;
  return `<span class="muted small">${esc(b.reference)}</span>`;
}

const table = rows => `
  <div class="table-wrap"><table class="bk">
    <thead><tr><th>When</th><th>Customer</th><th class="hide-md">Services</th><th class="hide-md">Estimate</th><th>Status</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;

/* ---------------- Overview ---------------- */
function viewOverview() {
  const t = today();
  const in7 = isoDate(new Date(Date.now() + 7 * 864e5));
  const month = t.slice(0, 7);
  const todays = state.bookings.filter(b => b.appointment_date === t && b.status !== 'rejected');
  const pending = state.bookings.filter(b => b.status === 'pending' && b.appointment_date >= t);
  const upcoming = state.bookings.filter(b => ACTIVE.includes(b.status) && b.appointment_date > t && b.appointment_date <= in7);
  const thisMonth = state.bookings.filter(b => b.appointment_date.startsWith(month) && ACTIVE.concat('completed').includes(b.status));
  const hoursSet = Object.values(state.settings.workingHours || {}).some(Boolean) && state.settings.defaultDurationMinutes;

  return `
    ${top(`Good ${greeting()}`, formatLongDate(t))}
    ${!hoursSet ? `<div class="alert error">${icon('info')}<span><strong>Online booking is closed</strong> until you set working hours and a default appointment length. <button class="link-arrow" data-view-go="availability">Set availability</button></span></div>` : ''}
    <div class="slider slider--until-lg stats-slider" data-slider data-label="Summary">
     <div class="slider-track">
      <div class="stat accent"><div class="k">Today</div><div class="v">${todays.length}</div></div>
      <div class="stat"><div class="k">Awaiting deposit</div><div class="v">${pending.filter(awaitingDeposit).length}</div></div>
      <div class="stat"><div class="k">Next 7 days</div><div class="v">${upcoming.length}</div></div>
      <div class="stat"><div class="k">This month</div><div class="v">${thisMonth.length}</div></div>
     </div>
    </div>
    <div class="card"><h2>Waiting on you <small>Mark the deposit as paid once it reaches your MoMo — that confirms the date</small></h2>${table(bookingRows(pending, { empty: 'Nothing waiting — all caught up.' }))}</div>
    <div class="card"><h2>Today’s appointments</h2>${table(bookingRows(todays, { empty: 'No appointments today.' }))}</div>
    <div class="card"><h2>Coming up this week</h2>${table(bookingRows(upcoming, { empty: 'Nothing booked for the next 7 days yet.' }))}</div>`;
}
function greeting() { const h = new Date().getUTCHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; }

/* ---------------- Appointments ---------------- */
function filtered(list) {
  const { q, status, range } = state.filter;
  const t = today();
  const needle = q.trim().toLowerCase();
  return list.filter(b => {
    if (status !== 'all' && b.status !== status) return false;
    if (range === 'today' && b.appointment_date !== t) return false;
    if (range === 'upcoming' && b.appointment_date < t) return false;
    if (needle && ![b.customer_name, b.customer_phone, b.reference, b.customer_email].some(v => String(v || '').toLowerCase().includes(needle))) return false;
    return true;
  });
}

function viewAppointments() {
  const f = state.filter;
  const list = filtered(state.bookings);
  return `
    ${top('Appointments', `${list.length} shown`)}
    <div class="toolbar">
      <input class="input" type="search" id="fq" placeholder="Search name, phone or reference" value="${esc(f.q)}">
      <select id="fs" aria-label="Status">
        <option value="all">All statuses</option>
        ${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v}</option>`).join('')}
      </select>
      <div class="seg" role="group" aria-label="Date range">
        ${[['today', 'Today'], ['upcoming', 'Upcoming'], ['all', 'All']].map(([k, v]) => `<button data-range="${k}" aria-pressed="${f.range === k}">${v}</button>`).join('')}
      </div>
    </div>
    <div class="card" style="padding:.5rem 1rem">${table(bookingRows(list, { empty: 'No appointments match these filters.' }))}</div>`;
}

/* ---------------- History ---------------- */
function viewHistory() {
  const t = today();
  const q = state.filter.q.trim().toLowerCase();
  const list = state.bookings
    .filter(b => b.appointment_date < t || ['completed', 'cancelled', 'rejected', 'no_show', 'expired'].includes(b.status))
    .filter(b => !q || [b.customer_name, b.customer_phone, b.reference].some(v => String(v || '').toLowerCase().includes(q)))
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  return `
    ${top('Booking history', 'Past, completed, cancelled and rejected appointments')}
    <div class="toolbar"><input class="input" type="search" id="fq" placeholder="Search name, phone or reference" value="${esc(state.filter.q)}"></div>
    <div class="card" style="padding:.5rem 1rem">${table(bookingRows(list, { actions: false, empty: 'No past bookings yet.' }))}</div>`;
}

/* ---------------- Calendar ---------------- */
function viewCalendar() {
  const { y, m } = state.cal;
  const t = today();
  const byDay = {};
  state.bookings.forEach(b => (byDay[b.appointment_date] ||= []).push(b));
  const blocked = new Set(state.settings.blockedDates || []);
  const cells = monthGrid(y, m).flat().map(iso => {
    if (!iso) return `<div class="acal-day other"></div>`;
    const list = (byDay[iso] || []).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const closed = !state.settings.workingHours?.[parseDate(iso).getUTCDay()];
    const shown = list.slice(0, 3);
    return `<button class="acal-day ${iso === t ? 'today' : ''} ${iso === state.calSel ? 'sel' : ''} ${blocked.has(iso) ? 'blocked' : ''} ${closed ? 'closed' : ''}" data-calday="${iso}" aria-label="${formatLongDate(iso)}: ${list.length} bookings">
      <span class="d">${parseDate(iso).getUTCDate()}</span>
      ${shown.map(b => `<span class="chip ${b.status}">${fmtTime(b)} ${esc(b.customer_name.split(' ')[0])}</span>`).join('')}
      ${list.length > 3 ? `<span class="chip more">+${list.length - 3} more</span>` : ''}
      <span class="dots">${list.filter(b => ACTIVE.includes(b.status)).map(() => '<i></i>').join('')}</span>
    </button>`;
  }).join('');
  const sel = state.calSel ? (byDay[state.calSel] || []).sort((a, b) => a.starts_at.localeCompare(b.starts_at)) : [];

  return `
    ${top('Calendar', 'Tap a day to see its appointments', `
      <div class="toolbar" style="margin:0">
        <button class="btn btn-ghost btn-sm" data-cal="-1">${icon('chev-left')}</button>
        <strong style="font-family:var(--font-display);font-size:1.5rem;font-weight:400;min-width:10ch;text-align:center">${MONTHS[m]} ${y}</strong>
        <button class="btn btn-ghost btn-sm" data-cal="1">${icon('chev-right')}</button>
        <button class="btn btn-ghost btn-sm" data-cal="0">Today</button>
      </div>`)}
    <div class="acal-grid">${WEEKDAYS_SHORT.map(d => `<div class="acal-dow">${d}</div>`).join('')}${cells}</div>
    ${state.calSel ? `<div class="card" style="margin-top:1.5rem"><h2>${formatLongDate(state.calSel)} ${blocked.has(state.calSel) ? '<small>Blocked date</small>' : ''}</h2>${table(bookingRows(sel, { empty: 'No appointments on this day.' }))}</div>` : ''}`;
}

/* ---------------- Availability ---------------- */
function viewAvailability() {
  const s = state.settings;
  const order = [1, 2, 3, 4, 5, 6, 0];
  const details = (s.blockedDetails || (s.blockedDates || []).map(d => ({ date: d })));
  return `
    ${top('Availability', 'Working hours, booking rules and blocked dates. Changes apply to the booking page immediately.')}
    <form id="availForm">
      <div class="two-col">
        <div class="card">
          <h2>Working hours</h2>
          <table class="hours-table">
            ${order.map(d => {
              const h = s.workingHours?.[d];
              return `<tr data-day="${d}">
                <td><label class="switch"><input type="checkbox" name="open-${d}" ${h ? 'checked' : ''}><i></i> ${WEEKDAYS[d]}</label></td>
                <td><input type="time" name="from-${d}" value="${h?.open || ''}" ${h ? '' : 'disabled'} aria-label="${WEEKDAYS[d]} opening time"></td>
                <td><input type="time" name="to-${d}" value="${h?.close || ''}" ${h ? '' : 'disabled'} aria-label="${WEEKDAYS[d]} closing time"></td>
              </tr>`;
            }).join('')}
          </table>
        </div>
        <div class="card">
          <h2>Booking rules</h2>
          <div class="rules">
            <div class="field"><label>Default appointment length (min)</label><input class="input" type="number" min="10" max="600" step="5" name="defaultDurationMinutes" value="${s.defaultDurationMinutes ?? ''}" placeholder="e.g. 90" required><span class="hint">Used for services without their own duration.</span></div>
            <div class="field"><label>Time slot interval (min)</label><input class="input" type="number" min="5" max="240" step="5" name="slotIntervalMinutes" value="${s.slotIntervalMinutes}"></div>
            <div class="field"><label>Buffer between bookings (min)</label><input class="input" type="number" min="0" max="240" step="5" name="bufferMinutes" value="${s.bufferMinutes}"></div>
            <div class="field"><label>Minimum notice (hours)</label><input class="input" type="number" min="0" max="720" name="minNoticeHours" value="${s.minNoticeHours}"></div>
            <div class="field"><label>Book up to (days ahead)</label><input class="input" type="number" min="1" max="365" name="maxAdvanceDays" value="${s.maxAdvanceDays}"></div>
            <div class="field"><label>Deposit to secure a date (%)</label><input class="input" type="number" min="0" max="100" step="5" name="depositPercent" value="${s.depositPercent ?? 50}"><span class="hint">Of the lowest price. 0 = no deposit.</span></div>
            <div class="field"><label>Hold unpaid requests for (hours)</label><input class="input" type="number" min="1" max="168" name="depositHoldHours" value="${s.depositHoldHours ?? 12}"><span class="hint">After this the time is released.</span></div>
            <div class="field"><label>Home service</label>
              <label class="switch" style="min-height:46px"><input type="checkbox" name="homeServiceEnabled" ${s.homeServiceEnabled !== false ? 'checked' : ''}><i></i> Offer home visits</label>
              <span class="hint">Customers add their address. You quote the travel fee on WhatsApp.</span>
            </div>
            <div class="field"><label>Bookings without a deposit</label>
              <label class="switch" style="min-height:46px"><input type="checkbox" name="requireApproval" ${s.requireApproval ? 'checked' : ''}><i></i> Require my approval</label>
            </div>
          </div>
        </div>
      </div>
      <button class="btn btn-primary" type="submit">Save availability</button>
    </form>

    <div class="card" style="margin-top:2rem">
      <h2>Blocked dates <small>Holidays, training days, time off</small></h2>
      <form id="blockForm" class="toolbar">
        <input class="input" type="date" name="date" min="${today()}" required style="flex:0 1 200px">
        <input class="input" type="text" name="reason" placeholder="Reason (optional, private)" maxlength="120">
        <button class="btn btn-primary btn-sm" type="submit">Block date</button>
      </form>
      <div class="blocked-list">
        ${details.length ? details.sort((a, b) => a.date.localeCompare(b.date)).map(b => `
          <div><span><strong>${formatLongDate(b.date)}</strong>${b.reason ? ` · <span class="muted">${esc(b.reason)}</span>` : ''}</span>
          <button class="btn-xs no" data-unblock="${b.date}">Remove</button></div>`).join('') : '<p class="muted small">No blocked dates.</p>'}
      </div>
    </div>`;
}

/* ---------------- Services ---------------- */
function viewServices() {
  const { categories, services } = state.catalog;
  return `
    ${top('Services & prices', 'Edit prices, durations and visibility. Changes appear on the website and booking page.')}
    <div class="card" style="padding:.5rem 1rem">
      <div class="table-wrap"><table class="bk svc">
        <thead><tr><th>Service</th><th>Price type</th><th>Min (GH₵)</th><th>Max (GH₵)</th><th>Duration (min)</th><th>Shown</th><th></th></tr></thead>
        <tbody>
        ${categories.map(c => `
          <tr class="cat-row"><td colspan="7">${esc(c.name)}</td></tr>
          ${services.filter(s => s.category === c.id).map(s => `
            <tr data-svc="${s.id}">
              <td><input name="name" value="${esc(s.name)}" aria-label="Service name"><div class="muted small" style="margin-top:.3rem">${esc(formatPrice(s))}</div></td>
              <td><select name="priceType" aria-label="Price type">
                ${[['fixed', 'Fixed'], ['range', 'Range'], ['range_plus', 'Range & above'], ['from', 'From']].map(([k, v]) => `<option value="${k}" ${s.priceType === k ? 'selected' : ''}>${v}</option>`).join('')}
              </select></td>
              <td><input type="number" name="min" min="0" step="1" value="${s.min}" aria-label="Minimum price"></td>
              <td><input type="number" name="max" min="0" step="1" value="${s.max ?? ''}" aria-label="Maximum price"></td>
              <td><input type="number" name="duration" min="0" max="600" step="5" value="${s.duration ?? ''}" placeholder="${s.isAddon ? '0' : 'default'}" aria-label="Duration in minutes"></td>
              <td><label class="switch"><input type="checkbox" name="active" ${s.active !== false ? 'checked' : ''}><i></i></label></td>
              <td><button class="btn-xs ok" data-save-svc="${s.id}">Save</button></td>
            </tr>`).join('')}`).join('')}
        </tbody>
      </table></div>
    </div>
    <p class="muted small">Leave duration empty to use the default appointment length (main services) or no extra time (add-ons).</p>`;
}

/* ================================================================
 * Detail drawer
 * ================================================================ */
async function openDetail(id) {
  const b = state.bookings.find(x => x.id === id);
  if (!b) return;
  const d = $('#detail');
  const wa = `https://wa.me/${String(b.customer_phone).replace(/\D/g, '')}?text=${encodeURIComponent(`Hello ${b.customer_name.split(' ')[0]}, this is Phillis Touch Beauty Studio about your booking ${b.reference} on ${formatLongDate(b.appointment_date)} at ${fmtTime(b)}.`)}`;
  const statusOptions = Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${b.status === k ? 'selected' : ''}>${v}</option>`).join('');
  d.innerHTML = `
    <div class="dp-head">
      <div><span class="muted small">${esc(b.reference)}</span><h3>${esc(b.customer_name)}</h3><div style="margin-top:.5rem">${badge(b.status)}</div></div>
      <button class="x" data-close aria-label="Close">${icon('close')}</button>
    </div>
    <div class="dp-body">
      <div class="dp-sec"><h4>Appointment</h4><div class="kv">
        <div><span>Date</span><span>${formatLongDate(b.appointment_date)}</span></div>
        <div><span>Time</span><span>${fmtTime(b)} · ${formatDuration(b.duration_minutes)}</span></div>
        <div><span>Where</span><span>${b.visit_type === 'home' ? 'Home service' : 'At the studio'}</span></div>
        ${b.visit_type === 'home' ? `<div><span>Address</span><span>${esc(b.home_address || '')}${b.home_landmark ? `<br><small class="muted">Near ${esc(b.home_landmark)}</small>` : ''}</span></div>` : ''}
        <div><span>Estimate</span><span>${esc(estText(b))}${b.visit_type === 'home' ? ' + travel fee' : ''}</span></div>
        <div><span>Booked</span><span>${new Date(b.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Accra' })}</span></div>
      </div></div>
      ${Number(b.deposit_amount) > 0 ? `
      <div class="dp-sec"><h4>Deposit</h4><div class="kv">
        <div><span>Amount</span><span>${formatMoney(b.deposit_amount)}</span></div>
        <div><span>Status</span><span>${b.deposit_status === 'paid' ? `Paid${b.deposit_paid_at ? ' · ' + new Date(b.deposit_paid_at).toLocaleString('en-GB', { timeZone: 'Africa/Accra' }) : ''}` : b.status === 'expired' ? 'Not paid in time' : awaitingDeposit(b) ? `Waiting · ${hoursLeft(b)}` : esc(b.deposit_status)}</span></div>
      </div>
      ${awaitingDeposit(b) || b.status === 'expired' ? `<button class="btn btn-primary btn-sm" data-deposit="${b.id}" style="margin-top:.85rem">Mark deposit paid &amp; confirm</button>` : ''}
      </div>` : ''}
      <div class="dp-sec"><h4>Services</h4><div class="kv">
        ${(b.items || []).map(i => `<div><span style="color:var(--cocoa)">${esc(i.unit === 'each' ? `${i.name} × ${i.qty}` : i.name)}</span><span>${esc(formatPrice({ priceType: i.price_type, min: Number(i.price_min), max: i.price_max == null ? null : Number(i.price_max), unit: i.unit }))}</span></div>`).join('')}
      </div></div>
      <div class="dp-sec"><h4>Customer</h4><div class="kv">
        <div><span>Phone</span><span><a href="tel:${esc(b.customer_phone)}">${esc(b.customer_phone)}</a></span></div>
        ${b.customer_email ? `<div><span>Email</span><span><a href="mailto:${esc(b.customer_email)}">${esc(b.customer_email)}</a></span></div>` : ''}
        <div><span>Previous bookings</span><span>${state.bookings.filter(x => x.customer_phone === b.customer_phone && x.id !== b.id).length}</span></div>
      </div></div>
      ${b.notes ? `<div class="dp-sec"><h4>Customer notes</h4><p style="white-space:pre-wrap;font-size:var(--fs-sm)">${esc(b.notes)}</p></div>` : ''}
      ${b.reference_image_path ? `<div class="dp-sec"><h4>Reference image</h4><div id="refImg"><span class="muted small">${esc(b.reference_image_path)}</span></div></div>` : ''}
      <div class="dp-sec"><h4>Status &amp; private note</h4>
        <div class="field" style="margin-bottom:.75rem"><select class="input" id="dStatus">${statusOptions}</select></div>
        <div class="field"><textarea class="input" id="dNote" placeholder="Private note (only visible here)" style="min-height:90px">${esc(b.admin_note || '')}</textarea></div>
      </div>
    </div>
    <div class="dp-foot">
      <button class="btn btn-primary btn-sm" id="dSave">Save changes</button>
      <a class="btn btn-ghost btn-sm" href="${wa}" target="_blank" rel="noopener">${icon('whatsapp')} WhatsApp</a>
      <a class="btn btn-ghost btn-sm" href="tel:${esc(b.customer_phone)}">Call</a>
    </div>`;
  d.classList.add('open'); d.setAttribute('aria-hidden', 'false'); $('#scrim').classList.add('open');
  $('[data-close]', d).onclick = closeDetail;
  const depBtn = $('[data-deposit]', d);
  if (depBtn) depBtn.onclick = () => markDeposit(b.id, true);
  $('#dSave').onclick = async () => {
    try {
      await api.updateBookingStatus(b.id, $('#dStatus').value, $('#dNote').value.trim() || null);
      await refresh(); closeDetail(); renderShell(); toast('Booking updated');
    } catch (e) { toast(e.message || 'Could not update booking', true); }
  };
  if (b.reference_image_path && !isDemo) {
    const url = await api.referenceImageUrl(b.reference_image_path).catch(() => null);
    if (url && $('#refImg')) $('#refImg').innerHTML = `<a href="${esc(url)}" target="_blank" rel="noopener"><img class="ref-img" src="${esc(url)}" alt="Customer reference image"></a>`;
  }
}
async function markDeposit(id, fromDetail = false) {
  try {
    await api.markDepositPaid(id);
    await refresh(); if (fromDetail) closeDetail(); renderShell();
    toast('Deposit recorded — booking confirmed');
  } catch (err) { toast(err.message || 'Could not record the deposit', true); }
}
function closeDetail() { $('#detail')?.classList.remove('open'); $('#detail')?.setAttribute('aria-hidden', 'true'); $('#scrim')?.classList.remove('open'); }
addEventListener('keydown', e => e.key === 'Escape' && closeDetail());

/* ================================================================
 * Event binding
 * ================================================================ */
function bindView(v) {
  v.addEventListener('click', async e => {
    const t = e.target.closest('button, tr[data-open], [data-calday]');
    if (!t) return;
    if (t.dataset.deposit) { e.stopPropagation(); markDeposit(t.dataset.deposit); return; }
    if (t.dataset.status) {
      e.stopPropagation();
      try { await api.updateBookingStatus(t.dataset.id, t.dataset.status); await refresh(); renderShell(); toast(`Marked as ${STATUS_LABEL[t.dataset.status].toLowerCase()}`); }
      catch (err) { toast(err.message || 'Could not update booking', true); }
      return;
    }
    if (t.dataset.open) return openDetail(t.dataset.open);
    if (t.dataset.viewGo) { state.view = t.dataset.viewGo; renderShell(); return; }
    if (t.dataset.range) { state.filter.range = t.dataset.range; renderView(); return; }
    if (t.dataset.cal !== undefined) {
      const dlt = Number(t.dataset.cal);
      if (dlt === 0) { const n = new Date(); state.cal = { y: n.getUTCFullYear(), m: n.getUTCMonth() }; state.calSel = today(); }
      else { let { y, m } = state.cal; m += dlt; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } state.cal = { y, m }; }
      renderView(); return;
    }
    if (t.dataset.calday) { state.calSel = t.dataset.calday; renderView(); return; }
    if (t.dataset.unblock) {
      try { await api.removeBlockedDate(t.dataset.unblock); await refresh(); renderView(); toast('Date unblocked'); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (t.dataset.saveSvc) {
      const row = t.closest('tr');
      const s = state.catalog.services.find(x => x.id === t.dataset.saveSvc);
      const val = n => row.querySelector(`[name="${n}"]`);
      const min = Number(val('min').value);
      const maxRaw = val('max').value;
      const priceType = val('priceType').value;
      const max = priceType === 'from' ? null : priceType === 'fixed' ? min : maxRaw === '' ? null : Number(maxRaw);
      if (!val('name').value.trim() || !(min >= 0) || (priceType !== 'from' && priceType !== 'fixed' && (max == null || max < min))) {
        toast('Please check the name and prices (max must be at least min).', true); return;
      }
      const durRaw = val('duration').value;
      try {
        await api.saveService({ ...s, name: val('name').value.trim(), priceType, min, max,
          duration: durRaw === '' ? null : Number(durRaw), active: val('active').checked });
        await refresh(); renderView(); toast('Service saved');
      } catch (err) { toast(err.message || 'Could not save service', true); }
    }
  });

  v.addEventListener('input', e => {
    if (e.target.id === 'fq') {
      state.filter.q = e.target.value;
      const pos = e.target.selectionStart;
      renderView();
      const el = $('#fq'); el.focus(); el.setSelectionRange(pos, pos);
    }
    const row = e.target.closest('tr[data-svc]');
    if (row) row.classList.add('dirty');
  });
  v.addEventListener('change', e => {
    if (e.target.id === 'fs') { state.filter.status = e.target.value; renderView(); }
    if (e.target.name?.startsWith('open-')) {
      const d = e.target.name.split('-')[1];
      $$(`[name="from-${d}"], [name="to-${d}"]`, v).forEach(i => { i.disabled = !e.target.checked; });
    }
  });

  v.addEventListener('submit', e => {
    if (e.target.id === 'availForm') saveAvailability(e);
    if (e.target.id === 'blockForm') blockDate(e);
  });
}

async function saveAvailability(e) {
    e.preventDefault();
    const f = e.target;
    const workingHours = {};
    for (let d = 0; d < 7; d++) {
      const open = f[`open-${d}`].checked, from = f[`from-${d}`].value, to = f[`to-${d}`].value;
      if (open && (!from || !to || from >= to)) { toast(`Please set valid hours for ${WEEKDAYS[d]}.`, true); return; }
      workingHours[d] = open ? { open: from, close: to } : null;
    }
    const num = n => Number(f[n].value);
    const settings = {
      ...state.settings, workingHours,
      defaultDurationMinutes: num('defaultDurationMinutes') || null,
      slotIntervalMinutes: num('slotIntervalMinutes') || 30,
      bufferMinutes: num('bufferMinutes') || 0,
      minNoticeHours: num('minNoticeHours') || 0,
      maxAdvanceDays: num('maxAdvanceDays') || 60,
      requireApproval: f.requireApproval.checked,
      homeServiceEnabled: f.homeServiceEnabled.checked,
      depositPercent: Math.min(100, Math.max(0, num('depositPercent'))),
      depositHoldHours: Math.min(168, Math.max(1, num('depositHoldHours') || 12)),
    };
    try { await api.saveSettings(settings); await refresh(); renderView(); toast('Availability saved'); }
    catch (err) { toast(err.message || 'Could not save availability', true); }
}

async function blockDate(e) {
    e.preventDefault();
    const f = e.target;
    const date = f.date.value;
    const clashes = state.bookings.filter(b => b.appointment_date === date && ACTIVE.includes(b.status)).length;
    if (clashes && !confirm(`There ${clashes === 1 ? 'is 1 active booking' : `are ${clashes} active bookings`} on this date. Block it anyway? (Existing bookings are not cancelled automatically.)`)) return;
    try { await api.addBlockedDate(date, f.reason.value.trim()); await refresh(); renderView(); toast('Date blocked'); }
    catch (err) { toast(err.message || 'Could not block date', true); }
}

/* ================================================================
 * Start
 * ================================================================ */
if (isDemo) {
  $('#demoBanner').innerHTML = `<div class="demo-banner" role="note"><strong>Demo dashboard</strong>Showing bookings stored in this browser only. Connect Supabase (js/config.js) to manage real bookings with secure login.</div>`;
}
boot().catch(err => {
  console.error(err);
  app.innerHTML = `<div class="admin-login"><div class="login-card"><h1>Dashboard unavailable</h1><p class="muted">${esc(err.message || 'Please refresh and try again.')}</p></div></div>`;
});
