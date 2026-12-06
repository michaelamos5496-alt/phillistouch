/**
 * PHILLIS TOUCH — SERVICES & PRICES (single source of truth)
 * ------------------------------------------------------------
 * Transcribed from the official Phillis Touch price list.
 * All prices in Ghana cedis (GH₵).
 *
 * When Supabase is connected, the live site reads services from the
 * `services` table instead (seeded with these same values in
 * supabase/schema.sql) and the owner edits prices in the admin
 * dashboard. This file remains the offline / demo fallback.
 *
 * priceType:
 *   'fixed'      → exactly `min`                     (GH₵300)
 *   'range'      → between `min` and `max`           (GH₵100 – 150)
 *   'range_plus' → `min`–`max` and above             (GH₵20 – 50 and above)
 *   'from'       → `min` and above                   (GH₵50 and above)
 * unit: 'each' → priced per nail; customer chooses a quantity.
 * priceNote: optional short reason shown under a ranged price on the menu
 *            (e.g. what changes the price). Only add what the studio confirms.
 * duration: minutes, or null = use the studio's default duration
 *           (set by the owner — never invented here).
 */

import { CONFIG } from './config.js';

export const CATEGORIES = [
  { id: 'gel-acrylic', name: 'Gel & Acrylic', isAddon: false, sort: 1 },
  { id: 'pedi-mani',  name: 'Pedicure & Manicure', isAddon: false, sort: 2 },
  { id: 'refills',    name: 'Refills', isAddon: false, sort: 3 },
  { id: 'soak-off',   name: 'Soak Off', isAddon: false, sort: 4 },
  { id: 'toes',       name: 'Toes Polish Only', isAddon: false, sort: 5 },
  { id: 'nail-art',   name: 'Nail Art & Finishing Touches', isAddon: true, sort: 6 },
];

export const SERVICES = [
  // GEL AND ACRYLIC
  { id: 'gel-natural', category: 'gel-acrylic', name: 'Gel on natural nails', priceType: 'range', min: 100, max: 150,
    description: 'A glossy, long-wearing gel finish on your own nails.' },
  { id: 'gel-tip', category: 'gel-acrylic', name: 'Gel on tip', priceType: 'range', min: 250, max: 300,
    description: 'Lightweight tip extensions finished in gel.' },
  { id: 'acrylic-tip-sm', category: 'gel-acrylic', group: 'acrylic-tip', groupName: 'Acrylic on tip', name: 'Acrylic on tip — S & M', priceType: 'fixed', min: 300, max: 300,
    description: 'Sculpted acrylic extensions, short to medium length.' },
  { id: 'acrylic-tip-lxl', category: 'gel-acrylic', group: 'acrylic-tip', groupName: 'Acrylic on tip', name: 'Acrylic on tip — L & XL', priceType: 'fixed', min: 400, max: 400,
    description: 'Sculpted acrylic extensions, long to extra long.' },
  { id: 'acrylic-tip-xxl', category: 'gel-acrylic', group: 'acrylic-tip', groupName: 'Acrylic on tip', name: 'Acrylic on tip — XXL & XXXL', priceType: 'range', min: 450, max: 500,
    description: 'Statement-length sculpted acrylic extensions.' },
  { id: 'acrylic-extra-size', category: 'gel-acrylic', name: 'Acrylic on tip — add any size', priceType: 'fixed', min: 50, max: 50,
    requiresGroup: 'acrylic-tip', isAddon: true,
    description: 'Add any size to your acrylic on tip set (+GH₵50).' },
  { id: 'acrylic-natural', category: 'gel-acrylic', name: 'Acrylic on natural nails', priceType: 'range', min: 250, max: 300,
    description: 'An acrylic overlay to strengthen and shape your natural nails.' },
  { id: 'ombre-set', category: 'gel-acrylic', name: 'Ombré set', priceType: 'range', min: 350, max: 400,
    description: 'A seamless, softly blended colour fade.' },

  // PEDICURE AND MANICURE
  { id: 'pedicure-gel', category: 'pedi-mani', name: 'Pedicure with gel', priceType: 'range', min: 250, max: 300,
    description: 'A restorative pedicure finished with long-wearing gel.' },
  { id: 'manicure-gel', category: 'pedi-mani', name: 'Manicure with gel', priceType: 'range', min: 100, max: 150,
    description: 'Shaping, cuticle care and a flawless gel finish.' },
  { id: 'pedicure-no-polish', category: 'pedi-mani', name: 'Pedicure without polish', priceType: 'fixed', min: 300, max: 300,
    description: 'A full pedicure treatment, left naturally polish-free.' },

  // REFILLS
  { id: 'refill-acrylic', category: 'refills', name: 'Acrylic refill', priceType: 'range', min: 250, max: 300,
    description: 'Rebalance and refresh your acrylic set.' },
  { id: 'refill-gel', category: 'refills', name: 'Gel refill', priceType: 'range', min: 150, max: 200,
    description: 'Fill in new growth and renew your gel.' },

  // SOAK OFF
  { id: 'soak-gel', category: 'soak-off', name: 'Gel soak off', priceType: 'fixed', min: 50, max: 50,
    description: 'Gentle, nail-friendly gel removal.' },
  { id: 'soak-acrylic', category: 'soak-off', name: 'Acrylic soak off', priceType: 'fixed', min: 50, max: 50,
    description: 'Careful acrylic removal without damage.' },

  // TOES POLISH ONLY
  { id: 'toes-gel', category: 'toes', name: 'Toes — gel polish', priceType: 'fixed', min: 100, max: 100,
    description: 'Gel polish for toes only.' },
  { id: 'toes-french', category: 'toes', name: 'Toes — French tip', priceType: 'fixed', min: 150, max: 150,
    description: 'A classic French finish for toes.' },
  { id: 'toes-normal', category: 'toes', name: 'Toes — normal polish', priceType: 'fixed', min: 70, max: 70,
    description: 'Regular polish for toes only.' },

  // NAIL ART (add-ons)
  { id: 'rhinestones', category: 'nail-art', name: 'Rhinestones set', priceType: 'range_plus', min: 20, max: 50, isAddon: true,
    description: 'Hand-placed crystals and rhinestone detailing.' },
  { id: 'chrome', category: 'nail-art', name: 'Nails chrome', priceType: 'range', min: 5, max: 50, unit: 'each', isAddon: true,
    description: 'Mirror-like chrome finish, priced per nail.' },
  { id: 'cut-eye', category: 'nail-art', name: 'Nails with cut eye', priceType: 'from', min: 50, max: null, isAddon: true,
    description: 'Mesmerising cat-eye effect with depth and shimmer.' },
  { id: '3d-art', category: 'nail-art', name: '3-D art', priceType: 'from', min: 20, max: null, unit: 'each', isAddon: true,
    description: 'Sculpted three-dimensional art, priced per nail.' },
  { id: 'french-tip', category: 'nail-art', name: 'French tip', priceType: 'fixed', min: 30, max: 30, isAddon: true,
    description: 'Timeless French tips, crisp and refined.' },
];

/** Category flag for addon-ness, merged into each service. */
export function normaliseCatalog(categories, services) {
  const catMap = Object.fromEntries(categories.map(c => [c.id, c]));
  return {
    categories: [...categories].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)),
    services: services
      .filter(s => s.active !== false)
      .map(s => ({ ...s, isAddon: s.isAddon ?? !!catMap[s.category]?.isAddon })),
  };
}

/* ---------------- Price formatting ---------------- */

const C = CONFIG.currency;
const n = v => Number(v).toLocaleString('en-GH');

export function formatPrice(s) {
  const each = s.unit === 'each' ? ' each' : '';
  switch (s.priceType) {
    case 'fixed':      return `${C}${n(s.min)}${each}`;
    case 'range':      return `${C}${n(s.min)} – ${n(s.max)}${each}`;
    case 'range_plus': return `${C}${n(s.min)} – ${n(s.max)}+${each}`;
    case 'from':       return `From ${C}${n(s.min)}${each}`;
    default:           return 'Price confirmed by studio';
  }
}

export function startingPrice(s) {
  return s.priceType === 'fixed' ? `${C}${n(s.min)}` : `From ${C}${n(s.min)}`;
}

/** True if the final price depends on length / design and needs studio confirmation. */
export function needsConfirmation(s) {
  return s.priceType !== 'fixed' || s.unit === 'each';
}

/**
 * Estimate for a selection: [{ service, qty }]
 * Never picks the maximum as "the price": returns a min, a max and
 * whether the upper bound is open-ended.
 */
export function estimate(items) {
  let min = 0, max = 0, open = false, variable = false;
  for (const { service: s, qty = 1 } of items) {
    min += s.min * qty;
    if (s.priceType === 'from' || s.priceType === 'range_plus') open = true;
    max += (s.max ?? s.min) * qty;
    if (needsConfirmation(s)) variable = true;
  }
  return { min, max, open, variable };
}

export function formatEstimate(e) {
  if (!e || (e.min === 0 && e.max === 0)) return `${C}0`;
  if (e.open) return `From ${C}${n(e.min)}`;
  if (e.min === e.max) return `${C}${n(e.min)}`;
  return `${C}${n(e.min)} – ${n(e.max)}`;
}

/* ---------------- Home page feature cards ---------------- */
/* Each card links into the booking flow with a service pre-selected. */

export const FEATURED = [
  { slot: 'service-gel',       title: 'Gel Nails',           serviceId: 'gel-natural',     priceFrom: 'gel-natural',
    blurb: 'A glossy, chip-resistant gel finish on natural nails or tips.' },
  { slot: 'service-acrylic',   title: 'Acrylic Extensions',  serviceId: 'acrylic-tip-sm',  priceFrom: 'acrylic-natural',
    blurb: 'Sculpted length and shape, tailored from S to XXXL.' },
  { slot: 'service-french',    title: 'French Tips',         serviceId: 'french-tip',      priceFrom: 'french-tip',
    blurb: 'The timeless finish — crisp, clean and endlessly elegant.' },
  { slot: 'service-ombre',     title: 'Ombré Sets',          serviceId: 'ombre-set',       priceFrom: 'ombre-set',
    blurb: 'Soft, seamless gradients blended by hand.' },
  { slot: 'service-chrome',    title: 'Chrome Finishes',     serviceId: 'chrome',          priceFrom: 'chrome',
    blurb: 'Luminous mirror chrome, priced per nail.' },
  { slot: 'service-3d-art',    title: '3-D Nail Art',        serviceId: '3d-art',          priceFrom: '3d-art',
    blurb: 'Sculpted florals and dimensional details, made to order.' },
  { slot: 'service-pedicure',  title: 'Luxury Pedicure',     serviceId: 'pedicure-gel',    priceFrom: 'pedicure-gel',
    blurb: 'A restorative treatment for soft, beautifully finished feet.' },
  { slot: 'service-manicure',  title: 'Manicure',            serviceId: 'manicure-gel',    priceFrom: 'manicure-gel',
    blurb: 'Shaping, cuticle care and a flawless gel finish.' },
  { slot: 'service-refill',    title: 'Refills',             serviceId: 'refill-gel',      priceFrom: 'refill-gel',
    blurb: 'Keep your set fresh — gel and acrylic refills.' },
];

/**
 * Deposit needed to secure a date: a percentage of the LOWEST estimate
 * (never the maximum), rounded to the pesewa. Mirrors create_booking().
 */
export function depositFor(est, percent) {
  const pct = Number(percent) || 0;
  if (!est || pct <= 0) return 0;
  return Math.round(est.min * pct) / 100;
}
export function formatMoney(v) {
  const n = Number(v) || 0;
  return `${C}${n.toLocaleString('en-GH', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}
