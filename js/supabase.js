/**
 * PHILLIS TOUCH — DATA LAYER
 * ------------------------------------------------------------
 * One API, two backends:
 *   • LIVE  — Supabase (when js/config.js has a URL + anon key)
 *   • DEMO  — the visitor's own browser (localStorage). Clearly
 *             labelled everywhere; nothing reaches the studio.
 *
 * Only the public anon key is ever used in the browser. Admin access
 * is enforced by Supabase Auth + Row Level Security, not by this file.
 */

import { CONFIG } from './config.js';
import { CATEGORIES, SERVICES, normaliseCatalog, estimate, depositFor } from './services.js';
import { generateSlots, totalDuration, dateStatus, atTime, isoDate } from './availability.js';

export const MODE = CONFIG.supabaseUrl && CONFIG.supabaseAnonKey ? 'live' : 'demo';

/** A booking holds its time while confirmed, or pending with an unexpired deposit hold. */
export function isActive(b, now = Date.now()) {
  if (b.status === 'confirmed') return true;
  if (b.status !== 'pending') return false;
  return !b.hold_expires_at || new Date(b.hold_expires_at).getTime() > now;
}
/** Unpaid request whose hold has run out. */
export const isExpiredHold = (b, now = Date.now()) =>
  b.status === 'expired' || (b.status === 'pending' && b.deposit_status === 'awaiting' && b.hold_expires_at && new Date(b.hold_expires_at).getTime() <= now);
export const isDemo = MODE === 'demo';

/* ================================================================
 * Error messages shown to customers
 * ================================================================ */
const MESSAGES = {
  SLOT_TAKEN: 'Sorry, that time was just booked by someone else. Please choose another time.',
  DAY_CLOSED: 'The studio is closed on that day. Please choose another date.',
  DATE_BLOCKED: 'That date is unavailable. Please choose another date.',
  TOO_SOON: 'That time is too soon to book online. Please choose a later time.',
  TOO_FAR_AHEAD: 'That date is too far ahead. Please choose an earlier date.',
  INVALID_TIME: 'That time is no longer available. Please choose another time.',
  INVALID_NAME: 'Please enter your full name.',
  INVALID_PHONE: 'Please enter a valid phone number.',
  INVALID_EMAIL: 'Please enter a valid email address, or leave it blank.',
  NO_SERVICES: 'Please select at least one service.',
  UNKNOWN_SERVICE: 'One of your selected services is no longer offered. Please review your selection.',
  DUPLICATE_SERVICE: 'Please review your selected services.',
  ONE_SIZE_PER_GROUP: 'Please choose one acrylic on tip size.',
  ADDON_REQUIRES_SERVICE: '"Add any size" needs an acrylic on tip set in your booking.',
  TOO_MANY_BOOKINGS: 'You already have several upcoming bookings. Please message the studio on WhatsApp.',
  BOOKING_NOT_CONFIGURED: 'Online booking is not open yet. Please message the studio on WhatsApp.',
  NOTES_TOO_LONG: 'Your notes are a little long — please shorten them.',
  INVALID_ADDRESS: 'Please enter the address for your home service.',
  INVALID_VISIT_TYPE: 'Please choose studio or home service.',
  HOME_SERVICE_OFF: 'Home service isn’t available right now — please choose the studio.',
};
export class BookingError extends Error {
  constructor(code, fallback) {
    super(MESSAGES[code] || fallback || 'Something went wrong. Please try again, or message the studio on WhatsApp.');
    this.code = code;
  }
}
const codeFrom = err => {
  const m = String(err?.message || '');
  return Object.keys(MESSAGES).find(k => m.includes(k)) || null;
};

/* ================================================================
 * LIVE backend (Supabase)
 * ================================================================ */
let clientPromise = null;
export function getClient() {
  if (MODE !== 'live') return null;
  clientPromise ??= import('https://esm.sh/@supabase/supabase-js@2.45.4')
    .then(({ createClient }) => createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    }));
  return clientPromise;
}

const hhmm = t => (t ? String(t).slice(0, 5) : null);

function mapService(r) {
  return {
    id: r.id, category: r.category_id, name: r.name, description: r.description,
    priceType: r.price_type, min: Number(r.price_min), max: r.price_max == null ? null : Number(r.price_max),
    unit: r.unit, group: r.group_key, groupName: r.group_name, requiresGroup: r.requires_group,
    isAddon: r.is_addon, duration: r.duration_minutes, active: r.active, sort: r.sort,
  };
}
function unmapService(s) {
  return {
    id: s.id, category_id: s.category, name: s.name, description: s.description,
    price_type: s.priceType, price_min: s.min, price_max: s.max, unit: s.unit || null,
    group_key: s.group || null, group_name: s.groupName || null, requires_group: s.requiresGroup || null,
    is_addon: !!s.isAddon, duration_minutes: s.duration ?? null, active: s.active !== false, sort: s.sort ?? 0,
  };
}

const live = {
  async getCatalog({ includeInactive = false } = {}) {
    const sb = await getClient();
    const [cats, svcs] = await Promise.all([
      sb.from('service_categories').select('*').order('sort'),
      sb.from('services').select('*').order('sort'),
    ]);
    if (cats.error || svcs.error) throw cats.error || svcs.error;
    const categories = cats.data.map(c => ({ id: c.id, name: c.name, isAddon: c.is_addon, sort: c.sort }));
    const services = svcs.data.map(mapService);
    return includeInactive ? { categories, services } : normaliseCatalog(categories, services);
  },

  async getSettings() {
    const sb = await getClient();
    const today = isoDate(new Date());
    const [set, hrs, blk, svc] = await Promise.all([
      sb.from('business_settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('availability').select('*'),
      sb.from('blocked_dates').select('*').gte('date', today).order('date'),
      sb.from('services').select('id,duration_minutes'),
    ]);
    for (const r of [set, hrs, blk, svc]) if (r.error) throw r.error;
    const s = set.data || {};
    const workingHours = {};
    for (let d = 0; d < 7; d++) workingHours[d] = null;
    for (const r of hrs.data) workingHours[r.weekday] = r.is_open ? { open: hhmm(r.open_time), close: hhmm(r.close_time) } : null;
    return {
      workingHours,
      slotIntervalMinutes: s.slot_interval_minutes ?? 30,
      bufferMinutes: s.buffer_minutes ?? 0,
      minNoticeHours: s.min_notice_hours ?? 0,
      maxAdvanceDays: s.max_advance_days ?? 60,
      defaultDurationMinutes: s.default_duration_minutes ?? null,
      requireApproval: s.require_approval ?? true,
      depositPercent: s.deposit_percent ?? 50,
      depositHoldHours: s.deposit_hold_hours ?? 12,
      homeServiceEnabled: s.home_service_enabled ?? true,
      serviceDurations: Object.fromEntries(svc.data.filter(r => r.duration_minutes != null).map(r => [r.id, r.duration_minutes])),
      blockedDates: blk.data.map(b => b.date),
      blockedDetails: blk.data,
    };
  },

  async getBusyRanges(from, to) {
    const sb = await getClient();
    const { data, error } = await sb.rpc('get_busy_ranges', { p_from: from, p_to: to });
    if (error) throw error;
    return data.map(r => ({ start: new Date(r.starts_at), end: new Date(r.blocked_until) }));
  },

  async createBooking(b) {
    const sb = await getClient();
    let imagePath = null;
    if (b.referenceImage) {
      const ext = (b.referenceImage.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
      imagePath = `uploads/${b.date}/${crypto.randomUUID()}.${ext}`;
      const up = await sb.storage.from('booking-references').upload(imagePath, b.referenceImage, {
        contentType: b.referenceImage.type, upsert: false,
      });
      if (up.error) throw new BookingError(null, 'Your reference image could not be uploaded. Please try a smaller image, or remove it and continue.');
    }
    const { data, error } = await sb.rpc('create_booking', {
      p_items: b.items.map(i => ({ id: i.service.id, qty: i.qty || 1 })),
      p_date: b.date, p_time: b.time,
      p_full_name: b.name, p_phone: b.phone, p_email: b.email || null,
      p_notes: b.notes || null, p_reference_image_path: imagePath,
      p_visit_type: b.visitType === 'home' ? 'home' : 'studio',
      p_home_address: b.visitType === 'home' ? b.address : null,
      p_home_landmark: b.visitType === 'home' ? (b.landmark || null) : null,
    });
    if (error) throw new BookingError(codeFrom(error));
    if (!data?.reference) throw new BookingError(null);
    return { ...data, demo: false };
  },

  /* ---------- admin ---------- */
  async signIn(email, password) {
    const sb = await getClient();
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  },
  async signOut() { const sb = await getClient(); await sb.auth.signOut(); },
  async currentAdmin() {
    const sb = await getClient();
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    const { data } = await sb.from('admin_users').select('role').eq('user_id', session.user.id).maybeSingle();
    return data ? { email: session.user.email, role: data.role } : { email: session.user.email, role: null };
  },
  async listBookings({ from, to } = {}) {
    const sb = await getClient();
    await sb.rpc('expire_unpaid_bookings'); // tidy up overdue holds first
    let q = sb.from('bookings').select('*').order('starts_at', { ascending: true }).limit(2000);
    if (from) q = q.gte('appointment_date', from);
    if (to) q = q.lte('appointment_date', to);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  },
  async updateBookingStatus(id, status, adminNote) {
    const sb = await getClient();
    const patch = { status };
    if (adminNote !== undefined) patch.admin_note = adminNote;
    const { error } = await sb.from('bookings').update(patch).eq('id', id);
    if (error) {
      if (String(error.message).includes('bookings_no_overlap')) throw new Error('This booking overlaps another active appointment, so it cannot be re-activated.');
      throw error;
    }
  },
  /** Studio received the MoMo deposit: confirm the date. */
  async markDepositPaid(id) {
    const sb = await getClient();
    const { error } = await sb.from('bookings')
      .update({ deposit_status: 'paid', deposit_paid_at: new Date().toISOString(), status: 'confirmed' }).eq('id', id);
    if (error) {
      if (String(error.message).includes('bookings_no_overlap')) throw new Error('That time has since been taken by another booking, so this one cannot be confirmed. Contact the customer to rebook.');
      throw error;
    }
  },
  async referenceImageUrl(path) {
    const sb = await getClient();
    const { data } = await sb.storage.from('booking-references').createSignedUrl(path, 600);
    return data?.signedUrl || null;
  },
  async saveSettings(s) {
    const sb = await getClient();
    const { error } = await sb.from('business_settings').upsert({
      id: 1,
      slot_interval_minutes: s.slotIntervalMinutes, buffer_minutes: s.bufferMinutes,
      min_notice_hours: s.minNoticeHours, max_advance_days: s.maxAdvanceDays,
      default_duration_minutes: s.defaultDurationMinutes || null, require_approval: s.requireApproval,
      deposit_percent: s.depositPercent ?? 50, deposit_hold_hours: s.depositHoldHours ?? 12,
      home_service_enabled: s.homeServiceEnabled ?? true,
    });
    if (error) throw error;
    const rows = Object.entries(s.workingHours).map(([d, h]) => ({
      weekday: Number(d), is_open: !!h, open_time: h?.open || null, close_time: h?.close || null,
    }));
    const r2 = await sb.from('availability').upsert(rows);
    if (r2.error) throw r2.error;
  },
  async addBlockedDate(date, reason) {
    const sb = await getClient();
    const { error } = await sb.from('blocked_dates').upsert({ date, reason: reason || null });
    if (error) throw error;
  },
  async removeBlockedDate(date) {
    const sb = await getClient();
    const { error } = await sb.from('blocked_dates').delete().eq('date', date);
    if (error) throw error;
  },
  async saveService(s) {
    const sb = await getClient();
    const { error } = await sb.from('services').upsert(unmapService(s));
    if (error) throw error;
  },
};

/* ================================================================
 * DEMO backend (this browser only)
 * ================================================================ */
const LS = { bookings: 'pt_demo_bookings', settings: 'pt_demo_settings', services: 'pt_demo_services' };
const read = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const wait = ms => new Promise(r => setTimeout(r, ms));

function demoServices() { return read(LS.services, null) || SERVICES.map(s => ({ ...s, active: true, duration: s.duration ?? null })); }
function demoSettings() { return { ...structuredClone(CONFIG.demoSettings), ...read(LS.settings, {}) }; }
function demoBookings() { return read(LS.bookings, []); }

const demo = {
  async getCatalog({ includeInactive = false } = {}) {
    const services = demoServices();
    return includeInactive ? { categories: CATEGORIES, services } : normaliseCatalog(CATEGORIES, services);
  },
  async getSettings() {
    const s = demoSettings();
    s.serviceDurations = { ...s.serviceDurations, ...Object.fromEntries(demoServices().filter(x => x.duration != null).map(x => [x.id, x.duration])) };
    s.blockedDetails = (s.blockedDetails || s.blockedDates.map(d => ({ date: d, reason: null })));
    return s;
  },
  async getBusyRanges(from, to) {
    return demoBookings()
      .filter(b => isActive(b) && b.appointment_date >= from && b.appointment_date <= to)
      .map(b => ({ start: new Date(b.starts_at), end: new Date(b.blocked_until) }));
  },
  async createBooking(b) {
    await wait(700);
    // Re-validate exactly as the server would.
    const settings = await demo.getSettings();
    if (!b.name || b.name.trim().length < 2) throw new BookingError('INVALID_NAME');
    if (String(b.phone).replace(/\D/g, '').length < 9) throw new BookingError('INVALID_PHONE');
    const home = b.visitType === 'home';
    if (home && settings.homeServiceEnabled === false) throw new BookingError('HOME_SERVICE_OFF');
    if (home && (!b.address || b.address.trim().length < 5)) throw new BookingError('INVALID_ADDRESS');
    if (dateStatus(b.date, settings) !== 'open') throw new BookingError('DAY_CLOSED');
    const duration = totalDuration(b.items, settings);
    const busy = await demo.getBusyRanges(b.date, b.date);
    const slot = generateSlots(b.date, duration, settings, busy).find(s => s.time === b.time);
    if (!slot) throw new BookingError('INVALID_TIME');
    if (!slot.available) throw new BookingError('SLOT_TAKEN');

    const start = atTime(b.date, b.time);
    const end = new Date(start.getTime() + duration * 6e4);
    const until = new Date(end.getTime() + (settings.bufferMinutes || 0) * 6e4);
    const est = estimate(b.items);
    const deposit = depositFor(est, settings.depositPercent);
    const hold = deposit > 0
      ? new Date(Math.min(Date.now() + (settings.depositHoldHours || 12) * 36e5, start.getTime())).toISOString()
      : null;
    const record = {
      id: crypto.randomUUID(),
      reference: 'DEMO-' + Math.random().toString(16).slice(2, 8).toUpperCase(),
      customer_name: b.name.trim(), customer_phone: b.phone.trim(), customer_email: b.email || null,
      items: b.items.map(i => ({ id: i.service.id, name: i.service.name, qty: i.qty || 1, unit: i.service.unit || null,
        price_type: i.service.priceType, price_min: i.service.min, price_max: i.service.max, is_addon: !!i.service.isAddon })),
      appointment_date: b.date, start_time: b.time + ':00',
      starts_at: start.toISOString(), ends_at: end.toISOString(), blocked_until: until.toISOString(),
      duration_minutes: duration, estimate_min: est.min, estimate_max: est.max, estimate_open: est.open,
      notes: b.notes || null, reference_image_path: b.referenceImage ? `(demo) ${b.referenceImage.name}` : null,
      status: deposit > 0 || settings.requireApproval ? 'pending' : 'confirmed',
      deposit_amount: deposit, deposit_percent: settings.depositPercent || 0,
      deposit_status: deposit > 0 ? 'awaiting' : 'none', deposit_paid_at: null, hold_expires_at: hold,
      visit_type: home ? 'home' : 'studio', home_address: home ? b.address.trim() : null,
      home_landmark: home ? (b.landmark?.trim() || null) : null,
      admin_note: null, source: 'website-demo', created_at: new Date().toISOString(),
    };
    const all = demoBookings();
    all.push(record);
    write(LS.bookings, all);
    // Read back to confirm it was actually stored before reporting success.
    if (!demoBookings().some(x => x.id === record.id)) throw new BookingError(null, 'Your demo booking could not be saved in this browser.');
    return { ...record, demo: true };
  },

  async signIn() {}, async signOut() {},
  async currentAdmin() { return { email: 'demo', role: 'demo' }; },
  async listBookings({ from, to } = {}) {
    // tidy up overdue holds first, as the server does
    const all = demoBookings();
    let changed = false;
    all.forEach(b => { if (b.status === 'pending' && isExpiredHold(b)) { b.status = 'expired'; changed = true; } });
    if (changed) write(LS.bookings, all);
    return demoBookings()
      .filter(b => (!from || b.appointment_date >= from) && (!to || b.appointment_date <= to))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  },
  async updateBookingStatus(id, status, adminNote) {
    const all = demoBookings();
    const b = all.find(x => x.id === id);
    if (!b) throw new Error('Booking not found');
    if (['pending', 'confirmed'].includes(status) && !isActive(b)) {
      const clash = all.some(o => o.id !== id && isActive(o) &&
        new Date(o.starts_at) < new Date(b.blocked_until) && new Date(o.blocked_until) > new Date(b.starts_at));
      if (clash) throw new Error('This booking overlaps another active appointment, so it cannot be re-activated.');
    }
    b.status = status;
    if (adminNote !== undefined) b.admin_note = adminNote;
    b.updated_at = new Date().toISOString();
    write(LS.bookings, all);
  },
  async markDepositPaid(id) {
    const all = demoBookings();
    const b = all.find(x => x.id === id);
    if (!b) throw new Error('Booking not found');
    const clash = all.some(o => o.id !== id && isActive(o) &&
      new Date(o.starts_at) < new Date(b.blocked_until) && new Date(o.blocked_until) > new Date(b.starts_at));
    if (clash) throw new Error('That time has since been taken by another booking, so this one cannot be confirmed. Contact the customer to rebook.');
    Object.assign(b, { deposit_status: 'paid', deposit_paid_at: new Date().toISOString(), status: 'confirmed', updated_at: new Date().toISOString() });
    write(LS.bookings, all);
  },
  async referenceImageUrl() { return null; },
  async saveSettings(s) {
    const { blockedDetails, serviceDurations, ...rest } = s;
    write(LS.settings, { ...read(LS.settings, {}), ...rest });
  },
  async addBlockedDate(date, reason) {
    const s = { ...demoSettings() };
    const details = (s.blockedDetails || []).filter(d => d.date !== date).concat({ date, reason: reason || null });
    write(LS.settings, { ...read(LS.settings, {}), blockedDates: details.map(d => d.date), blockedDetails: details });
  },
  async removeBlockedDate(date) {
    const s = demoSettings();
    const details = (s.blockedDetails || []).filter(d => d.date !== date);
    write(LS.settings, { ...read(LS.settings, {}), blockedDates: details.map(d => d.date), blockedDetails: details });
  },
  async saveService(svc) {
    const all = demoServices();
    const i = all.findIndex(x => x.id === svc.id);
    if (i >= 0) all[i] = { ...all[i], ...svc }; else all.push(svc);
    write(LS.services, all);
  },
  resetDemo() { Object.values(LS).forEach(k => localStorage.removeItem(k)); },
};

export const api = MODE === 'live' ? live : demo;
