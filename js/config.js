/**
 * PHILLIS TOUCH — SITE CONFIGURATION
 * ------------------------------------------------------------
 * This is the one file the studio needs to edit to go live.
 *
 * 1. SUPABASE
 *    Paste your project URL and the *anon / publishable* key below.
 *    The anon key is designed to be public: every table is protected
 *    by Row Level Security (see supabase/schema.sql).
 *    NEVER paste the service_role key here.
 *
 *    While these are empty the site runs in DEMO MODE: bookings are
 *    stored only in the visitor's browser and are clearly labelled
 *    as demo bookings. Nothing is sent to the studio.
 *
 * 2. STUDIO DETAILS
 *    Fill in the MoMo details (for deposits) and the location once confirmed.
 */

export const CONFIG = {
  supabaseUrl: '',      // e.g. 'https://abcdxyz.supabase.co'
  supabaseAnonKey: '',  // e.g. 'eyJhbGciOi...' (anon / publishable key only)

  studio: {
    name: 'Phillis Touch Beauty Studio',
    phoneDisplay: '+233 54 739 3338',
    phoneE164: '+233547393338',
    whatsapp: '233547393338',
    instagram: 'phillis_touch',
    tiktok: 'phillis_touch',
    timezone: 'Africa/Accra', // GMT, no daylight saving

    // MoMo account customers send the booking deposit to.
    // Leave as null until the studio confirms them: customers are then told
    // the studio will send payment details on WhatsApp.
    momo: {
      number: null,    // e.g. '054 739 3338'
      name: null,      // account name exactly as it shows on MoMo
      network: null,   // e.g. 'MTN MoMo', 'Telecel Cash', 'AirtelTigo Money'
    },

    // Leave as null until the real address is confirmed.
    location: {
      address: null,   // e.g. 'East Legon, Accra'
      mapsUrl: null,   // e.g. a Google Maps share link
    },
  },

  currency: 'GH₵',

  /**
   * DEMO-ONLY schedule.
   * Used exclusively when Supabase is NOT configured, so the booking
   * flow can be previewed. These are placeholder values, not the
   * studio's real hours — the live site reads hours from the admin
   * dashboard (business_settings / availability tables).
   */
  demoSettings: {
    workingHours: {
      // 0 = Sunday … 6 = Saturday. null = closed.
      0: null,
      1: { open: '09:00', close: '18:00' },
      2: { open: '09:00', close: '18:00' },
      3: { open: '09:00', close: '18:00' },
      4: { open: '09:00', close: '18:00' },
      5: { open: '09:00', close: '18:00' },
      6: { open: '09:00', close: '16:00' },
    },
    slotIntervalMinutes: 30,
    bufferMinutes: 15,
    minNoticeHours: 2,
    maxAdvanceDays: 60,
    defaultDurationMinutes: 90,
    requireApproval: true,
    depositPercent: 50,     // % of the lowest estimate, paid to secure the date
    depositHoldHours: 12,   // unpaid requests release their slot after this
    homeServiceEnabled: true, // home visits offered; travel fee quoted per location
    serviceDurations: {}, // e.g. { 'gel-natural': 60 }
    blockedDates: [],
  },
};
