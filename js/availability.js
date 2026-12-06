/**
 * PHILLIS TOUCH — AVAILABILITY ENGINE
 * ------------------------------------------------------------
 * Pure functions: dates, working days and time-slot generation.
 * The same rules are enforced server-side by the create_booking()
 * function in supabase/schema.sql — this file only drives the UI.
 *
 * Time zone: the studio is in Ghana (Africa/Accra = GMT+0, no DST),
 * so studio-local time equals UTC. All arithmetic uses UTC methods.
 *
 * Settings shape:
 * {
 *   workingHours: { 0..6: { open:'HH:MM', close:'HH:MM' } | null },
 *   slotIntervalMinutes, bufferMinutes, minNoticeHours, maxAdvanceDays,
 *   defaultDurationMinutes, serviceDurations: { [serviceId]: minutes },
 *   blockedDates: ['YYYY-MM-DD', ...]
 * }
 * Busy range shape: { start: Date, end: Date }  (end already includes
 * that booking's buffer: `blocked_until` in the database).
 */

export const pad = n => String(n).padStart(2, '0');
export const toMinutes = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export const fromMinutes = mins => `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;

/** 'YYYY-MM-DD' for a Date, in studio time (UTC). */
export const isoDate = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const parseDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const atTime = (iso, hhmm) => new Date(`${iso}T${hhmm}:00Z`);
export const studioNow = () => new Date();

export function hasWorkingHours(settings) {
  const wh = settings?.workingHours;
  return !!wh && Object.values(wh).some(Boolean);
}

/** Online booking opens only once the owner has set hours AND a default duration. */
export function isBookingConfigured(settings) {
  return hasWorkingHours(settings) && Number(settings?.defaultDurationMinutes) > 0;
}

export function hoursFor(iso, settings) {
  return settings.workingHours?.[parseDate(iso).getUTCDay()] || null;
}

/** Total appointment length in minutes for a selection. */
export function totalDuration(items, settings) {
  const def = Number(settings.defaultDurationMinutes) || 60;
  const durations = settings.serviceDurations || {};
  let main = 0, addons = 0, hasMain = false;
  for (const { service: s } of items) {
    const configured = durations[s.id] ?? s.duration ?? null;
    if (s.isAddon) addons += configured ?? 0; // add-ons add no time unless the owner sets one
    else { hasMain = true; main += configured ?? def; }
  }
  return (hasMain ? main : def) + addons;
}

/** Can this calendar date be booked at all (ignoring individual slots)? */
export function dateStatus(iso, settings, now = studioNow()) {
  const today = isoDate(now);
  if (iso < today) return 'past';
  const horizon = new Date(parseDate(today).getTime() + (settings.maxAdvanceDays ?? 60) * 864e5);
  if (parseDate(iso) > horizon) return 'beyond';
  if ((settings.blockedDates || []).includes(iso)) return 'blocked';
  if (!hoursFor(iso, settings)) return 'closed';
  return 'open';
}

/**
 * Generate start times for a date.
 * Returns [{ time:'HH:MM', available:boolean }]. The UI hides unavailable ones.
 */
export function generateSlots(iso, duration, settings, busy = [], now = studioNow()) {
  if (dateStatus(iso, settings, now) !== 'open') return [];
  const hours = hoursFor(iso, settings);
  const open = toMinutes(hours.open), close = toMinutes(hours.close);
  const step = Number(settings.slotIntervalMinutes) || 30;
  const buffer = Number(settings.bufferMinutes) || 0;
  const earliest = now.getTime() + (Number(settings.minNoticeHours) || 0) * 36e5;

  const slots = [];
  for (let t = open; t + duration <= close; t += step) {
    const start = atTime(iso, fromMinutes(t));
    const blockedUntil = new Date(start.getTime() + (duration + buffer) * 6e4);
    let available = start.getTime() >= earliest;
    if (available) {
      available = !busy.some(b => start < b.end && blockedUntil > b.start);
    }
    slots.push({ time: fromMinutes(t), available });
  }
  return slots;
}

/** Month grid: array of weeks, each an array of 7 ISO dates or null. Weeks start Monday. */
export function monthGrid(year, month) {
  const first = new Date(Date.UTC(year, month, 1));
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${year}-${pad(month + 1)}-${pad(d)}`);
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
export const WEEKDAYS_SHORT = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
export const WEEKDAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

export function formatLongDate(iso) {
  const d = parseDate(iso);
  return `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}:${pad(m)} ${suffix}`;
}

export function formatDuration(mins) {
  const h = Math.floor(mins / 60), m = mins % 60;
  return [h ? `${h} hr` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

export function partOfDay(hhmm) {
  const h = Number(hhmm.split(':')[0]);
  return h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening';
}
